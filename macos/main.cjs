const {app, BrowserWindow, session, ipcMain, nativeTheme, shell, dialog, net, systemPreferences} = require("electron");
const {spawn, execFile} = require("node:child_process");
const {createInterface} = require("node:readline");
const path = require("node:path");
const fs = require("node:fs/promises");
const {promisify} = require("node:util");
const run = promisify(execFile);
const origin = "https://app.pulsesync.studio";
const player = "https://player.pulsesync.studio";
const page = origin + "/index.html";
const smoke = process.argv.includes("--smoke");
if (smoke) {
  process.on("uncaughtException", e => { console.error(e); process.exit(1); });
  setTimeout(() => { console.error("Window timed out"); app.exit(1); }, 45000).unref();
}
if (smoke) app.setPath("userData", path.join(app.getPath("temp"), "ReevedSmoke-" + process.pid));
const links = {
  youtube: "https://www.youtube.com/t/terms",
  google: "https://policies.google.com/privacy",
  releases: "https://github.com/bavanvrmk/Reeved/releases/latest"
};
const apps = ["Music", "Spotify"];
const excluded = new Set();
let sources = [], transport, state, win, child, poll, ready = false, busy = false;
function emit(data) {
  if (ready && win && !win.isDestroyed()) win.webContents.send("event", data);
}
function render() {
  if (!state) return;
  const list = sources.map(s => ({...s, selected: !excluded.has(s.id)}));
  emit({...state, clock:state.clock + Math.round(performance.now()-state.sample),
    version: app.getVersion(), systemDark:nativeTheme.shouldUseDarkColors, sources:list,
    playing:state.role !== "local" && state.requested != null ? state.requested :
      list.some(s => s.selected && s.status === "Playing")});
}
// Only the two constant application names and fixed verbs reach AppleScript.
async function script(name, action) {
  const source = 'if application "' + name + '" is running then\n' +
    'tell application "' + name + '" to ' + action + '\nend if';
  return (await run("/usr/bin/osascript", ["-e",source], {timeout:4500})).stdout.trim();
}
async function refresh() {
  if (busy || smoke) return;
  busy = true;
  const list = await Promise.all(apps.map(async id => {
    try {
      const s = await script(id, "return (player state as text)");
      if (s) return {id, name:id, status:s === "playing" ? "Playing" : "Paused"};
    } catch (e) {
      if (e.stderr?.includes("-1743")) return {id, name:id, status:"Allow Automation in System Settings", blocked:true};
    }
  }));
  busy = false;
  sources = list.filter(Boolean);
  render();
}
async function authorizeAudio() {
  let granted = false;
  try {
    granted = await systemPreferences.askForMediaAccess("microphone");
  } catch { /* The core restores the previous output on denial. */ }
  if (child.stdin.writable)
    child.stdin.write(JSON.stringify({op:"permissionResult", value:granted ? "allow" : "deny"})+"\n");
}
function onCore(data) {
  if (data.type === "audioPermission") return authorizeAudio();
  if (data.type === "state") {
    state = {...data, sample:performance.now()};
    render();
  } else if (data.type === "transport") {
    clearTimeout(transport);
    transport = setTimeout(() => {
      if (state?.scope !== data.scope) return;
      for (const s of sources) if (!s.blocked && !excluded.has(s.id))
        script(s.id, data.play ? "play" : "pause").catch(() => {
          state.note = "Check Automation access for " + s.name;
          render();
        });
    }, data.delay);
  } else if (data.type === "invite") {
    dialog.showMessageBox(win,{message:"Private reeve code",detail:data.code.match(/.{4}/g).join("-")});
  } else emit(data);
}
function command(event, text) {
  if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
      event.senderFrame.url !== page || typeof text !== "string" || text.length > 131072) return;
  let cmd;
  try { cmd = JSON.parse(text); } catch { return; }
  if (cmd?.op === "permissionResult") return;
  if (cmd?.op === "soundSettings")
    return shell.openExternal("x-apple.systempreferences:com.apple.Sound-Settings.extension");
  if (cmd?.op === "ready") { ready = true; refresh(); }
  if (cmd?.op === "source") {
    if (apps.includes(cmd.value)) cmd.selected ? excluded.delete(cmd.value) : excluded.add(cmd.value);
    return render();
  }
  if (cmd?.op === "updateCheck") return shell.openExternal(links.releases);
  if (cmd?.op === "policyLink" && ["youtube","google"].includes(cmd.value)) return shell.openExternal(links[cmd.value]);
  if (child.stdin.writable) child.stdin.write(JSON.stringify(cmd)+"\n");
}
if (!smoke && !app.requestSingleInstanceLock()) app.exit(0);
app.on("second-instance", () => { if (win) {win.show(); win.focus();} });
app.whenReady().then(async () => {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc,_permission,cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.protocol.handle("https", async req => {
    const u = new URL(req.url);
    if (u.origin !== origin && u.origin !== player)
      return net.fetch(req, {bypassCustomProtocolHandlers:true});
    const file = u.pathname.slice(1);
    const ext = path.extname(file);
    const mime = {".html":"text/html",".css":"text/css",".js":"text/javascript",".txt":"text/plain"}[ext];
    if (!mime || !/^[a-zA-Z0-9.-]+$/.test(file) || (u.origin === player) !== file.startsWith("player-frame."))
      return new Response(null,{status:403});
    try {
      return new Response(await fs.readFile(path.join(__dirname,"ui",file)),
        {headers:{"Content-Type":mime+"; charset=utf-8","X-Content-Type-Options":"nosniff"}});
    } catch { return new Response(null,{status:404}); }
  });
  win = new BrowserWindow({width:1160,height:800,minWidth:380,minHeight:520,show:!smoke,
    webPreferences:{preload:path.join(__dirname,"preload.cjs"),sandbox:true,contextIsolation:true,
      nodeIntegration:false,backgroundThrottling:false,autoplayPolicy:"no-user-gesture-required"}});
  const wc = win.webContents;
  if (smoke) wc.on("console-message", (_e, details) => console.log(details.message));
  wc.setWindowOpenHandler(() => ({action:"deny"}));
  wc.on("will-navigate", event => event.preventDefault());
  wc.on("did-start-navigation", (_e, details) => { if (details.isMainFrame) ready = false; });
  ipcMain.on("command",command);
  child = spawn(path.join(process.resourcesPath,"core","ReevedCore"),[],{stdio:["pipe","pipe","inherit"]});
  createInterface({input:child.stdout}).on("line",line => onCore(JSON.parse(line)));
  child.once("exit", () => app.exit(win.isDestroyed() ? 0 : 1));
  poll = setInterval(refresh,3000);
  win.on("closed", () => {
    clearInterval(poll);
    clearTimeout(transport);
    child.stdin.end();
    setTimeout(() => { child.kill(); app.exit(0); }, 3500).unref();
  });
  await win.loadURL(page);
  if (smoke) {
    for (let i=0; i<40; i++) {
      if (await wc.executeJavaScript('document.getElementById("platform").textContent === "macOS" && !!window.reevedMac')) {
        console.log("Reeved native bridge ready");
        win.close();
        return;
      }
      await new Promise(resolve => setTimeout(resolve,250));
    }
    throw Error("Mac bridge failed to load");
  }
}).catch(err => {console.error(err);app.exit(1);});
