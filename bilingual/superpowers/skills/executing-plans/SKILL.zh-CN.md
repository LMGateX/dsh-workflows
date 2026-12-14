---
name: executing-plans
description: 当你在当前会话中亲自担任实现者、执行实施计划时使用——人类搭档选择了就地执行，或当前没有可用的子代理工具。
---

# 执行计划

在本次会话中亲自逐项执行计划：不为每项任务单独派遣实现子代理，也不为每项任务单独安排审查者。最后用全新的上下文对整个分支做一次审查。

**为什么要就地执行：** 子代理驱动开发要为每项任务分别安排一名新的实现者和一名新的审查者，两者都要从头重读代码库。就地执行只需一个上下文（你的）和最后一名审查者。代价是每项任务不再有全新的上下文，也不再有人帮你复核。本 Skill 通过其他方式保留这两者带来的好处：任务简报就是规格说明，进度台账就是你的记忆，TDD 是每项任务的过关标准，最后的审查者负责复核。

**核心原则：** 计划已经考虑好了该怎么做。严格照计划执行，每一步都要用你亲眼见过先失败再通过的测试来证明，并留下即使你忘记了也能查到的记录。

**绝不直接在主分支上执行：** 如果当前位于 `main` 或 `master`，第一件事就是为这份计划创建分支（见“准备工作”）。除非人类搭档明确要求使用主分支，否则本计划的任何提交都不得落到主分支上。

**过程说明：** 两次工具调用之间最多简短说明一行——台账和工具结果会留下记录。

**连续执行：** 不要在任务之间停下来向人类搭档确认。他们选择就地执行是为了减少开销，不是为了每项任务后都要回答“要继续吗？”。一口气执行完计划中的所有任务。

**做出裁决，不要停滞。** 遇到冲突、歧义或计划缺陷，就做出决定。规格说明具有最终约束力，计划给出落实它的理据，两者都没有答案时由你判断。每项决定都要按 `Ruling: <what you decided> — <why> — <what it costs if wrong>` 记入台账，然后继续。偏离计划却不在台账中记录裁决，就是私下做了决定。

当且仅当遇到以下四种情况时才停下：操作不可逆或具有破坏性；涉及安全敏感操作；会在本工作树之外产生按惯例应事先征询意见的影响（合并、推送到共享分支、发布）；计划的缺陷严重到不论走哪条路都只能靠猜。遇到这些情况，停下来询问。

## 何时使用

- 你已有一份由 superpowers:writing-plans 生成的计划，且人类搭档在交接时选择了就地执行。
- 你的运行环境没有子代理工具（参见 `../using-superpowers/references/` 中各平台的参考资料）。绝不要假装派遣了子代理；直接在这里执行计划。
- 各项任务基本独立——这与 superpowers:subagent-driven-development 的前提条件相同。

如果计划已写明全部细节，就地执行只需照着写并测试：会话使用中等能力的模型就能胜任，只有最终审查才值得用能力最强的模型，本 Skill 会单独派遣审查者来做这件事。人类搭档选择就地执行时，要向他们说明这一点。

如果人类搭档希望每项任务都通过审查才能过关，或者计划长到后面的任务必须在压缩过的上下文中执行，优先使用 superpowers:subagent-driven-development。长计划仍然可以就地执行——有台账就能恢复进度——但越到最后，你能分给任务的精力就越少。

## 流程

