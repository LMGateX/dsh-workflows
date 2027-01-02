# DSH Workflows 验收计划与结果记录
[0.38.1 整包验收](#v0381) · [0.38.0 整包验收](#v0380) · [0.37.0 整包验收](#v0370) · [0.36.1 宿主适配](#v0361) · [0.36.0 整包验收](#v0360) · [0.35.0 整包验收](#v0350) · [Skill 误失效复现](#skill-access-gap) · [0.34.0 整包验收](#v0340) · [0.33.0](#v0330) · [0.32.0](#v0320) · [0.31.0](#v0310) · [0.30.0](#v0300) · [0.28.0](#v0280) · [0.27.1](#v0271) · [0.27.0](#v0270) · [0.26.0](#v0260) · [0.25.1](#v0251) · [0.25.0](#v0250) · [0.24.0](#v0240) · [0.23.0](#v0230) · [0.20.0](#v0200) · [0.19.0](#v0190) · [0.18.1](#v0181) · [0.18.0](#v0180) · [0.17.0](#v0170)

<a id="v0381"></a>
## 0.38.1｜切换模型或供应商时的 Skill 快照（2027-01-02）

- 原版 DSH 0.4.1-alpha.2、Node 24.22.3、pnpm 11.8.0。[原生 AgentLoop 回归](../tests/workflow-use-lifecycle.test.mjs)使用本地模拟模型、真实会话和持久用途。基线 `0f9ec79` 无需重启即可复现：只换模型或只换供应商，宿主 V4 校验均报 `system/message does not match an open turn and step`；拒绝准入也提前改写了快照。
- 移除 `agent/pre-step` 的直接替换。按本步捕获的路由重新核价、不复用旧快照，匹配 `step/start` 后再统一替换。两类切换均通过原生校验，正文仅一份，关闭后可重新打开继续使用；拒绝准入不写快照。
- 制包提交 `8fc5cb11c6cf5a74b08bd7205afb05cdbcb78313`。Linux、原版 DSH 0.4.1-alpha.2、Node 24.22.3、pnpm 11.8.0。独立检出按锁离线装配，重建和严格核验通过。214 项生成件、651 项包内容、无符号链接。`lmgatex-dsh-workflows-0.38.1.tgz` 1,504,310 字节，SHA-256 `0bcd764266721504fd80e72b2083b34c8a2f724debef128efa919d519e6d5490`。隔离核对 stable 与 beta 各 27 个 Skill。
- 按[发行入口](skill-loading-plan.md#tests)启用 `DSH_UPGRADE_MATRIX=all` 和 `DSH_TEST_REQUIRE_ALL=1`，同包 494 个作业，源码 2,823、解包 1,865、隔离安装 101，合计 **4,789/4,789**，无失败、跳过或取消。含 47 项升级，0.38.0 分别从启用和停用状态验证。隔离 Web 验证压缩后切换小窗口；Playwright Test 1.66.1 浏览器验收 **29/29**，每项一次。仅防止新错序，不修复已损坏的历史日志。

<a id="v0380"></a>
## 0.38.0｜分组日志、按需配置与并行读取（2027-01-02）

- [单源规则](../CONTROLS.md#grouped-delivery)与[显式升级](../MIGRATION.md#release-038)。只读指定文件，不改工作流或自动转换已有绑定。验收及审查发现的预览未核对旧水位、跨会话误撤权、混合覆盖误报零、回包字段与阶段状态配对及首差定位问题均已加入回归。
- 制包提交 `a1f7224a2d69838ec4daf9eb13098210eecfe512`。Linux、原版 DSH 0.4.1-alpha.2、Node 24.22.3、pnpm 11.8.0，独立检出按锁安装、重建并核验预打包和正式归档。214 项生成件、651 项包内容，无符号链接。`lmgatex-dsh-workflows-0.38.0.tgz` 1,504,008 字节，SHA-256 `401454252478f62d8c105dc124264cd8a4e4f229e962c2e730086baa33149058`。`verify-package-e2e.mjs` 和 `verify-isolated-dsh.mjs` 通过，stable、beta 隔离注册表各 27 个 Skill，源码与归档的对应报告逐字节相同。
- 按[验收入口](skill-loading-plan.md#tests)启用 `DSH_UPGRADE_MATRIX=all` 和 `DSH_TEST_REQUIRE_ALL=1`。`node scripts/test.mjs --release` 共 492 个作业，源码 2,820、解包 1,862、隔离安装 99，合计 **4,781/4,781**，无失败、取消或跳过。含 45 项升级验证，0.37.0 分别验证原启用和停用状态。
- 同包执行 `node scripts/skill-loader-browser.mjs`：Playwright Test 1.66.1、沙箱无头 Chromium 161.0.8219.4，独立 Web 档案 **29/29**，每项一次。分组样本核对未知阶段与多重暂停；另用解包产物只读实际单册，读前后内容和版本一致，112 个节点中 3 个阻塞、109 个未知，T 未知。不能据此推算全量阶段。
- `WORKFLOWS_COMPUTE_BENCH=1 node --test tests/compute-pool.test.mjs`（默认 Node 堆，生产资源探针），65 项通过。6 份独立日志各 2,048 个事件，6 个工作线程，耗时 465.1 ms，工作线程合计 CPU 1913.6 ms、主线程 CPU 29.2 ms，4 ms 心跳 111 次，最大额外延迟 3.9 ms；空闲后退至零。单原件按顺序在一个工作线程归并。以上为单次本机观察，不是吞吐保证。

<a id="v0370"></a>
## 0.37.0｜委派、文档映射与旧会话接续（2027-01-02）

- 适配原版 DSH 0.4.1-alpha.2；[迁移与权限复核](../MIGRATION.md#release-037)。移除个人角色选择和附加提示；按委派直接加载正文。普通主会话沿用已有映射授权管理交付和裁决来源，推荐采用另核预授权。运行回执仍是默认不启用的程序接口实验。
- 制包提交 `5d5afb768ab0f666ef450e3bd45d9904a9e2def4`，Linux、Node 24.22.3、pnpm 11.8.0，独立检出按锁安装、重建并校验客户端类型、vendor、预打包及正式归档。210 项生成件、645 项包内容，`lmgatex-dsh-workflows-0.37.0.tgz` 1,473,359 字节，SHA-256 `04059ad8d31e3de40739122240520acfc512fb8ea53c2f09600bcdeeddb97713`。`verify-package-e2e.mjs` 和 `verify-isolated-dsh.mjs` 通过；独立 headless 档案的源码与归档报告字节一致，stable、beta 各 27 个 Skill。
- 首跑发现旧版 alpha.1 会在安装后要求重启、PTC 根查询不能替代绑定注册查询，另有待更新的映射与推荐断言、回执试验依赖装配顺序和独立来源标签。同一归档复测：先核原版写盘版本，再冷开旧宿主建态；退役工具核注册及实际声明。分发仓取 `v0.3.1`，作者原仓取 `v1.3.2`，分别核标签和提交。
- 测试修正提交 `0a998f7daac137ef4e91c5ce3c8f8fe4b1c45dec` 只改 10 个测试文件。按[验收入口](skill-loading-plan.md#tests)设 `DSH_UPGRADE_MATRIX=all`、`DSH_TEST_REQUIRE_ALL=1`，`node scripts/test.mjs --release` 485 个作业全部有回执：源码 2,659、解包 1,733、隔离安装 97，合计 **4,489/4,489**，无失败、取消或跳过。覆盖 26 条直升、16 条停用升级及 0.23.0 冷热接续。0.36.1 在相同引擎验证启用及停用两条；原始事件和既有用途保留，新步不再带出旧提醒。
- `node scripts/skill-loader-browser.mjs`，Playwright Test 1.66.1、沙箱无头 Chromium 161.0.8219.4，实际安装的临时 Web 档案 **28/28**，逐项恰好一次：文档与交付 18、设置 6、推荐 3、创作会话 1。没有改动用户工作流选择。

<a id="retire-personal-role"></a>
## 移除个人角色提醒（2027-01-02，开发验证，非发行）

实际委派决定职责，直接按需加载 Skill。插件不再注册 `workflows_role`，不读写旧选择，不解析惯例、角色或消息提示元数据。历史 SDK 和已识别的旧提示区段只在重放时剔除，原始消息不改。一般收件、文档映射、持久用途和浏览器通知仍各按自己的权限运行。见[升级说明](../MIGRATION.md)。

- 修改前，原生与增强加载器仍提供角色工具，旧元数据进入有效定义；三项反例均失败。修改后 [首次加载与恢复](../tests/workflow-loader.test.mjs)、[工具注册与真实 PTC](../tests/workflow-use-lifecycle.test.mjs)、[原始引文及冷重放](../tests/silent-replay.test.mjs)通过。原 `workflow-role` 套件中的持久用途、预算、撤权、恢复、切版与重试移入 `workflow-use-lifecycle`。
- 维护基线 `582c218c` 加工作区已有回执、映射和本次变更。独立开发快照 `ac7eff5f57b73768a8f0f80cd5561b6ea1d61072`，树 `b7143ca3e7352b479e23a94aa9dc560ae41466c1`，不含本条记录，非维护仓提交。Node 24.22.3、pnpm 11.8.0、原版 DSH 0.4.1-alpha.2。私有盘内按 `pnpm install --offline --frozen-lockfile --ignore-scripts` 恢复依赖并 `pnpm run build`；客户端类型和 `verify-vendor.mjs` 通过。0.15.0、0.23.0 的用途迁移分别从 Git 原版 `2958c6e4`、`f0357c89` 按各自锁重建依赖，另备 0.3.0-rc.4 CLI。
- `DSH_TEST_REQUIRE_ALL=1`、`node scripts/test.mjs --files`，设置对应旧版根和只读归档及 SHA-256 后，63 套 **915/915**（含真实隔离 Web CLI 策略保存与重开）。解包后将 `DSH_MATTPOCOCK_BUNDLE_ROOT` 和 `DSH_CONTROLS_CLIENT_BUNDLE` 指向包和客户端，24 套 **399/399**。两列有重叠，不累加。
- `verify-package.mjs --prepack`、`verify-package-e2e.mjs` 与 `pnpm pack`：645 件，1,473,064 字节，SHA-256 `66b164521a9eebf0075f90bae2d5c18202da2a7c17851d51089bffeff11d5eab`。开发树、复建和解包的 210 个编译文件完全相同。首轮包 `155982f8b7021c9c52d81cbd80776c5c5e8f4a73c9daae786cced3d2c480567c` 还以临时 HOME 运行加载、核验、切换、恢复和四套交付测试 **43/43**，两包解开仅使用指南和创作指南的措辞不同。以上均无失败、跳过或取消。未接入在用档案，未做浏览器或所有旧发行包直升验证。

<a id="agent-document-mapping"></a>
## 普通主会话直接映射（2027-01-02，开发验证，非发行）

沿用已授权的文档映射服务，恢复 `workflows_mapping` 的 `help / mapped / map / unmap`，与设置页共用修订、原件检查和回执。未恢复 Team 例外、代理改策略或其他退役工具。`workflows_recommendation` 仍单独处理推荐预授权下的准备和采用；查映射不会生成推荐凭据。操作示例见[协作参考](../examples/workflow-authoring/workflow-authoring/references/collaboration-tools.zh-CN.md)。

- 对照 `v0.33.0`（`5327bbe3`）及 `788689e` 的移除差异。0.36.1 源码初测工具不存在；只接通交付时裁决读取误入推荐视图；接入后补 `help`、普通主会话与撤权检查、界面提示及中英伴生稿。实测普通交付、控制册、裁决单文件和真实 Git 分支目录，覆盖别名、错分支、同号异参、旧修订、解绑后重放及原件不变。
- 维护树 `582c218c` 加工作版（含原有运行回执在制差）；私盘临时检出 `5a6e80e41c0bd56d2d7fbb142a59abe3138c3450`，树 `f81e49944ea78219b044fcce874190004914ea9f`，不是维护仓提交或发行号。Node 24.22.3、pnpm 11.8.0、DSH 0.4.1-alpha.2。原目录已有 SDK 0.3.0-rc.4 与锁不符，独立根按 `pnpm install --offline --frozen-lockfile --ignore-scripts` 复建，`pnpm run build`。0.15.0 对照由 `2958c6e4` 导出，独立旧 CLI 0.3.0-rc.4。
- `DSH_TEST_REQUIRE_ALL=1`，`node scripts/test.mjs --files`，指定当前及历史宿主和旧插件根。41 套 **707/707**，设 `DSH_MATTPOCOCK_BUNDLE_ROOT`、`DSH_CONTROLS_CLIENT_BUNDLE` 指向实际解包件再验 12 套 **210/210**（重叠不累加）。两列均无跳过、取消或失败。GNU tar 反例需要 Git 空检出为 0644，私有根 0700 内该套按标准 umask 022 执行。
- `verify-package.mjs --prepack` 和 `verify-package-e2e.mjs` 通过，实际开发包 647 项，1,485,230 字节，SHA-256 `22da846bd1899e12c7843bb2b2b8a344dec10b23a94a4681f68ed3c9d294f209`。生成物 212 件与解包逐件相同。协作工具声明对照：原生估算 432 → 530，PTC 734 → 832；`help` 正文按需加载。仅本地 SDK、工具、DOM 和包检查，不代表在用会话已升级、保存绑定、实页验收或发布。

<a id="run-receipt-reader"></a>
## 按对象授权的运行回执消费（2027-01-01，隔离验证，非发行）

仅限显式的[双选择与受限工具](run-receipts.md#reader)：观察不等于授予读者资格。操作员程序面不变。工具调用必须属于当前真实对象、当步声明与现行许可的交集。原始运行事件由宿主产生，工具只读已核投影，不判断交付或重派。未改在用插件、配置、绑定、DSH 本体或用户会话。

- 先证四项实际分发 `UNKNOWN_TOOL`。独立复核后复现读权改变误停原通知和快照，修成只改变历史声明选择；名称与标识不同，误拼历史无名父级路径、跨代、失权、错误目标、预约、在途改名、共享水位、取消和未知结局均有正反检查。父级恢复过早仍可能只得缺口，不保证已发布即已存。
- 维护树 `3a6b946064c3` 加未提交候选；Node `24.22.3`、pnpm `11.8.0`、装机 SDK `0.4.1-alpha.1`。独立私盘按原锁禁依赖脚本，`pnpm run build`；`node scripts/test.mjs --files`，始终 `DSH_TEST_REQUIRE_ALL=1`。首轮严格门禁拒绝一个跳过项，未降门槛；另以本地 `v0.15.0`（`2958c6e4d9dc`）和隔离的原 `0.3.0-rc.4` CLI 提供该套件的 `DSH_WORKFLOWS_PREVIOUS_ROOT`、`DSH_CONTROLS_OLD_HOST_ROOT`，原集合全量重跑。
- 源码 63 套 **751** 项；`DSH_MATTPOCOCK_BUNDLE_ROOT` 指向解包根，23 套 **232** 项；清单、干净编译与归档 3 套 **35** 项。零失败、跳过、取消。新增 35 项与上一批 35 项均在源码和解包两列，不能相加。5 份生成物改变，三处 `lib` 全 210 份相同；开发包 645 项、1,469,070 字节，SHA-256 `d7a886e0a103780f6a4eb2a209cb76aaf1d3625017fda95eb68c4958177b0c62`。临时测试夹具提交 `2e7a1fd2f783`，树 `da964d7a84a5`，不是实际仓提交。
- 真 AgentLoop 配本地脚本适配器：6 次原生调用均实际提交，4 个正例、2 个拒例。读取前后子运行 / 对象 / 唤醒 / 输入均为 3 / 4 / 4 / 4。真实 PTC 注册表、声明及嵌套派发，解释器脚本化；动态授撤的既有通知与快照保留另验到同信号预步候选，不称全部 PTC 历史已持久送达。
- 对照同一对已落定的 `completed` 与 `refusal`：操作员直接查与受权直接委派者自己查均不必启动执行者，后者减少一次代查，不是减少一个必需唤醒。另发确认只造成一次新激活；共同的新输入均另送。只看本地适配器的当前声明，整段授权 7 次 × 1,004 字节，试验台窄窗口 1 次 × 1,024 字节；一次决策结果 379 字节。不推断总输入、模型账单、自动授权、工作完成或生产收益。

<a id="run-receipts-prototype"></a>
## 原生运行回执隔离原型（2027-01-01，非发行）

基于维护树 `3a6b946064c3`，DSH `0.4.1-alpha.1`、Node `24.22.3`、pnpm `11.8.0`。新增[宿主程序端口](run-receipts.md)，封闭默认入口、用户配置、模型工具和 Remote 均不增加调用路径。未装入用户环境，未切换启用策略。

- 首轮发现等待边界偏移；复核后补齐权限变更、冷目标访问、整链换代、实际根冲突、只读不改预约、历史缺尾、重挂旧游标与淘汰后重复的正反例。严格校验未退役的每一个观察序号。
- 原目录现有 SDK 为 `0.3.0-rc.4`，原版和候选用它直接检查都出现相同的 65 项类型诊断（去位置比较）。独立根按原锁 `pnpm install --frozen-lockfile --ignore-scripts` 取同版 SDK 再 `pnpm run build`；修正新增的三处严格类型诊断，核 210 份生成物，未改原依赖或 SDK。
- 源码 47 套 573 项（含新增 35），真实解包模块对照 12 套 164 项，构建清单及归档 3 套 35 项，均零失败、跳过和取消。解包列覆盖新增全部 35 项，不与源列相加。运行 `scripts/test.mjs --files`，设置 `DSH_CONTROLS_HOST_ROOT` 和 `DSH_TEST_REQUIRE_ALL=1`，解包列另设 `DSH_MATTPOCOCK_BUNDLE_ROOT`。
- 临时独立 Git 夹具 `7a8cc34cabb8`，树 `d2ae5b5cb563`，只为开发归档测试。645 份输入包括 560 份固定文件和未变的 85 份 vendor。开发包 SHA-256 `479ca97d8d185951333b234f48097181fd56680f814f87d416cddbb5e86b8a1d`。编译、解包、源库三处 `lib` 逐件匹配。不是正式版或全部发布门槛，未发版、推送或安装。
- 真实 SDK 的独立会话、JSONL、冷启和两次重挂：原创建者先退出，同一执行者首次空步正常结束、其次拒步。按两个激活各取回原结局，重挂标明连续性缺口。仅合成 KV 后端和授权、零真实模型调用。额外受控试验中，立即卸载丢了尚在处理的末次终点；先等当前查询截点落定则两次结束均可读。此原型不接管宿主退出。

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

<a id="v0190"></a>
## 0.19.0 · 长会话性能、确版恢复与正文复用（2026-12-22）

**签发比较**：`43c6db7eb10d9662445249829e61cd40990f2d75` → `740e4102d53313602a988f462a7750dfe59c2fd9`，20 个提交、88 个文件（含说明、测试和可重建的预编译文件）。独立 Spec、Standards 和正文使用体验复核同一合点通过。新增的本节与[脱敏统计](inbox-performance-0.19.0.json)不入包。

**归档**：Linux、Node 24.22.3、pnpm 11.8.0、原版 DSH Web 0.3.0-rc.4。沿用[双源与隔离要求](inbox-takeover-plan.md#closeout)、锁定工程 v0.11.0 的 123 项清单与 [Web 测试输入](../tests/fixtures/skill-loader-web/README.md#inbox-perf)。两个独立干净检出各自按锁安装、Host 构建、Client 类型检查、vendor 与 prepack 验证、带五项身份记录的归档核验。两份 `lmgatex-dsh-workflows-0.19.0.tgz` 逐字节相同：1,501,396 B，SHA-256 `03415e879c8eb6a3e6ae8b076487e3ae76a37b607362221b5421094734847a8a`，609 个文件（174 个预编译、85 个上游），0 个软链。

- **双列**：源码和绑定同一只读包的解包 Host/Client 两列 `pnpm test` 各 **2457/2457**，均 0 失败、0 跳过、0 取消、0 待办。固定只读源码的旧单测仍是源码对照，不能相加。`verify-isolated-dsh` 的源码与包安装 beta/stable 报告逐字节相同；静默检查 12/12；Playwright Test 1.66.1 沙箱 Chromium 实页 6/6。
- **升级**：0.16.0、0.17.0、0.18.0、0.18.1 直接升级、冷启和再次重开。检查原引用、协作、授权与撤权、收件与开关；另测 0.18.1 整包先停用再以 `enabled:false` 更新，重开仍停用、版本与代码相符。同进程包元数据可能暂报旧版，不能代替冷开和安装文件校验。
- **实际请求**：标准和 PTC、原生与 Workflows 加载器各用预设自带的 `dsh-doc` 连读三轮：原始结果都包含正文，模型请求只保留一份。普通重复、持久与普通混合、压缩重读覆盖测试工作流和本地文件来源。PTC 同次分项连印、跨轮保留值再印、整页及确版重取均一份；同一结果混排 Skill 与 Inbox 时两者各一份，其他输出不丢。授权变化、部分结果、过滤续页和错误身份有负控。
- **交接**：复核修正了预算等待期间发送者或服务变更、已核销异常后的重复慢查、关后纯原生中断、跨层原生消息、同批只见部分发送者的全局误覆盖，覆盖热读／重开及 65 件分批。对照授权会话第 640–642 轮原事件前缀，用核对过的签发模块重建队列与模拟目录、持久化成功，92 步中 89 步跳过交接、3 步走完整计划，12 个短通知的原件 ID 与接收坐标、次序均吻合。不是对现场历史权限、端到端提速或实际调用次数的反推。

### 性能门禁与边界

在[同包隔离脚本](../tests/fixtures/skill-loader-web/README.md#inbox-perf)运行 `node scripts/inbox-perf.mjs`。1／194 项目目录、0／8／245 冷成员与混合在线组。首次和热步分列。共 28 组无需恢复的热步，各 30 次：**840 次合计 0 次子会话 stat、0 次目录枚举**，最慢组 P95 0.466 ms（阈值 50 ms）。194 × 245 全冷时开启、曾开后关两组 P95 为 0.126、0.091 ms。一个冷发送者的选中恢复每步 1 次 stat，开／关 P95 75.595／86.512 ms；同时有新件共用 1 次目录。真实新件、完整列表、提交后刷新仍需完整核验：本次单样本分别约 4.66、4.65、8.86 秒（刷新含写入），不是热步。计时范围为收件服务段，真实 JSONL 子会话头，合成授权、父会话及状态表，不是整步。

原版 Web AgentLoop 使用同包、独立 HOME、本地脚本模型，`DSH_INBOX_PERF_LARGE_WEB=1 DSH_INBOX_PERF_WIDE_WEB=1 node --test tests/inbox-perf-web.test.mjs` 3/3。下表每格为 30 个相邻步间的中位数 / P95 / 最大值，单位 ms；相对同组从未开启 P95 增量均 ≤250 ms。不同组负载不横比。

| 项目目录 × 冷成员 | 从未开启 | 开启 | 曾开后关 |
|---|---:|---:|---:|
| 1 × 8 | 38.86 / 59.28 / 521.88 | 43.37 / 75.66 / 76.62 | 43.58 / 60.81 / 68.27 |
| 194 × 8 | 36.12 / 46.32 / 46.63 | 41.71 / 57.53 / 665.60 | 40.20 / 48.11 / 60.21 |
| 194 × 245 | 36.45 / 45.11 / 45.79 | 40.55 / 58.99 / 59.02 | 40.92 / 48.71 / 86.81 |

真实挂载组包括系统提示、原生准入和插件，非线上推理耗时。主线程载荷只记录采样区间，含并发工作。不得把历史 31 秒与这一隔离值相除当作现场加速比，也未承诺任意改排或来源不可证的文本都会被删除。

<a id="v0200"></a>
## 0.20.0 · 稳定请求前缀和按需多核（2026-12-23）

签发比较：`fd9a3ade1bd85d5d9db03a955e827dbf1e451c75` → `60c26f34ceb9ccdf1908e1243b33141cf05010e9`，123 个文件（含声明、预编译件和验收夹具）。独立 Spec、Standards 对上述固定比较复审通过。上轮发现的历史撤权、冷重开、收口、计价遍历和归档选择均已补反例。验收记录另交，不进插件包。

**安装件**：`lmgatex-dsh-workflows-0.20.0.tgz`，1,523,474 B，SHA-256 `6118f1842de9e9f03c9ae1f4af70fd99790751a79c5f156abd99598c5e03ff89`。623 个文件（188 个预编译 JS/声明、85 个上游文件），无符号链接。Linux，Node 24.22.3、pnpm 11.8.0、原版 Web CLI 0.3.0-rc.4。两个隔离检出分别按锁安装、构建，Client 类型与 vendor 核验通过；两树按[五项身份核验](skill-loading-plan.md#tests)重包，逐字节相同。测试专用修订前后归档亦相同。

**全量与升级**：按[原版 Web 夹具](../tests/fixtures/skill-loader-web/README.md#inbox-perf)和[双列条件](skill-loading-plan.md#tests)，绑定锁定的双源、工程 v0.11.0、旧包 0.15.0、三个宿主根、三个强制开关及精确归档。`pnpm test` 源码列和解包列各 2,512/2,512，均零失败、零跳过、零取消、零待办；不将固定源码用例重复计作第二套独立证据。0.16.0、0.17.0、0.18.0、0.18.1、0.19.0 直接升级及重开；核原生加载器、工作区关闭覆盖、原账本、旧回执及在途资料。另验停用包升级保持停用。新版记录若已写入，回退须查[备份边界](../MIGRATION.md)。

**安装与界面**：`verify-isolated-dsh` 独立源码和归档在 beta、stable 两个通道的注册报告分别相同，静默 12/12。Playwright Test 1.66.1、沙箱 Chromium 161.0.8219.4，7/7；实际保存工作区策略、冲突拒绝、加载器切换、收件与撤权。初次环境只有 Chromium 1248，补齐匹配的 1260 后重验，不以启动失败作产品结论。

**真实请求与生效边界**：Standard 和 PTC 通过隔离 Web AgentLoop 驱动，模型端用本地脚本和合成用量。22 请求同输入下，智能模式回收已结束的大正文，仍活动的方法检查完整；下一项因尚未回本保留，保守模式两项均留。七用途同时收口原位保留、零步不报价；持久化关后无中间请求就重开仍清退旧文。摘要后才结束的尾段正文冷开不会把上次摘要当新压缩。显式重取不反擦早先副本。既有工具普通历史与活动受管正文不混作一种证据。

**增量**：2,049 个表面节点后连续追加，压力采样只重查新增位置和受管计价；另在实际报价上构造早期不盈利候选，修前五次新增读了 20,715 个计量位置，修后小于 100，收口为 0。代次变化和总价失配重估。此数不包括 DSH 自有计量工作。

**插件内多核**：[同包性能入口](../tests/fixtures/skill-loader-web/README.md#inbox-perf) 15/15。八路、每路 65,536 个分类字节，20 批预热后 60 批 480 项，实测池中 8 线程，墙钟 117.43 ms，Worker 累计 CPU 532.29 ms，主线程 64.85 ms，进程 611.23 ms。受控试验另查按负载扩缩、内存不足、取消、故障、卸载和空闲退零。不是常驻八线程。只计算插件的回件索引，不迁移 DSH 读盘、修改 SDK 或改写宿主调度。

**性能门槛**：Web 3/3，以下为 30 个步间的 P95（毫秒）。此前一轮与双列套件并行时 194×8 子进程达到 90 秒限制；最终同包独立运行，不改时限和断言。JSONL 无需恢复的 28 组各 30 热步，合计 0 次子会话 stat、0 次目录枚举，最慢组 P95 0.236 ms。194×245 全冷 arrival / list / done+refresh 单样本仍为 4.17 / 4.10 / 8.39 秒，需核完整来源，不能用空步数字代替。

| 目录 × 成员 | 未开启 | 开启 | 曾开后关 |
|---|---:|---:|---:|
| 1 × 8 | 51.48 | 53.87 | 55.20 |
| 194 × 8 | 76.75 | 49.26 | 48.66 |
| 194 × 245 | 38.41 | 41.88 | 48.62 |

不接外部模型，不据此承诺线上命中率、账单节省或所有负载提速。启动和数据移动有成本，[研究](context-pruning-research-2026-12-22.md#concurrency)与[本版行为](context-pruning-spec.md)分开阅读。

## 正文回执与例外回流｜隔离开发对照，非发行验收（2026-12-23）

[范围和复验入口](owner-loop-plan.md)。基线 `bcbf7f3f`，对照包 SHA-256 `6118f1842de9e9f03c9ae1f4af70fd99790751a79c5f156abd99598c5e03ff89`。开发归档保留原版号，仅用于隔离对照，SHA-256 `f0b0cf2bd2efe8eb1c0715ec499d3ca431f93624f1889a69e5afb7bff8c62b8a`。Linux，Node 24.22.3，pnpm 11.8.0，Web rc.4，临时独立 Profile，本地合成模型；不接在线服务，不读取用户工作区。

- `skill-loader-check` 的受管方法对照：基线 Standard / PTC 两制式共 14 处没有 `body`。同引用的正文早于最新 Changes；结束再选时旧文仍在但不是新引用；错引用和删块均失证。修后连同真实重试、压缩、重放和 `skill-loader-policy` 共 12 项通过。
- `delivery-web`：基线五封消息与五次结算逐件归档，未结信 0，例外仍有 5 项，之后即使有合格机会也只见前四。组合初测发现原生观察写入时撤下的工具可能未及时恢复；缺声明不投，在提交后重新核权。修后两制式 turn 21–24 均声明，实见 `[4,1,0,0]`，无摘要；该样本请求 messages 字节分别为 321739/345013/369372/392739 和 499349/522623/546982/570349。另一个七项旅程每制式核九件、一个脚本任务动作，额外请求 0，首次回件至动作 3081 / 3101 ms，各一个样本，不代表延迟分布或计费。交错原生/接管另 2 项通过。11 名子代理突发曾在 100 ms 截止时仍有待提交写入，重核不通过而未提示。仅等待同主会话已登记的观察，最多 500 ms 且可取消；未决仍不授。原生与接管两种路线各收 22 件、2 个请求，L0 无提示、L1 随步一条。
- Playwright Test 1.66.1 与沙箱无头 Chromium：旧包缺独立授权控件；`delivery.spec.mjs` 两个新增旅程通过，成员申请、协调者批准后仍待回传，撤操作员权后当前视图及冷重开均不再显示，协调者仍按自己权限查。
- 17 套定向源码及构建物检查共 297 项，无跳过。含 `delivery-actions`、`delivery-store`、`delivery-mounted` 的当前权限、旧格式、并行撤回与重放对照，`delivery-responsibility` 的五态同屏、双轴和历史续读，`delivery-reminders` 的高频变化及遗漏补位。五态为责任域合成样本，与上面的真实归档旅程分证。

上述不证明模型理解、真实审批或供方业务开工；真实权限变更、主动唤醒和用户资料不作试验。整版改号后的同包与全量结果另记。

## 0.21.0｜请求见证、责任回流和裁决设置（2026-12-23）

核验及合入点：`4883fca1fb2453819782d404a8927b7d398c012b` → `d42065be68ea08932baaee02e4ab7636ce7c2bdc`，88 个文件。独立 Spec 与 Standards 复审通过；独立 UX 复核通过。记录另交，不进入插件包。
安装包 `lmgatex-dsh-workflows-0.21.0.tgz`，1,541,389 字节，SHA-256 `3a82389cc342a57f9bafe08b7d2d69e2cbdbb8c5916b7e1a1862844856da38b5`。两个隔离检出按锁构建，预编译文件无差，归档逐字节相等。625 个文件，190 个预编译 JS/声明、85 个上游文件，零软链接。

- Linux，Node 24.22.3、pnpm 11.8.0，原版 DSH 0.3.0-rc.4。按[双列入口](skill-loading-plan.md#tests)和[实页夹具](../tests/fixtures/skill-loader-web/README.md)使用独立 HOME、缓存、临时盘与临时 Profile，本地合成模型。绑定双源标签、v0.15.0 前态、工程 v0.11.0 固定样本、三个 Host 根与强制标记、同一只读归档。未接在线模型或真实业务会话。
- `pnpm run build`、Client 类型、vendor、prepack、五项身份校验均通过。`pnpm test` 源码、解包各 **2,587/2,587**，均无失败、跳过、待办或取消，固定源码用例不重复计证。独立安装器核 beta/stable 两路源码和 tgz 报告一致；静默 12/12。六版直升：0.16.0、0.17.0、0.18.0、0.18.1、0.19.0、0.20.0；另核停用状态。
- 真实 Standard / PTC 请求分辨沿用用途、旧块和当前引用；五项未决在信件和结算归档后仍在，后续合格请求依次显示 4、1、0、0。11 名成员突发只随原请求附一条，不以旧授权通过。存量操作员代验与旧错槽升级、原号重放、降权、首次写和冷开分别核对。保留旧记录，不从同名或另一槽签收推断本人通过。
- Playwright Test 1.66.1、沙箱 Chromium 161.0.8219.4，实页 **13/13**。上版在模拟普通 HTTP 缺 `crypto.randomUUID` 的回环页点击无回应；现用可用的安全随机数，英中核确认、取消、保存、重读、跨页撤销、随机源缺失无写，另核本人双槽分别复验和结束后查历史。未在使用者会话打开推荐支持。
- 首轮清单计数与实物不一致已修；复审中纠正单票覆盖、历史代验、异人消费方不可复验、真实等待遮住同票待核。混合等待和旧人工待核并存、换手及未关联以责任域、L1 和受控 React 复核；不冒充混合场景端到端实测。
- 单独运行长会话对照：Web 3/3，每格 30 个步间，P95 毫秒按未开 / 已开 / 关回。1×8：55.20 / 79.90 / 62.28；194×8：111.55 / 70.14 / 50.07；194×245：37.71 / 39.36 / 41.35。相同夹具 0.20.0 依次 55.05 / 52.29 / 65.79、68.46 / 47.46 / 49.88、38.74 / 45.82 / 47.96。JSONL 28 组空闲热步均无子会话 stat 或目录遍历，最慢组 P95 从 0.394 到 0.256 ms；194×245 全冷 done+refresh 单次约 8.49 s。并行计算 15/15。不据此宣称线上提速或缓存命中率。

按[迁移边界](../MIGRATION.md)保持单 Host 写入；新权默认关闭，降级不能仅替换包。以上是隔离证明，不推断已存在的会话自动切换。

## 0.22.0｜工作区交付策略、设置分类与摘要折叠（2026-12-23）

[设计与验收](settings-022.md) · [操作](../CONTROLS.md#session-delivery) · [升级与回退](../MIGRATION.md)。比较 `3cce45082a0d3ed99534418fb2caa06bfcfd7284` → `c4db4e3758903c54bc1d9ff58dd15d292e3ea8f8`，59 个文件；独立规格、规范和体验复审均通过，主线快进至相同提交。此处为包外记录。

- Linux 私有磁盘、独立 HOME/DSH_HOME/缓存/临时目录，Node 24.22.3、pnpm 11.8.0、原版 DSH Web 0.3.0-rc.4。用[隔离入口](skill-loading-plan.md#tests)和[实页夹具](../tests/fixtures/skill-loader-web/README.md)，合成模型和会话；固定双源标签、工程 v0.11.0 原包及 v0.15.0 旧态，三项宿主强制开关开启。无真实用户会话或在线模型。
- 两个验收检出按锁独立重建，Host、Client 类型、生成物、vendor、严格 prepack 与归档五项身份检查通过。两份包及开发候选逐字节相同：`lmgatex-dsh-workflows-0.22.0.tgz`，1,571,350 字节，625 个文件（190 个预编译 JS / 声明、85 个上游文件），SHA-256 `6aeecaa8bbb027fbba2f98c36ca3ad1b28ff4d2d8c1694824256616ef46e04c9`。beta、stable 各 27 项，独立安装器的检出和归档报告一致。
- `pnpm test` 源码、解包绑定各 **2,635/2,635**，均无失败、取消、跳过或待办；固定源码检查不重复计作产品证据。静默准入 12/12。真实 Web 直升与重开：0.16.0、0.17.0、0.18.0、0.18.1、0.19.0、0.20.0、0.21.0，另验停用的 0.18.1 不被重启用。核授权和拒绝保留、绑定与处置历史、主会话隔离、策略继承和撤权、成员实际工具及陈旧写拒绝。
- Playwright Test 1.66.1 + 匹配的沙箱 Chromium 161.0.8219.4，18/18，含预设预览与跨范围草稿、单独确认、工作区继承、会话关闭与恢复、双语、模拟 HTTP 随机数能力、待裁决与宽窄偏好。明暗两主题 × 1440/390/320 CSS px × 10 分类，设置根无横向溢出。独立复测同一无待裁决合成会话：390/320 宽原版可见摘要 116/140 px，新版含开关的折叠摘要均 40 px；1280 宽默认展开，含开关 104 px。浏览器视口结果，不是手机真机或读屏器测试。
- 首版收件分类窄屏溢出、监督保存范围不明、申请指路与英文提示缺口经修订后复核；补核与全局同名的工作区及受限角色刷新。开发中失败断言尝试输出巨大 DOM，改为有界观察后在受限内存下复验；合成归档在 0700 私盘内按发行约定 umask 022 测文件模式，未放宽校验。

保持单 Host 写。升级不会默认把个人会话例外推广到工作区；需要共享时由用户明确保存。上述证据不表示正在运行的其他 Profile 或旧页面已经切换。

<a id="v0230"></a>
## 0.23.0｜DSH 0.4.0-alpha.1 与输入区摘要（2026-12-24）

[宿主对照](host-capabilities.md) · [备份与回退](../MIGRATION.md) · [复建命令](skill-loading-plan.md#tests) · [固定夹具与输入](../tests/fixtures/skill-loader-web/README.md)。比较 `c0eb046e6c48cba399494e232cf03023b25ae22e` → `49f4b216f0018c75ce07d0e230654ff431543f37`；本节是包外验收记录，不代表已发布或已更新在用配置档。

- Linux 私有磁盘，独立 HOME、DSH_HOME、缓存、临时目录。Node 24.22.3、pnpm 11.8.0，原版 npm CLI 0.4.0-alpha.1；旧态另用 0.3.0-rc.4。两份检出冻结安装、构建无生成物差异。客户端类型、vendor、prepack、五项身份核验通过。`lmgatex-dsh-workflows-0.23.0.tgz`，1,573,922 字节，625 文件，SHA-256 `152818a50d275276c989b86635d2489899fd0a564f86d3f9738eb4a214325c14`。隔离 headless 检出与归档安装报告逐字节一致，独立工厂各 27 项（beta、stable）；未核准工作区的运行时不供应，不把工厂计数当可用性。
- 三项宿主强制开关、工程 v0.11.0、完整 v0.15.0、`MATTPOCOCK_SKILLS_SOURCE` 指向 [source-lock](../source-lock.json) 的独立检出。`node --test --test-reporter=tap --test-concurrency=4 tests/*.test.mjs` 源码、解包绑定各 **2,645/2,645**，均无失败、跳过、取消或待办。仅支持解包变量的用例切换；固定源码断言不重复累计。`node scripts/verify-silent-request-readiness.mjs` 12/12。
- 针对上述代码提交，独立规格与规范复审均通过；执行主机位置判断仍有少量重复，属非阻断维护建议。独立冷重建和严格验包后，包逐字节相同。另在独立目录设置 `NODE_OPTIONS=--max-old-space-size=3072`，三个宿主根都指向目标 CLI，绑定重建包及散列，`node --test --test-concurrency=2 tests/{workflow-cycle,workflow-manager,client-input-progress,silent-ptc-sdk,engine-gate}.test.mjs` 52/52，无跳过。
- [直接升级](../tests/skill-loader-upgrade.test.mjs)：0.16.0、0.17.0、0.18.0、0.18.1、0.19.0、0.20.0、0.21.0、0.22.0，另验停用的 0.18.1 不被重启用。补测 0.22.0 建两个同名异路径工作区，各绑本地方法，策略不同，旧会话实际登记。同一隔离 HOME 内，新 CLI 拒载旧包，不卸载、不豁免，管理器更新返回 applied。两次冷开，v2 → v3 保留 ID、顺序、标题、时间和会话归属；每个环境主目录对应原路径。注册表与操作员读取核对绑定、策略 T=2/7、收件箱关闭例外、任务引用、待裁决和第 2 代占用，安装 625 文件与包一致。未实测降级。
- [运行中换根](../tests/workflow-cycle.test.mjs#L68)：实挂 Host 加受控环境目录，旧候选父已取 A，重排后子首次列取误得 B。修正后父子均 A，父空闲而子在跑时仍 A；旧目录不可用或移除即停供，不回退到 B。全部空闲后的新一轮改用 B，A 候选不可再读。新发现始终以当前主目录为根。二次复核复现首次被拒的子代理在父空闲后提前切 B；改按原生活跃成员保留快照，不据此授予读取。另验首次查询前、先拒后恢复、父子两种结束顺序、处置、孙代理与非亲属会话。另核[晚登记](../tests/workflow-manager.test.mjs#L293)：空闲待挂靠不缓存空目录，未绑定步不污染原生目录；初验两列都在安装与卸载对照中多出目录不全警告，修正后按[原断言](../tests/skill-loader-switch.test.mjs)比较。
- [真实工具渲染](../tests/silent-ptc-sdk.test.mjs)区分新版分段声明和旧双表。原版压缩可在检查点中引用已撤权的历史结果。[观察器](../tests/fixtures/skill-loader-web/checkpoint.mjs)核同一会话的原生替换事件、摘要 ID、范围和正文后，仅在计数新供应时剔除末尾引文；不改请求或宿主默认值。保留尾部及禁引文对照只调隔离夹具。未登记会话不据 cwd 推断归属，登记晚于创建时工具可能要到下一次捕获。
- Playwright Test 1.66.1、沙箱 Chromium 161.0.8219.4，`node scripts/skill-loader-browser.mjs` **18/18**，含[长文窄屏、待裁决和偏好](../tests/delivery.spec.mjs#L151)；[权限和存储异常](../tests/client-input-progress.test.mjs)另验隐藏、零数、展示关闭与本地存储不可用。
- 同包补测管理页与摘要 2/2。中文浅色、英文深色各用一条待用户裁决和非零用量，1440×970 → 320×700 → 390×700，点击、Enter、Space、触控和刷新，窄宽偏好独立。18 个状态截图和矩形测量：展开开关 36×36，与正文同顶、摘要右侧齐边，正文与按钮最小间隔 17.94 CSS px；收起高 36，仅一个展开入口含计数 1。无横向溢出，原生会话统计与用量区域同宽前后尺寸不变、中心命中，待裁决仍在。实送客户端与归档一致。仅本地合成会话、回环对端与浏览器视口，不代表真机、读屏器、在线模型或全部既有正文双语化。

<a id="persistent-refresh-baseline"></a>
## 2026-12-24 · 持久 Skill 换版调查（0.23.0 现状，不是新功能验收）

[待开发方案与验收入口](persistent-skill-refresh.md)。宿主 DSH 0.4.0-alpha.1，安装插件 `@lmgatex/dsh-workflows` 0.23.0。以下是只读调查和隔离对照，不改变上面的发行结论。

- 八个旧子会话上次从工程工作流 v0.13.0 切到 v0.13.1：两项常驻方法各 8 份，16/16 先出现 `source-changed`，再由 Agent 显式调用持久 `skill`，收到 `selected`，第 2 步投递正文，所选用途号与新正文对应。8 人的旧角色均先失效后显式选定。连同按需加载的 `owner-unblock`，本次各自首次收到的 24 份英文正文，去除消息包装与首尾空白后均与 v0.13.1 匹配。没有把专项计入原常驻对。
- 插件的版本发现、源树读取、入口解析和 `WorkflowManager` 方法用真实两份发行包对照；设置存储、会话身份和运行成员由内存夹具提供。v0.13.1 → v0.13.2：未登记、主会话忙、同组子代理忙、会话固定旧版或工作区仍选旧版，得到 A；全组空闲且有效跟随，或显式切换到 B，得到 B。核对胜出入口及正文，不仅比较版本号。
- 两版隐藏配对中文文件后，执行资源修订分别为 `c3bce4b97c2d5daa49cdeea836b30709e261045c41a5ffb245dd903a9bb3e130`、`c3ef6fe9e7cc4c591bf23ad5607e63b3c0283b66fc5eb9b3fe7b84ae49e4ef07`。这是工作流执行集合摘要，不是插件归档散列。
- 上一条对照只证明**选版**。未在正在使用的 Profile 做 v0.13.2 切换或自动续用试验。后续必须在隔离环境验证首个实际请求、个人用途、角色、冷恢复、授权与容量反例。

<a id="v0240"></a>
## 0.24.0｜持久 Skill 同族自动换版（2026-12-24）

代码比较 `f0357c89a5d43b1ea86ae3e19863c72035cd6520` → `c5be004bbe311766cc44e04d71f3c6b43d3f3892`；本节为包外记录。[验收设计 T1–T10](persistent-skill-refresh.md) · [双列复建](skill-loading-plan.md#tests) · [旧包输入](../tests/fixtures/skill-loader-web/README.md) · [迁移与回退](../MIGRATION.md)。

- Linux ext4，独立检出、私有 HOME / DSH_HOME / 临时目录，Node 24.22.3、pnpm 11.8.0，原版 npm DSH 0.4.0-alpha.1，历史升级另用 0.3.0-rc.4。锁安装、客户端类型、vendor、prepack、五项身份和归档校验通过。`lmgatex-dsh-workflows-0.24.0.tgz`，1,577,146 字节、625 文件，SHA-256 `f79a3b22d4b8d46139025e975dfea521d2a18a5793e8eacb66b2e91b1d83385e`。另从无 lib 的冷检出重建，生成物无差异，两包逐字节一致。隔离 headless 检出与包报告一致；未核实工作区不供给。
- 三项宿主强制开关，固定工程 v0.11.0、Matt 双标签、完整 v0.15.0、0.23.0 源码与发布包。`node --test --test-reporter=tap --test-concurrency=8 tests/*.test.mjs` 源码、解包绑定分别 **2,675/2,675**，两列均零失败、跳过、取消和待办。按原支持范围切换解包变量，不把固定源码测试重复计数。静默请求 12/12；Playwright Test 1.66.1 + 沙箱 Chromium 161.0.8219.4 实页 18/18。
- [真实 Web](../tests/skill-loader-upgrade.test.mjs)：0.23.0 上建立两份持久正文与个人提醒，安装新包，在原会话分别跑 Standard 冷切和 PTC 热切。切版后的普通续办首请求无工具补载，完整 B 正文各一份，资源文件、角色和原用途号正确，随后重读验证通过。使用本地脚本模型，不推断模型遵循率；未动在用 Profile。
- T1–T5：[绑定与真实目录](../tests/workflow-session-policy.test.mjs)、[子会话](https://github.com/LMGateX/dsh-workflows/blob/4b25fdeac61328c5a07ead40f18f11a888457ade/tests/workflow-role.test.mjs)。旧实现明确切 B 后仍为 0/2，报 source-changed。新实现父忙仍 A，空闲跟随、显式切换和回选按实际胜者；同字节也核来源和资源。删除方法与只删声明分开，普通来源、异族、同址重登不续用。反向重登核冷读代次，未单独跑其端到端。
- T6–T9：冷热原子会话 3 个用途、2 份正文、1 个提醒，退出、清除、撤权、容量、压缩重试、并发遮蔽及两表分别写前失败和落盘丢回执均有对照。只供可核一侧，重开不重复迁移。其他原生区段改变可能重发整份运行时快照；按每份有效提醒及整次请求的持久正文分别核。
- T10：[用途存储](../tests/workflow-use-storage.test.mjs) 与 [登记代次](../tests/workflow-subscription-storage.test.mjs) 核旧行、新写、冷重开、损坏、限额和旧读取器拒读副本；不是整机降级演练。升级前同摘要注销重登无法追溯。
- 最终代码的独立 Spec 和 Standards 复核通过。复审发现的读取失败误判、双向重登和分写恢复覆盖均已修正；`opening` 返回当前引用的命名建议非阻断。

<a id="v0250"></a>
## 0.25.0｜按发送者办理、聚焦恢复和可撤销归档（2026-12-25）

完整代码比较 `4b25fdeac61328c5a07ead40f18f11a888457ade` → `510e17600f1836e6e001290418422d467a932d99`；本节仅作包外记录。见[行为](delivery-spec.md)、[实现](delivery-architecture.md)、[验收入口](delivery-verification.md)、[迁移](../MIGRATION.md)。

- Linux ext4 独立检出，Node 24.22.3、pnpm 11.8.0、DSH 0.4.0-alpha.1。冻结锁构建、prepack、归档、双标签 vendor、隔离加载通过。`lmgatex-dsh-workflows-0.25.0.tgz` 共 631 文件、1,600,338 字节，SHA-256 `0a264e6604eddaf68f3c19f880dd95bbb112f9defe8aefcb31ef302a966aa1f7`。从排除 lib 的 Git 归档离线重建，编译物逐件及压缩包逐字节一致。
- 按[整包流程](skill-loading-plan.md#tests)启用三项强制开关，使用固定双上游、工程 v0.11.0、v0.15.0、v0.23.0、CLI 0.3.0-rc.4 及当前 CLI。解包绑定列 2746/2746，无失败、跳过、取消。并发 8 的源码列 2745 通过、0 失败、1 取消、0 跳过：client-input-warm-recovery 的 mounted Remote 策略排队例超过 5 秒。未调时限，整文件独立连跑三次均 7/7，同例解包通过。计入原超时，不把并行两列相加当覆盖数。
- 隔离真实 Web + 本地脚本模型：Standard/PTC 零增量、已办撤回、聚焦、L1、压缩冷重开及精确读取；原生关态、撤权、旧包升级通过。0.24.0 同引擎真实升级，旧重包与 GitHub 发布物相同。另用两个正式包的独立交付行解析器验证旧行预检、扩展后拒绝旧读者和恢复原快照，不是生产库回退演练。未修改在用 Profile。
- Playwright Test 1.66.1、沙箱 Chromium 161.0.8219.4，实页 21/21，一次完整运行，无重试。含中文、英文、窄屏、并发改动后跨页 65 件中成功 64 件冲突 1 件、新到两件不入批、冷开和恢复、人工圈定后同人 2/2/1 及单撤。早期并行候选曾在推荐设置页出现角标/跨窗确认消失超过 5 秒，以逐例结果而非外层退出码判断；选定包两例均通过。
- 静默门禁 12/12。解包 Web 1 项目 8 人，30 个步间隔的中位数/P95（毫秒）：未启用 59.44/111.87、开启 75.56/114.22、关闭 74.87/124.92。单跑 inbox-perf，194 项目 245 冷成员，无新信 open、pending、done 的 30 次热步各读 60 个尾事件，P95 分别 0.20、0.19、0.12 毫秒。current-open 65.97 毫秒；冷 list 单次约 4.79 秒、done+refresh 约 8.74 秒，显式冷读取仍有目录成本，不作线上延迟承诺。
- [隔离回归](../tests/delivery-conflict.test.mjs)区分活跃日志持久化未确认与真实修订冲突。长历史、六人 15 件、并发入件、冷开和同号重放可写；没有证明现场原冲突的唯一原因。L1 只在已有合格续步提示，不主动续跑，不保证无请求时出现提示。
- 同版独立 Spec、Standards 通过。已修覆盖缺口误示为空、恢复预留与过期预览竞争、他区开关重置批次及纯读取器加载依赖。规格无未结项；规范仅有测试夹具重复建议。

<a id="v0251"></a>
## 0.25.1｜跨批任务占位与责任显示（2026-12-25）

- 基线 `v0.25.0`（`7dcf1a991258b6e9f4c5922f5f4b9c386558da83`）与已装归档 SHA-256 `0a264e6604eddaf68f3c19f880dd95bbb112f9defe8aefcb31ef302a966aa1f7` 对应。独立 ext4 工作树，Node 24.22.3、pnpm 11.8.0、DSH 0.4.0-alpha.1。锁定构建的 lib 与归档、安装目录逐件一致。旧主树草稿不入包。原版 17 个文件 413/413；跨批登记、T 与直属子授权在原版即通过。
- 先见挂载说明无映射、合格 L1 缺 `flow/B07/D20@1:unlinked`、T 入口和任务主责用语不符。首轮候选另见旧设置页定位失效、说明总长超限；已修紧凑入口语言与同标题测试的来源元组，保留预算，相关 187/187。首轮候选中止，不与最终列相加。
- 最终源码 `f2590008293fd90bc5ae5263fa528e9cc7891a1c`，本记录不入包。631 文件、1,602,515 字节，SHA-256 `b75cc92e01b82f0b62734004473851204613e01f38a715954a522b05e043a7b6`。prepack、实包校验、双频道 27/27、独立安装报告比对通过。Git 归档排除 lib 后离线锁定构建及重打 tgz 逐字节相同。
- [双列入口](skill-loading-plan.md#tests)：私有临时目录与隔离 HOME，三项强制门禁，并发各 2，原版 CLI、0.3.0-rc.4、工程 v0.11.0、固定双上游、v0.15.0、v0.23.0。 源码与解包绑定列各 **2,755/2,755**，0 失败、0 跳过、0 取消；分别约 1,494 和 1,319 秒。均含 0.25.0 直接升级、冷启动与再开。两列有共用源码断言，不合并计数。
- 同一实包，真实 Web + 回环脚本模型，Standard/PTC 两列均见首四项含两个短码和路径摘要，补三项，再显示变化的第七项；各 9 原件、1 次任务操作、1 次压缩、额外请求 0。Playwright 1.66.1 / 沙箱 Chromium 161.0.8219.4，21/21 无重试，包括双语、窄屏、撤权、冷开、待裁决及按消费方独立复验。首次浏览器缓存缺 1260，改用私有固定版本。
- 同一挂载 record，标准声明按宿主 estimateToolsTokens 4,943 → 4,947，PTC SDK 16,499 → 16,516 字节（按四字符估算 4,123 → 4,127），参数 JSON 均 10,497 字节。七行相同负载首显 244 → 236 字节，补见均 212 字节；沿用旧见证后不重显。planReminder 单次初调约 2.00 → 1.76 ms，预热 100 次后 1,000 次中位/P95 为 0.29/0.52 → 0.23/0.42 ms。按代码路径仍查同一授权表、最多格式化 4 行，无新增 RPC、历史读取或模型请求。不推断线上计费或性能提升。
- 独立合成 SDK 存储：0.25.0 → 0.25.1 → 0.25.0 各进程冷开。旧票、引用、进度历史、在位 T、旧槽与缺口、授权、提示账、书签、归档和 14 份操作回执相同，零 domain 写入；非现场存储或跨存储版本回退。
- 最终双轴复核无阻断。非阻断：紧凑和展开入口仍有重复译文，复合身份可收为对象；“旧代关联与运行”包含同代已关闭槽，须以逐行 T 代次和槽修订为准。未验证外部模型、真实业务数据、在用页面热更新或物理移动设备。

<a id="v0260"></a>
## 0.26.0｜同源交付视图、按工作区选择 T 提示与 DSH alpha.2（2026-12-27）

- 基线 0.25.1 `d0c67296c716ce60fb9e179ab0464741fc8fb6f8`，最终产品与 Node 测试 `6c2494aa4275a5d6a875e0b99a80a0aa104ef548`，实页断言 `495ef023a3a0ae70981036a57489a6b7d66b5a04`（只改测试）。独立 ext4 检出，Node 24.22.3、pnpm 11.8.0、官方 DSH 0.4.0-alpha.2，核对上游标签 `22f5e5ba5fe4990824a6d5101e75d752763d9ac0`。不使用版本豁免，不改两份供应源。
- 冻结依赖编译，prepack 和安装包逐件验证：635 个成员（550 个固定文件、85 个 vendor；200 个 JS/DTS），1,622,622 字节，SHA-256 `16949a7dd12cc942d6acd79fe2eae5102ea5f225ca239bf28388edd4ad327524`。独立 Git 冷建及重包逐字节一致，实页增量未改变归档输入。两个新建 headless Profile 分别安装源码、同一归档，beta、stable 各 27 项注册报告逐字节相同；未核工作区不供运行时 Skill。
- [发布验证](skill-loading-plan.md#tests)：独立 HOME、DSH_HOME、临时盘、缓存和两棵相同提交的 Git 检出。三项强制模式，分别并发 2；源码 **2803/2803**（1512 秒）、绑定解包产物 **2803/2803**（1372 秒），两列均 0 失败、0 跳过、0 取消、0 待办。包含固定旧输入、原版 0.3.0-rc.4 和 0.4.0-alpha.1 建旧态、切到 alpha.2 的冷升级与恢复。共用断言不合并计数。静默消费 12/12。
- 同一归档，沙箱 Chromium 161.0.8219.4 / Playwright Test 1.66.1，真实 Web 与回环脚本模型 **23/23**，0 重试。中英文、明暗主题、桌面与窄屏、分类导航、跨窗授权、分工作区保存和重开；实际工具绑定单文档，切换暂停、签收、核实归还与回退，两个面板及独立后端查询核对同一修订，纯刷新未写宿主 T。
- 区分性回归包括：最初未映射时沿用宿主 0、S 超额误拦 T、仅配 T、子级已授权引用少计、已映射旧标记干扰责任、回退及读源失败、同代操作、全量观测复用。覆盖 7 项已映射与 1 项未映射的混合差额、单独显示待放位与读取时点。按工作区默认不注入，开启后带来源与非权威、非实时提示，撤回、重放和压缩另核。
- 前期候选遇说明总长及旧工具能力措辞不符，已恢复只读与代次语义，默认七工具说明 21,157 字节（原门槛 21,244）。收件页重名标题已分开。跨窗与徽标用例的断言时限原为 5 秒，与前台轮询周期相同，两处在保存回执成功后各有一次等待超时，各自独立重放原断言 3/3；最终条件等待覆盖一次前台轮询和 Remote 期限，未放宽生产条件或重复保存。不把前期试跑计入最终列。
- 用户体验独审与规格、工程规范双轴复审完成。仅核本地隔离样本，未验证外部模型、物理手机、在用 Profile 热升级或实际项目数据迁移；不由映射推定授权或业务验收。

<a id="v0270"></a>
## 0.27.0｜一次性创作会话、输入区标记与作者试读（2026-12-27）

- 基线 0.26.0 `8732541e13729ec65a96909d467f3028f251f314`，产品与自动化验收 `8d6eaaa7e777cac3f286eb02c5cfd683f6e286ab`。Node 24.22.3、pnpm 11.8.0、DSH 0.4.0-alpha.2。Linux ext4，两个独立完整 Git 检出，冻结锁安装，构建后跟踪文件无差异；按旧版约定取上游与分发标签，分别核原始对象和提交。
- 两次独立 prepack、制包和归档校验通过，`cmp` 完全相同。637 个成员（552 固定文件、85 个 vendor；202 份 JS 与声明），1,642,100 字节，SHA-256 `45bc0fb3e8fc295b5b9bc41e9d424f74b3e80101ffe3eafa91b99fb05f477eaa`。两个全新隔离 headless 配置分别安装检出和只读归档；beta、stable 各 27 项，注册报告分别逐字节相同。静默消费 12/12。
- [源码与解包回归](skill-loading-plan.md#tests)均为三项宿主强制模式，分别并发 4；使用同一归档、工程样本 0.11.0、完整旧版根与独立临时目录。每列 2,842 个测试；首次各 2,838 通过，4 个历史建态失败。0.4.0-alpha.1 按当前宽松依赖解析到了提供 `std:timer` 的新版，旧 HMR 要求 `timer`，安装前态返回 `restart-required`。补齐完整同期依赖树后，0.23.0、0.24.0、0.25.0、0.25.1 四项按原断言分列复验，各 4/4 通过；失败清单与复测名称逐项一致。两列分别覆盖 2,842 项，均无未解决失败、跳过、取消或待办。不是一次全绿，不能把相同断言重复累计。
- [真实 Web 场景](../tests/fixtures/skill-loader-web/README.md) 24/24，单 worker、0 重试，Playwright Test 1.66.1 与沙箱 Chromium 161.0.8219.4。实际 Web Profile、临时工作区和回环脚本模型，不接真实账号或项目。双窗口经原生侧栏新建，未发言即核一次命中，分别核会话 ID、菜单、首轮目录、斜杠正文、工具与输入标记。再新建普通会话、重访、320px 刷新、取消下一次及冷启重开。未对生产 GUI 截图、未验证全部物理设备和读屏行为。
- **同引擎升级单独核对。** 0.26.0 → 0.27.0 保持停用的实测通过。启用的隔离旧环境在同进程安装返回 `applied`，磁盘已是新包，`pluginPackages.packageOf` 当次观察仍为 0.26.0。另两次冷开核对当前代码、`authoringSession` 及旧用途、角色和交付状态；不据安装回执宣称老进程已经换版。
- 独立 UX、规格和工程审查后，补验短暂失败有限重查、相似工作区标题、目标访问失效、跨区移挂、缺证暂停、无关绑定不误报及用户明确接管。最后两项反例先复现再修复：其他工作区已确认的作者重挂不占本区指定；所有创作编辑操作须核目标为主会话。独立复查未留阻断。
- **范围。** 不替换原生权限或编辑保护，不证明真实项目迁移、外部模型遵循率、系统时钟异常下的创建次序或离线时已消失的会话。宿主边界与恢复建议见[创作会话](authoring-session.md#checks)。

<a id="v0271"></a>
## 0.27.1｜工作树交付文档映射与 T 软限制（2026-12-27）

- 基线 `c79259872139a43c97164fbc803e3f1e276f04e6` → 修复和测试 `5c2d6834c81248799099d43b0886b774f478d052`。Linux ext4、Node 24.22.3、pnpm 11.8.0、DSH 0.4.0-alpha.2。两个独立干净 Git 检出按冻结锁离线安装、构建、prepack 和归档校验，生成物与 Git 一致。两份 `lmgatex-dsh-workflows-0.27.1.tgz` 逐字节相同，1,643,117 字节，SHA-256 `cf5bf2d851c53ff6c72baa68b3b7bc1d4b57e44f717fb856354504f6e94b5d90`。637 个普通文件，含 202 个 JS/声明、85 个原始 vendor 文件；无软链接。
- **首错与复测。** 原路径校验在真实 SDK 文件系统场景拒绝工作树文档；原显式同步在 T 达参考值时报 `mapped claim needs a known, non-full host window`。分别修复后重跑。未提交时归档夹具取旧 HEAD，版本检查先于原断言失败；固定候选后聚焦回归 126/126。覆盖其他隐藏目录和非法路径拒绝、链接不跟随、缩容、超位、幂等、未登记柄拒绝、陈旧修订与释放代次。
- [完整回归](skill-loading-plan.md#tests)：独立 HOME、DSH_HOME 和临时目录，三项强制模式、每列并发 4。源码 2,846/2,846（1,236 秒），解包 2,846/2,846（1,145 秒）；两列均 0 失败、取消、跳过或待办，不重复累计共用断言。含 0.27.0 同宿主直升、冷启恢复和停用保留。两个全新隔离 headless 实例分别验证检出与归档，beta、stable 各 27 项注册报告逐字节相同，静默消费 12/12。
- **[实页](../tests/delivery.spec.mjs)**：初始浏览器缓存缺对应修订，未到页面；按锁准备 Playwright Test 1.66.1 与匹配的沙箱 Chromium 161.0.8219.4（1260）后全组 24/24，0 重试。真实 Web、隔离回环脚本模型，单次绑定工作树文档；任务引用列全部 10 行、T 列 9 行，暂停和签收均为 9/8，核实归还后 0/8，旧版回退显示未知；独立宿主读回始终 0。
- 解包产物在独立内存仪器只读核对一份 66 节点的项目文档：八项换手、一项冻结保位，分页、明细与摘要一致为 9/8。未改项目或接入在用 Profile。独立规格、规范和体验审查无阻断；升级夹具的旧版功能判断在切换目标引擎时须另核。此记录不证明用户现场已升级、文档已绑定或宿主已重新占位。

<a id="v0280"></a>
## 0.28.0｜DSH RC.1、设置导航和自适应测试（2026-12-27）

- **核定输入。** `074fb8902d15fbb399efce16fb48e4914422b201` → 受测提交 `990662d708aba1a98218028c776470c18cf61cd7`，宿主 [DSH 0.4.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/tree/a27af8b2726eccfcbdbffc1c79b5100248bb81bc)，Linux ext4、Node 24.22.3、pnpm 11.8.0。按[复建步骤](skill-loading-plan.md#tests)从两个干净 Git 检出离线冻结安装、构建、prepack、打包与解包，生成物无漂移。两包相同，`lmgatex-dsh-workflows-0.28.0.tgz`，1,644,124 字节，SHA-256 `2144e4264eb3a639bd98a13d2d746fb8886e5eb6d63f330a2d7f0b0d306daa18`，637 个普通文件，含 202 个生成文件，无软链接。
- **引擎和旧数据。** 官方 RC.1 版本门槛拒绝插件 0.27.1，接受 0.28.0。插件只支持该 RC.1；分别核对 SDK 版本以及 alpha.2、alpha.3、RC.2 和正式版等版本字串的拒绝结果。六处消息来源迁到类型入口，独立编译检查同其他来源并存、拒绝未声明来源。旧锁中的 alpha.2 包因发布时间过近未能通过校验；按新清单重新解析并核对精确版本，无全局策略变更。历史 alpha.1 按发布时点固定原配套件。两列各验 14 版直升、4 版停用升级与 0.23.0 冷热切；旧版实际建态、切换宿主、重开核数据。检出和归档隔离注册报告相同，beta、stable 各 27 项；静默消费 12/12。
- **[全量](skill-loading-plan.md#测试如何伸缩)。** 独立 HOME、DSH_HOME、缓存和临时目录，四项严格开关，使用同版原始输入。源码 2,859/2,859（100.1 + 442.4 = 542.5 秒，峰值 18，并发限额降至 0 共 7 次）；解包 2,859/2,859（92.2 + 443.4 = 535.6 秒，峰值 16，降至 0 共 6 次）。每列 250 个测试文件，6 项低干扰任务和 286 项常规任务；无跳过、失败、取消或待办。两列有共用断言，不相加。耗时为两阶段调度日志之和，不含依赖准备和构建。
- **调度对照。** 同机、同一 CLI 和同一组[五项 Web 冷启动](../tests/skill-loader-web.test.mjs)，原 `node --test --test-concurrency=4` 以文件为单位，约 137.2 秒；`node scripts/test.mjs` 按场景并行，峰值 5，约 44.9 秒，均 5/5。一次对照不是机器无关的承诺。初次全量高并发时 300 ms 的快照断言耗时 307 ms，原条件单独复验通过。计时套件改在批量冷启动之前执行，未增加重试或放宽阈值。复核还发现预留内存后不足一个任务预算仍会启动，已先复现再修正，覆盖暂停、恢复、超时和错误选择。
- **高并发复查。** `32442d2a0cc36a32aaf0dac5d215e7aa0eb56672` 的一次源码全量中，十一名子代理的 22 条回件已进入请求，但 L1 合并提示为 0（预期 1），测试明确失败。相同提交单跑和对应解包列通过；未确认偶发缺失的底层原因。该场景要求 11 个子代理的消息进入同一既有步骤，已作为单项移入低干扰阶段，其他交付测试仍并行，不改生产逻辑、时限或四种 L0/L1×接管组合的断言。低干扰阶段只隔离该次运行内的竞争，不承诺其他高负载环境中永不丢提示。
- **[真实 Web](../tests/fixtures/skill-loader-web/README.md)。** Playwright Test 1.66.1、匹配的沙箱 Chromium 161.0.8219.4，原版 Web 与隔离回环脚本模型；25/25，峰值 6，270.7 秒；按 Playwright 发现的 ID 核对，无重试或漏跑。涵盖中英文、明暗主题、320/390 px 与桌面、三组十分类和页内操作，检查工作流直达、键盘、跨页草稿与独立保存。粗指针原先仅 36 px，修正后核对两个工作区选择器至少 44 px，并在 390 px 点击保存、独立读回。离线时按可见警告唯一且不可保存验证。两种主题共用一次冷启曾在长流程中失去收件控件；拆开独立建态，原宽度、断言、超时均保留。
- **边界。** 隔离实例不证明当前用户侧安装或外部模型行为。未改变工作区身份、工作流提供方顺序、存储格式或自动迁移；旧宿主与原配置档不作现场升级。
- **审查范围。** 独立核对引擎适配、设置、构建及调度器。UI/UX 主路径无阻断；现有客户端仍依赖宿主 `ui-primitives`，本次未引入新运行时 Client 包。会话授权断线提示沿用交付策略的提示语，重读策略需到「责任与交付 → 交付策略」。

## 未发布｜输入区的交付文档摘要（2026-12-27）

- **范围。** 从 `33bb84bc1bf7ea94516f5c257b1ef74ec7e1417a` 与本次工作区改动构造隔离快照，使用 Node 24.22.3、pnpm 11.8.0 和 DSH 0.4.0-rc.1；没有安装到在用配置档。交付文档映射、宿主回执、任务历史和模型提示仍分别处理，未做数据迁移。
- **源码与归档。** 按[构建和验包步骤](skill-loading-plan.md#tests)冻结安装、重建、预检、保留清单打包和只读验包；独立复建 202 个产物一致，637 个包内文件，无软链接。开发样包沿用基线版本号，SHA-256 `ea198cbe6b8d206027fa8a77efa71cb23baeb2ad1b33ec0638cab42dbd1a93be`，不是正式发布附件。
- **选例。** 设定 `DSH_CONTROLS_HOST_ROOT`、`DSH_RECOVERY_HOST_ROOT` 和 `DSH_NAVIGATION_HOST_ROOT` 为 RC.1，开启原生恢复和导航必测。`node --test --test-concurrency=3 tests/client*.test.mjs tests/input-progress.test.mjs tests/delivery-map.test.mjs tests/summary-remote-contract.test.mjs tests/snapshot-baseline.test.mjs` 640/640。解包按同一入口选 `client-input-*`、`client-task-*`、`input-progress`、`delivery-map`、`summary-remote-contract`，147/147。两列无跳过，重合测试不相加。
- **实页。** [Playwright Test](../tests/fixtures/skill-loader-web/README.md) 1.66.1、沙箱 Chromium 161.0.8219.4、只读样包、隔离回环 Web，输入区和裁决相关 6/6，无重试。验证 B07 文档 10 个节点中 8 进行中、1 阻塞、T 9/8、S 0/8；展开路径和 T 详情、原生读屏描述、进行中与 T 同色、320 px、英文浅色和中文深色。签收仍占 T，归还核实后完成 9、T 0/8。另核失效来源、裁决设置、折叠和焦点。未作整版发布验收。
- **复核。** 初次隔离准备分别因归档非只读、默认打包去掉 `packageManager`、原生导航根未指定而未执行相应用例，按原契约补齐输入后重测。独立审查发现单字段 `hold` 被误计进行中、摘要按钮的固定可访问名称覆盖数值；均已复现、修正并加入回归。

### 紧凑布局复核（未发布）

- 去掉整行进度条。原候选的桌面摘要中，文件名、节点计数、T 和 S 四组内容中心纵向相差 40.75 CSS px。修订后在[实页回归](../tests/delivery.spec.mjs#L308-L355)的 1440 px 视口中，同一场景四组中心差低于 2 px、摘要高度不超过 48 px。保留 320 px 自动换行、文件名展开、T 详情和读屏检查。
- 上述源码选例 640/640、隔离真实 Web 6/6。组件测试用元素数断言不存在进度条，避免失败时递归格式化 DOM；原样包明确命中 1、修订后为 0。按相同规则重新预检、验包，202 个产物、637 个包内文件一致，样包 SHA-256 `37b4d474448e5c6a342c92fc275d96aa1eedf21cac8ed5ebe4e2760a43f1de65`。未发布、未装入在用配置档。
- **工具声明抽样（未改工具）。** 在 DSH 0.4.0-rc.1 上用 PTC 的 `renderToolsSdk` 对比该会话可见的 11 个 Workflows 绑定和空清单。仅统计新增 SDK 声明（含类型、说明及分隔），共 32,690 字符；`workflows_record` 14,664、`workflows_window` 2,188，其中 `map` 至 `sync` 之前为 653 字符。按宿主每 4 字符估 1 token，仅用于比较；不含技能目录、会话动态通知、调用结果或实际计费。

## 未发布｜可点击的节点状态和按需工具（2026-12-27）

- **输入。** 在上一紧凑版快照 `5b436e62e876350a036888b43344519ff6493c85` 上合并本地改动，最终隔离验证快照 `f90bd27f8f091b01a2bca5b4e0de4bf7d2623c96`。仅作为验包输入，不是主仓提交或正式发布。Node 24.22.3、pnpm 11.8.0、DSH 0.4.0-rc.1；按[冻结安装及验包约定](skill-loading-plan.md#tests)重建并做清单和归档字节校验。新增编辑准入模块和类型，204 个构建产物、639 个归档文件（554 固定、85 vendor），无软链接。样包 SHA-256 `4409a25e004b601bf7bffbb0bad731f958263ee6c4aa9d2684d64610f4fb800b`，1,654,723 字节，沿用开发基线版本号。
- **普通会话开销。** [真实挂载夹具](../tests/fixtures/runtime-host.mjs)启用普通工作区、窗口、收件箱、原生 Skill 与 Workflows 提供方，在未加载创作助手的主会话用 `ToolStep.capture`、`systemPrompt.assemble` 获取同一组 `workflows_*` 声明及注册输出类型。用原生 `renderToolsSdk` 减去空清单，得到含参数、返回类型和分隔符的增量。基线复算与上次一致：11 项 32,690 字符；修订版源码与解包均为 10 项 24,052 字符，减少 8,638（26.4%），按 4 字符估 1 token 约省 2,160。只计工具声明，不含后续帮助、技能正文、动态消息或实际计费。
- **工具。** [轻量声明与按需说明](../tests/compact-guidance.test.mjs)测量记录、策略、窗口、历史四项帮助的实际 JSON 大小分别为 9,366、3,272、2,442、2,905 字节。测试同工具静态帮助、非法字段、未入场、缩权和只裁决隔离。编辑工具由专用创作主会话或内置正文实际供应触发；原生/增强、Standard/Node PTC、斜杠与持久供文分开核实。原持有人的受保护事务可按原范围恢复，不向其他会话或子代理继承。
- **界面。** [输入区](../tests/delivery.spec.mjs#L308)在深色中文、浅色英文与 320 px 窄屏验证。常规桌面 1440 px 保持单行且摘要不超过 48 CSS px；状态为文字按钮，无球和单独进度条。分别核 8 个进行中、1 个阻塞及归还后 9 个完成；T 9/8 与 0/8 分开看。检查阻塞说明、三层字号、标识和回执折叠、连续切换、Esc 关闭与焦点返回。单独覆盖汇总不读取完整节点、旧回复迟到时缩权不泄漏、状态变空或未知。
- **源码。** 原生恢复、导航宿主和必测开关沿用上列。客户端与文档相关选例 642/642。工具与创作使用 `node --test --test-concurrency=3` 选下列 43 个入口，458 通过、1 个旧版对照初跑跳过；使用校验后的 0.15.0 样本与官方 DSH 0.3.0-rc.4，按原名单独运行该例 1/1，通过。脚手架与归档策略 `scaffold`、`package-artifact` 33/33。

```text
model-interface-consumption-results model-interface-consumption-locators model-consumption-freshness model-interface-release model-record-domain-cut model-tool-cursor model-output model-contract model-tool-selection model-interface-output model-tool-diagnostics model-interface-consumption-client model-interface-contract-guidance compact-guidance recommendation-adoption-guidance bounded-model-tools consumption-tool-selection record-query-schema workspace-tool-selection host host-collaboration decision-interaction tool-discovery-hints workspace-decision-only workspace-silent-host silent-ptc-sdk silent-replay
authoring-session-mounted authoring-session-ui authoring-remote workflow-authoring-skill workflow-authoring-provider workflow-edit-notices workflow-edit-tool workflow-cycle workflow-role workflow-skill-results workflow-manager workflow-host workflow-protection workflow-prepare workflow-session-policy workflow-recovery
```

- **解包与实页。** 以 `DSH_MATTPOCOCK_BUNDLE_ROOT`、`DSH_CONTROLS_CLIENT_BUNDLE` 指向严格验包副本，选 `client-input-*`、`client-task-*`、`input-progress`、`delivery-map`、`summary-remote-contract`、`authoring-session-mounted`、`workflow-edit-tool`、`workflow-cycle`、`model-interface-contract-guidance`、`model-tool-selection`、`compact-guidance`：207/207。按[实页说明](../tests/fixtures/skill-loader-web/README.md)用同一归档启用隔离回环 Web，Playwright Test 1.66.1、沙箱 Chromium 161.0.8219.4，输入区、裁决、文档、创作与普通会话首轮对照共 7/7，无重试。各列覆盖交叉，不相加。未改在用 Profile，不证明外部模型行为或整版发布验收。
- **独立审查回归。** 原版普通首轮仍列编辑工具；初版连续切换后键盘焦点未进入详情。分别在隔离 Web 复现、修复。旧夹具默认把已知 Agent 当作工作区成员，关掉这个回退后复现先创建后挂接时第一条斜杠创作正文未激活；另复现同名来源替换后声明滞留。改为在真实提供方返回时配对当前会话，并在声明时检查目录代次；两种加载器四条正反路径均通过。保留主题回退、非颜色选中提示和精确模块清单。

## 0.29.0｜可点击的节点进度与工具按需供应（2026-12-27）

- **发行输入。** 从 `33bb84bc1bf7ea94516f5c257b1ef74ec7e1417a` 到 `dcfd0a95ecf24bf93893213c04ffded6cea948ef`。发布记录另提交，未进入安装包。Node 24.22.3、pnpm 11.8.0、原版 DSH 0.4.0-rc.1；按[发行验证步骤](skill-loading-plan.md#tests)在两个干净检出独立冻结安装、复建、预检、打包和严格验包。两份 `lmgatex-dsh-workflows-0.29.0.tgz` 字节一致：1,655,659 字节，SHA-256 `ab81d678d4df26bfb159a50c49d3562d0eada9588cb18649e5f7a2ebe455bace`；204 个构建产物、639 个归档文件，无软链接。隔离 CLI 从检出和归档生成的注册报告逐字节一致，stable、beta 各 27 项。
- **升级。** 同宿主由 v0.28.0 的真实发布包建态、原位更新，重新打开两次核对持久数据；此前停用的安装不被重新启用。保留原有跨宿主验证，共 15 版直升、5 版停用直升及 v0.23.0 冷热切换。没有修改引擎约束、工作流内容、数据格式或绑定。
- **复核与修订。** `18414400971852b4bc27aa519ac43c4187f48299` 的独立复核发现：本地工作流正常空闲时释放快照，下一轮第一步错误隐藏编辑工具。真实 AgentLoop 的标准/Node PTC × 原生/增强四种组合均复现。现在只在声明阶段区分释放通知，实际执行仍按完整代次核验。四组均通过跨轮可见与真实只读操作，保留同名替换撤销、跨会话和受保护编辑回归。规格和规范增量复核均通过。
- **固定源。** 早期试跑仅取了分发仓的标签，`v1.3.2` 同名但指向分发提交，来源校验正确拒绝。最终分别从锁定的分发仓取 `v0.3.1`、上游仓取原始 `v1.3.2`，核注释标签、提交和校验脚本；源码采集 12/12 后按原入口全量复验。没有修改标签或绕过验证。
- **[全量验证](skill-loading-plan.md#tests)。** 同一正式附件、四项强制开关、隔离目录：源码 2,880/2,880，解包 2,880/2,880，无跳过、失败、取消或待办。每列先执行六项低干扰任务，再执行 288 项常规任务；源码 98.8 + 261.3 秒、峰值 45，解包 90.0 + 229.0 秒、峰值 48。两列共用的断言不累加。
- **实页与上下文。** [Playwright Test](../tests/fixtures/skill-loader-web/README.md) 1.66.1、沙箱 Chromium 161、原版 DSH 与隔离脚本模型；26/26，峰值 5，236.1 秒，每个发现的场景执行一次。核对主题、320 px、状态文字颜色和筛选、回执和阻塞原因、Esc 回焦、裁决及普通/创作首轮。用最终包复算普通会话 Workflows PTC 声明为 24,052 字符，基线 32,690，减少 26.4%，不是实际计费。隔离验证不代表在用实例已安装或外部模型行为。

## 开发验证｜输入区单一进度与右栏预览（2026-12-27，未发布）

- 基线 `bd9ce71`。仅在私有检出验证；未升级在用 Profile。Node 24.22.3、pnpm 11.8.0 按锁安装，原版 DSH 0.4.0-rc.1。按[构建和严格验包入口](skill-loading-plan.md#tests)核对 204 个构建产物、639 个包内文件；这是开发样包，不是同名正式发行物。
- `node scripts/test.mjs tests/client*.test.mjs tests/delivery-map.test.mjs tests/input-progress.test.mjs`，启用原生宿主、导航、恢复和全通过检查。26 组 604/604，无跳过。分别核对阻塞保位与不保位、切换会话、未知合计下逐一打开有效来源、关闭回焦、裁决和未绑定场景。早期 DOM 失败输出过大导致中断，改为断言布尔值后复现旧行为并复验；独立复核指出的混合来源和齿轮回焦已修复。
- [实页入口](../tests/fixtures/skill-loader-web/README.md)：同包隔离 Web，脚本模型，Playwright Test 1.66.1、沙箱 Chromium 161。`delivery.spec.mjs` 的摘要偏好、展开裁决、进度条目、同文档占位四项，`recommendation-policy.spec.mjs` 三项，合计 7/7。桌面单行 ≤48 CSS px，核 320 px、深浅色、键盘返回、从路径和详情打开右侧 Markdown 并读取对应修订。首次窄屏操作被已打开的右栏遮挡，按原生控件收起后再切换；英文设置重试一度未在默认 5 秒内观察到徽标，补充服务端读回并采用同套件的会话刷新时限后复验。未改变产品刷新周期；非全量发行验证。
- **后续增量：S 层级。** 同一隔离方式重建并严格验包。将原来只匹配总数 70 的旧断言改为同时检查 `S 2+68/100` 和悬停总数 70；上述 26 组复验 606/606，无跳过。`delivery.spec.mjs` 的输入区场景重跑 1/1：真实两代运行时，原生 Host 读回直接 1、更深 1、深度未知 0，轻量和展开视图均为 `S 1+1/8`。在浏览器悬停后核对按钮 `title` 和次级数字的计算样式；未截图验证系统提示框。`+?` 非零与下界组合由组件用例覆盖。

## 0.29.1｜输入区精简、右栏文档与 S 深度（2026-12-27）

- **输入与归档。** 从 `bd9ce71e659789d207c93890c3b2b7148fd96e43` 到 `c915e0bab69ff9ba899291f285c7f3832d38eec7`，验收说明另提交，不进入归档。Node 24.22.3、pnpm 11.8.0、原版 DSH 0.4.0-rc.1，按[发行步骤](skill-loading-plan.md#tests)在两份独立干净检出冻结安装、构建及严格验包。`lmgatex-dsh-workflows-0.29.1.tgz` 逐字节一致，1,657,261 字节，SHA-256 `be65a8526b4bec3468ce57fa39df1304e1286a79ef5fedbd31e840a305452f55`，204 个构建产物、639 个文件，无软链接。独立 CLI 从源码和安装包生成的注册报告相同，stable、beta 各 27 项。
- **回归。** 开启四项强制检查，私盘隔离，源码、解包分别 2,888/2,888，零跳过、失败、取消或待办。每列六项低干扰和 290 项常规任务，峰值 48。重叠用例不相加。规格和界面规范独立复核无阻断。
- **升级。** 共 23 个独立场景：16 版直升、6 版停用直升、一次 0.23.0 冷热切换。新增从 0.29.0 正式标签重包、按正式附件摘要核对，再在同一 RC.1 原位更新，连续两次冷开验证保留数据；另验证停用状态不变。未改存储格式、占位或引擎约束。
- **[实页](../tests/fixtures/skill-loader-web/README.md)。** Playwright Test 1.66.1、沙箱 Chromium 161、隔离原版 Web 和脚本模型，26/26，每项一次，峰值 5，214.3 秒。含中英文、320 px、文档来源与右栏正文、进度与保位、齿轮及真实两代运行下的 S 样式、悬停标题和无障碍说明。深度未知非零另用组件验证。非个人浏览器或外部模型验证。

## 开发验证｜文档摘要控件顺序（2026-12-27，未发布）

- 基线 `a6b34ca`，私有检出冻结依赖、构建、严格验包；未改在用 Profile。原版 DSH 0.4.0-rc.1，`node scripts/test.mjs tests/client*.test.mjs tests/delivery-map.test.mjs tests/input-progress.test.mjs` 启用原生检查，26 组 607/607，无跳过。组件核对待裁决非零时设置与裁决分别打开，轻量与完整视图的 S、进行中、阻塞、完成顺序一致。
- 隔离 [Web](../tests/fixtures/skill-loader-web/README.md) 同包 6/6（输入区三个场景和推荐设置三个场景）。核对零待决时的横向位置、Tab、Esc、320 px 换行、预览、裁决及设置。非零待裁决与全部状态同现由组件验证，不是全量发行验收。

## 0.29.2｜绑定文档的输入区控件顺序（2026-12-27）

- **输入与归档。** 从 `a6b34cad8161a6c0375ec97147b493777a0d921d` 到 `3aa705ab1243dd073c81da1dba544a8548af1539`，验收说明另提交，不进入归档。按[发行步骤](skill-loading-plan.md#tests)使用 Node 24.22.3、pnpm 11.8.0、原版 DSH 0.4.0-rc.1，在两份独立干净检出按锁安装、构建、严格验包。`lmgatex-dsh-workflows-0.29.2.tgz` 逐字节一致，1,657,769 字节，SHA-256 `5621b1bcec44cb5305673de2b1d87298fe656c8fa59bbf5eb18d1a20c8e983a4`，204 个构建产物、639 个归档文件，无软链接。原版 CLI 加载源码和解包副本的注册报告一致，stable、beta 各 27 项。
- **全量与升级。** 四项强制检查均开启。源码与解包分别 2,891/2,891，均无跳过、失败、取消或待办，不累加。每列六项低干扰、292 项常规任务。25 项升级场景含 17 版直升、7 版停用直升及一次 0.23.0 冷热切换。新增从 0.29.1 正式标签重包核对发行摘要，在同一 RC.1 原位更新及两次冷开，另验此前停用时保持停用。规格与界面独立复核无阻断。
- **[隔离实页](../tests/fixtures/skill-loader-web/README.md)。** Playwright Test 1.66.1、沙箱 Chromium 161 与脚本模型。首轮与解包回归并行、浏览器峰值 5；自动归档场景在第三轮回件后已观察到自动归档记录，等待关闭按钮 8 秒超时。首次单跑启动器误指旧测试目录，未执行断言；更正路径后同包原场景通过。未改代码、断言或超时设置，单独以 `DSH_TEST_MAX_JOBS=4` 完整复验 26/26（221.2 秒），每个发现的场景执行一次。首轮超时原因未确证。摘要排序、键盘回焦、320 px 与右栏预览通过；有待决时三种节点状态同现另由组件验证。

<a id="v0300"></a>
## 0.30.0｜交付与裁决按文档投影（2026-12-28）

- **输入。** 从 `048388dbedb6c8aec3a96ae39597f9794435e71d` 到 `2936b0c1438e46a34ca73d474b080a084484142d`。本记录另提交，不进入归档。按[发行步骤](skill-loading-plan.md#tests)，Linux、Node 24.22.3、pnpm 11.8.0、原版 DSH 0.4.0-rc.1。两个独立干净检出按锁安装、构建、严格验包；`lmgatex-dsh-workflows-0.30.0.tgz` 逐字节一致，1,597,176 字节，SHA-256 `69863d9fd1a259a42f0545d6e2e5a048eb86e2ec8ff65ad00fffaa5ad89d0d09`。214 个构建产物、649 个归档文件，无软链接。隔离 CLI 注册报告逐字节相同，不把 Headless 当作 Web 或模型验证。
- **源码与解包。** 四个强制开关均开启，私盘隔离，按列分时。每列 6 项低干扰、299 项常规任务（常规峰值 26）。分别 2,887/2,887，失败、跳过、取消及待办均为零；两列不相加。每列 27 项升级：18 版直升、8 版停用直升、一次 0.23.0 冷热切换。含 0.29.2 正式标签重包与摘要核对、原位更新、两次冷开和停用保留。单独核过旧进度原件、旧团队报告原位保留及旧裁决通知不重发。
- **行为核对。** 同源跨会话的选择器、版本与身份核对；多源复读变更时报未知，未证明跨文件事务。新绑定的事件流无论显式还是默认规则，都要求暂停有引用、解除指向生效项。缺项不推进版本水位，匿名暂停兼容仅限存量绑定。暂停按引用解除，交付进度撤权不读原件。裁决部分答复、重开、换会话提醒去重、真人输入先到和受限读取；采用前最后核验不保证与原生日志跨库原子写。重名选项及伪装成带键标签的选项生成不同草稿。实际 AgentLoop 请求分别核对只改 S（15→17）及同改 T/S（11/15→13/17），工具、工具历史和此前消息保持不变，只追加短更新，未证明外部模型遵循或服务商缓存命中。
- **[实页](../tests/fixtures/skill-loader-web/README.md)。** 隔离原版 Web、脚本模型、Playwright Test 1.66.1 与沙箱 Chromium 161，最终包一次完整运行 27/27（峰值 3，272.9 秒），逐项发现与执行各一次。含归档 64 成功、1 冲突、重启还原，文档新增、部分答复与失效，暂停 B、进度和归还、窄屏、亮暗主题、中英文、草稿与预授权。未操作个人浏览器或外部模型。
- **此前候选不计入。** 第一版多列同时启动遇 I/O 压力，未跑完；第二版源码列有旧契约断言失败及一例等待已退出的资源读口，保留日志后停止。改以真实授权读取触发并发变更，旧业务状态不作当前输入。前版 `c87837d` 源码和解包各 2,882/2,882；实页首轮 26/27，跨页归档确认按钮脱离 DOM，8 秒超时，原因未确证。同包按原断言与时限分时复验 27/27。之后仍复现了默认暂停规则缺引用与选项草稿歧义，修复后按本节重新全验。历次审查所见的权限、映射、旧证保全和兼容问题均在上述正式受测提交中复核。升级前仍须[核对交接条件](../MIGRATION.md#projection-cutover)。

<a id="v0310"></a>
## 0.31.0｜按目录读取项目裁决（2026-12-28）

- **输入。** 从 `0b27d5ffda967f4f61d380289f1a62ce42eec648` 到 `3dcae5570ea36dee35cc111d8a43fa065da49c3a`。Linux、Node 24.22.3、pnpm 11.8.0，原版 DSH 0.4.0-rc.1。按[发行步骤](skill-loading-plan.md#tests)做两次独立干净检出、锁定依赖、构建和严格验包。`lmgatex-dsh-workflows-0.31.0.tgz`，1,615,744 字节，SHA-256 `e0599408489edb12d7fa43e53382ae58f07938d2b29c1fe514abd1b116a4f036`。220 项构建产物、655 个归档文件、无软链接；两包逐字节相同。隔离 CLI 的检出与归档注册报告一致。本文单独提交，不入包。
- **源码和解包。** 两列分时，每列 6 个低干扰作业、303 个常规作业（峰值 22）。四项强制开关开启。分别 2,973/2,973，失败、取消、跳过、待办均为零，不合加。每列有 29 项升级（19 版直升、9 版停用直升、0.23.0 冷热切换）。0.30.0 正式标签重包、原位升级、两次冷开、单文档字段选择、部分答复、映射水位与责任、停用保留均有覆盖。
- **原件与权限。** 真实本地 Git 工作树分别放两个 owner 副本和一份权威工作版，验证草稿不入账、归还不丢题、迁移拒绝仅改 BOM 的文件、确版接手沿用首见与提醒身份。父子目录不能重复计数，撤权和闲置释放关联索引，九个作用域轮读不互相逐出。另核旧单文档无关元数据、同题跨题面答复去重、通知打开身份、迟件及预授权重核。未证明外部模型行为、真实系统通知、跨文件或跨库事务。
- **互操作补查。** Linux、Python 3.13.5、PyYAML 6.0.3，针对 software-engineering-workflow v0.19.0 独立发行清单 `19e8482d7cadce19e778d56a916a632cbd9d0a4b0bae0bfed0b46a6ad56aa4cf`。同一批 18 组合成输入比较只读检查器及候选解析器：9 组有效和 9 组无效。涵盖部分答复、改题、重开、两个不同问题共用一条答复、BOM、重号提报、迟答、重复键与前提缺失。逐项核对待答 ID、状态、提议、未决部分及拒绝原因类别。只证明所列样本，非所有 YAML 方言等价。
- **成本。** [对照程序](../scripts/benchmark-decisions.mjs)以 100 / 1,000 / 10,000 题、固定 8 题待答分档，真实解析、模拟目录，计时和工作量分轮。万题时 30 次热读的成员枚举、正文读取和 YAML 解析均为 0；同一集合两会话在另一会话推进共享水位后，单改各读/解析 1 份，不重枚举，16 题变化各 16 份，同句柄 8 路强核共用一轮。显式强核仍读完整集合。
- **实盘补查。** 采用[本地目录夹具](../tests/decision-directory-host.test.mjs)、同一源码模块图、SDK LocalFs、真实文件、隔离存储后端，原件为 10,000 份合成的单对象 YAML（JSON 写法），不是实站。一次样本：冷绑 11,942 ms，随后十次热读合计 98 ms、0 份正文，关闭一题 133 ms、1 份正文，强核 8,789 ms。停止该实例观察后，按每次 1 秒信号及 1 秒消费预算重开读取句柄，31 次未知后完成，总读 10,000 份、累计 12,928 ms。模型真实路径另有 1,025 题自然续步与重开变化断言。不能据此承诺固定耗时或实时一致。
- **[实页](../tests/fixtures/skill-loader-web/README.md)。** 最终包使用隔离原版 Web、离线脚本模型、Playwright Test 1.66.1、Chromium 161 沙箱；单并发首轮 27/28（872.3 秒）：另一窗口已保存、收到迟件后，等待归档确认按钮点击 8 秒超时，本轮未确认按钮脱离的具体原因。原包原断言单独复核该场景通过；更换全新隔离目录，保持相同单并发、原时限与零自动重试，完整发现 28 项、逐项一次，28/28（893.3 秒）。含旧单文档、集合跨月新增、部分答复、来源失效、英文浅色与中文深色右栏、键盘翻页、320/390 像素输入区，以及两窗口归档 64 成功、1 冲突、重启恢复。两轮新增集合旅程均通过。未操作用户浏览器；归档间歇失败也出现在单并发，未证明根因或已修复。
- **先前候选，不计入本版通过数。** `d427e4c` 两列各 2,938/2,938，实页并发 3 和 2 时各 27/28；另一窗口改变回件并收到迟件后，归档确认按钮脱离 DOM，点击 8 秒超时。仅增加 DOM 观测的隔离定向运行两次通过；未改原包、断言和超时，独占整轮 28/28。尚未证实并发超时根因或已消除。另修正重复映射、缓存寿命、成员校验、通知身份和大库恢复。`bf91a28` 源码整套未通过：200 ms 夹具在读取分片完成前可能超时，未观察到中间未知；补充受控时钟反例，按实际消费时限的 40%（最多 400 ms）协作让出，保留真实时限、完整数量和未完不发布要求。 此后的 `00fcf032` 两列分别 2,971/2,971，实页 28/28，复核另发现第二会话热读单题变更时重新解析全库，以及旧空题单误拒。已复现 100 份正文重复读取和旧空表反例，修正后以本节指定版本重建并重新全验。

<a id="v0320"></a>
## 0.32.0｜并行槽位与按输入选择发行验证（2026-12-29）

- **版本。** `5344a926a30dcc7a87c40eb651d4d54fcb619dad` → `5b15d2e5e8ad9101744b93a10adc8dd7f528509b`，本记录另提交，不打包。[重建入口](skill-loading-plan.md#tests)，Linux、Node 24.22.3、pnpm 11.8.0、原版 npm DSH 0.4.0-rc.1。两个独立干净检出按锁、冷构建、严格验包，`lmgatex-dsh-workflows-0.32.0.tgz` 均为 1582942 字节，SHA-256 `8e29b4894723b8c18cc94ae6f0837f82ba92c2cfa3b5f02f2a855ae4092eb7f5`，逐字节一致。212 构建产物、647 个普通文件，无链接。独立隔离宿主验证不调用外部模型。
- **[范围](adr/0005-passive-slots-and-test-scope.md)。** 退役的四个工作树/资源管理模块、八个归档文件、六套 68 例及旧 runner/观察辅助 4 例退出。保留无工具、无回放和旧数据不被覆盖、原生执行授权以及 Git 来源核验。移除两项直接依赖不表示宿主不再需要自己的沙箱。
- **[Node](../scripts/test.mjs)。** 四项强制开关；`--release` 绑定上述只读包。251 个文件，10 项低干扰作业（峰 1，105.1 秒）、429 项常规作业（峰 22，287.9 秒）。基础 2,893（源码 2,822、归档 71），其中 1,878 条经 149 个切包任务复验；共执行 4,771 次，全部通过，失败、取消、跳过、待办均为零。相对本版无差别双跑少 1,015 次，不把复验当作新增场景。按 mode、文件、分片标题核对调度/回执一一对应，包侧与基础标题及数量相同。切包判断沿测试目录中静态或字面量动态导入的 .mjs 追踪环境变量，按文件而非逐断言区分；新进程或非字面量间接入口须另核。未对不同负载的墙钟耗时作等价承诺。
- **升级。** 默认 11 版直升、4 版停用直升、0.23.0 冷热切换，共 16 项。含 0.20.0 特有角色历史、0.30.0 单文档、0.31.0 原文不重绑、两个冷启都把 T 从 9 改算为 8，阻塞仍为 1。`DSH_UPGRADE_MATRIX=all` 的 31 项仅核选择，不声称全部执行。
- **[实页](../tests/delivery.spec.mjs)。** 原版隔离 Web、脚本模型、Playwright Test 1.66.1、沙箱 Chromium 161，8 秒动作时限、零自动重试。28/28 逐项一次，峰 3，269.3 秒。输入区和设置页查同一交付原件，阻塞、恢复、归还和过期依次为 T 8、9、0、未知；鼠标、键盘、触屏、320px、中英文、亮暗主题。真实原生树核直属和更深各 1；非零深度未知使用[渲染组件断言](../tests/client-input-summary.test.mjs)，核问号正文色、85% 字号和 2px 间距，不声称在真实会话制造过缺失父链。未操作用户浏览器。
- **首次偏差。** 专项资源池曾因 I/O 等待未启动用例，恢复后按原门槛执行。`c5fde1b` 首轮 Node 4,770/4,771：源码清单仍期望 59 个 controls 模块，实为 55；独立校正四项精确计数并核逐路径全等。浏览器首轮 27/28：T 分项替换了“可能滞后”提示。恢复双语提示，原断言单项通过；再以修订提交重建做以上复验。
- **复核后修订。** `3f61855f` 通过 Node 4,771 次与浏览器 28/28，但随包回退指引未明确要求保全增量和单独授权。补齐[中英文步骤](../MIGRATION.md)，未执行回退。逐件比对只有 `MIGRATION.md` 改变，另 646 项字节和模式一致；以上正式数字来自新摘要的完整独立复验。

<a id="v0330"></a>
## 0.33.0｜交付原件直接授权与旧身份退役（2026-12-29）

- **受测范围。** `5a1c143e91320cdcf1e3f61c38a4fd9ae4cee8e2` → `1da5f39fbee8e600239426835bc95ee5632b7fde`，本记录另提交，不入包。按[正式入口](skill-loading-plan.md#tests)在 Linux、Node 24.22.3、pnpm 11.8.0、原版 npm DSH 0.4.0-rc.1、独立磁盘及全新配置档验证。[设计边界](adr/0006-document-authority.md) · [迁移与回退](../MIGRATION.md#source-identity)。未操作用户服务、安装、迁移或切换项目。
- **归档。** `lmgatex-dsh-workflows-0.33.0.tgz`，1572698 字节，SHA-256 `dd001da92377a72a0e39ee532b33258dca38c97fdf4a3715fc2f0f86d38ee5d8`。两个独立干净检出按锁离线冷构建、严格核包、校验后逐字节一致，均 647 个普通文件、无链接。隔离宿主检查归档与源码报告一致，不调用外部模型。
- **Node。** 四项强制开关，`--release` 绑定只读归档，252 个文件、443 个作业（低干扰 10 项峰 1，105.9 秒；常规 433 项峰 20，338.7 秒）。基础 2,946（源码 2,873、归档 73），另 1,920 次不同包输入复验。4,866/4,866，失败、跳过、取消、待办均 0。按模式、文件与分片逐项核对计划/结果，包侧与基础用例标题和数目相同。
- **判据。** Standard、PTC、Remote 旧登记入口退出；[实际授权](../tests/document-authority.test.mjs)按当前绑定、父链和来源限定，核批次同号、换源、撤权、陈旧、创建中变化、重放与不泄漏旧身份。普通责任、Team 关联、无票收件、旧通知保全不重投、冷开无需新建业务分组。历史夹具只作前态，不替代旧包实际升级。
- **升级。** 18 项：12 次直接升级、5 次停用升级、0.23.0 冷热切换。含 0.20.0 历史角色、0.31.0 旧 T、0.32.0 直升和停用。核旧记录及交付、裁决原件，旧无来源的授权不直接生效、按源重授须重新核实。`DSH_UPGRADE_MATRIX=all` 的 33 项只核选择，不声称全跑。
- **实页。** 上述同一受测提交和归档的原版隔离 Web（脚本模型、Playwright Test 1.66.1、沙箱 Chromium 161、关闭录制、零自动重试）28/28 各一次，峰 3，330.0 秒。核零登记绑定、动态增改、同名换源后旧窗口首次提交拒绝且独立读回新源不变，刷新重填成功并核冷开，以及撤权、跨窗、过期 unknown、双语亮暗窄屏。不是用户现场或真实模型。 首轮因主机 I/O 压力仅 27 项入场，余 1 项未运行；未放宽阈值，重新按原入口整轮验证。
- **偏差和恢复。** 旧测试仍依赖退役写入；改用真实原文、隔离旧前态和原生通知，确认旧入口不可写、同名历史不可越权。冷开历史身份通知曾与原生通知一起投递，修后只投原生。交付夹具在主会话重挂前查受限投影失败，保留冷收件核查，重挂后原断言通过。随包创作参考旧写入指引修正后双语回归通过。`1a6234f` 首轮严格检查 4,834/4,842：三套源码与包侧仍假定即时捕获、先登记后授权、无责任也查目录，修正后两侧各 17/17。首次复跑压力门槛中止（4/443 作业，不计全过），保留原门槛，重新入场后`01270fd6` 整轮 4,842/4,842；同归档实页 28/28。该比较后被以下修订取代。
- **复核修订。** 初次全差复核发现，“新操作号、同一柄和槽修订”的旧责任草稿能误写替换来源；另有失权被当作空集、历史子集计数及 Team 开关指引不全。以实际换源复现，改为从 `list/get` 读行后传 `expectedSource`，缺失或不符不写。联验空槽、结束、首报和重读后正例；权限不可核时部分覆盖。历史过滤与 Team 提示核双语组件，旧表单换源由实页覆盖。按最终摘要重新验包并执行上述全部检查，未在用户配置档安装。

<a id="v0340"></a>
## 0.34.0｜管理归用户、推荐采用和收件独立保留（2026-12-29）

- **固定比较。** `5327bbe32d0ed6f11896b6a6c30ee0e16e89ef5a` → `667d58785f6d934598a5e1103b7f41454e279fb6`。规格和规范由两名独立非作者按同一完整比较分别复核通过；中英文体验另核。以下仅补记验收，不入发行包。见[迁移说明](../MIGRATION.md#management-cutover)及[重建入口](skill-loading-plan.md#tests)。
- **重建。** Linux、Node 24.22.3、pnpm 11.8.0，原版 npm DSH 0.4.0-rc.1。两个独立干净检出按锁离线安装依赖、冷构建，生成物与 Git 一致；严格验包通过，两个 `lmgatex-dsh-workflows-0.34.0.tgz` 逐字节相同。1,455,502 字节，643 个文件，SHA-256 `0771d1615f42f0fec53e1a18ac7d0bb8bf0e9a237ff3151f6f5cfd43b0ce8b9f`。隔离宿主对照源码及归档的 stable / beta 注册报告一致，不调用外部模型。
- **全量。** 四项强制开关，`--release` 绑定上述只读归档。253 个测试文件，447 个作业与结果逐项一致；低干扰 10 项峰 1（97.6 秒），常规 437 项峰 20（349.4 秒）。源码 2,547，归档 74，另有 1,640 次解包侧复验，合计 4,261/4,261；失败、跳过、取消、待办均 0。Standard 和 PTC 均撤下旧管理工具，旧配置不恢复写权或后台监督；被动 T/S、真实原生异常、收件和 Skill 保持独立。
- **真实升级。** 默认 20 项：13 次直升、6 次停用升级与 0.23.0 冷热切换；不声称扩展矩阵全跑。0.32.0 旧包中断清理后重启，原生浏览器操作身份变化，重放被拒，独立读盘确认日志、已清副本及未清原件不变；同身份续办由取消回归另验。0.33.0 带原件绑定、收件、历史、责任证据及旧配置委托升级，冷开原权不扩大。
- **实页。** 同一提交和归档，隔离 Web 配置档、脚本模型、Playwright Test 1.66.1、沙箱 Chromium，禁录制、无自动重试。28/28 各一次，峰 3，333.0 秒。覆盖用户首次绑定、换源拒绝旧窗口解绑、跨月集合交接、推荐预授权与逐题准备和采用（原题仍待写者处理）、旧策略保存及收件撤权与冷开。未以用户现场作测试。
- **首差与复验。** 准备期未锁定包写权限、I/O 超出入场阈值的尝试不计通过。早期用例误把无权读来源当未绑定、换操作者可续删，按真实权限分开验证。首轮全量发现旧模型读取及授权写夹具残留、清单数字滞后；该轮未完成，改走用户绑定和真实收件策略保存并验证首次关联取消顺序。复审补齐收件错误指路、轻量模式有授权但不能采用时的提示、第二批次回执。上列全部结果为修订后从头重跑。

<a id="skill-access-gap"></a>
## 0.34.0｜PTC 工具切换与持久用途误失效（2026-12-30，修复前）

DSH Web `0.4.0-rc.1`，Node `24.22.3`，Workflows 安装包 `0.34.0`，仓库 `300bfc7`。报告来源：LMGateX GW1.2 r368 的 `dsh-workflows-skill-access-2026-12-30.md`。现场报告称多个会话先后出现工具目录变化和一组旧用途失效；现场没有当步注册与策略变更记录。以下证明一条充分触发路径，不认定现场发生了热更新、真人撤权或某版本首次引入缺陷。

### 隔离复现与对照

从 [AgentLoop 夹具](https://github.com/LMGateX/dsh-workflows/blob/300bfc7a85ef4408a225bb1ff80e4ecf7a5d22e9/tests/workflow-role.test.mjs#L1433-L1589)在内存组装临时探针，使用真实宿主、安装包、PTC 与临时 JSON 存储，脚本模型。不是已提交的回归用例，也不是新版通过记录。

1. `managed: true, realPtc: true`，同一会话选用 `review`、`plan`，另选 `review` 个人提醒。确认两项活动、角色已选，关闭后从同一临时存储恢复。
2. 对照组在 `agents.resume` 时可以解析工作区；实验组仅在恢复期间让夹具的 `resolveBySession` 返回 `undefined`，恢复返回后、第一次 `follow` 前恢复原查询。工作区、策略、方法内容均不改。
3. 对比首次 SDK 装配与 `agent/pre-step` 核验后的注册对象，再查活动、关闭列表和角色。实验组捕获时为普通 `skill`，缺 `workflows_skill_use` 和 `workflows_role`；核验后为增强 `skill`，两项管理工具都出现。首步目录已标持久模式，观察窗口内 `tools/change` 为 0。

| 变体 | 观察到的调用或条件 | 恢复后活动数 / 角色 |
| --- | --- | --- |
| 归属正常 | 普通读取成功 | 2 / 保留 |
| 归属稍晚就绪 | `skill` 派发 `UNKNOWN_TOOL` | 0 / 失效 |
| 同样延迟，首步不调工具 | 自动核对仍执行 | 0 / 失效 |
| 捕获后立即换同名加载器，下一步声明齐全 | `UNKNOWN_TOOL` | 2 / 保留 |
| 卸挂加载器跨过一个缺声明步骤再恢复 | 捕获后卸挂可触发 `UNKNOWN_TOOL` | 0 / 失效 |
| 仅另一 Agent 变动工具 | 无本会话限制 | 2 / 保留 |
| 本会话明确限制 `skill`，同时另一 Agent 变动工具 | 解除限制后再查 | 0 / 失效（符合预期） |

误失效组的两条旧用途均记 `access-revoked`。同名替换和无调用两组说明，`UNKNOWN_TOOL` 既不是批量失效的必要条件，也不是充分条件。单独调整 `toolsEpoch` 判断顺序覆盖不了无事件的情况。另运行现有 [PTC 限制测试](https://github.com/LMGateX/dsh-workflows/blob/300bfc7a85ef4408a225bb1ff80e4ecf7a5d22e9/tests/workflow-role.test.mjs#L2257-L2296)，1 项通过，不能替代上述新场景。

### 证据链

- 宿主 `@deepseek-ai/dsh-tool-registry-ptc` 的 `src/index.ts:200–212` 固定步骤绑定并比对当前对象。插件[选择普通或增强定义](../src/loader.ts#L247-L252)，[步骤中刷新可见性](../src/host.ts#L3299-L3306)，[生成目录](../src/loader.ts#L302-L314)。注册对象变化可导致同名调用失败，未证明用户改变设置。
- [工具资格判定](https://github.com/LMGateX/dsh-workflows/blob/300bfc7a85ef4408a225bb1ff80e4ecf7a5d22e9/src/workflows/role.ts#L83-L105)将本步明确缺名判为 `false`。[自动核对](../src/workflows/skill-use.ts#L394-L429)据此给每项活动用途写入失效，[个人提醒](https://github.com/LMGateX/dsh-workflows/blob/300bfc7a85ef4408a225bb1ff80e4ecf7a5d22e9/src/workflows/role.ts#L180-L203)另写失效。与[策略关闭原因](../src/controls/policy.ts#L260-L273)分开；[单项模型不可调用](../src/workflows/skill-use.ts#L162-L176)也会使用同一 `access-revoked` 标签。
- 修复要求见 [ADR-0007](adr/0007-skill-access-continuity.md)。历史已关闭项需在工具恢复后按需新选，并核实下一请求内容；不反推旧业务结论。

### 角色独立性对照

同一安装包与隔离夹具，独立探针通过：先选 `review` 并确认下一请求有 `REVIEW_R1`，再普通读取 `plan` 并持久选用。请求中同时看到 `review` 提醒和 `plan` 正文，当前角色仍是 `review`。清除提醒后，提醒消失，`plan` 仍在活动列表且普通读取成功。未更改工作区或宿主策略。

<a id="v0350"></a>
## 0.35.0｜DSH 0.4.1-alpha.1、Skill 接续和通常调用角色（2026-12-30）

- **基线和范围。** 上一发行版 `300bfc7a85ef4408a225bb1ff80e4ecf7a5d22e9` → 候选 `239dcdb9c81c32f858197a376988216c4967aa12`。按 [ADR-0007](adr/0007-skill-access-continuity.md) 和[宿主迁移核对](host-capabilities.md)复核，源码标签 `dsh-v0.4.1-alpha.1`（`c66d0951286d8351e85186dc50d660ae2703ba4c`），隔离原版 npm CLI `0.4.1-alpha.1`。此验收记录不进入安装包。
- **修复前后。** 同一目标宿主上旧资格实现可复现晚挂接（含无调用）和跨步卸载导致两项用途 r2 → r3 全部失效。新[真实 PTC 回归](https://github.com/LMGateX/dsh-workflows/blob/3a6b946064c377c12c4140051191518916a5b258/tests/workflow-role.test.mjs#L2260)确认临时缺席后原 ID、修订、正文、提醒和联合检查恢复；明确限制只关闭受影响的引用。若宿主在派发前替换了定义，本步仍可报 `UNKNOWN_TOOL`，不追认或自动重放。
- **角色。** [声明解析与快照](../tests/workflow-loader.test.mjs#L48)核对合法入口名、非法值和旧快照。原生与接管的普通读取、斜杠、PTC 同程序变更、持久正文和冷恢复核实：仅声明了通常调用角色且缺失或不匹配时提示，提醒和用途互不代选。
- **复核及修订。** 首轮 `96f62a7` 的两项创作场景把完整普通目录标为不完整，源码和解包共四次失败。规范和规格复核另发现：已关闭工作流分发时仍须保留其他来源的普通读；不完整目录后的斜杠调用须以当前选择判断。先补失败用例，再修正并重跑；两轴对同一最终比较复核无阻断。未查明受影响数量时诊断记 `null`，不猜零。
- **制品。** Linux、Node 24.22.3、pnpm 11.8.0，[重建与测试入口](skill-loading-plan.md#tests)。两次隔离冻结依赖构建，严格核对生成物和归档，`lmgatex-dsh-workflows-0.35.0.tgz` 逐字节一致，1,459,833 字节，643 文件，SHA-256 `da0950414a843e12257483e4786e0db6c56d018d0c42212048d008ca3ef72d05`。独立临时配置档中源码与归档的 stable、beta 各 27 个 Skill，注册报告逐字节相同；未使用在用配置档。
- **正式验收。** 最终包第一次调度因 I/O 压力未入场（0 用例，不计通过），恢复后按原门槛另开报告。四项强制开关，`--release` 253 个文件、449 个作业逐项对账。源码 2563、实包 76、解包 1655，共 4294/4294，失败、跳过、取消和待办均 0。低干扰 10 项、峰值 1、95.6 秒；常规 439 项、峰值 16、409.2 秒。
- **升级与实页。** 默认 22 项升级验证（14 次直升、7 次停用升级、一次 0.23.0 冷热切换），含 0.34.0 在原宿主建态后更换宿主、双冷读；以 `DSH_UPGRADE_MATRIX=all` 计划减去默认用例标题，仅补跑未覆盖的 15 项（峰值 4、541.4 秒），逐条核验成功回执。两组去重合计 37/37（23 直升、13 停用、1 冷热切换），补测不计入正式测试数。Playwright 1.66.1、沙箱 Chromium、脚本模型，28/28 项、峰值 3、358.6 秒，无自动重试。未调用真实外部模型，未安装或重启用户的 DSH。

<a id="v0360"></a>
## 0.36.0｜单册参考、发行来源和运行层级（2027-01-01）

- 范围：`3a6b946064c377c12c4140051191518916a5b258` → `f8e8dd938f3242369d6d16d9c71ddfed45a452ca`。独立规格、规范复核同一 87 件比较。首次检查发现控制册显示、旧会话实际来源、异根深度和创作例外冲突；按原例修复。中途源码与包各一次上次有效快照标识断言失败，恢复可见标识，增测固定旧版、刷新与冷恢复。中止换包的报告不计通过。
- 同一发行提交，两份独立干净检出按锁构建、核生成 JS/声明和清单；Linux，Node 24.22.3，pnpm 11.8.0，原版 DSH 0.4.1-alpha.1。安装归档 `lmgatex-dsh-workflows-0.36.0.tgz` 共 645 文件、1,471,412 字节，两份逐字节一致，SHA-256 `41dfb97c93be1d2bf2cd4451a8582a69eb380da6c74cc195fa226b0bee893187`。独立 Profile 核源码与安装包，stable、beta 各 27 个 Skill。
- [正式入口](skill-loading-plan.md#tests) `DSH_UPGRADE_MATRIX=all node scripts/test.mjs --release <新报告>`：467 作业全部有回执，源码 2603、解包 1675、实包 93，共 4371/4371，失败、跳过、取消、待办均 0。含 39 个不同升级场景（24 直升、14 停用升级、1 冷热切换），包括 0.35.0 同宿主前态。低干扰 10 项 93.2 秒，普通 457 项 588.2 秒。
- `node scripts/skill-loader-browser.mjs`：Playwright Test 1.66.1、Chromium 161.0.8219.4 沙箱，28/28，峰值 3，280.3 秒。新控制册字段、异常与来源状态另由解析器、实际 SDK 和组件测试核对；不把既有实页旅程算成所有新增项的逐项实页证明。
- 补充互操作：读取独立工程工作流 v1.0.0、v1.0.1 的原清单和英文投影；在隔离 Git 仓库对同一 v1.0.1 原件注册和冷恢复，两次清单匹配。在内存消费参考写者产生的四组 YAML，最近调度为 received，无任务统计。仅核工具，不代表项目已切换、工作流来源已签名或真实会话有写权。
- 本记录仅为测试证据，不打入归档。回退前参阅[迁移说明](../MIGRATION.md#release-036)。

<a id="v0361"></a>
## 0.36.1｜DSH 0.4.1-alpha.2（2027-01-02）

- [宿主差异](host-capabilities.md)：以 `dsh-v0.4.1-alpha.2`（`361c7c02f1`）和独立 npm CLI 为准。旧版直接等待 `ctx.plugin` 后读取 Fiber 的代码编译失败；真实 PTC 的共享 `SdkScheduledTask` 声明使旧解析器丢弃目录并拒绝持续加载。修复后复测原生回退、目录、权限变化、持续读与冷恢复。
- Linux、Node 24.22.3、pnpm 11.8.0。冻结依赖、构建、预打包、严格归档和独立重包测试通过。候选 `9c7fbb0a34d19e7507b6f7ba4adda0e8c2edbfde`：210 项构建产物、645 个归档文件，1,471,903 字节，SHA-256 `2f9ee184ccc930aec3e3a5f1d82e9e06f9cda5c3069b36ee844864148e4b7fb7`。隔离 headless 配置档比对源码和归档，stable、beta 各 27 个 Skill。未操作用户配置档。
- 分组运行 `node scripts/test.mjs --files`（`DSH_TEST_REQUIRE_ALL=1`）：核心 151、补充 294、其余 2,183、时限与交付 29，共 2,657 项通过，零失败、零跳过。另对最终包指定解包及客户端入口回归 145 项。升级用例单独筛选 0.35.0、0.36.0 各启用与停用两条，4/4；先在原版 alpha.1 建态，再以 alpha.2 安装候选、核实状态。
- 首次归档缺少后来变更的迁移说明，被严格验包拒绝；重包后上述最终摘要通过校验。与 Web 回归、升级用包逐项比对，仅迁移和协作指南不同，全部程序和文件模式一致。未跑完整历史升级矩阵或 Playwright，不将分组回归称为完整 `--release`。
