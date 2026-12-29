# 0.34.0 · 协作观测怎样进入模型请求

[消费核心](../src/controls/consumption.ts)接收已核实身份和读取函数，给[运行时](../src/runtime.ts)返回正文、变化依据和新鲜程度，由[Host](../src/host.ts)在合格的原生步骤投递。此处只定义插件的自动观测；[收件、推荐支持](../CONTROLS.md)、个人提醒、工作流成员和持久 Skill 各自核权，互不替代。旧版自动投递、定位符和恢复契约不再适用。

<a id="team-v2-delivery"></a>
## 谁收到什么

只向获权的普通主会话投递。以当前工作区、真实会话实例、Agent 与模式核准，不能由 cwd、标题、旧授权、同名任务或模型参数推断。子会话、Team（包括 Lead）、创作会话、仅裁决访问及身份不明者不接收此快照。Team 模式识别用于隔离，不再导入共享板、关联、成员报告或计数。原生消息和实际任务不因模式变化而消失。

<a id="actionable-model-delivery"></a>
## 允许出现的事实

| 内容 | 含义及限制 |
| --- | --- |
| `references` | 用户许可的窗口参考值。`windows.injectT` 打开才提供 T 参考值；S 参考值不是原生限制。永不附加 T 占用、节点状态、余量或完整策略。 |
| `windows.S` | `used` 数运行中的子代理，非驻留人数。`countKnown` 为假时只认下界，结合 `countReason` 与直属、更深、未知深度看覆盖。 |
| `records.summary` | 裁决来源状态、待用户答复数、待答题变化签名。同数换题或部分答复仍可变化。仅来源可信且完整时才可报零，未绑定时直接问，未知时保全答复、核原件。没有题单、指令或授权凭据。 |
| `nativeStops`、`nativeExecutions` | 异常或不可观测的结局及证据。后者仅列有结局且不是正常完成的会话、运行与结局。未知不是原因；不带路径、任务关联或全员名单。 |
| `health` | 限于相关观测的异常范围和状态；诊断不是业务处置。 |

已知空与未观察分开。有界行保留展示数、总数、是否省略及全量变化签名；缺少依赖的空集不能称为已知空。签名用于变化比较，不是授权或原件。任务、身份登记、责任清单、历史、能力清单、控制台配置、续查路径和旧工具指引不进入此通道。原件由获权者按业务约定读取，进度和 T 占用仅在用户界面展示。

<a id="snapshot-delivery"></a>
## 准入、可见性与恢复

**步骤是唯一发布边界。** `agent/pre-step` 必须先拿到原生 `enter`，再在当前允许投递时附加 Host 归属的独立 `UserMessage`。用该次调用带来的具体 Agent／Session 与 admitted `turn:step` 做隔离与去重；不得跨异步读取取所有代理共享的「当前步骤」。每个这样的步骤至多新追加一份快照或故障诊断，同一步内后续变化留给下一次准入。`tools/post-execute` 保留合法事实观察、通知与持久提交登记，只透传原生和其他插件的结果及上下文，不准备或发布本包自动快照；PTC 内层及外层都不补发。原生用户输入、子代理报告、结算通知、工具业务结果及决定字段保留原样，不等子代理结束、不自行领取原生结果。

**新鲜读取与 baseline 分开。** 先核验当前授权与作用域，在已有固定 durability frontier 后读取／核验相关事实，发布前再次核验身份、作用域和当前策略。缓存只在其来源仍有效时复用，不是送达证明。只在当前受权投影的等价正文已存在于可信本次输入，或确切 Agent／Session 的有效原生消息投影中且归属和内容可验证时省略；历史事件仍在、工具文本、上次准备、拒绝／改写／取消均不能单独证明已可见。重复组装受本步骤上限约束；下一准入应重新核验。压缩、投影修改、冷恢复与替换后缺可见 baseline 时按当前权限恢复；工作区 [静默准入](<WORKSPACE_SILENT_MODE.md>)优先，不重写原始历史。

只撤回可证明属于插件的旧投影。旧快照不作为压缩后的当前正文，不从旧工具结果、聊天摘要或历史标记恢复已退役的身份、权限、操作或查询路径。下次合格请求按当前身份及权限重取。撤权优先于缓存与预先生成的候选；不能确认接收范围时不恢复正文或发有指向性的诊断。保留既有原生日志、实际输入和其他来源的内容。

**`text` 为 `null` 且返回 `current` 时仍有 `snapshot`**，表示运行事实与已准备正文相同，不是送达证明。[RuntimeFacade](<../src/runtime.ts>)把候选绑定到完整 principal/session/instance/owner、当前可见范围及确切 Agent、Session 对象；仅在当前投影的来源与授权核验通过时复用有界正文。读取失败、超时、身份错误或 superseded-read 后不把旧缓存当 current 重播；可投递的故障使用短诊断，不能恢复 `cachedText` 为 current。

