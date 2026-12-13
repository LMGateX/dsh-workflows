# DSH Matt Pocock Skills — Accepted Design

## 0.24.0-alpha.22：输入区待裁决独立显示（2026-12-13）

已认可：以[轻量裁决提醒契约](CLIENT_INTEGRATION.md#independent-decision-count)为准。只解耦输入区计数，不变更业务记录、权限、Team 职责、Skills、渠道或 provider 优先级。不得读取、重放或操作生产会话来验证。隔离开发测试，通过后非强制推送、GitHub 预发布并向本机 Web Profile 安装同一下载回验归档；不替换稳定版、不发布 npm、不自动重启或迁移数据。

## 0.24.0-alpha.21：DSH 0.3.0-rc.1 兼容发版（2026-12-13）

以 alpha.20 为基线，核对[官方标签](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1)，只支持精确宿主 `0.3.0-rc.1`。保留 Node 门槛、Skills 内容、渠道、provider 优先级、协作行为和持久格式。本次仅授权隔离适配和验证、非强制推送及 GitHub 预发布，不替换稳定版，不发布 npm，不安装或激活到本机 DSH/Profile，不重启或迁移数据。

## 0.24.0-alpha.20：工作区协作工具选择（2026-12-13）

在 alpha.19 的 Team v2 和原生 V4 冷续接修复上增加「仅待你裁决」和完整协作的十项工具选择，遵循[工作区策略契约](<WORKSPACE_SILENT_MODE.md>)。保留 Skills 分发、已有功能和数据、原生 Team 角色限制及逐票语义。撤下历史提示仍只能在真实步骤开始后执行。用户授权通过完整验证后非强制推送、GitHub 预发布，并用回验过的同一归档更新本机 Web Profile；不启用工作区协作、不迁移数据、不重启服务、不发布 npm。

> 公开资料边界：带日期的原始研究、工具/测试日志和本机快照仅在本地保留，不随公开仓库分发，也不充当可公开复核的原始证明。当前状态及历史证据范围见 [公开验证说明](<VERIFICATION.md>)。SDK 包相对路径仅定位当时核验的安装产物，不保留本机路径或旧行号。

- **Status:** Accepted; core adapter and historical Phase 4 verified; historical Phase 5 remains failed. The owner now authorizes the 0.4.2 push, GitHub Release and local plugin installation after release gates; npm publication, automatic feature enablement and interruption of the current service are not included.
- **Accepted on:** 2026-09-08
- **Owner:** LMGateX
- **Local checkout:** `<working copy of this repository>`
- **Public plugin repository:** `https://github.com/LMGateX/dsh-mattpocock-skills`
- **Private source distribution:** `https://github.com/LMGateX/mattpocock-skills-distribution`
- **2026-11-03 decision, implemented in the 0.7.0 source line; Phase C completed in 0.7.1; delegate default-disabled in 0.8.0:** native dispatch first for unbound lanes; `mattpocock_execute` removed from the model surface; `mattpocock_delegate` is retained only as an explicitly enabled binding-first creation tool. Phase C (native observation correlation/ledger) records durable `native-observed` execution facts and read-time observed/inferred child↔worktree associations without a new model tool, Remote method, storage domain or strong-binding writer. The 0.7.0 artifact was built, verified and released as [v0.7.0](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.7.0) with tag `v0.7.0` at docs verification commit `ea08bdd` and artifact source `d2dd86e`; the 0.7.1 artifact was built, verified and released as [v0.7.1](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.7.1) with tag `v0.7.1` at docs verification commit `770b0e7` and artifact source `b8fe19e`; the 0.8.0 artifact was built, verified and released as [v0.8.0](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.8.0) with tag `v0.8.0` at docs verification commit `3fa1d04` and artifact source `dfe0322`; none is installed locally (see the first section below and [VERIFICATION.md](<VERIFICATION.md>)).

This document is the authoritative implementation contract. A later implementation choice may refine mechanics, but it must not contradict a locked decision below. Changing a locked decision requires explicit owner approval and an update to this document in the same commit.

<a id="team-cold-replay"></a>

## Team 冷续接修复（2026-12-12，alpha.19）

所有者授权补研、修复、推送、GitHub 预发布并为本机 Web Profile 安装同一回验制品，沿用 alpha.18 的宿主、渠道和排除项。只在原生步骤已打开后追加历史替换；不改旧日志或宿主。成员保留当前获准的专用工具声明，不恢复全局仪器。直属负责人从 `status` 取得当前关联的模式凭据 `modeToken`，`report` 必须原样带回；Team 关开后旧请求失效，包括重复请求。不改变链接身份、持久格式、任务归属或业务判断。

<a id="team-v2"></a>

## Team v2：整票自治与分层调度（2026-12-12，P0/P1 已实现，已授权预发布）

[实施单](<TEAM_MODE_V2_PLAN.md>)以 `0.24.0-alpha.16` 为实施基线。以下决定替代首版的「成员完全静默、候选交接即转给 Lead」及与此冲突的切片调度指引。`alpha.16` 的实际行为仍见[首版制品指南](https://github.com/LMGateX/dsh-mattpocock-skills/blob/v0.24.0-alpha.16/CONTROLS.md#team-project-rules)。

- **一票一位交付负责人。** Team 仍使用原生子代理树和共享任务板。Lead 管计划、硬依赖、T、跨票冲突、真正的用户裁决和目标分支验收。整票共享任务表达原票的交付目标；就绪时优先并行委派、自领开工。占 T、挂在 Lead 名下、成员在册或共享任务进行中都不是开工证据。
- **整票派单必须能独立执行。** 共享任务正文和实际首条委派都以整票候选为交付物。Lead 在授权内给出能实施和验证的范围，区分负责人本人和可并行的助手数。负责人掌握票内派工权：一有可独立执行的实现、测试或评审且准入允许，就向自己的下级派发。确实受限才说明依据、缩小受限动作并继续其余工作。只读预检或一次修复可以是子任务，不能用「整票负责人」的称呼代替实际委派。
- **负责人管整票，助手向直属委派者交付。** 负责人在既有权限、写区和资源预算内自行拆派、整合、评审、修复与复验，能独立推进就继续。伙伴直接交换输入，只有超出本票职责的事项才升级。明确用消息通知下一棒；结束一轮、写看板或收到入箱回执均不保证后续执行。整票候选交回时原负责人留任补验，只有实际换人才改派。Lead 合入并验收后显式完成共享任务，再按项目约定释放 T。
- **角色指导与仪器权限分离。** 按[投递约束](<CONSUMPTION.md#team-v2-delivery>)向核实的 Team 成员提供职责提示，不恢复全局工具或快照。原生任务归属、插件票的定位和数据授权分别核验。M 继续表示负责中成员（可能包含助手），S 保持真实运行口径，均不充当交付进度、空位或机器资源许可。业务结论来自原票、项目约定和有来源的报告，不从执行信号推断。

保留原生 Team 开关、非 Team 行为、协作关闭静默及既有权限。P0/P1 已发布 alpha.17。所有者授权将整票派单修订和[脱敏复盘](<TEAM_MODE_V2_PLAN.md#team-v2-dispatch-review>)非强制推送至 `main`、发布 `v0.24.0-alpha.18` GitHub 预发布，并为现有本机 DSH Web Profile 安装通过回验的同一下载制品。沿用精确宿主 `0.3.0-alpha.1`、Node 范围、锁和 vendor。P2 不实施；不更改稳定 latest 或设置，不动消费项目、宿主、上游技能、渠道或 provider 优先级，不重启、不迁移生产数据、不发布到 npm。

<a id="team-v1"></a>

## Team 首版：整票委派、成员占位与集中裁决（2026-12-12，已认可，源码已实现）

采用[首版范围与交接规则](<TEAM_MODE_PLAN.md#scope>)。插件协作生效时跟随 DSH 原生 Team 选择，不增加第二个开关。Lead 保留 T，在主摘要以[成员占位 M](<../GLOSSARY.md>)替换 S 入口；S 仍是实际运行证据，原口径和历史不改。M 按进行中共享任务的非 Lead 负责人去重，不另建成员账、配额或成员 Goal。Team 关闭沿用原行为，插件关闭继续静默。

首版只让 Lead 管理插件协作窗口和用户裁决。成员用原生消息提出问题、交回候选和验证证据，不收插件的 T/S/M 或全局调度输入；Lead 记录、回传、组织集成验收。交回候选不等于整票完成。项目约定指导模型行动，插件不自动派工、判定交付、合并或释放 T。只在 Team 生效时取代原有冲突的切片派发与成员工具指引。

按[精简实施计划](<IMPLEMENTATION_PLAN.md#team-v1-plan>)以 alpha.15 兼容基线在独立工作树实施。所有者随后授权将[可复制的项目指令](<../CONTROLS.md#team-project-rules>)纳入随包文档，非强制推送并发布 `v0.24.0-alpha.16` GitHub 预发布，回验后为现有本机 Web Profile 安装同一归档。不替换稳定 latest、不发布到 npm、不自动重启、不切换用户设置、不迁移生产数据、不改宿主或上游技能。

## 0.24.0-alpha.15：DSH 0.3.0-alpha.1 兼容发版

从[官方发布标签](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-alpha.1)核对源码；在独立工作树适配本插件实际使用的公开接口，仅声明精确宿主 `0.3.0-alpha.1`，Node 门槛不变。保留授权、业务数据、持久格式、vendor、双渠道及 provider 优先级，不扩大远程执行或 worktree 强绑定范围。通过[隔离门禁](IMPLEMENTATION_PLAN.md#dsh-030-alpha1-gates)后非强制推送及发布 GitHub 预发布，不替换稳定版、不安装或激活本机 DSH/Profile、不重启、不迁移生产数据、不 npm publish。

## 0.24.0-alpha.14：轻量任务标记与逐票收口（2026-12-11）

所有者已认可[轻量标记及 root 调度合同](<TICKET_CLOSEOUT.md>)：agent 只在关键转换标记既有引用，不重写票；结算后逐票检查，优先验收交付在办票，局部停点不能当成整票暂停。模型提示不取代项目约定，也不设通用业务审批。获准隔离实施、测试、独立复核、非强制推送、GitHub 预发布、同一下载回验归档原位安装到现有本机 DSH Web Profile。首次真实标记的 V6 CAS 是按操作新增表示，非后台迁移或历史重写；保持旧数据可读，不改宿主、vendor、provider、channel，不自动重启、不迁移生产票、不 npm publish。

## 0.24.0-alpha.13：输入摘要续读与插件读取性能（2026-12-11）

所有者已认可[续读与读取性能合同](SUMMARY_READING_PERFORMANCE.md)及[交付门禁](IMPLEMENTATION_PLAN.md#summary-reading-performance-gates)。本节替代旧的「任何失读恢复均清空阅读选择」行为：同一席位的可恢复短暂失读后，重新证明同一授权可按新正文恢复阅读位置；当前许可未知、真实撤权、不同阅读身份时不展示旧正文或动作。保持原授权期限、持久格式和模型语义。授权隔离实施、复核、非强制推送、`v0.24.0-alpha.13` GitHub 预发布及回验原包本机原位安装；不重启、改宿主、迁移业务数据或 npm publish。旧 alpha.12 记录中的未授权安装是该批历史边界，不改写。

追加「待你裁决」推荐标记稳定性：明确推荐一项时，普通待裁决写入和已授权预采用均使用不歧义的原 `options[].key`，理由另记；没有可明确推荐项时不编造。界面只标记唯一明确匹配，旧自由文本/冲突原样保留并说明为何未标记；不猜、不重写旧记录、不改变推荐支持预授权和采用的来源、CAS 或真实裁决语义。公开验证只记录脱敏字段模式和合成对照。

## 0.24.0-alpha.12：DSH 0.2.3-alpha.4 兼容发版（2026-12-06）

按所有者要求，从[官方固定发布标签](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.4)核对源码，在隔离工作树迁移本包使用的公开 Host／Client 接口，并仅声明精确的 DSH `0.2.3-alpha.4`；Node 门槛不变。迁移 Session 运行时归属时保留原生实例边界，不用模拟对象获得持久化或授权资格。保持业务数据、持久格式、vendor、channel 与 provider 优先级不变。通过[发版门禁](IMPLEMENTATION_PLAN.md#dsh-alpha4-gates)后非强制推送并发布 GitHub 预发布；不安装到本机现有 DSH/Profile、不变更生产数据、不重启服务、不 npm publish。

## 模型工具诊断与窄读（2026-12-03，alpha.11）

[工具契约和门禁](<MODEL_TOOL_DIAGNOSTICS.md>)固定插件负责的修复：可执行注入、可操作且不泄露的输入诊断，以及在现行授权顺序内验证后按来源选择读取。保持模型工具、输出界限、源事实、关闭状态与授权/持久语义；不修补 DSH 或以宿主错误计数代替插件错误。所有者授权隔离实施、推送、发版及同一归档本机安装，不包含自动重启、生产迁移或 npm 发布。

## 输入框上方摘要：热态续期与阅读身份换代（2026-12-03，alpha.10）

[摘要读取契约](<SUMMARY_READS.md#input-summary-warm-recovery>)记录 alpha.9 已显示的摘要消失、输入框仍在的两条隔离复现路径，以及与 alpha.8 的续期对照。优化原则是只补缺失的读取：旧确认到期而 `unchanged` 无法重建轻量摘要时补一次无版本轻量读；同一 Session 已核验新读者但完整结果仍属旧读者时补一次匹配的完整读。优先安排当前输入席位，不放宽到期、撤权、物理并发或 Host 授权顺序，不回放旧正文和动作。

所有者已授权在隔离工树由子代理完成本批已发现的恢复与调度缺陷、测试和独立复审，执行[验收与发版门禁](<IMPLEMENTATION_PLAN.md#input-summary-warm-recovery-gates>)；非强制推送 `main`、发布 `v0.24.0-alpha.10` GitHub 预发布并下载回验后将同一归档安装到现有本机 Web Profile。稳定 latest 不变。不修改 DSH SDK、业务数据、持久格式、Remote wire、模型投递、vendor、channel 或 provider；不重启、不 npm publish、不上线采集，不以安装回执替代登录态页面验收。

<a id="model-delivery-reliability-alpha9"></a>

## 模型按行动投递与跨模块可靠性（alpha.9，2026-12-03）

所有者已确认本批闭合[模型投递审查](MODEL_DELIVERY_AUDIT.md)和[跨模块可靠性审查](PLUGIN_RELIABILITY_AUDIT.md)内的全部已发现问题。固定 [实施与发版门禁](IMPLEMENTATION_PLAN.md#model-delivery-reliability-gates)：分任务隔离、逐项 RED/GREEN、集成独立复审、通过源码与同一归档门禁后非强制推送 `main` 与新 annotated tag，发布 `v0.24.0-alpha.9` GitHub 预发布并把回验后的同一归档安装到现有本机 Web Profile。稳定 latest 不变；不重启、不迁移或改写用户历史、不修改宿主 SDK/vendor/provider/channel、不 npm publish。

**以行动语义发布自动模型正文。** 此处取代 alpha.8 首次 timeout 即发及同文两次恢复确认：任何纯 `consumption-timeout` 不进入模型消息（冷、热、连续、换对象、压缩均同），只保留健康诊断和受权有界重试；同一文本恢复不重发，真实新增义务首个获证的准入即送达，独立可信的原生/业务通知渠道照旧，不把运输 ACK、无关配置修订或没有行动意义的变化当新事实。事件只使本自动快照失效，不能唤醒模型。沉默不证明旧事实仍当前。源证明、外部观察、撤权、取消、FIFO 与固定持久提交集合保持独立；不为省消息而放行未知。冷 baseline 只有已有新鲜权限、可验证作用域与真正有效原生表面证据时才去重；不通过旧正文推权限，不改写历史。

**相邻正确性同一批关闭。** 文档中的 R1–R5、L1–L5、U1–U4 各有正常合法操作的反例及对照；不能以更安静的模型替代修复。U5 是定量负载基线而非独立缺陷，复跑并记录；不以此跳过现有核权。显式 read/write／Remote 继续严格核验，兼容既有存储与 wire，不把已发 CAS 或已接收原生效果伪称未发生。

## 模型消费：按来源变化刷新与超时振荡合并（2026-12-03）

所有者要求在同一次交付中收齐：无变化过期导致的重建、纯运行状态未穿透外层缓存、热步骤的重复核权、无事实变化的 timeout／恢复振荡、及阶段与实际追加无法分辨。冻结 [消费规格](<CONSUMPTION.md#event-driven-model-consumption>) 和 [完整门禁](<IMPLEMENTATION_PLAN.md#event-driven-consumption-gates>)，先隔离开发及验证，再非强制推送主线、新 GitHub 预发布、下载回验并把同一包原位安装现有 Web Profile。范围为插件模型自动消费；不变更浏览器读、显式工具、Remote wire、持久格式、供应方缓存、vendor、channel 或 provider。不延长消费预算、不跳过撤权或持久排序、不推送空闲模型步骤、不重启服务或迁移／清理业务数据。

## 输入区摘要首屏与策略短暂失读（2026-12-03）

沿用[摘要读取契约](<SUMMARY_READS.md#input-summary-first-paint-and-policy-verification>)：核实当前会话已获显示许可后，完整读取等待期间展示无正文、计数或操作的加载状态。宿主轻量摘要一次暂缺当前策略证明，允许在同一调用预算内按原 FIFO 重新授权重读一次；明确关闭、撤权或工作区不匹配不重试，核验仍缺失不显示，不以旧策略托底。初次屏幕空白和误隐藏的机械复现不证明现场十秒的组成。

所有者明确授权非强制推送、发布 `v0.24.0-alpha.7` GitHub 预发布及下载回验后安装到现有本机 Web Profile，执行[发版门禁](<IMPLEMENTATION_PLAN.md#input-summary-release-gates>)。不重启、不改宿主 SDK、业务数据、Remote wire、模型消费期限或 vendor／channel／provider，不进行 npm publish。

## 消费等待边界：只读不是提交，准备不是写入（2026-12-03）

在既有 [alpha.5 契约](<ALPHA5_AUDIT_FIXES.md>)上继续完成两处隔离修正：工作树登记 `read` 不登记持久提交或产生虚假提交失败；历史补录中已打开的纯读准备可在取消时释放等待，并在发出 CAS 前重验当前协作许可、检查取消。正常读取仍服从原全局 policy/grant 顺序；身份、工作区、被允许的 coordinator scope 在读取和发布时重验。初次登记、打开持久源的未知副作用、已发出的 CAS 及其不确定结果不得当作纯读取或绕开。按原刷新门槛补捕获，已落盘历史不改写。

本次先在隔离环境实现并按[门禁](<IMPLEMENTATION_PLAN.md#consumption-read-boundary-gates>)验收。其后所有者明确授权推送、发布 `v0.24.0-alpha.6` GitHub 预发布并把下载回验的同一包安装现有本机 Web Profile。无重启、业务迁移、历史重写或 npm publish。不扩大到监督冷打开、共享 SDK 或重构持久格式；无生产诊断导出器、无 source/provider/vendor 变化，沿用 1 秒预算与既有脱敏阶段统计。

## 0.24.0-alpha.5：扩大审计全批修复（2026-12-02，所有者认可）

[本批契约](<ALPHA5_AUDIT_FIXES.md>)固定原生观察代次／终局、衍生历史、校验规模、Web／Remote 队列、监督与安全诊断、模型输出、自动快照基线与脱敏阶段统计。所有者要求本批完整通过后推送、发 GitHub 预发布并以下载回验的同一制品安装现有本机 Profile。上一版已确认的角色投递、工作区静默、持久提交、授权与以前历史仍成立；不修改生产历史／数据、共享 DSH SDK、vendor、通道或 provider 优先级。无生产重启／替代服务或 npm publish。

## 协作快照：按准入步骤聚合，按职责投递（2026-12-02，所有者认可）

[消费契约](<CONSUMPTION.md#snapshot-delivery>)取代本文件及旧契约中由 `tools/post-execute` 发布自动快照、故障时附上全份旧快照的设计。旧实现让所有代理共享一个在异步准备期间可被覆盖的 `currentStepKey`，使待发布正文被误记在别的步骤，原去重失效。历史原生日志中观察到主代理同一步有 11 份、子代理同一步有 3 份逐条正文完全相同的快照；PTC 转发同批工具结果放大重复，超时附送完整旧正文又叠加开销。这是脱敏样本，不是生产频率、provider 命中率或耗时结论。

只改本插件 Host 的自动消费路径：`tools/post-execute` 保留事实观察及持久提交登记，不再发布快照；仅在已准入 `agent/pre-step` 聚合发布。每个真实 Agent 与 Session 对象的每个 admitted `turn:step` 至多追加一份；等价正文已在该接收者的实际有效输入中就不再追加。保留当前授权／撤权核验、真实 baseline 与压缩后检查、固定 durability frontier、原生消息与其他插件的上下文。超时等失败只给有界短诊断，不重发旧正文；恢复后投递一份当前状态。

全局 T/S、结局、义务和裁决的自动摘要只给 owner root。普通子代理仅在明确关联具体任务且已有授权时自动收到短任务与直接相关裁决摘要；工作目录沿用原生上下文，不复制工作树登记，也不扩张该登记权限。未关联不自动推送；短工具指针与显式受权读取可保留。嵌套代理仅在确实承担派发职责、且未来有单独的显式产品授权时才可另议协调视图。子代理身份、能调用原生派发工具、曾派发或有下级均不是该授权。本批不增加协调授权 schema／开关，不改变现有工具权限或读写接口。

所有者授权先固定文档，再隔离开发／测试；通过[本批门禁](<IMPLEMENTATION_PLAN.md#snapshot-delivery-gates>)后推送、GitHub Release 并用同一下载验证制品安装现有本机 Profile。发布、磁盘安装与运行态生效分别核验。不得重写原生历史、迁移或清理生产数据、修改共享 DSH／SDK、自动启用协作或重启／替换现有服务；不改 vendor、channel、provider 优先级。本节记录批准范围，不是交付记录。

## 0.24.0-alpha.3：DSH 0.2.3-alpha.3 适配（2026-11-28）

按所有者请求拉取[精确上游标签](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.3)，在干净的独立工作树适配后推送、发布。限定为宿主公开注册机制及客户端 SDK 接线更新；保留[工作区三态与新步骤静默](<WORKSPACE_SILENT_MODE.md>)，包括旧调用即时效果复核。现有授权、记录、vendor、channel 与 provider 优先级不变。精确宿主版本、验证门槛及不受影响的升级项见[兼容性说明](<HOST_COMPATIBILITY.md>)。

按所有者后续要求，本轮不为本机安装、不处理其他 bundle、不修改正在运行的旧宿主／Profile、不迁移生产数据、不重启现有 Web、不使用版本豁免、不 npm publish。

## 工作区三态与模型静默（2026-11-27，所有者认可）

[工作区三态契约](<WORKSPACE_SILENT_MODE.md>)固定 Skills 为协作前提。所有者选择按现有宿主边界收口：保存关闭后，新准入的 DSH 步骤不携带本包协作工具、状态、通知、归属本包的回放或 OFF 说明；插件在实际效果边界重查最新策略，旧调用也不能绕过。已组装或已准入的步骤（含同一步内重试）按宿主原流程完成，不撤回、不取消。

原生冷／暖 Web Skills 菜单不保证即时同步；无法核验归属时不猜测，真正的技能发现和加载仍由宿主策略授权。已组装请求在适配器前等待的复现及菜单限制是兼容性诊断，不是本批发版门槛。保留既有权限、用户设置、历史和数据；本批授权隔离开发／测试、GitHub 发布并安装同一验证制品，不授权共享 SDK 修改、生产数据迁移或现有服务重启。

## 0.24.0-alpha.1：DSH 0.2.3-alpha.2 适配（2026-11-26，发布前契约）

按所有者请求，拉取上游固定标签 [dsh-v0.2.3-alpha.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.2)，在独立检出和临时运行时检查、适配、验证并 push／GitHub Release。此为仅针对已验证新宿主的预发行，不替代旧宿主的 v0.23.0；声明精确 DSH 0.2.3-alpha.2 与上游 Node 门槛。适配只改公开 SDK、宿主生命周期／工作树观测接线、客户端接线和交付验证；无法证实的工作目录绑定必须明确不支持，不模拟原生权限或用 header 推断实际目录。既有授权、数据、通道、vendor 和 provider precedence 不变。不为本机 DSH／Profile 安装或启用、不重启、不改共享 SDK、不 npm publish。实际验证与发布另记。

## 0.23.0 模型上下文精简（2026-11-14，已认可；文档先行、隔离开发／测试、push／Release，不安装本机）

所有者认可精简检查的第一、第二批；唯一细化契约为 [CONTEXT_COMPACTION_CONTRACT](<CONTEXT_COMPACTION_CONTRACT.md>)。固定“工具调用契约／当前行动摘要／显式受权审计”分层，按能力裁剪重复说明、公共command单次定义、OFF短协议、notices不重复facts、已知空紧凑表示和非行动明细下沉；保留类型、关键义务与精确受权恢复，完整尾部变化仍参与检测。不改工具envelope v2、业务存储／V5、权限／CAS／generation／幂等／durability frontier、baseline／stale恢复，不delta-only或永久只注入一次。先文档，再新隔离工树/subagents竖切RED→GREEN、串行集成与独立双轴，完整source／唯一包／RC3 strict及原生headless后非force push、新tag和五资产Release／下载回验。**暂不为本机DSH安装或激活，不改现有Profile／共享SDK／vendor／channel/provider precedence，不重启当前服务，不启用管理或迁移清理生产数据，不npm publish或覆盖旧资产。**

## 0.22.0 模型工具 Interface（2026-11-14，已认可；文档先行、隔离开发／测试、push／Release，不安装本机）

所有者认可全工具问题与设计合理性审查；唯一细化契约为 [MODEL_INTERFACE_CONTRACT](<MODEL_INTERFACE_CONTRACT.md>)。先固定R结构化决策结果／按需V5兼容、O精确小结构／独立previews／target与next／audit诚实覆盖、G准确工具契约及合法当前续读，再在独立工树/subagents沿公开seams竖切RED→GREEN、串行集成与独立双轴复核。保持旧文本、原身份／权限／CAS／幂等／generation／当前消费前沿，不全面对象化或放宽校验；写V5后旧版回滚需兼容数据。源码／唯一精确包／RC3 strict与完整门禁通过后非force push、新0.22.0 tag与五资产Release及下载回验。**不为本机DSH／Profile安装或激活，不改共享SDK／vendor／channel/provider precedence，不重启当前服务、不启用管理或迁移／清理生产数据，不npm publish或覆盖旧资产。**当前仅固定授权与契约，不冒称完成。

## 0.21.2 DSH RC3适配（2026-11-14，所有者认可；先文档、隔离开发／测试、push／Release，不安装本机）

所有者认可[RC3检查](<DSH_022_RC3_COMPATIBILITY.md>)并明确要求固定文档，在隔离环境/subagents完成开发和适配，发版、push，暂不为本机DSH安装。唯一细化与测试seams以[本批契约](<DSH_022_RC3_ADAPTATION.md>)为准。基于最新公开0.21.1后main，目标0.21.2；修named目录解析、冷creator链S完备性与可选delegate activation参数，不把版本门禁通过当运行兼容。

保留DSH>=0.2.2-rc.1／Node>=24.9.0声明，本批完整runtime门禁仅精确RC3，旧参数格式以fixture回归；公开runtime-tree事实只供计数，不扩业务ACL或cwd。保持单次创建、权限／取消／幂等／nativeStops／当前消费前沿、未知下界和UI原生label。先单独文档提交、独立单writer树RED→GREEN与串行集成，再独立双轴、strict／源码／唯一精确包／原生／正式headless，通过后非force push／新tag和五资产Release、下载strict。**不安装或激活本机DSH／插件，不改现有Profile／共享SDK／业务数据，不重启或替换当前GUI，不npm publish或覆盖旧tag资产。**当前只是授权与契约，不冒称已完成。

## 0.21.1 交付记录（2026-11-13，源码／Release／本机磁盘完成；激活未核）

[0.21.1 Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.21.1)及[验证摘要](<VERIFICATION.md>)记录已完成C/G/N隔离实现、真实RED→GREEN、最终独立双轴、仅RC1源码／同一归档各1313/1313、原生／严格类型／官方headless与5资产下载回验，并用同一下载包经官方CLI完成本机Web Profile磁盘0.21.0→0.21.1、171/171逐字节相等。冻结source为0cc34713a2f08be5782a5504904f20f12ef19c7c，新annotated tag不移动、制品不重pack；本段是后续纯文档追加，不冒充归档source。

当前Host／认证浏览器加载尚未证实，未强制激活或重启；非目标配置／bundle选择、原dirty检出、选定SDK及原监听器保护通过，业务裁决未自动采用／清理。完整套件明确使用同版public-slots补包，默认SDK缺standalone前提的6skip仍单列；不冒称生产GUI或模型服从验收。5个本批新工树保留审计。下面授权／先文档记录作为历史不抹除。

## 0.21.1 追加：S名称与原生子代理tab一致（2026-11-13，所有者明确选择纳入）

所有者补充标题差异问题，核对后经原生提问选择“纳入0.21.1”。[修复契约N节](<RECOMMENDATION_ADOPTION_RECOVERY.md#n原生子代理显示名更正2026-11-13追加明确认可>)覆盖旧“持久会话title优先”：S主名称只读原生catalog的projectionValues.subagent.label，缺失回退短ID；会话title/displayTitle仅在技术详情核对，不用prompt摘要顶替原生名。原生description→label机制已存在，不新增Root填报/工具字段/生成器/账本/SDK补丁。先文档，再隔离子代理以真实Controller/SlotCore和原生tab标题对照RED→GREEN，统一双轴、源码/同包/原生门禁后随本补丁发布安装；原权限/订阅/父链/零额外retain、当前服务和业务数据保持。

## 推荐采纳与待决上下文恢复（2026-11-13，已认可；隔离实施／测试、发布并安装本机）

所有者认可只读检查后的三项建议，并明确要求先固定文档，在隔离环境/subagents完成开发测试，随后push、发版并为本机DSH安装。目标补丁版0.21.1；唯一细化契约为[推荐采纳与恢复](<RECOMMENDATION_ADOPTION_RECOVERY.md>)。先文档提交，再沿现有公开消费/Runtime/mounted工具seams做RED→GREEN和独立双轴复核，通过仅RC1源码/唯一精确制品门禁后非force发布与同包官方安装。保护原dirty检出。

合法候选应显式采用而非重复等待同一选择的人工确认；路径选择与后续操作权限/外部输入分开，candidate不等于adopted。消费在既有预算内优先pending-user/当前候选，保留紧凑精确支持与当前受权读取入口，不让旧awaiting记录挤掉新待决。后端资格/当前授权/CAS/期限/真实来源、旧义务与历史保持；不自动采纳/清账，不改共享SDK/vendor/channel/provider precedence，不启用管理/预授权或迁移数据，不npm publish/覆盖旧tag资产，不自动重启或替换当前GUI。磁盘安装与Host/浏览器激活分开核验。

## 运行中读取性能三项优化（2026-11-10，已认可；先文档、隔离实施／测试、发布并安装本机）

所有者认可性能审计推荐的第一批三项，并明确授权先固定文档，再在 subagents／独立工作树完成开发测试，push、新 Release 与同一回验制品本机安装。最新细化契约为 [运行中读取性能](<PERFORMANCE_ACTIVE_READS.md>)：目标 0.21.0，只实施 owner 相关投影 freshness、真实 live Session 首个 owned descriptor 的紧凑事实复用、读取协作取消贯通；不包含后续 full/summary 合并、cold 缓存扩容或跨 item 授权复用。

本批精化既有 PERFORMANCE_READ_PATHS 的身份事实有效期与内部可选 signal Interface，仍保留每次当前权限／来源健康、相关 live 变化即时可见、历史／durability frontier／FIFO、unknown／stale 与完整 Remote。仅 DSH 0.2.2-rc.1（Node >=24.9.0）验源与唯一精确包；通过独立 Standards／Spec 与兼容门禁后非 force 发布安装。不得自动重启当前服务、修改业务数据或共享 SDK、启用管理／预授权或 npm publish；磁盘、Host、浏览器激活分别核验，不把优化计数当现场根因或生产 CPU 降幅。

本批交付更新：0.21.0 已完成独立复核与源码／同包门禁，非force发布、五资产下载逐字节回验并由官方CLI安装本机磁盘；当前Host／GUI激活另核。证据与限制见[公开验证说明](<VERIFICATION.md>)。本更新只追加交付事实，不扩大本节授权。

## 0.21.0 追加：客户端 Remote 卸载最小修复（2026-11-10，所有者明确选择纳入）

原生 RC1 公共 gateway 双 namespace 复现暴露：把可选 Recommendation namespace 挂在依赖 Controls namespace 的子作用域内，会在串行卸载时形成依赖循环。所有者在原生提问明确选择“纳入最小客户端修复（推荐）”。该项追加到本版，不是把三项性能范围泛化：只将可选 namespace 贡献移归既有 bootstrap owner，再把同一 source 传给既有 Controls 依赖 child；基础 reading、可选能力缺失／撤销回退、policy 授权、UI 内容／设置与请求预算保持。先提交本条和细化契约，再独立子代理／工树 RED→GREEN，真实 RC1 激活／卸载／重挂／loader failure、source／同包完整门禁及双轴复审后才发布安装。不改共享 SDK、不以跳过 teardown／process.exit 算原生生命周期通过，不自动重启。最小复现支持所有权循环，不证明此前 CPU99% 的现场根因。

## 本批兼容范围更正（2026-11-10，所有者明确要求）

本批仅在 **DSH v0.2.2-rc.1** 运行兼容验收，不再沿用 alpha.4 或双宿主发布门禁。插件安装兼容声明改为 `engines.dsh: >=0.2.2-rc.1`，Node 前提跟随该宿主的 `>=24.9.0`；用当前 rc.1 的真实兼容判定函数验证低版本号拒绝与最低版本／更高版本号接受，不为负例启动旧 SDK。安装声明覆盖的版本范围不是实测范围：只实测 rc.1，不承诺未来版本都已验证；DSH 内部组件自身的 peer 版本号不等同宿主版本。旧批次的双宿主结果仅作历史，不能继续决定本批成本或兼容范围。保留同版本缺能力／旧服务安全降级、旧数据与权限回归，不据版本下限移除这些围栏。

先提交本更正，再更新元数据／断言并冻结新源码与唯一制品。此前带低版本声明的未发布候选不发布／安装，原始证据保留但不充当最终制品验收；同一 rc.1 上重新核对源码、精确归档、类型／原生／浏览器／正式 headless、独立双轴和官方安装 seam。当前 rc.1 官方 CLI 对可预读的 registry/path manifest 先作兼容拒绝；tgz 可能先落盘再检查，不兼容时拒绝并恢复 manifest/lock、尝试重装旧树（重装失败可能遗留 node_modules）。Manager 启用与 app-boot 装载还各有拒绝门禁；本批不设置 exact-version exemptions。不得夸大为所有旧 SDK／包管理器／外部复制都绝不写入文件；不为此加 lifecycle scripts、改共享 SDK 或绕官方安装管理。

## 裁决摘要、推荐支持预授权与原生子代理导航（2026-11-09，已认可；先文档、隔离实施／测试、发布并安装本机）

所有者认可 [三项研究及推荐方案 B](<COLLABORATION_FOLLOWUP_RESEARCH.md>)，要求先固定文档，在隔离工作树/subagents 中完成开发测试，再 **push、发版、为本机安装**。本节是最新授权，取代下方旧批次的仅本地/不安装限制；承接已验收的恢复稳定性修复，不覆盖旧版本/tag/资产。细化契约为 [本批实施契约](<COLLABORATION_RECOMMENDATION_SUPPORT.md>)。先冻结表示/权限/兼容与真实测试 seam，再改代码；最终通过源、唯一精确制品、宿主兼容与独立 Standards/Spec 复核后，非 force 发布并将同一回验制品安装到 Web Profile。

摘要仅删“裁决 · ”前缀，明确 0 隐藏主待答提醒，unknown 不当 0，保留详情裁决 tab、受权阅读/焦点与次级核对可达。推荐支持采用 B：用户显式为当前 owner-instance 与受权后代开启有限期、仅新事项预授权；put-decision 返回明确选项支持，agent 在 SAME decisionId 显式采用，后端重验当前策略/修订/assignment 后持久真实来源；不伪造用户亲答、不擅清 awaiting/承诺，不新增业务风险审批机或操作权限。开关默认关闭，不因安装启用管理/预授权或迁移旧记录。

S 标题仍只读宿主 useSessions/catalog，不加模型标题字段/第二账本；在真实 Cordis 服务生命周期下修补 sessions 依赖，缺能力时保留基础阅读并撤销导航能力，点击重验真实地址/父链/当前身份。客户端/制品成功不等当前 GUI 已加载；安装、热激活与页面刷新分别核验，不改共享 SDK、不启动替代服务器，不擅自重启当前服务，不 npm publish。

## 0.20.0 预授权期限、持续模式与标题层次（2026-11-10，已认可）

所有者确认在 0.19.0 基础上调整两项：限时预选扩为 1/2/4/8/12/24 小时并默认 12 小时，另增不自动到期的“持续生效”模式；预授权生效时在裁决/T/S 状态行仅显示短标记“推荐支持 启用”。可导航子代理标题复用 S 的紫色，父链未知/不可导航标题仍为灰色。

持续模式仍要求真实 operator 显式开启，不自动续期、不因安装/刷新/重启启用，关闭仍由同一 switch 完成。表示上以 `expiresAt:null`/`durationMs:null` 表达持续，不引入哨兵时间；限时仍为 1..86400000ms。持续 epoch 写入既有 policy schemaVersion 1 与 V4 metadata，不新增 V5；旧 0.19.0 会把 null 到期判 invalid-state，因此持续策略或含该 epoch 的 V4 写入后，回滚不是只换包。细化契约与迁移边界以 [本批契约](<COLLABORATION_RECOMMENDATION_SUPPORT.md>) 和 [MIGRATION](<MIGRATION.md>) 为准。

## 协作摘要短暂恢复闪烁（2026-11-09，已认可；仅本地隔离开发／测试）

所有者认可两条客户端误恢复机制的诊断与候选方向，要求先固定文档，再在隔离环境与 subagents 中完成开发和测试；**暂时不要 push／发版，不要为本机 DSH 安装**。唯一细化契约为 [CLIENT_RECOVERY_STABILITY.md](<CLIENT_RECOVERY_STABILITY.md>)。允许本地提交、闭合生成物与精确包验证，不分配发布版本，不继承此前任何发布／安装权限，不改当前 Profile／共享 SDK／运行 GUI，不重启或写生产数据。

相同语义身份不因对象字段顺序变化而失效；同一观察器域与 Session 的参数重注入不因 callback／handle 引用变化而清空有效观测或增加读取。真实身份／授权／显示变化、最后卸载取消与未知时中性壳保持；不保留旧正文／计数，不延长超时掩盖问题。实际挂载、native slot／cache多seat与source／精确包、独立双轴回归通过后仅本地交付；不把隔离复现冒充用户现场唯一根因已证实。

本批现已完成隔离实现与验收，代码／包冻结 `80804ff3bfa45d0ccfa20083e6df5b321ba48591`；结果与证明边界见 [本地验收摘要](<CLIENT_RECOVERY_VALIDATION.md>)。独立复核发现的继承域／授权围栏 partial 已补齐，不改原权限协议；本地完成不扩展发布／安装权限。

## 0.18.0 协作信息区与可选铃声（2026-11-09，已认可；隔离实施／发布，不安装本机）

所有者认可稳定无旧正文的恢复外壳、裁决/T/S统一三切换、次级记录核对、T票号层次、S原生标题读取/侧栏/父子折叠、裁决文字选项插入模板与多个已试听CC0声音备选。唯一细化契约为 [COLLABORATION_UI_REFRESH.md](<COLLABORATION_UI_REFRESH.md>)，先固定文档再开发测试与独立复核，完成后非force push与新版本Release；**暂不为本机DSH安装**，不继承0.17.0本机安装许可，不改当前Profile/共享SDK/GUI/生产数据或自动重启。

S标题仅调用宿主读取API，不增加agent派发必填字段、模型工具/仪器负担或持久标题拓扑账本。unknown不继续显示旧正文/数字，明确撤权/关闭/身份变化仍清理；中性外壳是对旧input ready整区门控的限定改进，不放宽事实新鲜度。模板只插入不提交不登记批准；保留既有权限/CAS/义务与T/S口径。本批不修改vendor/channel/provider precedence，不新增业务schema或运行时第三方抓取。通过源/精确包与独立双轴门禁后发布，不覆盖旧tag/资产、不npm publish。

## 0.17.0 Skill 正文可获取与 user-only 行为提示（2026-11-09，已认可；文档先行）

所有者认可默认开放 agent 获取 Skill 正文、上游 user-only 作为行为提示而非程序禁读；要求先固定文档，再在隔离环境／subagents 开发测试，push、发版并安装。唯一细化契约为 [SKILL_CONTENT_ACCESS.md](<SKILL_CONTENT_ACCESS.md>)。本节取代旧 provider 逐值映射和裸正文返回的相关限制，不改 vendor 原文、原始 catalog、channel 或 provider precedence。

- 原始来源 invocation 保持不变；provider 仅把 source model=false/user=true 派生为有效 model=true/user=true，保留来源标记；其他组合不变。标准 skill 工具正常取正文，无旧严格开关、意图分类、特批 token、业务白名单或新审批。
- 目录标记与稳定适配前言让模型知道上游定位、源文件/正文首行和相对资源根；来源正文完整且只出现一次，判断是否采用及执行到何程度由任务/上下文/既有约定决定。PTC typed content 也必须得到说明，不依赖可选协作功能。
- 真正工具权限、分发关闭、scope、路径/完整性/abort 不放宽；不修改宿主全局 Skills、消息 provenance、共享SDK，不升级上游源集或引入 experimental Skill。
- 开发基于最新 0.16.1 后源码的隔离树，保护旧工作区 dirty；按已认可 provider/Registry/真实loader、typed/rendered、child-like scope、精确归档及双宿主 seams RED→GREEN，独立复审后冻结唯一制品。
- 本次明确授权非 force push、新 tag/Release 和同字节本机安装，取代旧轮次的“不安装”限制；不覆盖旧资产，不npm publish，不改管理策略/生产业务数据，不自动重启或替换当前GUI。安装与当前进程激活分开如实验证。

## 0.16.1 DSH 0.2.2-rc.1 兼容核对与发布授权（2026-11-07，已发布／未为本机安装）

交付已完成：唯一source/tag为 **0e7b311683541036ae0bc351536fa4a0721ac1c0**，[v0.16.1五资产](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.16.1)已发布并逐字节下载strict回验；双宿主source/显式accepted archive各1014项、真实RC1类型／原生Client／公开admitted-tool seams、双轴复审与双渠道headless门禁通过。运行时代码／生成物／vendor／兼容范围不变。此次与下方状态追加只在发布后的main，不移动tag或重pack；详见[验证摘要](<VERIFICATION.md>)及[机器摘要](<../dist/verification-0.16.1.json>)。本机未安装或激活0.16.1，Profile／共享SDK／服务及生产数据未改。

所有者要求在隔离环境与 subagents 中检查／适配 [DSH v0.2.2-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.2-rc.1)，验证后 push 并发版，**暂不为本机安装**。本轮基于最新公开 0.16.0 源码，仅处理新版宿主兼容；若公开 seam、严格类型和真实装载均不要求运行时修改，则以 0.16.1 兼容性补发，不作无依据重构。

- 核对实际 rc.1 公开类型、工具激活／提示词、Session／projection、Skills provider、子代理／工作树及 Client；保留最低宿主 `~0.2.1-alpha.2` 与能力判定，不凭版本号制造能力。必要适配必须先有回归证明；不改业务语义、wire／存储、vendor、渠道或 provider precedence。
- 允许临时前缀安装 SDK、隔离 Profile、完整 source／精确包回归、公开 API 检查、生成物比对、独立 Standards／Spec 复核、非 force push、新 annotated tag／五资产 Release 与下载 strict 回验；不覆盖旧 tag／资产，不 npm publish。
- 不安装或激活当前本机插件／DSH，不改当前 Profile、共享 SDK 或管理策略，不重启／替换当前 GUI，不迁移／清理生产数据。临时 Profile 验收不冒充当前 GUI 或模型实测；新结果追加记录，历史数字不改写。

## 0.16.0 实施与发布授权（2026-11-07，已发布并下载回验；未为本机安装）

交付状态：唯一 clean source/tag 为 **78610ef80c3eef377f19d64b17dcbe1123a98652**，[v0.16.0 五资产](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.16.0)已发布并逐字节下载回验；source/显式精确归档各1014项、双宿主、原生浏览器1340项与独立双轴复审门禁完成，详见[验证摘要](<VERIFICATION.md>)及[机器摘要](<../dist/verification-0.16.0.json>)。本机未安装或激活，生产记录未迁移；本节状态与验证摘要是发布后 main 的纯文档更新，不改变冻结制品源。V3 首次写入与旧二进制不能读 V3 的边界见[迁移说明](<../MIGRATION.md>)。

所有者最新明确“认可，在 subagents 和隔离环境中完成此前几轮所讨论内容的开发和测试；push 发版，暂时不要为本机安装”。此授权覆盖本批已认可方向的最小闭环实现、必要测试／生成物、独立复核、版本准备、非force push与新GitHub Release，取代紧随其后的研究阶段“仅文档／不提交”限制；历史发布及研究结果不改写。

- 主范围：任务引用＋会话协作状态的完整T1路径与T2旧对象兼容；不再要求模型维护第二份任务业务生命周期。具体action／字段、最小存储与旧格式策略、父链授权／旧宿主能力在实施前固定，record/window/assign/decision/消费/UI同批闭合，禁止只换提示或空壳票。
- 上下文／性能／时间：继承[预防性复核](<INSTRUMENT_CONTEXT_CACHE_RESEARCH.md>)，先在隔离既有seams测工作量；实现有依据的稳定协议／易变尾区与elapsed clock等最小改进，并补缺baseline、归零／删除、权限与持久frontier回归。没有实际provider usage就不宣称cache-hit收益，不擅加真实付费模型试验或生产监控。
- 其他工具按此前矩阵收窄：优先移除监督固定派发子任务建议；legacy resource默认面与history管理若改动，须有明确兼容入口与独立回归。继续原生派发／消息／问答和公共UI，delegate保持opt-in，不增加并行工具框架或自造调度／聊天／源抓取器。
- 不包含可选来源B的后台抓取／同步或跨tracker写入，不批量迁移／清理任何生产业务记录（包括此前88项），不自动关闭pending／await或改变included/excluded，不启用管理，不改vendor／provider优先级／渠道或共享SDK。
- 先提交授权／冻结契约，随后在独立integration及单writer child工作树开发；测试沿用已认可的领域公开Interface、真实Runtime／mounted工具与Remote、导出React、source／精确包和隔离双宿主seams，按竖切保留RED→GREEN。独立Standards／Spec复核关闭必改项后冻结唯一clean source／归档、创建新annotated tag和五资产Release，下载strict回验，不覆盖旧tags/assets、不npm publish。
- **不为本机安装或激活**，不改当前Web Profile、共享SDK或服务，不启动替代GUI或重启当前服务。隔离临时Profile验收不是本机安装；当前GUI未更新必须如实报告。

## 任务权威与仪器职责收窄（2026-11-07，方向已认可；本轮补研与固定文档）

所有者认可票／工作流及其他工具的职责研究，要求“补充研究完善方案，固定到文档”。已认可方向为 **A：任务业务事实只在项目约定的权威来源维护，插件以任务引用＋会话协作状态为默认定位**；B：来源化只读投影按需另行选择；C：插件成为唯一通用 tracker 不作为当前路线。证据与全工具矩阵见[职责研究](<TASK_AUTHORITY_RESEARCH.md>)；唯一细化入口为[实施前契约](<TASK_REFERENCE_CONTRACT.md>)，其中身份、T 口径、授权／时效、旧对象兼容及验收是推荐，不冒称已实施或逐项获执行授权。

- 不再以仪器新票／状态字典重复维护真实任务正文、验收、依赖、领取和完成状态；workflow 可作协作分组。保留必要 T 占位、assignment、真实执行／工作树观测、个人偏好和历史，不把减账理解成无状态或删除安全保护。
- 本地 current 只证明仪器当前版本，不证明 tracker current。源身份、稳定本地引用与 URL／路径分开；读取展示来源／时间／覆盖与未知，不以 TTL／hash 或手工状态替代来源与授权。没有可信来源读取 seam 时保持引用，不新增 runtime fetching／后台同步。
- T 解耦须覆盖实际 record/window/assign/decision 引用、ACL、存储兼容、消费和 UI；不能只删预登记提示、塞 URL 到 ticketIds 或创建空壳票。父授权收窄对后代有效范围列为实施前补验项，不将静态推导当已证实漏洞。
- 新 decision 仍以真实用户未决问题为核心；旧票、await 与唯一承载任务／承诺的记录保留受权读取和必要显式收尾。任务承接不等完成，不批量清零、隐藏或迁移，不丢原答复／来源与有效上下文。
- 可选监督的固定调度建议、legacy resource 默认暴露、history 读与破坏性管理分面列为后续独立候选；不捆绑成全面工具退役。继续原生派发、原生交互，delegate 维持 opt-in。

**授权仅为补充研究和文档修改：不改实现、测试、生成物、vendor、Profile、SDK，不建工作树或写生产业务记录，不 commit/push/发版/安装/启用管理/重启。** 下方 0.15.0 实施／发布授权仅描述已完成的上一批交付，不授权本轮续做；实现、目标数据迁移、提交／发布及本机安装仍需各自明确指令。本节作为最新方向覆盖旧文档鼓励重复票业务记账的假设，不追溯判定旧报告非法，不改写既有发布事实。

## 上下文、性能与程序时间预防性检查（2026-11-07，仅检查／文档）

所有者在终止上一轮检查后要求先停残留 subagents、重新检查，强调问题不一定存在。本轮重新核对工具注册／投递、时间来源及性能路径，完成源码直载的136项针对性回归和时间／schema探针；证据、结果限制及最小候选统一见[上下文复核](<INSTRUMENT_CONTEXT_CACHE_RESEARCH.md>)。未发现模型必须提供decision创建时间或普通状态动态重写schema的回归；不据此保证所有provider缓存、线上性能或整个会话零积压。

程序生成持久登记时间，读取不现造创建时间；wall事件时间与elapsed TTL分开。保持工具面稳定、当前快照／实际可见baseline去重、授权／撤权、未知／零值及固定durability frontier。共享FIFO等待、大正文hash、冷验证和累计上下文属于需分层观测的成本，不自动等于事故；wall回拨对同epoch TTL的影响已用注入clock确认，但未证明生产曾发生。

本轮只检查、运行隔离现有测试／一次性内存探针并完善文档；不改代码或测试文件／生成物／Profile／SDK，不读取生产日志，不运行真实模型、不提交／发布／安装／重启。协议分区、纯索引复用、monotonic elapsed及provider效果验证只是候选，不授权改工具注册、拆权限FIFO、删历史或新增观测产品；先测实际工作量，证据不足则保留现状。此前任务引用方向及0.15.0交付边界不变。

## 0.15.0 实施与发版授权（2026-11-07，已发布并下载回验；未为本机安装）

交付状态：唯一 clean source/tag 为 5e24d574bab4f18a59964184a737e8aec3c3b375，0.15.0 五资产已发布并逐字节下载回验；源码/精确归档、双宿主、原生浏览器与独立复审门禁完成，见[验证摘要](<VERIFICATION.md>)。本机安装/激活依最新要求未执行，交付后等待用户补充讨论，不自行追加实现。

所有者明确认可第一批实施，要求在 subagents 与隔离环境完成开发和测试并 push 发版；先前曾授权本机安装，后续明确更新为“完成后 push/发版，暂时不要为本机安装”，发布后再补充讨论新问题。以此最新边界执行：本轮不安装或激活现有 Profile，完成交付后不自行扩展新实现。实施/发布授权取代下文研究阶段的“仅文档/不提交”限制，仅限本节范围，不改写历史发布事实。

- 范围：输入区、右侧裁决详情、设置页所选会话的原生阅读层次与逐项折叠；可信首次登记/业务更新时间；主摘要不再将兼容 await 视为执行待办，保留就地“记录核对”及真实原始计数；工具说明和有效模型指导收窄新登记用途。实施细节依 [UI 契约](<INSTRUMENT_UI_HIERARCHY.md>)与[兼容契约](<DECISION_LEDGER_COMPATIBILITY.md>)。
- 保持：原生消息/提问入口、不增聊天框；pending-user/原始计数/个人偏好/通知、真实作者、授权隔离、原修订草稿 CAS、幂等、OFF 旧对象收尾、活动义务和 contextConclusions 兼容。存储与模型工具请求格式不变；可信时间只做授权只读投影，不能证明就显示未知，不从 history[0] 猜创建时间。
- 可信时间 Interface 已选定：只在授权完整/current 决策行增加可选只读 registration（{recordedAt,revision} 或 null）和 updatedAt，不写入 DecisionValue/持久文档、不加 command 字段。首次登记按已验证 V1 事件或 V2 完整技术回执的最早源 revision 取 recordedAt，按可信不可变源建立索引；assigned 仅在首次版本仍可证明且属于其授权历史时可见，否则 null。最新业务版本取 updatedAt；旧宿主缺字段显示未知，不扫全历史或泄露无权首版。轻量 summary 与模型 preview 保持原有有界口径，实际正文 detail 可带授权 current 元数据。
- 测试沿用已认可契约的公开 seams：SessionInstruments 的授权完整/current/summary 与清理/reopen、mounted Remote 和真实 Runtime 消费/工具描述、实际导出 React 的只读/编辑/阅读生命周期、精确制品与隔离宿主。它们分别验证领域/权限、装配/消费、用户交互、发布安装；合成/浏览器 fixture 不冒充生产模型或当前 GUI 验收。各切片保留真实 RED→GREEN 过程与针对性回归。
- 开发/测试由独立工作树子代理完成；独立 Standards/Spec 双轴复核，源与精确归档完整测试、受支持双宿主/原生 UI/浏览器明暗窄屏键盘及新 annotated tag/五资产下载回验后发布 0.15.0；不覆盖 0.14.x tag/Release、不 force push、不 npm publish。主代理串行集成、冻结制品与交付核验。
- 最新交付边界：本轮暂不为现有本机 Web Profile 安装或激活；只完成发布与下载回验，并核对 Profile/共享 SDK/当前服务未被本轮改动。不改共享 SDK、不开管理功能、不清那 88 项记录、不覆盖工作区设置、不重启或中断承载当前会话的服务；不冒称当前 GUI 已加载新版本。后续安装需新的明确指令。
- 不在本批实施全域矩阵的所有候选，不执行存量核账处置或迁移；目标会话实际 88 项仍需授权数据入口，不能以本会话数据替代。

## 仪器 UI 阅读层次与全域审查（2026-11-07，裁决 UI 方案已认可；本轮仅固定文档与研究）

详细契约见 [INSTRUMENT_UI_HIERARCHY.md](<INSTRUMENT_UI_HIERARCHY.md>)：输入区裁决详情先显示逐项摘要，再按需展开问题/选项/建议/影响，长背景、来源、标识与技术数据分组折叠；紧凑标题/关闭操作、DSH 原生控件与真实 --dsw-* token 建立主次层次，不自创大卡片或专用答复框。每个事项应显示可信创建/首次登记时间，可另列业务更新时间；不能把当前或最早保留版本时间冒充创建，来源/授权/清理兼容契约须在实现前选定。继续保持原生输入并存、刷新/归零不挤掉阅读、Session/实例/授权隔离与只读无写入。

所有者要求同时检查其他仪器区域；本轮完成源码只读审查与候选矩阵，不把全域建议默认为全域改造授权。**仅允许研究与设计/计划文档修改，不改实现、测试、生成物、vendor、Profile、SDK，不 commit/push/发版/安装/重启或清理数据。** 后续实现与交付另行授权。

### 裁决领域职责收窄（2026-11-07，所有者已认可方案 B 的设计方向；尚未实现）

所有者在阅读[职责研究](<DECISION_LEDGER_RESEARCH.md>)及全域审查后明确“认可”，接受**用户裁决为核心、技术选择回归既有文档、落实回归既有任务**的方向。该选择取代“通用 decision 可容纳所有内容，因此普通代理决策也应登记”的设计假设，不追溯宣称旧记录非法。

- 裁决仪器主要承载真正待用户答复的问题、明确答复与来源，不作代理通用决策日记；不为普通实现选择、研究发现或完成报告制造先自问再自答的事项。
- 已授权范围内的技术选择放既有 spec，重要且难逆转的真实取舍按既有约定记 ADR；执行动作与完成/验收状态放既有任务票，不为同一动作维护第二套独立完成状态。
- 必要的“决定 → 任务”引用可保留，跨票决定尚未兑现的承诺不因简化 UI 丢失；关联展示不复制任务正文，也不另造通用待办账。是否移除/改造常驻待落实及具体字段/投影，须在实现前明确。
- agent 登记真实用户问题、记录对明确用户答复的理解不等于自裁决；保留真实 authored 来源，不伪装用户亲自操作，不以作者种类简单过滤。
- 旧 agent/unspecified/awaiting 记录保持可读和必要显式收尾；存量须按用途及依据核账，不能凭 status 文本、计数或“可能已做”自动消账，hidden/归档不等于已落实。

本次认可确定领域职责与不重复记账原则，**不等于已实现或授权批量处置数据**。工具/读取投影/消费/上下文结论、关注入口与移交恢复的具体推荐已形成[实施前兼容草案](<DECISION_LEDGER_COMPATIBILITY.md>)；该细化推荐未冒称已批准实施，目标会话 88 项仍未取得授权数据逐条核账；实现、迁移执行、提交/发布/安装/重启仍须后续明确授权。旧程序 predicate 与宽 schema 在变更落地前仅作为现行实现事实，不是对旧模型的再次背书。

## 0.14.1 设置页视觉层级增量（2026-11-06，所有者要求；已发布并下载回验，未为本机安装）

所有者反馈设置页配色单调、样式原始，内容缺少层次与重点。本增量只改客户端呈现：建立页面/分区/字段/辅助说明四级层次；编辑范围与两级总闸先于功能，状态与未保存草稿以文字配合主题语义色；协作策略、显示、浏览器提醒和进阶查看明确分区，主保存与次要操作区分。优先复用原生 Button/Input/Checkbox 和真实 DSH token；允许克制的主题底色、分隔、边框与小面积强调，不增加全局 CSS、私有 UI 库、彩色大卡片或导航框架。

原有稀疏继承、来源、两级总闸、原修订 CAS、独立保存、错误保留草稿、通知与授权契约不变。验证包含真实浏览器明/暗主题、窄屏溢出与键盘可达性；fixture 截图与当前 GUI 生效严格区分。初轮仅授权隔离实现与验证；所有者随后明确要求 push/发版，作为新补丁版本 0.14.1 发布，不能覆盖已有 0.14.0 tag/Release。发布门禁包括同步版本断言、clean-source 构建与完整 suite、唯一精确归档、隔离 headless、非 force push/新 annotated tag/GitHub Release、五资产下载 strict 回验。**暂不为本机安装，不改当前 Profile/共享 SDK、不重启服务、不 npm publish**；保留隔离分支与本地验证证据。0.14.1 已以 clean source 08fd9b2 完成非 force atomic main + annotated tag、新 [GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.14.1) 与五资产下载 strict 回验；当前 Profile/SDK 六项摘要及原 Web listener 未变，本机仍 0.10.2，详见[验证摘要](<VERIFICATION.md>)与[机器摘要](<../dist/verification-0.14.1.json>)。

## 0.14.0 裁决交互偏好、用户提醒与设置页整理（2026-11-06，所有者认可；文档先行，已发布/未安装本机）

详细契约见 [DECISION_INTERACTION_AND_SETTINGS.md](<DECISION_INTERACTION_AND_SETTINGS.md>)。两种偏好共用最小裁决引导模板，只替换提出渠道/等待方式，不增裁决内容必填规范。原生提问优先与异步裁决优先沿用全局默认/工作区覆盖；异步答复完全走 DSH 原生输入框及原生消息机制，插件不增加输入框、队列或自动裁决器。

浏览器个人声音/持续时长/音量、页面内/桌面通知独立于业务策略和 notifyOwner；仅覆盖已挂载的会话，能力/权限与去重限制如实说明。用户打开的裁决详情在输入、失焦、刷新和事项解决时不突然消失，Session/授权隔离仍优先。设置页优先复用原生 UI/主题，整理范围、总闸、功能、显示、个人提醒、进阶监督和会话查看，保留 CAS/稀疏继承/独立保存语义。

所有者授权先独立文档提交，再在隔离工作树由 subagents 开发、测试、双轴复核、push 与 0.14.0 tag/GitHub Release；**暂不为本机安装，不改当前 Profile/共享 SDK，不重启服务，不 npm publish**。不改 vendor、不替宿主补问答/通知/排队机制。

## 输入区协作摘要与文字展开（2026-11-04，所有者认可；0.12.0 已发布、未为本机安装）

详细契约见 [INPUT_SUMMARY_DISCLOSURES.md](<INPUT_SUMMARY_DISCLOSURES.md>)：常驻待裁决/T/S 提醒与可滚动工作流、就地单类别只读详情分区；T 蓝色、S 青紫、待你裁决红系、待落实琥珀，差额正文色；确定零值的超出/票状态省略，未知不隐藏。直接点击文字，不新增占位按钮；鼠标/键盘可达，刷新不抢焦点，Session/实例切换隔离，rightPanel 关闭不影响就地查看。

裁决沿用显式 pending/addressee/awaiting 语义；T 取 held，占用/明细 scope 不混淆；S 取宿主实时总数，最近最多 64 行原生观测只作可能不完整明细，不冒称完整在跑名册。本轮不新增完整名册 Interface、Host/Remote/存储/消费改动。所有者授权先文档、隔离 subagents 实施测试、push/tag/GitHub Release；**暂不为本机安装，不改当前 Profile/共享 SDK、不重启服务、不 npm publish**。已按顺序完成先独立文档提交、隔离子代理实现/RED-GREEN、双轴复核与修复；冻结 clean source 012a01d 的 source/精确归档全量均为 1151 项（1145 pass / 0 fail / 6 环境 skip），双 SDK headless、非 force atomic main + annotated tag、新 [GitHub Release v0.12.0](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.12.0) 与五资产下载 strict 回验通过，见 [验证摘要](<VERIFICATION.md>) 和 [机器摘要](<../dist/verification-0.12.0.json>)。后续 main 仅追加公开安全完成证据，tag/唯一制品与 source sidecar 保持冻结；Happy DOM/headless 不代表图形 GUI 或本机安装。

## 侧栏裁决严格分区（2026-11-05，所有者认可；已随 0.13.0 发布，未安装）

详细契约见 [INPUT_SUMMARY_DISCLOSURES.md](<INPUT_SUMMARY_DISCLOSURES.md>) 第 6 节。现有侧栏在「待用户裁决 N · 待落实 M」标题下无条件渲染全部 `decisions`；0.10.2 与 0.12.0 都是该行为。接受的修正是：待你裁决仅 `pending===true && addressee.kind==='user'`，待落实仅 `awaitingImplementation===true`，其他 agent 内部/无 addressee/已结束记录移入默认折叠的其他区；计数与列表使用同一 predicate，保留显式编辑，不删除账本。

本轮只改客户端呈现，不新增 Host/Remote/storage/tool/wire，不改变 pending/addressee/awaiting 语义、授权、CAS、历史或模型唤醒。0.13.0 已在隔离 worktree 实施并通过混合 fixture 回归；push、版本、发版已授权，本机安装仍未授权。当前 GUI 仍为 0.10.2，0.12.0 未安装；安装 0.12.0 也不会修复侧栏该列表。

## 0.13.0 早期 DSH cwd 兼容桥退役（2026-11-05，所有者认可方案 C；已随 0.13.0 发布，未安装）

所有者已确认[退役研究](<LEGACY_DSH_CWD_BRIDGE_RETIREMENT.md>)的方案 C：删除 0.2.1-alpha.1 的随包兼容 provider、旧 SDK 补丁、Loader 组合/准备、包导出/bin/locale，以及 `startupCwdEnabled` 启动请求/domain/UI/Remote；最低宿主提升到 `~0.2.1-alpha.2`。0.13.0 与同期侧栏严格分区一起交付。

- **只保留 native seam。** `initialChildCwdSeam` 仅为 `native` 或 `unsupported`；没有 `startActivation` + `workingDirectory.ensure` 时失败关闭，不再装载替代 provider。`mattpocock_delegate` 的 cwd 只走 native `startActivation`；不支持时不创建 child。
- **不要求原生 worktree 工具。** 桥只补首次 cwd，不是 `create_worktree` 的实现；工作树观测继续消费宿主原生工具。alpha.2 默认未装载 worktree 工具不是本轮门槛，不能按版本号推断。
- **包面与元数据。** 删除 `compatibility/`、`host-patches/`、`src/compatibility/`、对应 `lib/`、脚本、测试和包清单条目；`cordis.patch.yml` 仅保留 Skills provider 行；`engines.dsh` 提升到至少 `~0.2.1-alpha.2`；版本 0.13.0。删除 `@deepseek-ai/dsh-scope` 仅当只剩兼容代码使用它。
- **数据与历史。** 不删除旧 startup 设置、binding、history 或 child 会话；旧数据保持可读，不重写证据，不自动回滚用户手工应用的旧 SDK 补丁。旧桥文档标为历史，不删除历史记录。
- **迁移门禁。** 必须真实验证 0.12 Profile 升级后没有残留 `mattpocock-native-subagent` 行/未知覆盖；无 native seam 的 fixture 失败关闭；当前 0.2.2-alpha.3 的 Skills、仪器、delegate、worktree 观测不回归；手工旧 SDK 补丁有恢复说明。
- **交付边界。** 允许隔离实现、测试、push、annotated tag 与 GitHub Release；**不安装本机、不改当前 Profile/共享 SDK、不重启服务、不 npm publish**。发布前须独立 Standards/Spec 复核、完整 source/精确制品与五资产下载回验。

## 插件读取路径性能优化（2026-11-04，所有者认可；0.11.0 已发布、未为本机安装）

权威实施与验收契约见 [PERFORMANCE_READ_PATHS.md](<PERFORMANCE_READ_PATHS.md>)：线性业务历史投影/精确版本索引、Host 私有紧凑身份事实复用、完整 Remote 表示与 current-facts 消费减负。保持历史、来源/授权/撤权、FIFO、持久提交 frontier、工具/Remote wire 与存储格式；不凭任意 frozen/retained 绕过校验，不以 UI summary 替代真实消费。该增量允许在内部将当前消费和必要历史补捕获分离，不改变模型有界 DTO 或完整编辑/历史 Interface。

所有者授权先固定文档，再由 subagents 在隔离工作树实施、测试、push 与新 GitHub Release，目标 0.11.0；三个隔离切片与复核修复已合入；Host/Client 闭合构建、独立 alpha.3 声明、完整 source 1126 项（1120 pass/6 环境 skip）及双轴复核通过。唯一制品 e5d25cf 的精确包全量、双 SDK source/archive beta/stable headless、非 force push/annotated tag/GitHub Release 与五资产下载 strict 回验均已完成，见 [验证摘要](<VERIFICATION.md>) 与 [机器验证摘要](<../dist/verification-0.11.0.json>)；计时不是现场 CPU/RSS 或 GUI 验收。**暂不为本机安装**，不改当前 Profile/共享 SDK、不重启服务、不 npm publish，不处理原生列表/Forge/宿主 spill/GC。

## 仪器事实边界与恢复（2026-11-04，所有者认可；0.9.0 已实施并验证）

本节是当前权威增量，收窄下方历史 C 阶段的“初始 cwd 已关联/已完成”口径，补足 delegate 部分成功、迟到事件及消费契约。完整设计、兼容规则和验收矩阵见 [INSTRUMENT_FACT_BOUNDARIES.md](<INSTRUMENT_FACT_BOUNDARIES.md>)；实施切片见 [IMPLEMENTATION_PLAN.md](<IMPLEMENTATION_PLAN.md>) 的同名节。0.9.0 已在源码实施，并由完整测试与精确制品验证（见 [VERIFICATION.md](<VERIFICATION.md>)）；已 push `main`、tag `v0.9.0` 并创建 [GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.9.0)，未 npm publish、未安装本机 DSH/Profile/GUI。0.7.0/0.7.1/0.8.0 的既有交付记录不回填为本轮验收。

- **native-first 不变。** delegate 默认不注册且保留实现；不恢复 execute，不新增模型工具、Remote 方法、存储 domain、cwd resolver 或调度器。
- **header 是来源值，不是有效初始 cwd。** C 在 0.8.0 及更早版本保存的 `initialCwd` 实为 child header cwd；0.9.0 起以 `headerCwd` 明确来源。仅 header 路径相等不得产生实际初始目录/强绑定声明；没有宿主证明时保持 unknown。`created-tree` 的创建者事实不依赖 cwd 证明，header 为 null 也保留创建者关联。旧字段、旧 history 与旧 binding 兼容读，不自动升级证据、不静默重写历史。
- **创建、binding、assignment 分别报告。** 0.9.0 在结果中分开返回 creation/binding/assignment，另列 recording/persistence 与 recovery。保留已接受 child 身份；confirm 失败时明确 assignment 为 not-attempted，提交不确定时如实 unknown。同 operationId 不重复创建、不自动补授权；reconcile 仅修 binding；需要补票范围时对已有 child 显式 assign 并重新核验当前权限。native + assign 的默认指导只针对新的正常 lane，不能成为已接受/不确定操作的第二次创建。
- **迟到 end 不以 live Agent 为前提。** 0.9.0 使用已核验的 session/owner/run 身份与 `runId` 围栏接收宿主已发布结局；旧 run 的 end 不覆盖新 run，新 start 缺 runId 不继承旧 run，旧 Agent 的 disposed 不清掉新 live run；无 owner view 时只报 native-executions 覆盖缺口，不写 outcome、不扫冷日志。S、nativeStops 和通知来源及门控不变。
- **来源按字段区分。** 两类 lane 都标 inferred；树创建/宿主结局标 observed；清理与业务状态标 authored，不能互相继承证明力。
- **默认指导和消费减负有条件。** 只读 lane 不承担建树义务，未注册 delegate 不进默认指导；管理 OFF 不抹义务也不继续命令新增受管行为。stale 正文只在来源/权限/版本及真实可见性可确认不变时去重；新义务、撤权、策略切换、上下文重建与恢复 current 必须正确传递。
- **真实宿主形态优先验收。** 补父 header cwd + 后续工作目录事件、有票部分成功、dispose 后 end/跨 run、旧数据与撤权/可见性回归。0.9.0 已由源码与测试覆盖并与精确制品核对；旧机械测试通过仍不单独证明新契约，源码/制品通过也不等于已安装或当前 GUI 已更新。

## 插件模型工具输出减负（2026-11-04，设计固定；源码与制品分阶段验收）

详细契约唯一入口为 [BOUNDED_TOOL_OUTPUTS.md](<BOUNDED_TOOL_OUTPUTS.md>)。本次优先处理本插件的全快照/历史重复返回：模型工具 execute 在返回 typed value 前生成有界当前视图或小回执；长正文经既有 record 工具新增的只读 detail action 按原领域授权、精确版本分段读取。默认读/详情总 envelope 上限 64 KiB，写回执/插件错误 8 KiB；覆盖 record、window、assign、worktree 及其余插件工具，包括独立注册的 audit，杜绝其他返回路径重新输出底层共享文档。

- **插件内解决。** 不以改写 DSH spill/GC/PTC、SDK、宿主全局 hook 或游离补丁为实施前提；不迁移宿主存储根、不新增清理守护进程、不删除现存 spill。原生工具和其他插件不被拦截。
- **接口分层。** 模型结果使用 schemaVersion 2，明确迁移旧 snapshot 访问；内部完整结果、Remote、客户端完整编辑、通知/历史捕获、权限/CAS 与模型消费水位保持原语义。当前读不能先造全历史再裁剪；正文不会隐藏在 meta/errors 中。不提供无界 full 逃逸。
- **保留真实义务。** 当前状态/回执保留 scope、适用修订、generation/ignored、partial/unknown、来源及续读定位。每页/片/重试复核当前权限；assigned 不因 detail 获得 owner 历史权限。policy 分页不是完整 save intent。
- **范围收窄。** 仅在本次独立输出工作中收窄 2026-11-01 工具卡“不改变模型输出”的限制；旧卡片/宿主公开字段与历史交付记录不改写。2026-10-21 UI summary 不等于模型当前仪器，也不是本次修复已完成的证明。
- **交付授权与状态（2026-11-04 更新）。** 所有者已授权由 subagents 在隔离环境实施、验收、push、tag 与 GitHub Release；目标版本 0.10.0，继承已发布 0.9.0 的事实边界修复。源码已实施，固定 clean-source SHA 8ec081d0375231278e151890aae51434d07bddca 已通过双宿主源码回归、Standards/Spec 双轴复审、唯一精确制品与完整 PluginManager 矩阵；已发布 v0.10.0 并通过五资产下载回验，仍不从源码、制品或发布成功推断当前 GUI 已生效；未安装本机。**不为本机安装**，不改当前 Profile/SDK、不清理存量 spill、不重启服务，npm publication 也不在授权内。

## 0.10.1 DSH 0.2.2-alpha.3 兼容补发与本机安装（2026-11-04，所有者指示）

本节记录 0.10.1 的交付范围，不改写 0.10.0 的历史验收。DSH `0.2.2-alpha.3` 已由源码类型编译、双宿主全量套件与隔离 headless 制品装载复核，插件运行时、工具面、DTO、vendor 与宿主兼容声明均不需要变化；因此 0.10.1 是**兼容性补发**，只更新版本、版本断言、兼容记录与发行文档。

所有者已明确指示 push、发版并安装。0.10.1 的同一精确制品已于 2026-11-04 安装到当前 Web Profile；安装没有自动重启当前服务，也不等于当前运行进程已加载新版本。不升级本机 DSH，不 npm publish，不清理旧 spill，不修改共享 SDK 或宿主补丁。`main`、annotated tag、GitHub Release 和五资产绑定同一 clean-source 与唯一制品；旧 tag/Release 未移动或覆盖。实际发布、下载与安装结果见 [VERIFICATION.md](<VERIFICATION.md>)；当前 GUI 的实际生效仍需正常重启后另行观察。

## 0.10.2 模型工具请求描述修正（2026-11-04，所有者指示）

本节记录 0.10.2 的窄范围补丁，不改写 0.10.1 的兼容验收。模型工具描述曾把 `mattpocock_controls`、`mattpocock_record` 与 `mattpocock_audit` 的请求写成嵌套的 `read={...}`/`save={...}`/`apply={...}`，而实际解析器接受顶层 `{action:...}`；`mattpocock_history` 的描述也未明确 action，`mattpocock_worktree` 的 “exactly” 措辞与可选 query 冲突。0.10.2 只修正这些模型可见文本，并增加描述契约回归；运行时代码、注册工具面、schema-2 DTO、vendor 字节与 `engines.dsh` 不变。

所有者已明确指示 push、发版并安装。0.10.2 的同一精确制品已 push `main`、创建 annotated `v0.10.2`、发布 GitHub Release 并安装到当前 Web Profile（0.10.1 → 0.10.2）；安装不自动重启服务，安装本身也不等于运行进程已加载。安装后已正常重启，新进程（PID 48436）加载 0.10.2，工具与 Skill provider 复核通过。不升级本机 DSH，不 npm publish，不清理旧 spill，不修改共享 SDK 或宿主补丁。实际发布、下载与安装结果见 [VERIFICATION.md](<VERIFICATION.md>)。

## 原生派发优先与 execute 退役（2026-11-03，所有者认可；B/D/E 已在 0.7.0 源码实施，C 已在 0.7.1 完成）

本节收窄 2026-10-06 的执行包装、2026-10-09 的插件 cwd 派发默认用法和 2026-10-13 的 `mattpocock_delegate.worktree` 默认派发用法；强绑定 lane 仍由 delegate 写 binding，T/S、票与裁决、工作树绑定/观测、历史与通知语义不变。delegate 的默认注册已在 0.8.0 关闭，见下节。详细设计与迁移见 [NATIVE_DISPATCH_FIRST.md](<NATIVE_DISPATCH_FIRST.md>)。

- **派发属于宿主。** 普通 child 由模型直接调用宿主 `subagent` / `subagent_fork` 创建，后续用 `send_message` 续聊；工作树由宿主 `create_worktree` 创建，首次 child cwd 由原生 `subagent` 的 `cwd` 传入。插件不再提供模型可见的通用派发包装。
- **`mattpocock_execute` 已退役（0.7.0 移除）。** 不再作为派发工具注册或宣传。它不提供 cwd/worktree；S 已按宿主 live `Agent.status` 计数，执行 lease 仅作审计；其“记录执行事实”的模型可见描述与实际原生派发不一致，已在一次本地实测中造成 15 个额外 child（重复或补记派发）与 13 条重复消息。0.7.0 直接删除该工具及 `executeManaged`/`executeNative` 包装路径，没有保留可派发的兼容别名；旧会话记录仍可只读显示。
- **`mattpocock_delegate` 保留为可配置的绑定式创建（binding-first creation），默认不注册。** 它不是默认派发路径；只有 profile 显式设置 `delegate: true` 时才注册，且仅当需要可核验的 ticket↔worktree 强绑定，或需要其持久意图/幂等/创建前 scope 时使用：先持久化创建意图，再以准备的工作树为初始 cwd（省略则继承父 cwd）创建 child，核对实际 header，写入 binding（task/ticketIds），并 assign 票范围。普通无绑定 lane 用原生 `subagent({cwd})` + `mattpocock_assign`。它是当前唯一的 binding 创建入口；`mattpocock_worktree` 只读取、更新或重核对已有 binding，不创建新 binding。不得与 execute 并存。
- **`mattpocock_assign` 保留。** 只对真实直接 child 登记受授 workflow/ticket；不派发、不创建 child。创建前 scope 由 delegate（若使用）检查，创建后由 assign 再检查；普通 native 路径以 assign 为准。
- **执行事实来自观察，工作树强绑定由 delegate 写入。** 原生 `agent/created`、child header、`subagent/start|end`、`agent/disposed` 是执行事实来源；0.7.1 把这些事实按 child session 持久化在 owner runtime document 的 `nativeExecutions`（`executionId = sessionId`，重跑更新同一行，`activity` 只在读取时取 live Agent，`outcome` 只取宿主 `stopReason`）。opt-in 的 `mattpocock_delegate`（0.8.0 默认不注册）的 `registerIntent → confirm` 才是 child↔初始 cwd/task/ticketIds 的强 binding 创建入口。成功的 `create_worktree` 只产生树创建 observation；读取时可用 creator + assignment/binding 关联出 lane，但必须标为 observed/inferred，不能冒充强 binding。S 继续按宿主 live `Agent.status` 计数；普通路径不再以 lease 为前提。
- **绑定观察的读取时关联（0.7.1 的历史实现）。** 当时用首次 child header cwd 精确匹配 `create_worktree`，生成 `worktree: observed` 与 `nativeChildren`（`created-tree` / `initial-cwd`）；lane 从 assignment/binding 推导。账本及这些投影已交付，但 header 不能据此证明实际初始 cwd，“实际初始目录关联已验证”的结论撤回，后续契约以 2026-11-04 节为准；0.9.0 已取消 `initial-cwd` 路径关联，只保留 `created-tree`。它们从来不是 delegate 风格的强 binding。方案 A 仍保留 delegate 实现；0.8.0 起默认不注册。未来若退役它，须先接受等价强绑定设计并另更新本节。
- **旧宿主兼容（0.13.0 起移除）。** 没有原生 cwd/创建 seam 的宿主不再装载随包兼容提供者；能力为 unsupported，显式 cwd 的 delegate 失败关闭。`compatibility/`、`host-patches/`、启动设置与旧 CLI 已删除，最低宿主 `~0.2.1-alpha.2`；不得用版本字符串冒充能力。
- **验收与迁移。** B（移除 execute）、D（delegate 绑定式创建）与 E（构建/制品/发布准备）已在 0.7.0 源码线完成；C（原生观察读取时关联/账本补齐）已在 0.7.1 完成，规格与验收见 [NATIVE_OBSERVATION_CORRELATION.md](<NATIVE_OBSERVATION_CORRELATION.md>) 与 [VERIFICATION.md](<VERIFICATION.md>)。0.8.0 已把 delegate 默认关闭；只有显式 `delegate: true` 才注册，普通 lane 的 native + assign 路径不变。C 不写强 binding、不新增模型工具、不新增 Remote 方法或存储域；观察失败不阻断 native 事件、S、nativeStops 或通知。0.7.0/0.7.1 的发布、推送和 tag 已按发布记录执行；本决策仍不授权安装或 Profile 修改。移除 execute 至少验收：模型工具面不再注册它；native `subagent` + `mattpocock_assign` 只产生一个 child；native `send_message` 不重复投递；PTC 嵌套路径仍注入状态；无 execute 时 S、结局、通知与绑定观测仍完整。强绑定验收：delegate 以准备好的 `worktree` 创建时只产生一个 child，并写出 requested/actual cwd、task、ticketIds 的 binding；`mattpocock_worktree` 能读到它；原生无绑定 lane 不得静默产生强 binding。

## delegate 默认禁用（2026-11-03，所有者认可；0.8.0 源码实施）

本节收窄上一节的“delegate 保留”表述：**功能保留，但默认不注册**。普通派发仍属于宿主 native `subagent` / `subagent_fork` / `send_message`；插件不把任何 parallel creation path 作为默认能力。

- **默认关闭。** 插件 Config 新增布尔项 `delegate`（默认 `false`）；缺省或 `false` 时 `mattpocock_delegate` 不注册，显式 `delegate: true` 才 opt-in。默认模型面为七个固定工具（controls、record、window、resource、assign、history、worktree）+ 条件 `mattpocock_audit`；opt-in 后才出现可选第八项 delegate。
- **保留的原因。** 该工具仍有独立的 binding-first 创建、持久意图、operationId 幂等、创建前 ticket scope 和 `registerIntent → confirm` 语义，供后续观察或在能证明实际 child cwd 的宿主上使用；本轮不删除实现、不删历史 binding、不新增替代机制。
- **不替宿主补语义。** 本机 DSH 的 child `header.cwd` 是创建时父目录；插件不从 `workingDirectory.ensure`、setup event 或路径推断中补一个“有效 cwd”来让 binding 看起来 confirmed。header 无法证明时，0.9.0 的 delegate 报告 binding 未确认/unknown，同时保留 creation accepted 的 child 身份；binding confirmed 仍只来自显式 header checkpoint 匹配，不得冒充实际初始/当前目录证明。已接受/不确定的原操作不得改用 native 重建，应核对已有 child 并按需要显式补 assign；今后的普通新 lane 用 native + `mattpocock_assign`。creation/binding/assignment 分离与 recovery 已在 0.9.0 完成。
- **客户端 wire key。** 客户端仍声明九个 `OWN_TOOL_NAMES` wire key，用于 opt-in delegate 与历史工具卡；这不等同于默认模型注册，也不改变默认模型面。
- **验收。** 默认 visible 工具面不含 delegate；`delegate: true` 时注册且原 description/权限/强绑定回归通过；native subagent + assign 单 child 回归不变；无新增工具/Remote/存储域；完整套件与精确制品通过前不发布。本决策不授权本机安装或 Profile 修改。

## 仪器工具卡：原生折叠与可读输出（2026-11-01，所有者认可）

- 默认七个固定包内工具（`mattpocock_controls`、`record`、`window`、`resource`、`assign`、`history`、`worktree`），另含条件注册的 `mattpocock_audit`；`mattpocock_delegate` 仅在 profile 设置 `delegate: true` 时作为可选第八项注册。客户端仍声明九个 wire key，以便渲染 opt-in delegate 与历史卡片；这只保留呈现能力，不把 delegate 注册回默认模型面。历史 0.6.0 发行版的九个固定工具记录保留为历史。
- 采用 DSH 公开 baseline `@deepseek-ai/dsh-client-ui-primitives` 的 `DisclosureRow` 作为行外壳，展开体输入/输出用 `CodeBlock`，原始记录用 `JsonBlock`，动作使用 `Button`；不复制私有 `ToolRow` CSS、不导入私有组件。
- 标题保留完整英文 wire 名；摘要保留英文 action/target；默认折叠，展开体上限 360px。preparing/start/result 与 timeline/rightPanel 门控语义不变。
- 不改变 Host 模型可见输出、source card 的公开 `argsRaw/content/error/meta` 字段、工具键或其他原生布局。
- 0.13.0 的最低宿主为 `~0.2.1-alpha.2`；不使用仅 0.2.2 存在的 `DisclosureRow.headerAccessory`，“打开当前实例”继续放在展开体。alpha.1 已不再支持。
- 详细设计与实施计划见 [仪器工具卡呈现](<INSTRUMENT_TOOL_CARDS.md>)。2026-11-01 源码、客户端测试与闭合构建已完成；未安装本机 DSH/Profile，未做真实 GUI 验收，发布制品与 tag 以 [公开验证说明](<VERIFICATION.md>) 为准。

## 仪器读取减负与客户端观测（2026-10-21）

已认可后续源码优化：有界直接授权 summary／版本批读、集中调度、隐藏展示订阅优化与闲置 observer 回收，按多会话大历史／错误恢复矩阵验证。完整接口、权限／当前索引／冷加载边界、FIFO 撤权屏障与验收要求见[摘要读取设计](<SUMMARY_READS.md>)。摘要与完整详情、模型消费分开；不为了性能关闭业务义务、删除历史或更改真实程序事实。源码实施不自动授权安装、发布、SDK／Profile 修改或服务重启。

## 最新认可的协作扩展范围（2026-10-06）

> 2026-11-03 更新：普通无绑定 lane 的派发与首次 cwd 默认路径改为宿主原生；需要 ticket↔tree 强绑定的 lane 仍用 delegate 的绑定式创建。本节 T/S、记录、绑定与历史目标不变，工具形态以顶部“原生派发优先与 execute 退役”节为准。

本节是已接受的源码实施设计。参考窗口、创建绑定、当前投影、分页历史、源旧历史清理与 Host/Client 接口已有仓库实现；当前复审修复已通过机械源码／构建／测试验收，clean-source 制品门禁与交付身份另行随制品记录，见[公开验证状态](<VERIFICATION.md>)。历史阶段的本地验证记录不代表当前最终验收。本节优先于旧协作扩展中的硬容量与重资源处置规格；旧验收记录不充当本轮完成结果。

- **T/S 是参考上限**：展示占用、参考值和超出情况，引导 agent 安排工作；超限或统计未知本身不拒绝派发，不另要求批准。执行事实仍如实记录（按 2026-11-03 设计，普通路径由原生生命周期观察；工作树强 binding 仍由 delegate 程序确认，见顶部新节），不以模型自报冒充程序事实。
- **工作树核心是创建绑定工具**：主 agent 自行准备工作树，在创建可续聊子代理时传入 worktree；工具使其成为实际工作目录，随后同 child 身份/历史/目录继续。按 2026-11-03 设计，普通无绑定 lane 由宿主 `create_worktree` + `subagent({cwd})` 完成，插件只观察/登记；需要 ticket↔tree 强绑定时用 delegate，`worktree` 参数是强绑定入口。
- **仪器只记录真实绑定关系与状态**：帮助 agent 看见哪些树与哪些子代理/任务有关。分支/树的创建、合并、删除，以及是否该清理由 agent 按 Skills 和用户约定决定；不再增加资源处置审批系统。
- **已落地的创建接口**：0.13.0 只走宿主原生 `startActivation` 首次 cwd seam，省略保持继承；宿主 manager 负责生命周期，插件执行可信路径预检查、持久意图、原生调用及实际 header 核对。明确 cwd 在原生副作用边界再次核验现有权限，不新增业务批准；没有原生 seam 的宿主按公开能力 getter 明确 unsupported。旧 `host-patches/` 与随包 provider 已删除；工作树绑定语义见[工作树绑定契约](<WORKTREE_BINDINGS.md>)。
- **持久化、当前注入与历史查询分开**：研究和设计覆盖全部仪器，不只工作树；保存历史不等于持续注入全部历史，退出注入不等于删除数据。主会话通过主动历史接口查询本 session 权限范围内的保留记录；摘要分页与按需详情明示来源覆盖，不冒称已返回全部正文。
- **工作树退出条件**：只有已被清理的树退出持续注入；废弃但未清理的树仍提示待处置。本 session 已清理树的历史仍可主动查，不能因树清理而默认删除记录。模型登记清理与程序物理回执分别标来源，不新增原生续用闭合审批。
- **记录整理已实施，期限仍由用户决定**：主动摘要分页/详情、显式当前范围、历史副本 purge，以及 records/windows/worktrees 三个源域的 checkpoint 和定向源旧历史删除均已有源码接口。副本删除不冒称源删除，源清理保留当前/最新状态、创建作者与技术去重摘要；多域非原子、部分成功和未知修订如实报告。任意字段级删除、全部作用域擦除与自动 TTL 不在本轮接口内；已清理树不默认删除历史。见[历史核心契约](<HISTORY_CORE.md>)。
- **源码与部署分开**：本轮范围是已接受的源码实施，不只是研究建议；仓库原生补丁与插件代码交付不自动改变安装版 SDK、当前 Profile 或现有 GUI。最终集成结果由完成记录统一登记，不提前宣称全套测试/打包通过。安装启用及发布另行决定，原有不可变 Skill、通道和发布授权边界保持不变。

## 工作目录兼容桥产品形态（0.4.3）

本次认可范围包含代码修改、push／GitHub 新版本发布与同字节本机安装，不覆盖旧标签／资产，不授权 npm 发布、共享 SDK 改动或自动服务重启。

- 用户功能入口只有「允许本插件创建子代理时指定工作树」；它决定本插件是否允许显式首次 cwd 派发，不能冒称 DSH 全部底层 API 的总开关。启动时采样和实际能力核对保持不变。
- 随包兼容提供者是实现依赖，用户名称／描述必须明确「子代理工作目录兼容桥（本插件提供）」和非 DSH 官方组件来源；内部模块／行标识可保持 ABI，不把技术词 native 当产品名称。
- 提供者生命周期仍由已验证公共 root 持有。功能关闭不卸载已有 manager，不换掉活跃子图，组件有效 disabled 不直接等于没有实际能力；当前 getter 仍是事实权威。
- 后置组件 disabled:true 覆盖与功能请求冲突时，诊断明确为组件配置禁用，给出撤销关闭覆盖／恢复自动选择的修复方向，而非泛称版本不匹配或建议反复重启。恢复不得写强制 disabled:false，也不覆盖分组／隔离／别名／未知 Profile 选择。
- 非默认 Profile 与真实 SDK 生命周期回归须验证禁用冲突、恢复自动 guard、实际能力与功能请求的区别；公开资料不含本机快照。

## 宿主原生初始 cwd seam（2026-10-09，已获所有者认可）

> 2026-11-03 更新：当前宿主优先原生 cwd；本节的兼容提供者/fallback 只服务旧宿主，通用 dispatch 包装已在 0.7.0 移除；delegate 的绑定式创建仍使用此 cwd 授权路径。

- 已核对 DSH `0.2.1-alpha.2` 的公开 `@deepseek-ai/dsh-subagent`：`startContinuable` 已删除，改为 `startActivation(spec)`，`SubagentStartRequest.cwd?` 由提供者自行解析并经会话工作目录 owner 记录；省略仍继承父目录。
- 实际加载的服务同时暴露 `startActivation` 与会话工作目录 owner（`workingDirectory.ensure`）时，本插件使用宿主原生 seam 传递显式首次 cwd；否则仍使用随包版本固定兼容提供者。能力判定只来自实际加载的公开服务对象，不来自版本字符串、模型输入或用户声明。
- **历史（0.13.0 已删除）：** 随包兼容提供者、recipe 与 `host-patches/` 曾服务没有原生 seam 的旧宿主，现已移除；无原生 seam 时 delegate 的显式 cwd 失败关闭。本决策保留实际 header 核对，不增加第二个 cwd 来源。
- 授权、持久意图、原生副作用边界复验与确认序列不变：宿主原生不豁免预检查，省略 cwd 仍不写任何目录值。

## 宿主原生实时运行状态计数（2026-10-10 决策，同日按所有者要求修订）

- 已核对 DSH `0.2.1-alpha.2` 的公开 `@deepseek-ai/dsh-subagent`：`SubagentRuntime.listDescendants(rootSessionId, signal?)` 返回带 `kind: 'child'|'diagnostic'`、`activity: 'running'|'inactive'` 的目录行，并把分支缺口表达为 diagnostic 加 `corrupt/unsupported/unavailable`；直接子级变体是 `listChildren`。`0.2.1-alpha.1` 同样暴露该公开方法。实际加载的服务具备该方法（或仅 `listChildren`）时，本插件只用 **owner 自己的直接子级目录**（`listChildren`，一次读取）建立成员资格，更深层的常驻成员由 live Agent 索引的父链推导；**绝不调用整树 `listDescendants`**——该实现会对每个后代各读一次其自身会话日志，在 owner 子树很大时（实测一个长期 profile：2048 个后代日志、2.1 GB）等于无界等待，而它位于准入步骤与快照读取的路径上。目录读取带 1500 ms 预算且与调用竞速：超时或拒绝即把计数标为 `known=false` 并给出机械 reason（`native-subagent-listing-timeout`/`-rejected`、diagnostic 行仍照旧），绝不把调用方挂住。成员变更事件按 owner 合并：一次走查在飞时后续事件只置脏，完成后最多再走一次；超时只限制本次等待，不中止宿主的投影构建，迟到的成功结果在没有更新走查发布时照常发布成员资格，且超时后 30 s 内不再重复付构建成本。两者都缺失才是 unsupported。
- 目录行的 `activity` 描述会话驻留（resident session），**不是执行**；真正的在跑事实是运行时的 `Agent.status === 'running'`。S.used 因此是「属于该 owner 子树、在成员资格内、且当前 `Agent.status` 为 running 的子代理数」。常驻但 idle 的子代理不计入；原生启动（未经本插件派发）的子代理一旦进入成员资格同样计入；mode 为 external、没有本地 Agent 的子代理明确排除。
- 读取路径是 O(live agents) 的内存投影：成员资格只在成员变更节点刷新（`agent/created`、`agent/disposed`、`subagent/catalog`、未知 id 的 `subagent/start/end`、一次基线读取，以及读取时发现未知的 live 后代）；`agent/status` 翻转零遍历更新计数。每次刷新只读 owner 自己的目录一次（有预算、不递归任何分支），每次注入/面板读取因此不再产生按后代计数的目录与日志 IO。同一 owner 的丢失归因对账合并到当前微任务（状态风暴只重建一次 live 索引）；worktree observation 的 cold replay 在首读返回后后台执行，完成后使投影失效，首读不再按 live 后代逐个读会话 facts。
- 读取路径的成本已实测（2000 个常驻后代、目录永不回答）：首次读取 2 ms、50 次平均 **0.62 ms**、最差 4 ms，读取期间**零目录调用**（目录枚举只在后台发生一次，且带预算）。读取只做 O(live agents) 的内存工作与 live 索引的一次构建，不读任何会话日志或目录。
- 2026-10-17 性能复核与优化（2000 个 live 后代、内存存储 fixture，数字为下界）：热读取仍约 **0.6 ms**；首读从 **1.69 s** 降到 **13.4 ms**（worktree cold replay 移出读路径）；200 个未受管子代理状态事件后的下一次注入从 **917.7 ms** 降到 **24 ms**（同一 unknown knowledge 事实只写一次、重复 running receipt 只写一次）；20 个 catalog 事件由 20 次走查合并为 **2 次**；400 个状态事件的同步处理从 **111.8 ms** 降到 **8.6 ms**（归因对账按微任务合并）。同轮还去掉了每次投影重建对全部 cached Session 的扫描、把 history 行查找改为一次索引、只对上次捕获后的 window operation 建 history、并让隐藏标签页的客户端轮询退避。所有优化不改变 S/T 语义、执行准入或业务记录。
- 成员资格的语义随之收窄并如实记录：`running`（S.used）的完备性由 live Agent 索引保证（任何在跑的子代理都是 live agent，其父链可达 owner，因此必然被发现）；`total` 是**已知常驻子树**的大小（owner 直接子级 ∪ live 子树），不再枚举非驻留的冷后代，因此它是明示下界而非整树总数。`known=true` 只表示这层枚举没有被拒绝、也没有 diagnostic 缺口。
- 执行账本不再决定 S：reserve/receipt/重启重准入只保留为派发审计；capacity 比较、注入快照与客户端面板都用实时运行状态。宿主遍历完整且无 diagnostic 行时 `known=true`、数字精确；服务缺失、根目录读取被拒或出现 diagnostic 行时 `known=false`、reason 给出机械原因、`running` 是明示下界，绝不报告“0 且 known=true”。
- 子代理终局必须报宿主公开结局，不得推断：`subagent/end` 发布 `stopReason: 'completed'|'aborted'|'error'|'max-tokens'|'refusal'`；子代理自身日志的 `turn/end` 发布 `TurnEndReason`（`completed`；`aborted` 带 `TurnCancelCause: parent|hook|disposed|legacy`；`blocked`；`error` 带 `LlmFailure` 原文；`max-tokens`；`interrupted`（崩溃或强制停止的补记）；`forked`）。主路径直接采用 `subagent/end` 的 stopReason：非 `completed` 立即开一条 main-agent item，并附带可读到的 diagnostic/failure 事实（`LlmFailure` 的 code/message 原文）。对账路径只处理期望差值产生的 suspect child：只读该 child 自己的日志，取其最后一个 `turn/end`，按上述公开词表分类；`error` 报回合失败并附 `LlmFailure` 原文；`interrupted` 报回合从未正常结束；`max-tokens`/`blocked`/`refusal` 按该 kind 报告；`aborted` 仅在取消原因不是本 owner 侧（`parent`/`disposed`）时报告；`completed`/`forked` 是正常返回，不产生 item；读不到日志或无 `turn/end` 时如实报告 `unobservable` 并给出证据指针（session id、最后观测到的 turn/seq），绝不编造原因。
- item 以 child session id + turn（宿主给出 runId 时含 runId，如 `sessionId:runId:turn`）为持久去重键，一个失败 turn 一条；后续 turn 再次失败是新 item。既有 durable notification 行（`notificationId=native-stop:<itemId>`）同时是去重账本，插件热重载或 DSH 重启后同一失败 turn 不会再次上报或唤醒；分类完成的 run 立即从期望账本退休，后续节点不再重复读日志，普通读取（O(live agents) 内存投影）从不触发对账或日志读取。item 在子代理重新运行、其 start 边到达或迟到 end 到达时经既有清空路径清除，不引入第二套生命周期。基线、插件热重载与 DSH 重启仍由 durable `knowledge.runtimeId` 归因为 re-establishment（`nativeBaseline`/`nativeCount`），只重建计数、不产生 item、不唤醒；目录不可读时仍只保留明示下界，绝不宣称结局。
- 拒绝用推断代替宿主词表：旧实现把「被计为 running 的 run 在同一 runtime、成员资格新鲜时，既无 `subagent/end` 也无 `agent/status idle` 却离开 running 集合」直接记成 silent stop。该推断把模型/传输失败、token 上限、拒绝、崩溃补记、本侧取消与正常结束混成同一种「停止」，既无法附带宿主发布的 `LlmFailure` code/message 与取消原因，也会把无法读取日志的情形伪造成一个原因；「静默」本身不是宿主词表里的任何事实。插件因此只消费公开结局词表，且不得导入或调用未导出的私有符号（例如 `@deepseek-ai/dsh-subagent` 的 exports map 未暴露 `epochStopReason`，不得引用），只使用公开类型、公开方法与公开事件。
- 拒绝以 TTL 代替事件：以「目录结果最多 N 毫秒有效」的近似既无法区分常驻 idle 与真正在跑，也无法把消失归因为基线/重启或真实结局；TTL 过期后的重查重新引入读路径 IO，并在成员快照陈旧时产生无法归因的计数抖动。事件驱动成员资格加 live `Agent.status` 是同一事实的唯一来源，读取只做内存投影。
- 能力与健康行如实反映 seam：seam 可用时 `allNativeWakeAdmission` 为 supported；`execution-admission` 为 current 当且仅当 `S.countKnown`；子代理结局 item 另有 `native-subagent-outcome` 行，re-establishment 有 `native-count` 行。不可用或枚举不完整时仍为 unsupported 并给出机械原因，模型可见文本说明 S 是宿主实时运行状态、未知时是明示下界。
- ticketWindowSize/T、票、绑定、资源与接管规则不变；runningSubagentLimit 仍只是与该实时计数比较的策略参考值，不是派发禁令。旧 `runtimeKnowledge` 继续描述执行账本与当前 runtime 的对齐程度，不再参与 S 计数。
- 该决策取代此前「以登记租约近似 S、并在缺少原生枚举时以 unknown 作为唯一诚实表达」的旧机制，也取代同日早先「读取时查询目录并以目录 `activity` 计 running」的版本：旧机制会漏掉原生启动的子代理和重载后的在跑子代理，并让账本噪声影响容量比较；目录 `activity` 则会把 idle 常驻子代理误计为在跑。

## 工作树创建事件观测（2026-10-13 所有者认可；源码已在隔离工作树实施并机械验收，未安装／未发布）

> 2026-11-03 更新：delegate 保留为强绑定写入口，不再用“可选 managed creation”概括其职责；普通 native 路径只产生树观测/关联，不写强 binding。见顶部新节。

- 目标：登记由本插件可观测到的宿主原生 `create_worktree` 成功调用，防止废弃工作树堆积；不追求文件级隔离，不自动删除树／分支，不重开 resource retire。
- 用途边界：只让主 agent 知道“这棵树存在、由谁创建、创建者还在不在、树还在不在”；**不记录“是否被别人使用”**；清理判断属于主 agent，插件不做业务判定也不自动清理。
- 默认观测 `create_worktree` 工具事件（`tools/post-execute`，含 PTC 嵌套调度）；`working-directory/change` 兜底**暂缓不做**（普通 cwd 变更与堆积目标相关性低、误报成本高）。
- 事件驱动：观测即追加事件版本（`observed` → `verified`／`verification-failed`）；创建者活动性在读取时从现有 live agent 索引取得，**不写进记录**（避免过期事实）；无周期扫描或轮询，创建本身不唤醒。
- 两阶段：同步写 `observed`（不得阻断工具结果），异步用受权 Git runner 在 owner 锚点做身份核验；未知即 unknown，不冒充成功。
- 不新增模型工具：观测写入走宿主程序路径（`tools/post-execute` 分支），不挂任何模型工具；只在既有 `mattpocock_worktree` 上新增作者登记 action `update-observation`。绑定记录语义与“以创建意图开始”的不变量不变，观察记录为独立兄弟记录。
- 指导文案改为：普通 lane 自己用宿主 `create_worktree` 建树并在其中工作，插件观测并登记；需要 ticket↔tree 强绑定时用 opt-in 的 `mattpocock_delegate.worktree`（0.8.0 起须显式 `delegate: true`），该参数是强绑定入口，不是泛化派发选项。
- 归属（2026-10-13 简化）：记录只提供两个事实——**树由谁创建**（不可变）与**创建者会话当前是否活动**（读取时的 live 事实）；**不记录、不推测“是否被别人使用”**。外部会话沿用旧树不产生新记录；主 agent 结合自己掌握的信息判断处置。票信息按 creator 关联 lane 绑定（planned/actual child id）；可选 `cleaned`／notes 是作者声明，不是程序证明。
- 通知：创建不唤醒；托管子代理终局时随已有终局 item 列出它创建的树（纯事实），其余只更新上下文，不新增第二套唤醒类型。
- cwd 事件兜底（发现绕过原生工具的建树）**暂缓不做**，只作为未来可评估项记录在设计中。
- 详细设计、变更点、实施记录与验收见 [WORKTREE_OBSERVATION.md](<WORKTREE_OBSERVATION.md>)；本轮改动限于本仓库源码／测试／固定包清单／文档，不改 vendor 字节、不加宿主补丁、不安装本机 DSH 或 Profile、不发布。

## 宿主引擎兼容声明（2026-10-15 按所有者要求核对 DSH 0.2.1-alpha.4）

- DSH `0.2.1-alpha.4` 起，第三方插件的版本兼容性**优先按 `engines.dsh` 判断**，未声明时沿用原有 `@deepseek-ai/dsh` / `@deepseek-ai/dsh-*` peer 规则（`dsh-app-boot` 的 `unmetRequirements`）。
- 0.13.0 显式声明 `engines.dsh: "~0.2.1-alpha.2"`。引擎感知门禁在真身函数上实测：`0.2.1-alpha.2`、`0.2.1-alpha.3` 与 `0.2.2-alpha.*` 放行，`0.2.1-alpha.1`、`0.2.0-rc.2` 与 `0.3.0-alpha.1` 拒绝。声明只记录**已实测**的宿主线，不扩大第 11 节的兼容承诺，也不违反第 13 节「不声明未验证的未来版本」。
- 范围变化必须同时更新 [HOST_COMPATIBILITY.md](HOST_COMPATIBILITY.md) 的实测矩阵；[包策略校验](<../scripts/verify-package.mjs>)与[脚手架用例](<../tests/scaffold.test.mjs>)固定当前声明，防止它随版本漂移。
- alpha.4 的其余变化不触碰产品代码：`PeerScope` 新增 `principal`／`signal`／`interactions`（本插件只读 `peer.id`），宿主侧 fixture 已补齐该契约；`@deepseek-ai/dsh-client-ui-slots` 不再随安装提供（Renderer 仍 require 该模块 id，由 Web 前端构建产物以 static module 提供），本插件客户端产物不 require 任何 `@deepseek-ai/*` 模块 id，因此运行时不受影响。
- 详细核对表、门禁实测与未验证事项见 [HOST_COMPATIBILITY.md](<HOST_COMPATIBILITY.md>)；本轮改动限于 `package.json` 声明、固定包策略、测试 fixture 与文档，不改 vendor 字节、不加宿主补丁、不安装本机 DSH 或 Profile、不发布。

## 既有 Profile 原生依赖接入修复

用户认可继续修复原生依赖冲突及强制开启覆盖诊断。修复仍由同一插件包承担，不修改共享 SDK、Profile 的其他插件依赖或全局模块解析，也不自动重启服务。

- 兼容实现依赖必须绑定到已验证的 canonical native importer 实际 ESM 依赖图；旧 Profile 局部依赖保持原样。使用已存在 Loader 的公开 `internal`／`ModuleLoader.resolveSync` 接口获得确切 URL，不直接反射 Node 或 continuation 私有对象、不改 loader cache 或注册解析 hook。
- 对固定原版资产生成完整有限 import literal 清单；运行时在资产与 provenance 摘要验证后，仅把清单中的非 builtin specifier 换为 canonical URL，并以确定性 data URL 按正常 ESM 加载。保留 live bindings、MIT、全部 manager／activation 实现字节；不将本机 URL 写入公开资产。原版完整资产不重写或建立第二套 runtime。
- 同步导入前 guard、只读 readiness 和真实加载必须证明同一实际绑定计划。wrapper 自身直接 Context／Loader／native constructor／utility imports 仍要求 exact canonical identity；未知 resolver、模块格式、路径、包身份或导入清单拒绝增强。不存在安全绑定证明时保留 stock，不仅删除旧 identity 检查。
- `disabled:false` 仍是取代自动 guard 的强制开启覆盖，不因为载体运行就推定兼容；给出独立 forced-enabled 原因及撤销覆盖的恢复方向。`disabled:true` 原关闭原因保持不变。当前真实 capability 优先，不静默迁移 Profile 或虚构 SDK reset。
- 回归使用真实 SDK／Loader／PluginPackages／Plugin Manager 与准确包的旧 Profile shadow 场景，验证实际 A/B 首次 cwd、冻结 header、续聊与冷恢复、原生类型身份、ACTIVE／PENDING 热重载保留及 root shutdown。新旧依赖旁路不影响其他 importer；源测试、制品与当前 GUI 激活分开报告。

## 单包兼容支持的交付要求

相关 SDK 兼容支持由同一个插件包承担，不能让用户另行选择、安装或维护补丁、寻找 SDK 路径或执行手工准备命令。只把 recipe／管理器随包提供不算完成自动接入；目标是普通安装／升级、页面保存请求和必要的正常进程重启。当前实现进度与候选边界见[插件自管兼容支持](<PLUGIN_MANAGED_COMPATIBILITY.md>)；候选和源码进度不是发行包或当前 GUI 已生效的声明。

本次源码实施选择版本固定的插件内部兼容服务提供者作为验证方向，不修改共享 SDK 文件、不建立另一套 Cordis／AgentLoop／Session／沙箱运行时，也不反射或接管已有 native continuation 私有字段。通过公开配置组合保证一个服务提供者及同一原生生命周期图；保留原始配置和明确停用／自定义 Profile 的选择。安装、配置热重载与真正启动必须分开，不能借 bundle 重组突然替换当前服务。若这些边界不能证明，则不把候选覆盖加入发行包。

0.4.2 发布线以公开 Cordis `Context.root`（experimental）、`ctx.plugin()`、`Fiber.dispose()` 和声明的 `internal/plugin` 创建事件验证进程级提供者生命周期：可移除的 bundle 载体不拥有 native manager 的 disposer；同一已验证 Loader tree／共享 isolation 与 intercept 服务域中的唯一提供者由根 Fiber 持有。bundle 移除仍按 SDK 正常机制处理；仅在该进程已有固定提供者时，阻止同一 canonical stock 行的新 Fiber 在原生构造前成为第二个提供者，不拦截其他 tree、分组／隔离／intercept 行、自定义提供者或任意模块解析。鲜启还要求实际应用根身份一致、公开映射可用且 inherited key union 有界（每组 ≤512）；未知输入在导入前保留 stock。对已经固定的服务，保留判定使用同一捕获应用根和准确公开 underlying service token，不把新的鲜启预算反向当成换掉当前 manager 的许可。真实根 shutdown 仍负责原生清理。生命周期替身验证不能代替真实 Plugin Manager、原生消息／持久化／权限与清理回归；候选修复的当前验收范围须独立记录，不能把 carrier 行 UID 与实际服务提供者 Fiber UID 混同。

旧离线管理器保留为诊断／维护接口，不再作为普通用户必经步骤。相同 owner、schema、SDK、recipe 和已核验文件／备份的记录须跨插件版本接续，creator 版本是来源记录而不是要求用户手工解除的升级锁；外部改动、不完整记录、未知版本或所有权不匹配仍保留证据并拒绝写入。不可变 Skill、通道、原有 provider 优先级、公开隐私边界与真实权限保持不变。

## Scope clarification

The owner-approved [thin-adapter scope](ADAPTER_SCOPE.md) governs subsequent engineering scope: keep native Skill delivery small, freeze expansion of the historical behavioral analyzer except the owner-approved optional delivery supervision in §17, and investigate demonstrated compatibility gaps. Historical campaign results and activation/publication authorization boundaries remain unchanged.

## 1. Purpose

Build a small, reproducible DeepSeek Harness Profile Bundle that exposes the selected Matt Pocock Skills channel through DSH's native Skill Registry. The adapter owns DSH packaging, channel selection, invocation metadata mapping, provenance, verification, and evaluation. It does not own or rewrite the upstream Skill instructions.

The plugin source repository is public. The package retains `private: true` to prevent npm publication; public source visibility is not authorization for installation, activation, deployment or a release. Local research, raw logs, conversation/approval records and installation snapshots must remain private and excluded from public commits. The source distribution privacy policy is unchanged.

## 2. Locked Decisions

1. **Package identity:** use `@lmgatex/dsh-mattpocock-skills`. The npm scope is provisional until a matching npmjs account or organization is controlled; GitHub and local installs do not depend on npmjs ownership.
2. **Repository visibility:** the plugin repository is public by accepted policy. Do not commit private research, raw transcripts/logs, local installation metadata or user-specific conversation records to it. The source distribution remains private under its existing policy; this amendment changes neither its visibility nor immutable source provenance. `package.private: true` prevents npm publication, not public GitHub visibility.
3. **One package, manifest-driven channels:** ship one package whose channel set is exactly the channel manifests the pinned distribution declares. Runtime code must not hard-code channel names, channel counts, or the relationship between channels. *(Amended on the `v0.2.1` baseline: the distribution always publishes `stable` and `beta`, where `beta` is `stable` plus whatever upstream paths it previews. While nothing is previewed the two resolve to the same set, so a profile that selected either keeps working. The distribution owns that policy and its verifier rejects a reduced channel set.)*
4. **Default channel:** `stable`, which the distribution always declares.
5. **Web profiles:** any declared channel may be selected, and no selection is required, because `implement-spec` is in the promoted set. *(Amended on the `v0.2.1` baseline. The earlier instruction to configure `beta` in order to get `implement-spec` is obsolete; `beta` remains supported for compatibility.)*
6. **Vendored union:** vendor the union of every declared channel once; each channel is a manifest-driven selection from that union.
7. **Unchanged Skill sources:** preserve selected upstream-owned files byte-for-byte. Do not apply DSH wording substitutions or delete source resources.
8. **Provider shape:** use a custom immutable provider backed by a generated static catalog, not a runtime recursive scanner and not `ctx.skills.register()`.
9. **Precedence:** every packaged candidate uses `source: 'bundled'` and DSH's `BUNDLED_SKILL_RANK` (currently 600), so project and user Skills override the package.
10. **Core Host-only; optional workspace-controls exception:** the immutable Skill provider remains one Host Cordis plugin row, consumed by existing DSH Web Skill UI and slash invocation. *(Accepted scope amendment, 2026-10-05: the separately enabled workspace controls described in [WORKSPACE_WORKFLOW_CONTROLS.md](WORKSPACE_WORKFLOW_CONTROLS.md) must provide plugin-page configuration and session-bound instruments for worktree lifecycle, dual windows, ticket progress and pending decisions. A client settings/configuration module may be needed for that optional extension; this exception does not add a client to the current artifact or change core Skill delivery. The accepted design subsequently included workspace-first policy editing with sparse overrides and explicit saves; concrete client seats, schema and enforcement mechanics remain design proposals.)*
11. **Offline runtime:** no install-time fetch, postinstall updater, runtime network access, mutable source cache, or file watcher.
12. **No legacy manifest initially:** do not ship `dsh.plugin.json`. The authoritative activation mechanism is `package.json#dsh.bundle.patch` plus `cordis.patch.yml`.
13. **Real behavioral evaluation:** the first usable release must run the `implement-spec` evaluation. The campaign definition, harness and raw records are evaluation material kept outside this repository.
14. **Immutable release:** a release version, Git tag, npm artifact if any, and GitHub artifact must identify the same commit and the same once-built tarball bytes.

## 3. Source Baseline

The initial source baseline is:

| Item | Value |
|---|---|
| Distribution repository | `LMGateX/mattpocock-skills-distribution` |
| Distribution tag | `v0.3.1` |
| Annotated tag object | `9231a060772908bf8d399cc66fe76e867ffbaf22` |
| Distribution commit | `1058f7f3601835b49d55ce3f2f5eac4b3e7266e1` |
| Matt Pocock upstream | `mattpocock/skills` |
| Upstream release | `v1.3.2` |
| Upstream commit | `d1478fcb140db0b93c0c8df17bcfd311844749d0` |
| Source verifier SHA-256 | `f62039d108fdbfd0bf56165dd8e35a407cf6c11ab1be361351ea37e8bc401bf7` |
| Declared channels | `stable` and `beta`, both always published |
| Stable selection | 27 promoted Skills |
| Beta selection | `stable` plus the distribution's `previewSkills`, which is empty and so resolves to the same 27 Skills |

The annotated tag is unsigned. Reproducibility therefore relies on the pinned repository, immutable full object IDs, source verification, and the downstream per-file inventory. Signing a later tag is desirable but not required.

The pin is the commit upstream's `v1.3.2` tag points at, so the channel manifests describe a published release rather than a moving `main`. The distribution records that release in `upstreamRelease` and refuses to verify while it names a tag that does not point at the pin; `null` is reserved for deliberately pinning ahead of every release. Upstream publishes through changesets, so a release commit carries the version bump, the regenerated `CHANGELOG.md`, and the removal of the consumed `.changeset/` entries.

## 4. Channel Semantics

The source distribution manifests are authoritative. The plugin must not hard-code channel names or directory buckets: ingestion discovers whatever `.distribution/channels/*.json` the pinned distribution ships, and the runtime catalog records that set.

The distribution owns channel policy and publishes a closed set that only ever grows. Its own verifier rejects a reduced set, so a name a consumer already selected cannot disappear. The plugin must not assume two channels, or any particular relationship between them.

- Each declared channel loads exactly the paths its manifest selects.
- Ingestion vends the union of every declared channel in one pass. A Skill's `channels` membership is derived from the manifests, never from the directory it happens to live in.
- Unknown channel names, unknown manifest schema versions, and a manifest that declares `additionalSkills` without `extends` all fail closed.
- When a channel declares `extends`, ingestion asserts that it contains every Skill of the base channel and that `additionalSkills` equals the difference.
- Each selected Skill path means the complete Skill directory, including references, scripts, assets, and adapter metadata supplied by the source distribution.

`implement-spec` has source `disable-model-invocation: true` and is selected by both channels. From 0.17.0, the source flag is retained as a user-led usage hint while the adapter exposes its complete body to the native model Skill tool; see [Skill content access](<SKILL_CONTENT_ACCESS.md>). Earlier model-hidden behavior remains a historical baseline, not the current exposure contract.

## 5. DSH Integration

### 5.1 Package and Bundle

The package manifest declares an installable Profile Bundle:

```json
{
  "name": "@lmgatex/dsh-mattpocock-skills",
  "private": true,
  "type": "module",
  "dsh": {
    "bundle": {
      "patch": "./cordis.patch.yml"
    }
  }
}
```

The bundle patch inserts exactly one globally mounted Host row. Its final identifier must be unique and stable. The row loads the package and sets `channel: stable`. A profile-owned later patch may set any declared channel name.

Installation is through DSH's profile package manager, for example a local checkout, Git commit, or prebuilt tarball. Activation occurs on the next Profile boot.

### 5.2 Plugin Contract

The entry exports the conventional Cordis surface:

- `name`
- `inject = ['skills']`
- a Schemastery `Config` whose closed value set is the catalog's channel names, defaulting to `stable` when declared and otherwise to the first channel
- `apply(ctx, config)`

`apply` synchronously registers one `SkillProvider` with `ctx.skills.registerProvider`. The package does not provide a competing Skill Registry service and does not parse user messages itself.

The initial peer seams are `@deepseek-ai/cordis`, `@deepseek-ai/dsh-skill`, and `@deepseek-ai/schemastery`. Development pins the exact tested versions. The publishable peer range is finalized only after compatibility tests against the installed DSH release and the selected newer prerelease.

### 5.3 Provider Contract

The provider is immutable for one plugin mount:

- The generated JSON catalog is loaded, closed-schema validated, and deeply frozen once when the Host module loads.
- `list()` reads no Skill files and performs no directory scan. It returns the immutable configured-channel selection from that catalog.
- `get()` accepts only the exact candidate object created by this provider. It anchors the non-symlink vendored root to `realpath(packageRoot)` while permitting the package root itself to be package-manager symlinked, resolves the cataloged directory and file back to their exact real paths beneath that anchor, rejects root/intermediate/final symlink or identity drift, opens `SKILL.md` with no-follow semantics as a regular file, then repeats containment and bigint device/inode checks before reading.
- Each definition preserves its effective candidate's name, description, invocation policy, provider, source, metadata, path, and package-directory `resourceBase`. From 0.17.0, a stable adapter preface supplies source-policy and resource/source-location guidance; the unchanged upstream body from the generation-validated byte boundary follows exactly once. The raw catalog remains the source policy, not the effective exposure; see [Skill content access](<SKILL_CONTENT_ACCESS.md>).
- The provider observes `AbortSignal`, passes it into the active file-read operation, and propagates the exact lookup or lifecycle abort reason.
- Node does not expose an `openat2`-style beneath/no-symlink resolver. Concurrent hostile mutation can therefore retain a residual parent-directory race after the repeated checks; installed package artifacts are treated as immutable during a provider read, and unsupported no-follow hosts fail closed.
- Missing files, malformed content, hash drift, or candidate/catalog mismatch return no definition and emit a warning through the plugin's named Cordis logger; they never silently substitute another Skill. Abort reasons propagate instead of being diagnosed as corruption.
- No watcher or invalidation loop is required. Changing plugin config remounts the plugin through the normal Cordis lifecycle.

Candidate fields include:

```ts
{
  source: 'bundled',
  rank: BUNDLED_SKILL_RANK,
  invocation: {
    // Effective body access; raw catalog retains the upstream model flag.
    modelInvocable: sourceInvocation.modelInvocable || sourceInvocation.userInvocable,
    userInvocable: userInvocable !== false,
  },
  resourceBase: {
    kind: 'directory',
    path: absoluteVendoredSkillDirectory,
  },
}
```

## 6. Repository Layout

The target implementation layout is:

```text
.
├── package.json
├── pnpm-lock.yaml
├── tsconfig.json
├── cordis.patch.yml
├── AGENTS.md
├── README.md
├── README.zh-CN.md
├── LICENSE
├── THIRD_PARTY_NOTICES.md
├── PROVENANCE.json
├── vendor-files.json
├── src/
│   ├── index.ts
│   ├── provider.ts
│   └── catalog.ts
├── generated/
│   └── catalog.json
├── vendor/
│   └── mattpocock-skills/
│       ├── .distribution/
│       ├── skills/
│       ├── DISTRIBUTION.md
│       └── LICENSE
├── scripts/
│   ├── update-source.mjs
│   ├── verify-vendor.mjs
│   ├── verify-package.mjs
│   ├── verify-package-e2e.mjs
│   └── verify-isolated-dsh.mjs
├── tests/
└── lib/
    ├── index.js
    ├── catalog.js
    ├── provider.js
    └── types/
```

The exact source tree may split modules differently, but ownership boundaries and generated/vendor locations remain as above.

## 7. Generated Catalog

Maintenance tooling parses source manifests and frontmatter using a real YAML implementation. Runtime code does not contain a second YAML parser.

Each catalog entry records at least:

- Skill name and description
- optional `whenToUse` and metadata
- unconsumed source frontmatter under deterministic `frontmatterExtensions` audit metadata; at runtime this is exposed as `SkillCandidate.metadata.frontmatterExtensions`, while source `metadata` keeps its original keys; notably, `argument-hint` is preserved there and is never mapped to `whenToUse`
- canonical invocation policy
- relative Skill directory and `SKILL.md` path
- channel membership
- source-file SHA-256
- validated byte offset where the body starts

Generation rejects:

- unknown distribution or channel schema versions
- non-kebab Skill names
- missing or empty descriptions
- duplicate names within a channel
- a frontmatter name that differs from the selected directory
- unsupported legacy invocation keys
- invalid UTF-8 or malformed YAML
- absolute paths, `..`, symlink escapes, or duplicate normalized paths
- generated output that differs from committed output after verification

The committed catalog is sorted deterministically by Skill name and serialized canonically.

## 8. Vendoring and Provenance

`scripts/update-source.mjs` consumes immutable identities from `source-lock.json`; `--source` changes only the Git transport. It verifies the annotated tag object, peeled commit, and pinned verifier SHA-256 before executing the verifier. It performs updates in a same-filesystem clean staging directory and moves results into place only after all checks pass.

Required update sequence:

1. Resolve and verify the exact annotated tag object and peeled commit.
2. Verify the source in a real Git checkout using the source distribution's verifier.
3. Parse the selected distribution manifests and reject unknown schemas.
4. Build the union of every declared channel from manifests, not from directory enumeration.
5. Read each selected complete Skill directory from Git tree entries and blob bytes, preserving Git-compatible modes without relying on checkout bytes.
6. Copy exactly every discovered `.distribution/channels/*.json`, `.distribution/upstream.json`, `DISTRIBUTION.md`, and the upstream `LICENSE`; do not copy maintenance scripts or the rest of `.distribution/`.
7. Generate the catalog, `PROVENANCE.json`, and sorted `vendor-files.json`.
8. Verify every regular file, executable bit, and symlink target; reject path escapes and residue from an older source.
9. Re-run generation in check mode and require zero drift.

`PROVENANCE.json` records both repositories, tag object, distribution commit, upstream commit, manifest hashes, generator version, and inventory root hash.

`vendor-files.json` records normalized paths, file kind, Git-compatible mode, SHA-256, and symlink target where applicable. Its `rootSha256` is SHA-256 over UTF-8 byte-sorted, NUL-delimited records prefixed by the domain string `dsh-mattpocock-vendor-v1\0`. The inventory must be verifiable from an extracted npm or tar archive without Git metadata.

Updates use an exclusive `O_EXCL` lock and backup/rollback renames. The accepted four-output layout provides transactional all-or-rollback replacement, not true reader-level atomic visibility across `vendor/`, `generated/`, `PROVENANCE.json`, and `vendor-files.json`; achieving the latter would require a single generated root or indirection and is outside this design.

## 9. Source-Body Policy

Vendored upstream files are trusted executable instructions and are reviewed as code during every source update.

The adapter must not:

- change “Skill tool” to a DSH-specific spelling
- rewrite slash commands
- replace generic agent or subagent terminology
- inject DSH tool argument syntax
- delete `agents/openai.yaml` or other source-owned resources
- insert provider-specific instructions into `SKILL.md`

DSH-specific evaluation, examples, and compatibility guidance live in this repository outside `vendor/`.

If a repeatable evaluation proves a generic Skill failure, first determine whether DSH or the generic source distribution should own the fix. Any downstream overlay requires a new explicit design decision, must remain separate from vendored bytes, and must be visible in provenance.

## 10. Build and Distribution

Author in TypeScript and commit the prebuilt `lib/` output. GitHub installation must not require `prepare`, `postinstall`, or pnpm build approval.

The package file allowlist includes only runtime code and types, the bundle patch, generated catalog, vendored selected files and provenance, the immutable `source-lock.json`, licenses/notices, and user documentation. Source maintenance scripts may be included only if every advertised package script remains runnable from the packed artifact; otherwise they remain source-only and are not advertised as installed-package commands.

Before any release:

1. Start from a clean Git tree.
2. Verify source provenance, vendor inventory, generated catalog, tests, and a scratch build that byte-matches committed output.
3. Build one accepted tarball once into a fresh out-of-repository directory.
4. Immediately record its source commit and pnpm version, compute its size and SHA-256, and make the artifact plus identity records read-only inside a fresh mode-0700 directory.
5. Verify the recorded build context and exact archive members, bytes, modes, extracted provenance, and runtime entry targets without rebuilding; the only accepted packer normalization is pnpm 11.8.0's deterministic removal of the final LF from packed `package.json`.
6. Under exact DSH 0.1.2-rc.1, smoke-install a checksum-verified private snapshot of those exact tarball bytes in an isolated DSH Profile and compare full per-Skill invocation plus lazy-definition hashes with a separate isolated checkout installation.
7. Attach or publish the same bytes. Do not rebuild independently for GitHub and npm.
8. Create the immutable release tag for the exact source commit represented by the artifact.

Phase 4 produces a private development-verification artifact, not a release. Its scope, accepted command, isolation boundary, and recorded evidence are fixed in [PHASE4_ARTIFACT_VERIFICATION.md](PHASE4_ARTIFACT_VERIFICATION.md).

The public source repository may use Git commits or locally packed tarballs without publishing to npmjs. Raw local evidence is not included merely to satisfy a clean-tree verification gate.

## 11. Compatibility and Precedence

The initial implementation targets the locally installed DSH `0.1.2-rc.1` on Linux with Node `24.17.0` and a filesystem exposing POSIX no-follow opens plus stable device/inode identity. The provider API was also observed unchanged on the researched `0.1.3-alpha.2` source. Unsupported no-follow hosts fail closed, and compatibility claims are limited to releases, operating systems, and filesystems actually tested.

The package must use the host's DSH and Cordis service identities through peer dependencies rather than bundling duplicate runtime copies.

An integration test must prove that a same-name project or user Skill wins over this package. Do not use rank 550 or rank 400 to override another bundled or user provider. Equal-rank ordering is not part of this package's compatibility contract.

## 12. Required Verification

Deterministic gates include:

- manifest and source provenance verification
- exact Vendor inventory verification
- generated catalog drift check
- invocation-policy mapping tests
- complete channel membership tests
- `list()` and `get()` provider contract tests
- relative resource-base tests
- deterministic active-read lookup/lifecycle aborts and malformed/missing-file behavior
- final, vendored-root, and intermediate-ancestor symlink rejection
- project/user precedence integration
- parseable one-row Bundle patch
- packed-file allowlist and packed-script consistency
- local path and tarball `dsh plugin --profile <name> add ...` smoke tests in an isolated `DSH_HOME`
- composed config inspection with `dsh --profile <name> --dump-config`
- Web/Host behavior verification without a custom client bundle

The nondeterministic model-level gate is defined separately in the evaluation campaign material, which is kept outside this repository.

## 13. Non-Goals

The initial implementation does not provide:

- public marketplace discovery
- npmjs publication
- automatic upstream updates
- per-Skill enable/disable UI
- multiple npm packages or npm dist-tags for channels
- runtime source directories supplied by users
- custom slash syntax or alternate invocation forms
- custom Web presentation for the core Skill provider (optional session instruments/configuration are the owner-approved exception in §15; optional delivery supervision settings in §17)
- modifications to the Matt Pocock source distribution
- compatibility claims for untested future DSH versions

## 14. Change Control

When implementation reveals a conflict with this design:

1. Stop before encoding a contradictory workaround.
2. Record the observed evidence and smallest viable alternatives.
3. Discuss the decision with the owner.
4. Update this document and relevant evaluation or implementation plan in the same approved change.

Test failures may refine mechanics. They do not silently authorize changing locked decisions.

## 15. Accepted extensions — workspace workflow controls (2026-10-05)

The accepted extension specifies plugin-page global/per-workspace policy for worktree binding, lifecycle and dual windows, plus session-visible ticket progress with task-defined business states and persistent pending-decision indicators. Business status vocabulary and summaries are task-defined, without preset workflow stages or forced mapping to fixed progress categories; partial completion is preserved when the task declares it. All instruments belong to durable owner-session instances, not workspace-wide business state; managed descendants contribute to their owner instance. Independent sessions in the same workspace must not mix ticket/decision/window state. The current design adopts per-instance T/S under workspace policy, replacing the earlier workspace-shared quota recommendation; shared real-resource safety remains separate. The accepted design includes Skills/management separation, workspace-first policy editing, sparse inheritance, explicit revisioned saves and impact/convergence display. Rolling refill, ticketless research and automatic parent consumption remain required; execution state uses program receipts, not message text. Accepted clarification (2026-10-06): business judgment about decisions, completion/delivery, pause/cancel/reopen belongs to Skills, user-agent agreements, documents and the model. Instruments accept explicit business updates, persist/display them and mechanically apply ticket-slot intent without independent semantic evidence gates, business-policy evaluation or extra approval prompts; T can change from these updates, while S still requires real program release receipts. A subsequent accepted clarification requires enabled dual windows to be a mandatory cooperation mechanism with necessary agent guidance and an explicit functional off switch; worktree lifecycle may guide resource handling. [INSTRUMENT_GUIDANCE.md](INSTRUMENT_GUIDANCE.md) separates minimal enabled-feature protocol from project-tuned business preferences and documents that no instrument prompt is model-validated yet. Hard enforcement needs supported host entrances, not prose alone. [WORKSPACE_WORKFLOW_CONTROLS.md](WORKSPACE_WORKFLOW_CONTROLS.md) is the requirements entry; [SESSION_INSTRUMENTS.md](SESSION_INSTRUMENTS.md) defines the new business/scope contracts. Concrete UI placement, schema/defaults and enforcement mechanisms remain proposals, not delivered features.

This is an opt-in extension of compatibility scope, not a rewrite of the immutable provider or a general issue-tracker replacement. Historical Host-only build/evaluation records remain records of their original baseline. No implementation, active GUI/profile modification, new model campaign, installation or publication is authorized merely by adding this requirements document.

Subsequent explicit owner authorization (2026-10-06): begin phased implementation, using TypeScript. The first stage is the unmounted policy/session-ownership/persistence core and isolated mechanical tests, documented in [CONTROLS_CORE.md](CONTROLS_CORE.md). This authorizes local plugin engineering, not live GUI/profile modification, model campaigns, installation or release.

## 16. Accepted clarification — S depth structure (2026-10-16)

The S window keeps counting every managed descendant of the owner instance, at every depth, because the host pools one active-child capacity per uninterrupted continuable lineage (a grandchild consumes the same capacity as a direct child). To keep that whole-lineage number readable, the instrument additionally publishes its structure: `direct` (edge distance 1), `deeper` (distance 2 and below) and `unknown` (an unmeasurable live parent chain), always summing to `used`, plus the exact per-distance `levels`. This is a reporting clarification of the accepted per-instance T/S scope; it neither changes that scope nor introduces a second ledger, and a depth-scoped accounting switch remains unaccepted.

## 17. Accepted extension — optional delivery supervision (2026-10-30)

Owner-approved optional extension of the thin adapter. It is a bounded delivery supervisor, not a return to a general behavioral analyzer, approval gate, or correctness prover. Full design and calibration record: [SUPERVISION_PLAN.md](SUPERVISION_PLAN.md); read-only implementation review: [SUPERVISION_IMPLEMENTATION_REVIEW.md](SUPERVISION_IMPLEMENTATION_REVIEW.md).

- **Product shape.** Optional, default off, independently disableable/uninstallable. Closing it stops ledger observation, audit-tool registration and model calls; it does not change Skill delivery, channels, precedence, T/S semantics or existing controls.
- **Purpose and authority.** Observe whether active ticket/lane work still advances the declared delivery path; a lightweight reviewer may produce a suspicion. It never approves/denies, mutates tickets, releases T/S, creates or deletes worktrees, or asks the user automatically.
- **Ownership.** Ticket/lane plus managed descendants; periodic audit is owner-level, suspicion audit is ticket/lane-level. Unknown or unmanaged descendants are reported as unknown, never as covered.
- **Configuration.** Workspace settings page. Use a separate supervision configuration document (option B) with global defaults, sparse workspace overrides and explicit saves; do not extend the accepted PolicySnapshot wire schema for these fields. The feature remains subject to the existing extension/workspace gates.
- **Cadence.** Periodic agent audit is the baseline (default 60 minutes; skip no-new-activity). Program fast/stall signals may advance or deepen it but never gate agent judgment. Checks run at a safe tool boundary and are event-driven; there is no independent timer or background wake. Every periodic packet carries a 24h ticket-attributed write summary (owner view sends the top four active lanes by default) plus the owner-level total; writes observed before an assignment was known remain explicitly unattributed. A recent product write alone is not proof of being on track.
- **Research/review tickets.** Ticket-level suspicionMode = auto | off, default auto. A ticket can record `suspicionMode` through `mattpocock_record put-ticket`; the automatic check reads the live assignment's ticket(s), and any assigned ticket set to off disables program suspicion/stall patrol while periodic agent audit still runs. Periodic episodes carry the ticket id and a research/review marker derived from that off mode; the reviewer prompt and right-panel/settings history expose both. Ticket attribution is attached from assignment facts observed at record/tag time; unattributed writes stay counted separately rather than being guessed into a lane.
- **Model route.** Workspace choice: explicit provider/model/reasoning effort, or inherit the owner's main route. Incomplete, invalid or unavailable route makes the audit unavailable; no silent fallback. Periodic and suspicion audits share the same route policy in v1.
- **Weak-model boundary.** The user report may express opinion. The agent receives only observed facts, a possible issue, and this fixed sentence: 无需中断当前 subagents 的工作；插入一个临时检查任务（subagents），确认当前正在进行的工作是否仍在对应票的交付方向上，再决定是否调整如何调整。 No specific check list, no command; the program assembles the text from structured fields. The agent decides whether to insert a temporary check task and how to adjust.
- **Delivery.** info log; concern card; alert card, with automatic agent injection only when noProductGap is at least 4h and supportFiles is at least 10; otherwise card only. Implemented delivery is the durable episode list in the workspace settings page and the collaboration right panel plus a fixed advisory agent message for an accepted alert when the owner session is live. The list is read-only and loaded on panel mount; it is not an unsolicited notification.
- **Budgets and retention.** 60-minute cadence, per-hour and daily call budgets, daily reviewer-token budget, cooldown and exponential backoff are enforced by the episode store. Token spend is the adapter-reported usage of successful reviewer calls; a dry-run or deterministic episode costs zero. A reviewer call can cross the remaining token headroom once, after which no further episode is triggered. Audit episodes retain for 30 days and at most 2,000 entries per owner; cleanup removes only audit episodes, never business records or outcome facts.
- **Manual audit (implemented).** An optional mattpocock_audit model tool is registered only while the separate supervision configuration requests it; no /audit slash command and no separate audit button. It is owner-session only and reads a bounded, memory-only ledger (2,000 events per owner), returning coverage, product/support counts and the last 20 durable episodes; it never calls a model, mutates tickets, releases T/S or delivers a message. Policy extension/workspace gates and the effective configuration are checked on every call. Ledger restart loss remains explicit; episodes are durable per owner with retention.
- **Privacy.** Audit packets and cards stay local; explicit cross-provider routing must be disclosed in workspace settings; private logs and paths never enter public docs.
- **Implementation status.** Design and scope accepted. Stage B — the separate supervision configuration document, operator-only remote reads/saves, and the workspace settings panel — Stage C — a bounded memory-only observation ledger and the optional mattpocock_audit read tool — and the Stage D/E/F backend are implemented with the feature still off by default. The backend now persists bounded per-owner episodes, evaluates scheduled and support-surge suspicion checks at safe tool boundaries, computes deterministic reviews in dry-run, optionally calls a configured/inherited reviewer route when dry-run is off, applies the alert injection gate, injects the fixed advisory sentence into a live owner, and exposes a read-only settings history. Remaining gaps are explicit: a real-model trial. Ticket-level attribution/summary, ticket-level suspicionMode, the research/review marker, token/per-hour budgets and the read-only right-panel episode list are now implemented. A missing or invalid reviewer route fails closed with no episode. Installation, activation, publication and real-model trials are not done. Later stages must follow [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) and the review. This section is the owner-approved scope exception to ADAPTER_SCOPE's freeze; it does not authorize deployment.
