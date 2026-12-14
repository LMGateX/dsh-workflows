# 追溯根因

## 概述

缺陷往往在调用栈深处才显现出来（在错误的目录中执行 git init、在错误的位置创建文件、用错误的路径打开数据库）。你的本能反应是在出错的地方修复，但那只是治标。

**核心原则：** 沿调用链反向追溯，直到找到最初的触发点，再从源头修复。

## 何时使用

```dot
digraph when_to_use {
    "Bug appears deep in stack?" [shape=diamond];
    "Can trace backwards?" [shape=diamond];
    "Fix at symptom point" [shape=box];
    "Trace to original trigger" [shape=box];
    "BETTER: Also add defense-in-depth" [shape=box];

    "Bug appears deep in stack?" -> "Can trace backwards?" [label="yes"];
    "Can trace backwards?" -> "Trace to original trigger" [label="yes"];
    "Can trace backwards?" -> "Fix at symptom point" [label="no - dead end"];
    "Trace to original trigger" -> "BETTER: Also add defense-in-depth";
}
```

**适用情况：**
- 错误发生在执行流程深处（而非入口处）
- 堆栈跟踪显示调用链很长
- 不清楚无效数据源自何处
- 需要找出是哪项测试或哪段代码触发了问题

## 追溯过程

### 1. 观察症状
```
Error: git init failed in ~/project/packages/core
```

### 2. 找出直接原因
**是哪段代码直接导致了这个问题？**
```typescript
await execFileAsync('git', ['init'], { cwd: projectDir });
```

### 3. 追问：是谁调用了它？
```typescript
WorktreeManager.createSessionWorktree(projectDir, sessionId)
  → 由 Session.initializeWorkspace() 调用
  → 由 Session.create() 调用
  → 由测试在 Project.create() 处调用
```

### 4. 继续向上追溯
**传入的是什么值？**
- `projectDir = ''`（空字符串！）
- 将空字符串用作 `cwd` 时，它会被解析为 `process.cwd()`
- 那正是源码目录！

### 5. 找到最初的触发点
**空字符串是从哪儿来的？**
```typescript
const context = setupCoreTest(); // Returns { tempDir: '' }
Project.create('name', context.tempDir); // Accessed before beforeEach!
```

## 添加堆栈跟踪

无法手动追溯时，添加调试插桩：

```typescript
// Before the problematic operation
async function gitInit(directory: string) {
  const stack = new Error().stack;
  console.error('DEBUG git init:', {
    directory,
    cwd: process.cwd(),
    nodeEnv: process.env.NODE_ENV,
    stack,
  });

  await execFileAsync('git', ['init'], { cwd: directory });
}
```

**关键：** 测试中使用 `console.error()`（不要用日志记录器，消息可能不会显示）

**运行并捕获输出：**
```bash
npm test 2>&1 | grep 'DEBUG git init'
```

**分析堆栈跟踪：**
- 查找测试文件名
- 找到触发调用的行号
- 找出规律（同一个测试？同一个参数？）

## 找出造成污染的测试

如果测试期间冒出了某个东西，却不知道是哪个测试造成的：

使用本目录下的二分排查脚本 `find-polluter.sh`：

```bash
bash ./find-polluter.sh '.git' 'src/**/*.test.ts'
```

脚本逐个运行测试，找到第一个造成污染的测试就停止。用法见脚本。

## 真实案例：projectDir 为空

**症状：** `.git` 被创建在 `packages/core/`（源码目录）下

**追溯链：**
1. `git init` 在 `process.cwd()` 中运行 ← cwd 参数为空
2. 调用 WorktreeManager 时传入的 projectDir 为空
3. Session.create() 传入了空字符串
4. 测试在 beforeEach 执行之前就访问了 `context.tempDir`
5. setupCoreTest() 最初返回 `{ tempDir: '' }`

**根因：** 初始化顶层变量时访问了空值

**修复：** 将 tempDir 改为 getter，如果在 beforeEach 执行前访问它，就抛出异常

**还增加了纵深防御措施：**
- 第 1 层：Project.create() 校验目录
- 第 2 层：WorkspaceManager 校验目录不为空
- 第 3 层：NODE_ENV 防护逻辑拒绝在 tmpdir 之外执行 git init
- 第 4 层：执行 git init 前记录堆栈跟踪

## 关键原则

```dot
digraph principle {
    "Found immediate cause" [shape=ellipse];
    "Can trace one level up?" [shape=diamond];
    "Trace backwards" [shape=box];
    "Is this the source?" [shape=diamond];
    "Fix at source" [shape=box];
    "Add validation at each layer" [shape=box];
    "Bug impossible" [shape=doublecircle];
    "NEVER fix just the symptom" [shape=octagon, style=filled, fillcolor=red, fontcolor=white];

    "Found immediate cause" -> "Can trace one level up?";
    "Can trace one level up?" -> "Trace backwards" [label="yes"];
    "Can trace one level up?" -> "NEVER fix just the symptom" [label="no"];
    "Trace backwards" -> "Is this the source?";
    "Is this the source?" -> "Trace backwards" [label="no - keeps going"];
    "Is this the source?" -> "Fix at source" [label="yes"];
    "Fix at source" -> "Add validation at each layer";
    "Add validation at each layer" -> "Bug impossible";
}
```

**绝不能只在错误显现的地方修修补补。** 要反向追溯，找到最初的触发点。

## 堆栈跟踪技巧

**测试中：** 使用 `console.error()`，不要用日志记录器，后者的输出可能被屏蔽
**操作前：** 在执行危险操作之前记录日志，而不是等操作失败之后
**附带上下文：** 目录、cwd、环境变量、时间戳
**捕获堆栈：** `new Error().stack` 会显示完整调用链

## 实际效果

来自一次调试会话（2025-10-03）：
- 向上追溯 5 层，找到根因
- 从源头修复（在 getter 中校验）
- 增加 4 层防御
- 1847 个测试通过，零污染
