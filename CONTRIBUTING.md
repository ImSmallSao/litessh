# Contributing

Use a feature branch and include regression tests. Run commands from the repository root. The integration fixture starts an ephemeral SSH server on loopback and runs the OpenSSH SFTP subsystem with the current user's permissions. Use an isolated, unprivileged development environment.

On Debian or Ubuntu, install openssh-sftp-server and unzip. Install Python Playwright in a virtual environment for browser tests.

```sh
npm ci --include=dev
npm run build
npm test
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/ui.py
docker compose config -q
```

Never commit credentials, connection profiles or real host screenshots. See [SECURITY.md](SECURITY.md) for private reports.
