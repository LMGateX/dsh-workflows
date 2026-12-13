# DSH Matt Pocock Skills

**0.24.0-alpha.22 · 仅适用于 DSH 0.3.0-rc.1**

**待你裁决：** 折叠输入区有有效授权时，不再等待工作流和窗口进度就能显示待裁决数。同权限范围的业务更新复用在途进度请求，合并补读。升级后请刷新已打开的 Web 页面。仍在使用 DSH `0.3.0-alpha.1` 的用户请保留 [alpha.20](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.20)。

**自选协作工具：** 在「完整协作」下展开「模型工具」，可按工作区选择十项工具。协作记录支持完整记录、裁决专用或禁用；业务功能和界面显示分别配置。

**只需要待你裁决？** 在插件设置中启用本工作区协作管理，选择「协作管理模式 → 仅待你裁决」。保留 Skills、输入区裁决摘要和答复，不注入其他协作工具。参见[使用说明](<CONTROLS.md>)。

**0.24.0-alpha.19 — Team v2，仅适用于 DSH 0.3.0-alpha.1。** 修复[冷续接时暴露的历史乱序](<docs/TEAM_COLD_REPLAY.md>)，不修写入过异常事件的旧日志。升级后先重新读取 `status` 再提交报告。 共享任务和首条委派都派整票。Lead 单列助手预算，负责人自行下派、整合、修复和复验，再把整票候选交回 Lead 集成。见[可复制的项目规则](<CONTROLS.md#team-project-rules>)与[派单复盘](<docs/TEAM_MODE_V2_PLAN.md#team-v2-dispatch-review>)。仍在使用 DSH 0.2.3-alpha.4 的用户请保留 [alpha.14 插件](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.14)。

这是一个源码公开、可复现的 DeepSeek Harness Profile Bundle，用于加载 [LMGateX/mattpocock-skills-distribution](https://github.com/LMGateX/mattpocock-skills-distribution) 中定义的 Skills Channel。

**当前状态：核心插件与历史 Phase 4 制品验证已完成；Phase 5 行为评估已关闭，但未通过。** 三次试验为 2 次通过、1 次硬失败，总体失败。当前协作实现与复审修复已通过机械源码／构建／测试验收；结果及单独保存的 clean-source 制品门禁见[公开验证摘要](<docs/VERIFICATION.md>)。源码公开不授权安装、启用、部署或 npm 发布。

**0.24.0-alpha.13 — 输入摘要续读与读取性能：** 短暂失读后，经相同授权重新确认可续读原展开项；折叠态读取当前进度，不传完整历史。要求精确 **DSH 0.2.3-alpha.4**、Node.js **^24.22.3 或 >=26.13.1**。此预发布不替代稳定版。详见[续读合同](<docs/SUMMARY_READING_PERFORMANCE.md>)和[宿主兼容性说明](<docs/HOST_COMPATIBILITY.md>)。不支持远程工具执行环境或显式 `mattpocock_delegate.worktree` 强绑定。

**历史 0.23.0 — 模型上下文精简：** 已认可范围减少工具说明重复与自动注入的明细转述，采用紧凑当前摘要＋显式受权详情／审计恢复；保留精确类型、既有义务、未知覆盖、权限和baseline／持久消费机制，不改工具envelope与V5存储契约。见[精简契约](<docs/CONTEXT_COMPACTION_CONTRACT.md>)和[实测门禁](<docs/VERIFICATION.md>)。授权隔离开发、push和新Release，**不为现有本机DSH/Profile安装、激活或重启服务**。

**历史 0.22.0 — 模型接口类型与续读：** 旧文本结果继续可用，另支持有界结构化result（answer／选项报告／来源／适用和排除条件）；首次对象写入原子升级V5，旧版不能安全降读，先看[回退边界](<MIGRATION.md>)。模型小字段保持精确JSON类型，大字段使用独立previews；提供结构化当前target与可执行next。audit未知覆盖不当0，assigned续读不绕历史ACL。集中工具指导明确类型、清除／替换，不放宽校验、不自动采用或清账。详见[本批契约](<docs/MODEL_INTERFACE_CONTRACT.md>)和[实测门禁](<docs/VERIFICATION.md>)。本批授权隔离开发、push和新Release，**不为现有本机DSH/Profile安装、激活或重启服务**。

**历史 0.21.2 — DSH RC3适配：** 维持DSH **>=0.2.2-rc.1**、Node **>=24.9.0**；本批精确运行验收目标为 **DSH 0.2.2-rc.3**，不是对范围内所有宿主作兼容保证。范围限于原生目录可选name、legacy嵌套/RC3扁平参数的单次派发载体、冷creator仍有running叶子时的root计数。运行树归属不等于业务权限或工作树绑定，深度缺证可以单独未知。见[适配契约](<docs/DSH_022_RC3_ADAPTATION.md>)及[实测门禁](<docs/VERIFICATION.md>)。本批授权隔离开发、push与发版，**不为现有本机DSH/Profile安装，不自动重启服务**。

**历史 0.21.1 — 推荐采纳与待决恢复：** 在不增加注入预算的前提下优先展示待用户候选与其他pending，旧await仍保留计数与受权查询。精简行保留精确支持或当前读取定位，不截短凭证。合法候选在同一事项显式采纳，不再对已覆盖的路径选择重复等待真人；选择不等于新增执行权限、外部输入已提供或任务落实。没有程序自动采用、清理旧账、启用策略或共享SDK/存储迁移。要求DSH >=0.2.2-rc.1、Node >=24.9.0，仅RC1验收；源码/同包/发布/磁盘安装/运行激活分开验证，见[修复契约](<docs/RECOMMENDATION_ADOPTION_RECOVERY.md>)与[验证摘要](<docs/VERIFICATION.md>)。

本补丁另将S列表名称对齐原生子代理tab的既有label，缺失时回退短ID；不再用首条prompt式会话title顶替。会话标题仅供技术详情核对，不要求Root再填一份标题、不加派发参数。

**历史 0.21.0 — 活跃读取性能：** 本批性能优化仅含 owner 相关完整投影失效、同一可信 RC1 Session 首个已验证 descriptor 正事实复用、插件只读链可选取消；所有者另明确认可最小客户端生命周期修复：可选 Remote namespace 改归现有 bootstrap owner，避免与 Controls 依赖 child 的卸载循环，保持基础阅读与可选能力降级。当前权限/来源复核、未知保守回退、FIFO、物理观察/租约及已接受写入的持久化义务不变；不改业务 schema、不默认开启管理、不改共享 SDK，不扩展到浏览器优化。这些有界改进不证明既往 CPU 根因或生产降幅。要求 DSH >=0.2.2-rc.1、Node >=24.9.0，仅 RC1 验收；先独立复审与同制品门禁、发布下载回验，再按授权为本机安装，不自动重启。磁盘安装、宿主激活与浏览器加载分开报告。见[契约](<docs/PERFORMANCE_ACTIVE_READS.md>)和[验证摘要](<docs/VERIFICATION.md>)。

**历史 0.20.0 — 持久预授权、期限预设与标题层次（仅 RC1 验收；不自动安装或启用）：** 推荐支持预授权新增 1/2/4/8/12/24 小时预设（表单默认 12 小时）与 `expiresAt:null` 的持续生效模式；持续模式只能由同一开关显式关闭，不自动到期或续期。预授权生效时裁决/T/S 状态行只显示短标记“推荐支持 启用”，可导航子代理标题使用 S 紫。持续值仍写入既有 policy schemaVersion 1 与 V4 布局；旧 0.19.0 会 fail closed，写入持续策略后回滚不是仅换包。本批仅在 DSH 0.2.2-rc.1 验收，安装、发布或测试都不会自动开启管理/推荐支持，也不自动改本机 Profile 或重启服务。见[控制指南](<CONTROLS.md>)、[契约](<docs/COLLABORATION_RECOMMENDATION_SUPPORT.md>)与[回滚边界](<MIGRATION.md>)。

**历史 0.18.0 — 协作信息区改进（不为本机安装）：** 已认可范围包括不保留旧业务正文的中性恢复外壳、裁决/T/S统一详情切换、T真实票号层次、S原生会话标题/父子折叠/侧栏导航、只插入不发送的裁决回复模板，以及四个随包提供的CC0铃声选择。仅改变客户端读取/展示和浏览器偏好，不加agent派发标题要求或仪器schema。见[完整契约](<docs/COLLABORATION_UI_REFRESH.md>)；发布与测试结果另行记录，本轮不更新现有本机Profile/GUI。

**0.17.0 — Skill 正文可获取、user-only 提示化（已发版并安装；宿主待重载）：** 标准 `skill` 工具可获取当前选中的全部27份正文。16个上游user-only条目保留来源调用标记，并在目录／正文前言中提示用户主导定位；模型按任务和上下文判断怎样采用，加载不等于启动全部流程或扩大操作权限。不加意图分类、特批token、严格模式开关，也不升级上游。稳定适配前言带真实源文件／正文首行及相对资源根，后接一份逐字不改的正文；definition.content不再仅含裸body。真实workspace／工具权限、完整性、渠道和优先级保持不变。见[获取契约](<docs/SKILL_CONTENT_ACCESS.md>)、[迁移](<MIGRATION.md>)和[验证](<docs/VERIFICATION.md>)。[v0.17.0](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.17.0)已发布，同一份下载回验归档已装入本机Web Profile；当前宿主仍返回旧正文形式，待正常重载后复核。本轮未重启服务，不把磁盘安装冒充当前进程已激活。

**0.16.1 — 历史 DSH 0.2.2-rc.1 兼容补发范围：** 在隔离 SDK／Profile 中重新核对现有运行时，不修改插件运行时代码、生成的 JS/DTS、Skills、渠道、工具／Remote／存储契约或宿主声明范围。DSH rc.1 自身要求 **Node.js ≥24.9**，插件的 Node 范围不能替代宿主前提。本次**不为当前本机 Profile 安装或激活**；结果与限制见[RC1 兼容记录](<docs/DSH_022_RC1_COMPATIBILITY.md>)及[制品验证](<docs/VERIFICATION.md>)。

- 已有仓库的升级须知：[MIGRATION.md](MIGRATION.md)
- 权威设计：[docs/DESIGN.md](docs/DESIGN.md)
- 实施计划：[docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md)
- Phase 4 校验和绑定制品流程：[docs/PHASE4_ARTIFACT_VERIFICATION.md](docs/PHASE4_ARTIFACT_VERIFICATION.md)
- `implement-spec` 行为评估：已关闭且未通过（2 次通过、1 次硬失败）。其活动定义、器械与原始记录属于评估材料而非本包内容，已归档于本仓库之外。

该包通过 DSH 原生 `ctx.skills` Provider 暴露未经正文重写的上游 Skill。通道集是**数据驱动**的：插件发布的正是钉住的分发版本所声明的通道；未知通道名会**失败关闭**，而不是加载空集。

钉住的分发版本发布**两个通道，且通道只增不减**：

- `stable`：上游的正式集合，27 个 Skills。
- `beta`：`stable` 加上上游正在 `skills/in-progress/` 里预览的内容。目前没有预览项，所以 `beta` 解析出**同样的 27 个 Skills**；它存在的意义是让已经选了 `beta` 的 Profile 继续可用。

本版对应上游 **v1.3.2**（提交 `d1478fc`）。`PROVENANCE.json` 记录了这个对应关系，因此不必解析 Git 对象就能知道自己在跑上游哪一版；上游自己的 [CHANGELOG](vendor/mattpocock-skills/CHANGELOG.md) 也随包发货。

默认是 `stable`。这是非官方适配器，不代表 Matt Pocock 的认可、背书或关联。

**升级须知：** 上游 v1.3 把 `CONTEXT.md` 改名为 `GLOSSARY.md`，且**没有旧名回退**；技能在旧名缺失时**不会报错**，只会静默新建一份空的 `GLOSSARY.md`。已有仓库请先读 [MIGRATION.md](MIGRATION.md)。

## 0.16.0 任务引用与上下文稳定性

默认协作路径指向项目既有任务来源，不再维护第二份业务生命周期。`put-task-reference` 只保存窄本地handle、实际作者声明的来源身份、导航定位与可选标签，不复制任务正文、状态字典或完成状态。T、assignment与decision关联接受该handle或旧业务票；T是本会话选择推进的单元，不是tracker唯一任务总数或业务进行中数量。普通派发／提问继续走DSH原生工具。

引用独立查询／留史并使用原生只读呈现，显式报告能力；来源身份是作者报告，不证明源访问权、实时状态或完成，没有新增抓取／后台同步。后代的有效任务权限按真实父链求交，祖先收窄会立即限制后代并使旧范围locator失效；父范围重新扩大可恢复与保留grant的交集，不冒称永久级联撤销。

既有owned快照内稳定指导靠前，易变通知与当前JSON靠后；仅通知变化／清空也会交付，缺baseline仍恢复完整快照。刷新TTL使用单调elapsed时钟，持久事件时间仍由程序用系统wall时间记录。可选监督不再规定新增subagent检查任务；旧resource／history工具与opt-in delegate保持兼容。

读取V1/V2旧仪器，首次引用写入通过原子CAS升级V3；旧binary不能读取V3，不能降级覆盖。旧票、真实作者、显式裁决标记与历史保持当前授权下的兼容，不自动迁移／清理生产记录。详见[迁移与回退边界](<MIGRATION.md>)、[使用指南](<CONTROLS.md>)和[验证范围](<docs/VERIFICATION.md>)。本次**不为现有本机Profile安装或激活，不改共享SDK、不重启服务**。

## 0.15.0 裁决阅读与兼容记录核对

输入区、右侧裁决详情与设置页所选会话采用原生逐项折叠：先读问题摘要、工作流名称与时间，再按需展开核心内容，背景、结果、来源和技术数据分组展示。首次登记与最近业务更新时间来自只读来源事实；无法证明或无权读取的创建依据明确显示未知，不把最早保留版本冒充创建。主关注区突出真正待用户回答的问题，次级“记录核对”保留旧标记及原始计数，不把它当未完成任务总数。

新登记指导只针对真实用户问题，普通技术选择进入既有 spec/ADR，执行回到既有任务，不再鼓励代理自问自答记日记。稳定编辑器区分用户答复与显式核账处置：核账只追加 authored 说明/来源，不捏造新答复或覆盖原结果，标记变化需明确选择并保留原草稿 CAS。本次只发布，暂不为现有本机 Profile 安装或激活。旧记录、显式标记、真实作者、CAS、历史与必要模型上下文继续兼容；不自动清账或迁移数据。安装、运行时加载与浏览器刷新分别核验。见[使用指南](<CONTROLS.md>)、[迁移说明](<MIGRATION.md>)及[验证范围](<docs/VERIFICATION.md>)。

## 0.14.1 设置页视觉层次

设置页区分标题、字段、来源与辅助说明，优先展示范围与两级总闸；协作功能、参考上限、显示位置分别分组，使用主题语义色与 DSH 原生主保存按钮突出重点，不增加自制 UI 框架。声音、页面、桌面提醒采用响应式分组，并明确标示未保存草稿。保留稀疏继承、CAS、独立保存、通知授权与投递语义。详见[使用指南](<CONTROLS.md>)和[验证摘要](<docs/VERIFICATION.md>)；本轮不为本机安装、不重启服务。

## 0.13.0 只保留原生 cwd（破坏性变更）

0.13.0 删除 0.2.1-alpha.1 兼容桥与 `startupCwdEnabled` 下次启动请求。包内不再有固定的子代理 provider、旧 SDK 补丁、cwd CLI、`./compatibility`、`./native-subagent` 或 worktree-bridge locale 导出；`cordis.patch.yml` 只插入 Skills provider，不再禁用或替换 stock 原生子代理。

最低宿主为 DSH `~0.2.1-alpha.2`（由 `engines.dsh` 声明；alpha.1 会被拒绝）。宿主提供原生 `startActivation` 首次子代理 cwd seam 时，`mattpocock_delegate` 把显式 cwd 交给该 seam，并由会话工作目录 owner 记录；没有该原生 seam 时能力报告 `nativeInitialChildCwd: unsupported`，显式请求 cwd 的委托会在创建 child 之前失败关闭，省略 cwd 则继续继承父目录。

插件不再读取或写入任何启动设置。既有启动设置、binding、history 与 child 会话仍留在磁盘上，并在各自存储支持范围内保持可读；不会被自动删除或重写。若你曾手工应用旧 `host-patches/` 或使用旧 CLI，请先用自有备份恢复原 SDK；本仓库不再提供该工具。升级检查见 [MIGRATION.md](MIGRATION.md#plugin-0130-native-cwd-migration)。

## 0.4.2 单包兼容接入（历史；0.13.0 已删除）

本发布线包含针对 SDK `0.2.1-alpha.1`／canonical 公共包图的插件自有、哈希钉住首次 cwd 兼容实现。不改共享 SDK，不让用户另管补丁或启动器。正常流程只有安装／更新插件、保存独立的下次启动请求、必要时正常重启 DSH，再核对实际加载能力。保留既有 ACTIVE／PENDING 提供者和 continuable child；整个 bundle 移除／恢复不会构造第二个 canonical manager，真正根 shutdown 仍排空原生图。身份未知或不支持的拓扑保留普通原生行为。管理与启动请求仍默认关闭。准确的发行包身份与门禁结果随 GitHub Release 附件提供；安装不冒称当前 GUI 已启用。

## 0.4.1 启动修复（历史）

修复 `0.4.0` 在真实浏览器插件生命周期中漏声明自己的 Remote 命名空间依赖、导致 Web entry 激活失败的问题。新增原生 Client Fiber／Loader 激活、失败审计、卸载和 graph 重加入回归；不是仅检查模块导入。验证范围和此前测试盲区见[公开验证摘要](<docs/VERIFICATION.md>)。升级后需重新启用此前手动禁用的插件并重启 DSH；安装不会擅自清除禁用配置，也不会准备运行中的 SDK。

## 使用顺序与已知限制

1. **安装与启用是 DSH 层的操作。** 本包提供原生 Skill provider，声明 `stable` 与 `beta` 两个通道，默认使用 `stable`。安装不会自动切换 owner Profile，也不会修改项目约定。
2. **项目初始化是另一件事。** 在已启用插件的目标项目会话中，首次使用工程类 Skills 前运行 `/setup-matt-pocock-skills`。它会与用户确认 tracker、标签与领域文档，并写入项目配置；不是插件安装器。GitHub/GitLab 操作需要相应 CLI、认证和授权，也可选 local markdown。
3. **通过原生入口调用。** 用户可用 `/skill-name`；agent通过DSH `skill` 工具获取正文，包括本适配器中的上游user-only条目。Skill引用不是自动递归执行slash文本。来源user-only继续作为用户主导流程的提示，不再作为正文禁读；加载不强制整套流程、不扩权。明确false/false的来源条目仍禁用。

当前本地 DSH 实现的兼容提示（不代表所有 Profile 均已启用相关能力）：

- `/compact` 只接受无参数形式，官方文档中的 `/compact 附加说明` 不能直接照用；`/clear` 同名入口尚未验证，不自动清空会话。
- DSH 默认识别 `AGENTS.md` 与 `CLAUDE.md`，无需批量改写为某一种文件名。
- **后台派发不等于 headless 保活。** 当前 headless 等 root idle 后汇总并退出，不能承诺后台子任务继续正常完成及回传。Web 场景不能由此直接推断；完整无人值守工作流需另行解决宿主生命周期。
- Git/worktree、浏览器、网络研究与共享笔记目录依赖目标环境和权限。provider 不安装这些工具、不授予外部写权限，也不绕过文件策略。
- **宿主版本。** Skills provider 已在 DSH `0.1.2-rc.1`、`0.1.7-alpha.2`、`0.1.7-rc.2`、`0.2.0-rc.1`、`0.2.0-rc.2` 与 `0.2.1-alpha.1` 上核对，在0.17.0主动调整正文获取语义之前，该部分无需宿主兼容运行时代码修改。`0.2.1-alpha.2` 是第一个需要适配的宿主（原生子代理 activation seam）。`0.2.1-alpha.3` 移除了 `connection.operator`，改为 owner 的 `connection.browserPeer`；可选控制面读取的是旧属性，因此从 alpha.3 起它会在注册九个工具之前中断装载，而 Skills 分发不受影响（cordis 默认日志级别会丢弃 `warn`，所以实机终端上看不到任何提示）。现在以版本中立方式读取 operator Peer（`connection.operator ?? connection.browserPeer`，两者都不存在时失败关闭），并由用例覆盖两种拼写。`0.2.1-alpha.4` 改变了安装期门禁的判定依据：声明了 `engines.dsh` 就只按它判断，未声明才回退到 `@deepseek-ai/dsh*` peer 规则。0.13.0 声明 `"engines.dsh": "~0.2.1-alpha.2"`：引擎感知门禁放行 `0.2.1-alpha.2`、`0.2.1-alpha.3` 与 `0.2.2-alpha.*`，拒绝 `0.2.1-alpha.1`、`0.2.0-rc.2` 与 `0.3.0-alpha.1`；旧的兼容桥及其下次启动请求已不存在。`0.2.2-alpha.2` 在 `mattpocock_execute` 尚存时是需要运行时代码适配的宿主：工具执行拆入 executor 插件并移除了旧的单调用 `ctx.tools.execute`，该包装在那一宿主线上改用公开 `ToolExecutionPipeline`。0.7.0 源码线已整体移除该包装及 `executeNative` 路径，普通派发使用宿主原生工具。Skills provider 本身不变。`0.2.2-alpha.3` 已于 2026-11-04 复核，无需新的插件代码、元数据或制品改动：alpha.3 类型集下根与 Client 编译均 0 error，全量套件 **1077 通过、0 失败**（9 个环境门禁 skip）；已发布的 0.10.0 制品在隔离 headless profile 中成功安装并暴露 **27 个 Skills、11 个模型可见**。这是 headless 兼容核对，不代表浏览器 GUI 或模型运行。详见 [宿主兼容性核对](docs/HOST_COMPATIBILITY.md)。

职责边界见 [薄适配范围](docs/ADAPTER_SCOPE.md)，Skill 语义见 [兼容性清单](docs/COMPATIBILITY.md)，宿主版本见 [宿主兼容性核对](docs/HOST_COMPATIBILITY.md)。这些说明不改写官方 Skill 或历史评估结果，也不解除启用/发布门槛。

## 插件读取路径性能优化（0.11.0）

0.11.0 减少插件内部重复工作：业务历史改用线性 builder 与精确历史版本索引；Host 仅在公开 live／来源身份与修订能够证明当前有效时复用紧凑 descriptor 事实；完整 Remote 快照复用经过严格验证的不可变 JSON 表示。模型消费直接读取当前业务事实，同时保留必要的历史补捕获、provenance、上下文选择、物理／原生义务与持久提交 frontier 顺序。复用前仍检查当前权限；缺少可靠来源 token 的宿主保守重新观察。完整编辑／历史响应仍无损，模型有界 schema、存储格式、vendor 字节与宿主范围不变。

已认可的边界与测试 seams 见[性能契约](<docs/PERFORMANCE_READ_PATHS.md>)；源码、精确制品与发布证据另记在[验证摘要](<docs/VERIFICATION.md>)。本次交付**不为本机 DSH Profile 安装、不改共享 SDK、不重启服务、不 npm publish**。合成性能结果不充当宿主 CPU 事件的责任归因或生产延迟保证。

## 模型工具请求描述修正（0.10.2）

0.10.2 是描述补丁：将 `mattpocock_controls`、`mattpocock_record`、`mattpocock_history` 与条件注册的 `mattpocock_audit` 的模型可见描述改为运行时实际接受的顶层 `{action:...}` 请求；`mattpocock_worktree` 不再暗示其 read 形状不接受可选 query。新增回归测试断言这些描述。运行时代码、已注册工具面、schema-2 DTO、vendor 字节与宿主版本声明均不变。[v0.10.2 Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.10.2) 的同一精确五项资产已安装到当前 Web Profile（0.10.1 → 0.10.2），并已于 2026-11-04 12:21:58（+08:00）正常重启；新进程（PID 48436）已加载 0.10.2，工具与 Skill provider 复核通过。

## DSH 0.2.2-alpha.3 兼容复核（0.10.1）

0.10.1 是兼容性补丁：记录对 DSH `0.2.2-alpha.3` 的复核，不修改运行时代码、工具面、schema-2 DTO、vendor 字节或宿主版本声明。alpha.3 类型集下根与 Client 均可编译，全量套件 1077 通过、0 失败；已发布的 0.10.0 制品也已在隔离 headless profile 中安装并暴露 27 个 Skills、11 个模型可见。详见[宿主兼容性核对](docs/HOST_COMPATIBILITY.md)。[v0.10.1 Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.10.1) 已安装到当前 Web Profile，并保留了 0.6.0 备份；当前 `dsh web` 进程未重启，不声称新进程已激活该版本。

## 插件内工具输出减负（0.10.0）

隔离实现遵循[有界输出设计](<docs/BOUNDED_TOOL_OUTPUTS.md>) 将插件模型工具的全快照改为当前视图、小写回执及逐次授权、按版本分段的正文；在 typed execute 返回前处理，不给 DSH spill/GC/PTC 打补丁，不删历史、不为本机安装或重启。新 schema 的用法见[迁移说明](<MIGRATION.md>)，实际完成状态见[验证摘要](<docs/VERIFICATION.md>)。

## 可选协作控制

可选 TypeScript 扩展已实现修订化全局/工作区设置、持久 owner-session 仪器、任务自定义票与裁决、参考 T/S、工作树绑定与创建观测、有界当前注入、分页历史与显式源旧历史清理，以及原生惰性客户端。不可变 Skill provider 保持独立；0.9.0 默认挂载七项固定工具 + 条件 `mattpocock_audit`；`mattpocock_delegate` 是仅由插件配置 `delegate: true` 启用的可选第八项（`mattpocock_execute` 已移除）。客户端仍声明九个 wire key，以呈现 opt-in delegate 与历史卡片；第三方设置/常驻摘要/右侧详情在宿主服务存在时提供。管理默认关闭，数值参考值未配置，不猜默认。用法见[协作控制说明](<CONTROLS.md>)。

**设计更新（2026-11-04；0.9.0 事实边界）。** 原生派发仍是普通无绑定 lane 的默认路径；只在任务需要写隔离时准备工作树，只读研究/review 可共享稳定检出。`mattpocock_delegate` 保留绑定式创建，但**默认不注册**，只有 profile 显式 `delegate: true` 才启用；结果分别报告 creation、binding、assignment，已接受或不确定的操作不得再创建第二个 child。原 `initialCwd` 执行事实改为来源明确的 `headerCwd`，不证明实际初始目录；旧 `initialCwd` 行兼容读取。迟到 end 不依赖 live Agent，按 run 身份防跨 run 覆盖；不再生成 header 路径相等的 initial-cwd 关联。`mattpocock_execute` 仍已移除，不新增模型工具、Remote 方法或存储域。安装/激活仍走独立门禁，本轮未安装本机 DSH/Profile/GUI；详见[事实边界设计](docs/INSTRUMENT_FACT_BOUNDARIES.md)与[验证](docs/VERIFICATION.md)。

T/S 超限或观测未知不拒绝合法原生委派，不新增业务审批。Git 工作树由 agent 自行创建、合并和删除；已清理树退出持续注入，废弃未清理仍提示，历史不默认过期。

0.4.2–0.12.x 的桥工作流已成为历史；0.13.0 删除该 provider、页面级下次启动请求与旧 CLI。原生 cwd 是直接的宿主能力：显式 delegate cwd 不再需要保存启动请求、boot receipt 或重启流程；没有原生 seam 的宿主会失败关闭，而不是装载替代 provider。既有 child cwd／历史与权限不变。具体见[控制指南](<CONTROLS.md>)和[验证摘要](<docs/VERIFICATION.md>)。原始研究、日志及收据保留在仓库外；package.private 防止 npm 发布，与仓库公开可见性分开。

## 当前开发验证

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec tsc -p tsconfig.json
pnpm exec tsc -p tsconfig.client.json --noEmit
node scripts/build-client.mjs --out lib/client.js --declaration
# Optional installed-host storage/API fixtures: set DSH_CONTROLS_HOST_ROOT explicitly.
node --test tests/*.test.mjs
# Release prepack still requires a clean committed tree.
node scripts/verify-package.mjs --prepack
node scripts/verify-vendor.mjs
node scripts/update-source.mjs --source ../mattpocock-skills-fork --check
```

Phase 3 的文件系统加固已在 Linux/Node 24 上验证；不支持安全 no-follow 文件打开的主机会采用失败关闭策略，更广泛的平台兼容性仍需后续门禁验证。当前 0.9.0 的测试/构建计数与精确 clean-source 制品身份见[验证摘要](<docs/VERIFICATION.md>)；它们不安装或启用本机插件。

当前不发布到 npmjs。`@lmgatex` npm Scope 的所有权将在未来决定 npm 发布前单独确认。