```dot
digraph process {
    rankdir=TB;

    subgraph cluster_per_task {
        label="Per Task";
        "task-start: brief + BASE; read the brief" [shape=box];
        "Work the steps in order: TDD, run every verification, read every output" [shape=box];
        "Step output matches plan's Expected?" [shape=diamond];
        "Plan wrong? Rule and ledger. Code wrong? systematic-debugging" [shape=box];
        "Commit as the plan's commit steps say" [shape=box];
        "Completion contract met?" [shape=diamond];
        "task-done: run tests, ledger the result; mark todo complete" [shape=box];
    }

    "Setup: worktree, workspace + ledger, read plan + spec, pre-flight scan" [shape=box];
    "More tasks remain?" [shape=diamond];
    "Final whole-branch review (fresh reviewer if you have one)" [shape=box];
    "Re-grade, then: Critical/Important → ONE fix pass, each fix RED→GREEN + green suite; Minor → ledger" [shape=box];
    "Final review clean: delete this plan's workspace" [shape=box];
    "Use superpowers:finishing-a-development-branch" [shape=box style=filled fillcolor=lightgreen];

    "Setup: worktree, workspace + ledger, read plan + spec, pre-flight scan" -> "task-start: brief + BASE; read the brief";
    "task-start: brief + BASE; read the brief" -> "Work the steps in order: TDD, run every verification, read every output";
    "Work the steps in order: TDD, run every verification, read every output" -> "Step output matches plan's Expected?";
    "Step output matches plan's Expected?" -> "Plan wrong? Rule and ledger. Code wrong? systematic-debugging" [label="no"];
    "Plan wrong? Rule and ledger. Code wrong? systematic-debugging" -> "Work the steps in order: TDD, run every verification, read every output";
    "Step output matches plan's Expected?" -> "Commit as the plan's commit steps say" [label="yes, last step"];
    "Commit as the plan's commit steps say" -> "Completion contract met?";
    "Completion contract met?" -> "Work the steps in order: TDD, run every verification, read every output" [label="no - finish the task"];
    "Completion contract met?" -> "task-done: run tests, ledger the result; mark todo complete" [label="yes"];
    "task-done: run tests, ledger the result; mark todo complete" -> "More tasks remain?";
    "More tasks remain?" -> "task-start: brief + BASE; read the brief" [label="yes"];
    "More tasks remain?" -> "Final whole-branch review (fresh reviewer if you have one)" [label="no"];
    "Final whole-branch review (fresh reviewer if you have one)" -> "Re-grade, then: Critical/Important → ONE fix pass, each fix RED→GREEN + green suite; Minor → ledger";
    "Re-grade, then: Critical/Important → ONE fix pass, each fix RED→GREEN + green suite; Minor → ledger" -> "Final review clean: delete this plan's workspace";
    "Final review clean: delete this plan's workspace" -> "Use superpowers:finishing-a-development-branch";
}
```

## 准备工作

确保在隔离的工作区中开展工作：使用 superpowers:using-git-worktrees 创建工作区或核实已有的工作区。未经人类搭档明确同意，绝不要在 main/master 分支上开始实现。

**首次编辑前先建分支。** 运行 `git branch --show-current`。如果输出 `main` 或 `master`，在改动任何文件之前先为本计划创建分支（通过 superpowers:using-git-worktrees 创建工作树，或至少运行 `git switch -c <plan-file-basename>`），所有提交都在该分支上完成。这不属于需要停下的情况：无需许可，做完就继续。只有人类搭档明确说了要在主分支上工作，才能在主分支上提交。“执行计划”“实现它”和“开始吧”只是要求你做这项工作，并不意味着同意把它放到主分支上。在最终消息中写明分支名。

上下文压缩后，对话记忆不会保留下来。就地执行时一旦忘记进度，你就会重新实现已经提交过的任务——这和控制器重复派遣任务是同一种错误，只不过消耗的是你自己的上下文。用台账文件跟踪进度，不要只靠待办事项。运行环境的待办列表用于实时查看，台账才是正式记录。

工作区和台账与 superpowers:subagent-driven-development 共用——目录和格式都相同——因此计划可以中途更换执行者，新执行者能根据同一份台账接着做。

