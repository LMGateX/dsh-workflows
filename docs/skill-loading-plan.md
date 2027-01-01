# 可选 Skill 加载器｜实施与接续计划

**2026-12-21 · 0.16.0 实施对照。** P0–P5 已合入，P6 对照同一候选交付指南和整包实测入口。测试结果、独立复核与最后发行状态只认[验证记录](release-validation.md)及对应发行物，不以本计划代替。工程工作流 v0.9.0 只是消费样例，不自动绑定或切换。本文不授予外发、安装或重启权限。

- P0/P3：原版 Web 根桥 `Config.next` 与受支持预设内选择器；未选择不换原模块。真实流程见[加载器与退出](workflow-guide.md#temporary-uses)。
- P1/P2：`skills.persistentUse`、完整意图 `policyVersion:2`、原域用途行版本 2，旧历史按原前缀验证。[预算与证据](architecture.md) · [迁移与回退](../MIGRATION.md)。
- P3/P4：简式加载自动关联操作号，独立工具仍按原号与修订操作。实际调用步骤核验 `required`，不使用业务 `intent`。P5 的[作者示例](workflow-author-guide.md#handoff-lab)随包提供。
- 下文「接手先读」至「操作一致性」保留开工时的问题、建议和停止条件，非当前待办。重建用[当前命令](#tests)。

[交付规格 S1–S6](skill-loading-spec.md) · [验收表 V01–V15](skill-loading-verification.md) · [工具和创作助手双语成稿](skill-loading-authoring.md) · [旧版运行路径](https://github.com/LMGateX/dsh-workflows/blob/v0.15.0/docs/architecture.md)

## 接手先读

1. 确认实际仓库 `LMGateX/dsh-workflows`。本方案基线 `2958c6e4d9dcdfd4c67411caf135bc9b5e941a4a`（v0.15.0）。按[仓库约定](../AGENTS.md)核新的官方主线、未提交的本组文档及任何用户更改；换检出前要把约定文档安全带到工作位置。先比较基线与实际目标差异，不重置用户文件。
2. 读上面三份文档和[宿主能力](host-capabilities.md)。核 [engines、包管理器与补丁入口](../package.json#L497-L521)；基线原版 DSH `0.3.0-rc.4`，Node `24.22.3`，pnpm `11.8.0`。从运行安装锚点查同版包，依锁构建。新版本若改变插件归属或支持面，先重做下述最小验证，不硬套旧声明。
3. 第一个实际动作是 **P0**：在隔离的同版 Web 环境验证可逆切换。不先大改加载器、打包生产候选、改用户配置或开发宿主。P1、P2、P5 可做独立准备；P0 失败只冻结依赖它的切换集成。
4. 使用原工作流和项目授权做实施、评审、清退。这里仅写本次的交付、前驱、输入来源、边界和判据；不另抄业务流程。输入从本仓和同版干净宿主构造。不需任何业务工单、付费模型或真实账户。

## 已查到什么，还缺什么

- [当前补丁](../cordis.patch.yml)只插入自身。DSH 安装包内 `@deepseek-ai/dsh-base/cordis.patch.yml` 定义三个入口，Web 的 `@deepseek-ai/dsh-web-app/cordis.patch.yml` 在根部禁用 `skill-filesystem` 与 `tool-skill`，保留注册表。`presets/{standard,ptc,cordis}.patch.yml` 的 `config.plugins` 各自挂载 `tool-skill`。Creator 有 `excludedSkills`。`chat`、`minimal` 无该入口。
- 本轮仅在内存对出厂声明做过静态取证。`@deepseek-ai/cordis-plugin-include` 1.2.1 的 `parseEntryYaml`、`applyEntryPatches`：禁用根行无变化；`preset-standard:tool-skill` 找不到，改 `name` 是断言失败；仅写 `config.plugins` 丢预设 ID。按出厂声明构造完整预设覆盖，逐项比较只变一个子项，三个列表分别仍有 24、24、23 个直接子项。高优先级覆盖可使其中一个保持原生；去掉候选层后原始配置恢复。**这不是启动、装包或用户自定义组合的通过证据。**
- `@deepseek-ai/dsh-agent-preset-registry/src/{index,mount}.ts` 提前装配预设且同 ID 不能重注册；`@deepseek-ai/dsh-tool-skill/src/index.ts` 注册工具、直接调用监听、初始与替换目录。覆盖同名工具不能移除旧监听。`@deepseek-ai/dsh-app-boot` 会叠加 Profile、Home、调用层；热重挂不等于启动。
- 待证：预设作用域内能否使用同一个包的适配入口，在首次装配前稳定读到本次启动的选择，开启时只运行新插件，关闭时只运行同版原生模块；不能为此改安装文件、手工改用户补丁或注入第二套启动脚本。

## 交付顺序与唯一写区

`after` 是可接受交付的前驱，不是缺输入时的等待借口。P0–P6 是计划编号，不是跟踪器里已在办的票。下列文件是基线导航；行号不是 API。

| 编号 / 结果 | after | 主写区、第一份输入与交付检查 |
| --- | --- | --- |
| P0 · 证明可切可退的最小装配 | 无 | 独占隔离样机与切换夹具。由该项从同版出厂声明建立 Web 基线，给最小替换体一个可单独辨认的测试结果；验证真实模块归属、原生恢复、无双监听和热重挂不提前生效。V01、V03 与 V02 的装配部分，不等设置页面。返回精确可行边界和可复用夹具，不等业务加载器。 |
| P1 · 策略与关闭语义 | 无 | [策略](../src/controls/policy.ts)、校验、持久化、[模型接口](../src/model-tool-contract.ts)、[控制页](../src/client.ts)与相应测试。由 0.15.0 产生旧稀疏设置、工作区覆盖和旧客户端请求；交纯解析、读写、页面草稿和关闭通知契约，独立核 V04–05 的策略部分；不等 P3 撤回接线或 P4 实页。 |
| P2 · 一套可恢复用途与弹性预算 | 无 | [用途存储](../src/workflows/use-storage.ts)、预算计算和状态投影的新独立模块。用真实旧操作与可控制的压力快照，交无 UI、无需新加载器的恢复和并发测试，V09、V12、V13 的存储部分。 |
| P3 · 唯一加载入口与上下文 | P0、P1、P2 | 由该项独占 [包声明](../package.json)、[补丁](../cordis.patch.yml)、[装配](../src/index.ts)、[Host](../src/host.ts)、[用途](../src/workflows/skill-use.ts)、[角色](../src/workflows/role.ts)、关联的目录与重放文件。接入 P0 已证明的适配方式，复用 P1/P2；V01、V03、V02 的实际装配部分及 V06–09、V12–13 的真实步骤；完整页面归 P4。 |
| P4 · 本步检查、尾查及运行状态展示 | P3 | 接续 P3 交还的 Host/用途写区和 P1 交还的设置页，按真实事实施行查询、停用、撤回与受约束检查。另核 PTC SDK 和首次/更新目录。实页完整 V02、V04–05 及 V10–11。 |
| P5 · 双语作者规则与示例 | 无 | [创作助手](../examples/workflow-authoring/workflow-authoring/SKILL.md)和中文稿、作者指南、对应测试。以[定稿候选](skill-loading-authoring.md#chapter)和自建示例验证 V14 的文字与发现性；实际集成结果归 P6。独立助手不是工程集合第 32 项。 |
| P6 · 同一候选整体交付 | P4、P5 | 统一运行说明、迁移/回退、包清单与验证记录。用完整候选和实际归档跑 V14–15 及受影响的高风险路径，核授权范围内的真实同版宿主。 |

**输入和共享边界。** P0 自带启动选择的最小可保存载体和隔离 Profile；不能用替换真实宿主代码模拟成功。P1 只接策略和页面草稿，实际启动状态从 P3 接线后由 P4 接入；P1 不以 P3 的 UI 为先决。P2 先在现有调用面保持可读，引入独立候选计算；与旧 `maxActive` 关联的写路径在 P3 同步切换。共享测试 `workflow-role.test.mjs` 按 P3 → P4 移交；P0、P2 的独立夹具不抢写。P5 不依赖最终加载器；只有 P6 对两者的组合负责。验收不倒等 P6。

## 实施要点和停止条件

### P0 / P3 · 处理预设而不接管其他功能

- 先用同版默认安装的导出清单解析实际补丁顺序，计算只读的原始投影与目标投影。优先验证受支持声明的**同包选择器**：原加载器所在作用域读取本次启动固定的选择，通过 Cordis 插件生命周期挂一个实现，关闭分支须挂原模块自身。完整声明由同一受支持版本生成并核对保留字段、顺序、表达式、过滤和来源。禁止靠模块同名遮盖、全局替换依赖、手改现用预设或额外服务。
- 分开“保存的下一次意向”和“本次启动已经采用的值”。试验必须判别进程冷启动与同进程 HMR，不能使用每次重新创建的插件运行 ID 充当启动 ID。设置保存不重挂当前实现。若出厂组合以外的声明无法保真，跳过该范围并显示原因；若适配层会覆盖其他声明、早于开关生效或无法可靠恢复，停止该路径，保留原生并交回最小反例。不得以重写全部自定义预设或修改 DSH 解决。
- 首次目录、增量目录、用户直调、权限过滤、工具定义、资源定位归同一加载入口。复核 [工作流归属](../src/workflows/identity.ts#L57-L71) 读取的目录来源。原生目录仅按名称、说明与完整性去重，恢复旧会话要让当前加载协议取代旧提示；回到原生后不让历史 `mode` 说明继续指挥旧工具。不要删除原始用户输入。

### P1 · 逐叶策略和撤回

建议叶 `skills.persistentUse`，缺省允许，和插件总闸 `skills.enabled` 分开。同步更新封闭字段解析、来源标识、变更预览、授权保存、完整意图读写、客户端、模型参数说明和兼容检查。旧版声明不认识新叶，优先在已有配置域采用有版本的保存约定，封住旧客户端全量覆盖禁用规则的路径；空值与 false 不混用。不要为避冲突把整份策略改成默认值。

[现有撤回](../src/host.ts#L2284-L2289)一起收回本人提醒与临时用途。拆出仅影响用途的谓词；总闸关闭才按原规则影响两者。持久策略先阻断，引用域再清退；确认失败必须继续阻断重开。`skills-disabled`、单项策略禁用、权限撤销和来源不明在状态与界面可区分。复查[重新开启前检查](../src/host.ts#L2232-L2247)。

<a id="storage"></a>
### P2 · 容量和旧数据不能共用一个常量

- [旧版解析器](../src/workflows/use-storage.ts#L63-L81)逐项重放，历史任一步曾超过六个用途就不能回读，即使后来全部结束。[分页](../src/workflows/skill-use.ts#L62-L71)、[新增判断](../src/workflows/skill-use.ts#L237-L246)和解码安全限额要拆开。保持单宿主、按会话创建身份、可重放、无正文落账，旧历史只按其自身契约校验，不按当前压力重判。
- **建议单一权威版本化记录**：旧数据先只读解析，首次获准写入才在同一存储域以原修订条件提交新格式，保留原用途、关闭原因、原操作号和重放语义。损坏拒载，不空表覆盖。先验证仓库存储服务支持该边界。若需要另开域，先解决恢复权威、故障中断和旧引用复活问题再迁移，不能双写碰运气。
- **退回原生加载器不等于降级包。** 前者必须原地可用；后者不能承诺旧包可直接读新策略或超六历史。实施前明确支持矩阵、隔离备份与回读预演；若必须退旧包，用与旧版匹配且单独授权的完整备份，说明可能丢失的后续资料和过期用途，禁止覆盖现用资料或自动恢复权限。未解决前不得把“直接装旧包”写成安全回退。
- 以实际路由、可用窗口、请求压力和已知预留为输入。核实 `@deepseek-ai/dsh-token-meter` 的 `measure(session, requestHeader?)`、`@deepseek-ai/dsh-llm` 的 `resolveModelInfo` 和 `request/context`。窗口可能缺失，历史 `contextPressure` 可能对应上一路由。仅在量算时点和来源相符时抵扣原区；并计本步其他未入账输入。

  `预计总量 = 当前压力 − 其中确证会被替换的旧区 + 去重后的完整候选区 + 其他待加入输入`。

  与扣除回答、后续工具和估算误差后的安全边界比较；能确认压缩阈值时取更紧者，不重复扣余量。候选区含标题、资源指针、短因和通知。同一程序内相继新增要读已提交的候选，不能都从空闲快照扣。用修订和有效性复核，不对每个子调用扫描长历史。不得混淆宿主预留 tokens 与字节。
- 信息不足时建议不扩大已确认的占用；为没有可靠计量的新会话准备明示且经过隔离验证的保守预算（可先用旧 64 KiB 作对照，不设成正常路由统一上限）。实际安全余量、后备阈值、历史防滥用上限是工程参数，须由 P2 证据说明，不能自行声称已由用户选定。

<a id="operations"></a>
### P3 / P4 · 操作一致性、使用期与查询

- 共享解析、核权、来源和写入服务，不由内层工具在未授权时模拟一次外层批准。复用 `ToolStep` 和 [PTC 当前有效声明](../src/workflows/role.ts#L57-L92)。涉及普通读取和持续写入两种权限时核两者；若本机规则无法等效保护，拒该持续路径，说明缺口。
- 旧管理工具写入继续用显式操作号与修订。新 `skill` 的简式调用须有服务端可重查身份：优先用当前调用已验证的稳定 ID 关联同一操作，在会话内返回短操作号与 `useId`，重复提交同一调用不能重复写；不同调用同一有效方法默认复用，只有显式 `add` 新增。未知回执先用原号查 `operation`；若回执连号也没送达，用活动/关闭列表按方法找回原号，不能凭“未见”补写。若无法证明自动关联可靠，在持久化分支显式要求操作号和修订，并同步全部 SDK、示例和兼容说明后再验，不把缺标识的重试当成新选择。
- 工作流调用方在成对方法开始持续使用时给出预期集合；P3 核实真实声明入口（可试在启动主要用途时传递所需名称并绑定该用途的有效期），P4 按作用域重核。不得按名称猜配对、仅按已选项反推需要哪些，或从任意描述自动扩大权限。先验只选甲而漏乙仍能提示，再验声明期结束不误报。若使用期协议需持久化组合字段，先由 P2 同步版本和回退契约。
- `check(required)` 使用当前步骤、会话、方法来源版本、有效用途与真实区段。步骤准备成功不等于替换成功；[写入或复用](../src/workflows/skill-use.ts#L323-L342)后核实际投影。旧步骤、同一程序刚新选、已失效或被遮蔽的引用不能冒充完整。成功只回短状态。缺项原因至少区分未选择、尚未提供、不可用；无权披露时只回安全错误。只读调用不得写使用记录或自动恢复。
- 插件自动维护的是技术状态。若某动作已有明确约束，先验证原版 `tools.guard` 和 PTC 子调用 `toolStep` 路径，只核本步已准备且仍有效的事实，不能在同步 guard 内异步重建，不能锁死整个 `run_code`。不以文本猜业务动作，不要求业务 `intent`，不另造每步打卡。活动项列表不能代替预期集合。
- 阶段尾查优先：等待本阶段最后一个子调用返回，保留业务输出，再用 `check` 核所需方法并输出短结果；必要时请求有权补的缺文。若下一步已实际恢复，直接用，不重复加载。先查再做与末尾查是不同次序；不能用尾查追认前一个动作。

<a id="tests"></a>
## 怎么跑，怎样收尾

在干净的完整候选提交运行。前置：Linux，Node 24.22.3、pnpm 11.8.0，`dsh` 命令与 `DSH_CONTROLS_HOST_ROOT` 对应原版 npm CLI 0.4.1-alpha.2；另设 `DSH_CONTROLS_041_ALPHA1_HOST_ROOT` 为 0.4.1-alpha.1 根（0.35–0.36 起点），`DSH_CONTROLS_RC1_HOST_ROOT` 为 0.4.0-rc.1 根（0.28–0.34 起点）， `DSH_CONTROLS_ALPHA2_HOST_ROOT` 为 0.4.0-alpha.2 根（0.26–0.27.1 起点），`DSH_CONTROLS_ALPHA1_HOST_ROOT` 为原版 npm CLI 0.4.0-alpha.1 根（0.23–0.25.1 起点）， `DSH_CONTROLS_OLD_HOST_ROOT` 为原版 npm CLI 0.3.0-rc.4 根，专用于旧态；`RUN` 为私有磁盘上的空目录绝对路径。按[实页夹具](../tests/fixtures/skill-loader-web/README.md)准备固定的 Playwright 运行时与 `PLAYWRIGHT_BROWSERS_PATH`，不复用用户 Profile。以下 Bash 命令不发布、不重启在用服务。

```bash
set -euo pipefail
export DSH_WORKFLOWS_023_TARBALL="${DSH_WORKFLOWS_023_TARBALL:?v0.23.0 release tgz}" DSH_WORKFLOWS_V023_ROOT="${DSH_WORKFLOWS_V023_ROOT:?v0.23.0 source with dependencies}"
umask 022  # RUN 已独立设为 0700；保留 Git / tar 文件模式
mkdir "$RUN/tmp" "$RUN/old" "$RUN/extract"
export TMPDIR="$RUN/tmp" TMP="$RUN/tmp" TEMP="$RUN/tmp"
export DSH_RECOVERY_HOST_ROOT="$DSH_CONTROLS_HOST_ROOT" DSH_NAVIGATION_HOST_ROOT="$DSH_CONTROLS_HOST_ROOT"
export MATTPOCOCK_SKILLS_SOURCE="${MATTPOCOCK_SKILLS_SOURCE:?independent tagged input repository}" DSH_WORKFLOWS_ENGINEERING_ROOT="${DSH_WORKFLOWS_ENGINEERING_ROOT:?engineering v0.11.0 release}"
export DSH_RECOVERY_NATIVE_REQUIRED=1 DSH_NAVIGATION_NATIVE_REQUIRED=1 DSH_SKILL_LOADER_REQUIRED=1 DSH_TEST_REQUIRE_ALL=1
test "$(git rev-parse v0.15.0^{commit})" = 2958c6e4d9dcdfd4c67411caf135bc9b5e941a4a
git archive v0.15.0 | tar -x -C "$RUN/old"
pnpm --dir "$RUN/old" install --frozen-lockfile
export DSH_CONTROLS_PREVIOUS_ROOT="$RUN/old" DSH_WORKFLOWS_PREVIOUS_ROOT="$RUN/old"
pnpm install --frozen-lockfile
pnpm run build
node scripts/verify-package.mjs --prepack
git rev-parse HEAD > "$RUN/source-commit"
pnpm --version > "$RUN/pnpm-version"
pnpm pack --json --skip-manifest-obfuscation --pack-destination "$RUN" > "$RUN/pack.json"
tgz="$RUN/lmgatex-dsh-workflows-0.36.1.tgz"
sha256sum "$tgz" > "$RUN/sha256"
stat -c %s "$tgz" > "$RUN/size"
chmod 444 "$tgz" "$RUN"/{source-commit,pnpm-version,sha256,size,pack.json}
proof=(--tarball "$tgz" --sha256-file "$RUN/sha256" --size-file "$RUN/size"
       --source-commit-file "$RUN/source-commit" --pnpm-version-file "$RUN/pnpm-version")
node scripts/verify-package.mjs "${proof[@]}"
tar -xzf "$tgz" -C "$RUN/extract"
export DSH_CONTROLS_TARBALL="$tgz" DSH_CONTROLS_TARBALL_SHA256="$(cut -d" " -f1 "$RUN/sha256")"
unset DSH_MATTPOCOCK_BUNDLE_ROOT DSH_CONTROLS_CLIENT_BUNDLE
node scripts/test.mjs --release "$RUN/node-report.json"
node scripts/verify-isolated-dsh.mjs --source "$PWD" "${proof[@]}" --evidence-dir "$RUN/isolated"
node scripts/skill-loader-browser.mjs
# 仅在测试实际使用解包入口时，--release 另行调度包侧检查。
test -s "$RUN/node-report.json"
sha256sum -c "$RUN/sha256"
git diff --exit-code
```

- [选择依据](adr/0005-passive-slots-and-test-scope.md)。`--release` 不能附带子集，报告文件必须不存在。保持外部包根和客户端替换变量未设置。源码行为、同一包安装及历史升级不重复整列；按入口依赖重跑真正消费包根或客户端的检查。原版宿主隔离、浏览器和发行物核验仍各有独立职责。旧版需完整目录（含 catalog、vendor），不能只取 lib。
- [实包尾查](../tests/skill-loader-check.test.mjs)也覆盖 V14。`authoring` 子项在真实安装目录中取指南生成四对示例，分别启用作者助手和绑定，检查两组真实 PTC 请求。两种业务样本分别保留输出，再与技术 `complete` 对照；[文字试读](workflow-author-guide.md#handoff-lab)不是模型采纳率。Headless 不替代 Web，重包后不复用原散列。
- 固定同一最终比较做规格与规范独立复核；补记真实测试、限制、未跑项及回退结果，不修改旧版验收数字。按授权交回候选和缺口。不得自动发布、安装到在用 Profile、修改 SDK、启动或重启真实 DSH。

### 测试如何伸缩

日常指定 `node scripts/test.mjs --files tests/delivery-map.test.mjs tests/input-progress.test.mjs`，空选报错；`pnpm test` 无参仍跑默认套件，不代表发行已验。完整历史扩展用 `DSH_UPGRADE_MATRIX=all`，取代默认代表集，不与其叠跑。

`pnpm test` 与 `node scripts/skill-loader-browser.mjs` 共用[调度器](../scripts/lib/test-pool.mjs)。前者默认发现所有 `tests/*.test.mjs`，也可传入精确文件名，如 `node scripts/test.mjs tests/skill-loader-upgrade.test.mjs`。带硬性计时断言的套件及十一名子代理集中回件的单项先在低干扰阶段运行，避免与本次大批冷启动争用 CPU，原时限不变。其余普通测试按文件隔离。显式登记的慢套件按顶层用例拆分；一次建态、安装、重启、复查和其中的子断言不拆分。实页先用 Playwright 原生发现，在独立目录按场景分片，最后逐项比对发现和通过的 ID。空选、错选、重复或漏跑不会报成全量通过。

每秒采样 CPU 忙碌度、可用核数、cgroup 配额、可用内存及 Linux 的内存与 I/O 压力（可用时）。从小并发起步，连续有余量才扩容；CPU 忙碌达到 75% 或压力过高，暂停新任务，不中断在途工作。持续无余量且没有在跑的任务，超时后明确报未运行。`DSH_TEST_MAX_JOBS` 可为单次运行设正整数上限，不会强制开足。多个入口同时跑时分别设上限。日志记录限额变化、峰值、耗时与计数；检查完整结果，不按任务数代替断言数。普通开发运行可选输入缺失导致的跳过仍须单列。发行时 `DSH_TEST_REQUIRE_ALL=1` 将跳过、待办等不完整结果视为失败，须备齐上文和[实页夹具](../tests/fixtures/skill-loader-web/README.md)所列的额外输入。
