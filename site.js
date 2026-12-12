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
const statusLine = document.getElementById("sync-state");
const timecode = document.getElementById("timecode");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let visible = false;
let blocked = false;
let held = false;
let armed = true;
let holdTime = 0;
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
  const running =
    visible &&
    !document.hidden &&
    !reduced.matches &&
    !held &&
    !failed &&
    !blocked;
  if (!running) film.pause();
  else if (film.paused) {
    film.play().catch((error) => {
      if (error.name === "AbortError") return;
      blocked = true;
      reconcileFilm();
    });
  }
  demo.classList.toggle("waiting", held);
  const message = failed
    ? "Preview unavailable"
    : reduced.matches || blocked
      ? "Shared playback"
      : held
        ? "Phone buffering · Both paused"
        : film.readyState < 3
          ? "Loading preview…"
          : "Playing together";
  if (statusLine.textContent !== message) statusLine.textContent = message;
  scheduleFilm();
}

function tick(now) {
  frameId = 0;
  if (!visible || document.hidden) return;
  const elapsed = Math.min(64, now - lastTick);
  lastTick = now;
  const box = story.getBoundingClientRect();
  const distance = box.height - stage.offsetHeight;
  // Short screens use the section's natural passage through the viewport.
  const progress =
    distance > 1
      ? -box.top / distance
      : (innerHeight - box.top) / (innerHeight + box.height);
  const target = Math.min(1, Math.max(0, progress));
  const eased = target * target * (3 - 2 * target);
  camera = reduced.matches
    ? 0.55
    : eased + (camera - eased) * Math.exp(-elapsed / 125);
  demo.style.setProperty("--camera", camera.toFixed(4));

  // One buffering event per pass. Allow a brief hold on fast scrolls and
  // finish automatically when the viewer stops halfway through the scene.
  if (!held && (camera < 0.22 || camera > 0.79)) armed = true;
  if (held) {
    holdTime += elapsed;
    if (
      holdTime >= 2000 ||
      (holdTime >= 700 && (camera < 0.33 || camera > 0.67))
    ) {
      held = false;
      reconcileFilm();
    }
  } else if (
    armed &&
    camera >= 0.38 &&
    camera <= 0.62 &&
    !film.paused &&
    film.readyState >= 3
  ) {
    armed = false;
    held = true;
    holdTime = 0;
    reconcileFilm();
    paintFilm();
  }
  if (!held) paintFilm();
  if (
    !reduced.matches &&
    (held || !film.paused || Math.abs(camera - eased) > 0.001)
  )
    scheduleFilm();
}
film.addEventListener("loadeddata", paintFilm);
film.addEventListener("canplay", reconcileFilm);
film.addEventListener("error", () => {
  failed = true;
  held = false;
  reconcileFilm();
});
reduced.addEventListener("change", () => {
  held = false;
  armed = true;
  reconcileFilm();
});
new IntersectionObserver(
  ([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRatio >= 0.25;
    if (visible) {
      if (film.readyState < 2 && film.preload !== "auto") film.preload = "auto";
    } else {
      held = false;
      armed = true;
    }
    reconcileFilm();
  },
  { threshold: [0, 0.25] },
).observe(demo);
document.addEventListener("visibilitychange", reconcileFilm);
window.addEventListener("scroll", scheduleFilm, { passive: true });
window.addEventListener("resize", scheduleFilm);