- 每份计划都有自己的工作区：启动 Skill 时，在执行计划的工作树中使用脚本的绝对路径运行 `bash ../subagent-driven-development/scripts/sdd-workspace PLAN_FILE`。它会输出本计划被 Git 忽略的目录（`<repo-root>/.superpowers/sdd/<plan-basename>/`），**本计划**的所有产物都存放在这里：台账、简报、审查包。绝不能读写其他计划的目录。
- 在 `<workspace>/progress.md` 查找本计划的台账。如果首行写的是你的计划文件，那么凡是有 `Task <N>: complete` 记录的任务都**已完成**——不要重做；从第一个没有该记录的任务继续。即使你的上下文已不记得做过这些提交，它们仍在 Git 中：压缩后要相信台账和 `git log`，而不是自己的记忆。如果台账首行写的是另一份计划文件，那是其他计划的进度：不要动它，另建一份自己的新台账。
- 创建台账时，首行写明其身份：`# SDD ledger — plan: <plan file path>`。
- `git clean -fdx` 会销毁工作区（这是 Git 忽略的临时目录）；若发生这种情况，根据 `git log` 恢复已完成任务的记录。裁决和暂缓处理的轻微问题不在 Git 中，会丢失。

通读一遍计划，记下背景和全局约束（Global Constraints），为每项任务创建一条待办事项。如果计划指明了规格说明（Spec），也要阅读：规格说明是计划立论的权威依据，计划内部的冲突要以它为准。若无法查阅对应的规格说明，在台账中注明——没有规格说明时做出的裁决都是暂定的。

**必用的子 Skill：** 现在就加载 superpowers:test-driven-development，必须在任务 1 之前完成。它约束下文每项任务的每一步；即使计划的步骤里已写着“先编写会失败的测试”，你也必须阅读它。

在任务 1 之前，检查计划中各任务之间是否有冲突。计划里的接口（Interfaces）区块会指明检查位置：凡是使用了前面某项任务产出的任务，都在台账中记一行——列出两项任务，对照前者的产出与后者所需的输入，写明检查结果。没有共享内容的任务无需记录；如果所有任务都没有共享内容，只记一行 `Pre-flight: no shared interfaces`。对每行暴露出的冲突，以规格说明为准做出裁决，记在对应行旁边，然后开始任务 1。各项任务自身的文字内容等读到对应简报时再检查，不在这里检查。

## 任务循环

你输出的所有内容和每次工具调用的结果，都会在本次会话的剩余时间里一直占用上下文。把冗长的测试输出重定向到工作区内的文件，只读末尾；阅读任务简报，不要通读整份计划。

### 1. 接手任务

- 在执行计划的工作树中，使用本 Skill 脚本的绝对路径运行 `bash scripts/task-start PLAN_FILE N`。一次调用就会输出简报路径和 BASE（划定本任务提交范围的起点提交）。每项任务都要读简报，哪怕你还记得准备工作中读到的内容：你记得的只是概要，简报里才有确切的值、签名和测试用例。
- 将该任务的待办状态标记为 in_progress。

每次工具调用都是一个会重读全部上下文的回合。记账要随工作一起做——在提交的同一次调用中追加台账记录，绝不要为此单独调用工具。

### 2. 逐步执行

计划的步骤已按 RED-GREEN（先红后绿）的顺序排列；遵循准备阶段加载的 superpowers:test-driven-development，按此顺序执行。测试步骤的代码要先写、先运行。亲眼看到测试失败本身就是一个步骤，不是走过场——实现还不存在，测试却通过了，这本身就揭示了测试的问题。

凡是要运行命令的步骤都有一行 `Expected:`。运行命令，阅读输出，进行比对。结果有三种：

- **相符。** 进入下一步。
- **代码有误。** 使用 superpowers:systematic-debugging。找出原因；绝不要为了让步骤输出符合预期而只修补表面症状。
- **计划有误**——某一步与规格说明矛盾、前面任务提供的接口与本任务需要的接口不符，或某条命令根本无法奏效。裁定满足规格说明所需的最小改动，按 `Task <N>: Ruling: <finding> — <what you decided and why>` 记入台账，然后继续。裁决要靠记录传递，不能靠记忆：后续涉及同一接口的任务从台账中读取裁决。

按照计划中的提交步骤提交。一个任务跨多个提交也没问题；划定审查范围的起点是 BASE，绝不是 `HEAD~1`。

### 3. 完成契约

