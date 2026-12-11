# HelixLab

**本地优先的生物序列分析工作台。** 粘贴 DNA、RNA 或蛋白质序列，或从 NCBI 即时检索，在浏览器中获得组成图谱、ORF、翻译、蛋白性质、结构与基序视图，并导出可提交的 PDF / HTML 报告。

[![tests](https://img.shields.io/badge/tests-54%20passing-brightgreen)](#测试)
[![node](https://img.shields.io/badge/node-%E2%89%A518-339933)](https://nodejs.org/)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![local-first](https://img.shields.io/badge/privacy-local--first-teal)](#数据与隐私)

> 分析计算、静态资源与报告全部保存在本机；除 NCBI 登录号检索外，不上传任何序列。

![HelixLab 工作台](docs/preview-home.png)

## 为什么做这个工具

测序服务越来越便宜，但「拿到一条序列之后怎么办」仍然是一道门槛。现成的方案通常落在两个极端：

- **命令行工具链**（EMBOSS、Biopython、samtools）准确、可复现，但要求使用者自己搭环境、写脚本、拼参数，初学者面对一堆数值不知道哪些该看；
- **在线平台**（NCBI ORFfinder、ExPASy 系列）开箱即用，但每个站点只回答一个问题，结果分散在多个页面，导出的报告风格不一，也无法离线使用。

HelixLab 想补上中间那一段：**一个不需要安装生物信息学工具链、不需要联网、打开就能把一条序列从组成读到编码结构的工作台**，并且把每个数字的计算口径与解释边界明明白白写在结果页和报告里。

它服务三类场景：

1. 课程与自学——把抽象概念（ORF、读框、pI、疏水性）和一条真实序列对应起来；
2. 实验前的快速核对——拿到克隆或测序结果，先确认读框、酶切位点、理论分子量是否符合预期；
3. 教学与评审——导出一份带方法、参数和校验值的 A4 报告，便于复现与归档。

## 快速开始

### 方式一：双击启动（Windows，推荐）

双击 `start.bat`。脚本会检查 Node.js 与依赖，然后启动服务并打开浏览器：

```
http://127.0.0.1:3000
```

关闭命令行窗口或按 `Ctrl+C` 停止服务。

### 方式二：命令行

```bash
git clone https://github.com/Mirayer-ovo/helixlab.git
cd helixlab
npm install
npm start
```

### 环境要求

| 组件 | 要求 |
|---|---|
| Node.js | 18 或更高（CI 覆盖 18 / 20 / 22，本机在 22 与 24 上验证） |
| 浏览器 | 最新版 Microsoft Edge / Chrome |
| PDF 生成 | 默认使用本机 Microsoft Edge；找不到时可用浏览器打印为 PDF |
| NCBI 检索 | 需要网络连接；分析纯粘贴序列不需要网络 |

首次启动会自动创建 `data/jobs`、`data/cache`、`data/reports`。NCBI 记录会缓存 7 天。

## 能做什么

### 输入

- 纯序列、FASTA、文件导入；NCBI Nucleotide / Protein 登录号（含版本号）；三个内置示例（TP53 转录本、p53 蛋白、HBB 转录本）。
- 自动识别 DNA / RNA / 蛋白质；可显式指定类型以覆盖自动判断。

### 核酸分析

- 碱基组成、GC / AT 含量、GC skew、三档滑动窗口 GC 曲线
- 双链 ORF 扫描（可切换起始密码子、最小长度）、六框翻译
- 密码子使用（RSCU、GC3）与氨基酸分组汇总
- 19 种常见限制性内切酶位点
- 环状拓扑：质粒、线粒体等环状分子可跨原点扫描 ORF 与酶切位点，并标注跨原点命中

### 蛋白质分析

- 氨基酸组成与性质分组、理论分子量、理论 pI、pH–电荷曲线
- GRAVY、芳香性、脂肪族指数、摩尔吸光系数（ε₂₈₀ 与 A₂₈₀·0.1%）
- Kyte–Doolittle 疏水性曲线与疏水候选区
- Chou–Fasman 二级结构倾向、线性基序扫描

### 交互与交付

- 窗口可切换的 GC 图、数据表视图、可点击 ORF 地图、可搜索序列浏览器、六框切换、深浅主题
- A4 PDF、独立 HTML、FASTA 与完整 JSON
- 报告含数据来源、登录号、生成时间、计算参数、方法、质量提示、解释限制和序列 SHA-256 校验值

![分析概览](docs/preview-result.png)

## 分析口径

这些口径同时写在每份报告里，因为它们决定了数字能不能被相信：

| 项目 | 口径与边界 |
|---|---|
| GC / AT 含量 | 以 A/C/G/T（RNA 为 U）为分母，模糊碱基不纳入 |
| ORF 扫描 | 标准遗传密码；默认 ATG 起始（可切换 ATG/GTG/TTG），终止为 TAA/TAG/TGA；双链三读框；同一终止密码子下只保留最长起始候选，避免嵌套命中 |
| 蛋白性质来源 | 有完整 ORF 时取最长完整 ORF 的翻译；否则取最长开放候选，并在结果中说明 |
| 理论分子量 | 平均残基质量之和，含一个水分子的质量；不等同于质谱单同位素质量 |
| 理论 pI | 平均 pKa 下的 Henderson–Hasselbalch 近似，二分求解至 14 位小数级别精度；不含翻译后修饰 |
| 疏水候选区 | Kyte–Doolittle 9 残基窗口均值 ≥ 1.6 且连续 ≥ 12 aa；不是跨膜预测器 |
| 二级结构 | Chou–Fasman 倾向的 7 残基平滑启发式分类，不等于实验结构 |
| RSCU | 按同义密码子家族归一化；某氨基酸在此序列中缺失时该家族记为 0 |
| 限制性酶切 | 只做序列匹配，不模拟甲基化、反应条件或星号活性；环状序列会检查跨原点位点 |
| 环状序列 | ORF 与酶切位点按环状扫描并标记跨原点；组成统计、GC 曲线与六框翻译仍按线性顺序计算 |

## 架构

```
浏览器（单页应用，无框架、无 CDN）
  public/index.html · styles.css · results.css · app.js
        │  fetch /api/*
        ▼
Express 服务（app.js）
  ├─ 路由与任务持久化   /api/analyze · /api/jobs/:id · /report/:id
  ├─ lib/analyzer.js   解析 · 组成 · ORF · 翻译 · 密码子 · 蛋白性质
  ├─ lib/bio-data.js   遗传密码 · 氨基酸性质 · 酶切位点 · 基序 · pKa · KD · Chou-Fasman
  ├─ lib/ncbi.js       E-utilities 抓取 · GenBank 解析 · 7 天缓存
  ├─ lib/report.js     可打印 HTML 报告（含 SVG 图表）
  └─ lib/pdf.js        Edge / Chrome 无头 PDF 渲染
        │
        ▼
data/  jobs/（任务 JSON）· cache/（NCBI 缓存）· reports/（PDF 缓存）
```

设计上的两个取舍：

- **不引入生物信息学库。** 序列解析、翻译、pI、疏水性全部自实现，代价是要自己保证正确性，收益是每个口径都能在源码里读到、在测试里锁住。
- **不引入前端框架。** 单文件 `public/app.js` 直接操作 DOM，避免构建步骤，让「下载即运行」成立；图表用本地打包的 Apache ECharts。

## API

服务默认仅监听 `127.0.0.1:3000`。

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/api/health` | 服务、版本、PDF 引擎与长度限制 |
| `GET` | `/api/examples` | 内置示例摘要 |
| `POST` | `/api/analyze` | 分析粘贴序列、登录号或内置示例 |
| `GET` | `/api/jobs` | 最近分析 |
| `GET` | `/api/jobs/:id` | 完整任务 JSON |
| `GET` | `/api/jobs/:id/report.pdf` | 生成 / 获取 PDF 报告 |
| `GET` | `/api/jobs/:id/report.html` | 下载独立 HTML 报告 |
| `GET` | `/api/jobs/:id/export.json` | 下载完整 JSON |
| `GET` | `/api/jobs/:id/sequence.fasta` | 下载规范化后的 FASTA |
| `GET` | `/report/:id` | 打开报告预览 |

`POST /api/analyze` 示例：

```json
{
  "mode": "sequence",
  "sequence": "ATGGAGGAGCCGCAGTCAGAT...",
  "sequenceType": "auto",
  "minOrfAa": 30,
  "startMode": "atg",
  "topology": "linear"
}
```

`topology` 取值 `linear` 或 `circular`，省略时按记录元数据判断（GenBank 的 topology 字段），都没有则按线性处理。

```json
{ "mode": "accession", "accession": "NM_000546.6" }
```

```json
{ "mode": "example", "exampleId": "tp53-dna" }
```

输入上限：核酸 **200,000 nt**，蛋白质 **100,000 aa**；请求体上限 3 MB。完整基因组等高通量场景不在本工具范围内。

## 测试

使用 Node 内置的 `node:test`，不引入第三方测试框架：

```bash
npm test          # 54 个用例
npm run check     # 逐文件语法检查
```

覆盖范围：

| 测试文件 | 覆盖内容 |
|---|---|
| `test/analyzer.test.js` | 解析与类型识别、FASTA 多记录、非法输入、GC 分母、GC skew、ORF 去重与双链坐标、起始密码子模式、六框长度、RNA 翻译、RSCU / GC3、EcoRI 位点、p53 分子量与 pI 回归、pI 电荷零点、疏水区阈值、二级结构归一化、基序坐标 |
| `test/report.test.js` | SHA-256 校验值、独立 HTML 文档、用户文本转义（XSS）、核酸与蛋白报告渲染 |
| `test/ncbi.test.js` | 登录号校验、蛋白与核酸库的路由判断 |
| `test/circular.test.js` | 环状拓扑：跨原点 ORF 的发现、坐标折回、副本去重、跨原点酶切位点、线性对照、蛋白质忽略拓扑参数 |

其中最有价值的一条是**回归测试**：给定 p53 全长蛋白（393 aa），分子量必须为 43,653.2 Da、pI 必须为 6.33。这两个值与 UniProt P04637 的参考数据一致，一旦算法被改坏会立即失败。

CI 在 GitHub Actions 上对 Node 18 / 20 / 22 运行 `npm run check` 与 `npm test`。

## 配置

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `3000` | 服务端口 |
| `HOST` | `127.0.0.1` | 监听地址；仅在明确需要局域网访问时改为 `0.0.0.0` |
| `NCBI_EMAIL` | 空 | 可选；按 NCBI 建议提供联系邮箱 |
| `PDF_BROWSER_PATH` | 自动检测 | 自定义 Edge / Chrome 可执行文件路径 |
| `OPEN_BROWSER` | 空 | 设为 `1` 时启动后自动打开浏览器（`start.bat` 已设置） |

例如自定义端口：

```bat
set PORT=3010
start.bat
```

## 数据与隐私

- 分析任务保存为 `data/jobs/*.json`，以便通过链接重新打开历史结果。
- NCBI 记录缓存在 `data/cache/`（7 天），生成的 PDF 缓存在 `data/reports/`。
- 可直接删除以上目录中的文件来清除本地记录；不要删除目录本身，服务会自动重建。
- 页面不加载第三方脚本、统计埋点或外部字体。图表、图标和字体均已本地化。
- 所有用户提供的文本在页面与报告中均进行 HTML 转义；服务端只访问固定 NCBI 接口，不接受任意 URL。
- 服务默认没有鉴权，仅监听本机回环地址。请不要把端口直接暴露到公网。

## 已知限制

- 环状序列的 ORF 与酶切位点已支持跨原点扫描，但 GC 曲线、六框翻译与密码子统计仍按线性顺序计算。
- 不处理剪接变体的外显子拼接；输入什么就分析什么。
- 蛋白性质不含信号肽、前体加工、二硫键与翻译后修饰的修正。
- 不提供多序列比对、系统发生树、结构预测或高通量批处理。
- PDF 依赖本机浏览器；在无图形界面的服务器上需要降级为打印导出。

## 贡献

欢迎提交 issue 与 PR，请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。涉及数值结果的改动必须在 PR 中说明口径变化。

## 第三方开源组件

图表与图标均来自开源项目，并已本地打包，不依赖 CDN：

- [Apache ECharts](https://github.com/apache/echarts) 5.6.0 — Apache-2.0
- [Lucide](https://github.com/lucide-icons/lucide) 0.468.0 — ISC
- [Manrope](https://github.com/sharanda/manrope) — SIL Open Font License 1.1
- [IBM Plex Mono](https://github.com/IBM/plex) — SIL Open Font License 1.1
- [Express](https://github.com/expressjs/express) — MIT

许可证文本见 `licenses/` 与 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。

## 许可证

本项目以 [MIT License](LICENSE) 发布。

## 免责声明

HelixLab 是序列层面的计算与可视化工具。结果不构成医学诊断、临床决策依据或实验验证；正式科研与临床场景应结合数据库、实验和人工审阅。
