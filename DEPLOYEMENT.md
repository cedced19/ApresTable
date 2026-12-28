# Deployment

How to run ApresTable on a Linux server with systemd, without Docker.

You need git, Node 26 or later, a domain name pointing to the server, and a reverse proxy that handles HTTPS. The examples use `/opt/aprestable`, the user `youruser` and `aprestable.example.com`: replace them with your own.

## Install

```bash
sudo mkdir /opt/aprestable
sudo chown "$USER": /opt/aprestable
git clone https://github.com/cedced19/ApresTable.git /opt/aprestable
cd /opt/aprestable
npm ci --include=dev
npm run build
```

## Configure

```bash
cp config.example.json config.json
chmod 600 config.json
chmod 700 data
```

Fill in `config.json` as described in the [README](README.md#configuration). Set `server.host` to `127.0.0.1`, so that the app can only be reached through the reverse proxy.

## Create the service

Create `/etc/systemd/system/aprestable.service`:

```ini
[Unit]
Description=ApresTable
After=network.target

[Service]
User=youruser
WorkingDirectory=/opt/aprestable
ExecStart=/usr/bin/node server/main.ts
Restart=always
RestartSec=10
SyslogIdentifier=aprestable
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

`User` must own the folder. `ExecStart` needs the full path of Node, given by `command -v node`.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now aprestable
sudo systemctl status aprestable
curl -I http://127.0.0.1:8766/
```

## Reverse proxy

Installing the app, offline use and reminders need HTTPS. With Caddy 2, which obtains the certificate itself, add to the `Caddyfile`:

```
aprestable.example.com {
	encode gzip
	reverse_proxy 127.0.0.1:8766
}
```

```bash
sudo systemctl reload caddy
curl -I https://aprestable.example.com/
```

## Update

```bash
cd /opt/aprestable
git pull
npm ci --include=dev
npm run build
sudo systemctl restart aprestable
```

## Back up

Stop the app first: a copy made while it is running can be incomplete.

```bash
sudo systemctl stop aprestable
cp -a data "$HOME/aprestable-data-$(date +%F)"
sudo systemctl start aprestable
```

## Logs

```bash
sudo journalctl -u aprestable -f
```
