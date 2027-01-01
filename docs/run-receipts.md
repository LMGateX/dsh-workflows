# 原生运行回执｜隔离原型，非出厂功能

**只回答被授权观察到的运行事实。** 不能推断已接办、完成、失败归因或需要恢复。不是消息、请求、派工或验收服务。本原型只在受信程序显式装配时启用，默认包入口不启用；没有配置开关、Remote、界面、自动发信或对原生发送的拦截。只开观察没有模型读面；另见[第二层独立选择](#reader)。

## 操作员程序接口

本库现有的 Host 装配传入 `runReceipts: true`。以下仅示意受信宿主程序中的调用：`caller` 来自已认证操作员上下文，`ctx`、`createRuntime`、会话引用及取消信号已由调用方合法取得。不能从模型输入创建身份。

```ts
const mounted = await mountHost(ctx, { createRuntime, runReceipts: true })
const read = mounted.readRunReceipts!
const cut = await read(caller, ownerSessionId, { sessionId, wait: true }, signal)
// Only a usable, scope-matching cursor can be carried forward.
if (cut.cursor && !cut.more) {
  const changed = await read(caller, ownerSessionId, { sessionId, after: cut.cursor, wait: true }, signal)
  // Check status, gaps and more. A new end can refer to an older run.
}
const exact = await read(caller, ownerSessionId, { sessionId, runId, wait: true }, signal)
```

- 未启用时返回对象没有这个方法。它不在 `mounted.service`，也不能通过普通用户操作、模型脚本或配置字符串打开。调用者仍按原约负责释放自己创建的挂载。
- 指定一位树根和一个受管子会话；直接创建者由程序查证，可能不是树根。只接受 `sessionId`、可选 `runId`、`after`、`wait`。没有任意枚举、意见写入或私人消息读取。无显式请求绑定，不能从人名、时间、消息号或运行号猜业务关系。
- `scope` 给出根、直接创建者、目标和权限修订。`rows` 每个激活一行，`start`、`end` 是这两种原生事件的本地观察落定序号，不是时间、回合、命令、接办或任务先后；`outcome` 是宿主停止原因。只有启动时结束为空；只有结束时 `start=null` 并标缺口。矛盾的停止原因或提供者不择一，`conflict=true` 且不给单一结论。
- `coverage` 始终 `observed-only`。`observed` 只表示可返回这一次的观察投影；`pending` 是目标的已捕获处理未落定或期间有新事件；`gap` 是证据或连续性不足。`pending` 不推进游标，存储不可核也不发游标。权限和来源不成立时直接拒绝。**任何空集、空终点或已退出标记都不是无人运行的证明。**

## 截点、权限和留存

1. 只采本地 `subagent/start`、`subagent/end` 中的必要字段。归属取当前已登记关联、真实活根、普通会话和每级父链的创建身份。直接创建者可以离线。实时对象若仍在，必须通过宿主的根解析。创作身份待核时拒绝，不能因查阅修改预约。仅沿用已开启的完整协作与 `tools.record === true`；不向陌生或失权来源补登记，不启动冷会话。
2. 在首个异步点前固定目标观察截点、权限版本、工作区、根模式和当时的会话源。存储提交或返回结果前重核；查询也复查操作员。`wait: true` 只等待本次调用进入时已接到的本目标观察任务，不等未来运行、下属消息或下一次结束。期间有新边就返回 `pending`。取消读取不取消其他人已开始的观察。
3. 每个属主实例及根创建身份对应一个独立的版本化存储单元。内含盲化的授权与父链身份、首次观察挂载、运行号、提供者、观察序号、宿主结局和冲突标记；不含消息正文、路径、要求、项目原件或工作结果。不改旧的每子会话最新执行行，不借用各类已办、通知或业务历史存储。未知写入沿用原存储的不确定性保护，不改投非受权缓存。
4. 每个属主单元保留最近变化的 128 条运行记录，单页最多 16 条，按最后变化的观察序号升序。迟到的旧终点让原行重新可见，不改另一激活。分页是变化流，不是冻结的多页事务；已有行可能在两页之间更新。`more=true` 应用返回游标继续核。游标是定位而非授权，仅限相同挂载、权限、全链创建身份与过滤条件。换策略修订后保守隔离，不自动合并此前的行。
5. 重挂后，能按同一授权重取的历史行带 `mount-boundary`，旧游标无效。截断后持续给 `retention`；不可证明被淘汰过的某一号是否重复。`missing-start`、`end-before-start` 和 `conflict` 在操作员程序接口针对当前页；`no-evidence`、`history-unavailable`、`storage-unavailable`、`observation-unavailable` 均不能解读为从未有事。矛盾结果不自动清除。
6. 实验边界：没有权利回收、外部存储和宿主事件之间的分布式事务；关闭中尚未落定的事件可能只留下缺口。立即销毁与先读到落定结果不同。不能从 `wait` 推出持久无漏、自动跨停机补齐、业务已接办或任意历史按号可查。

<a id="reader"></a>
## 第二层选择：获准会话按需查自己的运行或直接委派

这不是操作员接口的转发。仅在隔离试验中，受信宿主同时选中观察、按实际 Agent 对象管理独立许可，才提供 `workflows_run_receipts`。只开观察、只给读者回调、缺少完整协作或记录权限、Team、创作会话和来源未证均不开放。原有工具不因读者身份扩权。

```ts
// Host composition only. Each signal belongs to one explicit grant for one live Agent.
const readers = new WeakMap<Agent, AbortController>()
const mounted = await mountHost(ctx, { createRuntime, runReceipts: true,
  runReceiptReader: agent => readers.get(agent)?.signal,
})
// Only after independent authorization, before the intended step:
readers.set(actualAgent, new AbortController())
// On withdrawal, before any regrant:
readers.get(actualAgent)?.abort()
readers.delete(actualAgent)
```

- 许可查询是受信、同步、无副作用的查表；授权来源不是工具入参。撤回必须终止旧信号，再授必须换信号。旧步骤、旧定位与旧调用不能借新许可。恢复同一会话但换实际对象时，必须另行授权。**许可可读同一政策修订、同一谱系尚存的历史**，并非只从授予时刻起。撤权不清除已经交给宿主的历史内容。
- 普通主会话只能查已经登记的直接子会话；受管执行会话可查本人和直接子会话。无同级、向上、跨两代或跨根查看权。宿主身份、当前工作区、普通活根、直接父级和整链创建身份仍须成立。直接工具走真实声明；程序调用由原生 `run_code` 注册表固定当步绑定，调用时再核精确对象和许可。不放宽原有工具权限。

调用方只在当前步骤确有声明且确需核实一项技术事实时用。三种定位恰选其一：

```ts
const page = await tools.workflows_run_receipts({ request: { childName: 'planner/bench', wait: true } })
// If needed: inspect a known activation, or continue the same query with its own cursor.
const exact = await tools.workflows_run_receipts({ request: { sessionId, runId, wait: true } })
const own = await tools.workflows_run_receipts({ request: { self: true } })
```

- `childName` 来自本人那次原生委派的完整名称（最长 256 个代码单元）。只读本人活会话的直属目录投影，要求唯一、本地可继续，创建时间和已证身份相符。无名历史、父级名称与其标识无法区分、缺少目录证明、歧义或名称变更均保守拒绝。只凭叶名、显示说明或人名不可猜。若独立已知准确标识，显式用 `sessionId`；`self:true` 仅供受管执行会话。
- 每次只传 `request`。另可传 `runId`、`wait`、`after`。只返回 `sessionId, coverage, status, gaps, rows, cursor, more`；每行 `runId, started, ended, outcome, conflict`。布尔值表示见过对应边，不表示仍在运行或已办。停止原因仅给宿主五种已知值；未知扩展给 `null` 并标 `unknown-outcome`。冲突不给单一结论。
- 从已核的页用 `after: page.cursor` 续同一目标、同一运行过滤；`more` 是还有页，不是还有人工作。普通无变化返回空行和原游标；`pending` 不交游标。每个读者绑定最多 128 个内存定位，先进先出，过期或作用域改变即拒，不能自动改查首屏。与操作员游标互不通用。
- 不交出父级、谱系、消息、路径、提供者或全局序号。位置仅随匹配的变化前进。保留区内匹配行的缺口在静默增量页也可见。属主留存窗口及观察失证保护是共享的，其他活动仍可能引发保守的 `retention` 或 `observation-unavailable`；不能说明本目标具体丢了哪条，也不承诺完全隔离共享资源压力。
- 读者没有后台任务。即使 `completed`，也不能判断收信、领取、进入模型步骤或业务效果。缺口先核其它合法证据，不轮询、不以试探消息确认旧结果。未落定时改变祖先来源，旧终点仍可能无法保存。

[分页和定位](../tests/run-reader.test.mjs) · [权限矩阵](../tests/run-reader-authority.test.mjs) · [真实工具步与冷接](../tests/run-reader-native.test.mjs) · [程序式分发](../tests/run-reader-ptc.test.mjs) · [验证记录](release-validation.md#run-receipt-reader)。

## 复核入口

[程序接线](../src/host.ts) · [有限历史](../src/controls/run-receipts.ts) · [非写入式创作判断](../src/workflows/authoring-session.ts) · [程序端口测试](../tests/run-receipts.test.mjs) · [真实冷接](../tests/run-receipts-native.test.mjs) · [保留和故障](../tests/run-receipt-store.test.mjs)。源码和隔离开发包都要跑；后者使用本库原有测试选包机制，不安装到在用环境。具体证据见[隔离验证记录](release-validation.md#run-receipts-prototype)。
