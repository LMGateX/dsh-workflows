# 协作仪器实际消费：InstrumentConsumption

<a id="team-v2-delivery"></a>

## Team v2 角色投递（P0/P1 本地实现）

仅在工作区协作与原生 Team 均确认生效时，按[整票自治设计](<DESIGN.md#team-v2>)区分三个接收者。下文普通 child 的规则保留；Team 的例外是**职责指导**，不是把 child 提升为仪器 coordinator。

- **Lead**：在共享任务和首单都委派整票，写清助手与验证预算；纠正误限后用消息续接原负责人。阶段进展、助手结束不要求 Lead 接管。原生输入保序；不抑制真实异常、未决问题与既有收尾义务。
- **整票负责人**：核实归属，能下派时主动委派首个独立任务，每次收回结果继续推进，交回整票候选后留任补验。**助手**：向直接委派者显式回传子任务结果、证据与缺口，必要时通知同伴接力。尚未核实整票责任时只给条件式指导，不断言已经取得票或写权限。
- **P0 给成员只投静态短规则**，不带插件工具指针、窗口、其他票或裁决正文。**P1 动态事实**仅限当前核验范围，遵循下文已准入步骤、可见性去重、撤权与发布前复核；关联不等于授予既有票据读取权。模式、归属或授权不明不复用旧指导和事实。

沿用[静默规则](<WORKSPACE_SILENT_MODE.md>)；不得通过全局放开 `mayUseInstruments`、伪装用户输入或修改原生消息实现成员指导。提示不唤醒空闲会话。

## Root 逐票派发与收口（alpha.14）

依[逐票收口合同](<TICKET_CLOSEOUT.md>)在原有 owner 准入快照内报告会改变行动的逐票运行覆盖；未知与无运行关联分开。先派或亲自接续在办票的独立动作，只有符合项目约定的整票停点才可考虑释放 T。沿用本页原生消息保序、去重、授权、故障与发布约束，不把计数差或切片结束当整票交付。

<a id="actionable-model-delivery"></a>

## 模型只收到影响行动的自动更新（alpha.9）

[本批合同及回归矩阵](MODEL_DELIVERY_AUDIT.md)是自动投递与失败语义的当前规则；以下 alpha.8 首次告警和同文双读恢复仅作历史对照。自动读取的纯 `consumption-timeout`（包括冷启动、连发、压缩和已存在旧诊断）仅记录匿名程序结果，不新增模型 `user/message`，不把旧快照算作当前，不为同文恢复连做两次纯确认读。提供了独立可信的新义务时，该义务仍走原受权路径；改变行动的最新部分事实如实注明 unknown/覆盖缺口。

分别维护来源新鲜、当前授权和有效表面证明，不用实际读尝试、缓存状态或候选代替原生追加。语义等价比较保留接收者、已证行动事实及范围，不因另一个空间配置版本、普通运输 ACK 或诊断计时改变而补发。显式读取、原生消息/结果、真实异常、撤权、固定 durability frontier 与写排序仍照独立合同工作。未指派 child 不因按设计缺快照收到重复读取提示。

同一作者重复提交相同任务报告不会仅因 revision／记录时间而补发；比较使用完整已证值，预算省略的变化也参与。当前决策义务、已选结论、释放 generation 和真实作者／正文变化仍单独判断。管理型配置写许可的健康/在途状态仍设读取栅栏；已确认的纯许可修订经显式授权查询可见，本身不进入自动模型事实。

<a id="snapshot-delivery"></a>

## 按准入步骤聚合与分角色投递（2026-12-02，实施契约）

本节取代下文及旧契约里由工具结果投递自动快照、将旧正文附在 stale 诊断后等机制。范围仅为插件 Host 的模型自动消费；不改变持久历史、模型工具 DTO 与权限、Remote 或客户端视图。

**步骤是唯一发布边界。** `agent/pre-step` 必须先拿到原生 `enter`，再在当前允许投递时附加 Host 归属的独立 `UserMessage`。用该次调用带来的具体 Agent／Session 与 admitted `turn:step` 做隔离与去重；不得跨异步读取取所有代理共享的「当前步骤」。每个这样的步骤至多新追加一份快照或故障诊断，同一步内后续变化留给下一次准入。`tools/post-execute` 保留合法事实观察、通知与持久提交登记，只透传原生和其他插件的结果及上下文，不准备或发布本包自动快照；PTC 内层及外层都不补发。原生用户输入、子代理报告、结算通知、工具业务结果及决定字段保留原样，不等子代理结束、不自行领取原生结果。

**接收者先验授权。** 使用 Host 可信实际对象、owner／父链及当前任务关联；不从 cwd、标题、模型参数或共享实例推导角色。

| 接收者 | 自动输入 |
|---|---|
| 已核验的 owner root | 有界全局协调摘要：T/S、运行与结局、待处置义务、裁决与相应的受权续读入口；各项保持真实来源与覆盖程度。 |
| 当前显式关联具体任务的 child | 仅至多 4 KiB 的任务摘要，以及明确关联这些任务且已授权的裁决。工作目录由 DSH 原生上下文提供；任务关联不授予工作树登记读取权，因此不重复推送 cwd 或登记明细。仅共享 workflow、曾同树或同属一个 owner 都不是授权。不带全局 T/S、其他代理结局、全实例义务／裁决或调度指导。 |
| 未关联或关联／授权不可核验的 child | 不自动推送。可保留现有受策略管辖的短工具指针；显式工具读取仍执行原有授权，不把指针或摘要当凭证。 |

嵌套 child 即使可以派发或已有下级，也按普通 child 以上规则处理；确实承担调度才有资格另议显式产品授权，本批不提供授予全局协调权的 schema、开关或推断。子代理不因任务关联取得协调者专有的 registry／历史权限。

**新鲜读取与 baseline 分开。** 先核验当前授权与作用域，在已有固定 durability frontier 后读取／核验相关事实，发布前再次核验身份、作用域和当前策略。缓存只在其来源仍有效时复用，不是送达证明。只在当前受权投影的等价正文已存在于可信本次输入，或确切 Agent／Session 的有效原生消息投影中且归属和内容可验证时省略；历史事件仍在、工具文本、上次准备、拒绝／改写／取消均不能单独证明已可见。重复组装受本步骤上限约束；下一准入应重新核验。压缩、投影修改、冷恢复与替换后缺可见 baseline 时按当前权限恢复；工作区 [静默准入](<WORKSPACE_SILENT_MODE.md>)优先，不重写原始历史。

升级时，去掉尚在本步候选批次且无法重新证明有效的本包旧快照，不改已提交消息。已经入模并保留在旧会话有效历史里的消息仍属历史；本次不追溯清除。最后一次异步政策检查后，用精确 Agent／Session、步骤和实例级授权世代核验本次候选；相关 assignment 或政策在途变更即不附加。

**同故障只见短诊断，不见旧正文。** 当接收范围仍可确认，超时、持久提交异常或读取故障只投递有界、原因稳定的 stale／unknown 提示并保留本次原生输入，不携带旧状态正文、不把未知当零或业务结束。相同诊断仍在有效输入时不重发；若身份或任务范围不再确定，不得回放原正文。真实取消保持调用方原 reason；迟到／被取代的读不能发布或覆盖已更新的准备状态。故障结束后首次成功的合格步骤恢复一份当前状态，即便与故障前等价；以后恢复正常可见性去重。

缓存命中不续刷新期限。真实读取仍使用所属实例的固定持久提交集合；完整投影构造复用现有写入顺序，不能抢占其他事务持有的全局 FIFO。已登记会话在该构造超时时可独立核权并短降级，不绕开业务顺序，也不把其他实例的提交加入自己的 frontier。实际主数据源读取失败与成功取得的部分事实不同；后者继续注明缺失范围，永远不是已知 0。

独立的工作树查询不属于上述持久提交集合。可中止的只读等待不会把迟到失败记成持久失败；未经核验的懒打开、不明副作用或已开始的写入绝不是这种等待。由本次消费触发的历史补捕获在确认未发出 CAS 时可在取消点退出，保留待补进度；若已发出，真实结果继续在队列内结算，再据结果推进或重试。

**alpha.5 诊断与撤权。** 已证明可见的基线与尚待原生入模的候选分别保存，各自记录作用域。外层拒绝的恢复不抹去已生效的告警；恢复确实进入后，即使文本与故障前一样，新的失败仍可投递。宿主在精确对象与有效消息内容世代上缓存证明；纯追加复用，替换或投影修改重新验证。原生准备和实际遍历待追加消息时，原样透传的本包候选还会同步核对精确 Agent/Session、step 和授权世代，不删除任何原生／其他插件消息。该边界不尝试限制可信外部 Host 插件另行构造的输入。

宿主在 `mattpocock-controls` 日志记录 `instrument consumption timing`，按机械类别每个挂载 30 秒内最多一条；实际慢刷新／失败分别报告当时阶段和毫秒量级，缓存复用另计。字段不含 session、路径、业务事实或异常原文，不进入模型上下文。`budgetTimerLatenessMs` 只有定时器真的执行才非 null；`overBudgetMs` 可以揭示读取跨过预算但无法让 JavaScript timer 抢占的情况，不据此判定具体同步来源。格式化另计且不在读取超时窗口；最终发布重验不属于这份读取样本。

alpha.9 的 `instrument step timing` 另计宿主授权、Runtime、最后发布、有效表面和交接；原生 continuation 等待单独列出，不冒充插件消耗。`instrument consumption activity` 只在同一 Session 的原生 `surfaceOp:append` 中计入一次精确快照，即使上层正常复制消息数组；不是候选数，也不是最终送给提供商或付款/缓存的证明。

> **2026-11-13 accepted follow-up（0.21.1）：** [推荐采纳与待决恢复](<RECOMMENDATION_ADOPTION_RECOVERY.md>)固定现有预算内pending-user/候选优先、精确支持与当前读取定位，以及路径选择与后续操作权限分离；不改变durability frontier/授权/baseline/历史。当前为实施前契约。

> **2026-11-04，模型工具输出契约：** [插件模型工具输出减负](<BOUNDED_TOOL_OUTPUTS.md>)只投影模型工具的 typed result，不以 UI summary 替代本模块，也不削弱固定 durability frontier 或通知／历史捕获。record detail resolver 自身只读，不把取片段当消费提交。

<a id="event-driven-model-consumption"></a>

## 模型消费按来源变化刷新（alpha.8）

只调整自动模型消费。本节细化上文「首次成功恢复」与刷新门槛，其余投递合同不变。真实宿主准入仍是唯一投递时机；事件／写入只推进版本或失效，不能独立唤醒模型或创建消息。保留每实例固定提交集合、全局 effect FIFO、同一步最多一份、当前身份和授权、迟到取消、真实有效表面检查及历史不重写。显式读取保持自己的合同。

若新排队的相关写入恰好在自动读取得 FIFO 之后登记，读释放当前 permit，只在原信号与期限内重新入原队列一次；不在同一 permit 内忙等排在自己后面的写入，也不重新捕获／扩张固定提交集合。阶段统计把两段排队等待合并，不记入投影执行耗时。

- **按来源决定刷新。** 已核验、有当前版本与健康证明且没有外部物理观察义务的正常自动事实，不因过了 2 秒而重做整套投影／格式化；相关实例的提交（包括在途而非仅已成功）、版本与错误变化仍强制失效。两层缓存使用同一所依赖的 owner 相关 native cut 证明，纯运行状态、成员、结束／对象变更应在下一准入可见，即使没有写入；不能把较新 token 盖给旧投影，相关变化中途发生时丢弃／有界重试。来源证明缺失、健康未知、待补录、带需要重新观察的外部资源、负结果，保留有界非滑动重试或拒绝复用；外部观察的现有 2 秒重查边界不放宽。故障和被取消的工作不能给结果盖当前版本；不引入无界缓存、后台轮询或共享 SDK 补丁。
- **热核权合并，但不缓存许可。** 在同一侧、同一精确请求／Session、同一权威版本下复用已核验观察，消除重复的策略／身份查询；不得跨原生下游、持久提交、完整读取、发布重验或对象替换借用旧证明。每个真正效果前后以及最终原生入模检查仍拒绝工作区 OFF、撤权、作用域／来源不明和迟到读。
  已委派接收者还复核既有父链与受权工作区。冷父链先按现有接口异步核验；同步交接可识别持久源／查询提供方替换或撤下，不宣称能在同步迭代内再做同一提供方的物理文件 `stat`。
- **收敛无变化的 timeout 振荡。** 第一条短告警仍立即按现有许可投递。仅当同一真实 Session／scope 的 `consumption-timeout` 告警已经证明仍在有效输入、此前已投递的健康正文与新成功正文完全相同，才保留告警并用下一独立、成功的实际读取确认恢复；cache hit 或同一步重复组装不是确认，失败重新开始。没有可见告警、首读、变化的正文／新义务、非 timeout 故障以及其他作用域不延迟现有行为。恢复真正提交后，下次真实失败仍必须告警。失败从不发送旧正文、压缩抹去证明后不抑制应投递的事实／诊断。
- **可度量，不混称注入。** 独立记录缓存复用、真正读请求、实际投影重建、timeout、候选与原生 `user/message` 实际追加；候选、历史随请求重放与真实追加不是一件事。宿主只在下一次活动时输出已经结束的 30 秒窗口，计数有界、不含任何 Session、路径、正文、错误原文或 provider 数据；无常驻计时任务。保留现有阶段计时和 1 秒预算，匿名隔离场景才用于证明行为，不由汇总推断特定生产会话。

## 0.23.0 紧凑 owned 当前正文

[精简契约](<CONTEXT_COMPACTION_CONTRACT.md>)取代下文历史表示细节；投递边界、接收者和故障正文以后续[步骤投递契约](<#snapshot-delivery>)为准。

- 已知空类别用`[]`，等价于`shown=total=0,more=false`；缺失可选观察、restricted／unknown为独立coverage对象，null仍未知。该文本投影不是模型工具schema-2／representation-2 envelope的变更。非空类别保留rows／shown／total／more、完整集合签名与受权当前query。
- notices仅列动作，pendingRelease与nativeStops事实只在JSON出现一次；新增pendingRelease有界类别保留精确handle／generation。ON及OFF旧义务仍遵守原答复／await／结果适用排除条件、T/S、待处置树和来源限制。
- 普通明确completed、非live且义务源已知／无关联事项的native当前行可只归总；nativeExecutions含ordinaryEnded／detailsCoverage／全量签名和current query。live、异常、未知结局与关联未结义务优先显示。它是latest当前行摘要，不是完整event log或任务完成证明。
- policy.sources改由policy.query指向record概览／policy.detail；有效开关／原因／修订保留，detailsSignature覆盖下沉来源。worktree observation check保留state／coverage／detailsSignature，Git材料经当前query／真实detail恢复。native来源live-current-only无伪造detail；仅协调者额外historyQuery指向独立recorded version，不当当前live详情；resource physical facts保留原有有界投影。
- 所有省略／下沉尾部变化仍进入指纹；viewer-only 和无语义读取时间戳仍去重。保留固定 durability frontier、当前权限／鲜读、同 step 去重、实际 baseline 可见性、compaction／冷恢复与取消；不是 delta-only 或永久仅注入一次。

[公开消费回归](<../tests/compact-consumption.test.mjs>)与[真实工具恢复](<../tests/model-interface-consumption-locators.test.mjs>)覆盖此表示，实测门禁另记。未部署当前GUI或运行生产provider试验。

## 范围与状态

[纯 TypeScript 核心](<../src/controls/consumption.ts>)把**当前持久事实用于合格接收者的本次输入**，不是可选 dashboard。它接收可信宿主身份及快照读取函数，返回独立仪器消息的正文与 freshness；Host adapter 创建真正的 UserMessage。新的自动正文按[步骤投递契约](<#snapshot-delivery>)仅从 awaited pre-step 追加。

本模块没有 runtime Node、Host SDK、网络或文件系统导入，不 eager import 宿主。既有领域类型均为 type-only import。没有修改 barrel、main、package、lib、全局 DSH、profile 或 GUI，没有安装依赖、启用模型或启动新代理。

[机械测试](<../tests/consumption.test.mjs>)只验证核心边界与模拟 host 消息组合，不证明安装版 SDK 接入、真实模型遵守协议或运行中的 GUI 已生效。既有规则来源：[响应式同一步消费](<REACTIVE_WINDOW_INSTRUMENTATION.md>)、[最小引导](<INSTRUMENT_GUIDANCE.md>)、[session 实例与业务归属](<SESSION_INSTRUMENTS.md>)。

## 2026-11-04 契约（0.9.0 已实施）

[事实边界与恢复](<INSTRUMENT_FACT_BOUNDARIES.md>) 第 3、6、7、8 节在 0.9.0 实施：header 来源不冒充实际初始 cwd；execution lane 与 worktree-observation lane 都从 assignment/binding 读取并标 `inferred`；只读 lane 无建树义务；可信 Host 未注册 delegate 时默认协议不推荐它。`delegateRegistered` 仅当可信 Host 配置 `delegate: true` 且 facade 实际提供 delegate 时为 true；不得向普通 child 自动注入受管派发指导。失败/timeout 明确 stale 或 unknown，不把旧快照当 current 或吞新义务；去重仍受可见性、权限、协议与事实版本约束。工作区总闸以后续[静默契约](<WORKSPACE_SILENT_MODE.md>)为准，发布与故障正文以[本批契约](<#snapshot-delivery>)为准。不新增工具/Remote/domain。

## 确切导出

直接导入该模块，不增加 barrel 导出：

~~~ts
import { InstrumentConsumption } from './controls/consumption.js'
import type {
  ConsumptionIdentity, ConsumptionSnapshot, ConsumptionOptions,
  ConsumptionProgramPort, ConsumptionResult,
} from './controls/consumption.js'
~~~

接口参考（与导入示例分开）：

~~~ts
interface ConsumptionIdentity {
  readonly principalId: string
  readonly sessionId: string
  readonly instrumentInstanceId: string
  readonly ownerSessionId: string
}
interface ConsumptionSnapshot {
  readonly sessionId: string
  readonly instance: InstrumentInstance
  readonly policy: EffectivePolicy
  readonly records: InstrumentSnapshot | null
  readonly windows: WindowSnapshot | null
  readonly resources: readonly ResourceView[]
  /** Latest native-observed execution facts; present for the owner coordinator only. */
  readonly nativeExecutions?: readonly NativeExecutionView[]
  readonly capabilities: readonly { readonly key: string; readonly status: string; readonly reason: string | null }[]
  readonly health: readonly { readonly scope: string; readonly status: string; readonly reason: string | null }[]
}
interface ConsumptionProgramPort {
  trackCommit(instrumentInstanceId: string, commit: Promise<unknown>): void
}
interface ConsumptionOptions {
  readonly readSnapshot: (identity: ConsumptionIdentity, signal: AbortSignal) => Promise<ConsumptionSnapshot>
  readonly timeoutMs?: number
  readonly maxPendingCommits?: number
  readonly bindProgram?: (program: ConsumptionProgramPort) => void
}
interface ConsumptionResult {
  readonly text: string | null
  readonly snapshot?: ConsumptionSnapshot
  readonly freshness: 'current' | 'stale' | 'unavailable'
  readonly reason?: string
}
// new InstrumentConsumption(options)
// readForConsumption(identity, signal?): Promise<ConsumptionResult>
// cachedText(identity): string | null
~~~

Identity 全部来自 authenticated host association，**不得来自 model/wire 参数**。既有 RuntimeSnapshot 可以结构化兼容；caller / policyGrants 等额外字段不会进入模型正文。实际授权及 child assignment 过滤仍由可信 readSnapshot 负责。

Timeout 默认 1000ms，必须为 1..10000 的 safe integer；maxPendingCommits 默认 1024，必须为 1..65536 的 safe integer，限制**每个实例**未完成/失败提交集合。非法配置直接抛 RangeError，而不是无限等待。

## Producer → 固定 durability frontier → 最新读取

宿主把已开始的**相关持久提交**立即同步登记，再发出 INVALIDATE/已有原生通知：

~~~ts
let program!: ConsumptionProgramPort
const feed = new InstrumentConsumption({
  readSnapshot: (identity, signal) => runtime.readOwnedSnapshot(identity, signal),
  bindProgram: port => { program = port },
})
const commit = persistTrustedReceipt(receipt)
program.trackCommit(trustedInstanceId, commit) // 同步登记，不 await
// 之后才允许发 INVALIDATE；不等 parent 消费，也不等 child 的 end。
~~~

Port 对象冻结，只由 construction callback 捕获，**只有 trackCommit**，不得挂载为 model tools / remote wire。它不解析聊天、不判执行结束、不读 Jobs/childresult、不生成/释放 T 或 S，只登记实际 ledger/resource/config durability Promise。不能把 child lifetime、sender end、模型回答、job_output 消费或 parent fence Promise 冒充持久提交。

每次消费在第一个 await 前捕获**所属实例已有提交的固定 frontier**，等待这些提交后才调用 readSnapshot。别的实例、之后追加的提交、无关 child 生命周期及不断增长的全局队列不加入此次等待。实例 ledger 是共享真值，属于同一实例的已登记持久提交都可能影响 T/S/义务，Host 只登记这种相关提交。重复的同一 knowledge unknown 观察在登记前就被去重，不产生新的 frontier 提交；状态风暴因此不会让下一次注入等待 N 个同事实提交。

成功提交自动移除；写入结果未知的失败提交保留至一次消费报告 durability-commit-failed，后续消费重新读最新事实，不把原失败当成业务否决。在真正写入之前就被拒绝的受管命令（invalid-input、invalid-state、access-denied、feature-disabled、revision-conflict、operation-conflict、concurrent-update、association-conflict、unknown-session/unknown-workspace）以及受管路径里的 ResourceError（未知/外部资源、已清理绑定、不支持的旧动作）没有写入任何字节，不登记为失败提交：它们只把该调用自身的错误交回调用者，不能让下一次消费退化成 unknown durability。饱和时新增 Promise rejection 仍被观察，但不伪装完整 frontier；返回 commit-frontier-overflow，直到溢出 durability 都实际结算后再报告一次并允许重新读。overflow 不取消任何 producer。

有界 deadline 覆盖捕获的提交及随后 snapshot 读取。超时 abort **读取专用 signal**，不会取消持久提交、杀 child 或取消原 business message；对忽略 signal 的 reader 也有界返回 unknown，迟到完成不能更新缓存。caller signal abort 则抛出**完全相同的 caller reason**，绝不吞成仪器诊断或消耗原生消息。

## Host 必须在真正输入中追加

~~~ts
const decision = await next()
if (decision.kind === 'reject') return decision
// actual RuntimeFacade 每次先执行带身份校验与 durability frontier 的新消费；
// acceptedMessages 是可信 Host 的本次候选批次，不是 wire/model 的送达声明。
const additions = await runtime.preStep(trustedCaller, stepSignal, decision.messages)
stepSignal.throwIfAborted()
return additions.length === 0 ? decision
  : { ...decision, messages: [...decision.messages, ...additions] }
// 正常返回 enter + messages；所有 native 对象、作者、source、ID、正文原样保留。
~~~

Host.makeSnapshotMessage 必须创建独立且由 host/plugin 归属的真正 UserMessage，不能伪装 child 或用户重新授权。本核心不引用 SDK；Host adapter 负责真实 SDK 类型、事件安装、权限与原生消息提交。

原生输入包括 child **仍运行时**的报告/问题、宿主结算通知、普通业务输入及工具业务结果。仪器只补状态，不重复投递 child 回答；普通 relay 绝不等待 sender end / 最终 Job result。不自行读取、抢占或确认原生结果。

已有 context 在 awaited pre-step **之前**可能已采样。不能只更新 cachedText 并依赖那份旧 context；相关变更/失败须经此处新 appended message 进入同一个真实模型请求。关闭任何 display 座位不会禁用本路径。

**`text` 为 `null` 且返回 `current` 时仍有 `snapshot`**，表示运行事实与已准备正文相同，不是送达证明。[RuntimeFacade](<../src/runtime.ts>)把候选绑定到完整 principal/session/instance/owner、当前可见范围及确切 Agent、Session 对象；仅在当前投影的来源与授权核验通过时复用有界正文。读取失败、超时、身份错误或 superseded-read 后不把旧缓存当 current 重播；可投递的故障使用短诊断，不能恢复 `cachedText` 为 current。

[HostPorts](<../src/host.ts>)提供可选、仅可信程序使用的 snapshotVisible(caller, actualAgent, message)。实际 adapter 校验 caller 与当前 registry 的精确 Agent/session 身份，再通过原生公开 Session.deriveMessages() 检查 user role、候选 ID、规范化 source 与 content 相等。对象引用相等、事件日志仍有记录、工具回报正文或 model-authored delivered 标记均不构成证明。compaction 的 replace 或原生 message projection 改变有效正文后，即便日志仍保留原消息，也必须重新安装 baseline。端口缺失、不可用或抛错时保守重装，不伪称已经送达。

本次 `acceptedMessages` 中已有确切、等价且当前受权的候选时，Runtime 不再追加第二份，并保留原对象/ID/source/body；这个判断只对此批次有效，不持久化成送达事实。外层 hook 拒绝或改写、随后取消，或下一步批次已不含候选时，仍须重新查有效输入。Session/Agent 替换与冷恢复不继承旧对象的准备证明，child 不能复用 owner 正文。

同步 dynamic context 仍只放短工具指针，绝不在 pre-step 之前把上次缓存冒称最新状态；有界鲜读与缺 baseline 重装集中于 awaited pre-step。

本模块没有 step reject、原生 admission monkeypatch 或隐藏业务 gate。消费失败保留原生输入；短诊断受相同的接收范围和可见性检查。继续／暂停受管工作由 Host 既有机械准入与模型按任务约定处理；其他 waterfall 决定与真正的 caller cancellation 仍由宿主遵守。

## 身份、来源与协议

读取结果校验顶层 sessionId、instanceId、ownerSessionId、controlWorkspaceId 与 policy，以及 records/windows 的完整实例身份。错误归属返回 identity-mismatch，不注入错误实例内容。缓存 key 同时含 principal、session、instance、owner，不按 cwd/workspace 混用。共享物理资源可属于另一实例，但必须有当前实例显式 reference；资源全引用授权核验仍属于 readSnapshot/资源核心。

正文只含有效最小协议和当前运行事实。下列全局协调事实与操作提示只进入 owner root 的自动正文；child 的自动正文使用上方[接收者范围](<#snapshot-delivery>)：

1. business records 是作者报告，不是程序 S 回执或物理资源证明；保留当前作者与引用，业务状态名称/定义不折算。
2. Skills、用户约定与任务文档决定交付、完成、暂停、取消、reopen 和提问；模型认为必要时登记待裁决，没有统一审批 gate。
3. windows **显式 configured** 时才注入 T reserve/release/reacquire 引导。T 与程序 S 独立；S 的 used 是宿主的实时运行状态（live `Agent.status`，idle 常驻不计；成员资格只在成员变更节点刷新），宿主枚举不完整时明示为下界；被计为 running 的 run 无 end 消失时，只读该 child 自身日志按公开词表产生 `nativeStops` item（`error` 附已发布 diagnostic、`aborted` 附取消原因、无 `turn/end` 时明示 `unobservable`）并唤醒主代理，执行释放只更新审计行；不等待整批；无票 assignment 不造票/不造 T。
4. 执行事实来自原生生命周期观察（native-observed，0.7.1 已实施；0.9.0 收窄）：owner coordinator 的当前视图有 `nativeExecutions` 类别（最多 64 行，最新在前），只描述宿主发布的 state/outcome 与读取时 activity；0.9.0 起字段是 `headerCwd`（header 来源值，不证明实际初始目录），不再由 header 路径相等生成 initial-cwd/worktree 关联。lane 从 assignment/binding 读取并标 `inferred`，两者都不是强 binding，也不写成任务完成。行存在时协议正文追加一行原生执行事实说明（含 header 来源值与 inferred 标签、history 查询指针）；没有行时不追加。ticket↔worktree 强绑定仍由 opt-in 的 mattpocock_delegate 创建（0.9.0 仍默认不注册）、mattpocock_worktree 读/更新/重核对，child↔ticket assignment 由 mattpocock_assign/delegate 写；mattpocock_execute 已在 0.7.0 移除。列出真实 capabilities，包括 unsupported 与原因；configured 不伪装所有 native 路径均可强制。
5. binding/lifecycle configured 时提醒退休须依实际身份、引用/租约和授权操作；业务“完成”不能当删除授权。`worktreeObservations[].nativeChildren` 是读取时 observed 关联（0.9.0 仅 `created-tree`），空数组表示没有可观测的创建者关联，不是“无人使用”。
6. 协作启用时，关闭独立子功能不清除它的已有义务或停止已接受执行。工作区协作总闸 OFF 的新准入步骤按[静默契约](<WORKSPACE_SILENT_MODE.md>)处理；display OFF 只改显示，不改仪器消费。

固定协议与诊断不夹带开发版本、“candidate/未验证”、模型试验状态等元数据。真实业务文本、任务定义及真实 capability/health reason 仍作为数据保留；Host 必须保证来源正确，不把开发评估备注塞进事实字段。

## Freshness、去重与故障

- 成功取得/校验的最新快照返回 current；health 有 stale/unknown/unavailable/error/failed 时为 stale，reason 为 snapshot-health-degraded。freshness 描述本次读取，不把内部 null/unknown metrics 猜成 0。
- 失败/timeout 不返回可信当前 snapshot，`cachedText` 不可被读取为 current；自动正文按[短诊断契约](<#snapshot-delivery>)处理，不附旧快照。前导失败或无法表示只能在仍可确认接收范围时给短诊断，并用同一可见性门槛防止重发；下一次成功恢复当前正文。
- 稳定机械 reason：consumption-timeout、durability-commit-failed、commit-frontier-overflow、snapshot-read-failed、identity-mismatch、superseded-read。不把内部 exception 文本或开发 metadata 注入模型。
- 每个真实 Agent／Session 的一次 admitted `turn:step` 内最多追加一份自动正文，即使随后事实改变；相关变化在下一个 admitted step 聚合读取。工具自身仍返回已有的有界结果／回执，结果与自动快照分别验收。
- 被机械预算截断的正文（超长字符串、数组前 8 行、超 32 字段对象）附整体 digest（signature/tailSignature/fieldsSignature），使省略部分的变化也进入指纹，不只比较可见前缀与长度。
- 去重含 businessRevision、configRevision、windowRev、scope、当前登记状态/来源、实际 resources/capabilities/health。忽略 viewerRevision、set-decision-view、hidden/read、read timestamp、纯资源域 ledgerRevision；**读取始终执行**，不凭 watermark 跳过物理观察。
- Resource factsDigest 与实际 physical facts 一起参与指纹。即使 business/config/window watermark 相同，目录、HEAD、脏文件、canRetire reasons 或 digest 改变也更新正文；甚至 adapter 错误复用 digest 时实际事实变化也不会跳过。指纹为 canonical serialization，不是安全/加密哈希。
- 新序列消费完成后，迟到旧并发读只给自己的 superseded-read diagnostic，不覆盖新 feature-off/cache，也不被 Host 当作本次快照消息安装（新的读取拥有状态与 gate）。Host 应顺序处理自身 pre-step，不靠并发读制造业务流程。
- 只有真正被采集为 history 的类别在注入正文里附 query locator；capabilities/health 等派生事实不再指向空的 notRecorded 页面。`nativeExecutions` 的 locator 使用 `kind: "native-execution"` 与 `recordId: executionId`。

## 历史 Source-only 验证

~~~sh
node --test tests/consumption.test.mjs
~~~

Node 24 registerHooks 加 repository TypeScript，仅在内存 transpile 此模块；额外按仓库 strict 配置进行本模块 noEmit semantic 检查。19 个机械探针覆盖：无 runtime imports、原生输入原样＋owned message、仍运行 child 即时消费、同步 commit / 固定 frontier / cross-instance、失败/超时/overflow、caller reason、read 故障缓存失效、session/owner/nested ledger 隔离、viewer-only 去重、低 watermark 物理 facts 变化、display/feature OFF、null/unknown、并发防回退。

核心探针本身不证明 Host 接入。[baseline 公共接口测试](<../tests/snapshot-baseline.test.mjs>)使用实际 mounted Host、RuntimeFacade、Cordis waterfall/ToolRuntime 和原生公开 Session.create/append/deriveMessages/message projection，覆盖准备后外层拒绝/改写/取消、真实 append 去重、compaction 与 projection 失去 baseline、Agent/Session 替换、不可用 visibility、degraded 诊断与 child assignment 隔离。本批新增准入与 Native/PTC 回归以[交付门禁](<IMPLEMENTATION_PLAN.md#snapshot-delivery-gates>)为准。所有业务身份和正文均用合成数据。

这些是 source-only 公共接口验收，不调用原生私有 loop 方法、不反射 internals、不发 provider/model 请求、不修改安装版 SDK。没有完整 AgentLoop 调度或真实模型试验；没有 live GUI/Profile 启用或部署，也没有以模型回答证明实际消费。源码构建、打包和全套集成验证由主审独立完成。
