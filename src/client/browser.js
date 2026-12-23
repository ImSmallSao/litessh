import { createTerminal } from "./terminal";
import { editor } from "./editor";
import { uploader } from "./upload";
const $ = (id) => document.getElementById(id);
const historyRows = [],
  recent = [];
function record(message) {
  historyRows.unshift(new Date().toLocaleTimeString() + "  " + message);
  historyRows.length = Math.min(historyRows.length, 100);
}
$("history").onclick = () => {
  $("records").querySelector("pre").textContent =
    historyRows.join("\n") || "暂无传输";
  $("records").showModal();
};
function remember(dir) {
  if (recent.includes(dir)) recent.splice(recent.indexOf(dir), 1);
  recent.unshift(dir);
  recent.splice(6);
  $("recent").replaceChildren(
    ...recent.map((path) => {
      const item = document.createElement("button");
      item.textContent = path;
      item.className = "tree-item";
      item.title = path;
      item.onclick = () => loadList(path);
      return item;
    }),
  );
}
let timer,
  seq = 0,
  clip,
  page = 0,
  last = 0;
function notify(message) {
  $("notice").textContent = message;
  $("notice").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("notice").hidden = true), 6500);
}
window.addEventListener("unhandledrejection", (e) => notify(e.reason.message));
const join = (dir, name) => (dir === "/" ? "" : dir) + "/" + name;
const valid = (name) =>
  name && ![".", ".."].includes(name) && !name.includes("/");
const state = {
  sessionId: null,
  currentPath: "/",
  selected: null,
  connInfo: null,
  treeChildren: {},
  selectedNames: new Set(),
  entries: [],
  sort: { field: "name", dir: "asc" },
};

const els = {
  modal: document.getElementById("connect-modal"),
  app: document.getElementById("app"),
  host: document.getElementById("host"),
  port: document.getElementById("port"),
  user: document.getElementById("user"),
  pass: document.getElementById("pass"),
  pkey: document.getElementById("pkey"),
  phrase: document.getElementById("phrase"),
  groupPass: document.getElementById("group-pass"),
  groupKey: document.getElementById("group-key"),
  groupPhrase: document.getElementById("group-phrase"),
  btnConnect: document.getElementById("btn-connect"),
  btnDisconnect: document.getElementById("btn-disconnect"),
  btnUpload: document.getElementById("btn-upload"),
  btnNewfile: document.getElementById("btn-newfile"),
  btnMkdir: document.getElementById("btn-mkdir"),
  btnRefresh: document.getElementById("btn-refresh"),
  toolbarNormal: document.getElementById("toolbar-normal"),
  toolbarBatch: document.getElementById("toolbar-batch"),
  btnBatchDownload: document.getElementById("btn-batch-download"),
  btnBatchDelete: document.getElementById("btn-batch-delete"),
  btnClearSelection: document.getElementById("btn-clear-selection"),
  connStatus: document.getElementById("conn-status"),
  breadcrumb: document.getElementById("breadcrumb"),
  fileBody: document.getElementById("file-body"),
  fileTable: document.getElementById("file-table"),
  emptyState: document.getElementById("empty-state"),
  fileTree: document.getElementById("file-tree"),
  favList: document.getElementById("fav-list"),
  btnFavPath: document.getElementById("btn-fav-path"),
  contextMenu: document.getElementById("context-menu"),
  fileInput: document.getElementById("file-input"),
  dropZone: document.getElementById("drop-zone"),
  uploadToast: document.getElementById("upload-toast"),
  toastBar: document.getElementById("toast-bar-inner"),
  selectAll: document.getElementById("select-all"),
  statusText: document.getElementById("status-text"),
  statusSelected: document.getElementById("status-selected"),
  editorModal: document.getElementById("editor-modal"),
  editorFilename: document.getElementById("editor-filename"),
  editorContent: document.getElementById("editor-content"),
  btnEditorSave: document.getElementById("btn-editor-save"),
  btnEditorClose: document.getElementById("btn-editor-close"),
  nameModal: document.getElementById("name-modal"),
  nameInput: document.getElementById("name-input"),
  nameModalTitle: document.getElementById("name-modal-title"),
  btnNameConfirm: document.getElementById("btn-name-confirm"),
  btnNameCancel: document.getElementById("btn-name-cancel"),
  previewModal: document.getElementById("preview-modal"),
  previewFilename: document.getElementById("preview-filename"),
  previewContent: document.getElementById("preview-content"),
  btnPreviewClose: document.getElementById("btn-preview-close"),
};

function setAuthType(type) {
  els.groupPass.classList.toggle("hidden", type !== "password");
  els.groupKey.classList.toggle("hidden", type !== "key");
  els.groupPhrase.classList.toggle("hidden", type !== "key");
}
document.querySelectorAll('input[name="auth"]').forEach((el) => {
  el.onchange = (e) => setAuthType(e.target.value);
});

function apiUrl(endpoint) {
  return "./api/sftp/" + endpoint;
}

