# DragLine 验收 rubric（v1.0.0）

本 rubric 对 `03-reference` 的参考成品与任何按 `01-brief/TASK.md` 提交的实现生效。所有条目都是**是/否**二值判定；没有加权分。

**通过规则**：20 条全部为“是”，且 3 条阻断项均未触发。任何一条为“否”或任一阻断项触发，即不通过。

| 维度 | 条数 | 自动化 |
| --- | --- | --- |
| 视觉 V1–V5 | 5 | V1/V3/V5 自动；V2/V4 以截图+人工核对 |
| 功能 F1–F8 | 8 | 全部自动（Playwright） |
| 定量 Q1–Q7 | 7 | 全部自动（Node） |
| 阻断项 B1–B3 | 3 | 与上述检查/结构检查合并 |

复跑命令见 `04-rubric/README.md`。预计算证据在 `04-rubric/evidence/` 与 `03-reference/evidence/`。

---

## 一、视觉（V1–V5）

### V1 — 版式骨架与参考图一致
- **是**：在 1920×1080 与 1280×720 下，顶栏、左参数面板、中央画布、右解算/遥测面板、底部时间轴五个区域都在视口内；页面无横向或纵向滚动；1920×1080 下画布 ≥ 1100×700 CSS px，1280×720 下 ≥ 600×300 CSS px；1280×720 下左/右面板不需要内部滚动即可看到全部控件；顶栏高度 ≤ 80 px；时间轴位于主区域下方。
- **否**：任一区域缺失/被裁切/溢出视口，页面可滚动，画布小于阈值，或 1280×720 下必须滚动左/右面板才看得到控件。
- **检查**：`python 04-rubric/check_ui.py` 的 V1；`03-reference/evidence/ui-1920x1080-C07.png`、`ui-1280x720-C07.png`。

### V2 — 画布场景元素完整、可读
- **是**：在 C07（顺风+挡墙）、C11（月球高抛双解）、C03（双解均被挡）、C04（无解）的截图里，画布可见米制坐标轴与 5 m 网格、地面、发射点、靶点圆环、挡墙（C07/C03）、当前弹道、解根轨迹与图例；靶点、挡墙、发射点有带底色的文本标注，标签未被裁切或压住关键轨迹；图例含“当前弹道/低伸解/高抛解/被挡”四项。
- **否**：缺少上述任一元素；标签被裁切；无图例或图例颜色与画布不一致；被挡/无解工况出现空白画布。
- **检查**：人工对照 `04-rubric/evidence/visual-review.md` 与 `03-reference/evidence/ui-1920x1080-C07.png`、`ui-1920x1080-C11-lunar.png`、`ui-1920x1080-C03-blocked.png`、`ui-1920x1080-C04-none.png`；图例文本可在 DOM 中读取。

### V3 — design token、状态编码与对比度
- **是**：12 个语义色变量（bg/panel/line/text/muted/faint/accent/low/high/blocked/target/wall）与 `tokens.json` 完全一致；状态徽章同时有中文文字（双解/单解/无解/全被挡）、`data-status` 和 `aria-live="polite"`，不单靠颜色；text/muted/faint/accent/low/high/blocked/target/wall 在 panel 背景上的对比度均 ≥ 4.5:1；页面没有引用外部字体、脚本、图片或 `@import` 远程 CSS。
- **否**：颜色与 token 不一致；状态只靠颜色；任一上述前景色对比度 < 4.5:1；存在外网资源。
- **检查**：`check_ui.py` 的 V3；token 源文件 `02-inputs/tokens.json`；计算样式与对比度写入 `04-rubric/evidence/check-ui.json`。

### V4 — 轨迹层级、标注与回放动效
- **是**：当前弹道为亮色实线；解根轨迹为虚线；低伸解为青色、高抛解为琥珀色、被挡解为红色；当前弹丸有可见的已飞行轨迹/尾迹；图例颜色与画布一致；播放时弹丸沿当前弹道平滑前进，暂停、拖动时间轴和逐帧时不出现跳变或闪烁；顶点/落点可由读数核对。
- **否**：当前弹道与解根无法用线型区分；颜色与图例不符；被挡解未标红；没有尾迹/当前弹丸；回放抖动或依赖帧率。
- **检查**：人工对照 `03-reference/evidence/ui-1920x1080-C07-playing.png` 与 `visual-review.md`；时间轴行为由 F6 自动检查。

### V5 — 响应与无溢出（1920/1280/1024）
- **是**：1920×1080、1280×720、1024×768 下 `scrollWidth == clientWidth` 且 `scrollHeight == clientHeight`；1280×720 下五个区域完整可见（无内部滚动）；1024×768 下控件可通过面板内滚动访问且无横向滚动；关键标题/读数/标签不被裁切。
- **否**：任一处出现横向滚动、页面纵向溢出、控件不可达或文字被裁切。
- **检查**：`check_ui.py` 的 V5；对应三张截图 `ui-1920x1080-C07.png`、`ui-1280x720-C07.png`、`ui-1024x768-C07.png`。

