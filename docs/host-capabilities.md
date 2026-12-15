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
