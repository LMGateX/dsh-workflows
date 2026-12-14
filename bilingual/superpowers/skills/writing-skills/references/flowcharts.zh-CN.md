# Skill 中的流程图

本文是 superpowers:writing-skills 的一部分。

## 流程图的用法

```dot
digraph when_flowchart {
    "Need to show information?" [shape=diamond];
    "Decision where I might go wrong?" [shape=diamond];
    "Use markdown" [shape=box];
    "Small inline flowchart" [shape=box];

    "Need to show information?" -> "Decision where I might go wrong?" [label="yes"];
    "Decision where I might go wrong?" -> "Small inline flowchart" [label="yes"];
    "Decision where I might go wrong?" -> "Use markdown" [label="no"];
}
```

**仅在以下情况下使用流程图：**
- 决策点不直观
- 流程中有循环，你可能过早停止
- 需要判断“何时用 A，何时用 B”

**以下情况绝不要使用流程图：**
- 参考资料 → 表格、列表
- 代码示例 → Markdown 代码块
- 线性操作说明 → 有序列表
- 没有语义的标签（step1、helper2）

Graphviz 样式规则见本目录中的 `graphviz-conventions.dot`。

**为人类搭档绘图：** 使用 writing-skills 目录中的 `render-graphs.js` 将 Skill 的流程图渲染为 SVG。在该目录下运行：
```bash
node ./render-graphs.js ../some-skill           # Each diagram separately
node ./render-graphs.js ../some-skill --combine # All diagrams in one SVG
```
