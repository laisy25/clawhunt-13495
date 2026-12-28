# 03-reference — 参考成品（可运行）

DragLine 双解弹道校准台的参考实现。**零构建、零 npm 运行时依赖、零外网请求**；原生 ES modules + Canvas，物理核心可被 Node 直接导入。

## 运行

在**仓库根目录**启动静态服务器：

```bash
python -m http.server 4173
```

打开 <http://127.0.0.1:4173/03-reference/>。

> 必须从仓库根目录启动：页面会读取 `../02-inputs/cases.json` 与 `../02-inputs/tokens.json`。如果直接双击 `index.html`（`file://`）或把 `03-reference` 单独当服务器根，浏览器会阻止/找不到这些文件；页面会显示可操作的错误提示（`file://` 由不依赖模块加载的内联静态脚本显示）。参考成品也可以在站点内带一份内容一致的 `cases.json`/`tokens.json` 后独立部署，但本仓库不复制数据，保持 `02-inputs` 单一来源。

默认载入 **C07**（顺风 + 挡墙，单解）。可用查询参数固定截图状态：

```
/03-reference/?case=C07&theta=40&t=0.9
```

`?case=` 为 C01–C12；`?theta=` 在 0–85 内；`?t=` 为回放时间（秒）。这些参数只用于固定演示/截图，不是求解方的接口要求。

## 操作

- 左侧：工况选择；v0、θ、k（二次阻力系数，1/m）、水平风、h0 五个滑块；g 下拉（9.81/1.62）；靶点 x/y、挡墙 x/h 数字输入；挡墙启用开关；反解/重置按钮。
- 画布：拖拽靶点中心或墙顶（0.1 m 粒度）；自动适配坐标范围；显示 5 m 网格、坐标刻度、地面、发射点、靶点、挡墙、当前弹道（实线）、低伸/高抛解（虚线）、被挡解（红虚线）、当前弹丸和尾迹。
- 右侧：状态徽章（双解/单解/无解/全被挡）、根列表（角度/线型/挡墙间隙，可点击切换当前角度）、当前弹道遥测（t/x/y/vx/vy/速率/速度角）、整段飞行指标（射程/最高点/飞行时间/落速/落角）。
- 底部：播放/暂停、±1/240 s、时间轴拖动、0.25×/0.5×/1×/2× 速度、轨迹 CSV 与解集 CSV 导出。
- 键盘：Tab 可遍历所有控件；滑块用方向键；所有控件有可访问名称；焦点可见。画布的指针拖拽有无障碍替代——数字输入。

## 测试与验收

在仓库根目录：

```bash
node --test 03-reference/tests/physics.test.mjs
node 04-rubric/check_quant.mjs
node 04-rubric/check_package.mjs
python 04-rubric/oracle.py --self-test
python 04-rubric/check_ui.py
```

- Node 单测：**9/9 通过**（见 `evidence/test-node.txt`）。覆盖 API 形状、真空解析解、12 工况 golden、根零脱靶、拖曳工况、终端速度、确定性、采样顺序/落地、非法输入拒绝。
- `check_quant.mjs`：**7/7** Q 判据通过（真空解析、12 工况状态、根角、挡墙、全程指标、终端速度、确定性）。证据在 `../04-rubric/evidence/check-quant.json`。
- `check_ui.py`：**11/11** 自动化 UI 判据通过（V1/V3/V5、F1–F8）；需要 Python Playwright + Chromium。证据在 `../04-rubric/evidence/check-ui.json`。
- `check_package.mjs`：结构/计数/许可/离线检查通过；证据在 `../04-rubric/evidence/check-package.json`。
- V2（画布场景元素）与 V4（轨迹层级/动效）由 `../04-rubric/evidence/visual-review.md` + 截图人工核对。
- 完整 20 条 see `../04-rubric/RUBRIC.md`。

测试与截图记录的是本次工作树；具体运行环境见各证据 JSON（Node/Python/Chromium/Playwright 版本与文件哈希）。最终提交号写在仓库外的交付说明里；只追加验证记录时，代码文件哈希保持不变。

## 结构

```text
index.html          页面骨架、data-testid、可访问名称
styles.css          深色控制台样式（CSS 变量与 tokens.json 对应）
src/physics.js      模型、RK4、事件定位、反解、挡墙、API
src/render.js       Canvas 坐标/网格/场景/轨迹/标签/指针拖拽
src/app.js          状态、控件、求解调度、回放、CSV、debug QA 钩子
tests/physics.test.mjs
evidence/           运行日志与三视口截图
```

