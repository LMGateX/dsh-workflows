---
name: subagent-driven-development
description: 在当前会话中执行包含独立任务的实施计划时使用
---

# 子代理驱动开发

按以下方式执行计划：为每项任务派遣一个新的实施子代理，每项任务结束后进行任务审查（规格说明符合性 + 代码质量），最后对整个分支进行全面审查。

**为什么使用子代理：** 你将任务委派给上下文相互隔离的专职智能体。精心编写指令、准备上下文，能确保它们专注于各自的任务并顺利完成。子代理绝不能继承你所在会话的上下文或历史记录——由你为它们精准提供所需的信息。这样也能为你自己的协调工作保留上下文空间。

**核心原则：** 每项任务使用新的子代理 + 任务审查（规格说明 + 质量）+ 全面的最终审查 = 高质量、快速迭代

**过程说明：** 两次工具调用之间，最多用简短的一行说明进展——详细记录由台账和工具结果承载。

**连续执行：** 不要在任务之间暂停下来向人类搭档征询意见。一口气执行计划中的所有任务。只有遇到下文列出的四种情况，或所有任务都已完成，才能停下来。“要继续吗？”之类的询问和进度总结只会浪费搭档的时间——既然对方请你执行计划，那就执行到底。

**作出裁决，不要停滞。** 计划一旦开始执行，就不等人来拍板。遇到冲突、歧义、计划缺陷，或是原本会请示能否突破的上限——都由你裁决。规格说明具有约束力，计划是依据规格说明展开的论证；两者都没有答案的地方，由你判断。每项决定都要按 `Ruling: <what you decided> — <why> — <what it costs if wrong>` 的格式记入台账，然后继续。裁决错误的代价是返工，人类搭档看得见，也能撤销；让会话停下来等一个问题的答案，却会耗掉搭档一整天，毫无收益。

只有以下四种情况需要停下来：操作不可逆或具有破坏性；操作涉及安全敏感事项；操作会在当前工作树以外产生按惯例应先征询意见的影响（如合并、推送到共享分支、发布）；计划存在严重缺陷，以至于无论怎样推进都只能靠猜。遇到这些情况，停下来询问。

## 何时使用

```dot
digraph when_to_use {
    "Have implementation plan?" [shape=diamond];
    "Tasks mostly independent?" [shape=diamond];
    "Partner chose inline, or no subagent tool?" [shape=diamond];
    "subagent-driven-development" [shape=box];
    "executing-plans" [shape=box];
    "Manual execution or brainstorm first" [shape=box];

    "Have implementation plan?" -> "Tasks mostly independent?" [label="yes"];
    "Have implementation plan?" -> "Manual execution or brainstorm first" [label="no"];
    "Tasks mostly independent?" -> "Partner chose inline, or no subagent tool?" [label="yes"];
    "Tasks mostly independent?" -> "Manual execution or brainstorm first" [label="no - tightly coupled"];
    "Partner chose inline, or no subagent tool?" -> "executing-plans" [label="yes"];
    "Partner chose inline, or no subagent tool?" -> "subagent-driven-development" [label="no"];
}
```

**与直接在当前上下文中执行计划（Executing Plans）相比：**
- 每项任务都使用新的子代理（避免上下文污染），而不是在同一个上下文中完成所有任务
- 每项任务结束后都进行审查（规格说明符合性 + 代码质量），而不是只在最后审查
- 每项任务和每次审查都需要新的上下文；直接执行则只需一个上下文和一名最终审查者
- 两种方式都在当前会话中运行，共用同一个计划工作区和台账，任务之间都不暂停

## 流程

