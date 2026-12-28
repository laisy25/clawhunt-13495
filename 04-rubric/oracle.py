#!/usr/bin/env python3
"""Independent Python oracle for the DragLine projectile task.

This file deliberately does not import or execute the JavaScript reference.
It re-implements the specification in a different language:

  * RK4, fixed step 1/240 s
  * bisection inside a step for ground, apex and vertical-line crossings
  * inverse angle solve f(theta) = y(x_t; theta) - y_t on a 0.25 degree grid
  * wall clearance y(x_w) - h_w for 0 < x_w < x_t

Run:  python oracle.py --write     # regenerate 04-rubric/golden.json
      python oracle.py --self-test # analytic / terminal / convergence checks
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

VERSION = "1.0.0"
DT = 1.0 / 240.0
GRID_DEG = 0.25
ANGLE_MIN = 0.0
ANGLE_MAX = 85.0
DEG = math.pi / 180.0


def accel(vx: float, vy: float, p: dict) -> tuple[float, float]:
    rx = vx - p["wind"]
    speed = math.hypot(rx, vy)
    return (-p["k"] * speed * rx, -p["g"] - p["k"] * speed * vy)


def rk4(s: list[float], p: dict, h: float) -> list[float]:
    x, y, vx, vy = s
    ax1, ay1 = accel(vx, vy, p)
    k1 = (vx, vy, ax1, ay1)
    s2 = [x + 0.5 * h * k1[0], y + 0.5 * h * k1[1], vx + 0.5 * h * k1[2], vy + 0.5 * h * k1[3]]
    ax2, ay2 = accel(s2[2], s2[3], p)
    k2 = (s2[2], s2[3], ax2, ay2)
    s3 = [x + 0.5 * h * k2[0], y + 0.5 * h * k2[1], vx + 0.5 * h * k2[2], vy + 0.5 * h * k2[3]]
    ax3, ay3 = accel(s3[2], s3[3], p)
    k3 = (s3[2], s3[3], ax3, ay3)
    s4 = [x + h * k3[0], y + h * k3[1], vx + h * k3[2], vy + h * k3[3]]
    ax4, ay4 = accel(s4[2], s4[3], p)
    k4 = (s4[2], s4[3], ax4, ay4)
    return [
        x + h / 6.0 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]),
        y + h / 6.0 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]),
        vx + h / 6.0 * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]),
        vy + h / 6.0 * (k1[3] + 2 * k2[3] + 2 * k3[3] + k4[3]),
    ]


def initial(p: dict, theta_deg: float | None = None) -> list[float]:
    theta = p["thetaDeg"] if theta_deg is None else theta_deg
    a = theta * DEG
    return [0.0, p["h0"], p["v0"] * math.cos(a), p["v0"] * math.sin(a)]


def event_state(s: list[float], p: dict, h: float, predicate) -> tuple[float, list[float]]:
    lo, hi = 0.0, h
    for _ in range(70):
        mid = 0.5 * (lo + hi)
        if predicate(rk4(s, p, mid)):
            hi = mid
        else:
            lo = mid
    t = 0.5 * (lo + hi)
    return t, rk4(s, p, t)


def simulate(p: dict, dt: float = DT, theta_deg: float | None = None) -> dict:
    h = dt
    theta = p["thetaDeg"] if theta_deg is None else theta_deg
    s = initial(p, theta)
    t = 0.0
    apex = {"t": 0.0, "x": s[0], "y": s[1]}
    apex_found = s[3] <= 0
    if p["h0"] <= 0 and s[3] <= 0:
        return finish(s, 0.0, apex)
    max_steps = int(math.ceil(120.0 / h))
    for _ in range(max_steps):
        prev = s
        nxt = rk4(prev, p, h)
        if not apex_found and prev[3] > 0.0 and nxt[3] <= 0.0:
            et, es = event_state(prev, p, h, lambda q: q[3] <= 0.0)
            apex = {"t": t + et, "x": es[0], "y": es[1]}
            apex_found = True
        if nxt[1] <= 0.0 and prev[1] > 0.0:
            et, es = event_state(prev, p, h, lambda q: q[1] <= 0.0)
            t += et
            es[1] = 0.0
            return finish(es, t, apex)
        t += h
        s = nxt
    return finish(s, t, apex)


def finish(s: list[float], t: float, apex: dict) -> dict:
    speed = math.hypot(s[2], s[3])
    return {
        "flightTime": t,
        "range": s[0],
        "apex": apex,
        "impact": {
            "t": t,
            "x": s[0],
            "y": s[1],
            "vx": s[2],
            "vy": s[3],
            "speed": speed,
            "angleDeg": math.atan2(s[3], s[2]) / DEG,
        },
    }


def state_at_x(p: dict, theta_deg: float, x_target: float) -> dict | None:
    if x_target <= 0:
        return None
    h = DT
    s = initial(p, theta_deg)
    if s[0] >= x_target:
        return {"t": 0.0, "state": s}
    t = 0.0
    max_steps = int(math.ceil(120.0 / h))
    for _ in range(max_steps):
        prev = s
        nxt = rk4(prev, p, h)
        if nxt[0] >= x_target:
            et, es = event_state(prev, p, h, lambda q: q[0] >= x_target)
            return {"t": t + et, "state": es}
        t += h
        s = nxt
        if s[1] < -200.0:
            return None
    return None


def miss_at_x(p: dict, theta_deg: float, x_target: float, y_target: float) -> float | None:
    r = state_at_x(p, theta_deg, x_target)
    return None if r is None else r["state"][1] - y_target


def solve(p: dict) -> dict:
    x_t = p["target"]["x"]
    y_t = p["target"]["y"]
    n = int(round((ANGLE_MAX - ANGLE_MIN) / GRID_DEG))
    angles = []
    values: list[float | None] = []
    for i in range(n + 1):
        a = min(ANGLE_MAX, ANGLE_MIN + i * GRID_DEG)
        if angles and a <= angles[-1]:
            continue
        angles.append(a)
        values.append(miss_at_x(p, a, x_t, y_t))

    roots: list[float] = []

    def add(angle: float | None) -> None:
        if angle is None or not math.isfinite(angle):
            return
        if not any(abs(angle - old) < 1e-4 for old in roots):
            roots.append(angle)

    def bisect(a: float, b: float, fa: float, fb: float) -> float | None:
        for _ in range(80):
            mid = 0.5 * (a + b)
            fm = miss_at_x(p, mid, x_t, y_t)
            if fm is None:
                return None
            if abs(fm) <= 1e-12:
                return mid
            if (fa < 0) == (fm < 0):
                a, fa = mid, fm
            else:
                b, fb = mid, fm
        return 0.5 * (a + b)

    for i, a in enumerate(angles):
        v = values[i]
        if v is not None and abs(v) <= 1e-7:
            add(a)
    for i in range(len(angles) - 1):
        fa, fb = values[i], values[i + 1]
        if fa is None or fb is None:
            continue
        if fa * fb < 0:
            add(bisect(angles[i], angles[i + 1], fa, fb))

    roots.sort()
    out = []
    for index, angle in enumerate(roots):
        crossing = state_at_x(p, angle, x_t)
        clearance = None
        blocked = False
        wall = p.get("wall")
        if wall and 0 < wall["x"] < x_t:
            wr = state_at_x(p, angle, wall["x"])
            clearance = (wr["state"][1] - wall["h"]) if wr else -math.inf
            blocked = not (clearance > 0)
        arc = "low" if len(roots) == 2 and index == 0 else "high" if len(roots) == 2 else "single" if len(roots) == 1 else f"root-{index + 1}"
        out.append(
            {
                "angleDeg": angle,
                "arc": arc,
                "blocked": blocked,
                "clearanceM": clearance,
                "missM": (crossing["state"][1] - y_t) if crossing else None,
                "tAtTarget": crossing["t"] if crossing else None,
            }
        )

    valid = [r for r in out if not r["blocked"]]
    if not out:
        status = "none"
    elif not valid:
        status = "blocked"
    elif len(valid) == 1:
        status = "single"
    else:
        status = "dual"
    return {
        "status": status,
        "roots": out,
        "validAngles": [r["angleDeg"] for r in valid],
        "hasWall": bool(p.get("wall") and 0 < p["wall"]["x"] < x_t),
        "angleRangeDeg": [ANGLE_MIN, ANGLE_MAX],
    }


def analytic_vacuum(v0: float, theta_deg: float, h0: float, g: float = 9.81) -> dict:
    a = theta_deg * DEG
    vx = v0 * math.cos(a)
    vy = v0 * math.sin(a)
    t = (vy + math.sqrt(vy * vy + 2.0 * g * h0)) / g
    apex_t = vy / g if vy > 0 else 0.0
    impact_vy = vy - g * t
    return {
        "flightTime": t,
        "range": vx * t,
        "apex": {"t": apex_t, "x": vx * apex_t, "y": h0 + (vy * vy / (2.0 * g) if vy > 0 else 0.0)},
        "impact": {
            "speed": math.hypot(vx, impact_vy),
            "angleDeg": math.atan2(impact_vy, vx) / DEG,
        },
    }


def self_test() -> dict:
    vacuum = []
    worst = {"range": 0.0, "flightTime": 0.0, "apexY": 0.0, "impactSpeed": 0.0, "impactAngle": 0.0}
    for theta in (10.0, 25.0, 45.0, 60.0, 80.0):
        p = {"v0": 25.0, "h0": 1.2, "g": 9.81, "k": 0.0, "wind": 0.0, "thetaDeg": theta}
        sim = simulate(p)
        an = analytic_vacuum(25.0, theta, 1.2, 9.81)
        d = {
            "thetaDeg": theta,
            "range": abs(sim["range"] - an["range"]),
            "flightTime": abs(sim["flightTime"] - an["flightTime"]),
            "apexY": abs(sim["apex"]["y"] - an["apex"]["y"]),
            "impactSpeed": abs(sim["impact"]["speed"] - an["impact"]["speed"]),
            "impactAngle": abs(sim["impact"]["angleDeg"] - an["impact"]["angleDeg"]),
        }
        for key in worst:
            worst[key] = max(worst[key], d[key])
        vacuum.append(d)

    p = {"v0": 10.0, "h0": 1000.0, "g": 9.81, "k": 0.04, "wind": 0.0, "thetaDeg": 0.0}
    sim = simulate(p)
    vt = math.sqrt(9.81 / 0.04)
    terminal = {
        "impactSpeed": sim["impact"]["speed"],
        "terminalSpeed": vt,
        "absError": abs(sim["impact"]["speed"] - vt),
        "flightTime": sim["flightTime"],
    }

    # RK4 convergence: dt = 1/240 versus dt = 1/1920 on a drag + wind case.
    drag_case = {"v0": 30.0, "h0": 1.5, "g": 9.81, "k": 0.02, "wind": 4.0, "thetaDeg": 35.0}
    coarse = simulate(drag_case)
    fine = simulate(drag_case, dt=1.0 / 1920.0)
    convergence = {
        "dtCoarse": DT,
        "dtFine": 1.0 / 1920.0,
        "rangeAbsDiff": abs(coarse["range"] - fine["range"]),
        "flightTimeAbsDiff": abs(coarse["flightTime"] - fine["flightTime"]),
        "apexYAbsDiff": abs(coarse["apex"]["y"] - fine["apex"]["y"]),
        "impactSpeedAbsDiff": abs(coarse["impact"]["speed"] - fine["impact"]["speed"]),
    }
    return {
        "vacuum": {"maxAbsError": worst, "rows": vacuum},
        "terminal": terminal,
        "convergence": convergence,
    }


def golden() -> dict:
    root = Path(__file__).resolve().parents[1]
    cases_path = root / "02-inputs" / "cases.json"
    cases = json.loads(cases_path.read_text(encoding="utf-8"))["cases"]
    cold = {}
    for case in cases:
        solved = solve(case)
        shot = simulate({**case, "thetaDeg": 35.0})
        cold[case["id"]] = {
            "status": solved["status"],
            "roots": [
                {
                    "angleDeg": r["angleDeg"],
                    "arc": r["arc"],
                    "blocked": r["blocked"],
                    "clearanceM": r["clearanceM"],
                }
                for r in solved["roots"]
            ],
            "theta35": {
                "range": shot["range"],
                "flightTime": shot["flightTime"],
                "apexY": shot["apex"]["y"],
                "impactSpeed": shot["impact"]["speed"],
            },
        }
    vacuum_checks = []
    for theta in (10.0, 25.0, 45.0, 60.0, 80.0):
        an = analytic_vacuum(25.0, theta, 1.2, 9.81)
        vacuum_checks.append(
            {
                "v0": 25.0,
                "thetaDeg": theta,
                "h0": 1.2,
                "g": 9.81,
                "k": 0.0,
                "wind": 0.0,
                "expected": {
                    "flightTime": an["flightTime"],
                    "range": an["range"],
                    "apexY": an["apex"]["y"],
                    "impactSpeed": an["impact"]["speed"],
                    "impactAngleDeg": an["impact"]["angleDeg"],
                },
            }
        )
    return {
        "version": VERSION,
        "generatedBy": "04-rubric/oracle.py (independent Python implementation; does not import the reference)",
        "spec": {
            "integrator": "RK4",
            "dt": DT,
            "angleRangeDeg": [ANGLE_MIN, ANGLE_MAX],
            "solverGridDeg": GRID_DEG,
            "eventBisectionIterations": 70,
            "rootBisectionIterations": 80,
            "targetHit": "first crossing of x = target.x",
            "wallRule": "applies only when 0 < wall.x < target.x; clears when y(wall.x) > wall.h",
        },
        "cases": cold,
        "vacuumChecks": vacuum_checks,
        "terminalCheck": {
            "params": {"v0": 10.0, "thetaDeg": 0.0, "h0": 1000.0, "g": 9.81, "k": 0.04, "wind": 0.0},
            "expectedImpactSpeed": math.sqrt(9.81 / 0.04),
        },
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--write", action="store_true", help="write 04-rubric/golden.json")
    ap.add_argument("--self-test", action="store_true", help="run analytic, terminal and convergence checks")
    args = ap.parse_args()
    if args.self_test:
        result = self_test()
        print(json.dumps(result, ensure_ascii=False, indent=2))
    if args.write:
        path = Path(__file__).resolve().parent / "golden.json"
        path.write_text(json.dumps(golden(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
        print(f"wrote {path}")
    if not args.self_test and not args.write:
        ap.print_help()


if __name__ == "__main__":
    main()
