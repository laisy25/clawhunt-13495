# DragLine · 双解弹道校准台

**B1 Visual Coding · 物理与工程仿真 · 抛体运动 · 专家**  
ClawHunt #13495 / 子项 #04484 · 版本 1.0.0 · public repository

一道完整的 Visual Coding 题目：给定参考图、物理规范与 12 组工况，在二次空气阻力与恒定横风下反解 0–85° 内的全部命中角（低伸 / 高抛），并用挡墙判断能否越过。仓库同时包含可运行的参考成品、20 条是/否 rubric、独立 Python oracle、Node/Playwright 检查脚本和验证证据。

> **来源如实说明**：本包是**原创合成的虚构委托**，不是脱敏真实客户项目；全部文本、代码、数据、图形由 **AI 辅助制作**，没有人类设计师/工程师署名。客户原文的“真实委托脱敏 / 从业者按真实项目制作”字面路径**未被本包声称满足**；没有虚构真人、客户、授权或豁免。详见 [`SOURCES.md`](SOURCES.md)。是否接受该来源路径由买方判断。

## 四部分与目录

| 客户验收要求 | 本仓库位置 | 内容 |
| --- | --- | --- |
| 1. 原始需求（含多轮演进） | [`01-brief/`](01-brief/) | `TASK.md` 最终任务书 + `round-1/2/3.md` 三轮虚构委托记录 |
| 2. 输入素材 | [`02-inputs/`](02-inputs/) | 1920×1080 视觉参考图、`tokens.json`、12 组 `cases.json`、物理规范、API/选择器规范、参考图生成脚本 |
| 3. 参考成品 | [`03-reference/`](03-reference/) | 零构建静态站点（原生 ES modules + Canvas）、物理内核、测试、运行说明 |
| 4. 验收 rubric | [`04-rubric/`](04-rubric/) | 20 条二值判据（视觉 5 / 功能 8 / 定量 7）+ 3 条阻断项；golden、独立 oracle、Node/Playwright 检查器 |
| 来源 / 授权 | [`SOURCES.md`](SOURCES.md)、[`05-licenses/`](05-licenses/) | 来源、AI 制作、第三方素材、限制、MIT（代码）/ CC BY 4.0（内容） |

另外：

- [`DEDUP.md`](DEDUP.md) — 公开检索去重记录及限制；
- [`02-inputs/SHA256SUMS.txt`](02-inputs/SHA256SUMS.txt) — 输入文件哈希；
- [`03-reference/evidence/`](03-reference/evidence/) — Node 测试日志与 UI 截图；
- [`04-rubric/evidence/`](04-rubric/evidence/) — 定量/UI/包结构检查 JSON、oracle 自检、视觉人工核对；
- [`package.json`](package.json) — 零依赖的 ESM 项目与测试脚本。

## 快速开始

要求：现代浏览器；Node ≥ 20（仅测试/检查脚本）；Python ≥ 3.10（oracle / UI 检查）；Playwright + Chromium 仅 `check_ui.py` 需要。

```bash
# 仓库根目录
python -m http.server 4173
# 浏览器打开 http://127.0.0.1:4173/03-reference/
```

参考成品默认载入 C07（顺风 + 挡墙，单解）。左侧可调 v0、θ、k、wind、h0、g，可改靶点/挡墙（数字或拖拽），可导出轨迹/解集 CSV。无需 `npm install`，运行时不发外网请求。

```bash
# 校验（任选）
node --test 03-reference/tests/physics.test.mjs
node 04-rubric/check_quant.mjs
node 04-rubric/check_package.mjs
python 04-rubric/oracle.py --self-test
python 04-rubric/check_ui.py          # 需先安装 requirements-ui.txt + Chromium
```

详细说明：[`03-reference/README.md`](03-reference/README.md)、[`04-rubric/README.md`](04-rubric/README.md)。

## 参考成品实测结果

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| Node 单测 | **9/9 通过** | [`03-reference/evidence/test-node.txt`](03-reference/evidence/test-node.txt) |
| 定量 Q1–Q7 | **7/7 通过** | [`04-rubric/evidence/check-quant.json`](04-rubric/evidence/check-quant.json) |
| 自动化 UI（V1/V3/V5 + F1–F8） | **11/11 通过** | [`04-rubric/evidence/check-ui.json`](04-rubric/evidence/check-ui.json) |
| V2/V4 人工视觉核对 | **通过** | [`04-rubric/evidence/visual-review.md`](04-rubric/evidence/visual-review.md) |
| 包结构 / 计数 / 许可 / 离线 | **通过** | [`04-rubric/evidence/check-package.json`](04-rubric/evidence/check-package.json) |
| 独立 Python oracle 自检 | **通过** | [`04-rubric/evidence/oracle-selfcheck.json`](04-rubric/evidence/oracle-selfcheck.json) |

