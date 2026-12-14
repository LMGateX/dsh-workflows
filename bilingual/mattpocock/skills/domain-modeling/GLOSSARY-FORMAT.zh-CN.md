# GLOSSARY.md 格式

## 结构

```md
# {Context Name}（上下文名称）

{One or two sentence description of what this context is and why it exists.}（用一两句话描述这个上下文是什么、为什么存在。）

## 术语

**订单（Order）**：
{A one or two sentence description of the term}（用一两句话描述这个术语）
_避免使用_：购买（Purchase）、交易（transaction）

**发票（Invoice）**：
交付后发送给客户的付款请求。
_避免使用_：账单（Bill）、付款请求（payment request）

**客户（Customer）**：
下订单的个人或组织。
_避免使用_：委托人（Client）、买家（buyer）、账户（account）
```

## 规则

- **要有明确取舍。** 当同一个概念有多个称谓时，选出最合适的一个，将其余称谓列在 “避免使用”（`_Avoid_`） 下。
- **定义要简洁。** 最多一两句话。定义它是什么，而不是它做什么。
- **只收录本项目上下文特有的术语。** 通用编程概念（超时、错误类型、工具函数模式）即使在项目中使用极多，也不应收录。添加术语前先问：这是当前上下文特有的概念，还是通用编程概念？只有前者才应收录。
- 当术语自然形成若干组时，**用小标题分组**。如果所有术语都属于同一个紧密相关的领域，平铺列表即可。

## 单上下文与多上下文仓库

**单上下文（大多数仓库）：** 在仓库根目录放一个 `GLOSSARY.md`。

**多上下文：** 在仓库根目录用 `GLOSSARY-MAP.md` 列出各个上下文、所在位置以及相互关系：

```md
# 术语表映射

## 上下文

- [订购](./src/ordering/GLOSSARY.md)：接收并跟踪客户订单
- [结算](./src/billing/GLOSSARY.md)：生成发票并处理付款
- [履约](./src/fulfillment/GLOSSARY.md)：管理仓库拣货和发货

## 关系

- **订购 → 履约**：订购上下文发出 `OrderPlaced` 事件；履约上下文消费这些事件，启动拣货
- **履约 → 结算**：履约上下文发出 `ShipmentDispatched` 事件；结算上下文消费这些事件，生成发票
- **订购 ↔ 结算**：共享 `CustomerId` 和 `Money` 类型
```

此 Skill 会推断适用的结构：

- 如果存在 `GLOSSARY-MAP.md`，读取它来查找各个上下文。
- 如果只有根目录中的 `GLOSSARY.md`，则为单上下文。
- 如果两者都不存在，等第一个术语确定下来时再在根目录创建 `GLOSSARY.md`。

存在多个上下文时，推断当前主题与哪个上下文相关。如果不明确，就询问。
