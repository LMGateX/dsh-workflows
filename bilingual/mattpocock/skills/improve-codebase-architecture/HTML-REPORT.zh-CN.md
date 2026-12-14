# HTML 报告格式

架构审查结果以单个独立完整的 HTML 文件呈现，存放在操作系统的临时目录中。Tailwind 和 Mermaid 都从 CDN 加载。Mermaid 能可靠地绘制图结构示意图；更有出版物插图风格的视觉元素（体量图、剖面图）则用手写的 div 和内联 SVG 实现。两者搭配使用：不要什么都靠 Mermaid，否则很快就会显得千篇一律。

## 骨架

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Architecture review for {{repo name}}</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <script type="module">
      import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
      mermaid.initialize({ startOnLoad: true, theme: "neutral", securityLevel: "loose" });
    </script>
    <style>
      /* small custom layer for things Tailwind doesn't cover cleanly:
         dashed seam lines, hand-drawn-feeling arrow heads, etc. */
      .seam { stroke-dasharray: 4 4; }
      .leak { stroke: #dc2626; }
      .deep { background: linear-gradient(135deg, #0f172a, #1e293b); }
    </style>
  </head>
  <body class="bg-stone-50 text-slate-900 font-sans">
    <main class="max-w-5xl mx-auto px-6 py-12 space-y-12">
      <header>...</header>
      <section id="candidates" class="space-y-10">...</section>
      <section id="top-recommendation">...</section>
    </main>
  </body>
</html>
```

## 页眉

仓库名、日期和简明图例：实线框 = 模块，虚线 = 接缝，红箭头 = 泄漏，深色粗线框 = 深模块。不要写引言。直接进入候选方案。

## 候选方案卡片

让图表承担主要的说明任务。文字要少而直白，直接使用术语表（来自 `/codebase-design` Skill）中的词，不必特意介绍。

每个候选方案用一个 `<article>`：

- **标题**：简短，点明深化方式（例如“合并 Order 受理流水线”）。
- **徽章行**：推荐程度（`Strong` = 翠绿，`Worth exploring` = 琥珀黄，`Speculative` = 石板灰），再加一个依赖类别标签（`in-process`、`local-substitutable`、`ports & adapters`、`mock`）。
- **文件**：等宽字体列表，`font-mono text-sm`。
- **改动前 / 改动后示意图**：卡片的核心。分两列并排展示。见下方模式。
- **问题**：一句话。痛点在哪。
- **解决方案**：一句话。改什么。
- **收益**：分条列出，每条不超过 6 个词。例如“测试只针对一个接口”、“定价逻辑不再泄漏”、“删除 4 个浅包装器”。
- **ADR 提示框**（如适用）：浅琥珀色框中放一行文字。

不要整段解释。如果一张图需要一段文字才能看懂，就重画。

## 绘图模式

选择适合候选方案的模式。混合使用。不要让每张图都长得一样。多样性本身就是目的之一。

### Mermaid 关系图（绘制依赖关系 / 调用流程的主力）

当你想说的是“X 调用 Y，Y 又调用 Z，看看有多乱”时，用 Mermaid 的 `flowchart` 或 `graph`。把它放进用 Tailwind 设置样式的卡片中，以免显得突兀。用 classDef 设置样式，把表示泄漏的边标红，把深模块设为深色。要表现“改动前：往返 6 次；改动后：1 次”，时序图很合适。

```html
<div class="rounded-lg border border-slate-200 bg-white p-4">
  <pre class="mermaid">
    flowchart LR
      A[OrderHandler] --> B[OrderValidator]
      B --> C[OrderRepo]
      C -.leak.-> D[PricingClient]
      classDef leak stroke:#dc2626,stroke-width:2px;
      class C,D leak
  </pre>
</div>
```

### 手绘方框和箭头（当 Mermaid 的布局不合心意时）

用带边框和标签的 `<div>` 表示模块。用内联 SVG 的 `<line>` 或 `<path>` 元素表示箭头，在相对定位的容器上方对其进行绝对定位。如果想让“改动后”的图呈现为一个粗边框的深模块，内部细节灰显，就用这种方式，因为 Mermaid 画不出恰当的视觉分量。

### 剖面图（适合展示层层堆叠的浅结构）

将水平色带（`h-12 border-l-4`）上下堆叠，展示一次调用经过的各层。改动前：6 个薄层，每层都没做什么。改动后：1 条厚色带，标注合并后的职责。

### 体量图（适合展示“接口与实现一样宽”）

每个模块用两个矩形：一个表示接口的表面积，一个表示实现。改动前：接口矩形几乎与实现矩形一样高（浅）。改动后：接口矩形矮，实现矩形高（深）。

### 调用图折叠

改动前：用嵌套方框展示函数调用树。改动后：同一棵树折叠为一个方框，已转为内部调用的部分在框内淡化显示。

## 样式指南

- 偏向出版物排版，而非企业仪表盘。充分留白。标题可选衬线字体（`font-serif` 与 stone/slate 色系很搭）。
- 克制用色：一种强调色（翠绿或靛蓝），另用红色表示泄漏、琥珀黄色表示警告。
- 图高控制在约 320px，让前后对比图能舒适地并排展示，无须滚动。
- 图中的模块标签用 `text-xs uppercase tracking-wider`，让它们看起来像示意图标注，而不是界面元素。
- 脚本仅限 Tailwind CDN 脚本和 Mermaid ESM 导入。除此之外，报告完全静态：没有应用代码，除 Mermaid 自身渲染外没有任何交互。

## 首选建议部分

一张较大的卡片。候选方案名称、一句话说明理由、指向对应卡片的锚点链接。仅此而已。

## 语气

用浅显简洁的英语，但架构相关的名词和动词直接取自 `/codebase-design` Skill。不能为了简短而偏离术语。

**严格使用以下词语：** module（模块）、interface（接口）、implementation（实现）、depth（深度）、deep（深）、shallow（浅）、seam（接缝）、adapter（适配器）、leverage（杠杆效应）、locality（局部性）。

**绝不替换为：** component、service、unit（代指 module）· API、signature（代指 interface）· boundary（代指 seam）· layer、wrapper（本意是 module 时用来代指 module）。

**符合这一风格的措辞：**

- “Order 受理模块很浅：接口几乎和实现一样复杂。”
- “定价逻辑跨接缝泄漏。”
- “深化：一个接口，一处测试。”
- “两个适配器让这条接缝有了存在的理由：生产环境用 HTTP，测试用内存实现。”

**收益条目**用术语表中的词点明收获：*“局部性：缺陷集中在一个模块中”*、*“杠杆效应：一个接口，N 个调用点”*、*“接口缩小；实现吸收包装器”*。不要写*“更易维护”*或*“代码更整洁”*，因为这些说法不在术语表里，也没有提供值得占用篇幅的信息。

不要含糊其词，不要铺垫，不要说“值得注意的是……”。能列成条目的句子就列成条目。能删的条目就删掉。如果某个词不在 `/codebase-design` 的术语表中，先从表里找合适的词，再考虑造新词。
