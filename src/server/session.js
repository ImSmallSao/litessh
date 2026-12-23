const { Client } = require("ssh2");
const { randomBytes, createHash } = require("node:crypto");
const { fail, call } = require("./files");
const token = () => randomBytes(32).toString("base64url");
const sessions = new Map(),
  tickets = new Map();
const pending = new Set();
const ttl = 30 * 60000;
function close(id) {
  const session = sessions.get(id);
  if (!session) return;
  sessions.delete(id);
  for (const [key, v] of tickets) if (v.id === id) tickets.delete(key);
  session.terminal?.terminate();
  session.ssh.end();
}
setInterval(() => {
  for (const [id, v] of sessions)
    if (!v.busy && Date.now() - v.last > ttl) close(id);
  for (const [key, v] of tickets)
    if (Date.now() > v.expiry) tickets.delete(key);
}, 15000).unref();
async function connect(req, res) {
  const {
    hostname,
    port = 22,
    username,
    password,
    privatekey,
    passphrase,
    fingerprint,
  } = req.body || {};
  if (
    typeof hostname !== "string" ||
    !hostname ||
    typeof username !== "string" ||
    !username ||
    !Number.isInteger(+port) ||
    +port < 1 ||
    +port > 65535 ||
    !(password || privatekey)
  )
    fail("请检查主机、端口、用户名和认证信息");
  if (
    process.env.SFTP_HOSTS &&
    !process.env.SFTP_HOSTS.split(",").includes(hostname + ":" + port)
  )
    fail("目标不在允许列表中", 403);
  if (
    pending.size + sessions.size >= 32 ||
    [...sessions.values(), ...pending].filter(
      (x) => x.user === username + "@" + hostname,
    ).length >= 5
  )
    fail("连接数达到上限", 429);
  const attempt = { user: username + "@" + hostname };
  pending.add(attempt);
  const ssh = new Client(),
    id = token();
  let actual;
  try {
    const sftp = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("连接超时")), 25000);
      const finish = (err, s) => {
        clearTimeout(timer);
        err ? reject(err) : resolve(s);
      };
      ssh.on("error", (err) => {
        finish(err);
        close(id);
      });
      ssh.once("close", () => {
        finish(new Error("连接断开"));
        close(id);
      });
      ssh.once("ready", () =>
        ssh.sftp((err, s) => finish(null, err ? null : s)),
      );
      ssh.connect({
        host: hostname,
        port: +port,
        username,
        ...(password
          ? { password }
          : { privateKey: privatekey, passphrase: passphrase || undefined }),
        readyTimeout: 20000,
        keepaliveInterval: 15000,
        hostVerifier: (key) => {
          actual =
            "SHA256:" +
            createHash("sha256")
              .update(key)
              .digest("base64")
              .replace(/=+$/, "");
          return actual === fingerprint;
        },
      });
    });
    sftp?.on("error", () => close(id));
    sftp?.once("close", () => close(id));
    const home = sftp
      ? await call(sftp, "realpath", ".").catch(() => "/")
      : null;
    if (res.destroyed) return ssh.end();
    sessions.set(id, {
      ssh,
      sftp,
      user: username + "@" + hostname,
      busy: 0,
      last: Date.now(),
    });
    res.json({ success: true, sessionId: id, home, files: !!sftp });
  } catch (e) {
    ssh.end();
    if (actual && actual !== fingerprint)
      return res
        .status(409)
        .json({ success: false, fingerprint: actual, error: "请核对主机指纹" });
    fail(e.message, 502);
  } finally {
    pending.delete(attempt);
  }
}
function auth(req, res, next) {
  const id =
    req.ticket?.id || req.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  const session = sessions.get(id);
  if (!session || (!session.busy && Date.now() - session.last > ttl))
    fail("会话已过期，请重新连接", 401);
  if (session.busy >= 12) fail("任务过多，请稍后再试", 429);
  session.busy++;
  session.last = Date.now();
  res.once("close", () => {
    session.busy--;
    session.last = Date.now();
  });
  req.sid = id;
  req.s = session.sftp;
  next();
}
module.exports = { sessions, tickets, token, auth, connect, close };
