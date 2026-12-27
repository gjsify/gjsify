---
title: Run a relay for your devices
description: A small server of your own that lets your devices reach each other over the internet. Setup with Docker, Podman or systemd, behind Caddy, nginx or Traefik, and what its operator can see.
---

Some apps connect your devices with each other through [`@gjsify/peer`](https://www.npmjs.com/package/@gjsify/peer).
At home the devices find each other alone. When you are out with your phone, both ends usually sit
behind a router or a mobile network that lets nobody in. A relay fixes that. Both devices connect
to it from the inside, and it passes the bytes on.

You run the relay yourself. There is no public one, no default address and no account. The apps work
without it, as long as the devices share a network.

It needs very little: any machine that is always on and reachable from the internet, about 80 MB of
disk and 30 MB of memory. The best place is behind a web server with a domain, because then it uses
port 443 and works from hotels and offices too.

## With Docker Compose and a domain

You need a domain name that points to the machine, here `relay.example.org`, and the ports 80 and 443
free and reachable.

**1.** Save this as `compose.yml` and put your name in both places.

```yaml
services:
  relay:
    image: ghcr.io/gjsify/relay:latest
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    environment:
      RELAY_URL: wss://relay.example.org
      RELAY_TRUSTED_PROXIES: 172.30.47.0/24
    volumes: ["relay:/var/lib/gjsify-relay"]

  caddy:
    image: docker.io/library/caddy:2-alpine
    restart: unless-stopped
    command: caddy reverse-proxy --from relay.example.org --to relay:47617
    ports: ["80:80", "443:443"]
    volumes: ["caddy:/data"]

networks:
  default:
    ipam:
      config: [{ subnet: 172.30.47.0/24 }]

volumes:
  relay:
  caddy:
```

**2.** Start it. Caddy fetches the certificate by itself.

```bash
docker compose up -d
```

**3.** Let the first device in. Repeat this for each device, with a name you will recognise later.

```bash
docker compose exec relay gjsify-relay add phone
```

It prints one line, the address and a code:

```text
wss://relay.example.org#7K3M-9QXA-2FHD-W8RT
```

**4.** Enter that line in the app on this device. The code works once and for 15 minutes.

Two devices have to meet on the same network once, after both know the relay. They agree there on how
to find each other at it. After that they do it alone.

To see whether everything on the way works, ask the relay from outside:

```bash
docker compose exec relay gjsify-relay check wss://relay.example.org
```

## With Podman and systemd

Podman can run the container as a systemd service. Save this as
`/etc/containers/systemd/gjsify-relay.container`:

```ini
[Unit]
Description=Relay for my devices

[Container]
Image=ghcr.io/gjsify/relay:latest
AutoUpdate=registry
Volume=gjsify-relay.volume:/var/lib/gjsify-relay
PublishPort=127.0.0.1:47617:47617
Environment=RELAY_URL=wss://relay.example.org
ReadOnly=true
DropCapability=all
NoNewPrivileges=true
HealthCmd=["/usr/bin/gjsify-relay","check"]
HealthInterval=5m
HealthStartPeriod=30s

[Service]
Restart=always

[Install]
WantedBy=multi-user.target
```

And next to it an empty volume, `gjsify-relay.volume`:

```ini
[Volume]
VolumeName=gjsify-relay
```

```bash
sudo systemctl daemon-reload
sudo systemctl start gjsify-relay
sudo podman exec systemd-gjsify-relay gjsify-relay add phone
```

The relay now listens on this machine only. Put one of the [web servers](#behind-a-web-server) below
in front of it.

## Without containers

In a plain LXC or a VM the relay is one file that needs Node.js 20 or newer.

```bash
sudo apt install nodejs          # or: dnf install nodejs
sudo curl -fLo /usr/local/bin/gjsify-relay \
    https://github.com/gjsify/gjsify/releases/latest/download/gjsify-relay.mjs
sudo chmod 755 /usr/local/bin/gjsify-relay
sudo useradd --system --home-dir /var/lib/gjsify-relay --shell /usr/sbin/nologin gjsify-relay
```

Save this as `/etc/systemd/system/gjsify-relay.service`. The long part takes away everything the
relay does not need, so that a bug in it cannot reach the rest of the machine.

```ini
[Unit]
Description=Relay for my devices
Wants=network-online.target
After=network-online.target

[Service]
ExecStart=/usr/local/bin/gjsify-relay serve
Environment=RELAY_URL=wss://relay.example.org
Environment=RELAY_TRUSTED_PROXIES=127.0.0.1,::1
User=gjsify-relay
StateDirectory=gjsify-relay
StateDirectoryMode=0700
Restart=always
RestartSec=2
MemoryMax=256M
TasksMax=64
UMask=0077
CapabilityBoundingSet=
NoNewPrivileges=true
LockPersonality=true
PrivateDevices=true
PrivateTmp=true
ProcSubset=pid
ProtectClock=true
ProtectControlGroups=true
ProtectHome=true
ProtectHostname=true
ProtectKernelLogs=true
ProtectKernelModules=true
ProtectKernelTunables=true
ProtectProc=invisible
ProtectSystem=strict
RemoveIPC=true
RestrictAddressFamilies=AF_INET AF_INET6
RestrictNamespaces=true
RestrictRealtime=true
RestrictSUIDSGID=true
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources
SystemCallErrorNumber=EPERM

[Install]
WantedBy=multi-user.target
```

Do not add `MemoryDenyWriteExecute`. Node.js compiles code while it runs and cannot start with it.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now gjsify-relay
```

Run every other command as the relay's own user, or the relay cannot read what it wrote:

```bash
sudo -u gjsify-relay RELAY_STATE=/var/lib/gjsify-relay RELAY_URL=wss://relay.example.org gjsify-relay add phone
```

## Behind a web server

The relay speaks WebSocket over plain HTTP. A web server in front of it adds the certificate. You can
give the relay a name of its own, or a path such as `wss://example.org/relay`.

The relay sends each device a ping every 50 seconds, because a web server may drop a connection on
which nothing happens. nginx does so after 60 seconds, measured with its default settings. Caddy 2 and
Traefik 3 let a silent connection live. If something on your way is stricter, lower `RELAY_HEARTBEAT`
below its limit. A shorter interval costs phones battery.

### Caddy

```text
relay.example.org {
    reverse_proxy 127.0.0.1:47617
}
```

### nginx

nginx passes a WebSocket on only when you tell it to. The three `proxy_` lines after `proxy_pass` are
all needed.

```nginx
server {
    listen 443 ssl;
    server_name relay.example.org;
    ssl_certificate     /etc/letsencrypt/live/relay.example.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/relay.example.org/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:47617;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_read_timeout 5m;
        proxy_send_timeout 5m;
    }
}
```

### Traefik

As labels on the relay's container, with `websecure` and `letsencrypt` being the names from your own
Traefik setup:

```yaml
    labels:
      traefik.enable: "true"
      traefik.http.routers.relay.rule: Host(`relay.example.org`)
      traefik.http.routers.relay.entrypoints: websecure
      traefik.http.routers.relay.tls.certresolver: letsencrypt
      traefik.http.services.relay.loadbalancer.server.port: "47617"
```

### Tell the relay who the web server is

The relay limits how many unknown connections one address may open. Behind a web server they all seem
to come from that server, unless it names the real address in `X-Forwarded-For`. Anybody can send that
header, so the relay believes it only from the addresses in `RELAY_TRUSTED_PROXIES`. If the log says
`forwarded by an untrusted proxy` after the first device or `check` came through the web server, the
setting is missing or wrong. The relay works anyway, but one
flood then uses up the places of everybody.

## Without a domain

A public IP address is enough. Publish the relay's own port and use `ws://`:

```bash
docker run -d --name relay --restart unless-stopped \
    --read-only --cap-drop ALL --security-opt no-new-privileges \
    -v relay:/var/lib/gjsify-relay -p 47617:47617 \
    -e RELAY_URL=ws://203.0.113.7:47617 ghcr.io/gjsify/relay:latest
docker exec relay gjsify-relay add phone
```

At home, forward TCP port 47617 on your router to the machine. Without containers, set
`RELAY_HOST=all`, because the program listens on the machine itself otherwise.

`ws://` is not less private in what matters. The devices encrypt everything from end to end inside it,
and check each other's certificate. The code does not cross the network either. What somebody on the
way can see is that two addresses talk to a relay, when, and how much. The drawback is practical: hotel
and office networks often let only port 443 through.

## Remove a lost phone

```bash
docker compose exec relay gjsify-relay list
docker compose exec relay gjsify-relay revoke phone
```

Its connections close within a few seconds and it cannot come back. This only shuts it out of the
relay. Remove the phone in your app on another device too. That is what stops the devices from
accepting it at home.

## Update

```bash
docker compose pull && docker compose up -d
```

The devices reconnect by themselves within seconds. With Podman, `podman auto-update` does it. Without
containers, download the file again and restart the service.

Every release has a tag with its version, and `latest` is the newest one. To run exactly what you
tested, pin a digest: `ghcr.io/gjsify/relay@sha256:…`.

## Backup

Everything is in the one volume or directory, `/var/lib/gjsify-relay`: a small file per device with
its name and its public key. Whoever steals a copy cannot use your relay with it. The private key
exists on the device alone.

You can also skip the backup. Losing the directory means running `add` once more for each device.

If you restore an old copy, look at `gjsify-relay list` afterwards. A device you removed since then is
back in it.

## What the operator can see

This matters when you run the relay for friends, or use the one of a friend.

| The operator can see | The operator cannot see |
|---|---|
| the name each device was added with | what the devices send, or which app it is |
| the address a device connects from, and when | the identity a device has in your apps |
| which two connections belong together | files, messages, names in them |
| how many bytes go through | the device's private keys |

The operator can also stop the relay or shut a device out. They cannot get into your devices. Even a
relay somebody changed on purpose cannot read along or put bytes in, because the devices notice a
single changed byte and close the connection.

By default the log has counts and errors only, no addresses, names or keys. The web server in front
keeps a log of its own, usually with addresses. Turn that off if you run the relay for others.

For friends, add each of their devices yourself and give them the line with the code. All devices share
the limits below, but none can reach a device that is not its own: meeting at the relay takes a
secret that only the two have.

## Settings

Set these as environment variables. Each is also a flag, for example `--heartbeat 30`.
`gjsify-relay --help` lists them with their defaults.

| Variable | Default | Meaning |
|---|---|---|
| `RELAY_URL` | | address shown with new codes |
| `RELAY_HOST` | `127.0.0.1`, in the image `all` | address to listen on |
| `RELAY_PORT` | `47617` | port to listen on |
| `RELAY_STATE` | `/var/lib/gjsify-relay` in the image | directory for the devices |
| `RELAY_TRUSTED_PROXIES` | none | addresses or networks of your web servers |
| `RELAY_HEARTBEAT` | `50` | seconds between pings |
| `RELAY_HEALTH_PORT` | off | port for `GET /health`, on the machine or container itself only |
| `RELAY_LOG_INTERVAL` | `3600` | seconds between two lines of counts |
| `RELAY_MAX_CONNECTIONS` | `512` | connections of your devices, `…_PER_DEVICE` 64 |
| `RELAY_MAX_WAITING` | `256` | of them waiting, `…_PER_DEVICE` 32, `…_PER_ADDRESS` 128 |
| `RELAY_MAX_PENDING` | `128` | unknown connections, `…_PER_ADDRESS` 16 |
| `RELAY_MAX_BYTES` | 16 GiB | bytes per connection and direction, then the devices reconnect |

`gjsify-relay check` asks the relay on the same machine for a sign of life and exits with 0 or 1. The
image runs it as its health check.
