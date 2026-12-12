"use strict";
const validVideo = (id) => /^[\w-]{11}$/.test(id);
const validDevice = (id) => /^[a-f0-9]{16}$/.test(id);
const buffers = ["500", "1000", "1800"];
function saved(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
class Workspace {
  constructor() {
    const settings = saved("studio.preferences", {});
    const pages = Array.from(document.querySelectorAll("nav [data-tab]"), b => b.dataset.tab);
    this.settings = {
      start: pages.includes(settings.start) ? settings.start : "playback",
      private: settings.private === true,
      buffer: buffers.includes(settings.buffer) ? settings.buffer : "1000",
    };
    this.id = localStorage.getItem("studio.device");
    if (!validDevice(this.id)) {
      this.id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
      localStorage.setItem("studio.device", this.id);
    }
    this.presets = saved("studio.presets", []);
    if (!Array.isArray(this.presets)) this.presets = [];
    this.members = new Map();
    this.speakerRoster = new Map();
    this.reportedCounts = [];
    this.pending = null;
    this.activePreset = null;
    this.ids = [];
    this.titles = new Map();
    this.importGeneration = 0;
    this.titleRetryAfter = new Map();
    this.lookupActive = false;
    $("startupPage").replaceChildren(
      ...pages.map(
        (k) =>
          new Option(
            document.querySelector('[data-tab="' + k + '"]').textContent,
            k,
          ),
      ),
    );
    $("startupPage").value = this.settings.start;
    $("bufferDefault").value = this.settings.buffer;
    $("privateDefault").value = this.settings.private ? "private" : "public";
    $("cinemaDelay").value = this.settings.buffer;
    const systemTheme = matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const pref = localStorage.getItem("studio.theme") || "system";
      document.documentElement.dataset.theme = pref === "system" ? ((state.systemDark ?? systemTheme.matches) ? "dark" : "light") : pref;
      for (const input of document.querySelectorAll("[name=theme]")) input.checked = input.value === pref;
    };
    for (const input of document.querySelectorAll("[name=theme]")) input.onchange = () => {
      localStorage.setItem("studio.theme", input.value); applyTheme();
    };
    this.applyTheme = applyTheme;
    systemTheme.addListener(applyTheme);
    applyTheme();
    $("morePages").onclick = () => $("moreSheet").showModal();
    $("closeMore").onclick = () => $("moreSheet").close();
    for (const key of ["presets","settings","about"]) {
      const item = document.querySelector('nav [data-tab="'+key+'"]').cloneNode(true);
      item.removeAttribute("data-tab"); item.removeAttribute("aria-current");
      item.onclick = () => { $("moreSheet").close(); tabs(key); };
      $("moreLinks").append(item);
    }
    $("prefs").onsubmit = (e) => {
      e.preventDefault();
      this.settings = {
        start: $("startupPage").value,
        private: $("privateDefault").value === "private",
        buffer: $("bufferDefault").value,
      };
      post("roomPrivacy", this.settings.private ? "private" : "public");
      localStorage.setItem("studio.preferences", JSON.stringify(this.settings));
      $("cinemaDelay").value = this.settings.buffer;
      $("prefsFeedback").textContent = "Preferences saved on this device.";
    };
    $("presetForm").onsubmit = (e) => {
      e.preventDefault();
      this.savePreset();
    };
    $("videoForm").onsubmit = (e) => {
      e.preventDefault();
      this.addLink();
    };
    this.drawPresets();
    this.drawQueue();
  }
  deviceConfig() {
    return {
      id: this.id,
      channel: surround.selectedChannel,
      trim: surround.trim,
      platform: state.platform === "Android" ? "Android" : "Windows",
    };
  }
  newRoom() {
    this.importGeneration++;
    this.cancelImport?.();
    this.members.clear();
    this.speakerRoster.clear();
    this.reportedCounts = [];
    this.lastCounts = "";
    surround.inspected = null;
    this.lastAnnouncement = "";
    this.activePreset = null;
    this.ids = [];
    this.draft = null;
    this.drawQueue();
    if (state.role === "host" && this.pending) {
      const p = this.pending;
      this.pending = null;
      this.apply(p);
    }
    if (state.role === "local") this.pending = null;
    if (state.role !== "guest" && this.settings) {
      const last = saved("studio.playlist", []);
      coordinator.items = Array.isArray(last)
        ? last.filter(validVideo).slice(0, 64)
        : [];
      if (coordinator.items.length) {
        coordinator.video = coordinator.items[0];
        coordinator.mode = "pause";
        coordinator.playlist();
      }
    }
  }
  update() {
    $("aboutPlatform").textContent = state.platform;
    if (visiblePlayer()) this.lookupTitles();
    const cfg = this.deviceConfig(),
      active = state.surround?.status === "Connected" ? state.surround.channel : -1,
      msg = ["device", cfg.id, cfg.channel, cfg.trim, cfg.platform, active].join(" ");
    if (state.role === "guest" && this.lastAnnouncement !== msg) {
      this.lastAnnouncement = msg;
      post("request", msg);
    }
    if (state.role === "host") {
      this.setSpeaker("host", cfg, active);
      const counts = state.surround?.counts || [0,0,0,0,0,0];
      const frame = "speaker-counts " + counts.join(" ");
      if (this.lastCounts !== frame) { this.lastCounts = frame; post("publish", frame); }
      this.reportedCounts = counts;
    }
    this.drawSpeakers();
  }
  drawSpeakers() {
    // Maintain the roster even while another tab or Activity is visible.
    // Only the DOM work in drawMap needs to wait until the map is on screen.
    surround.occupants = [...this.speakerRoster.values()].filter(d => d.id !== this.id);
    if (state.surround?.status === "Connected")
      surround.occupants.push({...this.deviceConfig(), channel:state.surround.channel});
    surround.counts = this.reportedCounts;
    surround.drawMap();
  }
  setSpeaker(peer, cfg, active) {
    const previous = this.speakerRoster.get(peer);
    if (previous && (active < 0 || previous.id !== cfg.id)) {
      this.speakerRoster.delete(peer);
      post("publish", "speaker-off " + previous.id);
    }
    if (active < 0 || previous?.id === cfg.id && previous.channel === active && previous.platform === cfg.platform) return;
    this.speakerRoster.set(peer,{id:cfg.id,platform:cfg.platform,channel:active});
    post("publish", ["speaker-at",cfg.id,cfg.platform,active].join(" "));
  }
  speakerFrame(line) {
    const [op,id,platform,ch] = line.split(" ");
    if (op === "speaker-counts") {
      if (/^speaker-counts(?: [0-9]{1,2}){6}$/.test(line)) this.reportedCounts = line.split(" ").slice(1).map(Number);
    } else if (op === "speaker-at") {
      if (validDevice(id) && ["Android","Windows"].includes(platform) && /^[0-5]$/.test(ch))
        this.speakerRoster.set(id,{id,platform,channel:Number(ch)});
    } else if (op === "speaker-off") this.speakerRoster.delete(id);
    else return false;
    this.drawSpeakers();
    return true;
  }
  memberMessage(peer, line) {
    if (line === "device-left") {
      this.setSpeaker(peer, {}, -1);
      this.members.delete(peer);
      this.drawSpeakers();
      return false;
    }
    const [op, id, ch, trim, platform, active] = line.split(" ");
    if (op !== "device") return false;
    if (!validDevice(id) || !this.validConfig(ch, trim)) return true;
    const fresh = this.members.get(peer)?.id !== id;
    // A reconnect can announce the same device before the old socket closes.
    // Its delayed departure must not erase the replacement speaker.
    if (fresh) {
      for (const [other, member] of this.members) {
        if (other !== peer && member.id === id) {
          this.members.delete(other);
          this.setSpeaker(other, {}, -1);
        }
      }
    }
    this.members.set(peer, {
      id,
      channel: +ch,
      trim: +trim,
      platform: platform === "Android" ? "Android" : "Windows",
    });
    this.setSpeaker(peer, this.members.get(peer), /^[0-5]$/.test(active) ? Number(active) : -1);
    if (fresh) {
      for (const d of this.speakerRoster.values())
        post("publish", ["speaker-at",d.id,d.platform,d.channel].join(" "));
      if (this.lastCounts) post("publish",this.lastCounts);
    }
    this.drawSpeakers();
    if (fresh && this.activePreset) this.restorePeer(this.activePreset, id);
    return true;
  }
  validConfig(ch, trim) {
    return (
      /^[0-5]$/.test(ch) && /^-?\d{1,3}$/.test(trim) && Math.abs(+trim) <= 250
    );
  }
  restorePeer(p, id) {
    const c = p.devices.find((d) => d.id === id);
    if (c) post("publish", ["layout", id, c.channel, c.trim].join(" "));
  }
  restoreMessage(line) {
    const [op, id, ch, trim] = line.split(" ");
    if (op !== "layout") return false;
    if (id === this.id && this.validConfig(ch, trim))
      this.localConfig({ channel: +ch, trim: +trim });
    return true;
  }
  localConfig(c) {
    if (!c || !this.validConfig(c.channel, c.trim)) return;
    const same = surround.channel === c.channel;
    surround.selectChannel(c.channel);
    $("spTrim").value = String(c.trim);
    $("spTrim").oninput({ target: $("spTrim") });
    if (surround.channel >= 0 && !same) post("speaker", String(c.channel));
  }
  savePreset() {
    const name = $("presetName").value.trim();
    if (!name) return;
    if (this.presets.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      $("presetFeedback").textContent =
        "Choose a different name, or update the existing preset.";
      return;
    }
    this.presets.push(this.capture(name));
    this.storePresets();
    $("presetName").value = "";
    $("presetFeedback").textContent = "Reeve preset saved.";
  }
  capture(name) {
    const devices = [this.deviceConfig(), ...this.members.values()];
    return {
      name,
      private: state.role === "host" ? !!state.privateHost : this.settings.private,
      buffer: $("cinemaDelay").value,
      devices,
      owner: this.id,
    };
  }
  storePresets() {
    localStorage.setItem("studio.presets", JSON.stringify(this.presets));
    this.drawPresets();
  }
  apply(p) {
    if (state.role === "joining") {
      $("presetFeedback").textContent = "Wait for the reeve to connect.";
      return;
    }
    if (state.role === "local") {
      this.pending = p;
      post("host", p.private ? "private" : "public");
      return;
    }
    this.localConfig(p.devices.find((c) => c.id === this.id));
    $("cinemaDelay").value = p.buffer;
    if (state.role === "host") {
      this.activePreset = p;
      for (const c of this.members.values()) this.restorePeer(p, c.id);
    }
    $("presetFeedback").textContent =
      "Layout applied. Connect any inactive speakers in Surround." +
      (state.role === "host" && !!state.privateHost !== p.private
        ? " This reeve keeps its current access setting."
        : "");
  }
  entry(title, detail) {
    const r = element("div", "entry"),
      b = element("div");
    b.append(element("strong", "", title), element("p", "", detail));
    const actions = element("div", "tools");
    r.append(b, actions);
    return [r, actions];
  }
  button(parent, label, fn, disabled = false, description = "") {
    const b = element("button", "", label);
    b.type = "button";
    b.disabled = disabled;
    if (description) b.setAttribute("aria-label", description);
    b.onclick = fn;
    parent.append(b);
  }
  drawPresets() {
    const rows = $("presetRows");
    rows.replaceChildren();
    if (!this.presets.length)
      empty(
        rows,
        "No saved presets",
        "Save a setup to reuse it in a future reeve.",
      );
    for (const p of this.presets) {
      const [r, actions] = this.entry(
        p.name,
        p.devices.length +
          " device" +
          (p.devices.length === 1 ? "" : "s") +
          " · " +
          p.buffer +
          " ms · " +
          (p.private ? "Private" : "Public"),
      );
      r.firstChild.append(
        element(
          "p",
          "",
          p.devices
            .map(
              (d) =>
                d.platform +
                " · " +
                speakerNames[d.channel] +
                " (" +
                d.trim +
                " ms)",
            )
            .join(" / "),
        ),
      );
      this.button(actions, "Apply", () => this.apply(p));
      this.button(actions, "Update", () => {
        if (!confirm("Replace the saved setup for “" + p.name + "”?")) return;
        Object.assign(p, this.capture(p.name));
        this.storePresets();
        $("presetFeedback").textContent = "Preset updated.";
      });
      this.button(actions, "Delete", () => {
        if (!confirm("Delete “" + p.name + "”?")) return;
        this.presets = this.presets.filter((x) => x !== p);
        if (this.activePreset === p) this.activePreset = null;
        this.storePresets();
      });
      rows.append(r);
    }
  }
  listFrame(line) {
    const [_, op, ...params] = line.split(" ");
    if (op === "begin") {
      this.draft = [];
      return;
    }
    if (!this.draft) return;
    if (op === "items") {
      this.draft.push(...params.filter(validVideo));
      return;
    }
    if (op === "done") {
      this.ids = this.draft.slice(0, 64);
      this.draft = null;
      this.current = params[0];
      if (state.role !== "guest")
        localStorage.setItem("studio.playlist", JSON.stringify(this.ids));
      this.drawQueue();
    }
  }
  drawQueue() {
    const rows = $("playlistRows");
    const visible = tab === "youtube" && !document.hidden;
    const motion = visible && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const previous = new Map();
    if (motion) {
      for (const row of rows.querySelectorAll("[data-track]"))
        previous.set(row.dataset.track, row.getBoundingClientRect().top);
    }
    const focused = document.activeElement;
    const track = focused?.closest("[data-track]")?.dataset.track;
    const action = focused?.textContent;
    rows.replaceChildren();
    $("queueCount").textContent = this.ids.length + " / 64";
    if (!this.ids.length)
      empty(
        rows,
        "Queue is empty",
        "Add a YouTube video or a public playlist to start.",
      );
    for (const [i, id] of this.ids.entries()) {
      const [r, actions] = this.entry(
        this.titles.get(id) || "YouTube video · " + id,
        (id === this.current ? "Selected · " : "") + "Track " + (i + 1),
      );
      r.dataset.track = id;
      if (id === this.current) r.classList.add("current");
      for (const [label, op, disabled] of [
        ["Play", "pick", false],
        ["↑", "up", i === 0],
        ["↓", "down", i === this.ids.length - 1],
        ["Remove", "drop", false],
      ])
        this.button(
          actions,
          label,
          () => request(op + " " + id),
          disabled,
          { up: "Move up", down: "Move down", pick: "Play", drop: "Remove" }[
            op
          ] +
            " track " +
            (i + 1),
        );
      rows.append(r);
      if (track === id)
        [...actions.children].find(b => b.textContent === action && !b.disabled)?.focus({preventScroll:true});
    }
    if (motion) {
      const moves = [...rows.children].map(row => [row, previous.get(row.dataset.track),
        row.getBoundingClientRect().top]);
      for (const [row, before, after] of moves) {
        if (before === after) continue;
        const from = before === undefined ? 4 : before - after;
        row.animate([{ transform: "translateY(" + from + "px)" }, { transform: "none" }],
          {duration: 150, easing: "ease-out"});
      }
    }
  }
  async lookupTitles() {
    if (this.lookupActive) return;
    this.lookupActive = true;
    try {
      for (const id of this.ids) {
        if (!visiblePlayer()) break;
        if (this.titles.has(id) || Date.now() < (this.titleRetryAfter.get(id) || 0)) continue;
        this.titleRetryAfter.set(id, Date.now() + 60000);
        try {
          const res = await fetch(
            "https://www.youtube.com/oembed?format=json&url=" +
              encodeURIComponent("https://www.youtube.com/watch?v=" + id),
            { credentials: "omit", signal: AbortSignal.timeout(5000) },
          );
          if (!res.ok) continue;
          const metadata = await res.json();
          if (typeof metadata.title === "string") {
            this.titles.set(id, metadata.title);
            this.titleRetryAfter.delete(id);
            if (visiblePlayer() && this.ids.includes(id)) this.drawQueue();
          }
        } catch {
          /* Video IDs remain usable when metadata is unavailable. */
        }
      }
    } finally {
      this.lookupActive = false;
    }
  }
  async addLink() {
    const raw = $("url").value.trim();
    let list = null;
    try {
      const u = new URL(raw);
      if (
        [
          "youtube.com",
          "www.youtube.com",
          "m.youtube.com",
          "music.youtube.com",
          "youtu.be",
        ].includes(u.hostname)
      )
        list = u.searchParams.get("list");
    } catch {}
    const generation = this.importGeneration;
    try {
      let ids;
      if (list && /^[\w-]{2,100}$/.test(list)) {
        if (this.cancelImport) return;
        $("queueFeedback").textContent = "Reading YouTube playlist…";
        ids = await this.importList(list);
      } else {
        const id = player.videoId(raw);
        if (!id) throw Error("Enter a YouTube video or public playlist link.");
        ids = [id];
      }
      if (generation !== this.importGeneration || tab !== "youtube") return;
      const unique = [...new Set(ids)].filter(
        (id) => validVideo(id) && !this.ids.includes(id),
      );
      const add = unique.slice(0, 64 - this.ids.length);
      for (let i = 0; i < add.length; i += 8)
        request("append " + add.slice(i, i + 8).join(" "));
      $("url").value = "";
      $("queueFeedback").textContent = add.length
        ? "Added " +
          add.length +
          " video" +
          (add.length === 1 ? "" : "s") +
          (add.length < unique.length ? " (queue limit reached)." : ".")
        : this.ids.length === 64
          ? "Queue is full."
          : "Already in the queue.";
    } catch (e) {
      if (generation === this.importGeneration)
        $("queueFeedback").textContent = e.message;
    }
  }
  importList(list) {
    return new Promise((resolve, reject) => {
      const preview = $("importPreview"),
        mount = document.createElement("div");
      preview.replaceChildren(mount);
      preview.hidden = false;
      let loader,
        timer,
        timeout,
        finished = false;
      const finish = (ids) => {
        if (finished) return;
        finished = true;
        clearInterval(timer);
        clearTimeout(timeout);
        loader?.destroy();
        preview.replaceChildren();
        preview.hidden = true;
        this.cancelImport = null;
        if (ids?.length) resolve(ids);
        else
          reject(
            Error(
              "This playlist could not be read. Check its visibility or add individual video links.",
            ),
          );
      };
      this.cancelImport = () => finish(null);
      loader = new IsolatedPlayer(mount, {
          onReady: () => {
            loader.mute();
            loader.cuePlaylist({ listType: "playlist", list });
            timer = setInterval(() => {
              const ids = loader.getPlaylist?.();
              if (ids?.length) finish(ids);
            }, 250);
          },
          onError: () => finish(null),
      });
      timeout = setTimeout(() => finish(null), 15000);
    });
  }
}