```dot
digraph process {
    rankdir=TB;

    subgraph cluster_per_task {
        label="Per Task";
        "Dispatch implementer subagent (./implementer-prompt.md)" [shape=box];
        "Implementer asks questions?" [shape=diamond];
        "Answer questions, provide context" [shape=box];
        "Implementer implements, tests, commits, self-reviews" [shape=box];
        "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)" [shape=box];
        "Spec ✅ and quality approved?" [shape=diamond];
        "Fix loop: read references/fix-loop.md before every round" [shape=box];
        "Append completion to ledger, mark todo complete" [shape=box];
    }

    "Setup: worktree, ledger check, read plan, pre-flight review" [shape=box];
    "More tasks remain?" [shape=diamond];
    "Final review and finish: read references/final-review.md" [shape=box];
    "Final review clean: delete this plan's workspace" [shape=box];
    "Use superpowers:finishing-a-development-branch" [shape=box style=filled fillcolor=lightgreen];

    "Setup: worktree, ledger check, read plan, pre-flight review" -> "Dispatch implementer subagent (./implementer-prompt.md)";
    "Dispatch implementer subagent (./implementer-prompt.md)" -> "Implementer asks questions?";
    "Implementer asks questions?" -> "Answer questions, provide context" [label="yes"];
    "Answer questions, provide context" -> "Implementer implements, tests, commits, self-reviews";
    "Implementer asks questions?" -> "Implementer implements, tests, commits, self-reviews" [label="no"];
    "Implementer implements, tests, commits, self-reviews" -> "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)";
    "Generate review package, dispatch task reviewer (./task-reviewer-prompt.md)" -> "Spec ✅ and quality approved?";
    "Spec ✅ and quality approved?" -> "Append completion to ledger, mark todo complete" [label="yes"];
    "Spec ✅ and quality approved?" -> "Fix loop: read references/fix-loop.md before every round" [label="no"];
    "Fix loop: read references/fix-loop.md before every round" -> "Append completion to ledger, mark todo complete" [label="addressed, or parked at the cap"];
    "Append completion to ledger, mark todo complete" -> "More tasks remain?";
    "More tasks remain?" -> "Dispatch implementer subagent (./implementer-prompt.md)" [label="yes"];
    "More tasks remain?" -> "Final review and finish: read references/final-review.md" [label="no"];
    "Final review and finish: read references/final-review.md" -> "Final review clean: delete this plan's workspace";
    "Final review clean: delete this plan's workspace" -> "Use superpowers:finishing-a-development-branch";
}
```

## 准备工作

确保在隔离的工作区中开展工作：使用 superpowers:using-git-worktrees 创建工作区或验证现有工作区。未经人类搭档明确同意，绝不能在 main/master 分支上开始实施。

派发任务 1 之前，阅读 [references/branch-guard.md](references/branch-guard.md) 并遵照执行。

上下文压缩后，对话记忆会丢失。在实际会话中，有些协调智能体忘了执行到哪一步，把已经完成的一整批任务又派发了一遍——这是迄今观察到的代价最高的失误。用台账文件跟踪进度，不能只靠待办事项。

- 每份计划都有自己的工作区：启动本 Skill 时，在当前执行任务的工作树中，通过脚本的绝对路径运行本 Skill 的 `bash scripts/sdd-workspace PLAN_FILE`。它会输出该计划被 Git 忽略的目录路径（位于 `<repo-root>/.superpowers/sdd/` 下）。**本计划**的所有产物都存放在这里：台账、任务简报、报告、审查包。绝不能读写其他计划的目录。
- 检查 `<workspace>/progress.md` 处是否已有本计划的台账。如果有，先阅读 [references/resuming.md](references/resuming.md)，再做其他任何事：该文档说明如何确定台账的归属以及从哪里继续。
- 创建台账，第一行写明其身份：
  `# SDD ledger — plan: <plan file path>`。
- 台账是恢复工作的路线图：即使你的上下文已不记得创建过这些提交，台账列出的提交仍然存在于 Git 中。压缩后，应优先相信台账和 `git log`，而非自己的记忆。
- `git clean -fdx` 会销毁工作区（它是被 Git 忽略的临时目录）；如果发生这种情况，从 `git log` 恢复已完成的任务。裁决和暂缓处理的 Minor（轻微）问题没有存入 Git，因此会丢失。

