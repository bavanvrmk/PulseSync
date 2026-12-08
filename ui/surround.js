"use strict";
const speakerNames = [
  "Front left",
  "Front right",
  "Center",
  "Subwoofer (LFE)",
  "Surround left",
  "Surround right",
];
class SurroundOutput {
  constructor(send) {
    this.send = send;
    this.channel = -1;
    this.nodes = new Set();
    this.tail = 0;
    this.late = 0;
    this.frames = 0;
    this.trim = Math.min(
      250,
      Math.max(-250, Number(localStorage.getItem("speakerTrim")) || 0),
    );
    const channel = $("spChannel");
    speakerNames.forEach((n, i) => channel.add(new Option(n, String(i))));
    channel.value = localStorage.getItem("speakerChannel") || "0";
    if (channel.selectedIndex < 0) channel.selectedIndex = 0;
    channel.onchange = () =>
      localStorage.setItem("speakerChannel", channel.value);
    $("spConnect").onclick = async () => {
      if (this.channel >= 0) {
        this.flush();
        send("speaker", "-1");
        return;
      }
      try {
        if (this.platform === "Windows") {
          if (!this.audio)
            this.audio = new AudioContext({ latencyHint: "interactive" });
          await this.audio.resume();
        }
        this.late = 0;
        this.frames = 0;
        send("trim", String(this.trim));
        send("speaker", channel.value);
      } catch (e) {
        $("spStats").textContent = e.message;
      }
    };
    $("spTrim").value = this.trim;
    $("spTrimValue").value = this.trim + " ms";
    $("spTrim").oninput = (e) => {
      this.trim = Number(e.target.value);
      $("spTrimValue").value = this.trim + " ms";
      localStorage.setItem("speakerTrim", String(this.trim));
      this.tail = 0;
      send("trim", String(this.trim));
    };
    for (const [id, step] of [["trimEarlier", -5], ["trimLater", 5]]) {
      $(id).onclick = () => {
        const slider = $("spTrim");
        slider.value = Number(slider.value) + step;
        slider.dispatchEvent(new Event("input"));
      };
    }
    $("cinemaOpen").onclick = () => send("cinemaOpen", $("cinemaDelay").value);
    $("cinemaPlay").onclick = () =>
      send("cinemaTransport", this.playing ? "pause" : "play");
    $("cinemaStop").onclick = () => send("cinemaTransport", "stop");
    $("cinemaSeek").onchange = (e) =>
      send("cinemaSeek", String(Math.round(e.target.value)));
    $("cinemaTest").onclick = () => send("cinemaTest");
  }
  flush() {
    for (const node of this.nodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {}
    }
    this.nodes.clear();
    this.tail = 0;
  }
  block(m) {
    if (!m.data) {
      this.flush();
      return;
    }
    if (!this.audio || this.channel < 0) return;
    const ctx = this.audio,
      raw = atob(m.data),
      n = raw.length / 2;
    const clock = Math.max(m.clock, now());
    let t =
      ctx.currentTime +
      (m.due - clock + this.trim) / 1000 -
      (ctx.outputLatency || 0);
    const stamp = ctx.getOutputTimestamp?.();
    if (
      stamp?.performanceTime > 0 &&
      Math.abs(performance.now() - stamp.performanceTime) < 300
    )
      t =
        stamp.contextTime +
        (performance.now() -
          stamp.performanceTime +
          m.due -
          clock +
          this.trim) /
          1000;
    if (Math.abs(t - this.tail) < 0.006) t = this.tail;
    const skip = Math.max(0, Math.ceil((ctx.currentTime - t) * 48000));
    if (skip >= n) {
      this.late++;
      return;
    }
    const buffer = ctx.createBuffer(1, n, 48000),
      out = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const v = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8);
      out[i] = ((v << 16) >> 16) / 32768;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    if (!this.analyser) {
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.window = new Float32Array(this.analyser.fftSize);
    }
    source.connect(this.analyser);
    this.nodes.add(source);
    source.onended = () => {
      this.nodes.delete(source);
      source.disconnect();
    };
    source.start(t + skip / 48000, skip / 48000);
    this.frames += n - skip;
    this.tail = t + n / 48000;
  }
  receiverLevel() {
    if (!this.analyser || !this.nodes.size) return 0;
    this.analyser.getFloatTimeDomainData(this.window);
    let sum = 0;
    for (const sample of this.window) sum += sample * sample;
    return Math.sqrt(sum / this.window.length);
  }
  render(state) {
    const s = state.surround || {},
      host = state.platform === "Windows" && state.role === "host";
    const next = s.channel ?? -1;
    if (next !== this.channel) this.flush();
    this.channel = next;
    this.platform = state.platform;
    $("cinemaHost").hidden = !host;
    $("spHint").textContent = host
      ? "Connect this PC if it should play a channel. Connect the other speakers before pressing Play."
      : state.role === "guest"
        ? "Choose the speaker position at this device, then connect."
        : "Start a session on a Windows PC with VLC installed. Other devices join it as speakers.";
    $("spStatus").textContent = s.status || "Off";
    $("spChannel").disabled = next >= 0;
    $("spConnect").disabled = !host && state.role !== "guest";
    $("spConnect").textContent =
      next >= 0 ? "Disconnect speaker" : "Connect speaker";
    $("spStats").textContent =
      next >= 0
        ? Math.floor((s.rendered ?? this.frames) / 48000) +
          " seconds of audio · " +
          (s.late ?? this.late) +
          " late blocks"
        : "";
    if (!host) return;
    this.playing = s.playing;
    $("cinemaPlay").textContent = s.playing ? "Pause" : "Play";
    $("cinemaPlay").disabled = !s.file;
    $("cinemaStop").disabled = !s.file && !s.tone;
    $("cinemaTest").disabled = !!s.tone || !(s.counts || []).some((n) => n);
    const occupied = (s.counts || [])
      .map((n, i) => (n ? speakerNames[i] + " × " + n : ""))
      .filter(Boolean);
    $("cinemaMap").textContent = occupied.length
      ? occupied.join(" · ")
      : "No speakers connected.";
    $("cinemaFile").textContent =
      s.file || "Choose a local video or audio file.";
    $("cinemaFormat").textContent =
      s.channels === 6
        ? "5.1 source"
        : s.channels > 2
          ? s.channels + " channels → 5.1"
          : s.channels
            ? s.channels + " channel source · matrix mix"
            : "";
    $("cinemaInfo").textContent =
      s.error ||
      s.tone ||
      "Video opens in a separate window. Double-click the picture for fullscreen.";
    const seek = $("cinemaSeek");
    seek.disabled = !s.duration;
    seek.max = s.duration || 0;
    if (document.activeElement !== seek) seek.value = s.position || 0;
    const sec = Math.floor((s.position || 0) / 1000);
    $("cinemaTime").textContent =
      Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }
}
