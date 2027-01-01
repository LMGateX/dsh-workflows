# Workflows 0.36.1 · DSH 0.4.1-alpha.2

精确匹配 [alpha.2 标签](https://github.com/deepseek-ai/deepseek-harness/tree/361c7c02f1cdfd9afb63042cbbdf7f909d127754)，对照 [alpha.1 到 alpha.2 的差异](https://github.com/deepseek-ai/deepseek-harness/compare/dsh-v0.4.1-alpha.1...dsh-v0.4.1-alpha.2)。以下 0.35.0 记录仅作历史对照。

- [Cordis Fiber](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.1-alpha.2/docs/upgrade-guide/v0.4.1-alpha.1/cordis-fiber-settle/guide.zh.md)：先保留 Fiber 再等待激活。可选 Host 使用 `settle()`，等待依赖不阻塞普通读取，失败仍抛出。原生测试按依赖顺序启动。
- [服务可见性](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.1-alpha.2/docs/upgrade-guide/v0.4.1-alpha.1/cordis-get-visibility/guide.zh.md)：客户端用单参数 `get`。不依赖布尔监听器释放结果、不写 `fiber.inject`，无需迁移这两处接口。
- [PTC 渲染器](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.1-alpha.2/packages/core/tool-registry-ptc/src/ts-types.ts#L414-L440) 把带标题的输出联合类型提到共享声明区。原版 Web 的 `SdkScheduledTask` 会触发旧解析器拒绝整个 SDK。现保留类型声明，只从独立工具段提取名称；声明不能替代当步注册身份与实际派发证据。

# Workflows 0.35.0 · DSH 0.4.1-alpha.1

只支持 [CLI `0.4.1-alpha.1`](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/apps/cli/package.json#L1-L5)（`c66d0951`）。从 0.34.0 的宿主逐段比较 [rc.1 → rc.2](https://github.com/deepseek-ai/deepseek-harness/compare/dsh-v0.4.0-rc.1...dsh-v0.4.0-rc.2)、[rc.2 → 0.4.1-alpha.1](https://github.com/deepseek-ai/deepseek-harness/compare/dsh-v0.4.0-rc.2...dsh-v0.4.1-alpha.1)。按离开的版本查指南：目标树无 `v0.4.0-rc.1` 目录，`v0.4.0-rc.2` 有一项；另按[目标目录](https://github.com/deepseek-ai/deepseek-harness/tree/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1)筛查该预发布标签的变更。

[宿主版本检查](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/boot/app-boot/src/plugin-compatibility.ts#L44-L68)优先采用 `engines.dsh`。旧包的精确声明不匹配，不能只换 CLI。插件清单、SDK 依赖和[启动桥](../src/bridge.ts)一起切换，桥还核对 Web 包、原生 Skill 工具和完整出厂声明。旧 CLI 只用来重建升级前的状态。

## Web 预设：只有两个内置加载器入口

- [会话模式](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1/session-modes/guide.zh.md)：Web [出厂默认](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/bundle/web-app/cordis.patch.yml#L721-L724)改为 `ptc`（智能体）；`standard`（传统）默认关闭，`minimal` 默认隐藏。[随包预设](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/bundle/web-app/package.json#L51-L60)中只有 [PTC](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/bundle/web-app/presets/ptc.patch.yml#L35-L49) 和 [Standard](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/bundle/web-app/presets/standard.patch.yml#L36-L50) 声明 `tool-skill`。[加载器状态](../src/loader-state.ts)和[设置页](../src/client-loader.ts)只显示这两项。旧会话以实际挂载的版本为准，不看选择器是否显示；`chat` 和 `minimal` 不补装。
- 内置 Creator 及 `presets/cordis.patch.yml` 已删除。旧会话和定时任务保留记录的 ID；[预设注册表](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/preset/agent-preset-registry/src/index.ts#L120-L145)仅在没有自定义同名声明时把 `cordis` 解析为 `standard`，不是第三个出厂入口。**已有 `preset-cordis` 覆盖会被跳过，续聊或恢复定时任务前须重新核实原工具限制。** 插件不改用户预设；[预设切换](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1/agent-preset-select/guide.zh.md)移除的 `recompose` 不在本插件调用路径。
- 不沿用旧版整行配置。保留 [PTC 工具根、Cordis 工具与按条件启用的市场工具](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/bundle/web-app/presets/ptc.patch.yml#L119-L132)和两预设各自的 [电脑操作声明](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1/cua-preset-tools/guide.zh.md)；只在选用 Workflows 加载器并核实为原版时替换 `tool-skill`，不替修改过的列表补工具或提高 Provider 优先级。

## 为什么本步缺工具不能单独证明撤权

两段标签差异均未改动 AgentLoop 的 `agent.ts`、Tools、原生与 PTC 工具根、Skill Registry 和 `tool-skill` 的 `src`。因此仍须处理[旧版复现](release-validation.md#skill-access-gap)中的时序，不能靠升级宿主代替插件修复。

1. [Agent 创建](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/core/agent/src/index.ts#L521-L536)串行等待 `agent/created`，但 Web [先创建、再挂工作区](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/api/session-controller/src/commands.ts#L142-L163)。[步骤准备](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/core/agent-loop/src/agent.ts#L291-L353)先捕获 `ToolStep`，再装配系统提示、执行 `agent/pre-step`，实际进入才追加 `step/start`。到 pre-step 才核实工作区，不能改变本步已经固定的工具。
2. [原生根声明](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/core/tools/src/step.ts#L7-L45)按定义对象匹配；PTC 根只暴露 `run_code`，[内层绑定](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/core/tool-registry-ptc/src/index.ts#L192-L213)在该步首次查询时固定，派发时仍比对当前对象。[注册查询](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/core/tools/src/index.ts#L333-L371) `ctx.tools.getRegistration(name, agent)` 不经过工具根，不能代替步骤证据；返回空也可能只是继承项被限制。不能从 [include 回调](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/core/tools/src/index.ts#L240-L253)重入注册查询。
3. [原生目录和斜杠注入](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/skill/tool-skill/src/index.ts#L214-L264)与工具派发是不同路径，目录可在工具受限时出现。[Registry](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/skill/skill/src/index.ts#L504-L545) 的 `snapshot.complete` 表示发现是否完整，`get` 只向胜出方取正文。按 [ADR-0007](adr/0007-skill-access-continuity.md)，单次缺名、同名换对象或 `UNKNOWN_TOOL` 不能单独解释为用户撤权；未核实不供文，独立证实的限制仍生效。

## 其他接入点与证据范围

- Cordis `4.3.1-alpha.1`：[存活与就绪](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/vendor/cordis/src/fiber.ts#L378-L390)不同，加载中也可注册，确认读取器可用则要求 `ACTIVE`。[卸载同步中止](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/vendor/cordis/src/fiber.ts#L665-L675)，不得在中止回调里重启或释放同一 fiber。插件不依赖旧 `CordisError`、`uid` 或 `runtime.fibers` 数组。[bail / serial](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/vendor/cordis/src/events.ts#L251-L279) 遇 `false` 也停止；[创建监听](../src/index.ts)返回 `undefined`，让后续监听器继续运行。
- [收件准入投影](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1/inbox-admitting-projection/guide.zh.md)不替代日志：[真人输入核验](../src/runtime.ts)仍读 Agent 队列和原生事件，不读已删除的客户端 `pendingSubmissions`。[浏览器二进制结果](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1/browser-binary-results/guide.zh.md)改为 Blob；[打开交付原件](../src/client-delivery-map.ts)只传资源地址给宿主，不解码浏览器二进制或指定[旧纯文本查看器](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1/sidebar-text-preview/guide.zh.md)。[出厂 Web](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/bundle/web-app/cordis.patch.yml#L380-L386)已挂代码查看器。
- [rc.2 新文件权限](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.0-rc.2/new-text-file-permissions/guide.zh.md)及 [整文件写入](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1/file-creation-mode/guide.zh.md)涉及宿主工具和 `ctx.fs.writeText/writeBytes`；[快照资源](../src/workflows/loader.ts)用 Node 独占创建并显式设权限。插件不创建工作区、不更新环境目录，不代用户确认[安装目录](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1/workspace-installation-directory/guide.zh.md)。
- [Auto 审查](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1/auto-review-response-review/guide.zh.md)按整次回复裁决，不把同批停止当作永久撤权；[模型目录](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/docs/upgrade-guide/v0.4.1-alpha.1/pi-ai-1-12-model-catalog/guide.zh.md)容量可能变化，[预算](../src/workflows/use-pressure.ts)按实际路由核实。其余指南按摘要排除：不实现账号凭据、定时源清理或本地 Shell 提供方。

以上是源码核对。另从隔离 npm CLI 解析依赖，比对 Web 主补丁与四个预设、预设注册表、AgentLoop、Tools、PTC、Skill Registry、原生 Skill 工具及 Cordis 的相关源文件，抽查的 16 个文件文本与标签一致。不据此声称浏览器、真实模型、第三方预设、远程主机或旧会话升级已实测；执行结果见[验收记录](release-validation.md)。

## 历史适配基线（不代表当前受支持版本）

### Workflows 0.33.0 · DSH 0.4.0-rc.1

只支持 [dsh-v0.4.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1)（[源码 a27af8b2](https://github.com/deepseek-ai/deepseek-harness/tree/a27af8b2726eccfcbdbffc1c79b5100248bb81bc)）。引擎、Web 预设及 SDK 版本必须一致，旧 CLI 仅用于重建历史升级输入。

- 对照 `0.4.0-alpha.2` 至 `rc.1`：按 [LLM 类型映射指南](https://github.com/deepseek-ai/deepseek-harness/blob/a27af8b2726eccfcbdbffc1c79b5100248bb81bc/docs/upgrade-guide/v0.4.0-alpha.3/llm-type-map-declarations/guide.zh.md)把所有消息来源声明迁到 `@deepseek-ai/dsh-llm/types`。运行时函数仍从包根导入；不改消息内容或历史存储。
- [正文宽度变量](https://github.com/deepseek-ai/deepseek-harness/blob/a27af8b2726eccfcbdbffc1c79b5100248bb81bc/docs/upgrade-guide/v0.4.0-alpha.2/transcript-width-variables/guide.zh.md)不影响正文外的输入区。工作区仍以宿主会话归属和工作区 ID 核验，不把多目录支持当成额外的写权限。子会话继续按继承前缀区分自身事件，不重设 fork 预设。
- 已核对其余指南：原生 PTC 不传已删除的执行模式；本插件不组装命令或输入触发服务，不提供 Computer Use、Forge、搜索、滚动标记和停止接口，也不改新会话的 Team 默认值，无相应迁移。

- 运行时、Web 客户端和内置工具按同一版 SDK 编译。默认预设桥同时检查宿主、Web 包、工具和原始预设，拒绝旧版本或用户改过的入口。原生 PTC 不再设置 `executionMode`。
- 文档映射只认受控工作区 ID 和当前主环境。经真宿主文件系统和会话策略核定目录、目标与提供方；不把模型传入的根、子会话路径或其他执行世界当作本地文件。缺失、远程不等价、链接或读中变化不提供映射数。
- 自动压力提示按该宿主阈值；摘要自身的可用预算是独立条件。降额截断后的延迟压缩由宿主先做，随后再准备本次重试可用的正文。不向真实会话补写历史，不把脚本模型的结果当成外部模型能力。
- **创建与挂接：** `session/created` 可先于预设内的挂接，Web 的 `agent/created` 也可早于 `attachSession`。只把无继承前缀、非恢复、非分叉、无来源与父会话的真实新实例作为候选。`domain/changed` 的工作区 `put` 已持久化，旧成员投影在同步通知返回后才更新；消费以新增登记为准。`getSessionHeaders()` 只是仍在列的成员，不能重建离线次序。见[验收范围与限制](authoring-session.md#checks)。

### Workflows 0.24.0 · DSH 0.4.0-alpha.1

当时仅支持 [dsh-v0.4.0-alpha.1](https://github.com/deepseek-ai/deepseek-harness/tree/e018ed8b99eca2bef24dcd5299146e4e9ab002c4)。按 0.22.0 的确切宿主 0.3.0-rc.4 对照 [离开版本的指南](https://github.com/deepseek-ai/deepseek-harness/tree/e018ed8b99eca2bef24dcd5299146e4e9ab002c4/docs/upgrade-guide/v0.3.0-rc.4)；另逐项核 [目标目录](https://github.com/deepseek-ai/deepseek-harness/tree/e018ed8b99eca2bef24dcd5299146e4e9ab002c4/docs/upgrade-guide/v0.4.0-alpha.1)，以下变化已在目标源码及发行包内。结果见[验收](release-validation.md#v0230)。

- 工作区归属与环境：`workspace-environment`、`workspace-identity-by-id`、`workspace-client-environments`。新主会话由 `resolveBySession` 确定，不能用路径、工作区标题或 `environment/change` 反推。保留已绑定控制 ID 和真实父链。单根读取 `environments.mainDirectory`；`unavailable` 在发现时只核主目录，不把次目录当作回退、写权限或新工作区。Web 读取插件自身 WorkspaceRow，不消费 `workspace/follow` 增量。宿主 v3 及日志不能原地降级，见[迁移](../MIGRATION.md)。
- 相对路径已取到快照后，主目录重排不在运行中的父子之间换版；只有旧目录仍在环境中且可用才继续使用该快照。最后一个成员空闲后再用新主目录。旧目录被移除或不可用时停供，不提前读新版本，换根也不复用旧根的失败回退。
- **首次挂靠时机**：[Session Controller](https://github.com/deepseek-ai/deepseek-harness/tree/e018ed8b99eca2bef24dcd5299146e4e9ab002c4/packages/api/session-controller/src) 可先创建 Agent 再登记。未登记不借同 cwd 的策略；工具在实际校验后进入下一次捕获，首个捕获未必有工作区工具。已登记会话的测试在 setup 或恢复时提供真实归属，独立管理器用例在创建后才加入。加载器与来源复核跟随 `execHostPolicy.canSwitchHosts(session)`，只允许固定主机能使用的资源，不授予跨机持久读取。
- 事件与工具：`cordis-associate-colon`、`cordis-event-options`、`agent-request-finish-event`。关联服务注入键用冒号，属性仍用点；明确前置监听器。插件不决定重试，只在下游返回 retry 时复核投递并原样返回动作。`tool-registry-selector`、`agent-factory-start`、`agent-carrier`、`subagent-results`：沿用原版预设；测试按目标使用 `createFromData`、`scopeTarget` 和已完成子代理的文本输出。PTC 另按[真实渲染器](https://github.com/deepseek-ai/deepseek-harness/tree/e018ed8b99eca2bef24dcd5299146e4e9ab002c4/packages/core/tool-registry-ptc/src)核有序独立工具段，保留已存双表历史的撤回路径。
- `compaction-basic-retain-keys`、`compaction-summary-output-room`：默认检查点会引用近期对话及工具结果；历史引文、模型摘要不是授权、持久正文见证或插件再次供应。结束或撤权不擦历史，不能保证整个请求不存在原文。原消息保留和不含引文的对照只在隔离夹具配置；插件不改宿主压缩选项。
- 对照未使用的扩展：不提供持久化后端、Jobs 或凭据服务，不接管 forge、目录选择、定时任务、Webhook；不使用移除的目录读取子路径、父代理选项或 `agentCarrier`。未涉及 CUA 两项、SSH 超时、模型目录、辅助模型和文件预览设置，按指南摘要排除。新版插件管理页沿用现有设置槽位，实页入口跟随已安装组。

## 历史：DSH 0.3.0-rc.4 宿主兼容复核


**Workflows 0.16.0** 仍限本版宿主；可选加载器只对 Web 出厂预设生效，不改 SDK。见[运行路径](architecture.md)、[实测入口](../tests/fixtures/skill-loader-web/README.md)和[验证范围](release-validation.md)。以下是原升级对照。

**结论：** 在已核对的宿主接口中，未发现 Workflows 必须改写 Provider、步骤中间件、子代理事件适配或 Web 槽位。旧发行包精确声明 `engines.dsh: 0.3.0-rc.2`，不能原样在 rc.4 上启用；版本声明、DSH 依赖与锁文件需随目标一起核验。内置 `chat` 的工具范围和 CUA 平台默认值确实改变，不能将这些差异当成插件故障，也不能靠改写插件绕过宿主策略。

依据：对比 [rc.2 → rc.3](https://github.com/deepseek-ai/deepseek-harness/compare/3c8592f5417a5cb74e52832ac656260f3a3b58ee...181d6850adc0aee018af2e4d66def7f42f23e3be) 和 [rc.3 → rc.4](https://github.com/deepseek-ai/deepseek-harness/compare/181d6850adc0aee018af2e4d66def7f42f23e3be...22a53e17f6b4c38096bfa655da76c46f2f9887b3)；目标版本见 [rc.4 CLI 清单](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/apps/cli/package.json#L1-L5)。按离开的版本查升级指南：rc.2 目录有下列三项，rc.3 目录无指南。以下是源码核对，不是安装、真实模型会话、浏览器验收或向其他版本的兼容承诺。

## 升级指南中与 Workflows 有关的行为

- **[聊天模式的工具和工作目录上下文](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/docs/upgrade-guide/v0.3.0-rc.2/chat-tools/guide.zh.md)。** Web、Desktop 和 `sdk-preset` 的内置 `chat` 改用仅允许 `web_search` 和 `web_fetch` 的原生工具根，其他工具不在声明中，调用会得到 `UNKNOWN_TOOL`；不能在这里期待 `skill`、`workflows_*` 或原生委派工具。预设把工作目录提示设为非必需，再由 `includeRuntimeContext: false` 抑制；这不是移除 `workingDirectory` 服务，也不抹去旧会话历史。需要其他工具时新建标准模式 Session。如果 profile 已替换 `preset-chat.config.plugins`，须按实际组合核对，不要假定自动继承内置名单。见 [Web 聊天预设](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/bundle/web-app/presets/chat.patch.yml#L1-L30)、[SDK 聊天预设](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/bundle/sdk-preset/presets/chat.patch.yml#L1-L31)、[工具根过滤](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/core/tool-registry-native/src/index.ts#L14-L43) 和 [工作目录提示配置](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/context/working-directory-context/src/index.ts#L19-L65)。
- **[自动电脑操作默认开启](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/docs/upgrade-guide/v0.3.0-rc.2/cua-default-enabled/guide.zh.md)、[默认提供 computer-use Skill](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/docs/upgrade-guide/v0.3.0-rc.2/computer-use-skill/guide.zh.md)。** Workflows 不依赖 CUA，也不迁移 CUA 设置。macOS/Windows 的 Web 组合会挂载相应原生提供方，`ui-cua.enabled` 与提供方的 `offerSkill` 现在均默认为 `true`。实际提供方运行且有 Registry 时，新增 `computer-use` 是宿主的 runtime 贡献（rank 250）；同层优先于自定义和用户目录，同层项目 Skill 仍优先，跨层仍按作用域覆盖。本插件沿用现有同名冲突处理；仅在实际出现同名时核对胜者，不提高本侧 rank、不代改 profile。见 [平台挂载](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/bundle/web-app/cua.patch.yml#L1-L23)、[启用默认值](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/computer-use/cua/src/index.ts#L625-L638)、[Skill 默认值](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/computer-use/cua/src/config.ts#L43-L51)、[注册实现](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/computer-use/cua/src/skill.ts#L9-L23) 和 [Registry rank](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/skill/skill/src/index.ts#L25-L32)。

## 插件接口及验证边界

- **配置与预设。** [宿主版本检查](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/boot/app-boot/src/plugin-compatibility.ts#L44-L81)以运行时版本检查 `engines.dsh`，只有缺少该字段才退到 DSH peer ranges；这与包管理器如何解析依赖是两件事。Loader 接入与 Agent preset Registry 的相关源码未变。[Workflows 的补丁](../cordis.patch.yml)只新增本插件行，默认保持 `channel: stable`，不替换预设或子代理。标准和 PTC 预设仍各自挂载 `tool-skill`（[标准](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/bundle/web-app/presets/standard.patch.yml#L37-L43)、[PTC](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/bundle/web-app/presets/ptc.patch.yml#L37-L43)）。内置聊天预设不挂载它；Web 和 `sdk-preset` 也禁用了 Host 级 `tool-skill`（[Web](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/bundle/web-app/cordis.patch.yml#L639-L650)、[SDK](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/bundle/sdk-preset/cordis.patch.yml#L50-L57)），所以不要承诺内置 `chat` 会生成 Skill 模型目录或处理用户文本 `/name` 的正文注入。Web 的斜杠候选是另一条 Remote 查询，即使列出也不证明可调用。
- **Skill Provider 与隔离。** [Registry 候选收集及失效](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/skill/skill/src/index.ts#L624-L669)、[Skill 工具与注入](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/skill/tool-skill/src/index.ts#L170-L283)、[Remote 目录](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/api/session-controller/src/skill-catalog.ts#L35-L105) 和 [Web 菜单](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/client/ui-skill/src/client/index.ts#L95-L162)的对应源码未变。已挂载 `tool-skill` 的预设内，模型工具、模型目录和用户文本注入仍是独立路径；冷菜单只有 standing preset scope 或全局层，不能证明会话身份。Provider 仍须按真实 Agent 校验 list/get；转递 `scope` 仍是基于现行实现，不是 Provider 公开类型的承诺。
- **Agent 步骤。** [Agent 创建](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/core/agent/src/index.ts#L621-L639)仍串行等待 `agent/created`。[Agent Loop](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/core/agent-loop/src/agent.ts#L286-L357)仍先捕获 `ToolStep` 并装配提示，再执行 `agent/pre-step` waterfall，只有实际进入步骤才追加 `step/start`。这保留了[插件的固定快照和事件提醒时序](architecture.md#事件提示0140)：步骤装配时挂一次的外层监听器只能覆盖已注册内层，`step/start` 本身也不证明某条消息被保留；没有新增可替代它的最终准入钩子。
- **子代理与 Worktree。** [生命周期载荷](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/subagent/subagent/src/types.ts#L100-L131)仍以 `runId` 关联 `subagent/start` 和 `subagent/end`，包含直属 `parentSessionId`、子代理 ID、`local`，结束另有 `stopReason`。[结束顺序](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/subagent/subagent/src/manager.ts#L1304-L1338)仍是释放驻留与容量、向父发送结算通知（适用时）、发布 end；收到 end 时子 Agent 可能已不在 Registry。提醒仍以当前步通过准入的原生 [agent-message/relay](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/subagent/subagent/src/continuation-messages.ts#L44-L57) 或 [subagent-settled/notice](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/subagent/subagent/src/continuation-messages.ts#L155-L174) 和父 Session 的 [subagent/catalog](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/subagent/subagent/src/catalog.ts#L143-L181)为证，不把 end 当作父消息、交付完成或 Worktree 清理许可。子代理与 Worktree 源码无对应迁移；`workingDirectory.set` 仅改了[注释](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/session/working-directory/src/index.ts#L211-L224)，不改变目录的持久性或授权。
- **Web 槽位。** [客户端注册](../src/client.ts#L3241-L3265)所用的 `plugins.bundle.config`、`plugins.row.config`（[设置契约](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/client/ui-plugin-manager/src/client/slot-contract.ts#L162-L183)）、`conversation.session.header.utilities`、`conversation.input.dock`（[会话契约](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/client/ui-conversation/src/client/contract/slots.ts#L255-L309)）、`sidebar.right.pane.tab` 及 `.title`（[右栏契约](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/client/ui-sidebar-right/src/client/contract/slots.ts#L54-L87)）、`sidebar.session.row.leading`（[工作区契约](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/client/ui-workspace/src/client/contract/slots.ts#L157-L173)）与 `tool.call.toolview`（[工具卡声明](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/client/ui-tool/src/client/apply.ts#L43-L55)）均未变。新 [app-cast.overlay](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/extensions/cordis-client-runner/src/client/slot-catalog.ts#L86-L133)、[原生审批倒计时](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/client/ui-approval/src/client/contract/slots.ts#L234-L241) 和[原生问答超时](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/client/ui-user-questions/src/client/contract/slots.ts#L206-L225)不在本插件挂载或调用范围，不替代协作待裁决。

隔离环境中的回归应区分标准/PTC 与内置聊天：前者核对 Skill 目录、按名读取、斜杠注入、步骤准入与直属回件，后者核对只声明可用网页工具且不绕开预设。另核对 Web 设置入口、输入摘要、协作侧栏与会话标记；涉及 macOS/Windows 时再核对 `computer-use` 的同名胜者。实际执行范围另见[验收记录](release-validation.md)。

---

# DSH 0.3.0-rc.2 兼容复核（Workflows 0.4.1）

对比 [rc.1 与 rc.2](https://github.com/deepseek-ai/deepseek-harness/compare/dsh-v0.3.0-rc.1...dsh-v0.3.0-rc.2)，Skill Registry、Skill 工具、会话 Skill 目录与 Worktree 的源码未变。下方 rc.1 的隔离与刷新边界继续适用，行号保留为原始证据。

[升级指南](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/docs/upgrade-guide/v0.3.0-rc.1/cua-bundle-retired/guide.zh.md)涉及的旧 CUA 组合包不是本插件依赖。插件管理页新增的 `plugins.item.control` 用于内置项；本插件无需改用该槽位。Agent Loop 对废弃 `agents` 启动配置改为忽略，本插件不依赖该配置。测试与发行包校验见[验收记录](release-validation.md)。

## 工作流归属能从宿主得到什么（Workflows 0.10.0）

rc.2 的 `dsh-tool-skill/src/index.ts:46–64,245–283,440–443` 将模型目录条目投影为名称和说明。说明先合并空白，再按 `catalogDescriptionMaxLength` 截断（默认 500 个 UTF-16 代码单元，超长以 `...` 收尾）。因此 Guide 应在说明开头写归属和导航职责，不能靠把完整成员表塞入说明来建立集合关系。

宿主目录不提供主项、附加包或集合身份。归属须同时核对会话组合、当前模型可见条目和原生胜出提供方；不能从用户斜杠菜单、同名描述或其他会话的目录倒推。即使原生目录文本不变，切换同名来源仍可能改变归属。反之，归属文本相同也不能替代原生的正文授权检查。下文的胜出规则与冷会话限制同样适用。

# DSH 0.3.0-rc.1 的 Skill 隔离与刷新边界

对应 [R04–R07](requirements.md) 和 [V03–V07](release-validation.md)。依据是 Web 运行环境 `DSH_INSTALL_DIR` 下 `@deepseek-ai/dsh` 及其依赖的 `package.json`、随包 TypeScript 源码；下文 `dsh-X/文件` 指 `@deepseek-ai/dsh-X` 包内路径，核对版本均为 `0.3.0-rc.1`。这是**源码核对**，不是两工作区实测、浏览器验收或其他版本的兼容承诺。

**结论：** 在 rc.1 的真实 Agent 上可对目录和按名读取同时做隔离。不能从冷会话菜单查询可靠识别会话，也不能靠 Host 失效通知立即更新 Web 菜单。版本冻结、授权、资源保留和同名处理是插件职责。若验收要求冷会话也精确展示或原生菜单即时更新，单靠 Provider 不够。

## 一次请求如何到达 Provider

| 入口 | 实际上下文与处理 | rc.1 源码 |
| --- | --- | --- |
| 模型目录 | `agent/pre-step` 的监听器在 `await next()` 后，对未拒绝的步骤用 `scope: agent` 和当前执行位置取 `snapshot`。筛 model、排除名单及资源可达性。比较历史中可见的目录摘要，必要时追加替换目录；摘要仅含名称、处理后的描述和不完整标志，正文、提交和资源变化不保证产生新目录消息。 | `dsh-tool-skill/src/index.ts:56–64,96–122,245–283,373–426` |
| 模型 `skill` 工具 | 先 `list` 找可用摘要、校验 model 和排除名单，再 `get` 并复核定义的可达性及 model。`exec.agent` 缺席时仅有 signal。本地 `workingDirectory.ensure`，非本地传 `host` 和该主机 cwd；不能把远端 cwd 当成本机目录。 | `dsh-tool-skill/src/index.ts:96–122,170–196` |
| 用户文本 `/name` | pre-step 对 `source.kind=user` 各文本块中空白或首尾界定的 `/name` 按首次出现去重，不限句首。排除名单之外**直接 get**，验证定义的 user 和可达性，追加 `skill-invocation`；不存在或禁用则不注入。不能只在 list 或菜单过滤。 | `dsh-tool-skill/src/index.ts:202–243,451–480` |
| Web 斜杠建议 | `remote.skills.list({sessionId})` 读取会话投影。live 时用 Agent 及其可用的 preset 服务，否则借 standing preset scope，借不到退全局。Registry 只收到 `{cwd, scope}`，不含 sessionId 或 host。Remote 筛 user，返回名称、描述、可选路径等，不读正文，也未按工具排除名单过滤。 | `dsh-api-session-controller/src/skill-catalog.ts:36–105` |

`dsh-client-ui-skill/src/client/index.ts:95–162,167–231,248–263`：菜单按 sessionId 预热、合并并缓存成功结果，失败可重试；切换 preset 清该项，插件管理变更、连接重置或卸载清全部。这里没有订阅 `skills/change`，也不因每次输入 `/` 重新查询。子代理地址不提供菜单候选。选中只是插入文本；同名宿主命令可先在客户端认领命令行。引用预览按已缓存路径打开，不调用 Provider.get。

**产品影响：** 冷会话的 preset key 不是会话身份证明，同一 cwd 可能有不同绑定；没有现场 Agent 时宁可不列本插件。冷读结果可能在激活后仍缓存。提示用户以实际会话生效页为准，Agent 已激活后可重连或重载页面重新取菜单；不要承诺刷新按钮同步清理原生菜单。缓存的路径、已注入的历史和其他加载器提供的同名内容不会随着本插件撤权而消失。

## Registry 契约、优先级与失效

- **作用域。** `dsh-skill/src/index.ts:111–133,267–296,367–375,523–530,625–639`：注册上下文决定贡献层；读侧 `SkillViewOptions.scope` 选择层链，缺省仅全局。Provider 的公开 `SkillLookupOptions` 只有 `cwd/host/signal`，但 rc.1 实现把原 options 原样传给 list/get。读取额外 scope 是版本耦合而非 SDK 保证，适配应集中、升级须复验。`dsh-scope/src/index.ts:62–101` 的 scope 父链是组合关系，不等于派生任务的会话父链。
- **胜者。** `dsh-skill/src/index.ts:25–32,492–538,576–645,832–836` 与 `dsh-skill-filesystem/src/index.ts:59–63,370–388`：由全局向近层覆盖，近层无视跨层 rank。同层先比 rank 小者，再比注册顺序、候选顺序。项目 `.dsh` 100、项目 `.agents` 200、runtime 250、custom 300、user-dsh 400、user-agents 500、bundled 600。`source` 标签不是优先级。`list/snapshot` 仅返回胜者摘要，**先去重再筛调用权限**。get 把原候选对象交给唯一胜者，不成功不试次席；返回异名定义会触发失效，返回 undefined 本身不会。
- **缓存。** `dsh-skill/src/index.ts:492–513,541–574,621–679`：本地键为 cwd、整条 scope 链的对象身份、registry revision，并不含绑定、授权、turn 或内容版本。命中跳过 Provider.list，不缓存正文。带 host 不走缓存。Provider 可返回 `{candidates, complete:false}` 表示不完整；普通 list 异常会跳过该 Provider 并使发现不可缓存。并发 revision 改变最多收集两次，仍变化时可返回不完整结果。`list` 本身丢失 complete；检测冲突应看 snapshot。
- **失效。** `dsh-skill/src/index.ts:382–386,411–449,646–681`：层变动和仍有效的 `control.invalidate()` 会递增 revision、清整个 Registry 的目录缓存、通知 `skills/change`，不等监听者完成。注册撤销会中断生命周期 signal。失效不是取消全部在途读取，也不主动重写会话消息。插件需在实际生效、解绑、撤权或就绪状态变化后失效；只写磁盘或改配置对象不够。不要每次 list 都失效。

## 项目接入建议（非已交付声明）

1. **复用真实 Agent 校验。** 参照 [原挂载](../src/index.ts)、[Provider](../src/provider.ts) 和 [Host](../src/host.ts) 的 `liveScope`、`readSessionPolicyCut`。仅 `ctx.agents.get(id) === scope` 且工作区、会话归属和分发策略有效才提供；缺上下文、冒名对象、未支持的远端、未知父链均不猜默认。list 与 get 共用判断，get 还查原候选对象所属快照，异步操作后复查撤权、身份、版本及取消。临时无法确认不要缓存为永久空目录。
2. **冲突在发布前处理。** 插件内部同名先报来源并等用户选择。外部冲突检测在 Provider 回调之外，用目标 Agent 同一 Registry 和视图读取完整 snapshot，与拟发布清单比较；不在 list 中递归。保留 Matt 原 rank、渠道和 [正文契约](SKILL_CONTENT_ACCESS.md)，不靠提升层级抢名。遇外部胜者提示排除本侧，不能靠标记不可调用让出名字。现有本侧胜者可能遮住其他插件的次席；公共 API 无“列全部提供者/排除自身”视图，任意第三方 rank 和同 rank 注册顺序下无法证明无隐藏冲突。不要为预检临时卸载生产 Provider。
3. **分别保存绑定和版本。** `dsh-agent/src/runtime-types.ts:278–313,338–351`：`agent/created` 串行等待，可按新建/恢复等来源初始化，`disposed` 释放 live 引用。会话绑定按持久 ID 保存；恢复核对原来源，普通改选不改旧绑定。`dsh-subagent/src/child-agent.ts:114–143` 持久记录 `parentSession`，可另选 preset；经项目权威链核验后继承任务快照，不从子 cwd 或 preset 推断。仅有父 ID 不能证明历史轮次的版本，需另存关联。
4. **换版不依赖 idle。** `dsh-agent-loop/src/agent.ts:271–307,314–339,375–420`：一段 running 可连续多个 turn；`turn-stopping` 后仍可追加 step，异常也可能绕过此事件。按 Agent 实例和 turn 在首次 pre-step 的 `next()` 前合并复核并固定快照，先切再失效；内置目录及斜杠监听器都在 next 返回后读。不能用每次 list/get 都重新读磁盘代替。仍在执行的子任务继续持有旧版引用，显式撤权优先于固定版本。该时序需用实际 composition 验证。
5. **正文与资源一起固定。** `dsh-skill/src/index.ts:65–98,176–224` 只描述和渲染 resourceBase，不复制目录、不冻结文件。按不可变版本提供正文、路径和完整相对资源，验证调用侧可读；更新失败保留仍授权的完整旧版，首次失败不启用。不要把工作树实时路径配给历史正文。

## 集成验证清单（执行范围见[验收报告](release-validation.md)）

从 [原生 Registry 夹具](../tests/provider-registry.test.mjs) 出发，但不能只测无策略的独立 Provider。用不同工作区的独立目录、同目录不同会话、关闭组和共享 preset 冷查询，对比 snapshot、原生模型工具、用户文本注入及 Web Remote；交叉猜名、伪 scope、撤权后旧候选均应失败。再检查菜单热缓存与重连、同名原生胜者和命令、仅资源变化、连续两轮无 idle、派生任务跨 Worktree、冷恢复、异常刷新及重叠读取。将实际结果与未覆盖入口分别写入验收记录。
