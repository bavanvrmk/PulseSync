"use strict";
const $ = (id) => document.getElementById(id);
let port = null,
  state = {},
  tab = "playback",
  dialogAction,
  offset = 0,
  busyUntil = 0,
  roomKey = "",
  sourceKey = "";
const queue = [];
function post(op, value, extra = {}) {
  const json = JSON.stringify({ op, value, ...extra });
  if (window.chrome?.webview) window.chrome.webview.postMessage(json);
  else if (port) port.postMessage(json);
  else queue.push(json);
}
const now = () => performance.now() + offset;
function publish(line) {
  if (line.startsWith("list ")) workspace.listFrame(line);
  else player.receive(line);
  if (state.role === "host") post("publish", line);
}
let coordinator = new VideoRoom(now, publish);
function request(line) {
  if (state.role === "guest") post("request", line);
  else if (state.role !== "joining") coordinator.input("self", line);
}
const player = new SharedPlayer(request, now);
const surround = new SurroundOutput(post);
function receive(data) {
  if (data.type === "pcm") {
    if (data.scope === state.scope) surround.block(data);
    return;
  }
  if (data.type === "state") {
    const changed =
      state.scope !== data.scope ||
      (state.role === "joining" && data.role === "guest");
    state = data;
    offset = data.clock - performance.now();
    if (changed) {
      workspace.newRoom();
      surround.flush();
      coordinator = new VideoRoom(now, publish);
      player.reset();
      if (tab === "youtube") player.enter();
    }
    render();
  } else if (data.type === "request" && state.role === "host") {
    if (!workspace.memberMessage(data.id, data.msg))
      coordinator.input(data.id, data.msg);
  } else if (data.type === "video" && state.role === "guest") {
    if (data.msg.startsWith("list ")) workspace.listFrame(data.msg);
    else if (!workspace.restoreMessage(data.msg)) player.receive(data.msg);
  }
}
if (window.chrome?.webview)
  window.chrome.webview.addEventListener("message", (e) => receive(e.data));
