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
  if (window.reevedMac) window.reevedMac.send(json);
  else if (window.chrome?.webview) window.chrome.webview.postMessage(json);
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
const signals = new SignalDisplay();
let windowMinimized = false;
function visiblePlayer() { return !windowMinimized && !document.hidden && tab === "youtube"; }
function updatePlayerVisibility() {
  if (visiblePlayer() && !player.active) player.enter();
  else if (!visiblePlayer() && player.active) player.leave();
}
document.addEventListener("visibilitychange", updatePlayerVisibility);
let updateAction = "check";
$("updateAction").onclick = () => post(updateAction === "check" ? "updateCheck" : "updateInstall");
function receive(data) {
  if (data.type === "update") {
    updateAction = data.action;
    const button = $("updateAction");
    button.disabled = updateAction === "busy";
    button.textContent = updateAction === "install" ? "Install and reopen" : updateAction === "apk" ? "Install update" : updateAction === "store" ? "Open Google Play" : "Check for updates";
    $("updateStatus").textContent = data.text;
    return;
  }
  if (data.type === "windowVisibility") {
    windowMinimized = data.minimized;
    nearby.sync();
    updatePlayerVisibility();
    return;
  }
  if (data.type === "levels") { signals.receive(data); return; }
  if (data.type === "pcm") {
    if (data.scope === state.scope) surround.block(data);
    return;
  }
  if (data.type === "state") {
    const changed =
      state.scope !== data.scope ||
      (state.role === "joining" && data.role === "guest");
    const themeChanged = state.systemDark !== data.systemDark;
    state = data;
    nearby.update(data);
    if (themeChanged) workspace.applyTheme();
    offset = data.clock - performance.now();
    if (changed) {
      placement.clear();
      workspace.newRoom();
      surround.flush();
      coordinator = new VideoRoom(now, publish);
      player.reset();
      if (visiblePlayer()) player.enter();
    }
    render();
  } else if (data.type === "request" && state.role === "host") {
    if (!workspace.memberMessage(data.id, data.msg))
      coordinator.input(data.id, data.msg);
  } else if (data.type === "video" && state.role === "guest") {
    if (data.msg.startsWith("list ")) workspace.listFrame(data.msg);
    else if (!workspace.speakerFrame(data.msg) && !placement.receive(data.msg) && !workspace.restoreMessage(data.msg)) player.receive(data.msg);
  }
}
if (window.reevedMac) window.reevedMac.listen(receive);
else if (window.chrome?.webview)
  window.chrome.webview.addEventListener("message", (e) => receive(e.data));
