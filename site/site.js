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

// Decode once. Both projected screens sample this same frame on each draw.
function createFilmPreview() {
  const film = document.getElementById("shared-film");
  const status = document.getElementById("sync-state");
  const time = document.getElementById("timecode");
  const texture = document.createElement("canvas");
  texture.width = 640;
  texture.height = 360;
  const context = texture.getContext("2d");
  let armed = true,
    held = false,
    blocked = false,
    running = false;
  let elapsed = 0,
    lastFrame = -1;
  function stop() {
    running = held = false;
    armed = true;
    film.pause();
  }
  function update(progress, delta) {
    if (!held && (progress < 0.22 || progress > 0.79)) armed = true;
    if (held) {
      elapsed += delta;
      if (
        elapsed >= 2000 ||
        (elapsed >= 700 && (progress < 0.33 || progress > 0.67))
      )
        held = false;
    } else if (
      armed &&
      progress >= 0.38 &&
      progress <= 0.62 &&
      !film.paused &&
      film.readyState >= 3
    ) {
      armed = false;
      held = true;
      elapsed = 0;
    }
    const play = !held && !film.error && !blocked;
    if (play !== running) {
      running = play;
      if (play)
        film.play().catch((error) => {
          if (error.name !== "AbortError") blocked = true;
        });
      else film.pause();
    }
    if (film.readyState >= 2 && lastFrame !== film.currentTime) {
      lastFrame = film.currentTime;
      context.drawImage(film, 0, 0, 640, 360);
      const label = "0:" + String(Math.floor(lastFrame)).padStart(2, "0");
      if (time.textContent !== label) time.textContent = label;
    }
    const message =
      film.error || blocked
        ? "Preview unavailable"
        : held
          ? "Phone buffering · Both paused"
          : film.readyState < 3
            ? "Loading preview…"
            : "Playing together";
    if (status.textContent !== message) {
      status.textContent = message;
      status.closest(".sound-stage").classList.toggle("waiting", held);
    }
    return {
      failed: blocked || !!film.error,
      texture: lastFrame >= 0 ? texture : null,
      held,
      played: film.duration ? film.currentTime / film.duration : 0,
    };
  }
  return { update, stop };
}
