"use strict";
class SharedPlayer {
  constructor(send, clock) {
    this.send = send;
    this.clock = clock;
    this.active = false;
    this.apiReady = false;
    this.timer = 0;
    this.generation = 0;
    this.current = null;
    this.armed = false;
    this.warming = false;
    this.blocked = false;
    this.readySent = false;
    this.muted = localStorage.getItem("videoMuted") === "true";
    const mute = document.getElementById("mute");
    const volume = () => {
      mute.textContent = this.muted ? "Unmute" : "Mute";
      mute.setAttribute("aria-pressed", String(this.muted));
      if (this.apiReady) {
        if (this.muted || this.warming) this.player.mute();
        else this.player.unMute();
      }
    };
    volume();
    mute.onclick = () => {
      this.muted = !this.muted;
      localStorage.setItem("videoMuted", String(this.muted));
      volume();
    };
    this.msg = (t) => (document.getElementById("videoNote").textContent = t);
    document.getElementById("vtoggle").onclick = () => {
      if (!this.current) return;
      if (this.blocked) {
        this.blocked = false;
        this.readySent = false;
        this.apply(true);
        return;
      }
      this.send(this.current.mode === "pause" ? "play" : "pause");
    };
    document.getElementById("seek").onchange = (e) =>
      this.send("seek " + Math.round(+e.target.value * 1000));
    setInterval(() => this.tick(), 500);
  }
  videoId(text) {
    const raw = text.trim();
    if (/^[\w-]{11}$/.test(raw)) return raw;
    try {
      const u = new URL(raw);
      if (u.protocol !== "https:" && u.protocol !== "http:") return;
      const host = u.hostname.toLowerCase(),
        parts = u.pathname.split("/");
      const id =
        host === "youtu.be"
          ? parts[1]
          : [
                "youtube.com",
                "www.youtube.com",
                "m.youtube.com",
                "music.youtube.com",
              ].includes(host)
            ? parts[1] === "watch"
              ? u.searchParams.get("v")
              : ["shorts", "live", "embed"].includes(parts[1])
                ? parts[2]
                : ""
            : "";
      if (/^[\w-]{11}$/.test(id)) return id;
    } catch {}
  }
  enter() {
    this.active = true;
    this.send("watch");
    this.create();
  }
  leave() {
    this.active = false;
    this.send("leave");
    this.reset();
    this.player?.destroy();
    this.player = null;
    this.apiReady = false;
  }
  reset() {
    clearTimeout(this.timer);
    this.generation++;
    this.current = null;
    this.loaded = null;
    this.warming = false;
    this.armed = false;
    this.blocked = false;
    if (this.apiReady) this.player.stopVideo();
    document.getElementById("placeholder").hidden = false;
    document.getElementById("vtoggle").disabled = true;
    document.getElementById("vstatus").textContent = "Idle";
    document.getElementById("seek").disabled = true;
    document.getElementById("time").textContent = "0:00";
    this.msg("Open this tab on each device that should play the video.");
  }
  create() {
    if (this.player || !this.active) return;
    this.player = new IsolatedPlayer(document.getElementById("mount"), {
        onReady: () => {
          this.apiReady = true;
          this.apply(true);
        },
        onStateChange: (e) => this.changed(e.data),
        onAutoplayBlocked: () =>
          this.problem("Tap Enable playback on this device to continue."),
        onError: (e) => {
          if (!this.apiReady) { this.msg("YouTube could not be reached. Reopen this tab to retry."); return; }
          this.problem(
            "YouTube player error " +
              e.data +
              ". Retry or load another embeddable video.",
          );
        },
    });
  }
  problem(text) {
    if (!this.active || !this.current) return;
    if (this.current.mode === "run")
      this.send(
        "stall " +
          this.current.epoch +
          " " +
          Math.round(this.player.getCurrentTime() * 1000),
      );
    this.blocked = true;
    this.msg(text);
    document.getElementById("vtoggle").textContent = "Enable playback";
    document.getElementById("vtoggle").disabled = false;
  }
  receive(line) {
    if (!this.active) return;
    if(line.startsWith("- ")){this.reset();return;}
    const [id, e, mode, pos, at, waiting] = line.split(" ");
    if (
      id === "-" ||
      !/^[\w-]{11}$/.test(id) ||
      !["pause", "wait", "run"].includes(mode)
    )
      return;
    const old = this.current;
    this.current = { id, epoch: +e, mode, pos: +pos / 1000, at: +at };
    const different =
      !old || old.epoch !== +e || old.mode !== mode || old.id !== id;
    document.getElementById("vstatus").textContent =
      mode === "wait" ? "Buffering" : mode === "run" ? "Playing" : "Paused";
    if (!this.blocked)
      this.msg(
        mode === "wait"
          ? "Waiting for " + waiting + " device(s) to buffer."
          : mode === "run"
            ? "Playing on the shared timeline."
            : "Video paused for the reeve.",
      );
    if (different) this.apply(false);
  }
  apply(force) {
    clearTimeout(this.timer);
    let c = this.current;
    if (!this.active || !c || !this.apiReady) return;
    const generation = ++this.generation;
    if (this.rate && this.rate !== 1) this.player.setPlaybackRate(1);
    this.rate = 1;
    this.warming = false;
    this.readySent = false;
    this.armed = false;
    document.getElementById("placeholder").hidden = true;
    const button = document.getElementById("vtoggle");
    button.disabled = false;
    button.textContent = this.blocked
      ? "Enable playback"
      : c.mode === "pause"
        ? "Play video"
        : "Pause video";
    if (c.mode === "pause") {
      this.blocked = false;
      button.textContent = "Play video";
      this.player.cueVideoById({ videoId: c.id, startSeconds: c.pos });
      this.loaded = c.id;
      return;
    }
    if (this.blocked && !force) return;
    if (c.mode === "wait") {
      this.warming = true;
      this.awaitingPause = false;
      this.player.mute();
      const same = this.player.getVideoData()?.video_id === c.id;
      if (!same) {
        this.player.loadVideoById({ videoId: c.id, startSeconds: c.pos });
      } else {
        const near = Math.abs(this.player.getCurrentTime() - c.pos) < 0.3;
        if (!near) this.player.seekTo(c.pos, true);
        if (near && this.player.getPlayerState() === 1) {
          this.awaitingPause = true;
          this.player.pauseVideo();
        } else this.player.playVideo();
      }
      this.loaded = c.id;
    } else {
      if (this.muted) this.player.mute();
      this.timer = setTimeout(
        () => {
          if (this.generation !== generation) return;
          this.armed = true;
          const target = this.target();
          if (Math.abs(this.player.getCurrentTime() - target) > 0.32)
            this.player.seekTo(target, true);
          this.player.playVideo();
        },
        Math.max(0, c.at - this.clock()),
      );
    }
  }
  target() {
    let c = this.current;
    return (
      c.pos + (c.mode === "run" ? Math.max(0, this.clock() - c.at) / 1000 : 0)
    );
  }
  changed(state) {
    const c = this.current;
    if (!this.active || !c || !this.apiReady) return;
    if (c.mode === "run" && this.armed && state === 1 && !this.muted) this.player.unMute();
    if (c.mode === "wait" && this.warming && state === 5 && this.player.getVideoData()?.video_id === c.id) {
      this.player.playVideo();
      return;
    }
    if (c.mode === "wait" && this.warming && state === 1) {
      if (
        this.player.getVideoData()?.video_id !== c.id ||
        this.player.getPlayerState() !== 1
      )
        return;
      this.awaitingPause = true;
      this.player.pauseVideo();
    } else if (
      c.mode === "wait" &&
      this.warming &&
      this.awaitingPause &&
      state === 2 &&
      !this.readySent
    ) {
      if (this.player.getVideoData()?.video_id !== c.id) return;
      this.warming = false;
      this.readySent = true;
      this.send("ready " + c.epoch);
    } else if (c.mode === "run" && this.armed && state === 3) {
      const generation = this.generation;
      setTimeout(() => {
        if (
          this.generation !== generation ||
          !this.armed ||
          this.player.getPlayerState() !== 3
        )
          return;
        this.armed = false;
        this.send(
          "stall " +
            c.epoch +
            " " +
            Math.round(this.player.getCurrentTime() * 1000),
        );
      }, 450);
    } else if (
      (c.mode === "wait" || (c.mode === "run" && this.armed)) &&
      state === 0
    )
      this.send("end " + c.epoch);
    else if (c.mode === "pause" && state === 1) {
      this.player.pauseVideo();
      this.send("play");
    }
  }
  tick() {
    if (!this.active || !this.current || !this.apiReady) return;
    const now = this.player.getCurrentTime() || 0,
      duration = this.player.getDuration() || 0;
    const seek = document.getElementById("seek");
    seek.disabled = !duration;
    seek.max = duration;
    if (document.activeElement !== seek) seek.value = now;
    document.getElementById("time").textContent =
      Math.floor(now / 60) +
      ":" +
      String(Math.floor(now % 60)).padStart(2, "0");
    if (this.armed && this.current.mode === "run" && this.player.getPlayerState() === 1) {
      const drift = this.target() - now;
      // Briefly correct normal decoder startup skew without seeking and rebuffering the group.
      let rate = 1;
      if (drift > 0.18 || (this.rate === 1.25 && drift > 0.06)) rate = 1.25;
      if (drift < -0.18 || (this.rate === 0.75 && drift < -0.06)) rate = 0.75;
      if (Math.abs(drift) <= 1.25 && rate !== this.rate) {
        this.player.setPlaybackRate(rate);
        this.rate = rate;
      }
    }
    if (
      this.armed &&
      this.current.mode === "run" &&
      this.clock() - this.current.at > 1250 &&
      (this.player.getPlayerState() !== 1 || Math.abs(now - this.target()) > 1.25)
    ) {
      this.send(
        "stall " +
          this.current.epoch +
          " " +
          Math.round(Math.min(now, this.target()) * 1000),
      );
      this.armed = false;
    }
  }
}
