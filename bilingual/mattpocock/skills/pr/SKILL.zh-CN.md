---
name: pr
description: "编写 PR 正文时使用。"
metadata:
  credits:
    skill: show-me
    author: Dex Horthy
    organisation: Humanlayer
    url: "https://github.com/humanlayer/skills/blob/main/plugins/show-me/skills/show-me/SKILL.md"
---

使用以下模板编写 PR 正文：

```markdown
## 概要

<diagram, diff-sketch, or tree>

## 证据

- **变更前：** <screenshot/output/failing test run>
  **变更后：** <screenshot/output/passing test run>

## 合并风险

**门的类型：** <one-way or two-way>

<optional: description>

**影响范围：** <one-word description>

<optional: potential ramifications of merge>
```

## 各部分写法

省去一切开场白，文字保持简短。使用 `GLOSSARY.md` 中用户的领域用语。

### 概要

选择能讲清要点的最小视图。

- 用伪代码展示逻辑或算法：

```text
on(save)
  if content is unchanged
    return cached result
  write new content
  return fresh result
```

- 用调用树展示运行时控制流：

```text
submitForm
  createSession
    persistPrompt
    launchAgent
  navigateToSession
```

- 用组件树展示 UI 结构，包括重要的状态和模块边界：

```text
<SessionPage> (apps/example/src/routes/session.tsx)
  useSessionEvents()
  <SessionToolbar>
    <RunSkillButton> (packages/ui)
```

- 用层级较浅的文件树展示文件职责或大范围重构：

```text
src/
├── commands/       # parses user actions
├── sessions/       # owns session state
└── transport/      # sends API requests
```

- 用 Mermaid 展示组件交互、控制流或数据流：

```mermaid
sequenceDiagram
    participant User
    participant UI
    participant Daemon
    User->>UI: choose command
    UI->>Daemon: send expanded prompt
    Daemon-->>UI: stream result
```

- 如果重点在于改动了什么，而且周围的结构已经存在，就使用 `diff`。让差异展示的形式与主题相匹配。

组件变更：

```diff
 <SessionPage>
   useSessionEvents()
   <SessionToolbar>
+    <RunSkillButton />
   <SessionTimeline>
+    <SkillResultCard />
```

文件布局变更：

```diff
 src/
 ├── commands/
+│   └── show-me.ts       # expands the slash command
 ├── sessions/
-└── transport.ts
+└── transport/
+    ├── client.ts
+    └── stream.ts
```

调用树或调用栈变更：

```diff
 submitForm
   createSession
     persistPrompt
+    expandSkillMention
     launchAgent
-  navigateToSession
+  navigateToSession
+    subscribeToEvents
```

状态或控制流变更：

```diff
 on(save)
-  write content
+  if content is unchanged
+    return cached result
+  write new content
+  invalidate cache
```

- 如果大部分内容都是新增的、省略上下文会掩盖归属或顺序，或用户需要可直接复制的目标结构，就展示整个代码块：

```ts
function expandSkill(command: string): string {
  const skillName = command.slice(1);
  return `use the ${skillName} skill`;
}
```

#### 指引

把每幅图示放在它所说明的简短文字旁边。只保留回答用户当前问题所需的调用、文件、属性、状态和边界，或用于解决当前讨论事项的备选方案。

可以选用其中一种，也可以用几种，但你大概用不着全部。自行判断，不要让用户应接不暇。

### 证据

提供具体证据，证明变更有效。展示变更前后的对比。

如果环境支持截图，且变更在视觉上可见，截图就是 S 级证据。

实际运行得到的证据属于 A 级，如测试结果、控制台输出。用伪代码展示具体是哪项测试在变更前失败、变更后通过。

### 合并风险

说明这是一扇单向门还是双向门。双向门可以原路返回，单向门则不能。回滚成本低的 PR 风险较小。涉及破坏性操作或难以撤销的决策的变更属于单向门。

影响范围指此 PR 引入的变更可能产生的影响或波及的范围。考虑所有可能性，例如布局偏移、导致使用方功能失效、影响移动端的响应式表现等。
