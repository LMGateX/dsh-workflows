# DSH Workflows 验收计划与结果记录
[最新：0.18.0 整包验收](#v0180) · [0.17.0](#v0170)

<a id="inbox-rc4"></a>
## 工作区收件箱接管前置实测 · 原版 rc.4（2026-12-22，非新版验收）

对照为 `40bd3a5841ab40ef62ea251e64922ddd0269b150` 的 v0.17.0（只读归档 SHA-256 `c127f5775d53013db8c3ec9550805ed4090b35b4ffb7aca0e2f40d56c39de4a4`），另有不装插件的原生列。Linux、Node 24.22.3、pnpm 11.8.0，原版 Web CLI 0.3.0-rc.4，Standard 和 PTC，隔离 HOME、本地脚本模型。按[归档环境](../tests/fixtures/skill-loader-web/README.md#L49-L57)运行 `node --test tests/delivery-web.test.mjs`：5/5，无跳过。包括原 3 组与新增 2 组**反例对照**，不是 I2 通过。

1. **旧版副本。** [观察器](../tests/fixtures/skill-loader-web/delivery-observe.mjs)用同一接收会话的原生 ID、确版与有序块对照真实请求。一个子会话发含中文、换行、引号和反斜线的进度，结算省略末文。两预设均从 1 份变 2、3 份。PTC 同程序再查两次，直接展示与 JSON 串间夹独立诊断，累计 5 份；下个程序不调收件工具，重显保留值与其 JSON 串，累计 7 份。内层调用有 ID，外层相同文本无逐段身份；仅改工具 render 不覆盖 JSON 串。此计数器针对原生及完整 JSON 行，未证明任意排版、分片或压缩后的去重。
2. **原生中断。** 两预设各 5 次，每次新建空白配置档，用真实直属子会话向空闲主会话发送唯一输入。在申领后的 `agent/pre-step` 或 `step/start` 后的 `agent/request`（仅测试观察，不作为产品写点）暂停；确认尚无该条 `user/message` 和新工作请求，刷新会话。取消组同步调用 `cancel({kind:"user"}, {keepInbox})`，确认信号、序号和再次刷新。专用退出码 86 与阶段回执须同时吻合，再用同一 HOME 在另一进程恢复。不是正常退出、硬件断电或远端回执证明。

| 中断点 | 两预设各自冷开结果（原文均仍在入队日志） |
|---|---|
| 申领后未入步，无取消、清队取消、保队取消 | 三种均为入队 → 申领 → 补 `turn/end(interrupted)` → 原 ID 重新入队；队列 1、提交 0、请求 0。 |
| 入步未追加，无取消、清队取消 | 两种均为入队 → 申领 → `step/start` → 补 `step/end`、`turn/end(interrupted)`；队列 0、提交 0、请求 0。 |

原先断言“清队后 0 件”和“入步未交可从队列或提交找回 1 件”分别实见 1、0。`keepInbox` 是调用选项而非取消原因；[清队](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/core/agent-loop/src/inbox.ts#L185-L190)对已空队列不追加事件，申领的丢弃标志只在内存。[原生投影](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/core/agent-loop/src/inbox.ts#L100-L113)在入步时已清申领。**所缺事实是该原生 ID 的持久处置决定，不是正文。** 用入队记录一律补会复活已取消输入，只读提交则漏掉未交件。需要宿主按原 ID 持久区分清队与保队、将申领结清与入模消息提交绑定或提供可恢复的交接状态；维护者于 13:19（UTC+8）选择 A，确认按已持久结果恢复、把不明件单列待核。见[技术停点](inbox-takeover-plan.md#stop)。

## 0.16.0 · P6 整包验收（2026-12-21）

原版 DSH `0.3.0-rc.4`，Linux，Node 24.22.3，pnpm 11.8.0。全版比较 `2958c6e4d9dcdfd4c67411caf135bc9b5e941a4a` → `24ed63586b648c9a643345ae9f849321a096f8bb`；主线合入点 `046b8eeaa9a32b548b33643ce179729da3bc5839`。非作者 `loader-p6/final-spec` 与 `loader-p6/final-standards` 分别复审 141 个文件，规格与规范通过。低风险建议：SDK 可见段的解析可共用，展示和执行核权须保持独立。

归档 `lmgatex-dsh-workflows-0.16.0.tgz` · 1,390,191 B · SHA-256 `8a3981ebb369384355789672f0734da044ea671c34f380f5f6f1d2a8bd040987`。严格校验 571 个文件，其中 136 个 JS / 声明生成物，无软链。独立 Git 导出重包逐字节一致。验收记录不打入归档。

按[重建命令](skill-loading-plan.md#tests)与[实页入口](../tests/fixtures/skill-loader-web/README.md)，分别从该候选独立干净检出、按锁安装，使用独立临时磁盘目录。两列都绑定同一只读归档、摘要与完整旧版根；源码列用默认路径，解包列再设 `DSH_MATTPOCOCK_BUNDLE_ROOT`、`DSH_CONTROLS_CLIENT_BUNDLE`。`node --test --test-concurrency=4 tests/*.test.mjs` 两列各 210 个文件、**2,196/2,196 通过**，无跳过、失败或取消。不支持路径变量的仓库单测仍按源码对照，不累计。

`MATTPOCOCK_SKILLS_SOURCE` 指向独立输入仓：使用 `git fetch --no-tags` 分别从 `source-lock.json` 的 `repository` 取 `refs/tags/v0.3.1:refs/tags/v0.3.1`，从 `upstreamRepository` 取 `refs/tags/v1.3.2:refs/tags/v1.3.2`，检出前者。后者须是上游原始对象 `85cbec972d7a79c278c793d272f7fc715850fad4`，不能使用分发仓同名标签。核实两个目标提交与校验器摘要后重跑了原断言。

实页 2/2，另验 390px 中文浅色和英文深色详情、图片与加载器卡片无横溢（1/1，不代表完整移动流程）。先前候选误拒在读取正文时才补资源或可选字段的提供方，本版已与原生对照修正。测试不使用外部模型，不评估在线遵循率或纯文字离场。归档安装可能访问依赖仓。

- **V01** skill-loader-switch: clean / installed，同一 rc.4 实际 Standard/PTC/Creator 原生模块、首目录、普通声明和用户直调相等；Creator 原排除，Chat/Minimal 无 skill。
- **V02** skill-loader-settings + policy + switch：实页保存、撤销、重挂、冷启两次再退，退回先列可见用途；压缩后的两模式同会话双向恢复；卸载看冷启模块和普通读。 实页卸载 restart-required/unmanaged-plugin，冷启无 Workflows，Standard 仍真读。
- **V03** skill-loader-switch：高层改动/相同覆盖、删除、主行关闭、缺 selector 和失败后释放，核当前归属、原因、无双读。
- **V04** skill-loader-policy + settings：协作关，A 继承、B 显式开；全局关只撤 A，提醒和普通读仍在，重开不复活，B 删覆盖后继承。
- **V05** skill-loader-settings + workflow-role + controls-persistence + model-tool-selection：陈旧草稿、未核工作区、旧写法与无权保存不覆盖；存储注入清退异常，重开前拒绝，恢复后清退已证。
- **V06** skill-loader-consumption + catalog：标记误用拒绝无正文修订 0；普通/正文示例仍普通读，slash 过滤去重，外来文本非用户指令，目录短裁剪不丢要求。 同胜者补 URL、whenToUse 或 path 时，持久化开、关普通调用与原生值及渲染相同；已声明矛盾、固定执行主机越界、读权撤回仍拒；真实 Web Standard 与 Creator 可普通读，不建持续引用。
- **V07** skill-loader-consumption lifecycle：Standard 工作流、PTC 本地方法不打印回执，选用/复用/add/两次 end 全文 1→1→1→1→0；旧普通历史与其他正文保留。
- **V08** skill-loader-access + consumption + policy：双入口、受限子会话、审批拒绝/撤权、同形工具与来源遮蔽、退回同名副本均不能借权；原版本机正例。
- **V09** workflow-role + workflow-use-storage：丢回执后冷重查自动操作号，同参同引用、异参冲突；CAS 竞余量一胜，旧 end 不影响新引用；PTC 7 个长声明 7 页、17 份审计回执各 ≤8192 B。
- **V10** skill-loader-check tail/contract：业务 read 输出单独展示；未查已有缺项提示，尾查 not-selected，同程序补载 not-provided，下步 complete；空集、intent、未知、普通历史、声明结束均核。
- **V11** skill-loader-check shadow/pressure/withdraw：完整后同程序遮蔽拒 add，无关读取保留；压缩、撤回重开与换小窗不沿用旧通过，仍能核因、结束或补选。
- **V12** workflow-use-{budget,pressure,storage} + consumption：8400 安全边界再多 1 拒绝，8 引用同一 68 KB 篇，32 KiB 保守路径；Web 110k 拒 / 512k 供同篇，PTC 160k 同步两次准一项。
- **V13** workflow-role、workflow-use-storage、controls-persistence、skill-loader-upgrade：旧包复现挤出与登记无文；跨工作区、冷恢复、原号、撤权、分叉、新行旧包拒载和隔离旧备份读回；旧包真实用途升级仍可查退。 新旧独立 tgz 不同路径，v0.15.0 标签重包 SHA-256 c291e11a510bb4195faec867db9b2e9e37ccdad47b7d7ec64f484f836e51532b。rc.4 直装 changed=true application=applied，未禁用卸载。
- **V14** skill-loader-check authoring + workflow-authoring-{skill,provider}：实装助手单独可见；四对中英示例、成员仅 4；PTC 双组合送达，旧约每次调用/新约复用时 11–19 和 11–20 均 complete，前者补正复测，后者仍核送审。
- **V15** verify-package + verify-isolated-dsh + 同包双矩阵、实页与升级：预检、Git 导出独立重包字节一致，136 个生成物、571 文件、0 软链；headless 两个隔离 Profile stable/beta 语料各 27 与源码一致，工作区未核则不放行。

**实际合入点**：与受审候选 Git 树相同，锁装、编译、预验包、严格验包通过，归档逐字节一致。原作者重跑 `skill-loader-catalog` 11/11，解包 `skill-loader-{catalog,consumption}` 20/20。主线独立重建、`pnpm exec tsc -p tsconfig.client.json --noEmit`、绑定合点包 `node --test --test-concurrency=2 tests/{skill-loader-upgrade,skill-loader-check,workflow-role,workflow-use-storage,workflow-authoring-provider,plugin-locale-metadata,client-settings-dom,source-ingestion}.test.mjs` 133/133，无跳过。实页及完整两轮取同树同包结果，不重复计数。

已复核 P4 专树、缓存及本地临时分支正常清退。

P6 验收后，已确认专树、私有测试目录及本地临时分支正常移除。全部合入点和重建依据保留在主线；未改上游方法、通道或用户工作流。

## 0.16.0 · 可选 Skill 加载器｜分项证据

[验收矩阵](skill-loading-verification.md)中的分项检查，**不等同于发行归档通过**。各行列出交付候选 → 实际合入点。相同用例的复验不累计。Linux，Node 24.22.3、pnpm 11.8.0；以原版 DSH 0.3.0-rc.4 的安装目录作 `DSH_CONTROLS_HOST_ROOT`，独立磁盘 `TMPDIR`、`TMP` 和 `TEMP`；`pnpm install --frozen-lockfile && pnpm run build`。涉及 Web 的装配测试只用隔离 Profile。

- **P5** `ea98438eaf625efd4391581f01bce62b651459e6` → `139a3b552eeefeaddb7b647fcf9b064b9929d6cd`。V14 的文字与发现：`node --test --test-concurrency=2 tests/{workflow-authoring-skill,workflow-authoring-provider,workflow-release-authoring,workflow-identity,workflow-edit-tool}.test.mjs` 候选和合入后均为 24/24。助手一项、四对文件；独立示例四项、四对。原生 Registry 同时发现五项，成员仅四项；11–19 补正，11–20 仍核送审。未据此推断归档实际投递。 非作者独审：loader-p5/spec + standards，同版规格和规范均通过。
- **P1** `49c7076cbd57f47e667cb7070097b0675d957994` → `630de8dede34f65aafa50d86fdb73adef5fa8016`。V04/05，原生宿主下策略、稀疏继承、旧版本拒写、新客户端草稿和冲突。DSH_CONTROLS_PREVIOUS_ROOT 取 v0.15.0 的 lib 和 package.json；303/303，编译变体 9/9。 合入后 `node --test --test-concurrency=2 tests/{controls,controls-persistence,policy-gates,client-settings-dom,client,model-tool-selection,model-interface-contract-guidance,model-contract}.test.mjs` 165/165，编译变体新增用例 9/9；不作为实页或真实清退结论。 非作者独审：p1-spec 与 p1-standards，同版规格和规范均通过。

- **P2** `2b8b49bd4304cddb2deea5f352865cb26339fe4d` → `0d39c7b71d4bd5c812058dd008a355046066069b`。V09、V12、V13 存储层。`DSH_WORKFLOWS_PREVIOUS_ROOT` 同样取 v0.15.0，冷构建后用 `DSH_MATTPOCOCK_BUNDLE_ROOT` 指向该构建。`node --test --test-concurrency=2 tests/workflow-use-*.test.mjs tests/{workflow-role,workflow-identity,workflow-session-policy,silent-compaction-input,silent-replay,silent-ptc-sdk}.test.mjs` 73/73。真实 JSON 域验证 CAS 竞争、丢回执后重开和原号查询、8,001 条历史的索引与分页隔离、旧记录升级及旧包拒新账。原版 TokenMeter 与可控压力下，8 个引用同一篇 68 KB 方法只算一份正文；窄窗不挤旧项。 合入后源码用 `workflow-use-*`、`workflow-role` 加 P1 上述八套 213/213；冷重建用途、角色 48/48。独立串接撤回谓词重开后，A 因持久化关闭失效、B 覆盖允许且仍活动、C 总闸关闭失效。此处不是 Host 自动接线证明。 非作者独审：loader-p2/spec 与 standards，同版规格和规范均通过。
- **P0** `aea8db63abae7946698da937a75298620ccc3d5b` → `5a82a4f32f3552416442702307cd161d305f3861`。V01、V03 与 V02 的装配部分，`node --test tests/skill-loader-web.test.mjs` 5/5，隔离 Web 的 19 个真实启动进程。独立最小替换体实证三种预设冷启切换；比较首请求声明、目录和调用。保存并热重挂不提前切换，覆盖、自定义和移除不被抢占；缺件或挂载失败保留或恢复原生。未启 HTTP，不能替代生产加载器、实页或同归档复验。 合入后单独从 Git 导出九个夹具文件，不依赖本仓产物，原版 Web 复跑 5/5。 非作者独审：web-spec 与 web-standards，同版规格和规范均通过。

P1、P5 验收后已复核其专树及本地临时分支正常移除，两个实际合入点均保留在主线历史中。

- **P3** `51c8412500c05236ae4f09aa80f2e2ff6fd2e85c` → `134adb9017a4d9b1cd290da776e9c537f6b5f538`。V01–03 装配、V06–09、V12–13。阶段包（非发行包）SHA-256 `4c54e90305353dc7c78dc7afd97fed728bedd08a8469d16f41a83f72cba39092`，1,377,417 B，571 个文件。`DSH_CONTROLS_TARBALL`、`DSH_CONTROLS_TARBALL_SHA256` 绑定只读包，`DSH_MATTPOCOCK_BUNDLE_ROOT`、`DSH_CONTROLS_CLIENT_BUNDLE` 绑定解包根和其 `lib/client.js`。旧根还包含原 `generated/catalog.json` 与 `vendor/mattpocock-skills`。角色、策略、SDK、存储、容量等定向 272/272。`node --test --test-concurrency=2 tests/skill-loader-{switch,consumption}.test.mjs` 14/14，原版 Web 在隔离目录加载已验解包内容。真实 Standard 和 PTC 各步正文 1→1→1→1→0，缺项提示随声明结束。重放自动号、同名工具双向遮蔽、同一历史退回、标记普通读受限降级、原生审批管线均核验。110k 窗拒、512k 窗完整投递同篇，缩回后仍可查退。160k 下同程序两次新增只接纳第一项。未据此推断实页或最终发行效果。 合入后锁构建、严格验包与逐字节比对一致；`skill-loader-consumption` 9/9，`skill-loader-access`、`workflow-role`、`workflow-use-pressure` 58/58。 非作者独审：loader-p3/spec 和 standards（两处 SDK 解析可共用是非阻断建议），同版规格和规范均通过。

P0、P2 的隔离构建、专树及本地临时分支已正常清退，合入的夹具及回归均随仓库保留。

- **P4** `88bdb928f9b43882c0ccb1c3a39fbb0344a98366` → `7913d9ca4757f55153bca999e482b909ea6fbe66`。V02、V04–05、V10–11。阶段包 SHA-256 `3ae042544fbbc182329a7e4d5a89aa401192c44cd91d878d70f0ee7b798688dd`，1,384,084 B，571 个文件。定向源码与同包解包各 343/343，包策略 34/34。按[真实 Web 输入](../tests/fixtures/skill-loader-web/README.md)运行 `node --test --test-concurrency=2 tests/skill-loader-{check,policy,consumption,switch}.test.mjs` 25/25，`node scripts/skill-loader-browser.mjs` 2/2（Playwright Test 1.66.1、沙箱 Chromium 161.0.8219.4）。真实 HTTP 下直装归档，核保存、撤销、重挂不切、两次冷启、退回前可见用途和再启原生；卸载报 `restart-required/unmanaged-plugin`，重启后确认已移除且原生真读。继承与覆盖跨工作区隔离，旧草稿冲突，清退失败拒绝重开（隔离存储注入，不是实页故障）。真实 PTC 保留工作结果，缺项、同程序补载和下步依次为 `not-selected`、`not-provided`、`complete`；回退后 Standard/PTC 同名副本不可续供。 合入后重建逐字节一致，直装 `check`、`policy` 11/11、解包边界 5/5，实页按同树同包复用。 非作者独审：loader-p4/spec 与 standards；ux 另核发现性和反馈，修复保存失败时旧清退提示未消失的问题。两项复审通过。

已复核 P3 专树、缓存和本地临时分支正常清退。

## 2026-12-20 · 0.15.0 本会话临时 Skill

**权限提示：`workflows_skill_use` 是独立工具。** 按工具名限制 `skill` 的部署须同时覆盖新入口。未覆盖它的第三方动态审批组合不适用。目录可见不授予执行权限。

候选 `aad9f6fb0cb40791f599ef4e27bd92c2cce77e75`，Linux、Node 24.22.3、pnpm 11.8.0、TypeScript 5.9.3。专树按锁安装，`DSH_CONTROLS_HOST_ROOT` 指向原版 DSH `0.3.0-rc.4`，未改宿主、预设或正在使用的 Profile。此次返修取代早期候选 `48d704d`，旧归档不得发布。

- `node --test --test-concurrency=2 tests/{workflow-role,silent-compaction-input,silent-replay,scaffold,engine-gate}.test.mjs` 源码 **49/49**。再用 `DSH_MATTPOCOCK_BUNDLE_ROOT` 指向同一归档解出的 `package`，`node --test tests/workflow-role.test.mjs` **31/31**。均无失败、取消或跳过，不累计，不是全仓回归。
- `temporary use` 系列用真实 AgentLoop 和脚本模型观察工作请求：标准工作流选用、重读、新增、部分结束、末次结束的插件正文份数 `1 → 1 → 1 → 1 → 0`。原生工具、斜杠及个人职责独立。真实 Node PTC 不打印回执仍有本地 filesystem 完整正文；同批退出后选其他方法保留一次退出提示。另核遮蔽、版本变化、注册撤回、guard 拒绝、超限、压缩、冷恢复、分叉、禁用与不可识别格式。竞争与丢回执在挂载工具与存储端口注入故障，重开后查原操作。
- 原生 `register()` 复制真实文件全部字段、路径和正文也不能登记或维持用途；真实本地文件 65 字符名称能选用、冷恢复和结束，原职责限制不变。复核提示以及重开后按原操作号、结束页查得的来源变化、权限撤回和策略禁用原因。未能验证的虚拟副本标为 `unverified`。不将 rc.4 的运行时对象差异当作第三方 Provider 身份证明。
- `scripts/verify-package.mjs` 预检及严格只读验包：独立复建 Host/Client，85 个 vendored 文件。未改客户端、许可和制包规则，沿用上轮这些范围的客户端类型及许可测试，不计为本轮重跑。`pnpm pack --json --skip-manifest-obfuscation` 产生 `lmgatex-dsh-workflows-0.15.0.tgz`，555 个文件，无软链接，1344817 字节，SHA-256 `c291e11a510bb4195faec867db9b2e9e37ccdad47b7d7ec64f484f836e51532b`。仅增补本记录时重包须逐字节相同。
- `scripts/verify-isolated-dsh.mjs` 在两个全新 headless Profile 用原生插件管理器分别安装源码与同一归档，未核工作区不提供运行时 Skills；已装工厂在另一个同版原生注册表的 stable、beta 报告与源码逐字节一致。仅检验挂载及语料，功能依据上面的真实请求。未启 Web、未调用外部模型、未测试网络最终载荷。

## 2026-12-19 · 0.14.2

候选 `d6cdde457e51595b9724edcf9a0d831bc34b4dce`。使用独立隔离安装的 DSH `0.3.0-rc.4`、Linux、Node 24.22.3、pnpm 11.8.0 和 TypeScript 5.9.3；未使用版本豁免。

- [事项级回执契约](DECISION_RECOMMENDATION_RECEIPTS.md)：真实 Node PTC 和 AgentLoop（脚本模型）验证 `inspect` 只打印摘要，下一合法请求仍能恢复具体事项的短句和精确字段。撤权后的真实压缩保留问题而不带旧候选。普通、仅裁决、读/详情、回执重放、并发答复、投影失败及 8 KiB 边界均有回归。
- 显式配置原生宿主、导航、恢复及锁定上游。源码全量 **2,077 / 2,077**；绑定解包 Host/Client 与原 `.tgz` 重跑 **2,077 / 2,077**。两轮均无失败、取消或跳过，不累计。客户端类型检查、Host/Client 复建、85 个 vendored 文件和上游分发 `v0.3.1`／原作者 `v1.3.2` 验证通过。
- `pnpm pack --json --skip-manifest-obfuscation` 与严格只读验包通过：551 个文件，无软链接。`lmgatex-dsh-workflows-0.14.2.tgz`：1334110 字节，SHA-256 `723fdb3e81cb1c29e8383c2cff0bfd30dba2196fafb6c11677bd6f0bac388160`。正式提交只追加本记录，重包须与已验收制品逐字节相同。
- 一次性 headless Profile 分别安装源码与同一归档，两者 stable/beta 原生注册表逐字节一致。另用默认 Web 层的无监听夹具验证归档安装、挂载 Skills 和保留原生子代理。未启动替代服务，未做浏览器视觉或在线模型遵循率测试。

## 2026-12-18 · 0.14.1

候选 `56040d9fb1af2bf4adba4761118a5f4c4fe4834f`。宿主源码取 [DSH `dsh-v0.3.0-rc.4`](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.4)，校验到 `22a53e17f6b4c38096bfa655da76c46f2f9887b3`。Linux、Node 24.22.3、pnpm 11.8.0、TypeScript 5.9.3；独立克隆和临时 Profile 使用 npm 发布的精确宿主，不安装到当前 DSH。不依赖宿主版本豁免。

- 按[宿主接口复核](host-capabilities.md)锁定 DSH、对应 Cordis SDK 和依赖。冻结锁安装、Host 与 Client 构建、Client 类型检查、签入产物逐字节复建及 85 个 vendored 文件校验通过。使用 distribution `v0.3.1` 的锁定 tag、提交以及原作者 `v1.3.2` tag 复核上游，再生成结果无变化。未改变插件运行代码、Skill 正文、渠道或 Provider 优先级。
- `pnpm pack --json --skip-manifest-obfuscation` 产物通过预检与只读归档校验：551 文件、无软链接。`lmgatex-dsh-workflows-0.14.1.tgz` 为 1332046 字节，SHA-256 `02b519358356633aa72bc3838381b30dd749313d4fb90fa6dde0f141cb043f6e`。正式交付只增补本记录；按最终提交重建须与候选包逐字节相同。
- 在独立干净检出上指定精确宿主、导航、恢复和锁定上游。源码回归 **2,072 / 2,072**；绑定解包的 Host 和 Client、实际 `.tgz` 及其摘要后，同一套回归 **2,072 / 2,072**。两轮均无失败、取消或跳过，不累计。
- 从源码和 `.tgz` 分别安装到一次性 headless Profile，stable 和 beta 的原生 Skill Registry 报告逐字节一致。另一一次性 Web Profile 从归档安装后只检查组合配置：标准与 PTC 的 `tool-skill` 保留，内置聊天预设完全未被改写；原生工具根在该配置下只暴露两个网页工具的测试注册，拒绝 `skill`、Workflows 工具与 `subagent` 的测试注册。未启动 Web 服务。
- 未测试浏览器视觉、真实在线模型或 macOS/Windows 的 `computer-use` 同名胜者。

## 2026-12-17 · 0.14.0

候选 `187b3f29f40fbf9a08e9257f75ecb4ffd7bc892e`，DSH 0.3.0-rc.2、Node 24.22.3、pnpm 11.8.0、TypeScript 5.9.3。两个全新检出按锁安装。正式提交仅补本记录；交付须重建并与已测归档逐字节相同。

- 从 distribution v0.3.1 与作者仓库 v1.3.2 分别取来源，核标签对象及锁定提交。首次只用分发仓同名标记时上游检查拒绝；未更改锁或验证器。客户端类型检查、Host 和客户端生成、签入产物复建、vendor（85 文件）及再生成核对通过。
- 除 `DSH_CONTROLS_HOST_ROOT` 外显式提供导航、恢复和锁定源，源码全套 **2,072 / 2,072**，绑定解包 Host 和 Client、原 `.tgz` 及其摘要后 **2,072 / 2,072**，均无失败、取消或跳过。相同测试不累计。未配置导航或缺上游的早期检出不计。
- `pnpm pack --json --skip-manifest-obfuscation --out ...`。默认打包缺 `packageManager`，另一次中间检出少一行编译产物，均被拒绝且未交付。最终只读验包与预检通过：551 个文件、无软链接，`lmgatex-dsh-workflows-0.14.0.tgz` 为 1331711 字节，SHA-256 `f4526ce4af6726b333bf4aac228d7de46d6167b22c04abbadc9c7749d240e08a`。
- 一次性 headless 环境分别安装检出和归档，stable 和 beta 的独立原生注册表报告逐字节一致。以归档与单独的 26 成员双语工作流实测：明确选用、查专项不换职、原生直属回件开关对照和 PTC 结束通知。只对本步符合条件的指路，未附加唤醒或改派；不以结束证实业务完成。
- 固定规格、规范和可发现性复核后补测：已注册外层处理器删光或只删结束通知、外层直接进入、关闭后恢复、同一步动态区段改变重试。参见[宿主适用边界](architecture.md)。还覆盖权限写入、同文新 ID、分叉、冷恢复、重绑、压缩、原文保留等。用户开启需在目标 profile 设置 `eventReminders`，示例覆盖层已通过配置解析；默认关闭。
- 本轮模型适配器按脚本出调用，非在线模型遵循率或计费测试。未启动替代 Web，未做浏览器视觉验收，不声称对同次装配期间第三方临时重排最外层有终态保证。

## 2026-12-16 · 0.13.0

候选 `ad8ba5df2f12df2d2a6f04d044441c2ff7699327`。从干净提交独立检出并按锁安装依赖。Node 24.22.3、pnpm 11.8.0、TypeScript 5.9.3、DSH 0.3.0-rc.2。正式提交仅补本记录，发行包须重新生成并与验收归档逐字节一致。

- 两条上游来源均核到锁定的标签与提交，vendor 和再生成无差异；客户端类型检查、宿主及 Web 客户端构建、严格预打包和只读归档检查通过。
- 源码和绑定归档的完整测试各 2,062/2,062，均无失败、取消或跳过。包括原生与 PTC 工具调用、角色撤回、压缩与冷恢复、普通与 Team 的权限和状态提示。两轮为相同用例，不累计。
- 独立 headless 环境分别从检出和归档安装，stable、beta 的注册表报告逐字节一致。用解包入口在隔离测试主机加载一套 23 成员的双语工作流，验证本人选用、临时查阅不换职、分叉隔离、换职清除及会话恢复。模型响应用脚本，未测在线实际模型遵循率、费用或浏览器视觉表现。
- `lmgatex-dsh-workflows-0.13.0.tgz`：1326811 字节，SHA-256 `f3bc08438d2b8f3b026935c32635d5770e5b96d3d7f998fb55b61cea43d92755`。

## 2026-12-16 · 0.13.0 发行前的本地源码验证

在 `6afd4f72` 基线上用 Node 24.22.3、TypeScript 5.9.3、DSH 0.3.0-rc.2 的隔离副本验证。`DSH_CONTROLS_HOST_ROOT` 指向本机 CLI 安装根，`TMPDIR` 及输出在专用目录；宿主和客户端编译到副本。既有已发版记录见下文，不适用于本候选。

| 入口 | 已观察的边界 |
| --- | --- |
| `tests/workflow-loader.test.mjs`、`tests/workflow-role.test.mjs` | 元数据格式、旧头部、按实际胜者与版本选用、本人隔离、同名遮蔽、并发 CAS、跨轮重开、关闭再开、写回确认丢失。未选不写，重复有效选择不换修订，旧修订不能跨过清除。 |
| 同一角色套件的真实宿主路径 | 真实 SkillRegistry、工具、AgentLoop、JSON 域与 JSONL 会话；记录完整请求。压缩前后、分叉、替换和清除；原生 `startActivation` 单次首派、下级选用并以 `sendMessage` 直接交回，原人收到后在没有第二条用户指令时调用下一项夹具工具。`compactNow` 使用真实压缩器和可控计量。PTC 使用真实注册和调度、无状态解释夹具；选择结果不复制短文。按 DSH 固定启发式，在仅有方法工具的夹具中，首步工具声明开销：原生 88 → 201、PTC SDK 586 → 697 估算 token；并非模型账单。 |
| `tests/consumption-tool-selection.test.mjs`、`tests/ticket-closeout-dispatch.test.mjs`、`tests/decision-interaction.test.mjs`、`tests/workspace-silent-host.test.mjs` | 普通与 Team 的工程、资料任务观察；同总数换票、部分覆盖未知、关联和未关联混合、原生收件未知、原生消息顺序、工具隔离与决定交互；不按业务类型发命令。 |
| `tests/client-input-progress.test.mjs`、`tests/scaffold.test.mjs`、`tests/package-artifact.test.mjs` 的清单断言 | 原生客户端夹具中区分关联负责人、候选报告和验收。构建清单含两个私有模块及声明，共 116 项 JS / DTS。不是运行中 GUI 的更新。 |

**边界**：模型适配器离线按脚本出调用，工作、用例目录、团队图和计量数据为夹具；不是模型自行调度的遵循率、实项目交付或生产会话试验。没有修改当前 Profile、运行开关、发布包或宿主。未测宿主永久删除（该版本无此公开能力）、历史摘要抹除、跨域原子清理或未挂载插件的回放。侧表保留和清除见[实现说明](architecture.md)。未制作交付包，未安装或发布。早期隔离核包中一次 `development.tgz` 临时清单检查通过，用例随即清理临时文件；另一归档验证在源码副本没有 Git HEAD 时停在前置检查，未验证交付归档。后续显式排除这两项。

## 既有基线与验收记录

下表区分自动验证、组合测试与未覆盖范围，证据和复现步骤见下文。

| 编号 | 操作与判据 | 状态 |
| --- | --- | --- |
| V01 | 对照原标签与新包的构建、渠道、Skill 名称及正文、协作入口；验证旧插件配置未改变 | 基线、命名空间与隔离安装通过 |
| V02 | 三种目录分别覆盖 A/B；从非 Home 目录读取相对资源；测试空目录、双匹配、错误入口和不可读路径 | 格式、目录、资源与异常样例通过 |
| V03 | 并开两个不同绑定的工作区和一个关闭工作流的工作区；分别检查列表、斜杠调用、按名称读取和全局默认变化 | 原生 Registry、Agent、工具及 DOM 分项通过；未实测冷浏览器菜单 |
| V04 | 业务分支缺少目标目录时绑定自选分支；只推进目标分支，比较两端实际提交、正文、相对资源及工作树前后状态 | 通过 |
| V05 | 连续保存、手动刷新、破坏描述文件、删除并恢复分支；记录变更到可用的时间、错误提示、旧版本状态和恢复结果 | 自动与手动刷新、失败恢复通过 |
| V06 | 执行中更改绑定及内容，检查父子任务、Worktree、重启恢复、明确撤权以及过期刷新结果 | 存储重开、运行冻结、撤权及 UI 分项通过 |
| V07 | 主包与两个附加包制造重名，再与宿主重名；验证解决前后的实际调用对象和移除效果 | 通过 |
| V08 | 交叉检查 Matt、外部 A、自建 B、无工作流与协作关闭、仅裁决、完整协作；按计划第 5 阶段逐项回归，特别覆盖慢进度读取和权限变化 | 分项回归通过；非全排列 |
| V09 | 从干净检出按公开说明构建、安装、升级及回退；核对发布目标、许可、第三方声明、制品与版本说明 | 构建及隔离安装通过；首版无同名旧版可升级 |

## 验证环境与复现

- Linux、Node 24.22.3、pnpm 11.8.0、Git 2.47.2。使用单独安装的 `@deepseek-ai/dsh@0.3.0-rc.1` 及匹配 SDK，参见[原版复核](upstream-baseline.md)。每次运行使用空白 HOME、DSH_HOME、TMPDIR，禁用遥测。没有把插件装进日常使用的 DSH。
- 源码：`pnpm install --frozen-lockfile --ignore-scripts`，`pnpm run build`，`node scripts/verify-vendor.mjs`，`node --test --test-concurrency=5 tests/*.test.mjs`。宿主相关变量和发行源检出要求见原版复核。
- 严格打包：在干净提交执行 `node scripts/verify-package.mjs --prepack`，再运行 `pnpm pack --json --skip-manifest-obfuscation --out <绝对路径>`；记录 SHA-256、字节、提交及 pnpm 版本，设置为只读，使用 `verify-package.mjs --tarball` 核对精确清单、模式、逐字节内容及生成物。
- 原生安装：`scripts/verify-isolated-dsh.mjs` 对检出和只读归档分别创建新的 headless 配置，核对配置、渠道和原生 Registry；`tests/plugin-manager-compatibility.test.mjs` 另测 Web 组成下的真实 PluginManager 与 Typert 调用，不启动 Web 监听。
- 归档绑定：按原版复核设置 `DSH_MATTPOCOCK_BUNDLE_ROOT` 和 `DSH_CONTROLS_CLIENT_BUNDLE`，另传只读 `DSH_CONTROLS_TARBALL` 和 `DSH_CONTROLS_TARBALL_SHA256` 重跑。绑定入口使用解包代码；源码专用测试仍检查检出，不能把两轮数量相加当作不同用例。

## 2026-12-15 · 0.12.1

候选 `34e9a0074a2d4abb50c5b97bb47f2882c2869770`。独立检出、依赖、HOME、DSH_HOME、TMPDIR、上游镜像和 DSH 0.3.0-rc.2 副本。正式提交只补本记录，发行包须与候选逐字节一致。

- 先在 0.12.0 复现：已经排除译稿的历史版本因手动模式误阻塞另一版。修复后断言不查询未变化版本的保护键。变更项覆盖编辑、暂停、未发布正文、译稿不匹配、缺失链接、手动派生与反向恢复、过期修订及无变化请求。
- 工程工作流隔离副本回放：重建两版保护状态，确认 v0.1.1（手动，排除）、v0.1.2（自动，保留）的发布摘要分别与现场一致。用解包代码统一为排除，旧版完整保护记录、工作区及会话绑定不变。逐一读取新版 23 个成员并枚举实际资源，配对 46、排除 46、保留 0，样本工作树干净。
- 源码与绑定归档各 2,047/2,047，零失败、零跳过；解包专项 92/92（宿主夹具仍使用检出源码）。React DOM 覆盖中英文逐版清单和错误提示，未做真实浏览器视觉验收。类型、构建、vendor、上游再生成、严格验包、隔离安装通过；stable、beta 注册表报告分别逐字节一致。包 1319851 字节，SHA-256 `2f9e4eeeb1b9aa05ae9b0e4342e9d07840032bf934a8772d58c3029205b97225`。

## 2026-12-15 · 0.12.0

候选 `f16a256ed1a10ca83a07ca12d7201809a85cad50`。独立检出、HOME、DSH_HOME、TMPDIR、依赖、上游镜像和 DSH 0.3.0-rc.2 副本；正式提交仅追加本记录，以归档逐字节一致为交付条件。

- 源码与只读归档绑定分别 2,040/2,040 通过，零失败、零跳过。另以解包模块运行 Git、策略、加载与运行专项 87/87，夹具仍依赖源码宿主。覆盖旧配置保留、混合家族阻止新增、统一策略与并发修订保护、发布保护、无效引用整组拒绝、父子在途快照、固定版本、WFS1 兼容、WFS2 重开统计和未配对文件保留。
- 客户端类型、生成物、vendor、上游再生成、预打包与归档检查通过；547 个文件，1316661 字节，SHA-256 `c322046e0589b023ae6722fa2aaa7d46f8c22229575405daa2515dbbacb432e0`。独立 headless 安装的检出与归档在 stable、beta 上分别产生字节一致的 Registry 报告。React DOM 交互覆盖默认勾选、关闭、旧配置冲突、统计、确认与过期拒绝；未实测图形浏览器布局。
- 在隔离 Git 仓库复制工程工作流两个发行目录，使用解包的 Manager、Provider、存储与加载器，分别对 v0.1.1 和 v0.1.2 执行排除 → 保留 → 排除。每步重建 Manager，逐个读取 23 个 Skill 并枚举实际资源；两版各有 46 对，快照内中文伴生稿依次为 0、46、0。样本原件无变动，未迁移用户配置。

## 2026-12-15 · 0.11.0

受测候选 `eeba9c4f01318619875c5b39a1a9579d18794812`，独立检出、HOME、DSH_HOME、TMPDIR、上游镜像与 DSH 0.3.0-rc.2 副本。仅在候选后补本记录，正式归档要求与受测字节一致。

- 源码和只读归档绑定各 2,024/2,024，零失败、零跳过，不累加。归档绑定使用上列四个包路径及校验变量；另解包复测工作流及 Git 相关 73/73，原生宿主夹具仍需要检出中的 TypeScript 依赖。
- Node 24.22.3、pnpm 11.8.0。复用独立复制的依赖，pnpm run 尝试重装，改直接运行与 build 相同的仓库 tsc 与客户端生成器；客户端类型、vendor、上游再生成、预打包和逐文件归档校验通过。547 个文件，1311071 字节，SHA-256 `55b8642ae95c0d97b16903bdcef5957f0417faf99a174e861207b607ac9715ac`。
- 在隔离宿主安装检出和归档，stable、beta 两份原生 Registry 报告分别逐字节一致。真实 PluginManager 与 Typert 组合验证新会话默认跟随、固定与解除；React DOM 夹具覆盖统一导入、直接保存、主项和附加包版本策略、旧会话固定、回退及恢复跟随。未实测图形浏览器布局或模型语义选路。
- 业务仓库夹具覆盖同号软件发行、尾注不符、拆分提交、普通合并与 squash、历史改写、脏工作树、失效的预览、运行冻结、并发固定、冲突回退与持久快照恢复。另将两套实际工程工作流发行目录复制到隔离仓库并构造历史基线，使用解包代码识别 v0.1.1、v0.1.2，分别加载 23 个含正文及描述的成员。不改使用方仓库及已有绑定。

## 2026-12-15 · 0.10.0

候选 `66c30668cbf8fcc61ffea2d56f99d89c1d909ac8`。独立工作树、HOME / DSH_HOME / TMPDIR 和 DSH 0.3.0-rc.2 副本；未使用真实用户会话运行测试。

- 源码全量 1,996 通过、0 失败、3 项来源测试因缺本地镜像跳过；补齐固定发行对象和上游 v1.3.2 后，来源套件 12/12（含三项）通过。两个仓库的同名标签指向不同对象；仅在临时镜像取上游标签，核对指向锁定提交，未修改来源锁。
- 客户端类型、构建复核、vendor 与再生成、预打包和只读归档验证通过。默认 pack 移除 packageManager 的包被拒绝；按上文保留清单打包，541 个文件、无符号链接，1,297,147 字节，SHA-256 `acb6c2fc72fb7073219d4291d68e8c5062d5962f66bebe6029070048ca688da9`。隔离 headless 安装双渠道 Registry 报告逐字节一致。
- 解包后以测试夹具指定归档编译模块与客户端，工作流和工程样例 97/97。原生目录与预步骤夹具覆盖首轮、去重、压缩后恢复；另测同名来源、撤销、不完整目录、索引长度和标签转义。双语创作范围和 Guide 描述规则有独立断言。
- 额外演练：隔离复制 gateway 的 `software-engineering-workflow` v0.1.1，将原始问题作为本轮输入。以归档的 Manager、归属处理器及原生目录/加载器验证首轮索引与 23 个成员逐项加载。外部提供方用完全相同的名称和描述覆盖 verification，原生目录不重发，归属仍剔除该项。未调用模型，不能据此承诺模型选路、缓存命中率或 Web 视觉效果。
- 最终归档绑定全量（含固定上游镜像、归档 Host / Client、正式只读包及 SHA-256）1,999/1,999，0 失败、0 跳过。

## 2026-12-15 · 0.9.0

候选 `7b0763bfc4a686f7b2b776f2f827c484a9fcf466`；`e995e1e` 只修正了版本拒绝测试（避免把正式版本当作负例）。独立工作树、独立 HOME / DSH_HOME / TMPDIR，使用隔离 DSH 0.3.0-rc.2 与锁定 SDK。

- 源码和归档绑定全量各 1,993/1,993，零失败、零跳过；直接解包工作流 90/90。构建、客户端类型、上游核对与再生成、严格预打包与验包、隔离 headless 安装、两个渠道原生 Registry 对比通过。
- 11 项新增测试覆盖双语预设、版本比较与错误输入、目录和链接边界、工作区与会话隔离、回滚、真实 React DOM 操作、匿名引用及 CAS 重试。发现和登记不改变绑定。运行中的切换被拒绝，空闲后明确切换才更新。
- 额外隔离演练：挂载正式候选包的工具与 Provider，在 v1.0.0 生效期间，为 50 个双语 Skill 制作 v2.0.0。创作区、暂存区和精确新目标各准备一次，均无需事务。两次校验均识别 50 对；检查脚本执行位和重复创建拒绝，旧版发布记录不变。发现、预览、登记、改选后旧会话仍读第一版，切换后才读第二版。
- 两进程传递序列化 SDK 存储夹具：0.8.0 正式包开始事务后留下未应用草稿，0.9.0 复用事务 ID、基准与开始时间，确认旧正文仍生效，预览和应用后切换。未重放真实用户会话、未做图形浏览器视觉或多宿主并发写测试。
- 539 个普通文件、0 个符号链接，1,293,085 字节，SHA-256 `b374c0c2c5148c48095e884a4e324566fbacb25c045db9f3efe2f757c4deb17e`。

## 2026-12-15 · 0.8.0

候选 `47669489df5d8de4c3df29d2bda37cdbbd3d33b1`。独立工作树，空白 HOME、DSH_HOME、TMPDIR，隔离 DSH 0.3.0-rc.2、Node 24.22.3 和锁定 SDK。

- 源码、只读归档绑定各 1,982/1,982，零失败、零跳过。解包工作流测试 79/79。构建、客户端类型、vendor 与分发源再生成、严格预打包与验包、隔离 headless 安装双渠道 Registry 报告比对均通过。
- 挂载工具夹具中，未绑定集合无需事务，绑定后一次 `prepare` 覆盖 50 个双语 Skill、十轮改写及新增第 51 个 Skill。期间发布记录不变、Provider 仍读旧版，最终一次 `finish` 才切换。覆盖别名去重、多来源预检、部分成功重试、并发接管、受限路径、超大回执、旧快照及匿名变更提示。
- 两个独立进程加载 0.7.0 正式归档与本次归档，传递序列化 SDK 存储夹具：旧版 `begin` 留下草稿，新版 `prepare` 复用原 ID、基准和开始时间，验收后才应用。未修改真实历史会话、未测浏览器视觉效果或跨宿主并发写。
- 534 个普通文件，1,279,937 字节，SHA-256 `459cb2deb647ee1051d1e6fe01ac60eb1354f7ad5464d76bf0ffcc0ef9ac60b2`。

## 2026-12-14 · 0.7.0

候选 `fe69f8a0b46e32bad68197195a3b2bb78edacc6e`。独立 Git 工作树、隔离 HOME / DSH_HOME / TMPDIR 和 DSH 0.3.0-rc.2，使用锁定 SDK 和本地编译器。

- 源码、只读归档绑定各 1,964 项通过，0 失败、0 跳过。直接解包的工作流测试 61/61；另用解包的管理器与挂载工具夹具验证从无主包启动助手、起草并检查、首次绑定切换、事务中关闭助手、原 ID 完成后新版可读。
- 覆盖工作区隔离、CAS 与重开、同名优先级、英文资源、双语 DOM、未创建子目录、跨工作区与持久会话、重叠键、链接和有界诊断。未在真实浏览器操作或模拟跨宿主并发写。
- 定向校验修正新模块的精确清单及切换请求夹具。旧提交检出的测试缺少新增模块，在包含全部生成物的干净候选提交重跑通过。构建、客户端类型、vendor、分发源再生成、严格验包和隔离 headless 双渠道注册报告比对通过。
- 530 个普通文件，1,273,370 字节，SHA-256 `59ae20c21c2f1f7b6bbdaa3a6d1790796771d204eb0135bd801f3933cd1fb2f6`。

## 2026-12-14 · 0.6.0

候选 `ed708f1dfac46e4d9fe55a833eed18b816663931`。独立 Git 工作树、锁定 SDK、单独的 HOME / DSH_HOME / TMPDIR 和 DSH 0.3.0-rc.2。

- 源码、只读归档绑定各 1,944 项通过，0 失败、0 跳过。另在直接解包目录验证管理器、加载器和来源指纹 34 项。隔离 headless 安装后两渠道检出与归档 Registry 报告逐字节一致。构建、客户端类型、vendor、分发源再生成和严格验包通过。
- 覆盖模拟时钟前进一年、同一持有者幂等恢复、跨会话接管、拒绝旧确认和旧 ID、并发 CAS、撤权、0.5 暂停兼容、损坏快照、二进制和可执行位、Git 来源、工具和双语 DOM。定向回归发现另一管理器完成发布后旧目录未失效，补充恢复时的失效通知后重跑通过。
- 重建宿主夹具并移除工作副本后，原会话仍能读取原正文及取消事务。另用三个独立 Node 进程加载解包代码并传递序列化的 SDK 存储夹具：开始并写草稿 → 恢复同一 ID、读取旧版、预览并完成 → 核实新版和事务已关闭。未模拟断电、跨宿主并发写或实际浏览器视觉效果。
- 526 个普通文件，1,263,124 字节，SHA-256 `0f2eb0468dd5c34e9c953780654e0676fa4c03f4ed103f521933b719103d24f2`。

## 2026-12-14 · 0.5.0

候选 `0459e2aac31985b1b3773ca5fc8fe42c09ebf5a5`。独立 Git 工作树、空白 HOME / DSH_HOME / TMPDIR，沿用隔离的 DSH `0.3.0-rc.2` 和锁定 SDK。

- 构建、客户端类型、vendor、重新生成比对、严格预打包和临时归档端到端校验通过。开发期未提交时验包夹具从旧 HEAD 取出 0.4.1 而被 0.5.0 版本门禁拒绝，未放宽校验，改在干净候选上重跑。
- 源码与只读归档绑定各 1,935 项通过，0 失败、0 跳过；另在独立解包目录直接运行加载、来源指纹和管理器 27 项通过。两渠道临时 headless 安装的检出与归档 Registry 逐字节一致。
- 覆盖按来源静默合并、相同内容不刷新、真实 Git 分支推进、父子快照、手动模式、跨会话占用、过期/重开保护、预览与校验失败、真实工具到管理器及双语 DOM。重开验证使用新管理器和原存储，不是异常断电试验。未做浏览器视觉或模型效果评测。
- 526 个普通文件，1,257,690 字节，SHA-256 `b999dd029d5f2016ffae5b9af155927cd5f6a64c84dd8443ac6d09838797f041`。

## 2026-12-14 · 0.4.1

候选 `a23f087815187803b671c4a1e411cedf293680f6`。本轮将上述复现环境中的 CLI 和 SDK 替换为 `0.3.0-rc.2`，原生验收显式指定 `--expected-dsh-version 0.3.0-rc.2`。核对 [DSH 标签源码](https://github.com/deepseek-ai/deepseek-harness/tree/3c8592f5417a5cb74e52832ac656260f3a3b58ee) 与 rc.1 的差异，见[宿主复核](host-capabilities.md)。

- 冻结安装、构建、Client 类型、分发源再生成比对与 vendor 校验通过。真实宿主版本检查接受 rc.2，拒绝 rc.1、rc.3 和正式版版本字符串，未使用版本豁免。
- 源码和只读归档绑定各 1,923 项通过，0 失败、0 跳过。覆盖 Web 组合下原生 PluginManager 挂载、停用与恢复。临时 headless 配置中两渠道的检出与归档 Registry 报告逐字节一致。未修改日常 profile，未做浏览器视觉或模型评测。
- 严格验包：526 个普通文件，0 符号链接，1,252,283 字节，SHA-256 `e6f5f6768d07bbb1076ced558eb8ef4dbf20d222c851160915267b107004f8f6`。

## 2026-12-14 · 0.4.0

候选 `a4a54b1df4f85e387187a99165d269b0fbebebae`，使用上述隔离环境与 DSH 0.3.0-rc.1。历史版本的两种工作流格式验收不再作为现行加载规则。

- 编译、Client 类型检查、vendor 校验与专项测试（87 项）通过。源码全量和只读归档绑定全量各 1,923 项通过、0 失败、0 跳过。
- 外层旧清单不会变更目录选择、登记名称、磁盘内容摘要或主附包 Skill 描述。覆盖显式子目录、双匹配、Git 提交与执行摘要、中文伴生隔离。示例仅打包 Markdown，双语创作 Skill 继续引用五个协作工具。
- 原生 headless 两份安装报告一致。隔离 Web 组成（无监听）用 PluginManager 从 0.3.0 升至 0.4.0，检查工作区覆盖、修订与会话绑定，再通过 Typert 切换至 Superpowers 和带有损坏外层清单的创作包副本。真实 Agent 可读更新后的英文路由指令，资源快照不含入口中文稿。未做登录浏览器视觉检查或模型执行评测。
- 严格验包：526 个普通文件、0 符号链接、1,252,064 字节。SHA-256 `7a24659b720a5b6a398e8002bf9f44acdaa8e2aa2a645b1c3e796be66d854f32`。

## 2026-12-14 · 0.3.0

候选 `82e10e452263be0981a8bd09103b4c56454f255c`，DSH 0.3.0-rc.1，独立 HOME、DSH_HOME 和 TMPDIR。

- 源码与绑定只读包两轮全量各 1,920 项通过、0 失败、0 跳过。Host 编译、Client 类型检查、构建和 vendor 校验通过。
- 首次 prepack 因清单测试仍有未提交改动而停止，纳入最终提交后重跑通过。严格归档 528 个普通文件，0 符号链接，1,252,800 字节。SHA-256 `dde70395837352a2d61eeaddc7e620509ac5f6353862a90b40eab6e28de93f1d`。
- 27 + 15 项 Skill、50 + 66 对中英文 Markdown；比对基线、原文及隔离快照。严格清单保留 10 项上游脚本的执行位，不自动运行这些脚本。两种 headless 安装报告逐字节一致，Matt stable / beta 各 27 项。
- 隔离 Web 组成（无监听）以真实 PluginManager 演练 0.2.0 → 0.3.0，Typert 验证修订、工作区覆盖和会话固定值。首次探针在新提供方挂载前请求遭拒，修正等待条件和探针子进程缺少的目录读取导入后通过。显式切换后真实 Agent 可读 `using-superpowers`、其资源目录不含中文稿，原 `tdd` 不再可读。
- DOM 测试覆盖主项、附加、默认值及旧登记 ID 冲突。未人工验收登录后的浏览器页面，未调用模型评估上游工作流。

## 2026-12-14 · 0.2.0

验证候选 `54d05e3dc6deef1c225612dd37db558652202958`。复用下述隔离运行约束，每项使用独立临时 HOME、DSH_HOME 与 TMPDIR；未启动替代 Web 服务，未读取个人会话作为测试数据。

| 检查 | 结果 |
| --- | --- |
| 构建与发行包 | Host 编译、Client 类型检查与构建、vendor 校验、严格 prepack 和归档校验通过。246 个普通文件，0 符号链接，762430 字节。SHA-256 `5256db455ddfe3c9b0db7c96f75e1e065320c5f07c464a248924d4314373b262`。 |
| 源码与归档 | 全量两轮各 **1,909 通过，0 失败、0 跳过**。归档绑定适用的宿主、插件管理器与客户端测试，源码单元测试仍检查检出。 |
| 原生验证 | 独立 headless 安装报告逐字节相同，stable / beta 各 27。真实 Web 组成（禁用监听）、PluginManager、Agent、Typert 验证库和工作区分开保存、拒绝跨范围写入、已有绑定切换及读取隔离后的资源。 |
| UI 与加载 | React DOM 47 项通过。覆盖配置导航、未保存草稿、重名会话与标题回退、引用范围、空闲限制、加载失败保留快照。实际归档的创作、工程、通知、短笺四个集合分别加载 1、10、2、1 项；隔离前后执行正文相同，隔离后无配对中文资源。 |
| 升级演练 | 独立 Web 配置安装 0.1.0，建立已绑定会话，另将工作区设为关闭。通过管理器移除旧包并装入已核验 0.2.0，等 Agent 可读取后，用 Typert 复查修订、工作区覆盖和已有会话绑定均保留。 |

初测发现 React 样式简写冲突和标题夹具错误，改用独立样式属性、从客户端已授权目录取标题后重测通过。第一次升级探针在安装返回后立刻请求 Remote 遇到 `gateway/definition-unavailable`，改为等待宿主挂载并通过真实 Agent 查询再复核；管理器返回与异步接口就绪不是同一时刻。

另用三个独立模型上下文直接阅读示例指令：空页码修复选择诊断、实现、验证；跨模块筛选先询问导出范围并给出串行替代；双语创作区分“已询问”和“已获授权”，未回复时停止。这是指令试读，不是 DSH 端到端模型调用或语言稳定性评测。未做真实浏览器视觉验收。

## 2026-12-14：0.1.0

1. 先对原标签执行独立验证，详见[结果](upstream-baseline.md)。导入后首次子集 142 项通过。首轮迁移回归有 59 项失败：新增语言服务被错误写成强依赖、测试只处理 controls 子目录、历史工具改名前后排序发生变化、开发中生成物未同步。改用可选语言服务，扩展测试解析范围，校正排序并统一重建，UI 专项 97 项、其余复测子集 123 项通过。
2. 注入错误的 idle 参数曾导致快照测试未释放；按真实事件传入 ID 后通过。新原生重名测试也明确区分无会话工作区编辑与目标会话已首次读取的情形。干净检出 `108aebd` 全量 1,896 项通过。
3. 初次绑定裸归档 1,895 项通过、1 项失败：未安装依赖的解包目录没有 yaml。真实安装正常。测试夹具现在验证归档声明的 yaml 版本与锁定版本一致后再解析；真实安装测试仍由插件管理器直接消费归档。新增宿主同名和 A/B 示例组合用例。
4. 最终候选 `a052ecb55590a9ee00485bae7750ce8f3ee47d90`：严格验包 203 个普通文件、0 符号链接、724598 字节，SHA-256 `397c9c300933b6d98744abadcdc2697293f9a098f35eadd23c9fb95a2037f801`。源码和归档的独立 headless 安装报告逐字节一致，stable、beta 分别 27 项；未经核验的工作区拒绝加载。 源码全量与绑定只读发行包两轮各 **1,898 项通过、0 失败、0 跳过**。

## 0.1.0 验收边界

- 原生 Agent、Remote 及 Registry：`tests/plugin-manager-compatibility.test.mjs`、`workflow-host.test.mjs`、`workflow-manager.test.mjs`。覆盖安装、切换、配置恢复、操作员限制、子代理归属、跨工作区同名内容及冲突。未在个人 profile 或实际浏览器中操作。
- 加载与刷新：`tests/workflow-loader.test.mjs`、`workflow-manager.test.mjs`。临时仓库和两个 Worktree 验证分支读取；另用双工作区真实注册表验证无需点击刷新的变化通知，单次约 2.1 秒，不是性能保证。
- 协作与 UI：原生激活、DOM 操作、慢响应、裁决、Team、历史、工具选择、Worktree 等按测试场景覆盖，并非每种工作流与每种协作模式的全排列实机验收。未调用真实模型、未启动替代服务器、未做人工视觉验收或多版本原位升级。冷会话斜杠菜单限制见[宿主分析](host-capabilities.md)。

<a id="v0170"></a>
## 0.17.0 · 普通模式交付、直属回件与方法送达（2026-12-22）

**比较与合点**：原版 Web DSH `0.3.0-rc.4`，Linux、Node 24.22.3、pnpm 11.8.0。`e6ee6f52ea7cfb8df244b739bcbd15da64a7c91f` → `43ecc78696804d21bc565eb369b44be3f0d0c802`（4 提交、124 文件），主线快进至同一提交。后续本记录不入包。独立非作者 `wf17-spec`：F1–F6、I1、L0/L1、0.16 存量接续通过；`wf17-standards`：规范通过，无未结建议；`wf17-ux`：交互专项通过。各自在完整比较上复核修订和影响，均为只读评阅，不替代执行。

**复建**：按[验收入口](delivery-verification.md#run)与 [Web 夹具](../tests/fixtures/skill-loader-web/README.md)，每列独立干净检出、按锁安装、构建、检查生成差异，隔离磁盘、身份和冷启目录。沿用 0.16.0 记录中的双源输入；旧数据回归根为 0.15.0，直接升级取 `v0.16.0`。`DSH_WORKFLOWS_ENGINEERING_ROOT` 为单独核过 123 项清单的 v0.11.0 原包，清单 SHA-256 `6bf0e52f394fa1b4f2c7f322225e82fa29cf8904648772bfb94208e115ad29e6`。所有必需宿主开关置 1，未取用在用会话作样本。

- `lmgatex-dsh-workflows-0.17.0.tgz`，1,458,434 B，SHA-256 `c127f5775d53013db8c3ec9550805ed4090b35b4ffb7aca0e2f40d56c39de4a4`。严格校验 595 文件、0 软链，含 160 个生成物。独立 Git 导出重包逐字节一致。隔离 headless 安装 beta/stable 源码与归档报告一致；静默准入 12/12。
- 两列绑定同一只读包，解包列另指 `DSH_MATTPOCOCK_BUNDLE_ROOT`、`DSH_CONTROLS_CLIENT_BUNDLE`；每列 `pnpm test` 默认 220 文件，**2,334/2,334**，无失败、跳过、取消或待办。固定读取源码的测试仍是源码对照，不将两列相加。
- Playwright Test 1.66.1 + 匹配沙箱 Chromium，直连隔离同包 Web，**3/3**。七行核对、确认授予事实后另授正文、责任关联、批选、断线、冷开、撤权，中英明暗及 1024 px；另核加载器切换、策略与恢复。独立副本只将第七行预期换为错误标记，实页实际为 `chapter-7`，在原断言失败。非在用页面的视觉确认。

**实测与限制**（按[规格](delivery-spec.md)）：

- **F1/F2**：`skill-loader-upgrade`、`delivery-responsibility` 等核真实升级的任务、裁决、委派、有效用途及第二代 T；旧放位不影响新代。负责人、助手运行、同一供方多个消费者以及关联版本分开；修正成员报告时供方尚在跑，结束后漏列待核的问题。七持四显、第七项变化、等数互换、稀疏摘要和续读均有断言。
- **F3**：`delivery-web`、`delivery-inbox` 核原生信与结算分件、跨切点提交、选旧件、分片、陈旧处置冲突及重开。原先申领后清队或拒入会残留未提交 1、无缺口；按 rc.4 事件序列复现并重查，冷热均移出在途、标缺口，不臆断已取消，不泄露提案。此例是事件重放，非实机竞态注入。
- **F4**：原生单件对照与同种子突发分开。11 个直属子会话 22 件，L0/L1 各 2 次工作请求、0 摘要，提示 0/1。Standard、PTC 混合流程各 9 件，相对脚本预计 17 次的额外工作请求为 0，另各压缩一次。提示不主动唤醒。
- **F5**：`workflow-use-budget` 与 Web 实际 `stream(request)` 核触压边界、真超额、撤权、重试和部分补供。Standard 主协调双方法、PTC 整票人双方法各与 tdd、verification、verification-suites 及真实子会话选中回件同窗，压缩与冷开后各份正文恰一次，引用版本不变。
- **F6**：重放、并发、撤权、静默、越权和输出上限回归。75＋11＋8 共 94 件合成批，分 3 批后重开，86 件已办、8 件当前，列表响应 36,222 B，回执 4,916/4,917/4,617 B。源码列 30 组中位/p95（ms）：冷读 14.47/19.27，热读 7.95/15.13，三批合计 7.90/14.03，重开 7.43/10.57。非线上指标。

新交付授权默认关闭，启用后默认 L0，L1 另选。I2 与 L2 未启用、未经试验；不提供旧插件兼容层。模型对端为本地脚本，不证明理解或在线遵循率；真实供应商 usage 未测，不推计缓存命中率或节费。

<a id="v0180"></a>
## 0.18.0 · 工作区收件箱接管和裁决阅读（2026-12-22）

**比较**：`40bd3a5841ab40ef62ea251e64922ddd0269b150` → `853573ed5ee269683168482555d927b81de319ea`，4 个提交、98 文件。非作者独立 Spec（spec18）、Standards（standards18）、交互（ux18）均复核相同端点，通过，无遗留发现。后续验收记录不入包。

**复建与验包**：Linux，Node 24.22.3、pnpm 11.8.0、原版 DSH Web 0.3.0-rc.4。按[合版命令](inbox-takeover-plan.md#closeout)和 [Web 的强制输入](../tests/fixtures/skill-loader-web/README.md)在私有磁盘独立 HOME、缓存与临时目录执行。两个干净检出各自按锁安装、重建、检查客户端类型、双源及预打包，再凭五项记录核验实际包。双源输入沿用 0.17.0；工程共存样本仍为独立 v0.11.0 发行树，清单 123 项逐件验证。

- `lmgatex-dsh-workflows-0.18.0.tgz`：1,481,014 B，SHA-256 `68daac32a722ce01c992309ecf1e85e2f03395d1b65b04428c0471d272fef482`。两包逐字节相同；599 文件，含 164 个构建输出和 85 个上游文件，0 软链。隔离 headless 安装源码和归档的 beta、stable 两通道报告一致。静默请求 12/12。
- 两次 `pnpm test` 都绑定上述同一只读归档及摘要。源码列与同包解包 Host/Client 列各 223 文件、**2,403/2,403**，失败、跳过、取消、待办均为 0；固定导入源码的用例仍是源码对照，不相加。保留 0.15.0 完整旧根，0.16.0、0.17.0 均实包直升、冷启及二次重开；真实旧授权、撤权、历史起点、任务、委派、裁决、第二代 T、用途和 0.17.0 的处置与责任按原断言回读。升级回执均为 applied，但同进程版本读回仍为旧版，重开才见新版。
- `node scripts/skill-loader-browser.mjs`：Playwright Test 1.66.1、沙箱无头 Chromium 161.0.8219.4，隔离回环原版 Web 同包前后端，**6/6**，无重试或跳过。核空工作区、并发与继承、两主会话隔离、本人授权及交错收件、重开撤权、加载器和持续用途。裁决核长问题、全文背景、选项和影响的顺序、窄屏，以及填草稿不写、保存后网关独立读回。非安全 HTTP 缺 randomUUID 由 DOM 另验。

**交接与边界**：

- Standard、PTC 真实子会话给空闲与忙碌主会话送信，核通知首次正文为 0，重复读、刷新与 PTC 完整行复显每个同版原件只保留 1 份。忙闲子会话分别核回信；工作区在途切换顺序为原生、通知、通知、原生。重试、压缩和冷开核选中原件与五篇方法共存。11 子会话 22 件突发用 Standard 做原生和接管、L0/L1 对照；94 件长日志为合成事件、冷扫与分页，非 94 次真实投递。
- 以[原版反例](#inbox-rc4)为对照，两预设各 7 个接管进程断点：入队、申领、入步、已提交、未落盘清队与保队、入步后取消。按维护者 A，不能证明交付时保留原件待核，不另唤醒；未持久取消可能按原 ID 退回。另验拒入后下封仍可接管、卸载后冷开新件原生。旧请求头可能仍有历史声明；卸载后的实际调用被拒。
- 首轮发现运行计数变化导致冷开邮件冲突，已将历史责任核对与实时 S 依赖分开；对照 0.17.0 修正撤权起点，补齐同批次排序、超大责任分片及拒绝后接管。实页冷启动错误原先可能被退出断言覆盖，已分开启动与命令期限并保留双错，仍拒绝非零退出。
- 确认范围是已核原块、完整工具行或完整分片链，不推断任意转述、手工改排或节选。模型对端为本地脚本；未测在线遵循率、费用、硬件断电或当前用户页面。安装不启用工作区接管，不切换工作流，不自动重启。

<a id="v0181"></a>
## 0.18.1 · 当前收件箱（2026-12-22）

- 比较 `187c054523d878a4a1495a035db424753b95110f` → `4721f11c6b104ad5f7d2302d0e45730c123067a1`，2 个提交，19 文件（含生成客户端）。Spec、Standards、UX 三位非作者独立复核通过。初读改为「核实中」，共用未核实判断，补英文短通知、撤权原因断言。验收记录自身不入包。
- Linux、Node 24.22.3、pnpm 11.8.0、原版 DSH Web 0.3.0-rc.4。沿用 [0.18.0 隔离输入和双列命令](#v0180)，在私有磁盘的两个干净检出按锁冷建、校验类型和双源、检查跟踪输出和归档。`lmgatex-dsh-workflows-0.18.1.tgz` 1,483,492 B，SHA-256 `9e0ac677c9dab46638d810270a40cf77197da302b72a70ecace4b12cfc1d5e30`，两包逐字节一致，599 文件、164 个构建输出、85 个上游文件，0 软链。隔离安装 beta/stable 报告一致，静默请求 12/12。
- 源码和同包解包前后端两列 `pnpm test` 各 **2405/2405**，均无失败、跳过、取消或待办。固定导入源码的检查仍作源码对照。0.16.0、0.17.0、0.18.0 直接升级、冷启及重开通过；0.18.0 保留全局开及工作区独立关、授权与撤权、旧件和责任。隔离管理器回执 applied，同进程包版本查询仍可能指向旧包，冷启验证新版本。
- 原版 Web 同包隔离实页 Playwright Test 1.66.1，沙箱无头 Chromium **6/6**，无重试或跳过。核对未选会话、免重启提示、工作区来源、显式选择后的原生投递、短通知与撤权原因，含断线、并发覆盖拒绝及窄屏。组件另核错区、迟到、初读、未知与中英文。未核用户当前标签页视觉，不代表每条在途消息均会接管。
- 首候选使用 `umask 077`，非发行 GNU tar 夹具从临时检出复制的普通文件为 0600 而非预期 0644，三条断言及父用例失败。正式重测保留 0700 私有父目录，在其内按默认 022 建测试文件，原规则及正反断言不变，两列均通过。
