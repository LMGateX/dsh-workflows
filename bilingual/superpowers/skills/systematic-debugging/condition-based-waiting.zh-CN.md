# 按条件等待

## 概述

不稳定的测试常靠随意设置的延时来猜测时机。这会造成竞态条件，让测试在速度快的机器上通过，却在高负载或 CI 环境下失败。

**核心原则：** 等待你真正关心的条件成立，而不是猜测它要花多长时间。

## 何时使用

```dot
digraph when_to_use {
    "Test uses setTimeout/sleep?" [shape=diamond];
    "Testing timing behavior?" [shape=diamond];
    "Document WHY timeout needed" [shape=box];
    "Use condition-based waiting" [shape=box];

    "Test uses setTimeout/sleep?" -> "Testing timing behavior?" [label="yes"];
    "Testing timing behavior?" -> "Document WHY timeout needed" [label="yes"];
    "Testing timing behavior?" -> "Use condition-based waiting" [label="no"];
}
```

**适用情况：**
- 测试中有随意设置的延时（`setTimeout`、`sleep`、`time.sleep()`）
- 测试不稳定（有时通过，负载高时失败）
- 测试并行运行时超时
- 需要等待异步操作完成

**不适用的情况：**
- 测试实际的时序行为（防抖、节流间隔）
- 如果使用人为指定的超时时长，务必写明原因

## 核心模式

```typescript
// ❌ BEFORE: Guessing at timing
await new Promise(r => setTimeout(r, 50));
const result = getResult();
expect(result).toBeDefined();

// ✅ AFTER: Waiting for condition
await waitFor(() => getResult() !== undefined);
const result = getResult();
expect(result).toBeDefined();
```

## 常用模式速查

| 场景 | 模式 |
|----------|---------|
| 等待事件 | `waitFor(() => events.find(e => e.type === 'DONE'))` |
| 等待特定状态 | `waitFor(() => machine.state === 'ready')` |
| 等待数量达标 | `waitFor(() => items.length >= 5)` |
| 等待文件出现 | `waitFor(() => fs.existsSync(path))` |
| 复杂条件 | `waitFor(() => obj.ready && obj.value > 10)` |

## 实现

通用轮询函数：
```typescript
async function waitFor<T>(
  condition: () => T | undefined | null | false,
  description = 'condition',
  timeoutMs = 5000
): Promise<T> {
  const startTime = Date.now();

  while (true) {
    const result = condition();
    if (result) return result;

    if (Date.now() - startTime > timeoutMs) {
      throw new Error(`Timeout waiting for ${description} after ${timeoutMs}ms`);
    }

    await new Promise(r => setTimeout(r, 10)); // Poll every 10ms
  }
}
```

完整实现见本目录下的 `condition-based-waiting-example.ts`，其中包含来自真实调试会话、针对特定领域的辅助函数（`waitForEvent`、`waitForEventCount`、`waitForEventMatch`）。

## 常见错误

**❌ 轮询过快：** `setTimeout(check, 1)`——浪费 CPU 资源
**✅ 修正：** 每 10 毫秒轮询一次

**❌ 不设超时：** 如果条件始终不成立，就会无限循环
**✅ 修正：** 始终设置超时，并提供明确的错误信息

**❌ 数据过时：** 在循环开始前缓存状态
**✅ 修正：** 在循环内部调用 getter 获取最新数据

## 何时人为指定等待时长才是正确做法

```typescript
// Tool ticks every 100ms - need 2 ticks to verify partial output
await waitForEvent(manager, 'TOOL_STARTED'); // First: wait for condition
await new Promise(r => setTimeout(r, 200));   // Then: wait for timed behavior
// 200ms = 2 ticks at 100ms intervals - documented and justified
```

**要求：**
1. 先等待触发条件成立
2. 根据已知时序确定时长（不能靠猜）
3. 用注释解释原因

## 实际效果

来自一次调试会话（2025-10-03）：
- 修复了 3 个文件中的 15 个不稳定测试
- 通过率：60% → 100%
- 执行速度提高了 40%
- 不再出现竞态条件
