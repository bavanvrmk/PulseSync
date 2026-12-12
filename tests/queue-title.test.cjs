const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("queue titles recover after a temporary failure without retrying every UI update", async () => {
  let now = 0, requests = 0, draws = 0, visible = true;
  const context = vm.createContext({
    Date: { now: () => now }, AbortSignal, visiblePlayer: () => visible,
    fetch: async () => {
      if (++requests === 1) throw Error("offline");
      return {ok: true, json: async () => ({title: "Recovered title"})};
    },
  });
  const Workspace = vm.runInContext(fs.readFileSync(require.resolve("../ui/workspace.js"), "utf8") + "\nWorkspace", context);
  const queue = Object.assign(Object.create(Workspace.prototype), {
    ids: ["abcdefghijk"], titles: new Map(), titleRetryAfter: new Map(), drawQueue: () => draws++,
  });
  await queue.lookupTitles();
  await queue.lookupTitles();
  assert.equal(requests, 1);
  now += 61000;
  visible = false;
  await queue.lookupTitles();
  assert.equal(requests, 1);
  visible = true;
  await queue.lookupTitles();
  await queue.lookupTitles();
  assert.equal(requests, 2);
  assert.equal(queue.titles.get(queue.ids[0]), "Recovered title");
  assert.equal(draws, 1);
});
