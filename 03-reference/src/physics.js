// DragLine — projectile calibration physics core (version 1.0.0)
//
// Model
//   dp/dt = v
//   dv/dt = -g e_y - k |v - u| (v - u),    u = (wind, 0)
//   launch at (0, h0), v(0) = (v0 cos theta, v0 sin theta)
//   k in 1/m, angles at the API boundary in degrees.
//
// Numerics
//   Fixed-step classical RK4 with h = 1/240 s.  Ground (y = 0), apex (vy = 0)
//   and vertical-line crossings (x = x_t, x = x_w) are located by bisection
//   inside one RK4 step, so results do not depend on a display frame rate.
//   The target inverse problem f(theta) = y(x_t; theta) - y_t is bracketed on
//   a 0.25 degree grid over [0, 85] and refined by bisection.  A wall at
//   x_w, h_w constrains a root only when 0 < x_w < x_t; it is cleared when
//   y(x_w) > h_w (strictly).
//
// No randomness, no clock reads, no I/O.  The module attaches the same API
// to window.BallisticsCore in a browser and exports named functions for Node.

export const VERSION = '1.0.0';
export const DT = 1 / 240;
export const SOLVER_GRID_DEG = 0.25;
export const ANGLE_MIN_DEG = 0;
export const ANGLE_MAX_DEG = 85;
export const DEG = Math.PI / 180;

const DEFAULTS = Object.freeze({
  v0: 25,
  thetaDeg: 35,
  h0: 0,
  g: 9.81,
  k: 0,
  wind: 0,
  maxTime: 120,
  yMin: -200,
});

function numberOr(value, fallback) {
  return value === undefined || value === null || value === '' ? fallback : Number(value);
}

function prepare(params, { needTarget = false } = {}) {
  const config = {
    v0: numberOr(params.v0, DEFAULTS.v0),
    thetaDeg: numberOr(params.thetaDeg, DEFAULTS.thetaDeg),
    h0: numberOr(params.h0, DEFAULTS.h0),
    g: numberOr(params.g, DEFAULTS.g),
    k: numberOr(params.k, DEFAULTS.k),
    wind: numberOr(params.wind, DEFAULTS.wind),
    maxTime: numberOr(params.maxTime, DEFAULTS.maxTime),
    yMin: numberOr(params.yMin, DEFAULTS.yMin),
  };
  for (const key of ['v0', 'thetaDeg', 'h0', 'g', 'k', 'wind', 'maxTime', 'yMin']) {
    if (!Number.isFinite(config[key])) throw new TypeError(`invalid ${key}`);
  }
  if (config.v0 < 0) throw new RangeError('v0 must be >= 0');
  if (config.thetaDeg < ANGLE_MIN_DEG || config.thetaDeg > ANGLE_MAX_DEG) {
    throw new RangeError('thetaDeg must be within [0, 85]');
  }
  if (config.h0 < 0) throw new RangeError('h0 must be >= 0');
  if (config.g <= 0) throw new RangeError('g must be > 0');
  if (config.k < 0) throw new RangeError('k must be >= 0');
  if (needTarget) {
    const target = params.target;
    if (!target || !Number.isFinite(Number(target.x)) || !Number.isFinite(Number(target.y))) {
      throw new TypeError('target {x, y} is required');
    }
    config.target = { x: Number(target.x), y: Number(target.y) };
    if (config.target.x <= 0) throw new RangeError('target.x must be > 0');
    const wall = params.wall;
    if (wall) {
      if (!Number.isFinite(Number(wall.x)) || !Number.isFinite(Number(wall.h))) {
        throw new TypeError('wall {x, h} is invalid');
      }
      config.wall = { x: Number(wall.x), h: Number(wall.h) };
    } else {
      config.wall = null;
    }
  }
  return config;
}

export function accel(vx, vy, params) {
  const rx = vx - params.wind;
  const speed = Math.hypot(rx, vy);
  return [-params.k * speed * rx, -params.g - params.k * speed * vy];
}