const favKey = () => "sftp_favorites:" + JSON.stringify(state.connInfo);
function getFavs() {
  try {
    return JSON.parse(localStorage.getItem(favKey()) || "[]");
  } catch (e) {
    return [];
  }
}
function setFavs(list) {
  localStorage.setItem(favKey(), JSON.stringify(list));
}
function addFav(path) {
  const list = getFavs();
  if (!list.includes(path)) {
    list.push(path);
    setFavs(list);
    renderFavs();
  }
}
function removeFav(path) {
  let list = getFavs();
  list = list.filter((p) => p !== path);
  setFavs(list);
  renderFavs();
}
function renderFavs() {
  const list = getFavs();
  if (list.length === 0) {
    els.favList.innerHTML =
      '<div style="color:#64748b;font-size:11px;padding:6px 12px">暂无收藏</div>';
    return;
  }
  els.favList.innerHTML = list
    .map((p) => {
      const name = p === "/" ? "/" : p.split("/").pop();
      return (
        '<div class="fav-item" data-path="' +
        escapeHtml(p) +
        '" style="display:flex;align-items:center;gap:4px;padding:4px 10px;cursor:pointer;font-size:12px;color:#cbd5e1">' +
        '<span style="font-size:10px">⭐</span>' +
        '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
        escapeHtml(name) +
        "</span>" +
        '<span class="fav-remove" style="color:#64748b;font-size:11px;padding:0 4px;border-radius:3px">✕</span>' +
        "</div>"
      );
    })
    .join("");
  els.favList.querySelectorAll(".fav-item").forEach((el) => {
    el.onclick = (e) => {
      if (e.target.classList.contains("fav-remove")) {
        removeFav(el.dataset.path);
      } else {
        loadList(el.dataset.path);
      }
    };
  });
}

// iframe 模式下彻底禁用行选中高亮，避免视觉穿透
if (window.parent !== window) {
  const style = document.createElement("style");
  style.textContent =
    ".file-list tr.selected td { background: transparent !important; }";
  document.head.appendChild(style);
}

function isTextFile(name) {
  const ext = name.split(".").pop().toLowerCase();
  const textExts = [
    "txt",
    "py",
    "js",
    "json",
    "xml",
    "html",
    "htm",
    "css",
    "md",
    "sh",
    "bash",
    "yml",
    "yaml",
    "ini",
    "conf",
    "cfg",
    "log",
    "csv",
    "ts",
    "jsx",
    "tsx",
    "vue",
    "php",
    "rb",
    "go",
    "java",
    "c",
    "cpp",
    "h",
    "cs",
    "sql",
    "properties",
    "env",
    "gitignore",
    "dockerfile",
    "cmake",
    "makefile",
    "gradle",
    "swift",
    "kt",
    "rs",
    "lua",
    "pl",
    "r",
    "m",
    "scala",
    "groovy",
    "dart",
    "ps1",
    "bat",
    "cmd",
    "vbs",
    "jsp",
    "asp",
    "aspx",
    "cshtml",
    "less",
    "sass",
    "scss",
    "styl",
    "coffee",
    "tsv",
    "svg",
    "atom",
    "rss",
    "wsdl",
    "xsd",
    "xsl",
    "xslt",
    "dtd",
    "toml",
    "lock",
    "editorconfig",
  ];
  return textExts.includes(ext);
}

async function request(endpoint, data) {
  const id = state.sessionId;
  last = Date.now();
  const res = await fetch(apiUrl(endpoint), {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(id ? { Authorization: "Bearer " + id } : {}),
    },
    body: JSON.stringify(data),
  });
  const result = await res.json();
  if (id !== state.sessionId) throw Error("会话已切换");
  if (res.status === 401) {
    if (!editing) reset();
    else state.expired = true;
    notify("会话已过期，请重新连接");
  }
  return result;
}
const apiPost = request,
  apiGet = (endpoint, params) =>
    request(endpoint + "?" + new URLSearchParams(params));
async function doConnect() {
  const host = els.host.value.trim();
  const port = els.port.value.trim() || "22";
  const user = els.user.value.trim();
  const auth = document.querySelector('input[name="auth"]:checked').value;
  const pass = els.pass.value;
  const pkey = els.pkey.value.trim();
  const phrase = els.phrase.value;
  if (!host || !user) return notify("请填写主机和用户名");
  if (auth === "password" && !pass) return notify("请填写密码");
  if (auth === "key" && !pkey) return notify("请填写私钥");

  els.btnConnect.disabled = true;
  els.btnConnect.textContent = "连接中...";
  try {
    const key = "sftp_host:" + host + ":" + port;
    const info = {
      hostname: host,
      port,
      username: user,
      password: auth === "password" ? pass : "",
      privatekey: auth === "key" ? pkey : "",
      passphrase: auth === "key" ? phrase : "",
      fingerprint: localStorage.getItem(key),
    };
    let data = await request("connect", info);
    if (data.fingerprint) {
      if (info.fingerprint)
        return notify("主机指纹已变化，连接已停止。请联系管理员核实。");
      if (
        !confirm(
          "首次连接 " +
            host +
            ":" +
            port +
            "，请向管理员核对指纹后确认信任：\n" +
            data.fingerprint,
        )
      )
        return;
      info.fingerprint = data.fingerprint;
      data = await request("connect", info);
    }
    if (!data.success) return notify(data.error);
    localStorage.setItem(key, info.fingerprint);
    localStorage.setItem(
      "sftp_form",
      JSON.stringify({ host, port, user, auth }),
    );
    els.pass.value = els.pkey.value = els.phrase.value = "";
    state.sessionId = data.sessionId;
    state.connInfo = { host, port, user };
    state.currentPath = "/";
    els.modal.classList.add("hidden");
    els.app.classList.remove("hidden");

    renderFavs();
    document.title = user + "@" + host + " · LiteSSH";
    updateStatus(true);
    $("file-tab").disabled = data.files === false;
    shell.start();
    if (data.files !== false) await loadList(data.home || "/");
  } catch (e) {
    notify("请求出错: " + e.message);
  } finally {
    els.btnConnect.disabled = false;
    els.btnConnect.textContent = "连接";
  }
}

