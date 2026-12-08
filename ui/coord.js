"use strict";
// All video positions are milliseconds on the host's monotonic clock.
class VideoRoom {
  constructor(now, publish) {
    this.now = now;
    this.publish = publish;
    this.viewers = new Set();
    this.ready = new Set();
    this.items = [];
    this.video = "-";
    this.epoch = 0;
    this.mode = "idle";
    this.pos = 0;
    this.at = 0;
  }
  position() {
    return (
      this.pos + (this.mode === "run" ? Math.max(0, this.now() - this.at) : 0)
    );
  }
  tell() {
    this.publish(
      [
        this.video,
        this.epoch,
        this.mode,
        Math.round(this.pos),
        Math.round(this.at),
        this.viewers.size - this.ready.size,
      ].join(" "),
    );
  }
  phase(mode, position) {
    this.epoch++;
    this.mode = mode;
    this.pos = Math.max(0, Math.round(position));
    this.at = 0;
    this.ready.clear();
    this.tell();
  }
  release() {
    if (this.mode !== "wait") return;
    if (!this.viewers.size) {
      this.phase("pause", this.pos);
      return;
    }
    if (this.ready.size === this.viewers.size) {
      this.mode = "run";
      this.at = this.now() + 700;
    }
    this.tell();
  }
  playlist() {
    // Each authenticated control frame has 115 available characters.
    this.publish("list begin");
    for (let i = 0; i < this.items.length; i += 8)
      this.publish("list items " + this.items.slice(i, i + 8).join(" "));
    this.publish("list done " + this.video);
  }
  select(id, mode) {
    this.video = id;
    this.phase(mode, 0);
    this.playlist();
  }
  input(who, message) {
    const [op, arg, value] = message.split(" ");
    if (op === "watch") {
      this.playlist();
      if (this.viewers.has(who)) {
        this.tell();
        return;
      }
      this.viewers.add(who);
      if (this.mode === "run") this.phase("wait", this.position());
      else this.tell();
      return;
    }
    if (op === "leave") {
      if (!this.viewers.delete(who)) return;
      this.ready.delete(who);
      if (!this.viewers.size && this.video !== "-")
        this.phase("pause", this.position());
      else this.release();
      return;
    }
    if (!this.viewers.has(who)) return;
    if (op === "append") {
      for (const id of message.split(" ").slice(1, 9))
        if (
          /^[\w-]{11}$/.test(id) &&
          !this.items.includes(id) &&
          this.items.length < 64
        )
          this.items.push(id);
      if (this.video === "-" && this.items.length)
        this.select(this.items[0], "pause");
      else this.playlist();
      return;
    }
    if (["load", "add", "pick", "drop", "up", "down"].includes(op)) {
      if (!/^[\w-]{11}$/.test(arg || "")) return;
      const index = this.items.indexOf(arg);
      if (op === "add" || op === "load") {
        if (index < 0) {
          if (this.items.length >= 64) return;
          this.items.push(arg);
        }
        if (op === "load" || this.video === "-") this.select(arg, "pause");
        else this.playlist();
      } else if (index >= 0) {
        if (op === "pick") this.select(arg, "wait");
        else if (op === "drop") {
          this.items.splice(index, 1);
          if (arg === this.video)
            this.select(
              this.items[Math.min(index, this.items.length - 1)] || "-",
              this.items.length ? "pause" : "idle",
            );
          else this.playlist();
        } else {
          const target = index + (op === "up" ? -1 : 1);
          if (target >= 0 && target < this.items.length) {
            [this.items[target], this.items[index]] = [
              this.items[index],
              this.items[target],
            ];
            this.playlist();
          }
        }
      }
      return;
    }
    if (this.video === "-") return;
    if (op === "play" && this.mode === "pause") this.phase("wait", this.pos);
    if (op === "pause" && this.mode !== "pause")
      this.phase("pause", this.position());
    if (op === "seek" && Number.isFinite(+arg))
      this.phase(
        this.mode === "pause" ? "pause" : "wait",
        Math.min(864000000, +arg),
      );
    if (+arg !== this.epoch) return;
    if (op === "ready" && this.mode === "wait") {
      this.ready.add(who);
      this.release();
    }
    if (op === "stall" && this.mode === "run" && Number.isFinite(+value))
      this.phase("wait", Math.min(this.position(), Math.max(0, +value)));
    if (op === "end" && (this.mode === "run" || this.mode === "wait")) {
      const next = this.items[this.items.indexOf(this.video) + 1];
      if (next) this.select(next, "wait");
      else this.phase("pause", 0);
    }
  }
}
if (typeof module !== "undefined") module.exports = VideoRoom;
