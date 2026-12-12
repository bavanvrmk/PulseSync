"use strict";

(() => {
  const room = document.querySelector(".sound-story");
  const canvas = document.getElementById("room-scene");
  const ctx = canvas.getContext("2d");
  const map = document.getElementById("map");
  const reading = document.getElementById("reading");
  const sticky = document.querySelector(".sound-sticky");
  const hitAreas = [];
  let selectionScroll = 0;
  const steps = [...document.querySelectorAll(".route-steps li")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const positions = [
    { code: "FL", name: "Front left", x: -2.65, z: -1.55 },
    { code: "C", name: "Center", x: 0, z: -3.05 },
    { code: "FR", name: "Front right", x: 2.65, z: -1.55 },
    { code: "LFE", name: "Subwoofer", x: 3.05, z: -0.12 },
    { code: "SL", name: "Surround left", x: -2.48, z: 1.85 },
    { code: "SR", name: "Surround right", x: 1.95, z: 1.95 },
  ];
  let selected = positions[0],
    visible = false,
    frame = 0,
    selectedAt = -Infinity;
  const clamp = (value) => Math.max(0, Math.min(1, value));
  const ease = (value) => {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  };
  const mix = (a, b, t) => a + (b - a) * t;

  function schedule() {
    if (visible && !frame && !document.hidden)
      frame = requestAnimationFrame(draw);
  }

  for (const position of positions) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = position.code;
    button.setAttribute("aria-label", position.name);
    button.setAttribute("aria-pressed", String(position === selected));
    button.addEventListener("click", () => {
      selected = position;
      for (const item of map.children)
        item.setAttribute("aria-pressed", String(item === button));
      reading.textContent = position.name;
      canvas.setAttribute(
        "aria-label",
        "Windows host routing audio to " +
          position.name +
          " in the six-channel layout.",
      );
      selectedAt = performance.now();
      selectionScroll = window.scrollY;
      schedule();
    });
    map.append(button);
  }

  function draw(now) {
    frame = 0;
    if (!visible || !ctx) return;
    const box = room.getBoundingClientRect();
    const distance = box.height - sticky.offsetHeight;
    const progress =
      reduced.matches || distance < 1 ? 1 : clamp(-box.top / distance);
    if (Math.abs(window.scrollY - selectionScroll) > 48) selectedAt = -Infinity;
    const manual = Number.isFinite(selectedAt);
    hitAreas.length = 0;
    const spread = manual ? 1 : ease((progress - 0.08) / 0.5);
    const stage =
      manual && progress < 0.67 ? 2 : Math.min(2, Math.floor(progress * 3));
    steps.forEach((step, i) => step.classList.toggle("active", stage === i));
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (
      canvas.width !== Math.round(width * dpr) ||
      canvas.height !== Math.round(height * dpr)
    ) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const yaw = mix(-0.3, 0.12, spread),
      tilt = mix(0.26, 0.73, spread);
    const unit = Math.min(width / 7.9, height / 5.3) * mix(2.5, 1, spread);
    const camera = 13;
    const project = ([x, y, z]) => {
      const side = x * Math.cos(yaw) - z * Math.sin(yaw),
        depth = x * Math.sin(yaw) + z * Math.cos(yaw);
      const k =
        (unit * camera) /
        (camera - depth * Math.cos(tilt) - y * Math.sin(tilt));
      return [
        width * 0.49 + side * k,
        height * mix(0.62, 0.54, spread) +
          (depth * Math.sin(tilt) - y * Math.cos(tilt)) * k,
      ];
    };
    function path(points, fill, stroke, lineWidth = 1, close = true) {
      ctx.beginPath();
      points
        .map(project)
        .forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (close) ctx.closePath();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
    }
    function ellipse(x, y, z, rx, rz, color, stroke) {
      path(
        Array.from({ length: 64 }, (_, i) => {
          const a = (i * Math.PI) / 32;
          return [x + Math.cos(a) * rx, y, z + Math.sin(a) * rz];
        }),
        color,
        stroke,
      );
    }
    function textAt(label, point, color, size) {
      const [x, y] = project(point);
      ctx.fillStyle = color;
      ctx.textAlign = "center";
      ctx.font = "600 " + size + "px Consolas,monospace";
      ctx.fillText(label, x, y);
    }
    const orange = "#ff804c",
      pale = "#f1ecda";
    for (const radius of [1.25, 2.1, 3.28, 3.48])
      ellipse(
        0,
        -0.02,
        0,
        radius,
        radius * 0.78,
        null,
        "rgba(202,194,162,.19)",
      );
    function laptop() {
      ellipse(0, -0.01, 0.16, 0.99, 0.64, "rgba(0,0,0,.26)");
      path(
        [
          [-0.79, 0.06, -0.32],
          [0.79, 0.06, -0.32],
          [0.87, 0.06, 0.57],
          [-0.87, 0.06, 0.57],
        ],
        "#b1afa2",
        "#ded9c5",
      );
      path(
        [
          [-0.87, 0.06, 0.57],
          [0.87, 0.06, 0.57],
          [0.84, 0, 0.57],
          [-0.85, 0, 0.57],
        ],
        "#68695d",
      );
      for (let i = 0; i < 4; i++)
        path(
          [
            [-0.62, 0.07, -0.25 + i * 0.083],
            [0.62, 0.07, -0.25 + i * 0.083],
          ],
          null,
          "#53584f",
          Math.max(1, unit * 0.034),
          false,
        );
      path(
        [
          [-0.2, 0.07, 0.17],
          [0.2, 0.07, 0.17],
          [0.21, 0.07, 0.42],
          [-0.21, 0.07, 0.42],
        ],
        "#9c9e8e",
        "#777c70",
      );
      const screen = (x, y) => [x, y, -0.34 - y * 0.12];
      path(
        [
          screen(-0.81, 0.07),
          screen(0.81, 0.07),
          screen(0.81, 1.13),
          screen(-0.81, 1.13),
        ],
        "#2d302a",
        "#b1b5a2",
        1.5,
      );
      path(
        [
          screen(-0.74, 0.13),
          screen(0.74, 0.13),
          screen(0.74, 1.06),
          screen(-0.74, 1.06),
        ],
        "#171b18",
      );
      if (spread < 0.42) {
        textAt("SOUND OUTPUT", screen(0, 0.87), pale, Math.max(7, unit * 0.08));
        textAt(
          "Speakers",
          screen(0, 0.66),
          "#c1c4b5",
          Math.max(8, unit * 0.098),
        );
        path(
          [
            screen(-0.68, 0.52),
            screen(0.68, 0.52),
            screen(0.68, 0.23),
            screen(-0.68, 0.23),
          ],
          progress > 0.025 ? "#f08a55" : "#454a3e",
        );
        textAt(
          "Reeved Surround",
          screen(0, 0.32),
          progress > 0.025 ? "#1b211c" : pale,
          Math.max(8, unit * 0.107),
        );
        return;
      }
      for (let i = 0; i < 19; i++) {
        const h =
          0.06 + 0.24 * Math.abs(Math.sin(i * 0.84) * Math.cos(i * 0.23));
        const x = -0.55 + i * 0.061;
        path(
          [screen(x, 0.7 - h * 0.5), screen(x, 0.7 + h * 0.5)],
          null,
          orange,
          Math.max(1.3, unit * 0.028),
          false,
        );
      }
      textAt(
        "REEVED SURROUND",
        screen(0, 0.39),
        pale,
        Math.max(7, unit * 0.102),
      );
    }
    function speaker(p) {
      const active = p === selected;
      const sub = p.code === "LFE",
        wide = p.code === "C";
      const w = sub ? 0.39 : wide ? 0.57 : 0.32,
        h = (sub ? 0.63 : wide ? 0.44 : 0.94) * spread,
        d = sub ? 0.36 : 0.25;
      const angle = p.x < 0 ? 0.18 : -0.18;
      const local = (x, y, z) => [
        p.x + x * Math.cos(angle) + z * Math.sin(angle),
        y,
        p.z - x * Math.sin(angle) + z * Math.cos(angle),
      ];
      if (spread > 0.85) {
        const [cx, cy] = project(local(0, h * 0.5, 0));
        hitAreas.push({
          p,
          cx,
          cy,
          rx: Math.max(16, unit * w * 1.32),
          ry: Math.max(17, unit * (h * 0.5 + d * 0.5)),
        });
      }
      const rim = project(local(-w, h, d)),
        base = project(local(w, 0, d));
      const finish = ctx.createLinearGradient(...rim, ...base);
      finish.addColorStop(0, active ? "#ffae80" : "#979a8b");
      finish.addColorStop(0.44, active ? "#da7345" : "#686f61");
      finish.addColorStop(1, active ? "#9f492e" : "#484e43");
      const face = (coords, fill, stroke) =>
        path(
          coords.map((q) => local(...q)),
          fill,
          stroke,
        );
      ellipse(
        p.x,
        0,
        p.z,
        w * 1.55,
        d * 1.8,
        "rgba(0,0,0,.30)",
        active ? orange : null,
      );
      face(
        [
          [-w, 0, -d],
          [-w, h, -d],
          [-w, h, d],
          [-w, 0, d],
        ],
        "#44473f",
        "#161a15",
      );
      face(
        [
          [w, 0, -d],
          [w, h, -d],
          [w, h, d],
          [w, 0, d],
        ],
        "#33382f",
        "#171a16",
      );
      face(
        [
          [-w, h, -d],
          [w, h, -d],
          [w, h, d],
          [-w, h, d],
        ],
        active ? "#ffa37a" : "#b3b2a4",
        "#4c5045",
      );
      face(
        [
          [-w, 0, d],
          [w, 0, d],
          [w, h, d],
          [-w, h, d],
        ],
        finish,
        "#30342b",
      );
      for (const x of [-w * 0.84, w * 0.84]) {
        for (const y of [h * 0.06, h * 0.94]) {
          const [sx, sy] = project(local(x, y, d + 0.006));
          ctx.fillStyle = "#30332d";
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(0.6, unit * 0.012), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      function cone(x, y, r) {
        const [cx, cy] = project(local(x, y, d));
        const radius = Math.max(1, unit * r);
        const rubber = ctx.createRadialGradient(
          cx - radius * 0.1,
          cy - radius * 0.25,
          0,
          cx,
          cy,
          radius,
        );
        rubber.addColorStop(0, "#777a6a");
        rubber.addColorStop(0.37, "#22261f");
        rubber.addColorStop(0.73, "#575a4c");
        rubber.addColorStop(1, "#1a1d17");
        for (const [ratio, fill] of [
          [1, "#20231e"],
          [0.87, "#474b40"],
          [0.72, rubber],
          [0.32, "#0f120e"],
          [0.22, "#6e7264"],
        ]) {
          face(
            Array.from({ length: 32 }, (_, i) => [
              x + Math.cos((i * Math.PI) / 16) * r * ratio,
              y + Math.sin((i * Math.PI) / 16) * r * ratio * spread,
              d + 0.004,
            ]),
            fill,
          );
        }
      }
      if (wide) {
        cone(-0.24, h * 0.49, 0.15);
        cone(0.24, h * 0.49, 0.15);
      } else {
        cone(0, h * (sub ? 0.5 : 0.38), w * 0.79);
        if (!sub) cone(0, h * 0.78, w * 0.34);
      }
      textAt(
        p.code,
        local(0, -0.14, d + 0.14),
        active ? "#ffad80" : "#c7c6b6",
        Math.max(10, Math.min(15, width * 0.026)),
      );
    }
    let pulse = manual
      ? clamp((now - selectedAt) / 850)
      : clamp((progress - 0.48) / 0.48);
    if (reduced.matches) pulse = 1;
    if (spread > 0.005) {
      for (const p of positions) {
        const active = p === selected;
        const end = [p.x, 0.012, p.z];
        const amount = active ? Math.max(0.08, pulse) : spread;
        path(
          [
            [0, 0.012, 0],
            [end[0] * amount, 0.012, end[2] * amount],
          ],
          null,
          active ? orange : "rgba(195,193,166,.22)",
          active ? 2 : 1,
          false,
        );
        if (active) {
          if (pulse > 0.72) {
            const arrival = (pulse - 0.72) / 0.28;
            ellipse(
              p.x,
              0.012,
              p.z,
              0.51 + arrival * 0.35,
              0.41 + arrival * 0.32,
              null,
              "rgba(255,151,100,.42)",
            );
          }
          const [x, y] = project([end[0] * pulse, 0.03, end[2] * pulse]);
          ctx.beginPath();
          ctx.arc(x, y, Math.max(3, unit * 0.048), 0, Math.PI * 2);
          ctx.fillStyle = "#ffbc8b";
          ctx.fill();
        }
      }
    }
    const objects = [{ x: 0, z: 0, draw: laptop }];
    if (spread > 0.005)
      for (const p of positions)
        objects.push({
          ...p,
          draw: () => {
            ctx.globalAlpha = spread;
            speaker(p);
            ctx.globalAlpha = 1;
          },
        });
    const depth = (o) => o.x * Math.sin(yaw) + o.z * Math.cos(yaw);
    objects.sort((a, b) => depth(a) - depth(b)).forEach((o) => o.draw());
    if (manual && pulse < 1 && !reduced.matches) schedule();
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(room);
  function hitAt(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left,
      y = event.clientY - rect.top;
    return hitAreas.findLast(
      (area) =>
        Math.abs(x - area.cx) <= area.rx && Math.abs(y - area.cy) <= area.ry,
    );
  }
  canvas.addEventListener("pointermove", (event) => {
    canvas.style.cursor = hitAt(event) ? "pointer" : "default";
  });
  canvas.addEventListener("click", (event) => {
    const area = hitAt(event);
    if (area) map.children[positions.indexOf(area.p)].click();
  });
  new ResizeObserver(schedule).observe(canvas);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  reduced.addEventListener("change", schedule);
  document.addEventListener("visibilitychange", schedule);
})();
(() => {
  const signature = document.querySelector(".signature");
  const dot = signature.querySelector(".signature-dot");
  const word = signature.querySelector(".signature-word");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  // Each contact is one dot radius above the rounded tip of a logo stroke.
  const contacts = [
    [0, 6],
    [18, 69.2],
    [38, 49.2],
    [58, 33.2],
    [78, 53.2],
    [98, 65.2],
    [124, 128],
    [130, 128],
  ];
  const arcs = [4, 30, 27, 28, 23, 17, 7];
  const beats = [0, 0.14, 0.28, 0.42, 0.56, 0.69, 0.9, 1];
  const frames = [];
  for (let i = 0; i < arcs.length; i++) {
    const [x, y] = contacts[i],
      [nextX, nextY] = contacts[i + 1];
    for (let tick = i === 0 ? 0 : 1; tick <= 12; tick++) {
      const t = tick / 12;
      const px = x + (nextX - x) * t;
      const py = y + (nextY - y) * t - 4 * arcs[i] * t * (1 - t);
      frames.push({
        transform: "translate(" + px + "px," + py + "px)",
        offset: beats[i] + (beats[i + 1] - beats[i]) * t,
      });
    }
  }
  let animations = [];
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      signature.classList.remove("waiting");
      if (reduced.matches) return;
      animations = [
        dot.animate(frames, { duration: 1700, easing: "linear" }),
        word.animate(
          [
            { opacity: 0, transform: "translateY(.12em)" },
            { opacity: 1, transform: "translateY(0)" },
          ],
          {
            duration: 540,
            delay: 1520,
            fill: "backwards",
            easing: "cubic-bezier(.18,.7,.2,1)",
          },
        ),
      ];
    },
    { threshold: 0.25 },
  );
  signature.classList.add("waiting");
  observer.observe(signature);
  reduced.addEventListener("change", () => {
    if (reduced.matches) animations.forEach((a) => a.cancel());
  });
})();