通读一遍计划，记下背景和全局约束（Global Constraints），为每项任务创建一条待办事项。如果计划指明了规格说明（Spec），也要一并阅读：规格说明是计划据以论证的权威依据，计划内部的冲突以规格说明为准。如果无法查阅计划对应的规格说明，在台账中注明这一点——没有规格说明作依据的裁决都是暂定的。

派发任务 1 之前，阅读 [references/preflight.md](references/preflight.md)，并按其中的说明扫描冲突。将扫描所得的表格和裁决记入台账。

## 模型选择

为每个角色选择能力足以胜任的最低档模型，以节省成本、提高速度。

**机械性实施任务**（独立函数、明确的规格说明、涉及 1–2 个文件）：使用快速、低成本的模型。只要计划写得足够明确，大多数实施任务都是机械性的。

**集成和判断类任务**（跨文件协调、模式匹配、调试）：使用标准模型。

**架构和设计任务**：使用可用模型中能力最强的模型。最后对整个分支的审查就属于此类——派发时选择可用模型中能力最强的模型，而不是会话默认模型。

**审查任务**：用同样的判断方法，根据差异的规模、复杂度和风险选择模型。小规模的机械性改动不需要能力最强的模型；微妙的并发改动则需要。针对小规模修复差异的限定范围复审，用低档到中档模型即可。

**修复循环中的升级（第 4–5 轮）**：选用的模型至少要比陷入困境的实施者所用的模型高一档。

**派遣子代理时，务必显式指定模型。** 省略模型时，子代理会继承你所在会话的模型——往往是能力最强、价格最高的那个——使本节的策略在不知不觉中失效。

**交互轮数比 token 单价更重要。** 实际耗时和上下文成本随子代理的交互轮数增加而增加，而最便宜的模型在多步骤工作中往往需要 2–3 倍的轮数，总成本反而更高。审查者和根据文字描述开展工作的实施者，至少要用中档模型。如果计划中的任务正文已经包含要写入的完整代码，实施就只是转录加测试：给这位实施者用最低价档的模型。单文件的机械性修复也用最低价档。

**任务复杂度判断依据（实施任务）：**
- 涉及 1–2 个文件，且规格说明完整 → 低成本模型
- 涉及多个文件，需要考虑集成 → 标准模型
- 需要设计判断或对代码库有广泛了解 → 能力最强的模型

## 任务循环

**同类小改动：** 如果计划列出了分散在多个文件中的若干同类小改动，在派发这些任务之前，先阅读 [references/batching.md](references/batching.md)。

你粘贴到派发提示词中的一切内容，以及子代理返回的一切输出，都会在余下的整个会话期间常驻你的上下文，并在后续每一轮中被重新读取。请用文件交接产物。

**等待已派遣的子代理：** 绝不要用很短的超时时间轮询等待接口，也绝不要一声不响地无限期等下去。只要手头还有本地工作——更新台账、打包下一次审查的材料、阅读报告——就继续做；子代理的结果会自动送达。确实无事可做时，分段限时等待（平台允许的话，每次五到十分钟），每段之间发一行状态说明，并核对子代理的运行情况：列出它们，跟进任何已结束却未报告的子代理。分段限时等待几乎保留了长时间等待的全部效率，同时保证能在几分钟内发现卡住或失联的子代理，而不是到会话结束才发现。

### 1. 派遣实施者

派发之前记录 BASE（`git rev-parse HEAD`）——审查包和各轮修复的差异都需要它。

