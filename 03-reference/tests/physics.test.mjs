// Reference unit tests.  Zero npm dependencies: run with
//   node --test 03-reference/tests/physics.test.mjs
// from the repository root (or from 03-reference with a path to this file).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DT, VERSION, simulate, solveCase } from '../src/physics.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const cases = readJson('02-inputs/cases.json').cases;
const golden = readJson('04-rubric/golden.json');
const DEG = Math.PI / 180;

function analytic(c) {
  const angle = c.thetaDeg * DEG;
  const vx = c.v0 * Math.cos(angle);
  const vy = c.v0 * Math.sin(angle);
  const t = (vy + Math.sqrt(vy * vy + 2 * c.g * c.h0)) / c.g;
  const impactVy = vy - c.g * t;
  return {
    flightTime: t,
    range: vx * t,
    apexY: c.h0 + (vy > 0 ? (vy * vy) / (2 * c.g) : 0),
    impactSpeed: Math.hypot(vx, impactVy),
    impactAngleDeg: (Math.atan2(impactVy, vx) * 180) / Math.PI,
  };
}

test('API: version, fixed step and result shape', () => {
  assert.equal(VERSION, '1.0.0');
  assert.ok(Math.abs(DT - 1 / 240) < 1e-15);
  const shot = simulate({ ...cases[0], thetaDeg: 35 });
  assert.ok(Array.isArray(shot.samples));
  assert.ok(shot.samples.length > 10);
  assert.equal(shot.samples[0].t, 0);
  assert.ok(Number.isFinite(shot.flightTime));
  assert.ok(Number.isFinite(shot.range));
  assert.ok(Number.isFinite(shot.apex.y));
  assert.ok(Number.isFinite(shot.impact.speed));
  const solution = solveCase(cases[0]);
  assert.equal(solution.status, 'dual');
  assert.equal(solution.roots.length, 2);
  assert.ok(solution.roots.every((root) => Number.isFinite(root.angleDeg)));
});

test('vacuum limit matches the closed-form analytic solution', () => {
  for (const row of golden.vacuumChecks) {
    const sim = simulate({ ...row });
    const an = analytic(row);
    assert.ok(Math.abs(sim.range - an.range) < 1e-6, `range at ${row.thetaDeg}`);
    assert.ok(Math.abs(sim.flightTime - an.flightTime) < 1e-6, `time at ${row.thetaDeg}`);
    assert.ok(Math.abs(sim.apex.y - an.apexY) < 1e-6, `apex at ${row.thetaDeg}`);
    assert.ok(Math.abs(sim.impact.speed - an.impactSpeed) < 1e-6, `speed at ${row.thetaDeg}`);
    assert.ok(Math.abs(sim.impact.angleDeg - an.impactAngleDeg) < 1e-4, `angle at ${row.thetaDeg}`);
  }
});

test('golden classification, roots and walls across all 12 cases', () => {
  for (const c of cases) {
    const sol = solveCase(c);
    const expected = golden.cases[c.id];
    assert.equal(sol.status, expected.status, `${c.id} status`);
    assert.equal(sol.roots.length, expected.roots.length, `${c.id} root count`);
    for (let i = 0; i < expected.roots.length; i++) {
      assert.ok(
        Math.abs(sol.roots[i].angleDeg - expected.roots[i].angleDeg) <= 0.01,
        `${c.id} root ${i} angle`,
      );
      assert.equal(sol.roots[i].blocked, expected.roots[i].blocked, `${c.id} root ${i} blocked`);
      if (expected.roots[i].clearanceM !== null) {
        assert.ok(
          Math.abs(sol.roots[i].clearanceM - expected.roots[i].clearanceM) <= 0.005,
          `${c.id} root ${i} clearance`,
        );
      } else {
        assert.equal(sol.roots[i].clearanceM, null, `${c.id} root ${i} no wall`);
      }
    }
  }
});

test('every reported root passes through the target (zero miss)', () => {
  for (const c of cases) {
    for (const root of solveCase(c).roots) {
      assert.ok(Math.abs(root.missM) < 1e-6, `${c.id} ${root.angleDeg} miss ${root.missM}`);
      assert.ok(root.tAtTarget > 0, `${c.id} root crossing time`);
    }
  }
});

test('drag/wind cases match the independent golden at theta = 35 degrees', () => {
  for (const c of cases.filter((item) => item.k > 0)) {
    const sim = simulate({ ...c, thetaDeg: 35 });
    const expected = golden.cases[c.id].theta35;
    assert.ok(Math.abs(sim.range - expected.range) < 1e-3, `${c.id} range`);
    assert.ok(Math.abs(sim.flightTime - expected.flightTime) < 1e-3, `${c.id} flight time`);
    assert.ok(Math.abs(sim.apex.y - expected.apexY) < 1e-3, `${c.id} apex`);
    assert.ok(Math.abs(sim.impact.speed - expected.impactSpeed) < 1e-3, `${c.id} impact speed`);
  }
});

test('terminal velocity for a long vertical drop is sqrt(g/k)', () => {
  const params = { v0: 10, thetaDeg: 0, h0: 1000, g: 9.81, k: 0.04, wind: 0 };
  const sim = simulate(params);
  const vt = Math.sqrt(params.g / params.k);
  assert.ok(Math.abs(sim.impact.speed - vt) < 1e-3, `${sim.impact.speed} vs ${vt}`);
});

test('integration is deterministic and has no hidden state', () => {
  const c = cases[6]; // C07, wind + wall
  const first = JSON.stringify({ solve: solveCase(c), shot: simulate({ ...c, thetaDeg: 35 }) });
  solveCase(cases[0]);
  simulate({ ...cases[0], thetaDeg: 20 });
  const second = JSON.stringify({ solve: solveCase(c), shot: simulate({ ...c, thetaDeg: 35 }) });
  assert.equal(first, second);
});

test('samples are chronological and end at the impact event', () => {
  for (const c of cases) {
    const shot = simulate({ ...c, thetaDeg: 35 });
    for (let i = 1; i < shot.samples.length; i++) {
      assert.ok(shot.samples[i].t > shot.samples[i - 1].t, `${c.id} sample order`);
    }
    const last = shot.samples[shot.samples.length - 1];
    assert.equal(last.t, shot.impact.t);
    assert.ok(Math.abs(last.y) < 1e-9, `${c.id} landing y`);
  }
});

test('invalid API input is rejected instead of silently producing a bad shot', () => {
  assert.throws(() => simulate({ ...cases[0], thetaDeg: 90 }), RangeError);
  assert.throws(() => simulate({ ...cases[0], v0: -1 }), RangeError);
  assert.throws(() => solveCase({ ...cases[0], target: { x: 0, y: 2 } }), RangeError);
});
