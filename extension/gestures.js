(() => {
  const { actions, directions, directionFor, siteKey, observe } = MousePaging;
  const site = siteKey(location.href);
  let settings;
  let gesture;
  let suppressMenuUntil = 0;
  let generation = 0;
  let hint;
  let hintTimer;
  let trail;

  function showHint(text, duration) {
    if (!document.documentElement) return;
    clearTimeout(hintTimer);
    if (!hint) {
      const host = document.createElement('div');
      host.style.cssText = 'all:initial!important;position:fixed!important;inset:22px 0 auto!important;' +
        'z-index:2147483647!important;display:flex!important;justify-content:center!important;pointer-events:none!important';
      const badge = document.createElement('span');
      badge.style.cssText = 'font:600 15px system-ui,sans-serif;color:#fff;background:#172635;' +
        'padding:10px 16px;border-radius:10px;box-shadow:0 4px 18px #0004';
      badge.setAttribute('role', 'status');
      host.attachShadow({ mode: 'closed' }).append(badge);
      hint = { host, badge };
      document.documentElement.append(host);
    }
    hint.badge.textContent = text;
    if (duration) hintTimer = setTimeout(hideHint, duration);
  }

  function hideHint() {
    clearTimeout(hintTimer);
    hint?.host.remove();
    hint = null;
  }

  function drawTrail(x, y) {
    const { lastX, lastY } = gesture;
    if (x === lastX && y === lastY) return;
    if (!trail) {
      const host = document.createElement('div');
      host.setAttribute('data-mouse-paging-trail', '');
      host.setAttribute('aria-hidden', 'true');
      host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;' +
        'z-index:2147483646!important;pointer-events:none!important';
      const canvas = document.createElement('canvas');
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.ceil(window.innerWidth * ratio);
      canvas.height = Math.ceil(window.innerHeight * ratio);
      canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none';
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(ratio, ratio);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 12;
      ctx.strokeStyle = 'rgba(255, 105, 180, 0.55)';
      ctx.fillStyle = 'rgba(255, 105, 180, 0.55)';
      host.attachShadow({ mode: 'closed' }).append(canvas);
      document.documentElement.append(host);
      trail = { host, ctx, points: [{ x: lastX, y: lastY }], frame: null };
    }
    trail.points.push({ x, y });
    if (trail.frame === null) trail.frame = requestAnimationFrame(paintTrail);
    gesture.lastX = x;
    gesture.lastY = y;
  }

  function paintTrail() {
    const { ctx, points } = trail;
    trail.frame = null;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    const { x, y } = points.at(-1);

    // Estimate the heading over the last 20 CSS pixels, not the last mouse event.
    let remaining = 20;
    let tail = points[0];
    for (let i = points.length - 1; i > 0; i--) {
      const a = points[i];
      const b = points[i - 1];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length >= remaining) {
        const fraction = remaining / length;
        tail = { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction };
        break;
      }
      remaining -= length;
    }
    const dx = x - tail.x;
    const dy = y - tail.y;
    const length = Math.hypot(dx, dy);
    // Keep the last stable heading when the pointer jitters or briefly doubles back.
    if (length >= 5) trail.heading = { ux: dx / length, uy: dy / length };
    const { ux, uy } = trail.heading ?? { ux: 0, uy: 0 };

    // The arrow's base sits 19px behind the pointer; the trail is clipped to the
    // same plane so the two shapes meet edge to edge without a gap or overlap.
    const baseX = x - 19 * ux;
    const baseY = y - 19 * uy;
    const perpX = -uy;
    const perpY = ux;
    if (trail.heading) {
      const reach = Math.hypot(window.innerWidth, window.innerHeight) * 2;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(baseX + perpX * reach, baseY + perpY * reach);
      ctx.lineTo(baseX - perpX * reach, baseY - perpY * reach);
      ctx.lineTo(baseX - perpX * reach - ux * reach, baseY - perpY * reach - uy * reach);
      ctx.lineTo(baseX + perpX * reach - ux * reach, baseY + perpY * reach - uy * reach);
      ctx.closePath();
      ctx.clip();
    }

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    // Midpoints give adjacent curves a shared tangent; stroke the whole path once.
    for (let i = 1; i < points.length - 1; i++) {
      const current = points[i];
      const next = points[i + 1];
      ctx.quadraticCurveTo(current.x, current.y, (current.x + next.x) / 2, (current.y + next.y) / 2);
    }
    ctx.lineTo(x, y);
    ctx.stroke();
    if (trail.heading) ctx.restore();

    if (!trail.heading) return;
    const half = 12;
    const radius = 5;
    const vertices = [
      [x + 10 * ux, y + 10 * uy],
      [baseX + perpX * half, baseY + perpY * half],
      [baseX - perpX * half, baseY - perpY * half]
    ];
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const [px, py] = vertices[i];
      const [ax, ay] = vertices[(i + 2) % 3];
      const [bx, by] = vertices[(i + 1) % 3];
      const da = Math.hypot(ax - px, ay - py);
      const db = Math.hypot(bx - px, by - py);
      const sx = px + ((ax - px) / da) * radius;
      const sy = py + ((ay - py) / da) * radius;
      const ex = px + ((bx - px) / db) * radius;
      const ey = py + ((by - py) / db) * radius;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
      ctx.quadraticCurveTo(px, py, ex, ey);
    }
    ctx.closePath();
    ctx.fill();
  }

  function hideTrail() {
    if (trail?.frame != null) cancelAnimationFrame(trail.frame);
    trail?.host.remove();
    trail = null;
  }

  function reset() {
    gesture = null;
    generation++;
    hideHint();
    hideTrail();
  }

  function bindingAt(event) {
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= settings.distance) gesture.moved = true;
    const direction = directionFor(dx, dy, settings.distance);
    if (!direction || !settings[`${direction}:enabled`]) return null;
    const action = settings[`${direction}:action`];
    if (!Object.hasOwn(actions, action)) return null;
    return { label: `${directions[direction].arrow} ${actions[action]}`, action };
  }

  function execute(action) {
    if (action === 'top' || action === 'bottom') {
      const root = document.scrollingElement;
      if (root) window.scrollTo({ top: action === 'top' ? 0 : root.scrollHeight, behavior: 'instant' });
      return;
    }
    const started = generation;
    chrome.runtime.sendMessage({ type: 'mouse-paging:action', action }).then(
      (text) => { if (text && generation === started) showHint(text, 1400); },
      () => { if (generation === started) showHint('手勢無法執行，請重新整理頁面', 1800); }
    );
  }

  observe(site, (values) => {
    settings = values;
    reset();
  });

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'mouse-paging:settings' || sender.id !== chrome.runtime.id) return;
    reset();
    respond(MousePaging.toggleSettings(site, message.css));
  });

  window.addEventListener('mousedown', (event) => {
    if (!event.isTrusted) return;
    suppressMenuUntil = 0;
    reset();
    if (MousePaging.settingsOpen() || event.button !== 2 || event.buttons !== 2 || !settings?.enabled || !settings[site]) return;
    const { clientX: x, clientY: y } = event;
    gesture = { x, y, lastX: x, lastY: y, moved: false, cancelled: false };
  }, true);

  window.addEventListener('mousemove', (event) => {
    if (!event.isTrusted || !gesture) return;
    if (event.buttons !== 2) return reset();
    if (!gesture.cancelled) drawTrail(event.clientX, event.clientY);
    const binding = bindingAt(event);
    if (!gesture.cancelled && binding) showHint(binding.label);
    else hideHint();
  }, true);

  window.addEventListener('mouseup', (event) => {
    if (!event.isTrusted || event.button !== 2 || !gesture) return;
    const binding = bindingAt(event);
    const cancelled = gesture.cancelled;
    if (binding || (cancelled && gesture.moved)) suppressMenuUntil = performance.now() + 500;
    reset();
    if (!cancelled && binding) execute(binding.action);
  }, true);

  window.addEventListener('contextmenu', (event) => {
    if (!event.isTrusted || event.button !== 2) return;
    // Chromium can dispatch the menu event on either side of mouseup.
    if (performance.now() < suppressMenuUntil) {
      event.preventDefault();
      suppressMenuUntil = 0;
    } else if (gesture) {
      const binding = bindingAt(event);
      if (binding || (gesture.cancelled && gesture.moved)) event.preventDefault();
      else reset(); // Give an ordinary right click its native menu.
    }
  }, true);

  window.addEventListener('keydown', (event) => {
    if (!event.isTrusted || event.key !== 'Escape' || !gesture || gesture.cancelled) return;
    if (gesture.moved) {
      event.preventDefault();
      event.stopPropagation();
    }
    gesture.cancelled = true;
    hideHint();
    hideTrail();
  }, true);

  window.addEventListener('blur', reset);
  window.addEventListener('resize', hideTrail);
  window.addEventListener('pagehide', reset);
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });
})();
