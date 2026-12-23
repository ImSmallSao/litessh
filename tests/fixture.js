const { Server } = require("ssh2");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { once } = require("node:events");
const app = require("../server");
async function fixture() {
  const root = fs.mkdtempSync("/tmp/sftp-test-");
  const password = crypto.randomUUID();
  const privateKey = crypto
    .generateKeyPairSync("rsa", { modulusLength: 2048 })
    .privateKey.export({ type: "pkcs1", format: "pem" });
  const clients = new Set();
  const ssh = new Server({ hostKeys: [privateKey] }, (c) => {
    clients.add(c);
    c.on("error", () => {}).on("close", () => clients.delete(c));
    c.on("authentication", (ctx) =>
      ctx.method === "password" && ctx.password === password
        ? ctx.accept()
        : ctx.reject(),
    );
    c.on("ready", () =>
      c.on("session", (accept) =>
        accept().on("subsystem", (accept) => {
          const stream = accept();
          const child = spawn("/usr/lib/openssh/sftp-server", [], {
            cwd: root,
          });
          stream.pipe(child.stdin);
          child.stdout.pipe(stream);
          stream.on("close", () => child.kill());
        }),
      ),
    );
  });
  ssh.listen(0, "127.0.0.1");
  await once(ssh, "listening");
  const web = app.listen(0, "127.0.0.1");
  await once(web, "listening");
  return {
    root,
    port: ssh.address().port,
    password,
    url: "http://127.0.0.1:" + web.address().port,
    close() {
      for (const c of clients) c.end();
      ssh.close();
      web.close();
      web.closeAllConnections();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
module.exports = fixture;
