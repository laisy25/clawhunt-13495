#!/usr/bin/env node
// DragLine package-structure checker.  Zero npm dependencies.
//
//   node 04-rubric/check_package.mjs [--out 04-rubric/evidence/check-package.json]

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const arg = process.argv.indexOf('--out');
const outPath = arg >= 0 && process.argv[arg + 1] ? path.resolve(process.argv[arg + 1]) : null;

const required = [
  'README.md',
  'SOURCES.md',
  'LICENSE-CODE.txt',
  'LICENSE-CONTENT.md',
  'DEDUP.md',
  'package.json',
  '01-brief/TASK.md',
  '01-brief/round-1.md',
  '01-brief/round-2.md',
  '01-brief/round-3.md',
  '02-inputs/README.md',
  '02-inputs/physics-spec.md',
  '02-inputs/api-spec.md',
  '02-inputs/cases.json',
  '02-inputs/tokens.json',
  '02-inputs/reference-1920x1080.png',
  '02-inputs/tools/capture-reference.py',
  '02-inputs/SHA256SUMS.txt',
  '03-reference/README.md',
  '03-reference/index.html',
  '03-reference/styles.css',
  '03-reference/src/physics.js',
  '03-reference/src/render.js',
  '03-reference/src/app.js',
  '03-reference/tests/physics.test.mjs',
  '03-reference/evidence/test-node.txt',
  '04-rubric/README.md',
  '04-rubric/RUBRIC.md',
  '04-rubric/rubric.json',
  '04-rubric/golden.json',
  '04-rubric/oracle.py',
  '04-rubric/check_quant.mjs',
  '04-rubric/check_ui.py',
  '04-rubric/check_package.mjs',
  '04-rubric/requirements-ui.txt',
  '04-rubric/evidence/check-quant.json',
  '04-rubric/evidence/check-ui.json',
  '04-rubric/evidence/visual-review.md',
  '04-rubric/evidence/oracle-selfcheck.json',
  '05-licenses/README.md',
  '05-licenses/SOURCES.md',
  '05-licenses/LICENSE-CODE.txt',
  '05-licenses/LICENSE-CONTENT.md',
];

const failures = [];
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const hash = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

for (const file of required) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p) || fs.statSync(p).size === 0) failures.push(`missing or empty: ${file}`);
}