在台账中写入任务完成记录之前，以下各项必须全部成立，且本次会话中要有证据——不能因为差异看起来正确就推断它们成立：

- 简报中指明的每个测试都存在，在本任务中都运行过，而且你读过输出。
- 该任务的最后一次测试运行已通过——这次运行由 `task-done` 执行，它会把命令、退出状态、摘要行和日志文件名写入台账记录。
- 简报中的每一行 `Expected:` 都已与实际输出比对过。
- 每一处偏离简报的地方，在台账中都有一行 `Ruling:` 记录。

**必用的子 Skill：** 能否宣称任务完成，由 superpowers:verification-before-completion 规定。缺少任何一项，任务就不算完成：把它做完。

### 4. 完成任务

在执行计划的工作树中，使用本 Skill 脚本的绝对路径运行 `bash scripts/task-done PLAN_FILE N BASE -- <test command>`，测试命令使用简报为整项任务指定的那条。脚本会运行测试，在工作区保留完整输出，打印末尾内容，并且仅在测试通过时向台账追加以下完成记录：

`Task <N>: complete (commits <base7>..<head7>, tests: <command> → exit 0 — <last line> (log: task-<N>-tests.log))`

运行失败时不会写入任何记录；任务尚未完成。写入记录后，将待办事项标记为已完成，接手下一项任务。

## 最终审查

在生成审查包之前，完成计划的收尾章节。最后一项任务的简报到其后的第一个计划级标题为止（`task-brief` 会指出该标题），因此从那里开始的内容不在任何简报中。阅读这些章节，执行其中列出的每一项检查，逐行比对 `Expected:`；如果有失败项，先像处理失败步骤一样修复，再生成审查包。给计划编写者的说明（自我审查、执行交接）不属于执行步骤。

在执行计划的工作树中，使用脚本的绝对路径运行 `bash ../subagent-driven-development/scripts/review-package PLAN_FILE MERGE_BASE HEAD`（MERGE_BASE 为分支的起始提交，例如可通过 `git merge-base main HEAD` 获取），然后根据它输出的文件进行审查。

**有子代理工具时：** 用可用模型中能力最强的一个派遣审查者——审查整个分支需要判断力。使用 superpowers:requesting-code-review 的 [code-reviewer.md](../requesting-code-review/code-reviewer.md)，提供审查包路径、计划和规格说明的路径、计划中“审查重点”（Review Focus）一节的原文（如果有；其中列出了计划中的测试未覆盖的输入类别和故障模式，审查者要有针对性地逐项检查），并指明台账中 `Ruling:` 各行的位置，方便审查者权衡你的决定。明确指定模型；省略时会继承会话的模型，而它未必是能力最强的。这是整个执行过程中唯一一次使用全新上下文的机会。不要跳过，也不要用自己阅读差异来代替。

**没有子代理工具时：** 阅读 code-reviewer.md，在最后一项任务的完成记录写入台账之后，单独进行一轮审查，亲自对照审查包完成上述审查。在台账中写入 `Final review: self-review (no subagent tool)`，并在最终消息中说明：作者自审不如由新的审查者审查可靠，合并前由人类搭档决定这样是否足够。

先将所有发现的问题分类，再着手处理。审查者给出的严重程度标签只是建议；把关的是你。审查者的“暂不判断”（Declined to judge）清单也归你处理：其中每一行都要像计划冲突一样，由你做出裁决并记入台账——`Final: Ruling: <behavior the reviewer set aside> — <what a reasonable person using this software gets, and why that stands or why it is now a finding> — <cost if wrong>`。先按实际影响重新定级：规格说明是一份愿景文档，问题的等级取决于软件按现状发布后，一个通情达理的用户实际会遇到什么，而不是规格说明是否列出了触发问题的输入。审查者若仅因规格说明未提及就把问题定为 Minor，评判的是规格说明，而不是实际影响。然后：

