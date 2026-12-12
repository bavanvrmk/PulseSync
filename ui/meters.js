"use strict";

// Meter scale in dBFS. Values are digital peak (endpoint) or RMS (speaker PCM).
function levelFraction(amplitude) {
  return Math.max(0, Math.min(1, (60 + 20 * Math.log10(Math.max(amplitude, 0.001))) / 60));
}
class SignalDisplay {
  constructor() {
    this.visible = new Set();
    this.samples = new Float32Array(36);
    $("enableLevels").onclick = () => post("enableLevels");
    this.inFlight = 0;
    this.last = 0;
    this.readings = {};
    this.mode = "";
    this.timer = null;
    this.slots = [];

    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) this.visible.add(entry.target);
        else this.visible.delete(entry.target);
      }
      this.schedule();
    });
    for (const id of ["history", "speakerMeters"]) observer.observe($(id));
    document.addEventListener("visibilitychange", () => this.schedule());
  }
  configure() {
    const channel = state.surround?.channel ?? -1;
    const host = ["Windows", "macOS"].includes(state.platform) && state.role === "host";
    const playback = tab === "playback";
    const channels = tab === "surround" && (host || channel >= 0);
    const mode = [state.scope, tab, state.platform, host, channel].join("/");
    if (this.mode === mode) return;
    this.mode = mode;
    this.samples.fill(0);
    this.readings = {};
    this.last = 0;
    $("meterFace").hidden = !playback || (state.platform === "macOS" && channel < 0);
    $("speakerMeters").hidden = !channels;
    $("signalLabel").textContent = state.platform === "Windows" ? "Windows output · peak" : channel >= 0 ? "Receiver · " + speakerNames[channel] : "Android output · peak";
    const container = $("channelRows");
    container.replaceChildren();
    this.slots = [];
    if (channels) {
      if (host) speakerNames.forEach((name, i) => this.addChannel(container, name, i));
      if (channel >= 0) this.addChannel(container, "This receiver · " + speakerNames[channel], -1);
    }
    this.paint();
    this.schedule();
  }
  addChannel(container, name, index) {
    const row = document.createElement("div");
    row.className = "channelLevel";
    const label = document.createElement("span");
    label.textContent = name;
    const bar = document.createElement("meter");
    bar.min = 0; bar.max = 60;
    bar.setAttribute("aria-label", name + " level");
    row.append(label, bar);
    container.append(row);
    this.slots.push({bar, index, level: 0});
  }
  schedule() {
    clearInterval(this.timer);
    const target = tab === "playback" ? $("history") : $("speakerMeters");
    if (document.hidden || !this.visible.has(target) ||
        (tab !== "playback" && tab !== "surround")) return;
    const tick = () => {
      const stamp = performance.now();
      if (!this.inFlight || stamp - this.inFlight > 500) {
        this.inFlight = stamp;
        if (state.platform === "macOS" && state.role !== "host") this.receive({scope:state.scope, page:tab, receiver:surround.receiverLevel()});
        else post("levels", tab);
      }
      this.paint();
    };
    tick();
    this.timer = setInterval(tick, 85);
  }
  receive(data) {
    this.inFlight = 0;
    if (data.scope !== state.scope || data.page !== tab || document.hidden) return;
    this.readings = data;
    if (tab === "playback") {
      const amplitude = data.output ?? data.receiver;
      this.samples.copyWithin(0, 1);
      this.samples[this.samples.length - 1] = Math.max(0, Math.min(1, amplitude || 0));
      this.drawHistory();
    }
    this.last = performance.now();
    this.paint();
  }
  drawHistory() {
    const canvas = $("history"), ctx = canvas.getContext("2d");
    const step = canvas.width / this.samples.length;
    const middle = canvas.height / 2;
    // Scale against the recent crest so quiet passages retain their dynamics.
    const crest = Math.max(0.004, ...this.samples);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = getComputedStyle(canvas).color;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    this.samples.forEach((sample, i) => {
      const radius = sample < 0.001 ? 0.1 : 32 * Math.pow(sample / crest, 1.3);
      const x = step * (i + 0.5);
      ctx.moveTo(x, middle - radius);
      ctx.lineTo(x, middle + radius);
    });
    ctx.stroke();
  }
  paint() {
    const data = performance.now() - this.last < 300 ? this.readings : {};
    if (tab === "playback") {
      if (data !== this.readings) { this.samples.fill(0); this.drawHistory(); }
      const amp = data.output ?? data.receiver;
      $("enableLevels").hidden = !data.needsPermission;
      $("meterPermissionReason").hidden = !data.needsPermission;
      const value = levelFraction(amp || 0);

      $("levelFill").style.transform = "scaleX(" + value + ")";
      $("levelText").textContent = amp == null ? (data.needsPermission ? "Permission required" : "No output reading") :
        (value === 0 ? "≤ −60" : Math.round(20 * Math.log10(amp))) + " dBFS";
    } else if (tab === "surround") {
      for (const slot of this.slots) {
        const {bar, index} = slot;
        const amp = index >= 0 ? data.channels?.[index] : state.platform === "Windows"
          ? surround.receiverLevel() : data.receiver;
        const next = levelFraction(amp || 0);
        slot.level += (next - slot.level) * (next >= slot.level ? 0.9 : 0.45);
        bar.value = slot.level < 0.002 ? 0 : 60 * slot.level;
        bar.setAttribute("aria-valuetext", amp > 0.001 ? Math.round(20*Math.log10(amp)) + " dBFS" : "Quiet");
      }
    }
  }
}