// State vector s = [x, y, vx, vy].
export function rk4Step(s, params, h) {
  const [x, y, vx, vy] = s;
  const a1 = accel(vx, vy, params);
  const k1 = [vx, vy, a1[0], a1[1]];
  const s2 = [x + 0.5 * h * k1[0], y + 0.5 * h * k1[1], vx + 0.5 * h * k1[2], vy + 0.5 * h * k1[3]];
  const a2 = accel(s2[2], s2[3], params);
  const k2 = [s2[2], s2[3], a2[0], a2[1]];
  const s3 = [x + 0.5 * h * k2[0], y + 0.5 * h * k2[1], vx + 0.5 * h * k2[2], vy + 0.5 * h * k2[3]];
  const a3 = accel(s3[2], s3[3], params);
  const k3 = [s3[2], s3[3], a3[0], a3[1]];
  const s4 = [x + h * k3[0], y + h * k3[1], vx + h * k3[2], vy + h * k3[3]];
  const a4 = accel(s4[2], s4[3], params);
  const k4 = [s4[2], s4[3], a4[0], a4[1]];
  return [
    x + (h / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]),
    y + (h / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]),
    vx + (h / 6) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]),
    vy + (h / 6) * (k1[3] + 2 * k2[3] + 2 * k3[3] + k4[3]),
  ];
}

export function initialState(params) {
  const angle = params.thetaDeg * DEG;
  return [0, params.h0, params.v0 * Math.cos(angle), params.v0 * Math.sin(angle)];
}

// Bisection inside one RK4 step for a monotone predicate.  Returns the state
// at the event time and the event time offset from the start of the step.
function eventState(state, params, h, predicate) {
  let lo = 0;
  let hi = h;
  for (let i = 0; i < 70; i++) {
    const mid = 0.5 * (lo + hi);
    if (predicate(rk4Step(state, params, mid))) hi = mid;
    else lo = mid;
  }
  const t = 0.5 * (lo + hi);
  return { t, state: rk4Step(state, params, t) };
}

/**
 * Simulate one shot.
 * @param {object} params {v0, thetaDeg, h0, g, k, wind}
 * @returns {{dt:number, flightTime:number, range:number,
 *   apex:{t:number,x:number,y:number},
 *   impact:{t:number,x:number,y:number,vx:number,vy:number,speed:number,angleDeg:number},
 *   samples:Array<{t:number,x:number,y:number,vx:number,vy:number}>, failed:boolean}}
 */
export function simulate(params) {
  const p = prepare(params);
  const h = DT;
  const theta = p.thetaDeg;
  let s = initialState({ v0: p.v0, thetaDeg: theta, h0: p.h0 });
  const t0 = 0;
  let t = t0;
  let apex = { t: 0, x: s[0], y: s[1] };
  let apexFound = s[3] <= 0;
  const samples = [{ t, x: s[0], y: s[1], vx: s[2], vy: s[3] }];

  const finish = (state, time, failed = false) => {
    const speed = Math.hypot(state[2], state[3]);
    return {
      dt: h,
      flightTime: time,
      range: state[0],
      apex,
      impact: {
        t: time,
        x: state[0],
        y: state[1],
        vx: state[2],
        vy: state[3],
        speed,
        angleDeg: Math.atan2(state[3], state[2]) / DEG,
      },
      samples,
      failed,
    };
  };

  // On the ground with no upward velocity: the flight ends at t = 0.
  if (p.h0 <= 0 && s[3] <= 0) {
    return finish(s, 0);
  }

  const maxSteps = Math.ceil(p.maxTime / h);
  for (let i = 0; i < maxSteps; i++) {
    const prev = s;
    const next = rk4Step(prev, p, h);

    if (!apexFound && prev[3] > 0 && next[3] <= 0) {
      const ev = eventState(prev, p, h, (q) => q[3] <= 0);
      apex = { t: t + ev.t, x: ev.state[0], y: ev.state[1] };
      apexFound = true;
    }

    if (next[1] <= 0 && prev[1] > 0) {
      const ev = eventState(prev, p, h, (q) => q[1] <= 0);
      t += ev.t;
      s = ev.state;
      s[1] = 0;
      samples.push({ t, x: s[0], y: 0, vx: s[2], vy: s[3] });
      return finish(s, t);
    }

    t += h;
    s = next;
    samples.push({ t, x: s[0], y: s[1], vx: s[2], vy: s[3] });
  }

  return finish(s, t, true);
}

// First crossing of the vertical line x = xTarget while above yMin.  The
// integration is intentionally not truncated at the ground: the solver only
// cares whether y(x_t) equals y_t, and a trajectory that lands short has
// y(x_t) < 0 < y_t and therefore cannot create a false root for y_t > 0.
export function stateAtX(params, angleDeg, xTarget) {
  const p = prepare({ ...params, thetaDeg: angleDeg });
  const h = DT;
  let s = initialState({ v0: p.v0, thetaDeg: angleDeg, h0: p.h0 });
  if (xTarget <= 0) return null;
  if (s[0] >= xTarget) return { t: 0, state: s };

  let t = 0;
  const maxSteps = Math.ceil(p.maxTime / h);
  for (let i = 0; i < maxSteps; i++) {
    const prev = s;
    const next = rk4Step(prev, p, h);
    if (next[0] >= xTarget) {
      const ev = eventState(prev, p, h, (q) => q[0] >= xTarget);
      return { t: t + ev.t, state: ev.state };
    }
    t += h;
    s = next;
    if (s[1] < p.yMin) return null;
  }
  return null;
}

