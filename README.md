# AI 产品与软件工程作品集

南昌大学软件工程专业在读。这里收录 AI 产品设计案例、智能体工具链和课程项目。

**作者**：夏遂冬

**贡献范围**：01–04、06 为个人独立完成（数据处理、算法与模型实现、实验、文档）；05 是《软件项目管理实践》3 人小组作业，本人担任学生端负责人，负责学生资料、技能、经历、简历、投递五个模块的前后端，以及项目初始化阶段的登录跳转排查，企业端与管理端由组员完成，仓库中保留的是本人负责的部分与公共基础设施。

**在线版：** https://jianzhangaaw.github.io/projects/ （国内访问 GitHub 不稳时用这个）

**国内仓库：** https://gitee.com/jianzhangaaw/project （Gitee 镜像，访问 GitHub 慢或打不开时看这个；代码与本仓库同步）

站内的项目详情页在部署时由 `tools/build_site_docs.py` 从各项目 README 生成，点卡片直接看说明与截图，不跳转任何代码托管站。

三份 AI 产品文档页的验收工具、依赖与用法见 [`tools/site_checks/README.md`](tools/site_checks/README.md)。

每个目录下的 README 都写了「怎么跑」。

---

## AI 产品案例 · DeepSeek Harness 任务恢复

图片已生成，保存却超时。用户如何判断能否直接下载，什么时候需要重新生成？

[作品集首页](https://jianzhangaaw.github.io/projects/ai-pm/) · [交互原型](https://jianzhangaaw.github.io/projects/ai-pm/Demo.html) · [完整报告](site/ai-pm/Case.pdf)

| 交付物 | 设计内容 |
| --- | --- |
| [PRD](site/ai-pm/01-PRD.html) | 任务状态、优先级、4 条验收用例、恢复成功率 |
| [竞品分析](site/ai-pm/02-Comparison.html) | 基于文档比较 Claude Code、Codex CLI 和 DSH 图像插件 |
| [用户调研](site/ai-pm/03-Research.html) | 两项公开研究与后续访谈计划，尚未开展一手访谈 |
| [离线交互原型](site/ai-pm/index.html) | 下载后用浏览器打开，切换 5 种模拟异常和两版提示 |

![下载超时与恢复入口](site/ai-pm/preview.png)

本案例为项目 07 的独立产品方案，不代表已上线功能。原型不调用真实服务，不产生费用。

## 项目一览

### 01 · 智聘通 · 校园招聘简历平台

Spring Boot 3 + Vue 3 的全栈系统，学生 / 企业 / 管理员三种角色，覆盖投递、简历生成、审核、通知的完整闭环。1.4 万行代码，13 张表，Docker 一键起库。

<img src="projects/05-recruit-platform/docs/ui-student-jobs.png" width="720">

`Java 17` `Spring Boot 3.3` `MyBatis-Plus` `MySQL 8` `JWT` `Vue 3` `TypeScript` `Element Plus` `Docker`

[代码与说明 →](projects/05-recruit-platform/)

---

### 02 · MNIST 降维与可视化

五种降维算法（PCA / 随机投影 / LDA / 核 PCA / t-SNE）压到二维，用 trustworthiness、5-NN 准确率、类内类间距离比三个指标给出可复现的排序。t-SNE 在保留局部结构上碾压其他方法，随机投影三项垫底。

<img src="projects/01-mnist-dim-reduction/figures/fig_grid_compare.png" width="720">

`Python` `scikit-learn` `matplotlib`

[代码与说明 →](projects/01-mnist-dim-reduction/)

---

### 03 · 关联规则挖掘：三种算法手写实现

Apriori / DHP / FP-Growth 全部用标准库从零实现，用暴力枚举校验正确性。同一套代码在两种数据规模上给出相反结论——DHP 的哈希裁剪只在候选集膨胀时划算。

<img src="projects/02-association-rules/figures/fig08_support_time_compare.png" width="720">

`Python`（算法部分零第三方依赖）

[代码与说明 →](projects/02-association-rules/)

---

### 04 · Spaceship Titanic 预测

五类模型（逻辑回归 / kNN / LightGBM / MLP / TabPFN v2）在分层 5 折 × 3 种子的统一协议下评测。预处理全在 Pipeline 内，只用训练折拟合；排除了标签派生特征。

<img src="projects/04-spaceship-titanic/out/fig_metrics.png" width="720">

`Python` `scikit-learn` `LightGBM` `PyTorch` `TabPFN`

[代码与说明 →](projects/04-spaceship-titanic/)

---

### 05 · Titanic 数据预处理

从原始 CSV 到可直接建模的 21 列干净表：缺失填补、异常值判定、编码转换、共线性检验，每一步都有断言和产物。填补引入的系统性偏移如实写在结果里，而不是藏起来。

<img src="projects/03-titanic-preprocessing/out/fig1_missing.png" width="720">

`Python` `pandas` `scipy` `scikit-learn`

[代码与说明 →](projects/03-titanic-preprocessing/)

---

### 06 · 单词背诵助手（微信小程序）

基于艾宾浩斯遗忘曲线的背单词小程序：8 个页面、188 个 CET-4 词条、闪卡 / 拼写 / 听音三种学习模式，带复习调度与学习统计。记忆算法抽成纯函数模块，可在 Node 里单测。

<table>
<tr>
<td><img src="projects/06-word-memo-miniprogram/docs/mp-home.png" width="180"></td>
<td><img src="projects/06-word-memo-miniprogram/docs/mp-study.png" width="180"></td>
<td><img src="projects/06-word-memo-miniprogram/docs/mp-stats.png" width="180"></td>
</tr>
<tr>
<td align="center">首页 · 今日进度</td>
<td align="center">闪卡学习</td>
<td align="center">学习统计</td>
</tr>
</table>

`微信小程序` `WXML/WXSS` `JavaScript`

[代码与说明 →](projects/06-word-memo-miniprogram/) · 开发者工具实跑 + 静态校验 52 项全通过

---

### 07 · DeepSeek Harness 智能体工具链

为本地 Agent 运行环境开发插件与工具接入：Host 服务注册、客户端 UI 槽位、Unreal 编辑器 MCP 客户端，以及一套从运行日志和产物定位问题的排障方法。插件引擎与界面测试 222 项通过，MCP 客户端可独立验证工具列表。

![工具链三层结构示意](site/assets/shots/07-agent.jpg)

`DSH 插件` `Node.js` `MCP` `Python`

[代码与说明 →](projects/07-ai-agent-toolchain/) · 引擎 173 项 + 界面 49 项测试通过

---

## 环境

主力环境 Windows 11 + Python 3.14 + JDK 17 + Node 24 + Docker；各项目 README 里写了实测过的依赖版本。
