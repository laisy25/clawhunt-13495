# 02-inputs — 输入素材

本目录是 DragLine 题目的输入侧。所有内容为本次原创合成，无第三方素材、真实客户或生产数据；来源与许可见根 `SOURCES.md`。

## 文件

| 文件 | 说明 |
| --- | --- |
| `reference-1920x1080.png` | 视觉参考：C07、t = 0.9 s，1920×1080；由 `tools/capture-reference.py` 从参考实现截取 |
| `tokens.json` | 深色控制台设计 token（12 个语义色、字体、圆角、尺寸、固定步长） |
| `cases.json` | 12 组工况 C01–C12（见下表） |
| `physics-spec.md` | 物理模型、RK4、事件/根/挡墙/状态语义、参数范围与精度 |
| `api-spec.md` | `BallisticsCore` 接口、数据 schema、CSV 与验收 `data-testid` |
| `tools/capture-reference.py` | 参考图生成脚本（Playwright；可选） |
| `SHA256SUMS.txt` | 本目录文件哈希 |

## 12 组工况

| ID | 初速/高度/重力/阻力/风 | 靶点 | 挡墙 | 期望状态 |
| --- | --- | --- | --- | --- |
| C01 | v0=25, h0=0, g=9.81, k=0, wind=0 | (50, 2) | 无 | dual |
| C02 | 同 C01 | (50, 2) | x=30, h=9 | single（低伸被挡） |
| C03 | 同 C01 | (50, 2) | x=30, h=26 | blocked |
| C04 | v0=20, h0=0, k=0 | (60, 2) | 无 | none |
| C05 | v0=30, h0=1.5, k=0.02, wind=+4 | (45, 3) | 无 | dual |
| C06 | v0=35, h0=2, k=0.015, wind=-4 | (40, 4) | 无 | dual |
| C07 | 同 C05 | (45, 3) | x=30, h=10 | single（高抛越墙） |
| C08 | v0=26, h0=5, k=0.01, wind=-2 | (40, 2) | 无 | dual |
| C09 | 同 C05 | (45, 3) | x=30, h=35 | blocked |
| C10 | v0=30, h0=1.5, k=0.025, wind=-6 | (50, 5) | 无 | none |
| C11 | v0=28, h0=0, g=1.62, k=0.01, wind=0 | (70, 8) | 无 | dual |
| C12 | 同 C11，wind=-3 | (70, 8) | 无 | single |

`thetaDeg` 是加载时的当前发射角初值，不是反解结果。反解总是从 0–85° 寻找全部根；两组无解、两组全被挡、三组单解、五组双解。

## 参考图与 token

参考成品在 C07、t = 0.9 s 的截图为 `reference-1920x1080.png`。视觉验收以该图的布局、信息层级、颜色语义为参考，不要求逐像素一致。`tokens.json` 是颜色/字体/半径/尺寸的源；参考实现会将其中颜色应用到 CSS 自定义属性。

参考图生成：

```bash
python 02-inputs/tools/capture-reference.py
```

需要 Python 3.10+、Playwright 与 Chromium；脚本自行启动本地静态服务器，不访问外网。不同操作系统的字体渲染可能带来抗锯齿差异。

## 数据与代码来源

- 12 组工况为教学合成数值，非真实测量；全部由本次设计并校验。
- 参考图由本包参考实现生成，不是第三方设计稿。
- 无第三方字体、图片、数据或许可证依赖。
- 许可：代码 MIT、内容 CC BY 4.0；两者覆盖 AI 训练、评测与改写。详见 `../SOURCES.md`。

## 校验

`SHA256SUMS.txt` 列出本目录文件哈希。若修改了任何输入，请同步更新哈希并重新运行：

```bash
node 04-rubric/check_quant.mjs
node 04-rubric/check_package.mjs
python 04-rubric/oracle.py --write   # 仅在有意修改工况时更新 golden
```
