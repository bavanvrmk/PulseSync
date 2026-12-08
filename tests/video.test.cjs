const test = require("node:test");
const assert = require("node:assert/strict");
const VideoRoom = require("../ui/coord.js");
test("a stall freezes the shared timeline and every active device must rebuffer", () => {
  let clock = 1000;
  const room = new VideoRoom(
    () => clock,
    () => {},
  );
  const input = (id, m) => room.input(id, m);
  input("pc", "watch");
  input("phone", "watch");
  input("pc", "load abcdefghijk");
  input("phone", "play");
  let e = room.epoch;
  input("pc", "ready " + e);
  assert.equal(room.mode, "wait");
  input("phone", "ready " + e);
  assert.equal(room.mode, "run");
  assert.equal(room.at, 1700);
  clock = 4700;
  input("phone", "stall " + e + " 2800");
  assert.equal(room.pos, 2800);
  assert.equal(room.mode, "wait");
  clock += 20000;
  assert.equal(room.position(), 2800);
  input("pc", "ready " + e);
  assert.equal(room.ready.size, 0);
  e = room.epoch;
  input("phone", "ready " + e);
  input("pc", "ready " + e);
  assert.equal(room.at, clock + 700);
  clock += 1700;
  assert.equal(room.position(), 3800);
  input("late", "watch");
  assert.equal(room.mode, "wait");
  assert.equal(room.pos, 3800);
  for (const id of ["pc", "phone"]) input(id, "ready " + room.epoch);
  input("late", "leave");
  assert.equal(room.mode, "run");
});
test("pause, replacing a video and seeking invalidate stale ready events", () => {
  const room = new VideoRoom(
    () => 0,
    () => {},
  );
  room.input("1", "watch");
  room.input("guest", "load abcdefghijk");
  assert.equal(room.video, "-");
  room.input("1", "load abcdefghijk");
  room.input("1", "play");
  const old = room.epoch;
  room.input("1", "seek 12000");
  room.input("1", "ready " + old);
  assert.equal(room.mode, "wait");
  assert.equal(room.pos, 12000);
  room.input("1", "pause");
  room.input("1", "ready " + room.epoch);
  assert.equal(room.mode, "pause");
  room.input("1", "load abcdefghij2");
  assert.equal(room.pos, 0);
  room.input("1", "play");
  room.input("1", "leave");
  assert.equal(room.mode, "pause");
});
test("playlist mutations, late join and end events preserve one shared order", () => {
  const frames = [],
    r = new VideoRoom(
      () => 500,
      (v) => frames.push(v),
    );
  const a = "abcdefghijk",
    b = "0123456789_",
    c = "zyxwvutsrqp";
  r.input("guest", "append " + a);
  assert.deepEqual(r.items, []);
  r.input("host", "watch");
  r.input("host", ["append", a, b, c, a].join(" "));
  assert.deepEqual(r.items, [a, b, c]);
  assert.equal(r.video, a);
  assert.equal(r.mode, "pause");
  r.input("host", "up " + c);
  r.input("phone", "watch");
  assert.ok(frames.includes("list items " + [a, c, b].join(" ")));
  r.input("phone", "play");
  const epoch = r.epoch;
  r.input("host", "ready " + epoch);
  r.input("phone", "ready " + epoch);
  r.input("phone", "end " + epoch);
  assert.equal(r.video, c);
  assert.equal(r.mode, "wait");
  r.input("host", "end " + epoch);
  assert.equal(r.video, c);
  r.input("host", "drop " + c);
  assert.equal(r.video, b);
  assert.equal(r.mode, "pause");
  r.input("host", "pick " + a);
  assert.equal(r.video, a);
  r.input("host", "drop " + a);
  r.input("host", "drop " + b);
  assert.equal(r.mode, "idle");
  assert.deepEqual(r.items, []);
  for (let i = 0; i < 80; i++)
    r.input("host", "add " + String(i).padStart(11, "0"));
  assert.equal(r.items.length, 64);
  assert.ok(frames.every((f) => f.length <= 115));
});