window.addEventListener("message", (e) => {
  if (e.source !== window && e.source !== null) return;
  if (e.data !== "PulseSync" || !e.ports[0] || port) return;
  port = e.ports[0];
  port.onmessage = (m) => receive(JSON.parse(m.data));
  while (queue.length) port.postMessage(queue.shift());
});
function tabs(name) {
  if (name === tab) return;
  if (tab === "youtube") {
    workspace.cancelImport?.();
    player.leave();
  }
  tab = name;
  for (const button of document.querySelectorAll("[data-tab]")) {
    const active = button.dataset.tab === name;
    button.classList.toggle("active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
    $(button.dataset.tab).hidden = !active;
  }
  $("title").textContent = {
    playback: "Playback studio",
    youtube: "YouTube sync",
    sessions: "Sessions",
    surround: "Surround studio",
    presets: "Room presets",
    settings: "Settings",
    about: "About PulseSync",
  }[name];
  $("crumb").textContent = ["settings", "about"].includes(name)
    ? "Application"
    : "Workspace";
  $("mobilePage").value = name;
  document.querySelector(".session").hidden = ["about", "settings"].includes(
    name,
  );
  window.scrollTo(0, 0);
  if (name === "youtube") player.enter();
  if (name === "sessions") post("refresh");
  if (name === "playback") draw();
  if (state.platform) render();
}
document
  .querySelectorAll("[data-tab]")
  .forEach((b) => (b.onclick = () => tabs(b.dataset.tab)));
function element(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
}
function empty(where, title, hint) {
  const d = element("div", "empty");
  d.append(element("strong", "", title), element("p", "", hint));
  where.append(d);
}
function row(where, icon, title, hint, control) {
  const r = element("div", "row"),
    body = element("div");
  body.append(element("strong", "", title), element("p", "", hint));
  r.append(element("span", "tile", icon), body, control);
  where.append(r);
}
function render() {
  surround.render(state);
  workspace.update();
  $("browse").hidden = state.role !== "local" || tab === "sessions";
  $("browse").textContent = state.rooms.length
    ? state.rooms.length + " nearby"
    : "Find sessions";
  $("platform").textContent = state.platform + " device";
  $("label").textContent = state.label;
  $("members").textContent =
    state.count + " device" + (state.count === 1 ? "" : "s");
  $("roomSub").textContent =
    state.role === "host"
      ? state.code
        ? "Private · " + state.code.match(/.{1,4}/g).join("-")
        : "Public · visible on your LAN"
      : state.role === "guest"
        ? "Connected on your LAN"
        : state.role === "joining"
          ? "Connecting…"
          : "On this device";
  $("hostBtn").hidden =
    state.role !== "local" && !(state.role === "host" && state.code);
  $("hostBtn").textContent =
    state.role === "host" ? "Copy code" : "＋ Host session";
  $("leave").hidden = state.role === "local";
  $("notice").textContent = state.note;
  $("permission").hidden = state.permission;
  $("legacy").hidden = state.platform !== "Windows";
  const n = state.sources.filter((s) => s.selected).length;
  $("selected").textContent =
    n + " selected source" + (n === 1 ? "" : "s") + " on this device";
  $("selectedCount").textContent = n + " selected";
  $("toggle").textContent = state.playing ? "Ⅱ　Pause all" : "▶　Play all";
  $("toggle").disabled =
    state.role === "joining" || (!n && state.role === "local");
  $("transport").textContent = state.playing ? "Playing" : "Ready to play";
  const rs = JSON.stringify(state.rooms) + state.role;
  if (rs !== roomKey) {
    roomKey = rs;
    const list = $("rooms");
    list.replaceChildren();
    if (!state.rooms.length)
      empty(
        list,
        "No nearby sessions yet",
        "Host a session on a device connected to the same Wi-Fi. This list updates automatically.",
      );
    for (const r of state.rooms) {
      const join = element("button", "", "Join");
      join.disabled = state.role !== "local";
      join.onclick = () => {
        if (r.locked) promptDialog(r);
        else post("join", r.id, { code: "" });
      };
      row(
        list,
        "◎",
        r.name,
        r.locked ? "Private · code required" : "Public session",
        join,
      );
    }
  }
  const ss = JSON.stringify(state.sources) + state.permission;
  if (ss !== sourceKey) {
    sourceKey = ss;
    const list = $("sources");
    list.replaceChildren();
    if (!state.sources.length)
      empty(
        list,
        state.permission ? "Waiting for media" : "Media access needed",
        state.permission
          ? "Start audio in a player with system media controls. Its session will appear here."
          : "Allow notification access for PulseSync to find and control active media sessions.",
      );
    for (const s of state.sources) {
      const label = element("label"),
        check = element("input");
      check.type = "checkbox";
      check.checked = s.selected;
      check.onchange = () => post("source", s.id, { selected: check.checked });
      label.append(check, document.createTextNode(" Sync"));
      row(list, "♫", s.title || s.name, s.name + " · " + s.status, label);
    }
  }
}
function promptDialog(room) {
  dialogAction = room;
  $("dialogTitle").textContent = room ? "Join " + room.name : "Host a session";
  $("dialogHint").textContent = room
    ? "Enter the code shown on the host device."
    : "Devices on your local network will find this session automatically.";
  $("privacy").hidden = !!room;
  $("codeLabel").hidden = !room;
  $("private").checked = workspace.settings.private;
  $("pin").value = "";
  $("pin").required = !!room;
  $("confirm").textContent = room ? "Join session" : "Start session";
  $("modal").showModal();
}
$("dialogForm").onsubmit = (e) => {
  e.preventDefault();
  if (dialogAction)
    post("join", dialogAction.id, { code: $("pin").value.trim() });
  else post("host", $("private").checked ? "private" : "public");
  $("modal").close();
};
$("cancel").onclick = () => $("modal").close();
$("hostBtn").onclick = () =>
  state.role === "host" ? post("copy") : promptDialog(null);
$("toggle").onclick = () => {
  if (performance.now() < busyUntil) return;
  busyUntil = performance.now() + 450;
  post("play", state.playing ? "pause" : "play");
};
$("browse").onclick = () => tabs("sessions");
$("leave").onclick = () => post("leave");
$("refresh").onclick = () => post("refresh");
$("permission").onclick = () => post("permission");
$("manualForm").onsubmit = (e) => {
  e.preventDefault();
  post("manual", $("invite").value.trim());
};
function draw() {
  const canvas = $("wave");
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const d = Math.min(devicePixelRatio, 2);
  canvas.width = w * d;
  canvas.height = h * d;
  const c = canvas.getContext("2d");
  c.scale(d, d);
  const start = w * (w < 420 ? 0.58 : 0.4);
  for (let j = 0; j < 54; j++) {
    const k = j / 53;
    c.beginPath();
    c.strokeStyle = "hsla(" + (158 + 36 * k) + ",64%,73%,.48)";
    for (let x = 0; x <= 1.005; x += 0.008) {
      const amp = Math.sin(x * Math.PI);
      const y =
        0.54 +
        amp *
          (0.28 * Math.sin(10 * x + 3.2 * k) +
            0.19 * Math.cos(12 * x - 3.8 * k) +
            0.24 * (k - 0.5));
      const px = start + (w - start) * x;
      if (!x) c.moveTo(px, h * y);
      else c.lineTo(px, h * y);
    }
    c.stroke();
  }
}
new ResizeObserver(draw).observe($("wave"));
const workspace = new Workspace();
tabs(workspace.settings.start);
post("ready");
