---
name: test-driven-development
description: 实现任何功能或修复任何缺陷时，在编写实现代码之前使用
---

# 测试驱动开发（TDD）

## 概述

先写测试。亲眼看它失败。再写最少的代码让它通过。

**核心原则：** 如果没亲眼看到测试失败，就不知道它测的是不是该测的东西。

**违反规则的字面要求，就是违背规则的精神。**

## 何时使用

**以下情况一律使用：**
- 开发新功能
- 修复缺陷
- 重构
- 改变行为

**例外情况（先征询人类搭档的意见）：**
- 用完即弃的原型
- 自动生成的代码
- 配置文件

在想“就这一次跳过 TDD”？停下。你在给自己找借口。

## 铁律

```
没有先失败的测试，就不准写生产代码
```

在写测试之前就写了代码？删掉。重新开始。

**没有例外：**
- 不许留着“参考”
- 不许一边写测试一边“改编”它
- 不许看它
- 说删掉就是删掉

从测试出发，重新实现。就这么简单。

## 红灯—绿灯—重构

```dot
digraph tdd_cycle {
    rankdir=LR;
    red [label="RED\nWrite failing test", shape=box, style=filled, fillcolor="#ffcccc"];
    verify_red [label="Verify fails\ncorrectly", shape=diamond];
    green [label="GREEN\nMinimal code", shape=box, style=filled, fillcolor="#ccffcc"];
    verify_green [label="Verify passes\nAll green", shape=diamond];
    refactor [label="REFACTOR\nClean up", shape=box, style=filled, fillcolor="#ccccff"];
    next [label="Next", shape=ellipse];

    red -> verify_red;
    verify_red -> green [label="yes"];
    verify_red -> red [label="wrong\nfailure"];
    green -> verify_green;
    verify_green -> refactor [label="yes"];
    verify_green -> green [label="no"];
    refactor -> verify_green [label="stay\ngreen"];
    verify_green -> next;
    next -> red;
}
```

### 红灯（RED）——编写会失败的测试

写一个最小测试，展示应该发生什么。

<Good>
```typescript
test('retries failed operations 3 times', async () => {
  let attempts = 0;
  const operation = () => {
    attempts++;
    if (attempts < 3) throw new Error('fail');
    return 'success';
  };

  const result = await retryOperation(operation);

  expect(result).toBe('success');
  expect(attempts).toBe(3);
});
```
名称清晰，测试真实行为，只测一件事
</Good>

<Bad>
```typescript
test('retry works', async () => {
  const mock = jest.fn()
    .mockRejectedValueOnce(new Error())
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce('success');
  await retryOperation(mock);
  expect(mock).toHaveBeenCalledTimes(3);
});
```
名称含糊，测的是 mock 而非代码
</Bad>

**要求：**
- 只测一种行为
- 名称清晰
- 使用真实代码（除非无法避免，否则不用 mock）

### 验证红灯——亲眼看到测试失败

**必须执行，绝不能跳过。**

```bash
npm test path/to/test.test.ts
```

确认：
- 测试失败（而非运行出错）
- 失败消息符合预期
- 失败原因是功能尚未实现（而非拼写错误）

**测试通过了？** 你测的是已有行为。修正测试。

**测试运行出错？** 修正错误，重新运行，直到测试因预期原因失败。

### 绿灯（GREEN）——最少的代码

用最简单的代码让测试通过。

<Good>
```typescript
async function retryOperation<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; i < 3; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i === 2) throw e;
    }
  }
  throw new Error('unreachable');
}
```
刚好够让测试通过
</Good>

<Bad>
```typescript
async function retryOperation<T>(
  fn: () => Promise<T>,
  options?: {
    maxRetries?: number;
    backoff?: 'linear' | 'exponential';
    onRetry?: (attempt: number) => void;
  }
): Promise<T> {
  // YAGNI
}
```
过度设计
</Bad>

不要添加功能、重构其他代码，也不要做超出测试要求的“改进”。

### 验证绿灯——亲眼看到测试通过

**必须执行。**

```bash
npm test path/to/test.test.ts
```

确认：
- 测试通过
- 其他测试依然通过
- 输出干净（无错误、无警告）

**测试失败？** 修正代码，不要改测试。

**其他测试失败？** 立即修复。

**“其他测试”指项目的整个测试套件，而不只是你写的那个文件。**
你写的测试亮了绿灯，不代表整个套件都亮了绿灯。在宣告
改动完成之前，运行项目的测试命令（不带参数的 `pytest`、
`npm test`、`cargo test`，以仓库使用的命令为准），即便任务
只点名了一个测试文件也不例外。任务中的范围说明限定的是
交付内容，而非验证范围。这次运行中出现的所有失败，
包括不是你造成的，都要在报告里逐一列出名称；
如果亲眼看见失败的测试从屏幕上滚过却只字不提，
就是通过遗漏事实做虚假报告。

### 重构（REFACTOR）——整理代码

只有亮起绿灯后才能：
- 消除重复
- 改进命名
- 提取辅助函数

保持测试全绿。不要添加新行为。

### 重复

针对下一个功能，写下一个会失败的测试。

## 好测试

