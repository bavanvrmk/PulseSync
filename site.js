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

const preview = document.querySelector(".timecard");
const clock = document.getElementById("timecode");
const play = document.getElementById("preview-play");
const buffer = document.getElementById("preview-buffer");
const state = document.getElementById("sync-state");
let playing = false;
let buffering = false;
let position = 42;
let timer;
let visible = false;

function drawTime() {
  clock.textContent = "00:" + String(position).padStart(2, "0");
  preview.style.setProperty("--progress", (position / 60) * 100 + "%");
}

function schedulePreview() {
  clearInterval(timer);
  if (!playing || buffering || !visible || document.hidden) return;
  timer = setInterval(() => {
    position = (position + 1) % 60;
    drawTime();
  }, 1000);
}

function updatePreview() {
  state.textContent = buffering
    ? "Buffering together"
    : playing
      ? "Playing together"
      : "Paused";
  play.textContent = playing ? "Pause preview" : "Play preview";
  buffer.disabled = !playing;
  buffer.textContent = buffering ? "Finish buffering" : "Simulate buffering";
  preview.classList.toggle("buffering", buffering);
  schedulePreview();
}

play.addEventListener("click", () => {
  playing = !playing;
  buffering = false;
  updatePreview();
});
buffer.addEventListener("click", () => {
  buffering = !buffering;
  updatePreview();
});
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  schedulePreview();
}).observe(preview);
document.addEventListener("visibilitychange", schedulePreview);
