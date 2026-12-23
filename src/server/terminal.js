const { WebSocketServer, WebSocket } = require("ws");
const { sessions, token } = require("./session");

// A capability is scoped to one terminal and sent in the first frame only.
const grants = new Map();
function grant(req, res) {
  const session = sessions.get(req.sid);
  if (session.terminal)
    return res.status(409).json({ success: false, error: "终端正在使用中" });
  const key = token();
  if (session.grant) grants.delete(session.grant);
  session.grant = key;
  grants.set(key, req.sid);
  setTimeout(() => grants.delete(key), 15000).unref();
  res.json({ success: true, key });
}
function attach(server) {
  const hub = new WebSocketServer({
    noServer: true,
    maxPayload: 65536,
    perMessageDeflate: false,
  });
  server.on("upgrade", (req, socket, head) => {
    const origin = req.headers.origin;
    const allowed = process.env.WEB_ORIGIN;
    if (
      req.url !== "/api/terminal" ||
      !origin ||
      !req.headers.host ||
      !(allowed
        ? origin === allowed
        : [
            "http://" + req.headers.host,
            "https://" + req.headers.host,
          ].includes(origin))
    ) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    hub.handleUpgrade(req, socket, head, bind);
  });
  return server;
}
function bind(ws) {
  let channel,
    session,
    alive = true;
  const timer = setTimeout(() => ws.terminate(), 15000);
  const heartbeat = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    if (ws.readyState === WebSocket.OPEN) ws.ping();
  }, 25000);
  ws.on("pong", () => (alive = true));
  ws.on("error", () => ws.terminate());
  ws.once("close", () => {
    clearInterval(heartbeat);
    clearTimeout(timer);
    if (session?.terminal === ws) delete session.terminal;
    channel?.close();
  });
  ws.on("message", (raw, binary) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (binary) {
      if (!channel || !channel.writable) return ws.close(1008);
      session.last = Date.now();
      if (!channel.write(raw)) {
        ws.pause();
        channel.once("drain", () => ws.resume());
      }
      return;
    }
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return ws.close(1008);
    }
    const { rows, cols, key } = msg || {};
    if (
      !Number.isInteger(rows) ||
      !Number.isInteger(cols) ||
      rows < 1 ||
      rows > 500 ||
      cols < 2 ||
      cols > 1000
    )
      return ws.close(1008);
    if (session) {
      if (channel) channel.setWindow(rows, cols, 0, 0);
      return;
    }
    const id = grants.get(key);
    grants.delete(key);
    const owner = sessions.get(id);
    if (!owner || owner.terminal) return ws.close(1008);
    session = owner;
    session.terminal = ws;
    owner.ssh.shell({ term: "xterm-256color", rows, cols }, (err, stream) => {
      clearTimeout(timer);
      if (err) return ws.close(1011, "Shell unavailable");
      stream.on("error", () => ws.close(1011));
      if (ws.readyState !== WebSocket.OPEN || sessions.get(id) !== owner)
        return stream.close();
      channel = stream;
      ws.send("ready");
      stream.on("data", (chunk) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        stream.pause();
        ws.send(chunk, { binary: true }, (error) =>
          error ? ws.terminate() : stream.resume(),
        );
      });
      stream.on("close", () => ws.close(1000));
    });
  });
}
module.exports = { grant, attach };
