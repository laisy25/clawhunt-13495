import { DT, simulate, solveCase } from './physics.js';
import { SceneRenderer } from './render.js';

const $ = (id) => document.getElementById(id);
const test = (name) => document.querySelector(`[data-testid="${name}"]`);

const els = {
  caseSelect: $('caseSelect'),
  caseId: $('caseId'),
  caseLabel: $('caseLabel'),
  caseNote: $('caseNote'),
  inputV0: $('inputV0'),
  outV0: $('outV0'),
  inputTheta: $('inputTheta'),
  outTheta: $('outTheta'),
  inputK: $('inputK'),
  outK: $('outK'),
  inputWind: $('inputWind'),
  outWind: $('outWind'),
  inputH0: $('inputH0'),
  outH0: $('outH0'),
  inputG: $('inputG'),
  targetX: $('targetX'),
  targetY: $('targetY'),
  wallX: $('wallX'),
  wallH: $('wallH'),
  wallEnabled: $('wallEnabled'),
  solveButton: $('solveButton'),
  resetButton: $('resetButton'),
  status: $('status'),
  statusHint: $('statusHint'),
  roots: $('roots'),
  telemetryT: $('telemetryT'),
  telemetryX: $('telemetryX'),
  telemetryY: $('telemetryY'),
  telemetryVx: $('telemetryVx'),
  telemetryVy: $('telemetryVy'),
  telemetrySpeed: $('telemetrySpeed'),
  telemetryAngle: $('telemetryAngle'),
  metricRange: $('metricRange'),
  metricApex: $('metricApex'),
  metricFlightTime: $('metricFlightTime'),
  metricImpactSpeed: $('metricImpactSpeed'),
  metricImpactAngle: $('metricImpactAngle'),
  canvas: $('scene'),
  timeline: $('timeline'),
  playToggle: $('playToggle'),
  stepBack: $('stepBack'),
  stepForward: $('stepForward'),
  timeCurrent: $('timeCurrent'),
  timeTotal: $('timeTotal'),
  speed: $('speed'),
  exportTrajectory: $('exportTrajectory'),
  exportRoots: $('exportRoots'),
  toast: $('toast'),
  loadError: $('loadError'),
  scaleNote: $('scaleNote'),
};

const state = {
  cases: [],
  caseData: null,
  tokens: null,
  params: null,
  shot: null,
  solution: null,
  rootShots: [],
  cursorT: 0,
  playing: false,
  speed: 1,
  lastTs: 0,
  solveTimer: 0,
  ready: false,
  toastTimer: 0,
};

const STATUS_LABEL = {
  dual: '双解',
  single: '单解',
  none: '无解',
  blocked: '全被挡',
};

const STATUS_HINT = {
  dual: '0–85° 内存在两条可命中弹道；点击解根可把当前发射角设为该解。',
  single: '只有一条有效命中弹道；其余解可能被挡墙挡住或不在角度域内。',
  none: '0–85° 内没有任何命中角；可以调整初速、阻力、风、发射高度或靶点。',
  blocked: '存在几何命中角，但全部被挡墙挡住；降低墙高或移动墙位后重试。',
};

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const round1 = (value) => Math.round(value * 10) / 10;
const fmt = (value, digits = 3) => (Number.isFinite(value) ? value.toFixed(digits) : '—');

let renderer = null;

