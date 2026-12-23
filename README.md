# LiteSSH

[简体中文](README.zh-CN.md) · [Deployment](docs/deployment.md) · [Security](SECURITY.md) · [ISC license](LICENSE)

LiteSSH is a self-hosted SSH terminal and SFTP file manager. One SSH login gives you an interactive shell and file transfers in the same browser tab. The interface is currently in Simplified Chinese.

![SSH terminal demo](docs/terminal.png)

![File browser connected to a fictional demo host](docs/preview.png)

## Quick start

With Docker Compose v2 and Git installed, run the following commands.

```sh
git clone https://github.com/ImSmallSao/litessh.git
cd litessh
docker compose up -d --build
```

Open [localhost:8889](http://127.0.0.1:8889/) and connect with your SSH password or private key. Verify the host fingerprint independently before accepting it. Stop with `docker compose down`.

**Keep the web interface private.** The server receives SSH credentials. There is no separate web login. For shared access, set up HTTPS, access control and an explicit `SFTP_HOSTS` allowlist before exposing the service. See the [deployment guide](docs/deployment.md).

## Features

- Start in an xterm.js terminal with UTF-8 input and automatic PTY resizing. Switch to files without closing the shell. Reopen the shell after exit.
- Use the terminal on hosts without SFTP, or switch to files when shell access is disabled.

- Search and sort the current directory. Save bookmarks per connection.
- Upload files and folders in a queue. Skip, rename or confirm replacements for individual files.
- Download directories and selections as ZIP archives. Single-file downloads support byte ranges.
- Preview files and edit UTF-8 text with CodeMirror. Save checks for content changes.
- Copy files, move items and update permissions from the context menu.

## Run from source

Use Node.js 22.13 or newer. The build generates the browser bundle and third-party notices locally.

```sh
npm ci --include=dev
npm run build
npm start
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for tests and [CHANGELOG.md](CHANGELOG.md) for release notes.
