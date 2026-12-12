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

  let paused = false,
    clock = 0,
    lastFrame = 0;
  const motionButton = document.querySelector(".motion-toggle");
  motionButton.addEventListener("click", () => {
    paused = !paused;
    motionButton.textContent = paused ? "Resume animation" : "Pause animation";
    schedule();
  });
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
    const moving = !paused && !reduced.matches;
    if (moving) clock += Math.min(60, now - lastFrame);
    lastFrame = now;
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
        "#a5abae",
        "#d6dce0",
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
      for (let row = 0; row < 4; row++)
        for (let col = 0; col < 13; col++) {
          const x = -0.68 + col * 0.105,
            z = -0.27 + row * 0.092;
          path(
            [
              [x, 0.07, z],
              [x + 0.087, 0.07, z],
              [x + 0.087, 0.07, z + 0.067],
              [x, 0.07, z + 0.067],
            ],
            "#333b3c",
          );
        }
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
          screen(-0.792, 0.095),
          screen(0.792, 0.095),
          screen(0.792, 1.11),
          screen(-0.792, 1.11),
        ],
        "#171b18",
      );
      for (let i = 0; i < 19; i++) {
        const h =
          0.06 +
          0.24 *
            Math.abs(
              Math.sin(i * 0.84 + clock * 0.0034) *
                Math.cos(i * 0.23 - clock * 0.0021),
            );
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
    function receiver(p) {
      const type =
        p.code === "C"
          ? "tv"
          : p.code === "LFE"
            ? "desktop"
            : p.code === "SR"
              ? "laptop"
              : "phone";
      const mobile = type === "phone";
      const w = mobile ? 0.24 : type === "tv" ? 0.92 : 0.62;
      const h = mobile ? 0.96 : type === "tv" ? 1.0 : 0.8;
      const foot = type === "desktop" ? 0.28 : type === "tv" ? 0.15 : 0.035;
      const angle = p.x < 0 ? 0.27 : -0.24;
      const local = (x, y, z) => [
        p.x + x * Math.cos(angle) + z * Math.sin(angle),
        y * spread,
        p.z - x * Math.sin(angle) + z * Math.cos(angle),
      ];
      function surface(points, fill, edge) {
        path(
          points.map((q) => local(...q)),
          fill,
          edge,
        );
      }
      function panel(x1, y1, x2, y2, z, fill, edge) {
        surface(
          [
            [x1, y1, z],
            [x2, y1, z],
            [x2, y2, z],
            [x1, y2, z],
          ],
          fill,
          edge,
        );
      }
      const active = p === selected;
      ellipse(
        p.x,
        0,
        p.z,
        w * 1.15,
        0.32,
        "rgba(0,0,0,.28)",
        active ? orange : null,
      );
      if (type === "desktop" || type === "tv") {
        panel(-0.05, 0, 0.05, foot, 0, "#909997");
        surface(
          [
            [-w * 0.48, 0, -0.12],
            [w * 0.48, 0, -0.12],
            [w * 0.55, 0, 0.18],
            [-w * 0.55, 0, 0.18],
          ],
          "#969d97",
        );
      }
      if (type === "laptop")
        surface(
          [
            [-w, 0.04, 0],
            [w, 0.04, 0],
            [w + 0.05, 0.015, 0.58],
            [-w - 0.05, 0.015, 0.58],
          ],
          "#a5afab",
          "#cbd3ca",
        );
      const bottom = foot,
        top = h + foot;
      const bevel = mobile ? 0.065 : 0.025;
      const frame = [
        [-w + bevel, bottom, 0],
        [w - bevel, bottom, 0],
        [w, bottom + bevel, 0],
        [w, top - bevel, 0],
        [w - bevel, top, 0],
        [-w + bevel, top, 0],
        [-w, top - bevel, 0],
        [-w, bottom + bevel, 0],
      ];
      const [gx, gy] = project(local(-w, top, 0)),
        [ex, ey] = project(local(w, bottom, 0));
      const glass = ctx.createLinearGradient(gx, gy, ex + 1, ey + 1);
      glass.addColorStop(0, "#101c22");
      glass.addColorStop(0.47, active ? "#944524" : "#344c58");
      glass.addColorStop(0.6, active ? "#eb955d" : "#749792");
      glass.addColorStop(1, "#19272a");
      surface(frame, glass, active ? orange : "#a7b3ac");
      if (mobile) {
        panel(-0.07, top - 0.07, 0.07, top - 0.047, 0.008, "#152020");
        panel(-0.08, bottom + 0.035, 0.08, bottom + 0.044, 0.008, "#cbd4c8");
      } else if (type === "desktop") {
        panel(w + 0.08, 0.02, w + 0.33, 0.57, 0, "#596462", "#a2aaa2");
        panel(w + 0.12, 0.4, w + 0.28, 0.42, 0.01, "#1e2828");
      }
      textAt(
        p.code,
        local(0, -0.15, 0.2),
        active ? orange : pale,
        Math.max(10, Math.min(14, width * 0.023)),
      );
      const [cx, cy] = project(local(0, foot + h * 0.5, 0));
      hitAreas.push({
        p,
        cx,
        cy,
        rx: Math.max(14, unit * w),
        ry: Math.max(14, unit * h * 0.55),
      });
    }
    if (spread > 0.005) {
      for (const [index, p] of positions.entries()) {
        const active = p === selected;
        const amount = ease((spread - 0.06 * index) / 0.7);
        path(
          [
            [0, 0.02, 0],
            [p.x * amount, 0.02, p.z * amount],
          ],
          null,
          active ? orange : "#aa7956",
          active ? 2 : 1,
          false,
        );
        const travel = moving ? (clock * 0.00049 + index * 0.15) % 1 : 0.78;
        const [x, y] = project([
          p.x * amount * travel,
          0.045,
          p.z * amount * travel,
        ]);
        ctx.beginPath();
        ctx.arc(x, y, active ? 3.6 : 2.6, 0, Math.PI * 2);
        ctx.fillStyle = active ? "#ffbb88" : "#dfab77";
        ctx.fill();
      }
    }
    const objects = [{ x: 0, z: 0, draw: laptop }];
    if (spread > 0.005)
      for (const p of positions)
        objects.push({
          ...p,
          draw: () => {
            ctx.globalAlpha = spread;
            receiver(p);
            ctx.globalAlpha = 1;
          },
        });
    const depth = (o) => o.x * Math.sin(yaw) + o.z * Math.cos(yaw);
    objects.sort((a, b) => depth(a) - depth(b)).forEach((o) => o.draw());
    if (moving) schedule();
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(canvas);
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
