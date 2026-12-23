const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const fixture = require("./fixture");
test("OpenSSH 文件操作与会话", { timeout: 40000 }, async (t) => {
  const env = await fixture();
  t.after(() => env.close());
  const { url, root, password, port } = env;
  const file = root + "/notes.txt";
  const base = url + "/api/sftp/";
  const headers = { "Content-Type": "application/json" };
  const request = async (endpoint, data) =>
    (
      await fetch(base + endpoint, {
        method: data ? "POST" : "GET",
        headers,
        body: JSON.stringify(data),
      })
    ).json();
  assert.equal((await fetch(url + "/server.js")).status, 404);
  assert.equal((await fetch(base + "list")).status, 401);
  const info = { hostname: "127.0.0.1", username: "test", password, port };
  const challenge = await request("connect", info);
  assert.match(challenge.fingerprint, /^SHA256:/);
  const r = await request("connect", {
    ...info,
    fingerprint: challenge.fingerprint,
  });
  assert.equal(r.home, root, r.error);
  headers.Authorization = "Bearer " + r.sessionId;
  const ok = async (...args) => {
    const result = await request(...args);
    assert.equal(result.success, true, args[0] + " " + result.error);
    return result;
  };
  await ok("create-file", { path: file });
  fs.writeFileSync(file, "hello");
  assert.equal((await request("create-file", { path: file })).success, false);
  const read = await ok("read-text?path=" + file);
  assert.equal(read.content, "hello");
  await ok("write-text", {
    path: file,
    version: read.version,
    content: "world",
  });
  assert.equal(
    (
      await request("write-text", {
        path: file,
        version: read.version,
        content: "old",
      })
    ).success,
    false,
  );
  assert.equal(fs.readFileSync(file, "utf8"), "world");
  await ok("mkdir", { path: root + "/a/b", parents: true });
  const upload = async (path) =>
    fetch(base + "upload?path=" + path, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/octet-stream" },
      body: Buffer.alloc(123456, 2),
    });
  assert.equal((await upload(root + "/a/up")).status, 200);
  assert.equal(fs.statSync(root + "/a/up").size, 123456);
  assert.equal((await upload(file)).ok, false);
  assert.equal(fs.readFileSync(file, "utf8"), "world");
  await ok("copy", { oldPath: file, newPath: root + "/copy" });
  await ok("rename", { oldPath: root + "/copy", newPath: root + "/new" });
  await ok("chmod", { path: root + "/new", mode: "640" });
  assert.equal((await ok("stat", { path: root + "/new" })).permissions, "0640");
  const target = root + "/new";
  assert.equal((await upload(target + "&replace=5:0")).status, 409);
  const before = await ok("stat", { path: target });
  assert.equal(
    (await upload(target + "&replace=" + before.size + ":" + before.modifyTime))
      .status,
    200,
  );
  assert.equal(fs.statSync(target).size, 123456);
  const controller = new AbortController();
  const pending = fetch(base + "upload?path=" + root + "/cancelled", {
    method: "PUT",
    headers: {
      ...headers,
      "Content-Type": "application/octet-stream",
      "Content-Length": "4096",
    },
    body: new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(512));
      },
    }),
    duplex: "half",
    signal: controller.signal,
  });
  const staged = () =>
    fs.readdirSync(root).some((name) => name.startsWith(".sftp-"));
  for (let i = 0; i < 40 && !staged(); i++)
    await new Promise((resolve) => setTimeout(resolve, 25));
  assert.ok(staged());
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  for (let i = 0; i < 40 && staged(); i++)
    await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(staged(), false);
  assert.equal(fs.existsSync(root + "/cancelled"), false);
  const ticket = async (files) =>
    base + "download/" + (await ok("ticket", { files })).key;
  const archive = await fetch(await ticket([root + "/a", file]));
  fs.writeFileSync(
    root + "/data.zip",
    Buffer.from(await archive.arrayBuffer()),
  );
  assert.deepEqual(
    execFileSync("unzip", ["-Z1", root + "/data.zip"])
      .toString()
      .trim()
      .split("\n")
      .sort(),
    ["a/b/", "a/up", "notes.txt"],
  );
  const link = await ticket([file]);
  assert.equal(
    await (await fetch(link, { headers: { Range: "bytes=1-3" } })).text(),
    "orl",
  );
  assert.equal(await (await fetch(link)).text(), "world");
  assert.equal((await fetch(link)).status, 410);
  fs.writeFileSync(root + "/invalid", Buffer.from([255]));
  assert.equal(
    (await request("read-text?path=" + root + "/invalid")).success,
    false,
  );
  assert.equal((await ok("list?path=" + root)).entries.length, 5);
  const removed = await request("remove", {
    items: [{ path: root + "/a" }, { path: root + "/absent" }],
  });
  assert.equal(removed.deleted, 1);
  assert.equal(removed.errors.length, 1);
  await ok("disconnect", {});
  assert.equal((await request("list?path=" + root)).success, false);
});