- **任务简报：** 派遣实施者之前，在当前执行任务的工作树中，通过脚本的绝对路径运行本 Skill 的 `bash scripts/task-brief PLAN_FILE N`。它会将计划的开头部分（其中的全局约束对每项任务都有效）和该任务的全文写入一个名称唯一的文件，并输出文件路径。编写派发提示词时，要让简报始终作为需求的唯一依据。提示词应包含：(1) 用一行说明该任务在项目中的位置；(2) 简报路径，附上引导语“先读这份简报——这就是你的需求，其中的精确值必须原样使用”；(3) 先前任务中确定、简报不可能知晓的接口和决策；(4) 你对简报中发现的各处歧义所作的裁决；(5) 报告文件路径和报告约定。精确值（数字、魔法字符串、签名、测试用例）只能出现在简报中。绝不能让子代理通读整份计划文件。
- **报告文件：** 参照简报为实施者的报告文件命名（简报 `…/task-N-brief.md` → 报告 `…/task-N-report.md`），并将报告路径写入派发提示词。实施者把完整报告写入该文件，只返回状态、提交记录、一行测试摘要和顾虑。
- 一份派发提示词描述的是一项任务，而不是会话历史。不要把累积的前序任务摘要（“任务 1–3 完成后的状态”）粘贴到后续派发提示词中——在一次实际会话中，派发提示词长达 4.2 万个字符，其中 99% 是粘贴的历史记录。新的子代理只需要了解自己的任务、涉及的接口和全局约束。仅此而已。
- 派发提示词必须带上禁止再派遣子代理的约定（实施者模板中已有）：实施者绝不能派遣子代理——不能派助手，更不能派审查者。审查由你在收到报告后安排。在实际会话中，执行任务的智能体自行派出的每一名审查者，都重复做了协调智能体本来就会安排的任务审查——相当于每项任务都额外占用一个完整的审查席位。
- 如果先前的任务在本任务涉及的区域暂搁了某个问题，在派发提示词中指明对应的台账条目。
- 从派发结果中记下实施者的智能体标识——修复循环的第 1–3 轮会恢复这个智能体。
- 绝不能并行派遣多个实施子代理（会引发冲突）。

模板：[implementer-prompt.md](implementer-prompt.md)

### 2. 处理报告

实施子代理会报告以下四种状态之一。根据具体状态分别处理：

**DONE：** 生成审查包（在当前执行任务的工作树中，通过脚本的绝对路径运行 `bash scripts/review-package PLAN_FILE BASE HEAD`，它会输出所写文件的唯一路径；BASE 是你在派遣实施者之前记录的提交——绝不能用 `HEAD~1`，否则对于包含多次提交的任务，除了最后一次提交，其余都会被悄无声息地遗漏），然后将输出的路径交给任务审查者并派遣它。

**其他任何状态**（DONE_WITH_CONCERNS、NEEDS_CONTEXT、BLOCKED）：每次收到这类状态，都要阅读 [references/handling-reports.md](references/handling-reports.md) 并遵照执行。

如果实施者提出问题——无论是在开始之前还是任务进行中——都要清楚、完整地回答，必要时补充上下文，不要催促它匆忙开始实施。

### 3. 审查任务

逐项任务审查是仅针对该任务的把关环节。全面审查只做一次，即最后对整个分支的审查。绝不能跳过任务审查，也绝不能接受缺少任何一项结论的报告——必须同时给出规格说明符合性和任务质量两项结论。实施者的自查绝不能替代任务审查；两者缺一不可。

- 用文件把差异交给审查者：在当前执行任务的工作树中，通过脚本的绝对路径运行本 Skill 的 `bash scripts/review-package PLAN_FILE BASE HEAD`，将输出的文件路径传给审查者（如果没有 bash，则针对该提交范围运行 `git log`、`git diff --stat` 和 `git diff -U10`，将输出重定向到同一个名称唯一的文件中）。这些命令的输出内容不会进入你自己的上下文，审查者只需调用一次 Read，就能看到提交列表、统计摘要和带上下文的完整差异。使用派遣实施者之前记录的 BASE——绝不能用 `HEAD~1`，否则会悄无声息地截掉多次提交任务中的部分改动。没有差异文件时，绝不能派遣任务审查者。
- **审查者的输入：** 向任务审查者提供三个路径——同一份简报文件、报告文件和审查包的路径——以及对该任务有约束力的全局约束。
- 你交给审查者的全局约束段落决定了它关注的重点。从计划的全局约束（Global Constraints）部分或规格说明中逐字复制具有约束力的要求：精确值、精确格式，以及明确写出的组件间关系（“布局与 X 相同”“与 Y 匹配”）。审查者模板已包含流程规则（YAGNI、测试规范、审查方法）——约束段落专门用来写**本项目**的规格说明所要求的内容。
- 除非有具体且与该任务直接相关的理由，否则不要添加“检查所有用法”或“如有用则运行竞态测试”等开放式指令
- 不要让审查者在同一份代码上重跑实施者已经运行过的测试——实施者的报告中有测试证据
- 不要替审查者预判问题——绝不能指示审查者忽略或不标记某个具体问题。如果你认为某项发现可能是误报，让审查者先提出来，再在审查循环中裁决。如果你正在写的提示词中出现了“不要标记”“不要把 X 当作缺陷”“最多算 Minor”或“计划选择了”——停下来：你正在预判，通常是为了省掉一轮审查。
如果审查者报告了“⚠️ 无法从差异中验证”的条目，在将任务标记为完成之前，阅读 [references/cannot-verify.md](references/cannot-verify.md)。

