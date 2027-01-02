# Migration · 迁移与回退

<a id="release-0381"></a>
## 0.38.0 → 0.38.1 · 会话日志顺序 / Session log ordering

原位升级，不需重选工作流或重建用途。若旧会话已因日志错序无法打开，先备份原件；升级只防止新错序，不修复旧记录。不要关闭宿主校验。

Upgrade in place. This prevents new out-of-order messages without changing workflow bindings or persistent uses. Back up any affected sessions before attempting recovery. The update does not repair existing logs.

<a id="release-038"></a>
## 0.37.0 → 0.38.0 · 一次绑定与分组日志 / On-demand mapping

原版 DSH 0.4.1-alpha.2。先保全配置和存储。既有普通绑定、旧调度参考、裁决目录和观察修订均保留。不要为升级重建项目原件。获权普通主会话用 `/workflows-mapping`，下一请求可用 `workflows_mapping`；核对后 `end`，后续业务不常驻。没有权限或同名冲突时核来源，不借其他会话。

需要按事件显示进度时，在文档映射中核原配置并选择「准备转为分组日志」；检查单一来源、分支、阶段和逐条暂停规则，预览原件再确认。[操作说明](CONTROLS.md#grouped-delivery)。来源标识、原文修订或已见节点不一致时拒绝；不自动解绑或清水位。不跟读其他角色文件。旧版本不能解释新绑定；回退前停写并保全升级后的结果，须使用升级前的完整一致备份和相应程序，核对差异后再启用，不能单换旧包或覆盖新事实。

Stock DSH 0.4.1-alpha.2 only. Preserve the whole profile and storage. Existing bindings, observations and decisions remain. Read the built-in `workflows-mapping` once for next-request access and close with `end`. Conversion from dispatch-only to grouped events is explicit and preserves the original document. Preview before confirming. Do not reset watermarks. An older binary cannot read new formats. Preserve later changes and reconcile them before restoring a complete matched backup, never just swap binaries.


<a id="release-037"></a>
## 0.36.1 → 0.37.0 · 按委派使用 Skill / Follow the assignment

仍限 DSH 0.4.1-alpha.2。升级前保存完整配置、存储与会话。**核对文档映射权限：** 已允许映射的普通主会话也可由 Agent 直接管理绑定，不再限于设置页。若不希望开放这项能力，请先关闭相应授权。解绑不修改原件，推荐采用仍需独立预授权。

DSH 0.4.1-alpha.2 only. Back up the profile, storage and sessions together. Review document mapping permissions before upgrading: existing grants also let agents in ordinary main sessions manage bindings. Disable the grant first if not wanted. Recommendation adoption still requires separate authorization.

移除 `workflows_role` 和 Host 的 `eventReminders`。升级时删掉相应的预设工具项和配置，去掉工作流中单独选岗的步骤。职责以委派为准，方法直接用 `skill` 加载。旧提示元数据不再生效，旧选择不再读写，也不转为持久用途。原生消息、持久 Skill、收件箱和文档映射沿用各自的权限。下文旧版说明仅适用于对应版本。

Remove the retired tool from preset lists and the option from Host configuration. Load Skills by name under the actual assignment. Old reminder metadata is ignored; stored choices are neither read nor migrated. Existing Skill uses, native messages, inbox and document mappings remain independent.

<a id="release-0361"></a>
## 0.36.0 → 0.36.1 · DSH 0.4.1-alpha.2

0.36.1 只支持 DSH 0.4.1-alpha.2。停写并备份后先升级宿主，再更新同名插件，无需卸载或设置版本豁免。暂留 alpha.1 的用户请保留 0.36.0。本次没有插件存储格式迁移。

After backing up the stopped profile, upgrade DSH first, then update the same bundle. Keep 0.36.0 on alpha.1. No version exemption, uninstall or plugin data conversion is required.

<a id="release-036"></a>
## 0.35.0 → 0.36.0 · 文档、来源和层级 / Documents, sources and depth

- 仍用原版 DSH 0.4.1-alpha.1。更新同名插件，保留已有快照、用途和映射。安装不替用户选择工作流，不转换项目原件；切换前保留原配置和旧包。若需回退，先核使用中的新来源和编辑事务；旧版不认识新增 YAML、任意文件名或控制册模式，须先在新版获权解除相关新绑定，或经批准恢复一致的更新前备份。不要手改存储。
- 设置中展开工作流详情看发行号、执行快照和发行清单。选择已有会话，在「本会话已加载的工作流」查已核得的胜出方法，不把工作区新版本套给固定旧版的会话。无实载凭据则显示不可核实。清单匹配指本次加载时，完整 `SHA256SUMS` 与包文件及 `VERSION` 一致，不是签名、许可或对今后工作副本的承诺。固定 Git 版可从已登记的提交和子树重核原发行，在执行投影完全匹配时恢复清单依据；不使用当前工作副本。未提供清单、超限、只有离线快照或缺少可核实依据时显示未核实；不能从版号猜来源。模型方法标题显示可得的版号，完整快照标识保留在内部和机器接口。
- [进度映射](CONTROLS.md#delivery-format)不改项目写权。创作助手区分有保护的原地编辑与独立 Git 发行：无工具时，须已证实路径、隔离和项目等价校验，不能绕过受保护编辑、拒绝或未知状态。

Use stock DSH 0.4.1-alpha.1. Upgrade the same bundle. For a selected live session, expand **Workflows loaded by this session** to distinguish its observed winning Skills and versions from the workspace selection. Without a matching observation the session evidence is unavailable; a saved binding is not a load. No workflow selection or project conversion is implied. Before downgrade, remove new unsupported mappings with authority in this version or restore a consistent pre-upgrade backup. Do not edit storage directly. A manifest match covers the files and version observed at load time, not authorship or authorization. A pinned Git release can be rechecked against its exact commit and subtree when the execution projection matches. Missing or unavailable evidence stays unverified; an offline snapshot does not require reopening the working copy. The authoring guide allows an independent Git release without the edit tool only with proven isolation and equivalent checks, never to bypass a refusal.

<a id="skill-continuity"></a>
## 0.34.0 → 0.35.0｜DSH 0.4.1-alpha.1 · Skill 接续 / Skill continuity

1. 获准停写后一起备份宿主、插件包、配置档、存储及会话。先切换宿主，再更新同一配置档的插件。0.35.0 只支持 `0.4.1-alpha.1`；留在 `0.4.0-rc.1` 的用户请保留 0.34.0。不要做版本豁免。
2. [新版会话模式](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.1-alpha.1/docs/upgrade-guide/v0.4.1-alpha.1/session-modes/guide.zh.md)：Web 默认智能体（`ptc`），传统模式为 `standard`。内置 Creator 已移除；无同名自定义声明时旧 `cordis` 转由 `standard` 处理。旧 `preset-cordis` 覆盖会被跳过。**续聊或恢复定时任务前先恢复并核实原工具限制。** 插件不修改自定义预设。
3. 核对当前加载器、实际目录及首次合格请求的正文。短暂缺少工具时先暂停依赖该方法的工作，恢复后核验原用途。已经失效的旧引用不会复活；仍需使用时重新选用、等待正文，勿重放结果未知的写入。旧 `access-revoked` 不是用户撤权证明。
4. 无需迁移业务原件或修改既有 Skill。若回退，停写后成套恢复升级前的宿主、插件和同一时点备份，不要将新写入的存储交给旧版。

Back up the host, plugin, profile, storage and sessions together before the cutover. Upgrade DSH first, then Workflows in the same profile. Keep 0.34.0 on DSH 0.4.0-rc.1. Web now defaults to PTC; legacy Creator sessions resolve to Standard unless customized. Old `preset-cordis` overrides are skipped. Restore and verify tool restrictions before resuming sessions or schedules. Verify actual Skill delivery after a temporary gap; reselect only closed uses still needed. No business data migration. Roll back the entire matched backup, not just the plugin.

<a id="management-cutover"></a>
## 0.33.0 → 0.34.0｜管理归用户，协作回原件 / User-managed mappings and policy

**一次切换，不清数据。** 仍只支持原版 DSH 0.4.0-rc.1。以下适用于同一配置档的全部会话，优先于后面的旧版步骤。更新插件不等于已完成交接。

1. **获权停写，先核原件。** 协调旧客户端、排队请求、原生运行和收件；保全可恢复的同版旧包、校验值、完整配置档、存储、会话、项目原件及切换点。由原授权人员核明真实委派、未交回事项、申请与原答复、Team 共享板与消息、未结回件及版本、裁决凭据与回执、在途清理回执。任何无法还原的事项先交原负责人核实，不猜已完、不重复派工。**改收件策略或会话授权前先按原权取回旧交付证据**；旧事实查阅权不能新授。
2. **同步改调用方。** 下表中九个名称均退出标准和 PTC，不提供别名、旧帮助、定位符或新授权。清理自有工作流中的调用约定、外部调用方和启动覆盖中的 `delegate` 选项；不改已发布版本、历史证据或 DSH 自身日志。协调后原位更新，按管理器回执处理，刷新同版 Host/Web，放弃旧表单并核对实际声明。
3. **原权逐项核对。** 保留已有合法绑定、修订、工作区继承与显式关闭。沿用旧策略序列化字段不代表退役开关仍生效；旧模型配置委托失效，不转成用户权或收件权。重读离线覆盖及冲突草稿，不重放旧写入。分别核文档、被动 T/S、收件路由与读办授权、待答题、推荐支持有效期、Skill 来源和活动用途。未绑定、未知与零不同。修订冲突、原件缺失、授权不明，停受影响动作并核实。

**One cutover, no purge.** Stock DSH 0.4.0-rc.1 only. This applies profile-wide and supersedes the historical steps below. Installation is not a handoff.

1. With permission, coordinate a write stop, queued calls, running work and inbox delivery. Preserve a consistent, recoverable old bundle and digest, full profile, storage, sessions, project originals and cutover point. Have authorized holders reconcile assignments, open returns, proposals and replies, native Team boards and messages, inbox versions, decision proofs and outstanding cleanup receipts. Unknown does not mean finished or safe to dispatch again. **Retrieve old delivery evidence before changing inbox policy or session grants**; legacy evidence access cannot be granted anew.
2. Retire the nine names below from both Standard and PTC callers, including workflow instructions. Remove `delegate` from startup overrides. No aliases, old help, locators or new grants. Leave released versions, old evidence and native logs intact. Update in place; follow the manager receipt, refresh matching Host/Web, discard stale forms and verify actual declarations.
3. Verify existing mappings, revisions, inherited settings and explicit refusals. Legacy serialized policy fields do not reactivate retired switches. Model configuration grants lapse without conversion. Recheck offline overrides and conflicting drafts rather than retrying old writes. Verify passive T/S, inbox routing and rights, pending decisions, authorization expiry, Skill sources and active uses separately. Missing, unknown and zero differ. Hold the affected action on conflict, missing originals or uncertain authority.

| 退出 / Retired | 当前边界 / Current boundary |
| --- | --- |
| `workflows_record`, `workflows_assign` | 读项目原件，不再按任务登记授权或自动投递旧身份。Read authorized originals; no task grants or identity feed. |
| `workflows_delegate`, `workflows_responsibility`, `workflows_team` | 用原生委派、消息和共享板；插件不再预留、关联或登记报告。Native delegation, messaging and boards remain. No plugin reservations, links or reports. |
| `workflows_audit` | 停止交付监督和额外模型请求；旧证据按原权查。No new supervision calls. Preserve restricted evidence, host safeguards and project review. |
| `workflows_controls`, `workflows_history` | 用户在设置中管理；不再自动补录旧副本。User-only settings and restricted history. No backfill or change to cleanup protections. Verify partial results before any further authorized cleanup. |
| `workflows_mapping` | [用户绑定 / User bindings](CONTROLS.md#delivery-map)，仅普通主会话，不再有 Team Lead 例外。[推荐支持 / Recommendation support](CONTROLS.md#recommendation) 仅 `workflows_recommendation` 的 `prepare`、`adopt`、`help`。No automatic adoption, renewal or retroactive eligibility. |

`workflows_inbox`、`workflows_skill_use`、`workflows_edit` 各按本身权限提供。旧权限、回件处置、撤权及确版回执不是新授权。/ These tools retain their individual eligibility rules. Past grants, dispositions, revocations and receipts do not authorize new actions.

<a id="document-handoff"></a>
### 集合交接 / Transfer a collection

同地交接优先沿用已核原件。必须换目录、物理根或分支时，在同一工作区停写，在「文档映射」核明完整旧集合，记下原目录及**集合观察修订**（不是题面、文件或绑定修订）。所有旧读者先解绑。另行核实新位置是同一集合的完整逐字节副本；填新路径、实际检出分支，保持集合 ID、布局和字段不变。勾「交接集合」，填「原目录」「原集合观察修订」，核对并确认绑定，回读一致才恢复写入。不搬文件、不交接权限、不续推荐授权。

Keep a verified source in place when possible. To move within one workspace, pause writes. In **Document mappings** verify the complete old collection and record its directory and **collection observation revision** (not question, file or binding revision). Unbind every old reader. Verify a byte-identical copy independently. Enter the new path and checked-out branch, preserving collection ID, layout and selectors. Select **Transfer collection**, supply **Previous directory** and **Previous collection revision**, review, confirm and verify readback before resuming. This does not move files, transfer rights or renew authorization.

**回退须另获授权。** 停写，保全并逐项核清切换后新增消息、工作、回执、原件、授权与撤权；只有确认可恢复且不丢失新事实才可按授权恢复旧包及其完整配套备份。不可用旧包直读新版存储、清库或复活旧权。

**Rollback requires separate authorization.** Stop writes and reconcile later messages, work, receipts, originals, grants and revocations first. Restore only a matched old bundle and complete backup when recovery is verified without losing new facts. Never run an old bundle on newer storage, clear data or revive old rights.

---

**以下仅为历史版本间迁移记录，不能按旧步骤操作当前版。Historical transitions only; do not use these old interfaces on the current version.**

<a id="source-identity"></a>
## 0.32.0 → 0.33.0｜撤掉身份登记 / No identity register

**先保全，不自动接权。** 获权停写，核对并备份同一时点的可信旧包、配置档、存储、会话、项目原件与在途凭据。先核业务写者、子代理授权、责任和 Team 关联。变更会影响当前配置档的所有会话；协调好调用方再升级。只支持原版 DSH 0.4.0-rc.1。

- 删除 `workflows_record` 的 `apply`（`put-workflow` / `put-task-reference`）和 Remote `applyInstrument`。保留查询、帮助、历史与原生运行观察。停止所有旧写入，不换通道补录。配置工作流库与此无关。
- 普通责任写入还需原行 `sourceToken` 作 `expectedSource`。只在确认来源和委派后按新契约重新填报，旧窗口先刷新。不要自动替换旧稿凭据。
- Ordinary responsibility writes require `expectedSource` from the row read before composing. Refresh old clients and recheck the source and delegation. Do not resubmit stale drafts.
- 既有绑定不需重建。新会话获权后直接[绑定交付原件](CONTROLS.md#delivery-map)。核 `workflowId`、批次、节点及可选别名；核实际父链、授权与来源健康后，按授权重新授予需要的访问并核原责任或 Team 关联。旧无来源指纹的任务授权、责任和 Team 关联不自动沿用。旧引用只供获权追溯；工具不可见、同名或来源失效不能视为授权、任务结束或可以重派。
- 业务原件、委派、工作树和停令不因安装、解绑或重绑而改变。未绑定或不能核源时，不得用无票路径规避限制。按管理器回执处理，保持 Host 和 Web 同版，刷新后核工具与原件。若仍有旧写入口，停用该路径并协调重启，不发起试写。

**Back up before changing consumers.** Coordinate a write stop and a consistent, recoverable copy of the old package, profile, storage, sessions, originals and in-flight evidence. This profile-wide update requires stock DSH 0.4.0-rc.1. Retire `workflows_record.apply` and Remote `applyInstrument` callers. Read-only lookups and native observation remain. No import, replay or automatic grant. Existing bindings stay in place. Verify the original, its mapped keys and aliases, the actual parent chain, duty holders and rights. Reauthorize necessary access and reconcile ordinary and Team links explicitly; old unbound identities are historical. No ticketless fallback. Follow the manager receipt, refresh matching Host/Web versions and check the tools without attempting retired writes.

**回退另行授权。** 停写并独立保全升级后新增的消息、委派、授权、回执、文档和变更。核保管、可恢复性和增量对账方案，另获明确授权后才可成套恢复匹配的旧包和完整备份；不可直接降版读取新存储。核清在途事项、原件与权限再复写。缺原件、冲突或权限不清就保留现场，不回退。

**Rollback needs separate explicit authority.** Stop writes, separately preserve and verify every post-upgrade change, including messages, delegations, grants, receipts and documents. Check custody, recoverability and reconciliation before seeking permission to restore the matched previous package and complete backup. Never point an old package at new storage. Reconcile originals, in-flight work and permissions before resuming writes. If evidence is missing, conflicting or authority unclear, do not roll back.

## 0.31.0 → 0.32.0｜并行槽位 / Parallel slots

升级前，保留可恢复的旧包和配套的配置档、存储、会话及项目原文备份。原位更新，不必重绑或改写交付事件。T 不再包含暂停节点，数字下降不代表已归还或获准派工。Host 和客户端使用同一版本，按管理器回执处理，刷新后核对实际入口。

Before upgrading, keep the previous package and verify that its matching profile, storage, sessions and project documents can be restored. Update in place without remapping or rewriting events. A lower T excludes paused nodes; it neither confirms return nor permits dispatch. Keep Host and client on the same version. Follow the manager receipt and verify the UI after refresh.

**回退不是升级的附带授权。** 先停写，另行保存并核对升级后新增的消息与回执、裁决、交付记录及其他变更，不得用旧备份覆盖唯一原件。确认保管人、可恢复性和增量对账方案后，另获明确授权，方可成套恢复匹配的旧版本和备份。核对新旧记录、在途事项和权限后再恢复写入。原件缺失、存在冲突或授权不明时，保留现场，不回退。

**Upgrade permission does not authorize rollback.** Stop writes first. Separately preserve and verify new messages, receipts, decisions, delivery records and other changes since the upgrade. Never overwrite the only originals with an older backup. Confirm custody, recoverability and a plan to reconcile changes. Obtain separate explicit authorization before restoring the matching previous version and its complete backup. Reconcile records, in-flight work and permissions before resuming writes. If originals are missing, evidence conflicts or authority is unclear, preserve the current state and do not roll back.

<a id="collection-cutover"></a>
## 0.30.0 → 0.31.0｜裁决集合 / Decision collections

既有单文件映射、原件、授权限制及回执继续保留。升级不转录、移动、解绑或开启新功能。可只升级插件，不换工作流。首次采用[集合](CONTROLS.md#decision-collection)前确定唯一写者、根、分支和正式切换点。停旧写，保全项目、会话、存储和配置，逐题核旧新 ID、历史、未决范围、原答与在途消息。只按授权切换，不双写双计，不把转录的旧题当作新题采用。

Existing single-file mappings stay intact; upgrading does not migrate data or switch workflows. Before a separately authorized cutover, stop writes and preserve the original files, profile, storage and sessions. Reconcile IDs, versions, outstanding questions, original answers and messages in flight. Use a single writer; never bind two active copies or treat an import as new consent.

**同一工作区迁移既有集合。** 换人不换位置时优先沿用核实的原件。必须换目录、物理根或分支时，先在旧位置用 `mapped` 核对完整集合，记下来源相对路径及观察修订，再由各获权会话逐一解绑旧映射。核实新位置是同一集合的完整副本，文件逐字节一致。用新的 `map` 请求，保留集合 ID、字段及布局，更换目标 `mapping.source` 和 `collection.branch`，在 `mapping` 外同级增加 `"handoff":{"source":"docs/decisions","revision":7}`（替换为刚核实的旧值），`expectedRevision` 仍取接收会话的配置修订。回读一致才恢复写入。权限、答复和责任不会自动转移。

**Moving a bound collection within the same workspace.** Keep the original location when possible. Stop the old writer, verify the final `mapped` source path and observation revision, detach every reader, then verify a byte-identical copy. Use `map` with the new location/branch and unchanged collection ID, layout and selectors. Supply `handoff` alongside `mapping` with the old source and revision as above. Use the receiving configuration revision for `expectedRevision`. Verify readback before resuming. No permission or assignment transfers automatically.

回退前停写、保全新增事实，另获授权恢复匹配的备份，勿用旧插件直接打开已写入集合的新存储。For rollback, stop writes and preserve new facts before an authorized restore of a matching backup. Do not open collection storage with an older plugin.

<a id="projection-cutover"></a>
## 0.29.2 → 0.30.0｜DSH 0.4.0-rc.1 · 切换到文档映射 / Document cutover

**安装不等于切换。** 本版保全旧数据，不把旧会话账变成新文档，也不再通过普通工具、历史、设置、提示或面板继续提供旧业务账。请先完成清点。以下步骤只适用于获准的操作者和写者。

1. **停写并定界。** 约定切换时点、唯一写者、工作区和主会话。升级前清点在途写者和未结回件、每个在办或暂停保位节点、未决题及部分答复、确版交互凭据和旧树保管人。保全原件与对应关系；停写后一起备份配置档、存储、会话、原包和项目文档，核验可恢复性。缺原件或有冲突，保留现场并先核清。
2. **按授权交接。** 转录或处置须另获授权。由指定写者核对真实委派、暂停引用与已核归还，核对每道原题、题面版本、答复来源和未决范围；历史预授权不作本次采用凭据。旧工具调用方先按下表迁移，不双写，不因升级删库、补占、代放、补答、清树或恢复停工。
3. **核对生效。** 按插件管理器回执应用同一配置档的版本，刷新 Web，重核工作区、工具和实际权限。旧「仅待裁决」配置不是新模式，也不授权扩大协作。按[示例](CONTROLS.md#delivery-map)分开检查并按需绑定交付和裁决来源。不要重新登记整批任务。换会话先核权、核源，不复制权限。
4. **对照后再切换。** 用原文逐项比对界面，特别核对保位、多个暂停仅解除一项、部分答复、未决原题、责任与收件；另核 Git 现场、保管和原生运行。未知不是零；旧接口仍能读写、原证未保全或交接未清不得宣称已切换。回退先停写并保全切换后新增数据，另获授权恢复同版完整备份；不可用旧包直接覆盖新版存储。

**旧映射的交接顺序。** 升级前逐个核对旧实例曾读到的交付版本。切换后先由各原会话获权核源，再交接或重绑。插件仅在原会话首次获权读取或操作时接续该实例的旧绑定，不扫描其他实例；未接续的旧水位不能由新会话证明。`delivery_workspace_*` 按来源和节保留版本、选择器及节点身份校验信息，解绑不重置。旧 v1 绑定沿用原暂停词，重绑须遵循新[暂停声明](CONTROLS.md#delivery-map)。

| 退役 / Retired | 0.30.0 |
|---|---|
| `workflows_window`（`reserve`, `release`, `reacquire`, `sync`）、`applyTicketWindow`、`window-ticket`、`pending-release`、`windows.T` | `workflows_mapping` 只管理映射与核源；交付进度和占用由 GUI 读原件派生。No lease, generation or availability query; read the delivery document. |
| `put-ticket`, `set-task-progress` | 原文单写。任务引用只供身份关联。Write progress only at source; register references only for identity. |
| `workflows_decision`, `put-decision`, `set-decision-view`, `adopt-decision-recommendation`、会话裁决读写 / session decision ledger | `kind: "decisions"` 映射裁决原文；无映射直接问。Map the decision document or ask directly. A verified adoption receipt is not another ledger. |
| `@lmgatex/dsh-workflows/controls` 存储与命令导出 / storage and command exports | 只保留策略解析、解析结果和错误类型；不通过内部路径恢复退役写口。Policy inspection and error handling only; internal paths are not public APIs. |
| `workflows_worktree`, `workflows_resource`, `worktree-binding`, `worktree-observation`, `resource`、`workflows_delegate` 树绑定 / tree binding | 工作流定责，按权限核 Git、目录与原生运行。Use the workflow and native tools; no plugin registry, probing or cleanup. |

**Installing does not complete the cutover.** Old data stays preserved, not imported as documents or served as a live ledger through ordinary tools, history, settings, prompts or panels. Only authorized operators and writers should proceed.

1. **Set a boundary and stop writes.** Identify the workspace, main session, cutover point and sole writer. Before upgrading, inventory in-flight writers, outstanding mail, active and blocked-held nodes, pending questions, partial answers, exact interaction receipts and worktree custodians. Keep the originals and links. Back up the profile, storage, sessions, old package and source documents together. Verify recovery and resolve discrepancies first.
2. **Reconcile with permission.** Transcription and disposal need separate approval. Verify assignments, holds and returns; check each original question, version, answer source and remaining scope. Earlier preauthorization is not proof of adoption. Migrate callers per the table. Do not dual-write, wipe data, reconcile by creating or releasing leases, answer by inference, clean trees or resume stopped work.
3. **Check activation.** Follow the plugin manager result for the same profile, reload Web and check workspace, tools and permissions. A legacy Decisions only setting neither selects a new mode nor grants wider access. [Check and bind](CONTROLS.md#delivery-map) each source separately as needed. Do not register every task. On handoff, verify sources and rights again; do not copy grants.
4. **Compare before switching.** Match the UI to the originals, including held nodes, one of several holds lifted, partial replies, open questions, responsibilities and inbox. Verify native execution, Git state and custody separately. Unknown is not zero. Do not claim cutover with old interfaces still accessible, missing evidence or an incomplete handoff. Before rollback, stop writes, preserve subsequent data and obtain approval to restore the complete matching backup. Never run the old package against newer storage.

**Legacy mapping handoff.** Inventory the delivery revision seen by each old instance before upgrading. Recheck each source in its authorized original session before handoff or rebinding. Only that instance’s first authorized read or mapping operation carries its legacy binding forward. A new session cannot attest to an unopened legacy watermark. `delivery_workspace_*` keeps revision, selector and node identity checks by source and section across detach. Existing v1 mappings keep legacy pause terms; rebind with the new [pause declarations](CONTROLS.md#delivery-map).

---

**以下仅为各旧版本的迁移记录，不能作为 0.30.0 的操作说明。 / Historical transitions only. Do not follow the steps below as 0.30.0 operating instructions.**

## 0.29.1 → 0.29.2｜DSH 0.4.0-rc.1

此版本调整输入区顺序，不改变数据格式、权限或占位。先备份配置、存储、会话和原包，原位更新并按插件管理器回执操作。回退前先停写并保全新增数据。

Update in place on the same host. No data migration or remapping is required. Back up first and follow the plugin manager’s application result.

## 0.29.0 → 0.29.1｜DSH 0.4.0-rc.1

无需迁移存储、重新绑定或调整 T。先备份配置、存储、会话和原包，原位更新。按管理器回执重启 DSH 或刷新 Web，避免新旧界面混用。文档合计未知时，新摘要另带各来源状态，旧客户端可能无法解析。回退前先停写、保全新增记录，再恢复原版本及配套备份。

No storage migration or remapping. Back up before updating in place. Follow the plugin manager’s restart or refresh instruction. Reload old clients: partial coverage can now include per-source status.

## 0.28.0 → 0.29.0｜同一宿主 DSH 0.4.0-rc.1

无需迁移存储、重绑交付文档或补占 T。停止相关编辑，成套保留原包、配置、存储、会话与项目文档。原位更新同一配置档，不先卸载。按插件管理器的应用结果刷新 Web 或重启，核对实际版本、工作区、编辑持有者和文档状态。未完成的受保护编辑不自动结束。

普通会话实际加载内置 `workflow-authoring` 后，下一次模型请求才提供编辑工具；只显示目录不算。专用创作会话首步可用。绑定、保存策略和历史清理的完整说明改由同一工具 `request.action=help` 按需提供。回退时先停写并保全新增记录，再恢复原包及配套备份；旧版不支持 `help`。

Same DSH 0.4.0-rc.1 host. No data migration, remapping or new T reservations are required. Back up the profile, storage, sessions and project documents before updating in place. Follow the plugin manager’s application result. Ordinary sessions must receive the built-in authoring Skill before the next step can offer editing. To roll back, preserve new work and restore the previous bundle with its matching backup.

## 0.27.1 → 0.28.0｜切换到 DSH 0.4.0-rc.1

1. 先在旧宿主停写，成套备份原版插件、配置档、存储、会话和工作区文件。在新版本确认成功前保留这份备份。
2. 先将宿主切至 **0.4.0-rc.1**，再把目标配置档中的 Workflows 更新至 **0.28.0**。切换间隙旧插件因版本不符而不加载，这是预期行为；不要申请版本豁免、卸载或清空数据。
3. 按宿主返回的应用结果操作。冷启动后确认插件版本、工作区绑定、当前 Skill 加载器、已有会话和交付数据。若原先停用则保留停用。设置导航重组不更改策略或替你保存草稿。

**回退：** 停写并保全更新后新增的数据，成套恢复旧宿主、旧插件和升级前备份，核对增量后再使用；不要在同一份活动存储上交替写入两个版本。

Back up the original profile, storage, sessions, workspaces and bundle together before changing hosts. Switch to DSH **0.4.0-rc.1**, then update Workflows to **0.28.0**. An older bundle being refused on the new host is expected. Do not grant an exemption. Follow the application result and verify the actual version and saved settings on a cold start. To roll back, preserve later changes and restore the complete prior set.

## 0.27.0 → 0.27.1｜同一宿主 DSH 0.4.0-alpha.2

无需迁移或补占。升级前停写并成套备份原包、配置档、存储、会话及项目文档。升级后核实实际加载版本，按[交付映射](CONTROLS.md#delivery-map)绑定主工作区内的交付文档。旧的手填进度不会自动变成绑定或宿主回执。T 是参考值，不能用来限制有效的显式同步，超位不自动归还。

**回退：** 0.27.0 不能读取 `.agents/worktrees/` 来源的绑定。不要在有新绑定的存储上直接降版或混写；停写，保全后续记录，成套恢复旧包和升级前备份，核对其后交付事实和宿主回执。

No migration or new reservation is needed. Stop writers and back up the bundle, profile, storage, sessions and project documents together. Check the active version before binding. Version 0.27.0 cannot read worktree bindings under `.agents/worktrees/`; do not downgrade in place. Preserve later work, restore the matching backup and reconcile later changes.

## 0.26.0 → 0.27.0｜同一宿主 DSH 0.4.0-alpha.2

升级前停写，一并备份完整配置档、存储、会话和原插件包。沿用同一版宿主，安装核验过的 0.27.0 归档，按插件管理器提示操作。无需迁移旧记录。升级不会自动指定创作会话，也不把现有会话改为创作模式。工作区绑定、跟随或固定选择、创作助手开关、持久用途、协作记录和编辑事务保持原状。

[一次性指定](README.zh-CN.md#authoring-session)只影响目标工作区的下一个全新顶级会话。等待时可取消。创建成功即用完，已命中的会话重开仍按创作模式运行。要按原工作流执行，另开普通会话，不要关闭工作区持久化或清空旧记录。

**回退：** 0.26.0 不识别待用指定和已命中的会话，不能继续保证创作隔离。不要混写或原地换回旧包。先停写，另存升级后的新稿和未结事项；成套恢复同一备份截点的旧包、配置、存储及会话，单独核对之后的变更。

Stop writers and back up the complete profile, storage, sessions and original bundle together. Keep DSH 0.4.0-alpha.2 and install the verified 0.27.0 archive. No data conversion or automatic designation. Existing sessions, bindings, assistant settings, active uses, collaboration records and edit transactions stay intact.

[Designating the next session](README.md#authoring-session) is optional. Cancel while pending; after creation, open a separate ordinary session to run the workflow. Version 0.26.0 cannot honor pending designations or isolate authoring sessions. Never mix writers or downgrade in place. Stop writers, preserve later drafts and outstanding work separately, restore the old bundle and matching backup together, then reconcile subsequent changes.

## 0.25.1 → 0.26.0｜DSH 0.4.0-alpha.2

先停写，备份整个配置档、存储、会话以及项目原文。在副本中把宿主切到确切的 alpha.2，再安装 0.26.0 的已核实归档。旧插件被版本门禁拒绝是预期结果，勿加豁免。原有票、柄、代次、授权和书签无需迁移或补占。旧设置没有 `windows.injectT` 时不注入，按需在工作区单独启用。绑定项目文档是独立的可选步骤，不能由旧标记猜测当前占位。

首次写入新工作区字段后旧版的严格策略读取器可能拒绝。映射绑定和读取水位另存，旧版不懂该信息。不要并行写入、删除字段或把撤销映射当作降级。回退时先停写、单独保管新数据和未结事项，恢复同一备份截点的 0.25.1、alpha.1、配置及数据，并核对备份之后的差异。

Stop writers and back up the complete profile, storage, sessions and project sources. Switch to the exact alpha.2 host and verified new archive together. No conversion of existing identities or leases. T injection defaults to off. Old readers do not know the new workspace field or map watermarks; restore the prior host, package and consistent backup as a unit. Preserve later changes separately, never mix writers.

## 0.25.0 → 0.25.1｜DSH 0.4.0-alpha.1

无需迁移。旧柄、占位、授权、书签及回执原样保留，不重登、不重派、不清提示账。短双段码在合格 L1 中可见，包括同形旧柄。回退至 0.25.0 前先停全部写者、保留完整同截点备份并核对未办；不要混写。更早版本仍受下述限制。

No data conversion. Existing short pairs can now appear in eligible reminders. Keep the original mapping and outstanding obligations. Stop writers and back up a consistent snapshot before reverting to 0.25.0; never mix versions.

## 0.24.0 → 0.25.0｜DSH 0.4.0-alpha.1 不变

停止同一存储的所有写者，备份整个 Profile、会话与存储的一致副本，先在隔离副本核对旧收件、授权和操作回执。无需清空或重放未办。只读旧记录不会回填逻辑轮次；旧 `list`、`update` 仍可用。自动归档默认关闭，不能从旧已办记录倒推轮次。

**回退边界 / Rollback.** 新书签、批次和自动授权写入原交付文档的严格扩展与操作回执，旧版不能解析这些记录。禁止混合写入。首次使用前保留完整备份；回退先停全部写者，另存新状态，核对备份后成套恢复旧版和同一截点的数据。不得删字段降级，不把备份之后的新信和处置当作已恢复。若无法接受丢失这些变更，请保持新版并先核对差额。关闭自动归档不会撤销历史。

Back up profile, sessions and storage together with writers stopped. The old reader rejects extended delivery rows. Never mix writers. To downgrade, retain new data separately and restore the old package and the complete matching backup together. Reconcile later arrivals and actions separately.

交付记录仍以 16 MiB 为普通写入上限。每个归档原件预留三份 8 KiB 预算，分别用于整批预览、独立单件预览和恢复确认；已有可用预览时从批次历史继续，不要重复预览。自动归档另留一份停用预算。容量不足时拒绝新写入，不清除审计记录。权限变更后旧批次可能不可见，按当前授权筛选可见归档并重新预览。

## 0.23.0 → 0.24.0｜同一宿主 DSH 0.4.0-alpha.1

- 升级前停写并一致备份完整 Profile、存储、会话、原版插件及其校验值。保持单 Host 写，使用核验过的发行包，按管理器回执安排重启。无需清库或重新选择仍有效的用途；保留旧版本登记直到有关会话完成换版。
- 新增工作流库来源时，绑定存储会写入私有登记代次，删除再登记不会继承旧用途。升级前已发生且旧摘要相同的注销重登无法事后区分；对此类来源应在切版前结束相关用途、清除提醒并重新确认。
- 首次自动换版将相应用途行升至 v3。回选工作流版本不降级存储。**旧插件不能读取新登记字段或 v3 用途**；如需回退插件，停写并恢复升级前的一整套副本，不直接覆盖或混写。升级后的新数据不会随旧备份恢复。
- Back up the full profile, storage and sessions together before upgrading. Newly registered library sources write private registration generations; automatic refresh writes v3 use records. Older versions cannot read either. Restore the matching pre-upgrade snapshot to downgrade. Reconfirm any IDs removed and reused at the same location before upgrading: legacy records cannot distinguish those registrations.

## 0.22.0 → 0.23.0｜DSH 0.4.0-alpha.1 only

1. 在启动新宿主前，获准停写并保全旧版宿主、插件及校验值、完整配置档、会话日志、存储（含 workspace、schedule 或对应数据库）的一致副本。宿主会将工作区和计划存储升级至 v3；旧版不识别新结构或 `environment/change` 事件。回退须停写并一起恢复旧版与升级前副本，升级后新增内容不能直接带回。
2. 在新版 Web 上安装已核验的 0.23.0 归档；不要豁免旧包。保持单 Host 写，按管理器回执安排安全重启、刷新客户端，核对实际版本、预设与会话。检查原有授权、拒绝、绑定与待裁决；不要清库或先卸载。
3. 新主会话按宿主登记的工作区 ID 首绑，不按同名、同目录或当前 cwd 推断；已有控制区和受管子会话的归属沿用旧约定。单根工作流取默认环境主目录，缺失不改用次目录。变更目录顺序后复核来源与访问权限；环境目录不是授权。运行中重排目录不替换父子共享的相对来源快照；原目录被移除或不可用时停止提供。待全部空闲再切换。

DSH 可能先创建会话再登记所属工作区。首轮尚未核准时，工作区工具须等后续捕获。新版宿主可在压缩检查点中引用之前的工具结果；撤权阻止重新供应，不会擦除历史引文。

**English.** Before first launch, stop writes and take a consistent backup of the old runtime, verified plugin, profile, sessions and storage. Workspace and schedule v3 and `environment/change` events are not backward compatible. Roll back the entire set together; later writes will not carry back. Use the new Web manager to update without uninstalling or exempting the old bundle. Keep one writer; follow restart instructions, refresh clients and verify versions, presets, grants, refusals and bindings. New owners need registered workspace membership, not a matching name or cwd. Retained control IDs and managed lineage stay authoritative. Only the primary directory supplies the workflow root. Recheck sources after reordering directories; membership is not a file grant. If attachment follows Agent creation, workspace tools may first appear on a later capture. Revoking access stops new supply, not native quotations of earlier results in checkpoints. Reordering directories does not replace a running family’s relative-source snapshot. Removing or losing access to its original directory stops supply. The new root takes effect once the family is idle.

## 0.21.0 → 0.22.0｜交付策略与会话例外 · Delivery policy and session exceptions

1. **升级前**：原版 DSH Web `0.3.0-rc.4`，每个配置档只允许一个 Host 写入。若需回退，先获准停写，保全同一时点的旧包及校验值、完整配置档、配置、存储和会话，在隔离环境验证可恢复。按管理器提示更新并刷新客户端，核对实际版本；不混用旧页面和新 Host。
2. **核对旧态**：升级不把某次会话的授权推广到项目。原显式开关、授权、拒绝、角色和提醒保留；已有明确会话设置按例外处理，含关闭。检查工作区和会话绑定、接管来源、原件处置及证据，不要清库重建。未另配交付授权时仍按原接管规则判断。
3. **需要复用时**：在[责任与交付](CONTROLS.md#session-delivery)单独确认全局默认或工作区覆盖。要让旧例外跟随，逐个明确恢复继承并保存。各会话从自己的核权切点起执行，不补授过去无权读取的原文，不改在途投递。检查角色、实际工具和投递状态；不要用预设代替授权。
4. **存储**：`workflows_inbox_config` 域新增 `delivery` 键，全局和工作区共用该策略文档的修订；原接管 `state` 键与修订独立不变。`workflows_delivery` 的 `records` 保留会话边界和证据，以 `grant.inherited` 区别继承与例外。恢复继承产生新修订。不同键和域不一起提交，冲突或断线后逐项重读。摘要宽窄偏好仅在浏览器，不随配置档迁移。
5. **回退**：只退回原生投递就关闭工作区接管；撤权另查有效策略和各级例外。不要直接换旧包：旧版无法处理含新字段的交付行。必须降级时另获授权，停写、保全后续变更和在途证据，用升级前配套备份整体隔离恢复。重核权限、撤权、未结件和处置差异后再决定是否启用，勿覆盖现场或自动恢复旧授权。

**English.** Use one Host writer per DSH Web `0.3.0-rc.4` profile. Reload clients and check the running version. Verify explicit choices (including refusals), role grants, workflow bindings, original dispositions and evidence. Existing explicit session choices remain exceptions. To share a policy, confirm the whole grant in **Responsibility & delivery**, then explicitly restore inheritance and save in each exception that should follow. Each session keeps its own cutover; no retroactive access or rerouting in flight.

The new `delivery` key in `workflows_inbox_config` shares one revision across global and workspace delivery policies, independent of inbox `state`. Session records in `workflows_delivery` distinguish inheritance via `grant.inherited`. Recheck each save separately after conflicts or disconnects. Summary preferences stay in the browser. Turn off takeover for native delivery; review permissions separately. **Never run the old bundle on updated records.** For a downgrade path, obtain permission to pause writes before upgrading and verify an isolated restore of the matching bundle, digest, full profile, configuration, storage and sessions. Before any authorized rollback, stop writes, preserve later changes and reconcile grants, revocations and outstanding returns against that backup. Do not overwrite live data.

## 0.20.0 → 0.21.0｜会话交付记录和方法回执

1. 先停止旧写者，保全匹配的整包、配置与存储。只允许一个 Host 写该 Profile，不跨进程混用版本。新版读取交付域 schema 1 不改写；每个实例第一次实际保存（包括运行观察或提示见证）在同一 CAS 内写 schema 2，保留授权、关闭代次、收件处置、报告和原操作号。未登记的申请与送达为未知；不从旧信推导批准或签收。损坏或未知格式拒绝使用，不清空重建。
2. 原授权不增加 `propose`、`decide`、`delivery`、`inquire`。按[会话授权](CONTROLS.md#session-delivery)逐项核对；旧客户端或能力不明时保留原渠道。只有消费方本人可以报告复验，操作员不能代验。旧操作员和协调者共用作者引用，因此旧记录即使作者、消费方都为协调者且写着 `passed`，也仍待核；升级不会补造本人标记。原报告保留，仍在原有效槽的协调者本人可用新证据复验。旧异人记录显示 `legacy-review` 时，按[原断言在原任务记录正式处置依据](CONTROLS.md#session-delivery)，需要另报时在本人有效槽引用该依据；不跨槽核销。原操作按原号原参及当前权限核对。可明确归属成员本人的旧复验仍有效。旧供方运行不再单独算有效等待。用途账本不迁移；新 `body` 只描述当次请求。
3. 需要停用时先退回原生收件、关闭相关授权，保留新域和原票源。旧版不能读取 schema 2；不得让旧写者覆盖任何已升级记录。必须降级时先停写、保存后续变更并核对所有在途项，另获授权后从对应旧版备份整体恢复，不能只换包。

## 0.19.0 → 0.20.0｜保留原设置和用途

直接更新插件，不重置 Profile。升级本身不切换加载器或 Inbox，也不重开已结束的用途。未设置回收偏好时为智能·均衡；旧文无法证实适用期时沿用安全撤文。回收不是撤权。旧版不能识别新回收字段、带退出位置的记录或清退标记。升级前保留经核准的设置和存储备份；需要回退时先停止写入并保全升级后的变更，按授权从匹配旧版的备份恢复，避免丢失新数据。只换回旧包或删除设置不能恢复旧格式。

## 0.18.x → 0.19.0｜长会话与重复正文

直接升级，不新增业务存储、不迁移原件或改变既有工作区授权。整包原先停用时，用管理器安装并明确保持停用（`enabled: false`）；之后另行启用。Web 加载器仍按启动选择生效，工作区收件开关仍动态生效。切换时在途件遵循首次入队的路线。

`list` 无参数的含义不变。新增的 `excludeVersions` 只用于已核原件；回退旧工具前移除该参数。性能索引仅在进程内，重启后自动重建，不能当作读取凭证。遇到重复结果的折叠提示时核对实际在场的原文；没有全文就重读。降级仍按下方备份与恢复约束执行，不直接覆盖旧数据。

## 0.18.0 → 0.18.1｜收件箱状态

直接更新并刷新插件设置页。仅增加状态展示，不迁移存储、不重设开关或授权。收件箱设置无需重启；Skill 加载器的重启规则不变。

## 0.17.0 → 0.18.0｜先核旧件，再按工作区切换

**升级本身不开收件箱接管。** 0.17.0 的交付跟踪是会话授权，不是工作区选择。新的 `workflows_inbox_config` 独立于协作策略、Skill 加载器和原有 `workflows_delivery`。全局初始关，工作区未覆盖即继承。收件箱开启后，合格主会话的协调者默认可读取、处置本会话直属回件，新件以短通知进入模型，原生唤醒不变。

1. **核对版本。** 原版 DSH Web `0.3.0-rc.4`，同一配置档只用同版 Host、Client 和工具。按下方备份约定处理，获准后使用已核验的目标包；不要覆盖旧包、先卸载或清库。按管理器回执处理，必要时另行安排安全重启，刷新旧页面。检查实际版本、[收件箱入口](CONTROLS.md#session-delivery)和本步工具，不把安装回执当作新版本已运行。
2. **在原主会话复核。** 对照原生消息 ID、接收顺序和版本，核旧授权区间、手动接回件、当前／待选／已办处置、责任与例外。核原任务引用、T 代次、委派和持续用途，不重建同名会话代替。保留既有明确授权和撤权；操作员看原文、代办与成员权限不随接管增加。旧授权缺协调者原文或处置权时，先由用户核对需要，不要靠重开工作区覆盖。存储或身份不可核时停下查明，不能当空库初始化。
3. **按需试一个工作区。** 在「收件箱」中核对目标工作区，选「开」并保存工作区设置。要跟随全局就选「继承全局」；只想试本区，不要改全局。重读配置来源和未生效原因，再看「会话授权、责任与提醒」中的「本会话新件」。新主会话沿用，已有主会话在下一安全边界开始接管新件，不改道在途件，不补投历史。完整协作、普通模式、完整记录工具和实际读办权限仍须满足。
4. **处理异常。** 已持久化的取消不复活；未落盘的取消可能由 DSH 按原 ID 退回。入步后异常中断、交接不明的件保留原件引用；下次合格的原生工作请求提示待核，不另唤醒。核对原生记录和 `delivery=uncertain`，不要重发或直接标已办。模型处置未确认时用原调用者、原操作号和原参数对账；已取得处置回执而刷新失败时只重读。

**通常只需切回原生投递，不建议直接降级。** 工作区显式选「关」并保存，重读确认。只关全局不能覆盖已显式开启的工作区；改 L0、切回原生 Skill 加载器也不关收件箱。原权限下仍可找回已接管未结件。另行撤销会话读权才会阻止继续取文，不抹去已进入历史的内容。旧版未必能读新增接管区间或解释短通知；若确需回到旧版，先停写核对新增与在途工作，仅在另获授权且有同一停写点完整升级前备份时，按下方约定恢复配套旧包和配置档，不能让旧包直接写新库。

## 0.16.0 → 0.17.0｜先核当前模块，再按需接续

1. 原版 DSH Web `0.3.0-rc.4`，同一配置档只安装一次已核验的新版发行附件。不要卸载旧包、覆盖旧归档、重写预设或清空会话。`applied` 是管理器回执；同进程包信息或已装配预设仍可能保留旧版。刷新页面核对新设置和当前加载器；若需重启，由操作者在安全点另行安排。不要用反复安装代替核对。
2. 不改工作流订阅、绑定、加载器、现行工具策略或持久化用途。先在同一会话重查原引用、T 代次、委派、裁决和有效方法；原来已授权的记录不等于已建立新版责任关联。确认插件已可用后再由维护者手动切换工作流。
3. [交付跟踪与收件](CONTROLS.md#session-delivery)使用独立的 `workflows_delivery` 域，默认关闭。只在要接续的主会话确认授权，逐项核对仍然在办的责任。按原生消息 ID 选入可信未结旧件，其他历史仍走原渠道。切换、分叉、同名重建都不授予新权。
4. 退回仅观察选 L0；停止新效果则关闭会话授权。先核已提交的处置，保留原生投递、证据及未结项。不降级包、不清库；若需停写、备份或恢复，另按下方单宿主约定办理。

## 0.15.0 → 0.16.0｜先分清退回加载器和降级包

**安装和升级**：原版 DSH `0.3.0-rc.4`，按[安装说明](README.zh-CN.md#安装)核对目标 Web Profile、当前包名及归档散列。只从旧 Matt Pocock 适配器迁移时才先停用 `@lmgatex/dsh-mattpocock-skills`，避免两套来源重名。`@lmgatex/dsh-workflows` 同包升级不以停用或卸载为前置。检查 `skill` 和 `workflows_skill_use` 的权限与审批均覆盖；不支持只限制其一就认定已限制持续选用。

**默认向前升级**：正常退回只需切回原生加载器，不依赖降级。经授权按目标 Profile 的升级与备份约定处理，不自动停服、复制在用资料或重启。**若必须保留降级可能**，先另获停写及完整备份授权，保留同一停写点的旧包、摘要和完整 Profile（配置、存储、会话及相关资料），并用独立副本验证可读；条件不齐先停该升级。存储只允许单宿主写入。

**已选中的本地归档**：保留版本化文件，不要覆盖原路径。rc.4 Web 可在插件管理器直接安装不同路径的新 `.tgz`，也可按 README 走 `dsh plugin --profile web add`。不要同时执行两条路径。相同路径、普通目录或注册表规格可能被识别为已安装；遇 `already-installed` 应先核对包名、版本和来源，不要擅自移除。按实际回执区分已应用、需重启和失败；失败不要假定旧版仍生效。核对安装版本、启用状态和实际加载器，按需获准重启并刷新旧客户端。不要改动宿主或手填预设。

**首次使用**：默认原生，持久化策略未写入时允许。原工作流、个人提醒和显式用途不因安装自动改选；在原会话查 `list` 和 `operation`，下一步按当前来源、版本、权限和预算复核。策略新增 `skills.persistentUse`，旧稀疏配置仍可读；当前保存完整意图用 `policyVersion:2`（不写入策略快照）。用途仍在原域，旧行只读时不转写；首次实际追加（含结束或失效）保留原历史前缀，写 `schemaVersion:2` 和 `legacyRevision`。损坏或来源未知不视为空库。

**只退回原生**：保留新版插件和原资料，按[加载器指南](docs/workflow-guide.md#temporary-uses)取消接管、确认影响、保存，获准重启后逐项核实。原生 `skill` 不传 `mode`。旧用途不因此结束；需要停止持续供应时逐项 `end`，或按工作区禁止持久化并复核清退与下步撤文。卸载或禁用插件不等于结束用途，也不能撤销已发送内容。

**必须降级**：0.15.0 不能解析新策略叶或新版用途行，即使已删覆盖或活动数降到六项以内也不要据此判断可回读。不要直接装旧包、删域或改版本号。先保存升级后工作，另行获准后只在隔离副本用匹配的旧包和升级前完整备份预演；核实设置、工作区、会话、操作号、用途及撤权，不能将备份里的旧引用当成新授权。备份之后的操作会缺失，过期或已结束的用途可能仍在旧副本中；先隔离、逐项核准处置，不能覆盖现用资料或自动恢复权限。没有匹配备份就保留新版、退回原生。

**English.** On DSH `0.3.0-rc.4`, the normal path is a forward-only upgrade. It needs no automatic service stop, live profile copy or restart. If a downgrade path is required, first obtain separate permission to pause writes and back up the complete old profile, settings, storage and sessions at that point with the matching bundle and digest. Verify an isolated restore before proceeding. Keep one writer. Cover both tools in access and approval rules. For a local tarball, keep the old file and install the new version from a different path, once. Check the actual result, active bundle and preset status. Do not assume a failed update leaves the old package running. Reload clients. Native remains the default. Persistence is allowed by default; existing uses are rechecked, not grants. Submit complete policy intent with `policyVersion:2`. The first append upgrades that session’s use row in place, preserving its old prefix.

To revert the loader, keep 0.16.0, clear and save the option after reviewing its impact, then restart when authorized and verify native per preset. End uses by ID or revoke persistence separately. **Do not install 0.15.0 over new data.** It rejects new policy fields and versioned use rows. Preserve later work; only rehearse an authorized downgrade in isolation with a matched complete pre-upgrade backup. Later changes may be missing and obsolete references may appear active. Recheck permissions and closures before use. Never overwrite live data or restore grants automatically.

## 0.14.2 → 0.15.0

**权限提示：`workflows_skill_use` 是独立工具。** 按工具名限制 `skill` 的部署须同时覆盖新入口。未覆盖它的第三方动态审批组合不适用。目录可见不授予执行权限。

**Access policy: `workflows_skill_use` is a separate tool.** If you restrict `skill` by name, cover both tools. Third-party dynamic approval policies that do not cover the new entry are unsupported. Visibility is not execution permission.

宿主仍为 DSH `0.3.0-rc.4`。先保留原兼容包、摘要及目标 Profile 设置与存储备份。新域 `workflows_skill_uses` 只记录显式用途及变更，不迁移既有会话或覆盖本人职责。回退前逐项结束，确认后续插件区已撤文，保存新增工作并等任务空闲。用插件管理器恢复核准的旧整包和配套备份，不能混装或清库。旧版不会管理新域或撤回已有正文，再升级时须核对保留记录。

Stay on DSH `0.3.0-rc.4`. Keep the compatible old archive, digest, settings and storage backup. The new private domain requires no migration. End all temporary uses, verify withdrawal on the next work step, preserve new work and wait for idle before rolling back the whole bundle with its matching backup. The old version cannot manage new references or remove their history. Recheck retained uses on re-upgrade.

## 0.14.1 → 0.14.2

继续使用 DSH `0.3.0-rc.4`，无需数据迁移。只调整模型看到的推荐回执和恢复提示。用户设置、真实人工答复和持久采纳记录保持原样；旧会话已经记录的工具结果或摘要不追溯改写。安装和回退均先结束在途操作并备份目标 Profile。

Stay on DSH `0.3.0-rc.4`; no data migration is needed. The update changes the model-facing recommendation receipts and recovery hints, not stored choices or settings. Existing tool results and summaries in conversation history are not rewritten.

## 0.14.0 → 0.14.1

先结束在途任务并备份 Profile 和插件存储。Workflows `0.14.1` 仅支持 DSH `0.3.0-rc.4`，不需要插件数据迁移，不要使用版本豁免。仍使用 `rc.2` 或需要回退时，保留或恢复配套的 Workflows `0.14.0` 与升级前备份。

Finish in-flight tasks and back up the profile and plugin storage. Workflows `0.14.1` requires DSH `0.3.0-rc.4` and does not require a plugin data migration. Do not use compatibility exemptions. For `rc.2` or a rollback to `rc.2`, use Workflows `0.14.0` and the matching pre-upgrade backup.

## 0.13.0 → 0.14.0

仍使用 DSH 0.3.0-rc.2。默认不增加提示，沿用原绑定与已选方法。确需事件提示才开启 `eventReminders` 并使用声明了提示的入口。回退前关闭该选项；选回受支持的工作流版本。旧版不会生成新提示，不保证清除旧会话里已记录的事件提示。

Stay on DSH 0.3.0-rc.2. Existing bindings and personal selections remain subject to their usual validity checks. Event hints are opt-in. Before downgrading disable `eventReminders` and use a compatible workflow; the older plugin generates no new hints and may retain previously logged hints in session history.

## 0.12.1 → 0.13.0

宿主仍为 DSH 0.3.0-rc.2。升级前备份 Profile 和插件存储。普通与 Team 模式都不再规定派工步骤，原有版本绑定保持不变。仅明确选用时新增本会话的工作方法引用，清除后保留防陈旧修订。要回退，请先清除已选提示，保留新工作成果并恢复配套版本与升级前备份；旧版不会处理新指导的历史回放。

Stay on DSH 0.3.0-rc.2. Back up the profile and plugin storage. Dispatch rules now belong to the workflow, not the collaboration instrument. Existing workflow bindings stay intact. Personal guidance is opt-in; clearing it retains a revision to reject stale requests. Before downgrading, clear active reminders, preserve newer work and restore matching backups. Older plugins cannot reconcile the new reminders in history.

## 0.7.0 → 0.8.0

仍使用 DSH 0.3.0-rc.2。若自维护的创作说明要求每轮逐文件查询，请改为首次写入前对整个编辑范围调用 `prepare`。`resolve` 仍可用于只读诊断。回退到 0.7 时请同步恢复旧版创作说明，旧版不支持 `prepare`。

Stay on DSH 0.3.0-rc.2. If your own authoring instructions require a per-file check each turn, switch to `prepare` for the whole editing scope before the first write. Keep `resolve` for read-only diagnostics. Restore the previous instructions if you downgrade to 0.7, which lacks `prepare`.

## 0.6.0 → 0.7.0

保持 DSH 0.3.0-rc.2，先备份配置与插件存储。旧设置默认不提供创作助手，不迁移已有来源和编辑事务。切换助手会写入新版绑定文档字段；旧版严格解析器不认识该字段。回退请同时恢复匹配的旧版存储备份，先另存升级后的工作成果。

Stay on DSH 0.3.0-rc.2. Existing workspaces default to off. Back up settings and plugin storage before upgrading. After toggling the assistant, a downgrade requires restoring matching old storage; preserve later work separately.

DSH Workflows is separate from the original Matt Pocock adapter. Keep your old profile backup and release archive. Never run two providers of the same bundled Skills unless you have resolved their overlapping names.

## 从 0.4.0 升级到 0.4.1 / Host compatibility

- 先完成在途任务，备份 profile、插件数据和旧包。升级 DSH 至 `0.3.0-rc.2` 后再使用 `0.4.1`。如果仍在 `0.3.0-rc.1`，请保留 `0.4.0`。回退也要匹配这两个版本，不需要版本豁免。
- 本次不改插件存储格式。升级后核对插件已启用，并在新会话确认所选工作流。若从更早版本跨级升级，仍需检查下文的纯 Skills 目录要求。

Use Workflows 0.4.1 with DSH 0.3.0-rc.2 only. Keep 0.4.0 on rc.1. No plugin data migration is needed from 0.4.0.

## 从 0.3.0 升级到 0.4.0：迁移到纯 Skills 集合 / Skills-only collections

**破坏性变更。** 等在途任务完成，备份 profile、`workflows_*` 存储及原发行包。按[安装说明](README.zh-CN.md)校验新包。旧目录不会自动改写，升级前先核对以下绑定。

The loader ignores the outer `workflow.yaml`. For a custom folder such as `playbooks/`, bind that folder directly or set the source subdirectory to `playbooks`. Preview the actual Skill names before saving.

1. 检查工作流库和工作区直接绑定的路径。插件只查找集合根的 `<名称>/SKILL.md` 或 `skills/<名称>/SKILL.md`，不再读取或校验外层 `workflow.yaml`。若两处都有，明确选择内层 `skills/`；若要用根层，把它单独整理为集合。
2. 旧来源若用 `skillsDir` 指向非标准目录，例如 `team/playbooks/draft/SKILL.md`，工作目录模式可直接绑定 `team/playbooks`。分支模式保留仓库根路径和本地分支，把子目录从 `team` 改为 `team/playbooks`。无需搬动 Skills。
3. 在来源设置中填写原先要显示的名称。主项和附加包都不再注入流程提示；需要保留的使用建议写入自有 Skill 的说明或正文。
4. 更新指向仓库样例的路径：短笺绑定 `examples/notes`，通知绑定 `examples/notice`（Skills 在 `skills/` 下）。预览名称、数量、重名处理及资源，保存后新建会话试用。已绑定的会话需要改选时，等相关任务空闲后显式切换。

## 从原插件迁移

以下为前身适配器向早期 Workflows 迁移的历史说明；0.16.0 的宿主和同包升级请看本页首节。

1. 核对 DSH 版本严格为 `0.3.0-rc.1`，保存原插件版本、配置、持久数据与原发行包。先完成在途任务，不要直接复用正在等待旧工具调用的会话。
2. 在插件管理器禁用 `@lmgatex/dsh-mattpocock-skills`。无需删除其数据。按[安装说明](README.zh-CN.md)安装 `@lmgatex/dsh-workflows`。
3. 新包使用 `dsh-workflows` 插件标识、独立的 `workflows_*` 存储和模型工具、`workflowsControls` 远程接口。默认内置 Matt 的 stable 渠道。不导入原项目协作授权、票据或历史。按需重新确认工作区与协作设置。
4. 更新项目约定中指向旧模型工具的名称，参考[协作说明](CONTROLS.md)。不要批量替换业务文档或上游 Skills。新建会话核对清单，再启用附加包。

## 从 0.2.0 升级到 0.3.0

- 等相关任务结束，备份目标 profile、`workflows_*` 存储和旧发行包。核对宿主仍为 `0.3.0-rc.1`，按[安装说明](README.zh-CN.md)校验新包。升级后核对原有渠道、默认组合、工作区和会话绑定，不需要迁移业务数据。
- 新增的 Superpowers 不会自动启用，也不会替换已有的本地同名来源。若要改用内置包，先在组合中取消对应本地包，选择内置项并预览保存；旧会话需空闲后单独切换。Matt 双语资料只供对照，不要再登记成第二份来源。
- 0.2.0 不认识内置 `@dsh/superpowers`。回退前停止写入、另存新增数据，并准备恢复升级前的兼容绑定和旧发行包。只改全局默认不能清除工作区或历史会话中的引用。

## 从 0.1.0 升级到 0.2.0

- 先等在途任务结束，备份当前 profile、旧发行包和 `workflows_*` 存储。继续使用原插件标识和存储域。既有来源默认不隐藏伴生稿；无需重建工作区、会话绑定或协作数据。
- 若管理器拒绝同名重复安装，先核对备份及旧包可用性，通过管理器移除 **DSH Workflows 包** 后再安装新归档，保留数据，不删除存储。核对插件行、启用状态、渠道、工作区选择、会话绑定和授权。完成后刷新已打开的页面。
- 旧版解析器不接受 `hideCompanions`。需要回退时，先另存升级后的新数据并停止相关写入；恢复升级前的兼容设置和旧发行包，不要整体覆盖其他插件的配置。

## 升级与回退

- 同一插件以后升级时，先查目标包的 `engines.dsh` 和迁移说明。在隔离配置中核对工作区选择、资源访问和协作工具，再对目标 profile 使用新版本的已校验发行包。不要假定新版本存储可由旧版本读取。
- 回退本次首次迁移：禁用新插件；若使用 CLI 移除 Web 包，命令为 `dsh plugin --profile web remove @lmgatex/dsh-workflows`。重新启用原版并恢复原配置，按管理器提示重启或重载。不要向旧库写入新插件的存储文档。
- 移除来源不删除源文件；移除插件不保证删除持久数据或会话记录。撤权不能撤回模型已经收到的历史文本。
- 新插件的历史会话选择保留至显式切换或来源移除，不能用退出实时会话列表推断永久删除。
