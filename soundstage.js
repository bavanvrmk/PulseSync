"use strict";

(() => {
  const room = document.querySelector(".sound-story");
  const canvas = document.getElementById("room-scene");
  const ctx = canvas.getContext("2d");
  const sticky = document.querySelector(".sound-sticky");
  const hitAreas = [];
  let selectionScroll = 0;
  const steps = [...document.querySelectorAll(".route-steps li")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const positions = [
    { code: "FL", name: "Front left", x: -2.65, z: -1.55 },
    { code: "C", name: "Center", x: 0, z: -3.56 },
    { code: "FR", name: "Front right", x: 2.39, z: -2.1 },
    { code: "LFE", name: "Subwoofer", x: 2.89, z: 0.21 },
    { code: "SL", name: "Surround left", x: -2.48, z: 1.85 },
    { code: "SR", name: "Surround right", x: 1.64, z: 2.04 },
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

  let clock = 0,
    lastFrame = 0;
  let playhead = 0;
  let previousTarget = -1;
  const arrivals = new Map();
  const laptopTexture = new Image();
  laptopTexture.onload = schedule;
  laptopTexture.src = "devices/laptop.webp";
  document.fonts.load('600 24px "Space Grotesk"').then(schedule, schedule);
  function schedule() {
    if (visible && !frame && !document.hidden)
      frame = requestAnimationFrame(draw);
  }

  function selectDevice(position) {
    selected = position;
    canvas.setAttribute(
      "aria-label",
      "Windows host routing audio. " + position.name + " selected.",
    );
    selectedAt = performance.now();
    selectionScroll = window.scrollY;
    schedule();
  }
  canvas.addEventListener("keydown", (event) => {
    const direction = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    }[event.key];
    if (!direction) return;
    event.preventDefault();
    selectDevice(
      positions[
        (positions.indexOf(selected) + direction + positions.length) %
          positions.length
      ],
    );
  });

  function draw(now) {
    frame = 0;
    if (!visible || !ctx) return;
    const moving = !reduced.matches;
    const delta = Math.min(64, now - lastFrame);
    if (moving) clock += delta;
    lastFrame = now;
    const box = room.getBoundingClientRect();
    const distance = box.height - sticky.offsetHeight;
    const progress =
      reduced.matches || distance < 1 ? 1 : clamp(-box.top / distance);
    if (Math.abs(window.scrollY - selectionScroll) > 48) selectedAt = -Infinity;
    const manual = Number.isFinite(selectedAt);
    hitAreas.length = 0;
    const target = manual ? 1 : progress;
    const lag = Math.exp(-delta / 92);
    if (moving) playhead = mix(target, playhead, lag);
    else if (reduced.matches || previousTarget !== target) playhead = target;
    previousTarget = target;
    const spread = ease((playhead - 0.03) / 0.64);
    const stage = Math.min(2, Math.floor(target * 3));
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
    const yaw =
        mix(-0.27, 0.09, spread) + 0.085 * Math.sin(playhead * Math.PI * 2),
      tilt = mix(0.31, 0.65, spread);
    const unit = Math.min(width / 7.9, height / 6.1) * mix(2.65, 1, spread);
    const camera = 13;
    const project = ([x, y, z]) => {
      const side = x * Math.cos(yaw) - z * Math.sin(yaw),
        depth = x * Math.sin(yaw) + z * Math.cos(yaw);
      const k =
        (unit * camera) /
        (camera - depth * Math.cos(tilt) - y * Math.sin(tilt));
      return [
        width * 0.49 + side * k,
        height * mix(0.72, 0.59, spread) +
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
    // Each device has a local coordinate system anchored at its base.
    const devices = [{ x: 0, z: 0, type: "host", reveal: 1, level: 1 }];
    for (const [index, p] of positions.entries()) {
      const reveal = ease((spread - index * 0.038) / 0.76);
      if (!reveal) {
        arrivals.delete(p);
        continue;
      }
      const x = p.x * mix(0.48, 1, reveal),
        z = p.z * mix(0.68, 1, reveal);
      const type = { C: "tv", LFE: "desktop", SR: "laptop" }[p.code] || "phone";
      const active = p === selected;
      if (reveal > 0.6 && !arrivals.has(p)) arrivals.set(p, clock);
      if (reveal < 0.45) arrivals.delete(p);
      const elapsed = arrivals.has(p) ? clock - arrivals.get(p) : 0;
      const trip = 530 + index * 52;
      const travel = reduced.matches ? 1 : clamp(elapsed / trip);
      const level = reduced.matches ? 1 : ease((elapsed - trip) / 245);
      devices.push({ x, z, p, type, reveal, level });
      ctx.globalAlpha = reveal;
      path(
        [
          [0, 0.02, 0],
          [x * travel, 0.02, z * travel],
        ],
        null,
        active ? orange : "#ba8460",
        active ? 2 : 1,
        false,
      );
      const phase =
        travel < 1
          ? travel
          : !reduced.matches
            ? ((elapsed - trip) / 1550) % 1
            : 0.78;
      const [sx, sy] = project([x * phase, 0.045, z * phase]);
      ctx.beginPath();
      ctx.arc(sx, sy, active ? 3.8 : 2.7, 0, Math.PI * 2);
      ctx.fillStyle = active ? "#ffbe87" : "#ffd4a7";
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    function renderDevice({ x, z, p, type, reveal, level }) {
      const host = type === "host",
        laptop = host || type === "laptop",
        phone = type === "phone";
      const active = p === selected;
      const width3D = {
        host: 2.06,
        laptop: 1.21,
        tv: 1.66,
        desktop: 1.17,
        phone: 0.51,
      }[type];
      const w = width3D / 2,
        h = phone ? 1.04 : width3D * (laptop ? 0.63 : 0.585);
      const stand = type === "desktop" ? 0.26 : type === "tv" ? 0.13 : 0.045;
      const angle = host
        ? -0.1 + 0.14 * spread
        : -x * 0.115 + (1 - reveal) * 1.23;
      const scale = host ? 1 : 0.68 + 0.32 * reveal;
      const lift = host ? 0 : (1 - reveal) * 0.75;
      const local = (u, v, d) => [
        x + scale * (u * Math.cos(angle) + d * Math.sin(angle)),
        v * scale + lift,
        z + scale * (d * Math.cos(angle) - u * Math.sin(angle)),
      ];
      const face = (points, color, stroke) =>
        path(
          points.map((v) => local(...v)),
          color,
          stroke,
        );
      const metal = ctx.createLinearGradient(
        ...project(local(-w, 0, 0)),
        ...project(local(w, 0, 0)),
      );
      metal.addColorStop(0, "#7e878d");
      metal.addColorStop(0.32, "#e4e6e4");
      metal.addColorStop(1, "#919a9e");
      ctx.globalAlpha = reveal;
      ellipse(
        x,
        0,
        z,
        w * 1.14,
        laptop ? w * 0.72 : 0.24,
        "#11140f99",
        active ? orange : null,
      );

      function slab(left, right, front, back, top, bottom) {
        face(
          [
            [left, top, back],
            [right, top, back],
            [right, top, front],
            [left, top, front],
          ],
          metal,
        );
        face(
          [
            [left, top, front],
            [right, top, front],
            [right, bottom, front],
            [left, bottom, front],
          ],
          "#666d72",
          "#a8afad",
        );
        const side = angle + yaw > 0 ? left : right;
        face(
          [
            [side, top, front],
            [side, top, back],
            [side, bottom, back],
            [side, bottom, front],
          ],
          "#767d80",
        );
      }
      const hinge = laptop ? -0.39 * w : 0;
      if (laptop) {
        const lip = 0.75 * w;
        const edgeFinish = ctx.createLinearGradient(
          ...project(local(-w, 0, lip)),
          ...project(local(w, 0, lip)),
        );
        for (const [stop, color] of [
          [0, "#43474c"],
          [0.015, "#dbdcd9"],
          [0.03, "#9c9fa1"],
          [0.52, "#75797d"],
          [0.965, "#a0a4a6"],
          [0.99, "#e7e7e5"],
          [1, "#37383a"],
        ]) {
          edgeFinish.addColorStop(stop, color);
        }
        face(
          [
            [-w, 0.045, hinge],
            [w, 0.045, hinge],
            [w, 0.045, lip],
            [-w, 0.045, lip],
          ],
          metal,
        );
        const side = angle + yaw > 0 ? -w : w;
        face(
          [
            [side, 0.045, hinge],
            [side, 0.045, lip],
            [side, 0.012, lip],
            [side, 0, hinge],
          ],
          "#73787d",
        );
        face(
          [
            [-w, 0.045, lip],
            [w, 0.045, lip],
            [w, 0.022, lip],
            [w * 0.98, 0.006, lip],
            [-w * 0.98, 0.006, lip],
            [-w, 0.022, lip],
          ],
          edgeFinish,
        );
        face(
          [
            [-w * 0.17, 0.045, lip],
            [w * 0.17, 0.045, lip],
            [w * 0.15, 0.026, lip],
            [-w * 0.15, 0.026, lip],
          ],
          "#5c6064",
        );
        // Map the studio-rendered keyboard deck onto the rotating base. Its source
        // edges widen from 516 px at the hinge to 640 px at the front lip.
        if (laptopTexture.naturalWidth) {
          const rows = host ? 48 : 18;
          for (let row = 0; row < rows; row++) {
            const t = row / rows;
            const sourceX = mix(67, 5, t);
            const sourceWidth = 649 - 2 * sourceX;
            const edge = (side, fraction) =>
              project(local(side * w, 0.045, mix(hinge, 0.75 * w, fraction)));
            const [ax, ay] = edge(-1, t),
              [bx, by] = edge(1, t);
            const [cx, cy] = edge(-1, (row + 1) / rows);
            ctx.save();
            ctx.transform(
              (bx - ax) / sourceWidth,
              (by - ay) / sourceWidth,
              cx - ax,
              cy - ay,
              ax,
              ay,
            );
            ctx.drawImage(
              laptopTexture,
              sourceX,
              341 + 98 * t,
              sourceWidth,
              98 / rows,
              0,
              0,
              sourceWidth,
              1 + rows / Math.max(1, unit * w * 0.42),
            );
            ctx.restore();
          }
        }
      } else if (!phone) {
        slab(-w * 0.42, w * 0.42, 0.18, -0.13, 0.035, 0);
        slab(-0.06, 0.06, 0.02, -0.03, stand, 0.035);
        if (type === "desktop")
          slab(w + 0.04, w + 0.26, 0.17, -0.12, 0.39, 0.01);
      }

      // The display rotates about its hinge. Draw the glass, trim and side walls in perspective.
      const lean = laptop ? 0.18 + 0.09 * spread : 0.07;
      const panel = (u, v, d = 0) =>
        local(u, stand + v * Math.cos(lean), hinge - v * Math.sin(lean) + d);
      const bevel = phone ? 0.052 : 0.026;
      function outline(inset, depth) {
        const l = w - inset,
          t = h - inset,
          r = bevel;
        return [
          [-l + r, inset],
          [l - r, inset],
          [l, inset + r],
          [l, t - r],
          [l - r, t],
          [-l + r, t],
          [-l, t - r],
          [-l, inset + r],
        ].map(([u, v]) => panel(u, v, depth));
      }
      const front = outline(0, 0),
        back = outline(0, -0.045);
      path(back, "#50575b");
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        path(
          [front[i], front[j], back[j], back[i]],
          i === 4 ? "#d1d4d3" : "#899196",
        );
      }
      path(front, "#101214", active ? orange : "#b9bfbc");
      const glass = ctx.createLinearGradient(
        ...project(panel(-w, h)),
        ...project(panel(w, 0)),
      );
      glass.addColorStop(0, "#101522");
      glass.addColorStop(0.47, "#24212a");
      glass.addColorStop(0.82, active ? "#8d422b" : "#492a25");
      glass.addColorStop(1, "#17181b");
      if (laptop) {
        const inset = 0.017 * w;
        const display = [
          panel(-w + inset, 0.048 * w),
          panel(w - inset, 0.048 * w),
          panel(w - inset, h - 0.04 * w),
          panel(-w + inset, h - 0.04 * w),
        ];
        const reflection = ctx.createLinearGradient(
          ...project(display[3]),
          ...project(display[1]),
        );
        reflection.addColorStop(0, "#282829");
        reflection.addColorStop(0.34, "#101115");
        reflection.addColorStop(0.8, "#140f10");
        reflection.addColorStop(1, "#49251a");
        path(display, reflection, "#070707");
        const [lensX, lensY] = project(panel(0, h - 0.021 * w));
        ctx.fillStyle = "#58616a";
        ctx.beginPath();
        ctx.arc(lensX, lensY, Math.max(0.6, unit * w * 0.006), 0, Math.PI * 2);
        ctx.fill();
      } else path(outline(0.02, 0), glass);
      const center = project(panel(0, h * 0.55));
      const right = project(panel(w, h * 0.55));
      const down = project(panel(0, 0));
      const screenWidth =
        2 * Math.hypot(right[0] - center[0], right[1] - center[1]);
      ctx.save();
      ctx.translate(...center);
      ctx.rotate(Math.atan2(right[1] - center[1], right[0] - center[0]));
      const screenHeight = Math.abs(down[1] - center[1]) / 0.55;
      const count = host ? 25 : phone ? 7 : 13;
      const spacing = (screenWidth * 0.74) / count;
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(1, spacing * 0.59);
      const showTitle = host && screenWidth > 108;
      if (phone) {
        ctx.fillStyle = "#080a0e";
        ctx.beginPath();
        ctx.arc(
          0,
          -screenHeight * 0.38,
          Math.max(1, screenWidth * 0.035),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      const mid = showTitle ? -screenHeight * 0.086 : 0;
      for (let i = 0; i < count; i++) {
        const energy = Math.abs(
          Math.sin(i * 0.81 + clock * 0.004) *
            Math.cos(i * 0.34 - clock * 0.0028),
        );
        const bar =
          (0.018 + level * (0.028 + 0.124 * energy)) *
          Math.min(screenHeight, screenWidth);
        const u = (i - (count - 1) / 2) * spacing;
        ctx.strokeStyle = i % 4 === 0 ? "#ffcb97" : "#ff8750";
        ctx.beginPath();
        ctx.moveTo(u, mid - bar);
        ctx.lineTo(u, mid + bar);
        ctx.stroke();
      }
      if (showTitle) {
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff3e5";
        ctx.font =
          "600 " + screenWidth * 0.067 + 'px "Space Grotesk", sans-serif';
        const brand = "Reeved",
          mode = " Surround";
        const offset =
          (ctx.measureText(brand).width - ctx.measureText(mode).width) / 2;
        ctx.textAlign = "right";
        ctx.fillText(brand, offset, screenHeight * 0.259);
        ctx.textAlign = "left";
        ctx.fillStyle = "#ffad80";
        ctx.fillText(mode, offset, screenHeight * 0.259);
      }
      ctx.restore();
      if (p) {
        hitAreas.push({
          p,
          cx: center[0],
          cy: center[1],
          rx: Math.max(14, screenWidth / 2),
          ry: Math.max(15, screenHeight * 0.62),
        });
        textAt(
          p.code,
          type === "tv"
            ? [x - 0.98, 0.43, z]
            : [x, -0.16, z + (laptop ? 0.65 : 0.22)],
          active ? orange : pale,
          Math.max(10, Math.min(14, width * 0.023)),
        );
      }
      ctx.globalAlpha = 1;
    }
    const depth = (o) => o.x * Math.sin(yaw) + o.z * Math.cos(yaw);
    devices.sort((a, b) => depth(a) - depth(b)).forEach(renderDevice);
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
    if (area) selectDevice(area.p);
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
