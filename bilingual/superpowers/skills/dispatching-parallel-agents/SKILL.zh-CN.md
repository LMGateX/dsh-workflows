---
name: dispatching-parallel-agents
description: 当你面临至少两项独立任务，且无需共享状态、彼此没有先后依赖即可开展工作时使用。
---

# 并行派遣智能体

## 概述

将任务委派给各有专长、上下文相互隔离的智能体。为它们精心编写指令、准备上下文，确保它们专注于各自的任务并顺利完成。绝不能让它们继承你的会话上下文或历史记录——由你为它们准备恰好够用的内容。这样也能为你自己的协调工作保留上下文空间。

遇到多个互不相关的故障（不同的测试文件、不同的子系统、不同的缺陷）时，逐个排查很浪费时间。各项排查相互独立，可以并行开展。

**核心原则：** 每个独立的问题域派遣一个智能体。让它们并发工作。

## 何时使用

```dot
digraph when_to_use {
    "Multiple failures?" [shape=diamond];
    "Are they independent?" [shape=diamond];
    "Single agent investigates all" [shape=box];
    "One agent per problem domain" [shape=box];
    "Can they work in parallel?" [shape=diamond];
    "Sequential agents" [shape=box];
    "Parallel dispatch" [shape=box];

    "Multiple failures?" -> "Are they independent?" [label="yes"];
    "Are they independent?" -> "Single agent investigates all" [label="no - related"];
    "Are they independent?" -> "Can they work in parallel?" [label="yes"];
    "Can they work in parallel?" -> "Parallel dispatch" [label="yes"];
    "Can they work in parallel?" -> "Sequential agents" [label="no - shared state"];
}
```

**适用情形：**
- 至少 3 个测试文件中的测试失败，且根因不同
- 多个子系统各自发生故障，彼此独立
- 无需其他问题的上下文就能理解每个问题
- 各项排查之间没有共享状态

**不适用情形：**
- 故障彼此相关（修好一个可能连带修好其他故障）
- 需要了解完整的系统状态
- 智能体之间会相互干扰

## 操作模式

### 1. 识别独立的问题域

按出问题的功能对故障分组：
- 文件 A 中的测试：工具审批流程
- 文件 B 中的测试：批次完成时的行为
- 文件 C 中的测试：中止功能

各个问题域相互独立——修复工具审批不会影响中止测试。

### 2. 为智能体创建范围明确的任务

为每个智能体提供：
- **具体范围：** 一个测试文件或一个子系统
- **明确目标：** 让这些测试通过
- **约束条件：** 不要修改其他代码
- **预期输出：** 概述发现了什么问题、做了哪些修复

### 3. 并行派遣

在同一条回复中发出全部三次子代理派遣请求——它们会并行运行：

```text
子代理（general-purpose）：“修复 agent-tool-abort.test.ts 中失败的测试”
子代理（general-purpose）：“修复 batch-completion-behavior.test.ts 中失败的测试”
子代理（general-purpose）：“修复 tool-approval-race-conditions.test.ts 中失败的测试”
# 三个子代理并发运行。
```

一条回复中多次调用派遣工具 = 并行执行。每条回复只调用一次 = 串行执行。

### 4. 审查并集成

智能体返回结果后：
- 阅读每份摘要
- 确认各项修复互不冲突
- 运行完整测试套件
- 集成所有改动

## 智能体提示词的结构

好的智能体提示词应当：
1. **聚焦**——只涉及一个明确的问题域
2. **自包含**——提供理解问题所需的全部上下文
3. **明确输出要求**——智能体应返回什么？

```markdown
修复 src/agents/agent-tool-abort.test.ts 中失败的 3 个测试：

1. "should abort tool with partial output capture" —— 预期消息中包含 'interrupted at'
2. "should handle mixed completed and aborted tools" —— 执行很快的工具本应正常完成，却被中止了
3. "should properly track pendingToolCount" —— 预期得到 3 个结果，实际得到 0 个

这些是时序或竞态条件问题。你的任务是：

1. 阅读测试文件，理解每个测试验证的内容
2. 找出根因——是时序问题，还是确实存在缺陷？
3. 通过以下方式修复：
   - 用基于事件的等待替代随意设定的超时时间
   - 如果发现中止功能的实现有缺陷，就修复它
   - 如果被测行为已改变，就调整测试预期

绝不能只是延长超时时间——要找出真正的问题。

返回：概述你发现了什么问题、做了哪些修复。
```

## 常见错误

**❌ 范围过大：** “修复所有测试”——智能体会失去方向
**✅ 具体明确：** “修复 agent-tool-abort.test.ts”——范围集中

**❌ 没有上下文：** “修复竞态条件”——智能体不知道问题在哪里
**✅ 提供上下文：** 贴出错误消息和测试名称

**❌ 没有约束：** 智能体可能会把一切都重构一遍
**✅ 给出约束：** “绝不要修改生产代码”或“只修复测试”

**❌ 输出要求含糊：** “修好它”——你不知道具体改了什么
**✅ 具体明确：** “返回根因和改动的摘要”

## 何时不应使用

**故障相关：** 修复一个故障可能连带解决其他故障——先放在一起排查
**需要完整上下文：** 必须查看整个系统才能理解问题
**探索性调试：** 你还不知道哪里出了问题
**共享状态：** 智能体会相互干扰（编辑相同的文件、使用相同的资源）

## 会话中的真实案例

**场景：** 大规模重构后，3 个文件中共有 6 个测试失败

**失败情况：**
- agent-tool-abort.test.ts：3 个失败（时序问题）
- batch-completion-behavior.test.ts：2 个失败（工具未执行）
- tool-approval-race-conditions.test.ts：1 个失败（执行次数 = 0）

**判断：** 问题域相互独立——中止逻辑、批次完成行为和竞态条件三者各自独立

**派遣：**
```
智能体 1 → 修复 agent-tool-abort.test.ts
智能体 2 → 修复 batch-completion-behavior.test.ts
智能体 3 → 修复 tool-approval-race-conditions.test.ts
```

**结果：**
- 智能体 1：用基于事件的等待替代了超时等待
- 智能体 2：修复了事件结构中的缺陷（threadId 位置错误）
- 智能体 3：增加了等待异步工具执行完毕的逻辑

**集成：** 所有修复相互独立、没有冲突，完整测试套件全部通过

## 验证

智能体返回结果后：
1. **审查每份摘要**——了解改动内容
2. **检查冲突**——智能体是否修改了同一段代码？
3. **运行完整测试套件**——验证所有修复合在一起仍然有效
4. **抽查**——智能体可能会犯系统性错误
