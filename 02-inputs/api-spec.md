# DragLine 接口、数据与验收选择器

本文件是 `01-brief/TASK.md` 的接口附件。求解方可自由选择实现细节，但必须遵守下面的公开接口、数据文件和 `data-testid` 选择器，否则 `04-rubric` 的自动检查无法定位对应控件。

## 1. 运行模型

- 纯静态站点：无需构建、无需 npm 安装、运行时不发外网请求。
- 建议结构（参考成品采用）：

```
03-reference/
  index.html
  styles.css
  src/physics.js
  src/render.js
  src/app.js
  data/...           (可选；若复制输入数据)
```

- 读取 `02-inputs/cases.json` 与 `02-inputs/tokens.json`（或以同样内容随站点提供）。参考成品在仓库根目录启动静态服务器后通过 `../02-inputs/…` 读取；如果求解方把站点复制到别处，可把两个输入文件放入站点内并保持内容一致。
- 浏览器支持：现代 Chromium / Firefox / Edge；不要求 WebKit/Safari。
- 页面默认载入 C07（与 `reference-1920x1080.png` 一致）；支持 `?case=C07&theta=40&t=0.9` 的可选查询参数用于固定截图（参考成品实现，非求解方强制要求）。

## 2. 物理 API

### 2.1 模块

`src/physics.js` 必须是可被 Node 以 ES module 导入的模块，至少导出：

```js
export const VERSION = '1.0.0';
export const DT = 1 / 240;
export const SOLVER_GRID_DEG = 0.25;
export function simulate(params) { ... }
export function solveCase(params) { ... }
```

参数对象：

```js
{
  v0: number,            // m/s
  thetaDeg: number,      // 0..85, simulate 的当前发射角；solveCase 忽略
  h0: number,            // m
  g: number,             // 9.81 或 1.62
  k: number,             // 1/m
  wind: number,          // m/s, +x 为正
  target: { x: number, y: number },   // solveCase 必需
  wall: { x: number, h: number } | null  // 可选
}
```

### 2.2 `simulate(params)` 返回

```js
{
  dt: 1 / 240,
  flightTime: number,
  range: number,
  apex: { t: number, x: number, y: number },
  impact: { t: number, x: number, y: number, vx: number, vy: number, speed: number, angleDeg: number },
  samples: Array<{ t: number, x: number, y: number, vx: number, vy: number }>,
  failed: boolean
}
```

`samples[0]` 是 `t = 0`；最后一项等于落地点。`range`、`flightTime`、`apex` 和 `impact` 是 rubric Q1、Q5、Q6 的检查对象。`simulate` 忽略 `target` 与 `wall`。

### 2.3 `solveCase(params)` 返回

```js
{
  status: 'dual' | 'single' | 'none' | 'blocked',
  roots: Array<{
    angleDeg: number,
    arc: 'low' | 'high' | 'single' | 'root-N',
    blocked: boolean,
    clearanceM: number | null,
    missM: number | null,
    tAtTarget: number | null
  }>,
  validAngles: number[],
  hasWall: boolean,
  angleRangeDeg: [0, 85]
}
```

`roots` 按 `angleDeg` 升序；`arc` 的规则和 `status` 定义见 `physics-spec.md`。`clearanceM` 在无有效挡墙时为 `null`。 rubric Q2、Q3、Q4 检查这些字段。

### 2.4 浏览器全局

当 `physics.js` 在浏览器中加载时，必须把同一套能力挂到：

```js
window.BallisticsCore = {
  version: '1.0.0',
  dt: 1 / 240,
  solverGridDeg: 0.25,
  simulate,
  solveCase
};
```

`03-reference/src/physics.js` 的参考实现同时支持两种用法：

```js
import { simulate, solveCase } from './src/physics.js';
```

```js
window.BallisticsCore.solveCase(params);
```

## 3. 数据文件

### 3.1 `cases.json`

```json
{
  "version": "1.0.0",
  "angleRangeDeg": [0, 85],
  "dragUnit": "1/m",
  "cases": [
    {
      "id": "C01",
      "label": "真空基线 · 双解",
      "note": "k=0，靶点 (50, 2) m；无挡墙",
      "v0": 25, "thetaDeg": 35, "h0": 0,
      "g": 9.81, "k": 0, "wind": 0,
      "target": { "x": 50, "y": 2 },
      "wall": null
    }
  ]
}
```

- 12 个 id 为 C01–C12；`wall` 为 `null` 或 `{x, h}`。
- UI 必须从该数据文件（或内容完全一致的站点副本）加载工况，不得把 12 组数值硬编码在界面代码中；修改输入文件后重启静态服务器应能改变工况列表。
- `thetaDeg` 是选中工况时的当前发射角初值，不是反解结果。

### 3.2 `tokens.json`

