const {spawn} = require("node:child_process");
const {createInterface} = require("node:readline");
const assert = require("node:assert/strict");
function open() {
  const p = spawn(process.argv[2], [], {stdio:["pipe","pipe","inherit"]});
  const lines = createInterface({input:p.stdout})[Symbol.asyncIterator]();
  return {
    send(op,value,extra) { p.stdin.write(JSON.stringify({op,value,...extra})+"\n"); },
    async until(predicate) {
      for (;;) {
        const {value,done} = await lines.next();
        assert(!done,"Core closed unexpectedly");
        const m = JSON.parse(value);
        if (predicate(m)) return m;
      }
    },
    close() {
      p.stdin.end();
      const deadline = setTimeout(() => {
        console.error("core shutdown timed out");
        p.kill("SIGKILL");
      }, 3500);
      p.once("exit", () => clearTimeout(deadline));
    }
  };
}
(async () => {
  const a = open(), b = open();
  const timeout = setTimeout(() => { console.error("Room test timed out"); process.exit(1); }, 25000);
  try {
    a.send("host","private");
    const host = await a.until(m => m.role==="host");
    a.send("showInvite");
    const {code} = await a.until(m => m.type==="invite");
    b.send("refresh");
    const target = m => m.rooms?.find(r => r.locked && r.name === host.label);
    const room = target(await b.until(target));
    b.send("join",room.id,{code});
    await b.until(m => m.role==="guest");
    b.send("play","play");
    for (const peer of [a,b]) await peer.until(m=>m.type==="transport" && m.play);
    a.send("publish","test-video");
    await b.until(m=>m.type==="video" && m.msg==="test-video");
    b.send("request","test-ready");
    await a.until(m=>m.type==="request" && m.msg==="test-ready");
    a.send("play","pause");
    for (const peer of [a,b]) await peer.until(m=>m.type==="transport" && !m.play);
    b.send("leave");
    await b.until(m=>m.role==="local");
    console.log("Private discovery, TLS pairing, play/pause, video coordination and leave passed");
  } finally { clearTimeout(timeout); a.close(); b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
