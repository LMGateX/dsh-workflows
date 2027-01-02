# DSH Workflows 0.38.1

- 修复切换模型或供应商时提前替换持久 Skill 快照、导致会话无法重新打开的问题。未进入步骤时不替换快照。不改写已有日志。
- Fix session reload failures after a model or provider switch. Persistent Skill snapshots are replaced only after the step starts. Existing logs are not rewritten. [Upgrade notes](MIGRATION.md#release-0381). DSH 0.4.1-alpha.2 only.

# DSH Workflows 0.38.0

- [单源分组映射](CONTROLS.md#grouped-delivery)：指定工作树或提交，按可配置事件和暂停引用归并，显示部分覆盖与未知状态。保留旧绑定，支持显式转换和只读预览。
- 普通主会话按需加载 `workflows-mapping`，不必持续附带工具声明。多源解析与收件索引共用可伸缩工作线程池，不执行项目脚本。
- Map one grouped log from a working tree or local branch commit. Preview known and unknown states, convert dispatch references explicitly, and read `workflows-mapping` for on-demand setup. Shared workers handle parsing. [Upgrade notes](MIGRATION.md#release-038). DSH 0.4.1-alpha.2 only.

# DSH Workflows 0.37.0

- **[按委派工作，直接映射原件](MIGRATION.md#release-037)。** 移除个人角色工具、选岗元数据和事件提示。保留普通与持久 Skill、收件箱和原生消息。已授权的普通主会话可用 `workflows_mapping` 直接管理交付与裁决来源；推荐预授权仍独立。
- **[Assignment-based Skills and source mappings](MIGRATION.md#release-037).** Removed personal role selection and event hints. Authorized agents in ordinary main sessions can manage document mappings. Native messages and persistent Skill uses stay independent.
- 运行回执接口仅供受信程序显式装配的[实验](https://github.com/LMGateX/dsh-workflows/blob/v0.37.0/docs/run-receipts.md)，默认不启用。 / Run receipts are experimental and off by default.
- DSH 0.4.1-alpha.2 only.

# DSH Workflows 0.36.1

- **[DSH 0.4.1-alpha.2](MIGRATION.md#release-0361)**：修复新版 PTC 共享输出类型导致 Skill 目录为空、持续加载失败的问题。适配 Cordis 的原生加载器回退、可选 Host 启动与客户端服务读取。
- **DSH 0.4.1-alpha.2 only.** Preserve Skill discovery and persistent reads with shared SDK output types. Adapt native reader fallback, optional Host startup and client service lookup to Cordis 4.3.1-alpha.3.

- **0.36.0 · [调度参考与版本来源](MIGRATION.md#release-036)。** 交付可绑定工作区内的 Markdown 或纯 YAML；也可单独查看一份计划控制册。工作流详情区分发行版与执行快照。S 在父级不驻留时可利用宿主完整代理路径补全深度。
- **0.36.0 · [Dispatch references and release evidence](MIGRATION.md#release-036).** Map a Markdown or plain YAML progress file, or view one plan control journal. Workflow details distinguish the release from its execution snapshot. S can recover a missing parent’s depth from verified native paths.

- 独立 Git 工作流发行可在明确隔离后使用项目等价校验。 / Independent Git authoring can use equivalent project checks under verified separation.

- **0.35.0 · [Skill 接续](MIGRATION.md#skill-continuity)。** 工作区暂未核实不再等同撤权。工作流可声明 Skill 通常由谁调用，只提示方法惯例，不认定调用者身份。仅支持原版 DSH 0.4.1-alpha.1。
- **0.35.0 · [Skill continuity](MIGRATION.md#skill-continuity).** A late workspace check is not a revocation. A workflow can name a usual caller for a Skill; a short note describes the method, never assigns the reader a role. Stock DSH 0.4.1-alpha.1 only.
- [声明通常调用角色 / Usual caller](https://github.com/LMGateX/dsh-workflows/blob/3a6b946064c377c12c4140051191518916a5b258/docs/workflow-author-guide.md#usual-role) · [升级与回退 / Migration](MIGRATION.md#skill-continuity)

# DSH Workflows 0.33.0

- **0.33.0 · [只绑定原件](CONTROLS.md#delivery-map)。** 任务授权、责任和 Team 关联从当前交付原文核实，不再创建会话业务分组或逐项登记任务。旧身份保留为历史，不自动承接权限。
- **0.33.0 · [Bind the original](CONTROLS.md#delivery-map).** Task grants, responsibility and Team links use current delivery sources. No separate group or task registration. Historical identities are not grants.
- [升级与回退 / Migration](MIGRATION.md#source-identity) · [决议 / Design](docs/adr/0006-document-authority.md)（仓库 / repository）。

# DSH Workflows 0.32.0

- **0.32.0 · [并行槽位](CONTROLS.md#delivery-map)。** S 看运行中的子代理，T 看进行中的节点，阻塞不计入 T。悬停或聚焦看组成，点 T 打开进行中列表。
- **0.32.0 · [Parallel slots](CONTROLS.md#delivery-map).** S counts running subagents. T counts active nodes, not blocked work. Hover or focus for the breakdown; select T to open active nodes.
- 移除退役的工作树管理模块和测试。按输入差异选择包侧检查，保留显式完整升级矩阵。[决策记录](docs/adr/0005-passive-slots-and-test-scope.md)。
- Retire unused worktree code and tests. Repeat only checks with different package inputs. The complete upgrade matrix remains selectable.

# DSH Workflows 0.31.0

- [项目裁决集合 / Decision collections](CONTROLS.md#decision-collection)：一题一份原件，单文档继续可用。One file per question, with existing single-file bindings supported.

# DSH Workflows 0.30.0

- 交付与待裁决各自映射项目文档。进度和 T 占用只在界面展示，独立暂停逐项解除；Agent 可按工作区选择收到 T 参考值，直接读原文。轮内 T/S 调值随下一次自然请求更新，不额外唤醒。
- Delivery and decisions use independent document mappings. The UI derives progress and T occupancy, tracking overlapping holds separately. Agents read the source; workspaces can share the T target only. Mid-turn T/S changes travel with the next natural request, without a wake-up.
- `workflows_mapping` 取代窗口操作。退役手填进度、票据镜像、会话裁决账和插件工作树管理；保留原生 Git、收件、责任和授权边界。升级不清旧数据，先按[迁移步骤](MIGRATION.md#projection-cutover)清点交接。
- `workflows_mapping` replaces window operations. Manual progress, ticket mirrors, the session decision ledger and plugin worktree tracking are retired. Native Git, inbox, responsibility and permission boundaries remain. Preserve existing data and [reconcile before switching](MIGRATION.md#projection-cutover).

# DSH Workflows 0.29.2

- 绑定交付文档的输入区从左至右显示：设置齿轮、文档、待你裁决、S、进行中、阻塞、完成、节点总数。待裁决为零时不显示计数；有问题时仍可单独打开设置。
- The mapped composer starts with settings and the document icon, followed by pending decisions, S, active, blocked and completed nodes, then the total. Settings stay accessible even with pending decisions.

# DSH Workflows 0.29.1

- 输入区将进行中节点数与 T 参考值合并，阻塞另列。点文档图标查看实际占位和阻塞保位，再点路径在右侧栏打开对应文档。裁决设置改用齿轮，摘要省去差额。
- `S 2+3+?1/20` 表示直接 2、更深 3、深度未知 1，合计 6。附加项为零时省略；悬停查看完整分解，点击查看在跑详情。
- The composer shows active nodes against the T target, with blocked nodes separate. Open mapped files in the right sidebar via the document icon. Hover over S for the total and depth breakdown. No changes to reservations or stored data.

# DSH Workflows 0.29.0

- [输入区](CONTROLS.md#delivery-map)直接点「进行中」「阻塞」「完成」文字查看对应节点、负责人和原因。文档名展开来源，T 单列占位；宽屏同行，窄屏换行，无状态圆点或独立进度条。
- 普通主会话不再常驻 `workflows_edit`。实际读到内置 `workflow-authoring` 正文后，下一次模型请求提供编辑工具；专用创作主会话保留首步入口，已有编辑按原范围恢复。
- 记录、只裁决、窗口、策略和历史工具保留常用操作、权限限制与参数校验。发送 `{"request":{"action":"help"}}` 查看本工具的[完整说明](CONTROLS.md#按需查看工具说明)。
- Select a status in the composer to inspect its nodes and blockers. Workflow editing appears on demand in ordinary sessions, and five tools offer a read-only `help` action. **DSH 0.4.0-rc.1 only**. See [upgrade notes](MIGRATION.md).

# DSH Workflows 0.28.0

- 宿主精确切换到 [DSH 0.4.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1)。更新 SDK、预设桥及六处消息来源类型声明。旧版请先读[升级与回退](MIGRATION.md)。
- 设置页按用途分组。工作流管理打开即见工作区配置；大屏用侧栏、小屏用分类选择，页内顶栏切换相关内容。
- 开发测试按可用 CPU、配额、内存与压力自动伸缩。拆分独立的升级和 Web 场景，不拆一次升级的前后步骤；严格检查分片结果。
- DSH **0.4.0-rc.1 only**. Settings now open directly on the selected task. The test runner adapts to resource pressure while keeping each upgrade in its own isolated profile.

# DSH Workflows 0.27.1

- [交付文档映射](CONTROLS.md#delivery-map)支持主工作区下的 `.agents/worktrees/<名称>/…/delivery.md`，仍不跟随链接。任务引用与 T 读同一份记录，无需另填进度。
- 修复映射 `sync` 将 T 参考值误作硬上限的问题。调小参考值或实际超位不截断显示、不自动放位。绑定不代办宿主操作，原有权限、登记、修订和代次检查保留。
- Map a local delivery document inside a workspace worktree. Explicit mapped claims now use the same advisory T reference as direct claims. DSH 0.4.0-alpha.2 only. See [upgrade and rollback](MIGRATION.md).

# DSH Workflows 0.27.0

- 在工作区指定[下一个新顶级会话用于创作](README.zh-CN.md#authoring-session)，创建成功即用完。输入框上方显示「工作流 Skill 创作模式」。重开仍保留，后续新会话自动恢复普通模式。
- 创作会话及其子代理不加载主工作流和附加包，可按原权限使用内置 `workflow-authoring`。旧会话、绑定、持久用途和协作记录不变，主会话写入前仍须检查编辑保护。
- `workflow-authoring` 新增可选的[前置 Markdown 决策图与试读方法](docs/workflow-author-guide.md#design-to-text)。适用于多分支或跨 Skill 交接，不增加必填文件或发布步骤。
- [Designate one fresh top-level session for authoring](README.md#authoring-session). Creation uses the designation immediately. That session and its subagents skip the primary workflow and extra packs. Other sessions keep their settings and records. DSH 0.4.0-alpha.2 only. See [migration and rollback](MIGRATION.md).

# DSH Workflows 0.26.0

- 仅支持 DSH 0.4.0-alpha.2。按工作区选择是否注入 T 提示，未设置即关。映射任务与 T 共用最新读取的一份文档，未知不作 0；操作宿主仍须明确授权和正确代次。
- 保留概览、工作流管理、Skill 加载等入口，分离策略草稿、工作流事务、加载器和收件管理，改善窄屏与键盘导航。
- DSH 0.4.0-alpha.2 only. Bind one local delivery document for both views; T context hints are opt-in per workspace. Updated pressure handling, PTC and retry timing. See [migration and rollback](MIGRATION.md) before upgrading.

# DSH Workflows 0.25.1

- 使用交付节点计划时，按项目映射登记任务引用。例：同组 `flow` 中的 `B07/D20` 和 `B08/D20` 是两个本地句柄，即使标题相同也分别查。一个节点覆盖两张需求票，仍只占一个 T；登记本身不占位。主责看当前委派，复验看各例外原消费方，入队时的关联不随换手改写。进度标记不代表签收或交还。
- For delivery-node plans, register the mapped handle, not a requirement ID. In group `flow`, `B07/D20` and `B08/D20` stay distinct even with identical titles. One node covering two requirements uses one T slot; registration alone uses none. Check the current task owner separately from the original consumer due to recheck each exception. An arrival snapshot does not track later handoffs. A progress mark is not acceptance or release.

# DSH Workflows 0.25.0

- 普通主会话可按发送者查全部未办、回查更正、聚焦一组并补回缺失原文。L1 仅在合格请求内提示，不主动唤醒。
- 未结回件支持跨页预览、分段确认、历史核对与恢复。可选自动归档默认关闭，需用户圈定普通件并单独启用。
- 持久化未获确认不再一概报告修订冲突。保留逐件确认、权限与旧版读取；首次使用新增写入前请看 [迁移与回退](MIGRATION.md)。
- Host: DSH 0.4.0-alpha.1. Sender groups, focus recovery and reversible operator archives. Back up before upgrading; do not mix writers.

# DSH Workflows 0.24.0

- 同族换版后，原会话在首个合格请求取得新版持久 Skill 正文、资源与已选角色提醒，无需重新调用。保留用途号及独立退出。
- Active personal uses and selected role guidance follow verified releases of the same workflow family on the first eligible request. No automatic wake or new grants.
- DSH 0.4.0-alpha.1 only. Back up before upgrading: older plugins cannot read refreshed v3 use records. [迁移与回退 / Migration](MIGRATION.md)

# DSH Workflows 0.23.0

- 仅适配 DSH 0.4.0-alpha.1。按会话登记识别工作区，以默认环境主目录作为工作流根；升级前请先看[备份与回退](MIGRATION.md)。
- 摘要展开时，收起按钮位于首行右侧。收起后只留一行展开入口及获准显示的待裁决数。
- Targets DSH 0.4.0-alpha.1 only. Resolve workspace membership by session and use the primary directory. Read [migration notes](MIGRATION.md) before upgrading.
- Collapse from the top right of the summary. A single compact row retains the expand action and authorized pending count.

# DSH Workflows 0.22.0

- 设置按用途分类。普通策略可预览预设、跨分类和范围保留草稿，再统一保存。交付授权、接管收件箱和限期推荐支持分别确认。
- 普通主会话可继承全局或工作区的交付跟踪、角色权限和提醒，也可单独关闭或恢复继承。保留旧授权和拒绝；不共享委派、收件或历史，不补授旧原文。
- 输入区 Workflows 摘要可整体折叠，保留待裁决提示。窄屏默认收起，宽屏默认展开，浏览器分别记住选择。
- Browse settings by category, preview presets and save ordinary policy drafts across scopes. Delivery grants, inbox takeover and time-limited recommendation support remain separate.
- Set delivery tracking, role permissions and reminders globally or per workspace. Main sessions can opt out or resume inheritance. Existing grants and denials remain explicit; no shared assignments, inboxes or retroactive access.
- Collapse the entire Workflows summary without losing the pending decision indicator. Narrow and wide screens have separate browser preferences.

# DSH Workflows 0.20.0

- 持久 Skill 正常结束与历史回收分开；提供智能三档和仅随压缩两种方式。撤权仍立即阻断。
- 复用旧正文和稳定仪表说明；保留显式确版重取，不为消除重复而回擦早先结果。
- 弹性线程池仅计算插件的大批 Inbox 索引。按需求和资源扩缩，支持取消、故障回退及空闲退零。
- Ended Skill uses stop immediately. Choose smart or compaction-only cleanup. Reuse verified history and offload large Inbox index batches without taking over DSH scheduling.

# DSH Workflows 0.19.0

- 普通步骤跳过无关的收件目录；同次交接和恢复共用核验，选中件按确版回读。增加匿名耗时、回退和读取计数。
- 普通与持续 Skill、全量回件和可核 PTC 分项展示复用完整正文。`list` 新增 `excludeVersions`，保留全量和 `versions` 重读。
- Quiet steps skip unnecessary inbox directory reads. Selected returns use verified coordinates. Repeated Skill and Inbox displays share complete originals without changing program values. Use `excludeVersions` for incremental reads.

# DSH Workflows 0.18.1

- 收件箱卡片直接显示已保存的工作区接管状态、来源和免重启说明。可选主会话查看新件投递方式、未接管原因或未核实提示。不更改投递和授权规则。
- Check the saved workspace override and inspect new arrivals for one main session in the Inbox card. No restart or grant changes required.

# DSH Workflows 0.17.0

- 普通主会话按实例授权，新增责任关联与例外、真实在办全表、可恢复的直属回件及精确批处置。保留首次原生投递；默认关闭，启用后默认 L0 观察，可选 L1 随步，不主动续跑。
- 持续方法分块复用，按真实请求核查；正常触压不再额外否决，真正超容、未知或失权仍保护。
- Session-scoped grants, responsibility and exception views, recoverable direct returns and optional in-request hints. Keep native delivery, existing records and workflow choices. Budget for the actual context window and verify each request attempt. [Upgrade / 升级](MIGRATION.md)

# DSH Workflows 0.16.0

- 原版 DSH `0.3.0-rc.4` Web 可选接管 Skill 加载器，默认原生，保存后重启切换。工作区可单独关闭持久化。新增按本步完整正文检查、独立组合声明和按请求余量准入。内置作者助手与双语示例区分复用正文和重新判断。
- Web can switch Skill loaders on restart. Persistent use is independently configurable. Check the actual bodies supplied this step, not just active references. New uses must fit alongside existing ones.
- **权限 / Access**：限制 `skill` 时也要覆盖 `workflows_skill_use`。Cover both tools. Keep this version to restore native; do not downgrade in place. [迁移与回退 / Migration](MIGRATION.md)

# DSH Workflows 0.15.0

**权限提示：`workflows_skill_use` 是独立工具。** 按工具名限制 `skill` 的部署须同时覆盖新入口。未覆盖它的第三方动态审批组合不适用。目录可见不授予执行权限。

**Access policy: `workflows_skill_use` is a separate tool.** If you restrict `skill` by name, cover both tools. Third-party dynamic approval policies that do not cover the new entry are unsupported. Visibility is not execution permission.

- 新增本人临时用途。标准与 PTC 可在下一工作请求的独立区段查看完整方法和理由，按确切引用退出。已保留的使用记录在同一会话中复核，分叉不继承使用权。普通方法按原生命名规则，仅支持原版本机文件提供方，不接受运行时虚拟副本；失效原因可按引用查看。
- Workflows rechecks temporary Skill references after resume. Each active method contributes at most one body. Ending the last use withdraws that section on the next supported step, not native tool results or historical copies.
- 仍仅支持 DSH `0.3.0-rc.4`，不更换预设、订阅或用户配置。升级与回退见 [Migration](MIGRATION.md)。

# DSH Workflows 0.14.2

- 推荐回执与恢复提示只说明当前事项的推荐能否采纳，不显示会话授权期限。PTC 只打印摘要后，下一次合法步骤仍能从具体裁决恢复这条提示。
- 不自动采纳，不新增阻塞或执行权限。用户设置、账本、授权判定与 DSH `0.3.0-rc.4` 兼容范围不变。
- Decision-scoped recommendation receipts and recovery hints keep policy duration private. The agent still records adoption explicitly; execution permissions are unchanged.

# DSH Workflows 0.14.1

- 适配并锁定 DSH `0.3.0-rc.4`。仍在 `rc.2` 的用户请保留 Workflows `0.14.0`。
- 保留原有工作流、分发权限和存储格式；不绕过宿主 `chat` 预设的模型工具限制。
- Re-targeted to DSH `0.3.0-rc.4`. Existing workflow behavior, tool authorization and storage formats are unchanged.

# DSH Workflows 0.14.0

- 可选 `eventReminders`：当前协调端处理直属子代理的消息和结束通知时，可显示由已选职责 Skill 声明的一条短提示，默认关闭。未新增唤醒、自动调度、任务状态或执行权限。
- Added opt-in event hints for direct-child messages and settlement notices. Workflow authors supply the text. Existing messages, bindings and default behavior are preserved.

# DSH Workflows 0.13.0

- 普通与 Team 模式均不再下达固定派工、分片、评审与集成指令。保留运行、交接、待核和权限信息；无法确定助手归属时不把未知当空闲。
- 自定义 Skill 可用 `metadata.dsh-workflows-role-context` 提供可选短指导。受托人用 `workflows_role` 选择、查看或清除本会话的一条引用，读取其他 Skill 不会切换。压缩与重启后复核，分叉不继承，撤权或更换来源时旧选择失效。
- 继续支持 DSH 0.3.0-rc.2，保留既有版本选择。升级不会切换工作流。原有工程调度要求请由对应工作流提供，角色提示不代表业务授权。

# DSH Workflows 0.12.1

- 修复统一中文伴生稿策略时，被无需修改的手动发布、暂停或编辑中版本误阻塞的问题。确认前逐版列出当前策略、目标和实际修改数量。
- 需要变更的版本仍检查编辑、暂停和未发布修改。手动发布仅用已发布的完整快照派生过滤结果，不自动发布磁盘内容或切换成自动模式。错误提示区分原因及下一步。

# DSH Workflows 0.12.0

- 新建版本化、普通与工作区内联来源默认排除同目录精确配对的 `*.zh-CN.md` 执行资源，可显式保留。只认 `SKILL.md` 入口，原稿、未配对中文文件与磁盘内容不变。
- 工作流卡片显示伴生稿策略，版本预览展示配对、排除与保留数量。旧配置不自动迁移；历史混合家族先确认统一，再登记新版本。
- 按发行父目录和 Git 分支整组校验后保存策略，保留来源 ID 与版本绑定，运行中的任务在安全边界后采用。旧过滤快照不伪造统计；降级需恢复配套备份。

# DSH Workflows 0.11.0

- 工作流库按家族管理。一次确认导入历史版本，Git 订阅在读取设置、检查更新和使用时核对本地分支；不主动拉取远端。普通目录与非 Git 版本目录仍可用。
- 创作过程自由提交。发行时在一个提交中完整新增版本，使用 `Workflow-Release: <仓库相对版本目录>` 尾注，核对提交历史、版本树和实际内容；业务软件的同号发版不触发升级。
- 工作区主项和附加包可跟随最新稳定版或固定版本；新会话默认跟随工作区，已有绑定保留。空闲时可单独固定、回退或解除固定，运行中的任务不切换。
- 添加、检查和确认导入使用统一入口；来源直接保存，组合编辑仍需明确应用。新持久化字段不兼容旧版，降级请恢复升级前的配套备份。

# DSH Workflows 0.10.0

- 会话提示主工作流与附加包的有效成员；以执行快照、宿主胜者和模型目录为准。仅在可见归属发生变化时更新，超长明确标为部分索引。
- 双语 `workflow-authoring` 区分集合维护与独立 Skill 创作。Guide 用描述声明归属和导航角色，插件不猜入口、不强制加载。

# DSH Workflows 0.9.0

- `workflow-authoring` 提供原地维护与版本化发版预设，双语参考说明如何独立验包、不覆盖旧版并分开确认发行和启用。
- 工作流库可按本地发行父目录发现、预览和登记具体版本。全局、工作区和附加包均可明确选版；已绑定会话需空闲后主动切换。
- 各版本有独立来源 ID。禁止原地改指其他版本或移除仍被引用的版本。不代替作者锁定磁盘文件；使用新字段前请备份，旧插件不识别版本化条目。

# DSH Workflows 0.8.0

- `workflows_edit` 新增 `prepare`。首次写入前按集合或最小共同目录一次准备，复用本会话持有的事务，补齐缺少的保护。不需要保护时不创建事务或绑定。
- 同一范围内跨文件、跨轮修改无需重复准备。扩大范围、绑定变更、接管、换会话或上下文不再可信时重新确认。遇到 `blocked` 先停笔协调，已经开始的事务不会自动撤销。
- 变更提示只用于提醒重新确认保护范围，不替代会话间协调。`resolve` 保留为只读诊断，`validate` 用于阶段检查和验收。按约定的完成标志逐来源预览并在获准后应用，提交或推送不会自动结束事务。

# DSH Workflows 0.7.0

- 工作区可单独提供内置 `workflow-authoring`，默认关闭，无需绑定主包。
- `workflows_edit` 增加 `resolve` 和 `validate`。按路径查询当前保护要求，未绑定集合也能只读检查。
- 继续使用 DSH 0.3.0-rc.2；不自动绑定、发布或更改已有工作流。

# DSH Workflows 0.4.1

仅支持 [DSH 0.3.0-rc.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.2)。仍使用 rc.1 的用户请保留 [Workflows 0.4.0](https://github.com/LMGateX/dsh-workflows/releases/tag/v0.4.0)。

- 同步更新宿主版本检查、SDK 依赖、打包校验和原生集成测试。
- 沿用纯 Skills 集合、默认渠道、工作区配置与会话绑定。无需迁移插件数据。升级和回退时请[匹配宿主和插件版本](https://github.com/LMGateX/dsh-workflows/blob/v0.4.1/MIGRATION.md)。

# DSH Workflows 0.4.0

仅支持 DSH `0.3.0-rc.1`。**破坏性变更：只加载纯 Skills 集合。**

- 不再读取根目录的 `workflow.yaml`，也不再向 Skill 说明注入入口或阶段。集合名称取自来源配置；有多条路径时，用普通 Skill 说明分流与交接。
- 若原来依靠 `skillsDir` 指向自定义目录，请直接绑定该目录或设置子目录。通知与短笺示例现位于 `examples/notice` 和 `examples/notes`。详见[迁移说明](https://github.com/LMGateX/dsh-workflows/blob/v0.4.0/MIGRATION.md)。
- 同步更新中英文 `/workflow-authoring` 和工程示例。保留两套内置工作流、中文伴生隔离、工作区组合和会话绑定。

# DSH Workflows 0.3.0

仅支持 DSH `0.3.0-rc.1`。升级不改变全局默认、工作区选择或已绑定会话。

- 新增内置 Superpowers v7.1.0（15 项 Skills），可作主工作流或附加包，无需登记目录。不含平台钩子。
- 随包提供 [Matt Pocock v1.3.2](https://github.com/LMGateX/dsh-workflows/blob/v0.3.0/bilingual/mattpocock/README.md) 和 [Superpowers](https://github.com/LMGateX/dsh-workflows/blob/v0.3.0/bilingual/superpowers/README.md) 的简体中文对照索引。译稿不参与内置执行；Matt 仍走原渠道，不重复注册。
- [安装与试用](https://github.com/LMGateX/dsh-workflows/blob/v0.3.0/README.zh-CN.md) · [升级与回退](https://github.com/LMGateX/dsh-workflows/blob/v0.3.0/MIGRATION.md)

# DSH Workflows 0.2.0

仅支持 DSH `0.3.0-rc.1`。升级前备份配置和数据。

- 工作流库、全局默认、工作区配置独立保存。显示可核验引用、已有会话标题与当前组合差异，保留空闲切换与修订冲突保护。
- 来源可选「识别中文伴生文件」。只隔离同目录配对的 `.zh-CN.md`，不自动翻译，默认关闭。
- 随包提供工作流作者指南、十项软件工程示例与独立的双语 `workflow-authoring` 创作包，均不自动启用。内置渠道不变。
- 使用新选项后，降级前先备份，并准备恢复升级前存储。旧版不认识新字段。

# DSH Workflows 0.1.0

首个独立发行版，仅面向 DSH `0.3.0-rc.1`。

- 默认提供原版 Matt Pocock 渠道及 27 个 Skills。每个工作区可继承默认、指定工作流、直接绑定目录或关闭插件 Skills。
- 普通 Skills 目录和可选 `workflow.yaml`；支持附加包、同名选择、来源预览和加载诊断。
- 读取工作目录或指定本地分支的任意子目录。跟踪已提交变化，保留执行中的快照，不改业务分支。
- 独立配置和协作工具，保留任务、待你裁决、Team、子代理、Worktree 和进度展示。
- 来源：[原项目 v0.24.0-alpha.22](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.22)。不自动迁移，建议先停用原插件。

## 安装与限制

下载本页 `.tgz` 附件和 `SHA256SUMS`，按[中文说明](https://github.com/LMGateX/dsh-workflows/blob/v0.1.0/README.zh-CN.md)校验后安装，不要使用自动生成的源码压缩包。仅绑定可信的 Host 目录。原生斜杠菜单可能需在会话激活后重载页面；不会自动拉取远端分支。

[工作流编写与示例](https://github.com/LMGateX/dsh-workflows/blob/v0.1.0/docs/workflow-guide.md) · [升级与回退](https://github.com/LMGateX/dsh-workflows/blob/v0.1.0/MIGRATION.md)