`color`、`font`、`radius`、`layout`、`type`。参考成品把 `color` 中的值应用到 CSS 自定义属性上；验收至少要求以下颜色与输入一致：

`bg` `#071019`、`panel` `#0E1B27`、`line` `#1C2E3F`、`text` `#E6F1FB`、`muted` `#92A7BC`、`faint` `#74889D`、`accent` `#3EE0A1`、`low` `#4CC9F0`、`high` `#FFB454`、`blocked` `#FF6B6B`、`target` `#C084FC`、`wall` `#9FB2C6`。

## 4. 验收用 DOM 选择器

以下元素用 `data-testid` 标识（测试脚本以 `[data-testid="…"]` 查找）。求解方可以任意组织内部 DOM，但需提供这些节点：

| testid | 说明 |
| --- | --- |
| `case-select` | 选择 12 个工况的 `<select>` |
| `case-id` / `case-label` / `case-note` | 当前工况 id、标题、说明 |
| `input-v0` / `input-theta` / `input-k` / `input-wind` / `input-h0` | 5 个 range 控件 |
| `out-v0` / `out-theta` / `out-k` / `out-wind` / `out-h0` | 对应数值输出 |
| `input-g` | g 的 `<select>`，选项值 `9.81`、`1.62` |
| `input-target-x` / `input-target-y` | 靶点数字输入 |
| `input-wall-x` / `input-wall-h` | 挡墙数字输入 |
| `input-wall-enabled` | 挡墙启用 checkbox |
| `solve-button` / `reset-button` | 反解、重置按钮 |
| `status` | 状态徽章；文本为 双解/单解/无解/全被挡，且 `data-status` 为 `dual`/`single`/`none`/`blocked` |
| `roots` | 根列表容器 |
| `root` | 每个根一个可点击按钮；`data-angle`、`data-arc`、`data-blocked`、`data-clearance` |
| `no-roots` | 无根时的空状态容器 |
| `telemetry-t` / `telemetry-x` / `telemetry-y` / `telemetry-vx` / `telemetry-vy` / `telemetry-speed` / `telemetry-angle` | 当前时间游标处的遥测 |
| `metric-range` / `metric-apex` / `metric-flight-time` / `metric-impact-speed` / `metric-impact-angle` | 当前发射角的整段飞行读数 |
| `canvas` | `<canvas>` 元素 |
| `timeline` | 时间轴 range 控件，`max` 为当前飞行时间 |
| `play-toggle` / `step-back` / `step-forward` | 播放/暂停、−1/240 s、+1/240 s |
| `time-current` / `time-total` | 当前/总时间文本 |
| `speed` | 回放速度选择（0.25/0.5/1/2） |
| `export-trajectory` / `export-roots` | 两个 CSV 导出按钮 |
| `scale-note` | 网格说明（参考成品为“网格 5 m”） |

根按钮点击后把当前发射角设为该根的角度（允许滑块显示值因步长略有取整，但物理状态应使用根角或其 0.05° 内的近似，且当前弹道应更新）。`status` 元素应带 `aria-live="polite"`。

## 5. CSV 导出

- 轨迹：文件名 `dragline-<CASE>-trajectory.csv`；UTF-8；表头
  `t_s,x_m,y_m,vx_mps,vy_mps`；每一行对应 `simulate` 的一个 sample（含 `t=0` 与落地端点）；数值保留至少 6 位小数。
- 解集：文件名 `dragline-<CASE>-roots.csv`；表头
  `angle_deg,arc,blocked,clearance_m,t_at_target_s,miss_m`；`blocked` 用 `1/0`，空值留空。
- 导出使用浏览器 Blob 下载，不请求服务器。

## 6. 参考成品专用 QA 钩子（非求解方要求）

`03-reference` 额外暴露：

```js
window.DragLineDebug = {
  getState(),      // 参数、时间游标、状态、根、轨迹摘要
  getHandles(),    // 靶点/墙顶的屏幕坐标，供拖拽自检
  setTime(seconds),
  selectCase(id)
};
```

`04-rubric/check_ui.py` 用这个钩子读取参考成品的确定性状态和拖拽手柄。求解方不必实现该钩子；类似功能可通过 `data-testid` 控件和数值读数验证。

## 7. 错误与边界

- 数值输入为空、非数字或越界时，UI 应钳制到 `physics-spec.md` 的范围并回写输入框，不应产生 `NaN` 或空白画面。
- `theta` 为 0 且 `h0 = 0` 时飞行时间为 0；播放按钮和时间轴应禁用或安全停在 0。
- `wall` 关闭时，墙的 x/h 输入应禁用；重新开启时恢复上一组有效值。
- 页面读取输入文件失败时，应显示可操作的错误提示（例如提示从仓库根目录启动 `python -m http.server`），不得静默空白。
