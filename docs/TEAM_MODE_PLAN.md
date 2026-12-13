# Team 首版实施单：Lead 管票，成员交回候选

> 本文记录 alpha.16 首版。后续整票自治按 [Team v2 实施单](<TEAM_MODE_V2_PLAN.md>)，不要沿用本页的旧基线和接管流程。

2026-12-12 · 已按本执行单完成源码实施。依据[设计决策](DESIGN.md#team-v1)。保留实施顺序和核验命令，作为验收参考；预发布及本机安装结果见[公开验证摘要](<VERIFICATION.md>)。

**先认版本。** 以 `d3187c27b57d1d1f7869497ae271556015b1ce63`（插件 `0.24.0-alpha.15`、DSH `0.3.0-alpha.1`）或含该提交的兼容版本为起点。若仍在 `60886e7` / alpha.11，先换到目标版本的独立干净工作树，带入本次文档增量。不要覆盖原工作区、整份复制旧设计，或重做 alpha.14 已有的[逐票收口](https://github.com/LMGateX/dsh-mattpocock-skills/blob/d3187c27b57d1d1f7869497ae271556015b1ce63/docs/TICKET_CLOSEOUT.md)。下列源码与测试路径均相对目标版本。

<a id="scope"></a>

## 1. 已定范围

| 场景 | 预期行为 |
|---|---|
| 插件协作未开启 | 保持原静默规则。开原生 Team 不启用插件，不影响用户本来的原生工具。 |
| 普通会话 | 原 T/S、普通子代理受权摘要和工具不变。普通会话分叉是另一棵树。 |
| Team Lead | 原 T、裁决、待落实和逐票检查保留。主入口显示「成员 N」代替 S，原 S 在详情作为运行诊断。 |
| Team 成员（包括嵌套成员） | 只接原生委派、任务与消息。首版不需要插件协作工具、窗口、进度指令或自动摘要。保留原生工作树、Team 和 Skills。 |

**M 算法。** 同一根的全部共享任务中，只取状态 `in_progress`、有 `ownerId` 且负责人不是 Lead 的记录，按 `ownerId` 去重。甲两项、乙一项但正等答复、Lead 自办一项，M=2。已完成项即使残留负责人也不计。空板是 0，读取失败是未知。M 不是名册、S、配额或任务数；本版不设 M 上限、不复用 S 的容量/余量，也不另存成员账。

**责任边界。** 原票是业务依据，任务板记录分工；Team 负责人不等于插件票授权。T 仍由 Lead 显式占用和释放，S 仍按宿主真实运行计算。成员交回不等于验收。插件只读原生 Team，Lead 仍用原生工具操作看板。插件不做票号猜配、自动派工、自动发消息、自动合并或自动释放。不新增成员 Goal、成员直写裁决、第二个模式开关、存储迁移或远程方法。

## 2. 按顺序做，单人即可

### A. 一处读取角色和成员，不改窗口存储

1. 在 `src/host.ts` 的 `HostPorts` / `mountHost` 增加一个可选只读入口。按实际活跃 Agent 调用 `subagents.rootOf`，核对真实根与插件 owner，再用 `agentTeams.isEnabled`。只给已授权根读 `agentTeams.listTasks`，不要从模型工具首屏、会话标题或最近的执行记录推算。可选服务用窄类型读取，不增加强制挂载依赖。
2. 未提供 Team 能力的旧组合保留原路径；已接入但临时失根、身份不明不能当普通模式放权。模式已开、板读取失败时，保留 Lead 身份与 T，M 标未知。不要为冷页面恢复会话。
3. 复用已有 `session/event`、`agent/created`、`subagent/start`、`agent/disposed` 接线。`team/mode` 变化刷新同树工具可见性；`team/task` 变化刷新根摘要。创建时归属可能尚未就绪，启动后再核对。在 `src/runtime.ts` 的快照复用和发布前检查中也核对该根的模式与任务归属。任务 ID 与负责人配对改变，即使 M 不变也要刷新；仅修订号变化不重发。无需新定时器或额外唤醒。

**做完应看到：** 同一组任务在 Host 只得出一种 M；普通模式仍能读原 S；模式切换或改派后不会复用旧角色结果。

### B. 成员用消息，Lead 管窗口和裁决

1. 在 `src/host.ts` 分开「插件协作是否启用」和「当前模型能否操作协作工具」。Team 成员复用模型侧静默处理：`applyToolVisibility` / `toolAdmission` 不给协作工具或查询指针，`agent/pre-step` 不发插件摘要。工具执行入口也要复核，包含嵌套调用、单独注册的审计工具和切换前捕获的旧调用。不要只隐藏窗口按钮：旧的记录概览也会返回 T/S。
2. 不要把工作区总闸关掉来实现成员静默。保留 Lead 对后代运行、结算和工作树的原观察路径、已存记录及用户权限。不要删改原生历史、消息或上游技能。新派整票优先独立上下文，继承对话的成员可能已有父会话历史。
3. 在 `src/runtime.ts` 的 `preStep` / 快照和 `src/controls/consumption.ts` 的 `facts`、`ownerActionKey`、`protocol` 接入 Lead 模式。无插件票关联时保留逐票覆盖「未知」，不因 M 有人就宣称某票在跑，也不因无人运行就重派；主提示替换「空位补切片」为下方整票规则。交付去重看真实负责人和任务变化，不仅看 M；只发必要摘要，不复制任务板正文。保持每步至多一份、无变化不重发、超时不回放旧值。

**整票规则（Lead 的简短指引，不是执行器）：** 让 Lead 在委派时附上成员职责，成员不依赖插件提示。应用项目可采用[可复制的项目指令](<../CONTROLS.md#team-project-rules>)；插件不改任何项目的 `AGENTS.md`。

- Lead 先核对原票、前置依赖和验收目标，再占 T，给一位直属成员整票责任。更新共享板不会唤醒成员，须原生派发或发消息；返工优先续派原人。写前核实专属工作树、分支和基线，无法隔离就串行。
- 成员交回候选提交、基线、测试与未决问题。Lead 核实后将任务转给自己，仍为进行中；需要返工再交还。合入获准目标并复验后，由 Lead 标共享任务完成、按约定收口并释放 T。提前完成会错误放开后继。
- 成员向 Lead 报问题、选项、建议和影响。Lead 去重并按已有交互偏好提问或登记「待你裁决」，保留原事项与真实来源。用户答复后，Lead 核实当前承办人并明确回传；变更通知不含答案。沉默不是许可，只暂停依赖该答案的工作。不要改推荐预授权、冒充用户或用「待落实」表示已送达。

**做完应看到：** 已获旧票权限的 Team 成员也拿不到插件窗口信息或写入口；Lead 能拿到 M 和整票提示，原生结算照常到达。

### C. 两种输入视图同时接入

1. 在 `src/controls/remote-contract.ts` 的 `InputProgress`、`parseInputProgress` 和 `RuntimeSnapshot` 增加同一个可选的角色摘要，配合 `src/runtime.ts` 的 `inputProgress` 与完整快照返回。建议独立字段 `team`：缺省沿用旧行为，已知成员仅返回角色，Lead 返回角色和 `used`（非负整数，未知为 `null`），角色未核实时不展示旧数据。不改 `windows.S`。旧响应无字段仍可解析；紧凑读取仅需角色和人数，完整视图可附有界成员名、任务标识和省略数。不把整板塞入 `SessionSummary`。
2. `src/client-input-progress.ts` 的 `CompactInputProgress` 与 `src/client.ts` 的 `compactInstrumentSummary`、输入入口和展开详情保持一致。Team 根显示「成员 N」，展开列负责人及其共享任务，S 放在二级诊断。成员页不重复全局窗口与裁决，提示在主会话处理；这不是撤销真人权限。角色变化清掉不再适用的展开内容，保留输入草稿和焦点。看不到状态就写未知，不从空闲猜在等裁决。
3. 同步 `CONTROLS.md` 的用户说明与[计划清单](IMPLEMENTATION_PLAN.md#team-v1-plan)。优先在已有模块内改；若新增编译产物，核对包清单及 `scripts/verify-package.mjs` 的文件白名单，不放宽校验。

<a id="checks"></a>

## 3. 最小验收：四个用例，一次走查

可先实现后补测，不要求 TDD、独立测试工程或多代理评审。Host 用例沿用 `tests/fixtures/runtime-host.mjs` 的 `mountedFixture` / `configureBeforeMount`，用内存任务板替身。四条新增测试名以 `Team v1` 开头，便于一次跑完。

| 放在哪里 | 一个用例覆盖的关键断言 |
|---|---|
| `tests/ticket-closeout-dispatch.test.mjs` | 甲两项、乙空闲一项、Lead 自办、已完成保留 owner → M=2；同数换人刷新，重复不重发；空板 0，失读未知。 |
| `tests/workspace-silent-host.test.mjs` | 普通已授权成员 → 开 Team → 关闭。中间阶段无插件工具、指针和窗口摘要，旧调用被拒，原生能力与 Lead 观察保留；关后恢复原行为，插件 OFF 仍静默。 |
| `tests/decision-interaction.test.mjs` | 给 Lead 一条成员交付通知和一个待决问题。原生消息保序，提示要求 Lead 接手、回传、验收，T 和待决记录没有自动变化。 |
| `tests/client-input-progress.test.mjs` | 同一次挂载检查紧凑和展开视图的 T/成员数一致；切回普通或读旧响应恢复 S，不留旧成员详情。 |

在目标工作树、依赖就绪后运行。`DSH_INSTALL_DIR` 应指向对应版本的 DSH 包根；普通终端没有该变量时先指定。

```bash
export DSH_CONTROLS_HOST_ROOT="${DSH_INSTALL_DIR:?请指定 DSH 0.3.0-alpha.1 的安装根目录}"
node --test --test-name-pattern='Team v1|the admitted native settlement|settings turn off collaboration|native collapsed progress|unassigned children are silent' \
  tests/ticket-closeout-dispatch.test.mjs tests/workspace-silent-host.test.mjs \
  tests/decision-interaction.test.mjs tests/client-input-progress.test.mjs
```

确认四个新用例确实执行且未跳过。写计划时已在目标提交跑过命令中的四条旧行为对照，均通过；不算新功能验收。

**走查一次即可：** B 依赖 A，C 独立。A 提问期间 C 可继续；用户回复只交给当前负责人；A 交回后 B 仍不可领；Lead 验收并标完成后 B 才可领。用合成场景说明结果即可，不要为此调用生产会话。提示出现不证明真实模型必然遵循。

**交付检查。** 按目标仓库开发命令运行 `pnpm exec tsc -p tsconfig.json`、`pnpm exec tsc -p tsconfig.client.json --noEmit`、`node scripts/build-client.mjs --out lib/client.js --declaration`，检查生成物与差异。按仓库要求在干净候选上做预打包和实际安装包校验；不能验证时明确列出缺口，不把源码通过说成制品已验收。发布与本机安装按[本批门禁](<IMPLEMENTATION_PLAN.md#team-v1-plan>)执行，不自动重启或变更生产记录。