function applyTokens(tokens) {
  if (!tokens?.color) return;
  for (const [key, value] of Object.entries(tokens.color)) {
    const cssKey = `--${key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
    document.documentElement.style.setProperty(cssKey, value);
  }
}

function showFatal(error) {
  console.error(error);
  const message = [
    'DragLine 无法加载输入素材。',
    '',
    '请在仓库根目录启动静态服务器：',
    '  python -m http.server 4173',
    '然后打开：',
    '  http://127.0.0.1:4173/03-reference/',
    '',
    '需要读取 02-inputs/cases.json 与 02-inputs/tokens.json；',
    '直接以 file:// 打开 index.html 时，浏览器会阻止这些请求。',
  ].join('\n');
  if (els.loadError) {
    els.loadError.hidden = false;
    els.loadError.textContent = message;
  }
  if (els.status) {
    els.status.textContent = '加载失败';
    els.status.dataset.status = 'none';
  }
}

function toast(message) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.classList.add('show');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => els.toast.classList.remove('show'), 2200);
}

function stopPlayback() {
  state.playing = false;
  state.lastTs = 0;
  if (els.playToggle) {
    els.playToggle.textContent = '播放';
    els.playToggle.setAttribute('aria-label', '播放当前弹道');
  }
}

function setPlayButton() {
  if (!els.playToggle) return;
  els.playToggle.textContent = state.playing ? '暂停' : '播放';
  els.playToggle.setAttribute('aria-label', state.playing ? '暂停当前弹道' : '播放当前弹道');
}

function updateOutputs() {
  const p = state.params;
  if (!p) return;
  els.outV0.textContent = `${p.v0.toFixed(1)} m/s`;
  els.outTheta.textContent = `${p.thetaDeg.toFixed(2)}°`;
  els.outK.textContent = `${p.k.toFixed(3)} 1/m`;
  els.outWind.textContent = `${p.wind.toFixed(1)} m/s`;
  els.outH0.textContent = `${p.h0.toFixed(1)} m`;
  els.inputTheta.setAttribute('aria-valuetext', `${p.thetaDeg.toFixed(2)} 度`);
}

function updateControlsFromParams() {
  const p = state.params;
  if (!p) return;
  els.inputV0.value = String(p.v0);
  els.inputTheta.value = String(p.thetaDeg);
  els.inputK.value = String(p.k);
  els.inputWind.value = String(p.wind);
  els.inputH0.value = String(p.h0);
  els.inputG.value = String(p.g);
  els.targetX.value = String(p.target.x);
  els.targetY.value = String(p.target.y);
  if (p.wall) {
    els.wallEnabled.checked = true;
    els.wallX.disabled = false;
    els.wallH.disabled = false;
    els.wallX.value = String(p.wall.x);
    els.wallH.value = String(p.wall.h);
  } else {
    els.wallEnabled.checked = false;
    els.wallX.disabled = true;
    els.wallH.disabled = true;
    // Keep the last wall inputs usable when the user turns the wall back on.
    if (!els.wallX.value) els.wallX.value = '30';
    if (!els.wallH.value) els.wallH.value = '10';
  }
  updateOutputs();
}

function updateCaseLabels() {
  const c = state.caseData;
  if (!c) return;
  els.caseId.textContent = c.id;
  els.caseLabel.textContent = c.label;
  els.caseNote.textContent = c.note || '';
  els.caseSelect.value = c.id;
}

function stateAtTime(shot, t) {
  if (!shot || !shot.samples || shot.samples.length === 0) return null;
  const samples = shot.samples;
  const tClamped = clamp(t, 0, shot.flightTime);
  if (tClamped <= samples[0].t) return samples[0];
  const last = samples[samples.length - 1];
  if (tClamped >= last.t) return last;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= tClamped) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const f = (tClamped - a.t) / Math.max(1e-12, b.t - a.t);
  return {
    t: tClamped,
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    vx: a.vx + (b.vx - a.vx) * f,
    vy: a.vy + (b.vy - a.vy) * f,
  };
}

function updateTelemetry() {
  if (!state.shot) return;
  const s = stateAtTime(state.shot, state.cursorT) || { t: 0, x: 0, y: 0, vx: 0, vy: 0 };
  const speed = Math.hypot(s.vx, s.vy);
  const angle = (Math.atan2(s.vy, s.vx) * 180) / Math.PI;
  els.telemetryT.textContent = `t = ${fmt(s.t)} s`;
  els.telemetryX.textContent = `${fmt(s.x)} m`;
  els.telemetryY.textContent = `${fmt(s.y)} m`;
  els.telemetryVx.textContent = `${fmt(s.vx)} m/s`;
  els.telemetryVy.textContent = `${fmt(s.vy)} m/s`;
  els.telemetrySpeed.textContent = `${fmt(speed)} m/s`;
  els.telemetryAngle.textContent = `${fmt(angle, 2)}°`;
  if (els.timeCurrent) els.timeCurrent.textContent = `${fmt(state.cursorT)} s`;
}

function updateMetrics() {
  if (!state.shot) return;
  const s = state.shot;
  els.metricRange.textContent = `${fmt(s.range)} m`;
  els.metricApex.textContent = `${fmt(s.apex.y)} m`;
  els.metricFlightTime.textContent = `${fmt(s.flightTime)} s`;
  els.metricImpactSpeed.textContent = `${fmt(s.impact.speed)} m/s`;
  els.metricImpactAngle.textContent = `${fmt(s.impact.angleDeg, 2)}°`;
}

function updateTimelineBounds() {
  if (!state.shot) return;
  const T = state.shot.flightTime;
  const usable = T > 1e-9;
  els.timeline.max = String(T);
  els.timeline.value = String(state.cursorT);
  els.timeline.disabled = !usable;
  els.playToggle.disabled = !usable;
  els.stepBack.disabled = !usable;
  els.stepForward.disabled = !usable;
  if (els.timeTotal) els.timeTotal.textContent = `/ ${fmt(T)} s`;
  if (els.scaleNote) els.scaleNote.textContent = '网格 5 m';
}

function updateScene() {
  if (!renderer || !state.params) return;
  const cursorState = state.shot ? stateAtTime(state.shot, state.cursorT) : null;
  renderer.setScene({
    params: state.params,
    shot: state.shot,
    solution: state.solution,
    rootShots: state.rootShots,
    cursorT: state.cursorT,
    cursorState,
    colors: state.tokens?.color,
    fonts: state.tokens?.font,
  });
}

function updateCursorUI() {
  if (!state.shot) return;
  els.timeline.value = String(state.cursorT);
  if (els.timeCurrent) els.timeCurrent.textContent = `${fmt(state.cursorT)} s`;
  updateTelemetry();
  updateScene();
}

function renderRoots() {
  els.roots.replaceChildren();
  const solution = state.solution;
  if (!solution || solution.roots.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.dataset.testid = 'no-roots';
    empty.textContent = '0–85° 内无命中角';
    els.roots.appendChild(empty);
    return;
  }
  for (const root of solution.roots) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'root-item';
    button.setAttribute('data-testid', 'root');
    button.dataset.angle = root.angleDeg.toFixed(6);
    button.dataset.arc = root.arc;
    button.dataset.blocked = String(root.blocked);
    button.dataset.clearance = root.clearanceM === null || root.clearanceM === undefined ? '' : String(root.clearanceM);
    button.title = `把当前发射角设为 ${root.angleDeg.toFixed(3)}°`;
    const arcLabel = root.arc === 'low' ? '低伸' : root.arc === 'high' ? '高抛' : root.arc === 'single' ? '单解' : '解根';
    let stateText;
    if (root.blocked) {
      stateText = Number.isFinite(root.clearanceM)
        ? `被挡 · 间隙 ${root.clearanceM.toFixed(3)} m`
        : '被挡';
    } else if (root.clearanceM !== null && root.clearanceM !== undefined) {
      stateText = `越墙 · 剩余 ${root.clearanceM.toFixed(3)} m`;
    } else {
      stateText = '可命中';
    }
    const top = document.createElement('span');
    top.className = 'root-top';
    const arc = document.createElement('span');
    arc.className = 'root-arc';
    arc.textContent = arcLabel;
    const angle = document.createElement('span');
    angle.className = 'root-angle';
    angle.textContent = `${root.angleDeg.toFixed(3)}°`;
    top.append(arc, angle);
    const stateEl = document.createElement('span');
    stateEl.className = 'root-state';
    stateEl.textContent = stateText;
    button.append(top, stateEl);
    button.addEventListener('click', () => setTheta(root.angleDeg));
    els.roots.appendChild(button);
  }
}

function setStatus(solution) {
  if (!solution) return;
  els.status.textContent = STATUS_LABEL[solution.status] || solution.status;
  els.status.dataset.status = solution.status;
  els.statusHint.textContent = STATUS_HINT[solution.status] || '';
}

function recomputeSolution() {
  if (!state.params) return;
  try {
    const solution = solveCase(state.params);
    state.solution = solution;
    state.rootShots = solution.roots.map((root) => ({
      angleDeg: root.angleDeg,
      arc: root.arc,
      blocked: root.blocked,
      clearanceM: root.clearanceM,
      sim: simulate({ ...state.params, thetaDeg: root.angleDeg }),
    }));
    setStatus(solution);
    renderRoots();
    updateScene();
  } catch (error) {
    console.error(error);
    toast(`解算出错：${error.message}`);
  }
}

function scheduleSolution(delay = 70) {
  window.clearTimeout(state.solveTimer);
  state.solveTimer = window.setTimeout(() => {
    state.solveTimer = 0;
    recomputeSolution();
  }, delay);
}

function solveNow() {
  window.clearTimeout(state.solveTimer);
  state.solveTimer = 0;
  recomputeSolution();
  toast('已按当前参数完成反解');
}

function recomputeShot({ resetCursor = false } = {}) {
  if (!state.params) return;
  try {
    const shot = simulate(state.params);
    state.shot = shot;
    if (resetCursor) {
      stopPlayback();
      state.cursorT = 0;
    } else {
      state.cursorT = clamp(state.cursorT, 0, shot.flightTime);
    }
    updateTimelineBounds();
    updateMetrics();
    updateTelemetry();
    updateScene();
  } catch (error) {
    console.error(error);
    toast(`模拟出错：${error.message}`);
  }
}

function setTheta(theta, { fromSlider = false } = {}) {
  if (!state.params) return;
  const value = fromSlider ? Number(els.inputTheta.value) : Number(theta);
  if (!Number.isFinite(value)) return;
  state.params.thetaDeg = clamp(value, 0, 85);
  if (!fromSlider) {
    els.inputTheta.value = String(state.params.thetaDeg);
  }
  updateOutputs();
  recomputeShot({ resetCursor: true });
}

function setTarget(x, y) {
  if (!state.params) return;
  const nx = round1(clamp(Number(x), 5, 150));
  const ny = round1(clamp(Number(y), 0.5, 60));
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
  state.params.target.x = nx;
  state.params.target.y = ny;
  els.targetX.value = String(nx);
  els.targetY.value = String(ny);
  if (state.params.wall && state.params.wall.x > nx - 0.5) {
    state.params.wall.x = Math.max(1, nx - 0.5);
    els.wallX.value = String(state.params.wall.x);
  }
  updateScene();
  scheduleSolution();
}

function setWall(x, h) {
  if (!state.params) return;
  const nx = round1(clamp(Number(x), 1, Math.max(1, state.params.target.x - 0.5)));
  const nh = round1(clamp(Number(h), 0, 60));
  if (!Number.isFinite(nx) || !Number.isFinite(nh)) return;
  state.params.wall = { x: nx, h: nh };
  els.wallX.value = String(nx);
  els.wallH.value = String(nh);
  updateScene();
  scheduleSolution();
}

function updateWallFromInputs() {
  if (!state.params) return;
  const x = Number(els.wallX.value);
  const h = Number(els.wallH.value);
  if (!Number.isFinite(x) || !Number.isFinite(h)) {
    if (state.params.wall) {
      els.wallX.value = String(state.params.wall.x);
      els.wallH.value = String(state.params.wall.h);
    }
    return;
  }
  setWall(x, h);
}

function loadCase(id) {
  const found = state.cases.find((item) => item.id === id) || state.cases.find((item) => item.id === 'C07') || state.cases[0];
  if (!found) return;
  state.caseData = found;
  state.params = {
    v0: Number(found.v0),
    thetaDeg: Number(found.thetaDeg),
    h0: Number(found.h0),
    g: Number(found.g),
    k: Number(found.k),
    wind: Number(found.wind),
    target: { x: Number(found.target.x), y: Number(found.target.y) },
    wall: found.wall ? { x: Number(found.wall.x), h: Number(found.wall.h) } : null,
  };
  state.solution = null;
  state.rootShots = [];
  state.cursorT = 0;
  stopPlayback();
  els.wallX.value = found.wall ? String(found.wall.x) : '30';
  els.wallH.value = found.wall ? String(found.wall.h) : '10';
  updateCaseLabels();
  updateControlsFromParams();
  recomputeShot({ resetCursor: true });
  recomputeSolution();
}

function stepCursor(delta) {
  if (!state.shot) return;
  stopPlayback();
  const T = state.shot.flightTime;
  const next = clamp(state.cursorT + delta, 0, T);
  state.cursorT = Math.round(next * 1e9) / 1e9;
  updateCursorUI();
}

function tick(now) {
  if (!state.playing || !state.shot) return;
  if (!state.lastTs) state.lastTs = now;
  const delta = Math.min(0.1, (now - state.lastTs) / 1000);
  state.lastTs = now;
  const T = state.shot.flightTime;
  state.cursorT = Math.min(T, state.cursorT + delta * state.speed);
  if (state.cursorT >= T - 1e-12) {
    state.cursorT = T;
    stopPlayback();
    updateCursorUI();
    setPlayButton();
    return;
  }
  updateCursorUI();
  if (state.playing) window.requestAnimationFrame(tick);
}

function startPlayback() {
  if (!state.shot) return;
  const T = state.shot.flightTime;
  if (T <= 0) return;
  if (state.cursorT >= T - 1e-9) state.cursorT = 0;
  state.playing = true;
  state.lastTs = performance.now();
  setPlayButton();
  updateCursorUI();
  window.requestAnimationFrame(tick);
}

function trajectoryCsv() {
  const lines = ['t_s,x_m,y_m,vx_mps,vy_mps'];
  for (const s of state.shot.samples) {
    lines.push([s.t, s.x, s.y, s.vx, s.vy].map((v) => v.toFixed(6)).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function rootsCsv() {
  const lines = ['angle_deg,arc,blocked,clearance_m,t_at_target_s,miss_m'];
  for (const r of state.solution?.roots || []) {
    lines.push(
      [
        r.angleDeg.toFixed(6),
        r.arc,
        r.blocked ? '1' : '0',
        r.clearanceM === null || r.clearanceM === undefined ? '' : r.clearanceM.toFixed(6),
        r.tAtTarget === null || r.tAtTarget === undefined ? '' : r.tAtTarget.toFixed(6),
        r.missM === null || r.missM === undefined ? '' : r.missM.toFixed(6),
      ].join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function wireEvents() {
  els.caseSelect.addEventListener('change', () => loadCase(els.caseSelect.value));

  els.inputV0.addEventListener('input', () => {
    state.params.v0 = Number(els.inputV0.value);
    updateOutputs();
    recomputeShot({ resetCursor: true });
    scheduleSolution();
  });
  els.inputTheta.addEventListener('input', () => setTheta(undefined, { fromSlider: true }));
  els.inputK.addEventListener('input', () => {
    state.params.k = Number(els.inputK.value);
    updateOutputs();
    recomputeShot({ resetCursor: true });
    scheduleSolution();
  });
  els.inputWind.addEventListener('input', () => {
    state.params.wind = Number(els.inputWind.value);
    updateOutputs();
    recomputeShot({ resetCursor: true });
    scheduleSolution();
  });
  els.inputH0.addEventListener('input', () => {
    state.params.h0 = Number(els.inputH0.value);
    updateOutputs();
    recomputeShot({ resetCursor: true });
    scheduleSolution();
  });
  els.inputG.addEventListener('change', () => {
    state.params.g = Number(els.inputG.value);
    recomputeShot({ resetCursor: true });
    scheduleSolution();
  });

  els.targetX.addEventListener('change', () => {
    const x = Number(els.targetX.value);
    const y = Number(els.targetY.value);
    if (Number.isFinite(x) && Number.isFinite(y)) setTarget(x, y);
    else {
      els.targetX.value = String(state.params.target.x);
      els.targetY.value = String(state.params.target.y);
    }
  });
  els.targetY.addEventListener('change', () => {
    const x = Number(els.targetX.value);
    const y = Number(els.targetY.value);
    if (Number.isFinite(x) && Number.isFinite(y)) setTarget(x, y);
    else {
      els.targetX.value = String(state.params.target.x);
      els.targetY.value = String(state.params.target.y);
    }
  });
  els.wallEnabled.addEventListener('change', () => {
    if (els.wallEnabled.checked) {
      els.wallX.disabled = false;
      els.wallH.disabled = false;
      const x = Number(els.wallX.value);
      const h = Number(els.wallH.value);
      state.params.wall = {
        x: round1(clamp(Number.isFinite(x) ? x : 30, 1, Math.max(1, state.params.target.x - 0.5))),
        h: round1(clamp(Number.isFinite(h) ? h : 10, 0, 60)),
      };
      els.wallX.value = String(state.params.wall.x);
      els.wallH.value = String(state.params.wall.h);
    } else {
      state.params.wall = null;
      els.wallX.disabled = true;
      els.wallH.disabled = true;
    }
    updateScene();
    scheduleSolution();
  });
  els.wallX.addEventListener('change', updateWallFromInputs);
  els.wallH.addEventListener('change', updateWallFromInputs);

  els.solveButton.addEventListener('click', solveNow);
  els.resetButton.addEventListener('click', () => {
    if (state.caseData) {
      loadCase(state.caseData.id);
      toast(`已重置 ${state.caseData.id}`);
    }
  });

  els.timeline.addEventListener('input', () => {
    stopPlayback();
    state.cursorT = clamp(Number(els.timeline.value), 0, state.shot.flightTime);
    updateCursorUI();
  });
  els.playToggle.addEventListener('click', () => {
    if (state.playing) {
      stopPlayback();
      updateCursorUI();
      setPlayButton();
    } else {
      startPlayback();
    }
  });
  els.stepBack.addEventListener('click', () => stepCursor(-DT));
  els.stepForward.addEventListener('click', () => stepCursor(DT));
  els.speed.addEventListener('change', () => {
    state.speed = Number(els.speed.value) || 1;
  });

  els.exportTrajectory.addEventListener('click', () => {
    if (!state.shot || !state.caseData) return;
    downloadText(`dragline-${state.caseData.id}-trajectory.csv`, trajectoryCsv());
    toast(`已导出 ${state.caseData.id} 轨迹 CSV`);
  });
  els.exportRoots.addEventListener('click', () => {
    if (!state.solution || !state.caseData) return;
    downloadText(`dragline-${state.caseData.id}-roots.csv`, rootsCsv());
    toast(`已导出 ${state.caseData.id} 解集 CSV`);
  });
}

function exposeDebugApi() {
  window.DragLineDebug = {
    version: '1.0.0',
    get ready() {
      return state.ready;
    },
    getState() {
      return {
        ready: state.ready,
        caseId: state.caseData?.id ?? null,
        params: state.params ? JSON.parse(JSON.stringify(state.params)) : null,
        cursorT: state.cursorT,
        playing: state.playing,
        status: state.solution?.status ?? null,
        roots: state.solution?.roots ? JSON.parse(JSON.stringify(state.solution.roots)) : [],
        shot: state.shot
          ? {
              range: state.shot.range,
              flightTime: state.shot.flightTime,
              apexY: state.shot.apex.y,
              impactSpeed: state.shot.impact.speed,
              samples: state.shot.samples.length,
            }
          : null,
      };
    },
    getHandles() {
      return renderer ? renderer.getHandles() : null;
    },
    selectCase(id) {
      loadCase(id);
    },
    setTime(seconds) {
      if (!state.shot) return;
      stopPlayback();
      state.cursorT = clamp(Number(seconds), 0, state.shot.flightTime);
      updateCursorUI();
    },
    api: window.BallisticsCore,
  };
}

async function init() {
  renderer = new SceneRenderer(els.canvas, {
    onTargetMove: ({ x, y }) => setTarget(x, y),
    onWallMove: ({ x, h }) => setWall(x, h),
  });
  exposeDebugApi();

  try {
    const [casesResponse, tokensResponse] = await Promise.all([
      fetch('../02-inputs/cases.json'),
      fetch('../02-inputs/tokens.json'),
    ]);
    if (!casesResponse.ok) throw new Error(`cases.json HTTP ${casesResponse.status}`);
    if (!tokensResponse.ok) throw new Error(`tokens.json HTTP ${tokensResponse.status}`);
    const casesData = await casesResponse.json();
    const tokensData = await tokensResponse.json();
    if (!Array.isArray(casesData.cases) || casesData.cases.length === 0) {
      throw new Error('cases.json contains no cases');
    }
    state.cases = casesData.cases;
    state.tokens = tokensData;
    applyTokens(tokensData);
    for (const item of state.cases) {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = `${item.id} · ${item.label}`;
      els.caseSelect.appendChild(option);
    }
    wireEvents();
    const query = new URLSearchParams(window.location.search);
    loadCase(query.get('case') || 'C07');
    if (query.has('theta')) {
      const theta = Number(query.get('theta'));
      if (Number.isFinite(theta)) setTheta(theta);
    }
    if (query.has('t')) {
      const t = Number(query.get('t'));
      if (Number.isFinite(t) && state.shot) {
        stopPlayback();
        state.cursorT = clamp(t, 0, state.shot.flightTime);
        updateCursorUI();
      }
    }
    state.ready = true;
  } catch (error) {
    showFatal(error);
  }
}

init();
