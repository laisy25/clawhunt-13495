# 04-rubric — 验收 rubric、独立 oracle 与检查脚本

完整 20 条是/否判据见 `RUBRIC.md`；机器可读版本 `rubric.json`；独立 Python 期望值 `golden.json`；生成器 `oracle.py`。

## 快速复跑

在仓库根目录：

```bash
# 1) Node 单测（参考实现的单元/回归）
node --test 03-reference/tests/physics.test.mjs

# 2) 定量 rubric Q1–Q7 + golden 对拍（零 npm 依赖）
node 04-rubric/check_quant.mjs --out 04-rubric/evidence/check-quant.json

# 3) 包结构、计数、许可/来源披露与离线检查
node 04-rubric/check_package.mjs --out 04-rubric/evidence/check-package.json

# 4) 独立 Python oracle 自检（解析解、终端速度、步长收敛）
python 04-rubric/oracle.py --self-test > 04-rubric/evidence/oracle-selfcheck.json

# 5) 浏览器侧 V1/V3/V5 + F1–F8（需要 Playwright + Chromium）
python 04-rubric/check_ui.py \
  --out 04-rubric/evidence/check-ui.json \
  --screenshots 03-reference/evidence
```

`check_ui.py` 依赖：

```bash
python -m pip install -r 04-rubric/requirements-ui.txt
python -m playwright install chromium
```

`check_ui.py` 自带临时静态服务器（127.0.0.1 的随机端口），不访问外网。Node 脚本不使用 npm 包；Python 脚本只使用标准库，唯一可选依赖是 Playwright（`check_ui.py`）。

## 目录

| 文件 | 用途 |
| --- | --- |
| `RUBRIC.md` | 20 条是/否判据（视觉 5、功能 8、定量 7）+ 3 条阻断项；每条有“是/否”条件和检查方式 |
| `rubric.json` | 机器可读 rubric（供工具/评审读取） |
| `golden.json` | 独立 Python oracle 生成的 12 工况期望值 + 真空解析检查 + 终端速度定义 |
| `oracle.py` | 独立 Python 实现（不 import 参考实现）；`--write` 重新生成 golden，`--self-test` 自检 |
| `check_quant.mjs` | Node 定量检查 Q1–Q7；导入 `03-reference/src/physics.js`；比对 golden |
| `check_ui.py` | Playwright 自动化 UI 检查 V1/V3/V5、F1–F8；保存截图 |
| `check_package.mjs` | 包结构/计数/来源许可/无远程资源检查 |
| `requirements-ui.txt` | UI 检查的 Python 依赖（仅 Playwright） |
| `evidence/` | 实跑输出（见下） |

## 本次实跑摘要

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `node --test 03-reference/tests/physics.test.mjs` | 9/9 通过 | `../03-reference/evidence/test-node.txt` |
| `check_quant.mjs` | Q1–Q7 7/7 | `evidence/check-quant.json` |
| `check_package.mjs` | 通过 | `evidence/check-package.json` |
| `oracle.py --self-test` | 通过 | `evidence/oracle-selfcheck.json` |
| `check_ui.py` | 11/11 自动项 | `evidence/check-ui.json` |
| V2/V4 人工视觉核对 | 通过 | `evidence/visual-review.md` + `../03-reference/evidence/ui-*.png` |

这些记录对应本次工作树（文件哈希写在 `check-quant.json` / `check-ui.json` 的 `testedFiles` 中）；具体最终提交号在仓库外的交付说明中给出。只追加验证记录不应改变源码哈希；如果改了代码/数据，请重跑并更新证据。

## golden 如何生成

`oracle.py` 在 Python 中独立重写了 RK4（dt = 1/240）、步内事件二分、0.25° 网格反解与挡墙判定，**不 import 也不执行** JavaScript 参考实现。期望值由它生成；JS 参考实现只作为被检查对象。

```bash
python 04-rubric/oracle.py --write   # 重写 04-rubric/golden.json
python 04-rubric/oracle.py --self-test
```

自检内容包括：

- 5 个真空角度与解析解的 range / flightTime / apex / impactSpeed / impactAngle；
- 1000 m 高度落体的终端速度 `sqrt(g/k)`；
- 拖曳 + 风工况在 dt=1/240 与 dt=1/1920 下的结果差（收敛性）。

## 检查的边界

- `check_ui.py` 使用参考实现专用的 `window.DragLineDebug` 读取确定性状态与拖拽手柄；这是参考成品的 QA 钩子，**不在求解方接口要求内**。求解方的可访问/拖拽/数值行为可用 `data-testid` 和读数检查，或由人工按 RUBRIC 判定。
- V2（画布场景元素完整）与 V4（轨迹层级/动效）是截图+人工核对项；自动化脚本不假装替代视觉判断。
- 浏览器实测仅 Chromium（Playwright headless）；Firefox/Safari/真机未验收，见根 `SOURCES.md` 的未确认事项。
- rubric 的 20 条是对**提交实现**的行为判据，不替代物理模型本身的工程适用性判断；本包是教学模型，不能用于真实弹道/安全计算。
- 来源条款（真实委托/人类从业者）字面路径未声称满足，买方是否接受由买方决定；本 rubric 不把该条件写成已满足。详见 `../SOURCES.md`。