[HostPorts](<../src/host.ts>)提供可选、仅可信程序使用的 snapshotVisible(caller, actualAgent, message)。实际 adapter 校验 caller 与当前 registry 的精确 Agent/session 身份，再通过原生公开 Session.deriveMessages() 检查 user role、候选 ID、规范化 source 与 content 相等。对象引用相等、事件日志仍有记录、工具回报正文或 model-authored delivered 标记均不构成证明。compaction 的 replace 或原生 message projection 改变有效正文后，即便日志仍保留原消息，也必须重新安装 baseline。端口缺失、不可用或抛错时保守重装，不伪称已经送达。

本次 `acceptedMessages` 中已有确切、等价且当前受权的候选时，Runtime 不再追加第二份，并保留原对象/ID/source/body；这个判断只对此批次有效，不持久化成送达事实。外层 hook 拒绝或改写、随后取消，或下一步批次已不含候选时，仍须重新查有效输入。Session/Agent 替换与冷恢复不继承旧对象的准备证明，child 不能复用 owner 正文。

<a id="event-driven-model-consumption"></a>
## 变化与故障

- 比较当前获权事实及完整变化签名。读取动作、无关策略修订、纯观察时间和传输确认不触发重发。T/S 参考值单独比较，轮内只在下一次自然请求尾部覆盖；连续修改可合并，不重写前缀、不唤醒。
- 有效基线、准备中的候选和已提交的原生追加是三件事。外层拒绝、改写、取消不算完成投递。相同事实仅在当前仍可见时去重。原生对象替换、压缩、冷开或权限变化后重新核实。
- 短诊断只给已核准接收者，不附旧正文或内部异常。自动读取的纯 `consumption-timeout` 仅记程序结果，不单独发模型消息。部分事实注明覆盖不足，不把缺失、撤权或异常当零、业务拒绝或任务完成。
- 迟到的旧读不能覆盖较新的状态或在本步发布。取消保持原始原因。故障结束后，下一合格步骤按可见性重新判断；不借旧基线跳过核权。

`instrument step timing` 另计宿主授权、Runtime、最后发布、有效表面和交接；原生 continuation 等待单独列出，不冒充插件消耗。`instrument consumption activity` 只在同一 Session 的原生 `surfaceOp:append` 中计入一次精确快照，即使上层正常复制消息数组；不是候选数，也不是最终送给提供商或付款/缓存的证明。

## Producer → 固定 durability frontier → 最新读取

宿主把已开始的**相关持久提交**立即同步登记，再发出失效信号或原生通知。以下是顺序示意，`readSnapshot` 还需重核实际调用方、读取范围、授权与来源版本：

~~~ts
let program!: ConsumptionProgramPort
const feed = new InstrumentConsumption({
  readSnapshot: readAuthorizedSnapshot,
  bindProgram: port => { program = port },
})
const commit = persistTrustedReceipt(receipt)
program.trackCommit(trustedInstanceId, commit) // 同步登记，不 await
// 之后才允许发 INVALIDATE；不等 parent 消费，也不等 child 的 end。
~~~

仅 Host 内部持有的程序端口可登记已经开始的相关持久提交。不能把代理生存期、发送者结束、作业输出、父会话消费或普通只读等待混入。每次读取在首次等待前固定所属实例已有提交的范围；其他实例和后续提交不能无限延长等待。成功提交移出，未写入即拒绝不算持久化故障。结果不明时报告 `durability-commit-failed` 并在后续重读；溢出报告 `commit-frontier-overflow`，不取消生产者也不伪称完整。

有界 deadline 覆盖捕获的提交及随后 snapshot 读取。超时 abort **读取专用 signal**，不会取消持久提交、杀 child 或取消原 business message；对忽略 signal 的 reader 也有界返回 unknown，迟到完成不能更新缓存。caller signal abort 则抛出**完全相同的 caller reason**，绝不吞成仪器诊断或消耗原生消息。

## 历史 Source-only 验证

~~~sh
node --test tests/consumption.test.mjs
~~~

Node 24 registerHooks 加 repository TypeScript，仅在内存 transpile 此模块；额外按仓库 strict 配置进行本模块 noEmit semantic 检查。19 个机械探针覆盖：无 runtime imports、原生输入原样＋owned message、仍运行 child 即时消费、同步 commit / 固定 frontier / cross-instance、失败/超时/overflow、caller reason、read 故障缓存失效、session/owner/nested ledger 隔离、viewer-only 去重、低 watermark 物理 facts 变化、display/feature OFF、null/unknown、并发防回退。

历史机械探针的覆盖范围不是现行产品保证。当前还需分别验证实际 Host 准入、Standard 与 PTC、冷开与压缩、撤权和异步边界，不能把核心单测当作运行中 GUI、真实模型遵循或外部服务缓存命中的证据。
