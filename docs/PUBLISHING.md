# 发布到 GitHub / Gitee 的步骤

本仓库已经完成首次提交，历史干净（两个提交：初始版本与一处界面修复）。下面是把仓库发布为公开项目并交付链接的完整流程。

## 前置检查

```bash
cd D:\生物学大作业
npm test          # 46 个用例应全部通过
npm run check     # 语法检查应无输出错误
git log --oneline # 应看到 2 个提交
git status        # 应为 clean
```

## 方式一：GitHub

1. 登录 GitHub，右上角 **New repository**。
2. 仓库名填 `helixlab`，可见性选 **Public**。
3. **不要**勾选 “Add a README file”“Add .gitignore”“Choose a license”——本项目已有这些文件，勾选会造成冲突。
4. 创建后复制仓库地址，在本地执行：

```bash
cd D:\生物学大作业
git remote add origin https://github.com/<你的用户名>/helixlab.git
git push -u origin main
```

5. 若使用 SSH：

```bash
git remote add origin git@github.com:<你的用户名>/helixlab.git
git push -u origin main
```

6. 进入仓库 **Settings → General**，补充 Description：`本地优先的 DNA / RNA / 蛋白质序列分析工作台，零生物信息学依赖，输出可复现的 A4 报告`。
7. 在仓库首页右侧 About 区域添加 Topics：`bioinformatics`、`sequence-analysis`、`orf`、`protein`、`nodejs`、`local-first`、`visualization`。
8. 打开 **Actions** 标签页，确认 `CI` 工作流在 Node 18 / 20 / 22 上全部为绿色。若失败，先看日志中的 `npm ci` 或测试输出。

## 方式二：Gitee

1. 登录 Gitee，右上角 **+ → 新建仓库**。
2. 仓库名填 `helixlab`，开源，**不要**初始化 README。
3. 执行：

```bash
cd D:\生物学大作业
git remote add origin https://gitee.com/<你的用户名>/helixlab.git
git push -u origin main
```

4. 在仓库 **管理 → 仓库设置** 中补充简介与主题标签。
5. Gitee 的 CI 需要额外配置，若不配置，请在 README 中删掉与 CI 相关的表述，或保留 GitHub 镜像。

## 发布后必须做的两件事

1. **替换 README 中的占位地址。** 目前 `README.md` 的“快速开始”里写的是 `<repository-url>`，请替换成真实地址：

```bash
git clone https://github.com/<你的用户名>/helixlab.git
```

修改后提交并推送。

2. **验证仓库可公开访问。** 退出登录或用无痕窗口打开仓库地址，确认：
   - 页面能正常渲染 README 与两张预览图；
   - `LICENSE`、`CONTRIBUTING.md`、`SECURITY.md`、`CHANGELOG.md` 均可打开；
   - `test/` 目录下三个测试文件可见；
   - 点击 “Code → Download ZIP” 能下载。

## 交付链接时的注意事项

- 邮件正文中粘贴的是**仓库主页地址**（如 `https://github.com/xxx/helixlab`），不是某个具体文件的地址。
- 提交前用无痕窗口再打开一次，避免仓库仍是 Private 导致老师访问 404。
- 如果同时提交到 Gitee 与 GitHub，请在邮件中写明主仓库，另一个作为镜像。

## 可选：让仓库更完整

- 在 Releases 中打一个 `v1.0.0` 标签，附上简短说明；
- 在仓库 About 中勾选 “Releases”“Packages”；
- 如果导师或同学参与测试，可在 issue 中记录反馈与修复，形成可追溯的协作痕迹。
