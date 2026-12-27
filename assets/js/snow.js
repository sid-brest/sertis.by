/* ==========================================================================
   Лёгкий зимний снег на одном <canvas> (подключается из main.js с 1 декабря
   по 28/29 февраля).
   - Предрендер спрайтов в offscreen-canvas — минимальная нагрузка на CPU/GPU;
   - Автопауза при скрытии вкладки (visibilitychange);
   - Учёт системной настройки prefers-reduced-motion;
   - Не перехватывает клики (pointer-events: none) и скрывается при печати.
   ========================================================================== */
(() => {
  "use strict";

  if (document.getElementById("winter-snow-canvas")) return;

  const isForcedOn = () => {
    try {
      const p = new URLSearchParams(location.search).get("snow");
      return p === "1" || p === "on";
    } catch {
      return false;
    }
  };

  const motionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  if (motionQuery && motionQuery.matches && !isForcedOn()) return;

  /* ------------------------- Спрайты снежинок ------------------------- */
  // Мягкая снежинка с лёгким ледяным ореолом — заметна и на белом фоне, и на тёмном.
  const createDotSprite = () => {
    const size = 48;
    const half = size / 2;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const g = c.getContext("2d");
    if (!g) return c;

    const grad = g.createRadialGradient(half, half, 1, half, half, half - 2);
    grad.addColorStop(0, "rgba(255, 255, 255, 0.98)");
    grad.addColorStop(0.38, "rgba(182, 216, 246, 0.92)");
    grad.addColorStop(0.72, "rgba(115, 168, 218, 0.58)");
    grad.addColorStop(1, "rgba(115, 168, 218, 0)");

    g.fillStyle = grad;
    g.beginPath();
    g.arc(half, half, half - 2, 0, Math.PI * 2);
    g.fill();
    return c;
  };

  // Шестилучевая кристаллическая снежинка с контрастным ледяным контуром.
  const createCrystalSprite = () => {
    const size = 64;
    const half = size / 2;
    const arm = 24;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const g = c.getContext("2d");
    if (!g) return c;

    g.translate(half, half);
    g.lineCap = "round";

    const drawShape = (strokeStyle, lineWidth) => {
      g.strokeStyle = strokeStyle;
      g.lineWidth = lineWidth;
      for (let i = 0; i < 6; i++) {
        g.save();
        g.rotate((i * Math.PI) / 3);
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(0, -arm);
        // Боковые ответвления
        g.moveTo(0, -arm * 0.52);
        g.lineTo(-arm * 0.24, -arm * 0.72);
        g.moveTo(0, -arm * 0.52);
        g.lineTo(arm * 0.24, -arm * 0.72);
        g.moveTo(0, -arm * 0.76);
        g.lineTo(-arm * 0.16, -arm * 0.9);
        g.moveTo(0, -arm * 0.76);
        g.lineTo(arm * 0.16, -arm * 0.9);
        g.stroke();
        g.restore();
      }
    };

    // Ледяная подложка (видна на белом фоне) + белый блик сверху (виден на тёмном)
    drawShape("rgba(102, 156, 212, 0.9)", 4.6);
    drawShape("rgba(255, 255, 255, 0.96)", 2.0);
    return c;
  };

  /* ------------------------- Инициализация canvas ------------------------- */
  const canvas = document.createElement("canvas");
  canvas.id = "winter-snow-canvas";
  canvas.className = "winter-snow-canvas";
  canvas.setAttribute("aria-hidden", "true");

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dotSprite = createDotSprite();
  const crystalSprite = createCrystalSprite();

  let width = 0;
  let height = 0;
  let flakes = [];
  let rafId = 0;
  let lastTime = 0;
  let elapsed = 0;
  let running = false;

  const targetCount = (w, h) =>
    Math.min(68, Math.max(24, Math.round((w * h) / 26000)));

  const createFlake = (randomY) => {
    const isCrystal = Math.random() < 0.35;
    const depth = 0.5 + Math.random() * 0.5; // 0.5..1.0 (параллакс)
    const size = isCrystal
      ? (11 + Math.random() * 8) * depth
      : (6 + Math.random() * 6) * depth;

    return {
      isCrystal,
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -size - Math.random() * 40,
      size,
      vy: (24 + Math.random() * 34) * depth,
      vx: -6 + Math.random() * 16,
      swayAmp: 8 + Math.random() * 18,
      swaySpeed: 0.4 + Math.random() * 0.9,
      phase: Math.random() * Math.PI * 2,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.9,
      alpha: (isCrystal ? 0.65 : 0.6) + Math.random() * 0.32,
    };
  };

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const desired = targetCount(width, height);
    if (flakes.length < desired) {
      while (flakes.length < desired) flakes.push(createFlake(true));
    } else if (flakes.length > desired) {
      flakes.length = desired;
    }
  };

  /* ------------------------- Цикл отрисовки ------------------------- */
  const frame = (now) => {
    if (!running) return;
    rafId = window.requestAnimationFrame(frame);

    const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016;
    lastTime = now;
    elapsed += dt;

    ctx.clearRect(0, 0, width, height);

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(elapsed * f.swaySpeed + f.phase) * f.swayAmp) * dt;

      if (f.y > height + f.size) {
        f.y = -f.size;
        f.x = Math.random() * width;
      }
      if (f.x > width + f.size) f.x = -f.size;
      else if (f.x < -f.size) f.x = width + f.size;

      ctx.globalAlpha = f.alpha;

      if (f.isCrystal) {
        f.angle += f.spin * dt;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.angle);
        ctx.drawImage(crystalSprite, -f.size / 2, -f.size / 2, f.size, f.size);
        ctx.restore();
      } else {
        ctx.drawImage(
          dotSprite,
          f.x - f.size / 2,
          f.y - f.size / 2,
          f.size,
          f.size
        );
      }
    }

    ctx.globalAlpha = 1;
  };

  const start = () => {
    if (running || document.hidden) return;
    running = true;
    lastTime = 0;
    rafId = window.requestAnimationFrame(frame);
  };

  const stop = () => {
    if (!running) return;
    running = false;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const destroy = () => {
    stop();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };

  let resizeTimer = 0;
  const onResize = () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 150);
  };

  const onVisibilityChange = () => {
    if (document.hidden) stop();
    else start();
  };

  document.body.appendChild(canvas);
  resize();
  window.addEventListener("resize", onResize, { passive: true });
  document.addEventListener("visibilitychange", onVisibilityChange);

  if (motionQuery && typeof motionQuery.addEventListener === "function") {
    motionQuery.addEventListener("change", (e) => {
      if (e.matches && !isForcedOn()) destroy();
    });
  }

  start();
})();
