# DSH Team 模式：整票委派、成员占位与待你裁决

> 2026-12-12 · 研究快照。后续已确认两项首版选择：按承担进行中任务的成员计位，成员提问、Lead 代登记并回传。以下备选和实验保留作依据；实施以[已采纳设计](<DESIGN.md#team-v1>)和[执行单](<TEAM_MODE_PLAN.md>)为准。

## 一分钟结论

整票可以交给成员，**交回候选**和**整票验收通过**要分开。建议由 Lead 对业务交付负责，成员对本票的实现与证据负责。Team 提供共享任务，不会为成员发放自动续跑的 Goal，也不做 Git 合并。

| 角色 | 看到什么 | 谁来推进 |
|---|---|---|
| 主会话（Lead） | 待你裁决 1 · 待落实 1 · 在办票 T 3 · 负责中成员 2（示意） | 指派、续派、处理跨票依赖，接手验收与合入。需要长任务续跑时只在主会话使用一个总 Goal |
| 成员 | 本票要求、交付边界、与自己工作相关的答复 | 提出问题、交候选和验证证据。首版不另管 T/S，也不为读一个答复取得整票写权限 |
| 用户 | 在主会话看一份待决清单，不用挨个打开成员会话 | 只决定需要人的取舍，不必手工搬运答复 |

这是**建议的体验**。今天就能用项目约定先试派票和交回；成员人数展示、窗口权限收窄和可靠的逐票对应不是现成能力。本文末尾列出两组宿主验证、插件内存复现和 17 项既有测试结果。

## 从开票到合入：建议的实际用法

在主会话的「模型与推理等级 → 智能体团队协作」中打开开关。插件协作另按当前工作区配置；不因打开原生 Team 自动开启。原生会话面板可看成员和共享任务，但不是插件授权或验收台。[Web 入口与只读任务板](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/client/ui-agent-team/README.zh.md#L26-L40)。

**供讨论的项目指令样例，不写入本仓 `AGENTS.md`。** 项目指令按目录加载，成员也可能读到；角色要明写，不能指望只有 Lead 能见。[项目指令范围](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/context/agent-instructions/README.zh.md#L27-L38)。

> **仅在 Team 开启且本次要求按整票推进时适用。**
>
> **Lead：** 从原票核对依赖、验收和可合入的目标。将选定的票纳入 T，再为每张派出的票指定一位直属负责人，给出原票入口、边界、基线、验收和交回要求。指派后明确通知开工；返工时先续派已有承办者。收到候选后确认接手，逐一审查、在授权目标上集成并复验。验收通过才将对应整票的共享任务标完成，按项目约定记录交付并释放票位。
>
> **成员：** 负责整票到可验收候选。写入前核实专属目录、分支与基线；有疑问向 Lead 说明选项、影响和停点，继续独立工作。把候选提交、基线、测试证据、未决项和风险报给 Lead 后结束本轮，保留现场；返工在原票继续。由 Lead 管理全局票位、对用户提问并合入。

**交接比「完成」早一步。** 例：#42 依赖 #41。甲交回 #41 的候选后，Lead 可在核实交付物后把 #41 的共享任务改派给自己，状态仍为进行中，#42 尚未解锁。返工时把任务交还甲并通知其继续；通过后再标完成。若成员提前标完，Lead 先核对已经开工的后继、通知相关负责人并按事实纠正；重开不撤销已经发生的工作。原生任务负责人也有完成权，所以「由 Lead 标完成」是流程约定，不是宿主强制。若确需区分实现完成与可依赖交付，可以另设由 Lead 负责的验收任务，让后继依赖验收；代价是多维护一个节点。[任务所有者与状态变更](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/task-board.ts#L135-L206)。

**写代码的前提。** Team 本身不分目录、不锁文件、不自动合并。当前标准委派继承父会话有效目录，不提供按调用传初始目录的参数。已启用原生工作树工具且权限允许时，让成员从约定的本地提交单独进入自己的工作树，下一步再核验目录、分支、实际起点、依赖和写入归属。同名树可能是复用；在嵌套工具程序中切换工作区根目录会终止本次程序，不能因此盲目重建；树消失时会话可能退回项目原目录，续聊写前重查。如果不能确认隔离，重叠写入改串行。Lead 独占集成目标；前票合入后检查后票是否落后，必要时同步重测。仅交付到获准的目标，不默认推送、合主干或清理成员目录。依据：[委派请求](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/tool-subagent/src/index.ts#L235-L283)、[继承目录](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/subagent/src/manager.ts#L509-L516)、[新建与复用](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/experimental/tool-worktree/src/index.ts#L44-L84)、[切换后果](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/core/tool-registry-ptc/README.zh.md#L77)、[目录恢复](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/session/working-directory/src/index.ts#L178-L211)、[本插件适配边界](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/HOST_COMPATIBILITY.md#L3-L10)。

## 基线与问题

- 用户想在主会话按整票派发、成员交付、Lead 统一合入。研究将「成员有明确目标」和「成员能否拥有原生自动续跑 Goal」分开核验。
- 本工作区 `60886e7`（0.24.0-alpha.11）有未提交的逐票派发检查规格；本地 `origin/main` 为 `d3187c2`（0.24.0-alpha.15），后者已有逐票收口逻辑。以[后者的设计](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/DESIGN.md#L15-L29)和同提交源码研究改造落点，不把旧目录当作当前发布基线。未拉取、切换或改写任一分支。
- 核验版本：DSH Web `0.3.0-alpha.1`，Web profile 磁盘插件 `0.24.0-alpha.15`（各自包清单）；磁盘版本不证明当前会话已激活协作能力。宿主引用按该版 `@deepseek-ai/` 包名定位，插件源码引用按上述固定提交定位。

## 宿主事实：Goal 与整票派发

**可以把整票交给一个成员，但派票不会为成员创建原生 Goal。** 把票号、范围、验收标准、交付物和需请示的边界写进委派与共享任务；若用户要求主会话持续推进，可由 Lead 用一个总目标协调多票。

- **谁能设目标。** 模型创建、编辑、暂停或恢复 Goal，需要主会话当轮有直接真人请求；已经暂停的 Goal 仍需用户亲自恢复。看到工具不等于能用；成员即使收到真人消息也不满足顶层条件。参见[权限判定](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/goal/tool-goal/src/authority.ts#L65-L85)、[创建和更新](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/goal/tool-goal/src/index.ts#L220-L289)。
- **为什么不能靠提示词。** 本地受派成员是子会话；项目指令和同事消息都不是用户输入。项目约定能规定谁做什么，不能授予宿主权限。[成员来源](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/subagent/src/child-agent.ts#L127-L144)、[成员消息](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/subagent/src/continuation-messages.ts#L43-L60)、[项目指令来源](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/context/agent-instructions/src/index.ts#L359-L373)。
- **谁在续跑。** 每会话至多一个当前 Goal，恢复或分叉不自动续跑。只有空闲、目标有效、已获续行许可且有剩余轮数时才会排入自动轮；根在继续前还会等子树中正在推进的工作。以上是标准模型工具与驱动的行为，不把它扩大成对任意宿主扩展的断言。[Goal 生命周期](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/goal/goal/README.zh.md#L30-L72)、[续跑时机](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/goal/goal-round-driver/src/index.ts#L161-L210)。
- **分配不等于唤醒。** 看板初建的是无主待办。依赖满足后，成员可自领；也可由 Lead 指给自己或可续接的后代。指定负责人就已进入「进行中」，无需再认领。看板变化不会启动成员。新派要创建成员，已有成员要另发消息；接收不等于完成。[任务规则](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/task-board.ts#L135-L206)、[不自动唤醒](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/tool-agent-team/src/index.ts#L27-L34)、[成员续聊](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/tool-subagent-control/README.zh.md#L45-L62)。

## 插件现状与候选方案

### 先分清哪一层要改

| 现状（alpha.15） | 本次建议 |
|---|---|
| **T 是 Lead 选入推进的票，不是每个成员再占一张。** 同一实例、工作流、票引用的占位按代次管理。票的正文、验收、依赖、业务关闭仍以项目约定的原票为准。[任务引用](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/TASK_REFERENCE_CONTRACT.md#L8-L19)、[逐票收口](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/TICKET_CLOSEOUT.md#L3-L18) | Team 下保持这套 T。成员交候选，不报整票已验收。Lead 在集成结果上验收，按约定更新进度、处理原票并显式释放；改派、下线、局部等待不释放。 |
| **S 是正在运行的后代数**，不含只是驻留的空闲成员，也不等同于名册或责任人。参考上限是引导，不是拒绝派工的门禁。[窗口定义](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/GLOSSARY.md#L58-L65)、[统计实现](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/controls/windows.ts#L1082-L1110) | 在 Team 的 Lead 主视图用「成员」替换 S 的位置，旧 S 保持原义作为二级运行证据。不要直接改名或把旧 S 的参考值当成员编制。 |
| **成员自动快照已经不含全局 T/S。** 未关联成员不推送；已授权成员只收窄到任务和关联裁决的短摘要，仍有票引用、进度及标记提示。[投递合同](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/CONSUMPTION.md#L19-L37)、[成员投影](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/controls/consumption.ts#L661-L741) | 若只要求「不注入 T/S 总数」，已有能力可复用；若希望彻底去掉协调负担，另做 Team 成员精简视图：原票入口由委派提供，自动输入仅本票所需裁决及适用范围，不带票列表、全局计数或调度建议。 |
| **不推送 ≠ 没有工具或权限。** 协作开启时插件按工作区提供工具；成员显式读概览仍可能看到 T/S，窗口写按当前获授权的票范围校验，并非一概 Lead 专属。[工具可见性](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/host.ts#L2443-L2502)、[显式概览](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/model-tools.ts#L224-L230)、[窗口写入](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/controls/windows.ts#L780-L789)、[实际调用](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/runtime.ts#L2508-L2510) | 建议不向 Team 成员提供窗口操作，写入时也核验角色；首版问题经 Lead 转交，若以后开放成员直登，仅给本票裁决所需的查询和写入，不通过工具描述、主动读、续读或历史入口重新送回窗口。此为**新权限取舍**，不是改一行提示语。保留非 Team 契约。 |

提示：这些限制只针对插件自有的信息面，不是成员之间的保密机制。原生 Team 任务板本来就是共享的；继承上下文的成员可能看到父会话已有内容。希望避免把旧的 Lead 摘要带给成员，首选新上下文，单独提供原票与验收条件，不在任务板里复制敏感裁决全文。参见 [共享任务工具](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/tool-agent-team/src/index.ts#L24-L37) 和 [委派区别](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/tool-subagent/src/index.ts#L120-L143)。

### 成员占位：先回答「谁还负责工作」

**推荐口径 M：** 对本根会话原生共享板上「进行中」且有负责人的任务，按非 Lead 的 **ownerId（成员会话身份）** 去重。显示名只做导航。这个数叫「负责中成员」，不叫「在线人数」「可再派人数」或「整票数」。先不再建一套成员占位登记或手动释放工具，不迁移 S 数值；未来若要「成员参考人数」，单独设，默认未设置。依据：[任务视图含身份和状态](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/task-view.ts#L36-L58)；[完成保留负责人，释放、重开会清空](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/task-board.ts#L143-L206)。

- **为何不取名册或运行数？** 历史上派过的成员仍可续聊；空闲可能在等反馈，执行中也可能只是临时审查。运行状态只说明有没有在跑，不能用它重派、验收或判定失败。原生并发容量另计。[名册语义](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/tool-subagent-control/src/list-agents.ts#L46-L76)。
- **为何不按任务数？** 一人两票是两项任务、一个负责人；Lead 自办的票不占 M。成员领了独立审查任务同样计入 M，没领任务的临时助手不计。若想只算「实现者席位」，需另有明确的整票关联，不可从任务标题猜。
- **如何处理异常？** 人不在线但仍被分配任务，M 不减，详情注明空闲、待核或不可达。任务板可读、活跃状态不可证时，仍可报责任人数，但不报精确运行数。板不可读、投影失败或覆盖不足时标未知，不把空白当零，不回退拿 S 顶替。

例：Lead 纳入 #41、#42、#43，甲负责前两张，乙负责第三张。甲在跑，乙等答复，另有一名没领板上任务的审查员在跑。此时 T=3、M=2、S=2，两个「2」指的人不同。审查员结束后 S=1，M、T 不动。若甲把两份候选都交回，Lead 确认接手并把两项指给自己，则 M=1、T 仍是 3。正常交付时验收后逐票释放 T；真正的整票停工另循已有项目约定。

**避免把 M 当调度信号。** Lead 应分开检查「逐票负责人」「是否真在执行」「有无交付证据」。只有已核实对应关系的票才展示逐票负责人，不从运行或占位推断已交付。即使总数不变，甲换成乙、返工、撤权或代次变化也可能改变行动。沿用已交付的[逐票覆盖核验](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/runtime.ts#L363-L424)与[投递去重规则](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/CONSUMPTION.md#L9-L37)；未核实、已受理未启动、空闲待反馈、确无运行不能混为一种。不能因为 M 有空位就重复创建成员。

### 三件独立的事：派负责人、授范围、通知开工

1. **派责任。** 原生任务以根会话和任务 ID 定位；同一根下的成员共享看板。执行时读最新版本，核验前置依赖后由 Lead 指派或成员自领。标题写原票号方便人读，但不解析标题、别名、目录或分支来授权。不要把整张原票复制到三个地方。
2. **授范围（仅在需要插件票级能力时）。** 插件引用以实例、工作流、本地票标识定位。插件只让实际父级向同实例真实直接子级授予当前范围的子集；祖先逐级取交集。原生 Lead 能直接改派给更深的后代，不代表插件也能越级授权。首版整票只派给直属、可续接成员。[身份](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/host.ts#L1612-L1632)、[授权链](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/runtime.ts#L857-L891)、[指派约束](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/runtime.ts#L3048-L3067)、[原生改派](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/task-board.ts#L236-L241)。
3. **通知开工。** 新建成员时首条委派就可能开始执行，不能假设能事先授予尚不存在的子会话。可先让成员只读核对票、报告准备好，再指派、核权并明确发开工消息；核实前不写入。消息被接收不是工作完成。任务板、插件和消息没有共同事务，部分成功时先读回对账再补缺，不整组重放。[派发返回](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/tool-subagent/src/index.ts#L338-L358)、[板写入和持久化可能分离](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/journal.ts#L57-L75)。

**要补的身份对接。** 原生派发回的是名称，名册通常也给名称；插件现有指派入口要真实会话 ID。若在 Team 里保留直授，建议让 Lead 选共享任务，由宿主查当前负责人 ID，复核根、父子、票、代次和当前版本，再走原有授权；仅按名寻址时也须校验结果，未命中的单段文本可能被当作 ID。[解析名字不是授权](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/subagent/src/index.ts#L332-L357)。如需**逐票自动对应**，必须显式确认「本次 T 代次 ↔ 本根 Team 任务」的窄关联，不能仅凭同一个人负责多票自动配对；关联只作定位，不授予访问。没有关联时可给 M 总量，逐票关系标未核，Lead 对照原票处理。

## 「待你裁决」：成员能提，用户只答一次

**建议保留成员提出问题和获得答复的能力，用户只看主会话的一张清单。** 这不是给每个成员单独开一个人机提问框。宿主原生提问拒绝来源为子代理的调用；本插件的异步记录是另一条路。[原生提问检查](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/interaction/user-questions/src/index.ts#L137-L149)、[插件交互约定](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/DECISION_INTERACTION_AND_SETTINGS.md#L8-L28)。

| 路径 | 成员做什么 | Lead 做什么 | 取舍 |
|---|---|---|---|
| **建议首版：Lead 代登记** | 把问题、可选项、建议与影响、可以继续的工作发给 Lead。无确认回执时在交付报告中保留问题 | 检查同票和跨票是否同一个问题，按现有偏好原生提问或登记一条异步裁决；记录来源、答复并通知当前负责人 | 无须为提问授予成员整张票的读写权。Lead 代登记的作者就是 Lead，保留原提出者来源；Lead 未收到时不能假称已落账 |
| **可选增强：成员直登、Lead 收口** | 经新的窄授权，仅为本票提交确需用户决定的事项，收到通知后重读本票允许的结果 | 统一对用户呈现、处理重复与跨票冲突，按当前归属定向回传 | 降低中转遗漏，但要补严格的可写字段、范围、去重、改派与答复定位；不能把现有全票授权叫「仅提问」 |

**为什么需要窄授权。** 现有受权成员可以在已登记的工作流内直登。有关联票时，修改前后的全部票都要获授权；同票获权者也可能读改，不是提问人私有。无票项按该工作流和原创建者限制，仍保留工作流但清空票列表不等于完全撤权。对同一子会话再次指派是替换范围，不是追加；把一张票从甲改派给乙，也不会自动撤销甲在插件里的权限。多票成员调走一票时保留其他合法票，彻底撤销才连工作流一起清。祖先缩权后再恢复可能恢复下游旧范围。[授权判断](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/controls/instruments.ts#L160-L166)、[写前核对](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/controls/instruments.ts#L749-L769)、[逐层求交](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/runtime.ts#L857-L881)、[替换而非追加](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/runtime.ts#L3048-L3067)。

**回传协议（建议）。**

1. **立项。** 只有确实等用户回答的问题才标成「待你裁决」（状态为待决且收件人是用户），不是为每次返工建记录。按实例、工作流和原事项 ID 续写，带上最新业务修订；同一问题涉及多票时由 Lead 汇总。区分「需要用户决定」「等待落实」「等待合入」；不拿待落实标志充当消息回执。[界面分组](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/client.ts#L1194-L1206)、[领域约束](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/TASK_REFERENCE_CONTRACT.md#L95-L101)。
2. **答复。** 用户可在主会话明确回答，Lead 携来源更新原事项；或由用户在详情中显式提交。插入模板不等于发送，聊天转录不冒充用户作者；跳过、沉默、部分回答不算同意。保留既有适用和排除条件。推荐支持继续受用户已有预授权约束，候选不等于已采用，Team 不自动开通。[模板](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/client.ts#L1361-L1368)、[显式提交](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/client.ts#L1858-L1868)、[推荐支持](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/RECOMMENDATION_ADOPTION_RECOVERY.md#L15-L24)。
3. **送达。** 现有变更通知面向在线 owner，只提示修订变化，不把答案发回提问者。Lead 在发消息前重核当前任务、归属和权限。代登记时把必要答复与约束定向发给实际承办者；直登时可只发原事项定位与修订，成员据此取授权详情。没有已核实的收件人时留在 Lead，不能广播整板。[通知生成](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/runtime.ts#L2481-L2494)、[通知接收方](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/host.ts#L2613-L2628)、[已答结果何时退出快照](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/runtime.ts#L1670-L1679)。
4. **落实。** 成员在下一次回报中说明采用了哪次答复、影响和验证。改派、迟到、重复或冲突先重读原事项，再由 Lead 协调；停止向旧负责人传递新内容，已发消息不能靠改派撤回。消息受理、提醒消失、已阅均不等于业务落实。只有受影响的步骤等待，无其它工作就交代停点后结束当前轮，等 Lead 明确续派。若要求断线后逐条保证送达，还需单独设计可恢复的回执，首版不宣称有此能力。[通知语义](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/CONTROLS.md#L365-L368)。

## 插件改造边界与未来验收（提案）

### 角色判定与切换

- **只跟随原生模式。** 先确认插件总闸、工作区、能力与真实调用身份。再从当前活跃对象找真实根，核对插件 owner，读取根选择。普通会话分叉另起一组；从对话继承上下文的受派成员仍是成员。初建时关系可能尚未就绪，在启动后重新核实。失根、服务不可用、看板损坏不能被解释为「晋升 Lead」「无人负责」或授权。[根身份](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/subagent/src/manager.ts#L518-L537)、[模式来源](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/index.ts#L74-L118)、[投影失败](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/journal.ts#L27-L37)。
- **开关独立。** Team 明确关闭时沿用普通 T/S 和原有子代理契约；开启时 Lead 主摘要建议为「待你裁决 · 待落实 · T 在办票 · 成员」，成员视图不重复全局窗口。用户查看与成员模型授权分开处理，不因查看某成员扩大其权限。切换不删历史、不停仍在跑的工作、不清责任或待决。不能把 Team 专属窄授权保存成切回普通模式后自动扩权的旧式指派。插件协作关闭则继续静默，不干预原生 Team。[工作区静默](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/WORKSPACE_SILENT_MODE.md#L5-L16)、[界面阅读身份](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/SUMMARY_READING_PERFORMANCE.md#L9-L12)。
- **只在状态改变行动时更新。** 以根会话的模式、任务事件及成员生命周期令相关快照失效，准入、发送和写入时复核。原生结算仅尝试通知仍在线的直接父级，可能早于结束事件；保留原生通知，不假设同一步已收到全部事实。优先把现有「派一个独立切片」指导改成 Team 下「核对当前整票负责人、优先续派给原负责人、接手验收或说明停点」。不轮询、不另建自动派工器，不吞原生消息。[模式切换](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/tool-agent-team/src/index.ts#L107-L135)、[结算顺序](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/subagent/subagent/src/manager.ts#L1304-L1344)、[现有提示](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/src/controls/consumption.ts#L587-L605)。

### 建议拆分与验收

| 批次 | 建议边界 | 验收要能区分 |
|---|---|---|
| 先试流程，不改插件 | Lead 单一对话入口、直接派整票、交候选后接手、答复定向回传 | 以两张有依赖的票加一张独立票演练；一票等裁决时其余能推进；先交候选不放开依赖；消息与合入各有证据 |
| 首版适配 | 只读原生 Team 身份与负责人；Lead 保留 T、成员替换 S 主入口；成员无窗口工具或协调注入，裁决走 Lead | 测一人多票、同人数换人、负责人空闲、无任务助手、名称缺失、冷恢复、旧记录、看板错误、角色切换。验证真实模型输入、主动读与旧调用，不能只看界面或提示候选 |
| 需要时增强 | 显式票与共享任务关联；成员限本票直登、授权详情和恢复确认 | 交接前后答复、同题多票、过期版本、改派撤权、重复通知与未刷盘；测试中断恢复后无重复授权或丢失未决。核对授权、身份、范围和代次，首版不承诺自动一一匹配或必达 |

**建议先确认两项产品选择：**（1）成员位算正在承担任务的人，还是包含无任务的常驻成员？（2）成员经 Lead 转交问题，还是必须亲自登记并跟踪？建议两题均取前者。若希望保留固定编制，需定义入队和离队的时点；若要亲自登记，需定义最小裁决权限。若硬需求是每人自己的自动续跑 Goal，则应另评独立主会话之间如何协调，不能把它当成同一 Team 已提供的能力。

## 核验附录：两组宿主实验与插件回归

在安装版 `0.3.0-alpha.1` 的独立 Node 进程中直接加载发布模块，无真实模型、会话、工作树、用户数据或持久写入。以下是可复验的输入与结果；替身只在进程内，未改宿主。

**Goal。** 加载 `dsh-tool-goal` 的实际工具定义与轮次投影。每组都新开模拟轮次并送入一种来源；注册表、发起者和会话均为测试对象，目标存储是只计次数即停止的空实现。[来源判定](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/goal/tool-goal/src/projection.ts#L46-L66)、[权限检查](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/goal/tool-goal/src/authority.ts#L37-L85)、[创建入口](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/goal/tool-goal/src/index.ts#L220-L244)。

| 模拟调用方 | 当轮唯一消息来源 | 结果 |
|---|---|---|
| 子代理 | 同事委派 / 真人消息（两例） | 均在调用服务前拒绝 |
| 主代理 | 项目指令 / 同事消息（两例） | 均在调用服务前拒绝 |
| 主代理 | 真人消息 | 通过权限检查，抵达空实现；未创建真实 Goal |

**Team 任务。** 用发布包的 `TeamTaskBoard`、`TeamJournal` 和 `teamProjectionDefinition`，替换成员目录、会话事件存储和刷盘结果。A、C 无前置，B 依赖 A。M 由本文公式计算，非宿主已有指标。[任务转换](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/task-board.ts#L124-L241)、[依赖判断](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/task-view.ts#L22-L24)、[投影](https://github.com/deepseek-ai/deepseek-harness/blob/741a7ae1a55f760398cf93ae3fd9dbd97cb07e90/packages/team/agent-team/src/projection.ts#L175-L214)。

| 操作 | 实际观察 | 对方案的影响 |
|---|---|---|
| A、C 指给甲；再由甲认领 A；提前派 B；用旧版改派 A | M=1；重复认领和提前派发被挡，旧版冲突 | 指派后只需通知，不再认领 |
| 甲标 A 完成，不提供任何合并事实 | A 仍有负责人，B 立即就绪 | **成员交候选不要直接标完成。** 否则会提前解锁依赖 |
| 重新打开 A，重新指派甲；再把 A、C 交给 Lead | 重开清负责人，交接后 M=0，B 仍未就绪；甲不能再标 A 完成 | Lead 可接手验收但暂不解锁 B；此时 T 不按 M 释放 |
| Lead 完成 A，乙认领 B，关闭再开启 Team | B 可认领；关闭时任务接口拒读，投影仍有三项；重开保留乙，M=1 | 关闭不清账，恢复先核对 |
| 乙完成 B，模拟刷盘未获确认 | 返回持久化未确认，重读却已是完成，M=0 | 先读回对账；可见不等于已可靠保存 |

**插件现状的单独核验。** 在 `d3187c2` 用 Node 24.22.3、上述安装版宿主依赖和仓库的[内存夹具](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/tests/fixtures/runtime-host.mjs#L84-L155)复现：Lead 占 A/B 两票，只把 A 授给一个子会话。自动摘要没有全局 T/S 或 B；主动读概览却能看到 T=2 和 S。该子会话能释放 A，释放 B 被拒。子会话提交 A 的待用户问题后，Lead 清单计数为 1；模拟用户给出明确结果并清掉待用户、待落实两个标记、没有额外保留结论时，**下一次自动摘要与列表预览都不含答复，但当前受权详情能读到**。撤权后旧详情定位被拒。这里未启用新的 Team 策略，验证的是现状与差距。

另跑同提交 **17 项既有定向测试，全部通过**：[成员快照 3 项](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/tests/consumption.test.mjs#L198-L287)、[交互与静默 2 项](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/tests/decision-interaction.test.mjs#L223-L278)、[引用和授权 3 项](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/tests/task-references-core.test.mjs)、[祖先权限与引用 2 项](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/tests/task-references-runtime.test.mjs#L16-L108)、[逐票收口 7 项](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/tests/ticket-closeout-dispatch.test.mjs)。不是发布包全量回归。上述核验不证明模型必然遵循约定、消息可靠送达、跨系统原子交接或浏览器表现。
