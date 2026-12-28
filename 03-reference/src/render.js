// DragLine canvas renderer.  Pure drawing + pointer handling; no physics.
// The scene object is supplied by app.js:
//   { params, shot, solution, rootShots: [{angleDeg, arc, blocked, sim}],
//     cursorT, cursorState, colors, fonts }

const FALLBACK = {
  bg: '#071019',
  panel: '#0E1B27',
  panelAlt: '#0B1620',
  line: '#1C2E3F',
  lineStrong: '#28425A',
  text: '#E6F1FB',
  muted: '#92A7BC',
  faint: '#63788D',
  accent: '#3EE0A1',
  low: '#4CC9F0',
  high: '#FFB454',
  blocked: '#FF6B6B',
  target: '#C084FC',
  wall: '#9FB2C6',
};

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function hexRgba(hex, alpha) {
  if (typeof hex !== 'string') return `rgba(255,255,255,${alpha})`;
  const value = hex.trim();
  if (value.startsWith('#')) {
    const raw = value.slice(1);
    const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
    if (full.length === 6) {
      const r = parseInt(full.slice(0, 2), 16);
      const g = parseInt(full.slice(2, 4), 16);
      const b = parseInt(full.slice(4, 6), 16);
      if ([r, g, b].every(Number.isFinite)) return `rgba(${r},${g},${b},${alpha})`;
    }
  }
  if (value.startsWith('rgb')) {
    const nums = value.match(/[\d.]+/g);
    if (nums && nums.length >= 3) return `rgba(${nums[0]},${nums[1]},${nums[2]},${alpha})`;
  }
  return `rgba(255,255,255,${alpha})`;
}

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

