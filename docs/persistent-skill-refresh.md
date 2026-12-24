# 工作流切版后，已固定的 Skill 怎样跟着换版

**0.24.0 开发基线与验收设计｜2026-12-24。** 下文保留实施前的设计、旧行号和检查清单，实际行为见[使用说明](workflow-guide.md#temporary-uses)，执行结果另见[验收记录](release-validation.md)。 目标仓库 `@lmgatex/dsh-workflows`，对照 `main` 的 `f0357c89a5d43b1ea86ae3e19863c72035cd6520`（0.23.0），宿主 DSH 0.4.0-alpha.1。若 HEAD 已前移，先按函数名核差。这里的 A、B 是工作流版本，不是插件版本。本文是下一轮的实现输入，不声称 0.23.0 已支持，也不授权安装、重启、发布或修改在用数据。

## 先做什么

> 在插件内实现：同一会话实际从已登记工作流 A 切到同一家族 B 时，仍有效、仍同名且仍由该家族提供的方法，在下一次合格的模型请求中自动使用 B 的完整正文和资源；原来选过的个人角色若仍有声明，也换成 B。**不需要模型重新调用 `skill` 或 `workflows_role select`。** 不改变版本选择、任务权限或自动唤醒规则。

第一步写一个能在旧实现上失败的用例：在 [workflow-role.test.mjs](../tests/workflow-role.test.mjs) 的真实 AgentLoop 夹具中，让同一旧子会话先选 A 的两个用途和一个角色；全组空闲，切到 B，只给子会话一条普通续办消息。**先捕获首个请求，再让模型有机会调用工具。** 旧代码会报 `source-changed`；目标是该请求已含 B、无有效 A、原 `useId` 仍可用。不要先改设置页、改工程工作流或添加自动重发消息。

阅读顺序：[仓库约定](../AGENTS.md) → [设计入口](workflow-design.md) → [架构](architecture.md) → [宿主约束](host-capabilities.md) → 本文。现行 [加载规格 S4/S5](skill-loading-spec.md#L57-L76)、[历史与撤文](context-pruning-spec.md#lifecycle)、[用途回执](owner-loop-plan.md#L55-L68) 仍是基线。下文只拟改变**可证明的同家族换版**这一种失效分支；稳定用途号和存储方案是实现建议，不是已经发布的接口。

## 为什么单看新目录会误判

实查 8 名原负责人、16 个常驻用途：从工程工作流 v0.13.0 切到 v0.13.1 后，先收到 `previous use invalidated (source-changed)`，再由模型显式 `skill(mode=persistent)` 得到 `selected`，第 2 个模型步骤才见到新正文。8 人的旧角色也都是先 `invalidated` 后重新选定。最后能读到 B，不能证明首步自动迁移。见[旧行为证据](release-validation.md#persistent-refresh-baseline)。

四件事分开验：**库里有 B → 本次实际选中 B → 本会话的用途仍在 → 这次模型请求确有 B 全文**。前一项都不能代替后一项。主会话和受管子会话共享运行快照，个人用途与角色则各管各的。切版不重写旧派工，不补发任务，不保证模型一定遵循。

## 目标行为与不做的事

| 当步事实 | 应有行为 |
| --- | --- |
| 只在本地新建版本目录、只登记、预览、会话仍固定 A、切换校验失败仍选 A | 不主动追“最新”，继续用实际生效的 A。已撤权的来源没有这个回退资格。 |
| 父或同组子代理仍持 A 的运行快照；旧子代理单独空闲又重唤 | 维持原运行期的一致版本，不在中途插 B。组内最后一人空闲释放后才按现行绑定算。 |
| 自动跟随稳定版、显式固定 B、解除固定、跳版或明确回选 A | 只比较上次有效引用和本次真正胜出的版本。符合下节资格则续用；A→B→A 仍须取得本次证据。 |
| 同会话重启、重开、压缩后唤醒旧 owner | 不依赖热缓存，按该会话自己的有效记录恢复。空闲子会话等自己下次真实组装，不遍历并改写整棵树。 |
| 普通读取、未选过、仅在 `required` 中提及、已 `end`、已失效、角色已清除、新会话或 fork | 不创建、不复活、不复制。换回旧版也不重开。普通文件 Skill、未版本化来源原地改稿、内置来源沿用旧规则。 |
| 新版删方法、改名、换家族、被另一来源遮蔽、权限明确丢失 | 不迁。沿用对应失效原因，撤下有效旧文；不能按名称、相同正文或相同版本号接管。角色声明被删时仅撤该提醒，若正文仍合格可续用。 |
| 权限或目录暂不可证、预算不足、存储结果不明 | 不冒认新文、不退供旧文、不自动降级普通读。区分暂缺与确认失效；可重核时再试，不循环请求模型。 |

范围只含版本化集合的有效持久用途与已选个人角色。不要更改工具参数、加载器开关、宿主优先级、冲突胜者、持久化政策、工作流编写方式或 T/S。普通模式的角色和持久用途本来就可独立存在。关闭 `persistentUse` 不等于清角色；关闭 `skills.enabled` 继续按原机制撤两者。不得在插件中硬编码 `owner-*`、`lead-*` 或工程项目路径。

## 源码地图：从这里改，不从 UI 猜

| 步骤 | 真实入口与现状 |
| --- | --- |
| 归属和运行期 | [host.ts](../src/host.ts#L3147-L3187) 的 `workflowScope` 把受管子会话归到 `ownerSessionId`；[pre-step / idle](../src/host.ts#L4354-L4377) 调 `manager.begin/idle`。[manager.ts](../src/workflows/manager.ts#L218-L259) 的 `binding/current` 与 `boundSnapshot` 负责选版。保留现有行为。 |
| 来源 | [session-policy.ts](../src/workflows/session-policy.ts#L5-L35) 判版本家族；[loader.ts](../src/workflows/loader.ts#L33-L52) 的 `publicationIdentity` 含实际位置和伴生稿策略；[manager.ts](../src/workflows/manager.ts#L146-L176) 把登记 ID 与发布身份变成 `source`，令 `version=loaded.revision`。**同家族跨版本往往连 source 也变。** |
| 引用 | [use-storage.ts](../src/workflows/use-storage.ts#L8-L36) 的 `sameOrigin` 严格比较 `kind/source/version`；[role-storage.ts](../src/workflows/role-storage.ts#L55-L86) 用工作区、实际会话 ID 和创建时间选个人键并按修订 CAS。不要改成用主会话键。 |
| 当前断点 | [skill-use.ts](../src/workflows/skill-use.ts#L376-L416) 的无工具请求分支先逐个 `resolve`，不一致进 `losses`，落 `invalidate` 后再投影。必须在关闭旧用途**之前**判定是否可续用。不是在 `skill` 调用工具里遇错补选。 |
| 角色 | [role.ts](../src/workflows/role.ts#L158-L224) 的 `access` 当前遇到版本不等就失效；[prepareRole → uses.prepare](../src/workflows/role.ts#L273-L300) 是两个独立过程。只改用途账本，提醒仍会丢。 |
| 组装与见证 | [use-budget.ts](../src/workflows/use-budget.ts#L91-L125) 去重并定价；[use-history.ts](../src/workflows/use-history.ts#L17-L79) 复核旧块；[skill-use.ts](../src/workflows/skill-use.ts#L184-L260) 核实际请求。`check` 和 `body` 不能靠存储更新自证完整。 |

## 建议实现顺序

### R1　先证明可以跟随，不放宽 `sameOrigin`

给 `WorkflowManager` 增加一个插件内部的来源关系判定，角色和正文共用。输入是本次已核的 Agent / 工作区 / 运行快照、旧引用、当前胜出的真实定义及本次授权，不是模型传来的家族名。返回 `exact`、`refresh`、`invalidate(cause)` 或 `unverified`。`exact` 仍按原来的严格匹配；新分支仅认不同发行版本之间的连续性。

1. 沿用 `resolve` 对真实调用者、工具开关、完整目录、模型可调用性、本机资源与胜者的检查。普通 `filesystem`、外部 provider、跨工作区、无证据的同名项一律不能迁。不能从目录描述或正文相似度推断来源。
2. 复用[选择版本的家族判据](../src/workflows/session-policy.ts#L5-L7)，核同一已登记版本家族、同一解析后的发行父根、同种来源和 Git 分支、不同版本目录；主包和附加包按各自实际胜者判断。发布身份不是家族键，不能只比 `source` 或只比 `version`。来源换了但字节相同也要更新来源和资源定位。
3. **兼容现有 0.23.0 数据。** 旧行只有不透明摘要。可从同一工作区的可信注册表和已核根，按现有 `ownerToken(JSON.stringify([source.id, publicationIdentity(source, root).key]))` 正向重算旧来源，唯一命中才取家族。抽成与 manager 写入共用的函数。不要反解摘要、拼目录名、读旧私盘或要求模型先重选。已知旧登记删除、身份歧义或不同族不迁；临时读不到则 `unverified`，本步不供。不得因新策略无法证明旧身份而放宽原鉴权。
4. 新定义的身份和家族证据只在插件内流转，沿用 manager 对候选与 `get()` 返回定义的关联；不得把路径、家族表或正文放进工具回执。优先按本次可信配置建一次反查索引；不为每个用途扫描磁盘、查全部历史或解析每个旧包。并发换源、撤权或快照失效时废弃旧计划。

### R2　保留逻辑用途号，区分历史开通和当前版本

建议**同一用途继续用原 `useId`**，保留 `reason`、`required`、开通修订、原操作号及多用途独立退出。不要循环调用 `end` 和 `select`：那会产生空档、丢失多引用、使原句柄失效。无需给模型增加迁移工具。

- 在 [use-storage.ts](../src/workflows/use-storage.ts#L116-L185) 设计一种内部追加事件，例如 `refresh`，一次携带本会话的 `moves[{useId,from,to}]` 与确认的 `losses`。`from/to` 是不含正文和路径的精确来源三元组。只允许活跃的 workflow 引用，从当前版本转到已证目标。拒绝重复 ID、交叉归入两组、空变更和旧起点。一个方法的多个有效引用一起移动，同一请求只投一份正文。
- [UseStore.write](../src/workflows/use-storage.ts#L255-L268) 只准追加一个变更。先在内存构造完整下一状态，统一 CAS；冲突重读，不拿旧比较覆盖 `end`、撤权或后到的选择。回执丢失先重读已持久状态，不盲重放。同版再次进入，修订不增长。
- 严格解析现有 v1/v2，不改旧前缀。若新增事件，显式升级行格式，示例为 v3 加冻结 v2 末修订；保留 `legacyRevision` 对 v1 的含义。记录首次新写、版本单调性、重开重放、上限与旧读取器拒绝。现有限额与 `revision === changes.length` 不能直接忽略；迁移单独计有界额度，给每个当前引用预留 `end`、失效和撤权空间，容量不足不偷换旧文。
- [project / useOperation / usePage](../src/workflows/use-storage.ts#L198-L253) 分清**原操作事实**和**有效引用**。同操作号重放仍指原开通，不再执行，不能借用新版证明。活动列表、重读、新调用复用、`add`、关闭和最后退出按当前版本；检查 [shortReceipt 与复用分支](../src/workflows/skill-use.ts#L466-L492)，避免出现“回执标 A，正文证明 B”。关闭页按关闭时版本。重复选择不增用途。

### R3　用新状态组装第一步，不混用 A 的证据

1. 在 `access` 的准入分支按方法解析一次，收集迁移、真实失效和暂不可证项。写后重新取得当前证明，用**新** `active`、版本、资源目录、`methods` 生成 `projectUses`；不能带着旧 `opening(id).use` 继续判断当前身份。只读 `check`、`list`、`operation` 不触发补选或迁移。
2. `useId` 未变，现有 `previous.active.includes(useId)` 不一定发现换版。按变更修订或有效来源令旧基线/缓存失效，必要时重建受管基线，正文和资源都切 B。检查 `use-history`、`use-budget`、`skill-results`、`recovery`、`skill-use` 的 `replace`、`delivery`、`witness` 与同一步重试。旧版本的活跃块不得作为可选历史继续授权。原始事件、用户引文或压缩摘要不是当前指令，不删除宿主历史。
3. `required` 是已声明的组合，不是自动申请清单。B 删一项，仅让该项失效；仍活跃的方法继续，缺项不能 `complete`。窗口不足保留真实缺口，不能截断、拿 A 顶替或用迁移成功冒充 `verified`。B 真正完整入本次请求，且会话、用途、来源和当步证据全部相符，才可确认。
4. 在 `role.ts` 的个人提醒准入路径复用 R1；原来选过、B 仍声明才按 B 更新引用和正文，包括条件提示，未选不新增。不要让先到的 `current` 把可续用角色误清。角色表与用途表**没有跨表事务**：各自使用修订保护；用同一份有效来源复核投递，分写失败不得同时呈现 A 提醒与 B 正文。可证部分按本步约定供给，缺失部分下次准入重核。角色不是任务授权或正文完整性证明。

### R4　做完再改使用说明

实现与测试一起交付。更新 [使用指南](workflow-guide.md#temporary-uses)、[架构](architecture.md)、[加载规格](skill-loading-spec.md)、[迁移说明](../MIGRATION.md) 和 [验收记录](release-validation.md)，明确新的适用条件、旧数据保留、插件降级与工作流回选的区别。未兼容新记录的旧插件不能直接覆盖写回；需降级时按仓库备份与隔离恢复约定，不清账。

## 可直接照做的验收

### 首个红例的固定剧本

用虚构方法 `alpha`、`beta`，版本化目录 `v1.0.0` 和 `v1.0.1`。两版名称和目录描述完全相同，正文首、中、尾，资源文件内容以及 `alpha` 的 `dsh-workflows-role-context` 均用不同标记。模式和预算允许，目录完整，无同名冲突。**不要把夹具的预期正文直接塞进请求。**

1. 在 A 创建主会话和原生子会话 C，C 持久选 `alpha`、`beta`，两次均声明 `required=[alpha,beta]`，再给 `alpha` 增加独立用途。另选 `alpha` 提醒。用 `list` 核 3 个活动 ID、2 份正文、1 个提醒，记录修订和旧操作号。在实际请求上先证明 A 有效。
2. 让全组空闲。用真实工作流绑定入口使 B 生效，不靠重建子会话；确认 C 的 ID 与创建时间未动。给 C 一个无 Skill 名、无命令的普通续办输入。让合成模型在第一个请求只捕获输入，禁止它调用选用或重读兜底。
3. **决定性断言**：第一份具备完整目录、授权和预算的请求里，受管区 `alpha`、`beta` 正文各一份且完整等于 B，资源可从 B 的实际 `resourceBase` 读回，提醒为 B，不含有效 A。对比这一步的 `turn/step` 与工具事件，先于任何人工补载。只在第二步出现 B 是失败。历史引用不计作活跃块。
4. 让同一请求进入实际工具阶段核 `check`，预期 `complete`。`list` 仍是原 3 个 ID，所有当前版本指 B；按旧 ID `reread` 可核 B。重放 A 的开通操作不得认证 B；新操作复用活动项必须给 B。只结束一个 `alpha` 引用还供 B，最后一个退出后停止续供。下一稳定步没有重复刷新写入、重复正文或重复提醒。
5. 另做一个旧子会话 D，与 C 同属主会话但从未选用，D 不应得到 C 的用途或角色。让 C 在切换前休眠、切换后冷重开，再做一次第 3 步。

### 反例矩阵（实现时逐项交证）

| 编号 | 控制变量 | 必须看见 |
| --- | --- | --- |
| T1 | 只导入 B、会话固定 A、工作区不跟随、冲突保留 A | 绑定、引用、正文一致为 A；不是错误迁移 |
| T2 | 父忙、子忙、亲属全部空闲；手动切和自动跟随分别跑 | 在途不换；边界生效后旧子会话首个合格请求即 B |
| T3 | 只改另一个方法或资源；A/B 正文相同；显式 B→A；A→C 跳版 | 比实际来源、资源根、修订和本步见证，不能只搜文字；无变化不写账 |
| T4 | 同名异族、同路径异分支、普通来源、原地改稿、被宿主或其他包遮蔽、旧登记已删 | 不能自动接管；确认失效和暂不可证分开测 |
| T5 | B 删除 `beta`，或只删 `alpha` 的角色元数据；A 只有提醒而无用途 | 组合不虚报完整；正文与提醒按各自资格处理，角色不创建用途 |
| T6 | 已 `end`、已 `clear`、关闭再开启、切工作区、fork、新会话复用名称 | 不复活、不跨会话复制；只关持久化不误清角色 |
| T7 | 同名多用途、同组多个方法；重试、重复普通输入、冷重开、压缩 | 用途不增删、正文按方法去重、稳定后不重复写；一次退出不影响其他引用 |
| T8 | 目录暂缺、压力窗口、旧块被剪、PTC 同步多调用、重试换路由 | 不可证时不沿用 A 的见证；`check`、`body` 按真实请求回答，容量恢复后再核 |
| T9 | 在 CAS 前并发 `end`、换源或撤权；写入成功但回执丢失；角色/用途仅一边写成功 | 重开可恢复，不重复迁移、不交叉显示新旧、不夺回退出项、不丢其他用途 |
| T10 | 旧格式 A 热态及冷态直升、损坏行、上限附近、旧插件尝试读取含新事件的副本 | 历史可查，旧格式正常迁移，损坏安全拒绝，退出仍可用；无静默清库或降级写入 |

### 测试位置和命令

- 改 [workflow-session-policy](../tests/workflow-session-policy.test.mjs#L73-L120) 和 [workflow-cycle](../tests/workflow-cycle.test.mjs#L93-L127) 只测真实绑定与同组锁定；不能用它们代替 AgentLoop 见证。
- 在 [workflow-role](../tests/workflow-role.test.mjs#L160-L223) 加上述首个红例与冷重开。原来的原地改稿、普通 `filesystem` 换版、遮蔽和撤权用例仍应失效；不要批量改绿 `source-changed` 断言。
- 在 [workflow-use-storage](../tests/workflow-use-storage.test.mjs)、[workflow-use-budget](../tests/workflow-use-budget.test.mjs)、[skill-loader-receipt](../tests/skill-loader-receipt.test.mjs) 覆盖历史/当前视图、重复请求、容量和故障注入。在 [workflow-skill-results](../tests/workflow-skill-results.test.mjs) 防止旧正文折叠成新引用。
- 复用 [Web 启动与升级夹具](../tests/fixtures/skill-loader-web/README.md) 和 [skill-loader-check](../tests/skill-loader-check.test.mjs)，在隔离 Profile 安装真实候选归档，分别验证普通与 PTC、持久组合、冷恢复和受管区。使用本地合成模型，不用真实业务会话。

以下是**后续开发**的首轮命令，不是已执行结果。在插件仓库的独立干净检出下，以 Bash 运行。先备好 Node 24.22.3、pnpm 11.8.0、原版 DSH 0.4.0-alpha.1 及锁定依赖。`RUN` 指向仓库外新建的 0700 磁盘目录，用 `df -T` 确认不是 tmpfs 或 `/tmp`。带旧版或归档前提的测试不纳入默认通过数，必须另备输入补跑。

```bash
set -euo pipefail
test -f src/workflows/skill-use.ts
test -d "${RUN:?设置为新建的仓库外私有目录}"
test -f "${DSH_CONTROLS_HOST_ROOT:?指向原版 npm CLI 根}/package.json"
df -T "$RUN"
mkdir -m 700 "$RUN/tmp" "$RUN/home" "$RUN/dsh" "$RUN/cache"
export TMPDIR="$RUN/tmp" TMP="$RUN/tmp" TEMP="$RUN/tmp"
export HOME="$RUN/home" DSH_HOME="$RUN/dsh" XDG_CACHE_HOME="$RUN/cache"
unset DSH_MATTPOCOCK_BUNDLE_ROOT DSH_CONTROLS_CLIENT_BUNDLE DSH_PROFILE_DIR
export DSH_CONTROLS_HOST_ROOT
node --version; pnpm --version
pnpm install --frozen-lockfile
pnpm run build
node --test --test-reporter=tap --test-concurrency=2 tests/workflow-{session-policy,cycle,role,use-storage,use-budget,skill-results}.test.mjs tests/skill-loader-receipt.test.mjs
```

`workflow-session-policy` 读取 `lib/`；部分夹具直接读取 `src/`。每轮先构建，不能用旧生成物。定向命令不能代替 [完整双列和打包命令](skill-loading-plan.md#tests)。另备旧版完整来源、匹配的宿主根、归档及真实散列；按 [Web 夹具说明](../tests/fixtures/skill-loader-web/README.md#L41-L58) 配强制开关。`DSH_WORKFLOWS_PREVIOUS_ROOT` 的既有 v0.15.0 用例不改指 0.23.0；0.23.0 活跃态另建夹具。缺依赖、跳过、取消和零命中都不算通过。

## 交还清单

- [ ] 先交旧实现在首个红例中的实际失败位置；新版普通与 PTC 都在首次合格请求通过，无需模型重选。
- [ ] T1–T10 各有用例与结果。分开记录绑定、用途、提醒、实际请求及回执；不存会话原文或真实个人数据。
- [ ] 同一候选提交完成构建、源码与解包验证、旧态直升和重开。核生成物、包大小及 SHA-256，记录未跑项与回退办法。
- [ ] 更新设计、指南、迁移与验收记录。只按明确授权交付；不碰在用 Profile、宿主源码、工程工作流发行目录或真实票据。
