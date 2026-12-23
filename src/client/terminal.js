import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

export function createTerminal(ticket, activity) {
  const $ = (id) => document.getElementById(id);
  const host = $("terminal"),
    status = $("shell-status");
  let term,
    fit,
    socket,
    generation = 0,
    ready = false;
  function size() {
    if (!term || !host.clientWidth || !host.clientHeight) return;
    fit.fit();
    if (socket?.readyState === 1)
      socket.send(JSON.stringify({ cols: term.cols, rows: term.rows }));
  }
  new ResizeObserver(size).observe(host);
  function stop() {
    generation++;
    ready = false;
    socket?.close();
    socket = null;
    term?.dispose();
    term = null;
    host.replaceChildren();
  }
  function select(shell) {
    $("app").classList.toggle("shell-active", shell);
    $("shell-tab").setAttribute("aria-pressed", shell);
    $("file-tab").setAttribute("aria-pressed", !shell);
    if (shell) {
      size();
      term?.focus();
    }
  }
  async function start() {
    stop();
    const run = generation;
    select(true);
    $("retry-shell").hidden = true;
    status.textContent = "正在打开终端…";
    term = new Terminal({
      cursorBlink: true,
      fontSize: 15,
      lineHeight: 1.22,
      scrollback: 5000,
      fontFamily: "Menlo, Consolas, monospace",
      theme: {
        background: "#080f1e",
        foreground: "#dbeafe",
        cursor: "#38bdf8",
      },
    });
    fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    size();
    const ended = (message) => {
      if (run !== generation) return;
      ready = false;
      status.textContent = message;
      $("retry-shell").hidden = false;
    };
    try {
      const r = await ticket();
      if (run !== generation) return;
      if (!r.success) return ended(r.error);
      const url = new URL("./api/terminal", location.href);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const ws = (socket = new WebSocket(url));
      ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        if (run === generation)
          ws.send(
            JSON.stringify({ key: r.key, cols: term.cols, rows: term.rows }),
          );
      };
      ws.onmessage = (e) => {
        if (run !== generation) return;
        if (e.data === "ready") {
          ready = true;
          status.textContent = "已连接";
          size();
          term.focus();
        } else if (e.data instanceof ArrayBuffer)
          term.write(new Uint8Array(e.data));
      };
      ws.onclose = (e) =>
        ended(
          e.code === 1000
            ? "终端已退出"
            : "终端不可用，请检查 SSH 权限和 WebSocket 代理",
        );
      term.onData((data) => {
        if (!ready || ws.readyState !== 1) return;
        activity();
        const bytes = new TextEncoder().encode(data);
        for (let i = 0; i < bytes.length; i += 32768)
          ws.send(bytes.subarray(i, i + 32768));
      });
    } catch (e) {
      ended(e.message);
    }
  }
  $("retry-shell").onclick = start;
  $("shell-tab").onclick = () => select(true);
  $("file-tab").onclick = () => select(false);
  return { start, stop };
}
