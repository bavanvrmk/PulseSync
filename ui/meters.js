"use strict";

// Meter scale in dBFS. Values are digital peak (endpoint) or RMS (speaker PCM).
function levelFraction(amplitude) {
  return Math.max(0, Math.min(1, (60 + 20 * Math.log10(Math.max(amplitude, 0.001))) / 60));
}
function meterFace() {
  let ticks = "";
  for (let i = 0; i <= 30; i++) {
    const major = i % 5 === 0;
    ticks += '<path d="M100 22v' + (major ? 8 : 4) + '" transform="rotate(' +
      (i * 4 - 60) + ' 100 98)" stroke="' + (i > 25 ? "#b34316" : "#534d45") + '"/>';
  }
  return '<svg viewBox="0 0 200 106" aria-hidden="true">' + ticks +
    '<g fill="#534d45" font-family="monospace" font-size="8" text-anchor="middle"><text x="46" y="66">−60</text><text x="100" y="42">−30</text><text x="153" y="66">0</text></g>' +
    '<path class="needle" d="M100 98V26" stroke="#cc4915" stroke-width="2.6"/>' +
    '<circle cx="100" cy="98" r="5" fill="#38332f"/></svg>';
}
class SignalDisplay {
  constructor() {
    this.visible = new Set();
    this.samples = new Float32Array(56);
    $("enableLevels").onclick = () => post("enableLevels");
    this.inFlight = 0;
    this.last = 0;
    this.readings = {};
    this.mode = "";
    this.timer = null;
    this.slots = [];
    $("dialFace").innerHTML = meterFace();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) this.visible.add(entry.target);
        else this.visible.delete(entry.target);
      }
      this.schedule();
    });
    for (const id of ["dialFace", "speakerMeters"]) observer.observe($(id));
    document.addEventListener("visibilitychange", () => this.schedule());
  }
  configure() {
    const channel = state.surround?.channel ?? -1;
    const host = state.platform === "Windows" && state.role === "host";
    const playback = tab === "playback";
    const channels = tab === "surround" && (host || channel >= 0);
    const mode = [state.scope, tab, state.platform, host, channel].join("/");
    if (this.mode === mode) return;
    this.mode = mode;
    this.samples.fill(0);
    this.readings = {};
    this.last = 0;
    $("meterFace").hidden = !playback;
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
    const target = tab === "playback" ? $("dialFace") : $("speakerMeters");
    if (document.hidden || !this.visible.has(target) ||
        (tab !== "playback" && tab !== "surround")) return;
    const tick = () => {
      const stamp = performance.now();
      if (!this.inFlight || stamp - this.inFlight > 500) {
        this.inFlight = stamp;
        post("levels", tab);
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
      this.samples[this.samples.length-1] = levelFraction(amplitude || 0);
      const canvas = $("history"), ctx = canvas.getContext("2d");
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle = getComputedStyle(canvas).color;
      this.samples.forEach((sample,i) => {
        const h = Math.max(2, sample * 70);
        ctx.fillRect(i * 7.5, (76-h)/2, 4.5, h);
      });
    }
    this.last = performance.now();
    this.paint();
  }
  paint() {
    const data = performance.now() - this.last < 300 ? this.readings : {};
    if (tab === "playback") {
      const amp = data.output ?? data.receiver;
      $("enableLevels").hidden = !data.needsPermission;
      const value = levelFraction(amp || 0);
      $("dialFace").style.setProperty("--angle", (120 * value - 60) + "deg");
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