---

## 二、功能（F1–F8）

### F1 — 离线启动与零外部依赖
- **是**：从仓库根目录 `python -m http.server` 启动，`/03-reference/` 无页面错误、无 console error、无失败请求/4xx；所有请求只指向本机（或 blob:/data: 本地对象）；`/02-inputs/cases.json` 与 `/02-inputs/tokens.json` 被读取；`window.BallisticsCore` 存在。
- **否**：出现外部网络请求、CORS/404/控制台错误、加载失败或空白页，或需要联网才能运行。
- **检查**：`check_ui.py` 的 F1；`node --test 03-reference/tests/physics.test.mjs`；`04-rubric/evidence/check-ui.json` 的 requests 列表。

### F2 — 参数控制
- **是**：v0/θ/k/wind/h0 五个 range 的 min/max/step 分别为 `10–40/0.5`、`0–85/0.05`、`0–0.05/0.001`、`-10–10/0.5`、`0–5/0.1`；g 有 `9.81` 与 `1.62` 两个选项；所有 input/select 有 label 或 aria-label，按钮有文本；键盘方向键可改 v0 与 θ；修改 k/wind/h0/g 后物理状态与读数更新。
- **否**：范围/步长错误、缺控件、无键盘操作、无可访问名称、改参数不更新。
- **检查**：`check_ui.py` 的 F2；DOM 属性写入证据 JSON。

### F3 — 12 工况数据加载
- **是**：工况下拉有 12 个选项（C01–C12），顺序/值来自 `02-inputs/cases.json`；选择每个工况后，v0/θ/h0/g/k/wind/靶点/挡墙与数据一致，标题和说明文字一致，状态与根（数量/角度）与 `04-rubric/golden.json` 一致；输入文件通过请求加载，不是硬编码。
- **否**：少于 12 个工况、加载写死、参数错位、状态/根与 golden 不一致。
- **检查**：`check_ui.py` 的 F3；网络请求中出现 `cases.json`。

### F4 — 反解、状态与解根列表
- **是**：反解按钮可触发；C07 显示“单解”/`single`，列出两条根（低伸被挡 30.544° 与高抛越墙 56.085°），根文本含“被挡/越墙”；点击第二条根会把当前发射角设为 56.084775°；C04 显示“无解”且有空状态；C03 显示“全被挡”且两条根都标明被挡。
- **否**：被挡根被隐藏、状态与 API 不一致、点击解根不切换角度、无解/全被挡没有明确提示。
- **检查**：`check_ui.py` 的 F4；`check_quant.mjs` 的 Q2/Q3/Q4；根按钮 `data-angle`/`data-blocked`。

### F5 — 靶点与挡墙交互
- **是**：靶点 x/y、挡墙 x/h 可用数字输入修改；挡墙可启用/停用（停用时墙输入禁用，重新启用恢复有效值）；拖拽靶点中心与墙顶可改变坐标（0.1 m 粒度），输入框同步；修改后 UI 状态/根与 `BallisticsCore.solveCase` 一致；把靶点 x 设为 0 等越界值会被钳制（不小于 5），不出现 NaN。
- **否**：不能拖拽或没有数字替代；输入不同步；挡墙开关无效；越界产生 NaN/冻结；解算状态不更新。
- **检查**：`check_ui.py` 的 F5（含 `DragLineDebug.getHandles()` 的指针拖拽）。

### F6 — 时间轴与遥测
- **是**：播放后时间推进，暂停后停止；时间轴可拖到指定时刻；±1/240 s 步进误差 < 1e-6 s；回放速度有 0.25/0.5/1/2 四档；在 t=1.0 s 时遥测 x/y/vx/vy 与 `simulate` 的轨迹插值差 < 0.0011（显示 3 位小数）；同一时刻重复定位结果一致。
- **否**：播放/暂停无效；步进不是 1/240 s；遥测与物理轨迹不符；重复定位漂移；速度档位缺失。
- **检查**：`check_ui.py` 的 F6；遥测/期望值写入 `04-rubric/evidence/check-ui.json`。

### F7 — CSV 导出
- **是**：轨迹 CSV 文件名 `dragline-C07-trajectory.csv`、表头 `t_s,x_m,y_m,vx_mps,vy_mps`、行数 = `simulate` 样本数、首末行数值与 API 差 ≤ 5.1e-7；解集 CSV 文件名 `dragline-C07-roots.csv`、表头 `angle_deg,arc,blocked,clearance_m,t_at_target_s,miss_m`、行/字段与 `solveCase` 一致。
- **否**：文件名/表头错误、少行/多行、数值与 API 不符、离线无法下载。
- **检查**：`check_ui.py` 的 F7（Chromium 下载并解析 CSV）。

