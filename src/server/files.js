const { posix: p } = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { pipeline } = require("node:stream/promises");
const { Transform } = require("node:stream");
const { ZipArchive } = require("archiver");
const { once } = require("node:events");
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
function path(v, root = false) {
  if (
    typeof v !== "string" ||
    !v.startsWith("/") ||
    v.includes("\0") ||
    v.length > 4096 ||
    p.resolve(v) !== v ||
    (!root && v === "/")
  )
    fail("无效路径");
  return v;
}
function call(s, method, ...args) {
  return new Promise((resolve, reject) =>
    s[method](...args, (err, value) => (err ? reject(err) : resolve(value))),
  );
}
function describe(a) {
  return {
    type: a.isDirectory() ? "directory" : a.isFile() ? "file" : "link",
    size: a.size,
    modifyTime: a.mtime * 1000,
    permissions: (a.mode & 0o7777).toString(8).padStart(4, "0"),
  };
}
async function list(s, dir) {
  const rows = await call(s, "readdir", dir);
  return rows
    .filter(
      (x) =>
        x.filename &&
        !/[\/\0]/.test(x.filename) &&
        ![".", ".."].includes(x.filename),
    )
    .map((x) => ({ name: x.filename, ...describe(x.attrs) }));
}
async function remove(s, file, depth = 0) {
  if (depth > 64) fail("目录层级过深");
  const a = await call(s, "lstat", path(file));
  if (a.isDirectory()) {
    for (const row of await list(s, file))
      await remove(s, p.join(file, row.name), depth + 1);
    await call(s, "rmdir", file);
  } else await call(s, "unlink", file);
}
const MB = 1024 * 1024;
async function read(s, file, preview = false) {
  const a = await call(s, "lstat", file);
  const max = preview ? 5 * MB : 2 * MB;
  if (!a.isFile()) fail("仅支持普通文件");
  const tail = preview && /\.log$/i.test(file) && a.size > max;
  if (!tail && a.size > max) fail("文件过大，请下载查看", 413);
  const parts = [];
  if (a.size)
    for await (const chunk of s.createReadStream(file, {
      start: tail ? a.size - max : 0,
      end: a.size - 1,
    }))
      parts.push(chunk);
  const buf = Buffer.concat(parts);
  if (buf.length !== Math.min(a.size, max)) fail("读取不完整，请刷新", 409);
  let content;
  try {
    content = new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(
      tail ? buf.subarray(buf.indexOf(10) + 1) : buf,
    );
  } catch {
    fail("仅支持 UTF-8 文本");
  }
  if (content.includes("\0")) fail("无法编辑二进制文件");
  return {
    content: tail ? content.split("\n").slice(-1000).join("\n") : content,
    tail,
    version: createHash("sha256").update(buf).digest("hex"),
    mode: a.mode & 0o777,
  };
}
async function stage(
  s,
  file,
  source,
  { version, replace, mode = 0o600, limit = 2 * MB, signal, expected } = {},
) {
  const tmp = p.join(p.dirname(file), ".sftp-" + randomUUID());
  let length = 0;
  const meter = new Transform({
    transform(chunk, enc, cb) {
      length += chunk.length;
      cb(
        length > limit
          ? Object.assign(new Error("超过大小限制"), { status: 413 })
          : null,
        chunk,
      );
    },
  });
  let opened = false;
  try {
    const out = s.createWriteStream(tmp, { flags: "wx", mode: 0o600 });
    out.once("open", () => (opened = true));
    // ssh2 may signal finish before the remote CLOSE acknowledgement.
    const closed = once(out, "close");
    await Promise.all([pipeline(source, meter, out, { signal }), closed]);
    if (expected != null && length !== expected) fail("传输不完整", 409);
    await call(s, "chmod", tmp, mode);
    if (version) {
      const latest = await read(s, file);
      if (latest.version !== version || latest.mode !== mode)
        fail("文件已改变，请重新打开并合并修改", 409);
    }
    if (replace) {
      const a = await call(s, "lstat", file);
      if (
        !a.isFile() ||
        a.size !== replace.size ||
        a.mtime !== replace.mtime ||
        a.mode !== replace.mode
      )
        fail("目标文件已变化", 409);
    }
    signal?.throwIfAborted();
    await call(
      s,
      version || replace ? "ext_openssh_rename" : "rename",
      tmp,
      file,
    );
  } catch (err) {
    if (opened) await call(s, "unlink", tmp).catch(() => {});
    throw err;
  }
}
async function zip(s, files, res) {
  const archive = new ZipArchive({ zlib: { level: 5 } });
  let active;
  const stop = () => {
    if (res.writableFinished) return;
    active?.destroy();
    archive.abort();
    archive.emit("error", new Error("下载已取消"));
  };
  res.once("close", stop);
  archive.on("error", (e) => {
    active?.destroy(e);
    res.destroy(e);
  });
  res.attachment("download.zip");
  archive.pipe(res);
  async function append(file, name, depth = 0) {
    if (res.destroyed || depth > 64 || name.includes("\\"))
      fail("无法打包此路径");
    const a = await call(s, "lstat", file);
    if (a.isDirectory()) {
      const children = await list(s, file);
      if (children.length) {
        for (const row of children)
          await append(
            p.join(file, row.name),
            name + "/" + row.name,
            depth + 1,
          );
        return;
      }
      name += "/";
    } else if (!a.isFile()) fail("无法打包链接或特殊文件");
    active = a.isFile() ? s.createReadStream(file) : null;
    active?.on("error", (err) => archive.emit("error", err));
    const done = once(archive, "entry");
    archive.append(active || Buffer.alloc(0), { name });
    await done;
    active = null;
  }
  try {
    for (const f of files) await append(f, p.basename(f));
    await archive.finalize();
  } catch (e) {
    archive.unpipe(res);
    active?.destroy();
    archive.abort();
    throw e;
  }
}
module.exports = {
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
};