const shell = createTerminal(
  () => request("terminal-ticket", {}),
  () => (last = Date.now()),
);
async function doDisconnect() {
  if (uploads.busy() && !confirm("断开将取消上传，继续吗？")) return;
  uploads.stop();
  try {
    await request("disconnect", {});
  } finally {
    reset();
  }
}
function reset() {
  shell.stop();
  recent.length = historyRows.length = 0;
  $("recent").replaceChildren();
  $("records").close();
  $("confirm").close();
  seq++;
  clip = null;
  $("paste").hidden = true;
  state.treeChildren = {};
  $("filter").value = "";
  $("upload-toast").style.display = "none";
  document.title = "LiteSSH";
  hideContextMenu();
  closePreview();
  hideNameModal();
  state.sessionId = null;
  state.currentPath = "/";
  state.selected = null;
  state.selectedNames.clear();
  state.entries = [];
  els.app.classList.add("hidden");
  els.modal.classList.remove("hidden");
  updateStatus(false);
  els.fileBody.innerHTML = "";
  els.breadcrumb.innerHTML = "";
  updateToolbar();
}

function updateStatus(connected) {
  if (connected) {
    els.connStatus.textContent = `已连接 ${state.connInfo.user}@${state.connInfo.host}:${state.connInfo.port}`;
    els.connStatus.classList.add("connected");
  } else {
    els.connStatus.textContent = "未连接";
    els.connStatus.classList.remove("connected");
  }
}

async function loadList(dirPath) {
  if (!state.sessionId) return;

  const n = ++seq;
  try {
    const data = await apiGet("list", { path: dirPath });
    if (n !== seq) return;
    if (!data.success) return notify(data.error);
    if (state.currentPath !== dirPath) $("filter").value = "";
    page = 0;
    state.selected = null;
    state.currentPath = data.path;
    remember(data.path);
    state.entries = data.entries || [];
    state.selectedNames.clear();
    const dirs = data.entries
      .filter((e) => e.type === "directory")
      .map((d) => ({
        name: d.name,
        path: data.path === "/" ? "/" + d.name : data.path + "/" + d.name,
      }));
    state.treeChildren = { [data.path]: dirs };
    sortEntries();
    renderBreadcrumb(data.path);
    renderFiles(state.entries);
    buildTree();
    updateToolbar();
    updateStatusBar();
    els.selectAll.checked = false;
  } catch (e) {
    notify(e.message);
  }
}

function renderBreadcrumb(dirPath) {
  const parts = dirPath.split("/").filter(Boolean);
  let html = '<span class="crumb" data-path="/">/</span>';
  let acc = "";
  parts.forEach((p, i) => {
    acc += "/" + p;
    html +=
      '<span class="crumb-sep">/</span><span class="crumb" data-path="' +
      escapeHtml(acc) +
      '">' +
      escapeHtml(p) +
      "</span>";
  });
  els.breadcrumb.innerHTML = html;
  els.breadcrumb.querySelectorAll(".crumb").forEach((el) => {
    el.onclick = () => loadList(el.dataset.path);
  });
}

function octalToRwx(octal) {
  const map = ["---", "--x", "-w-", "-wx", "r--", "r-x", "rw-", "rwx"];
  const s = String(octal);
  const digits = s.match(/[0-7]/g) || [];
  const triplet = digits.slice(-3).map(Number);
  if (triplet.length !== 3) return s;
  return triplet.map((d) => map[d]).join("");
}

function formatSize(size) {
  if (size < 1024) return size + " B";
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + " KB";
  if (size < 1024 * 1024 * 1024) return (size / 1024 / 1024).toFixed(1) + " MB";
  return (size / 1024 / 1024 / 1024).toFixed(1) + " GB";
}
function formatTime(ts) {
  if (!ts) return "-";
  const d = new Date(ts);
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0") +
    " " +
    String(d.getHours()).padStart(2, "0") +
    ":" +
    String(d.getMinutes()).padStart(2, "0")
  );
}

