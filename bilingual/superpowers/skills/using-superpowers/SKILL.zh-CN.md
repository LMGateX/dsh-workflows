---
name: using-superpowers
description: "开始任何对话时使用，说明如何查找和使用 Skill，要求在作出任何回应（包括提出澄清问题）之前调用 Skill。"
---

<SUBAGENT-STOP>
如果你是被派来执行特定任务的子代理，请忽略本 Skill。
</SUBAGENT-STOP>

<EXTREMELY-IMPORTANT>
只要你认为某个 Skill 哪怕有 1% 的可能适用于手头的工作，就绝对必须调用它。

如果某个 Skill 适用于你的任务，你就没有选择。你必须使用它。

这点不容商量。不能找借口绕过去。
</EXTREMELY-IMPORTANT>

## 规则

**在作出任何回应或采取任何行动之前，先调用相关或被要求使用的 Skill**——包括提出澄清问题、探索代码库或检查文件之前。如果调用后发现它不适合当前情况，就不必继续使用。

**进入计划模式之前：**如果还没做过头脑风暴，先调用 brainstorming Skill。

然后说明“正在使用 [skill] 来 [purpose]”，并严格遵循该 Skill。如果它有核对清单，就为每一项创建一个待办事项。

## Skill 优先级

多个 Skill 同时适用时，流程类 Skill 优先——它们确定做法，再由实现类 Skill（如 frontend-design）执行。brainstorming 和 systematic-debugging 是 Superpowers 最常用的流程类 Skill，但这条规则适用于所有流程类 Skill。

- “我们来做 X” → 先用 superpowers:brainstorming，再用实现类 Skill。
- “修复这个错误” → 先用 superpowers:systematic-debugging，再用领域类 Skill。

## 警示信号

出现以下想法就要停下来——你在给自己找借口：

| 想法 | 实际情况 |
|---------|---------|
| “这只是个简单的问题” | 问题也是任务。检查有没有适用的 Skill。 |
| “我得先了解更多背景” | 检查 Skill 必须先于提出澄清问题。 |
| “让我先探索一下代码库” | Skill 会告诉你该怎么探索。先检查。 |
| “我可以快速查一下 Git 或文件” | 文件里没有对话上下文。检查有没有适用的 Skill。 |
| “让我先收集信息” | Skill 会告诉你该怎么收集信息。 |
| “这用不着正式的 Skill” | 有适用的 Skill 就要用。 |
| “我记得这个 Skill” | Skill 会不断演变。阅读当前版本。 |
| “这不算任务” | 行动就是任务。检查有没有适用的 Skill。 |
| “用这个 Skill 太小题大做了” | 简单的事情也会变复杂。用它。 |
| “我就先做这一件事” | 做任何事之前都要先检查。 |
| “感觉这样很有成效” | 缺乏章法的行动会浪费时间。Skill 能防止这种情况。 |
| “我知道这是什么意思” | 理解概念不等于使用 Skill。调用它。 |

## 平台适配

如果下方列出了你的运行环境，请阅读对应的参考文件，了解特殊说明：

- Claude Code: `references/claude-code-tools.md`
- Codex: `references/codex-tools.md`
- Pi: `references/pi-tools.md`
- Antigravity: `references/antigravity-tools.md`
- Hermes Agent: `references/hermes-tools.md`
- Muse: `references/muse-tools.md`

## 用户指令

用户指令（CLAUDE.md、AGENTS.md、GEMINI.md 等文件中的指令，以及直接提出的要求）优先于 Skill，Skill 又优先于默认行为。只有人类搭档明确要求时，才可跳过 Skill 的工作流或指令。