| 特质 | 好 | 差 |
|---------|------|-----|
| **最小化** | 只测一件事。名称里有“和”？拆开。 | `test('validates email and domain and whitespace')` |
| **清晰** | 名称描述行为 | `test('test1')` |
| **体现意图** | 展示期望的 API | 让人看不出代码应该做什么 |

编写或修改任何测试时，都要阅读 [writing-good-tests.md](writing-good-tests.md)，了解确保测试如实反映行为的规则：
- 写测试前，说清楚生产代码发生什么变化会使测试失败
- 对真实行为做断言，绝不对 mock 的行为做断言
- 仅供测试使用的代码放在测试工具中，不要放进生产类
- 模拟依赖前，先了解其副作用

## 常见借口

| 借口 | 事实 |
|--------|---------|
| “太简单了，不用测” | 简单代码也会出错。写个测试只要 30 秒。 |
| “我之后再测” | 事后写的测试一跑就通过，什么也证明不了。它可能测错对象、测实现而不是行为，或者遗漏你没想到的边界情况。你没看过它失败，就没证明它能捕捉这个缺陷。先写测试就必须经历这次失败。 |
| “事后补测试也能达到同样的目的（重精神，不重形式）” | 事后补测试回答的是“它做了什么？”，先写测试回答的是“它应该做什么？”。事后写测试会受已有代码影响，你验证的是自己记得的情况，而不是本来有机会发现的情况。有了覆盖率，却没有证据表明测试有效。 |
| “已经手动测过了” | 手动测试很随意：没有覆盖记录，代码变动时无法原样重跑，压力之下容易遗漏情况。“我试的时候能用”≠ 测试全面。自动化测试每次都以相同方式运行。 |
| “删掉花了 X 小时写的代码太浪费了” | 这是沉没成本谬误。无论如何，时间已经花掉了。真正的选择是：用 TDD 重写（信心足），还是保留代码、事后硬补测试（信心不足，很可能有缺陷）。保留自己无法信任的代码才是浪费。 |
| “留着参考，先写测试” | 你会照着它改。那就是事后补测试。说删掉就是删掉。 |
| “需要先探索一下” | 可以。丢掉探索用的代码，从 TDD 开始。 |
| “难测说明设计不清晰” | 听听测试给你的反馈。难测就意味着难用。 |
| “TDD 会拖慢进度” | TDD 才是务实的做法：在提交前捕捉缺陷，防止回归，让你放心重构。所谓“务实”的捷径意味着要在生产环境调试，只会更慢，不会更快。 |
| “手动测试更快” | 手动测试无法证明边界情况处理正确。每改一次你都得重测。 |
| “现有代码没有测试” | 你正在改进它。给现有代码补上测试。 |

## 危险信号——停下并重新开始

- 先写代码，后写测试
- 实现之后才测试
- 测试一跑就通过
- 说不清测试为什么失败
- “稍后”再补测试
- 拿“就这一次”当借口
- “我已经手动测过了”
- “事后补测试也能达到同样的目的”
- “重精神，不重形式”
- “留着参考”或“改编现有代码”
- “已经花了 X 小时，删掉太浪费”
- “TDD 太教条了，我这是务实”
- “这次情况不同，因为……”

**以上任何一种情况都意味着：删掉代码，用 TDD 重新开始。**

## 示例：修复缺陷

**缺陷：** 邮箱地址为空也能提交

**红灯**
```typescript
test('rejects empty email', async () => {
  const result = await submitForm({ email: '' });
  expect(result.error).toBe('Email required');
});
```

**验证红灯**
```bash
$ npm test
FAIL: expected 'Email required', got undefined
```

**绿灯**
```typescript
function submitForm(data: FormData) {
  if (!data.email?.trim()) {
    return { error: 'Email required' };
  }
  // ...
}
```

**验证绿灯**
```bash
$ npm test
PASS
```

**重构**
如有需要，提取多个字段共用的校验逻辑。

## 验证清单

将工作标记为完成之前，确认：

- [ ] 每个新增函数或方法都有测试
- [ ] 实现之前亲眼看到了每个测试失败
- [ ] 每个测试都因预期原因失败（功能缺失，而非拼写错误）
- [ ] 为通过每个测试都只写了最少的代码
- [ ] 所有测试都通过
- [ ] 输出干净（无错误、无警告）
- [ ] 测试使用真实代码（只有无法避免时才用 mock）
- [ ] 已覆盖边界情况和错误情况

不能全部勾选？说明你跳过了 TDD。重新开始。

## 遇到困难时

| 问题 | 解决方法 |
|---------|----------|
| 不知道怎么测 | 写出希望使用的 API。先写断言。请教人类搭档。 |
| 测试太复杂 | 设计太复杂。简化接口。 |
| 所有东西都得模拟 | 代码耦合太紧。使用依赖注入。 |
| 测试准备工作量巨大 | 提取辅助函数。还是复杂？简化设计。 |

## 与调试结合

发现缺陷？写一个会失败的测试来复现它。遵循 TDD 循环。测试既能证明修复有效，又能防止回归。

没有测试，绝不修复缺陷。

## 最终规则

```
有生产代码 → 必须有测试，而且测试先失败过
否则 → 就不是 TDD
```

未经人类搭档许可，不得破例。