const collator = new Intl.Collator("zh-CN", { numeric: true });
function sortEntries() {
  const { field, dir } = state.sort;
  const mult = dir === "asc" ? 1 : -1;
  state.entries.sort((a, b) => {
    if ((a.type === "directory") !== (b.type === "directory"))
      return a.type === "directory" ? -1 : 1;
    if (field === "size") return mult * (a.size - b.size);
    if (field === "time")
      return mult * ((a.modifyTime || 0) - (b.modifyTime || 0));
    return mult * collator.compare(a.name, b.name);
  });
  document.querySelectorAll(".file-list th.sortable").forEach((th) => {
    th.classList.remove("sort-asc", "sort-desc");
    if (th.dataset.sort === field)
      th.classList.add(dir === "asc" ? "sort-asc" : "sort-desc");
  });
}

function toggleSort(field) {
  if (state.sort.field === field) {
    state.sort.dir = state.sort.dir === "asc" ? "desc" : "asc";
  } else {
    state.sort.field = field;
    state.sort.dir = "asc";
  }
  sortEntries();
  renderFiles(state.entries);
}

function doNewFile() {
  showNameModal("file");
}

function filtered() {
  return state.entries.filter(
    (e) =>
      ($("dots").checked || !e.name.startsWith(".")) &&
      e.name.toLowerCase().includes($("filter").value.toLowerCase()),
  );
}
function renderFiles() {
  const all = filtered(),
    pages = Math.max(1, Math.ceil(all.length / 200));
  page = Math.min(page, pages - 1);
  const entries = all.slice(page * 200, page * 200 + 200);
  $("page").textContent = page + 1 + " / " + pages + " · " + all.length + " 项";
  $("next").disabled = page + 1 === pages;
  $("prev").disabled = page === 0;
  els.selectAll.checked =
    entries.length > 0 && entries.every((e) => state.selectedNames.has(e.name));
  els.fileBody.replaceChildren();
  if (!entries || entries.length === 0) {
    els.fileTable.classList.add("hidden");
    els.emptyState.classList.remove("hidden");
    return;
  }
  els.fileTable.classList.remove("hidden");
  els.emptyState.classList.add("hidden");
  let html = "";
  if (state.currentPath !== "/") {
    html +=
      '<tr data-name=".." data-type="directory"><td class="col-check"></td><td class="col-name"><span class="icon">&#x1F4C1;</span><span>..</span></td><td class="col-perm"></td><td class="col-size"></td><td class="col-time"></td></tr>';
  }
  entries.forEach((ent) => {
    const icon = ent.type === "directory" ? "&#x1F4C1;" : "&#x1F4C4;";
    const checked = state.selectedNames.has(ent.name) ? "checked" : "";
    html +=
      '<tr data-name="' +
      escapeHtml(ent.name) +
      '" data-type="' +
      ent.type +
      '">' +
      '<td class="col-check"><input type="checkbox" class="row-check" data-name="' +
      escapeHtml(ent.name) +
      '" ' +
      checked +
      "></td>" +
      '<td class="col-name"><span class="icon">' +
      icon +
      "</span><span>" +
      escapeHtml(ent.name) +
      "</span></td>" +
      '<td class="col-perm">' +
      octalToRwx(ent.permissions || "") +
      "</td>" +
      '<td class="col-size">' +
      (ent.type === "directory" ? "-" : formatSize(ent.size)) +
      "</td>" +
      '<td class="col-time">' +
      formatTime(ent.modifyTime) +
      "</td>" +
      "</tr>";
  });
  els.fileBody.innerHTML = html;
  bindRowEvents();
}

function bindRowEvents() {
  els.fileBody.querySelectorAll("tr").forEach((row) => {
    const name = row.dataset.name;
    const type = row.dataset.type;
    const checkbox = row.querySelector(".row-check");

    if (checkbox) {
      checkbox.onclick = (e) => {
        e.stopPropagation();
        toggleSelection(name, checkbox.checked);
      };
    }

    row.onclick = (e) => {
      if (e.target.tagName === "INPUT") return;
      if (e.detail >= 2) return;
      if (name === "..") {
        const parent =
          state.currentPath.split("/").slice(0, -1).join("/") || "/";
        loadList(parent);
        return;
      }
      // iframe 模式下不渲染蓝色选中条，避免视觉穿透感
      {
        els.fileBody
          .querySelectorAll("tr")
          .forEach((r) => r.classList.remove("selected"));
        row.classList.add("selected");
      }
      state.selected = { name, type };
    };

    row.ondblclick = () => {
      if (name === "..") return;
      els.fileBody
        .querySelectorAll("tr")
        .forEach((r) => r.classList.remove("selected"));
      state.selected = null;
      if (type === "file" && isPreviewable(name)) {
        state.selected = { name, type };
        showPreview();
        return;
      }
      if (type === "directory") {
        const newPath =
          state.currentPath === "/"
            ? "/" + name
            : state.currentPath + "/" + name;
        loadList(newPath);
      }
    };

    row.oncontextmenu = (e) => {
      e.preventDefault();
      if (name !== "..") {
        els.fileBody
          .querySelectorAll("tr")
          .forEach((r) => r.classList.remove("selected"));
        row.classList.add("selected");
        state.selected = { name, type };
        showContextMenu("file", e.clientX, e.clientY);
      }
    };
  });
}

