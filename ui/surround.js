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
    this.positions = Array.from($("speakerPositions").querySelectorAll("[data-channel]"));
    this.inspected = null;
    this.occupants = [];
    this.counts = [];
    this.selectChannel(Number(localStorage.getItem("speakerChannel") || 0));
    for (const button of this.positions) {
      const channel = Number(button.dataset.channel);
      button.onclick = () => {
        this.inspected = channel;
        if (this.channel < 0 && !this.count(channel)) this.selectChannel(channel);
        else this.drawMap();
        // Keep the inspected device list above the floating dock on short screens.
        const details = $("channelDetails");
        const bounds = details.getBoundingClientRect();
        const dock = document.querySelector("nav").getBoundingClientRect();
        if (bounds.bottom > dock.top - 8 || bounds.top < 0)
          details.scrollIntoView({block: "nearest", behavior:
            matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
      };
      button.onkeydown = e => {
        const step = {ArrowLeft:-1, ArrowUp:-1, ArrowRight:1, ArrowDown:1}[e.key];
        if (!step) return;
        e.preventDefault();
        this.positions[(this.positions.indexOf(button) + step + 6) % 6].focus();
      };
    }
    $("useChannel").onclick = () => {
      const channel = this.inspected;
      if (channel === null || channel === this.channel || this.connecting) return;
      this.selectChannel(channel);
      if (this.channel >= 0) {
        // Only this explicit action may replace a live stream. Native Listen
        // closes the old speaker before opening the selected channel.
        this.connecting = true;
        $("useChannel").disabled = true;
        this.flush();
        send("speaker", String(channel));
      }
    };
    $("spConnect").onclick = async () => {
      if (this.channel >= 0) {
        this.flush();
        send("speaker", "-1");
        return;
      }
      try {
        if (["Windows", "macOS"].includes(this.platform) && !this.capturing) {
          if (!this.audio)
            this.audio = new AudioContext({ latencyHint: "interactive" });
          await this.audio.resume();
        }
        this.late = 0;
        this.frames = 0;
        send("trim", String(this.trim));
        if (this.capturing) send("hostSink", $("hostSink").value);
        send("speaker", String(this.selectedChannel));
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
    $("hostSink").onchange = () => { $("spConnect").disabled = !$("hostSink").value; };
    const rear = $("rearMix");
    if (window.reevedMac) rear.add(new Option("Discrete 5.1 · keep silent channels silent", "discrete"));
    const savedMix = localStorage.getItem("rearMix");
    if (Array.from(rear.options).some(o => o.value === savedMix)) rear.value = savedMix;
    if (window.chrome?.webview || window.reevedMac) send("rearMix", rear.value);
    rear.onchange = () => {
      localStorage.setItem("rearMix", rear.value);
      send("rearMix", rear.value);
    };
    const lead = $("outputLead");
    const saved = localStorage.getItem("outputLead");
    if (["150", "240", "400"].includes(saved)) lead.value = saved;
    if (window.chrome?.webview || window.reevedMac) send("outputLead", lead.value);
    lead.onchange = () => {
      localStorage.setItem("outputLead", lead.value);
      send("outputLead", lead.value);
    };
    $("refreshOutputs").onclick = () => send("listOutputs");
    $("soundSettings").onclick = () => send("soundSettings");
    $("installCable").onclick = () => send("installCable");
    $("cableSetup").onclick = () => send("virtualCableSetup");
    $("captureOutput").onclick = () => send(this.capturing ? "stopOutput" : "startOutput", $("windowsEndpoint").value);
    $("windowsEndpoint").onchange = () => { $("captureOutput").disabled = !$("windowsEndpoint").value; };
    $("cinemaOpen").onclick = () => send("cinemaOpen", $("cinemaDelay").value);
    $("cinemaPlay").onclick = () =>
      send("cinemaTransport", this.playing ? "pause" : "play");
    $("cinemaStop").onclick = () => send("cinemaTransport", "stop");
    $("cinemaSeek").onchange = (e) =>
      send("cinemaSeek", String(Math.round(e.target.value)));
    $("cinemaTest").onclick = () => send("cinemaTest");
  }
  selectChannel(channel) {
    this.selectedChannel = Number.isInteger(channel) && channel >= 0 && channel <= 5 ? channel : 0;
    localStorage.setItem("speakerChannel", String(this.selectedChannel));
    this.drawMap();
  }
  count(channel) {
    return Math.max(this.counts[channel] || 0, this.occupants.filter(d => d.channel === channel).length);
  }
  drawMap() {
    if (tab !== "surround" || document.hidden) return;
    const mine = this.channel >= 0 ? this.channel : this.selectedChannel;
    for (const button of this.positions) {
      const channel = Number(button.dataset.channel), count = this.count(channel);
      button.classList.toggle("occupied", count > 0);
      button.classList.toggle("inspected", channel === this.inspected);
      button.setAttribute("aria-controls", "channelDetails");
      button.setAttribute("aria-expanded", String(channel === this.inspected));
      button.setAttribute("aria-pressed", String(channel === mine));
      button.setAttribute("aria-label", speakerNames[channel] + (channel === mine ? ", this device" : "") +
        (count ? ", " + count + " connected" : ", no connected speakers"));
    }
    $("channelDetails").hidden = this.inspected === null;
    if (this.inspected === null) return;
    const channel = this.inspected;
    const names = this.occupants.filter(d => d.channel === channel)
      .map(d => (d.id === workspace.id ? "This device · " : "") +
        d.platform + " · " + d.id.slice(-6).toUpperCase());
    const unknown = this.count(channel) - names.length;
    if (unknown) names.push(unknown + " unidentified " + (unknown === 1 ? "device" : "devices"));
    if (!names.length) names.push("No connected speakers");
    const key = JSON.stringify([channel, names]);
    if (key !== this.detailKey) {
      this.detailKey = key;
      $("channelName").textContent = speakerNames[channel];
      $("channelDevices").replaceChildren(...names.map(name => element("li", "", name)));
    }
    const use = $("useChannel");
    use.hidden = channel === mine;
    use.disabled = !!this.connecting;
    use.textContent = this.channel >= 0 ? "Switch to " + speakerNames[channel] : "Use this position";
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
      mac = state.platform === "macOS",
      host = (mac || state.platform === "Windows") && state.role === "host";
    const next = s.channel ?? -1;
    if (next !== this.channel) this.flush();
    if (next !== this.channel) this.inspected = next >= 0 ? next : null;
    this.channel = next;
    this.connecting = next >= 0 && s.status !== "Connected";
    this.platform = state.platform;
    $("cinemaHost").hidden = !host;
    $("routingTitle").textContent = mac ? "Mac sound output" : "Windows sound output";
    $("soundSettings").textContent = mac ? "Open Sound settings" : "Windows Sound";
    $("localVideo").hidden = mac;
    $("cinemaTest").hidden = mac;
    $("spHint").textContent = next >= 0
      ? "This device · " + speakerNames[next] + ". Tap a speaker to see its devices."
      : host
      ? s.capturing ? "Choose a separate local output if this computer also plays a speaker position." : "Connect each receiver to its speaker position."
      : state.role === "guest"
        ? "Choose the speaker position at this device, then connect."
        : mac ? "Choose Reeved Surround in Sound → Output to start hosting, or join a reeve as a speaker."
        : s.installedEdition
          ? "Select Reeved Surround in the Windows speaker picker to host a reeve and route audio automatically."
          : "Create a reeve on a Mac or Windows PC to route system audio. Other devices join it as speakers.";
    $("spStatus").textContent = s.status || "Off";
    $("spConnect").disabled = !host && state.role !== "guest";
    $("spConnect").textContent =
      next >= 0 ? "Disconnect speaker" : "Connect speaker";
    $("spStats").textContent =
      next >= 0
        ? Math.floor((s.rendered ?? this.frames) / 48000) +
          " seconds of audio · " +
          (s.late ?? this.late) +
          " late blocks" +
          (s.underruns == null ? "" : " · " + s.underruns + " output underruns · " +
            s.bufferMs + " ms output buffer")
        : "";
    $("hostSinkRow").hidden = !(host && s.capturing);
    if (!host) { this.capturing = false; return; }
    $("pickerHint").hidden = !s.installedEdition;
    $("pickerHint").textContent = s.installedEndpoint
      ? "Select Reeved Surround in the Windows speaker picker to route audio to this reeve."
      : "Windows is preparing Reeved Surround. If setup requested a restart, restart Windows to finish.";
    $("manualOutputSetup").hidden = !!s.installedEdition;
    if (mac) $("pickerHint").textContent = s.installedEndpoint
      ? "In Sound → Output, choose Reeved Surround. Allow microphone access for its virtual input. Audio goes to joined speakers."
      : "Install the Reeved package and restart your Mac to register the audio device.";
    const outputs = mac && s.installedEndpoint
      ? [{id:"reeved", name:"Reeved Surround"}, ...(s.outputs || [])] : s.outputs || [];
    const picker = $("windowsEndpoint");
    const key = JSON.stringify([outputs, s.endpoint]);
    if (key !== this.endpointKey) {
      this.endpointKey = key;
      const sink = $("hostSink");
      const lastSink = sink.value;
      const others = outputs.filter(o => o.id !== s.endpoint);
      sink.replaceChildren(new Option("Choose a different output", ""), ...others.map(o => new Option(o.name, o.id)));
      sink.value = others.some(o => o.id === lastSink) ? lastSink : "";
      const selected = s.endpoint || picker.value;
      picker.replaceChildren(new Option("Choose an output", ""), ...outputs.filter(o => !mac || o.id === s.endpoint).map(o => new Option(o.name, o.id)));
      picker.value = outputs.some(o => o.id === selected) ? selected : "";
    }
    this.capturing = !!s.capturing;
    picker.disabled = mac || this.capturing;
    $("captureOutput").disabled = !this.capturing && !picker.value;
    $("outputLead").disabled = this.capturing;
    $("captureOutput").textContent = this.capturing ? "Stop routing" : "Start routing";
    $("outputStatus").textContent = this.capturing ? "Routing from " + s.outputStatus :
      s.outputStatus || "Choose the output your apps will play through. Routing resumes next time you host.";
    $("hostSink").disabled = next >= 0;
    if (this.capturing && next < 0) $("spConnect").disabled = !$("hostSink").value;
    if (mac && !this.capturing) $("spConnect").disabled = true;
    this.playing = s.playing;
    $("cinemaPlay").textContent = s.playing ? "Pause" : "Play";
    $("cinemaPlay").disabled = this.capturing || !s.file;
    $("cinemaStop").disabled = this.capturing || (!s.file && !s.tone);
    $("cinemaTest").disabled = !!s.tone || !(s.counts || []).some((n) => n);
    const occupied = (s.counts || [])
      .map((n, i) => (n ? speakerNames[i] + " × " + n : ""))
      .filter(Boolean);
    $("cinemaMap").textContent = occupied.length
      ? occupied.join(" · ")
      : "No speakers connected.";
    $("cinemaFile").textContent =
      s.file || "Choose a local video or audio file.";
    $("cinemaFormat").textContent = this.capturing ? "System audio" :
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
    seek.disabled = this.capturing || !s.duration;
    seek.max = s.duration || 0;
    if (document.activeElement !== seek) seek.value = s.position || 0;
    const sec = Math.floor((s.position || 0) / 1000);
    $("cinemaTime").textContent =
      Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }
}