模板：[task-reviewer-prompt.md](task-reviewer-prompt.md)

### 4. 修复循环

只要审查报告指出规格说明符合性为 ❌、发现任何 Critical（严重）或 Important（重要）级别的问题，或者有你已确认为实际缺漏的 ⚠️ 条目，就会触发修复循环。

触发后，阅读 [references/fix-loop.md](references/fix-loop.md) 并遵照执行。每轮开始前都要重读，即使本次会话中已经读过也不例外：其中规定了轮数上限、熔断机制和每轮要写入台账的那一行内容，而你对这些内容的记忆在上下文压缩后会丢失。

### 5. 完成任务

审查通过且没有遗留问题时，或已达到轮数上限且所有未解决的问题都已作出裁决并暂搁时，在处理其他记录工作的同一条消息中，向台账追加一行完成记录：

- `Task <N>: complete (commits <base7>..<head7>, review clean)`
- `Task <N>: complete (commits <base7>..<head7>, <K> parked)`（触发熔断后）

然后将待办事项标记为完成并继续。只要审查中仍有 Critical/Important 级别的问题既未修复，也未在达到上限后作出裁决并暂搁，就绝不能转到下一项任务。

## 最终审查

所有任务都完成后，阅读 [references/final-review.md](references/final-review.md) 并遵照执行。其中说明了如何审查整个分支、如何进行唯一一轮集中修复，以及如何收尾。

## 常见的自我辩解

| 借口 | 实际情况 |
|--------|---------|
| “已经基本符合规格说明了” | 审查者发现与规格说明有出入 = 尚未完成。要么修复，要么达到上限后裁决——只有这两条出路。 |
| “我自己修，派遣子代理太费事” | 协调智能体亲自修复会污染自己的上下文，还会跳过审查。恢复原来的实施者。 |
| “再来一轮就能收敛了” | 超过上限，再多几轮也不会收敛——这是结构性问题。作出裁决，安排后续处理。 |
| “反正审查者总会再找出新问题” | 限定范围的复审只验证修复，不能偏离范围。在未改动的代码中新发现的问题记入台账，不进入修复循环。 |
| “这条发现显然是错的，我就不管了” | 只有达到上限时你才作裁决，每项裁决都要记入台账。禁止悄悄丢弃。 |
| “修复改动很小，跳过复审吧” | 回归缺陷正是通过未经审查的修复混进来的。每轮都以限定范围的复审结束。 |
| “审查拖慢了循环” | 没有审查的循环只是反复改动却不加验证。审查是循环的刹车和方向盘。 |
| “记台账是额外负担” | 上下文压缩之后，能保留下来的是台账。曾有协调智能体因没有台账，把已经完成的一整批任务又派发了一遍。 |
| “实施者自己派了审查者——白捡一份额外保障” | 那是多占了一个席位，重复审查同一份差异；真正把关的是任务审查。执行任务的智能体自行派遣审查者，是需要标记的缺陷，不是严谨的表现。 |