function toggleSelection(name, checked) {
  if (checked) state.selectedNames.add(name);
  else state.selectedNames.delete(name);
  updateToolbar();
  updateStatusBar();
  const allRows = els.fileBody.querySelectorAll(
    'tr[data-name]:not([data-name=".."])',
  );
  const checkedRows = els.fileBody.querySelectorAll(".row-check:checked");
  els.selectAll.checked =
    allRows.length > 0 && allRows.length === checkedRows.length;
}

function updateToolbar() {
  if (state.selectedNames.size > 0) {
    els.toolbarNormal.classList.add("hidden");
    els.toolbarBatch.classList.remove("hidden");
  } else {
    els.toolbarNormal.classList.remove("hidden");
    els.toolbarBatch.classList.add("hidden");
  }
}

function updateStatusBar() {
  const total = state.entries.length;
  const selected = state.selectedNames.size;
  const files = state.entries.filter((e) => e.type !== "directory").length;
  const dirs = state.entries.filter((e) => e.type === "directory").length;
  els.statusText.textContent = `共 ${total} 个项目 (${files} 个文件, ${dirs} 个文件夹)`;
  els.statusSelected.textContent =
    selected > 0 ? `已选 ${selected} 个` : "已选 0 个";
}

els.selectAll.onchange = () => {
  const checked = els.selectAll.checked;
  els.fileBody.querySelectorAll(".row-check").forEach((cb) => {
    const name = cb.dataset.name;
    cb.checked = checked;
    if (checked) state.selectedNames.add(name);
    else state.selectedNames.delete(name);
  });
  updateToolbar();
  updateStatusBar();
};

function showContextMenu(mode, x, y) {
  const menu = els.contextMenu;
  menu.querySelectorAll(".menu-item").forEach((item) => {
    const action = item.dataset.action;
    if (mode === "blank") {
      item.style.display =
        action === "newfile" || action === "newfolder" ? "flex" : "none";
    } else {
      item.style.display =
        action === "newfile" || action === "newfolder" ? "none" : "flex";
    }
  });
  if (mode !== "blank") {
    const editItem = menu.querySelector('[data-action="edit"]');
    if (editItem) {
      editItem.style.display =
        state.selected &&
        state.selected.type === "file" &&
        isTextFile(state.selected.name)
          ? "flex"
          : "none";
    }
    const previewItem = menu.querySelector('[data-action="preview"]');
    if (previewItem) {
      previewItem.style.display =
        state.selected &&
        state.selected.type === "file" &&
        isPreviewable(state.selected.name)
          ? "flex"
          : "none";
    }
  }
  const sepNew = document.getElementById("menu-sep-new");
  if (sepNew) sepNew.style.display = mode === "blank" ? "block" : "none";
  menu.style.display = "block";
  menu.style.left = Math.min(x, window.innerWidth - menu.offsetWidth) + "px";
  menu.style.top = Math.min(y, window.innerHeight - menu.offsetHeight) + "px";
}
function hideContextMenu() {
  els.contextMenu.style.display = "none";
}

async function deleteNames(names) {
  if (!names.length) return;
  const items = names.map((name) => ({ path: join(state.currentPath, name) }));
  const dialog = $("confirm");
  dialog.querySelector("pre").textContent =
    "将永久删除以下 " +
    items.length +
    " 项及其内容：\n" +
    items.map((i) => i.path).join("\n");
  dialog.returnValue = "";
  dialog.showModal();
  await new Promise((resolve) => (dialog.onclose = resolve));
  if (dialog.returnValue !== "delete") return;
  const res = await request("remove", { items });
  notify(
    res.errors
      ? "成功 " +
          res.deleted +
          "，失败 " +
          res.errors.length +
          "\n" +
          res.errors.map((e) => e.path + " " + e.error).join("\n")
      : res.error,
  );
  loadList(state.currentPath);
}
const doDelete = () => deleteNames([state.selected.name]),
  doBatchDelete = () => deleteNames([...state.selectedNames]);
