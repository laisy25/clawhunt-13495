#!/usr/bin/env python3
"""DragLine browser-side rubric checker (Playwright).

Checks the offline reference implementation in a real Chromium page:

  * F1  offline / no console errors / local-only requests / API present
  * F2  parameter controls, ranges, keyboard operation and label coverage
  * F3  all 12 cases load from 02-inputs/cases.json and match golden
  * F4  solve/status/root list, root click, none/blocked states
  * F5  numeric + pointer editing of target/wall, wall toggle, clamping
  * F6  play/pause, scrub, +/- 1/240 s steps, telemetry consistency
  * F7  trajectory CSV and roots CSV downloads match the API
  * F8  window.BallisticsCore contract, browser parity and determinism
  * V1  layout regions and canvas size at 1920x1080 / 1280x720
  * V3  token variables, status colour/text, contrast and no remote assets
  * V5  no overflow at 1920x1080 / 1280x720 / 1024x768

V2 (canvas scene elements) and V4 (visual hierarchy/motion) are reviewed
against the saved screenshots in 04-rubric/evidence/visual-review.md.

Run:  python 04-rubric/check_ui.py \
          --out 04-rubric/evidence/check-ui.json \
          --screenshots 03-reference/evidence

Requires Python 3.10+ and Playwright with Chromium.  The script starts its own
ephemeral static server on 127.0.0.1 and does not use the network.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import re
import sys
import threading
import time
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from importlib import metadata
from pathlib import Path

try:
    from playwright.sync_api import sync_playwright
except Exception as exc:  # pragma: no cover - optional dependency
    print("Playwright is required for check_ui.py. Install with:")
    print("  python -m pip install playwright && python -m playwright install chromium")
    print(f"import error: {exc}")
    raise SystemExit(2)

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "03-reference" / "evidence"
EVIDENCE = ROOT / "04-rubric" / "evidence"
DT = 1.0 / 240.0


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):  # noqa: D401 - silence request log
        pass


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def parse_numbers(text: str) -> list[float]:
    return [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", text.replace("−", "-"))]


def luminance(hex_color: str) -> float:
    value = hex_color.lstrip("#")
    r, g, b = (int(value[i : i + 2], 16) / 255.0 for i in (0, 2, 4))

    def linear(channel: float) -> float:
        return channel / 12.92 if channel <= 0.03928 else ((channel + 0.055) / 1.055) ** 2.4

    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)


def contrast(a: str, b: str) -> float:
    l1, l2 = luminance(a), luminance(b)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(EVIDENCE / "check-ui.json"))
    ap.add_argument("--screenshots", default=str(SHOTS))
    args = ap.parse_args()
    out_path = Path(args.out)
    shots_dir = Path(args.screenshots)
    shots_dir.mkdir(parents=True, exist_ok=True)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    cases = json.loads((ROOT / "02-inputs" / "cases.json").read_text(encoding="utf-8"))["cases"]
    tokens = json.loads((ROOT / "02-inputs" / "tokens.json").read_text(encoding="utf-8"))
    golden = json.loads((ROOT / "04-rubric" / "golden.json").read_text(encoding="utf-8"))

    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    checks: list[dict] = []

    def add(check_id: str, title: str, passed: bool, detail=None) -> None:
        checks.append({"id": check_id, "title": title, "pass": bool(passed), "detail": detail or {}})

    def js_state(page):
        return page.evaluate("window.DragLineDebug.getState()")

    def layout(page):
        return page.evaluate(
            """() => {
              const pick = (selector) => {
                const el = document.querySelector(selector);
                if (!el) return null;
                const r = el.getBoundingClientRect();
                return {x: r.x, y: r.y, w: r.width, h: r.height, scrollH: el.scrollHeight, clientH: el.clientHeight};
              };
              return {
                sw: document.documentElement.scrollWidth,
                cw: document.documentElement.clientWidth,
                sh: document.documentElement.scrollHeight,
                ch: document.documentElement.clientHeight,
                topbar: pick('.topbar'),
                left: pick('.panel-left'),
                center: pick('.panel-center'),
                right: pick('.panel-right'),
                timeline: pick('.timeline'),
                canvas: pick('#scene'),
              };
            }"""
        )

    def wait_ready(page):
        page.wait_for_function("() => window.DragLineDebug && window.DragLineDebug.ready === true")

    def select_case(page, case_id: str):
        page.locator('[data-testid="case-select"]').select_option(case_id)
        page.wait_for_function("(id) => window.DragLineDebug.getState().caseId === id", arg=case_id)
        page.wait_for_timeout(120)

    def set_slider(page, testid: str, value: str):
        page.locator(f'[data-testid="{testid}"]').evaluate(
            "(el, value) => { el.value = value; el.dispatchEvent(new Event('input', {bubbles: true})); }",
            value,
        )

    def parse_telemetry(page):
        return {
            "t": parse_numbers(page.locator('[data-testid="telemetry-t"]').inner_text())[0],
            "x": parse_numbers(page.locator('[data-testid="telemetry-x"]').inner_text())[0],
            "y": parse_numbers(page.locator('[data-testid="telemetry-y"]').inner_text())[0],
            "vx": parse_numbers(page.locator('[data-testid="telemetry-vx"]').inner_text())[0],
            "vy": parse_numbers(page.locator('[data-testid="telemetry-vy"]').inner_text())[0],
        }

    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--no-sandbox"])
        context = browser.new_context(
            viewport={"width": 1920, "height": 1080},
            device_scale_factor=1,
            accept_downloads=True,
        )
        page = context.new_page()
        page.set_default_timeout(20000)

        console_errors: list[str] = []
        page_errors: list[str] = []
        request_failed: list[str] = []
        requests: list[str] = []
        bad_responses: list[dict] = []
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda exc: page_errors.append(str(exc)))
        page.on("request", lambda req: requests.append(req.url))
        page.on("requestfailed", lambda req: request_failed.append(req.url))
        page.on("response", lambda res: bad_responses.append({"status": res.status, "url": res.url}) if res.status >= 400 else None)

        try:
            page.goto(f"{base}/03-reference/?case=C07&t=0.9", wait_until="networkidle")
            wait_ready(page)
            page.wait_for_timeout(300)

            # ---------- V1 layout at 1920 and 1280 ----------
            lay1920 = layout(page)
            page.screenshot(path=str(shots_dir / "ui-1920x1080-C07.png"))
            page.set_viewport_size({"width": 1280, "height": 720})
            page.wait_for_timeout(300)
            lay1280 = layout(page)
            page.screenshot(path=str(shots_dir / "ui-1280x720-C07.png"))
            page.set_viewport_size({"width": 1024, "height": 768})
            page.wait_for_timeout(300)
            lay1024 = layout(page)
            page.screenshot(path=str(shots_dir / "ui-1024x768-C07.png"))
            page.set_viewport_size({"width": 1920, "height": 1080})
            page.wait_for_timeout(300)

            def region_ok(lay, name):
                r = lay[name]
                return bool(r and r["w"] > 0 and r["h"] > 0 and r["x"] >= -0.5 and r["y"] >= -0.5 and r["x"] + r["w"] <= lay["cw"] + 0.5 and r["y"] + r["h"] <= lay["ch"] + 0.5)

            v1_ok = (
                lay1920["sw"] <= lay1920["cw"]
                and lay1920["sh"] <= lay1920["ch"]
                and all(region_ok(lay1920, n) for n in ("topbar", "left", "center", "right", "timeline", "canvas"))
                and lay1920["canvas"]["w"] >= 1100
                and lay1920["canvas"]["h"] >= 700
                and lay1920["topbar"]["h"] <= 80
                and lay1920["timeline"]["y"] >= lay1920["center"]["y"] + lay1920["center"]["h"] - 2
                and lay1280["sw"] <= lay1280["cw"]
                and lay1280["sh"] <= lay1280["ch"]
                and all(region_ok(lay1280, n) for n in ("topbar", "left", "center", "right", "timeline", "canvas"))
                and lay1280["canvas"]["w"] >= 600
                and lay1280["canvas"]["h"] >= 300
                and lay1280["left"]["scrollH"] <= lay1280["left"]["clientH"] + 1
                and lay1280["right"]["scrollH"] <= lay1280["right"]["clientH"] + 1
            )
            add("V1", "版式骨架与参考图一致（1920×1080 / 1280×720）", v1_ok, {"1920": lay1920, "1280": lay1280})

            # ---------- V5 no overflow at three viewports ----------
            v5_ok = all(
                lay["sw"] <= lay["cw"] and lay["sh"] <= lay["ch"]
                for lay in (lay1920, lay1280, lay1024)
            ) and lay1024["sw"] <= lay1024["cw"]
            add("V5", "无横向/纵向溢出（1920×1080 / 1280×720 / 1024×768）", v5_ok, {"1920": lay1920, "1280": lay1280, "1024": lay1024})

            # ---------- V3 tokens, status colour, contrast and local assets ----------
            token_info = page.evaluate(
                r"""() => {
                  const cs = getComputedStyle(document.documentElement);
                  const keys = ['bg','panel','line','text','muted','faint','accent','low','high','blocked','target','wall'];
                  const vars = {};
                  for (const key of keys) vars[key] = cs.getPropertyValue('--' + key).trim();
                  const status = document.querySelector('[data-testid="status"]');
                  return {
                    vars,
                    statusColor: getComputedStyle(status).color,
                    statusText: status.textContent.trim(),
                    statusAttr: status.dataset.status,
                    statusLive: status.getAttribute('aria-live'),
                    bodyBg: getComputedStyle(document.body).backgroundColor,
                    external: Array.from(document.querySelectorAll('link[href],script[src],img[src]'))
                      .map((el) => el.getAttribute('href') || el.getAttribute('src') || '')
                      .filter((u) => /^https?:\/\//i.test(u)),
                    remoteStyle: Array.from(document.styleSheets).flatMap((sheet) => {
                      try { return Array.from(sheet.cssRules).map((rule) => rule.cssText); } catch (e) { return []; }
                    }).filter((text) => /@import\s+url\(\s*['"]?https?:/i.test(text)),
                  };
                }"""
            )
            token_ok = all(token_info["vars"][key].lower() == tokens["color"][key].lower() for key in token_info["vars"])
            contrast_pairs = {
                "text": contrast(tokens["color"]["text"], tokens["color"]["panel"]),
                "muted": contrast(tokens["color"]["muted"], tokens["color"]["panel"]),
                "faint": contrast(tokens["color"]["faint"], tokens["color"]["panel"]),
                "accent": contrast(tokens["color"]["accent"], tokens["color"]["panel"]),
                "low": contrast(tokens["color"]["low"], tokens["color"]["panel"]),
                "high": contrast(tokens["color"]["high"], tokens["color"]["panel"]),
                "blocked": contrast(tokens["color"]["blocked"], tokens["color"]["panel"]),
                "target": contrast(tokens["color"]["target"], tokens["color"]["panel"]),
                "wall": contrast(tokens["color"]["wall"], tokens["color"]["panel"]),
            }
            expected_status_color = "rgb(76, 201, 240)"
            v3_ok = (
                token_ok
                and min(contrast_pairs.values()) >= 4.5
                and token_info["statusAttr"] == "single"
                and token_info["statusText"] == "单解"
                and token_info["statusColor"] == expected_status_color
                and token_info["statusLive"] == "polite"
                and not token_info["external"]
                and not token_info["remoteStyle"]
            )
            add(
                "V3",
                "设计 token、状态编码与对比度",
                v3_ok,
                {"tokenMatch": token_ok, "contrast": contrast_pairs, "status": token_info},
            )

            # ---------- F2 parameter controls ----------
            attrs = page.evaluate(
                """() => {
                  const get = (id) => document.querySelector(`[data-testid="${id}"]`);
                  const attr = (id, name) => get(id).getAttribute(name);
                  const select = (id) => get(id);
                  const interactive = Array.from(document.querySelectorAll('input, select, button')).map((el) => ({
                    tag: el.tagName.toLowerCase(),
                    type: el.getAttribute('type') || '',
                    testid: el.getAttribute('data-testid') || '',
                    text: (el.textContent || '').trim().slice(0, 40),
                    labels: el.labels ? el.labels.length : 0,
                    aria: el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || '',
                  }));
                  return {
                    v0: [attr('input-v0','min'), attr('input-v0','max'), attr('input-v0','step')],
                    theta: [attr('input-theta','min'), attr('input-theta','max'), attr('input-theta','step')],
                    k: [attr('input-k','min'), attr('input-k','max'), attr('input-k','step')],
                    wind: [attr('input-wind','min'), attr('input-wind','max'), attr('input-wind','step')],
                    h0: [attr('input-h0','min'), attr('input-h0','max'), attr('input-h0','step')],
                    gOptions: Array.from(select('input-g').options).map((o) => o.value),
                    interactive,
                  };
                }"""
            )
            label_ok = all(
                item["tag"] == "button" or item["labels"] > 0 or bool(item["aria"])
                for item in attrs["interactive"]
            )
            range_ok = (
                attrs["v0"] == ["10", "40", "0.5"]
                and attrs["theta"] == ["0", "85", "0.05"]
                and attrs["k"] == ["0", "0.05", "0.001"]
                and attrs["wind"] == ["-10", "10", "0.5"]
                and attrs["h0"] == ["0", "5", "0.1"]
                and attrs["gOptions"] == ["9.81", "1.62"]
            )
            before_v0 = js_state(page)["params"]["v0"]
            page.locator('[data-testid="input-v0"]').focus()
            page.keyboard.press("ArrowRight")
            page.keyboard.press("ArrowRight")
            after_v0 = js_state(page)["params"]["v0"]
            before_theta = js_state(page)["params"]["thetaDeg"]
            page.locator('[data-testid="input-theta"]').focus()
            page.keyboard.press("ArrowRight")
            page.keyboard.press("ArrowRight")
            after_theta = js_state(page)["params"]["thetaDeg"]
            before_range = js_state(page)["shot"]["range"]
            set_slider(page, "input-k", "0.03")
            page.wait_for_timeout(150)
            st_k = js_state(page)
            before_wind = st_k["params"]["wind"]
            set_slider(page, "input-wind", "-3")
            page.wait_for_timeout(150)
            st_wind = js_state(page)
            set_slider(page, "input-h0", "3")
            page.wait_for_timeout(150)
            st_h0 = js_state(page)
            page.locator('[data-testid="input-g"]').select_option("1.62")
            page.wait_for_timeout(150)
            st_g = js_state(page)
            page.locator('[data-testid="input-g"]').select_option("9.81")
            page.wait_for_timeout(150)
            v0_output = page.locator('[data-testid="out-v0"]').inner_text()
            f2_ok = (
                range_ok
                and label_ok
                and abs(after_v0 - before_v0 - 1.0) < 1e-9
                and abs(after_theta - before_theta - 0.1) < 1e-9
                and abs(st_k["shot"]["range"] - before_range) > 1e-4
                and abs(st_wind["params"]["wind"] - (-3)) < 1e-9
                and abs(st_h0["params"]["h0"] - 3) < 1e-9
                and abs(st_g["params"]["g"] - 1.62) < 1e-9
                and abs(parse_numbers(v0_output)[0] - after_v0) < 0.06
            )
            add(
                "F2",
                "参数控制、范围/步长与键盘可操作",
                f2_ok,
                {
                    "rangeAttributesOk": range_ok,
                    "accessibleNamesOk": label_ok,
                    "v0Keyboard": [before_v0, after_v0],
                    "thetaKeyboard": [before_theta, after_theta],
                    "rangeBeforeAfter": [before_range, st_k["shot"]["range"]],
                    "wind": [before_wind, st_wind["params"]["wind"]],
                    "h0": st_h0["params"]["h0"],
                    "g": st_g["params"]["g"],
                    "unlabeled": [item for item in attrs["interactive"] if item["tag"] != "button" and not (item["labels"] > 0 or item["aria"])],
                },
            )
            select_case(page, "C07")

            # ---------- F3 all 12 cases, data-driven ----------
            option_values = page.locator('[data-testid="case-select"] option').evaluate_all("(els) => els.map((el) => el.value)")
            f3_rows = []
            f3_ok = option_values == [c["id"] for c in cases] and any(u.endswith("/02-inputs/cases.json") for u in requests)
            for c in cases:
                select_case(page, c["id"])
                st = js_state(page)
                exp = golden["cases"][c["id"]]
                p = st["params"]
                ok = (
                    st["caseId"] == c["id"]
                    and abs(p["v0"] - c["v0"]) < 1e-9
                    and abs(p["thetaDeg"] - c["thetaDeg"]) < 1e-9
                    and abs(p["h0"] - c["h0"]) < 1e-9
                    and abs(p["g"] - c["g"]) < 1e-9
                    and abs(p["k"] - c["k"]) < 1e-9
                    and abs(p["wind"] - c["wind"]) < 1e-9
                    and abs(p["target"]["x"] - c["target"]["x"]) < 1e-9
                    and abs(p["target"]["y"] - c["target"]["y"]) < 1e-9
                    and ((p["wall"] is None and c["wall"] is None) or (p["wall"] and c["wall"] and abs(p["wall"]["x"] - c["wall"]["x"]) < 1e-9 and abs(p["wall"]["h"] - c["wall"]["h"]) < 1e-9))
                    and st["status"] == exp["status"]
                    and len(st["roots"]) == len(exp["roots"])
                    and all(abs(st["roots"][i]["angleDeg"] - exp["roots"][i]["angleDeg"]) <= 0.01 for i in range(len(exp["roots"])))
                    and page.locator('[data-testid="case-label"]').inner_text() == c["label"]
                    and page.locator('[data-testid="case-note"]').inner_text() == c["note"]
                )
                if not ok:
                    f3_ok = False
                f3_rows.append({"id": c["id"], "pass": ok, "status": st["status"]})
            add("F3", "12 工况数据加载与 golden 一致", f3_ok, {"options": option_values, "rows": f3_rows})
            select_case(page, "C07")

            # ---------- F4 solve, roots, special states ----------
            page.locator('[data-testid="solve-button"]').click()
            page.wait_for_timeout(180)
            st = js_state(page)
            root_count = page.locator('[data-testid="root"]').count()
            root_angles = [
                page.locator('[data-testid="root"]').nth(i).get_attribute("data-angle") for i in range(root_count)
            ]
            root_blocked = [
                page.locator('[data-testid="root"]').nth(i).get_attribute("data-blocked") for i in range(root_count)
            ]
            root_texts = [page.locator('[data-testid="root"]').nth(i).inner_text() for i in range(root_count)]
            f4_ok = (
                st["status"] == "single"
                and page.locator('[data-testid="status"]').get_attribute("data-status") == "single"
                and page.locator('[data-testid="status"]').inner_text() == "单解"
                and root_count == 2
                and root_blocked == ["true", "false"]
                and abs(float(root_angles[0]) - golden["cases"]["C07"]["roots"][0]["angleDeg"]) <= 0.01
                and abs(float(root_angles[1]) - golden["cases"]["C07"]["roots"][1]["angleDeg"]) <= 0.01
                and "被挡" in root_texts[0]
                and "越墙" in root_texts[1]
            )
            # root click selects exact angle
            page.locator('[data-testid="root"]').nth(1).click()
            page.wait_for_timeout(120)
            click_theta = js_state(page)["params"]["thetaDeg"]
            f4_ok = f4_ok and abs(click_theta - golden["cases"]["C07"]["roots"][1]["angleDeg"]) < 1e-6
            select_case(page, "C04")
            f4_ok = f4_ok and page.locator('[data-testid="status"]').get_attribute("data-status") == "none" and page.locator('[data-testid="status"]').inner_text() == "无解" and page.locator('[data-testid="no-roots"]').count() == 1
            select_case(page, "C03")
            f4_ok = f4_ok and page.locator('[data-testid="status"]').get_attribute("data-status") == "blocked" and page.locator('[data-testid="status"]').inner_text() == "全被挡" and page.locator('[data-testid="root"]').count() == 2 and all(page.locator('[data-testid="root"]').nth(i).get_attribute("data-blocked") == "true" for i in range(2))
            add(
                "F4",
                "反解、状态、解根列表与根选择",
                f4_ok,
                {
                    "C07": {"status": st["status"], "rootCount": root_count, "angles": root_angles, "blocked": root_blocked, "texts": root_texts},
                    "clickedTheta": click_theta,
                    "C04NoRoots": page.locator('[data-testid="no-roots"]').count(),
                },
            )
            select_case(page, "C07")

            # ---------- F5 numeric + pointer editing ----------
            page.locator('[data-testid="input-target-x"]').fill("46")
            page.locator('[data-testid="input-target-x"]').press("Tab")
            page.wait_for_timeout(250)
            st = js_state(page)
            f5_ok = abs(st["params"]["target"]["x"] - 46) < 1e-9
            f5_target_numeric = st["params"]["target"]["x"]
            page.locator('[data-testid="input-wall-enabled"]').uncheck()
            page.wait_for_timeout(220)
            st_off = js_state(page)
            f5_ok = f5_ok and st_off["params"]["wall"] is None and page.locator('[data-testid="input-wall-x"]').is_disabled() and st_off["status"] == "dual"
            page.locator('[data-testid="input-wall-enabled"]').check()
            page.wait_for_timeout(220)
            st_on = js_state(page)
            f5_ok = f5_ok and st_on["params"]["wall"] is not None and abs(st_on["params"]["wall"]["x"] - 30) < 1e-9 and abs(st_on["params"]["wall"]["h"] - 10) < 1e-9
            select_case(page, "C07")
            page.wait_for_timeout(150)
            handles = page.evaluate("window.DragLineDebug.getHandles()")
            before = js_state(page)["params"]["target"]
            page.mouse.move(handles["target"]["clientX"], handles["target"]["clientY"])
            page.mouse.down()
            page.mouse.move(handles["target"]["clientX"] + 34, handles["target"]["clientY"] - 18, steps=6)
            page.mouse.up()
            page.wait_for_timeout(300)
            after = js_state(page)["params"]["target"]
            target_input_value = page.locator('[data-testid="input-target-x"]').input_value()
            f5_ok = f5_ok and (abs(after["x"] - before["x"]) > 0.2 or abs(after["y"] - before["y"]) > 0.2) and abs(float(target_input_value) - after["x"]) < 1e-9
            # compare UI roots to a fresh API solve
            ui_state = js_state(page)
            api_solve = page.evaluate("(p) => window.BallisticsCore.solveCase(p)", ui_state["params"])
            f5_ok = f5_ok and api_solve["status"] == ui_state["status"] and len(api_solve["roots"]) == len(ui_state["roots"])
            select_case(page, "C07")
            page.wait_for_timeout(150)
            handles = page.evaluate("window.DragLineDebug.getHandles()")
            before_wall = js_state(page)["params"]["wall"]
            page.mouse.move(handles["wall"]["clientX"], handles["wall"]["clientY"])
            page.mouse.down()
            page.mouse.move(handles["wall"]["clientX"], handles["wall"]["clientY"] - 26, steps=6)
            page.mouse.up()
            page.wait_for_timeout(300)
            after_wall = js_state(page)["params"]["wall"]
            f5_ok = f5_ok and abs(after_wall["h"] - before_wall["h"]) > 0.2 and abs(float(page.locator('[data-testid="input-wall-h"]').input_value()) - after_wall["h"]) < 1e-9
            # clamping of invalid coordinates
            page.locator('[data-testid="input-target-x"]').fill("0")
            page.locator('[data-testid="input-target-x"]').press("Tab")
            page.wait_for_timeout(220)
            st_clamp = js_state(page)
            f5_ok = f5_ok and abs(st_clamp["params"]["target"]["x"] - 5) < 1e-9 and page.locator('[data-testid="input-target-x"]').input_value() == "5"
            add(
                "F5",
                "靶点/挡墙数字输入、拖拽、开关与钳制",
                f5_ok,
                {
                    "targetAfterNumeric": f5_target_numeric,
                    "wallOff": {"wall": st_off["params"]["wall"], "status": st_off["status"]},
                    "targetDrag": [before, after],
                    "wallDrag": [before_wall, after_wall],
                    "clampedTargetX": st_clamp["params"]["target"]["x"],
                },
            )
            select_case(page, "C07")
            page.wait_for_timeout(150)

            # ---------- F6 timeline / playback / telemetry ----------
            page.evaluate("window.DragLineDebug.setTime(0.5)")
            page.locator('[data-testid="step-forward"]').click()
            t_forward = js_state(page)["cursorT"]
            page.locator('[data-testid="step-back"]').click()
            t_back = js_state(page)["cursorT"]
            page.locator('[data-testid="play-toggle"]').click()
            page.wait_for_timeout(420)
            playing_mid = js_state(page)["playing"]
            page.locator('[data-testid="play-toggle"]').click()
            page.wait_for_timeout(180)
            t_pause = js_state(page)["cursorT"]
            playing_after = js_state(page)["playing"]
            page.wait_for_timeout(220)
            t_still = js_state(page)["cursorT"]
            page.locator('[data-testid="timeline"]').evaluate(
                "(el) => { el.value = '1'; el.dispatchEvent(new Event('input', {bubbles: true})); }"
            )
            page.wait_for_timeout(120)
            t_scrub = js_state(page)["cursorT"]
            tele = parse_telemetry(page)
            shot = page.evaluate(
                """() => {
                  const p = window.DragLineDebug.getState().params;
                  const s = window.BallisticsCore.simulate(p);
                  const t = 1.0;
                  let lo = 0, hi = s.samples.length - 1;
                  while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (s.samples[mid].t <= t) lo = mid; else hi = mid; }
                  const a = s.samples[lo], b = s.samples[hi];
                  const f = (t - a.t) / (b.t - a.t);
                  return {x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, vx: a.vx + (b.vx - a.vx) * f, vy: a.vy + (b.vy - a.vy) * f};
                }"""
            )
            telemetry_ok = (
                abs(tele["t"] - 1.0) < 0.0011
                and abs(tele["x"] - shot["x"]) < 0.0011
                and abs(tele["y"] - shot["y"]) < 0.0011
                and abs(tele["vx"] - shot["vx"]) < 0.0011
                and abs(tele["vy"] - shot["vy"]) < 0.0011
            )
            page.evaluate("window.DragLineDebug.setTime(0.7)")
            tele_a = page.locator('[data-testid="telemetry-t"]').inner_text() + "|" + page.locator('[data-testid="telemetry-x"]').inner_text()
            page.evaluate("window.DragLineDebug.setTime(0)")
            page.evaluate("window.DragLineDebug.setTime(0.7)")
            tele_b = page.locator('[data-testid="telemetry-t"]').inner_text() + "|" + page.locator('[data-testid="telemetry-x"]').inner_text()
            page.locator('[data-testid="speed"]').select_option("2")
            speed_value = page.locator('[data-testid="speed"]').input_value()
            page.locator('[data-testid="speed"]').select_option("1")
            f6_ok = (
                abs(t_forward - 0.5 - DT) < 1e-6
                and abs(t_back - 0.5) < 1e-6
                and playing_mid is True
                and playing_after is False
                and abs(t_pause - t_still) < 1e-9
                and abs(t_scrub - 1.0) < 1e-9
                and telemetry_ok
                and tele_a == tele_b
                and speed_value == "2"
            )
            add(
                "F6",
                "时间轴、逐帧、播放/暂停与遥测一致性",
                f6_ok,
                {
                    "stepForward": t_forward,
                    "stepBack": t_back,
                    "playingMid": playing_mid,
                    "pausedAt": t_pause,
                    "playingAfter": playing_after,
                    "tStill": t_still,
                    "tScrub": t_scrub,
                    "telemetryAt1": tele,
                    "expectedAt1": shot,
                    "deterministicTelemetry": tele_a == tele_b,
                },
            )
            page.evaluate("window.DragLineDebug.setTime(0.9)")

            # ---------- F7 CSV exports ----------
            with page.expect_download() as download_info:
                page.locator('[data-testid="export-trajectory"]').click()
            download = download_info.value
            trajectory_name = download.suggested_filename
            trajectory_path = Path(download.path())
            with trajectory_path.open(encoding="utf-8", newline="") as fh:
                trajectory_rows = list(csv.reader(fh))
            with page.expect_download() as roots_info:
                page.locator('[data-testid="export-roots"]').click()
            roots_download = roots_info.value
            roots_name = roots_download.suggested_filename
            roots_path = Path(roots_download.path())
            with roots_path.open(encoding="utf-8", newline="") as fh:
                roots_rows = list(csv.reader(fh))
            current = js_state(page)
            api_shot = page.evaluate(
                """() => {
                  const p = window.DragLineDebug.getState().params;
                  const s = window.BallisticsCore.simulate(p);
                  return {count: s.samples.length, first: s.samples[0], last: s.samples[s.samples.length - 1]};
                }"""
            )
            api_roots = page.evaluate("() => window.BallisticsCore.solveCase(window.DragLineDebug.getState().params).roots")
            csv_header_ok = trajectory_rows[0] == ["t_s", "x_m", "y_m", "vx_mps", "vy_mps"]
            csv_row_count_ok = len(trajectory_rows) - 1 == api_shot["count"]
            csv_first_ok = all(abs(float(trajectory_rows[1][i]) - [api_shot["first"]["t"], api_shot["first"]["x"], api_shot["first"]["y"], api_shot["first"]["vx"], api_shot["first"]["vy"]][i]) <= 5.1e-7 for i in range(5))
            csv_last_ok = all(abs(float(trajectory_rows[-1][i]) - [api_shot["last"]["t"], api_shot["last"]["x"], api_shot["last"]["y"], api_shot["last"]["vx"], api_shot["last"]["vy"]][i]) <= 5.1e-7 for i in range(5))
            roots_header_ok = roots_rows[0] == ["angle_deg", "arc", "blocked", "clearance_m", "t_at_target_s", "miss_m"]
            roots_rows_ok = len(roots_rows) - 1 == len(api_roots) and all(
                abs(float(roots_rows[i + 1][0]) - api_roots[i]["angleDeg"]) <= 5.1e-7
                and roots_rows[i + 1][1] == api_roots[i]["arc"]
                and roots_rows[i + 1][2] == ("1" if api_roots[i]["blocked"] else "0")
                for i in range(len(api_roots))
            )
            f7_ok = (
                trajectory_name == "dragline-C07-trajectory.csv"
                and roots_name == "dragline-C07-roots.csv"
                and csv_header_ok
                and csv_row_count_ok
                and csv_first_ok
                and csv_last_ok
                and roots_header_ok
                and roots_rows_ok
            )
            add(
                "F7",
                "轨迹 CSV 与解集 CSV 导出一致性",
                f7_ok,
                {
                    "trajectoryName": trajectory_name,
                    "rootsName": roots_name,
                    "trajectoryHeader": trajectory_rows[0],
                    "trajectoryRows": len(trajectory_rows) - 1,
                    "apiSamples": api_shot["count"],
                    "firstOk": csv_first_ok,
                    "lastOk": csv_last_ok,
                    "rootsHeader": roots_rows[0],
                    "rootsRows": len(roots_rows) - 1,
                },
            )

            # ---------- F8 API contract, browser parity, determinism, validation ----------
            api_browser = page.evaluate("(cases) => cases.map((c) => window.BallisticsCore.solveCase(c))", cases)
            api_metrics = page.evaluate(
                """(cases) => cases.map((c) => {
                  const s = window.BallisticsCore.simulate({...c, thetaDeg: 35});
                  return {range: s.range, flightTime: s.flightTime, apexY: s.apex.y, impactSpeed: s.impact.speed};
                })""",
                cases,
            )
            api_info = page.evaluate(
                """() => ({
                  version: window.BallisticsCore && window.BallisticsCore.version,
                  dt: window.BallisticsCore && window.BallisticsCore.dt,
                  simulate: typeof window.BallisticsCore.simulate,
                  solveCase: typeof window.BallisticsCore.solveCase,
                })"""
            )
            parity_ok = (
                api_info == {"version": "1.0.0", "dt": DT, "simulate": "function", "solveCase": "function"}
                and len(api_browser) == len(cases)
                and all(
                    api_browser[i]["status"] == golden["cases"][cases[i]["id"]]["status"]
                    and len(api_browser[i]["roots"]) == len(golden["cases"][cases[i]["id"]]["roots"])
                    and all(
                        abs(api_browser[i]["roots"][j]["angleDeg"] - golden["cases"][cases[i]["id"]]["roots"][j]["angleDeg"]) <= 0.01
                        for j in range(len(golden["cases"][cases[i]["id"]]["roots"]))
                    )
                    for i in range(len(cases))
                )
                and all(
                    abs(api_metrics[i]["range"] - golden["cases"][cases[i]["id"]]["theta35"]["range"]) <= 1e-3
                    and abs(api_metrics[i]["flightTime"] - golden["cases"][cases[i]["id"]]["theta35"]["flightTime"]) <= 1e-3
                    and abs(api_metrics[i]["apexY"] - golden["cases"][cases[i]["id"]]["theta35"]["apexY"]) <= 1e-3
                    and abs(api_metrics[i]["impactSpeed"] - golden["cases"][cases[i]["id"]]["theta35"]["impactSpeed"]) <= 1e-3
                    for i in range(len(cases))
                )
            )
            determinism = page.evaluate(
                """(c) => {
                  const a = JSON.stringify({solve: window.BallisticsCore.solveCase(c), shot: window.BallisticsCore.simulate({...c, thetaDeg: 35})});
                  window.BallisticsCore.solveCase({...c, v0: 20});
                  const b = JSON.stringify({solve: window.BallisticsCore.solveCase(c), shot: window.BallisticsCore.simulate({...c, thetaDeg: 35})});
                  return a === b;
                }""",
                cases[6],
            )
            invalid = page.evaluate(
                """() => {
                  const out = {};
                  try { window.BallisticsCore.simulate({v0: 25, thetaDeg: 90, h0: 0, g: 9.81, k: 0, wind: 0}); out.theta = false; } catch (e) { out.theta = true; }
                  try { window.BallisticsCore.solveCase({v0: 25, thetaDeg: 35, h0: 0, g: 9.81, k: 0, wind: 0, target: {x: 0, y: 2}, wall: null}); out.target = false; } catch (e) { out.target = true; }
                  return out;
                }"""
            )
            f8_ok = parity_ok and determinism and invalid["theta"] and invalid["target"]
            add(
                "F8",
                "BallisticsCore 接口、浏览器/Node 对拍与确定性",
                f8_ok,
                {"api": api_info, "parityOk": parity_ok, "deterministic": determinism, "invalidRejected": invalid},
            )

            # ---------- additional screenshots + final default state ----------
            # Let the CSV export toast expire so evidence screenshots are free of it.
            page.wait_for_timeout(2400)
            select_case(page, "C04")
            page.screenshot(path=str(shots_dir / "ui-1920x1080-C04-none.png"))
            select_case(page, "C03")
            page.screenshot(path=str(shots_dir / "ui-1920x1080-C03-blocked.png"))
            select_case(page, "C11")
            page.screenshot(path=str(shots_dir / "ui-1920x1080-C11-lunar.png"))
            select_case(page, "C07")
            page.wait_for_timeout(200)
            # Deterministic replay frame: the projectile and trail at t = 0.4 s.
            # Play/pause motion itself is covered by F6; this frame keeps the
            # visual evidence stable across runs.
            page.evaluate("window.DragLineDebug.setTime(0.4)")
            page.wait_for_timeout(100)
            page.screenshot(path=str(shots_dir / "ui-1920x1080-C07-replay.png"))
            page.evaluate("window.DragLineDebug.setTime(0.9)")

            # ---------- F1 at the end, over all requests made by the full run ----------
            local_only = all(
                url.startswith(base) or url.startswith("blob:") or url.startswith("data:")
                for url in requests
            )
            api_present = page.evaluate("() => Boolean(window.BallisticsCore && window.DragLineDebug)")
            f1_ok = (
                not console_errors
                and not page_errors
                and not request_failed
                and not bad_responses
                and local_only
                and api_present
                and any(u.endswith("/02-inputs/cases.json") for u in requests)
                and any(u.endswith("/02-inputs/tokens.json") for u in requests)
            )
            add(
                "F1",
                "离线启动、无控制台错误、仅本地请求",
                f1_ok,
                {
                    "consoleErrors": console_errors,
                    "pageErrors": page_errors,
                    "requestFailed": request_failed,
                    "badResponses": bad_responses,
                    "requests": requests,
                    "localOnly": local_only,
                    "apiPresent": api_present,
                },
            )

            # Automated checks are intentionally ordered F/V above; keep a simple summary.
            automated = {c["id"] for c in checks}
            report = {
                "tool": "04-rubric/check_ui.py",
                "generatedAt": datetime.now(timezone.utc).isoformat(),
                "environment": {
                    "python": sys.version.split()[0],
                    "playwright": metadata.version("playwright"),
                    "browser": "chromium (headless)",
                    "viewportChecklist": ["1920x1080", "1280x720", "1024x768"],
                },
                "testedFiles": {
                    "03-reference/index.html": sha256(ROOT / "03-reference/index.html"),
                    "03-reference/styles.css": sha256(ROOT / "03-reference/styles.css"),
                    "03-reference/src/app.js": sha256(ROOT / "03-reference/src/app.js"),
                    "03-reference/src/physics.js": sha256(ROOT / "03-reference/src/physics.js"),
                    "03-reference/src/render.js": sha256(ROOT / "03-reference/src/render.js"),
                    "02-inputs/cases.json": sha256(ROOT / "02-inputs/cases.json"),
                    "02-inputs/tokens.json": sha256(ROOT / "02-inputs/tokens.json"),
                    "04-rubric/golden.json": sha256(ROOT / "04-rubric/golden.json"),
                },
                "checks": checks,
                "automatedIds": sorted(automated),
                "manualRemaining": ["V2", "V4"],
                "summary": {
                    "passed": sum(1 for c in checks if c["pass"]),
                    "total": len(checks),
                    "ok": all(c["pass"] for c in checks),
                },
                "screenshots": sorted(p.name for p in shots_dir.glob("ui-*.png")),
            }
            out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
            for check in checks:
                print(f"{'PASS' if check['pass'] else 'FAIL'}  {check['id']}  {check['title']}")
            print(f"\n{report['summary']['passed']}/{report['summary']['total']} automated UI checks passed")
            print(f"report: {out_path}")
            return 0 if report["summary"]["ok"] else 1
        finally:
            context.close()
            browser.close()
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    raise SystemExit(main())
