# Team v2 实施单：一票一位负责人，票内自行交付（历史）

> **适用范围更新（2026-12-16）**：下文保存 alpha.17–19 的设计、走查和发布记录，不是当前施工、安装或派工授权。插件投递以[协作事实与权限](<CONSUMPTION.md#team-v2-delivery>)和[逐票观察](<TICKET_CLOSEOUT.md>)为准。旧版的职责分配、首单模板、强制下派、回传、审查、合入及放位顺序由具体工作流按委托决定；原生 Team 权限、关联代次、报告围栏、待核观察和异常去重继续有效。

<a id="start"></a>

## 旧版实施起点（不代表当前授权）

**状态：2026-12-12，P0/P1 已发 alpha.17；[整票派单修订](<#team-v2-dispatch-review>)获准发 alpha.18 预发布及原包本机安装；P2 未实施。** [决策](<DESIGN.md#team-v2>) · [总清单](<IMPLEMENTATION_PLAN.md#team-v2-plan>) · [角色投递约束](<CONSUMPTION.md#team-v2-delivery>)。本文不要求上一次会话的上下文。

**做对的标准：** 给 A 一张具备独立交付条件的票。负责人自己派助手、拿回评审、修复、复验，给出完整候选。期间 Lead 可以忙于另一票，**不用给 A 发下一步指令**。不是靠增加运行人数或强行保持在线来通过。

1. 在插件源码根确认 `git status -sb`、`git merge-base --is-ancestor 7db08e5b7cb3eab3235c4daf862479ca5421b653 HEAD` 和本计划存在。起点为含 Team 首版的 `0.24.0-alpha.16`（文档基线 `9d7f746`），对应 DSH `0.3.0-alpha.1`。遇到 `60886e7` / alpha.11 或 `src/host.ts` 没有 `teamState`，先换正确工作树，保留原工作区改动。新建工作树不会携带未提交的计划。
2. 单人按 P0 → 验证 → P1 推进。**P0 可独立交付**；只接到 P0 时做到这里就停。P1 的新数据面先独立核对，P2 不是前两步的前置。可先改代码再补断言；不需要 TDD 仪式、测试框架、并行评审或完整生产回放。
3. 遵守仓库 `AGENTS.md`。仅做用户交付的本地实施与验证；不改 DSH、消费项目、vendor、频道或 provider 顺序。不要承接 alpha.16 的发版授权，不自动推送、安装、切换设置、重启、迁移数据或唤醒真实会话。

### 为什么先改派单

- [原生 Team](<TEAM_MODE_RESEARCH.md>) 是共享任务板，不是调度器。`pending` 且前驱已完成才能自领；指定负责人后已是 `in_progress`。板变化不启动或唤醒任何人。成员没有可自行创建的原生 Goal。
- 一次实际使用中，同时出现了「Lead 先占住多张就绪票，成员等待逐个改派」和「负责人已派下级，自己仍反复申请常规复验」。普通自领不需要 `reassign` 对目标做全树查找；后者只在真正换人时使用。不要在每个步骤轮询 `list_agents`。
- 自动结算只通知仍在线的直属创建者；Team 又省略了普通委派的显式回报提示。**助手必须主动 `send_message` 给直接委派者**。目标忙则下步读，空闲或已卸载时宿主可尝试续接；入箱不等于执行。根不可用、容量不足或目标不可续时不能保证送达。
- 按安装版复核：`@deepseek-ai/dsh-agent-team/src/task-board.ts` 的 `claim` / `resolveAssignee`，`dsh-tool-agent-team/src/index.ts` 的 `TEAM_POLICY`，`dsh-tool-subagent-control/src/index.ts` 的 `subagent:identity`，`dsh-subagent/src/manager.ts` 的 `notifySettlement` / `sendMessage`。不要修改这些包。

<a id="p0"></a>

## P0 · 旧版协作方式（通用职责提示已撤下）

### 1. 给成员职责提示，保留工具隔离

- [Host](<../src/host.ts>) 搜 `nativeRoot`、`teamState`、`mayUseInstruments`、`ctx.systemPrompt.context`。把「可接收 Team 职责提示」与「可使用插件仪器」分开。复用当前协作策略、真实 Agent/Session、当前实例根与 `agentTeams.isEnabled` 判定；普通分叉不按子代理处理。
- 在现有按 Agent 装配的上下文入口为成员返回一段**稳定的短规则**。在 `!hasVerifiedToolScope` 的早退之前单独判定，仍须正向证明当前策略和角色；不能用 `!mayUseInstruments` 代替。保持 `toolAdmission`、`teamModelAllowed`、工具执行和旧调用复核原样。不要为发提示给成员开 `mattpocock_*`、恢复旧的 assigned 快照或读整板。
- P0 尚无可信的票关联。真实直属成员得到**条件式**指引：「仅当明确受派整票且已核对归属时按负责人规则工作，否则按助手规则」。更深的后代只收到助手规则。已指派本人则核实后开工；待认领先走下节流程。直属不等于负责人，认领了一个评审任务也不等于拥有整票。角色文字不授予写权限。
- 固定规则用现有提示语言，内容参照[使用方项目规则](<TEAM_MODE_V2_PROJECT_RULES.md>)；不拼票名、目录、计数、时间戳或全局状态。留意 [silent-replay.ts](<../src/silent-replay.ts>) 的 `stripRuntimeContext` 与 Host 的 `reconcileSilentReplay`：已核实的成员要能在**有效输入**读到规则，同时去掉旧全局指针、快照及工具。若另用 section 名，记得在关闭、离队、撤权和恢复时识别它。不要为了保留新提示而跳过静默清理。

**完成标志：** 负责人候选和助手看到不同的职责；两者都看不到全局仪器。协作 OFF 或身份不明时不投递，Team 关闭恢复原有非 Team 行为，原生消息、任务、Skills 与工作树仍可用。

**发单前走查**：用[随包项目规则中的首单模板](<TEAM_MODE_V2_PROJECT_RULES.md>)分别检查共享任务正文和实际 `subagent` 消息。前者是整票、后者是一次只读预检仍不合格。

> 反例：任务叫「整票负责人」，但只给一席、禁止下派、只交检查结果、下一步等 Lead。若无对应硬限制，Lead 应纠正目标和预算，而不是催成员多跑一轮。已有任务先核实归属、已接工作和真实限制，修正任务后以 `send_message` 明确替换旧委派；未送达不能当作已续接。

若用户、原票、宿主或资源确有限制，则保留限制。只获准预检就按预检汇报，明确缺少哪项授权及恢复条件；不得把角色提示当授权。

### 2. 让 Lead 只处理计划及例外

**以下是当时的工程流程，不再注入。** 旧计划仅在 Team 分支撤下 Lead 接管或补派切片的要求，保留了非 Team 的 `Root closeout`。现在两个分支均不指定整票或分片派发、强制并行、亲自接手或派后继。下表仅供回溯旧行为；原任务、提交、报告和结算历史不会被改写。

| 时点 | 行动 |
|---|---|
| 纳入开工 | 核对原票、硬前驱和验收条件，按配置持 T。准备一张原生整票任务，给出原票引用、目标分支、基线、独占树/写区、预算、验收标准与升级边界。已有同票先核对现行责任及已受理派发。 |
| 并行启动 | 独立就绪票同批 `subagent`，每人只取指定 `taskId`，首次委派即开工指令；旧负责人用 `send_message` 续接。成员 `list/get → claim(expected_revision) → 核实 owner`；已属本人不重复 claim。冲突重读，别人已领则停写并对账；已在 Lead 名下的存量票单独处理移交。 |
| 票内循环 | 负责人用自己的待办和原生委派拆分，助手不另占 T。必要的共享子任务由助手自领，只有 Lead 能改派。子树共用深度和容量；不可下派时自行做或串行。写范围只是提示，实际写入或续接前核目录、分支、基线和互斥写区。 |
| 回传与等待 | 助手用 `send_message` 把结果、证据和缺口交给直接委派者。跨票输入直接通知对方负责人，普通进展不逐条抄送 Lead。重查剩余条件：能自行补齐的前提也算工作；只剩等待时写明等什么、谁通知、何时恢复，正常结束本轮，不轮询。 |
| 例外处理 | 超出权限/预算、无法化解的共享冲突、需要真人选择或无独立路径的外部阻塞才升给 Lead。Lead 核对既有决定和当前负责人，按原策略提问或登记并定向回传。没有答复不视为许可；确无恢复路径的在办票才需核查，先看有无已受理工作，优先续原人。 |
| 交回与验收 | 候选含基线、提交、逐条验收证据、未决项和集成说明。仍由原负责人持 `in_progress` 并补做；Lead 可以不接管直接在合入获准目标并复验后 `complete`，按项目约定显式释放 T。就绪后继仍需派发或消息。技术上 owner 也能完成，所以这是工作约定，不是假设宿主禁止。 |

**完成标志：** 一次正常开工不再走「Lead 自领 → 成员等候 → 改派 → 再批准开工」；普通阶段结果不要求 Lead 发下一条指令。

### 3. 同步随包指南

[使用方项目可直接复制的规则](<TEAM_MODE_V2_PROJECT_RULES.md>)仅包含应合入项目 `AGENTS.md` 的段落。把旧的「root 逐步派工、成员等接管」限制在非 Team 模式，合并或替换已有 Team 段落，不要叠加两套调度规则。长期使用时提交到项目根目录，确认主会话启动目录和各活跃工作树都能读到；委派里写路径不会切换子会话初始目录。不要代改使用方文件。

实施时把规则正文放进随包 [CONTROLS.md](<../CONTROLS.md#team-project-rules>) 的可复制段落，保留锚点并更新首版说明；`docs/` 不随包，不能仅放链接。核对 [中文](<../README.zh-CN.md>)、[英文](<../README.md>) 入口。

**完成标志：** 项目约定、模型收到的三种职责与用户指南一致。不要把后续 P1/P2 写成当前能力。

<a id="p1"></a>

## P1 · 让 Lead 看见哪张票需要介入

P0 不依赖这些字段。先做定位，再做状态；不要把职责指导改成一套新的业务任务系统。以下为推荐落点，新增工具参数、持久表示和读取权限须在动手前按仓库约定定稿。

### 4. 明确关联，按票观察

- **关联只定位。** Lead 在拿到 `taskId` 和当前 T 代次后，显式关联 `(instance, workflowId, localTicketId, generation) ↔ (rootSessionId, taskId)`，一张在办票对应一个交付任务。允许先关联待领任务；当前负责人从板上取 `ownerId`，不复制成另一个可改派的字段。不能靠任务标题、代理名、目录、人数或历史归属猜配。无 T、未关联或读取不全仍可按 P0 工作。
- **建议入口：** 给 Lead 一个独立的关联/解除动作，与 `reserve/release/reacquire` 及 `mattpocock_assign` 分离。复用 [runtime-state.ts](<../src/controls/runtime-state.ts>) 的版本化写入与 [runtime.ts](<../src/runtime.ts>) 的实例串行/CAS。旧格式缺少关联字段时按无关联读，同一请求幂等，冲突重读；不改写旧票、不批量迁移。复核授权、根、T 代次、原生任务版本和唯一性；原生板与插件不共事务，迟到结果作废。切换、释放、重占、改派或失读不得沿用旧人的事实、报告或权限。
- **观测分两步。** 在 [host.ts](<../src/host.ts>) 的 `teamState` 复用已验证根的同一任务板投影，保留计算所需的最小字段；`ticketCloseoutAtCut` 结合可信当前运行身份。明确区分「负责人在跑」「已核实的助手在跑」「已派待核」「无可见运行」「未知」。一人多票、有其他下级或历史关联不等于每票在跑；证据不足保留 `unknown`。不把 `pendingDispatches=0` 当作原生收件箱为空。

**完成标志：** 即使 T/M/S 总数不变，换人或换代也能正确更新对应票；原生归属不会产生插件读写许可。

### 5. 本票说明、Lead 提醒与界面

- 负责人只需看到本票职责、当前已证状态及直接相关待处理项。需要受限能力时，优先提供一个窄的「本票状态/报告」入口，不开放通用记录或窗口工具。真实作者与本次归属由 Host 核实；涉及私有记录还须独立校验现行插件授权链。助手沿用原生消息。操作和自动投递都要重新核验，旧工具调用不能越权。
- 报告只记关键变化：`推进 / 等待 / 待集成`，等待附条件、通知人和恢复动作，候选附证据引用。程序运行事实与负责人报告分栏；缺报告不抹去运行事实，单凭空闲不能判定阻塞、交付或失联。已知负责人停轮且无可核实的后续承接时标「待核」，在 Lead 下一准入步骤提醒一次，不自动重派。
- 在 `facts`、`ownerActionKey` 中只将改变 Lead 下一步操作的差异用于日常调度提醒，避免仅因助手上/下线反复推全量快照；保留安全异常、授权变化、真实结算及必须收尾的事项，不吞宿主消息。按[消费契约](<CONSUMPTION.md#snapshot-delivery>)限量、去重、重验。
- [remote-contract.ts](<../src/controls/remote-contract.ts>)、`readInputProgress`、[client-input-progress.ts](<../src/client-input-progress.ts>)、[client.ts](<../src/client.ts>) 共用同一份可选投影。紧凑入口显示在办票、整票负责人、待核/等待/待集成；展开看逐票原因与运行证据。M（含助手）和 S 保留诊断，负责人按已关联整票的有效负责人去重。未知不填零，旧响应无新字段沿用 v1，切换时清旧展示、保留草稿。

**P1 接口定稿：** 隔离的 `mattpocock_team` 使用 `request`：
- `link {workflowId, localTicketId, generation, taskId, taskRevision}`；`unlink {taskId, generation, taskRevision, linkId}`，仅 Lead。关联写入现有 Runtime CAS 的可选 `teamLinks`；旧格式视为未关联，不重写原票。相同有效配对幂等，解绑只处理指定关联，不自动迁移或重放。
- `status {taskId}`；`report {taskId, linkId, generation, taskRevision, expectedReportRevision, report}`，仅当前实际直属负责人。状态回执提供更新所需的围栏，不暴露插件票据内容。报告为 `progress {summary}`、`waiting {condition, notifier, resume}` 或 `candidate {evidence}`；每字段为有界单行文本。仅保留当前报告，作者取当前会话，任务修订、Team 启用世代、票位代次或负责人变化后旧报告不可见。报告不是执行事实，也不自动完成或唤醒。
- 通过现有 Remote 读取给 Lead 提供摘要，不新增 Web 写接口；未关联或证据不足仍使用原生消息。工具声明不等于授予调用权，捕获的旧调用在执行时重新验证。

**完成标志：** Lead 能区分需要自己处理的例外和负责人正在处理的票；助手结束不制造新票或虚假停工。

<a id="p2"></a>

## P2 · 有证据再做，不作为 P0/P1 的依赖

- **资源**：先用派单里的预算和已有项目授权，普通同范围修复复验不逐次升级。若走查仍有共享构建争抢，再设计可核对的资源预留、归还和异常恢复；CPU、内存、数据库并发不从 S 或瞬时空闲推断。超预算、授权变更和独占冲突仍要协调。
- **异常续推**：先靠明确回传、同级接力、Lead 仅对异常续接原人。若仍有应推进却停轮的票，再单独核对宿主唤醒能力与用户授权。自动方案至少要有按任务/代次/负责人/事件去重、次数上限、停止开关、撤权/取消/真实等待即停止及送达不明时对账。不得冒充用户或成员发消息，不轮询整个代理树，不以 `in_progress` 无限唤醒。

**完成标志：** 记录是否仍有哪类缺口和可复现证据；没有新授权不启动后台执行器。

<a id="checks"></a>

## 最小验证：改现有用例，再走一次小场景

复用 [runtime-host.mjs](<../tests/fixtures/runtime-host.mjs>) 的 `mountedFixture` / `teamFixture`。优先改现有 `Team v1` 用例，改过的以 `Team v2` 开头；不为每条提示写快照测试。

| 阶段 | 用例 | 只抓这些行为 |
|---|---|---|
| P0 | [workspace-silent-host](<../tests/workspace-silent-host.test.mjs>) | 已授权普通 child → Team → 普通 → 协作 OFF。检查实际模型输入中直属与嵌套职责、原生消息保留；无全局指针/快照/工具，旧调用被拒；失根和 OFF 不残留。不要只测提示字符串生成器。 |
| P0 | [decision-interaction](<../tests/decision-interaction.test.mjs>) | 用内存原生板让 A 自领、C 并行，保留改派后只回传给现任的检查。替换强制接管的旧断言，取消正常交付前转给 root 的步骤。交候选后原 owner 不变、B 仍阻塞；Lead 验收完成后 B 可领，T 不自动释放。 |
| P1 | [ticket-closeout-dispatch](<../tests/ticket-closeout-dispatch.test.mjs>) | 同数换人、旧代次、助手结束、板失读；有证才关联，失效后旧作者不得再报，无意义变动不反复注入。 |
| P1 | [client-input-progress](<../tests/client-input-progress.test.mjs>) | 一位负责人、一位助手、另有一张待核票；紧凑与展开一致，不把 M 当负责人总数，旧响应和关 Team 不留旧详情。 |

在目标工作树依赖就绪后运行。若加载的是已构建产物，先重新构建；保持 `DSH_CONTROLS_HOST_ROOT` 指向匹配版本，不把跳过算作通过。

```bash
pnpm exec tsc -p tsconfig.json
pnpm exec tsc -p tsconfig.client.json --noEmit
node scripts/build-client.mjs --out lib/client.js --declaration
export DSH_CONTROLS_HOST_ROOT="${DSH_INSTALL_DIR:?请先指定 DSH 0.3.0-alpha.1 安装目录}"
node --test --test-concurrency=1 --test-name-pattern='Team v[12]|settings turn off collaboration|the admitted native settlement' \
  tests/workspace-silent-host.test.mjs tests/decision-interaction.test.mjs \
  tests/ticket-closeout-dispatch.test.mjs tests/client-input-progress.test.mjs
```

编写计划时，以上 `node --test` 筛选在 alpha.16 上实跑 **6 项通过，0 跳过**，只是旧行为基线。代码实施后检查 `git diff --check` 和生成物差异；干净候选按[仓库开发说明](<../README.zh-CN.md>)及 [verify-package.mjs](<../scripts/verify-package.mjs>) 做 `--prepack`、实际归档及配套校验。新增产物需同步包白名单，不放宽校验。没有干净候选或未测制品时如实留缺口，不自行发布。

**一次小走查：** A、C 独立，B 硬依赖 A。核对 A 的任务与首单都允许票内实施、验证和下派。检查 A **实际发起**助手委派（而非 Lead 给 A 配一个同级执行者），让助手找出一个可修复问题；A 结束当前轮后，由助手显式发结果给 A，A 修复并复验。C 有可用输入直接给 A。检查 A 的常规下一步指令来自 Lead 的次数应为 **0**，C 不等 A，A 交候选不解锁 B，最终验收后再派 B。若模拟人员动作，写明只验证了状态转换。只有另获许可在隔离会话运行真实模型，才能报告实际唤醒、遵循和并行效果。

**交接结果：** 写明完成的阶段、执行的检查、未验证项及仍需 Lead 介入的原因，回填[总清单](<IMPLEMENTATION_PLAN.md#team-v2-plan>)。

<a id="team-v2-results"></a>

## 实施结果（本地）

- P0 先完成并通过旧版定向组 6 项。P1 完成后定向组 **7/7**，覆盖原生认领、消息保序、授权隔离、撤权回放、改派、模式重开、票位换代和紧凑/展开 DOM。Host 与 Web 严格类型及构建通过。
- **三票模拟**：用安装版 DSH 的内存 Team 板，A 自领，C 独立自领；A 的步骤收到模拟助手和 C 的消息，不要求 Lead 代转或发普通下一步指令。A 交候选不解锁 B；最终由 Lead 完成后 B 可领，T 不自动释放。没有启动真实模型，未验证实际冷唤醒、模型执行/并行效果或登录态 Web。
- 运行状态只来自可核验的宿主事实。助手需要有现行、唯一的票内关联和可信父链，证据不足保持待核；报告不是运行证据。没有收到确认的消息与原生在途派发仍无法由插件完整观察。发生确实需要真人选择、跨票冲突、越界或最终验收时，仍由 Lead 介入。
- P2 未实施；不自动发送消息、唤醒、派工、分配机器资源或释放 T。无新 Remote 写入口，不改消费项目、现用 Profile 或发布版本。
- **冻结源码与制品**：`d544ee621648db9c40ced1b6eae5a9acfad386d2`，DSH `0.3.0-alpha.1`、Node `24.22.3`、pnpm `11.8.0`。完整源码套件首轮 1,791 通过、无失败；为原生导航和本地固定上游配置路径后补跑 56/56，覆盖首轮全部 47 个跳过项，合计覆盖 1,838 项。
- `--prepack` 与严格归档校验通过：78 个生成文件字节一致、vendor 未变，归档 183 个常规文件、714,347 B、SHA-256 `7939d24129ee69f20ebdeaf296d4136afd7ce94ba6efa992e1334de3aa6992ed`。对同一归档的 Host/Client 字节复跑定向组 **7/7**。默认 `pnpm pack` 会删除 `packageManager`，被严格校验拒绝；通过的是按仓库既有 `--skip-manifest-obfuscation` 路径生成的独立本地候选，不是现有 alpha.16 发布资产。

<a id="team-v2-alpha17-release"></a>

## alpha.17 发布与本机应用

- 预发布：[v0.24.0-alpha.17](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.17)，标签与发布时的 `main` 同指 `9ac43914592a0663aa1da9b6bc64b5bd28506779`；稳定 latest 保持 `v0.23.0`。未重写既有标签、未发布到 npm。
- 冻结源码与以同一归档为输入的回归各 **1,838/1,838**，零跳过、零失败。预打包和严格归档检查通过（78 个生成文件、183 个常规文件、vendor 未变）；DSH `0.3.0-alpha.1` 隔离 Headless 中，源码与归档的 stable/beta 注册结果逐字节一致，各 27 项 Skills。
- 五件发布资产的 GitHub 摘要一致，下载回验逐字节通过。`.tgz` 大小 **714,185 B**，SHA-256 `3d2ee45ef58d106fe565d41dae41c2072245e71bc489e27d0ee7beb59e2cda04`，pnpm `11.8.0`。
- 本机现有 DSH Web Profile 由官方管理器安装同一下载归档，返回 `application: applied`；bundle `0.24.0-alpha.17` 已启用，Host fiber 为 `active`，安装字节与归档一致。以已安装代码跑定向组 **8/8**；Web 继续返回预期的鉴权响应，配置补丁字节未变、未重启。没有登录态界面观察或真实模型验证。

<a id="team-v2-dispatch-review"></a>

## 派单复盘：为什么认领整票后只做了预检？

**现象。** 项目规则和成员职责已送达，成员能认领、完成检查并发回结果，却没有向下派出助手，也没有自行推进到整票候选。这里归纳的是调度模式，不公开原始会话或业务记录。

**断点在首单。** 共享任务虽名为整票，具体指令却把写区、助手预算和交付物限制为一次检查。旧规则允许“自行实施或拆派”，没有让 Lead 先确认负责人能否在下一步不等指令就继续。没有下派尝试，不可归因于宿主拒绝派工。另有续接消息未送达，不能用它解释此前的零下派。

**修正。** 同时检查共享任务和首条委派，分开列出负责人的范围、助手数量和验证预算。授权允许时，负责人把独立工作交给自己的助手；助手向其显式回传，由负责人继续修复、复验。只读预检仍可作为明确的局部任务，不能冒充整票授权。旧任务需要在真实权限内纠正，并向当前负责人说明替换了哪些指令；升级插件不会改写既有任务或消息。

**验收。** 以实际父子委派、回传后的后续工作和整票验收为准；参见[三票走查](<TEAM_MODE_V2_PLAN.md#checks>)。测试能验证提示投递和宿主状态转换，不能证明模型一定主动下派或消息一定唤醒。

<a id="team-v2-alpha18-release"></a>

## alpha.18 发布与本机应用

- [GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.18)以 `fe3946bde92ae3e904abdcd9919b142c0e07d708` 为冻结源码；`main` 与新 annotated tag 经非强制原子推送。稳定 `latest` 保持 `v0.23.0`。
- 冻结源码与绑定同一归档的回归各 **1,839/1,839**，零跳过、零失败。预打包与严格归档验证通过：78 项生成物字节一致，vendor 未变，归档 183 个常规文件，stable/beta 各 27 项 Skills，精确 DSH `0.3.0-alpha.1` 的隔离 Headless 中两渠道的源码与归档注册字节一致。
- GitHub 五件资产的大小与摘要一致，下载后逐字节比对并再次严格验包。归档 **715,244 B**，SHA-256 `9800cca5f151023c3c6a0ddd7fbba0cf21d39fa1b5fb6cb7ed6654f979d84b36`，pnpm `11.8.0`。
- 官方管理器用该下载归档升级现有 Web Profile，返回 `application: applied`；插件启用，Host 行为 `active`。已安装文件与归档一致，定向回归 **9/9**；pnpm 的 peer 提示未阻止升级或激活。相对于安装前即时基线，Profile 配置补丁未变，未重启。未验证原会话按新规则续跑，也未做登录态浏览器验证。
- 会话识别符和详细证据仅本机留存；公开仓库只收录上面的派单复盘。

## alpha.19 发布与本机应用

- [GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.19)与 [冷续接补研](<TEAM_COLD_REPLAY.md>)。`main` 与 annotated tag 原子推送，冻结提交 `8edb457c070f5d843fce623d38244f5eef9f6dcf`；稳定 latest 保留 `v0.23.0`。
- 精确 DSH `0.3.0-alpha.1`、Node `24.22.3`、pnpm `11.8.0`。源码和绑定归档完整回归分别 **1,839/1,839**，无跳过；Host/Web 严格类型、78 项生成物、锁定 vendor、双渠道隔离 Headless 通过（stable / beta 各 27 项，逐渠道注册结果相同）。
- 归档 **716,440 B**，SHA-256 `08b2aa8991b84d7753e2f5d99601678aa5cc43d3f00ea6bf48c7fa97ff5cb16c`；五项资产下载前后逐字节相同，GitHub API 摘要和长度均吻合，下载归档再验通过。
- 官方管理器将同一下载归档安装至现有 Web Profile，返回 `applied`，Host `active`；183 个文件逐字节一致，安装后定向组 **29/29**。相同的压缩 JSONL 原生冷读回归在升级前的 alpha.18 上 **4/4 失败**，安装后的 alpha.19 上 **4/4 通过**。pnpm 提示 peer 依赖检查，未阻止启用。服务未重启，配置与补丁摘要未变。未修改生产历史、未唤醒原成员、未验证登录态页面。