window.addEventListener("message", (e) => {
  if (e.source !== window && e.source !== null) return;
  if (e.data !== "Reeved" || !e.ports[0] || port) return;
  port = e.ports[0];
  port.onmessage = (m) => receive(JSON.parse(m.data));
  while (queue.length) port.postMessage(queue.shift());
});
function positionDock() {
  const nav = document.querySelector("nav");
  const item = [...nav.querySelectorAll(".active")].find(button => button.offsetWidth);
  if (!item) return;
  nav.style.setProperty("--dock-x", item.offsetLeft + "px");
  nav.style.setProperty("--dock-y", item.offsetTop + "px");
  nav.style.setProperty("--dock-w", item.offsetWidth + "px");
  nav.style.setProperty("--dock-h", item.offsetHeight + "px");
}
new ResizeObserver(positionDock).observe(document.querySelector("nav"));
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
    playback: "Playback",
    youtube: "YouTube sync",
    sessions: "Reeves",
    surround: "Surround",
    presets: "Reeve presets",
    settings: "Settings",
    about: "About Reeved",
  }[name];
  $("morePages").classList.toggle("active", ["presets","settings","about"].includes(name));
  positionDock();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    $(name).animate([{ transform: "translateY(7px)" }, { transform: "none" }],
      { duration: 240, easing: "cubic-bezier(.2,.8,.2,1)" });
  window.scrollTo(0, 0);
  if (visiblePlayer()) player.enter();
  if (name === "sessions") post("refresh");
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
  const glyph = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  glyph.setAttribute("viewBox", "0 0 24 24");
  glyph.setAttribute("aria-hidden", "true");
  glyph.setAttribute("class", "tile");
  const path = document.createElementNS(glyph.namespaceURI, "path");
  path.setAttribute("d", icon);
  glyph.append(path);
  r.append(glyph, body, control);
  where.append(r);
}
function render() {
  surround.render(state);
  placement.update();
  signals.configure();
  document.querySelector(".session").dataset.role = state.role;
  workspace.update();
  $("browse").hidden = state.role !== "local" || tab === "sessions";
  $("browse").textContent = state.rooms.length
    ? state.rooms.length + " nearby"
    : "Find reeves";
  $("platform").textContent = state.platform;
  if (state.version) $("appVersion").textContent = state.version;
  $("label").textContent = state.label;
  $("members").textContent =
    state.count + " device" + (state.count === 1 ? "" : "s");
  $("roomSub").textContent =
    state.role === "host"
      ? state.privateHost
        ? "Private · code required"
        : "Public · visible on your LAN"
      : state.role === "guest"
        ? "Connected on your LAN"
        : state.role === "joining"
          ? "Connecting…"
          : "Local playback";
  $("hostBtn").hidden =
    state.role !== "local" && !(state.role === "host" && state.privateHost);
  $("hostBtn").textContent =
    state.role === "host" ? "Show reeve code" : "Create a reeve";
  $("leave").hidden = state.role === "local";
  $("notice").textContent = state.note;
  $("permission").hidden = state.permission;
  $("permissionReason").hidden = state.permission;
  $("legacy").hidden = state.platform !== "Windows";
  const n = state.sources.filter((s) => s.selected).length;
  $("roomDevices").textContent = state.count;
  $("localSources").textContent = state.sources.length;
  $("selectedCount").textContent = n + " selected";
  const localIdle = state.role === "local" && !n;
  $("transport").textContent = state.role === "joining" ? "Connecting…"
    : localIdle ? (state.sources.length ? "Select a source" : "No audio sources")
    : state.playing ? "Playing" : "Ready to play";
  $("selected").textContent = localIdle
    ? (state.sources.length ? "Enable Sync beside a source below."
      : state.permission ? "Start playback in a player with system media controls." : "Allow media access to get started.")
    : state.role === "local" ? "Control selected sources on this device."
    : "Control selected sources across the reeve.";
  $("toggle").textContent = state.playing ? "Pause all" : "Play all";
  const toggle = $("toggle");
  const wasPlaying = toggle.classList.contains("playing");
  toggle.classList.toggle("playing", !!state.playing);
  if (wasPlaying !== !!state.playing && tab === "playback" &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches)
    toggle.animate([{transform:"scale(.97)"}, {transform:"scale(1)"}], {duration:110});
  $("toggle").disabled = state.role === "joining" || localIdle;
  const rs = JSON.stringify(state.rooms) + state.role;
  if (rs !== roomKey) {
    roomKey = rs;
    const list = $("rooms");
    list.replaceChildren();
    if (!state.rooms.length)
      empty(
        list,
        "No nearby reeves yet",
        "Create a reeve on a device connected to the same Wi-Fi. This list updates automatically.",
      );
    for (const r of state.rooms) {
      const join = element("button", "", "Join reeve");
      join.setAttribute("aria-label", "Join reeve: " + r.name);
      join.disabled = state.role !== "local";
      join.onclick = () => joinNearby(r);
      row(
        list,
        r.locked
          ? "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3"
          : "M2 8Q12 -1 22 8 M5 12Q12 6 19 12 M8 16Q12 12 16 16 M12 20v-1",
        r.name,
        r.locked ? "Private · code required" : "Public reeve",
        join,
      );
    }
  }
  const ss = JSON.stringify(state.sources) + state.permission;
  if (ss !== sourceKey) {
    sourceKey = ss;
    const list = $("sources");
    const focusedSource = document.activeElement?.dataset.sourceId;
    list.replaceChildren();
    if (!state.sources.length)
      empty(
        list,
        state.permission ? "Waiting for media" : "Media access needed",
        state.permission
          ? "Detected players appear here. Use Sync to include one in group playback."
          : "Allow notification access for Reeved to find and control active media sessions.",
      );
    for (const s of state.sources) {
      const label = element("label"),
        check = element("input");
      check.type = "checkbox";
      check.checked = s.selected;
      check.dataset.sourceId = s.id;
      check.setAttribute("aria-label", "Sync " + (s.title || s.name));
      check.onchange = () => post("source", s.id, { selected: check.checked });
      label.append(check, document.createTextNode(" Sync"));
      row(list, "M3 10v4 M7 5v14 M12 2v20 M17 7v10 M21 10v4",
        s.title || s.name, s.title ? s.name + " · " + s.status : s.status, label);
      if (focusedSource === String(s.id)) check.focus({preventScroll:true});
    }
  }
}
function joinNearby(room) {
  if (state.role !== "local") return;
  const current = state.rooms.find(r => r.id === room.id && r.name === room.name);
  if (!current) return;
  nearby.clear();
  if (current.locked) promptDialog(current);
  else post("join", current.id, {code: ""});
}