function missAtX(params, angleDeg, xTarget, yTarget) {
  const r = stateAtX(params, angleDeg, xTarget);
  return r ? r.state[1] - yTarget : null;
}

function solveAngles(p, gridDeg = SOLVER_GRID_DEG) {
  const xT = p.target.x;
  const yT = p.target.y;
  const n = Math.round((ANGLE_MAX_DEG - ANGLE_MIN_DEG) / gridDeg);
  const angles = [];
  const values = [];
  for (let i = 0; i <= n; i++) {
    const angle = Math.min(ANGLE_MAX_DEG, ANGLE_MIN_DEG + i * gridDeg);
    if (i > 0 && angle <= angles[angles.length - 1]) continue;
    angles.push(angle);
    values.push(missAtX(p, angle, xT, yT));
  }

  const roots = [];
  const addRoot = (angle) => {
    if (angle === null || !Number.isFinite(angle)) return;
    if (!roots.some((r) => Math.abs(r - angle) < 1e-4)) roots.push(angle);
  };

  const bisect = (a, b, fa, fb) => {
    for (let i = 0; i < 80; i++) {
      const mid = 0.5 * (a + b);
      const fm = missAtX(p, mid, xT, yT);
      if (fm === null) return null;
      if (Math.abs(fm) <= 1e-12) return mid;
      if ((fa < 0 && fm < 0) || (fa > 0 && fm > 0)) {
        a = mid;
        fa = fm;
      } else {
        b = mid;
        fb = fm;
      }
    }
    return 0.5 * (a + b);
  };

  for (let i = 0; i < angles.length; i++) {
    if (values[i] !== null && Math.abs(values[i]) <= 1e-7) addRoot(angles[i]);
  }
  for (let i = 0; i < angles.length - 1; i++) {
    const fa = values[i];
    const fb = values[i + 1];
    if (fa === null || fb === null) continue;
    if (fa * fb < 0) {
      const root = bisect(angles[i], angles[i + 1], fa, fb);
      if (root !== null) addRoot(root);
    }
  }
  roots.sort((a, b) => a - b);
  return roots;
}

/**
 * Solve every launch angle in [0, 85] whose first crossing of x = target.x
 * meets target.y, then classify the result.
 *
 * status: "none" (no root), "blocked" (roots exist, none clears the wall),
 *         "single" (exactly one valid root), "dual" (two or more valid roots).
 * A root is valid when it is not blocked by a wall strictly between the
 * launcher and the target.
 */
export function solveCase(params) {
  const p = prepare(params, { needTarget: true });
  const angles = solveAngles(p);
  const roots = angles.map((angleDeg, index) => {
    const crossing = stateAtX(p, angleDeg, p.target.x);
    let clearanceM = null;
    let blocked = false;
    if (p.wall && p.wall.x > 0 && p.wall.x < p.target.x) {
      const wallCrossing = stateAtX(p, angleDeg, p.wall.x);
      clearanceM = wallCrossing ? wallCrossing.state[1] - p.wall.h : Number.NEGATIVE_INFINITY;
      blocked = !(clearanceM > 0);
    }
    return {
      angleDeg,
      arc: angles.length === 2 ? (index === 0 ? 'low' : 'high') : angles.length === 1 ? 'single' : `root-${index + 1}`,
      blocked,
      clearanceM,
      missM: crossing ? crossing.state[1] - p.target.y : null,
      tAtTarget: crossing ? crossing.t : null,
    };
  });

  const valid = roots.filter((r) => !r.blocked);
  let status;
  if (roots.length === 0) status = 'none';
  else if (valid.length === 0) status = 'blocked';
  else if (valid.length === 1) status = 'single';
  else status = 'dual';

  return {
    status,
    roots,
    validAngles: valid.map((r) => r.angleDeg),
    hasWall: Boolean(p.wall && p.wall.x > 0 && p.wall.x < p.target.x),
    angleRangeDeg: [ANGLE_MIN_DEG, ANGLE_MAX_DEG],
  };
}

const core = Object.freeze({
  version: VERSION,
  dt: DT,
  solverGridDeg: SOLVER_GRID_DEG,
  simulate,
  solveCase,
});

if (typeof window !== 'undefined') {
  window.BallisticsCore = core;
}

export default core;
