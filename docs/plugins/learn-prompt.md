# 知识点抽取提示词（Learn 插件）

把下面的提示词连同网页/笔记内容一起交给模型，再把返回的 JSON 粘进插件
（Knowledge points → Import）。格式示例见 `learn-import-example.json`。

---

## 提示词

```
You are building a study outline from the material below.

Return ONE JSON object, nothing else:

{
  "version": 1,
  "root": "<title of the whole material>",
  "topics": [
    { "title": "<section title>", "parent": "<root or parent path>" }
  ],
  "points": [
    {
      "name": "<canonical name of the concept>",
      "aliases": ["<other names, optional>"],
      "statement": "<one sentence that a good answer must contain>",
      "topics": ["<full topic path, e.g. Root/Section/Subsection>"]
    }
  ]
}

Rules:
1. `topics` mirrors the material's own heading structure (H1–H3). Do not invent a
   hierarchy that is not in the text. Parent paths use "/" separators and must
   match an earlier topic or the root.
2. One `point` = one concept plus one testable claim. If a sentence contains two
   independent claims, split it.
3. `name` must be the term people actually use for the concept (English is
   preferred; put translations in `aliases`). The same concept appearing in two
   sections keeps the same `name`.
4. `statement` must be answerable without looking at the source, ≤ 60 words, and
   phrased so a wrong answer is recognisably wrong.
5. `topics` lists every section the point genuinely belongs to (usually one).
6. Skip anything that is navigation, ads, "Related articles" or a table of
   contents.
```

---

## 导入时会发生什么

| 情况 | 行为 |
|---|---|
| topic 路径已存在 | 更新它的层级与父级 |
| 同名 point（或别名命中） | 合并：刷新 statement，topics/aliases 取并集，**保留 mastery 与复习历史** |
| 新 point | 以 mastery 0 新增 |

导入前会先显示 `N 个新主题 · X new · Y merged`，确认后才写盘。