async function download(names) {
  const files = names.map((name) => join(state.currentPath, name));
  const result = await request("ticket", {
    files,
    zip:
      files.length > 1 ||
      state.entries.find((e) => e.name === names[0])?.type === "directory",
  });
  if (!result.success) return notify(result.error);
  record(
    "已提交浏览器下载 · " +
      names.slice(0, 3).join("、") +
      "（" +
      names.length +
      " 项）",
  );
  const a = document.createElement("a");
  a.href = apiUrl("download/" + result.key);
  a.download = "";
  a.click();
}
const doBatchDownload = () => download([...state.selectedNames]);
function startRename() {
  if (!state.selected) return;
  const name = state.selected.name;
  const row = els.fileBody.querySelector("tr.selected");
  if (!row) return;
  const nameCell = row.querySelector(".col-name");
  const iconSpan = nameCell.querySelector(".icon");
  const input = document.createElement("input");
  input.type = "text";
  input.value = name;
  input.style.cssText =
    "background:#0f172a;border:1px solid #38bdf8;color:#e2e8f0;border-radius:4px;padding:2px 6px;font-size:13px;font-family:inherit;outline:none;width:100%;";
  nameCell.innerHTML = "";
  nameCell.appendChild(iconSpan);
  nameCell.appendChild(input);
  input.focus();
  input.select();
  let finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    nameCell.innerHTML = "";
    nameCell.appendChild(iconSpan);
    const textSpan = document.createElement("span");
    textSpan.textContent = name;
    nameCell.appendChild(textSpan);
  }
  input.onkeydown = async (e) => {
    if (e.key === "Escape") {
      finish();
    } else if (e.key === "Enter") {
      const newName = input.value.trim();
      if (valid(newName) && newName !== name) {
        const oldPath =
          state.currentPath === "/"
            ? "/" + name
            : state.currentPath + "/" + name;
        const newPath =
          state.currentPath === "/"
            ? "/" + newName
            : state.currentPath + "/" + newName;
        const res = await apiPost("rename", { oldPath, newPath });
        if (res.success) {
          loadList(state.currentPath);
        } else {
          notify("重命名失败: " + res.error);
        }
      }
      finish();
    }
  };
  input.onblur = () => {
    finish();
  };
}

async function doMove() {
  if (!state.selected) return;
  const name = state.selected.name;
  let destDir = prompt("移动到目录路径:", state.currentPath);
  if (!destDir || destDir.trim() === state.currentPath) return;
  destDir = destDir.trim();
  if (!destDir.startsWith("/")) destDir = "/" + destDir;
  const oldPath =
    state.currentPath === "/" ? "/" + name : state.currentPath + "/" + name;
  const newPath = destDir === "/" ? "/" + name : destDir + "/" + name;
  const res = await apiPost("rename", { oldPath, newPath });
  if (res.success) {
    loadList(state.currentPath);
  } else {
    notify("移动失败: " + res.error);
  }
}

function doMkdir() {
  showNameModal("folder");
}

let editing = null,
  preview = null,
  previewSeq = 0;
async function showEditor() {
  const name = state.selected.name,
    path = join(state.currentPath, name);
  const current = (editing = { path });
  els.editorFilename.textContent = name + " · 加载中";
  els.editorModal.classList.remove("hidden");
  els.btnEditorSave.disabled = true;
  try {
    const r = await apiGet("read-text", { path });
    if (current !== editing) return;
    if (!r.success) throw Error(r.error);
    current.version = r.version;
    current.crlf = r.content.includes("\r\n");
    current.view = editor(els.editorContent, name, r.content);
    current.initial = current.view.state.doc;
    els.editorFilename.textContent = name;
    els.btnEditorSave.disabled = false;
    current.view.focus();
  } catch (e) {
    if (current === editing) {
      closeEditor();
      notify(e.message);
    }
  }
}
function dirty() {
  return editing?.view && !editing.view.state.doc.eq(editing.initial);
}
async function saveEditor() {
  if (!dirty() || els.btnEditorSave.disabled) return;
  const doc = editing.view.state.doc;
  els.btnEditorSave.disabled = els.btnEditorClose.disabled = true;
  const content = doc.toString().replaceAll("\n", editing.crlf ? "\r\n" : "\n");
  try {
    const r = await request("write-text", {
      path: editing.path,
      version: editing.version,
      content,
    });
    if (!r.success) return notify(r.error);
    editing.version = r.version;
    editing.initial = doc;
    notify("文件已保存");
    loadList(state.currentPath);
  } finally {
    els.btnEditorSave.disabled = els.btnEditorClose.disabled = false;
  }
}
function closeEditor() {
  if (
    els.btnEditorClose.disabled ||
    (dirty() && !confirm("放弃未保存的修改？"))
  )
    return;
  editing?.view?.destroy();
  editing = null;
  els.editorModal.classList.add("hidden");
  if (state.expired) {
    state.expired = false;
    reset();
  }
}
window.onbeforeunload = (e) => {
  if (dirty() || uploads.busy()) {
    e.preventDefault();
    e.returnValue = "";
  }
};
let nameModalMode = "file";
function showNameModal(mode) {
  nameModalMode = mode;
  els.nameModalTitle.textContent = mode === "file" ? "新建文件" : "新建文件夹";
  els.nameInput.value = "";
  els.nameModal.classList.remove("hidden");
  setTimeout(() => els.nameInput.focus(), 50);
}
function hideNameModal() {
  els.nameModal.classList.add("hidden");
}
async function confirmName() {
  const name = els.nameInput.value.trim();
  if (!valid(name)) return notify("名称无效");
  hideNameModal();
  if (nameModalMode === "file") {
    const filePath =
      state.currentPath === "/" ? "/" + name : state.currentPath + "/" + name;
    const res = await apiPost("create-file", { path: filePath });
    if (res.success) loadList(state.currentPath);
    else notify("创建失败: " + res.error);
  } else {
    const dirPath =
      state.currentPath === "/" ? "/" + name : state.currentPath + "/" + name;
    const res = await apiPost("mkdir", { path: dirPath });
    if (res.success) loadList(state.currentPath);
    else notify("创建失败: " + res.error);
  }
}

