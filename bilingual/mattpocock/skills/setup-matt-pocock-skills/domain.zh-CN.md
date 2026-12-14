# 领域文档

工程类 Skill 在探索代码库时应如何使用本仓库的领域文档。

## 探索前先阅读以下内容

- 仓库根目录的 **`GLOSSARY.md`**，或者
- 如果仓库根目录存在 **`GLOSSARY-MAP.md`**，就阅读它：它为每个上下文指向一份 `GLOSSARY.md`。阅读与当前主题相关的每一份术语表。
- **`docs/adr/`**：阅读涉及即将开展工作的领域的 ADR。对于多上下文仓库，还要检查 `src/<context>/docs/adr/` 中是否有仅适用于该上下文的决策。

如果其中任何文件不存在，**直接继续，不必说明**。不要指出文件缺失，也不要建议预先创建。只有在术语或决策真正确定时，`/domain-modeling` Skill（通过 `/grill-with-docs` 和 `/improve-codebase-architecture` 调用）才会按需创建它们。

## 文件结构

单上下文仓库（大多数仓库）：

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-event-sourced-orders.md
│   └── 0002-postgres-for-write-model.md
└── src/
```

多上下文仓库（根目录有 `GLOSSARY-MAP.md`）：

```
/
├── GLOSSARY-MAP.md
├── docs/adr/                          ← 全系统决策
└── src/
    ├── ordering/
    │   ├── GLOSSARY.md
    │   └── docs/adr/                  ← 特定上下文的决策
    └── billing/
        ├── GLOSSARY.md
        └── docs/adr/
```

## 使用术语表中的词汇

输出中提到领域概念时（例如在议题标题、重构提案、假设或测试名称中），使用 `GLOSSARY.md` 定义的术语。不要改用术语表明确要求避免的同义词。

如果所需概念尚未收录在术语表中，这就是一个信号：要么你在自创项目中不用的说法（请重新考虑），要么术语表确有遗漏（记下来，供 `/domain-modeling` 处理）。

## 指出与 ADR 的冲突

如果输出与现有 ADR 矛盾，明确指出，不要悄悄覆盖原决策：

> _与 ADR-0007（采用事件溯源的订单）冲突，但值得重新讨论，因为……_