因此参考成品满足 **20/20** 条是/否判据，3 条阻断项均未触发。检查在 Chromium（Playwright headless）与 Node/Python 中实际运行；测试记录中的 `testedFiles` 哈希对应本次工作树。最终提交号写在仓库外的交付说明中（只追加验证记录时源码哈希不变）。

## 技术要点

- 模型：`dv/dt = -g e_y - k|v-u|(v-u)`，`u=(wind,0)`；发射点 `(0,h0)`。`k` 单位 1/m，`wind` 正值为顺风。
- 积分：固定步长 RK4，`dt = 1/240 s`；落地、最高点、靶点/挡墙竖直线穿越在步内二分；不依赖帧率。
- 反解：`f(θ)=y(x_target;θ)-y_target`，0.25° 网格定界 + 二分；返回全部根，标 `low/high/single/blocked`；状态 `dual/single/none/blocked`。
- 挡墙：仅 `0 < x_w < x_t` 时生效，`clearance=y(x_w)-h_w`，严格大于 0 才通过。
- 12 工况：真空/顺逆风/高台/单挡双挡/月球重力/不可达；全部合成。
- 浏览器实现：零构建、零运行时依赖、零外网；`window.BallisticsCore` 与 `src/physics.js` 导出；`data-testid` 契约见 [`02-inputs/api-spec.md`](02-inputs/api-spec.md)。
- 验收：20 条二值 + 3 条阻断；阈值与 golden 在 [`04-rubric/RUBRIC.md`](04-rubric/RUBRIC.md) 和 [`04-rubric/golden.json`](04-rubric/golden.json)。

## 已知限制 / 未确认事项

- **来源路径**：不满足客户原文“真实委托脱敏 / 从业者按真实项目制作”的字面路径；本包已如实披露，不声称已获豁免或买方确认。见 [`SOURCES.md`](SOURCES.md)。
- **人类专业评审**：rubric 由 AI 设计 + 可复算检查支持；没有真人相关专业从业者署名；“鼓励从业者设计”未由真人完成。
- **去重范围**：只做了公开检索（[`DEDUP.md`](DEDUP.md)）；私有/已关闭订单清单不可见；不证明全量唯一性。
- **浏览器**：仅 Chromium（Playwright）实测；未做 WebKit/Safari、Firefox 全量或真机验收。
- **视觉**：V2/V4 是截图+人工核对项；参考图是设计目标，不要求逐像素一致；不同系统字体渲染有细微差别。
- **模型**：二维质点、恒定水平风、点靶、零厚度墙、只按首次穿越；不含自转/升力/马格努斯力/弹体尺寸/空气密度随高度/地面反弹。教学模型，不用于真实弹道、武器或安全关键计算。
- **移动端**：响应式支持到 1024×768（面板内滚动）；不承诺移动端原生适配。

## 来源、引用与许可

- 来源与 AI 制作披露：[`SOURCES.md`](SOURCES.md)、[`05-licenses/README.md`](05-licenses/README.md)。
- 代码：MIT（[`LICENSE-CODE.txt`](LICENSE-CODE.txt)）；文档/数据/token/图形/截图：CC BY 4.0（[`LICENSE-CONTENT.md`](LICENSE-CONTENT.md)）。两者都覆盖 AI 模型训练、评测与改写。
- 无第三方字体、图片、代码或数据；无真实生产数据、有效凭证、个人信息。
- 仓库：<https://github.com/laisy25/clawhunt-13495>（public，`main`）。

### 相关公开团队作品（不是本包素材来源）

- [laisy25/clawhunt-8230](https://github.com/laisy25/clawhunt-8230) — 同系列 B1-07/08 物理仿真题包（公开仓库；AI 辅助制作，验收状态以平台记录为准）。
- [laisy25/clawhunt-11300-orbit9](https://github.com/laisy25/clawhunt-11300-orbit9) — 物理网页游戏题包（公开仓库；AI 辅助制作，验收状态以平台记录为准）。

本包未复制其题面、数据、图形或代码；只复用了“固定步长确定性物理 + 独立 oracle 对拍 + 可执行二值 rubric”的方法。