function isPreviewable(name) {
  const ext = name.split(".").pop().toLowerCase();
  const imgExts = ["jpg", "jpeg", "png", "gif", "bmp", "webp", "svg", "ico"];
  const textExts = [
    "txt",
    "py",
    "js",
    "json",
    "xml",
    "html",
    "htm",
    "css",
    "md",
    "sh",
    "bash",
    "yml",
    "yaml",
    "ini",
    "conf",
    "cfg",
    "log",
    "csv",
    "ts",
    "jsx",
    "tsx",
    "vue",
    "php",
    "rb",
    "go",
    "java",
    "c",
    "cpp",
    "h",
    "cs",
    "sql",
    "properties",
    "env",
    "dockerfile",
    "gradle",
    "swift",
    "kt",
    "rs",
    "lua",
    "pl",
    "r",
    "scala",
    "groovy",
    "dart",
    "ps1",
    "bat",
    "cmd",
    "vbs",
    "jsp",
    "asp",
    "aspx",
    "less",
    "sass",
    "scss",
    "coffee",
    "atom",
    "rss",
    "wsdl",
    "xsd",
    "xsl",
    "xslt",
    "dtd",
    "toml",
  ];
  return imgExts.includes(ext) || textExts.includes(ext);
}

async function showPreview() {
  const n = ++previewSeq,
    name = state.selected.name,
    path = join(state.currentPath, name);
  els.previewFilename.textContent = name;
  els.previewModal.classList.remove("hidden");
  els.previewContent.textContent = "加载中…";
  const image = /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i.test(name);
  if (
    image &&
    state.entries.find((e) => e.name === name).size > 10 * 1024 * 1024
  ) {
    els.previewContent.textContent = "图片超过 10 MB，请下载查看";
    return;
  }
  const r = image
    ? await request("ticket", { files: [path] })
    : await apiGet("read-text", { path, preview: 1 });
  if (n !== previewSeq) return;
  if (!r.success) {
    els.previewContent.textContent = r.error;
    return;
  }
  els.previewContent.replaceChildren();
  if (image) {
    const img = new Image();
    img.src = apiUrl("download/" + r.key);
    els.previewContent.append(img);
  } else {
    if (r.tail) els.previewFilename.textContent += " · 日志末尾最多 1000 行";
    preview = editor(els.previewContent, name, r.content, true);
  }
}
function closePreview() {
  previewSeq++;
  preview?.destroy();
  preview = null;
  els.previewModal.classList.add("hidden");
  els.previewContent.innerHTML = "";
}

function buildTree() {
  const dirs = state.treeChildren[state.currentPath] || [];
  let html = "";
  if (state.currentPath !== "/") {
    const parent = state.currentPath.split("/").slice(0, -1).join("/") || "/";
    html +=
      '<div class="tree-item" data-path="' +
      escapeHtml(parent) +
      '"><span class="icon">&#x2191;</span><span class="name">..</span></div>';
  }
  html +=
    '<div class="tree-item active" data-path="' +
    escapeHtml(state.currentPath) +
    '"><span class="icon">&#x1F4C1;</span><span class="name">' +
    (state.currentPath === "/"
      ? "/"
      : escapeHtml(state.currentPath.split("/").pop())) +
    "</span></div>";
  dirs.slice(0, 200).forEach((d) => {
    html +=
      '<div class="tree-item" data-path="' +
      escapeHtml(d.path) +
      '" style="padding-left:28px"><span class="icon">&#x1F4C1;</span><span class="name">' +
      escapeHtml(d.name) +
      "</span></div>";
  });
  els.fileTree.innerHTML = html;
  els.fileTree.querySelectorAll(".tree-item").forEach((item) => {
    item.onclick = () => {
      loadList(item.dataset.path);
    };
  });
}

const uploads = uploader({
  record,
  state,
  endpoint: apiUrl,
  post: request,
  refresh: loadList,
  notify,
});
const doUpload = (files) => uploads.start(files);
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML.replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
$("connect-form").onsubmit = (e) => {
  e.preventDefault();
  doConnect();
};
$("folder").onchange = (e) => {
  doUpload(e.target.files);
  e.target.value = "";
};
$("send-folder").onclick = () => $("folder").click();
$("filter").oninput = $("dots").onchange = () => {
  page = 0;
  state.selected = null;
  els.btnClearSelection.click();
};
$("prev").onclick = () => {
  page--;
  state.selected = null;
  renderFiles();
};
$("next").onclick = () => {
  page++;
  state.selected = null;
  renderFiles();
};
els.btnDisconnect.onclick = doDisconnect;
els.btnRefresh.onclick = () => loadList(state.currentPath);
els.btnMkdir.onclick = doMkdir;
els.btnUpload.onclick = () => els.fileInput.click();
els.fileInput.onchange = (e) => {
  doUpload(e.target.files);
  e.target.value = "";
};
els.btnBatchDelete.onclick = doBatchDelete;
els.btnBatchDownload.onclick = doBatchDownload;
els.btnClearSelection.onclick = () => {
  state.selectedNames.clear();
  renderFiles(state.entries);
  updateToolbar();
  updateStatusBar();
  els.selectAll.checked = false;
};
els.btnEditorSave.onclick = saveEditor;
els.btnEditorClose.onclick = closeEditor;
els.btnPreviewClose.onclick = closePreview;
els.btnNewfile.onclick = doNewFile;
els.btnFavPath.onclick = () => {
  if (state.currentPath) addFav(state.currentPath);
};
els.btnNameConfirm.onclick = confirmName;
els.btnNameCancel.onclick = hideNameModal;
els.nameInput.onkeydown = (e) => {
  if (e.key === "Enter") confirmName();
  if (e.key === "Escape") hideNameModal();
};

