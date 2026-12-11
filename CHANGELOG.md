# 更新日志

本项目的所有重要改动都记录在此文件中。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### 新增

- 环状拓扑支持：质粒、线粒体等环状分子的 ORF 扫描与限制性酶切位点分析可跨原点进行，命中会标记 wrapsOrigin，ORF 编号以 w 结尾。
- 界面「高级参数」新增序列拓扑选择（自动 / 线性 / 环状）；API 新增 	opology 字段。
- 新增 	est/circular.test.js（8 个用例），测试总数 46 → 54。

### 变更

- 报告中出现拓扑说明：环状扫描方法、以及 GC 曲线与六框翻译仍按线性顺序计算的边界。
- molecule 对象新增 isCircular，nalyzedAsLinear 改为表示「是否按线性分析」。
## [1.0.0] - 2026-11-15

### 新增

- 序列输入：纯序列、FASTA、文件导入，以及 NCBI Nucleotide / Protein 登录号检索（含 7 天本地缓存）。
- 序列类型自动识别：DNA / RNA / 蛋白质；明确拒绝同时含 T 与 U、含比对间隔符、FASTQ 等不支持的输入。
- 核酸分析：碱基组成、GC / AT 含量、GC skew、三档滑动窗口 GC 曲线、双链 ORF 扫描、六框翻译、密码子使用（RSCU / GC3）、19 种限制性内切酶位点。
- 蛋白质分析：氨基酸组成与性质分组、理论分子量、理论 pI、pH–电荷曲线、GRAVY、芳香性、脂肪族指数、摩尔吸光系数、Kyte–Doolittle 疏水性、Chou–Fasman 二级结构倾向、疏水候选区、线性基序扫描。
- 交互界面：可切换窗口的 GC 图、数据表视图、可点击 ORF 图、可搜索序列浏览器、六框切换、深浅主题。
- 报告交付：A4 PDF、独立 HTML、FASTA 与完整 JSON；报告含数据来源、登录号、生成时间、计算参数、方法、质量提示、解释限制与序列 SHA-256 校验值。
- 工程化：46 个基于 `node:test` 的单元测试、GitHub Actions 多版本 CI、MIT 许可证、贡献指南与安全策略。

### 说明

- 所有计算均为序列层面的一维启发式方法，不构成临床或实验结论。
- 环状序列按线性处理，不检测跨原点的 ORF 与酶切位点。
