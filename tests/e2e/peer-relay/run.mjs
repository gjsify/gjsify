// E2E: two paired devices reach each other through the relay's image, behind a real nginx with a
// certificate, both in containers. One device runs on GJS, the other on Node.
//
// What only this suite sees: TLS inside a WebSocket inside TLS, a proxy that cuts silent
// connections, and what happens when the proxy, the relay or a device goes away.

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

import { MONOREPO_ROOT, e2eSkipReason, hasCommand } from '../helpers.mjs';

const execute = promisify(execFile);
const HERE = join(MONOREPO_ROOT, 'tests', 'e2e', 'peer-relay');
const PEER = join(MONOREPO_ROOT, 'packages', 'gjs', 'peer');
const NGINX = 'docker.io/library/nginx:alpine';
const NAME = `gjsify-e2e-relay-${process.pid}`;
const IMAGE = `localhost/${NAME}`;

/** Seconds after which this proxy cuts a silent connection, and the relay's interval below it. */
const PROXY_TIMEOUT = 7;
const HEARTBEAT = 5;

const skip = e2eSkipReason('peer-relay', [
    ['podman', hasCommand('podman')],
    ['openssl', hasCommand('openssl')],
    ['gjs', hasCommand('gjs')],
]);

/** The workspace's CLI when it is built, else the installed one. */
const CLI = join(MONOREPO_ROOT, 'packages', 'infra', 'cli', 'lib', 'index.js');
const gjsify = (cwd, ...args) => {
    const [command, ...first] = existsSync(CLI) ? [process.execPath, CLI] : ['gjsify'];
    return execute(command, [...first, ...args], { cwd, timeout: 240_000, maxBuffer: 2 ** 26 });
};
/** Takes a bundle another job built: the host with Podman need not be one that can build. */
const bundled = async (name, directory, build) => {
    const ready = process.env.GJSIFY_RELAY_BUNDLES;
    if (!ready) return void (await build());
    mkdirSync(directory, { recursive: true });
    copyFileSync(join(ready, name), join(directory, name));
};
const podman = async (...args) => (await execute('podman', args, { maxBuffer: 2 ** 26 })).stdout.trim();

const nginxConfig = (resolver) => `
events { worker_connections 2048; }
http {
    access_log off;
    resolver ${resolver} valid=1s ipv6=off;
    ssl_certificate /tls/server.pem;
    ssl_certificate_key /tls/server.key;
    map "" $relay { default "${NAME}-relay:47617"; }
    ${[
        [8443, PROXY_TIMEOUT],
        // The control: it cuts before the heartbeat comes.
        [8444, HEARTBEAT - 2],
    ]
        .map(
            ([port, timeout]) => `server {
        listen ${port} ssl;
        location / {
            proxy_pass http://$relay;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_read_timeout ${timeout}s;
        }
    }`,
        )
        .join('\n')}
}`;

/** A device process; see device.ts. */
class Device {
    static #all = new Set();
    #next = 1;
    #answers = new Map();
    events = [];

    static async start(runtime, directory, name) {
        const device = new Device();
        const command =
            runtime === 'gjs'
                ? ['gjs', '-m', join(directory, 'device.gjs.mjs')]
                : ['node', join(directory, 'device.node.mjs')];
        // Too long for the path of a Unix socket, which TLS over the WebSocket needs on GJS.
        const TMPDIR = join(directory, 'a-session-may-nest-its-temporary-directory-deeply'.repeat(2));
        mkdirSync(TMPDIR, { recursive: true });
        const env = { ...process.env, GIO_USE_VFS: 'local', TMPDIR };
        device.child = spawn(command[0], [...command.slice(1), join(directory, name), name], {
            env,
            stdio: ['pipe', 'pipe', 'inherit'],
        });
        Device.#all.add(device);
        createInterface({ input: device.child.stdout }).on('line', (line) => {
            const message = JSON.parse(line);
            if ('event' in message) return void device.events.push({ at: Date.now(), ...message });
            const { resolve, reject } = device.#answers.get(message.id);
            if ('error' in message) reject(new Error(message.error));
            else resolve(message.result);
        });
        ({ deviceId: device.id, relayName: device.relayName } = await device.event(({ event }) => event === 'ready'));
        return device;
    }

