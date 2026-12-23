export function uploader({ record, state, endpoint, post, refresh, notify }) {
  const panel = document.querySelector("#upload-toast");
  const title = panel.querySelector(".toast-title"),
    bar = panel.querySelector(".toast-bar-inner");
  const cancel = panel.querySelector("#cancel"),
    retry = panel.querySelector("#retry"),
    pause = panel.querySelector("#pause");
  let job;
  panel.querySelector("#dismiss").onclick = () => {
    if (!job) panel.style.display = "none";
  };
  function stop() {
    if (job) {
      job.cancelled = true;
      for (const xhr of job.active) xhr.abort();
      job.resume?.();
    }
  }
  cancel.onclick = stop;
  async function start(input, dir = state.currentPath, id = state.sessionId) {
    const files = Array.from(input);
    if (!files.length || !id || state.sessionId !== id) return;
    if (job) return notify("请等待当前上传结束");
    const known = new Map(
      dir === state.currentPath ? state.entries.map((e) => [e.name, e]) : [],
    );
    const mode = document.getElementById("collision").value;
    const conflicts = files.filter(
      (f) => !f.webkitRelativePath && known.has(f.name),
    );
    if (
      mode === "replace" &&
      conflicts.length &&
      !confirm(
        "确认覆盖 " +
          dir +
          " 内的 " +
          conflicts.length +
          " 个同名文件？\n" +
          conflicts
            .slice(0, 12)
            .map((f) => f.name)
            .join("\n"),
      )
    )
      return;
    let skipped = 0;
    const task = (job = { active: new Set(), cancelled: false });
    const failed = [],
      progress = new Map(),
      parents = new Map();
    let bytes = 0;
    function update(i, value) {
      bytes += value - (progress.get(i) || 0);
      progress.set(i, value);
    }
    let index = 0,
      completed = 0;
    const total = files.reduce((s, f) => s + f.size, 0);
    panel.style.display = "block";
    retry.hidden = true;
    cancel.hidden = pause.hidden = false;
    pause.textContent = "暂停队列";
    pause.onclick = () => {
      if (task.resume) {
        task.resume();
        task.resume = null;
        task.wait = null;
        pause.textContent = "暂停队列";
      } else {
        task.wait = new Promise((resolve) => (task.resume = resolve));
        pause.textContent = "继续";
      }
    };
    function paint() {
      title.textContent =
        "上传至 " + dir + " · 已提交 " + completed + "/" + files.length;
      bar.style.width =
        (total ? bytes / total : completed / files.length) * 100 + "%";
    }
    paint();
    const details = panel.querySelector("pre");
    details.textContent = "";
    async function worker() {
      while (index < files.length) {
        if (task.wait) await task.wait;
        if (task.cancelled || id !== state.sessionId || index >= files.length)
          return;
        const i = index++,
          file = files[i];
        let name = file.name,
          replace;
        if (!file.webkitRelativePath && known.has(name)) {
          const existing = known.get(name);
          if (
            mode === "skip" ||
            (mode === "replace" && existing.type !== "file")
          ) {
            skipped++;
            details.textContent += name + " · 已跳过\n";
            continue;
          }
          if (mode === "rename") {
            const dot = name.lastIndexOf("."),
              base = dot > 0 ? name.slice(0, dot) : name,
              ext = dot > 0 ? name.slice(dot) : "";
            for (let j = 1; known.has(name); j++)
              name = base + " (" + j + ")" + ext;
          } else replace = existing.size + ":" + existing.modifyTime;
        }
        if (!file.webkitRelativePath) known.set(name, { type: "queued" });
        const path =
          (dir === "/" ? "" : dir) + "/" + (file.webkitRelativePath || name);
        try {
          if (file.webkitRelativePath) {
            const parent = path.slice(0, path.lastIndexOf("/"));
            if (!parents.has(parent))
              parents.set(
                parent,
                post("mkdir", { path: parent, parents: true }),
              );
            const r = await parents.get(parent);
            if (!r.success) throw Error(r.error);
          }
          if (task.cancelled || id !== state.sessionId) return;
          await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            task.active.add(xhr);
            xhr.open(
              "PUT",
              endpoint("upload") +
                "?" +
                new URLSearchParams(replace ? { path, replace } : { path }),
            );
            xhr.setRequestHeader("Authorization", "Bearer " + id);
            xhr.setRequestHeader("Content-Type", "application/octet-stream");
            xhr.responseType = "json";
            xhr.upload.onprogress = (e) => {
              update(i, e.loaded);
              paint();
            };
            xhr.onloadend = () => {
              task.active.delete(xhr);
              if (xhr.response?.success) resolve();
              else reject(Error(xhr.response?.error || "传输中断"));
            };
            xhr.send(file);
          });
          completed++;
          update(i, file.size);
        } catch (e) {
          failed.push(file);
          update(i, 0);
          details.textContent += path + " · " + e.message + "\n";
        }
        paint();
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    job = null;
    cancel.hidden = pause.hidden = true;
    if (id !== state.sessionId) {
      panel.style.display = "none";
      return;
    }
    title.textContent =
      (task.cancelled ? "已取消" : "上传结束") +
      " · 成功 " +
      completed +
      " / " +
      files.length +
      " · 失败 " +
      failed.length +
      " · 跳过 " +
      skipped;
    record(dir + " · " + title.textContent);
    retry.hidden = !failed.length;
    retry.onclick = () => start(failed, dir, id);
    if (state.currentPath === dir) refresh(dir);
  }
  return { start, stop, busy: () => !!job };
}
