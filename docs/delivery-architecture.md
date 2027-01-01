# DSH Workflows 下一版｜交付架构与接口

## 0.25.1｜只改变展示

身份始终按 `(workflowId, localTicketId)` 匹配。仅在选中提醒行中，简单组允许最多 48 个字符的本地短码（两段大写单字母加数字，以一个 `/` 分隔），同形旧柄也适用。其余沿用原有简单名或摘要。行版本、见证、四项预算、权限、存储和窗口代次均不变。

## 0.25.0｜发送者、书签与归档

`delivery-inbox` 的 view 统一处置和归档次序，`delivery-groups` 复用原分页和 UTF-8 分片；`delivery-service` 在真实调用者边界核权，读取与回执上限分别为 64 KiB、8 KiB。持久化校验失败不视作成功。原号同参查重，批量提交每段有独立操作号。

`delivery-archive` 冻结用户筛选的版本集合；`delivery-archive-state` 校验选择摘要。恢复与归档共用逐件修订，独立于 done。`delivery-store` 按已提交操作重放修订，核预览、确认、授权与书签。旧版读取器遇扩展拒绝；见 [回退](../MIGRATION.md)。

自动计数只随首次成功 done 在同一 CAS 推进。按同人逆序累计后继数，记录上个有效轮的完整收件上界，新办原件晚于截点才另起一轮。N≥5 且 R≥3 后再核保护项。无时钟、无额外唤醒。


