# 何时使用模拟对象

只在**系统边界**处做模拟：

- 外部 API（支付、邮件等）
- 数据库（有时可以模拟，优先用测试数据库）
- 时间和随机性
- 文件系统（有时可以模拟）

不要模拟：

- 你自己的类或模块
- 内部协作对象
- 任何你能控制的东西

## 如何设计易于模拟的接口

在系统边界处，设计易于模拟的接口：

**1. 使用依赖注入**

从外部传入依赖，而不是在内部创建：

```typescript
// Easy to mock
function processPayment(order, paymentClient) {
  return paymentClient.charge(order.total);
}

// Hard to mock
function processPayment(order) {
  const client = new StripeClient(process.env.STRIPE_KEY);
  return client.charge(order.total);
}
```

**2. 优先采用 SDK 风格的接口，而非通用请求函数**

为每种外部操作创建专用函数，而不是用一个带有条件逻辑的通用函数：

```typescript
// GOOD: Each function is independently mockable
const api = {
  getUser: (id) => fetch(`/users/${id}`),
  getOrders: (userId) => fetch(`/users/${userId}/orders`),
  createOrder: (data) => fetch('/orders', { method: 'POST', body: data }),
};

// BAD: Mocking requires conditional logic inside the mock
const api = {
  fetch: (endpoint, options) => fetch(endpoint, options),
};
```

采用 SDK 方式意味着：
- 每个模拟对象只返回一种特定结构的数据
- 测试准备阶段不需要条件逻辑
- 更容易看出测试覆盖了哪些端点
- 每个端点都有类型安全保障
