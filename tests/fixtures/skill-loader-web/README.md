# Web Skill loader — pinned composition probe

Run `pnpm install --frozen-lockfile`, then `node --test tests/skill-loader-web.test.mjs`
with `DSH_CONTROLS_HOST_ROOT` set to the original npm CLI 0.4.0-rc.1 and
`TMPDIR` set to a private disk directory (Node 24.22.3, pnpm 11.8.0).
This is a disposable test package, not an install target for a user.

`isolatedWeb(t)` allocates a new HOME. Each `cold(workerURL, jsonInput)` starts a
new process with that HOME, the shipped `lib/profile-boot.js` `runProfile` and
both default Web layers. A worker can return extra overlay patches from
`prepare(input, load, sdk)` before boot; `exercise(ctx, input, load)` runs after
readiness and returns JSON observations. `load('tools')` resolves through the
CLI installation anchor. Install a local package or an accepted archive with
`ctx.pluginManager.installBundle(absolutePath)`. The last overlay disables HTTP
and online model adapters. No real model, GUI or other running profile is used.

## 接入边界（V01、V03、V02 装配）

- `bundle/bridge.mjs` 是独立、轻量的根行，自身配置用 `Config.next`。保存用
  `ctx.configEditor.edit(entry, current => ({ ...current, next }))`，读回
  `entry.fiber.effectiveConfig.next.get()`；不要写用户补丁、持久化投影或改 SDK。
- `runProfile` 装配顺序是 bundle → Profile → Home → 调用层 → 遥测开关。
  静态补丁会整块覆盖 config（包括更早的自定义，且 SDK 有同 ID）。这里只插
  自己一行，在 Cordis 4.3.0 声明的 `internal/config` 同步 waterfall 中调用
  `next()`，只给确认的出厂声明返回改一个名称的新副本。Registry 创建的
  预设树仍经 `prepareProfileEntries`，没有重注册，也不改源行或全局解析。
- 单独的同包 `./skill` 必须随包导出。`selector.mjs` 示例先在同一 scope
  挂载替换体；挂载失败先释放，再用该树自己的 import 获取原模块。关闭时
  根本不经过 selector。`consumer.mjs` 只识别专用探针输入，不是业务加载器。
- 只在此版验证。Loader 并发加载，没有插件导入顺序承诺。不要等待主 Host
  再装桥；错过启动、版本不符、声明被改、装配不可证实都应显示未接管或未知。
  `compositionInventory()` 和 `inspectCompositions(agent.ctx)` 分别查当前与
  已加入的修订。已绑定 Agent 可能保留旧树，不能用配置值推断生效状态。
  `scopeOf(ctx)` ↔ `await agentPresets.acquireScope(id)` 返回的 key 可对照
  当前实际挂载的子插件，读完请释放 lease；Agent 用自己绑定的修订。
- 停用/移除包会卸下桥；已装配的 selector 属于既有预设修订，可继续存活。
  产品的普通读不能依赖已经被卸下的 Host，持续写入必须另核 Host 和授权。
  本例用重启后的真实模块和消费验证恢复原生，不保证自动重启。
- 这是隔离装配能力，不证明生产包、实页、历史恢复、业务策略或在线遵循率。

## 实包、冷启动、实页与尾查（V02、V04–05、V10–11、V14）

目标为 Workflows **0.31.0**。以下四项均指向隔离 npm 安装中的 `@deepseek-ai/dsh` 包根（绝对路径），不是 `node_modules` 或 Profile。启动器检查包名和精确版本，不使用版本豁免。

| 变量 | 原版 CLI | 使用阶段 |
|---|---|---|
| `DSH_CONTROLS_HOST_ROOT` | `0.4.0-rc.1` | 候选、实页、v0.28.0、v0.29.0、v0.29.1、v0.29.2、v0.30.0 同宿主升级及所有 `upgrade`、`cold`、`reopen`、`refresh`、`install-disabled`、`verify-disabled` |
| `DSH_CONTROLS_ALPHA2_HOST_ROOT` | `0.4.0-alpha.2` | v0.26.0、v0.27.0、v0.27.1 安装旧包、建态和停用 |
| `DSH_CONTROLS_ALPHA1_HOST_ROOT` | `0.4.0-alpha.1` | v0.23.0、v0.24.0、v0.25.0、v0.25.1 安装旧包及建立旧态 |
| `DSH_CONTROLS_OLD_HOST_ROOT` | `0.3.0-rc.4` | v0.16.0 至 v0.22.0 安装旧包及建立旧态；v0.18.1 停用；独立 v0.15.0 历史对照 |