> **后续收件箱设计**见[第 7 节](#inbox-takeover)。第 1–6 节为 0.17.0 的原始设计，按会话开通及 I2 暂缓不沿用为新目标。 [实施顺序与技术停点](inbox-takeover-plan.md#start)。

[规格](delivery-spec.md) · [实施计划](delivery-plan.md) · [验证设计](delivery-verification.md)

**待复核设计，不是实现、测试结果、发版决定或执行许可。** 从 [Workflows 0.16.0](../package.json) 规划下一版（暂称 0.17.0），面向原版 Web DSH `0.3.0-rc.4` 普通模式，分别核标准与 PTC。目标组合是新版插件就绪后再切工作流 `v0.11.0`；不为旧插件做双轨工具、回写或运行承诺。只向前接续有效资料。Team、原生工具和宿主剪枝不改。

依据：GateWay 研究稿 `docs/research/workflow-delivery-retro-2026-12-21.md` §§7.1、8.2–4、11、12.6、12.11–12.12；§11 取代早期选批，§12 末次确认优先。现状来自本仓与同版安装包静读；`D/包:行` 指 `@deepseek-ai/dsh-包/lib/index.js`，另列文件相对包根；**拟** 均指设计。

## 1. 模块与授权（F1–F3、F6）

| 模块与现有接点 | 拟承担的接口与不变量 |
|---|---|
| [Host](../src/host.ts#L2186) `mountHost`、[Runtime](../src/runtime.ts#L959) `effectiveScope` | Host 取真实调用者、原生日志租约和运行边；Runtime 核权、串行化写入并固定读截面。扩展 `HostPorts/RuntimeFacade`，不把 Session、存储句柄或未过滤事件交给工具或浏览器。 |
| 拟 `controls/delivery` | `readFacts(actor,query,signal)`、`inbox(actor,request,signal)`、`change(actor,command,signal)` 共用一个作用域和版本判定。事实只含引用，正文经私有 `resolveOriginal` 逐项复核。比把正文塞入现有大快照多一次按需源读，但不会让摘要、历史、缓存和派生工具继承原文权限。 |
| [模型输出](../src/model-tools.ts#L545)、[Remote](../src/controls/remote-contract.ts#L395)、[GUI](../src/client.ts#L3302) | 新工具 `workflows_responsibility`、`workflows_inbox` 和拟 `workflowsControls.responsibility/inbox` 只适配同一请求和回执。右栏全表与收件详情，标题/输入区仅有权计数；沿用严格 Session、观察代次和 AbortSignal，切换即清空，迟到结果不跨读者、不进浏览器持久缓存。 |
| [消费](../src/controls/consumption.ts#L526)、[用途](../src/workflows/skill-use.ts#L171) | 分别生成协作事实与有效方法。拟共用 `plan → reconcile → witness`，只共享位置、完整性和计量，不共享读取权、状态或退出动作。 |

### 授权先于检索、计数和去重

- 保留 [总闸及静默](WORKSPACE_SILENT_MODE.md)、[实际调用者](../src/host.ts#L1630) 和 [工具准入](../src/host.ts#L2622)。已认证 operator 按**主会话实例**确认接续起点及已受托 lead，拟在设置中增加用户专属 `configureDelivery(sessionId,expectedGrantRevision,operationId,{enabled,leadRef,grants,level,carryRefs?})`，`grants` 按已核主体列 `facts/link/report/inboxBody/inboxUpdate`，`level` 只允许 L0/L1。授权按主体分别核，`link` 含换手和终止，限所核协调者，`report` 限有关责任方，两者均须事实权；处置须有原文权；操作员身份本身不授正文。新权默认关闭，不能照搬[现有工具默认开启](../src/controls/policy.ts#L272)。模型还须已绑定、普通完整协作、对应工具实际可用，自动事实另须完整记录摘要权限。新工具同步纳入原生和 PTC 的声明、运行复核及静默回放清单。Skill 持久化仍按自己的策略。
- 模型取实际 live Agent、Session、header 与工作区，GUI 取 operator 调用和所选 Session 真实归属；前端选择、`workflows_assign`、正文中的自称均不证明正式受托。事实按实例和当前真实父链 assignment 逐层求交；子级只见本人的受派事实，跨票共因逐边过滤。主会话是仪器归属，不等于整票 owner。
- 收件原文限核准的普通 lead 本人接收日志；GUI 须在该接收会话拥有同一范围的明确原文许可，不能借选中 child 代读。无权者不见条目、计数、指针、差异、旧回执或存在性错误；不经 record/detail、history、工具卡摘要、通知或错误转发。每页、重放、补送、效果提交和返回前复核；策略/父链/主体/模式变更即弃旧证明。关闭或不确定时停新效果和重供、撤下可辨认的插件区；不追删原生记录、普通工具结果或已获准请求，不能承诺收回此前暴露的文字。

## 2. 责任与例外不是业务状态（F1、F2）

**现状。** [任务引用](TASK_REFERENCE_CONTRACT.md)是定位；[assignment](../src/controls/runtime-state.ts#L26) 只有父子和任务范围。[逐票覆盖](../src/runtime.ts#L458) 可含助手，不证明整票责任。`D/subagent` 的 `lib/types/types.d.ts:94–115` 给 `parentSessionId/id/runId/provider/local`，结束另给 `stopReason`；`runId` 是一次驻留激活，不是每个回合。插件[运行记录](../src/controls/native-executions.ts#L148) 只保留每个 child 的最新观察，不能从截短列表还原逐次历史。

**拟协议。** 工具传 `{request:{action,...}}`，只接受声明字段。`H=(workflowId,localTicketId)` 在本实例内指现有引用或既有票；`generation` 为真实持位代次，无 T 明写 `null`，未知不能当无。读用 `get{handle:H}`、`list{cursor?}`；写共带 `operationId,handle,slot,expectedRevision,generation`。 只读 `get/list` 在该票和有效目录内同时给出待关联的直属候选定位，避免必须先有关联才能取得 `memberRef`。现有工具与新工具分别按当前政策核权。

- `link/supersede/end` 仅限有权协调者。`link` 记录真实委派：`slot` 为整票 owner、协调者或一项具名交件，值为 `{role,memberRef,delegationRef,delegationVersion,scopeRef}`。`get/list` 返回可核的 `memberRef`，只取本协调端或实际直属成员，写时复核创建身份；委派依据是有出处的作者声明，不能验明则显式待核，不读私聊、不按名字自动绑。没有任务的普通调研不造票。
- 每票至多一个当代整票 owner；协调、供方、审查、集成、助手可并存。`link` 只开空槽；`supersede` 同次 CAS 终止旧版并建立新关联，`end` 只结束准确关联；初始槽修订 0，变更递增，替换/结束须带 `expectedDelegationVersion` 核原委派。放位或再领后原槽只读留证，新代从空槽起。换人、目录冲突使旧观察与新代隔离；不释放 T、不撤正式委托、不改 assignment。可独立核实的同人后续激活自动并列，无须每轮补绑。
- `report` 仅限有权责任方补无法推导的例外，另带 `{exceptionId,expectedExceptionRevision,actionRef,causeRef,producerRef?,consumerRef,returnWhen?,assertionRef,evidenceRef,observation}`；`expectedRevision` 仍比责任槽，例外单独递增。`observation` 为声明的 `gap | supply | received | rechecked`，是事件而非状态命令；同一次 `rechecked` 附消费结果及版本引用，未越过原停点仍列未解。`returnWhen` 指可对照的事件种类和对象，缺失或不可达时列无回流或未知，`evidenceRef` 可引原目标消费依据，写者不能自报程序见证。引用不抓取外部内容。重复同因不刷新首次时间。供方已起且有回交路径才显示“已见启动及回流条件”，是否可等由工作流判断；结束未见交件显示“原等待需复核”，交件后仍列消费者原断言。仅新证据更新解释，未知不代填 blocked。共因合显，消费逐票核。

**拟全表。** 从[实时截面](../src/runtime.ts#L283)、窗口、全部获授权在办关联/未结例外与原生观察做并集，不从摘要反推。运行边键 `(实例,父,子创建身份,runId,start|end)`；按 [start/end 事件](../src/host.ts#L3957) 观察当时责任与代次；无唯一关联留未知。同键异值隔离，迟到或消失不关新代。返回 `rows,coverage,counts,asOf,next`，分列来源报告、T、S、责任版本、运行/结局、待回流与下一责任；发生、观察、读取时间分开，缺值不造。S 计成员中实时 running，缺目录给下界。已关联运行 owner 按人去重，另列未关联、缺回流、待核，口径可重叠；多票同人不冒称每票在做。仅覆盖完整才报无；托管待发非原生队列。

[现有类别](../src/controls/consumption.ts#L246)按文字限额省行，不保证固定四条。拟按所有可见行语义含尾部、归零、代次与缺口比较；摘要优先变化和未解释项，注明总数/省略数与全表入口，旧漏项按上次实际展示序轮转，平局按源序。有同级积压且空间足够时，给最久未展示者留一行；仅容一行时在有新变化的合格步交替补见，紧急约束不排队。只在有变化的合格步骤推进，不为轮转造消息；读时刻、同值重报不触发。实时截面失效返回 `view-changed` 重读，不拼跨时“全量”。

## 3. 原件、处置与恢复（F3、F6）

### I1：不碰首次投递

1. [接收侧](../src/host.ts#L3592)常规只收序号不早于起点、非继承、`surfaceOp:append` 的 `user/message`，用当时的直属 `subagent/catalog` 与当前可信归属复核 `source.senderSessionId`。跨起点按实际提交序号纳入，允许核实早于起点的目录依据。按[收件来源判据](../src/controls/delivery-inbox-source.ts#L89-L92)识别 `agent-message/relay`（continuable）和 `subagent-settled/notice`（另含 external）。直属已证、票关系未知可列未关联；不扩大到孙级。`agent/inbox/spliced`、claim、退回、取消、`step/start` 仅作阶段证据，未见原件提交不入未结；已结清申领却缺 append 时保留待核缺口，不以退回/重领增加件数；原生异常、用户输入、停令原路优先。
2. `D/subagent` 的 `lib/types/continuation-messages.js:8–29,90–116` 没有主题、票号或 `runId`；结算有停止原因，末文可能省略。`lib/types/manager.js:485–501,1218–1254` 先尝试通知驻留直属父再发 end，离线不保证收到。保留信、结算、运行结束三种事实；同人只并排，不靠时间/文字合并核销，不用 end 的输出补私信。不另发确认或唤醒。
3. 内部 `ref=(接收会话创建身份,seq,messageId,kind,sender)`，`itemId` 为不透明收件标识；同接收者同消息 ID 且来源和有序块相同只算一次，异值冲突显缺口，同文新 ID 独立。`version` 绑定有序原块指纹及首个提交序号，`stateRevision` 独立计处置；补件新版本默认 pending，不继承旧版 done。原文只从该接收者原事件重取，核完整块、来源、版本与读取权，保留换行、块序和边界，作为引用数据而非新指令；不能无损表示或确实缺源，向仍有权者标 `unavailable`、短因及复查入口，不冒充空正文。

### 拟 `workflows_inbox`，只读和处置分开

- `list{cursor?,versions?}` 默认一次返回所有可见 `current + pending` 原文、来源、`itemId/version/stateRevision`、可选回流条件、覆盖、总量及 `next`。current 在前，各组按原序；不用摘要、标题或任意页长替代全文，不自动选、不改状态。`versions` 只接受本箱已授权的精确版本定位，供原样补取。done 含明确无需动作，退出普通清单。
- `update{operationId,changes:[{itemId,version,expectedStateRevision,to,returnRef?,basisRef?}],refresh?}` 一次明确选一/多件为 current、退回 pending、或确认亲见的精确版本 done。`pending/current` 可互转或转 `done`，初始修订 0；同状态同依据不递增，`done` 对该确版终结。状态不是派工或业务验收，等待只附条件；未选项不变。批内重复键、结构错误、无权或越界请求整批拒绝且零写入；不暴露越界对象存在性；逐项比对，匹配项同一 CAS 落盘，逐项回 `applied|unchanged|conflict`。A@2、C@4 的处置不碰 A@3、B 或新 D。`refresh:true` 可同时返回新截面的未结清单；刷新失败只重读，不重做。单件直接处理，书签与批量核销均非必调；有部分未办就不整封确认。
- 沿用[有界输出](../src/controls/model-output.ts#L26)的版本 2 封装，按最终序列化 UTF-8 计：读 65,536 B、写回执与错误 8,192 B（插件限制，不是 DSH 触压线）。先扩展 [isMutation 与 finish](../src/model-tools.ts#L545-L559) 对新写动作和失败投影的识别，再为联合响应区分小回执和读页，整包仍不超读限；写前保证逐项回执装得下。另计已知实际载体与请求可用硬容量，不用剪枝线作页长。只有确实放不下才续：冻结 `(实例,读者,权限代次,接收日志上界,处置修订,表示版本,顺序)`，优先整件，单件超限按 UTF-8 边界带 `offset/totalBytes/digest/complete` 续同一 list。游标只传不透明续点，返回已交/遗漏范围；每片重验，丢片、源变、失权、游标过期不拼接；未见全不得核销。新到留给新截面，历史截面不可重建则显式重开。PTC 限制、只展示节选和后续剪枝仍可令结果不完整，允许同入口重取。

### 存什么，何时可信

- **派生索引。** `D/session-projection` README:54–66,102 的 `register/stateOf` 可做无 wire 的同步纯折叠，只留最小源序索引，`stateVersion` 随折叠语义变；它是全局注册，不能把授权或关闸期间的收件状态塞进去。优先按授权实例从 `Session.readEvents(from,end)` 增量扫自有尾段，缓存丢失从起点重放。冷读用 `sessionQuery.observeSession` 的固定 `events` 和 `inheritedEventCount`，prepared 只取 `< persistedEventCount`，live 不读继续前移的 `data`，在 `finally` 释放租约（`D/session-query:487–548`）。不恢复 Agent。
- **不可重建的事实。** 拟按 [Host 单表模式](../src/host.ts#L2216) 经专属表句柄单独开 `workflows_delivery`，每实例一行 `schemaVersion:1`，核工作区、实例、主会话及创建时间。保存 `revision`、授权/接续区间、责任槽与例外版本、最小运行边、收件处置引用、提醒去重键、操作回执；按授权只存不可从原日志恢复的变化，同一运行边合并写；不另存消息、推理、方法正文。`list` 以源索引为准，合并对应处置，不为每次读取或每封 pending 写行。关闸冻结区间，重开明确新起点；断档标未知，未结和去重墓碑不自动过期。用大窗和长历史量出单行读改写上限，容量不足时拒绝新增写并保留已确认记录与查因能力；不可隐式截断或用旧已办状态覆盖待核。若此设计过不了性能与撤权检查，须先调整分区与排他提交方案。
- **写序。** 同一 Runtime 权限队列内复核范围与代次，按 `(实例,operationId)` 查真实作者和规范命令：相同返回原 appliedRevision 与重算的当前可见结果，异载荷冲突；再比目标修订。用 [单宿主 CAS](../src/controls/versioned-storage.ts#L144) 一次写变更和回执，经 [track/committing](../src/runtime.ts#L1999) 先登记后提交。读固定本实例已登记的提交集合，完成再取数，返回前核实时截面与源版本；不等发送者结束，不把本次读取排入自己等待的队列。 写结果未知时，通过本人同入口携原号原参重放取已存回执；只在确认从未提交且权限与前置版本仍匹配时才允许首次生效。不能辨认则保持未知。
- **故障。** 原生日志和插件域不跨域原子。实时 append 不是落盘；须持久认领时在同步事件回调外，核有效持久后端并等对应 `sessions.flush`（`D/session-store:1355–1372` 的 true 只说明有监听且均完成），否则标未确证，不销账。源缺失留孤立引用和缺口；崩溃漏边不猜补。未知 schema、错身份、修订断裂不置空；写结果未知锁整表，重开核原号，不换号重做。超时不发旧快照；取消/卸载终止新工作，已发 CAS 等结算。
- **在办升级。** 启用时冻结 `startSeq=max(inheritedEventCount,会话当前日志长度)` 和覆盖范围，可由用户在本接收会话选择确切、已核而仍未办的旧原件（`carryRefs`，默认空）。仅接受受权原渠道提供的不透明引用，不允许自由指定会话或序号。逐项核来源和当前权限后仅并入这些未结件；宿主不能给出可靠定位时列缺口，留原渠道复核。逐票核正式委派、目标与当前代次，核实后 link；存量需接回的例外逐项引用原证。保留原引用、T、裁决、授权边界、有效用途和正式委派，不批量导入历史子树/旧信为 pending，不从空索引判已办。fork 独立实例，过滤继承段；只读不触发迁移。

## 4. 工作请求中的位置与时序（F3–F5）

| 原版步骤（`D/agent-loop`） | 插件拟接线 |
|---|---|
| `705–739,760–778`：claim → 固定路由与 ToolStep → assemble → `agent/pre-step` → 可能拒绝或空步退出 → `step/start` | 沿 [当前外层观察](../src/host.ts#L3995) 在 `next()` 后仅对 enter 提案。保留源顺序，等宿主压力处理后核已保留节点、待入消息和授权；候选按真实 Agent/Session、turn/step、signal 隔离。不得靠新增提示把本可退出的空步变成请求。 |
| `849–882`：prepareCall → 刷新 runtime-context → 系统更新和首试用户批次 | 复用 [匹配 step/start 的微任务](../src/host.ts#L3672)，不重入 append；同步复核计划、表面代次与权限后，先处理旧插件区，再在首试用户批次写入前追加缺少的独立 `user/message`（插件来源、不得冒用原生来源）；不插改系统头和原生消息。易变短因与退出单列，不嵌进稳定正文；协作简讯合入本步至多一份受权快照。 |
| `1029–1104,888,940–950`：派生当前全部消息、冻结、流请求，同一步内可重试 | `llm/stream` 只读检查 `isAgentLoopRequest` 的确切对象、会话/信号与在途步；逐次比对实际 messages，排除摘要等辅助调用（`D/llm:483–493,2308–2318,2455–2457`）。区分计划、append、当前可见、该次请求在场、响应，不声称最终网络内容、理解或执行。 |

`D/session-store:1193–1208` 是增量派生**全部有效表面**，不是按步选最近结果。拟凭有序 `surface.nodes + deriveEventMessage`、来源、精确版本和完整块匹配，纯追加只查新尾，替换/投影变更重验。current 先核原件、插件补供块或可绑定同版的完整工具结果（PTC 须核外层；以有出处的版本边界和原块逐字比，不靠关键词），在场不复制；确认丢失后仅补仍获权、仍选中的缺件，标原发件人及历史引用。无法证明则报缺口并给 list；pending 不常驻，done 立即停止再供，安全旧文等自然压缩。撤权/跨会话例外，按[重放](../src/silent-replay.ts#L15) 和 [辅助压缩](../src/silent-compaction.ts#L76) 只移除精确识别的自有区，不改原生日志。

**重试缺口。** 同一步内的重试不重走 pre-step 或 step/start，溢出压缩可能已移走正文。拟验证在外层 `agent/request-error` 委托 `next()` 后、仅宿主已决定 retry 时，按新表面重新核权计量并补缺，不请求重试、不重复首试批次。不能覆盖时使旧证明失效，显式列未供/未知，下一正常准入再核；不得宣称全尝试完整。`agent/request` 已弃用且不能改消息（`D/agent` 的 `lib/types/runtime-types.d.ts:341–355`），不能臆造最终入步钩子。

## 5. 方法完整与容量（F5）

**三条路径不变。** [显式调用](../src/loader.ts#L257) 是 `skill-invocation`，不开用途；普通调用是工具结果，PTC 子调用成功不等于完整 `inspect`（`D/tool-registry-ptc:334–356`）。持久调用仍经真实工具审批、[来源及胜者验证](../src/workflows/skill-use.ts#L136)，回执后才在后续合格步骤提供。不开自动选用，不把普通结果改造成用户指令。

**用途、义务、正文分开。** 沿用[用途域及投影](../src/workflows/use-storage.ts#L179)：每个 `useId` 独立结束；按本人会话及 `(kind,source,version,skill)` 去重正文。每用途自身及明示 `required` 形成义务，交叠只共用正文；未选成员仍报缺，不自动授权。合并入口重复选用先核后复用，显式 add 只增独立用途；保留原生效声明，不从角色名猜组合。每次退出对应 useId 立刻失效，最后一个退出才在下一可控组装撤该篇；只变用途清单/退出不重写其余篇。用带 `{kind,form,formatVersion,methodKey}` 的独立方法块替代[整段替换](../src/workflows/skill-use.ts#L90)，旧区只认已知格式，当前重建不以旧文授信。

`check(required)` 仍只读；逐项交集为当前授权和来源有效、同 useId 仍活动、确切工作步的完整版本见证、当前表面未被覆盖。区分未选、新选待入步、已裁/摘要、容量缺供、失效与不可核；明确集合逐项有证才回 `complete`；确定缺项为 `incomplete`，任何未知为 `unknown` 并附仍可见的确定缺项，同程序新开不继承已结束用途的证明。只停依赖动作，不封查询、退出、修复和无关工作。

### 去掉二次否决，不去掉窗口

<a id="pressure-alpha2"></a>
**Workflows 0.26.0 · DSH 0.4.0-alpha.2。** 下列编号中的宿主公式、剪枝次序和 `T=256464` 算例仅作 `0.3.0-rc.4` 历史对照。

- [宿主自动压缩阈值](https://github.com/deepseek-ai/deepseek-harness/blob/22f5e5ba5fe4990824a6d5101e75d752763d9ac0/packages/compaction/compaction-basic/src/config.ts#L209-L291)为 `T=floor(min(W×r,W−H))`，`W` 是当前路由窗口，比例 `r` 和预留 `H` 按提供方与模型精确覆盖，默认 `0.9`、`32768`。不扣请求输出上限 `O`；仅按比例保留尾段时才用 `W−O` 算尾段大小。窗口不大于预留、未另配摘要模型时的摘要余量达不到 `minSummaryTokens` 或尾段配置无效时，[压力采样](../src/workflows/use-pressure.ts)不报可用阈值。
- `T` 是诊断和回收估算的参考，不是任务占位或正文准入上限。[插件保护线](../src/workflows/use-budget.ts)仍单独预留回答、工具和估差。下例同样参数在新版得到 `T=270000`，保护线仍为 `L=297452`。
- [普通触压与溢出恢复](https://github.com/deepseek-ai/deepseek-harness/blob/22f5e5ba5fe4990824a6d5101e75d752763d9ac0/packages/compaction/compaction-basic/src/index.ts#L355-L371)不再共用“先剪工具结果”这一步。普通触压直接判断可摘要范围；溢出恢复（包括在宿主调低的输出上限处被截断）才调用已挂载的工具剪枝器，再判断可摘要范围。独立调用剪枝器不等于已提交摘要。
- [重试时序](https://github.com/deepseek-ai/deepseek-harness/blob/22f5e5ba5fe4990824a6d5101e75d752763d9ac0/packages/compaction/compaction-basic/src/index.ts#L241-L300)：`agent/request-finish` 返回 `retry` 时，普通溢出已完成恢复；在调低的上限处截断则通过 `beforeResend` 延迟恢复。[插件](../src/host.ts)等宿主原回调成功后，按当时的身份、权限和压缩后实际保留内容重新核对供给。宿主决定是否重试，插件不提前执行回调，也不重放首试输入。

**以下为 rc.4 原设计：**

1. **宿主管压力。** `W` 是实际路由窗口，`O` 取本次输出上限、否则适配器默认、再无则宿主取 0；`T=floor(min(W×r,W−O−H))` 是自动压力阈值（此处 T 非票位，r 为路由比例，H 为额外预留），非容量。先量已记录历史，达 T 才走普通剪枝、复量，必要时摘要；切路由、手动、溢出另算（`D/compaction-basic:155–165,788–790,880–940,971–1016`）。保留标准/PTC 的 `8192/4096/1024`，只在被调用时剪每条 text 合计 **>8192 码点**的表面工具结果，非每步、非只剪末条、非方法配额（`D/compaction-tool-result-pruner:75–176`）。
2. **插件算净增。** [压力采样](../src/workflows/use-pressure.ts#L65) 取本步路由、拟生效请求头和工具声明；`M=tokenMeter.measure(session,header).totalTokens`，校验日志修订、节点顺序和路由代次。`P=M−R+A+Q`：R 仅抵扣同截面确定移除的节点一次，A 是实际新增完整块与包装，复用原位两项都记零；Q 是未入账的原生与插件待入量，计附件、未含在 A 的已准未送用途和可知的系统/工具差额，不重复计。上次输出已在历史，本次 O 只预留一次。
3. **新增、续用都不比较 T。** 从 [assess](../src/workflows/use-budget.ts#L25) 去掉 `min(...,T−1)`。拟保留动态保护线 `L=W−O−B−E`，B 为未计入的工具余量（初值 2048），E 为估差（初值 `ceil(5%×W)`）；`P≤L` 且满足已知路由硬限才算预计可容。保护线不是宿主溢出证据。例：`W=450000,O=128000,H=65536,r=.6`，`T=256464,L=297452`；`P=260805` 可供，`P=297453` 则超保护线。
4. **超量先减可恢复的仪表和重复提示，再重算。** 不动用户输入、停令、异常或必要原件。净新增仍装不下则不提交该新用途，保留已准集合；同一 PTC 内串行计入前次已准变更。续用遇换小窗/冷恢复，重取宿主实际释放后的表面，仅整篇供应；保留所有可容的有效方法；确实装不下整组时，先保 `required` 明示组合，再放已选 current 和其余用途，同级按首次有效声明序（同序按稳定键）。一组放不下仍试其他完整可容块，重叠块只计一次，逐项报缺并保留引用，不替用户结束用途。无法完整保全时明确受影响义务，不能把部分组报齐、用统一警示掩盖，或主动循环压缩。
5. **估计不是真实分词。** `D/token-meter:856–893` 以同头用量锚或估值加表面差，中文、工具序列化、后置系统更新及适配器默认可偏离。无输出声明时插件单列 4096 回退保护；缺 W、计量、路由证明或价格不可信时标 `unknown`，旧 32 KiB 也不能证明有空间；拒不确定的净新增，同路由仍可核原位复用，换路由不借旧价。实际超窗交宿主恢复，失败报缺口。若原版无安全再组装机会、连缺项都无法可靠提示，保留可取证的失败，完整交付条件未过。

## 6. 两道不能用现有事件冒充的闸（F3、F4、F6）

**I2（另验，未过只用 I1）。** `D/agent-loop:36–140,176–221,705–778,857–877` 中 `agent/inbox/spliced` 的 `data.inserted` 含原输入，是候选取证点；claim 可退回、取消或随 step/start 结清，后者早于原件 append。只删 pre-step 原文可能连唯一输入和原件定位一起丢。须先证明原件持久可回读且撤权有效，再证明同一原生投递只提交指针通知或原文之一，保持发件人、回执、顺序、末文省略、退回、取消和唤醒。覆盖崩溃、停用、卸载、外层拒绝、断线与孤儿通知；无原件确认或未绑定走原生，提交不明先对账不双投。未找到保证这些条件的原子交接契约，不能以写插件侧表代替；确需宿主能力另议。

**L0 → L1 → L2。** 观察默认 L0：只留候选对象、事实与跳过原因。L1 仅随已有适用工作请求合并一行变化与入口，按同一事实版本去重，拒绝、取消、未见请求不记送达；二者均不写消息队列，不影响 I1 显式取件与恢复。L2 默认关闭，首批另授权也仅普通 lead 本人。须证实仍受托、职责方法齐、当代新矛盾/交件且无可承载步骤，排除正常交付、真实等待、已有在途、咨询、停止、受限、限额、取消和抢先输入。对 `(责任版本,代次,事实版本)` 与 `(接收者,角色,宿主回合)` 同时原子占一次，任一已用即跳过，未知不重发。

`D/agent-loop:599–623,804–812,967–984` 与 `D/agent` 的 `lib/types/runtime-types.d.ts:407–427`：`agent/turn-stopping` 只给 agent、turn、signal，不给完整停因；随后重读 next-step，`inject` 也可延轮，`steer` 在取消竞争可转下一轮。未证实可原子判正常拟停、让位新输入、只投本轮且取消绝不遗留，**保持 L2 关闭**。不以结束后唤醒、发信、改票、派工或放位替代。

**可复核性。** 仅在变化、首次缺供或故障记脱敏阶段、原因、覆盖、延迟、计量模式、路由修订、`M/R/A/Q/W/O/B/E/T/L`、首变位置和实际在场数；区分候选、原生追加、请求尝试与用户可见结果。统计漏接/误挂/未知、到件至有证首动、额外工具与请求、恢复率、未缓存输入和缓存读写，缺 usage 记未知；不以内部命中推算节省。禁录原文、路径、会话标识与私有输出。具体对照和否决条件见[验证设计](delivery-verification.md)。

<a id="inbox-takeover"></a>
## 7. 收件箱接管｜0.18.0 的交接与恢复

以[维护者确认的结果](delivery-spec.md#inbox-takeover)为准。本版使用原版 DSH Web `0.3.0-rc.4` 的公开入口，不替换 AgentLoop 或预设。原生中断的[实测边界](release-validation.md#inbox-rc4)按维护者选择 A 处理。

### 7.1 开关像 Skill 加载器，生效范围按工作区

现有 [Skill 加载器](skill-loading-spec.md)有两层：[启动装配](../src/bridge.ts#L22-L50)按 Web 配置档在预设副本中替换 `tool-skill`，持久化权限另按[全局默认与工作区覆盖](../src/controls/policy.ts#L251-L280)解析。原生收件箱不是另一个 `tool-skill`：[AgentLoop 初始化](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/core/agent-loop/src/index.ts#L213-L220)时注册 `inbox` 投影和 Agent 工厂。不能从“入口相似”推出“换同一类预设行即可”。

**设置交互（已确认）：**「收件箱」直接显示工作区选择和「由 Workflows 接管收件箱」；全局默认关，工作区可继承、开、关。始终区分配置值、当前实际实现和未生效原因。若必须在启动时安装接管能力，才另列配置档本次／下次启动与待重启；加载能力不等于全局接管，也不联动 Skill 加载器。不可用时说明如何恢复，不像[旧入口](../src/client.ts#L2878-L2887)那样在读策略失败或接口缺失时消失。

**权限与切换时点（已确认）：** 按[工作区授权与接续规则](delivery-spec.md#inbox-takeover)，开启时明确展示 lead 对本会话直属回件的默认读取和处置权限。既有明确拒绝或撤权优先，操作员看原文、代办处置和责任写入仍须分别核权。新主会话继承工作区设置；已有主会话只在安全边界切换新件，不改道在途消息。升级或旧会话曾获授权不自动开启工作区接管。接管前须证实接收者能取回正文，不能让无工具的模型只拿到一个打不开的指针。

### 7.2 只替换正文供给，不建第二条通信链

1. **原生仍负责投递。** 原生[先领取输入](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/core/agent-loop/src/agent.ts#L286-L311)，[空输入可能退出](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/core/agent-loop/src/agent.ts#L340-L348)；[开始步骤即结清申领](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/core/agent-loop/src/inbox.ts#L101-L117)，随后才[追加实际消息](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/core/agent-loop/src/agent.ts#L439-L461)。只从 `pre-step` 删正文、事后再依赖原生 `user/message` 找回它不可行。入队记录、申领、真实提交和模型实际在场是四个不同事实。
2. **同一原件只选一条首次路径。** 优先验证能否保留原生完整来源及提交顺序，仅改变入模表示。已确认原件可持久回读、权限和通知能同时成立，才以短通知代替全文；否则未接管件走原生。交接中断须从可核事实恢复，不用第二次唤醒补救。退回原生后也要能找回已接管未结件，不重播成新消息。若插件接口不足，列明所缺的宿主能力另议，不自行替换整个 AgentLoop。
3. **只改首次投递仍会重复。** 旧版[列表](../src/controls/delivery-inbox.ts#L115-L168)和[处置后刷新](../src/controls/delivery-inbox.ts#L227-L235)每次可返回全文；[在场检查](../src/controls/delivery-surface.ts#L118-L178)只防多补一份，不能消掉已有两次查询的工具结果。建议让列表、刷新、当前项恢复共用同一份可核原件：全量视图仍覆盖所有 `current + pending`，按接收者、原生消息 ID 与确版逐件核对，只补确实缺失的原件。只有摘要、节选或未拼齐的分片不算在场。`done` 停止再供，不改原生日志。
4. **模型视图。** [供文计划](../src/controls/delivery-surface-results.ts)按同会话工具事件及完整 JSON 行指纹，核对消息、版本、块或有序分片。PTC 内层成功不等于展示；外层完整复显也可能来自之前的成功调用。对已完整在场的同件，仅将重复的模型视图正文换为 `bodyRef: "same-message"`，不改原始投递、内层值、操作回执、诊断或节选。用 Session 的 `replace` 和来源序号在入步时一起发布，按需计量被覆盖节点。仅本次查询缺件可再核读；只保证选中的未结确版持续恢复。任意手工改排、摘录或转述不是可证明的同一输出。

### 7.3 模型回件要能直接回信，也能核对责任

| 信息 | 当前证据及表示 |
|---|---|
| 原件 | 保留 `itemId/version/stateRevision`、处置状态、有序 `blocks`、接收 `seq`、`messageId`。现有 [`sender`](../src/controls/delivery-inbox-source.ts#L46-L61) 就是 `senderSessionId`。保留原生 `kind/form`，结算另给可证的 `stopReason/summary`。[原生来源](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/subagent/subagent/src/continuation-messages.ts#L13-L39)不等于[模型收到的正文](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/llm/llm-deepseek/src/serialize.ts#L118-L129)，所需身份要在模型视图显式给出。 |
| 回信 | 用可信目录给出 `agentName`、`continuable` 与可核的 `replyTo.agent`。原生 [send_message](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/subagent/tool-subagent-control/src/index.ts#L45-L83) 接收 `agent` 和 `message`，[按名称或会话 ID 解析](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/subagent/subagent/src/index.ts#L332-L359)后另核通信权。不能拿 `memberRef` 或正文自称当地址；不可续聊、地址不明不提供假目标。 |
| 责任 | 用接收实例、子会话创建身份及[可信目录映射](../src/controls/delivery-runtime.ts#L69-L105)关联 `memberRef`，按可证的事发时版本列 `workflowId/localTicketId`、票位代次、角色与委派版本。只向有事实权者提供；多项不强选，不能拿查询时的新负责人倒填迟件。 |
| 前信与结算 | [结算正文](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/subagent/subagent/src/continuation-messages.ts#L141-L175)可省略末文、另带末文、结果或诊断。其来源没有前信 ID 或 `runId`；[运行号](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/subagent/subagent/src/types.ts#L99-L125)配对的是激活开始和结束。区分“同一发送者的前后件”“已核同一次运行”“有证据指向具体前信”。按 `arrivalSeq`（缺省取 `seq`）和同批 `arrivalIndex`（从 0 开始）还原接收顺序；旧件 `seq` 仍是确版读取坐标，不以 `current` 排在列表前面、时间接近或英文提示推断配对。每件独立处置。 |


### 7.4 授权与交接记录

用户专属 `readInboxSettings/saveInboxSettings` 用独立的全局修订及配置身份，不接受模型策略写入。每个接收会话按创建身份保存半开区间；首次入队决定接管，旧会话手动授权按其原有提交区间和确版选回规则读取。关闭接管不撤掉旧件；显式拒绝优先。策略、Team 和实际工具声明仍逐步核验，不把协作总开关当作收件数据的删除或会话授权撤销。

[收件索引](../src/controls/delivery-inbox-source.ts)从本接收者非继承日志回放队列位置、原生 ID、编辑和申领。入队本身不是交付。最终获准批次中的同一对象经目录核验、按坐标回读及持久性检查，才由[交接计划](../src/controls/delivery-handoff.ts)原位替换为新 ID 的 `workflows-inbox` 短通知。模型正文不来自通知；从原生入队事件按原 ID 和确版解析。工作区配置不包含原件，索引可冷建。

已持久化的取消不恢复；未持久化的清队可能与保队一样被宿主退回。已开始但交接不明、异常中断的原件单列 `delivery: "uncertain"`，下次正常请求提示核对。提示只带数量和入口，提交后不会重复提醒；查阅、提示和核销相互独立。没有额外唤醒，不根据结束通知造信。


超出整件预算时，先交正文 `blocks` 或 `chunk`。若有 `metadataDigest`，须沿同一查询的 `next` 续取 `metadataChunk`，仅载另附摘要或责任，按同件、同版、独立 UTF-8 偏移和摘要复原。冷读责任只依赖已授权任务、持位和创建身份及目录，不把实时运行计数缓存变化当作邮件变更。
