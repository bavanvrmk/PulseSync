"use strict";
const playerOrigin = "https://player.pulsesync.studio";
class IsolatedPlayer {
  constructor(mount, events) {
    this.events = events;
    this.frame = document.createElement("iframe");
    this.frame.title = "YouTube player";
    this.frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation");
    this.frame.allow = "autoplay; encrypted-media; fullscreen";
    this.frame.src = playerOrigin + "/player-frame.html";
    this.listener = event => {
      if (event.origin !== playerOrigin || event.source !== this.frame.contentWindow) return;
      const m = event.data;
      if (!m || typeof m !== "object" || !Number.isFinite(m.time) || !Number.isFinite(m.duration) ||
          m.time < 0 || m.duration < 0 || ![-1, 0, 1, 2, 3, 5].includes(m.state)) return;
      this.time = m.time;
      this.sampleAt = performance.now();
      this.speed = [0.75, 1, 1.25].includes(m.speed) ? m.speed : 1;
      this.duration = m.duration;
      this.state = m.state;
      this.id = typeof m.id === "string" && /^[\w-]{11}$/.test(m.id) ? m.id : "";
      if (Array.isArray(m.list)) this.list = m.list.slice(0, 64).filter(id => typeof id === "string" && /^[\w-]{11}$/.test(id));
      if (m.event === "ready" && !this.ready) {
        this.ready = true;
        this.events.onReady();
      } else if (m.event === "state" && this.ready) this.events.onStateChange?.({data:m.state});
      else if (m.event === "blocked") this.events.onAutoplayBlocked?.();
      else if (m.event === "error") this.events.onError?.({data:Number.isInteger(m.error) ? m.error : 0});
    };
    window.addEventListener("message", this.listener);
    mount.replaceChildren(this.frame);
  }
  command(command, value) { this.frame.contentWindow?.postMessage({command, value}, playerOrigin); }
  mute() { this.command("mute"); }
  unMute() { this.command("unMute"); }
  playVideo() { this.command("playVideo"); }
  pauseVideo() { this.command("pauseVideo"); }
  stopVideo() { this.command("stopVideo"); }
  setPlaybackRate(rate) { this.command("setPlaybackRate", rate); }
  seekTo(time) { this.command("seekTo", time); }
  loadVideoById(value) { this.command("loadVideoById", value); }
  cueVideoById(value) { this.command("cueVideoById", value); }
  cuePlaylist(value) { this.command("cuePlaylist", value.list); }
  getPlayerState() { return this.state; }
  getVideoData() { return {video_id:this.id}; }
  getPlaylist() { return this.list; }
  getDuration() { return this.duration || 0; }
  getCurrentTime() {
    return (this.time || 0) + (this.state === 1 ? Math.min(500, performance.now() - this.sampleAt) * this.speed / 1000 : 0);
  }
  destroy() {
    window.removeEventListener("message", this.listener);
    this.frame.remove();
  }
}
