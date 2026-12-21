# DeepSeek Harness 任务恢复设计

[体验交互原型](https://jianzhangaaw.github.io/projects/ai-pm/Demo.html) · [打开作品集](https://jianzhangaaw.github.io/projects/ai-pm/) · [完整报告](https://jianzhangaaw.github.io/projects/ai-pm/Case.pdf)

项目 07 的产品设计延伸。图片已生成但保存失败时，用户需要知道哪一步出了问题，以及再次操作是否会新增生成请求。

## 如何体验

1. 在“下载超时”场景点击“仅重试下载”，核对生成请求仍为一次，再检查预览。
2. 切换到“回执未知”，先查询原请求，再模拟回执到达。
3. 切换到“链接失效”，取消重新生成，观察请求次数是否保持不变。
4. 另有连续下载失败和本地文件冲突场景，可切换普通提示与分阶段提示。

## 设计资料

[产品需求文档](https://jianzhangaaw.github.io/projects/ai-pm/01-PRD.html) · [竞品分析](https://jianzhangaaw.github.io/projects/ai-pm/02-Comparison.html) · [用户调研](https://jianzhangaaw.github.io/projects/ai-pm/03-Research.html)

原型使用 HTML、CSS 与 JavaScript，浏览器打开仓库中的 `site/ai-pm/index.html` 即可离线运行。所有请求与文件均为模拟，用户研究基于公开文献，未开展一手访谈。