复现 0.4.0-alpha.1 前态时，需使用该版发布时的完整依赖树。可在新的隔离目录使用 `npm install --prefix "$OLD" --before=2026-12-24T00:00:00Z --ignore-scripts --no-audit --no-fund @deepseek-ai/dsh@0.4.0-alpha.1`，再以 `npm ls --prefix "$OLD" --all` 核无依赖错误。该版 HMR 注入 `timer`；若按今日范围解析出 `@deepseek-ai/cordis-plugin-timer` 1.3.2-alpha.4，提供的是 `std:timer`，旧态装配不成立。不能放宽 `applied` 断言、修改旧包或用版本豁免代替。

另设 `DSH_WORKFLOWS_023_TARBALL` 指向 GitHub Release v0.23.0 的 `lmgatex-dsh-workflows-0.23.0.tgz`（测试内校验 SHA-256），`DSH_WORKFLOWS_V023_ROOT` 指向同标签 `f0357c89a5d43b1ea86ae3e19863c72035cd6520` 的完整独立检出，保留 `lib/` 并按锁安装依赖。`skill-loader-upgrade` 在 alpha.1 建立两个真实会话，换 0.4.0-rc.1 安装候选后分别核 Standard 冷切和 PTC 热切的首请求。`workflow-use-storage` 使用旧读取器证明不能降级混写。

`skill-loader-consumption` 的 `direct` 用例让原版 Web Standard、Creator 普通读同一提供方加载时才给出的 可选 `whenToUse`、`path` 和 URL 定位，不访问该地址，也不据此准许持续选用。`node --test tests/skill-loader-catalog.test.mjs` 在同一宿主上与原生读对照，另核持久化关、权限变化、固定执行主机和已声明的元数据变化。