document.querySelectorAll(".file-list th.sortable").forEach((th) => {
  th.onclick = () => toggleSort(th.dataset.sort);
});

document.addEventListener("keydown", (e) => {
  if (els.app.classList.contains("shell-active")) return;
  if (editing && (e.ctrlKey || e.metaKey) && e.key === "s") {
    e.preventDefault();
    saveEditor();
    return;
  }
  if (
    e.target.closest("input,textarea,[contenteditable],dialog") ||
    document.querySelector(".modal-overlay:not(.hidden),dialog[open]")
  )
    return;
  if (e.key === "Delete" && (state.selectedNames.size || state.selected)) {
    e.preventDefault();
    state.selectedNames.size ? doBatchDelete() : doDelete();
  }
  if (e.key === "F2" && state.selected) {
    e.preventDefault();
    startRename();
  }
  if ((e.ctrlKey || e.metaKey) && e.key === "a") {
    e.preventDefault();
    els.selectAll.checked = true;
    els.selectAll.onchange();
  }
});
$("paste").onclick = async () => {
  if (!clip) return;
  let newPath = join(state.currentPath, clip.name);
  if (newPath === clip.oldPath) {
    const name = prompt("新名称", clip.name);
    if (!valid(name)) return;
    newPath = join(state.currentPath, name);
  }
  const r = await request(clip.action, { oldPath: clip.oldPath, newPath });
  if (!r.success) return notify(r.error);
  clip = null;
  $("paste").hidden = true;
  loadList(state.currentPath);
};
document.addEventListener("click", hideContextMenu);
els.contextMenu.querySelectorAll(".menu-item").forEach((item) => {
  item.onclick = (e) => {
    e.stopPropagation();
    const action = item.dataset.action;

    if (action === "download") download([state.selected.name]);
    if (action === "cut" || action === "copy") {
      const name = state.selected.name;
      clip = {
        name,
        oldPath: join(state.currentPath, name),
        action: action === "cut" ? "rename" : "copy",
      };
      $("paste").hidden = false;
    }
    if (action === "chmod") {
      const file = state.selected.name,
        mode = prompt(
          "权限（如 644）",
          state.entries.find((e) => e.name === file).permissions.slice(-3),
        );
      if (mode)
        request("chmod", { path: join(state.currentPath, file), mode }).then(
          (r) => (r.success ? loadList(state.currentPath) : notify(r.error)),
        );
    }
    if (action === "delete") doDelete();
    if (action === "rename") startRename();
    if (action === "move") doMove();
    if (action === "edit") showEditor();
    if (action === "preview") showPreview();
    if (action === "newfolder") doMkdir();
    if (action === "newfile") doNewFile();
    hideContextMenu();
  };
});

els.dropZone.ondragover = (e) => {
  e.preventDefault();
  els.dropZone.classList.add("dragover");
};
els.dropZone.ondragleave = () => els.dropZone.classList.remove("dragover");
els.dropZone.ondrop = (e) => {
  e.preventDefault();
  els.dropZone.classList.remove("dragover");
  doUpload(e.dataTransfer.files);
};
els.dropZone.oncontextmenu = (e) => {
  if (e.target.closest("tr")) return;
  e.preventDefault();
  state.selected = null;
  showContextMenu("blank", e.clientX, e.clientY);
};

try {
  const saved = JSON.parse(localStorage.getItem("sftp_form") || "{}");
  const params = new URLSearchParams(location.hash.slice(1));
  if (location.hash)
    history.replaceState(null, "", location.pathname + location.search);
  for (const key of ["host", "port", "user"])
    els[key].value = params.get(key) || saved[key] || els[key].value;
  const auth =
    (params.get("auth") || saved.auth) === "key" ? "key" : "password";
  document.querySelector('input[value="' + auth + '"]').checked = true;
  setAuthType(auth);
} catch {}
setInterval(() => {
  if (
    state.sessionId &&
    Date.now() - last > 28 * 60000 &&
    Date.now() - last < 29 * 60000
  )
    notify("会话即将过期，刷新目录可延长会话");
}, 60000);
