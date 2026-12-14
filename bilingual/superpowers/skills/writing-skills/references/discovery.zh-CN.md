# 编写易于发现的 SKILL.md

本文是 superpowers:writing-skills 的一部分，介绍 SKILL.md 模板，以及如何为 Skill 命名、
撰写描述并控制篇幅，让智能体能找到它并阅读。

## SKILL.md 结构

**前置元数据（YAML）：**
- 两个必填字段：`name` 和 `description`（所有支持的字段见 [agentskills.io/specification](https://agentskills.io/specification)）
- `name`：最多 64 个字符；只能用小写字母、数字和连字符，且须与目录名一致。连字符不得出现在开头或结尾，也不得连续出现（不得使用大写字母、括号或特殊字符）。
- `description`：最多 1,024 个字符；用第三人称，只描述何时使用（而非它做什么）。
  - 以“在……时使用”（Use when...）开头，突出触发条件
  - 写明具体症状、情形和上下文
  - **绝对不要概述 Skill 的执行过程或工作流**（原因见下文“Skill 发现优化”）
  - 尽可能控制在 500 个字符以内

```markdown
---
name: skill-name-with-hyphens
description: 在[具体触发条件和症状]出现时使用
---

# Skill 名称

## 概述
这是什么？用 1–2 句话说明核心原则。

## 何时使用
[如果判断并不直观，在此嵌入小型流程图]

用项目列表列出症状和用例
何时不应使用

## 核心模式（适用于技巧或模式）
对比应用前后的代码

## 速查
用表格或项目列表方便读者快速浏览常用操作

## 实现
简单模式直接在文中给出代码
大量参考资料或可复用工具则链接到相应文件

## 常见错误
会出什么问题 + 如何修复

## 实际影响（可选）
具体成果
```


## Skill 发现优化（SDO）

**能否被发现至关重要：** 以后的智能体得能找到你的 Skill。

### 1. 充实描述字段

**目的：** 智能体通过阅读描述来决定为当前任务加载哪些 Skill。让描述能回答这个问题：“我现在应该读这个 Skill 吗？”

**格式：** 以“在……时使用”（Use when...）开头，突出触发条件。

**关键：描述要写何时使用，而不是 Skill 做什么**

描述只应说明触发条件。不要在描述中概述 Skill 的执行过程或工作流。

**为什么这很重要：** 测试发现，如果描述概述了 Skill 的工作流，智能体可能直接照着描述做，而不阅读 Skill 全文。有一次，描述中写了“在任务之间进行代码审查”，智能体就只做了一次审查，尽管 Skill 的流程图明确标出了两次审查（先审查是否符合规格说明，再审查代码质量）。

把描述改成仅有一句“在执行包含独立任务的实现计划时使用”（不概述工作流）后，智能体就正确地阅读了流程图，并遵循了两阶段审查流程。

**陷阱：** 概述工作流的描述给了智能体一条捷径，而它们真的会走这条捷径。Skill 正文就成了智能体会跳过的文档。

```yaml
# ❌ 不好：概述了工作流，智能体可能直接照做而不读 Skill
description: 在执行计划时使用——为每个任务派遣一个子代理，并在任务之间进行代码审查

# ❌ 不好：过程细节太多
description: 用于 TDD——先写测试，观察测试失败，编写最少量的代码，然后重构

# ✅ 好：只有触发条件，没有工作流概述
description: 在当前会话中执行包含独立任务的实现计划时使用

# ✅ 好：仅说明触发条件
description: 在实现任何功能或修复任何缺陷时，于编写实现代码之前使用
```

**内容：**
- 用具体的触发条件、症状和情形说明何时适用这个 Skill
- 描述*问题*（竞态条件、行为不一致），而非*特定语言中的表现*（setTimeout、sleep）
- 除非 Skill 本身针对特定技术，否则触发条件应与具体技术无关
- 如果 Skill 针对特定技术，就在触发条件中明确写出
- 用第三人称撰写（描述会注入系统提示）
- **绝对不要概述 Skill 的执行过程或工作流**

```yaml
# ❌ 不好：太抽象、含糊，没说何时使用
description: 用于异步测试

# ❌ 不好：使用第一人称
description: 异步测试不稳定时，我可以帮你处理

# ❌ 不好：提到了具体技术，但 Skill 并不专门针对它
description: 在测试使用 setTimeout/sleep 且结果不稳定时使用

# ✅ 好：以“在……时使用”（Use when）起句，描述问题，不提工作流
description: 在测试存在竞态条件、依赖时序或时而通过时而失败时使用

# ✅ 好：针对特定技术的 Skill，触发条件明确
description: 在使用 React Router 并处理身份验证重定向时使用
```

### 2. 关键词覆盖

使用智能体会搜索的词：
- 错误消息：“Hook timed out”、“ENOTEMPTY”、“race condition”
- 症状：“flaky”（不稳定）、“hanging”（挂起）、“zombie”（僵尸）、“pollution”（污染）
- 同义词：“timeout/hang/freeze”、“cleanup/teardown/afterEach”
- 工具：实际命令、库名、文件类型

### 3. 描述性命名

**用主动语态，动词在前：**
- ✅ 用 `creating-skills`，不用 `skill-creation`
- ✅ 用 `condition-based-waiting`，不用 `async-test-helpers`

### 4. Token 使用效率（至关重要）

**问题：** 在会话开始时注入的 Skill 会加载到每次对话中，而按需加载的 `SKILL.md` 一旦载入，其中每个 token 都会与对话历史争夺上下文空间。压缩上下文后，Claude Code 会重新附上每个调用过的 Skill，只保留前 20,000 个字符；除非智能体重新读取文件，否则截断点之后的内容都会从上下文中消失。

**大小限制：**
- **每次会话都加载的 Skill / 引导型 Skill：** 目标是 `<500 words`（`wc -w path/to/skill/SKILL.md`）——它们会加载到每次对话中，因此每一行在每次会话中都有开销。
- **按需加载的 `SKILL.md` 文件：** 保持在 20,000 字节以下（`wc -c path/to/skill/SKILL.md`）。在 Superpowers 仓库中，`tests/skill-size/test-skill-size.sh` 对每个 Skill 强制执行这一上限。
- 将篇幅较大的参考资料或只在特定条件下使用的工作流移入 `references/`，让智能体只在需要它们的步骤才从磁盘读取最新内容。
- 只写那些不明确告知，智能体就不会知道或不会去做的事。

**技巧：**

**把细节移到工具帮助中：**
```bash
# ❌ 不好：在 SKILL.md 中列出所有选项
search-conversations 支持 --text、--both、--after DATE、--before DATE、--limit N

# ✅ 好：引导读者查看 --help
search-conversations 支持多种模式和过滤器。运行 --help 查看详情。
```

**使用交叉引用：**
```markdown
# ❌ 不好：重复工作流细节
搜索时，使用模板派遣子代理……
[重复的 20 行指令]

# ✅ 好：引用其他 Skill
始终使用子代理（上下文用量降至原来的 1/50–1/100）。强制要求：使用 [other-skill-name] 中的工作流。
```

**压缩示例：**
```markdown
# ❌ 不好：示例冗长（原文 42 词）
你的人类搭档：“我们以前是怎么处理 React Router 中的身份验证错误的？”
你：我会搜索以往的对话，查找 React Router 的身份验证模式。
[派遣子代理，搜索词为：“React Router authentication error handling 401”]

# ✅ 好：精简示例（原文 20 词）
搭档：“我们怎么处理 React Router 的认证错误的？”
你：正在搜索……
[派遣子代理 → 汇总结果]
```

**消除冗余：**
- 不要重复交叉引用的 Skill 中已有的内容
- 不要解释从命令本身就能看明白的内容
- 不要为同一模式提供多个示例

**验证：**
```bash
# 每次会话都加载的 Skill / 引导型 Skill：目标是少于 500 词
wc -w path/to/bootstrap-skill/SKILL.md

# 每个 SKILL.md 都必须小于 20,000 字节
wc -c path/to/skill/SKILL.md

# 在 Superpowers 仓库的本地检出目录中工作时：
bash tests/skill-size/test-skill-size.sh
```

**按你要做的事或核心见解命名：**
- ✅ `condition-based-waiting` > `async-test-helpers`
- ✅ 用 `using-skills`，不用 `skill-usage`
- ✅ `flatten-with-flags` > `data-structure-refactoring`
- ✅ `root-cause-tracing` > `debugging-techniques`

**动名词（-ing）很适合描述过程：**
- `creating-skills`、`testing-skills`、`debugging-with-logs`
- 主动表达，描述你正在采取的行动

### 5. 交叉引用其他 Skill

**编写引用其他 Skill 的文档时：**

只用 Skill 名称，并明确标出要求：
- ✅ 好：`**必用子 Skill：** 使用 superpowers:test-driven-development`
- ✅ 好：`**必备背景知识：** 你必须理解 superpowers:systematic-debugging`
- ❌ 不好：`参见 skills/testing/test-driven-development`（不清楚是否强制要求）
- ❌ 不好：`@skills/testing/test-driven-development/SKILL.md`（强制加载，消耗上下文）

**为什么不用 @ 链接：** `@` 语法会立即强制加载文件，在你需要它们之前就占用超过 20 万 token 的上下文。