### F8 — BallisticsCore 接口与确定性
- **是**：`src/physics.js` 可被 Node ES module 导入；浏览器中 `window.BallisticsCore` 暴露 version `1.0.0`、dt `1/240`、`simulate`/`solveCase`；对 12 工况的浏览器结果与 golden 一致（状态/根角 ≤0.01°），对 k>0 工况在 θ=35° 的全程指标与 golden 差 ≤1e-3；重复/交错调用逐位一致；非法 θ=90°、target.x=0 抛出异常。
- **否**：接口缺失/版本或 dt 不符；浏览器与 Node 不一致；结果不确定；非法输入被静默接受。
- **检查**：`check_ui.py` 的 F8；`check_quant.mjs`（Node 导入同一文件）的 Q2/Q5/Q7；`node --test`。

---

## 三、定量（Q1–Q7）

阈值见 `check_quant.mjs`；期望值来自独立 Python oracle（`04-rubric/oracle.py`）生成的 `golden.json`。

### Q1 — 真空解析解
- **是**：对 θ=10/25/45/60/80°、v0=25 m/s、h0=1.2 m、k=0、g=9.81 的 5 组算例，`simulate` 的 range/flightTime/apexY/impactSpeed 与解析解差均 ≤1e-6（m 或 s），impactAngle 差 ≤1e-4°。
- **否**：任一指标超过阈值。
- **检查**：`node 04-rubric/check_quant.mjs` 的 Q1。

### Q2 — 12 工况状态
- **是**：`solveCase` 的 `status` 与 `golden.cases[id].status` 完全相同（5 dual / 3 single / 2 blocked / 2 none）。
- **否**：任一工况状态不同。
- **检查**：Q2。

### Q3 — 命中根角
- **是**：每个工况的根数量与 golden 相同；对应根角差 ≤ 0.01°；根通过 `missM` 留在靶点附近（`|missM| < 1e-6 m`，由单测复核）。
- **否**：根缺失/多出/角度偏差超过阈值。
- **检查**：Q3；单测“every reported root passes through the target”。

### Q4 — 挡墙间隙与 blocked
- **是**：每个根的 `blocked` 与 golden 相同；有墙间隙时 `|Δclearance| ≤ 0.005 m`；无墙时为 null。
- **否**：blocked 标志错、间隙差超阈值、无墙却给出间隙。
- **检查**：Q4。

### Q5 — 拖曳/风工况全程指标
- **是**：对 k>0 的 8 个工况（C05–C12），在 θ=35° 下 `simulate` 的 range/flightTime/apexY/impactSpeed 与 golden 的差均 ≤1e-3（m 或 s）。
- **否**：任一指标超过 1e-3。
- **检查**：Q5。

### Q6 — 终端速度
- **是**：v0=10 m/s、θ=0°、h0=1000 m、g=9.81、k=0.04 时，落地速度与 `sqrt(g/k)` 的差 ≤1e-3 m/s。
- **否**：差超过 1e-3，或未收敛到终端速度。
- **检查**：Q6。

### Q7 — 重复调用确定性
- **是**：同一工况（含 C07 挡墙）在重复调用、以及与其他工况交错调用后，`solveCase` 与 `simulate` 的 JSON 序列化结果完全相同。
- **否**：出现差异、使用随机数/时钟/隐藏状态。
- **检查**：Q7；Node 单测与浏览器 F8 均复核。

---

## 四、阻断项（任一触发即不通过）

- **B1 — 无法启动**：从干净仓库按 README 启动后空白、关键资源加载失败、页面错误阻断使用，或需要未声明的构建/安装步骤。
- **B2 — 不能离线**：运行时请求外部网络、依赖 CDN/外网字体，或依赖未声明的运行时服务。
- **B3 — 关键结果或声明不实**：Q1–Q4 任一失败；或物理/来源/许可声明与实际不符（包括未披露 AI 辅助制作、虚构真人署名、虚构真实客户、虚构授权或隐瞒第三方素材）。

**来源条款说明**：客户原文的“真实委托脱敏，或由设计师、前端工程师等从业者按真实项目制作”路径，本包**没有**声称满足；本包是原创虚构委托 + AI 辅助制作，且无真人署名。该适用性由买方判断，见 `SOURCES.md`。本 rubric 不把该项写成“已满足”，也不改变它对 B3 的披露要求。

---

## 五、参考成品实测记录（本提交版本）

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| Node 单测 | 9/9 通过 | `03-reference/evidence/test-node.txt` |
| 定量 Q1–Q7 | 7/7 通过 | `04-rubric/evidence/check-quant.json` |
| 界面 V1/V3/V5 + F1–F8 | 11/11 通过 | `04-rubric/evidence/check-ui.json` |
| 视觉 V2/V4 人工核对 | 通过 | `04-rubric/evidence/visual-review.md` 与截图 |
| 包结构 | 通过 | `04-rubric/evidence/check-package.json` |
| Oracle 自检 | 通过 | `04-rubric/evidence/oracle-selfcheck.json` |

> 数字与截图记录的是构建/验证时的工作树；最终提交号写在外部的交付说明中。参考实现的来源为本次 AI 辅助制作（见 `SOURCES.md`）。