    static stopAll() {
        for (const { child } of Device.#all) child.kill('SIGKILL');
        Device.#all.clear();
    }

    do(command, argument) {
        const id = this.#next++;
        const answer = new Promise((resolve, reject) => this.#answers.set(id, { resolve, reject }));
        this.child.stdin.write(`${JSON.stringify({ id, command, argument })}\n`);
        return answer;
    }

    /** The first event since `from` that fits; waits for it. */
    async event(fits, { from = 0, ms = 20_000, what = String(fits) } = {}) {
        const end = Date.now() + ms;
        for (;;) {
            const found = this.events.slice(from).find(fits);
            if (found) return found;
            if (Date.now() > end)
                throw new Error(`no such event: ${what}; got ${JSON.stringify(this.events.slice(-5))}`);
            await sleep(10);
        }
    }

    opened = (options) => this.event(({ event }) => event === 'channel', { ...options, what: 'channel' });
    waiting = (options) => this.event(({ state }) => state === 'waiting', { ...options, what: 'waiting' });
}

describe('two devices through the relay behind nginx', { skip, timeout: 600_000 }, () => {
    let directory;
    let ca;
    let urls;
    let home;
    let phone;

    const relay = (...args) => podman('exec', `${NAME}-relay`, 'gjsify-relay', ...args);
    const health = async () => {
        // The image has no shell; its own runtime reads the endpoint on its loopback.
        const read = "fetch('http://127.0.0.1:9100/health').then(r => r.text()).then(t => process.stdout.write(t))";
        return JSON.parse(await podman('exec', `${NAME}-relay`, '/usr/bin/node', '-e', read));
    };
    /** Both joined, and the home device waiting anew for the next time. */
    const settled = async () => {
        const end = Date.now() + 30_000;
        for (;;) {
            const { joined, waiting } = await health();
            if (joined === 2 && waiting === 1) return;
            if (Date.now() > end) throw new Error(`not settled: ${joined} joined, ${waiting} waiting`);
            await sleep(100);
        }
    };
    const enrol = async (device, name, url = urls.proxy) => {
        const code = /([0-9A-Z]{4}-){3}[0-9A-Z]{4}/.exec(await relay('add', name))[0];
        await device.do('enrol', JSON.stringify({ url, ca, code }));
        return code;
    };
    const asks = async (from, by) =>
        assert.deepEqual(await from.do('ask', 'hello'), { by, method: 'echo', params: 'hello' });

    before(async () => {
        directory = mkdtempSync(join(tmpdir(), 'gjsify-e2e-relay-'));
        for (const name of ['tls', 'home', 'phone']) mkdirSync(join(directory, name));
        await podman('network', 'create', NAME);
        await Promise.all([
            ...['gjs', 'node'].map((app) =>
                bundled(`device.${app}.mjs`, directory, () =>
                    gjsify(HERE, 'build', 'device.ts', '--app', app, '--outfile', join(directory, `device.${app}.mjs`)),
                ),
            ),
            bundled('gjsify-relay.mjs', join(PEER, 'dist'), () => gjsify(PEER, 'run', 'build:relay')).then(() =>
                podman('build', '-q', '-t', IMAGE, '-f', 'container/Containerfile', PEER),
            ),
        ]);
        // A real chain: an authority the devices are told about, and a server certificate it signed.
        const tls = join(directory, 'tls');
        const openssl = (...args) => execute('openssl', args, { cwd: tls });
        const curve = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
        await openssl(
            'req',
            '-x509',
            ...curve,
            '-keyout',
            'ca.key',
            '-out',
            'ca.pem',
            '-days',
            '2',
            '-subj',
            '/CN=Test CA',
        );
        await openssl('req', ...curve, '-keyout', 'server.key', '-out', 'server.csr', '-subj', '/CN=localhost');
        writeFileSync(join(tls, 'ext'), 'subjectAltName=DNS:localhost\n');
        await openssl(
            'x509',
            '-req',
            '-in',
            'server.csr',
            '-CA',
            'ca.pem',
            '-CAkey',
            'ca.key',
            '-CAcreateserial',
            '-out',
            'server.pem',
            '-days',
            '2',
            '-extfile',
            'ext',
        );
        ca = readFileSync(join(tls, 'ca.pem'), 'utf8');

        const [{ subnets }] = JSON.parse(await podman('network', 'inspect', NAME));
        writeFileSync(join(directory, 'nginx.conf'), nginxConfig(subnets[0].gateway));
        // As the documentation says to run it.
        await podman(
            'run',
            '-d',
            '--name',
            `${NAME}-relay`,
            '--network',
            NAME,
            '--read-only',
            '--cap-drop=all',
            '--security-opt=no-new-privileges',
            '--memory=128m',
            '-v',
            `${NAME}:/var/lib/gjsify-relay`,
            '-p',
            '127.0.0.1::47617',
            '-e',
            `RELAY_TRUSTED_PROXIES=${subnets[0].subnet}`,
            '-e',
            `RELAY_HEARTBEAT=${HEARTBEAT}`,
            '-e',
            'RELAY_HEALTH_PORT=9100',
            IMAGE,
        );
        await podman(
            'run',
            '-d',
            '--name',
            `${NAME}-nginx`,
            '--network',
            NAME,
            '-p',
            '127.0.0.1::8443',
            '-p',
            '127.0.0.1::8444',
            '-v',
            `${directory}/nginx.conf:/etc/nginx/nginx.conf:ro,Z`,
            '-v',
            `${tls}:/tls:ro,Z`,
            NGINX,
        );
        const portOf = async (name, port) => (await podman('port', `${NAME}-${name}`, `${port}/tcp`)).split(':').at(-1);
        urls = {
            proxy: `wss://localhost:${await portOf('nginx', 8443)}`,
            impatient: `wss://localhost:${await portOf('nginx', 8444)}`,
            plain: `ws://127.0.0.1:${await portOf('relay', 47617)}`,
        };

        [home, phone] = await Promise.all([
            Device.start('gjs', directory, 'home'),
            Device.start('node', directory, 'phone'),
        ]);
        // They meet at home once, and never directly again.
        await phone.do('pair', await home.do('invite'));
        for (const device of [home, phone]) while (!(await device.do('hasRoom'))) await sleep(20);
        await phone.do('leave');
        await home.event(({ event }) => event === 'closed');
    });

    after(async () => {
        Device.stopAll();
        for (const name of ['nginx', 'relay'])
            await podman('rm', '-f', '-t', '1', `${NAME}-${name}`).catch(() => undefined);
        await podman('volume', 'rm', '-f', NAME).catch(() => undefined);
        await podman('network', 'rm', '-f', NAME).catch(() => undefined);
        await podman('rmi', '-f', IMAGE).catch(() => undefined);
        if (directory) rmSync(directory, { recursive: true, force: true });
    });

    it('checks itself, lists nobody, and is not published by its health port', async () => {
        assert.match(await relay('check'), /^ok/);
        assert.match(await relay('list'), /No device yet/);
        assert.equal((await health()).status, 'ok');
        const { stdout } = await execute('curl', [
            '-sS',
            '--cacert',
            join(directory, 'tls', 'ca.pem'),
            `${urls.proxy.replace('wss', 'https')}/health`,
        ]);
        assert.match(stdout, /relay for devices/);
    });

    it('knows the public authorities, so that it can check a wss:// address', async () => {
        const read = "require('node:fs').readFileSync('/etc/ssl/cert.pem', 'utf8').split('BEGIN CERTIFICATE').length";
        const count = await podman('exec', `${NAME}-relay`, '/usr/bin/node', '-p', read);
        assert.ok(Number(count) > 50, count);
    });

    it('takes each code once and lets no stranger in', async () => {
        const code = await enrol(home, 'home');
        await assert.rejects(phone.do('enrol', JSON.stringify({ url: urls.proxy, ca, code })), /denied/);
        await assert.rejects(
            phone.do('enrol', JSON.stringify({ url: urls.proxy, code: 'x' })),
            /unreachable/,
            'an unknown authority',
        );
        await enrol(phone, 'phone');
        const listed = await relay('list');
        assert.match(listed, /home/);
        assert.match(listed, /phone/);
    });

    it('connects them, and moves large transfers both ways', async () => {
        await home.do('wait');
        await home.waiting();
        await phone.do('link');
        assert.equal((await phone.opened({ from: 3 })).path, 'relayed');
        await asks(phone, 'home');
        await asks(home, 'phone');
        const [up, down] = await Promise.all([phone.do('send', '24'), home.do('send', '24')]);
        for (const [receiver, { sha256, ms }] of [
            [home, up],
            [phone, down],
        ]) {
            const { path, tid } = await receiver.event(({ event }) => event === 'blob');
            assert.equal((await execute('sha256sum', [path])).stdout.split(' ')[0], sha256);
            console.log(`# 24 MiB in ${ms} ms, both ways at once`);
            await receiver.do('drop', tid);
        }
    });

    it('stays connected in silence for longer than the proxy allows, and shows the proxy does cut', async () => {
        // Joined, the home device waits anew for the next time; on a slow host only after the transfers.
        const isWaiting = ({ state }) => state === 'waiting';
        await home.waiting({ from: home.events.findIndex(isWaiting) + 1 });
        const from = [home.events.length, phone.events.length];
        await sleep(PROXY_TIMEOUT * 2500);
        // A cut says `failed` or `closed`. Only a network change of the host makes a device wait anew without.
        const cuts = [home.events.slice(from[0]), phone.events.slice(from[1])].flat().filter((it) => !isWaiting(it));
        assert.deepEqual(cuts, []);
        await asks(phone, 'home');
        // Waiting connections through the impatient port are cut before the first ping.
        const at = home.events.length;
        await home.do('url', urls.impatient);
        await home.do('wait');
        await home.waiting({ from: at });
        const { code } = await home.event(({ state }) => state === 'failed', { from: at });
        assert.equal(code, 'closed');
        await home.do('url', urls.proxy);
        await home.do('wait');
    });

    for (const [what, container] of [
        ['proxy', 'nginx'],
        ['relay', 'relay'],
    ])
        it(`finds back after the ${what} restarted`, async () => {
            await settled();
            const from = phone.events.length;
            const started = Date.now();
            await podman('restart', '-t', '2', `${NAME}-${container}`);
            await phone.event(({ event }) => event === 'closed', { from });
            await phone.opened({ from, ms: 60_000 });
            console.log(`# connected again ${Date.now() - started} ms after the restart began`);
            await asks(phone, 'home');
            await asks(home, 'phone');
        });

    it('lets a device in while strangers flood it from the same address', async () => {
        const target = new URL(urls.plain);
        const strangers = new Set();
        let isFlooding = true;
        let opened = 0;
        const flood = () => {
            if (!isFlooding) return;
            const socket = connect({ host: target.hostname, port: Number(target.port) });
            strangers.add(socket);
            socket.on('error', () => undefined);
            socket.once('connect', () => opened++);
            socket.once('close', () => {
                strangers.delete(socket);
                setTimeout(flood, 50);
            });
            // Half of them ask nicely and then say nothing.
            if (opened % 2)
                socket.write(
                    'GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: eA==\r\n\r\n',
                );
            socket.resume();
        };
        for (let i = 0; i < 300; i++) flood();
        try {
            await sleep(1000);
            const { pending } = await health();
            assert.ok(pending <= 128, `${pending} pending`);
            const from = phone.events.length;
            await phone.do('leave');
            await phone.opened({ from, ms: 30_000 });
            await asks(phone, 'home');
            console.log(`# ${opened} strangers connected meanwhile`);
        } finally {
            isFlooding = false;
            for (const socket of strangers) socket.destroy();
        }
    });

    it('notices one changed byte on a plain ws:// address and starts over', async () => {
        const target = new URL(urls.plain);
        let isChanging = false;
        const sockets = new Set();
        const meddler = createServer((client) => {
            const upstream = connect({ host: target.hostname, port: Number(target.port) });
            for (const [from, to] of [
                [client, upstream],
                [upstream, client],
            ]) {
                sockets.add(from);
                from.on('error', () => undefined);
                from.once('close', () => to.destroy());
                from.on('data', (chunk) => {
                    if (isChanging && from === client && chunk.length > 40) {
                        chunk[chunk.length - 1] ^= 1;
                        isChanging = false;
                    }
                    to.write(chunk);
                });
            }
        });
        await new Promise((resolve) => meddler.listen(0, '127.0.0.1', resolve));
        try {
            await phone.do('url', `ws://127.0.0.1:${meddler.address().port}`);
            let from = phone.events.length;
            await phone.do('leave');
            await phone.opened({ from });
            await asks(phone, 'home');
            from = phone.events.length;
            isChanging = true;
            await assert.rejects(phone.do('ask', 'changed'));
            await phone.opened({ from });
            await asks(phone, 'home');
        } finally {
            await phone.do('url', urls.proxy);
            for (const socket of sockets) socket.destroy();
            meddler.close();
        }
    });

    it('shuts a revoked device out within seconds, and a new code lets it back in', async () => {
        await settled();
        const from = phone.events.length;
        const started = Date.now();
        await relay('revoke', 'phone');
        await phone.event(({ event, code }) => event === 'closed' || code === 'denied', { from });
        console.log(`# closed ${Date.now() - started} ms after the command`);
        await phone.event(({ code }) => code === 'denied', { from });
        assert.equal(await phone.do('path'), null);
        const back = phone.events.length;
        await enrol(phone, 'new phone');
        await phone.opened({ from: back });
        await asks(phone, 'home');
    });

    it('logs counts and nothing about who or where, and stops when asked to', async () => {
        const started = Date.now();
        await podman('stop', '-t', '9', `${NAME}-relay`);
        assert.ok(Date.now() - started < 8000, 'SIGTERM is enough');
        const { stdout, stderr } = await execute('podman', ['logs', `${NAME}-relay`]);
        const log = stdout + stderr;
        assert.match(log, /joins \d+/);
        for (const secret of [home.id, phone.id, home.relayName, phone.relayName, 'phone', 'home'])
            assert.ok(!log.includes(secret), secret);
        assert.doesNotMatch(log, /\d+\.\d+\.\d+\.\d+|[0-9a-f]{32}/);
    });
});
