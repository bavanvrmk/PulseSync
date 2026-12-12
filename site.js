"use strict";

const art = document.querySelector(".art");
const pointerMotion = matchMedia(
  "(hover: hover) and (prefers-reduced-motion: no-preference)",
);
art.addEventListener("pointermove", (event) => {
  if (!pointerMotion.matches) return;
  const box = art.getBoundingClientRect();
  art.style.setProperty(
    "--tilt",
    8 * ((event.clientX - box.left) / box.width - 0.5) + "deg",
  );
  art.style.setProperty(
    "--pitch",
    -5 * ((event.clientY - box.top) / box.height - 0.5) + "deg",
  );
});
art.addEventListener("pointerleave", () => {
  art.style.removeProperty("--tilt");
  art.style.removeProperty("--pitch");
});

const story = document.querySelector(".sync-story");
const stage = story.querySelector(".watch");
const demo = story.querySelector(".sync-demo");
const film = document.getElementById("shared-film");
const displays = [...demo.querySelectorAll("canvas")].map((screen) =>
  screen.getContext("2d"),
);
const play = document.getElementById("preview-play");
const buffer = document.getElementById("preview-buffer");
const statusLine = document.getElementById("sync-state");
const timecode = document.getElementById("timecode");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let visible = false;
let requested = !reduced.matches;
let held = false;
let demonstrated = false;
let runningTime = 0;
let releaseAt = 0;
let lastTick = 0;
let lastFrame = -1;
let camera = 0;
let frameId = 0;
let failed = false;

// Both displays receive the same decoded frame, even across pauses and loop boundaries.
function paintFilm() {
  if (film.readyState < 2 || lastFrame === film.currentTime) return;
  lastFrame = film.currentTime;
  displays[0].drawImage(film, 0, 0, 640, 360);
  displays[1].drawImage(displays[0].canvas, 0, 0);
  demo.style.setProperty("--played", String(film.currentTime / film.duration));
  timecode.textContent = "0:" + String(Math.floor(lastFrame)).padStart(2, "0");
}
function scheduleFilm() {
  if (visible && !document.hidden && !frameId)
    frameId = requestAnimationFrame(tick);
}
function reconcileFilm() {
  const running = requested && visible && !document.hidden && !held && !failed;
  if (!running) film.pause();
  else if (film.paused)
    film.play().catch((error) => {
      if (error.name === "AbortError") return;
      requested = false;
      reconcileFilm();
    });
  demo.classList.toggle("waiting", held);
  play.textContent = requested ? "Pause preview" : "Play preview";
  play.disabled = failed;
  buffer.disabled = failed || !requested;
  buffer.textContent = held ? "Resume together" : "Simulate buffering";
  statusLine.textContent = failed
    ? "Preview unavailable"
    : held
      ? "Phone buffering · Both paused"
      : !requested
        ? "Preview paused"
        : film.readyState < 3
          ? "Loading preview…"
          : "Playing together";
  scheduleFilm();
}
function holdFilm() {
  demonstrated = true;
  held = true;
  releaseAt = performance.now() + 2000;
  reconcileFilm();
  paintFilm();
}
function tick(now) {
  frameId = 0;
  if (!visible || document.hidden) return;
  const elapsed = Math.min(80, now - lastTick);
  lastTick = now;
  const room = story.getBoundingClientRect();
  const distance = room.height - stage.offsetHeight;
  const target =
    reduced.matches || distance < 1
      ? 0.55
      : Math.min(1, Math.max(0, -room.top / distance));
  camera = reduced.matches
    ? target
    : target + (camera - target) * Math.exp(-elapsed / 105);
  demo.style.setProperty("--camera", camera.toFixed(4));
  if (held && now >= releaseAt) {
    held = false;
    reconcileFilm();
  }
  if (!film.paused && film.readyState >= 3) {
    runningTime += elapsed;
    if (
      !demonstrated &&
      !reduced.matches &&
      runningTime > 1100 &&
      (camera > 0.39 || runningTime > 2700)
    )
      holdFilm();
  }
  if (!held) paintFilm();
  if ((requested && !failed) || Math.abs(camera - target) > 0.001)
    scheduleFilm();
}
play.addEventListener("click", () => {
  requested = !requested;
  held = false;
  reconcileFilm();
});
buffer.addEventListener("click", () => {
  if (!held) return holdFilm();
  held = false;
  reconcileFilm();
});
film.addEventListener("loadeddata", paintFilm);
film.addEventListener("canplay", reconcileFilm);
film.addEventListener("error", () => {
  failed = true;
  reconcileFilm();
});
reduced.addEventListener("change", () => {
  if (reduced.matches) {
    requested = false;
    held = false;
  }
  reconcileFilm();
});
new IntersectionObserver(
  ([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRatio >= 0.35;
    if (visible && film.readyState < 2 && film.preload !== "auto")
      film.preload = "auto";
    reconcileFilm();
  },
  { threshold: [0, 0.35] },
).observe(demo);
document.addEventListener("visibilitychange", reconcileFilm);
window.addEventListener("scroll", scheduleFilm, { passive: true });
window.addEventListener("resize", scheduleFilm);
