# `file://` fallback check

- Date: 2026-12-28 (Asia/Shanghai)
- Browser: Chromium headless via Playwright 1.62.0 (Python 3.14)
- Target: `file://<repo>/03-reference/index.html` (opened directly, no local server)

## What happens

A `<script type="module">` is blocked by the browser's file:// CORS rules, so
`src/app.js` never executes and its `showFatal()` function cannot run. The
reference now includes a classic **inline** script in `index.html` that runs
before the module and detects `window.location.protocol === 'file:'`.

Observed in the browser test:

- `#loadError` is visible (`is_visible() == true`);
- its text contains `python -m http.server 4173`,
  `http://127.0.0.1:4173/03-reference/`, and the explanation that file://
  blocks ES modules/data;
- no page errors were raised by the inline fallback itself;
- this is a usability hint only; the actual app still requires the documented
  static-server path.

## HTTP path

The file:// branch does nothing on `http:`/`https:`. The normal path is still
covered by `04-rubric/check_ui.py` (F1 and all other checks); the fallback is
outside the 20-item rubric and does not change any HTTP behaviour.

This record addresses the previous false claim that the normal `app.js`
error handler would appear on file://. The normal handler remains the one
shown when the site is served from the wrong document root.
