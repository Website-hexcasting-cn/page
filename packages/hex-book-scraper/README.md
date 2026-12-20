# @hexcasting-cn/book-scraper

替代单纯依赖 `HexBug-data` 与 HTML 正则抠字的三层全量手册抓取管线。

## 数据管线规划

1. **Patchouli 原始数据层**：从模组仓库 / Release JAR 解析 `data/<ns>/patchouli_books/**` 与 `assets/<ns>/lang/{zh_cn,en_us}.json`，全量覆盖图案页与非图案章节（概念、Iota、事故、机制、物品/配方）。
2. **`hexdoc.toml` / `sitemap.json` 链接映射层**：读取真实 `book_url` 生成精确的外部手册直链与锚点。
3. **`HexBug-data` 合并输出层**：合并签名与社区多语言，输出 `public/pattern-data/patterns.json` 与 `public/pattern-data/book-entries.json`。