// Discovery refreshes the same listing every few seconds. The host ID lives
// longer than a reeve, so include its generated name in the deduplication key.
class NearbyAlert {
  constructor() {
    this.seen = new Map();
    this.pending = new Map();
    this.box = $("nearbyAlert");
    $("nearbyJoin").onclick = () => {
      if (this.pending.size > 1) {
        this.clear();
        tabs("sessions");
      } else if (this.pending.size) joinNearby(this.pending.values().next().value);
    };
    $("nearbyDismiss").onclick = () => this.clear();
    this.box.onfocusin = () => clearTimeout(this.timer);
    this.box.onfocusout = () => this.arm();
    this.box.onpointerenter = e => {
      if (e.pointerType === "mouse") clearTimeout(this.timer);
    };
    this.box.onpointerleave = () => this.arm();
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && !this.box.inert) this.clear();
    });
    document.addEventListener("visibilitychange", () => {
      this.sync();
      if (!document.hidden) workspace.drawSpeakers();
    });
    document.addEventListener("close", () => this.sync(), true);
  }
  arm() {
    clearTimeout(this.timer);
    if (!this.box.inert) this.timer = setTimeout(() => {
      if (!this.box.contains(document.activeElement)) this.clear();
    }, 9000);
  }
  clear() {
    this.pending.clear();
    this.sync();
  }
  update(data) {
    const stamp = performance.now();
    const live = new Set();
    for (const room of data.rooms) {
      const key = JSON.stringify([room.id, room.name]);
      live.add(key);
      if (data.role === "local" && this.initialized && !this.seen.has(key))
        this.pending.set(key, room);
      if (this.pending.has(key)) this.pending.set(key, room);
      this.seen.set(key, stamp);
    }
    this.initialized = true;
    for (const key of this.pending.keys())
      if (!live.has(key) || data.role !== "local") this.pending.delete(key);
    // Tolerate a missed discovery cycle without nagging after Wi-Fi hiccups.
    for (const [key, last] of this.seen)
      if (stamp - last > 60000) this.seen.delete(key);
    this.sync();
  }
  sync() {
    const count = this.pending.size;
    const show = count && state.role === "local" && !document.hidden &&
      !windowMinimized && !document.querySelector("dialog[open]");
    if (!show) {
      if (this.current == null) return;
      clearTimeout(this.timer);
      this.current = null;
      this.box.inert = true;
      this.box.setAttribute("aria-hidden", "true");
      this.box.classList.remove("shown");
      return;
    }
    const room = this.pending.values().next().value;
    const key = JSON.stringify([room.id, room.name, room.locked, count]);
    if (key === this.current) return;
    this.current = key;
    this.box.inert = false;
    this.box.removeAttribute("aria-hidden");
    $("nearbyName").textContent = count > 1 ? count + " nearby reeves" : room.name;
    $("nearbyAccess").textContent = count > 1 ? "Choose a reeve to join" :
      room.locked ? "Nearby · Private code required" : "Nearby · Public reeve";
    $("nearbyJoin").textContent = count > 1 ? "View" : "Join";
    this.box.classList.add("shown");
    this.arm();
  }
}
const nearby = new NearbyAlert();

function promptDialog(room) {
  dialogAction = room;
  $("dialogTitle").textContent = room ? "Join " + room.name : "Create a reeve";
  $("dialogHint").textContent = room
    ? "Enter the code shown on the host device."
    : "Nearby devices can join a public reeve and control playback. Require a code to choose who joins. Use a trusted network for shared audio.";
  $("privacy").hidden = !!room;
  $("codeLabel").hidden = !room;
  $("private").checked = workspace.settings.private;
  $("pin").value = "";
  $("pin").required = !!room;
  $("confirm").disabled = false;
  $("confirm").textContent = room ? "Join reeve" : "Create reeve";
  $("modal").showModal();
  nearby.sync();
}
$("dialogForm").onsubmit = (e) => {
  e.preventDefault();
  if (dialogAction) {
    const stillAvailable = state.role === "local" && state.rooms.some(r =>
      r.id === dialogAction.id && r.name === dialogAction.name && r.locked);
    if (stillAvailable) post("join", dialogAction.id, { code: $("pin").value.trim() });
    else {
      $("pin").value = "";
      $("dialogHint").textContent = "This reeve is no longer available. Close and choose another reeve.";
      $("confirm").disabled = true;
      return;
    }
  }
  else post("host", $("private").checked ? "private" : "public");
  $("pin").value = "";
  $("modal").close();
};
$("modal").addEventListener("close", () => { $("pin").value = ""; });
$("cancel").onclick = () => $("modal").close();
$("hostBtn").onclick = () =>
  state.role === "host" ? post("showInvite") : promptDialog(null);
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
for (const link of document.querySelectorAll("a[data-policy]")) {
  link.onclick = (event) => { event.preventDefault(); post("policyLink", link.dataset.policy); };
}
const workspace = new Workspace();
const placement = new Placement();
tabs(workspace.settings.start);
post("ready", workspace.settings.private ? "private" : "public");