- **Critical（严重）和 Important（重要）** 的问题进入修复轮次。
- **Minor（轻微）** 的问题按 `Final: minor (deferred): <one-liner>` 记入台账，并在最终消息的“暂缓处理的轻微问题”中列出。轻微问题绝不进入修复轮次，也绝不转成裁决——裁决是针对冲突做出的决定，不是记下你没有采纳某条润色建议。

亲自修复 Critical 和 Important 级别的问题——你就是这里的实现者——只做**一轮**。每项修复都靠 TDD 验证，而不是靠第二名审查者：写出能复现问题的测试，亲眼看到它失败，让它通过，然后运行完整测试套件。每项修复都按 `Final: fixed <finding> — <test name> RED→GREEN, suite <N>/<N>` 记入台账。测试没有先失败过，修复就不算验证过；修复一轮后如果测试套件没有全部通过，这一轮就还没结束。不要再派人复审：那只会重读一遍差异，而覆盖问题的测试已经回答了“是否已解决”，完整测试套件的运行结果也已回答了“是否破坏了其他功能”。

你决定不修复的问题要作为裁决记录——`Final: Ruling: <finding> — <why the code stands> — <cost if wrong>`——并通过裁决清单告知人类搭档。没有第二轮修复。

## 收尾

删除任何内容之前，先把台账中所有包含 `Ruling:` 的行按裁决先后顺序汇集到最终消息的“我做出的裁决”一节，每项都要说明判断错误的代价；把所有包含 `minor (deferred)` 的行汇集到“暂缓处理的轻微问题”一节。两份清单都必须完整无遗漏。只有通过最终消息，人类搭档才能得知你替他们做了哪些决定，以及哪些问题你选择了不处理。

最终审查已无待解决的问题且相关修复已提交后，删除本计划的工作区目录——现在由 Git 历史保存记录。同级目录属于其他计划，不要动。

使用 superpowers:finishing-a-development-branch。

## 常见借口

| 借口 | 实情 |
|--------|---------|
| “他们说要实现它，仓库又在 main 上，那直接用 main 就行。” | 他们要求的是完成工作，并没有指定把成果放在哪里。先建分支；等他们准备好了再由他们合并。 |
| “我记得任务 N 写了什么。” | 你记得的是概要。确切的值在简报里。去读简报。 |
| “计划里的代码是对的，不用看测试失败了。” | 你没见过它失败的测试什么也证明不了。这本身就是一步。运行它。 |
| “我最后再跑完整套件，不用每一步都跑。” | 每步都运行才能知道是哪一步引发了故障。任务结束时的运行是契约要求，不能替代逐步运行。 |
| “计划这里写错了，我直接按正确的方式做就行。” | 做正确的事，同时把裁决记入台账。偏离计划却不记账，就是私下做了决定。 |
| “等做完几项任务再补写台账。” | 上下文压缩不会等你方便了才发生。每项任务记一行，与提交放在同一条消息中。 |
| “开始下一项任务前，我先问问他们。” | 他们选择就地执行是为了减少开销。反复询问进度反而会消耗他们的时间。只有那四种情况才能让你停下。 |
| “我仔细看过自己的差异了，最终审查者是多余的。” | 同一个作者，同样的盲点。审查者是本次执行中唯一带着全新上下文参与的人。 |
| “改动这么小，测试应该能通过。” | “应该”不是证据。契约要求提供命令及其输出。 |
| “子代理又慢又贵，我把最终审查也跳过吧。” | 就地执行已经省去了逐项审查者。对整个分支做一次审查是下限，不是上限。 |
| “审查者说是 Minor，那就是 Minor。” | 这个标签评判的是规格说明没有提及的部分。要评判用户实际遇到的情况。先重新定级，再把关。 |
| “修复方法显而易见，不用先写会失败的测试。” | 先失败的测试是证明问题确实存在、现在已解决的唯一证据。没有它，你手里只有一份差异和一厢情愿的期待。 |
| “顺手把轻微问题也修了吧。” | 每修一个轻微问题，就要多写一个测试、多做一次修复、多运行一次套件，而搭档并没有要求这些。记入台账，交给搭档决定。 |
