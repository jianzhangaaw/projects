# 站点文档验收工具

`site/ai-pm/01-PRD.html`、`02-Comparison.html`、`03-Research.html` 这三份与原始 PDF 对应的网页，改版后可以用这里的脚本验收。脚本不写站点文件，只读页面、PDF 与 git；所有参数都从本目录的 `targets.json` 读取。

页面运行时用的 [docs.css](../../site/ai-pm/docs.css) 和 [docs.js](../../site/ai-pm/docs.js) 仍然留在 `site/ai-pm/`，由页面直接加载，不能搬进 `tools/`。这里放的是对目录高亮、响应式布局和文案的自动验收。

## 依赖

- **Node 22+**：`cdp_check.mjs` 与 `verify_live.mjs` 用到内置的 `fetch` / `WebSocket`，不需要 `npm install`。
- **Chrome / Chromium / Edge**：供 `cdp_check.mjs` 以无头模式打开本地页面。脚本会自动找 Windows / macOS / Linux 的常见安装位置；找不到时用 `--chrome <路径>` 或环境变量 `CHROME_PATH` 指定。
- **Python 3.10+ 与 pypdf**：只有 `verify_content.py` 需要，用于提取原 PDF 文字：`python -m pip install -r tools/site_checks/requirements.txt`。
- **git**：`verify_live.mjs` 用 `git show HEAD:site/…` 取已提交版本与线上比较。
- 本地页面底部的“项目说明”链接指向部署时生成的 `site/projects/08-agent-recovery.html`。**新克隆的仓库先构建一次**，否则浏览器验收会把这条本地链接判成 404：

```powershell
python -m pip install -r tools/site_checks/requirements.txt "markdown>=3.5,<4"
python tools/build_site_docs.py
```

`site/projects/` 被 `.gitignore` 忽略，不需要提交；线上那份由 Pages 工作流生成。下面的命令都在仓库根目录运行，Windows PowerShell、macOS 与 Linux 同理。

## 三条命令

```powershell
# 1. 真实浏览器：本地临时静态服务器 + 无头 Chrome，自动开关，无需手工起端口
node tools/site_checks/cdp_check.mjs

# 2. 内容：逐句核对原始 PDF 与网页，并核对章节、目录、表格行数
python tools/site_checks/verify_content.py

# 3. 部署后：推送并等 Pages 工作流成功后，核对线上内容与链接
node tools/site_checks/verify_live.mjs
```

三条命令都是退出码 `0` = 通过，`1` = 有检查未通过并在输出里列出失败项。`verify_content.py` 缺少 `pypdf` 时退出码为 `2`。

## 各自检查什么

**`cdp_check.mjs`** 读取 `targets.json` 里的三份文档和首页：

- 在 `1440 / 1024 / 768 / 390 / 360 / 320` 六个宽度检查 `document.scrollWidth <= innerWidth`，并找出任何伸出视口右边的可见元素；同时查重复 `id`、失效的页内锚点、加载失败的图片、浏览器控制台错误。
- 核对每份文档的 `h1`、章节数、目录链接（顺序要与章节 `id` 一致）、每张表的数据行数；核对 `docs.css` / `docs.js` 已加载；核对断点是否生效：宽度 `> 1040` 时目录 sticky、`<= 820` 时表格变成逐条卡片。
- 逐个点六个目录项（等平滑滚动结束），检查 `.is-active` / `aria-current="location"`；再不带 hash 滚动到文末与文首，检查“高亮最后一节 / 回顶部不高亮”。
- 禁用页面 JavaScript 后重开三页：正文、目录链接、PDF 回退链接必须仍是 HTML 可见可用。
- 逐条 `GET` 本地链接，不只看 `href` 写没写；并确认首页三张卡片指向三份 HTML，不再直接指向三份 PDF。

```powershell
# 可选：把全页截图和详细 JSON 写到仓库外（截图只在 targets.json 标了 screenshot 的视口生成）
node tools/site_checks/cdp_check.mjs --screenshots ..\shots --report ..\report.json
```

`--screenshots <dir>` 会写入 `prd-1440.png` 这类文件；不传时不产生图片或报告。`--root <dir>` 可指向别的仓库根目录。

**`verify_content.py`** 用 `pypdf` 从三份原 PDF 提取文字，去掉页眉页脚后按句切分，规范化全半角和空白，逐句检查是否出现在网页可见文本里（比较时跳过仅作装饰的章节编号，以及隐藏的表格 `caption`）。同时核对每页 `h1`、章节数、目录项数、表格数据行数。`targets.json` 中每份文档的 `rewrites` 是**已登记的有意改文**：这里登记的三处来自 2026-12 改版（“三个容易混淆的动作”实际只列了两项，去掉数量词；“下一页的任务走查”改成“后文的同题走查”；状态徽标里的间隔点改成逗号）。其他任何原文句子对不上都会判失败。

```powershell
python tools/site_checks/verify_content.py --report ..\content-check.txt
```

**`verify_live.mjs`** 在推送且 Pages 部署完成后运行：把线上三份 HTML 文档、首页与共享资源，和 `git show HEAD:site/…` 的字节对齐；核对线上 HTML 的 `h1`；确认原三份 PDF 仍返回 200 且魔数是 `%PDF-`；核对首页与部署时生成的 `projects/08-agent-recovery.html` 都指向 HTML 版设计资料。它在部署尚未完成时会失败，等 Pages 工作流完成后再跑即可。

## 改版时改哪里

- **新增 / 删除文档或调整章节、表格**：编辑 `targets.json` 的 `docs`（`html`、`pdf`、`h1`、`sections`、`toc_items`、`table_rows`、`rewrites` 均为相对 `site/` 的路径或结构期望）；其它只想查布局的页面放 `extra_pages`。两张检查脚本共用这一份配置。
- **有意改文**：在 `verify_content.py` 用的 `targets.json` `rewrites` 里登记 `[原文, 新文]`；不要让脚本替改文打掩护。
- **改宽度断点**：同步改 `site/ai-pm/docs.css` 与 `cdp_check.mjs` 里对 `tocPosition` / 表格 `display` 的断点断言。

当前这些脚本是仓库里的独立验收工具，没有加入 `.github/workflows/`（`ci.yml` 的 `site` job 仍只做构建）；这样跑浏览器验收的人可以自由选择本机 Chrome 路径，也不把部署门禁绑在一个无头浏览器上。
