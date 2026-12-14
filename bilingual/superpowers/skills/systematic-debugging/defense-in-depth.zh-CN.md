# 纵深防御式校验

## 概述

修复无效数据引起的缺陷时，你可能觉得在一个地方加上校验就够了。但不同的代码路径、重构或 mock 都可能绕过这道唯一的检查。

**核心原则：** 数据每经过一层，都必须进行校验。从结构上杜绝这类缺陷。

## 为什么需要多层防御

单点校验：“我们修复了这个缺陷。”
多层防御：“我们让这个缺陷不可能再发生。”

不同层能捕捉不同情况：
- 入口校验能捕捉大多数缺陷
- 业务逻辑能捕捉边界情况
- 环境防护能防止特定上下文中的危险
- 其他层失效时，调试日志能帮助排查

## 四层防御

### 第 1 层：入口校验
**目的：** 在 API 边界拒绝明显无效的输入

```typescript
function createProject(name: string, workingDirectory: string) {
  if (!workingDirectory || workingDirectory.trim() === '') {
    throw new Error('workingDirectory cannot be empty');
  }
  if (!existsSync(workingDirectory)) {
    throw new Error(`workingDirectory does not exist: ${workingDirectory}`);
  }
  if (!statSync(workingDirectory).isDirectory()) {
    throw new Error(`workingDirectory is not a directory: ${workingDirectory}`);
  }
  // ... proceed
}
```

### 第 2 层：业务逻辑校验
**目的：** 确保数据对当前操作而言是合理的

```typescript
function initializeWorkspace(projectDir: string, sessionId: string) {
  if (!projectDir) {
    throw new Error('projectDir required for workspace initialization');
  }
  // ... proceed
}
```

### 第 3 层：环境防护
**目的：** 防止在特定上下文中执行危险操作

```typescript
import { tmpdir } from 'node:os';
import { resolve, normalize, sep } from 'node:path';

async function gitInit(directory: string) {
  // In tests, refuse git init outside temp directories
  if (process.env.NODE_ENV === 'test') {
    const normalized = normalize(resolve(directory));
    const tmpDir = normalize(resolve(tmpdir()));
    const prefix = tmpDir.endsWith(sep) ? tmpDir : tmpDir + sep;

    if (normalized !== tmpDir && !normalized.startsWith(prefix)) {
      throw new Error(
        `Refusing git init outside temp dir during tests: ${directory}`
      );
    }
  }
  // ... proceed
}
```

### 第 4 层：调试插桩
**目的：** 捕获上下文，供事后分析

```typescript
async function gitInit(directory: string) {
  const stack = new Error().stack;
  logger.debug('About to git init', {
    directory,
    cwd: process.cwd(),
    stack,
  });
  // ... proceed
}
```

## 应用这一模式

发现缺陷时：

1. **追踪数据流**——错误值源自何处？在哪里被使用？
2. **梳理所有检查点**——列出数据经过的每个节点
3. **逐层添加校验**——入口、业务、环境、调试
4. **逐层测试**——尝试绕过第 1 层，验证第 2 层能否拦截问题

## 会话实例

缺陷：`projectDir` 为空，导致 `git init` 在源码目录中执行

**数据流：**
1. 测试准备阶段 → 空字符串
2. `Project.create(name, '')`
3. `WorkspaceManager.createWorkspace('')`
4. `git init` 在 `process.cwd()` 中运行

**增加了四层防御：**
- 第 1 层：`Project.create()` 校验目录路径非空、目录存在且可写
- 第 2 层：`WorkspaceManager` 校验 projectDir 不为空
- 第 3 层：测试期间，`WorktreeManager` 拒绝在 tmpdir 之外执行 git init
- 第 4 层：执行 git init 前记录堆栈跟踪

**结果：** 1847 个测试全部通过，缺陷无法再复现

## 关键认识

四层防御缺一不可。测试时，每层都捕捉到了其他层漏掉的问题：
- 不同的代码路径绕过了入口校验
- mock 绕过了业务逻辑检查
- 不同平台上的边界情况需要环境防护
- 调试日志揭示了结构层面的误用

**不要只设一个校验点就停手。** 每一层都要加检查。