`skill-loader-check` 包含 `authoring`：直装归档后从安装目录中的指南生成双语示例，单独开启作者助手。两条 PTC 会话各保留本人组合。对同一分页任务分别读正常页 11–19 和 11–20，保留业务输出、另查当步正文，比较每次调用与允许复用。脚本模型不替使用者决定补正或送审。完整归档与回归命令见[实施计划](../../../docs/skill-loading-plan.md#tests)。

`skill-loader-upgrade` 在原宿主建态，换目标 CLI 冷开同一隔离目录。跨引擎直接升级时核对旧包仍安装、已选择但因 `engines.dsh` 被拒，再更新；v0.26.0（`8732541e13729ec65a96909d467f3028f251f314`）和 v0.27.0（`c79259872139a43c97164fbc803e3f1e276f04e6`）以及 v0.27.1（`074fb8902d15fbb399efce16fb48e4914422b201`）均从 alpha.2 切换到 rc.1。v0.28.0（`33bb84bc1bf7ea94516f5c257b1ef74ec7e1417a`）、v0.29.0（`bd9ce71e659789d207c93890c3b2b7148fd96e43`）与 v0.29.1（`a6b34cad8161a6c0375ec97147b493777a0d921d`）在 RC.1 同宿主上原位升级，核对两次冷开。v0.18.1、v0.26.0、v0.27.0、v0.27.1、v0.28.0、v0.29.0 和 v0.29.1 另验停用直升保持停用。需 Git 标签 `v0.22.0` 指向 `c0eb046e6c48cba399494e232cf03023b25ae22e`、 `v0.16.0` 指向 `e6ee6f52ea7cfb8df244b739bcbd15da64a7c91f`、`v0.17.0` 指向 `40bd3a5841ab40ef62ea251e64922ddd0269b150`、`v0.18.0` 指向 `002f0abdef950be7af8badcc288ad7528ce3da31`、`v0.18.1` 指向 `43c6db7eb10d9662445249829e61cd40990f2d75`、`v0.19.0` 指向 `fd9a3ade1bd85d5d9db03a955e827dbf1e451c75`、`v0.20.0` 指向 `4883fca1fb2453819782d404a8927b7d398c012b`、`v0.21.0` 指向 `3cce45082a0d3ed99534418fb2caa06bfcfd7284`，按同版 pnpm 从该标签归档重包、核对旧版全部散列。独立 HTTP Web 先安装旧包，冷启动建立真实用途、委派、任务引用、裁决与适用版本的第 2 代票位；不禁用或卸载，直接用管理器从另一文件路径安装新归档。核安装文件、实际 `application`、冷启后的原生加载器与同一会话原引用。只针对该路径，不承诺任意目录、注册表或重复相同路径能覆盖安装。

同宿主另含 v0.29.2（`048388dbedb6c8aec3a96ae39597f9794435e71d`）和 v0.30.0（`0b27d5ffda967f4f61d380289f1a62ce42eec648`）直接升级与停用直升。v0.30.0 已退役手填裁决及主动租约，从实际单文档映射、部分答复、无租约责任和绑定水位建态，核两次冷开和原件不变。共 19 项直接升级、9 项停用直升和一次 0.23.0 冷热切换。

`delivery-web` 中核 L1 责任代次的用例为目标工作区显式开启 `windows.injectT`；其他路径保持缺省关闭。该组在原版 Standard 与 PTC 上走真实直属发信、结算、回件选择、当前投递、压缩重开和撤权。`delivery-interleaved` 另查同人多轮、结算及忙闲实收；`delivery-switch` 查在途切换。`delivery-web` 的进程中断只接受阶段回执与退出码 86 同时匹配，再用同一私有 HOME 冷开。`delivery.spec.mjs` 通过同一个浏览器入口直连授权、在办全表与未结原件。开发时可在同一归档环境单独运行 `node --test tests/delivery-web*.test.mjs`，不要以无归档的默认跳过代替。

`delivery-web-groups` 以同一位发送者的申请和撤回为对照，在真实 Standard / PTC 上核零增量、按组未办与历史、L1 随步摘要及压缩后冷重开的逐块供文。`delivery.spec.mjs` 另核只读和书签、65 件跨页预览、双窗口冲突与后到新件、冷启整批恢复、圈定后同人三轮五件及单件撤销。仅用合成输入和隔离工作区。

同样校验重包散列的三个 alpha.1 起点：`v0.24.0`（`4b25fdeac61328c5a07ead40f18f11a888457ade`）、`v0.25.0`（`7dcf1a991258b6e9f4c5922f5f4b9c386558da83`）、`v0.25.1`（`d0c67296c716ce60fb9e179ab0464741fc8fb6f8`）。[升级用例](../../skill-loader-upgrade.test.mjs)逐一核 Git 提交和完整 SHA-256。

短查：只设新宿主和私盘临时目录可跑 `node --test tests/upgrade-host.test.mjs` 与 `node scripts/verify-silent-request-readiness.mjs`，不代替真实升级。另备 alpha.1、`v0.25.1` 标签和候选只读归档双参数后可单跑 `DSH_SKILL_LOADER_REQUIRED=1 node --test --test-name-pattern="upgrades 0[.]25[.]1" tests/skill-loader-upgrade.test.mjs`。完整矩阵不加筛选；缺任一必要旧宿主、标签或旧包不得当作通过。

保持同一已核定提交与归档。按前述版本安装，设定 CLI 根、私有磁盘临时目录（不在 `/tmp` 或 tmpfs），以及只读归档 `DSH_CONTROLS_TARBALL` 和完整散列 `DSH_CONTROLS_TARBALL_SHA256`。强制模式不允许缺件跳过。

```sh
export TMP="$TMPDIR" TEMP="$TMPDIR" DSH_SKILL_LOADER_REQUIRED=1
# Independent input: absolute release directory containing SHA256SUMS, never an active profile.
export DSH_WORKFLOWS_ENGINEERING_ROOT="${ENGINEERING_RELEASES:?}/v0.11.0"
node scripts/test.mjs tests/skill-loader-{upgrade,check,policy,consumption,switch,recovery}.test.mjs tests/delivery-{web,web-groups,interleaved,switch}.test.mjs
```

私有 `TMPDIR` 放在所有 Git 仓库和源码包之外，避免原生项目 Skill 向上找到外层 `.git`，或 Node 通过同名自引用解析到开发树。`skill-loader-recovery` 在同一归档输入下测试两档撤权、原生工具剪枝、摘要中断与成功替换、批量结束及未计价的模型。部分压缩在原生工作轮内调用宿主 `compactRegion`，检查摘要覆盖位置和保留尾段，不伪造摘要事件。仅未知窗口例通过 Standard 的 `compaction-basic.auto=false` 支持没有 `contextWindow` 的本地模型（否则宿主先拒绝调用）。这些测试不计量线上缓存命中或价格。

<a id="inbox-perf"></a>
### 长会话与正文复用

沿用上述私盘、宿主、只读归档和校验值。源码列不设 `DSH_MATTPOCOCK_BUNDLE_ROOT`；解包列指向该归档的 `package` 目录。以下均在隔离环境执行，`body-reuse-web` 使用原版会话的真实请求及原始工具记录；两个性能门禁使用不同指标，不互相代替。

```sh
node --test tests/delivery-{current,probe,surface}.test.mjs tests/inbox-perf.test.mjs tests/workflow-skill-results.test.mjs
node --test tests/body-reuse-web.test.mjs
node scripts/inbox-perf.mjs
# Compare source and unpacked worker entries. The opt-in bench needs real CPU and RAM headroom.
node --test tests/{compute-pool,delivery-source-index,workflow-recovery,skill-loader-recovery}.test.mjs
WORKFLOWS_COMPUTE_BENCH=1 node --test --test-concurrency=1 tests/{compute-pool,delivery-source-index}.test.mjs
DSH_INBOX_PERF_LARGE_WEB=1 DSH_INBOX_PERF_WIDE_WEB=1 node --test tests/inbox-perf-web.test.mjs
```

JSONL 使用真实持久层、合成身份及内存父会话。每组先单报首次，再量 30 个热步；无任务的收件准备 P95 ≤50 ms，且不得查子会话或遍历目录。含真正交接、完整列表、跨提交刷新对照。Web 在独立 HOME 中装归档，脚本模型驱动 Standard 的 31 次真实工作请求，计 30 个步间；开、曾开后关分别相对同条件从未开启 P95 增量 ≤250 ms。默认 1 个项目、8 个历史成员；`LARGE_WEB` 追加 194 个项目、8 个成员，`WIDE_WEB` 追加 194 个项目、245 个成员。后者用工作区短文件读取代替每步主动列全部子代理，避免把被测之外的显式目录操作混入负载。禁止把这些指标当成现场整步耗时、计费或主线程独占比例。

浏览器运行时单独安装，不进入插件依赖或归档。可复用下列固定版本；没有时在私有盘准备 `PW`（空目录的绝对路径，非共享 Profile）：

```sh
cp tests/fixtures/skill-loader-web/web-runtime/package{,-lock}.json "$PW/"
export PLAYWRIGHT_BROWSERS_PATH="$PW/browsers"
npm ci --prefix "$PW" --cache "$PW/npm-cache"
node "$PW/node_modules/@playwright/test/cli.js" install chromium --only-shell
node scripts/skill-loader-browser.mjs
```

`skill-loader-settings.spec.mjs` 核设置导航、预设确认、多范围草稿，以及 T 摘要只对选定工作区保存、冷开和关闭。`delivery.spec.mjs` 用原生 `workflows_mapping` 的 `map` 绑定一次 `.agents/worktrees/` 中的隔离项目文档，在「数据与历史 → 会话状态查看」刷新任务引用与文档占位，对照 9/8 超位、暂停、签收、归还和旧修订；核对设置页原表、输入区 T 详情和仅配置的模型读面；裁决映射另验部分答复、原件失效及聊天草稿不写原文。该文件也覆盖中英文设置、深浅主题下十分类的宽度、监督跨范围提示、独立授权、会话恢复与输入区折叠（桌面及 320/390 CSS px，折叠高度、水平边界、偏好、待裁决与展开后操作）。`delivery-policy.test.mjs` 验证独立修订、成员工具和拒绝水位；`delivery-mounted.test.mjs` 验证实际调用与历史切点。输入框的文档来源与进度文字分开操作：分别核对完成、进行中、阻塞的文字色、筛选后的节点与原因、标题和正文层次、键盘连续切换与 Esc 回焦、手机宽度及桌面单行高度。

`authoring-session.spec.mjs` 在两个浏览器上下文分别操作工作流设置和原生工作区侧栏，按宿主实际新增的会话 ID 对账。先核未发言时的一次性消费和输入区标记，再由隔离宿主投递相同斜杠输入推进首轮（原生「新会话」会复用空会话）。对照原生 `skills/list`、送到脚本模型的首轮目录、正文、归属与工具，特别核对只有专用创作主会话在首次请求就有 `workflows_edit`；复查后续普通会话、窄屏刷新、再指定后取消及冷开身份。

实页由 Playwright Test 1.66.1 与匹配的无头 Chromium 161.0.8219.4（开启浏览器沙箱）执行 `tests/skill-loader-settings.spec.mjs`、`tests/delivery.spec.mjs`、`tests/recommendation-policy.spec.mjs` 和本目录的 `authoring-session.spec.mjs`。保留原版 Web 的 HTTP、客户端模块、登录交接和插件管理器；每次启动仅监听独立回环端口。业务操作走实页，独立读取走原生注册表、配置与 Host 网关。不同编辑器使用各自浏览器上下文。隔离进程退出后收回临时资料，默认无截图、录像或追踪。

实页、`policy` 和 `check` 将已核散列的私有 tgz 直接交给原生管理器，校验安装文件及项目锁中的 YAML 依赖完整性。管理器可能需要从官方源解析依赖；隔离的是 Profile 和模型，不承诺整个安装过程离线。`switch` 及 `consumption` 保留从同一包解包目录安装的对照（含有意缺件试验）。`settings.mjs` 核继承、保留的预设修订及压缩后跨进程恢复；`check.mjs` 查真实 Standard/PTC 首步、更新声明、业务结果与尾查、压缩换窗、原引用退出、同名来源和工具遮蔽。仅替换模型端为确定性的本地响应，不证明外部模型遵循或纯文字离场时主动查询。
