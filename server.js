const express = require("express");
const { pipeline } = require("node:stream/promises");
const { Readable } = require("node:stream");
const { posix: p } = require("node:path");
const {
  fail,
  path,
  call,
  describe,
  list,
  remove,
  read,
  stage,
  zip,
  MB,
} = require("./src/server/files");
const {
  tickets,
  token,
  auth,
  connect,
  close,
} = require("./src/server/session");
const uploadLimit = Number(process.env.UPLOAD_MB || 1024) * MB;
if (!Number.isSafeInteger(uploadLimit) || uploadLimit <= 0)
  throw Error("UPLOAD_MB 无效");
const app = express(),
  api = express.Router();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'; object-src 'none'",
  });
  if (req.get("Sec-Fetch-Site") === "cross-site") fail("只允许同源访问", 403);
  next();
});
app.use("/public", express.static(__dirname + "/public"));
app.get(["/", "/index.html"], (req, res) =>
  res.sendFile(__dirname + "/public/index.html"),
);
app.get("/healthz", (req, res) => res.json({ ok: true }));
app.use("/api/sftp", api);
api.use((req, res, next) => {
  const started = Date.now(),
    route = req.path.split("/")[1];
  res.once("close", () =>
    console.info(
      JSON.stringify({
        time: new Date().toISOString(),
        method: req.method,
        route,
        status: res.statusCode,
        ms: Date.now() - started,
      }),
    ),
  );
  next();
});
api.use(
  (req, res, next) => {
    if (req.method === "POST" && !req.is("application/json"))
      fail("需要 JSON 请求", 415);
    next();
  },
  express.json({ limit: "13mb" }),
);
api.post("/connect", connect);
api.get(
  "/download/:key",
  (req, res, next) => {
    const t = tickets.get(req.params.key);
    if (!t || t.expiry < Date.now()) fail("下载链接已过期", 410);
    req.ticket = t;
    const key = req.params.key;
    if (t.zip) tickets.delete(key);
    else if (req.method !== "HEAD" && !req.headers.range) {
      tickets.delete(key);
      res.once("close", () => {
        if (!res.writableFinished && tickets.size < 1024) {
          t.expiry = Date.now() + 60000;
          t.resumeOnly = true;
          tickets.set(key, t);
        }
      });
      if (t.resumeOnly) fail("请使用分段下载", 410);
    }
    next();
  },
  auth,
  async (req, res) => {
    const { files, zip: packed } = req.ticket;
    if (packed) return zip(req.s, files, res);
    const file = files[0],
      a = await call(req.s, "lstat", file);
    if (!a.isFile()) fail("请选择普通文件");
    let start = 0,
      end = a.size - 1;
    res
      .attachment(p.basename(file))
      .type("application/octet-stream")
      .set("Accept-Ranges", "bytes");
    if (req.headers.range) {
      const ranges = req.range(a.size);
      if (ranges.type !== "bytes" || ranges.length !== 1)
        return res
          .status(416)
          .set("Content-Range", "bytes */" + a.size)
          .end();
      ({ start, end } = ranges[0]);
      res.status(206).set("Content-Range", `bytes ${start}-${end}/${a.size}`);
    }
    res.set("Content-Length", String(end - start + 1));
    if (!a.size || req.method === "HEAD") return res.end();
    await pipeline(req.s.createReadStream(file, { start, end }), res);
  },
);
api.use(auth);
const terminal = require("./src/server/terminal");
api.post("/terminal-ticket", terminal.grant);
api.post("/disconnect", (req, res) => {
  close(req.sid);
  ok(res);
});
api.use((req, res, next) => {
  if (!req.s) fail("该主机未提供 SFTP", 409);
  next();
});
const ok = (res, data = {}) => res.json({ success: true, ...data });
api.get("/list", async (req, res) => {
  const dir = path(req.query.path, true);
  ok(res, { entries: await list(req.s, dir), path: dir });
});
api.post("/stat", async (req, res) => {
  const file = path(req.body.path);
  ok(res, {
    name: p.basename(file),
    ...describe(await call(req.s, "lstat", file)),
  });
});
api.post("/ticket", (req, res) => {
  const { files, zip } = req.body;
  if (!Array.isArray(files) || !files.length || files.length > 5000)
    fail("请选择 1 到 5000 项");
  if ([...tickets.values()].filter((t) => t.id === req.sid).length >= 32)
    fail("下载任务过多", 429);
  const key = token();
  tickets.set(key, {
    id: req.sid,
    files: files.map((v) => path(v)),
    zip: !!zip || files.length > 1,
    expiry: Date.now() + 60000,
  });
  ok(res, { key });
});
api.get("/read-text", async (req, res) =>
  ok(res, await read(req.s, path(req.query.path), req.query.preview === "1")),
);
const writing = new Set();
async function commit(req, res, source, options) {
  const file = path(req.body?.path ?? req.query.path);
  const key = req.sid + file;
  if (writing.has(key)) fail("文件正在写入", 409);
  writing.add(key);
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  try {
    await stage(req.s, file, source, { ...options, signal: controller.signal });
    ok(res, options.version ? await read(req.s, file) : {});
  } finally {
    writing.delete(key);
  }
}
api.post("/write-text", async (req, res) => {
  const { content, version } = req.body;
  if (
    typeof content !== "string" ||
    !version ||
    Buffer.byteLength(content) > 2 * MB ||
    content.includes("\0")
  )
    fail("文本无效或超过 2 MB");
  const current = await read(req.s, path(req.body.path));
  if (version !== current.version) fail("远程文件已修改，请重新打开", 409);
  await commit(req, res, Readable.from([Buffer.from(content)]), current);
});
api.put("/upload", async (req, res) => {
  const limit = uploadLimit;
  const expected = Number(req.headers["content-length"]);
  if (
    !req.is("application/octet-stream") ||
    !Number.isSafeInteger(expected) ||
    expected > limit
  )
    fail("格式错误或上传超限", 413);
  let replace;
  if (req.query.replace) {
    const file = path(req.query.path);
    const a = await call(req.s, "lstat", file);
    if (!a.isFile() || req.query.replace !== a.size + ":" + a.mtime * 1000)
      fail("文件已变动，请刷新目录", 409);
    replace = { size: a.size, mtime: a.mtime, mode: a.mode };
  }
  await commit(req, res, req, {
    limit,
    expected,
    replace,
    mode: replace ? replace.mode & 0o777 : 0o600,
  });
});
api.post("/create-file", async (req, res) => {
  await call(req.s, "writeFile", path(req.body.path), Buffer.alloc(0), {
    flag: "wx",
    mode: 0o600,
  });
  ok(res);
});
api.post("/mkdir", async (req, res) => {
  const dir = path(req.body.path);
  if (req.body.parents) {
    let at = "";
    for (const name of dir.slice(1).split("/")) {
      at += "/" + name;
      try {
        await call(req.s, "mkdir", at);
      } catch (e) {
        if (!(await call(req.s, "lstat", at)).isDirectory()) throw e;
      }
    }
  } else await call(req.s, "mkdir", dir);
  ok(res);
});
api.post("/chmod", async (req, res) => {
  if (!/^[0-7]{3}$/.test(req.body.mode)) fail("请输入三位八进制权限");
  const file = path(req.body.path);
  if ((await call(req.s, "lstat", file)).isSymbolicLink()) fail("不支持链接");
  await call(req.s, "chmod", file, parseInt(req.body.mode, 8));
  ok(res);
});
api.post("/rename", async (req, res) => {
  await call(req.s, "rename", path(req.body.oldPath), path(req.body.newPath));
  ok(res);
});
api.post("/copy", async (req, res) => {
  const source = path(req.body.oldPath),
    a = await call(req.s, "lstat", source);
  if (!a.isFile()) fail("仅支持复制普通文件");
  req.body.path = path(req.body.newPath);
  await commit(req, res, req.s.createReadStream(source), {
    limit: a.size,
    expected: a.size,
  });
});
api.post("/remove", async (req, res) => {
  const { items } = req.body;
  if (!Array.isArray(items) || !items.length || items.length > 5000)
    fail("请选择 1 到 5000 项");
  const files = items.map((item) => path(item?.path));
  const errors = [];
  for (const file of files)
    try {
      await remove(req.s, file);
    } catch (e) {
      errors.push({ path: file, error: e.message });
    }
  res.json({
    success: !errors.length,
    deleted: files.length - errors.length,
    total: files.length,
    errors,
    error: errors[0]?.error,
  });
});
app.use((err, req, res, next) => {
  if (res.headersSent) return res.destroy();
  res.removeHeader("Content-Disposition");
  res.removeHeader("Content-Length");
  res.type("json");
  res
    .status(err.status || 500)
    .json({ success: false, error: err.message || "操作失败" });
});
app.createServer = () =>
  terminal.attach(require("node:http").createServer(app));
if (require.main === module)
  app
    .createServer()
    .listen(Number(process.env.PORT || 8889), process.env.HOST || "127.0.0.1");
module.exports = app;
