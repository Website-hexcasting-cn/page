# @hexcasting-cn/hex-editor

面向咒法学教程作者的**纯前端、零后端**网页编辑器（未来挂载至主站 `/editor` 路由，亦可独立抽离部署）。

## 核心特性规划

- **零后端 / 无账号数据库**：IndexedDB 自动保存多篇本地草稿，支持 `.md` 导入/导出、File System Access API 本地回写及 GitHub 网页新建文件快捷跳转。
- **同构实时预览**：直接消费 `@hexcasting-cn/hex-renderer`，确保编辑区预览与发布页 100% 一致。
- **咒法学写作辅助**：Frontmatter 表单头、`:pat[` 拼音/中英文/笔顺自动补全、复用六边形画板手绘插图、`:book[` 手册章节补全与实时语法校验（Lint）。