export class SceneRenderer {
  constructor(canvas, { onTargetMove, onWallMove } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onTargetMove = onTargetMove;
    this.onWallMove = onWallMove;
    this.scene = null;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.transform = null;
    this.drag = null;
    this.pointerHover = false;

    this.canvas.addEventListener('pointerdown', (event) => this.handlePointerDown(event));
    this.canvas.addEventListener('pointermove', (event) => this.handlePointerMove(event));
    this.canvas.addEventListener('pointerup', (event) => this.handlePointerUp(event));
    this.canvas.addEventListener('pointercancel', (event) => this.handlePointerUp(event));
    this.canvas.addEventListener('pointerleave', () => {
      if (!this.drag) this.canvas.style.cursor = 'crosshair';
    });

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas.parentElement);
    }
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    if (width !== this.width || height !== this.height || dpr !== this.dpr) {
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
      this.transform = null;
      this.draw();
    }
  }

  setScene(scene) {
    this.scene = scene;
    if (!this.width || !this.height) this.resize();
    this.draw();
  }

  getHandles() {
    if (!this.scene || !this.transform) return null;
    const rect = this.canvas.getBoundingClientRect();
    const t = this.transform;
    const point = (x, y) => ({
      clientX: rect.left + t.originX + x * t.scale,
      clientY: rect.top + t.originY - y * t.scale,
    });
    const target = point(this.scene.params.target.x, this.scene.params.target.y);
    const wall = this.scene.params.wall
      ? point(this.scene.params.wall.x, this.scene.params.wall.h)
      : null;
    return { target, wall, rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } };
  }

  bounds(scene) {
    const params = scene.params;
    const ranges = [params.target.x, finite(scene.shot?.range, 0), 20];
    const heights = [params.target.y, finite(scene.shot?.apex?.y, 0), 8];
    if (params.wall) {
      ranges.push(params.wall.x);
      heights.push(params.wall.h);
    }
    for (const root of scene.rootShots || []) {
      ranges.push(finite(root.sim?.range, 0));
      heights.push(finite(root.sim?.apex?.y, 0));
    }
    const xMax = Math.max(...ranges) * 1.12;
    const yMax = Math.max(...heights) * 1.18;
    return { xMax, yMax };
  }

  makeTransform(scene) {
    const W = this.width;
    const H = this.height;
    const compact = W < 620 || H < 360;
    const padL = compact ? 46 : 62;
    const padR = compact ? 14 : 22;
    const padT = compact ? 20 : 28;
    const padB = compact ? 32 : 42;
    const { xMax, yMax: dataYMax } = this.bounds(scene);
    const availW = Math.max(20, W - padL - padR);
    const availH = Math.max(20, H - padT - padB);
    // Keep metres square on both axes.  For wide data, extend the upper range
    // so the plot fills the canvas, but never beyond 1.7x the data height (an
    // overly tall, narrow canvas would otherwise become mostly empty sky).
    const fillY = Math.min(dataYMax * 1.7, xMax * (availH / availW));
    const yMax = Math.max(dataYMax, fillY);
    const scale = Math.max(0.05, Math.min(availW / xMax, availH / yMax));
    const plotW = xMax * scale;
    const plotH = yMax * scale;
    const originX = padL + Math.max(0, (availW - plotW) / 2);
    const centeredTop = padT + Math.max(0, (availH - plotH) / 2);
    const originY = centeredTop + plotH;
    return { W, H, padL, padR, padT, padB, xMax, yMax, scale, originX, originY, plotW, plotH };
  }

  worldToScreen(x, y) {
    const t = this.transform;
    return { x: t.originX + x * t.scale, y: t.originY - y * t.scale };
  }

  screenToWorld(clientX, clientY) {
    const t = this.transform;
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - t.originX) / t.scale,
      y: (t.originY - (clientY - rect.top)) / t.scale,
    };
  }

  hitHandle(clientX, clientY) {
    if (!this.scene || !this.transform) return null;
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const target = this.worldToScreen(this.scene.params.target.x, this.scene.params.target.y);
    const dt = Math.hypot(px - target.x, py - target.y);
    const wall = this.scene.params.wall
      ? this.worldToScreen(this.scene.params.wall.x, this.scene.params.wall.h)
      : null;
    const dw = wall ? Math.hypot(px - wall.x, py - wall.y) : Infinity;
    if (dt <= 20 && dt <= dw) return { kind: 'target' };
    if (wall && dw <= 18) return { kind: 'wall' };
    return null;
  }

  handlePointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    if (!this.scene || !this.transform) return;
    const hit = this.hitHandle(event.clientX, event.clientY);
    if (!hit) return;
    event.preventDefault();
    const world = this.screenToWorld(event.clientX, event.clientY);
    const params = this.scene.params;
    const handle = hit.kind === 'target' ? params.target : params.wall;
    if (!handle) return;
    this.drag = {
      kind: hit.kind,
      pointerId: event.pointerId,
      offsetX: world.x - handle.x,
      offsetY: world.y - (hit.kind === 'target' ? handle.y : handle.h),
      transform: this.transform,
    };
    this.canvas.setPointerCapture?.(event.pointerId);
    this.canvas.style.cursor = 'grabbing';
  }

  handlePointerMove(event) {
    if (!this.scene) return;
    if (!this.drag) {
      const hit = this.hitHandle(event.clientX, event.clientY);
      this.canvas.style.cursor = hit ? 'grab' : 'crosshair';
      return;
    }
    if (event.pointerId !== this.drag.pointerId) return;
    event.preventDefault();
    const previous = this.transform;
    this.transform = this.drag.transform;
    const world = this.screenToWorld(event.clientX, event.clientY);
    this.transform = previous;
    const x = world.x - this.drag.offsetX;
    const y = world.y - this.drag.offsetY;
    if (this.drag.kind === 'target') {
      this.onTargetMove?.({ x, y });
    } else {
      this.onWallMove?.({ x, h: y });
    }
  }

  handlePointerUp(event) {
    if (!this.drag) return;
    if (event.pointerId !== this.drag.pointerId) return;
    this.drag = null;
    this.canvas.style.cursor = 'crosshair';
    this.transform = null;
    window.requestAnimationFrame(() => this.draw());
  }

  draw() {
    if (!this.scene) return;
    if (!this.width || !this.height) return;
    if (this.transform === null) {
      this.transform = this.drag ? this.drag.transform : this.makeTransform(this.scene);
    } else if (!this.drag) {
      this.transform = this.makeTransform(this.scene);
    }
    const ctx = this.ctx;
    const t = this.transform;
    const colors = { ...FALLBACK, ...(this.scene.colors || {}) };
    const fonts = {
      sans: this.scene.fonts?.sans || 'system-ui, sans-serif',
      mono: this.scene.fonts?.mono || 'ui-monospace, monospace',
    };
    const { W, H, originX, originY, scale, xMax, yMax } = t;
    const plotRight = originX + xMax * scale;
    const plotTop = originY - yMax * scale;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Plot region and grid.
    const gridBottom = originY;
    const gridTop = plotTop;
    const labelStep = xMax > 90 ? 10 : 5;
    ctx.save();
    ctx.beginPath();
    ctx.rect(originX, gridTop, xMax * scale, originY - gridTop);
    ctx.clip();

    ctx.strokeStyle = hexRgba(colors.line, 0.38);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x <= xMax; x += 1) {
      if (Math.abs(x / 5 - Math.round(x / 5)) < 1e-9) continue;
      const sx = originX + x * scale;
      ctx.moveTo(sx, gridBottom);
      ctx.lineTo(sx, gridTop);
    }
    for (let y = 1; y <= yMax; y += 1) {
      if (Math.abs(y / 5 - Math.round(y / 5)) < 1e-9) continue;
      const sy = originY - y * scale;
      ctx.moveTo(originX, sy);
      ctx.lineTo(plotRight, sy);
    }
    ctx.stroke();

    ctx.strokeStyle = hexRgba(colors.line, 0.78);
    ctx.beginPath();
    for (let x = 5; x <= xMax; x += 5) {
      const sx = originX + x * scale;
      ctx.moveTo(sx, gridBottom);
      ctx.lineTo(sx, gridTop);
    }
    for (let y = 5; y <= yMax; y += 5) {
      const sy = originY - y * scale;
      ctx.moveTo(originX, sy);
      ctx.lineTo(plotRight, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Axes.
    ctx.strokeStyle = hexRgba(colors.lineStrong, 0.95);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(plotRight, originY);
    ctx.moveTo(originX, originY);
    ctx.lineTo(originX, plotTop);
    ctx.stroke();

    // Tick labels.
    ctx.font = `10px ${fonts.mono}`;
    ctx.fillStyle = colors.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let x = labelStep; x <= xMax; x += labelStep) {
      const sx = originX + x * scale;
      ctx.fillText(String(Math.round(x)), sx, originY + 9);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let y = labelStep; y <= yMax; y += labelStep) {
      const sy = originY - y * scale;
      ctx.fillText(String(Math.round(y)), originX - 8, sy);
    }
    ctx.fillStyle = colors.faint;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('x / m', plotRight - 2, originY + 30);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('y / m', originX - 2, Math.max(4, plotTop - 16));

    // Ground line and a subtle ground strip.
    ctx.fillStyle = hexRgba(colors.bg, 0.58);
    ctx.fillRect(originX, originY, xMax * scale, Math.min(8, H - originY));
    ctx.strokeStyle = hexRgba(colors.wall, 0.55);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(plotRight, originY);
    ctx.stroke();

    const label = (text, x, y, color, align = 'left') => {
      ctx.save();
      ctx.font = `10px ${fonts.sans}`;
      const width = ctx.measureText(text).width + 8;
      const height = 15;
      let left = x;
      if (align === 'right') left = x - width;
      else if (align === 'center') left = x - width / 2;
      ctx.fillStyle = hexRgba(colors.bg, 0.84);
      ctx.fillRect(left, y - height / 2, width, height);
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, left + 4, y + 0.5);
      ctx.restore();
    };

    // Launch platform.
    const launch = this.worldToScreen(0, this.scene.params.h0);
    const ground = this.worldToScreen(0, 0);
    ctx.strokeStyle = colors.wall;
    ctx.fillStyle = hexRgba(colors.wall, 0.16);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ground.x, ground.y);
    ctx.lineTo(launch.x, launch.y);
    ctx.stroke();
    ctx.fillRect(ground.x - 8, ground.y - 3, 16, 4);
    ctx.fillStyle = colors.accent;
    ctx.beginPath();
    ctx.arc(launch.x, launch.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colors.muted;
    ctx.font = `10px ${fonts.sans}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    label('发射点', originX + 10, originY - 12, colors.muted, 'left');

    // Wall.
    if (this.scene.params.wall) {
      const wall = this.scene.params.wall;
      const top = this.worldToScreen(wall.x, wall.h);
      const base = this.worldToScreen(wall.x, 0);
      const wallWidth = Math.max(7, Math.min(18, 0.6 * scale));
      const left = top.x - wallWidth / 2;
      const height = base.y - top.y;
      ctx.fillStyle = hexRgba(colors.wall, 0.16);
      ctx.fillRect(left, top.y, wallWidth, height);
      ctx.strokeStyle = hexRgba(colors.wall, 0.86);
      ctx.lineWidth = 1.3;
      ctx.strokeRect(left, top.y, wallWidth, height);
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top.y, wallWidth, height);
      ctx.clip();
      ctx.strokeStyle = hexRgba(colors.wall, 0.3);
      ctx.lineWidth = 1;
      for (let y = top.y - wallWidth; y < base.y + wallWidth; y += 8) {
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(left + wallWidth, y + wallWidth);
        ctx.stroke();
      }
      ctx.restore();
      label(`挡墙  ${wall.x.toFixed(1)} m / ${wall.h.toFixed(1)} m`, top.x, top.y - 15, colors.wall, 'center');
      // Draggable top marker.
      ctx.fillStyle = colors.bg;
      ctx.strokeStyle = colors.wall;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(top.x, top.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Target ring.
    const target = this.scene.params.target;
    const targetScreen = this.worldToScreen(target.x, target.y);
    const ringRadius = clamp(0.45 * scale, 6, 12);
    ctx.strokeStyle = colors.target;
    ctx.fillStyle = hexRgba(colors.target, 0.1);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(targetScreen.x, targetScreen.y, ringRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(targetScreen.x, targetScreen.y, ringRadius * 0.45, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(targetScreen.x - ringRadius - 5, targetScreen.y);
    ctx.lineTo(targetScreen.x + ringRadius + 5, targetScreen.y);
    ctx.moveTo(targetScreen.x, targetScreen.y - ringRadius - 5);
    ctx.lineTo(targetScreen.x, targetScreen.y + ringRadius + 5);
    ctx.stroke();
    ctx.fillStyle = colors.target;
    ctx.beginPath();
    ctx.arc(targetScreen.x, targetScreen.y, 2.2, 0, Math.PI * 2);
    ctx.fill();
    const rightSide = target.x <= xMax * 0.72;
    label(
      `靶  (${target.x.toFixed(1)}, ${target.y.toFixed(1)}) m`,
      targetScreen.x + (rightSide ? ringRadius + 6 : -ringRadius - 6),
      targetScreen.y - ringRadius - 15,
      colors.target,
      rightSide ? 'left' : 'right',
    );

    // Root trajectories (drawn under the current shot).
    ctx.save();
    ctx.setLineDash([7, 5]);
    for (const root of this.scene.rootShots || []) {
      const color = root.blocked
        ? colors.blocked
        : root.arc === 'high' || (root.arc === 'single' && root.angleDeg > 45)
          ? colors.high
          : colors.low;
      this.drawTrajectory(ctx, root.sim, color, root.blocked ? 0.9 : 0.95, 1.6);
    }
    ctx.restore();

    // Current shot: faint full path, bright replay segment.
    const shot = this.scene.shot;
    this.drawTrajectory(ctx, shot, hexRgba(colors.accent, 0.3), 0.3, 1.2);
    const cursorState = this.scene.cursorState;
    if (cursorState) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(originX, plotTop, xMax * scale, originY - plotTop + 18);
      ctx.clip();
      this.drawTrajectoryPortion(ctx, shot, this.scene.cursorT, colors.accent, 1, 2.1);
      ctx.restore();
      const projectile = this.worldToScreen(cursorState.x, cursorState.y);
      ctx.fillStyle = hexRgba(colors.accent, 0.15);
      ctx.beginPath();
      ctx.arc(projectile.x, projectile.y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colors.accent;
      ctx.beginPath();
      ctx.arc(projectile.x, projectile.y, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(projectile.x, projectile.y, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Landing marker for the current shot.
    if (shot?.impact && Number.isFinite(shot.impact.x)) {
      const impact = this.worldToScreen(shot.impact.x, 0);
      ctx.strokeStyle = hexRgba(colors.accent, 0.6);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(impact.x - 4, impact.y);
      ctx.lineTo(impact.x + 4, impact.y - 4);
      ctx.moveTo(impact.x + 4, impact.y);
      ctx.lineTo(impact.x - 4, impact.y - 4);
      ctx.stroke();
    }

    // A subtle frame corner mark to anchor the plot.
    ctx.strokeStyle = hexRgba(colors.line, 0.9);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotRight - 12, plotTop);
    ctx.lineTo(plotRight, plotTop);
    ctx.lineTo(plotRight, plotTop + 12);
    ctx.stroke();
  }

  drawTrajectory(ctx, sim, color, alpha, width) {
    if (!sim || !sim.samples || sim.samples.length < 2) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    const first = this.worldToScreen(sim.samples[0].x, sim.samples[0].y);
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < sim.samples.length; i++) {
      const p = this.worldToScreen(sim.samples[i].x, sim.samples[i].y);
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawTrajectoryPortion(ctx, sim, cursorT, color, alpha, width) {
    if (!sim || !sim.samples || sim.samples.length === 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    const first = this.worldToScreen(sim.samples[0].x, sim.samples[0].y);
    ctx.moveTo(first.x, first.y);
    let done = false;
    for (let i = 1; i < sim.samples.length; i++) {
      const a = sim.samples[i - 1];
      const b = sim.samples[i];
      if (b.t <= cursorT) {
        const p = this.worldToScreen(b.x, b.y);
        ctx.lineTo(p.x, p.y);
      } else {
        const fraction = clamp((cursorT - a.t) / Math.max(1e-12, b.t - a.t), 0, 1);
        const x = a.x + (b.x - a.x) * fraction;
        const y = a.y + (b.y - a.y) * fraction;
        const p = this.worldToScreen(x, y);
        ctx.lineTo(p.x, p.y);
        done = true;
        break;
      }
    }
    if (!done) {
      const last = sim.samples[sim.samples.length - 1];
      const p = this.worldToScreen(last.x, last.y);
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }
}

export { hexRgba };
