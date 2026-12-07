"use strict";
// All video positions are milliseconds on the host's monotonic clock.
class VideoRoom {
  constructor(now, publish) {
    this.now = now;
    this.publish = publish;
    this.viewers = new Set();
    this.ready = new Set();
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
  input(who, message) {
    const [op, arg, value] = message.split(" ");
    if (op === "watch") {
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
    if (op === "load" && /^[\w-]{11}$/.test(arg)) {
      this.video = arg;
      this.phase("pause", 0);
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
    if (op === "end" && (this.mode === "run" || this.mode === "wait"))
      this.phase("pause", 0);
  }
}
if (typeof module !== "undefined") module.exports = VideoRoom;
