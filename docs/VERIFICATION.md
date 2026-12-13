# 公开安全的源码与开发交付验证摘要

本页记录合成数据、隔离 SDK/存储和公开接口上的机械验证，不公开原始用户/会话或本机环境记录。源码修复不等于部署、发布或绝对无缺陷保证。

## 0.24.0-alpha.16：原生 Team 首版（2026-12-12，UTC+08:00）

- [协作指南](<../CONTROLS.md#team-project-rules>)提供可复制的项目规则，不会自动修改项目指令。冻结源码 [`7db08e5`](https://github.com/LMGateX/dsh-mattpocock-skills/commit/7db08e5b7cb3eab3235c4daf862479ca5421b653)，精确宿主 DSH `0.3.0-alpha.1`、Node `24.22.3`、pnpm `11.8.0`。Host/Client 严格类型、78 项生成物与锁定 vendor 核验通过。源码与绑定同一归档的完整测试各 **1,837/1,837**，无失败或跳过；绑定归档的用例使用其中的 Host/Client 及 Plugin Manager 制品，源码专用断言仍读冻结源码。
- 原生 Team 任务板隔离走查：A 等裁决时 C 可继续；A 交回候选并转给 Lead 时 B 仍不可领取；Lead 标完成后 B 才解锁，T 不自动释放。回传与验收动作由测试模拟，不是已登录页面或真实模型遵循率证据。
- [GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.16)通过非强制原子推送主线与 annotated tag 发布，稳定 latest 保持 `v0.23.0`。归档 **702,705 B / 183 个常规文件**，SHA-256 `98239838db60f89e8d44b3dbee467b08d16d07c569848ac9eb5fc2d1405ad6ab`。五个下载资产与上传原件逐字节一致，GitHub 大小和摘要相符；上传前及下载后的归档均通过严格验包。隔离 Headless 的 stable、beta 各 **27** 项 Skills，源码与归档逐渠道 registry 字节一致。
- 下载回验的同一归档经官方 Plugin Manager 安装到现有本机 Web Profile，返回 `application: applied`，Host 行为 `active`；183 个安装文件与归档逐字节一致，已安装字节定向回归 **9/9**。包管理器提示 peer 检查但未阻止安装或激活；现有 Profile 配置补丁字节未变。未重启、未主动切换 Team 或协作开关、未迁移生产数据、未验登录态浏览器。验证记录在发布后追加，不移动标签或替换归档。

## 0.24.0-alpha.15：DSH 0.3.0-alpha.1 兼容发版（2026-12-12，UTC+08:00）

- [上游精确标签](https://github.com/deepseek-ai/deepseek-harness/tree/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90)与发布 SDK 分别核验。Node `24.22.3`、pnpm `11.8.0`；[兼容范围](HOST_COMPATIBILITY.md)仅限 DSH `0.3.0-alpha.1`。适配版本声明、锁与原生验收夹具；从前版重建的 Host、Client、声明、vendor 与 catalog 字节不变。
- 冻结源码 [`c2368a6`](https://github.com/LMGateX/dsh-mattpocock-skills/commit/c2368a68e25b7420606b65a2532ef820f787ec19)。冻结源码及绑定同一归档的完整套件各 **1,833/1,833**，均无失败、取消或跳过；归档模式显式绑定 Host 模块、闭合 Client 与 PluginManager，源码专用断言仍测源码。精确静默准入 **11/11**。通过 Host/Client 类型检查、全量生成字节、锁定 Skills 和严格包校验。
- [GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.15)：非强制原子推送 `main` 和新 annotated tag；稳定 latest 保持 `v0.23.0`。归档 **695,053 B / 183 个常规文件**；SHA-256 `fb8a367ffc35016ac8c043fa7069bc43393295dae8ae46d5d2b0b8ff9d16a39c`。五个下载资产与原件逐字节一致，GitHub API 的大小、摘要均相符。发行前和下载后的归档分别通过严格校验与独立 Headless 运行；stable/beta 各 **27** 个 Skills，逐渠道源码与归档的 registry 报告字节一致。
- 只在独立工作树和临时配置中验收。**未安装或激活到现有本机 DSH/Profile、未重启服务、未迁移生产数据。** 隔离 DOM 并非登录态 GUI 验收。此记录在发行后追加，不移动标签或重打包。

## 0.24.0-alpha.14：轻量任务状态与逐票收口（2026-12-11，UTC+08:00）

- [冻结契约](TICKET_CLOSEOUT.md)和[验收门禁](IMPLEMENTATION_PLAN.md#ticket-closeout-gates)经独立 Standards、Spec 与界面复核。真实挂载工具、Store、Session 和隔离 DOM 验证：第一次写标记才产生 V6，具名阻塞不可缺字段，标记作者与引用来源作者分离；结算同一步在运行总数不变时仍能识别换票，核对多票已受理与原执行/新授权冲突，无法观测的原生收件箱待运行保持未知。原生通知保序，不新增 wake、自动派工或释放。
- 冻结源码 `79b9eab18fbc55e01c8f705726e1ccc755c41834`；精确 DSH `0.2.3-alpha.4`、Node `24.22.3`、pnpm `11.8.0`。严格 Host/Client 类型、生成字节和锁定 vendor 通过；全量源码 **1,832/1,832**，冻结归档回归 **277/277**，已装字节定向回归 **44/44**，均无失败或跳过。
- `main` 与新 annotated tag 非强制原子推送。[GitHub 预发行](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.14)未替换 stable latest `v0.23.0`。唯一归档 **694,816 B / 183 个常规文件**，SHA-256 `ff4e87db20c88afc399016d24cf03b7f78253f64b195734f759fb64c8fec9d71`。五个下载资产和原件及 GitHub 的大小、摘要一致；下载归档再过严格验证和 Stable/Beta Headless，逐渠道各 27 个技能、checkout/tarball registry 逐字节一致。
- 通过现有 Web Profile 的 Plugin Manager 安装下载回验归档，`application: applied`、Host 行 `active`，183 个安装文件与归档逐字节一致。原服务未重启；未迁移、回填或编辑生产业务数据、未发起生产模型验证、未验登录态浏览器。说明记录在发布后追加，不移动标签或替换制品。

## 0.24.0-alpha.12：DSH 0.2.3-alpha.4 兼容发版（2026-12-06，UTC+08:00）

- [兼容范围](HOST_COMPATIBILITY.md)与[实施门禁](IMPLEMENTATION_PLAN.md#dsh-alpha4-gates)以[官方上游源码](https://github.com/deepseek-ai/deepseek-harness/tree/da0d9842537f4ce472691d53ad9467eaa5a0b0a8)和发布的精确 DSH `0.2.3-alpha.4` 为准。Node `24.22.3`、pnpm `11.8.0`；未在生产 Web 或 Node 26 验收。Host 使用原生 Session Store 类；验证真实 Session 读、发布与检查点、嵌套 PTC、原生 Skill 策略和 Client 共享 React。静默准入专门门禁 **11/11**。
- 最终冻结源码 `3e5db58b3679a2460dae93c42c0cfb8262860e9e`；严格 Host／Client 类型、生成物与锁定 vendor 全部通过。全量源码 **1,738/1,738**，同一归档模块／真实 PluginManager 矩阵 **991/991**，均无失败、取消或跳过。初次候选暴露了旧 PluginManager、Skill cwd 和 locale fixture API，迁移后重新执行全量门禁；初次候选未发布。vendor 字节未变；锁定源核验在临时 Git 副本中核实并采用官方 Skills `v1.3.2` tag，避免分发仓库同名标签指向不同对象，不修改任何远端来源。
- [预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.12)使用非强制原子推送的 `main` 与新 annotated tag，不替换稳定 latest `v0.23.0`。归档 **663752 B**、**183** 个常规文件；SHA-256 `fb1434ce04bd1a043e6ae37f8c5a988d7f677fa7c12897b39fc5d4148aede46f`。五个资产均下载，下载件与上传原件、GitHub 的大小及 SHA-256 逐项一致；对下载归档再过严格校验和 stable／beta 隔离 Headless，各 27 个技能且每个渠道的 checkout／tarball registry 按字节一致。
- **未安装到现有本机 DSH/Profile**，未重启服务、修改生产业务数据或发起真实模型请求。Web Loader 与 React 为隔离 DOM 证据，不是登录态 GUI 验收；不支持实验性 SSH 工具环境或显式工作树强绑定。

## 0.24.0-alpha.11：模型工具纠错和选择性恢复（2026-12-03，UTC+08:00）

- [固定契约](MODEL_TOOL_DIAGNOSTICS.md)通过 Standards／Spec 独立复审。真实 DSH PTC／原生挂载的合成夹具有意调用两个旧错误 kind，验证给出正确入口、不回显无关输入、随后能执行合法调用。另验严格选择器、提前拒绝坏游标、续页重新验权与源版本、截断范围定位、取消原始原因、有证结局的缺失附加信息与可续页，以及必需来源故障不被伪装成空结果。
- 固定夹具：工作流查询的无关裁决政策读 **2 → 0**，健康诊断的无关推荐政策读 **3 → 0**，窗口明细的实时 S 采样 **1 → 0**；工作树概览在一个受权切片中读取绑定与观测。最大多类别注入 **24,335 → 23,984** 字符，原 **24,000** 上限不变。这些是隔离夹具计数，不推断生产耗时、超时率或宿主故障改善。
- 冻结源码 `385d37799ca759252918ecccb957ac11f83ddffe`；DSH `0.2.3-alpha.3`、Node `24.22.3`、pnpm `11.8.0`。严格 Host／Client、生成字节、锁定上游／vendor、打包门禁通过。原生冷启 SDK 夹具曾在全量并发 4 时、插件挂载前等待超时；独立重测及并发 2 的不改断言全量通过，**1,734/1,734**。冻结归档矩阵 **1,026/1,026**，另验证真实 PTC 用例加载归档的 Host／Runtime／模型工具模块；已装字节定向回归 **110/110**。最终运行无失败、跳过或取消。
- `main` 与新 annotated tag 非强制原子推送。[GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.11)未替换稳定 latest `v0.23.0`。唯一归档 **663349 B**、**183** 个常规文件，SHA-256 `0ef4abf2ca5052f25911ccc6b1c2b44df4719c46bc9c78e9ccb70d13d09cf93b`。五个资产从 GitHub 下载并核对原件字节、大小及发布端 SHA-256；下载归档再过严格验证和 stable／beta 隔离 Headless，各渠道 27 个技能，checkout／tarball registry 按渠道逐字节一致。
- 从同一回验归档原位安装现有 Web Profile：Plugin Manager `application: applied`，目标 Host 行启用且 `active`，安装的 183 个归档文件逐字节一致。原 Web 监听进程未重启；匿名请求只证明原服务仍可达。没有迁移业务数据、改写历史、发起生产模型请求或验证登录态浏览器；未修改 DSH、原生工具或 Web PTC 界面。此记录发布后追加，不移动标签或替换制品。

## 0.24.0-alpha.10：输入区协作摘要热态恢复（2026-12-03，UTC+08:00）

- [恢复契约](<SUMMARY_READS.md#input-summary-warm-recovery>)和[隔离门禁](<IMPLEMENTATION_PLAN.md#input-summary-warm-recovery-gates>)逐项通过隔离子代理的 RED/GREEN 与 Standards／Spec 独立复审。前台晚派、合法条件回包失基线、真末席释放重新挂载、连续换席公平、当前身份的完整读补齐、已获核验新身份后的旧回包隔离、仅输入权限改变时独立 Header／右栏与未提交答复保留、隐藏的到期完整读补齐均有回归。真实 SDK Remote 对照证实无版本补读仍不能先于已排队的 OFF 策略提交；输入节点、草稿和焦点不被这些恢复路径改动。
- 冻结源码 `83d7c15aaeae369789e63144714c6a8dc6f7a23a`；精确 DSH `0.2.3-alpha.3`、Node `24.22.3`、pnpm `11.8.0`。全量源码 **1696/1696**；冻结归档 **969/969**；已装字节 **218/218**，均无失败、跳过或取消。严格 Host／Client 类型、生成字节、锁定上游／vendor、纯净归档校验通过。
- 虚拟时钟下，8 秒才发的条件读在第 15 秒仍按原期限撤旧；15.2 秒的有效 `unchanged` 缺基线时，不再额外退避 5 秒。64 个热会话的夹具中，5 秒准点与晚 1 ms 情形均 **3** 次 RPC、普通列表响应均 **7484 B**；仅一条前台输入改收完整轻量 `current`，总响应 **7632 → 8226 B**。不推断登录态浏览器现场的耗时、闪烁率或流量。
- `main` 与新 annotated tag 非强制原子推送；[GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.10)不替换稳定 latest `v0.23.0`。唯一归档 **654241 B**、**183** 个常规文件、SHA-256 `9e5be6c671451c4f71157e60a3f5fd451d7363af7f4c7adb25435d0fca00c738`。归档与四个边车均从 GitHub 下载并逐字节、大小及发布端 SHA-256 回验，重跑严格归档和 stable/beta 隔离 Headless。每渠道 27 个技能，checkout／tarball registry 按渠道逐字节一致。
- 用下载回验的同一包原位安装现有 Web Profile：`application: applied`、目标 Host 行 `active` 且启用，安装的 183 个文件逐字节一致。原 Web 进程未重启；未迁移业务数据、改写历史、运行真实模型请求或测试登录态浏览器。此记录发布后追加，不移动标签、不替换归档。

## 0.24.0-alpha.9：按行动投递与跨模块可靠性（2026-12-03，UTC+08:00）

- [模型投递审计 D1–D4／E1–E4／P1–P2](MODEL_DELIVERY_AUDIT.md)和[相邻可靠性审计 R1–R5／L1–L5／U1–U4](PLUGIN_RELIABILITY_AUDIT.md)经隔离子代理实施、独立复审、修复反例再集成。真实 SDK Session 合成回归中，20 次实际超时读取追加 **0** 条仪器消息；同一行动事实恢复、同作者同值报告、无关写许可与普通运输 ACK 不补发；已核验的新义务和变化仍追加。实际追加与有效表面、授权、健康及持久写顺序分别验证。
- 源码冻结 `0c6ea3d58c6de9a922a7680d023cf1142537159b`；DSH `0.2.3-alpha.3`、Node `24.22.3`、pnpm `11.8.0`。全量 **1656/1656**、冻结归档用例 **749/749**（555 基础门禁 + 194 非重复补充，源码专用用例仍用源码）、已安装字节回归 **262/262**；均无失败、跳过或取消。严格 Host／Client、生成字节、锁定上游／vendor 和纯净归档校验通过。
- 固定夹具中，P1 相同热步的全局枚举 **4 → 2**（2／102／1002 条目规模一致，共访问 **8／408／4008 → 4／204／2004** 条目，不宣称复杂度变成常量）；P2 同源冷开后的第二步全量构造 **1 → 0**，至 60 秒不变。U5 两个各 300 个摘要持有者的 app，分别首次和之后每 5 秒 **10** 批、物理并发最多 **2**、各 **1** 计时器；每 app 请求／响应 JSON 字节分别 **6330／214660** 与 **29430／35890**。32 个冷 owner 的 current／unchanged 各 **256** 次 stat、**32** 次记录读取。不是生产耗时、具体慢来源或 provider 缓存命中测量。
- 将 `main` 和新 annotated tag 非强制原子推送。[GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.9) 未替换稳定 latest `v0.23.0`。唯一归档 **651371 B**、183 个常规文件，SHA-256 `8cb77aeb78d0137b2db4ef753003d097cbbdff6a4ffdde0321439f757b384c99`。归档与四个边车下载并与上传字节和 GitHub 摘要核对；严格归档、stable/beta 独立 Headless 再跑一遍，每渠道 27 个技能、checkout／tarball registry 按渠道逐字节一致。
- 在原 Web Profile 使用下载回验的同一包原位安装：`application: applied`、目标 Host 行 `active` 且启用；安装的 183 个文件逐字节相同。原 Web 进程未重启；未迁移业务数据、回写历史、发起生产模型请求或验证登录态浏览器。匿名 HTTP 响应只证明原服务仍可达。此记录发布后追加，不移动标签或替换制品。

## 0.24.0-alpha.8：模型消费缓存、超时恢复与交接证明（2026-12-03，UTC+08:00）

- 冻结源码 `4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37`；精确 DSH `0.2.3-alpha.3`、Node `24.22.3`、pnpm `11.8.0`。完整源码 **1582/1582**、唯一正式包定向 **610/610**，没有失败、跳过或取消。独立复查后锁定无变化跨旧刷新期限、纯运行状态、健康与持久提交排队、实际原生撤权（含委派父链、冷来源替换、Cordis 代理）、相同正文恢复确认及真实追加统计；严格 Host／Client、生成字节、vendor、制品和双渠道隔离 Headless 均通过。
- 隔离稳定热步的 controls 状态读取调用 **23 → 7**（Host 3、Runtime 4；内存读，不是磁盘 I/O）；旧 2 秒和 60 秒对照都未让可信不变来源重建，无版本 Git 仍按到期观察。告警保留真实故障，不靠延长 1 秒预算隐藏，也不将历史重放计为新追加。此结果不是生产耗时、超时率或 provider 缓存命中测量。
- `main` 与新 annotated tag 非强制原子推送，[GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.8) 不替换 stable latest `v0.23.0`。归档 **638777 B**，183 个常规文件，SHA-256 `c8848378c52b4474a5cb95fdb79ce7b593fcd10d32bd171e34b5cecb9f666132`。五资产逐一下载比对 bytes、size 与 GitHub 摘要一致，下载归档再次通过严格与双渠道隔离 Headless（每渠道 27 个技能；checkout／tarball registry 按渠道逐字节一致）。
- 下载回验的同一归档在原 Web Profile 经官方安装并 `application: applied`、目标 Host 行 active，安装 183 个归档文件逐字节一致；已装字节回归 **158/158**，没有失败或跳过。原 Web 服务未重启；未迁移业务数据、改写历史、运行真实模型或验证登录态浏览器。此记录发布后追加，不移动标签或替换制品。

## 0.24.0-alpha.7：输入区摘要首屏与策略核验（2026-12-03，UTC+08:00）

- 冻结源码 `91100f8d1ba3113ff168d131cfd39e87f90eba8a`，精确 DSH `0.2.3-alpha.3`／Node `24.22.3`／pnpm `11.8.0`。源码 **1554/1554**、归档 Host／Client／Plugin Manager 定向 **527/527**，无失败或跳过。原生 slot 与挂载 Remote 回归固定首屏、显示权限、一次重核、取消和撤权；严格类型、生成物、vendor、封包和双渠道隔离 Headless 通过。
- `main` 与 annotated tag 非强制原子推送。[GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.7) 未替换 stable latest `v0.23.0`。唯一归档 **630996 B**、183 个常规文件，SHA-256 `1761dd77eb178b5eea008b810ba0fe7de7a30ae28efa54abae4fcb34d61c08f1`。五资产上传／下载字节与 GitHub 摘要一致，下载回验再次通过严格与双渠道隔离 Headless。
- 从下载回验归档原位安装现有 Web Profile：Plugin Manager `application: applied`、目标行 active，安装的 183 个归档文件与下载件逐字节一致，已装字节定向 **76/76**。原 Web 进程未重启。未迁移数据、未验证登录态浏览器或测量生产会话的首次显示耗时。此记录在发布后追加，不改标签或归档。

## 0.24.0-alpha.6：消费只读与补录写前取消（2026-12-03，UTC+08:00）

- 冻结源码 `7b2eb8bc08b4b63a48dae3d1036c6b299485ced7`。在精确 DSH `0.2.3-alpha.3`、Node `24.22.3`、pnpm `11.8.0` 下，源码 **1544/1544**、封包 Host／Client／Plugin Manager 选定回归 **512/512**，无失败、取消或跳过。严格类型、上游、vendor 和生成字节一致性门禁通过；既有 1 秒预算、真实提交顺序及脱敏诊断不变。
- `main` 和 annotated tag 无强制原子推送。[GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.6) 未替换 stable latest `v0.23.0`。唯一归档 **630689 B**、183 个常规文件，SHA-256 `7aa19ff6548ea6fe2077de002724cd1337ff833b9cef879089063947bda29360`；下载归档及四个边车与上传字节及 GitHub 摘要一致。下载件重跑严格和双渠道隔离 Headless；checkout／tarball 两渠道的 registry 各自逐字节相同，每渠道 27 个技能。
- 从回验过的 GitHub 归档原位安装现有 Web Profile：Plugin Manager 返回 `application: applied`，版本／来源／启用状态相符；183 个归档文件与磁盘安装逐字节一致，已装 Host／Client 的隔离回归 **124/124**。原 Web 进程未重启；未迁移数据、未改原生历史或启动真实模型请求，未验证登录态浏览器。本记录在发布后追加，不改标签或制品。

## 0.24.0-alpha.5：扩大审计的协作修复（2026-12-03，UTC+08:00）

- [本批规格](<ALPHA5_AUDIT_FIXES.md>)覆盖原生观察、衍生历史、持久解析、Web 读取、监督、模型输出和自动快照。冻结源码 `a2362ee7011d98781179235dcdf39057721b0a1d`；DSH `0.2.3-alpha.3`、Node `24.22.3`、pnpm `11.8.0`。固定上游、vendor、Host／Client 严格编译、生成字节和精确封包验证通过。源码全量 **1525/1525**、正式包 Host／Client／Plugin Manager 合集 **493/493**（源码专用测试仍使用源码），均无失败、取消或跳过。
- 合成同宿主对比：10.28 MB 窗口库冷读约 **14.47 s → 0.38 s**，1024 项窗口 CAS 约 **1.55 s → 23 ms**；合法的 4,934,093 B 历史正文四次热续读的正文编码 **19,720,960 B → 153,439 B**、全量正文哈希 **4 → 0**。实际持久 CAS 仍原子序列化整份 JSON。这些不是生产延迟，也不能反推旧告警的原因或提供商缓存收益。
- `main` 与 annotated tag 非强制原子推送。[GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.5) 不替换 stable latest `v0.23.0`。唯一归档 **629407 B**、183 个常规文件，SHA-256 `90d590719e99427b7c74da0c3c96a44323248900a4f9b9c3d4337f3748cec390`。下载同一归档和四份边车逐字节／GitHub 摘要一致；上传前与回下包的严格校验及隔离 Headless 均通过，checkout／tarball 的 stable、beta registry 报告各自逐字节一致，每渠道 27 个技能。
- 从下载回验的归档原位安装本机 Web Profile：Plugin Manager 返回 `application: applied`，版本、来源、启用状态一致，磁盘上 183 个归档文件全部逐字节相符；用已安装 Host／Client 在隔离夹具复验 **110/110**。原 Web 进程未重启；未改历史、迁移业务数据或更新共享宿主，也未发起生产模型请求或宣称登录态浏览器已实测。此记录在发布后追加，不改标签或归档。

## 0.24.0-alpha.4：按模型步骤与角色投递协作快照（2026-12-02）

- 冻结提交 `7aa794324668322ab90af1aa051c9f1ea994b2f9`；DSH `0.2.3-alpha.3`、Node `24.22.3`、pnpm `11.8.0`。完整源码／固定上游 **1458/1458**，同一归档的 Client／PluginManager **345/345**，均无失败、取消或跳过；Host／Client strict、生成物字节、vendor 与 prepack 通过。
- 真实 AgentLoop/PTC 回归捕获模型输入和原生事件：内层工具与外层 `run_code` 均不发布快照，后继步骤只接收一份；工作树观察和第三方上下文仍保留。并发、撤权、超时、恢复及旧排队候选用合成会话复验，不调用真实模型。
- [GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.4) 与 annotated tag 已发布；唯一归档 **608467 B**，SHA-256 `925847a395b3fbd4c776cd83096f132fb0ef3a750338efcac37ea676cfbb9fe2`。归档及四个边车下载与上传字节一致。正式包与回下包分别通过严格校验和双渠道隔离 headless；源码／归档 Skill registry 逐字节一致。
- 从下载回验的同一制品原位安装本机 Web Profile；Plugin Manager `application: applied`，安装包版本与生成的 Host 文件字节匹配。本地已装 Host 另跑 **6/6** 关键回归，原 Web 进程未重启。不改历史；未在生产会话发起模型请求或验证登录态浏览器。

## 0.24.0-alpha.3：DSH 0.2.3-alpha.3 兼容预发布（2026-11-28）

- [上游固定标签](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.3)源码 `841f76d3c51966375ebed9b25512ebce4ac02079`；使用实际发布的精确 SDK、Node 24.22.3、pnpm 11.8.0。Host 原生／PTC 根注册与按 Agent 准入、Web React 19 与动态模块的验证边界见[兼容性说明](<HOST_COMPATIBILITY.md>)。
- 冻结源 `19fead043445f9b8d525e04c0b333231adf4abf8`：完整源码 **1446/1446**、静默准入 **11/11**、同包 Client／PluginManager **345/345**，最终均无失败、取消或跳过；Host／Client 严格类型和四个归档类型入口通过。首次 20 秒调度预算使合成归档夹具超时；完整矩阵以 90 秒预算重跑，未放宽断言。
- 唯一归档 **606218 B**、181 个常规文件、76 个 JS／声明产物，SHA-256 `e1982a94367e538fb9732bf0e7d69e0523e5afcbb33969fe7776a41baa4c673b`；85 个 vendor 文件保持原字节。官方隔离 Headless 验证 checkout 与同包的 stable／beta 各 27 项，报告逐字节一致；下载后重跑通过，不调用真实模型、不启动 Web。
- `main` 和新 annotated tag 无强制原子推送；[GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.3) 的五项资产与下载件长度／SHA-256／字节一致，稳定 latest 仍为 `v0.23.0`。本记录在冻结标签之后追加，不改标签或归档。依所有者要求未为本机安装或激活，不改现有 Web Profile／DSH 或其他 bundle；未做生产 GUI 验收。

## 工作区三态隔离候选：历史验证与现行验收边界（2026-11-27）

- 在原隔离工作树上完成三态策略、设置页、可信会话技能门控、模型工具准入与已识别历史回放。使用 DSH 0.2.3-alpha.2、Node 24.22.3、pnpm 11.8.0，Host／Client 严格类型与闭合构建通过；候选提交 `bb5c9a529ed316b8b82948ba16de7212d1ef7cf0` 的定向合集 **430/430**，无失败、取消或跳过，不是完整发版测试。随后在相同宿主执行完整源码套件（每测试 20 秒预算）仍非绿色：审计、原生计数、管理器夹具与摘要等存在失败或超时；没有把这些结果归为已验收，也没有数据迁移。
- 同一冻结候选的 vendor 85 文件（296048 B）、生成物 74、归档 179 个常规文件的精确路径／字节验证通过；只构建本地候选，**没有 push、tag、GitHub 发布、为现有本机安装、改共享 SDK 或重启**。
- 后续隔离提交 `d1e3640` 的定向、构建与归档夹具回归 **66/66**。原生压缩一次性输入的投影和原生观察撤销已接入；当前清单 181 文件（96 固定含 76 JS/DTS，85 vendor）。[原生压缩反例](<../tests/silent-compaction-known-limitation.test.mjs>)只检测未加过滤的宿主基线，不是对当前候选的发布验收。
- 后续隔离提交 `7c8fae8` 已合入旧模型、摘要、宿主端口测试迁移，以及旧运行终态归属和在途工作树回放撤销。实际宿主的合并定向测试 120/120；工作树历史的冷回放无法核验原始策略所处区间，见[工作树观察](<WORKTREE_OBSERVATION.md#2026-11-27-工作区静默在途回放已撤销历史区间仍不可证明>)。同一集成源码重新执行全量用例为 1428/1445（17 失败，无跳过或取消）；包括真实 PluginManager 装载后活会话技能路径和旧装载/计数/观察夹具，不能视为发版通过。
- 最后一个测试迁移集成点 `a0ffe48` 重新通过打包前校验；全量 **1443/1445**，无跳过、取消，仅剩两个真实 PluginManager 装载／重新启用后活 Agent 的技能查找失败。该夹具显式传递实际 Agent scope，与 stock 冷 Web 菜单另一个身份传递缺口不同，未掩盖或跳过。
- 隔离构建 `5823a96` 增加活 Agent 的 Skill 查询就绪等待：只等待本包的策略 Host，取消、缺少依赖和无法核验均不放行。真实临时 PluginManager 热装／重新启用的两项通过，未替换 stock 原生运行；打包前校验通过，完整已安装精确宿主源码回归 **1445/1445**（0 失败、0 跳过、0 取消）；这是该隔离构建的源码结果，不是本次收口后的发版验收。
- 历史的严格交接复现曾在原生 `llm/stream` 下游暂停已组装请求，提交并复核 OFF 后才放行到惰性适配器：9 通过、3 失败、0 跳过、0 取消，Native、PTC 和辅助压缩都把旧插件声明和快照交给了适配器；六项已处于 OFF 的压缩用例通过。保留该结果作为[宿主边界诊断](<DSH_SILENT_REQUEST_COMPATIBILITY.md>)，不重算或改记为通过。
- 现行[三态契约](<WORKSPACE_SILENT_MODE.md>)以新步骤准入和即时插件效果复核为界。[准入门禁](<../scripts/verify-silent-request-readiness.mjs>)须验证五项真实 Host 用例和六项从 OFF 状态进入的压缩用例。适配器前已组装请求的复现及原生冷／暖 Skills 菜单的即时同步不阻塞发布；可信宿主的实际技能加载仍须验收。在实际 DSH 0.2.3-alpha.2 复核准入门禁 **11/11**，0 失败、0 跳过、0 取消。此项不是精确制品、发布、安装或运行态的证明。

## 0.24.0-alpha.1 已预发布并完成下载回验；未安装本机（2026-11-26，UTC+08:00）

- **宿主：** [DSH 0.2.3-alpha.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.2)，源码 `4b399c39a6d1479cd84ca591b4d7c88e24d38a96`，实测 Node 24.22.3 / pnpm 11.8.0。宿主门禁接受精确 alpha.2、拒绝旧版与相邻版本字符串。细节见[兼容性核对](<HOST_COMPATIBILITY.md>)。
- **源码及同包：** 精确宿主完整源码回归 **1391/1391**，无失败、跳过或取消。真 SDK 的原生结束事件在 remount/dispose 竞态中仍有精确归属；Remote owner、凭据撤销、继承工作目录、工作树回放和原生导航均有针对性覆盖。加载同一归档的 Client／PluginManager 回归矩阵 **302/302**，无跳过；其中源码专用夹具依然使用源码。归档与下载副本的四个 types export 均通过严格消费者类型检查（Host 393／Client 707 文件；0 diagnostics，保留 `skipLibCheck`；归档声明解析无缺失）。不是生产 GUI 或真实模型验证。
- **制品：** `249123ff013678b6d198ee667226cf02386ed2b9`（tree `0117ee5b531e5d6ae1da1f14c65ec083f2b388e1`）唯一验收包 **588980 B**，SHA-256 `f87f9d82bcca74de50181233c5fb7f237b8111cafe29f823619ecacf47fc417a`，175 regular / 0 symlink / 70 canonical JS/DTS；85 vendor 文件、296048 B 和原 vendor 根哈希不变。官方 CLI 只用全新临时 Profile，对 checkout 与归档的 `stable` / `beta` 各验证 27 项 Skills，并用下载包重跑，未调用模型。
- **发布：** `main` 与 annotated `v0.24.0-alpha.1` 非强制原子推送；[GitHub 预发布](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.1) id `458886085`，`2026-11-26T02:49:11Z`，非草稿。五个 Release 资产下载后字节、长度与 GitHub API SHA-256 全部一致；旧的 116 条 tag refs 均保留，latest stable 仍为 [v0.23.0](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.23.0)。此节为后续审计，不是制品来源；复验用冻结 tag。未安装到现有本机 DSH/Profile，未激活或重启 Web GUI。

## 0.23.0 已发布并完成下载回验；未安装本机（2026-11-14，UTC+08:00）

本节与[机器摘要](<../dist/verification-0.23.0.json>)是发版后 main 的纯审计追加；复验须检出 frozen tag／source，不把后续文档 HEAD 当作包源，不移动 tag 或重打包。

- **范围与先后：** [精简契约](<CONTEXT_COMPACTION_CONTRACT.md>)先固定两批边界、公开 seams 与计量口径，再由隔离工树／subagents 完成工具说明及 owned consumption；串行集成、生成物重建和 Standards／Spec 独立复核后才发版。两轴各原2项 finding 均 closed、无新增／未关闭项；重叠问题和测试不累加。
- **第一批：** 能力相关的调用指导、record 共用字段去重、完整 detail 恢复只在其工具承载。默认七工具完整 mounted 描述 **26556→20939 UTF-8 B（−21.15%）／26548→20939 UTF-16 chars**；条件 audit／opt-in delegate 不扩围。
- **第二批：** OFF 短协议、已知空类别紧凑表示、正常结束普通执行归总、notices 不复述事实；配置来源和 observation Git 核对经现有受权读恢复。[消费指南](<CONSUMPTION.md>)明确 live-only native 当前行无 durable detail、resource physical facts 不假称完整可恢复。live／异常／未知、旧义务、结果适用／排除、T待释放及未处置树仍优先；records/windows 不可读时派生空必须保留 unknown／restricted／missing 覆盖，尾部和下沉字段仍参与变化检测。
- **相同合法 fixture：** 比较基线 **8ff0d7e8f4bc1fe72ff3a7327e907677c0fba8c9**；公开 parser 校验代表业务 values，长 ID 为250字符。完整 owned 正文 bytes：OFF空 **8869→5149**、OFF旧义务 **9993→7654**、ON满负载 **14100→12430**、8正常结束 **11623→5945**、live/异常 **12278→9390**、长ID/正文 **12480→9987**、assigned child **11162→9040**。分段 bytes/chars 见机器摘要；普通测试不依赖历史 Git 对象，独立动态旧实现测量与 literals 逐项相等，无历史对象环境实跑6/6。
- **补读成本不隐去：** 合成 Runtime 快照的 outcome/header cwd 检查，基线正文 **13473 B／0补读**；候选 **10365+1167=11532 B／额外1次 current read**。不是全部详情恢复证明，也不保证所有任务净降；不把 byte/char 下降换称 provider tokens、缓存、费用或延迟收益。
- **冻结与发布：** source **2c2882eb34868ee6654a62b863843860354df114**，tree **73d2c7d28d63a3d21e148373bfdb3d89fe9dac43**；annotated tag object **133f9b29d22bd74f661d876acc432a08836c6620**，peeled 为同 source。非force atomic main＋新tag已push；[0.23.0 Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.23.0) id **445323268**，**2026-11-14T13:42:15Z** published，非draft/prerelease。**114旧tag refs**保持，0.22.0正文／关键元数据与资产 id/size/digest/timestamps保持，排除动态download counts。
- **唯一 accepted 制品：** 同一 frozen source 以 pnpm11.8.0既有非obfuscating命令生成的新候选通过验收；**588276 B**，SHA256 **b4560ea8206b18780c53804d0632ffc0d75231f2f0b7e85442c1581569239cf7**。归档及4个portable sidecars均只读，dev/ino/mode/size/mtimeNs/ctimeNs/hash保持；**175 regular=90 fixed+85 vendor，0 symlink，70 canonical JS/DTS**。vendor85／296048B／root **70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8**，Skill正文／双channel／provider precedence不变。
- **源码与真实归档回归：** 精确RC3／Node24.17.0／TypeScript5.9.3，最终源码 **1393/1393，0 fail/skip/cancel**。归档参与矩阵也是1393/1393，但源码专用 probes 仍测源码；另把公开 fixture 与其直接 parser/class 导入统一到真实归档，窄测 **38/38**、完整矩阵 **1393/1393**，均零skip。路由审计实际覆盖 **34归档JS模块／8670条映射记录**，包含Host/Runtime/tools/contract/consumption，619条SDK映射在私有RC3内、0异常；不把记录范围冒称所有源探针或全SDK证明。重复矩阵不相加。
- **strict／原生／官方headless：** source Host/Client严格Programs 460/764 files，0 diagnostics；同包和下载包的root/controls/host/client四types exports分别Host376/375d.ts/31归档声明、Client736/735/26，均0 diagnostics/noEmit、无旧SDK fallback。skipLibCheck=true与公开声明补充闭包不证明上游lock-patched runtime等价。source／archive原生Client子集各 **53/53，0 skip**；受控transport/Happy DOM不是当前GUI/Chromium证明。accepted与下载包各由官方CLI在fresh DSH_HOME完成checkout/archive×stable/beta，各27 Skills，registry一致，homes后删、未调用模型。
- **下载收口：** 新Release五资产 **5/5 Buffer.equals** accepted原件，API size/SHA256 digest一致；同下载件 canonical source-bound／公开strict消费者／官方双渠道headless再验通过，下载后未再重复完整suite。
- **反例不改写成成功：** 首个默认pnpm pack移除packageManager，两个严格门禁正确拒绝；失败五原件只读封存、未发布，未修包或放宽验证器。补充回放初版混用源码与归档parser/class身份，1393中1384pass/9fail；统一私有测试导入后38/38及全量通过，没有改产品、归档、断言。旧空结论断言迁移为紧凑空表示，nullable/result/source/provenance/hash/purge约束未删。私有准备中的命令／转义错误不算验收pass。
- **部署与保护：** 未向现有本机DSH/Profile安装、激活、reload、配置save或重启；未改共享SDK、启用管理/采纳策略、迁移或清理生产数据、npm publish。原dirty检出418 tracked＋nonignored文件、HEAD/状态保持；12选定路径指纹及GUI listener/PID/fd/starttime保持。这不是全机／ignored／全SDK不变证明。前次0.22.0配置17871→17715B漂移仍未归因，未覆盖恢复，不用新基线抹平。隔离工树及私有证据保留，未物理清理；当前GUI/provider效果未验。

## 0.22.0 已发布并完成下载回验；未安装本机（2026-11-14，UTC+08:00）

本节与[机器摘要](<../dist/verification-0.22.0.json>)为发版后 main 的纯审计追加；不移动 frozen tag、不重打包。精确复验须检出 `v0.22.0`／下列冻结 source，而不是后续文档 HEAD。历史安装记录不构成本版的本机安装或激活授权。

- **先固定设计与边界：** [认可契约](<MODEL_INTERFACE_CONTRACT.md>)覆盖 R／C／O／G 与验收 seams；单 writer 隔离工树、subagents 开发测试、串行集成。结构 result 是闭合对象，不是 arbitrary JSON；省略继承、提供整体替换、null 清除，旧文本仍合法。来源引用是 agent 作者报告，不变成人类认证、采纳授权或自动清 await／T／S。Client 展示来源和适用／排除条件；既有新文本答复仍整体替换，不擅加结构编辑器。
- **兼容与回滚：** 首次对象 result 写在同一 CAS 按需升 **V5**；旧文本／旧操作不 eager 升 V5，旧有升级规则保留，清除对象后不降版。**写入 V5 后回滚至 0.21.2 或更早不再是 package-only 操作**，须有兼容且验证过的备份或 V5-capable 版本，不能降低标记／剥除留存数据；见[迁移边界](<../MIGRATION.md>)。本批未迁移生产业务。
- **接口合理性与范围：** 保留 generic `request:json`，不谎称 SDK 不支持嵌套 schema；集中九工具 action／类型／null／省略／替换说明与正确例子，runtime strict parser 仍权威。七个默认工具、条件 audit 与 opt-in delegate 的权限／名称不扩围。表示层保留 schemaVersion **2**，增加 representationVersion **2**；小字段保持原 JSON 类型，大字段独立 previews；七类 target、可原样执行 next 和 canonical UTF-8 JSON 分片恢复受当前 ACL 复核。audit 的 memory-only summary／durable episodes 分源，unknown/not-recorded 不冒充零；live resource 恢复标明 current-only，不伪称 durable detail 可重建实时观察。
- **冻结与发布：** source **288ad5e6cc3b72e2e71b460eebe524fd05f88783**，tree **e20cb622fb5fb19df7d2ff6ace154dc05e4f5071**；annotated tag object **db4e416934870a0cc54b7759ff21792a985b104f**，peeled 为同 source。非 force atomic main＋新 tag 已 push；[0.22.0 Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.22.0) id **445237454**，**2026-11-14T11:17:02Z** published，非 draft／prerelease。**112 旧 tag refs**、上一 Release 正文／关键元数据及五资产 id／size／digest／timestamps 保持；动态 download counts 排除。
- **唯一 accepted 包与 Client：** accepted pack **1 次**，**587633 B**，SHA256 **cdd497de872baed58ba64b861b0f13761d334c7140bd55e883642704ea957442**，pnpm **11.8.0**；四 portable sidecars 与归档均只读，未替换／重传。**175 regular =90 fixed＋85 vendor，0 symlink，70 canonical JS/DTS**。逐 source blob 绑定，仅 manifest 允许已文档化的尾 LF 规范化。Client **472326 B／14 本地模块**，仅 React／原生 primitives externals，SHA256 **8b64d768a7db99ae45e534a94834209ba2f83a13095c3aceb05a464b5a1ab24b**；声明 **17435 B／437d7e94cbb4454bf0473405bca5fe6c0f25de2359630b28aa28ecb140a6decf**。
- **完整回归与真实原生：** 实际 **DSH0.2.2-rc.3／Node24.17.0／TypeScript5.9.3**，不冒称 RC1 或未来版本实跑。最终 source 与显式同 accepted archive 各 **1381/1381，0 fail／skip／cancel**；模块／封闭 Client／PluginManager 取同包，源码专用文本／编译 seams 仍测源码。[导航](<../tests/client-navigation-native.test.mjs>)／[恢复](<../tests/client-recovery-native.test.mjs>)／[策略](<../tests/client-recommendation-policy.test.mjs>)原生子集 source／archive 各 **47/47**，[activation/dispose/remount/Loader](<../tests/client-native-activation.test.mjs>)各 **6/6**，均零 skip，重叠数不加总。受控 transport／Happy DOM 不是 Chromium 或当前生产 GUI。
- **strict 与完整公开消费：** source Host／Client Programs **460／764 files**，各 **0 diagnostics**；strict／noUncheckedIndexedAccess／exactOptionalPropertyTypes／noEmit／skipLibCheck=true，缺失 SDK 导入 **0**、无旧／dev SDK 回退。同包与下载包分别实载 root／controls／host／client 四个 types exports：Host **376 sources／375 d.ts／31 同包声明**，Client **736／735／26**，均 **0 diagnostics／0 typed unresolved non-builtin**。依赖闭包和真实 CSS 副作用资产受核验，不以 skipLibCheck 掩盖缺失导入；同版公开 slots/primitives 补充不是 stock CLI 独立 Web UI 能力证明，不声称全库 skipLibCheck=false 或上游 lock-patched runtime 等价。
- **独立双轴：** Standards 与 Spec 审至上述 frozen source；全量复审后，测试专用增量又由两者只读独立核验。Standards 剩余 hard **0**，可选 **1 项 P3**（重复非空文本校验）明确暂缓、不扩重构；Spec hard／optional **0／0**。作者评审不冒充程序回执、绝对无缺陷或模型服从证明。
- **官方 headless 与下载：** accepted 与 Release 下载包各经官方 RC3 CLI 在 fresh 私有 homes 完成 source／archive × stable／beta，各 **27 Skills／27 model-visible**，源 invocation **11 modelInvocable＋16 userOnly**；规范化 registry 逐字节一致，homes 后删，modelInvoked=false／webStarted=false／customClient=false。无凭证入口止于预期 MISSING_CREDENTIAL。下载五资产 **5/5 accepted Buffer.equals**，API size／SHA256 digest 全匹配；四 sidecars、canonical source-bound、完整 public consumer 及 headless 再验均通过；下载后未再重复完整 suite。**85 vendor／296048 B**、root **70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8**、Skill 正文／双 channel／provider precedence 保持。
- **反例与操作失败保留：** 首轮 source **1381 total／1377 pass／4 fail／0 skip**，四处旧机械断言分别迁移为 typed shape、真实只读能力以及可执行当前 record locator；实际 write 拒绝、ACL、义务及完整正文断言未删，**132 targeted pass** 后重新冻结并全量通过。完整 baseline diff 的 EOF 提示已清。私有准备中的转义／引号／read 展示截断问题未冒充 pass。发布 PATCH 一次 EOF 后先 GET 确认同 ID 仍 draft，再仅重试发布元数据，五资产没有重传或替换。
- **保护检查有一项明确保留：** 原 dirty 检出的 **418 tracked＋nonignored 文件**、HEAD 与原状态保持；原 GUI **listener row／PID／fd／socket** 保持，**本次没有 starttime 基线**。**11 选定资源中 10 项**（SDK manifest、Profile manifest／lock、选定已安装插件代码）mode／size／SHA256 保持；**另有1项运行配置指纹存在未归因漂移**，17871→17715 B，观察 mtime 为 **18:28:27 +08:00**。没有保留此前正文，不能确定具体差异及作者；未覆盖／恢复它，**不声称 11/11 或整个 Profile 不变**。这不是 ignored／全 SDK／全机不变证明。
- **本机排除与工树处置：** 本任务未向现有本机 DSH／Profile 执行安装、激活、reload、重启或配置 save；未更新当前 GUI／共享 SDK，未 npm publish、未调用生产模型、未迁移／清理业务或启用管理／策略。选定已安装代码仍与初始旧版字节一致，发布不会自动修复当前旧版会话。**7 个本批工树实际存在并保留审计，未物理删除**；检查时4 clean、3有残留差异，不把全部工树伪称 clean，不清除隔离测试证据。所有相关 jobs 已收集，无后台服务遗留。

## 0.21.2 已发布并完成下载回验；未安装本机（2026-11-14，UTC+08:00）

本记录与[机器摘要](<../dist/verification-0.21.2.json>)为发版后 main 的纯文档追加，不移动 frozen tag、不重打包。精确复验须检出 `v0.21.2`／冻结 source，不能把后续文档 HEAD 当作归档源。**下文 0.21.1 的历史安装不构成本版安装或激活授权。**

- **范围与隔离：** [本批契约](<DSH_022_RC3_ADAPTATION.md>)先固定 D→C/A→V→P→R，I 明确排除；单 writer 工树／subagents 实现、串行合入。C1 严格接受 optional string name，不提升为身份／ACL／标题权威。stock RC3 没有公开 listChildren，direct discovery 使用公开 SessionQuery 投影、有界 singleflight 与 lease 释放，普通 count／freshness 零 catalog I/O。C2 通过 exact live Agent 的 rootOf 证明冷 creator 后的 root 成员，depth／下界／unknown 与业务 ACL 仍分开；activation typed flat＋nested 载体只调用一次原生创建，保持真实 cwd／取消／权限复核。
- **归属反例：** same-ID Agent／root／service 替换、无 count poll、absent Agent、迟到旧 run、deferred end 与 root-only suspect 的 turn-source 污染均有真实 RED→GREEN。真实旧 refusal／冷 suffix、较新 run／retired row、通知与 lease 仍保留。global replacement reads==0 曾超出 counter seam，已纠正为实际旧 stop／owner／通知／execution 断言；初败、scope 反例和宽断言误判更正均保留，不把旧运行改写成 pass。
- **冻结与发布：** source **b4548fc4766105fcb6296cc030943696b9aa9ba9**，tree **1aa20e1d48f42c5fae14d935e9598272c6677df0**；annotated tag object **a250ddd59a96adcb85505719627dbe023139d2f6**，peeled 为同 source。非 force atomic main＋新 tag 已 push；[0.21.2 Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.21.2) id **445132243**，**2026-11-14T08:07:02Z** published，非 draft／prerelease。**110 旧 tag refs**、旧 Release 正文／关键元数据及五资产 id／size／digest／timestamps 保持；动态 download counts 不作为不变项。
- **唯一 accepted 包：** **576967 B**，SHA256 **ec9d2ff9ae6d725c4814ae48a885cd15da26f7bf1c93451abfd3f0f2c0451ee9**，pnpm **11.8.0**，accepted pack 仅一次；五资产立即只读，未替换／重传。**171 regular =86 fixed＋85 vendor，0 symlink，66 canonical JS/DTS**。Client 保持 **467116 B／13 本地模块**、仅 React／原生 primitives externals，SHA256 **1749c9b001e4b2d9ba288b902c393d6df440da194b446a09e24cf279a78426a6**；声明仍 **17435 B／437d7e94cbb4454bf0473405bca5fe6c0f25de2359630b28aa28ecb140a6decf**。固定开发声明发射不是旧 Host runtime 验收。
- **完整回归仅 RC3：** 实际 **DSH0.2.2-rc.3／Node24.17.0**；最低声明仍 DSH>=0.2.2-rc.1／Node>=24.9.0，不把 legacy fixture 当 RC1 实跑，不冒称未来版本。源码与显式同一 accepted archive 各 **1348/1348，0 fail／skip／cancel**，显式装配同版公开 UI 前提。模块／封闭 Client／PluginManager 取同包；源码专用文本／编译 seams 仍测源码。下载后未重跑完整套件，以 5/5 字节相等及独立 strict／官方 headless 回验同制品。
- **真实原生子集：** source／同包各 **47/47** 来自[导航](<../tests/client-navigation-native.test.mjs>)、[恢复](<../tests/client-recovery-native.test.mjs>)、[策略](<../tests/client-recommendation-policy.test.mjs>)三文件；显式 slots activation／dispose／remount／Loader 各 **6/6**，均 0 skip，重叠集不加总。早期四文件77项另含普通 mounted stability，不冒称纯 native；不沿用历史56。stock CLI 缺 standalone UI 前提预检单列 **6 total／0 pass／6 skip**，不回填产品 pass。完整套件另含真实 RC3 cold creator 退出、leaf root 成员、wake／双 remount、零普通 Query I/O、lease 归零和 activation cwd／单 child／prepare cancellation；受控 transport／Happy DOM 不是 Chromium 或当前生产 GUI。
- **strict 与公开消费：** 最终源码 Host／Client strict/noEmit 各 **0 diagnostics**，完整公开声明闭包下 Programs 为 **458／763 files**；strict／noUncheckedIndexedAccess／exactOptionalPropertyTypes／skipLibCheck=true，拒绝缺失 DeepSeek 导入及旧／dev DSH SDK 回退。同包与下载包分别真实覆盖 root／controls／host／client 四个 types exports：Host **375 sources／374 d.ts／30 同包声明**，Client **735／734／25**，均 **0 diagnostics／0 typed unresolved non-builtin**；171 文件逐 source blob、33 份归档声明逐 SHA 绑定。仅内存去除抑制后 Host 恰 **1×TS2322**、Client 恰 **1×TS2345**，未改正例或 emit；两轮结束各 **2749 captured inputs stat／hash** 不变。
- **声明前提不是 stock 能力：** consumer 最初确实因 missing store／第三方依赖中止，skipLibCheck=true 不能证明传递类型已解析。随后只在新只读临时目录独立核 **11 公开包／1186 regular＋3 directories** 的 registry SHA512 SRI／SHA1／全部 tar bytes／manifest／public exports。DeepSeek 包精确 RC3，第三方按公开父 range＋RC3 lock exact 版本；types aliases、Lexical import.types、Shiki 真实 mjs/d.mts 子路径明确记录。CSS 副作用只核真实公开资产／exports／SHA，不造 d.ts 或豁免 typed CSS。公开 npm Lexical 未搬 lock patch，不证明 patched-runtime 等价；也不声称 skipLibCheck=false 全库语义检查。
- **独立双轴：** fixed base **abc3f13b6c87f16576bd35fd0cc54ead4a2fc84a**…最终 source，Standards／Spec 本批剩余 hard／optional 均 **0**。Standards source **35/35**、generated **20/20**，含全字节 canonical 对照；Spec 最终 **51/51**，先前98项／5 probes 为重叠补验，不加总。作者审查结论不冒充程序执行回执、绝对无缺陷或模型服从证明。
- **headless／vendor／下载：** accepted 与 Release 下载包各经官方 RC3 CLI 在 fresh 私有 homes 完成 source／tarball × stable／beta，各 **27 Skills／27 model-visible**、规范化 registry 逐字节一致；homes 验证后删除，modelInvoked=false／webStarted=false／customClient=false。**85 vendor／296048 B** 与 root **70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8**、Skill 正文／锁定输入／双 channel／provider precedence 保持。Release 五资产 **5/5 accepted Buffer.equals**，API size／SHA256 digest 全匹配，四 sidecars、canonical source-bound、独立 public consumer 及 headless 再验通过。
- **失败与保护：** 原依赖／companion header 准备失败、source overlay 的 asset-wildcard 过滤纠正均保留。DT 旧 tar header 只增加已核 companion 精确格式支持，产品 package/／路径／checksum／links／字节约束未改。新 draft 的 tag endpoint 404 后仅按同一 draft id 核五资产并发布，未重建或重传。原 dirty 检出 **418 tracked＋nonignored 文件**、**11 选定 SDK／Profile 资源**、**1 原 listener PID／starttime** 前后 comparison pass；不是 ignored／全 SDK／全机证明，也不声称 warning-free。registry metadata／SRI 与 source binding 不是签名 source→npm provenance。
- **本机排除与保留：** **未为本机 DSH／Profile 安装、激活、reload 或重启，未更新当前 GUI／共享 SDK、未 npm publish、未调用生产模型、未迁移／清理业务或启用管理／策略。** 五个 integration／activation／membership／Standards／Spec 工树已实际复核 clean，保留审计，未物理清理；相关 jobs 全收集，不据 raw await 或状态字段推断业务完成。

## 0.21.1 已发布、下载回验并安装本机磁盘（2026-11-13，UTC+08:00；激活未核）

本记录与[机器摘要](<../dist/verification-0.21.1.json>)为发版后 main 的纯文档追加，不移动 tag、不重打包。精确制品复验须使用 `v0.21.1`／冻结 source，不能把后续文档 HEAD 充当归档源。

- **授权与范围：** [恢复契约](<RECOMMENDATION_ADOPTION_RECOVERY.md>)先于实现固定，C/G/N 在独立单writer工树及subagents完成真实RED→GREEN，串行合入。C修补pending-user候选优先、1850 UTF-16预算内精确支持或当前合法locator、全量signature和可读短正文；G明确同一事项显式adopt，不把路径选择混成后续权限／外部输入／完成证明；所有者另明确选择纳入N：S主名称读取原生subagent label，缺失回退短ID，会话title仅供技术详情核对，不新增Root标题字段或填报要求。
- **冻结与发布：** source **0cc34713a2f08be5782a5504904f20f12ef19c7c**，tree **750c85d6383f4705b1c4da8d79939e4b42b0bf3b**；annotated tag object **63603f1b997e1987ab8962a4836cdf37294dd920**，peeled为同source。非force atomic main＋新tag已push；[0.21.1 Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.21.1)于 **2026-11-13T03:13:13Z** published，非draft／prerelease。**67旧tag／108旧tag refs**均保持。
- **唯一归档：** **571243 B**，SHA256 **2629aadb9500c49dcb85690fcb02515fca11a22ce87a5a8c83ba25c966ff702b**，pnpm **11.8.0**，仅pack一次；**171 regular =86 fixed＋85 vendor，0 symlink，66 JS/DTS**。封闭Client **467116 B／13本地模块**，仅React／原生primitives externals，SHA256 **1749c9b001e4b2d9ba288b902c393d6df440da194b446a09e24cf279a78426a6**；声明 **17435 B／437d7e94cbb4454bf0473405bca5fe6c0f25de2359630b28aa28ecb140a6decf**。canonical生成树、原归档及下载归档的source-bound strict均通过。
- **仅RC1类型与完整回归：** 实测 **DSH0.2.2-rc.1／Node24.17.0**，声明最低仍DSH>=0.2.2-rc.1／Node>=24.9.0，不测试旧Host或冒称未来版本实测。实际RC1 Host／Client strict/noEmit各0 diagnostics，保留skipLibCheck=true、无旧SDK声明回退；同包公开Host／Client严格consumer也各0 diagnostics。完整源码与显式同一归档各 **1313/1313 pass，0 fail／skip／cancel**；两轮明确装配独立核过出处／完整性的**同版public-slots补包**，不表示当前安装SDK本来含standalone slots。归档模块和Client显式取自同包；源码专用文本／编译seams仍测源码，不把全部用例说成直接从tgz执行。
- **原生与默认前提分层：** source／同包actual native shell各 **56/56，0 skip**；显式同版slots activation／dispose／remount／Loader补验各 **6/6，0 skip**。实际默认SDK缺standalone slots的前提检查单列 **6 total／0 pass／6 skip**，不回填成pass。N通过真实Controller／SlotCore挂载，S按钮直接与原生tab.title对照；保留部分投影更新语义、label清除／恢复、真父链／撤权／stale click和零新增follow／retain。原生离线受控transport与Happy DOM不是Chromium或当前生产GUI验收。
- **独立双轴：** 最终Standards与Spec未闭合必改均0，N增量与完整diff均补审。Standards仅留1条可选P3：决定行representation-fit回退形状可能重复，延期维护、不扩大本批重构；Spec无可选项。两轴各独立重跑N的36/36，另有72/72及40/40围栏回归；转义／Unicode身份public probe64场景、128次source/generated读取一致，最大最终类别1847 UTF-16<=1850，32次诚实省略。作者审查结论不冒充程序执行回执或模型服从证明。
- **官方headless与vendor：** 发布前accepted、发布后下载归档分别在新隔离环境完成实际RC1 source／tarball × stable／beta，规范化registry报告逐字节一致，各27 Skills，modelInvoked=false／webStarted=false／customClient=false。锁定来源／Git modes验证12/12；真实上游release标签和非bare锁定checkout作为明确输入，不更改锁或vendor。85 vendor／296048 B及root **70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8**保持。
- **下载与包级往返：** 发布五资产 **5/5与accepted逐字节相等**，API size／SHA256 digest均匹配，原四sidecars再strict绑定；五文件只读。下载包在全新私有Profile由官方RC1 CLI依次 **0.21.1→0.21.0→0.21.1**，三步exit0、每步 **171/171 literal equality、0 manifest LF exception**，元数据返回首个new状态；真实Profile保持旧状态直至正式安装。只证明包级往返，不是生产业务数据降版许可／保证。
- **本机官方安装：** 已持久私密备份实际旧171文件／modes、Profile配置／manifest／lock、旧新可信归档及身份记录。仅同一Release下载包经官方CLI完成Web Profile磁盘 **0.21.0→0.21.1**；一-shot围栏及安装后核验exit0，**171/171与归档逐字节相等、0 manifest LF exception**。171个正常rw mode差异明确保留为允许差异，同时拒绝特殊位／exec扩张；不伪称mode也相同。仅目标dependency／lock节点语义变化，其他manifest／完整非目标lock图、bundle选择、patch／其他配置bytes和modes保持。
- **保护、warnings与开发失败：** 安装前后原dirty检出HEAD／status／tracked及nonignored bytes/modes、选定SDK入口／manifest指纹、原监听PID／starttime／fd／socket均保持，不声称覆盖ignored、全SDK或全机。请求ignore-scripts／strict peers，官方CLI仍出现peer WARN后成功，不声称warning-free。初轮全量发现短正文丢失与旧排序期待，前者保留原意义断言修正，后者按已认可pending优先更新；上游输入／slots装配／headless证据必须在source外等准备失败均调查后显式更正。N的partial-update与owner baseline假设纠正保留初败日志，没有改SDK或删权限／生命周期断言。所有失败／成功原始日志私下保留；accepted归档未重pack或替换。
- **运行态边界：** 磁盘包版本及Client hash已复核为0.21.1发布字节；**当前执行Host版本与认证浏览器加载仍not-checked**。当前GUI未认证HTTP探测为401；原监听器保持不等于新版模块激活，页面刷新也不等于Host重载证明。未调用active installBundle／disable-enable、未改选择／touch patch／强制HMR、未重启或启动替代服务。正常重载后应另核当前Host／页面，不把本次磁盘完成误写成当前GUI已修复。
- **边界与保留：** 未执行生产裁决自动采用／清理，未启用管理／策略、未迁移业务、未新增模型试验／生产Session探针，未改共享SDK／vendor正文或npm publish；未宣称模型一定服从或生产CPU改善。5个本批新增source／C／G／N／verification工树及审计refs刻意保留，未物理清理，也不据await原始计数推断业务完成。此前历史验证数字及失败保持。

## 0.21.0 已发布、下载回验并安装本机（2026-11-10，UTC+08:00；激活另核）

本记录与[机器摘要](<../dist/verification-0.21.0.json>)为发版后 main 的纯文档追加，不移动 tag、不重打包。精确制品复验须检出 `v0.21.0`／冻结 source，不能把后续文档 HEAD 作为该制品源。

- **范围与授权：** [本批契约](<PERFORMANCE_ACTIVE_READS.md>)的 F owner/membership 相关 freshness、I 已验证 live descriptor 正事实寿命、C 插件只读链协作取消，以及所有者另明确认可、先文档的 N 可选 namespace bootstrap 所有权最小修复。保留当前权限／健康、absence／替换／后代闭包、bounded rebuild、FIFO／history／durability frontier 与完整 Remote；未扩入下一批候选。
- **仅 RC1：** 实测 **DSH 0.2.2-rc.1／Node 24.17.0**；最低声明仍 **DSH >=0.2.2-rc.1／Node >=24.9.0**，未启动 alpha.4，不把未来版本声明当实测。实际 RC1 Host／Client strict/noEmit 均 **0 diagnostics**，保留既有 skipLibCheck=true，无旧 SDK 声明回退；canonical 发射沿用固定开发声明输入，不能据此伪称旧 Host runtime 门禁。
- **冻结与发布：** source **e9ff7a02fb80445011735b7e5cf30d363c340767**，tree **56d4aa03f198fea51a564f2521e9b9db95cce6ad**；annotated tag object **161b88eb8b3b518d923755c351f15092fbb70b45**，peeled 为该 source。非 force atomic main＋新 tag 已 push；[0.21.0 Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.21.0) 于 **2026-11-09T21:35:35Z** published，非 draft／prerelease，五资产齐备，**106 旧 tag refs** 保持。
- **唯一 accepted 制品：** **568640 B**，SHA256 **161b015a71028a903be927d80bb810a948bde7dd5d11cc7545457789565c2dc7**，pnpm **11.8.0**；**171 regular = 86 fixed＋85 vendor，0 symlink，66 JS/DTS**。Client **466733 B／13 模块**，仅 React／原生 primitives externals，SHA256 **72a3e3903f7d4ac3ddd2191e6096601972beb9244de5cc8ef7ec226059031b4f**；公开声明 **17435 B／437d7e94cbb4454bf0473405bca5fe6c0f25de2359630b28aa28ecb140a6decf**。N 后 Client 不再等同0.20字节。原／下载包 source-bound strict 与 canonical 生成树比对通过。
- **源码与同包完整回归：** 各 **1294 total／1288 pass／0 fail／6 skip／0 cancel**；六项默认 skip 是实际 SDK 缺 standalone slots，不回填 pass。归档模式用相同 accepted 包与封闭 Client、模块解析指向解出的 lib；源码专用文本／编译测试仍依其公开 seam，不能把全部测试说成直接从 tgz 执行。
- **原生生命周期补验：** 显式标注的同版本 public-slots 装配，源码及同包各 **6/6，0 skip**，自然完成 ACTIVE、实际 DISPOSED、双 namespace／全部 seats／tabs 清理、三次重挂、FAILED 可见及 Loader remove/re-add；不是已安装 SDK 的 standalone 能力或生产 GUI。使用有限2s上界，不放宽旧阈值、不用 process.exit／删除断言规避 teardown。同包实际 native shell 离线消费 **48/48，0 skip**。
- **正式 headless 与 vendor：** 实际 RC1 source／同包 × stable／beta 规范化 registry 报告逐字节一致，modelInvoked=false／webStarted=false／customClient=false；不调用模型或启动替代 Web。27 Skills／85 vendor／296048 B、vendor root **70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8** 保持。
- **独立双轴：** 初审及后续真实反例均先修正、独立重放，最终 **Standards／Spec 未闭合必改均0**。membership 外部成员新后代、纯准备拒绝污染 history health 等反例关闭；已接受 history/CAS 真失败仍可见，不吞 producer 写错。Standards 两项 P3（registry 读取形状、清理断言重复）非阻塞延期；作者复审报告不冒充程序执行回执。
- **包级回退：** 发布前 accepted 与发布后下载包分别在独立 fresh 私有 Profile，经同一官方 RC1 CLI **0.21→0.20→0.21** 三步 exit0，每步 **171/171 literal byte equality、0 manifest LF exception**；不启动业务 runtime，不把包级回退当生产数据降版保证。
- **下载及本机：** 五资产 **5/5 与 accepted Buffer.equals**，GitHub API size／SHA256 digest 均一致；下载四 sidecars 再做 strict 绑定。仅该下载制品由官方 CLI 完成本机 Web Profile 磁盘 **0.20.0→0.21.0**，安装后 **171/171 literal byte equality**。原包171文件的实际mode及私有配置／lock／旧新归档已持久备份；安装文件正常rw mode可不同于tar，明确检查无特殊位／exec扩张，不伪称mode也相同。非目标manifest／lock完整对象、其他Profile配置保持。
- **保护、warnings与失败记录：** 原dirty检出HEAD／status／diff与初始指纹一致，安装前后 tracked＋nonignored bytes/modes、选定SDK入口／manifest指纹保持，不声称覆盖ignored或全SDK／全机。请求 --ignore-scripts／--strict-peer-dependencies，官方CLI仍有peer WARN后成功，不声称warning-free。首次默认pack遗漏仓库既有 --skip-manifest-obfuscation，被strict拒绝，未发布／安装；随后按既有命令形成accepted，未改断言。安装准备的mode假设及脚本交付竞态也被保护器拒绝，调查后用冻结helper／全新state重做，未自动restore、未修改真实mode来迎合检查。原失败／成功日志私下保留。
- **边界与保留：** 已确认磁盘安装，**未验证当前 Host／GUI 已装载新版**；未自动重启、未新跑 Chromium／生产 Session 探针、未证实此前CPU99%根因或生产CPU降幅。未改共享SDK／vendor正文、未启用管理／预授权、未迁移／清理业务、未npm publish；既有 Phase5 历史失败不被抹除。所有本批独立工树／审计refs与私有原始证据刻意保留，未作物理清理或业务完成推断。

## 0.20.0 已发布、下载回验并安装本机（2026-11-10；仅 RC1 验收，激活另核）

本记录与[机器摘要](<../dist/verification-0.20.0.json>)为发版后 main 的纯文档追加；不移动 tag、不重打包。精确制品复验须检出 `v0.20.0`／冻结 source，不能把后续文档 HEAD 作为该制品源。

- **兼容范围：** 仅运行 **DSH 0.2.2-rc.1**；最低声明 **DSH >=0.2.2-rc.1 / Node >=24.9.0**。更高版本只被声明接受，不是已实测承诺。
- **功能：** 推荐支持预授权预设 1/2/4/8/12/24 小时（表单默认 12 小时）与 `expiresAt:null` 持续模式；持续模式只能由同一 switch 显式关闭，不自动到期/续期。active 时在裁决/T/S 行只显示短标记“推荐支持 启用”，非 active 不显示；可导航子代理标题使用 S 紫，未知/不可导航保持灰。未新增 V5 或 checkpoint 布局。
- **冻结与发布：** source **70b683f0ebbb98470252f71c519953afbf169e90**，tree **8ffb754e43a7bf19e44d569ed68bf20310540c3e**；annotated tag object **ac583b1eaf3899711e80e08ba3abbc8e4ac09265**，peeled 为该 source。非 force atomic main＋新 tag 已 push；[0.20.0 Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.20.0) 为 published、非 draft／prerelease，五资产齐备。
- **唯一 accepted 制品：** **564815 B**，SHA256 **98fd599f6bb67b90f4deedcdc69b9779160f4ab00c041ce496e999d7da06b469**，pnpm **11.8.0**；**171 regular = 86 fixed＋85 vendor，0 symlink，66 JS/DTS**。封闭 Client **466481 B／13 模块**，仅 React／原生 primitives externals，SHA256 **771804c35cf22ee67ffb5adf67d1155b43f9359ea429f321a48febfbfde5b896**；公开声明 **17435 B／437d7e94cbb4454bf0473405bca5fe6c0f25de2359630b28aa28ecb140a6decf**。
- **源码与包回归：** 完整套件 **1216 total／1210 pass／0 fail／6 skip／0 cancel**；6 项均为既有 native UI-slots fixture 缺包，不回填为 pass。聚焦 recommendation/client/package 门禁 **145/145 pass**，含持久 enable→disable、同 opId 重放、有限到期、状态标记与紫色标题。仅 RC1 实际 Host 环境；未拉入旧 0.19 包。
- **独立审查：** 初审 **REJECT** 发现持续模式 disable 的 operation 校验阻塞（导致同一 switch 无法关闭）；已修正并补测试。Delta 复审 **APPROVE**，先前 1–5 findings 全部关闭，无新阻塞项；未发现为过测试而削弱的断言。
- **下载与安装实证：** 发布后五资产 **5/5 与 accepted 原文件逐字节一致**；下载包再做 source-bound strict、171 文件验证。仅此下载制品经官方 CLI 将本机 Web Profile 磁盘 **0.19.0 → 0.20.0**，**171/171 文件**与归档逐字节相同；隔离 Profile 同制品安装亦为 171/171。已私密备份配置／lock、完整旧 171 文件与旧归档；只允许 target dependency／lock 节点变更；Profile cordis 与 package 其余字段保持，未对共享 SDK 执行写入（未单独复算其 manifest）；原 dirty checkout HEAD／diff 与原 listener 指纹保持。指纹只覆盖明确列出的对象，不是全盘证明。
- **warnings／回退：** 隔离及真实安装均请求 `--ignore-scripts --strict-peer-dependencies`，pnpm 仍有 peer WARN 后成功，不能声称 warning-free。无 V4/持续策略写入的包级回退不证明写 V4 后可直接降版；持续 null 在旧 0.19.0 会被判 `invalid-state`，详见[迁移边界](<../MIGRATION.md>)。
- **激活边界：** 已确认磁盘安装，**未执行或证明当前 Host／GUI 已装载新版本**。本轮未自动重启／替换服务、未绕认证调隐藏 RPC、未启用管理或推荐预授权、未迁移／清理生产业务、未 npm publish；未单独运行 Chromium，浏览器加载与视觉激活另核。隔离工树和原始证据保留供审计，未宣称物理清理。

## 0.19.0 已发布、下载回验并安装本机（2026-11-10；仅 RC1 验收，激活另核）

本记录与[机器摘要](<../dist/verification-0.19.0.json>)为发版后 main 的纯文档追加；不移动 tag、不重打包。精确制品复验须检出 `v0.19.0`／冻结 source，不能把后续文档 HEAD 作为该制品源。下方双宿主数字均为历史，不再是当前门禁。

- **兼容范围已更正：** 本批只运行 **DSH 0.2.2-rc.1**，最低声明 **DSH >=0.2.2-rc.1 / Node >=24.9.0**。当前 rc.1 的真实兼容函数核对低版本号拒绝与最低／更高版本号接受；负例只是版本字符串，不启动旧 SDK。声明允许更高版本不等于已实测未来版本。
- **功能与来源：** [本批契约](<COLLABORATION_RECOMMENDATION_SUPPORT.md>)的明确 0 隐藏／unknown 不当 0、默认关闭的 owner-instance 有限期推荐支持 B、same-decision 显式采用与真实 agent 来源、可撤销原生导航与只读宿主标题；承接恢复稳定性与冷校验线性修正。真实 rc.1 的 nullable subagent 投影过窄结构类型经严格 Client RED→GREEN 校正，运行时原本已用可空链安全回退，不伪称新 runtime RED。未改 vendor 正文、双渠道或 provider precedence。
- **冻结与发布：** source **9fd1ff5e473425e4653905feb589bcc4db9a9bc0**，tree **087132636ed556a7c208a9fa99ca8d21793c6d0b**；annotated tag object **4b02c03bb2c7ab3ce063ea254cef1e21d0e421c3**，peeled 为该 source。非 force atomic main＋新 tag 已 push；[0.19.0 Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.19.0) 为 published、非 draft／prerelease，五资产齐备。
- **唯一 accepted 制品：** **562107 B**，SHA256 **8d8c6850cfda59244e527b79ad5d390cf17f59362f633a677bcbe84ba318d2c2**，pnpm **11.8.0**；**171 regular = 86 fixed＋85 vendor，0 symlink，66 JS/DTS**。封闭 Client **464470 B／13 模块**，仅 React／原生 primitives externals，SHA256 **d8fcefa4c1cb170d00f12ac64b51929cd572132071f3e0c3fc956d061a114a30**；公开声明 **17435 B／437d7e94cbb4454bf0473405bca5fe6c0f25de2359630b28aa28ecb140a6decf**。源码、公开 exports 消费和完整生成树／vendor 对应通过。旧低版本声明 917…候选已作废，从未用于本次发布／安装。
- **源码与同包完整回归：** 各 **1211 total／1205 pass／0 fail／6 legacy skip／0 cancel**；六项历史 native fiber／Loader 装配因 CLI 未提供 UI 程序集而原样 skip，不回填为 pass。独立实际 RC1 原生 **source 46/46、same-bundle 46/46、均 0 skip**，Chromium 两轮各 **4×69＝276**、运行／场景／宿主字节一致、无 console／page／external-network errors。source Host／Client **2/2** strict；归档 source＋真实 packed-public Root／Host／Client 消费 **4/4**。单项 Node SlotCore 使用校验原字节的公开 RC1 companion，非 CLI 预装可用性；四个其他浏览器补充包仍只作声明。
- **Skill 与正式 headless：** 实际 Registry／native skill **216 calls**，四行各 54、每行 27 defs／source 11＋16／effective 27，拒绝无关 caller。actual RC1 的 source＋同归档 × stable／beta 正式契约通过，规范化报告逐字节一致；modelInvoked=false／webStarted=false。335 个当前 SDK／补充包的 manifest、2690 个原始声明及 SlotCore 9 文件前后原字节审计一致，无旧 SDK 回退、共享 SDK 补丁、模型或真实业务 campaign。
- **独立审查：** fixed baseline **54b915f5c1024380b63782ea107a1f4b0cdab791**…冻结 source；Standards **0 未闭合必改**，1 项既有 exact-key predicate duplication P3 建议明确暂缓；Spec **0 confirmed／missing／partial／unasked scope**。完整 79 文件及每次精确增量已复核，不用历史 donor SDK 分数替代当前 RC1 证明。
- **下载与安装实证：** 原五资产全部只读；发布后下载 **5/5 与 accepted 原文件逐字节一致**，下载包再做 source-bound strict、171 文件验证。仅此下载制品经官方 CLI 将本机 Web Profile 磁盘 **0.18.0 → 0.19.0**，**171/171 文件**与归档逐字节相同。已私密备份配置／lock、完整旧 167 文件与旧新归档；只允许 target dependency／lock 节点变更，无关 manifest、非目标 lock 图、Cordis／其他配置、共享 SDK manifest、原 dirty checkout HEAD／diff 与原 listener 指纹均保持。指纹只覆盖明确列出的对象，不是全盘证明。
- **同 SDK 回退与 warnings：** 独立 fresh 私有 Profile 在同一 RC1 SDK 运行旧 0.18.0 167 → 新 0.19.0 171 → 旧 0.18.0 167，三步官方 CLI exit0、逐文件匹配且非目标配置保持。隔离及真实本机安装均请求 `--ignore-scripts --strict-peer-dependencies`，pnpm 仍有 peer WARN 后成功，不能声称 warning-free。无业务迁移的包级回退不证明写 V4 后可直接降版；详见[迁移边界](<../MIGRATION.md>)。
- **激活边界：** 已确认磁盘安装，**未执行或证明当前 Host／GUI 已装载新版本**。同名 CLI 更新不能代替受支持的插件／宿主重载，普通页面刷新也不等于 Host 重载。本轮未自动重启／替换服务、未绕认证调隐藏 RPC、未启用管理或推荐预授权、未迁移／清理生产业务、未 npm publish。隔离工树和原始证据刻意保留供审计，未宣称物理清理；全部委派 QA jobs 已收集。

## 历史：协作摘要恢复稳定性仅本地完成记录（2026-11-09，后续已纳入 0.19.0）

最新授权与结果分别见 [修复契约](<CLIENT_RECOVERY_STABILITY.md>)、[本地验收摘要](<CLIENT_RECOVERY_VALIDATION.md>)。代码／唯一接受归档冻结 `80804ff3bfa45d0ccfa20083e6df5b321ba48591`；双宿主 source／精确归档输入四矩阵各 1127 总／1121 pass／6 已解释并补跑 native skip／0 fail，Standards／Spec 无未闭合必改。**本批未 push／发版、未为当前 DSH 安装或重启**，不继承旧批次授权，不改变下文历史发布记录，也不意味着先前版本从未安装。原始日志与本机快照仍仅本地保留。

## 0.18.0 已发布、下载回验；未安装本机（2026-11-09）

本记录与[机器摘要](<../dist/verification-0.18.0.json>)为发布后的 main 纯文档追加，不移动 frozen tag、不重打包；精确制品复验应在隔离 checkout 检出 `v0.18.0`。下文 0.17.0 的历史安装不构成本版安装授权。

- **完成范围：** [已认可协作 UI 契约](<COLLABORATION_UI_REFRESH.md>)的稳定中性信息壳、裁决→T→S 统一切换、二级记录核对、真实 T 标识、原生 S 标题/父树/折叠/侧栏地址、选项及安全两行回复模板、四种本地 CC0 铃声。只用现有原生标题 API，不要求派发时写标题、不扩领域 schema/工具/权限，不改上游 Skill 正文、channel/provider 语义。
- **frozen source：** `54ac66fa9ff3a5bd14ea071d163e0045e70f120c`；annotated tag object `f2e974c8886f07de46cd130b2305d3d8dde6dd17`。非 force atomic main＋新 tag 已 push。[GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.18.0) id **438883206**，published_at **2026-11-09T08:28:46Z**，draft=false / prerelease=false，五资产齐备。
- **同 SHA 双宿主完整门禁：** DSH **0.2.1-alpha.4 / 0.2.2-rc.1**，source 与显式同一 accepted archive 共四轮，各 **1084 tests / 1078 pass / 0 fail / 6 skip**。六项 plain CLI 缺 canonical native-slot 装配的 skip 在精确每宿主 native fixture 分别 **6/6、0 skip** 关闭，不伪装成单轮 0 skip；上游源码门禁已提供真实 pinned checkout。PluginManager 消费同包私有字节快照，source 专用 seams 仍测源码，不把所有测试说成直接导入归档。
- **类型与双轴审查：** 精确 alpha.4 / rc.1 root＋Client 四项 strict 均零诊断；alpha.4 缺省 CLI 的 UI 声明通过独立下载同版本公开 slots/primitives、核对 sha512 后装配，非 alpha.3 回退，不修改 SDK。独立 Standards 与 Spec 初审及两次修复增量复核已闭环，当前无确定未修违规。多行动态问题/选项破坏两行模板的必改经过实际两 seat RED→GREEN：仅插入表示归一化分隔，不改阅读原文。
- **图形浏览器：** 原生 React/primitives/theme 隔离 fixture，明暗×1440/390，**136/136**，无 page/console/external-network errors。插件真实点击接原始 rc.1 public InputActions/Lexical，覆盖两行模板、chip occurrenceId、draftRev CAS、真实 submitting 锁及不自动发送；S 真 parent 地址、idle 结构父、键盘折叠、透明主题控件和可见原生 focus 通过。主代理目检最终暗色窄屏标题 focus 截图，无默认白底或水平溢出。
- **双宿主 source/同 archive × stable/beta headless：** 每 channel **27 definitions / 27 model-visible**。按既有受限规则归一化路径前言后 source/archive registry 报告逐字节相等；fresh test homes 已删除，modelInvoked=false / webStarted=false。
- **accepted 仅 pack 一次：535109 B**；SHA-256 **ba18dc4693a099211d6ed7d8dd8f8d1a760dce09390df9e1d706158d1611f53f**；pnpm **11.8.0**。**167 regular / 0 directory / 0 symlink = 82 fixed＋85 vendor**，62 JS/DTS；闭包 client 412877 B、仅 React/primitives externals。原始与下载归档 source-bound strict 均通过；发布五项 **5/5 字节相等**，API size/digest 一致；归档与四 sidecars 保持只读。
- **保留与失败边界：** 100 旧 tag refs、v0.17.0 正文/关键元数据与五资产 id/size/digest/timestamps 均未变。初次集成完整测试的错误宿主夹具装配与新增声音 status 的旧断言失败保留于私有证据，已按真实 full host 修正/补跑；不声称所有运行从未失败。草稿创建后的 CLI 查询 filter 引号错误只重读同一 draft id，未重建/重传资产。
- **未安装/激活本机：** 现有 Profile manifest/lock/patch、现有安装包 manifest 与共享 SDK manifest 五项 hash、原 dirty checkout 状态、原 GUI listener 指纹均与开始一致。未改 Profile/SDK、未启管理、未生产迁移、未更新当前 GUI、未重启、未 npm publish；测试安装仅在已清理的隔离临时 homes。指纹覆盖不是全盘证明。隔离工树及私有原始证据刻意保留供复核，不宣称物理清理。
- **不冒称：** 当前 3080 生产 GUI 已部署、完整原 composer DOM 非空选区/键盘 undo、真实 S pane 加载、OS 听见音频、完整实时名册、真实模型评估或普遍闪烁现场根因。S 导航测试的公开 host ports 使用合成数据；原生 InputActions 集成与这些限制分开报告。

## 0.17.0 已发布、下载回验并安装（2026-11-09；当前宿主待重载）

本完成记录与[机器摘要](<../dist/verification-0.17.0.json>)为发布后main纯文档追加，不改变已冻结source／tag／归档。精确制品复验应检出source或tag，不在这些后续文档commit上冒充原制品源。

- 唯一clean source／annotated `v0.17.0` peeled为 **8d914db4ce9023c1bec9cd723185f157f571f431**，tag object **837284adc4979bdf6d163e6f4a649be9148003e9**；运行时／测试与独立审查固定的 **ba137c8** 相同，冻结前增量仅四份源码阶段说明。
- 源码与显式同一accepted归档 × **DSH 0.2.1-alpha.4／0.2.2-rc.1** 最终完整门禁各 **1042 tests／1036 pass／0 fail／6 skip**。六项canonical native UI-slots装配skip另在精确RC1 native Client fixture **6/6** 关闭；上游checkout已提供。归档模式PluginManager消费同一tgz，源码专用seams仍测source，不把全部测试说成直接从归档运行。实际alpha.4与rc.1公开root／Client声明均零诊断、无非目标DSH回退；生成物／vendor／Client闭合门禁通过。
- **失败保留：** alpha.4首次默认并行archive suite为1035 pass／1 fail／6 skip，唯一失败是既有原生cwd夹具的 `inactive context`。该夹具不导入插件；原样独立 **4/4**、随后完整 `--test-concurrency=1` 同包套件 **1036/0/6**。未改测试／断言／SDK、未跳过用例、未repack；具体teardown触发未确证，不宣称根因已修复或所有运行都零失败。
- 双宿主 × source／同归档 × **stable／beta** 正式隔离headless全部通过：各 **27 definitions／27 model-visible**，原始调用划分仍11／16。先验证每份来源sha、原文、元数据、源行与JSON路径，仅归一化前言两路径行后，source/archive报告逐字节一致；原文不替换。fresh homes已清理，modelInvoked=false／webStarted=false。原生loader和child-like typed/rendered覆盖不等于真实模型／live child／完整PTC验收。
- **accepted只pack一次：473809 B**，SHA-256 **22f3f832118e266cb6aa94501aaf238e69e356591ccb10b270969d087332f706**，pnpm **11.8.0**；161 regular／0 directory／0 symlink，76 fixed／85 vendor／62 JS+DTS。归档＋四sidecars只读、dev/ino/mode/size/mtime/ctime不变；original及downloaded source-bound strict均通过，下载五项 **5/5逐字节一致**。
- 非force **atomic main＋新annotated tag**已push；[GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.17.0) id **438392386**，published_at **2026-11-08T17:12:55Z**，draft=false／prerelease=false。五资产API size/digest全部匹配；**98旧tag refs**与v0.16.1正文／五资产id/size/digest未改。草稿按tag查询404后从有界列表找回同一id，未重建Release／重传资产。
- 支持的Profile CLI已将同一下载归档安装到本机Web Profile：**磁盘0.16.1→0.17.0，161/161文件逐字节一致**。安装前备份manifest／lock／patch及完整旧包；无关manifest字段、Profile patch和选定共享SDK manifest不变，原Web listener PID/FD不变。指纹与字段比较有明确覆盖，不充当全磁盘证明。
- **尚未激活到当前运行宿主。** 安装后的标准 `skill(code-review)` 仍返回旧正文形式，没有本版无条件adapter前言；不由磁盘版本推断live版本，旧进程具体历史版本也不另作断言。待宿主正常重载后复核；本轮未自动重启／替换GUI，未绕过认证调用管理Remote。
- 独立 **Standards：0硬性／0可选smell／0未关闭；Spec：0发现／0未关闭**；轻量prompt合同评估不抹除历史Phase5失败。无npm发布、生产业务数据迁移／清理或管理启用。原主树dirty文档保留，隔离树与私有失败／成功日志有意保留；subagents及后台任务已收尾。

## 0.17.0 Skill 正文提示化（冻结源中的发布前门禁记录，2026-11-09）

契约先于实现固定；从现行0.16.1后的基线隔离开发，不合入原工作区未提交文档。运行时／测试固定于 **ba137c8125b012782e928bfcd7eb98fda4aae2f1**；后续本节仅补源码阶段记录。用户授权本批push／新发版／同制品本机安装，不自动重启现有服务。

- 全部27份选中正文默认可获取；来源11 model-enabled／16 user-only和vendor/provenance不变，有效调用策略在适配层派生。前言给出定位／资源及非强制执行／不扩权限说明，原文仅一份连续suffix。四种invocation、LF/CRLF、多字节frontmatter、正文BOM／空正文／控制字符路径均有provider回归；路径／inode／hash／abort／关闭／scope／rank既有围栏保留。
- 独立provider、native-loader、headless proof子树保留真实RED→GREEN。双宿主 **DSH 0.2.1-alpha.4／0.2.2-rc.1** 完整source suite各 **1042 tests／1036 pass／0 fail／6 skip**；显式上游checkout已提供。六skip为canonical宿主无可装配native UI-slots，另以精确RC1 renderer/slots的native Client fixture **6/6 pass／0 skip**；公共primitives为受控stand-in，不冒称GUI视觉验收。
- 原生loader双宿主各 **7/7**：真实Registry／ToolsService或ToolRuntime／native skill.execute与render，stable/beta × parent/child-like各27定义，完整typed JSON回读；false/false、关闭重开、同名override、child shadow和工具限制仍有效。child-like scope与typed序列化不是live child／完整PTC执行器或模型行为证明。
- headless报告器双宿主定向各 **19/19**：两安装路径真实Registry逐条校验27份来源sha／body suffix／元数据／源行／JSON路径及提示；只归一化已验证前言的sourceFile/resourceBase两行，正文不替换；含16项晚条目故障拒绝，不写partial成功报告。正式同归档headless仍属后续D门禁。
- baseline root／Client strict、精确RC1公开声明映射root／Client均零诊断；显式文件清单未回退非目标DSH声明。闭合Client仍357619 B／8模块，externals仍React／公共primitives；85 vendor／296048 B、root SHA-256 **70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8**不变。clean候选prepack通过，不等于accepted归档已验证。
- 独立两轴固定 **e63c33c…ba137c8**：**Standards：0硬性、0可选smell、0未关闭；Spec：0发现、0未关闭**。轻量六类prompt合同审查支持解释／任务内复用／讨论不执行／不扩任务／子代理复用／按需资源，但未新跑真实模型业务campaign；历史Phase5失败不被本次机械结果抹除。作者复审报告与实际测试日志分别保留，不互当执行回执。
- 当前仅完成源码与开发门禁；唯一accepted归档、完整archive suite、双宿主source/archive stable+beta headless、tag／Release／下载／磁盘安装与live activation均须后续真实结果，未完成项不提前标通过。无新工具／Remote／存储／审批或全局SDK改动。

## 0.16.1 发布与下载回验（2026-11-07，已发布；未为本机安装）

- 唯一 clean source 与 annotated `v0.16.1` 的 peeled commit 为 **0e7b311683541036ae0bc351536fa4a0721ac1c0**，tag object **cbf0b19579227d0176e16cb9c787422c7072e5c9**。本完成记录与机器摘要是发布后 main 的纯文档追加，不改变 tag／运行时／冻结归档；精确包复验须检出该 source/tag。
- source 与显式 accepted archive × **DSH 0.2.1-alpha.4 / 0.2.2-rc.1** 四次完整套件均 **1014 tests / 1008 pass / 0 fail / 6 skip**；六项 native slots 装配前提另在精确 RC1 Client fixture **6/6** 关闭。PluginManager 显式消费同一只读归档，source-only seams 仍测 source，不将全部测试说成直接从 tgz 执行。
- 独立 **Standards：0硬性／0可选 smell／0未关闭；Spec：0未关闭**，均绑定上述 source 与 `af5018d` 基线；作者复审不是程序执行／部署回执。baseline与真实RC1 root／Client strict均通过，实际新版内存 emit 的60项Host JS/DTS及1项Client声明与冻结lib逐字节一致；闭合Client／vendor／host range未变。
- **唯一 accepted tgz：471569 B**，SHA-256 **5df6f0ceff1e92c29720e4b31e377aa3adc3c9346dce0439d35f1fdc1c6def60**，pnpm **11.8.0**，161 regular／0 directory／0 symlink，76 fixed／85 vendor／62 JS+DTS。accepted只pack一次，归档＋四sidecars均只读，dev/ino/mode/size/mtime/ctime前后不变；clean-source prepack、original与downloaded source-bound strict均通过。
- source＋同归档 × 双宿主 × **stable/beta** 隔离headless均通过，各27 Skills／11 model-visible，source/archive registry逐字节一致；modelInvoked=false／webStarted=false。Skills装载不代替可选控制面：控制面另以真实mounted工具／Remote／native Client／admitted-tool-set探针验证；未新增当前GUI或真实模型/PTC全链验收。
- 非force **atomic main＋新annotated tag**已push；[GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.16.1) id **437389030**，published_at **2026-11-07T06:31:38Z**，draft=false／prerelease=false。五资产API size/digest全匹配，下载 **5/5逐字节一致**；**96**旧tag refs与v0.16.0正文／五资产id/size/digest未改。
- 当前Profile／已装插件／共享SDK的 **6项保护文件指纹不变**、原Web listener PID/FD不变；磁盘插件仍 **0.16.0**，没有安装或激活本次0.16.1。指纹只覆盖选定文件，不是整个文件系统快照；不另推断当前进程已加载哪个历史版本。**未为本机安装、未改当前Profile／共享SDK、未重启／替换GUI、未npm publish、未迁移／清理生产记录、未启用管理**。原工作区未提交文档未合入本次发布；隔离工作树与原始本地证据有意保留，所有subagents及其后台任务已收尾。

公开身份与分层结果见[机器摘要](<../dist/verification-0.16.1.json>)；源码阶段记录如下保留，不能把其当时的“后续待执行”误读为本完成记录仍未完成。

## 0.16.1 DSH 0.2.2-rc.1 兼容补发（冻结源中的发布前门禁记录）

本轮基于公开 0.16.0 后的 `af5018d`，由隔离工作树／subagents 完成兼容研究；运行时代码、JS/DTS、vendor／渠道／provider precedence、wire／存储与宿主范围未变。仅更新发行元数据、RC1 engines 断言和旧宿主 native-cwd 测试装配；一手来源见 [RC1 专项记录](<DSH_022_RC1_COMPATIBILITY.md>)。此源码阶段记录不表示已经 push／发布或安装；最终制品与远端身份在后续完成记录中绑定。

- **实际 source × DSH 0.2.1-alpha.4 / 0.2.2-rc.1** 完整套件均 **1014 tests / 1008 pass / 0 fail / 6 skip**；显式提供同一固定上游源，三项上游校验未跳过。六 skip 均因 canonical 安装不提供可装配的 native slots，另在精确 RC1 slots／renderer 的独立 native Client fixture **6/6 pass / 0 skip**；primitives 为既有 stand-in，不冒称视觉／GUI 验收。
- baseline strict root／Client、真实精确 RC1 root／Client declarations 均零诊断。RC1 临时路径映射显式覆盖 client subpath、缺失 slots／primitives 由精确 npm tarball 提供，并检查没有非目标 DSH 声明回退；不以普通 baseline tsc 冒充新版类型验证。
- 精确 RC1 的真实 `mountHost`／`createRuntime` 与 Tools／SystemPrompt／executor／pipeline 探针：async resolve 得七固定工具，同 scope executable 可用、外 scope 拒绝，assemble 使用同一 toolSet 声明一致，pipeline prepare→dispatch→complete 成功读取实际 controls（schemaVersion 2／current）。Agent metadata／storage 受控，无模型或生产 Profile，不是原生模型／PTC 全链认证。
- 旧 alpha.4 完整套件首次因 fixture eager 导入新版独有 executor 失败；改为真实 `setExecutor` capability 后才懒加载，原四项相对读／cwd projection与header／prepare前捕获与继承／非法路径及无模型断言不变，两宿主各 **4/4**，随后原完整套件均通过。插件产品运行时未改，失败日志未伪装成通过。
- 闭合 Client 仍 **357619 B / 8 modules**，SHA-256 **7cad7c50517c3ca6605f56d519ede9031bc2de68e1a8464eb32009fe50d2266c**；externals 仍仅 React／公共 primitives。固定上游 `--check`、85文件 vendor／双渠道、source/lib 字节一致和版本策略回归通过。
- 独立 Standards／Spec、clean-source prepack／唯一精确归档、双宿主 headless、push／Release／下载回验按本轮计划继续；旧版数字不回填成本次结果。**暂不为本机安装或激活，不改当前 Profile／共享 SDK／服务，不迁移数据、不 npm publish。**

## 0.16.0 任务引用与原生协作闭环（2026-11-07，已发布并下载回验；未为本机安装）

最终运行时、测试、生成物与唯一 clean source/tag 为 **78610ef80c3eef377f19d64b17dcbe1123a98652**。独立单writer子代理在各自工作树实施，主代理串行集成；独立 Standards/Spec 初审及该固定 SHA 的增量复审关闭必改项后，封存同一唯一归档。后续 main 本节与状态更新仅为公开安全的完成证据，不是制品源码；精确归档复验应检出该 source/tag。

- 新增独立任务引用，不靠空壳票重复任务生命周期。外部 tracker／仓库任务仍是业务权威，插件保存 authored source、导航 locator 与可选 label，单独计数；引用与旧票共享 workflow 内 handle 命名空间。贯通登记→T reserve→assign／用户问题关联→current／分页／历史／detail／有效上下文与原生只读UI；T release不推断源完成、问题解决或S终止，unverified不会自动按来源去重，旧 externalRef 不升级成来源认证。
- Instrument 严格读 V1/V2、不因读取重写；首次实际引用写入才在既有 CAS 下原子升级 V3。Runtime/Window 格式不变，旧报告、答复、来源与必要显式收尾保留。**旧二进制不能读 V3，不可用降版写覆盖；使用前须备份并停止旧写者**，详见[迁移说明](<../MIGRATION.md>)。未迁移或清理任何生产记录。
- 父链授权按实际当前 lineage 求有效交集，缺失／循环／冲突 fail-closed。Spec 的 **P1**（scope token与实际snapshot body交错，宽正文误存窄缓存）及 **P2**（scope变化导致同admitted-step重复注入）均闭合：未改原 probes 独立 **2/2**，另9个公开合同文件 **157/157**；公开 source/mounted 双向外部 CAS 与 model current/source 回归通过。snapshot新读／cache、消费adapter与prepared/stale最终发布均复验真实scope/identity，不将hash当授权。Standards无未关闭硬性项；重复引用／旧票 label resolver 的可选P3明确延后，无已观察行为不一致。
- 保持一条 owned 消息：稳定协议→易变notices→原JSON最后；真实baseline恢复、pendingRelease-only变化、归零／删除、授权与durability frontier保留。同step安装槽独立于scope/诊断key；类别预算仅恢复旧decision/review的1850，其余1600，整体24000断言未放宽。TTL改elapsed `performance.now()`，持久登记和预算仍wall `Date.now()`。单投影排序键同输入getter工作量N=32/128/512从796/4508/16160降为128/512/2048；N=1为2→4，不宣称全最终快照等价、整体CPU/RSS、生产时延或provider cache-hit收益。
- clean source与显式accepted archive完整suite各 **1014 tests / 1008 pass / 0 fail / 6 skip**。六项均为canonical宿主缺可装配native UI-slots，另以实际alpha.3 native Client fixture **6/6 pass / 0 skip**关闭；固定上游源校验已执行，未隐藏vendor skip。归档模式PluginManager显式消费该tgz，源码专用seams仍测源码，不泛称每项直接读取归档。
- 根/Client strict types、实际alpha.3公开声明、闭合build/prepack/vendor均通过；Client **357619 B / 8私有模块**，SHA-256 **7cad7c50517c3ca6605f56d519ede9031bc2de68e1a8464eb32009fe50d2266c**，externals仅React与公开primitives。**76 fixed / 85 vendor / 161 packed / 62 JS+DTS**，渠道/vendor/provider precedence未改。
- 实际DSH **0.2.2-alpha.3** shell/React/公共控件和主题受控Chromium fixture：明暗×**1440/390，1340/1340**，172截图；0页面／console异常、意外请求／Remote写入或横向溢出。原4项settings T内部宽度断言、runner和runtime不变，从RED到GREEN：1440为1392/1392，390为366/366。本地T根自然换行，不用scroll/clip/truncation或fixture CSS掩盖。真实写入/CAS由独立导出React／受控Remote测试证明，不冒充生产GUI、声音／OS剪贴板或通知投递验收。
- **唯一accepted tgz：471194 B**，pnpm **11.8.0**、--skip-manifest-obfuscation，SHA-256 **3056ab0f05fd8440fdbabd302260df2812647cb362a1ced82a56a92f0b6db814**；161 regular / 0 directory / 0 symlink。accepted只pack一次，归档和四sidecars均只读，dev/ino/mode/size/mtime/ctime前后不变；original及downloaded source-bound strict均通过。
- source＋同一归档×**DSH 0.2.1-alpha.4 / 0.2.2-alpha.3**×stable/beta隔离headless全通过，各27 Skills，source/archive registry逐字节相同；fresh DSH_HOME／scrub HOME清理，modelInvoked=false／webStarted=false。实际alpha.2二进制未实测，不将engines门禁当该版本runtime证明。
- 非force **atomic main＋annotated v0.16.0**已push；tag object **797c6f1cc1fada92426649ce559a9cb34e50eb39**，peeled=上述source。[GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.16.0) id **437365312**，published_at **2026-11-07T05:42:47Z**，draft=false／prerelease=false。五资产API size/digest匹配，下载 **5/5逐字节一致**；**94**旧tag refs与v0.15.0正文／五资产id/size/digest未变。
- 发行操作中版本guard曾拒绝误选的0.2.1-alpha.3 CLI（制品未挂载），换用既存0.2.2-alpha.3；旧gh不支持--slurp的只读查询改用有显式条数上界检查的列表，找回同一草稿；下载文件初始可写被strict拒绝，设只读后按原验证器通过。失败日志保留，未放宽门禁、重pack、重传资产或重建Release。
- 当前Profile／SDK的 **5项保护文件指纹不变**、原Web listener PID/FD不变；此指纹覆盖不等同整个文件系统快照。磁盘已装插件仍 **0.14.1**，当前进程实际加载版本未另行证明。**未为本机安装/激活、未改当前Profile/共享SDK、未重启服务、未npm publish、未启用管理、未处理目标88项**。隔离工作树与本机原始日志/截图保留供复验，不随公开仓库分发；交付后等待用户后续讨论，不自行扩展实现。

公开身份、资产与分阶段结果见[机器摘要](<../dist/verification-0.16.0.json>)。

## 0.15.0 原生裁决阅读、可信时间与兼容核账（2026-11-07，已发布并下载回验；未为本机安装）

所有者认可隔离子代理开发、测试与 push/发布；后续明确暂停本机安装，本轮按最新边界交付。最终运行时、测试、生成物和唯一 clean source 均为 **5e24d574bab4f18a59964184a737e8aec3c3b375**；新 annotated tag 指向该源，后续 main 只补公开验证记录，不冒充制品源。复验精确归档时应检出该 source/tag。

- 输入区、右侧裁决阅读和设置页所选会话共用原生逐项折叠与问题/背景/结果/来源/技术分层。首次登记按可证明的最早源修订读取，业务时间与个人查看分开；assigned 无首版授权证明、源缺失或旧宿主缺字段显示未知。只扩完整/current READ 的可选时间元数据，不扩轻量摘要、模型 preview 或存储/请求 schema。
- 主关注聚焦真实 pending-user 问题；旧 await 与非用户 pending 保留就地“记录核对”和原始计数，不作为未完成任务总数。新登记指导回归真实用户问题，技术选择回文档、执行回任务；不自动核账或清理存量。
- 独立 Standards/Spec 复核关闭两个 P2：核账与用户答复保存意图分开，核账不捏造答复/覆盖原结果；必要旧来源可由操作者删减编辑，原 context 原样保留，本地按原 65536 边界诊断，超限不提交、不截断/放宽 wire。真实 React/受控 Remote 和真实 parser 保留 RED→GREEN，原 CAS、冲突草稿、显式重读及授权围栏不变。Standards 无硬性未关闭项；重复核对谓词的一个可选 P3 重构建议明确延后，无已观察行为不一致。
- clean source 与显式 accepted archive 全套各 **937 tests / 931 pass / 0 fail / 6 skip**。六项均因 canonical 宿主缺可装配 native UI-slots，另在实际 alpha.3 native Client fixture **6/6 pass / 0 skip**；固定上游源校验已执行，未隐藏 vendor skips。归档模式 PluginManager 显式消费该 tgz；源码专用 seams 仍测源码，不泛称每项直接读取归档。
- 根/Client strict types、实际 alpha.3 公开声明、闭合构建与 prepack 通过；Client **344714 B / 8 私有模块**，SHA-256 **fbf36ad9c1bed94d255cd37949e4734a6f2c8e20b248af3b2c6bd81a5d1ddc77**，externals 仍仅 React 与公开 primitives。**76 fixed / 85 vendor / 161 packed / 62 JS+DTS**，vendor、渠道与 provider precedence 未变。
- 实际 DSH **0.2.2-alpha.3** shell/React 18.3.1/原生控件和主题的受控 Chromium fixture，明暗 × **1440/390**：**772/772**、96 截图，保留前序 632/488 项检查；可见 GMT+08:00、键盘焦点、完整问题选取、刷新/身份围栏、来源编辑及 65536/65537 边界通过。0 页面/console 异常、意外 Remote 写入或横向溢出。未点击 save；实际写入/CAS 由独立真实 React/受控 Remote 测试证明，不冒充生产 GUI、OS 剪贴板或通知投递验收。
- **唯一 accepted tgz**：pnpm **11.8.0**，使用 --skip-manifest-obfuscation；**459756 B**，SHA-256 **6c50dd3e658e574b1e551cb4cfdd4cc5f126cb544b4e695f7857b39224631912**，161 regular / 0 directory / 0 symlink。只 pack 一次，归档和四 sidecars 均只读，dev/ino/mode/size/mtime/ctime 验证前后不变；original 与 downloaded 的 source-bound strict 均通过。
- source + 同一归档 × **DSH 0.2.1-alpha.4 / 0.2.2-alpha.3** × stable/beta 隔离 headless 全通过，各 27 Skills，source/archive registry 逐字节相同；modelInvoked=false / webStarted=false。实际 alpha.2 二进制未实测，不将 engines 兼容门禁当成该版本 runtime 证明。
- 非 force **atomic main + annotated v0.15.0** 已 push；tag object **ad6e0a65401e68359c491e0a22243cc33a2a23f9**，peeled=上述 source。[GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.15.0) id **437291367**，published_at **2026-11-07T03:17:48Z**，draft=false / prerelease=false。五资产 API size/digest 匹配，下载 **5/5 逐字节一致**；92 个旧 tag refs 与 v0.14.1 body/五资产 id/size/digest 未变。草稿创建后一次只读 jq 引号错误已修正并找回同一草稿，未重建或重传。
- 当前 Profile manifest/lock/patch 与共享 SDK manifest **4/4 SHA-256 不变**，原 Web listener PID/FD 不变；匿名 HTTP 请求得到正常认证要求 **401**，未绕过认证，不冒称当前 GUI 功能或加载验收。磁盘已装插件仍 **0.14.1**，实际当前进程加载版本未另行证明。**未为本机安装/激活、未改当前 Profile/SDK、未重启服务、未 npm publish、未处理目标 88 项记录**。隔离工作树与忽略的本地日志/截图有意保留供复验，交付后等待用户补充讨论，不自行扩展实现。

公开身份与分阶段结果见[机器摘要](<../dist/verification-0.15.0.json>)；本机路径、原始环境日志和截图不随公开仓库分发。

## 0.14.1 设置页视觉层次（2026-11-06，已发布并下载回验；未为本机安装）

本轮在 0.14.0 之后仅改客户端视觉层次、主题语义色、响应式分组、保存动作与提醒未保存反馈；来源、稀疏继承、CAS、授权与通知投递语义不变。初轮未授权发布，后续所有者明确要求 push/发版并继续禁止本机安装；授权先于版本准备在 39f3351 固定。最终运行时、测试与 Client bundle 为 **58b966bdf330950839f7d34486b271c169f8e575**；加入版本/断言/使用说明后的唯一 clean source 为 **08fd9b21005b7d24ce12b1849f5d613c116752d9**。后续 main 仅补文档证据，不冒充制品源。

- 根 / Client 严格类型、闭合构建与 prepack 通过；Client **329028 B / 8 私有模块**，externals 仍仅 React 与公开 UI primitives。**76 fixed / 85 vendor / 161 packed expected / 62 JS+DTS**，vendor 与双渠道未变。
- clean source 和显式 accepted archive 模式的全套各 **916 tests / 907 pass / 0 fail / 9 skip**。3 项因未提供上游源、6 项因 canonical 宿主无可装配 native UI-slots；这 6 项另在既有 alpha.3 native Client fixture **6/6 pass / 0 skip**。归档模式中的 PluginManager 显式消费 accepted tgz；仅源码 seams 仍测源码，不泛称每一项都直接读取归档。
- Standards 无未关闭发现；Spec 初审两个 P2（暗色 S 标签对比度、个人提醒草稿残留旧保存反馈）已修复，后者有真实 React RED→GREEN，独立增量复审关闭。版本准备只同步发行元数据/断言/使用说明，没有追加运行时变更。
- 实际 DSH **0.2.2-alpha.3** 控件与主题、真实 SettingsPage + 受控 Remote 的 Chromium fixture：明/暗 × **1440/390** 共四 case，覆盖正常/关闭总闸/未保存/提醒/进阶展开与可见键盘焦点；无横向溢出、页面异常或 Remote 写入。该证据绑定上述最终运行时，不代表当前 GUI 安装、广泛无障碍认证或真实声音/OS 投递验收。
- **唯一新 0.14.1 归档**：pnpm **11.8.0**，pack 使用 `--skip-manifest-obfuscation` 保留精确 manifest；**451846 B**，SHA-256 **`3b6d2aab4a5e2ca3f3d27ca9cffc7c0a5277ddcac9538500c969ae24ab37365d`**，161 regular / 0 directory / 0 symlink。tgz + 四 sidecars 均只读，验证前后 dev/ino/mode/size/mtime/ctime 不变。只 pack 一次；封存脚本首次语法错误发生在 pack 之后，修正身份记录步骤时沿用原 tgz、没有重打包。旧视觉试验的 0.14.0 本地候选不是此次制品。
- source + 同一归档 × **DSH 0.2.1-alpha.4 / 0.2.2-alpha.3** × stable/beta 隔离 headless 全通过，source/archive registry 逐字节一致，modelInvoked=false / webStarted=false；未启动替代服务，实际 alpha.2 二进制未实测。
- 非 force **atomic main + 新 annotated v0.14.1** 已 push；tag object **4e9d1eca9c8cca4415943e3d7069b036a15489e6**，peeled=上述 clean source。[GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.14.1) id **436518958**，published_at **2026-11-06T13:15:00Z**，draft=false / prerelease=false。五资产 API size/digest 全匹配，下载 **5/5 逐字节一致**，在冻结源码上 downloaded strict 再通过。所有旧 tags、v0.14.0 body 与资产 id/size/digest 未变。草稿查询先走 tags endpoint 得到 404，随后从 release list 找回原草稿 id 校验并发布，没有重复创建或重传资产。
- 当前 Profile manifest/lock/patch/base、已装插件及共享 SDK manifest **6/6 SHA-256 不变**，原 Web listener PID/FD 不变，本机仍 **插件 0.10.2 / DSH 0.2.2-alpha.3**。**未为本机安装、未改当前 Profile/共享 SDK、未重启服务、未 npm publish**；当前 GUI 未加载本次设置页优化。隔离检出与忽略的本地原始证据有意保留供复验。

公开资产身份与机械结果见[机器摘要](<../dist/verification-0.14.1.json>)；原始测试日志、环境路径与截图仅本地保留。

## 0.14.0 裁决交互、个人提醒与原生设置（2026-11-06，已发布并下载回验；未为本机安装）

先独立提交[已认可契约](<DECISION_INTERACTION_AND_SETTINGS.md>)（c6480d5），再由三个隔离子代理实施策略/消费、提醒、设置/阅读；运行时与生成物修复冻结于 c6a72ee；最终 clean source 为 **d0fce8a73dbcbba72d0deb07d6d062940f9502be**。后续 main 文档提交只补公开完成证据，不冒充制品源。

- 完整源码 suite：**913 tests / 907 pass / 0 fail / 6 skip**，显式完整 canonical SDK `0.2.2-alpha.3` 与本地固定上游源；六 skip 均为 canonical 根缺少 native UI-slots fixture。另用具备该公开包的隔离 native Client loader/activation fixture **6/6 pass，0 skip**，没有隐藏这些门禁。
- Host/Client 严格构建、独立真实 alpha.3 UI primitives 声明检查与 clean-source prepack 通过；仍为 **76 fixed / 85 vendor / 161 packed expected / 62 JS+DTS**，外部依赖仍仅 React 与公开 UI primitives；新提醒模块只内嵌现有闭合 Client，不增加 standalone 包面。vendor、渠道及 provider precedence 未变。
- 真实 React/Happy DOM 覆盖已注册原生 header → input-dock 只读阅读、全 display=false、原生输入框 stand-in 的 DOM/焦点/文字保持、提醒关闭/新事项/已解决、unknown 隐藏正文并恢复同授权选择、身份/授权变化清理；不等于真实 GUI 或桌面通知/扬声器实测。
- 独立 Standards 初审与修复复审均 0 未关闭规则/实质 heuristic；Spec 初审 1 个 P2（临时 unknown 永久丢阅读选择），经 RED→GREEN、仅保存选择身份/不存业务正文修复并复审关闭；最终 0 未关闭 Spec finding。
- 唯一 accepted tgz：**446743 B**，SHA-256 **`a0f56d68c6104c527fbdd9d29b755ffad2950f578bcdc055a1b9904b3d74bb0d`**，source 为上述 d0fce8a，pnpm **11.8.0**；161 regular / 0 directory / 0 symlink。仅 pack 一次，tgz + 四 sidecars 均 0444；验证前后 dev/ino/mode/size/mtime/ctime 不变，未重打包。精确 original strict 与下载件 strict 均在该 clean source 通过。
- 最终 frozen source/archive 模式完整 suite 仍 **913 / 907 pass / 0 fail / 6 skip**，显式 accepted archive 进入 PluginManager 探针；仅源码 seams 仍测源码，不泛称每项直接读 tgz。source + 同一 archive × **DSH 0.2.1-alpha.4 / 0.2.2-alpha.3** × stable/beta headless 全通过，各 27 Skills，source/archive registry 逐字节相同，modelInvoked=false / webStarted=false。Client 为 **320376 B / 8 私有模块**。
- 非 force atomic main + annotated **v0.14.0** 已 push：tag object **ac62d1a10a7a3b880e66a977bf3a587c10b2246c**，peeled=上述精确 source；[GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.14.0) id **436396747**、published_at **2026-11-06T11:02:41Z**、draft=false / prerelease=false。五资产 API size/digest 全匹配，下载后 **5/5 逐字节相同**并完成 source-bound strict 回验；旧 tags、前一 Release body 与资产身份/摘要未变。公开字段见[机器摘要](<../dist/verification-0.14.0.json>)，不附本机路径/原始日志。
- 封存前→发布后核对当前 Profile manifest/lock/patch/base、已装插件与共享 SDK manifest：**6/6 SHA-256 不变**，原 Web listener 的 PID/FD 不变；本机仍 **0.10.2 / DSH 0.2.2-alpha.3**，当前 GUI 未加载本次改动。隔离检出与私有证据有意保留用于复验，未触碰其他历史树。
- 未为本机安装、未改当前 Profile/共享 SDK、未重启服务、未 npm publish。没有图形浏览器像素/窄屏验收或真实声音/OS 送达证明；实际 alpha.2 二进制不可用，不把声明兼容门禁说成该版本 runtime 实测。

## 0.13.0 原生 cwd 退役（2026-11-05，已发布；未为本机安装）

本 lane 在隔离 worktree 中删除 0.2.1-alpha.1 兼容桥、旧 SDK 补丁、启动设置／UI／Remote、旧 CLI 与相关包面，最低宿主改为 `~0.2.1-alpha.2`，版本 0.13.0。集成分支在完整的 0.2.2-alpha.3 fixture 宿主根（`DSH_CONTROLS_HOST_ROOT=<fixture-dsh-root>`）上验证：

- 全量 `node --test`：**861 项，855 通过，0 失败，6 skip**（含本地上游 vendor 源）。不设 `MATTPOCOCK_SKILLS_SOURCE` 时，3 个 vendor source/tree 门禁会 skip，结果为 852/9；6 个实际 skip 全部是 native Client UI-slots fixture（宿主未提供 `@deepseek-ai/dsh-client-ui-slots`），没有为通过而新增或隐藏 skip。
- 根与 Client TypeScript 检查：0 error；客户端 bundle **276397 B / 7 私有模块**，externals 仍仅 `@deepseek-ai/dsh-client-ui-primitives` 与 `react`；`verify-package --prepack` 通过：**76 fixed / 85 vendor / 161 expected**，构建 **62 JS/DTS**。
- 真实 `evaluatePluginCompatibility`：拒绝 `0.2.1-alpha.1`、`0.2.0-rc.2`、`0.3.0-alpha.1`，放行 `0.2.1-alpha.2`、`0.2.1-alpha.3`、`0.2.2-alpha.3`。
- 真实 PluginManager/完整默认 base+Web 组合：安装后 Skills 挂载、stock 原生 subagent 保留、旧兼容行不存在；whole-bundle disable 后下一进程 Skills-off，live reenable 保留 stock。
- 真实原生 cwd：sibling A/B 读取各自目录；初始 cwd 记录为有效工作目录（child header cwd 保持父来源值）；无原生 seam 的 host-collaboration fixture 失败关闭且不创建 child。
- 隔离 0.12→0.13 Profile 升级：安装后 profile patch 哈希不变，包内 compat 文件 0、bundle patch compat 行 0、`--dump-config` compat 行 0 且 Skills 行 1；显式保留的 `mattpocock-native-subagent` 行得到 `patch: entry ... not found` 警告但不阻断 Skills。未修改 live Profile。
- 唯一最终 tgz（源提交 `1ce76eb20af90551ce672d37ea723bc2a9f12edb`）：**433047 B**，SHA-256 `3616070c98fc93a7400916e76c9d02a83e1a91785b65379b459cd7bb45f674e5`，**161 成员**、0 directory、0 symlink、4 只读 sidecars（连同 tgz 共 5 个资产）；`verify-package --tarball` 与 `--prepack` 均通过，固定 76 / vendor 85 / expected 161。
- 该唯一 tgz 的 source/精确制品 × `0.2.1-alpha.4` 与 `0.2.2-alpha.3` headless、beta/stable 均通过；`checkoutTarballReportsByteIdentical=true`、`modelInvoked=false`、`webStarted=false`，未启动 Web 或调用模型。

**独立复核：** Standards 复核发现并已修复 1 个公开文档本机绝对路径（硬性公开边界）、`CONTROLS` 版本号、`MIGRATION` 回滚表述和 `CLIENT_INTEGRATION` 测试覆盖声明；Spec 复核未发现产品级缺口，仅 `tests/host-collaboration` 的 shadowed stub 验证缺陷已修复，定向 23/23 通过。

- 发布：annotated `v0.13.0` tag 对象 `d4de061a3640392a9025da4c33ac8dfd2b24d13e`，peeled 源提交 `1ce76eb20af90551ce672d37ea723bc2a9f12edb`；[GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.13.0) 已创建并上传 5 assets。下载全部 5 个资产后，`.sha256` 校验、433047 B size、161 成员和 source-commit 均一致；在 detached clean source `1ce76eb` 上对下载件运行 `verify-package --tarball` 通过。`main` 的后续 docs commit 只追加公开证据，不冒充制品源。

**未执行：** 实际 DSH `0.2.1-alpha.2` 二进制不可用，未声称该版本 runtime 实测；npm publish 与为本机安装均未执行。

> 2026-11-04（0.10.0 历史状态）：0.10.0 隔离源码、固定 SHA 双轴复审与精确制品/PluginManager 全矩阵均已通过，并已 push、新建 source tag、创建 [GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.10.0) 与下载回验；当时未安装本机。0.9.0 为已发布历史基线，事实边界与恢复已实施，完整测试、闭合构建与精确 clean-source 制品已验证，并已 push `main`、tag `v0.9.0` 与创建 [GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.9.0)；未 npm publish、未安装本机 DSH/Profile/GUI。0.9.0 的精确计数与制品见下方 0.9.0 专节。0.8.0 已把 `mattpocock_delegate` 默认关闭、保留实现，只有显式 `delegate: true` 才注册；其 tag `v0.8.0` 指向 docs 验证提交 `3fa1d04`，验收 tarball 的源提交仍是 `dfe0322`。历史 0.7.0（B/D/E）与 0.7.1（C）记录保持原样。

## 0.12.0 输入区常驻提醒与文字展开（2026-11-04，已发布、未为本机安装）

本轮依据[已认可详细契约](<INPUT_SUMMARY_DISCLOSURES.md>)，先单独提交文档 **8fac3fb**，从远端 0.11.0 基线 f2d48a1 建立隔离实施、测试与独立复核检出；未覆盖原主检出已有未提交内容。最终运行时、测试、生成物和包元数据冻结于 clean source **012a01da9b8ab31de6e8137b4616d27c29d7d65c**。本次 main 后续只追加公开安全完成证据，tag/source sidecar/唯一制品保持该 SHA，不把后续文档 HEAD 冒充制品源。

### 行为、RED/GREEN 与独立复核

- [客户端](<../src/client.ts>) 仅呈现增量：常驻待你裁决/待落实/T/S、96px 工作流进度区、单类别有界只读就地详情分开；直接文字按钮、aria/键盘关系、刷新不抢焦点/打开侧栏；rightPanel=false 仍可查。T 蓝、S 青紫、pending 红、awaiting 琥珀，差额在强调色祖先之外继承正文色；只过滤确定零值。裁决旗标、held T、Host live S 和授权 scope 不变，native 在跑明细始终可能不完整，不新增完整名册能力。
- [新增实际渲染回归](<../tests/client-input-summary.test.mjs>) 在导出的 ObservedInputSummary + SessionObserver、真实 React/ReactDOM/Happy DOM 上先建立 **25 项 RED**，不是只测新 formatter；隔离实施后全部 GREEN。初候选还真实暴露 slot 已切 Session 而 observer/snapshot 仍旧时的详情泄漏，三方身份 guard 和 selection identity 修复后通过；Boolean 空值断言调整仅避免失败诊断循环打印 DOM，不弱化断言。交接三个 Client 文件 **96/96**；最终独立评审另跑新增 **25/25**，无失败/skip/cancel。
- Standards / Spec 两名独立评审在固定 **012a01d** 分别完成复审，均 **0 未关闭硬违反**；Standards 的共享 S 可信总数谓词建议已提取，**0 未关闭 heuristic**。未触及 Host/Remote/domain/存储/授权/消费/vendor 或新增宿主 seam。评审意见与测试执行证据分开，不把 native 生命周期/author report 当物理制品证明。

### 冻结 source、真实声明与闭合构建

- **95 文件，1151 tests：1145 pass / 0 fail / 0 cancel / 6 skip**，source **012a01d**；Node 24.17.0，显式 canonical SDK **0.2.2-alpha.3**、独立 compatibility SDK **0.2.1-alpha.1** 和固定 distribution source。六 skip 全部且仅为 native Client activation/browser-loader fixture 无公开 UI-slots 包；未用缺省环境跳过 native storage/Manager 等门禁，也不把这些六项计为 GUI 通过。
- 保留首轮 **1146 tests / 1121 pass / 19 fail / 6 skip** 的失败记录：传入的同版本 hoisted local-prefix CLI 根缺少旧 fixture 直接要求的自身 nested node_modules，真实 storage/Client Remote/packed 原生探针加载失败。换用现有完整独立 npm-global 根，manifest 与 native entry 摘要相同、Cordis 解析身份一致；最小 **5/5** 后重新完整 source 得到上面的 0 fail。没有为过门禁修改源码、测试或任一 SDK，没有抹掉首次失败或新增 skip。
- Baseline Host/Client strict、闭合浏览器 build、strict prepack/source-lib scratch 全通过。独立真实 alpha.3 声明视图按同一 SHA 用 git archive 固定输入，root/client/Host emit 均 **0 diagnostics**；实际声明解析路径已记录，**78/78 非 Client JS/DTS、1076365 B** 与同 SHA 生成物逐字节一致，不以 HOST_ROOT 环境变量代替声明切换。
- Client **297145 B / 8 私有模块**，externals 仍仅 React 与公开 UI primitives；**80 JS/DTS、99 固定文件、19 闭合入口**。vendor **85 文件、296048 B**、root SHA-256 **70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8**；stable/beta 各 27 Skills，不变更两通道或 provider precedence。

### 唯一归档、独立 archive 全套与双 SDK headless

- 同一 clean source **012a01d** 以 npm 11.13.0 pack --ignore-scripts **仅一次**生成唯一 accepted 归档；pnpm **11.8.0**、GNU tar **1.35**。归档 **511256 bytes**，SHA-256 **519320adc5d311f661c8a8c5ed29f2557c7e6e759f587a5ce0c361d56ab99388**。五资产为 tgz 和 .sha256/.size/.source-commit/.pnpm-version，大小 **511256/107/7/41/7 B**；原件均 0444，验证前后 dev/ino/mode/size/mtimeNs/ctimeNs/hash 不变，没有修包或重打。测试中临时 development/synthetic upgrade 包不是 accepted pack。
- 主 lane 与独立 archive 子代理均对该原件和四 sidecars strict 验证通过：**184 regular、0 directory、0 symlink、99 固定 + 85 vendor、80 build、19 入口**。独立新检出、新 HOME/TMPDIR/cache/store 的 archive 模式全套 **95 文件，1151 tests：1145 pass / 0 fail / 0 cancel / 6 skip**；**PluginManager 13/13、packed-native 14/14**，各 0 skip。通过显式 archive/hash 双参数消费同一 accepted 原件的已校验私有快照；仅源码 seams 仍测源码，不能泛称每项都直接读归档。
- 两个独立 SDK **0.2.2-alpha.3 / 0.2.1-alpha.1** 的 source+该 archive × beta/stable headless 均通过；每 channel **27 Skills / 11 model-visible**，source/archive registry 报告逐字节相同。**8/8** 无凭据挂载非零退出并明确停在 MISSING_CREDENTIAL；四个临时 DSH_HOME 与各 mount scrub HOME 随验证工作根清理，私有证据/缓存保留。无真实模型/PTC、无 Web 启动，隔离临时安装不等于当前 Profile 安装。

### 发布、下载回验与未安装边界

- 新鲜 main/ancestry/tag/Release 缺席与旧 refs guards 通过后，非 force **atomic main + 新 annotated v0.12.0** 已完成；main **f2d48a1 → 012a01d**，tag object **ee17611d25576421a7b927213f736920cbce9fbe**，peeled=上述完整 source。旧 tags 均保持原值，前一 v0.11.0 Release 内容及五资产 id/size/digest 不变。安装/重启不随发布授权自动获得。
- [GitHub Release v0.12.0](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.12.0) 已发布，API id **433617428**，published_at **2026-11-04T07:19:04Z**，draft=false/prerelease=false，target_commitish=完整 source **012a01d**。仅上传同一五原件，API state/size/digest 全匹配；新目录下载 **5/5 逐字节相同**并设 readonly，在冻结 source 检出运行 downloaded strict 再通过。公开资产 id/摘要见[机器验证摘要](<../dist/verification-0.12.0.json>)；原始日志/机器路径/用户环境快照仅私有保留。
- 完成后再核对当前 Profile manifest/lock/patch、已安装插件和共享 SDK manifest，**5/5 SHA-256 不变**，本机插件仍 **0.10.2**、DSH 仍 **0.2.2-alpha.3**；原 Web listener/PID/启动时间不变。**未安装本机、未改 Profile/共享 SDK、未重启当前服务、未 npm publish**，未清理宿主 spill，未宣称当前 GUI 已更新或图形/窄屏像素验收已通过。
- 七个本轮隔离检出有意保留供审计/复验；实际路径/Git 身份/clean 已独立核对，另记录 authored retention，未把“保留”标成物理清理。所有相关 jobs 已收集，子代理均已结束，未触碰其他历史工作树或原主检出的既有未提交修改。

## 0.11.0 插件读取路径性能优化（2026-11-04，已发布、未为本机安装）

本轮先提交 [性能设计/验收契约](<PERFORMANCE_READ_PATHS.md>)（c90af64），再由三个独立 subagent/worktree 实施并提交；集成引用为 A a67dd00、C 29c66a1、B 448f0bb。源码候选 ae23da4 通过全量与独立 Standards/Spec 双轴复核后，仅追加 D 状态文档并冻结 clean source e5d25cf；同一唯一制品的精确包/双宿主 headless/发布/下载回验现已完成。tag 与五资产保持冻结，本次 main 后续仅追加公开安全的完成证据，不改运行时/生成物/测试/打包元数据。当前本机仍保留原安装；本轮不安装当前 Profile、不改共享 SDK、不重启服务、不 npm publish、不连接生产日志或 GUI/模型/PTC。

### 实现与可复核 seams

- A：[历史 builder/源验证](<../src/controls/instrument-state.ts>)、[完整投影/版本索引](<../src/controls/instruments.ts>)；[增长与语义回归](<../tests/instrument-projection-performance.test.mjs>) 从真实 source seam 计数数组遍历/历史查找，不反射私有 Map。500/1000/2000/4000 版本的 cold 投影 array steps 为 6534/13034/26034/52034；500 版本旧值 131284。V2 1000 实体校验旧 505506 个搜索候选，现 3006。精确 historical merged value ACL、checkpoint+tail COW、不可变 pure state 复用、浅 frozen 可变源拒绝/健康/撤权有回归；current Interface 未变。
- B：[Host 私有身份事实](<../src/host.ts>)、[真实 authority/Runtime/公开 SessionQuery 回归](<../tests/performance-host-identity.test.mjs>)；cache 只含紧凑 hasDescriptor/header/token，cold/live 各最多 64，live 对实际 Session/Agent 用 WeakRef+seq，不保留事件数组。两个独立公开宿主 0.2.1-alpha.1 与 0.2.2-alpha.3 的真实 JSONL 4002 事件探针均证明公开 source token 可用：首次 1 observation、热 known-version 新增 0、flush 追加后新增 1，不激活 Session；按能力而非版本开启。缺 stat/identity/observation revision 的四类组合仍保守观察，可能比旧 TTL small-log 路径观察更多，不声称所有组合都提速。当前 stat/lease、畸形 descriptor、缺 parent、显式 stale revision、继承/retained、深链/cycle、source/header/Agent 替换、授权/撤权/OFF 和取消均覆盖。
- C：[Remote 严格表示](<../src/controls/remote-contract.ts>)、[current-facts 消费与捕获](<../src/runtime.ts>)、[formatter](<../src/controls/consumption.ts>)、[上下文索引](<../src/controls/history.ts>)；[mounted Remote](<../tests/performance-remote.test.mjs>)、[真实 Runtime preStep/postExecute](<../tests/performance-runtime.test.mjs>) 与 [context/purge/suppression](<../tests/performance-consumption.test.mjs>) 是回归 seams。严格全图验证同时证明不可变才复用 detached/frozen wire，普通 parseHostJson 保持总验证。热消费读 current/provenance，首次/变更/失败仍补捕获；每实例最多 64 个成功 consumer token，交替 owner/child 场景 full reads 8→2，assignment 撤销后再捕获。failed-open 仅驱逐仍匹配的拒绝 promise；成功后继 handle 保留，已打开 uncertain latch 不自动重开。未拆 FIFO、延长 timeout 或削弱持久 frontier/原生物理义务。

### 独立切片合成基准（不是生产 SLA）

基线代码为 c90af64（运行时等同 0.10.2），Node 24.17.0。A 为真实 SessionInstruments/Domain adapter/短正文、每点 5 样本中位数；测量源内容与 A 集成一致，不含序列化。

| H 个 decision 版本 | full read 前→后 ms | 真正非 memo cold project 前→后 ms |
|---:|---:|---:|
| 500 | 9.194→1.547 | 1.610→1.309 |
| 1000 | 34.419→2.742 | 3.708→1.734 |
| 2000 | 129.031→5.000 | 9.878→3.470 |
| 4000 | 463.316→9.588 | 31.194→6.755 |

固定 H=2000/N=1000 的 full read 为 99.971→7.587ms。4000 版本的结构/多语长正文形状约 15.856–19.965ms（不含 stringify），未声称所有 workflow 重定义/cleanup 证明形状都严格 O(E)。pure state 按源寿命保留 O(H+N) 图；4000 版本单实体相对 normalized source 增加约 8011 对象、6 数组、4000 slots，是结构计数而非 RSS 字节或泄漏结论。candidate 预校验与 normalize parse 仍可分别构建，不声称不同 mutable 对象共享投影。

C 为实际 mounted Typert Remote+Runtime，hot 7 样本，强制 freshness 失效每点也 7 次；该切片基准未合入 A，以下不当作合并后重新测量或与 A 时间相加。

| H / 短正文 | Remote hot 前→后 ms | 每次强制重建 current 消费 前→后 ms |
|---:|---:|---:|
| 100 | 3.362→0.326 | 4.341→2.691 |
| 500 | 13.480→0.283 | 13.386→2.021 |
| 1000 | 28.205→0.233 | 38.932→2.376 |
| 2000 | 58.650→0.264 | 145.269→2.356 |

七次强制热重建的 full-history reads 均 7→0，Remote 同 wire 表示 identity 命中 0/7→7/7；100×32768 chars 形状分别 2.908→0.278ms / 3.457→2.492ms。fresh 完整 Remote 仍支付完整构造/验证成本（2000 版本 201.948→203.271ms），source change 仍全捕获，单次数据不作稳定改善声明。WeakMap 额外驻留一份 wire graph，2000 版本 source DAG 14066 节点→detached 18073 节点，wire 约 1.614MB；长正文约 6.645MB，没有巨型字符串缓存。未将图结构计数、GC 或计时推断成内存泄漏/现场 CPU 归因。

### 切片交接时门禁（D 前记录；最终门禁见下）

- A 最终显式 SDK source seam 定向 75/75，含真实存储 write/reopen、CAS、uncertain/purge；strict tsc 通过。
- B 两个独立宿主各 68/68、0 skip，实际 JSONL probe 包含在回归；baseline 与 alpha.3 声明均 0 diagnostics。
- C 定向 137 项 135 pass/2 skip（未设 HOST_ROOT 的 native history probes）；显式 alpha.3 定向 20/20、零 skip，实际补测这两项。
- 主 lane 已独立重跑 A current/projection 13/13、summary 9/9、A+C Runtime/Remote/consumer 43/43；这些不是全量验收计数。
- 合并后 Host build、Client noEmit、闭合浏览器 build 通过；Client 283100 B / 8 私有模块，仅 React 与公开 UI primitives external。完整 source/lib scratch、vendor 与唯一归档门禁尚待运行。
- 原始日志、机器路径与样本仅在本地保留；此页是公开安全摘要，不把缺少公开原始证明的计时写成独立认证。公开测试可复跑行为/工作量，且 fixture/对照失败与真实产品 RED 已区分。

### 合并候选重测与 D 阶段验收

主 lane 在合并三个切片的 929c5da 以显式 alpha.3 SDK 独立复跑同一 mounted benchmark（7 hot / 3 fresh samples）。H=100/500/1000/2000 的 Remote hot 中位数为 0.557/0.341/0.435/0.434ms，强制 current rebuild 为 3.836/2.987/3.177/2.749ms；每点 full-history reads 0、表示复用 7/7。2000 版本 fresh full 仍 64.537ms，真实 source change 单次 258.547ms，不承诺这两项为零或稳定提速；其余 wire 内容/长度/equality 断言均通过。此为整合候选复测，不与切片时间相加、不作为最终发布源码 SHA 的重复计时证明、RPC 网络序列化、GUI/模型验收或现场 CPU/RSS 归因；其后仅能力 guard/测试迁移与共享 context 私有规则收敛，不变更优化契约。

D 最终代码候选 **ae23da4a3f96cccac787c7abcb3b2ab0c8910e8e**，工作树 clean：

- 主 lane 全量 source：**94 文件，1126 项，1120 pass / 0 fail / 0 cancel / 6 skip**，Node 24.17.0，canonical 0.2.2-alpha.3 + 独立 compatibility 0.2.1-alpha.1，固定 distribution source。六项 skip 均为 Native Client activation/browser-loader fixture 无公开 UI slots 包，不冒称 GUI 通过。性能 source-only seams 不冒称全都直读归档。
- 首次 source gate 的 7 项失败已诊断：三个真实 native inbox/steer/startup 路径暴露 partial Sessions 缺 get 的新适配回归；四项是已被新契约替代的 public full-array TTL/identity/singleflight 断言。隔离 follow-up 88118e4（原 9bf8b7a）加能力 guard，并将八项测试完整迁移到源码 seam 的当前 header/完整 owned suffix/继承隔离/冻结/独立取消/lease 释放语义，未恢复大数组缓存；两个真实宿主定向各 103/103、零 skip。随后本节全量重新通过，不抹除早先失败。
- 初次 Standards 唯一 P3 为 activeContext 复制 inContext 领域规则，隔离 c064ddc（原 ad47360）合一并保留 Map O(1)；Spec 独立复现上述可选能力回归。最终双轴针对 929c5da…ae23da4 窄 diff 均确认关闭、无新增未关闭发现；Spec 同一反例回退成功，完整 facts/context 定向 9/9。
- baseline Host/Client 严格构建与闭合 Client 通过；独立 alpha.3 声明 root/client 均 **0 diagnostics**，78/78 非 Client 生成物逐字节一致；strict --prepack 通过，80 闭合 build / 99 固定 files / 85 vendor / 19 exports，Client 283100 B / 8 私有模块。vendor 296048 B、SHA-256 70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8，beta/stable 各 27 Skills 不变。
- D 结束时 E/F 尚未完成（最终结果见下节）：不把 prepack 当唯一归档签收、不把评审/源码测试当 push 或 Release 收据。安装当前 Profile、修改共享 SDK、服务重启、npm publish 仍不在授权内。

### E/F 唯一制品、双宿主 headless 与发布/下载完成

- 冻结 source **e5d25cf75ed20bcf7d7991065824108fabf375f4**，clean=true。沿用当前发行方案，以 npm 11.13.0 `pack --ignore-scripts` **仅一次**生成唯一 accepted 归档；pnpm 11.8.0、Node 24.17.0、GNU tar 1.35。归档 **506502 bytes**，SHA-256 **c903f2f923fb352cf8ff16da26cba76fe06739540fad3be3cac02ae33c4e0398**。唯一五资产为 tgz 与 .sha256/.size/.source-commit/.pnpm-version，大小依次 506502/107/7/41/7 B；原件均 readonly，门禁前后身份/大小/摘要不变，没有修包或重打。
- strict --prepack 与 --tarball 通过，**184 regular、0 directory、0 symlink、99 固定 + 85 vendor、80 JS/DTS、19 入口**；归档 source/lib/模式/vendor 一致。主 lane 另行独立验同一原件与下载副本，各 strict 通过；没有把源码 fixture 包代替 accepted 归档。
- 精确归档全量：94 文件，**1126 项，1120 pass / 0 fail / 0 cancel / 6 skip**，canonical alpha.3 + 独立 compatibility alpha.1，显式携带 accepted archive/hash 双参数；PluginManager **13/13**。六 skip 仍只限缺少公开 UI slots 的 native Client fixture；source-only 性能 seams 保持源码测试，不宣称每个测试直接加载归档。两个历史 synthetic upgrade fixture 与正式制品分离。
- 两个独立公开 SDK **0.2.2-alpha.3 / 0.2.1-alpha.1** 的 source+同一 archive × beta/stable headless 全通过，source/archive registry 报告逐字节相同，每 channel 27 Skills / 11 model-visible。四个 fresh 临时安装 HOME 与其 DSH_HOME 已清理；**8/8** 无凭据 mount 明确停在 MISSING_CREDENTIAL，无真实模型/PTC、无 Web 启动、无当前 Profile 安装或 SDK 改动。这是隔离 headless，不是本机/GUI 验收。
- 非 force **atomic main + 新 annotated v0.11.0** 推送完成：发布前 main=29e25ce，经新鲜远端/ancestry/缺席 guards 后前进到 source e5d25cf；tag 对象 **93d1d550a1492b309e64a048557e3a3c13701546**，peeled=source e5d25cf。旧 v0.10.2 对象/peeled 未变。首次只读 fetch 的 TLS 握手失败后同命令重试成功，未改安全配置，未导致重打或覆盖。
- [GitHub Release v0.11.0](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.11.0) 已发布，API id **433564914**，published_at **2026-11-04T06:00:11Z**，draft=false/prerelease=false，target_commitish=完整 source e5d25cf。只上传同一五资产，API size/digest/state 均匹配；新隔离目录下载 **5/5 逐字节相同**，原件与下载均 readonly，下载 strict 再确认完整 source/字节/模式/184 成员。主 lane 独立读取公开 API、远端 tag/main，并复核五份 bytes/hash/API digest 与下载 strict。公开 id/摘要见 [机器验证摘要](<../dist/verification-0.11.0.json>)，不公开私有机器路径/日志/凭据。
- 不安装边界最后复核：从实施前基线比较当前 Profile/lock/patch、已安装插件 manifest 与共享 SDK manifest，**5/5 SHA-256 不变**；当前本机插件仍 **0.10.2**、DSH 仍 **0.2.2-alpha.3**，原 Web 服务 PID 与启动时间不变。未 npm publish、未接触原生列表/Forge/宿主 spill/GC，未宣称现场 CPU/RSS 已修复或 GUI 已更新。
- 三个已完成 feature 检出在核对绝对路径、branch/HEAD/clean 后用 git worktree remove 清理，分支/commit 保留；旧工作树未碰。明确保留集成/最终证据检出与精确 e5 source release 检出供复验，五资产/私有证据保留；处置 author notes 与实际 Git/路径缺失核验分开，不当作执行或物理资源互相证明。

## 0.10.2 模型工具请求描述修正与安装（2026-11-04，已发布/已安装/未重启）

0.10.2 继承 0.10.1，只修正模型工具请求描述，并增加描述契约回归；运行时代码、已注册工具面、schema-2 DTO、vendor 与 `engines.dsh` 不变。详细设计边界见 [DESIGN.md](<DESIGN.md>) 的同名节，实施记录见 [IMPLEMENTATION_PLAN.md](<IMPLEMENTATION_PLAN.md>)。

### 源码、制品与回归

- 源码提交：`95f7ed8665b137c8e82c471758d3e91a21387ace`，清洁工作树。
- 唯一制品 `lmgatex-dsh-mattpocock-skills-0.10.2.tgz`：**501,481 bytes**，SHA-256 `1cb5f0a4bcbd64f235314e354be06e522b88a781eaef3eefdc6635d5f5a7fcfd`，**184** 成员（99 固定 + 85 vendor，0 目录／0 symlink），80 个 JS/DTS 产物，Client 278,881 B，8 个客户端私有模块，19 个闭合导出目标。Node 24.17.0、pnpm 11.8.0、npm 11.13.0、GNU tar 1.35。
- Host 与 Client TypeScript 编译均 **0 error**；`--prepack` 的 scratch 构建比对通过，非 Client 的 78 个 JS/DTS 产物与提交的 `lib/` 逐字节相同。
- 源码套件（alpha.3 规范根 + `0.2.1-alpha.1` 兼容根，提供源树）：**1087 项，1081 通过、0 失败、6 skip**；6 个 skip 均为公共 `@deepseek-ai/dsh-client-ui-slots` fixture 缺失。
- 同一精确制品的归档矩阵（`DSH_CONTROLS_TARBALL`）：**1087 项，1081 通过、0 失败、6 skip**；同一 skip 分类，PluginManager 实测包含在矩阵内并通过。
- 描述契约测试显式断言 `mattpocock_controls`、`mattpocock_record`、`mattpocock_history` 与条件 `mattpocock_audit` 使用顶层 `{action:...}`，并禁止再出现嵌套 `read={...}`／`save={...}`／`apply={...}` 说明。

### 发布

- [GitHub Release v0.10.2](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.10.2)：ID **433507573**，node ID `RE_kwDOU4vYYs4Z1sz1`，发布时间 **2026-11-04T04:17:34Z（北京时间 12:17:34）**；draft=false、prerelease=false。
- annotated tag **v0.10.2**：对象 **ae533bd6cf3800466dd0b92ac3396fb443cfe56f**，peeled source `95f7ed8665b137c8e82c471758d3e91a21387ace`；Release 的 `target_commitish` 已显式固定为该 source。
- 唯一五项资产：tgz、`.sha256`、`.size`、`.source-commit`、`.pnpm-version`，大小分别为 501,481／107／7／41／7 bytes；下载到新的隔离目录后 **5/5 逐字节相同**，下载副本再次通过 strict `--tarball`（184 成员、source 95f7ed8、pnpm 11.8.0）。
- 公开机器记录见 [verification-0.10.2.json](<../dist/verification-0.10.2.json>)。旧 v0.10.1 tag/Release/资产未移动或覆盖。

### 本机安装

- 已将 Release 的同一 tgz 安装进当前 Web Profile：插件 **0.10.1 → 0.10.2**；安装树与归档解包 **逐字节相同**（184 个文件、0 symlink）。
- 安装前插件 manifest SHA `ad4a0cbd3a4fedb8f870894f61b4620ae4236ab4fff36a887f20d051311efb3e`，安装后 `c7755ca8906a6da8cc36adb6fba87280527a72bf7d210887947b7e8bd40192b7`。
- Profile `package.json` SHA 由 `a954f34aaf8562dd352886dc5cdbe5d662a758b854b2919663f384da6e45778e` 变为 `8ed9f0e454a677646d4c6d1853fda92c26a66f257e1dcfe498d6a75ab77110b0`；lockfile 由 `015533edfa6e543785705cf9c21092b94973396e00eeaba12bccbc7aa644cf5f` 变为 `2a16546cf85f13b5d137b5e6b07b5a9ec023ce51b52c3fb6697d353ad1e52995`。
- `cordis.patch.yml` SHA 保持 `333940b68b81aa63b696e79392553bc24804524189e9f9a12f77c59f7c2f7cd0`；当前 DSH 为 **0.2.2-alpha.3**，SDK manifest SHA 保持 `f50975cd7583415320289561127e38d7d0f3b7e112e99df118ccac5d2cb458af`。
- 旧 0.10.1 Profile／插件已私下备份。安装后 **2026-11-04 12:21:58 已正常重启** `dsh web`（新 PID 48436，端口 3080）；新进程加载 0.10.2，插件 runtime ID 由 `b3acb884…` 变为 `e0326f50…`。重启后 controls／record／history／worktree 读取与 `writing-for-agents` Skill provider 均通过；实际注入的系统提示已包含新的顶层 `{action:...}` 描述。没有真实浏览器截图、模型或 PTC 运行。

### 边界

- 不 npm publish、不升级本机 DSH、不清理旧 spill、不改共享 SDK 或宿主补丁。
- 安装与运行进程分离；安装成功不等于当前进程生效。

## 0.10.1 DSH 0.2.2-alpha.3 兼容补发与安装（2026-11-04，已发布/已安装/未重启）

0.10.1 是**兼容性补丁**，继承 0.10.0 的运行时、工具面、schema-2 DTO、vendor 与 `engines.dsh`；本版只更新版本、当前版本断言、兼容记录与发行／安装文档。alpha.3 的公开接缝核对、类型编译、双宿主回归和隔离 headless 装载见 [HOST_COMPATIBILITY.md](<HOST_COMPATIBILITY.md>) 的 alpha.3 小节。

### 源码、制品与回归

- 源码提交：`4feafbe400c16dbccf215ef48e44313b46f859bc`，清洁工作树。
- 唯一制品 `lmgatex-dsh-mattpocock-skills-0.10.1.tgz`：**500,871 bytes**，SHA-256 `c678d37dcb5b966ba4bf75b15069fdff10b6f883b1a898d2fcaaa39c11219a7a`，**184** 成员（99 固定 + 85 vendor，0 目录／0 symlink），80 个 JS/DTS 产物，Client 278,881 B，19 个闭合导出目标。Node 24.17.0、pnpm 11.8.0、npm 11.13.0、GNU tar 1.35。
- alpha.3 类型声明下根与 Client 编译均 **0 error**；非 Client 的 78 个 JS/DTS 产物与提交的 `lib/` 逐字节相同。
- 源码全量套件（alpha.3 规范根 + `0.2.1-alpha.1` 兼容根）：**1086 项，1077 通过、0 失败、9 skip**；3 个可选 source-ingestion 场景在提供只读本地源克隆后启用。
- 同一精确制品的归档矩阵（`DSH_CONTROLS_TARBALL`）：**1086 项，1080 通过、0 失败、6 skip**；6 个 skip 均为安装包不提供公共 `@deepseek-ai/dsh-client-ui-slots` 的 native Client fixture。PluginManager 实测包含在该矩阵中并通过。
- 精确 `--tarball` 验包、源字节／模式／导出／vendor／成员检查通过；下载回验使用同一归档，不重新打包。

### 发布

- [GitHub Release v0.10.1](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.10.1)：ID **433485643**，发布时间 **2026-11-04T03:40:31Z（北京时间 11:40:31）**；draft=false、prerelease=false。
- annotated tag **v0.10.1**：对象 **7d3dd74fd6f15108bd02447f825af055a9e60333**，peeled source **4feafbe400c16dbccf215ef48e44313b46f859bc**；`target_commitish` 显式固定为该 source。main 在发布时为同一 source。
- 唯一五项资产：tgz、`.sha256`、`.size`、`.source-commit`、`.pnpm-version`，大小分别为 500,871／107／7／41／7 bytes。全部下载到新的隔离目录后 **5/5 逐字节相同**，下载副本再次通过 strict `--tarball`（184 成员、source 4feafbe、pnpm 11.8.0）。
- 公开机器记录见 [verification-0.10.1.json](<../dist/verification-0.10.1.json>)。旧 v0.10.0 tag/Release/资产未移动或覆盖。

### 本机安装

- 已将 Release 的同一 tgz 安装进当前 Web Profile：插件 **0.6.0 → 0.10.1**；安装树与归档解包 **逐字节相同**。
- Profile `package.json` 与 `pnpm-lock.yaml` 按安装更新；`cordis.patch.yml` **未变**，仍保留 beta channel 与 `disabled: false`。安装前旧 0.6.0 Profile／插件已私下备份。
- 当前 DSH 仍为 **0.2.2-alpha.2**，未升级；SDK manifest 指纹保持 `fcfbff65bc9a7beae1d5bd56af6eb166b61dcd22bd20234653d2b8d56d09aa63`。
- **未重启**当前 `dsh web` 进程（PID 与 3080 端口未变化）；当前运行进程是否已热加载 0.10.1 未验证，不把 GUI 生效作为事实。正常重启后才确认新进程加载该制品。没有真实浏览器交互、模型或 PTC 运行。
- 不 npm publish、不清理旧 spill、不改共享 SDK 或宿主补丁。

## 0.9.0 制品验收（2026-11-04，隔离工作树；已发布/未安装）

本版实施事实边界与恢复：执行事实以 `headerCwd` 表达 header 来源值（旧 `initialCwd` 单键兼容读取；两键同值归一化、冲突拒绝）；不再由 header 路径相等生成 `initial-cwd`/worktree 关联，`nativeChildren` 只保留 `created-tree`（header 为 null 也保留）；迟到 `subagent/end` 使用 owner/session/run 事实与 `runId` 围栏，旧 run 不覆盖新 run、新 start 缺 `runId` 不继承旧 run、旧 Agent 的 disposed 不清掉新 live run；无 owner view 时只报 native-executions 覆盖缺口，不写 outcome、不扫冷日志、不重试。delegate 结果分开报告 `creation`/`binding`/`assignment`，并另列 `recording`/`persistence`/`recovery`；confirm 失败 assignment=not-attempted，assign 提交不确定=unknown，accepted child 不重建；replay 不隐式 assign，recovery 与旧 result 分开。`delegateRegistered` 仅当可信 Host 配置 `delegate: true` 且 facade 实际提供 delegate 时为 true；消费协议只在 `delegateRegistered === true` 时指示 delegate，OFF 保留事实但不追加受管行动。没有新增模型工具、Remote 方法、存储域或强绑定写入口；默认仍是 7 固定 + 条件 audit（delegate opt-in 第八项）、Remote 16、客户端 9 wire key。

源码提交：`708b277a2bb6699de05c822572057b29b842d0ab`（分支 `release-0.9.0-fact-boundaries`）。验证在干净 detached 工作树中重新安装、构建并运行完整套件；未修改主检出、其他工作树或 vendor。

### 构建、测试与包门禁

依次执行并通过：

1. `pnpm install --frozen-lockfile --ignore-scripts`（pnpm 11.8.0）
2. `pnpm exec tsc -p tsconfig.json`
3. `chmod 755 lib/compatibility/cli.js`
4. `pnpm exec tsc -p tsconfig.client.json --noEmit`
5. `node scripts/build-client.mjs --out lib/client.js --declaration`：**278,881 B**，8 个浏览器安全私有模块，外部请求仅 `@deepseek-ai/dsh-client-ui-primitives` 与 React
6. `DSH_CONTROLS_HOST_ROOT=/home/dev/.local/lib/node_modules/@deepseek-ai/dsh node --test tests/*.test.mjs`：**997 项：794 通过、0 失败、0 cancelled、203 skip**。203 是缺少显式 SDK 根/双根等环境门禁，不是加载失败。
7. `node scripts/verify-vendor.mjs`：beta/stable 各 27 Skills；vendor **85 文件、296,048 B**、root SHA-256 `70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8`
8. 清洁源码提交上 `node scripts/verify-package.mjs --prepack`：**95 固定 + 85 vendor = 180** 个打包成员，构建 **76** 个 JS/DTS 产物

定向套件：`model-contract` **7/7**；`client.test.mjs` **39/39**；`consumption.test.mjs` **26/26**；`native-executions` **11/11**；`native-execution-runtime` **16/16**；`collaboration-runtime` **21/21**。

### 精确制品

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.9.0.tgz` 保存在 `/tmp/dsh-0.9.0-artifact/`：**476,121 bytes**，sha256 `756f9d48f448266e80397a736afddda30301991c483d4695cce6528151a9beac`，**180 成员**（95 固定 + 85 vendor），源码提交 `708b277`，pnpm 11.8.0，npm 11.13.0，GNU tar 1.35。打包使用 `npm pack`；`package.json` 按本仓库 verifier 的既有规则仅去掉打包成员末尾一个 LF（源码 10,340 B -> 成员 10,339 B），其余字节不变。

精确验证命令：

```text
node scripts/verify-package.mjs --tarball /tmp/dsh-0.9.0-artifact/lmgatex-dsh-mattpocock-skills-0.9.0.tgz \
  --sha256-file /tmp/dsh-0.9.0-artifact/lmgatex-dsh-mattpocock-skills-0.9.0.tgz.sha256 \
  --size-file /tmp/dsh-0.9.0-artifact/lmgatex-dsh-mattpocock-skills-0.9.0.tgz.size \
  --source-commit-file /tmp/dsh-0.9.0-artifact/lmgatex-dsh-mattpocock-skills-0.9.0.tgz.source-commit \
  --pnpm-version-file /tmp/dsh-0.9.0-artifact/lmgatex-dsh-mattpocock-skills-0.9.0.tgz.pnpm-version
```

结果：source clean=true、commit 匹配、sha256/bytes/180 成员/模式/导出目标与 vendor 全部通过。`--prepack` 另行确认提交的 `lib/` 与同源码构建逐字节一致。

### 边界

- **binding 是声明式 header checkpoint**：`binding: confirmed` 只表示显式 header checkpoint 匹配 planned child/parent/requested cwd，不是实际初始/当前目录证明；reconcile 只修 binding，不补 assignment、不证明目录。0.9.0 没有新增实际 cwd 证明 seam。
- **coverage gap 是证据缺口**：迟到 end 只有在同一 runtime 仍保留 owner view 时才写 outcome；没有任何可信 owner view 时只报 native-executions coverage gap，不扫冷日志、不重试、不猜结果；这不是“已保存”。
- **已发布但未安装**：已 push `main` 与 annotated tag `v0.9.0`（tag 提交 `ccaac0d`，tag 对象 `33558f3`；其后 `main` 仅追加本记录）并创建 [GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.9.0)，上传 tgz、sha256、size、source-commit 与 pnpm-version；未执行 DSH install、Profile 编辑、服务重启或 GUI 变更，未 npm publish。
- **模型与接口面**：默认 7 固定 + 条件 audit，delegate 仅 opt-in 第八项；Remote 16；客户端 9 wire key；没有新增模型工具、Remote 方法、存储域或强绑定写入口。
- 完整记录见 [dist/verification-0.9.0.json](<../dist/verification-0.9.0.json>)。

## 0.10.0 插件模型工具输出减负（2026-11-04，源码/双轴/精确制品/下载通过；已发布/未安装）

范围与门禁以 [详细设计](<BOUNDED_TOOL_OUTPUTS.md>) 和 [阶段计划](<IMPLEMENTATION_PLAN.md#bounded-tool-outputs>) 为准。已实施插件 output Module、current-only 业务读取及 Host 模型 Adapter；内部完整读取/Remote、历史保留和业务 CAS 不以新 DTO 替换。以下是**已运行的源码证据，不是最终验收**，不沿用 0.9.0 或其他历史版本计数。

### 已观察到的有界结果

- [大历史回归](<../tests/bounded-output-scale.test.mjs>) 在合法、非持久 MemoryInstrumentStorage 中递增 CAS 构造 200 个旧版本：旧 Host 的真实 typed 结果 **44,119,587 B**，超出 65,536 B；当前相同业务状态的新 model 结果 **5,764 B**，小历史版本 **5,756 B**，只相差 8 B。完整内部读取仍为 44,119,587 B，没有删除历史。
- 同一测试实际运行 **300 次直接 typed execute + 300 次 SDK registry/pipeline**（不是合计 300），每通道最大 5,764 B、累计 **1,729,200 B**，合计 **600 次 / 3,458,400 B**；其中 10 次真实外层工具嵌套 record，公开 pre-execute 观察到正确 parent token 与 rootCallId，逐次 typed DTO 与实际 render JSON 相同。
- [历史模型回归](<../tests/bounded-model-history.test.mjs>) 构造 100 个带转义标识/大文本的真实 decision 历史行：第一页 **58 行 / 65,298 B**，两页完整恢复 100 行且无重漏；20 个大详情返回 20 个 stub、**22,779 B**，正文片段重建后与内部保留行的 canonical JSON/hash 相同；purge 后旧 locator 不复活正文，当前 100 项义务保留，assigned child 仍不能读取 coordinator history。
- [仅凭 record 恢复](<../tests/bounded-model-recovery.test.mjs>) **8/8 通过，0 skip**：不运行 preStep、不消费自动上下文，覆盖已知 T/S 与未知正数下界、pendingRelease 续页而不释放、hidden/OFF/focus 不丢义务、程序 native-stop、未物理验证的 worktree 观测，以及全关联票/creator/撤权边界。生产 postExecute hook 仍运行，不冒称没有生命周期代码参与。
- Host 严格构建、Client noEmit 与闭合构建已通过；Client **278,881 B / 8 个私有模块**，仅 React 与公共 UI primitives 外部请求。实际 scratch build 为 **80 个 JS/DTS**；[构建/包清单烟雾](<../tests/controls-package.test.mjs>)、[artifact 清单](<../tests/package-artifact.test.mjs>)、[scaffold](<../tests/scaffold.test.mjs>) 加大历史回归合跑 **23/23 通过，0 skip**。development 包烟雾不是冻结的 accepted archive。

### 完整源码回归与分阶段门禁

含验包器窄修复后的最终集成源码根套件（88 个文件；精确归档管理器文件后置）为 **1073 项：1067 pass、0 fail、6 skip、0 cancelled**；前一运行时修复源码 27fd924 的检查点为 1066/1060 pass/6 skip/0 fail，保留为独立历史。显式使用未修改的规范 SDK **0.2.2-alpha.2** 与兼容 SDK **0.2.1-alpha.1**；旧 SDK 公开 native 入口与仓库 pin 相符，22 个所需公开入口只读导入通过。6 个 skip 均为**缺少公共 UI-slots 的 native Client 激活场景**，不能当作通过或当前 GUI 的验证。先前缺源的 3 个可选 Git 场景已用现存只读源、仅允许本地 file transport 的隔离副本启用并通过；其中 source-ingestion 为 **12/12，0 skip**，验证 upstream v1.3.2 commit **d1478fcb140db0b93c0c8df17bcfd311844749d0** 及 85 份 vendor 文件字节与 Git modes，无网络 fetch、原 source/SDK 写或 vendor 重生成。已修正旧 76 产物断言与四个 Host fixture，并让带 query 的 HMR 源代际使用一致的显式 TypeScript 转译；实际 Loader 定向回归 **49/49，0 skip**，未修改生产兼容选择器。

[全工具集成回归](<../tests/bounded-model-tools.test.mjs>) **19/19，0 skip**，覆盖七固定工具、opt-in delegate 与独立 audit 的直接调用及真实 SDK 嵌套流水线，逐项 typed value 与 compact render 相同、parent/root 保留、64 KiB/8 KiB 限额；policy 36 个 workspace/defaults 完整重建、跨 caller/同标识不同种类的 Unicode 正文、window ignored/generation/replay、已提交/已接受效果的 projection fallback、capture 故障回执和 binding/observation 真实正文 roundtrip 均在实际模型入口验证。不是私有 formatter 自测或真实 LLM/PTC 执行器运行。

首轮固定基线/候选的独立 Standards 与 Spec 复审曾拦下五项缺陷，现已修复并有实际回归：current-only worktree 改走 immutable current index；正文解析/协作编码/最终 DTO 与权限复核位于同一 FIFO，过期 async-local permit 关闭；native 当前集合不继承 64 行展示上限，65 项可全部分页及直接定位；实时 cursor 包含 lane/nativeChildren/绑定依赖；capture outcome 以实际结果身份关联，提交修订不因 capture 失败消失，后续健康恢复不覆盖本次失败回执。worktree current 的合成长尾为 binding **22 旧版本 / full 2,413,414 B → current 848 B**、observation **62 旧版本 / 270,935 B → 795 B**，各 300 次热读复用同一 immutable current 对象；冷解析/验证仍可随历史增长。

固定候选 0fde053 的第二轮复核：**Standards 接受该 SHA 的源码（0 个 blocker、1 个非强制重复选择逻辑 heuristic）；Spec 仍拒绝（2 个新 P2）**。原五项问题已关闭，但绑定集合的 cleanupDue 实时依赖未进入 cursor cut，以及工作树回执将 current row revision 错称原操作 appliedRevision，均被独立实际复现；后续最小修复已完成真实 RED→GREEN 并进入上述完整回归：binding cut 绑定已计算的 key/cleanupDue 投影，双入口旧 cursor 在 child 消失后冲突，而无业务写、稳定续页和 durable body/hash 保持原义；worktree 回执及 projection fallback 的 appliedRevision=null 且原操作水位 coverage 不可得，保留当前 businessRevision/state，不把 update-a→update-b→重放 a 的 current revision 当旧 a 的原提交，也不再次写入。observation fresh/no-op 同样不伪造原提交。修复后的固定 clean-source **27fd924d474628eae30e79a9606976314f53ccf1** 已获得两位独立 reviewer 签收：**Standards：0 blocker、1 个非强制重复选择逻辑 heuristic；Spec：0 未闭合 finding，六项 Spec finding 全部关闭**。Spec 又独立只读重跑模型工具/历史/恢复/规模、model-output、instruments-current、worktree-current 七组 **55/55，0 fail/skip/cancel**，含全部 19 个真实模型工具测试和 600 次规模观测。Standards 不替代 Spec，源码签收也不替代精确包、远端发布或 GUI；正式制品正在发行 lane 独立验收，远端写仍待主代理收到全部制品 GREEN 后明确放行。fresh vendor 验证为 **85 文件 / 296,048 B**、beta/stable 各 **27** Skills、root SHA-256 **70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8**。纯字节压缩通过不替代语义、制品与发布验证。

发行 lane 在 clean-source **27fd924** 独立重跑源码 **1066/1060 pass/6 skip/0 fail**、严格构建、40 源模块与 80 lib 路径逐项清单和 prepack 均通过（80 build、99 fixed + 85 vendor = 184）。但首个正式候选 **500,162 B / SHA-256 53bfd050d64f95f19045bd3ecb94d89057cdfde57e2df29e81a1476469f8d7f2** 被 strict tarball 门禁拒绝，**不是 accepted archive，也未发布**：清单实际 10,481 B，验包器单边删 LF 后期待 10,480 B。只读逐项诊断确认 184 个成员的字节、类型和模式与源码完全一致；npm 11.13.0 保留原清单末尾 LF，没有重排 JSON 或丢 packageManager。旧候选与四个身份文件均封存只读且身份未变，不修补、不换文件冒称原制品通过。最小两文件验包修复已完成真实 RED→GREEN 并集成：真实 source 工厂→成员校验先命中 10480/10481；仅修长度后，公共 runTarball 的 source 保 LF 再命中解包正文 RED；最终两种合法形式均通过、同长度恶意正文仍拒绝。精确反馈 **9/9，0 skip**，包 artifact/scaffold/controls 三组 **29/29，0 skip**；主代理与发行 lane 分别完整重跑上列 **1073/1067 pass/6 skip/0 fail**。只有 root manifest 的两个经源码验证的长度和两种精确正文可接受；其他文件即便伪给 sourceSize 也不允许 +1，额外 LF/CRLF、内部换行、重排/minify、字段或 packageManager 变化仍拒绝。legacy canonical helper、所有路径/类型/模式/身份/清单规则保持，runtime/lib/Host/Remote/package/version/vendor 未改变。包含该修复的 clean-source **8ec081d0375231278e151890aae51434d07bddca** 后获 Standards（0 blocker、1 旧 optional）及 Spec（0 open、原六项均闭合、独立只读验包回归 5/5）重新签收；在新目录从该源码实际打出新候选，不沿用旧 source identity。初始被拒候选检查点未运行精确包矩阵；后续 S2 完整验收如下。这是远端写入前的验收检查点；实际发布与下载结果在下方单列，不把后续成功追记为早先已完成。未为本机安装插件，未修改当前 Profile/SDK、重启服务或清理旧 spill，也未 npm publish。内存 source fixture / 公开 SDK 管线证据不等于真实 LLM/PTC 执行器、GUI、物理资源、磁盘 spill、Node heap 泄漏或 O(1) 冷读取证明。

### S2 正式精确制品验收（制品源提交之后记录；已发布/下载回验通过）

- **唯一 accepted archive 的源码是 8ec081d0375231278e151890aae51434d07bddca**，不是后续文档记录提交；未来 annotated v0.10.0 必须指向该源码。发行 lane 在独立清洁 detached 树、私有 regular-disk HOME/DSH_HOME/TMPDIR/cache 中重建；没有改生产 SDK、Profile 或服务。
- 实际逐路径枚举 **40 源模块、80 JS/DTS**；strict Host、CLI 可执行位、Client noEmit 与闭合 client **278,881 B / 8 私有模块 / 2 externals** 通过。clean prepack 为 **99 fixed + 85 vendor = 184**；vendor **296,048 B / beta、stable 各 27**，root SHA-256 保持上列固定值。
- 从该清洁源码一次真实 npm 11.13.0 pack --ignore-scripts 构建的新归档为 **500,162 B**，SHA-256 **53bfd050d64f95f19045bd3ecb94d89057cdfde57e2df29e81a1476469f8d7f2**。payload 可复现地与旧被拒候选同 hash，但新 pack 及新 source-commit 身份独立，旧五原件仍封存；不是复制旧包、更改旧 sidecar 或追认旧候选。新五资产均只读，整个验收期间身份未变。
- 发行 lane strict --tarball 与主代理在自己清洁 S2/独立依赖、另一私有 regular-disk scratch 中的独立验包均通过：source/commit、SHA/size、**184 files / 0 directories / 0 symlinks**、类型/模式、所有 source/lib 字节、**19 导出/入口目标**与 vendor。清单本次保留原 **10,481 B**，source 完全相同；不是修包。
- 同一只读原件经 DSH_CONTROLS_TARBALL 与 DSH_CONTROLS_TARBALL_SHA256 校验后供完整 **89 文件 / 1086 项：1080 pass、0 fail、0 cancelled、6 skip** 使用。**PluginManager 13/13、0 skip**，含普通安装、跨进程真正启动与 child/header、bundle 开关/移除及合成 0.4.5/0.4.6 升级；两合成包、development 包与 synthetic TAR 仅为 fixture，不是 accepted archive。两 SDK roots 均显式提供且前后 manifest/native bytes 不变；12 个 pinned-source ingestion 全通过且原 source 不变。仅 6 个公共 UI-slots 缺失场景 skip，不能称 GUI 通过。
- 新五资产及旧被拒候选五资产在 prepack/tarball/完整矩阵前后身份均未变。Node **24.17.0**、pnpm **11.8.0**、npm **11.13.0**、GNU tar **1.35**。公开机器记录见 [verification-0.10.0.json](<../dist/verification-0.10.0.json>)。该制品验收检查点形成于远端写入前；主代理收到全部 GREEN 后明确放行，后续实际发布与下载结果如下。

### 已发布与下载回验（不等于安装或当前 GUI 生效）

- [GitHub Release v0.10.0](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.10.0)，ID **433201727**，实际发布时间 **2026-11-03T20:49:28Z（北京时间 2026-11-04 04:49:28）**；draft=false、prerelease=false。在重新核对旧 main、tag/Release 原先不存在与 ancestry 后，以非 force atomic push 发布。
- 新 annotated tag **v0.10.0**：对象 **e466c12885a7f7bda3333df7f8f161827843cd8d**，准确指向已签收制品源 **8ec081d0375231278e151890aae51434d07bddca**。发布时 main 为仅追加验收文档的 **b2456e97ddcafdd366deaf3243da440aad5dbbf4**；其后本结果仍仅作 docs/verification 补录，不移动 source/tag 或重包。原用户主检出的 local main 与未提交内容未被 reset 或覆盖。
- 上传且仅上传同一 accepted 归档及 SHA-256、size、source-commit、pnpm-version 五资产；GitHub API 的五项 digest、size/name/state 与原件一致。归档 **500,162 B / 53bfd050d64f95f19045bd3ecb94d89057cdfde57e2df29e81a1476469f8d7f2**，完整 source sidecar 为 **8ec081d0375231278e151890aae51434d07bddca**、pnpm **11.8.0**。公开五项资产 ID/摘要在机器记录中，不公开私有日志或机器路径。
- 在另一全新私有 regular-disk 下载目录获取恰好五资产，无 clobber，**5/5 与 accepted 原件逐字节相同**。发行 lane 保持清洁 S2，对下载原件及四 sidecar 再跑 strict tarball：**80 source/lib build、184 files / 0 directories / 0 symlinks、19 targets、vendor 85 / 296,048 B / root70a937…** 及所有 source/bytes/type/mode/exports 通过。accepted 五原件与旧 rejected 五原件身份均保持不变。主代理又独立核对远端 refs 和 GitHub API 的 tag/source、五资产 ID/size/digest、非 draft/prerelease 与实际 URL。
- **未为本机安装**：生产插件清单、Profile patch 与 SDK 清单的三项基线指纹保持不变；没有生产 Profile/SDK/GUI 写入、服务重启、spill 清理或 npm publish。隔离 headless Manager 测试不是本机部署，SDK typed/render/nested 合成验证不是实际 LLM/PTC runner、图形 GUI、RSS 或 heap leak 已治愈证明。隔离工作树与私有证据保留审计，不声称物理删除。

早先设计文档检查为 218 个本地链接目标、0 缺失；那是文档阶段结果，不充作修复验收。原始日志、机器路径与会话/业务标识只留在忽略目录，不作为公开发行资产。

## 0.8.0 制品验收（2026-11-04，隔离工作树；已发布/未安装）

本版把 `mattpocock_delegate` 从默认模型面移出，但保留实现：插件 Config 新增 `delegate`，默认 `false`；只有显式 `delegate: true` 才注册该工具。默认模型面为 **7 个固定工具 + 条件 `mattpocock_audit`**；opt-in 后为 8 个固定工具 + 条件 audit。客户端仍声明 9 个 wire key，用于 opt-in delegate 与历史卡片，不把它冒充默认注册。没有新增模型工具、Remote 方法、存储域或强绑定写入口；native `subagent`/`subagent_fork`/`send_message` + `mattpocock_assign` 路径不变。

源码提交：`dfe03220f70249f983bb5bb957677b35303ab349`（分支 `release-0.8.0-delegate-opt-in`，基于 `2cfa692`）。工作树是 `/home/dev/dev/isolated/0.8.0-delegate-opt-in/dsh-mattpocock-skills`；验证在独立的 detached clean-source 工作树 `/home/dev/dev/isolated/0.8.0-verify/dsh-mattpocock-skills` 中重新构建并运行，未修改主检出、其他工作树或 vendor。

### 构建、测试与包门禁

依次执行并通过：

1. `pnpm install --frozen-lockfile --ignore-scripts`（pnpm 11.8.0）
2. `pnpm exec tsc -p tsconfig.json`
3. `chmod 755 lib/compatibility/cli.js`
4. `pnpm exec tsc -p tsconfig.client.json --noEmit`
5. `node scripts/build-client.mjs --out lib/client.js --declaration`：**278,167 B**，8 个浏览器安全私有模块，外部请求仅 `@deepseek-ai/dsh-client-ui-primitives` 与 React
6. `DSH_CONTROLS_HOST_ROOT=/home/dev/.local/lib/node_modules/@deepseek-ai/dsh node --test tests/*.test.mjs`：**978 项：775 通过、0 失败、203 skip**
7. `node scripts/verify-vendor.mjs`：beta/stable 各 27 Skills；vendor **85 文件、296,048 bytes**、root SHA-256 `70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8`
8. 清洁源码提交上 `node scripts/verify-package.mjs --prepack`：**95 固定 + 85 vendor = 180** 个打包文件，构建 **76** 个 JS/DTS 产物

定向套件：`model-contract` **6/6**（默认 7 项且无 delegate；`delegate: true` 后注册；原 description/拒绝回归）；`client.test.mjs` **39/39**；`consumption.test.mjs` **24/24**；`native-executions` **9/9**；`native-execution-runtime` **8/8**。203 skip 仍是环境门禁/native host fixture，不是插件加载失败。

### 精确制品

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.8.0.tgz` 保存在 `/tmp/dsh-0.8.0-artifact/`：**468,578 bytes**，sha256 `d87b0aef6c354d2ddb2653c1122fc338bb13f4c586f4b724236be91b867bd311`，**180 成员**（95 固定 + 85 vendor），源码提交 `dfe0322`，pnpm 11.8.0，npm 11.13.0，GNU tar 1.35。打包使用 `npm pack`；`package.json` 仍保留 `packageManager`，并按本仓库 verifier 的既有规则仅去掉打包成员末尾一个 LF（源码仍保留恰好一个 LF），未改变其余成员、模式或导出。

精确验证命令：

```text
node scripts/verify-package.mjs --tarball /tmp/dsh-0.8.0-artifact/lmgatex-dsh-mattpocock-skills-0.8.0.tgz \
  --sha256-file /tmp/dsh-0.8.0-artifact/lmgatex-dsh-mattpocock-skills-0.8.0.tgz.sha256 \
  --size-file /tmp/dsh-0.8.0-artifact/lmgatex-dsh-mattpocock-skills-0.8.0.tgz.size \
  --source-commit-file /tmp/dsh-0.8.0-artifact/lmgatex-dsh-mattpocock-skills-0.8.0.tgz.source-commit \
  --pnpm-version-file /tmp/dsh-0.8.0-artifact/lmgatex-dsh-mattpocock-skills-0.8.0.tgz.pnpm-version
```

结果：source clean=true、commit 匹配、sha256/bytes/180 成员/模式/导出目标与 vendor 全部通过。`--prepack` 另行确认提交的 `lib/` 与同源码构建逐字节一致。

### 边界

- **没有安装**：未执行任何 DSH install、Profile 编辑、服务重启、GUI 变更或本机插件激活。
- **未 npm 发布、未本机安装**：已 push `main` 与 tag `v0.8.0`（指向 docs 验证提交 `3fa1d04`），并创建 [GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.8.0)；未 npm publish，未执行 DSH install、Profile 编辑、服务重启或 GUI 变更。
- **默认模型面**：7 固定 + 条件 audit；delegate 只在显式 `delegate: true` 时注册。客户端 9 个 wire key 仅保留呈现能力；Remote 仍是 16 个方法。
- 完整记录见 `dist/verification-0.8.0.json`。

## 0.7.1 制品验收（2026-11-03，隔离工作树；已发布/未安装）

本版完成方案 A 的 C 阶段：owner runtime document 增加 `nativeExecutions`（一行一个 native child session，严格解析、旧文档缺字段按空数组），从 `agent/created`、`subagent/start|end`、`agent/disposed` 幂等写入；快照仅向 coordinator 返回最近 64 行，附带读取时 `activity`、`observed` worktree 与 `inferred` lane；工作树观测行增加读取时 `nativeChildren`（`created-tree` / `initial-cwd`，均 `observed`）。不新增模型工具、Remote 方法、存储域或强绑定写入口；`mattpocock_delegate` 仍是唯一强绑定创建者，S/nativeStops/owner 通知保持。native execution 事实的写入与工作树观测一样遵循 `extensionEnabled` 门控：管理关闭时不新增/更新，已有行仍可读，重新启用后恢复。

源码提交：`b8fe19ef2c9f46c0a5a1b111243accd3bcfc0971`（分支 `release/0.7.1-native-observation`，基于 `196cbfe`；该提交修正了原生执行事实的 `extensionEnabled` 写入门控，取代此前 `af2cf6f` 的 0.7.1 制品记录）。工作树是 `/home/dev/dev/isolated/0.7.1-native-observation/dsh-mattpocock-skills`；验证未修改主检出、其他工作树或 vendor。发布记录：tag `v0.7.1` 指向 docs 验证提交 `770b0e7`（docs-only 收紧）；验收 tarball 的源提交仍是 `b8fe19e`；[GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.7.1)。

### 构建、测试与包门禁

依次执行并通过：

1. `pnpm install --frozen-lockfile --ignore-scripts`（pnpm 11.8.0）
2. `pnpm exec tsc -p tsconfig.json`
3. `chmod 755 lib/compatibility/cli.js`
4. `pnpm exec tsc -p tsconfig.client.json --noEmit`
5. `node scripts/build-client.mjs --out lib/client.js --declaration`：**278,167 B**，8 个浏览器安全私有模块，外部请求仅 `@deepseek-ai/dsh-client-ui-primitives` 与 React
6. `DSH_CONTROLS_HOST_ROOT=/home/dev/.local/lib/node_modules/@deepseek-ai/dsh node --test tests/*.test.mjs`：**977 项：774 通过、0 失败、203 skip**
7. `node scripts/verify-vendor.mjs`：beta/stable 各 27 Skills；vendor **85 文件、296,048 bytes**、root SHA-256 `70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8`
8. 清洁源码提交上 `node scripts/verify-package.mjs --prepack`：**95 固定 + 85 vendor = 180** 个打包文件，构建 **76** 个 JS/DTS 产物

新增/定向套件：`native-executions` 模块 **9/9**；`native-execution-runtime` **8/8**（含重复事件/热重载不增行、disposed 无 end、精确 cwd 关联、nativeChildren、delegate inferred lane、coordinator-only、S/nativeStops/通知回归、工具/Remote 数量不变，以及管理关闭时新增写入被抑制、已有行可读、重新启用后恢复；独立探针另行确认关闭期间的更新边也不写入，该边未单独列入这 8 个测试）；`client.test.mjs` **39/39**（含窗口与观测面板展示）；`consumption.test.mjs` **24/24**（含 native-executions 类别、协议行与 locator）；native-execution history capture 由 `native-execution-runtime` 覆盖。203 skip 仍是环境门禁/native host fixture，不是插件加载失败。

### 精确制品

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.7.1.tgz` 保存在 `/tmp/dsh-0.7.1-artifact/`：**471,954 bytes**，sha256 `326a4343794609baae07b36108b2096e4cc8a6633d11d127f4caded44ee1ed70`，**180 成员**（95 固定 + 85 vendor），源码提交 `b8fe19e`，pnpm 11.8.0，GNU tar 1.35。身份记录为只读；制品在验证后未再改动。旧 `af2cf6f` 制品/记录已被本制品取代，不再作为 0.7.1 验收依据。

精确验证命令：

```text
node scripts/verify-package.mjs --tarball /tmp/dsh-0.7.1-artifact/lmgatex-dsh-mattpocock-skills-0.7.1.tgz \
  --sha256-file /tmp/dsh-0.7.1-artifact/lmgatex-dsh-mattpocock-skills-0.7.1.tgz.sha256 \
  --size-file /tmp/dsh-0.7.1-artifact/lmgatex-dsh-mattpocock-skills-0.7.1.tgz.size \
  --source-commit-file /tmp/dsh-0.7.1-artifact/lmgatex-dsh-mattpocock-skills-0.7.1.tgz.source-commit \
  --pnpm-version-file /tmp/dsh-0.7.1-artifact/lmgatex-dsh-mattpocock-skills-0.7.1.tgz.pnpm-version
```

结果：source clean=true、commit 匹配、sha256/bytes/180 成员/模式/导出目标与 vendor 全部通过。`--prepack` 另行确认提交的 `lib/` 与同源码构建逐字节一致。

### 边界

- **没有安装**：未执行任何 DSH install、Profile 编辑、服务重启、GUI 变更或本机插件激活。
- **未 npm 发布、未本机安装**：已 push `main` 与 tag `v0.7.1`，并创建 [GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.7.1)；未 npm publish，未执行 DSH install、Profile 编辑、服务重启或 GUI 变更。
- **C 已完成且不改变既有路径**：写入门控遵循 `extensionEnabled`（关闭时不新增/更新、已有行可读）；观察写失败只产生 health/unknown，不影响 native 事件、S、nativeStops、通知或工作树 binding；没有 `registerIntent/confirm` 或 `worktrees_*` 写入，binding 行数/字段不变。
- 工具面仍是 **8 固定 + 条件 `mattpocock_audit`**（客户端 9 个 wire key），Remote 仍是 16 个方法；`mattpocock_worktree` 描述只补充读取时 `nativeChildren` 的 observed 语义。

完整记录见 `dist/verification-0.7.1.json`。

## 0.7.0 制品验收（2026-11-03）

本版从 0.7.0 模型面移除 `mattpocock_execute` 及其 `executeManaged`/`executeNative` 路径，普通无绑定 lane 使用宿主原生 `subagent`/`subagent_fork`/`send_message`；`mattpocock_delegate` 定位为绑定式创建，准备的工作树作为初始 cwd，持久意图、实际 header 核对、binding（task/ticketIds）与 assign 保持。固定模型工具面为 **8 个固定工具 + 条件 `mattpocock_audit`**（客户端 9 个 wire key）。C（原生观察的读取时关联/账本补齐）明确未实施，仍待后续。

源码提交：`d2dd86ee5369b8d8efb4615edd937b27b95a28ab`（分支 `release/0.7.0-native-binding-first`）。验证在隔离工作树内完成，未修改主检出或 DSH Profile。发布记录：tag `v0.7.0` 指向 docs 验证提交 `ea08bdd`；验收 tarball 的源提交仍是 `d2dd86e`。

### 构建、测试与包门禁

依次执行并通过：

1. `pnpm install --frozen-lockfile --ignore-scripts`（pnpm 11.8.0）
2. `pnpm exec tsc -p tsconfig.json`
3. `chmod 755 lib/compatibility/cli.js`
4. `pnpm exec tsc -p tsconfig.client.json --noEmit`
5. `node scripts/build-client.mjs --out lib/client.js --declaration`：**275,486 B**，8 个浏览器安全私有模块，外部请求仅 `@deepseek-ai/dsh-client-ui-primitives` 与 React
6. `DSH_CONTROLS_HOST_ROOT=/home/dev/.local/lib/node_modules/@deepseek-ai/dsh node --test tests/*.test.mjs`：**958 项：755 通过、0 失败、203 skip**
7. `node scripts/verify-vendor.mjs`：beta/stable 各 27 Skills；vendor **85 文件、296,048 bytes**、root SHA-256 `70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8`
8. 清洁源码提交上 `node scripts/verify-package.mjs --prepack`：**93 固定 + 85 vendor = 178** 个打包文件，构建 74 个 JS/DTS 产物

定向套件：客户端 **122 项：116 通过、0 失败、6 skip**（native activation/loader 环境门禁）；Host **37/37**。203 skip 全部是环境门禁/native host fixture（包括缺少 `@deepseek-ai/dsh-client-ui-slots` 的 activation 用例），不是插件加载失败。测试覆盖 native `subagent` + `mattpocock_assign` 单 child、native send 不重复、PTC 嵌套原生派发与状态注入、delegate prepared worktree 的 requested/actual cwd + ticketIds binding 与实际 assign、原生路径不写强 binding，以及移除 execute 后的 S/nativeStops/owner 通知。

### 精确制品

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.7.0.tgz` 保存在 `/tmp/dsh-0.7.0-artifact/`：**463,589 bytes**，sha256 `cf4b87d8e1089f7a4437559e22646e15c0f045767e7d47eec2186f31bc0a3ea1`，**178 成员**（93 固定 + 85 vendor），源码提交 `d2dd86e`，pnpm 11.8.0，GNU tar 1.35。身份记录按设计为只读；制品在验证后未再改动。

精确验证命令：

```text
node scripts/verify-package.mjs --tarball /tmp/dsh-0.7.0-artifact/lmgatex-dsh-mattpocock-skills-0.7.0.tgz \
  --sha256-file /tmp/dsh-0.7.0-artifact/sha256.txt --size-file /tmp/dsh-0.7.0-artifact/size.txt \
  --source-commit-file /tmp/dsh-0.7.0-artifact/source-commit.txt --pnpm-version-file /tmp/dsh-0.7.0-artifact/pnpm-version.txt
```

结果：source clean=true、commit 匹配、sha256/bytes/178 成员/模式/导出目标与 vendor 全部通过。`runTarball` 本身不导入或执行 controls 入口；独立验证另将验收 tarball 解包后的 `lib/controls/index.js` 作为模块导入，确认 `resolvePolicy`、`WorkspaceControls`、`SessionInstruments` 可加载（解包目录没有 `node_modules`），这是独立 smoke，不是 `runTarball` 的内置步骤。

验收 tarball 的独立 controls smoke 命令（在 `/tmp/dsh-0.7.0-smoke`，不影响制品）：

```text
rm -rf /tmp/dsh-0.7.0-smoke && mkdir -p /tmp/dsh-0.7.0-smoke
tar --extract --gzip --file /tmp/dsh-0.7.0-artifact/lmgatex-dsh-mattpocock-skills-0.7.0.tgz --directory /tmp/dsh-0.7.0-smoke --no-same-owner --no-same-permissions
node --input-type=module -e "const m = await import('/tmp/dsh-0.7.0-smoke/package/lib/controls/index.js'); console.log(typeof m.resolvePolicy, typeof m.WorkspaceControls, typeof m.SessionInstruments)"
```

结果为 `function function function`，解包目录没有 `node_modules`。

过程说明：普通 `pnpm pack --pack-destination /tmp/dsh-0.7.0-artifact` 经 pnpm 11.8.0 manifest obfuscation 会删除 `packageManager`，与提交的 `package.json` 字节不一致，verifier 正确拒绝；随后以 `pnpm pack --skip-manifest-obfuscation --pack-destination /tmp/dsh-0.7.0-artifact` 在同一源码提交重新生成并验证，这也是仓库开发制品测试使用的命令。失败的那次制品未被当作验收制品，验证后的验收制品未再改动。

### 边界

- **没有安装**：未执行任何 DSH install、Profile 编辑、服务重启、GUI 变更或本机插件激活。
- **未 npm 发布、未本机安装**：已 push `main` 与 tag `v0.7.0`，并创建 [GitHub Release](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.7.0)；未 npm publish，未执行 DSH install、Profile 编辑、服务重启或 GUI 变更。
- **C 未完成**：本轮没有新增 native-observation 存储/账本，也没有声称 C 已完成；现有原生生命周期观测、nativeStops、S、工作树观测与 history 行为保持。

完整记录见 `dist/verification-0.7.0.json`；发布页为 [v0.7.0](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.7.0)。

## 0.6.0 制品验收（2026-11-01）

本版新增仪器工具卡原生呈现：使用 DSH 公开 baseline `ui-primitives` 的 `DisclosureRow`、`CodeBlock`、`JsonBlock` 和 `Button`，默认折叠，展开体上限 360px；标题与 action/target 保留英文 wire 值，原始记录二级折叠。未使用仅 0.2.2 存在的 `headerAccessory`；vendor、Skills provider、Host 运行时、通道语义和 `engines.dsh` 未改。

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.6.0.tgz`（**463,605** bytes，sha256 `96875746fb75584a4005d4604b577b6fc4460b0c53e18718360300a19eafe1ff`，**178** 成员，源提交 `7dc3279`）通过 `--prepack` 与精确 tarball 验证；固定清单 **93 + 85 vendor = 178**，构建 **74** 个 JS/DTS 产物，Client **275,623 B**。规范宿主 `0.2.2-alpha.2` 上的全量套件 **967 项：764 通过、0 失败、203 skip**；定向客户端套件 **122 项：116 通过、0 失败、6 skip**。skip 是环境门禁/native host fixture（包括缺少 `@deepseek-ai/dsh-client-ui-slots` 的 activation 用例），不是插件加载失败。

本轮未运行双宿主、无宿主根、隔离 headless 安装/挂载、真实模型试验或图形浏览器验收，也未把制品安装到本机 DSH/Profile。完整记录见 `dist/verification-0.6.0.json`。

## 0.5.1 制品验收（2026-10-31）

本版只更新来源：distribution `v0.3.1` / 上游 Skills `v1.3.2`（commit `d1478fc`）。promoted 集合仍为 27 个 Skills，stable/beta 成员不变；vendor **85 文件、296,048 bytes**，root SHA-256 `70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8`。16 个 promoted Skill 的 19 个文件更新，运行时、通道语义、provider 和 `engines.dsh` 均未改。

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.5.1.tgz`（**460,167** bytes，sha256 `47746b28622bdc144fcde4856142a4c2bed63d24fe2b373fbc77b099c8bf1f0e`，**178** 成员，源提交 `681ecb3`）通过 `--prepack` 与精确 tarball 验证；固定清单 **93 + 85 vendor = 178**，构建 **74** 个 JS/DTS 产物，Client **261,016 B**。规范宿主 `0.2.2-alpha.2` 上的全量套件 **964 项：764 通过、0 失败、200 skip**。

本轮未运行双宿主、无宿主根、隔离 headless 安装/挂载或真实模型试验，也未把制品安装到本机 Profile。完整记录见 `dist/verification-0.5.1.json`。

## 0.5.0 制品验收（2026-10-31）

本版新增可选交付监督：独立工作区配置、内存观察台账、可选只读审计工具、持久化 dry-run episode、事件驱动定期/嫌疑检查、可选 reviewer 路由与 fail-closed、每小时/每日/token 预算、票级 attribution、研究/评审标记和右栏/设置页只读历史。默认关闭；没有安装、激活或发布到本机。

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.5.0.tgz`（**450,738** bytes，sha256 `202514c0d6ee395ded3050bfe2d87a82c4af540ae5e302eac2a3f5ee4a5ac315`，**178** 成员，源提交 `f3fe67f`）通过 `--prepack` 与精确 tarball 验证；固定清单 **93 + 85 vendor = 178**，构建 **74** 个 JS/DTS 产物，Client **261,016 B**。规范宿主上的全量套件 **964 项：764 通过、0 失败、200 skip**；包策略测试 **21/21**。

本轮未运行双宿主、无宿主根、隔离 headless 安装/挂载或真实模型试验，也未把制品安装到本机 Profile。完整记录见 `dist/verification-0.5.0.json`。

## 0.4.39 制品验收（2026-10-29）

本版适配 DSH `0.2.2-alpha.2` 的工具执行拆分：`mattpocock_execute` 的受管原生嵌套调用在具备 executor selection 的宿主上改走公开 `@deepseek-ai/dsh-tools/pipeline` 的 `prepare → dispatch → complete`，保留原调用的 parent token、policy、guard 与 post-execute；旧宿主仍保留单调用回退。Skill provider、vendor 字节、通道语义与 `engines.dsh` 未改。

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.39.tgz`（**428,735** bytes，sha256 `0732000b065824fdd685943dffe0b5674b404fd24adc70ad626de9965cdca1e2`，172 成员，源提交 `bbc0bf3`）经精确 tarball 验证与同一源提交的 disposable e2e pack 通过：规范宿主 `0.2.2-alpha.2` 下 944 用例 **744 通过／0 失败**（200 skip）、双宿主 970 中 **964 通过／0 失败／6 skip**、无宿主根 944 中 **649 通过／295 跳过／0 失败**；`0.2.1-rc.3` 回归同为 944／744／0／200。隔离门禁在 **0.2.2-alpha.2 与 0.2.1-alpha.1** 两个真实宿主上各自从私有源码快照安装、headless 挂载，两频道各 **27** 个 Skill，`checkoutTarballReportsByteIdentical` 为 true，未调用模型、未起 Web、未用自定义客户端。构建模块 68、固定文件 87、vendor 85、Client **212,412 B**。本轮未重跑六宿主隔离与 14 原生＋13 管理器的同归档矩阵，也未把制品安装到本机 Profile。

完整记录见 `dist/verification-0.4.39.json`。

## 0.4.38 制品验收（2026-10-24）

[输入摘要](<../src/client.ts>) 现在按最近活动排序：票总数与 T/S 固定在顶部；工作流行按工作流定义或任一票的最新修订倒序，右侧详情入口开启时最多展开两个工作流，其余显示为一行可点击的「其余 N 个工作流 · 查看详情」。右侧入口关闭时不折叠，避免摘要把行变成不可达。没有票的工作流只显示「暂无票」，不铺开全零状态计数。折叠不删除记录、不改变状态定义、计数、权限或 T/S 语义。

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.38.tgz`（**427,749** bytes，sha256 `217749468a4764b17be220749cc52dca32d350d19c6d7d20bcad91f63d5ad3dc`，172 成员，源提交 `5ef9069`）经精确 tarball 验证与同一源提交的 disposable e2e pack 通过：`0.2.1-rc.2` 下 944 用例 **744 通过／0 失败**（200 skip）、双宿主 970 中 **964 通过／0 失败／6 skip**、无宿主根 944 中 **649 通过／295 跳过／0 失败**。rc.2 隔离门禁在 headless profile 上从私有快照安装同一归档，两频道各 **27** 个 Skill，`checkoutTarballReportsByteIdentical` 为 true，未调用模型、未起 Web、未用自定义客户端。构建模块 68、固定文件 87、vendor 85、Client **212,412 B**。InputSummary 真实 React DOM 回归 **29／29**，其中新增两条覆盖活动倒序、两行上限、显式详情点击、无票压缩及详情入口关闭时不折叠。本轮未重跑六宿主隔离与 14 原生＋13 管理器的同归档矩阵。

完整记录见 `dist/verification-0.4.38.json`。

## 0.4.37 后续优化：直接摘要、集中调度与 owner 级失效（2026-10-21）

本节是后续阶段，不替代下节已经完成的第一阶段记录。契约见[摘要读取设计](<SUMMARY_READS.md>)；源码、发行制品、Profile 安装、SDK 修改和服务重启分别核验。

- [instrument summary](<../src/controls/instruments.ts>) 从同一已验证不可变文档派生专用 current-only decision index，只保存计数与授权所需字段；不会先构造 history 再裁剪。保留 all-ticket assignment、ticketless creator、viewer 私有修订、OFF／hidden／read 不消除义务及 source uncertain latch。无新持久格式或异步摘要副表。
- [Remote](<../src/controls/remote-contract.ts>) 新增共享严格 request/result codec 与真实 AbortSignal 通道：每批 1–32 个唯一 session、版本只作传输 hint、结果逐项 current／unchanged／unavailable，总响应 256 KiB 上限。records:null 必须明确 records-unknown；有 records 不允许同时声称 records-unknown。DTO 不包含业务正文、历史、完整授权表、窗口／原生 S 或资源健康。
- [Runtime](<../src/runtime.ts>) 对每项重新鉴权并进入既有 permission FIFO，已知 version 不能绕过撤权。只读 controls association，不 ensure 陌生 cold session，不把列表导航保留为 native runtime handle；摘要不读窗口／资源、运行 Git、扫描工作树日志、捕获 history 或确认通知。每项之间让出 FIFO 给已经入队的写入，不把 32 项批次当作一个长事务。完整详情与模型消费的持久化 frontier 保留。
- [Client](<../src/client.ts>) 每 app 一个 summary 调度器，至多两批真实 pending RPC、一个 summary timer；共享同 session、逐项 generation fence、末个相关 holder 才取消整批、matching unchanged 复用、5／10／20／40／60 秒错误退避、hidden 至少 30 秒与一次 foreground 恢复。另有一个根级 policy 30 秒／hidden 60 秒恢复轮询，以发现另一客户端重新开显示；这些不冒称是跨 browser 的全局共享 timer。
- Badge／SourceCard 只持轻量摘要；Header／Input 为外层轻量显示 gate，仅显示时挂载完整观察子组件，原丰富内容不缩水；显式详情／settings inspection 保留完整读。完整 observer 的 lazy session 路由 handle 避免 render→effect／LRU 后悬空引用；holder 或 subscription 活跃时不可驱逐，零活跃后只回收最多 64 个闲置元数据、60 秒惰性 TTL，不涉及业务历史保留。Mounted row 不等于 viewport-visible；没有宿主 DOM 猜测。
- [owner freshness](<../src/controls/refresh-gate.ts>) 与 Runtime CAS 只失效／捕获实际变化的 instance，包括被移除行的旧 owner；开始排队和效果 settlement 都标记，防止早先仍在读身份的请求把 pre-commit 数据认证成新缓存。全局 policy／grant 仍全局失效；scoped epoch 元数据有界，淘汰时保守全局失效，不因忘记旧水位放过旧读。两个公开回归先 RED，分别锁普通业务写、operator 通知 bookkeeping 不重建另一 owner 热视图。

### 实测：当前条目固定、历史增长

[正式性能回归](<../tests/summary-performance.test.mjs>) 通过真实 Domain InstrumentStorage／VersionedStorage adapter 与稳定内存 table，固定 1 workflow＋1 当前 decision；每档 current／unchanged 各 50 次。以下是一次隔离机械测量，JSON 是 facade payload，不含 RPC envelope、压缩或 browser decode；不是现场网络或整机 retained heap 数据。

| 旧 decision 版本 | 完整 Runtime JSON | current summary | unchanged | current 热 p50／p95 | unchanged 热 p50／p95 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 5,899 B | 722 B | 129 B | 0.9220／2.0271 ms | 1.1072／1.3044 ms |
| 30 | 41,327 B | 723 B | 129 B | 0.8386／1.0739 ms | 1.1144／1.2937 ms |
| 3,000 | 3,594,073 B | 725 B | 129 B | 0.9143／1.1815 ms | 0.9115／1.3803 ms |

每档 100 次热读取仍发生 100 次 Domain source freshness 检查、0 instrument 写入；已知 version 时源失败也返回 records:null＋unknown，恢复后正确 current。冷成本单列：3,000 旧版本时 Domain hydrate／validate **103.82 ms**，随后首次 Runtime summary（首次 load parse／current index）**73.60 ms**；独立 full fixture 的首次完整 readSession（含 history capture）**845.89 ms**。这些证据不承诺冷读取 O(1)、磁盘 I/O 已优化或 index 每次只运行固定次数；没有默认运行 30k，也不以此宣称现场 OOM 已归因／解决。

公开 storage gate 证明保留 FIFO 仍有 HOL：先入完整读被窗口 source gate 阻塞时，后续摘要 sourceChecks=0；释放后才变为 1。一次样本外层鉴权完成→FIFO 内首次公共鉴权标记等待 **2.1052 ms**，标记→facade 返回 **0.8359 ms**，总 **2.9812 ms**。这是公开可观测区间，含 continuation／微任务，不冒称私有 enqueue 精确计时或纯 CPU；本轮没有擅自改成跨 owner 并行写队列。

### 实测：当前事项数与模型消费路径

同一[性能回归](<../tests/summary-performance.test.mjs>) 另将旧历史固定为 0、当前 decision 行数设为 **1／100／1,000**：current payload 为 **722／726／728 B**，unchanged 均 **129 B**；每档 50＋50 次热读取仍有 100 次 source 检查、0 instrument 写入。一次样本 current 热 p50／p95 为 0.7815／1.0575、0.7992／1.0043、0.7981／1.0447 ms；冷 Domain hydrate 为 0.2184／2.4569／34.2616 ms。CPU 可以随 current rows 增长，不根据噪声级计时差异宣称 O(1)。

消费路径以真实 RuntimeFacade.preStep＋Domain adapter、受控 native 端口衡量，每档 50 个预热样本，无真实模型调用：0 个并发摘要客户端时 step p50／p95 **0.4431／0.5971 ms**；同时两个独立 summary RPC 时 step **0.7735／0.8677 ms**，三请求整轮 **1.9722／2.2736 ms**。每份消费正文约 9 KB，正式断言完整 pending 用户义务与原始 agent 作者保留；热 prepared view 可直接复用，不一定进入 FIFO，基线 sourceChecks=0，双客户端样本实际 summary sourceChecks=100。合成 step key 仅用于交付去重测试，不是实际 turn／S 收据。

另在 source 与完整 snapshot 均预热后，仅 Date 测试时钟前进 2,001 ms 跨既有 freshness 窗口，先让 summary 持有公共 InstrumentStorage.read gate，再提交需要刷新的 preStep。门控期 step 未到公共 source-entry、Domain get=0；放行后 get=2 且完整义务／作者保留。一次样本确定阻塞下界 **11.1710 ms**、step→首次 source-entry **12.3340 ms**、随后→返回 **3.1001 ms**、总 **15.4341 ms**。这些是公开区间与人工门控，不是 live 模型延迟预测，也再次确认 HOL 没有消失。

### 实测：mounted 摘要 holder 与双客户端

[闭合 Client bundle 回归](<../tests/client-summary-scheduler.test.mjs>) 使用最终合法 typed summary／RemoteResult 测试 wire；不是手写极小 DTO 草图。每 app、同一调度轮次的实测如下，双独立 VM／app 各自同值，总 RPC／bytes 翻倍。

| 每 app holders | 启动 RPC | 启动 request／response JSON | 每 5 秒 unchanged RPC | 稳定 request／response JSON |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0 | 0／0 B | 0 | 0／0 B |
| 20 | 1 | 404／13,710 B | 1 | 1,944／2,380 B |
| 150 | 5 | 3,110／103,210 B | 5 | 14,660／17,890 B |
| 300 | 10 | 6,330／206,860 B | 10 | 29,430／35,890 B |

非空时峰值 pending≤2、一个 summary timer，空时无 timer。此表只含 summary，不含根 policy、显式 full detail，也不代表真实 GUI 同时挂载了相同数量。回归另锁不合作的超时 transport 仍计入两并发上限、忽略 abort 的迟到结果、部分 release、重复 foreground、错误恢复与强刷尾部公平性。[真实 React DOM](<../tests/client-settings-dom.test.mjs>) 覆盖隐藏 header/input 零 full entry、同时显示共享一次完整读、再次隐藏释放，以及本 session display=false 停读后根 policy revision 恢复、unknown 不显示为 0。

### 独立复核：Standards

该轴确认的 2 项 P2（刷新期间超时仍保留 stale-ready、部分刷新后最后相关 holder release 未取消）均已在正式 RED→GREEN 后独立关闭，无遗留可行动标准问题或 Fowler 判断型建议。最终源码重新核对 hold-lifetime 字段／捕获／附着关系，独立 **32／32** closed-bundle 测试通过；混合 A/B 回归还证明重新取得 A 的新租约不受旧 error／deadline 影响，而持续持有的 B 仍正确收到自己的失败，物理请求直到 settlement 才离开预算。

### 独立复核：Spec

该轴确认的 2 项 P2（superseded／last-relevant 请求取消、旧租约结果跨 release→reacquire）均已独立复现、补正式 RED→GREEN 并关闭，无遗留 Spec 缺口或范围扩张。最终同样独立 **32／32** 通过；取消使用统一 current-member 判定，错误／deadline 按同一 hold-lifetime 附着关系，成功另受 generation fence 保护，不能以修正超时为由污染新 holder 或提前释放不合作 transport 的物理并发槽。

两轴最终核对同一 production diff SHA-256：

`181af9240b8c24210526678230d8e546aeeafed96672ed76b773d7b10f94127d`

以上是彼此独立的评审轴，不合并成一个优先级排行，也不是 live GUI／模型／S 程序执行认证。Standards 2 项已关闭、Spec 2 项已关闭，两轴最严重历史项均为 P2，最终各 0 个 open。

### 最终统一门禁

Node 24.17.0／pnpm 11.8.0，主检出严格 Host 构建、独立 Client noEmit、最终闭合浏览器 bundle 与 entry declaration 均通过（编译堆显式 8GB）。最终 Client **209,378 B、6 个私有 browser-safe 模块，React 为唯一 external**；生成文件不是安装位置，未依赖 HMR 自动更新承诺。

后续新增 **64 项**正式回归（core summary 9、Client scheduler 32、DOM 2、Runtime summary 7、共享 codec 4、scoped freshness 3、跨 owner cache 2、实际 Remote 1、性能 4）。修正新增开发包 smoke 中的同名局部变量后，最终完整根套件重新运行：**942 项，742 通过、0 失败、200 个环境门禁用例明确跳过**，**81.80 秒**；双宿主（rc.2＋alpha.1）**968 项，962 通过、0 失败、6 跳过**，无宿主根 **942 项，647 通过、0 失败、295 跳过**。中途未完成／失败的运行不计成功，跳过项不冒称实际宿主／GUI／模型认证。

[开发制品验证](<../tests/controls-package.test.mjs>) 另行 **2／2** 通过（11.63 秒），最终根套件也再次通过这两项：独立 scratch build 的 **68 个 JS／声明文件**逐字节匹配当前产物；真实 pnpm pack 的 **87 固定＋85 vendor＝172 文件**精确清单、模式、字节、导出目标及解包后无依赖 controls 行为通过，包含新 readSummary 与 request/result parser 的 smoke。vendor **85 文件／279,662 B**、beta／stable 各 27 skills 与原有摘要未改变，发版包版本为 0.4.37；包／兼容配置与 lockfile 未改。

两个本轮实现工作树在补丁整合、源／测试逐字节比较和子代理退出后已实际删除，并登记 observation cleaned；原有其它工作树不动。安装目录的 client／runtime／host 三个 SHA-256 与本轮前一致。改动纳入清洁提交 `3b542b5`，并完成一次构建的正式 tarball、精确成员／字节和 `0.2.1-rc.2` 隔离门禁；源码审查后的 production diff 哈希未变；开发包验证不替代清洁提交身份的正式发行 prepack／tarball 门禁，也不宣称完成六宿主安装矩阵、实 GUI／真实模型／OOM 因果认证。

## 0.4.37 制品验收（2026-10-21）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.37.tgz`（**426853** bytes，sha256 `a55f036000e08402edcfae71a00c0333ea3a2af3776da8f6561aba13bfc46f6c`，172 成员，源提交 `3b542b5`）经精确 tarball 验证与同一源提交的 disposable e2e pack 通过：`0.2.1-rc.2` 下 942 用例 **742 通过／0 失败**（200 skip）、双宿主 968 中 **962 通过／0 失败／6 skip**、无宿主根 942 中 **647 通过／295 跳过／0 失败**。rc.2 隔离门禁在 headless profile 上从私有快照安装同一归档，两频道各 **27** 个 Skill，`checkoutTarballReportsByteIdentical` 为 true，未调用模型、未起 Web、未用自定义客户端。构建模块 68、固定文件 87、vendor 85、Client **209,378 B**。本轮未重跑六宿主隔离与 14 原生＋13 管理器的同归档矩阵；精确归档、隔离门禁及版本测试已覆盖本次发行差异。

完整记录见 `dist/verification-0.4.37.json`。

## 未发布源码修复：空回放缓存失效与原生目录契约（2026-10-21，基于 0.4.36）

Runtime 的 worktree observation replay 不再在每次 Promise resolve 时无条件使投影失效；只有新补登记事实、异步核验提交或 replay 健康变化才推进失效水位。已开始／已完成／空 replay 不把只读查询变成新变化。后台核验即使晚于首读完成，也必须使下一次读取看见检查结果；replay 失败按 owner instance 呈现 unknown，先核对 child 归属再读取它的日志，不能把另一 owner 的失败带入本实例。既有 2 秒刷新窗口、效果排序、消费持久化 frontier 与业务义务保留不变。

[Host adapter](<../src/host.ts>) 分别使用公开的 SubagentCatalogEntry 与 SubagentDescendantListEntry 类型：listChildren 的普通行没有 kind/activity，在 adapter 直接归一化；unknown mode 表达 unsupported，畸形输入表达 invalid coverage gap，不把可读 running 下界改成已知零。双方法宿主仅调用直接目录，拒绝／超时不改走整树；本次保留既有仅 listDescendants 宿主的兼容分支及其原有成本，不扩大该支持面。

新增 16 项正式回归：[投影缓存](<../tests/runtime-projection-cache.test.mjs>) 3 项、[回放管线](<../tests/worktree-observation-runtime.test.mjs>)新增 3 项、[原生目录形状](<../tests/native-catalog-shape.test.mjs>) 10 项。原缺陷与延迟核验写失败均经过 RED→GREEN；目录覆盖普通 direct、unknown／畸形、external／cold、live status／depth、空目录、诊断／拒绝、预算／冷却／迟到恢复与旧结果不可覆盖新发布。

机械验证（Node 24.17.0、pnpm 11.8.0，规范宿主根，测试并发 2）：全根套件 **878 项，678 通过、0 失败、200 个环境门禁用例明确跳过**，75.85 秒；新增回归全部运行。原两项失败探针现均通过：相邻未变投影额外 business storage read 为 0、复用同一冻结快照；合法直接目录 known=true、running=1、reason=null。独立 Standards 定向复跑 24／24；Spec 复核发现的核验写失败缺口已补正式 RED→GREEN 并复核关闭，最终两轴无遗留阻塞项。

Host 严格构建与 Client noEmit／闭合浏览器图检查通过；68 个 JS／声明产物与独立 scratch build 字节一致。另行复跑[开发制品回归](<../tests/controls-package.test.mjs>) **2／2**：真实 pnpm pack 精确 **87 固定 + 85 vendor = 172** 个文件、逐文件字节／模式／导出目标与解包后 controls 行为通过。不可变 vendor 85 文件／279662 bytes、原有摘要和兼容选择器均未改变。构建使用显式 8GB 编译堆；隔离 lane 的默认约 4GB noEmit 曾 OOM，不计为通过，最终 strict 构建以主检出的成功结果为准。

本节只记录未提交源码与开发制品验证，不代替要求清洁提交身份的正式发行 prepack／tarball 门禁，也不声称完成六宿主安装矩阵或 GUI／真实模型验收；当前安装包、版本、共享 SDK 和 Profile 未更新，未安装、发布或重启服务。临时实现工作树已在 patch 完整集成后清理。轻量 summary、集中轮询、observer 回收、owner 级队列及 OOM 归因实验不在这次修复范围，不把本次结果扩张为已解决 4GB OOM。

## 源码改动：worktree 动作拒绝回显（2026-10-18，0.4.36）

`mattpocock_worktree` 的工具说明改成显式 JSON 联合形状，并明确 `action` 必须在 `request` 顶层。未知 action 的拒绝现在回显收到的 action（缺失时为 `no action`）和 `request` 的实际 keys，再列出 `read`／`update`／`update-observation`／`reconcile` 四种期望形状；不再只给一句没有输入上下文的 `action required`。新增 [model-contract](<../tests/model-contract.test.mjs>) 回归：错误 action 必须回显 `action` 与 keys，`{"update-observation": {...}}` 这种嵌套形状必须报告 `no action` 与实际 key。全根套件 862 项 **662 通过／0 失败／200 跳过**（`0.2.1-rc.2`，Node 24.17.0）、双宿主 888 中 **882 通过／0 失败／6 跳过**、无宿主根 862 中 **568 通过／294 跳过／0 失败**；本改动不改变 action 词表、业务语义、存储或权限。

## 源码改动：捕获水位与多行域惰性打开（2026-10-18，0.4.35）

本轮只降低投影副作用与启动成本，不改 S/T、执行准入、窗口操作或业务记录语义。`src/runtime.ts` 为每个 instrument instance 记录来源水位（businessRevision、window revision、worktree revision、runtime document revision、saved policy revision、resource revision）并只在捕获成功后推进：来源未移动的重建不再重建 observation 列表、去重索引或读取 history 存储；只有投影自身的 context 读取仍会发生。`src/controls/instruments.ts`、history 捕获读取、window revision 读取与 history query 的来源 revision 改为复用既有的 memoized 解析；worktree bindings 原本已 memoized。`src/host.ts` 把 instruments、windows、resources 三个多行域的打开推迟到首次授权使用，启动只打开 startup settings、controls、policy grants 与 runtime bindings；dispose 期间迟到的打开会关闭 handle 并失败，不泄漏。没有 live Agent 的挂载从打开 7 个域降为 4 个，首次会话读取再按需打开。

新增挂载级回归 `tests/capture-watermarks.test.mjs`：首次捕获后等待 2.1 s 强制重建，验证没有来源变化的投影只产生一次 context 读取、不再进入 history 捕获；随后写 ticket 仍能正常捕获。移除水位判断时该用例红（读到 2 次），恢复后绿。`tests/host.test.mjs` 相应断言挂载只创建 3 个单元（startup/controls/grants），在读取 ports 后补齐 instruments/windows/resources。全根套件 861 项 **661 通过／0 失败／200 跳过**（`0.2.1-alpha.4` 与 `0.2.1-rc.2` 读数相同）、双根 887 中 **881 通过／0 失败／6 跳过**、无宿主根 861 中 **567 通过／294 跳过**；精确 tarball verifier、可弃 e2e pack 与六宿主隔离门禁通过。

## 源码改动：工作树工具门禁接受 update-observation（2026-10-18，0.4.34）

`mattpocock_worktree` 的工具说明与 runtime 自 0.4.30 起支持 `update-observation`，但宿主注册工具时的动作门禁只放行 `read`／`update`／`reconcile`，拒绝时仍把 `update-observation` 列在可接受动作里；模型因此重复尝试不同请求形状，观测清理无法落地。0.4.34 在 `src/host.ts` 补上该分支，并新增挂载级回归：把四个已公布动作逐一从真实工具注册表送进门禁，修复前红、修复后绿。全根套件 860 项 **660 通过／0 失败／200 跳过**（规范 `0.2.1-alpha.4` 与 `0.2.1-rc.2` 读数相同）、双根 886 中 **880 通过／0 失败／6 跳过**、无宿主根 860 中 **566 通过／294 跳过**。该改动不改变 S/T、执行准入、存储或业务记录语义。

## 源码改动：事件写放大与注入时延优化（2026-10-17，0.4.33）

本轮只改事件/读取成本，不改 S/T 语义、执行准入或业务记录。src/runtime.ts 对同一 runtime instance、同一 reason 的未知 knowledge 观察在登记持久提交前去重（known 观察或新 runtimeId 重新武装）；受管 lease 在保持 running 期间只写一次 running receipt；丢失归因对账按微任务合并并保留 skip 集合；worktree cold replay 从首读移到后台，完成后使投影失效；history 行查找改为一次索引，只对上次捕获后的 window operation 建 history，空 capture 不再读文档，cached Session 在 disposed 时回收，客户端隐藏标签页的轮询退避到至少 30 s。src/host.ts 的 catalog 走查按 owner 合并（在飞 + 至多一次补走），超时只限制本次等待而不中止宿主投影构建，迟到成功结果在未被更新走查覆盖时发布成员资格，超时后 30 s 内不再重复付构建成本；超时/拒绝仍按既定设计把计数标为明示下界（known=false + 机械 reason），不把目录富化失败改写成已知零。

开发工作树验收（Node 24.17.0，DSH_CONTROLS_HOST_ROOT=<DSH_INSTALL> node --test tests/*.test.mjs）：**859** 项、**659** 通过、**0** 失败、**200** 个桥/兼容环境门禁用例带诊断 skip（上一基线 856／656／0／200，本轮新增 3 条回归）。pnpm exec tsc -p tsconfig.json、pnpm exec tsc -p tsconfig.client.json --noEmit、node scripts/build-client.mjs --out lib/client.js --declaration 均通过；lib/ 已重建，套件内的 src/lib 一致性门禁通过。新增 [runtime-write-coalescing](<../tests/runtime-write-coalescing.test.mjs>)（150 个同一 unknown 事实的状态边最多 3 次持久写，下一次注入 <300 ms）、[native-running-count](<../tests/native-running-count.test.mjs>) 的 20 个 catalog 事件至多 2 次走查、[worktree-observation-runtime](<../tests/worktree-observation-runtime.test.mjs>) 的首读不等待后台 replay 且 replay 最终可见。

同一 2000 个 live 后代内存 fixture 的前后测量（下界）：热读取仍约 **0.6 ms**；首读 **1690 ms → 13.4 ms**；200 个状态事件后的下一次注入 **917.7 ms → 24 ms**；20 个 catalog 事件 **20 → 2** 次走查；400 个状态事件同步处理 **111.8 → 8.6 ms**。该源码随后作为 0.4.33 发布，六宿主隔离、同归档矩阵与规范/rc.2/双根/无根套件见下方制品验收；目录投影超时的真实归因仍由 live 宿主的会话查询成本决定，本轮只保证不再重复中止/排队同一构建，并让迟到的成功结果恢复计数。

## 未发布源码改动：宿主原生初始 cwd seam（2026-10-09）

`src/host.ts` 按实际加载的公开服务选择首次 cwd seam：宿主原生 `startActivation` 加会话工作目录 owner，或随包兼容提供者的 `initialCwdSupported`；能力判定不看版本字符串。原生 seam 的 `result` 承诺有人挂接失败处理，不把捕获失败变成宿主进程的未处理拒绝。

完整根回归 **824／824**，0 failed、0 cancelled、0 skipped，含新增两条真实 Host 装载用例（原生 seam 传递显式 cwd 且省略不伪造目录；缺工作目录 owner 时能力保持 unsupported 且不派发）。

隔离双宿主验证（同一工作树、各自全新 `DSH_HOME`、无模型调用）：`0.2.1-alpha.1` 与 `0.2.1-alpha.2` 的 `stable` 注册表报告 sha256 同为 `a7d694ead579fadeea80bd61f9cb821294ce629a757385529cdaf65aa1b96249`（27 Skills／11 模型可见）；alpha.2 探针确认 `startActivation: true`、`startContinuable: false`、`workingDirectory: true`、`worktrees: false`。

本条只记录未发布的工作树源码与隔离验证，**未**发布、**未**安装到本机 Profile、**未**重启任何服务。

## 未发布源码改动：宿主原生实时运行状态计数与子代理结局上报（2026-10-10，同日修订）

`src/host.ts` 新增事件驱动的 `NativeRunningCounter`：成员资格来自 `ctx.subagents.listDescendants`（仅暴露直接子级时用 `listChildren` 递归回退），只在成员变更节点（`agent/created`、`agent/disposed`、`subagent/catalog`、未知 id 的 start/end、首次基线读取、读取发现未知 live 后代）刷新；S.used 是「属于该 owner 子树、在成员资格内、且当前运行时 `Agent.status === 'running'` 的子代理数」——目录 `activity` 的 idle 常驻不计、原生启动子代理计入、external 子代理排除。`src/controls/windows.ts` 的读取路径因此是 O(live agents) 内存投影，不再每次读取遍历目录；快照新鲜度键纳入计数 revision 与 live agent 数，缓存不会掩盖新 child、item 或计数变化；`agent/status` 翻转零遍历更新计数。执行租约只保留为派发审计，不再进入 used、容量比较或注入快照。遍历完整且无 diagnostic 行时 known=true、数字精确；服务缺失、根目录读取被拒或任何 corrupt/unsupported/unavailable diagnostic 行返回 known=false、机械 reason 与可读 running 下界。

子代理终局只报宿主公开词表，不做推断：`subagent/end` 主路径直接采用 `stopReason`（非 `completed` 即产生 item，可读时附 `LlmFailure` code/message 原文）；被计为 running 的 run 在同一 runtime、成员资格新鲜时，既无 `subagent/end` 也无 idle 转换却消失时，只读该 suspect child 自身日志的最后一个 `turn/end`——`error` 附发布事实、`interrupted` 表示从未正常结束、`max-tokens`/`blocked`/`refusal` 按 kind、`aborted` 仅当取消原因不是本 owner 侧（`parent`/`disposed`）时报告、`completed`/`forked` 为正常返回、读不到日志或无 `turn/end` 时报告 `unobservable` 并给证据指针（session id、最后观测 turn/seq）。item 以 `sessionId[:runId]:turn` 去重（每失败 turn 一条），含 outcome/turn/cancelCause/diagnostic/evidence/最近已知 lane，经既有 `notifyOwner` 通道唤醒主代理一次，并以既有 durable notification 行（`native-stop:<itemId>`）作为跨热重载/重启的去重账本；重新观测到 running、start 边或迟到 end 后经既有清空路径清除；分类完成的 run 立即退休，后续节点不重复读日志，普通读取不触发对账。基线读取、插件热重载与 DSH 重启由 durable `knowledge.runtimeId`（`previousRuntimeId`）归因为 re-establishment，只重建计数，不产生 item、不唤醒；目录不可读时不宣称任何结局，只保留明示下界。只使用公开类型/方法/事件，不导入或调用未导出的私有符号（如 `epochStopReason`）。该归因路径取代先前按 TTL 近似目录结果的方案与更早的 silent-stop 推断：TTL 无法区分常驻 idle 与真正在跑，而 silent-stop 推断无法附带已发布失败事实与取消原因，并把不可读日志伪造成原因。

开发工作树三组验收（Node 24.17.0，`node --test tests/*.test.mjs`）：

- 规范 alpha.2 根：**832** 项、638 通过、0 失败、194 个桥用例带诊断 skip。
- 双根（alpha.2 + alpha.1 兼容根 `DSH_CONTROLS_COMPAT_HOST_ROOT`）：**858** 项、858 通过、0 失败、0 skip。
- 无宿主根：**832** 项、540 通过、0 失败、292 个环境门禁 skip。

生成物已重建并复核：`node_modules/.bin/tsc --project tsconfig.json`、`node scripts/build-client.mjs --out lib/client.js --declaration`、`node scripts/build-compatibility-patch.mjs --check`；`controls-package` 的 src 与 lib 一致性门禁在重建后通过。[native-running-count](<../tests/native-running-count.test.mjs>) 覆盖：读取零遍历（N 次读取 walk 计数不变、状态翻转零遍历、新未知 id 恰好一次）、idle 常驻不计而 turn-running 与原生启动计、期望差值 item 与唤醒恰好一次并在重新 running 后清除、基线/重启 re-establishment 无 item 无唤醒、目录不可读只给下界不宣称结局、服务缺失下界，以及用已安装 cordis/dsh-scope 动态复现 `scopeTarget(agent, agent)` 载体经 `emit` 到达未加 scope 的 root listener、child-scoped listener 只收自己 child 的 `agent/status`。新增 [native-child-outcome](<../tests/native-child-outcome.test.mjs>) 覆盖：error/interrupted/max-tokens/blocked/refusal 各自产生 item（error 附 code/message 原文）、本 owner 侧 aborted 无 item、外来 aborted 有 item、completed 无 item、同一失败 turn 跨节点/重启经 durable notification 行去重、后续 turn 失败是新 item、重新运行与迟到 end 清除、不可读日志或无 `turn/end` 时 `unobservable` 加证据指针且无编造原因、以及对账只读 suspect child 一次且普通读取不再读日志；其中分类由真实 `Session.append` 产生的 `turn/end` 事件驱动。原有 runtime 用例同步改写了目录精确计数、diagnostic 下界、被拒 listing、`listChildren` 递归回退与服务缺失断言。该源码与生成物均未发布、未安装、未重启任何服务。

## 双宿主测试根：规范 alpha.2 与兼容桥 alpha.1（2026-10-10）

宿主升级到 `0.2.1-alpha.2` 后，插件走宿主原生 per-child cwd seam，不再在 alpha.2 上加载版本钉住的兼容桥（0.4.25 的既有行为）。测试套件因此显式区分两个宿主根，不再让一个根同时承担两类断言：

- `DSH_CONTROLS_HOST_ROOT`：规范宿主（本地 `<DSH_INSTALL>`，`0.2.1-alpha.2`；具体主机路径不进入公开文档）。Host／Client 通用用例、宿主原生 seam 用例在这里运行。
- `DSH_CONTROLS_COMPAT_HOST_ROOT`：兼容桥证据根（本地 `<DSH_HOME>/hosts/dsh-0.2.1-alpha.1/node_modules/@deepseek-ai/dsh`，`0.2.1-alpha.1`）。初始 cwd recipe 应用、兼容 subagent 字节与 peer 绑定、公开 Loader 组合 guard、打包插件桥场景、真实 Plugin Manager 桥场景必须使用它；缺失时这些用例带 `set DSH_CONTROLS_COMPAT_HOST_ROOT ...` 诊断 skip，不改写断言、不计成通过。

在 prefix 中重建 alpha.1 根：`npm install --install-strategy=nested @deepseek-ai/dsh@0.2.1-alpha.1 <prefix>`，根即 `<prefix>/node_modules/@deepseek-ai/dsh`。nested 策略把传递依赖保留在各 owner 包的 `node_modules` 下，所以桥夹具会在临时只读 view 中把这些 owner 内包按 Node 可见名链接成一个根（[compat-host.mjs](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/v0.12.0/tests/fixtures/compat-host.mjs>)，只创建 scratch 符号链接，不写任何已安装文件），让整套 alpha.1 闭包从单一根可解析。桥的原生入口字节仍钉住 SHA-256 `75b50b1c9452a6aeb10d1c859e3f45b05e062ea1fad6ed3bcd9577f2bc912541`。

`packed-native-subagent` 与 `plugin-manager-compatibility` 只把 alpha.1 桥场景切到兼容根；alpha.2 的 HMR、安装与卸载等通用场景继续在规范根运行，因此不会用“全文件跳过”掩盖宿主通用行为。

本轮开发工作树观察（Node 24.17.0，`node --test tests/*.test.mjs`）：规范根 **804** 项中 609 通过、194 个桥用例带诊断 skip、1 失败；双根 **830** 项中 829 通过、0 skip、1 失败；无任何宿主根 **804** 项中 511 通过、292 个环境门禁 skip、1 失败。桥相关用例在双根下全部运行且通过。唯一失败项是工作树自带的 scratch TypeScript 构建门禁：`src/host.ts` 已更新的两条工具描述尚未反映到生成物 `lib/host.js`，需由源码所有者重建 `lib/` 后复跑；本轮为 tests+docs 修复，不修改 `src/`、`lib/`。

## 发布版本与上游来源

本次发布线为 `0.4.3`，历史 `0.4.2`／`0.4.1` 标签及资产保持不变；上游来源仍钉住分发版本 `v0.3.0` / Skills `v1.3.1`。插件版本、Skills 分发版本和 DSH 宿主版本相互独立，不移动既有标签。公开 Release 资产仅包含经过 verifier 检查的发行包、制品身份与脱敏验证摘要，不上传本地原始日志或开发收据。

## 0.4.3 兼容桥产品形态与发行门禁

实现根／子路径独立 en／zh locale metadata，保留原技术 id 与 module ABI。实际 SDK `readPluginMeta`、公共 Loader inventory 三项源码测试通过；禁用行仍有来源说明，读取不执行 provider。真实 Plugin Manager 的 `listBundles`／`listPlugins` 验证根／载体元数据，开发矩阵 9／9 通过；它不是当前 GUI 已更新的证明。

真实 Loader 组件 bool 关闭覆盖、Startup observation codec 和 Client 可见冲突 tracer 逐项 RED→GREEN；恢复仅撤销后置覆盖并重新组合 exact 自动 guards，在隔离 Loader 上仍保留原 stock 服务。真实 React DOM 校验唯一功能 checkbox、内部依赖身份、非版本不匹配恢复方向；另一个 DOM RED→GREEN 确保已支持的当前能力不会被下一启动准备诊断冒称当前阻断。只读诊断不写 Profile、不产生能力授权；旧无 reason transport 仍有效，未知／矛盾 reason 拒绝。

完整根回归已通过 **720／720**，0 failed、0 cancelled、0 skipped；严格 Host／Client、冻结离线 lock、62 项独立重建字节对比、原版兼容资产／provenance、30583-byte 自动 guard YAML 与不可变 vendor 均通过。Client 重建为 160758 bytes、6 个安全浏览器模块，external 仍只有 React。先前一次根回归的唯一失败是旧 scaffold 总数断言（77／162）；已按四个新增 locale 的精确清单更新为 81／166，并重新运行全部测试，不跳过或放松清单。

闭合发行清单仅增加四个精确 locale JSON：固定 81 + vendor 85 = 166 文件，JS／DTS 仍 62；locale 结构与文案由 source 与 extracted archive verifier 精确验证。已获得代码修改、push、新 Release 与同字节安装授权；最终完整根测试、clean-source 单次正式 pack、同归档 22 项矩阵及六项下载复核在提交后按门禁逐项记录于脱敏 Release 附件，尚未由开发 fixture 提前证明。共有 SDK／原版兼容资产／vendor／公开自动组合 guard 未变，不 npm 发布或自动重启。

本机配置恢复是明确授权的单独操作，不是插件静默迁移其他维护者选择；实际生效仍依赖正常运行观测。隔离验收不宣称完整 authenticated GUI／任意自定义 Profile 被证明。

## 0.4.2 正式发布门禁（历史）

已获得本次 push、GitHub Release 和本机插件安装的明确授权，不包含 npm 发布、自动开关管理／启动请求或中断当前服务。0.4.2 必须从升版后的清洁提交单次构建，使用保留 manifest 的 pack；prepack、精确 tarball 字节／身份及同一归档的 13 项解包与 9 项真实管理器矩阵通过后，才推送 immutable tag 和 Release。源码提交、归档大小与 SHA、同字节结果及下载复核写入脱敏 Release 附件，原始日志／Profile 快照不公开。

此前 clean-source 开发包已通过完整门禁与同字节 22／22，但它仍是 0.4.1 manifest 的开发制品，不能重命名成 0.4.2；下面的 709 根测试等证据属于该阶段，不代替本次升版后重新验证结果。公开兼容支持仍限 SDK 0.2.1-alpha.1／canonical 公共解析图，完整 GUI 运行或任意拓扑不由隔离矩阵保证。

升版后的完整根回归已重新通过 **709／709**，0 failed、0 cancelled、0 skipped；严格 Host／Client、source／lib 字节、公开选择器 YAML、所有生成器 --check 与 vendor 通过。兼容 native 仍为 136833 bytes／`f6197aa3eb84c4f803e2b6517e70b1b62a804bb4e763abec94ebe961dabd77ba`，source recipe／SDK 未改；provenance status 改为跨发布中性的 `plugin-integrated`，完整摘要 `59fa929e71ae38d04dc4730a441b88fe5a97db7ed26fc817eea77883a2dc9b04` 在实际 wrapper／只读观测中继续严格钉住。当前升级矩阵使用合成 0.4.3／0.4.4，不是已发行版本。最终 prepack、tarball 与同字节 22 项结果在清潔提交后随 Release 独立附上，不提前冒称正式资产已上传。

## 前轮源码收尾：Root 边界与精确制品输入（历史）

最新完整根测试 **709／709**，0 failed、0 cancelled、0 skipped；严格 Host／Client 构建、冻结离线 lock、source／lib scratch 字节一致、精确 development 包清单、shipped YAML（30583 bytes）、兼容资产生成器 --check、不可变 vendor 和 whitespace 通过。公开 Loader 组合 **44／44**、准备 **81／81**、实际 native 包装器 **16／16**、普通 Node 解包 **13／13**、真实 Plugin Manager／pnpm 安装启动更新卸载 **9／9** 均通过。独立冻结复核：定向 **141／141**，另加新进程编译入口／YAML 一致性及暖态实际包装检查，复核 Root 身份／映射 shape／512 项边界、普通回退、已运行服务优先与真实 shutdown。固定包文件 77 加不可变 vendor 85，共 162，JS／DTS 62；Client 158187 bytes、6 个浏览器安全模块、唯一 external React。

两个自定义程序元数据反例已经逐项 RED→GREEN；暖态拥有者不重新套用鲜启预算，真实 native 在 513 个新增只读 Root 标签后仍保持同一服务／提供者 Fiber、B child 热 send 与冻结 header，并在根 shutdown 排空。构造器激活观察使用公开 runtime.callback；SDK 构造没有被字段名称错误而遗漏。未知 Root／缺失或数组映射／不同根／超限在兼容导入前保留 stock，exactly-512 正控制保持可用，不宣称任意自定义 resolver 或恶意程序改写都受支持。

为验收同一单次构建制品，解包与真实 Plugin Manager 测试支持工程操作者的成对 `DSH_CONTROLS_TARBALL`／`DSH_CONTROLS_TARBALL_SHA256` 输入：只读普通文件、完整摘要、no-follow 打开、0700 临时根内校验副本、拷贝前后和最终 hash／身份复核。错摘要或缺一项直接失败，不回到自 pack。两个 driver 已对同一探索包通过 13／13 与 9／9；解包 driver 在没有 pnpm 的 PATH 中成功，证实不重建 primary 包。探索包不是最终接受包；最终 clean-source 的单次构建与只读身份／精确 tarball 验证及同字节隔离矩阵随后单独记录，不用这些探索结果提前冒称通过。

以上为未发布的本地开发源码。现有 0.4.1 Release 与当前 GUI 不含此能力；本轮没有推送、发布、改共享 SDK、安装当前 Profile 或重启服务。

## 单包兼容入口与用户流程的前轮证据（历史范围）

上轮完整根测试 **678／678**，0 failed、0 cancelled、0 skipped；frozen-lockfile 离线安装、Host／Client 严格构建、source／lib 字节一致性、精确 development pack 清单、生成器 --check 与 vendor 完整性通过。所有 relevant 测试进程已完成；仍不把根绿项等同实际默认 Web／正常 Plugin Manager 安装及发行包部署。

本轮在开发包中接入正式 `./native-subagent` export、真实包装器、同包资产／完整 MIT 归属、只读准备观测与 Host wiring。闭合开发包清单扩为固定 77 加不可变 vendor 85，共 162 文件；严格构建／scratch 字节核对／development pack 清单 8 项已通过，非 clean-source Release 门禁。Client 重建为 158187 bytes，6 个浏览器安全模块，唯一 external 为 React。

- 实际 Loader／native 包装器与 Host／只读准备组合定向 **103／103**，0 skipped；覆盖来源／能力区分、原 schema 及 volatile 配置、资产失败的实际原生回退和本机原始 SDK 哈希保留。
- 实际原生 Client 激活加全部 client 测试 **73／73**，0 failed／cancelled／skipped。真实 DOM 新增三条逐一 RED→GREEN 轨迹：所有状态及折叠详情不含 SDK 路径／手工维护命令；独立 StartupSupport→Remote→页面保存，fixture 同 epoch 重挂载／重建不启用，新 epoch 加真实 capability 观测才显示生效，关闭同理；未知／失败不变成已关闭或承诺重启可修复。管理保持 OFF，零 React 警告／错误。fixture epoch 变化不是实际 DSH 重启。
- [解包启动矩阵](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/v0.12.0/tests/packed-native-subagent.test.mjs>) **10／10**，从实际 development tarball 解包，在普通 Node 进程中以真实 SDK entryListSchema 读取 shipped YAML，公开 Loader／applyEntryPatches 激活真实包装器与不可变 Skills，无 registerHooks、NODE_OPTIONS 为空。覆盖 ACTIVE／PENDING stock 三次 HMR 保留、真正 A/B 原生 read／冻结 header／JSONL、原始 spawn／fork 前缀、热 send／公开 selective drain 后冷 send、第二独立 Node 进程恢复同一 child/B header、真实启动文档跨进程请求且管理 OFF、非法 volatile 配置最后有效值、坏资产不执行并保留实际普通原生 create/send。每个 worker 确认零模型调用与参考 SDK 原字节。
- 已逐一复现 pristine 同版本 native copy、scope copy 与 import/require wrapper export 分歧的 RED，再通过 before-import 公共解析／包身份 gate 修成 GREEN。此 gate 35／35 公开 Loader 回归通过；同时核对 wrapper 与 asset 两个实际 import 位置的 14 个固定直接 peer、公共 Context／Loader，并先保留现有 ACTIVE／PENDING Fiber。普通 Node、固定公开包图之外的任意自定义 resolver／恶意 package.json 重定向不在证明范围。准备观测对应 gate **74／74**，包含两位置全部 14 peer 的副本／包身份及 native-local 解析回归，已纳入上述完整根测试。旧 source fixture 已按真实公开 export／Node 解析补齐，13／13；缺资产改为准确的导入前 stock 保留，未放松 gate 或伪造 wrapper 回退。完整默认 Web／普通 Plugin Manager 流程仍未验收。

本轮源码尚未完成真实默认 Profile／正常安装重启全链路验收；没有发布、推送、当前 Profile 安装或 GUI／共享 SDK 改写。以下为上轮核心矩阵的历史证据，不冒充最新全量结果。

## 本轮真实插件管理器验收与生命周期修复

新增[普通插件管理器矩阵](<../tests/plugin-manager-compatibility.test.mjs>)实际调用公共 `initProfile`、默认 base／Web bundle 层、`PluginManager.installBundle` 的 pnpm 操作、`PluginPackages` 公共运行时解析、`app.boot`／Include 及真实 Timer／Hmr。临时 Profile 没有手工链接 peer，也不使用自制解析 hook；启动末层禁用不相关服务／模型／监听端口，不冒称完整 Web GUI 激活。首次安装、新进程选择、A/B 原生读取、持久冻结 header／第二进程冷恢复、独立 Skills 行开关及连续合成升级的初始结果为 **6 passed／1 failed／0 skipped**，失败已在根测试命令外独立重现，未隐藏或跳过。

失败发生于已加载兼容服务时关闭整个 bundle：真实 SDK 返回 applied，但移除兼容载体并重挂 stock，改变服务身份。Standards 复审另发现 wrapper 与准备观测对完整 provenance 字节的接受不同，尾随空白测试已证实 RED。随后以公开根 Fiber 生命周期和完整 provenance 摘要实施修复；关闭结果以以下真实服务的移除／重挂／消息续用／shutdown、普通安装更新及全量结果为据。当时合成 `0.4.2`／`0.4.3` 是私有临时测试 manifest，并非当时源码版本或发行版本；后续真实 0.4.2 发版不改变该历史证据范围。共享 SDK、当前 GUI 和 Profile 未改变。

上述 RED 已通过逐项真实回归关闭：同一 native manager 改由公开根 Fiber 持有，移除载体不移除进程提供者；公开创建事件仅抑制同 tree／同服务域 canonical stock 的新构造，不更改 SDK 或全局 HMR。实际 SDK Plugin Manager／pnpm 矩阵 **9／9**、包装器实际 native **15／15**、普通 Node development 包 **11／11** 全部通过，0 skipped。三次整个 bundle 关闭／重启用和真实包卸载均保持提供者 token／公开 Impl Fiber 身份、已有 B child 热 send 与冻结 header；根 shutdown 在 child 尚存活时排空原生图。关闭或卸载后的下一真实进程只加载 stock，已有依赖升级的真实结果为 restart-required。manifest 合成升级不改仓库或 Release 版本。

完整 provenance SHA 对尾随空白也拒绝：实际普通 native fallback，生成资产不导入。新 Root 服务域检查与 selector 导入前保留 stock／只读准备 uncertain 对齐，公开 Loader 组合 **39／39**、准备 **81／81** 通过；范围仍限固定 SDK／公开 canonical graph，不宣称任意自定义 resolver 或未知拓扑可用。

最终完整根测试 **701／701**，0 failed、0 cancelled、0 skipped；严格 Host／Client 构建、冻结离线 lock、source／lib scratch 字节核对、精确 development package、shipped YAML（29765 bytes）与同包资产生成器 --check、不可变 vendor 及 whitespace 均通过。构建包保持固定 77 加 vendor 85，共 162 文件。公开新源码／合成测试／provenance 的针对性隐私筛查无本机路径、当前 GUI 地址或秘密标记。上述结果不等于完整 Web／当前 GUI 激活；clean-source 最终制品身份门禁仍需独立完成，未发布、推送、安装当前 Profile、改共享 SDK 或重启服务。

### 自定义程序元数据边界：补充反例与关闭

前轮独立探针确认两个有界差异：刻意构造不同真实 Context 根却令公开映射相同，会在 wrapper 拒绝前关闭 stock；同根映射超过 512 项时，selector／wrapper 接受但准备观测返回 uncertain。二者均不是普通 SDK 默认 Profile 失败，也没有观察到同根大映射的权限扩大。

本轮分别通过公共 Loader 的两条 RED→GREEN 轨迹关闭：鲜启选择器和 wrapper 显式要求同一应用根、有效非数组映射，在枚举时即限制 inherited key union ≤512，并逐项比较映射值身份；缺失／错形状／不同根／超预算保留 stock，先于兼容导入。exactly-512 正控制仍可接受。选择器组合 44／44 回归通过，既有 ACTIVE／PENDING 优先。已运行 manager 的保留判定与新的鲜启预算分开：仅凭捕获的同根、同 tree／canonical plain stock／原构造器身份及实际公开 underlying service token 保留其唯一原生服务，不因无关服务标签增长而允许第二个构造器。实际 native 的大映射 unpatch／恢复／B child 热续用／根 shutdown 回归补齐；其最终结果随本轮全量和精确制品矩阵记录。

## 单包接入的上轮核心矩阵（历史范围）

当前开发实现基于 0.4.1，正式入口尚未接通，不能把本节视作现有 Release、本机安装包或当前 GUI 已含新能力。实施要求与边界见[单包兼容说明](<PLUGIN_MANAGED_COMPATIBILITY.md>)。

- 根测试 **564／564** 通过，0 failed、0 cancelled、0 skipped；严格 Host 构建／scratch 字节一致性通过，JS／DTS 共 58 个。新增启动组合模块进入精确构建允许清单，固定文件 71 加不可变 vendor 85，当前开发包测试精确核对 156 文件；这不是新 Release 制品身份。
- [公开组合回归](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/v0.12.0/tests/compatibility-composition.test.mjs>) **27／27**：实际 Loader／Fiber、导入前选择、热重载保留 ACTIVE／PENDING 原服务、用户覆盖及版本／源字节拒绝。兼容服务在该矩阵是标注的生命周期 fixture，不声称完整 Web 或 cwd。
- 另行以 plugin-owned 模式运行[真实 native cwd 矩阵](<../tests/host-cwd.test.mjs>) **10／10**，使用插件生成的兼容实现与同一宿主 peer，包含 A/B 读取、实际冻结／持久 header、原始 spawn/fork、冷恢复与省略继承；其中两项是既有离线补丁拒绝回归。无模型调用，不修改参考 SDK。
- [旧兼容记录回归](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/v0.12.0/tests/managed-sdk.test.mjs>) **28／28**，相同所有者与 recipe 跨版本接续，creator 版本来源不被只读或幂等调用改写；外国所有者、身份／配方漂移、不合法版本和原有事务／备份／权限保护保持拒绝。版本样本由隔离 package fixture 模拟，不声称模拟版本已发布。
- [构建器](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/v0.12.0/scripts/build-compatible-subagent.mjs>)两次确定性生成及 --check、语法／共享公开错误类型核对通过；[兼容实现](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/v0.12.0/compatibility/native-subagent-0.2.1-alpha.1.js>) 136833 bytes，公开来源／变换摘要保存在[provenance](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/v0.12.0/compatibility/native-subagent.provenance.json>)。原始 MIT 完整声明已保留，来源标识不是能力 getter。
- frozen-lockfile 离线安装与 vendor 校验通过；85 文件／279662 bytes、stable／beta 各 27 Skills、既有 vendor root hash 未变。

兼容实现与正式包装／bundle 入口仍未接入，原配置桥接、启动观测、真实默认 Profile 与安装／重启矩阵还待完成。未创建新发布包、推送、安装、改 SDK 或重启当前 GUI。测试中的临时 development pack 随 fixture 清理，不代替 clean-source 正式制品门禁。

## 未发布的配置页与输入摘要修复（基于 0.4.1）

此节记录开发工作区结果，不把现有 0.4.1 Release 或本机安装包冒称含有这些改动。版本与安装必须由后续发行流程分别确认。

- 已通过公开 StartupSupport 接口、内存存储与三个不同的夹具启动标识复现保存启用后仍不生效的状态（不是三次实际 DSH 重启）：请求已读取，但 SDK 原生能力为 false、兼容准备未完成。普通重启不能安装能力；此轮不修改运行中的 SDK。
- Client 直接翻译宿主权威启动状态，准备状态独立展示，修复官方原生支持已为 true 却仍被提示必须准备的显示缺陷。未知观测不变成禁用或成功。
- 配置页明确子代理创建时指定工作树的范围，分离当前运行／下次请求／协作管理／会话查看；固定字段、来源和限制中文化，原始诊断折叠保留。协作按钮按更改显示保存并启用／关闭／应用，启动请求另行保存，分别使用各自 CAS。
- 输入区摘要通过已核对的 composer 宽度变量及回退值居中；详情／工具卡增加自身宽度与换行约束，紧凑标题入口限制宽度。没有替换原生 composer、改变生命周期、增加裁决或清理准入门槛。
- 新增 **15 项真实 React/ReactDOM + Happy DOM 回归**，通过实际 DOM 点击／输入／选择验证上述状态和保存边界，并检查挂载／更新／卸载无 React 警告。发现并修复会话查看与详情页的重复兄弟 key，保留会话限定和角色限定身份。Happy DOM 样式契约不是真实浏览器像素或宽／窄屏视觉验收。
- 完整根测试 **534/534** 通过，0 failed、0 cancelled、0 skipped；其中含 15 项 DOM 与 6 项真实原生 Client 激活回归。Host／Client 严格构建通过，Client 159587 bytes、6 个浏览器安全模块、唯一 external 为 React；vendor 锁定内容不变。

原始本机测试日志不进入公开仓库。本节不声称当前 GUI 已更新、SDK 已准备、完整 Web Profile 已验收、已发布或已安装这些新源码。

## 0.4.1 原生 Client 激活修复

`0.4.0` 的 Client 自行 `$mount` 后，在没有声明 `remote.mattpocockControls` 服务依赖的调用 Context 中读取该命名空间。真实 Cordis 插件 Fiber 因 `cannot get property "remote.mattpocockControls" without inject` 失败；浏览器启动审计随后拒绝该 entry。旧普通对象／根 Context 测试绕过了这层检查，模块可导入与原有 510 项机械测试通过不能解释为真实 Web 启动已验收。

修复保持 bootstrap 挂载 RPC，然后等待声明命名空间依赖的子 Context，再在该生命周期内创建观察器、注册界面和安排清理。不能把自己的尚未创建命名空间直接加到 bootstrap 依赖中，否则 bootstrap 不能开始。子 Context 初始化错误仍向上传播，不吞掉失败冒称 active。

新增 6 项测试使用实际参考 SDK 的 Context、TypertRegistry、Client Remote、SlotRegistry、浏览器 lazy module factory、ClientModuleSystem 与 Loader：原生 Fiber 激活、七类界面／九项工具登记、卸载与重挂载、子作用域错误、浏览器 entry 的 ACTIVE/FAILED 显式审计，以及原生 graph 移除／重新加入。测试以单插件 graph 和已经提供的原生 RPC/Slot 服务为聚焦范围，连接、sidebar 状态和 tab 注册由夹具控制；不执行 DOM/React 挂载，不启动服务器或调用模型，不冒称完整 Web Profile、当前 GUI 或模型行为 campaign 通过。

旧发行包在同一原生 Fiber／浏览器 Loader gate 中为 RED，修复 bundle 为 GREEN。原始失败堆栈及执行记录保留在仓库外；公开仓库只保留合成回归。修复版完整根测试为 **516/516**，原生 Client 激活／生命周期为 **6/6**，原生 managed cwd 为 **10/10**，均无失败、取消或跳过；Host/Client 严格构建通过。清洁源码／精确发行包结果随 Release 的脱敏验证摘要记录。

## 0.4.0 源码阶段收尾（历史范围）

四项验收及公开数据边界见[复审契约](<REVIEW_CLOSEOUT.md>)。原有四项缺陷已修复；独立复审发现的窗口/工作树迟到取消覆盖已确认 CAS 回执，以及窗口 checkpoint/purge 分阶段取消的同类缺口也已关闭。已完成下列机械验证，不把历史阶段结果冒称当前验收，也不承诺绝对没有其他缺陷。

| 验证 | 本轮观察结果 |
| --- | --- |
| Host / Client 严格构建与声明 | 通过；预构建 JS/DTS 共 56 个，Client 仅 React 运行时 external |
| 完整根测试（显式提供参考 SDK） | 510/510 passed，0 failed、0 cancelled、0 skipped |
| 真实原生 managed cwd 隔离验证 | 10/10 passed，0 failed、0 skipped、0 model calls |
| Standards 独立复审 | 0 open documented-standard violations、0 meaningful smell findings；独立定向 79/79 passed |
| Spec 独立复审 | 0 open concrete findings；独立定向 53/53 passed |
| Vendor / 通道 / 优先级 | 未改变；85 文件、279662 bytes，stable/beta 各 27 Skills |
| 公开材料筛查 | 只暂存公开安全源码/合成测试/同版构建/脱敏文档；raw research、日志和旧收据不入 Git 或包 |

清洁提交上的正式 prepack/tarball gate、单次构建包的源码 commit/pnpm/size/SHA256 身份及解包后的实际 CLI/manager 隔离检查，随仓库外开发交付记录保存；本页不嵌入操作者本机路径、原始日志或用户记录。正式 verifier 不绕过 clean-source gate，包仍为开发交付，不等于发布授权。

有效输入验收覆盖 13 项场景：准备后拒绝重试、实际原生 append 去重、工具附加上下文同批去重、拒绝工具批次后重试、相同 ID 改写正文、相同 ID/正文改写 source、Agent/Session 替换、成功取得但 degraded 的未知状态重装、缺失/失败可见性保守重装、子任务归属改变与隐私、原生消息投影改变正文、迟到取消、compaction 保留历史事件但移除当前 surface。测试使用真实公共 Session 与 Cordis/Host/ToolRuntime，Agent 元数据可由夹具控制；不宣称跑完整 AgentLoop 调度、模型调用或 live GUI。

## Historical evidence

此前不同阶段的测试数量、宿主版本与失败/通过结论是历史观察，不保证当前代码或其他机器的行为。原始研究脚本、含本机路径的日志/receipt、raw provenance 和历史 tarball 在本地保留，不随公开源码发布；这里不提供原始用户/环境材料，也不声称 Git 含完整历史制品字节。

公开可复查入口为仓库中的合成数据测试、严格 compiler/build 配置、固定官方 SDK 补丁 recipe/manifest、vendor lock/inventory 及精确包 verifier。某些 native fixtures 需要操作者显式提供 SDK 根；没有提供时应明确 skipped，不计为原生集成通过。不要运行旧本地 probe 或把历史临时目录作为公共命令前提。

历史 Phase 5 模型行为 campaign 仍为关闭且未通过，原始评估数据不在本公开仓库。此源码收尾不重开 campaign，也不把机械测试冒称模型已遵守协议。

## 可移植验证命令

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec tsc -p tsconfig.json
chmod 755 lib/compatibility/cli.js
pnpm exec tsc -p tsconfig.client.json --noEmit
node scripts/build-client.mjs --out lib/client.js --declaration
# 规范宿主（alpha.2）：桥专用用例带诊断 skip
DSH_CONTROLS_HOST_ROOT=/absolute/sdk node --test tests/*.test.mjs
# 双根全矩阵：桥用例不再跳过，通用用例仍读规范根
DSH_CONTROLS_HOST_ROOT=/absolute/sdk DSH_CONTROLS_COMPAT_HOST_ROOT=/absolute/alpha.1/sdk node --test tests/*.test.mjs
# 无宿主根：全部环境门禁用例带诊断 skip，仍须 0 failed
node --test tests/*.test.mjs
DSH_CONTROLS_COMPAT_HOST_ROOT=/absolute/alpha.1/sdk DSH_CWD_IMPLEMENTATION=managed node --test tests/host-cwd.test.mjs
DSH_CONTROLS_COMPAT_HOST_ROOT=/absolute/alpha.1/sdk DSH_CWD_IMPLEMENTATION=plugin-owned node --test tests/host-cwd.test.mjs
node scripts/verify-vendor.mjs
# Only from clean committed source; does not publish or install:
node scripts/verify-package.mjs --prepack
```

将 `/absolute/sdk` 替换为操作者已核验的实际规范 SDK 绝对目录，`/absolute/alpha.1/sdk` 替换为按上文重建的 `0.2.1-alpha.1` prefix 根。原生 cwd/管理器 probe 只准备隔离副本，不修改所提供的参考安装。最终 tarball 单次构建后保存只读 size/SHA256/source commit/pnpm identity，并用现有 verifier 精确核对；外部制品记录与本页摘要范围不同。

## 0.4.25 制品验收（2026-10-09）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.25.tgz`（**382871** bytes，sha256 `01c3b5ae28fdec3894c284b12ab3932e9d1661601612a0631e17ce2008123243`，170 成员，源提交 `35969a5`）经精确 tarball 验证与同字节矩阵通过：根测试 **824／824**（0 failed／0 cancelled／0 skipped）、无宿主根 798 中 508 通过／290 环境门禁跳过／0 failed、同归档矩阵 **25／25**（普通 Node 原生 14＋真实 Plugin Manager 11）。隔离双宿主（`0.2.1-alpha.1` 与 `0.2.1-alpha.2`）各自从私有源码快照安装、headless 挂载，`checkoutTarballReportsByteIdentical` 为 true，未调用模型、未起 Web、未用自定义客户端。完整记录见 [`dist/verification-0.4.25.json`](<../dist/verification-0.4.25.json>)。

本版携带宿主原生初始子代理 cwd seam（`SubagentStartRequest.cwd`）与改写后的模型可见文本。原生调用形状已对**真实** alpha.2 `@deepseek-ai/dsh-subagent` 类型编译通过：spec 携带 `provider`、`label`、预留 `childId`、`request {parent, prompt, maxDepth?, cwd?}`、`signal` 与 `delivery:'parent'`，句柄暴露 `childId`、`messageId`、`result`。

## 0.4.26 制品验收（2026-10-10）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.26.tgz`（**383511** bytes，sha256 `4009268e2b452fe64c8e300bfec530ea830577f2ed293e51acfdfcb77541630a`，170 成员，源提交 `f7a61b5`）经精确 tarball 验证与同字节矩阵通过：规范宿主 `0.2.1-alpha.2` 下 804 用例 **610 通过／0 失败**（194 个 beta 期桥用例按诊断跳过）、双宿主 **830／830 全通过且零跳过**、无宿主根 804 中 512 通过／292 跳过／0 失败；同归档矩阵 **27／27**（普通 Node 原生 14＋真实 Plugin Manager 13）。隔离门禁在 **0.2.1-alpha.2 与 0.2.1-alpha.1 两个真实宿主**上各自从私有源码快照安装、headless 挂载，`checkoutTarballReportsByteIdentical` 为 true，未调用模型、未起 Web、未用自定义客户端。完整记录见 `dist/verification-0.4.26.json`。

本版修复面向模型的契约不一致：mattpocock_execute／mattpocock_assign 现在与 mattpocock_delegate 一样把省略等同于 null（ticketIds 等同于空数组），非法值的拒绝信息明确给出 null 这一出路，工具描述补齐了此前只隐含的形状（execute 的无票规则与 nativeTool 取值、assign 的请求键、controls 的 intent 与 patch 键、resource 的只读范围）；provider、worktree、history 的拒绝信息现在列出可接受取值。回归由 tests/model-contract.test.mjs 钉住。

## 0.4.27 制品验收（2026-10-10）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.27.tgz`（**397733** bytes，sha256 `b6633ec745c0b47e2c33ffa7586efd918578654a97d005fbfb30ce819db128ee`，170 成员，源提交 `0ff2c33`）经精确 tarball 验证与同字节矩阵通过：规范宿主 `0.2.1-alpha.2` 下 832 用例 **638 通过／0 失败**（194 个 beta 期桥用例按诊断跳过）、双宿主 **858／858 全通过且零跳过**、无宿主根 832 中 540 通过／292 跳过／0 失败；同归档矩阵 **27／27**（普通 Node 原生 14＋真实 Plugin Manager 13）。隔离门禁在 **0.2.1-alpha.2 与 0.2.1-alpha.1 两个真实宿主**上各自从私有源码快照安装、headless 挂载，`checkoutTarballReportsByteIdentical` 为 true，未调用模型、未起 Web、未用自定义客户端。完整记录见 `dist/verification-0.4.27.json`。

本版把在跑子代理数与异常结局都改为宿主原生事实：S 是本会话后裔中 Agent `status==='running'` 的数量（目录的 activity 表示常驻，空闲待唤不计入），成员集合只在成员变化节点刷新，read 为进程内求交、零目录遍历；异常结局不再推断，按宿主公开词汇分类——`error`（附 LlmFailure 原文）、`interrupted`（回合从未正常结束）、`max-tokens`、`blocked`、`refusal`、他人 `aborted`——每一失败回合生成一条去重待处置项并唤醒主 agent 一次，自己取消的不报，日志不可读时报“结局不可观测”并附证据指针。

本版同时记录一项**已实测否决**的优化：窗口 operations 日志的自动上限已实现、实测为净亏（整文档写入 + 无损折叠对每条操作同时保留 dedup 摘要与 retained 正文，60 条操作的探针由 20.9 KB 变成 43.6 KB），遂撤销；可选方案与代价已写入仓库文档，暂时接受文档随寿命增长。

## 0.4.28 制品验收（2026-10-10）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.28.tgz`（**397862** bytes，sha256 `da6278761e77a77346f6f6978f18e3298048e44564c8a60c9cfaa1ebee11be33`，170 成员，源提交 `677f223`）经精确 tarball 验证与同字节矩阵通过：规范宿主 `0.2.1-alpha.2` 下 834 用例 **640 通过／0 失败**（194 个 beta 期桥用例按诊断跳过）、双宿主 **860／860 全通过且零跳过**、无宿主根 834 中 542 通过／292 跳过／0 失败；同归档矩阵 **27／27**（普通 Node 原生 14＋真实 Plugin Manager 13）。隔离门禁在 **0.2.1-alpha.2 与 0.2.1-alpha.1 两个真实宿主**上各自从私有源码快照安装、headless 挂载，`checkoutTarballReportsByteIdentical` 为 true，未调用模型、未起 Web、未用自定义客户端。完整记录见 `dist/verification-0.4.28.json`。

本版修复 0.4.27 引入的**向后兼容回归**：窗口文档的 `knowledge.previousRuntimeId` 是可选字段，但 journal 重放会为每次运行时替换推导出该字段，校验器却拿它和从未携带该字段的旧文档做全量比较，于是把旧文档判为「状态与操作历史不一致」。实测同一份线上存储：0.4.25 与 0.4.26 均 17/17 通过，0.4.27 为 5/17，修复后恢复 17/17。比较现在跟随文档自身携带的形状——记录了基线的文档仍全量严格比较（记录错误基线依旧非法），缺失该字段的文档按三个旧字段比较；两个方向都有回归用例。

## 0.4.29 制品验收（2026-10-10）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.29.tgz`（**398722** bytes，sha256 `46c5f3a27672f7a1f15c07b0401547213c7953741bb2ce606d0958ade1fddc69`，170 成员，源提交 `778d336`）经精确 tarball 验证与同字节矩阵通过：规范宿主 `0.2.1-alpha.2` 下 837 用例 **643 通过／0 失败**（194 个 beta 期桥用例按诊断跳过）、双宿主 **863／863 全通过且零跳过**、无宿主根 837 中 545 通过／292 跳过／0 失败；同归档矩阵 **27／27**（普通 Node 原生 14＋真实 Plugin Manager 13）。隔离门禁在 **0.2.1-alpha.2 与 0.2.1-alpha.1 两个真实宿主**上各自从私有源码快照安装、headless 挂载，`checkoutTarballReportsByteIdentical` 为 true，未调用模型、未起 Web、未用自定义客户端。完整记录见 `dist/verification-0.4.29.json`。

本版修掉两处**把发送卡死的读取成本**：其一，0.4.27 起的成员资格走查调用 SDK 的 `listDescendants`，其实现对**每个后代各读一次该会话自己的日志**；报告方的 owner 子树实测 2048 个日志、2.1 GB（单条 owner 日志压缩 25.9 MB、解压 106 MB），这条走查永不完成，而它位于准入与快照读取路径上，于是消息永久停在排队中、面板显示未知、宿主无任何报错。其二，即便把走查限时，读取仍要等一次目录、并等待队列静默，新出现的子代理还要等一次目录往返才被计数。现在成员资格**完全来自 live Agent 索引**（每次读取同步吸收，零会话日志、零目录 IO），目录只作后台富化（带 1500 ms 预算并与调用竞速，超时即给明示下界），读取不再等待任何排队工作，且每次读取只构建一次 live 索引。实测（2000 个常驻后代、目录永不回答）：首次读取 2 ms、50 次平均 **0.62 ms**、最差 4 ms，读取期间**零目录调用**。语义收窄如实记录：S.used 的完备性由 live 索引保证，`total` 是已知常驻子树的下界。

## 0.4.30 制品验收（2026-10-16）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.30.tgz`（**409239** bytes，sha256 `d1aa9b799f1c6ff788f96eb66a6bc684dbab6c55f929cc8cf6603fac25a5c548`，172 成员，源提交 `901a7ab`）经精确 tarball 验证与同字节矩阵通过：规范宿主 `0.2.1-alpha.2` 下 851 用例 **657 通过／0 失败**（194 个 beta 期桥用例按诊断跳过）、`0.2.1-alpha.4` 下 851 用例 **651 通过／0 失败**（其中 6 条客户端原生激活用例因该安装不再提供 `@deepseek-ai/dsh-client-ui-slots` 而按前置条件跳过）、双宿主 **877／877 全通过且零跳过**、无宿主根 851 中 559 通过／292 跳过／0 失败；同归档矩阵 **28／28**（普通 Node 原生 15＋真实 Plugin Manager 13）。隔离门禁在 **0.2.1-alpha.2、0.2.1-alpha.4 与 0.2.1-alpha.1 三个真实宿主**上各自从私有源码快照安装、headless 挂载，`checkoutTarballReportsByteIdentical` 为 true，未调用模型、未起 Web、未用自定义客户端。完整记录见 `dist/verification-0.4.30.json`。

本版新增**原生建树观测**：经 DSH 工具管线（含 PTC 子调度）成功的原生 `create_worktree` 调用被登记为只追加的事件版本，记录创建者、目录、分支与基线提交，以及读取时的创建者活动性；Git 身份由受权 runner 在 owner 锚点异步核验（存在性、精确树根、common/git 目录、分支 ref 与 OID），缺失记 absent、拒绝记 failed 并附诊断，未知永不冒充成功。受管子代理的终局项列出它创建的树，创建本身不唤醒 owner；`mattpocock_worktree` 新增作者登记 action `update-observation`，`mattpocock_delegate.worktree` 退为可选（lane 自建树并在其中工作）。边界如实记录：只观测经工具管线的 `create_worktree`，`bash git worktree add` 等外部建树不在范围内；日志回放只覆盖仍常驻的受管子会话；插件不自动删除树、分支或记录。

> 2026-11-03 方案 A 更新：本段是当轮实施记录；delegate 的 `worktree` 仍作为强绑定入口保留，普通无绑定 lane 才走 lane 自建树 + observation。见[原生派发设计](<NATIVE_DISPATCH_FIRST.md>)。

本版同时按上游 `dsh-v0.2.1-alpha.4` 的兼容性变更声明 `engines.dsh: "~0.2.1-alpha.1"`：alpha.4 起第三方插件的兼容性**优先按声明判定**，未声明才回退 `@deepseek-ai/dsh*` peer 规则。该范围与既有 peer 判定在两版门禁实现上逐版本实测等价（`0.2.1-alpha.1` 到 `0.2.2-alpha.*` 放行，`0.2.0-rc.2` 与 `0.3.0-alpha.1` 拒绝），因此 alpha.4 上无需任何运行时代码改动；宿主 `PeerScope` 新增的 `principal`／`signal`／`interactions` 只影响宿主侧测试 fixture，产品代码只读取 `peer.id`。范围声明由 `scripts/verify-package.mjs` 与 `tests/scaffold.test.mjs` 固定，语义收窄如实记录：`0.2.2-alpha.*` 虽被预发布语义放进门禁，但没有实际验证，不构成兼容承诺。

## 0.4.31 制品验收（2026-10-16）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.31.tgz`（**410151** bytes，sha256 `ebea9c37676ffa7b50cbcec242186fc42ae1eb046a98b9c7e4c84520a41cce87`，172 成员，源提交 `27d57de`）经精确 tarball 验证与同字节矩阵通过：规范宿主 `0.2.1-alpha.4` 下 853 用例 **653 通过／0 失败**（200 skip）、隔离 `0.2.1-alpha.2` 下 853 用例 **659 通过／0 失败**（194 skip）、双宿主 **879／879 全通过且零跳过**、无宿主根 853 中 559 通过／294 跳过／0 失败；同归档矩阵 **28／28**（普通 Node 原生 15＋真实 Plugin Manager 13）。隔离门禁在 **0.2.1-alpha.1、0.2.1-alpha.2、0.2.1-alpha.3、0.2.1-alpha.4** 四个真实宿主上各自从私有源码快照安装、headless 挂载，`checkoutTarballReportsByteIdentical` 均为 true，未调用模型、未起 Web、未用自定义客户端。

本版修复 alpha.3 起的控制面装载中断：`0.2.1-alpha.3` 把 `connection.operator` 换成 owner 的 `connection.browserPeer`，而插件只读旧属性，因此 `createHostAuthority` 在 `mountHost` 内抛 `TypeError: Cannot read properties of undefined (reading 'id')`，九个模型工具缺席、Skills 分发不受影响；cordis 默认日志级别丢弃 `warn`，实机终端没有任何提示，只能从「工具缺席 + 启动收据已写」看出。修复方式为版本中立地读取 operator Peer（`connection.operator ?? connection.browserPeer`，两者皆无时以 `feature-disabled` 失败关闭），单元与 mount 用例覆盖两种拼写。真机证据：私有 `DSH_HOME` 的 `dsh web` 启动在修复前复现上述失败，修复后源码构建与打包产物都把全局工具视图从 13 提升到 22、注册全部九个 `mattpocock_*` 工具且无警告。

完整记录见 `dist/verification-0.4.31.json`。

## 0.4.32 制品验收（2026-10-17）

本版发布 S 运行计数的深度结构：`S.depth` 把 `S.used` 拆成 `direct`／`deeper`／`unknown` 与逐层 `levels`，解析器强制 `direct+deeper+unknown===used`、`levels` 分类每个已测量 run，来源不可测时给 `null` 而不是伪造零；同时记录 `0.2.1-rc.1`、`0.2.1-rc.2` 的宿主兼容核对（两者都不需要运行时代码改动）。

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.32.tgz`（**412329** bytes，sha256 `d28a1fb9e9f89f05abfe1b68364108e09c4f3db83ef2e60e8a4698cf8a7832c8`，172 成员，源提交 `1e7a38f`）经精确 tarball 验证与同字节矩阵通过：规范宿主 `0.2.1-alpha.4` 下 856 用例 **656 通过／0 失败**（200 skip）、`0.2.1-rc.2` 下 856 用例 **656 通过／0 失败**（200 skip）、双宿主 **882 中 876 通过／0 失败／6 skip**、无宿主根 856 中 562 通过／294 跳过／0 失败；同归档矩阵 **27／27**（普通 Node 原生 14＋真实 Plugin Manager 13）。隔离门禁在 **0.2.1-alpha.1、alpha.2、alpha.3、alpha.4、rc.1、rc.2 六个真实宿主**上各自从私有源码快照安装、headless 挂载，`checkoutTarballReportsByteIdentical` 均为 true，未调用模型、未起 Web、未用自定义客户端。

完整记录见 `dist/verification-0.4.32.json`。

## 0.4.33 制品验收（2026-10-17）

本版只优化事件路径与读取成本：同一 unknown knowledge 事实与重复 running receipt 不再各写一次、归因对账与 catalog 走查按 owner 合并、超时不再中止宿主投影构建并允许迟到成功恢复成员资格、worktree cold replay 移出首读、history 捕获按水位增量、disposed Session 视图回收、隐藏标签页轮询退避。S/T 计数、执行准入与业务记录语义不变；目录超时/拒绝/diagnostic 仍按既定设计给出明示下界，不改成“已知零”。

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.33.tgz`（**414851** bytes，sha256 `fa92dc6a6d831ad48954a89fbb54e00a26aef3bd12ef3844e8b859289f10ef9c`，172 成员，源提交 `ea32073`）经精确 tarball 验证与同字节矩阵通过：规范宿主 `0.2.1-alpha.4` 下 859 用例 **659 通过／0 失败**（200 skip）、`0.2.1-rc.2` 下 859 用例 **659 通过／0 失败**（200 skip）、双宿主 **885 中 879 通过／0 失败／6 skip**、无宿主根 859 中 565 通过／294 跳过／0 失败；同归档矩阵 **27／27**（普通 Node 原生 14＋真实 Plugin Manager 13）。隔离门禁在 **0.2.1-alpha.1、alpha.2、alpha.3、alpha.4、rc.1、rc.2 六个真实宿主**上各自从私有源码快照安装、headless 挂载，`checkoutTarballReportsByteIdentical` 均为 true，未调用模型、未起 Web、未用自定义客户端。2000 个 live 后代的内存 fixture 前后测量（下界）：下一次注入 917.7 ms → 24 ms、首读 1690 ms → 13.4 ms、20 个 catalog 事件 20 → 2 次走查、400 个状态事件同步处理 111.8 ms → 8.6 ms，热读取保持约 0.6 ms。

完整记录见 `dist/verification-0.4.33.json`。

## 0.4.34 制品验收（2026-10-18）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.34.tgz`（**414867** bytes，sha256 `e27bc1057ead04142412e77d8db682cd7874be8455a8f5014d04efaa9d2dfe69`，172 成员，源提交 `91c4fe4`）经精确 tarball 验证与同一构建的 disposable e2e pack 通过：规范宿主 `0.2.1-alpha.4` 下 860 用例 **660 通过／0 失败**（200 skip）、`0.2.1-rc.2` 同读数、双宿主 886 中 **880 通过／0 失败／6 skip**、无宿主根 860 中 **566 通过／294 跳过／0 失败**。隔离门禁在 **0.2.1-alpha.1、alpha.2、alpha.3、alpha.4、rc.1、rc.2 六个真实宿主**上各自从私有源码快照安装、headless 挂载，两频道各 **27** 个 Skill，`checkoutTarballReportsByteIdentical` 均为 true，未调用模型、未起 Web、未用自定义客户端。本轮未单独重跑 14 原生＋13 管理器的同归档矩阵；精确 verifier、e2e 与六宿主隔离门禁读的是同一归档。安装使用同一 tarball：Profile 解析为 `file:` 制品，安装后树与解包逐文件 `diff -r` 为 0。

完整记录见 `dist/verification-0.4.34.json`。

## 0.4.35 制品验收（2026-10-18）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.35.tgz`（**415674** bytes，sha256 `c86155943097ba2cb1eaa995a163746dd66769c2648f46275352e86ea2ef7c1b`，172 成员，源提交 `2b99bba`）经精确 tarball 验证与同一构建的 disposable e2e pack 通过：规范宿主 `0.2.1-alpha.4` 下 861 用例 **661 通过／0 失败**（200 skip）、`0.2.1-rc.2` 同读数、双宿主 887 中 **881 通过／0 失败／6 skip**、无宿主根 861 中 **567 通过／294 跳过／0 失败**。隔离门禁在 **0.2.1-alpha.1、alpha.2、alpha.3、alpha.4、rc.1、rc.2 六个真实宿主**上各自从私有源码快照安装、headless 挂载，两频道各 **27** 个 Skill，`checkoutTarballReportsByteIdentical` 均为 true，未调用模型、未起 Web、未用自定义客户端。本轮未单独重跑 14 原生＋13 管理器的同归档矩阵；精确 verifier、e2e 与六宿主隔离门禁读的是同一归档。安装使用同一 tarball：Profile 解析为 `file:` 制品，安装后树与解包逐文件 `diff -r` 为 0。

完整记录见 `dist/verification-0.4.35.json`。

## 0.4.36 制品验收（2026-10-18）

同一次 clean-source 构建的 `lmgatex-dsh-mattpocock-skills-0.4.36.tgz`（**415876** bytes，sha256 `274b4a9a4794238569e0ff8dbe500a261a72c7cf1f1dd4a46ea6c39a004eede1`，172 成员，源提交 `a7a98ca`）经精确 tarball 验证与同一源提交的 disposable e2e pack 通过：`0.2.1-rc.2` 下 862 用例 **662 通过／0 失败**（200 skip）、双宿主 888 中 **882 通过／0 失败／6 skip**、无宿主根 862 中 **568 通过／294 跳过／0 失败**。rc.2 隔离门禁在 headless profile 上从私有快照安装同一归档，两频道各 **27** 个 Skill，`checkoutTarballReportsByteIdentical` 为 true，未调用模型、未起 Web、未用自定义客户端。本轮未重跑六宿主隔离与 14 原生＋13 管理器的同归档矩阵；该补丁只改模型可见文案与宿主门禁拒绝消息，action 词表、业务语义、存储和权限不变。安装使用同一 tarball：Profile 解析为 `file:` 制品，安装后树与解包逐文件 `diff -r` 为 0。

完整记录见 `dist/verification-0.4.36.json`。