### 物理核心

`src/physics.js` 导出：

```js
VERSION, DT, SOLVER_GRID_DEG, ANGLE_MIN_DEG, ANGLE_MAX_DEG,
simulate(params), solveCase(params), initialState(params), rk4Step(...), stateAtX(...)
```

浏览器加载时还设置 `window.BallisticsCore = { version, dt, solverGridDeg, simulate, solveCase }`。完整参数/输出语义见 `../02-inputs/api-spec.md` 与 `../02-inputs/physics-spec.md`。

本实现的关键口径：

- 固定步长 RK4，`dt = 1/240 s`；落地/最高点/直线穿越在步内二分（70 次）；反解 0.25° 网格 + 二分（80 次）。
- 靶点为数学点。只按首次穿越 `x = target.x` 判定；没有返回穿越的第二次命中。
- 状态：`none` / `blocked` / `single` / `dual`；根角升序，`arc` 为 `low`/`high`/`single`（给定的 12 组工况最多两个根）。
- 挡墙仅在 `0 < x < target.x` 时生效；`clearance = y(x_w) - h_w`，严格大于 0 为通过。
- 没有随机数、时钟依赖或按帧率积分；回放用预计算 samples 插值。

### QA 钩子（参考成品专用）

`window.DragLineDebug` 提供 `getState()`、`getHandles()`、`setTime(seconds)`、`selectCase(id)`、`api`。`04-rubric/check_ui.py` 用这些读取确定性状态、定位拖拽手柄。**这不是求解方接口要求**；求解方的可访问/拖拽/数值行为可通过 `data-testid` 与读数检查。

## 与任务书的对应

| `01-brief/TASK.md` | 实现/证据 |
| --- | --- |
| 4.1 物理与数值 | `src/physics.js` 的 RK4/事件/`simulate`；Q1/Q5/Q6；`node --test` |
| 4.2 反解、状态与挡墙 | `solveCase` 的 0.25° 网格+二分、状态、`blocked`/`clearance`；F4、Q2–Q4 |
| 4.3 视觉与画布 | `styles.css` + `src/render.js`；V1–V5；`02-inputs/reference-1920x1080.png` |
| 4.4 交互、回放与导出 | `src/app.js` 控件/拖拽/时间轴/CSV；F2/F5/F6/F7 |
| 4.5 接口与可访问性 | `src/physics.js` + `window.BallisticsCore`、`data-testid`、键盘/标签/对比度；F8/V3/F2 |
| 第 3 节 交付与运行 | 本 README 的“运行”“测试与验收”；`02-inputs` 数据外置；零构建/离线；F1/F3 |
| 第 2 节 输入素材 | `02-inputs/`；F3 读取 `cases.json`/`tokens.json`；参考图与 token 用于 V1–V4 |
| 三轮演进 | `01-brief/round-1..3.md`；最终口径 `TASK.md` |

## 已知限制

- 桌面 Web 为主；响应式下降到 1024×768（面板内滚动），未承诺移动端原生适配或 WebKit/Safari 真机。
- 画布为等比例坐标（1 m 横 = 1 m 纵，按可用区域适配并可能在上方留空）；不是 GIS/地图。
- 视觉参考图是设计目标，不要求逐像素一致；不同操作系统字体渲染会有抗锯齿差异。
- 二维质点、恒定水平风、点靶、零厚度墙、只首次穿越；不含真实弹道/武器/安全计算所需的自转、升力、马格努斯力、弹体尺寸、空气密度随高度变化、反弹等。
- 物理模型与 12 组工况为教学合成，非真实测量；不用于真实发射器标定或安全决策。
- 来源为原创虚构委托 + AI 辅助制作；没有人类设计师/工程师署名。客户来源条款的字面路径未被声称满足；详见根 `SOURCES.md`。买方是否接受该路径尚未确认。

## 许可

- 源码、测试与检查脚本：MIT（根 `LICENSE-CODE.txt`）。
- 文档、数据、token、参考图、截图：CC BY 4.0（根 `LICENSE-CONTENT.md`）。
- 无第三方素材；引用格式见 `05-licenses/README.md`。