if (failures.length === 0) {
  const cases = readJson('02-inputs/cases.json').cases;
  const golden = readJson('04-rubric/golden.json');
  const rubric = readJson('04-rubric/rubric.json');
  const tokens = readJson('02-inputs/tokens.json');

  if (cases.length !== 12) failures.push(`expected 12 cases, got ${cases.length}`);
  if (new Set(cases.map((c) => c.id)).size !== cases.length) failures.push('case ids are not unique');
  const ids = ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10', 'C11', 'C12'];
  if (cases.map((c) => c.id).join(',') !== ids.join(',')) failures.push('case ids/order differ from C01..C12');
  for (const c of cases) {
    const ok =
      typeof c.v0 === 'number' && c.v0 > 0 &&
      typeof c.thetaDeg === 'number' && c.thetaDeg >= 0 && c.thetaDeg <= 85 &&
      typeof c.h0 === 'number' && c.h0 >= 0 &&
      [9.81, 1.62].includes(c.g) &&
      typeof c.k === 'number' && c.k >= 0 && c.k <= 0.05 &&
      typeof c.wind === 'number' &&
      c.target && Number.isFinite(c.target.x) && Number.isFinite(c.target.y) &&
      (c.wall === null || (c.wall && c.wall.x > 0 && c.wall.x < c.target.x));
    if (!ok) failures.push(`case schema: ${c.id}`);
  }

  if (Object.keys(golden.cases || {}).length !== 12) failures.push('golden must contain 12 cases');
  const statusCounts = {};
  for (const c of cases) {
    const s = golden.cases?.[c.id]?.status;
    statusCounts[s] = (statusCounts[s] || 0) + 1;
    if (!s) failures.push(`golden missing ${c.id}`);
  }
  const expectedStatus = { dual: 5, single: 3, blocked: 2, none: 2 };
  for (const [key, count] of Object.entries(expectedStatus)) {
    if (statusCounts[key] !== count) failures.push(`golden status count ${key}: ${statusCounts[key]} != ${count}`);
  }

  const dims = rubric.dimensions || {};
  if ((dims.visual || []).length !== 5) failures.push('rubric visual must have 5 items');
  if ((dims.functional || []).length !== 8) failures.push('rubric functional must have 8 items');
  if ((dims.quantitative || []).length !== 7) failures.push('rubric quantitative must have 7 items');
  if ((rubric.blockers || []).length !== 3) failures.push('rubric must have 3 blockers');
  const expectedRubricIds = ['V1', 'V2', 'V3', 'V4', 'V5', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'];
  const gotRubricIds = [...(dims.visual || []), ...(dims.functional || []), ...(dims.quantitative || [])].map((x) => x.id);
  if (gotRubricIds.join(',') !== expectedRubricIds.join(',')) failures.push('rubric ids/order differ');
  if (!rubric.passRule || !rubric.passRule.includes('All 20')) failures.push('rubric passRule must require all 20');
  if (rubric.sourceNote?.includes('not claimed') !== true) failures.push('rubric sourceNote must keep the source caveat');

  if (Object.keys(tokens.color || {}).length < 12) failures.push('tokens.color must include at least 12 semantic colours');
  for (const key of ['bg', 'panel', 'line', 'text', 'muted', 'faint', 'accent', 'low', 'high', 'blocked', 'target', 'wall']) {
    if (!tokens.color?.[key]) failures.push(`tokens.color missing ${key}`);
  }

  // The app must load the input files, not hardcode them.
  const appSource = fs.readFileSync(path.join(ROOT, '03-reference/src/app.js'), 'utf8');
  if (!appSource.includes('cases.json')) failures.push('app.js must load cases.json');
  if (!appSource.includes('tokens.json')) failures.push('app.js must load tokens.json');

  // No remote assets in the runnable reference files.
  for (const rel of ['03-reference/index.html', '03-reference/styles.css', '03-reference/src/physics.js', '03-reference/src/render.js', '03-reference/src/app.js']) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (/(?:src|href)=["']https?:\/\//i.test(text)) failures.push(`remote asset reference in ${rel}`);
    if (/fetch\(\s*["']https?:\/\//i.test(text)) failures.push(`remote fetch in ${rel}`);
    if (/@import\s+url\(\s*["']?https?:\/\//i.test(text)) failures.push(`remote @import in ${rel}`);
  }

  const pkg = readJson('package.json');
  if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) failures.push('package.json must not declare runtime dependencies');
  if (pkg.devDependencies && Object.keys(pkg.devDependencies).length > 0) failures.push('package.json must not declare dev dependencies');

  // Root and 05-licenses copies must agree.
  for (const pair of [['SOURCES.md', '05-licenses/SOURCES.md'], ['LICENSE-CODE.txt', '05-licenses/LICENSE-CODE.txt'], ['LICENSE-CONTENT.md', '05-licenses/LICENSE-CONTENT.md']]) {
    const a = hash(pair[0]);
    const b = hash(pair[1]);
    if (a !== b) failures.push(`license/source copy differs: ${pair[0]} vs ${pair[1]}`);
  }

  const sources = fs.readFileSync(path.join(ROOT, 'SOURCES.md'), 'utf8');
  for (const phrase of ['AI', '虚构', '未声称', 'MIT', 'CC BY 4.0']) {
    if (!sources.includes(phrase)) failures.push(`SOURCES.md missing disclosure phrase: ${phrase}`);
  }
  if (!fs.readFileSync(path.join(ROOT, '03-reference/README.md'), 'utf8').includes('python -m http.server')) {
    failures.push('reference README must include the static server run instruction');
  }
  if (!fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8').includes('04-rubric/RUBRIC.md')) {
    failures.push('root README must point to 04-rubric/RUBRIC.md');
  }

  const referenceImage = path.join(ROOT, '02-inputs/reference-1920x1080.png');
  const png = fs.readFileSync(referenceImage);
  if (!(png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47)) failures.push('reference image is not a PNG');
  if (png.length < 50000) failures.push('reference image looks too small');

  const packageHash = hash('02-inputs/cases.json') + hash('03-reference/src/physics.js') + hash('03-reference/src/app.js') + hash('03-reference/src/render.js') + hash('03-reference/index.html') + hash('03-reference/styles.css') + hash('04-rubric/golden.json');
  const report = {
    tool: '04-rubric/check_package.mjs',
    generatedAt: new Date().toISOString(),
    node: process.version,
    requiredFiles: required.length,
    counts: {
      cases: cases.length,
      golden: Object.keys(golden.cases || {}).length,
      rubric: { visual: (dims.visual || []).length, functional: (dims.functional || []).length, quantitative: (dims.quantitative || []).length, blockers: (rubric.blockers || []).length },
      statuses: statusCounts,
    },
    packageFingerprint: crypto.createHash('sha256').update(packageHash).digest('hex'),
    checks: failures.length === 0 ? ['all package-structure checks passed'] : failures,
    summary: { ok: failures.length === 0, failures: failures.length },
  };
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }
  console.log(failures.length === 0 ? `PASS  package structure (${required.length} required files, 12 cases, 20 rubric items, 3 blockers)` : `FAIL  ${failures.length} package issue(s)`);
  for (const f of failures) console.log(`  - ${f}`);
  if (outPath) console.log(`report: ${outPath}`);
  process.exit(failures.length === 0 ? 0 : 1);
} else {
  for (const f of failures) console.log(`  - ${f}`);
  console.log(`FAIL  ${failures.length} missing-file issue(s)`);
  process.exit(1);
}
