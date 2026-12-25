// E2E test for the web/Node globals of an `--app nativescript` bundle.
//
// NativeScript runtimes before 9.1 ship neither `AbortController` nor
// `structuredClone` (and before 9.0 no `queueMicrotask`); no version ships
// `process`. The globals shim installs what is missing. A fresh `node:vm` context
// stands in for such a runtime: ECMAScript built-ins, timers, no web APIs.
//
// What this cannot see: a device. `TextEncoder` / `TextDecoder` come from the
// runtime or `@nativescript/core` and are deliberately not asserted here.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

import { createTestEnvironment, cleanupTestEnvironment, setupProject } from '../helpers.mjs';

const PROBE = `
const controller = new AbortController();
controller.abort();
const source = { nested: [new Map([[1, 'a']])] };
const clone = structuredClone(source);
queueMicrotask(() => (globalThis.ranMicrotask = true));
globalThis.probe = {
    abortReason: controller.signal.reason.name,
    signalIsEventTarget: controller.signal instanceof EventTarget,
    cloned: clone !== source && clone.nested[0].get(1) === 'a',
    platform: process.platform,
    env: typeof process.env,
};
`;

describe('--app nativescript installs the globals the runtime lacks', { timeout: 10 * 60 * 1000 }, () => {
    let tmpDir;
    let projectDir;

    before(() => {
        const env = createTestEnvironment('gjsify-e2e-ns-web-globals-');
        tmpDir = env.tmpDir;
        projectDir = join(tmpDir, 'ns-web-globals-project');
        mkdirSync(join(projectDir, 'src'), { recursive: true });
        writeFileSync(join(projectDir, 'src', 'entry.js'), PROBE);
        setupProject(
            projectDir,
            {
                name: 'test-ns-web-globals',
                version: '0.1.0',
                type: 'module',
                private: true,
                dependencies: { '@gjsify/cli': '^0.1.0' },
            },
            env.tarballsDir,
            env.tarballMap,
        );
        execFileSync('npx', ['gjsify', 'build', 'src/entry.js', '--app', 'nativescript', '--outfile', 'dist/app.mjs'], {
            cwd: projectDir,
            stdio: 'pipe',
        });
    });

    after(() => {
        cleanupTestEnvironment(tmpDir);
    });

    it('runs on a runtime without them', async () => {
        const context = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval });
        vm.runInContext(readFileSync(join(projectDir, 'dist', 'app.mjs'), 'utf-8'), context);
        await new Promise((resolve) => setTimeout(resolve, 0));

        assert.deepEqual(
            { ...context.probe },
            { abortReason: 'AbortError', signalIsEventTarget: true, cloned: true, platform: 'android', env: 'object' },
        );
        assert.equal(context.ranMicrotask, true);
    });

    it('keeps what the runtime already provides', () => {
        const own = { queueMicrotask: () => {}, structuredClone: (v) => v, process: { platform: 'host', env: {} } };
        const context = vm.createContext({ console, setTimeout, clearTimeout, ...own });
        const code = readFileSync(join(projectDir, 'dist', 'app.mjs'), 'utf-8');
        vm.runInContext(code, context);
        for (const name of Object.keys(own)) assert.equal(context[name], own[name], name);
    });
});
