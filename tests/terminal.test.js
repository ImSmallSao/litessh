const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const WebSocket = require("ws");
const fixture = require("./fixture");
for (const files of [true, false])
  test(
    "SSH PTY, session ticket and disconnect, SFTP=" + files,
    { timeout: 20000 },
    async (t) => {
      const env = await fixture(files);
      t.after(() => env.close());
      let sid;
      async function post(route, data = {}) {
        const r = await fetch(env.url + "/api/sftp/" + route, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + sid,
          },
          body: JSON.stringify(data),
        });
        return r.json();
      }
      const info = {
        hostname: "127.0.0.1",
        port: env.port,
        username: "demo",
        password: env.password,
      };
      const { fingerprint } = await post("connect", info);
      const result = await post("connect", { ...info, fingerprint });
      assert.equal(result.files, files);
      sid = result.sessionId;
      const { key } = await post("terminal-ticket");
      const url = env.url.replace("http", "ws") + "/api/terminal";
      const socket = () => new WebSocket(url, { origin: env.url });
      const ws = socket();
      t.after(() => ws.terminate());
      await once(ws, "open");
      const hello = JSON.stringify({ key, cols: 80, rows: 24 });
      const frames = [];
      ws.on("message", (buf) => frames.push(buf.toString()));
      ws.send(hello);
      await once(ws, "message");
      assert.equal(frames[0], "ready");
      ws.send(JSON.stringify({ cols: 95, rows: 33 }));
      ws.send(Buffer.from("hello 世界"));
      while (!frames.join("").includes("hello 世界")) await once(ws, "message");
      const replay = socket();
      await once(replay, "open");
      replay.send(hello);
      assert.equal((await once(replay, "close"))[0], 1008);
      const closed = once(ws, "close");
      await post("disconnect");
      await closed;
    },
  );
