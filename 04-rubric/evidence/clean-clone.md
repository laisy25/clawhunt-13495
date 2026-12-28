# Clean-clone verification record

- Date: 2026-12-28 (Asia/Shanghai)
- Repository: <https://github.com/laisy25/clawhunt-13495>
- **Tested commit**: `588e59383f70584e1b2d27306510081109b6edbc` (`main`)
- Test path: a fresh `git clone --branch main` of the public repository into an **empty directory outside the working tree**; no files from the original working tree were copied in.
- This record is added after the test. The commit that adds it differs from the tested commit **only by this file**; the final `main` commit hash is given in the external delivery note.
- Environment: Node 24.14.0; Python 3.14.0; Playwright 1.62.0 (Chromium headless); Windows 11. No package installation was performed.

## Commands and results (all from the clone root)

| Command / check | Exit | Result |
| --- | --- | --- |
| `git rev-parse HEAD` | 0 | `588e59383f70584e1b2d27306510081109b6edbc` |
| `node --test 03-reference/tests/physics.test.mjs` | 0 | 9 tests passed, 0 failed |
| `node 04-rubric/check_quant.mjs` | 0 | Q1–Q7, 7/7 passed |
| `node 04-rubric/check_package.mjs` | 0 | 43 required files, 12 cases, 20 rubric items, 3 blockers; pass |
| `python 04-rubric/oracle.py --self-test` | 0 | vacuum max error 1.0e-12 range; terminal 1.7e-13 m/s; convergence 3.8e-11 m range |
| `python 04-rubric/check_ui.py` | 0 | V1/V3/V5 + F1–F8, 11/11 passed |
| `file://` fallback (Chromium) | 0 | `#loadError` visible; text contains `python -m http.server 4173` and `http://127.0.0.1:4173/03-reference/`; no page errors |
| `02-inputs/SHA256SUMS.txt` verification | 0 | all input hashes matched |

The clean clone's `check_ui.py` started its own ephemeral server on `127.0.0.1`, logged no console/page errors and no external requests. The app loaded `02-inputs/cases.json` and `tokens.json` from the clone and passed all 12-case, drag, timeline, CSV, and API checks.

All seven `03-reference/evidence/ui-*.png` screenshots produced by the clean-clone run were **byte-identical** to the ones committed in the repository (including the deterministic C07 replay frame at t = 0.400 s).

## Notes on versions

- The committed evidence JSON files (`check-quant.json`, `check-ui.json`, `test-node.txt`) contain SHA-256 hashes of the code/data files that were tested; those hashes are unchanged at `588e593`. This record was created after that test and does not alter them.
- The **final** `main` commit hash and the tested commit hash are both given in the external delivery note. Use the full 40-character hash for reproducibility.
- This clean verification is an additional check; the 20-item rubric result for the reference remains 20/20 with no blocker.

## Attachments not included in the repository

- The local clone's raw command log is kept outside the repository as a work artifact; it is not part of the package.
