"use strict";

const channels = [
  ["FL", "Front left", 1, 1, -45],
  ["C", "Center", 2, 1, 0],
  ["FR", "Front right", 3, 1, 45],
  ["LFE", "Subwoofer", 3, 2, 90],
  ["SL", "Surround left", 1, 3, -135],
  ["SR", "Surround right", 3, 3, 135],
];
const map = document.getElementById("map");
const reading = document.getElementById("reading");
for (const [code, name, col, row, angle] of channels) {
  const button = document.createElement("button");
  button.type = "button";
  button.style.gridArea = row + " / " + col;
  button.setAttribute("aria-label", name);
  button.setAttribute("aria-pressed", String(code === "FL"));
  button.textContent = code;
  button.addEventListener("click", () => {
    map
      .querySelector('[aria-pressed="true"]')
      .setAttribute("aria-pressed", "false");
    button.setAttribute("aria-pressed", "true");
    map.style.setProperty("--direction", angle + "deg");
    reading.textContent = name;
    document
      .querySelector(".channel-indicator .current")
      .classList.remove("current");
    segment.classList.add("current");
  });
  const segment = document.createElement("i");
  segment.classList.toggle("current", code === "FL");
  document.querySelector(".channel-indicator").append(segment);
  map.append(button);
}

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
