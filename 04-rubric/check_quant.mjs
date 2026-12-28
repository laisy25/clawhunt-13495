#!/usr/bin/env node
// DragLine quantitative rubric checker (Q1–Q7).  Zero npm dependencies.
//
// Imports the reference physics core directly, loads the synthetic cases and
// the golden values produced by the independent Python oracle, and checks the
// quantitative rubric conditions in 04-rubric/RUBRIC.md.
//
//   node 04-rubric/check_quant.mjs [--out 04-rubric/evidence/check-quant.json]

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION, simulate, solveCase } from '../03-reference/src/physics.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const arg = process.argv.indexOf('--out');
const outPath = arg >= 0 && process.argv[arg + 1] ? path.resolve(process.argv[arg + 1]) : null;

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const cases = readJson('02-inputs/cases.json').cases;
const golden = readJson('04-rubric/golden.json');
const DEG = Math.PI / 180;

const thresholds = {
  Q1: { range: 1e-6, flightTime: 1e-6, apexY: 1e-6, impactSpeed: 1e-6, impactAngleDeg: 1e-4 },
  Q2: { exact: true },
  Q3: { angleDeg: 0.01 },
  Q4: { clearanceM: 0.005, blockedExact: true },
  Q5: { range: 1e-3, flightTime: 1e-3, apexY: 1e-3, impactSpeed: 1e-3 },
  Q6: { impactSpeed: 1e-3 },
  Q7: { exactJson: true },
};

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function stateAtTime(shot, t) {
  if (!shot.samples.length) return null;
  let lo = 0;
  let hi = shot.samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (shot.samples[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = shot.samples[lo];
  const b = shot.samples[hi];
  if (t <= a.t) return a;
  if (t >= b.t) return b;
  const f = (t - a.t) / (b.t - a.t);
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    vx: a.vx + (b.vx - a.vx) * f,
    vy: a.vy + (b.vy - a.vy) * f,
  };
}

function analyticVacuum(c) {
  const angle = c.thetaDeg * DEG;
  const vx = c.v0 * Math.cos(angle);
  const vy = c.v0 * Math.sin(angle);
  const t = (vy + Math.sqrt(vy * vy + 2 * c.g * c.h0)) / c.g;
  const apexT = vy > 0 ? vy / c.g : 0;
  const impactVy = vy - c.g * t;
  return {
    flightTime: t,
    range: vx * t,
    apexY: c.h0 + (vy > 0 ? (vy * vy) / (2 * c.g) : 0),
    impactSpeed: Math.hypot(vx, impactVy),
    impactAngleDeg: (Math.atan2(impactVy, vx) * 180) / Math.PI,
  };
}

function checkQ1() {
  const worst = { range: 0, flightTime: 0, apexY: 0, impactSpeed: 0, impactAngleDeg: 0 };
  const rows = [];
  for (const row of golden.vacuumChecks) {
    const params = { ...row };
    const sim = simulate(params);
    const an = analyticVacuum(params);
    const diff = {
      range: Math.abs(sim.range - an.range),
      flightTime: Math.abs(sim.flightTime - an.flightTime),
      apexY: Math.abs(sim.apex.y - an.apexY),
      impactSpeed: Math.abs(sim.impact.speed - an.impactSpeed),
      impactAngleDeg: Math.abs(sim.impact.angleDeg - an.impactAngleDeg),
    };
    for (const key of Object.keys(worst)) worst[key] = Math.max(worst[key], diff[key]);
    rows.push({ thetaDeg: row.thetaDeg, diff });
  }
  const pass = Object.entries(thresholds.Q1).every(([key, limit]) => worst[key] <= limit);
  return {
    id: 'Q1',
    title: '真空解析解对照',
    pass,
    detail: { worst, rows },
  };
}

function checkQ2() {
  const rows = [];
  let pass = true;
  for (const c of cases) {
    const status = solveCase(c).status;
    const expected = golden.cases[c.id].status;
    const ok = status === expected;
    if (!ok) pass = false;
    rows.push({ id: c.id, status, expected, pass: ok });
  }
  return { id: 'Q2', title: '12 工况状态分类', pass, detail: { rows } };
}

function checkQ3() {
  const rows = [];
  let pass = true;
  let worst = 0;
  for (const c of cases) {
    const roots = solveCase(c).roots.map((r) => r.angleDeg);
    const expected = golden.cases[c.id].roots.map((r) => r.angleDeg);
    const countOk = roots.length === expected.length;
    let maxDiff = 0;
    if (countOk) {
      for (let i = 0; i < expected.length; i++) maxDiff = Math.max(maxDiff, Math.abs(roots[i] - expected[i]));
    }
    const ok = countOk && maxDiff <= thresholds.Q3.angleDeg;
    if (!ok) pass = false;
    worst = Math.max(worst, maxDiff);
    rows.push({ id: c.id, roots, expected, maxDiff, pass: ok });
  }
  return { id: 'Q3', title: '命中根角', pass, detail: { worstAngleDiffDeg: worst, rows } };
}

function checkQ4() {
  const rows = [];
  let pass = true;
  let worst = 0;
  for (const c of cases) {
    const refRoots = solveCase(c).roots;
    const expRoots = golden.cases[c.id].roots;
    let ok = refRoots.length === expRoots.length;
    const clearanceDiffs = [];
    for (let i = 0; i < Math.min(refRoots.length, expRoots.length); i++) {
      const a = refRoots[i];
      const b = expRoots[i];
      if (a.blocked !== b.blocked) ok = false;
      if (a.clearanceM === null || b.clearanceM === null) {
        if ((a.clearanceM === null) !== (b.clearanceM === null)) ok = false;
      } else {
        const d = Math.abs(a.clearanceM - b.clearanceM);
        clearanceDiffs.push(d);
        worst = Math.max(worst, d);
        if (d > thresholds.Q4.clearanceM) ok = false;
      }
    }
    if (!ok) pass = false;
    rows.push({
      id: c.id,
      ref: refRoots.map((r) => ({ blocked: r.blocked, clearanceM: r.clearanceM })),
      expected: expRoots.map((r) => ({ blocked: r.blocked, clearanceM: r.clearanceM })),
      clearanceDiffs,
      pass: ok,
    });
  }
  return { id: 'Q4', title: '挡墙间隙与 blocked 标志', pass, detail: { worstClearanceDiffM: worst, rows } };
}

function checkQ5() {
  const rows = [];
  let pass = true;
  let worst = { range: 0, flightTime: 0, apexY: 0, impactSpeed: 0 };
  for (const c of cases.filter((item) => item.k > 0)) {
    const sim = simulate({ ...c, thetaDeg: 35 });
    const expected = golden.cases[c.id].theta35;
    const diff = {
      range: Math.abs(sim.range - expected.range),
      flightTime: Math.abs(sim.flightTime - expected.flightTime),
      apexY: Math.abs(sim.apex.y - expected.apexY),
      impactSpeed: Math.abs(sim.impact.speed - expected.impactSpeed),
    };
    const ok = Object.entries(thresholds.Q5).every(([key, limit]) => diff[key] <= limit);
    if (!ok) pass = false;
    for (const key of Object.keys(worst)) worst[key] = Math.max(worst[key], diff[key]);
    rows.push({ id: c.id, diff, pass: ok });
  }
  return { id: 'Q5', title: '拖曳/风工况全程指标', pass, detail: { worst, rows } };
}

function checkQ6() {
  const params = { v0: 10, thetaDeg: 0, h0: 1000, g: 9.81, k: 0.04, wind: 0 };
  const sim = simulate(params);
  const vt = Math.sqrt(params.g / params.k);
  const diff = Math.abs(sim.impact.speed - vt);
  return {
    id: 'Q6',
    title: '终端速度 sqrt(g/k)',
    pass: diff <= thresholds.Q6.impactSpeed,
    detail: { params, impactSpeed: sim.impact.speed, terminalSpeed: vt, absDiff: diff, flightTime: sim.flightTime },
  };
}

function checkQ7() {
  const rows = [];
  let pass = true;
  for (const c of cases) {
    const a = JSON.stringify({ solve: solveCase(c), shot: simulate({ ...c, thetaDeg: 35 }), sample: stateAtTime(simulate({ ...c, thetaDeg: 35 }), 0.7) });
    // Interleave another case to expose any hidden module state.
    solveCase(cases[(cases.indexOf(c) + 1) % cases.length]);
    simulate({ ...cases[(cases.indexOf(c) + 1) % cases.length], thetaDeg: 20 });
    const b = JSON.stringify({ solve: solveCase(c), shot: simulate({ ...c, thetaDeg: 35 }), sample: stateAtTime(simulate({ ...c, thetaDeg: 35 }), 0.7) });
    const ok = a === b;
    if (!ok) pass = false;
    rows.push({ id: c.id, pass: ok });
  }
  return { id: 'Q7', title: '重复调用确定性', pass, detail: { rows } };
}

const checks = [checkQ1(), checkQ2(), checkQ3(), checkQ4(), checkQ5(), checkQ6(), checkQ7()];
const report = {
  tool: '04-rubric/check_quant.mjs',
  version: VERSION,
  generatedAt: new Date().toISOString(),
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  },
  testedFiles: {
    '03-reference/src/physics.js': sha256(path.join(ROOT, '03-reference/src/physics.js')),
    '02-inputs/cases.json': sha256(path.join(ROOT, '02-inputs/cases.json')),
    '04-rubric/golden.json': sha256(path.join(ROOT, '04-rubric/golden.json')),
  },
  thresholds,
  checks,
  summary: {
    passed: checks.filter((c) => c.pass).length,
    total: checks.length,
    ok: checks.every((c) => c.pass),
  },
};

const text = `${JSON.stringify(report, null, 2)}\n`;
if (outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, text, 'utf8');
}
for (const check of checks) {
  console.log(`${check.pass ? 'PASS' : 'FAIL'}  ${check.id}  ${check.title}`);
}
console.log(`\n${report.summary.passed}/${report.summary.total} quantitative checks passed`);
if (outPath) console.log(`report: ${outPath}`);
process.exit(report.summary.ok ? 0 : 1);
