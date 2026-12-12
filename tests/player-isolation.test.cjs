const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("the player bridge accepts media observations only from its own frame and origin", () => {
  const calls = [];
  const messages = [];
  const player = { postMessage: (...args) => messages.push(args) };
  const frame = { contentWindow: player, setAttribute() {}, remove() {} };
  let listener;
  const context = vm.createContext({
    document: { createElement: () => frame },
    window: {
      addEventListener: (_, fn) => { listener = fn; },
      removeEventListener: (_, fn) => { assert.equal(fn, listener); listener = null; },
    },
    performance: { now: () => 500 },
  });
  const Proxy = vm.runInContext(fs.readFileSync(require.resolve("../ui/player-proxy.js"), "utf8") + "\nIsolatedPlayer", context);
  const proxy = new Proxy({replaceChildren() {}}, {
    onReady: () => calls.push("ready"), onStateChange: e => calls.push(e.data),
  });
  const origin = "https://player.pulsesync.studio";
  const data = {event:"ready", time:0, duration:100, state:5};
  listener({origin:"https://www.youtube.com", source:player, data});
  listener({origin, source:{}, data});
  listener({origin, source:player, data:{...data, time:NaN}});
  assert.deepEqual(calls, []);
  listener({origin, source:player, data});
  listener({origin, source:player, data});
  listener({origin, source:player, data:{...data, event:"state", state:1, time:3}});
  assert.deepEqual(calls, ["ready", 1]);
  assert.equal(proxy.getCurrentTime(), 3);
  proxy.playVideo();
  assert.equal(messages[0][0].command, "playVideo");
  assert.equal(messages[0][1], origin);
  proxy.destroy();
  assert.equal(listener, null);
});
