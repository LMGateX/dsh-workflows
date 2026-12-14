# Skill 编写最佳实践

> 学习如何编写有效的 Skill，让智能体能发现并顺利使用它们。

好的 Skill 简洁、结构清晰，并经过实际使用检验。本指南从编写时需要作出的具体选择入手，帮助你编写智能体能发现并有效使用的 Skill。

要了解 Skill 工作原理的背景知识，请参阅 [Skill 概览](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview)。

## 核心原则

### 简洁是关键

[上下文窗口](https://platform.claude.com/docs/en/build-with-claude/context-windows)是公共资源。你的 Skill 与智能体需要了解的其他所有内容共用上下文窗口，包括：

* 系统提示词
* 对话历史
* 其他 Skill 的元数据
* 你的实际请求

Skill 中的 token 并非每个都会立即产生成本。启动时只会预加载所有 Skill 的元数据（名称和描述）。智能体只在某个 Skill 与任务相关时才读取 SKILL.md，也只在需要时才读取其他文件。不过，保持 SKILL.md 简洁依然很重要：一旦智能体加载了它，每个 token 都会与对话历史和其他上下文争夺空间。

**默认假设**：智能体已经很聪明了

只补充智能体尚未掌握的上下文。逐条审视信息：

* “智能体真的需要这段解释吗？”
* “我能否假设智能体已经知道这一点？”
* “这段话值得花这么多 token 吗？”

**好例子：简洁**（约 50 个 token）：

````markdown  theme={null}
## 提取 PDF 文本

使用 pdfplumber 提取文本：

```python
import pdfplumber

with pdfplumber.open("file.pdf") as pdf:
    text = pdf.pages[0].extract_text()
```
````

**反例：过于啰唆**（约 150 个 token）：

```markdown  theme={null}
## 提取 PDF 文本

PDF（便携式文档格式）是一种常见的文件格式，可以包含
文本、图像和其他内容。要从 PDF 中提取文本，你需要
使用一个库。有很多库可用于处理 PDF，但我们
推荐 pdfplumber，因为它易于使用，而且在大多数情况下表现良好。
首先，你需要用 pip 安装它。然后就可以使用下面的代码……
```

简洁版假设智能体知道什么是 PDF，也了解库的工作原理。

### 设定合适的自由度

根据任务的易错程度和变化幅度，决定指令应具体到什么程度。

**高自由度**（文字指令）：

适用情况：

* 多种做法都可行
* 需要根据上下文作决定
* 靠经验法则指引做法

示例：

```markdown  theme={null}
## 代码审查流程

1. 分析代码的结构和组织方式
2. 检查潜在的缺陷或边界情况
3. 提出改善可读性和可维护性的建议
4. 核实是否遵循项目约定
```

**中等自由度**（伪代码或带参数的脚本）：

适用情况：

* 有首选模式
* 允许一定程度的变化
* 配置会影响行为

示例：

````markdown  theme={null}
## 生成报告

使用此模板并按需定制：

```python
def generate_report(data, format="markdown", include_charts=True):
    # Process data
    # Generate output in specified format
    # Optionally include visualizations
```
````

**低自由度**（指定脚本，参数很少或没有参数）：

适用情况：

* 操作很容易出错，稍有不慎就会失败
* 一致性至关重要
* 必须遵循特定顺序

示例：

````markdown  theme={null}
## 数据库迁移

严格按以下方式运行脚本：

```bash
python scripts/migrate.py --verify --backup
```

不得修改命令或添加其他标志。
````

**类比**：把智能体想象成一个正在探路的机器人：

* **两侧都是悬崖的窄桥**：只有一条安全的前进路线。给出具体的防护措施和精确的指令（低自由度）。例如，必须严格按顺序执行的数据库迁移。
* **没有危险的开阔地**：许多路径都能通向成功。指出大致方向，相信智能体能找到最佳路线（高自由度）。例如，最佳做法取决于上下文的代码审查。

### 用你计划使用的所有模型进行测试

Skill 是对模型能力的补充，因此效果取决于底层模型。要用你计划搭配该 Skill 的所有模型进行测试。

**针对不同模型的测试要点**：

* **Claude Haiku**（快速、经济）：Skill 提供的指导是否足够？
* **Claude Sonnet**（均衡）：Skill 是否清晰、高效？
* **Claude Opus**（推理能力强）：Skill 是否避免了过度解释？

对 Opus 完全适用的内容，换成 Haiku 可能需要补充细节。如果打算让多个模型使用同一个 Skill，尽量写出对所有这些模型都有效的指令。

## Skill 结构

<Note>
  **YAML 前置元数据（Frontmatter）**：SKILL.md 的前置元数据要求包含两个字段：

  * `name` - 便于人阅读的 Skill 名称（最多 64 个字符）
  * `description` - 用一行说明 Skill 的作用和使用时机（最多 1024 个字符）

  有关 Skill 结构的完整细节，请参阅 [Skill 概览](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#skill-structure)。
</Note>

### 命名约定

使用一致的命名模式，方便引用和讨论 Skill。建议用**动名词形式**（动词 + -ing）为 Skill 命名，因为这样能清楚描述 Skill 所支持的活动或提供的能力。

**好的命名示例（动名词形式）**：

* “Processing PDFs”（处理 PDF）
* “Analyzing spreadsheets”（分析电子表格）
* “Managing databases”（管理数据库）
* “Testing code”（测试代码）
* “Writing documentation”（编写文档）

**其他可接受的形式**：

* 名词短语：“PDF Processing”（PDF 处理）、“Spreadsheet Analysis”（电子表格分析）
* 以动作为导向：“Process PDFs”（处理 PDF）、“Analyze Spreadsheets”（分析电子表格）

**避免**：

* 名称含糊：“Helper”（助手）、“Utils”（实用程序）、“Tools”（工具）
* 过于笼统：“Documents”（文档）、“Data”（数据）、“Files”（文件）
* 在同一组 Skill 中采用不一致的命名模式

命名一致有助于：

* 在文档和对话中引用 Skill
* 一眼看出 Skill 的作用
* 组织和搜索多个 Skill
* 维护专业且风格统一的 Skill 库

### 编写有效的描述

智能体借助 `description` 字段发现 Skill。该字段应同时说明 Skill 的作用和使用时机。

<Warning>
  **始终使用第三人称**。描述会注入系统提示词，叙述视角不一致可能导致智能体难以发现 Skill。

  * **推荐：**“处理 Excel 文件并生成报告”
  * **避免：**“我可以帮你处理 Excel 文件”
  * **避免：**“你可以用它处理 Excel 文件”
</Warning>

**措辞具体，包含关键词**。既要说明 Skill 的作用，也要说明触发使用的具体条件或情境。

每个 Skill 有且仅有一个描述字段。描述对选择 Skill 至关重要：智能体靠它从可能超过 100 个可用的 Skill 中选出合适的那个。描述必须足够详细，让智能体知道何时选择这个 Skill；实现细节则由 SKILL.md 的其余部分提供。

有效示例：

**PDF 处理 Skill：**

```yaml  theme={null}
description: 从 PDF 文件中提取文本和表格、填写表单、合并文档。处理 PDF 文件时，或用户提及 PDF、表单或文档内容提取时使用。
```

**Excel 分析 Skill：**

```yaml  theme={null}
description: 分析 Excel 电子表格、创建数据透视表、生成图表。分析 Excel 文件、电子表格、表格数据或 .xlsx 文件时使用。
```

**Git 提交助手 Skill：**

```yaml  theme={null}
description: 通过分析 git 差异生成能说明变更内容的提交消息。用户请求协助撰写提交消息或审查已暂存的变更时使用。
```

避免以下这类含糊的描述：

```yaml  theme={null}
description: 帮忙处理文档
```

```yaml  theme={null}
description: 处理数据
```

```yaml  theme={null}
description: 对文件做些操作
```

### 渐进式披露模式

SKILL.md 提供概览，像入门指南的目录一样，按需引导智能体查阅详细资料。有关渐进式披露的工作原理，请参阅概览中的 [Skill 如何运作](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#how-skills-work)。

**实用建议：**

* 为获得最佳性能，确保 SKILL.md 正文少于 500 行
* 接近这一上限时，将内容拆分到不同文件中
* 使用以下模式有效组织指令、代码和资源

#### 图解：从简单到复杂

最基本的 Skill 起初只有一个 SKILL.md 文件，其中包含元数据和指令：

<img src="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=87782ff239b297d9a9e8e1b72ed72db9" alt="简单的 SKILL.md 文件，展示 YAML 前置元数据和 Markdown 正文" data-og-width="2048" width="2048" data-og-height="1153" height="1153" data-path="images/agent-skills-simple-file.png" data-optimize="true" data-opv="3" srcset="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=280&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=c61cc33b6f5855809907f7fda94cd80e 280w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=560&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=90d2c0c1c76b36e8d485f49e0810dbfd 560w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=840&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=ad17d231ac7b0bea7e5b4d58fb4aeabb 840w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=1100&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=f5d0a7a3c668435bb0aee9a3a8f8c329 1100w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=1650&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=0e927c1af9de5799cfe557d12249f6e6 1650w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=2500&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=46bbb1a51dd4c8202a470ac8c80a893d 2500w" />

随着 Skill 的扩展，可以将其他内容一起打包，智能体只在需要时才加载它们：

<img src="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=a5e0aa41e3d53985a7e3e43668a33ea3" alt="将 reference.md 和 forms.md 等额外的参考文件一起打包。" data-og-width="2048" width="2048" data-og-height="1327" height="1327" data-path="images/agent-skills-bundling-content.png" data-optimize="true" data-opv="3" srcset="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=280&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=f8a0e73783e99b4a643d79eac86b70a2 280w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=560&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=dc510a2a9d3f14359416b706f067904a 560w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=840&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=82cd6286c966303f7dd914c28170e385 840w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=1100&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=56f3be36c77e4fe4b523df209a6824c6 1100w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=1650&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=d22b5161b2075656417d56f41a74f3dd 1650w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=2500&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=3dd4bdd6850ffcc96c6c45fcb0acd6eb 2500w" />

完整的 Skill 目录结构可能如下：

```
pdf/
├── SKILL.md              # 主要指令（触发时加载）
├── FORMS.md              # 表单填写指南（按需加载）
├── reference.md          # API 参考（按需加载）
├── examples.md           # 使用示例（按需加载）
└── scripts/
    ├── analyze_form.py   # 工具脚本（执行而不加载）
    ├── fill_form.py      # 表单填写脚本
    └── validate.py       # 校验脚本
```

#### 模式 1：附参考资料的概要指南

````markdown  theme={null}
---
name: PDF Processing
description: 从 PDF 文件中提取文本和表格、填写表单、合并文档。处理 PDF 文件时，或用户提及 PDF、表单或文档内容提取时使用。
---

# PDF 处理

## 快速入门

使用 pdfplumber 提取文本：
```python
import pdfplumber
with pdfplumber.open("file.pdf") as pdf:
    text = pdf.pages[0].extract_text()
```

## 高级功能

**填写表单**：完整指南见 [FORMS.md](FORMS.md)
**API 参考**：所有方法见 [REFERENCE.md](REFERENCE.md)
**示例**：常见模式见 [EXAMPLES.md](EXAMPLES.md)
````

智能体只在需要时才加载 FORMS.md、REFERENCE.md 或 EXAMPLES.md。

#### 模式 2：按领域组织

如果 Skill 涉及多个领域，请按领域组织内容，以免加载无关的上下文。用户询问销售指标时，智能体只需读取销售相关的数据结构，无需读取财务或营销数据。这样既能降低 token 用量，又能让上下文聚焦于当前问题。

```
bigquery-skill/
├── SKILL.md（概览与导航）
└── reference/
    ├── finance.md（收入、计费指标）
    ├── sales.md（商机、销售管线）
    ├── product.md（API 使用情况、功能）
    └── marketing.md（营销活动、归因）
```

````markdown SKILL.md theme={null}
# BigQuery 数据分析

## 可用数据集

**财务**：收入、ARR、计费 → 见 [reference/finance.md](reference/finance.md)
**销售**：商机、销售管线、客户 → 见 [reference/sales.md](reference/sales.md)
**产品**：API 使用情况、功能、采用情况 → 见 [reference/product.md](reference/product.md)
**营销**：营销活动、归因、电子邮件 → 见 [reference/marketing.md](reference/marketing.md)

## 快速搜索

使用 grep 查找具体指标：

```bash
grep -i "revenue" reference/finance.md
grep -i "pipeline" reference/sales.md
grep -i "api usage" reference/product.md
```
````

#### 模式 3：按条件提供细节

展示基本内容，提供指向进阶内容的链接：

```markdown  theme={null}
# DOCX 处理

## 创建文档

新建文档时使用 docx-js。参见 [DOCX-JS.md](DOCX-JS.md)。

## 编辑文档

简单编辑可直接修改 XML。

**需要跟踪修订时**：参见 [REDLINING.md](REDLINING.md)
**需要了解 OOXML 细节时**：参见 [OOXML.md](OOXML.md)
```

智能体只在用户需要这些功能时才读取 REDLINING.md 或 OOXML.md。

### 避免引用嵌套过深

如果一个文件由另一个已被引用的文件间接引用，智能体可能只会读取它的一部分。遇到嵌套引用时，智能体可能用 `head -100` 之类的命令预览内容，而不是通读整个文件，导致获取的信息不完整。

**从 SKILL.md 出发，引用深度只保留一层**。所有参考文件都应从 SKILL.md 直接链接，以确保智能体在需要时读取完整文件。

**反例：嵌套过深**：

```markdown  theme={null}
# SKILL.md
参见 [advanced.md](advanced.md)……

# advanced.md
参见 [details.md](details.md)……

# details.md
这里才是实际的信息……
```

**好例子：只有一层**：

```markdown  theme={null}
# SKILL.md

**基本用法**：[SKILL.md 中的指令]
**高级功能**：参见 [advanced.md](advanced.md)
**API 参考**：参见 [reference.md](reference.md)
**示例**：参见 [examples.md](examples.md)
```

### 用目录组织较长的参考文件

参考文件超过 100 行时，在开头添加目录。这样即使智能体只读取一部分来预览，也能看到可用信息的全部范围。

**示例**：

```markdown  theme={null}
# API 参考

## 目录
- 身份验证和设置
- 核心方法（创建、读取、更新、删除）
- 高级功能（批量操作、Webhook）
- 错误处理模式
- 代码示例

## 身份验证和设置
...

## 核心方法
...
```

之后，智能体可以按需读取完整文件或跳转到特定章节。

这种基于文件系统的架构如何实现渐进式披露，详见下方进阶部分的[运行环境](#runtime-environment)一节。

## 工作流与反馈循环

### 用工作流处理复杂任务

把复杂操作分解为清晰、有序的步骤。对于特别复杂的工作流，提供一份检查清单，让智能体能将其复制到回复中，并随进度逐项勾选。

**示例 1：研究资料综合分析工作流**（适用于不含代码的 Skill）：

````markdown  theme={null}
## 研究资料综合分析工作流

复制以下检查清单并跟踪进度：

```
研究进度：
- [ ] 第 1 步：通读所有来源文档
- [ ] 第 2 步：识别关键主题
- [ ] 第 3 步：交叉核对论断
- [ ] 第 4 步：撰写结构化摘要
- [ ] 第 5 步：核验引用
```

**第 1 步：通读所有来源文档**

逐一查阅 `sources/` 目录中的文档。记下主要论点和支持证据。

**第 2 步：识别关键主题**

找出不同来源之间的共同规律。哪些主题反复出现？各来源在哪些方面意见一致或存在分歧？

**第 3 步：交叉核对论断**

逐一核实每个主要论断是否出现在原始资料中。记下每个观点由哪个来源支持。

**第 4 步：撰写结构化摘要**

按主题组织研究结果。包括：
- 主要论断
- 来自原始资料的支持证据
- 相互冲突的观点（如有）

**第 5 步：核验引用**

检查每个论断是否引用了正确的来源文档。如果引用不完整，返回第 3 步。
````

这个示例展示了如何将工作流用于不需要代码的分析任务。检查清单模式适用于任何包含多个步骤的复杂流程。

**示例 2：PDF 表单填写工作流**（适用于含代码的 Skill）：

````markdown  theme={null}
## PDF 表单填写工作流

复制以下检查清单，每完成一项就打勾：

```
任务进度：
- [ ] 第 1 步：分析表单（运行 analyze_form.py）
- [ ] 第 2 步：创建字段映射（编辑 fields.json）
- [ ] 第 3 步：校验映射（运行 validate_fields.py）
- [ ] 第 4 步：填写表单（运行 fill_form.py）
- [ ] 第 5 步：核验输出（运行 verify_output.py）
```

**第 1 步：分析表单**

运行：`python scripts/analyze_form.py input.pdf`

这会提取表单字段及其位置，并保存到 `fields.json`。

**第 2 步：创建字段映射**

编辑 `fields.json`，为每个字段添加值。

**第 3 步：校验映射**

运行：`python scripts/validate_fields.py fields.json`

修正所有校验错误后再继续。

**第 4 步：填写表单**

运行：`python scripts/fill_form.py input.pdf fields.json output.pdf`

**第 5 步：核验输出**

运行：`python scripts/verify_output.py output.pdf`

如果核验失败，返回第 2 步。
````

清晰的步骤能防止智能体跳过关键校验。检查清单能帮助你和智能体跟踪多步骤工作流的进度。

### 实现反馈循环

**常见模式**：运行校验程序 → 修正错误 → 重复

这种模式能显著提高输出质量。

**示例 1：遵循风格指南**（适用于不含代码的 Skill）：

```markdown  theme={null}
## 内容审查流程

1. 按 STYLE_GUIDE.md 的指导原则起草内容
2. 对照检查清单进行审查：
   - 检查术语是否一致
   - 核实示例是否符合标准格式
   - 确认所有必需的章节都已包含在内
3. 如果发现问题：
   - 记录每个问题并注明具体章节
   - 修改内容
   - 再次对照清单检查
4. 只有在满足全部要求后才能继续
5. 定稿并保存文档
```

这里展示的是用参考文档而非脚本实现校验循环的模式。“校验程序”是 STYLE\_GUIDE.md，智能体通过阅读和比对来执行检查。

**示例 2：文档编辑流程**（适用于含代码的 Skill）：

```markdown  theme={null}
## 文档编辑流程

1. 编辑 `word/document.xml`
2. **立即校验**：`python ooxml/scripts/validate.py unpacked_dir/`
3. 如果校验失败：
   - 仔细阅读错误消息
   - 修正 XML 中的问题
   - 重新运行校验
4. **只有校验通过后才能继续**
5. 重新构建：`python ooxml/scripts/pack.py unpacked_dir/ output.docx`
6. 测试输出文档
```

校验循环能及早发现错误。

## 内容编写指南

### 避免时效性强的信息

不要包含会过时的信息：

**反例：时效性强**（将来会出错）：

```markdown  theme={null}
如果在 2025 年 8 月之前执行此操作，请使用旧 API。
2025 年 8 月之后，请使用新 API。
```

**好例子**（使用“旧模式”章节）：

```markdown  theme={null}
## 当前方法

使用 v2 API 端点：`api.example.com/v2/messages`

## 旧模式

<details>
<summary>旧版 v1 API（2025-08 弃用）</summary>

v1 API 使用的端点：`api.example.com/v1/messages`

此端点已不再受支持。
</details>
```

“旧模式”一节提供历史背景，又不会让主要内容显得杂乱。

### 使用一致的术语

选定一个术语，在整个 Skill 中统一使用：

**好例子——用词一致**：

* 始终用“API 端点”
* 始终用“字段”
* 始终用“提取”

**反例——用词不一致**：

* 混用“API 端点”“URL”“API 路由”“路径”
* 混用“字段”“输入框”“元素”“控件”
* 混用“提取”“拉取”“获取”“检索”

用词一致有助于智能体理解和遵循指令。

## 常见模式

### 模板模式

为输出格式提供模板。根据需要决定对格式的要求有多严格。

**要求严格时**（如 API 响应或数据格式）：

````markdown  theme={null}
## 报告结构

始终严格使用以下模板结构：

```markdown
# [分析标题]

## 执行摘要
[用一段话概述关键发现]

## 关键发现
- 发现 1 及支持数据
- 发现 2 及支持数据
- 发现 3 及支持数据

## 建议
1. 具体可行的建议
2. 具体可行的建议
```
````

**可灵活指导时**（适合因地制宜的情形）：

````markdown  theme={null}
## 报告结构

以下是一个合理的默认格式，但请结合分析情况自行判断：

```markdown
# [分析标题]

## 执行摘要
[概览]

## 关键发现
[根据实际发现调整章节]

## 建议
[根据具体情境定制]
```

按具体分析类型的需要调整章节。
````

### 示例模式

有些 Skill 需要看到示例才能保证输出质量。这时应像编写常规提示词一样，成对提供输入和输出：

````markdown  theme={null}
## 提交消息格式

仿照以下示例生成提交消息：

**示例 1：**
输入：添加了使用 JWT 令牌的用户身份验证功能
输出：
```
feat(auth): 实现基于 JWT 的身份验证

添加登录端点和令牌验证中间件
```

**示例 2：**
输入：修复了报告中日期显示不正确的问题
输出：
```
fix(reports): 修正时区转换时的日期格式

在整个报告生成过程中统一使用 UTC 时间戳
```

**示例 3：**
输入：更新了依赖项并重构了错误处理逻辑
输出：
```
chore: 更新依赖项并重构错误处理逻辑

- 将 lodash 升级至 4.17.21
- 统一各端点的错误响应格式
```

遵循这种风格：type(scope): 简短描述，随后给出详细说明。
````

与单靠描述相比，示例能让智能体更清楚地理解期望的风格和详细程度。

### 条件工作流模式

引导智能体在各个决策点作出选择：

```markdown  theme={null}
## 文档修改工作流

1. 确定修改类型：

   **创建新内容？** → 遵循下方的“创建工作流”
   **编辑现有内容？** → 遵循下方的“编辑工作流”

2. 创建工作流：
   - 使用 docx-js 库
   - 从头创建文档
   - 导出为 .docx 格式

3. 编辑工作流：
   - 解包现有文档
   - 直接修改 XML
   - 每次更改后都进行校验
   - 完成后重新打包
```

<Tip>
  如果工作流步骤繁多，规模过大或过于复杂，可考虑将其移到独立文件中，并告诉智能体根据手头的任务读取相应文件。
</Tip>

## 评估与迭代

### 先设计评估

**在编写大量文档之前，先设计评估。** 这样能确保 Skill 解决真实问题，而不是把假想的问题写成文档。

**评估驱动开发：**

1. **找出不足**：让智能体在不使用 Skill 的情况下执行有代表性的任务。记录具体的失败情况或缺少的上下文
2. **设计评估**：构建三个场景，检验这些不足
3. **建立基线**：衡量智能体不使用该 Skill 时的表现
4. **编写最少量的指令**：只编写足以弥补不足并通过评估的内容
5. **迭代**：运行评估，与基线比较并改进

这种方法能确保你解决的是实际问题，而不是预判可能永远不会出现的需求。

**评估结构**：

```json  theme={null}
{
  "skills": ["pdf-processing"],
  "query": "提取此 PDF 文件中的全部文本，并保存到 output.txt",
  "files": ["test-files/document.pdf"],
  "expected_behavior": [
    "使用合适的 PDF 处理库或命令行工具成功读取 PDF 文件",
    "提取文档所有页面的文本内容，不遗漏任何页面",
    "以清晰易读的格式将提取的文本保存到名为 output.txt 的文件中"
  ]
}
```

<Note>
  这个示例展示了如何用简单的测试评分标准进行数据驱动的评估。我们目前没有提供运行这类评估的内置方法。用户可以创建自己的评估系统。衡量 Skill 的效果应以评估结果为准。
</Note>

### 与智能体一起迭代开发 Skill

最有效的 Skill 开发流程会让智能体本身参与进来。你可以与一个实例（“智能体 A”）合作创建 Skill，供其他实例（“智能体 B”）使用。智能体 A 帮你设计和完善指令，智能体 B 则在真实任务中测试这些指令。这种做法之所以有效，是因为底层模型既懂得如何为智能体编写有效指令，也知道智能体需要什么信息。

**创建新 Skill：**

1. **不使用 Skill 完成一项任务**：用普通提示词和智能体 A 一起解决问题。在此过程中，你自然会提供上下文、解释偏好、分享操作经验。留意自己反复提供了哪些信息。

2. **识别可复用的模式**：任务完成后，找出你提供的上下文中哪些对今后的类似任务有用。

   **示例**：如果你做过一次 BigQuery 分析，可能提供过表名、字段定义、筛选规则（如“始终排除测试账号”）和常用查询模式。

3. **请智能体 A 创建 Skill**：“创建一个 Skill，记录我们刚才用过的 BigQuery 分析模式。包括表结构、命名约定和过滤测试账号的规则。”

   <Tip>
     现代智能体本身就理解 Skill 的格式和结构。要获得创建 Skill 的帮助，你不需要特殊的系统提示词，也不需要专门用于“编写 Skill”的 Skill。只需让智能体创建一个 Skill，它就会生成结构正确的 SKILL.md 内容，包含恰当的前置元数据和正文。
   </Tip>

4. **审查内容是否简洁**：检查智能体 A 是否添加了不必要的解释。可以要求：“删掉对赢单率含义的解释，智能体已经知道了。”

5. **改进信息架构**：请智能体 A 更有效地组织内容。例如：“重新组织一下，把表结构放到单独的参考文件中。我们以后可能会添加更多表。”

6. **用类似任务测试**：让智能体 B（已加载该 Skill 的全新实例）在相关场景中使用这个 Skill。观察智能体 B 能否找到正确信息、正确应用规则并顺利完成任务。

7. **根据观察结果迭代**：如果智能体 B 遇到困难或有所遗漏，带着具体情况回到智能体 A 那里：“智能体使用这个 Skill 时，忘了按日期筛选第四季度的数据。我们要不要加一节介绍日期筛选模式？”

**迭代现有 Skill：**

改进 Skill 时沿用同样的分层模式。你需要交替进行以下工作：

* **与智能体 A 合作**（它是帮助完善 Skill 的专家）
* **用智能体 B 测试**（它是用这个 Skill 做实际工作的智能体）
* **观察智能体 B 的行为**，把心得反馈给智能体 A

1. **在真实工作流中使用 Skill**：交给智能体 B（已加载该 Skill）实际任务，而不是测试场景

2. **观察智能体 B 的行为**：记下它在哪些地方遇到困难、顺利完成任务或作出了意想不到的选择

   **观察示例**：“我让智能体 B 生成一份区域销售报告时，它写出了查询，但忘了过滤掉测试账号，尽管 Skill 提到了这条规则。”

3. **回到智能体 A 那里寻求改进**：分享当前的 SKILL.md 并描述观察结果。可以问：“我注意到，在我要求生成区域报告时，智能体 B 忘了过滤测试账号。Skill 提到了筛选，但可能还不够醒目？”

4. **审查智能体 A 的建议**：智能体 A 可能建议重新组织内容让规则更醒目，使用更强的措辞，如把“始终过滤”改成“必须过滤”，或调整工作流一节的结构。

5. **应用并测试更改**：根据智能体 A 的改进意见更新 Skill，然后让智能体 B 针对类似请求再次测试

6. **根据使用情况重复**：遇到新场景时，继续这一观察、改进、测试的循环。每次迭代都基于智能体的真实行为而非假设来改进 Skill。

**收集团队反馈：**

1. 与队友分享 Skill，观察他们如何使用
2. 询问：Skill 是否按预期触发？指令是否清晰？缺少什么？
3. 吸收反馈，弥补自身使用习惯带来的盲点

**这种做法为什么有效**：智能体 A 理解智能体的需求，你提供领域专业知识，智能体 B 通过实际使用暴露不足，逐轮改进则依据观察到的行为而非假设来完善 Skill。

### 观察智能体如何查阅 Skill

迭代 Skill 时，要关注智能体在实践中究竟如何使用它们。留意以下情况：

* **意料之外的探索路径**：智能体读取文件的顺序是否出乎你的意料？这可能说明结构并没有你想象中那么直观
* **遗漏的关联**：智能体是否没有顺着引用去查阅重要文件？链接可能需要更明确或更醒目
* **过度依赖特定章节**：如果智能体反复读取同一个文件，考虑是否应该把这些内容移到主文件 SKILL.md 中
* **被忽略的内容**：如果智能体从未访问某个随附文件，它可能没有必要存在，也可能是主要指令中没有明确提示它的用途

根据这些观察而非假设来迭代。Skill 元数据中的 `name` 和 `description` 尤为关键。智能体根据这两个字段决定是否针对当前任务触发该 Skill。确保它们清楚描述 Skill 的作用和使用时机。

## 应避免的反模式

### 避免 Windows 风格的路径

文件路径中始终使用正斜杠，即使在 Windows 上也一样：

* ✓ **推荐**：`scripts/helper.py`、`reference/guide.md`
* ✗ **避免**：`scripts\helper.py`、`reference\guide.md`

Unix 风格的路径适用于所有平台，而 Windows 风格的路径会在 Unix 系统上引发错误。

### 避免提供过多选项

除非确有必要，否则不要列出多种做法：

````markdown  theme={null}
**反例：选项过多**（令人困惑）：
“可以用 pypdf，也可以用 pdfplumber、PyMuPDF、pdf2image，或者……”

**好例子：给出默认方案**（保留备选方案）：
“用 pdfplumber 提取文本：
```python
import pdfplumber
```

对于需要 OCR 的扫描版 PDF，改用 pdf2image 搭配 pytesseract。”
````

## 进阶：包含可执行代码的 Skill

以下各节重点介绍包含可执行脚本的 Skill。如果你的 Skill 只有 Markdown 指令，请跳到[有效 Skill 检查清单](#checklist-for-effective-skills)。

### 解决问题，不要把问题推给智能体

为 Skill 编写脚本时，要在脚本中处理错误情况，不要推给智能体。

**好例子：显式处理错误**：

```python  theme={null}
def process_file(path):
    """Process a file, creating it if it doesn't exist."""
    try:
        with open(path) as f:
            return f.read()
    except FileNotFoundError:
        # Create file with default content instead of failing
        print(f"File {path} not found, creating default")
        with open(path, 'w') as f:
            f.write('')
        return ''
    except PermissionError:
        # Provide alternative instead of failing
        print(f"Cannot access {path}, using default")
        return ''
```

**反例：把问题推给智能体**：

```python  theme={null}
def process_file(path):
    # Just fail and let the agent figure it out
    return open(path).read()
```

配置参数也应该有依据，并写明理由，避免出现“玄学常量”（Ousterhout 定律）。如果你都不知道正确的值，智能体又该怎么确定呢？

**好例子：代码本身就说明了理由**：

```python  theme={null}
# HTTP requests typically complete within 30 seconds
# Longer timeout accounts for slow connections
REQUEST_TIMEOUT = 30

# Three retries balances reliability vs speed
# Most intermittent failures resolve by the second retry
MAX_RETRIES = 3
```

**反例：魔法数字**：

```python  theme={null}
TIMEOUT = 47  # Why 47?
RETRIES = 5   # Why 5?
```

### 提供工具脚本

即使智能体能自行编写脚本，预先写好的脚本仍有优势：

**工具脚本的好处**：

* 比临时生成的代码更可靠
* 节省 token（无需把代码放进上下文）
* 节省时间（无需生成代码）
* 确保每次使用时行为一致

<img src="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=4bbc45f2c2e0bee9f2f0d5da669bad00" alt="将可执行脚本与指令文件一起打包" data-og-width="2048" width="2048" data-og-height="1154" height="1154" data-path="images/agent-skills-executable-scripts.png" data-optimize="true" data-opv="3" srcset="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=280&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=9a04e6535a8467bfeea492e517de389f 280w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=560&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=e49333ad90141af17c0d7651cca7216b 560w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=840&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=954265a5df52223d6572b6214168c428 840w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=1100&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=2ff7a2d8f2a83ee8af132b29f10150fd 1100w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=1650&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=48ab96245e04077f4d15e9170e081cfb 1650w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=2500&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=0301a6c8b3ee879497cc5b5483177c90 2500w" />

上图展示了可执行脚本如何与指令文件配合。指令文件（forms.md）引用脚本，智能体不必把脚本内容加载到上下文中就能执行它。

**重要区别**：请在指令中明确智能体应采取哪种做法：

* **执行脚本**（最常见）：“运行 `analyze_form.py` 提取字段”
* **作为参考资料阅读**（适用于复杂逻辑）：“字段提取算法见 `analyze_form.py`”

对大多数工具脚本，首选直接执行，因为这样更可靠、更高效。有关脚本执行机制的细节，请参阅下方的[运行环境](#runtime-environment)一节。

**示例**：

````markdown  theme={null}
## 工具脚本

**analyze_form.py**：从 PDF 中提取所有表单字段

```bash
python scripts/analyze_form.py input.pdf > fields.json
```

输出格式：
```json
{
  "field_name": {"type": "text", "x": 100, "y": 200},
  "signature": {"type": "sig", "x": 150, "y": 500}
}
```

**validate_boxes.py**：检查边界框是否重叠

```bash
python scripts/validate_boxes.py fields.json
# Returns: "OK" or lists conflicts
```

**fill_form.py**：将字段值写入 PDF

```bash
python scripts/fill_form.py input.pdf fields.json output.pdf
```
````

### 使用视觉分析

输入可以渲染成图像时，让智能体分析这些图像：

````markdown  theme={null}
## 表单布局分析

1. 将 PDF 转换为图像：
   ```bash
   python scripts/pdf_to_images.py form.pdf
   ```

2. 分析每一页的图像，识别表单字段
3. 智能体可以直观看到字段的位置和类型
````

<Note>
  在此示例中，你需要自己编写 `pdf_to_images.py` 脚本。
</Note>

智能体的视觉能力有助于理解布局和结构。

### 创建可核验的中间输出

智能体在执行复杂、开放式任务时可能会出错。“规划—校验—执行”模式能及早发现错误：先让智能体以结构化格式创建计划，再用脚本校验该计划，最后才执行。

**示例**：假设你让智能体根据一份电子表格更新 PDF 中的 50 个表单字段。如果不校验，它可能引用不存在的字段、产生相互冲突的值、漏掉必填字段，或错误地应用更新。

**解决方案**：采用上面展示的工作流模式（填写 PDF 表单），但增加一个中间文件 `changes.json`，在应用更改前先校验该文件。工作流变为：分析 → **创建计划文件** → **校验计划** → 执行 → 核验。

**这种模式为什么有效：**

* **及早发现错误**：校验能在应用更改之前发现问题
* **可由机器核验**：脚本提供客观的核验手段
* **规划过程可逆**：智能体无需改动原件就能反复完善计划
* **便于调试**：错误消息直指具体问题

**适用情况**：批量操作、破坏性更改、复杂的校验规则、事关重大的操作。

**实现技巧**：让校验脚本输出详尽、具体的错误消息，例如“未找到字段 ‘signature\_date’。可用字段：customer\_name、order\_total、signature\_date\_signed”，帮助智能体修正问题。

### 软件包依赖

Skill 在代码执行环境中运行，受到各平台特有的限制：

* **claude.ai**：可以从 npm 和 PyPI 安装软件包，也能从 GitHub 仓库拉取内容
* **Anthropic API**：没有网络访问权限，运行时也无法安装软件包

在 SKILL.md 中列出所需的软件包，并查阅[代码执行工具文档](https://platform.claude.com/docs/en/agents-and-tools/tool-use/code-execution-tool)，确认这些包可用。
<a id="runtime-environment"></a>
### 运行环境

Skill 运行在能访问文件系统、使用 bash 命令和执行代码的代码执行环境中。有关这种架构的概念说明，请参阅概览中的 [Skill 架构](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#the-skills-architecture)。

**这对编写 Skill 有什么影响：**

**智能体如何访问 Skill：**

1. **预加载元数据**：启动时，所有 Skill 的 YAML 前置元数据中的名称和描述都会加载到系统提示词中
2. **按需读取文件**：智能体在需要时通过文件读取工具访问文件系统中的 SKILL.md 和其他文件
3. **高效执行脚本**：可以通过 bash 执行工具脚本，无需将脚本全文加载到上下文中。只有脚本输出会消耗 token
4. **大文件不会额外占用上下文**：参考文件、数据或文档在实际读取之前都不会消耗上下文 token

* **文件路径很重要**：智能体像浏览文件系统一样浏览 Skill 目录。使用正斜杠（`reference/guide.md`），不要使用反斜杠
* **文件名要能说明内容**：使用能体现内容的名称，例如 `form_validation_rules.md`，而不是 `doc2.md`
* **组织方式要便于查找**：按领域或功能组织目录
  * 好例子：`reference/finance.md`、`reference/sales.md`
  * 反例：`docs/file1.md`、`docs/file2.md`
* **随附全面的资源**：包括完整的 API 文档、丰富的示例、大型数据集；访问之前不会占用上下文
* **确定性操作优先使用脚本**：编写 `validate_form.py`，而不是让智能体生成校验代码
* **明确说明是否需要执行**：
  * “运行 `analyze_form.py` 提取字段”（执行）
  * “提取算法见 `analyze_form.py`”（作为参考资料阅读）
* **测试文件访问模式**：使用真实请求进行测试，确认智能体能在你的目录结构中找到所需内容

**示例：**

```
bigquery-skill/
├── SKILL.md（概览，指向参考文件）
└── reference/
    ├── finance.md（收入指标）
    ├── sales.md（销售管线数据）
    └── product.md（使用情况分析）
```

用户询问收入情况时，智能体读取 SKILL.md，看到对 `reference/finance.md` 的引用，然后调用 bash 仅读取该文件。sales.md 和 product.md 仍留在文件系统中，在需要它们之前不会消耗任何上下文 token。正是这种基于文件系统的模式实现了渐进式披露。智能体可以自行查找，只加载每项任务确实需要的内容。

有关技术架构的完整细节，请参阅 Skill 概览中的 [Skill 如何运作](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#how-skills-work)。

### 引用 MCP 工具

如果 Skill 使用 MCP（模型上下文协议）工具，请始终使用工具的完全限定名，以避免出现“找不到工具”的错误。

**格式**：`ServerName:tool_name`

**示例**：

```markdown  theme={null}
使用 BigQuery:bigquery_schema 工具获取表结构。
使用 GitHub:create_issue 工具创建议题。
```

其中：

* `BigQuery` 和 `GitHub` 是 MCP 服务器名称
* `bigquery_schema` 和 `create_issue` 是对应服务器中的工具名称

缺少服务器前缀时，智能体可能找不到工具，尤其是在有多个 MCP 服务器可用的情况下。

### 避免假定工具已安装

不要假设软件包已经可用：

````markdown  theme={null}
**反例：假设已经安装**：
“使用 pdf 库处理该文件。”

**好例子：明确说明依赖项**：
“安装所需的软件包：`pip install pypdf`

然后这样使用：
```python
from pypdf import PdfReader
reader = PdfReader("file.pdf")
```”
````

## 技术说明

### YAML 前置元数据要求

SKILL.md 的前置元数据必须包含 `name`（最多 64 个字符）和 `description`（最多 1024 个字符）字段。完整的结构说明见 [Skill 概览](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#skill-structure)。

### Token 预算

为获得最佳性能，确保 SKILL.md 正文少于 500 行。如果内容超出这个限制，请用前面介绍的渐进式披露模式，将内容拆分到不同文件中。架构细节见 [Skill 概览](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#how-skills-work)。
<a id="checklist-for-effective-skills"></a>
## 有效 Skill 检查清单

分享 Skill 之前，逐项核实：

### 核心质量

* [ ] 描述具体，包含关键词
* [ ] 描述同时说明了 Skill 的作用和使用时机
* [ ] SKILL.md 正文少于 500 行
* [ ] 额外的细节放在独立文件中（如有需要）
* [ ] 不含时效性强的信息（或将其放在“旧模式”一节）
* [ ] 全文术语一致
* [ ] 示例具体而非抽象
* [ ] 文件引用深度只有一层
* [ ] 恰当使用了渐进式披露
* [ ] 工作流步骤清晰

### 代码与脚本

* [ ] 脚本自行解决问题，而不是把问题推给智能体
* [ ] 错误处理明确且有帮助
* [ ] 没有“玄学常量”（所有取值都有依据）
* [ ] 指令中已列出所需的软件包，并已确认可用
* [ ] 脚本有清晰的文档
* [ ] 没有 Windows 风格的路径（全部使用正斜杠）
* [ ] 关键操作有校验或核验步骤
* [ ] 对质量要求高的任务包含反馈循环

### 测试

* [ ] 至少设计了三项评估
* [ ] 已用 Haiku、Sonnet 和 Opus 测试
* [ ] 已在真实使用场景中测试
* [ ] 已采纳团队反馈（如适用）

## 后续步骤

<CardGroup cols={2}>
  <Card title="智能体 Skill 快速入门" icon="rocket" href="https://platform.claude.com/docs/en/agents-and-tools/agent-skills/quickstart">
    创建你的第一个 Skill
  </Card>

  <Card title="在 Claude Code 中使用 Skill" icon="terminal" href="https://code.claude.com/docs/en/skills">
    在 Claude Code 中创建和管理 Skill
  </Card>

  <Card title="通过 API 使用 Skill" icon="code" href="https://platform.claude.com/docs/en/build-with-claude/skills-guide">
    以编程方式上传和使用 Skill
  </Card>
</CardGroup>
