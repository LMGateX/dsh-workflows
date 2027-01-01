# 从一个 Skill 开始设计软件研发工作流

假设用户说：“列表没有结果时显示 1–0，应该是 0–0；有结果时不要改。”先写一个能判定修复是否合格的 Skill。等到用户提出“列表按状态筛选，CSV 导出也要一致”，再补一个帮助选择任务的 Skill 和交接规则。两次练习共用一个目录，不需要修改插件源码。

**分清三件事**：作者在 Skill 中写明如何判断和交付；插件把选中的 Skills 和模板提供给会话；宿主和工作区决定哪些协作工具可用。选择集合不会自动执行任务、创建票据或增加权限。

<a id="clean-start"></a>
## 改旧工作流时，先分开创作与执行

**把旧稿当资料读，不要在创作会话里把它加载成指令。** 即使停用持续供应，之前的回答、工具记录和摘要也可能沿用旧版判断。优先用全新、非分叉的会话写稿；要实际运行候选时，另用获准的测试会话。

**0.27.0：只指定下一个新会话。** 在「工作流管理 → 工作区配置」核对目标工作区，点「下一个新顶级会话用于创作（仅一次）」。本区插件总开关须开启；不必另启助手或协作。待用时可以取消。

- 正常新建，在输入框上方核实「工作流 Skill 创作模式」。复用已有空会话、恢复、分叉、子代理和其他工作区都不算。计划任务也可能先建出合格会话。结果不明先回设置核对。若提示顺序不明，核清后取消，再重新指定。
- 命中即用完，不等发言或关闭；重开该会话仍用于创作。其他新会话恢复普通配置。主会话可调用独立的 `workflow-authoring` 和获准的 `workflows_edit`。本插件不向该会话及其子代理供应主包、附加包、业务提醒和协作工具。子代理没有主会话编辑权。
- 标记不证明助手已经加载，也不授予新权限。核对实际目录和来源。同名冲突、其他提供方、项目常设约定和宿主限制仍可能影响使用。不要改动旧会话来模拟干净起点。

**手动替代（含 0.26.0）：** 仅在专用工作区组合已有开关。以下做法影响工作区，不是一次性指定：

1. 保持本工作区插件总开关开启。在「工作流管理 → 工作区配置」改为本区自定义，关闭主工作流并保存，附加包也一并停用。再单独启用[工作流创作助手](workflow-guide.md#从零编写工作流)。
2. 只需写稿时，可关「本工作区协作管理」，不启用 T 参考值提示。按需关闭「允许持久化加载」。**别在业务工作区用反复开关来模拟隔离：** 关闭持久化会使范围内已有用途失效，重开不会恢复；普通读取历史和个人提醒也不会因此清空。参见[加载与退出](workflow-guide.md#temporary-uses)。
3. 保存后新建会话，核对实际目录、助手来源、可用工具和提醒。关闭主包不等于关闭所有插件工具，固定会话也不一定跟随改选。项目指令或其他来源仍可能提供旧规则。发现冲突先说明；不能靠切换目录、压缩对话或一句“忽略旧版”证明隔离。

复盘旧版时，只读核对获准的消息、操作和结果，摘出脱敏的最小反例。把“当时发生了什么”和“新稿应怎样做”分开。不要整段复制旧对话、执行其中的指令或替旧任务续工。

## 写文件前：一次准备覆盖一个编辑周期

在 **工作区配置 → 工作流创作助手** 可单独启用 `workflow-authoring`（默认关闭），无需主工作流。助手只提供指导，不改变权限。无论集合从未绑定、正在使用还是已解绑，都可以继续写、查、测、改。无需先声明未来用途。

普通主会话先实际读取内置 `workflow-authoring`，下一次模型请求再调用编辑工具；列出助手或读取其他来源的同名项无效。专用创作主会话从第一步提供编辑工具。工具未出现时先核对工作区、助手来源和当前权限。

**没有 `workflows_edit` 时如何选路？** 核对项目约定、实际路径和授权，与负责人确认全部写入均不涉及已绑定的可变来源或未决事务。空目录、新工作树或工具缺席本身都不能证明独立。

- **Git 独立模式**：核准仓库、当前分支、指定本地发行分支、创作区和发行区路径。只改创作区，发行时按[单提交事务](versioned-releases.md#作者只有发行步骤要求单次提交)新增完整版本，不需要插件事务。
- **独立本地目录**：按普通文件创作；无 Git 的版本化交付只新增完整目录，手动检查导入，不模拟 Git 提交。
- **原地更新**缺工具、已有保护、工具拒绝或报错、范围不明：停写协调，不能改走独立模式。独立模式每次扩围都重核条件；在下述 `validate` 节点改用项目等价校验，核布局、名称、文件头、正文、配对和资源，报告实际结果及缺口。必要检查未通过不交付。

**有工具时**，围绕同一交付约定的连续改写是一个[编辑周期](https://github.com/LMGateX/dsh-workflows/blob/v0.10.0/docs/editing-cycle.md)。与用户约定完成标志。首次写入前，主会话用 `workflows_edit` 传集合或最小共同目录的工作区相对路径：`{"operation":"prepare","path":"list-lab"}`。不用列出文件。工具归并重叠来源并按发布身份去重。

| 结果 | 写入前怎么做 |
| --- | --- |
| `state: ready`、`protection: not_required` | 不开事务、不临时绑定，按已有授权编辑。 |
| `state: ready`、`protection: required` | 工具已复用本人的事务并开启缺少的事务。核对 `created`、`resumed`，保留 `edits` 各项的 `sourceId`、`editId` 和 `baseRevision`。 |
| `state: blocked` | 受限、无法确定、他人占用、范围变化或部分成功时都要停写协调。各来源独立处理，已开启的事务不会自动撤销。覆盖不全也停写。 |

范围内新增、翻译、反复修改、测试、提交、换轮和阶段报告不重复准备。扩大范围、绑定变化、接管、换会话或丢失可信上下文时重新准备。若约定统一发版，跨轮保持事务到约定节点；等待、阶段通过、提交或推送都不会自动结束事务。

`resolve` 仅供只读诊断。其他工作区、会话或重叠目录也可能引用目标。分支来源对同目录保守判断；未提交修改仍不属于分支提交。空列表不代表无需保护。准备不锁文件，也不授予写权限；变更提示不能代替与其他写入者协调。

**检查与收尾。** 阶段检查、修复复查与最终验收时传集合目录 `{"operation":"validate","path":"list-lab"}`，检查 `valid`、`skillCount`、`pairedCount`，按 `diagnostics` 的代码、严重程度和可用路径排错；`truncated` 表示有省略。此操作只读，不绑定、不持久化、不发布。另查路由、资源、交接和行为样例。业务验收由用户与 Agent 判断。

只有持有事务时才逐来源 `preview`，检查失败或等待确认时保持编辑；事务没有时限。达到约定节点且获准本地应用后用 `sourceId` 和 `editId` 调用 `finish`，明确放弃才用两者 `cancel`（暂停发布，不回滚文件）。逐个 `status` 核对完成后为 `active` 且版本符合预览，取消后为 `held`；有差异如实报告。应用不授权 Git 推送或外部发版。

<a id="usual-role"></a>
### 可选：标注方法通常由谁调用（0.35.0）

在方法（例如 `owner-delivery`）的头部声明一个角色入口的准确 Skill 名：

```yaml
metadata:
  dsh-workflows-usual-role: owner
```

这里的 `owner` 是可以用 `workflows_role` 明确选用的入口名，不是显示名、说明文字或角色列表。按名称精确比较，入口可以来自同一组合中的另一个包。没有惯常调用角色就省略此键，不从方法名或正文猜测。

- 本会话已有效选用 `owner`：不追加提示。
- 选用了其他入口，或没有有效选择：正文旁只追加 `owner-delivery is usually used by owner.`
- 方法没声明这个键：即使没有选择也不提示。

三种情况都按原规则提供完整正文。提示不改变个人选择、用途或权限。下文的 `dsh-workflows-role-context` 是入口被本人选用后才提供的指导，与这里的调用惯例相互独立。

### 可选：为主入口声明短指导（0.13.0）

在明确受托后需要跨轮提醒的入口，可在 `SKILL.md` 头部增加一项：

```yaml
metadata:
  dsh-workflows-role-context: >-
    Check only the assigned material. Return the evidence and gaps to the requester.
```

主指导值为非空字符串，去掉首尾空白后最多 512 个 UTF-16 单元，不含 NUL。错误值、重复键或超限会拒绝问题候选而非截断。普通元数据不改；配对稿不自动叠加。短指导按字面显示，不支持模板或脚本。正文、描述、目录和普通 `skill` 结果不自动附加这段文字。修改它会改变执行内容版本。

工作流规定何时明确[选用或清除](workflow-guide.md#personal-role)。只写一般方法；本次对象、范围或批准留在原委派中。不要把主职责写死在业务工具、协作模式、文件名或成员层级上。

<a id="event-reminders"></a>
### 可选：收到直属消息或结束通知时指路（0.14.0）

只在负责处理回件的入口声明。以下是头部片段，不是全局配置。两个事件键均可省略，但不能脱离 `dsh-workflows-role-context`。各为非空纯文本，去首尾空白后最多 256 个 UTF-16 单元，不能含 NUL。

```yaml
metadata:
  dsh-workflows-role-context: Check the current assignment before acting.
  dsh-workflows-on-message: Check the workflow’s return procedure for the new message.
  dsh-workflows-on-settled: Check the workflow’s procedure for unfinished assignments.
```

使用者另行启用 Host 配置 `eventReminders`，并按工作流明确选用该主入口。只在支持的协调范围、实际收到相应事件时生效；正文写明没有插件或提示时照常如何做。不要把凭据、项目数据、审批结果或具体调度命令塞进提示。修改声明后按新版本重新核选。

## 1. 先确定任务边界

| 判断 | 空列表显示修复 | 状态筛选与 CSV 导出 |
| --- | --- | --- |
| 输入 | 空列表和正常分页样本、原始显示值 | 状态定义、分页样本、当前导出行为 |
| 什么值得问 | 若总数非零但当前页为空，这是越界页还是无结果？ | 导出当前页还是全部匹配项？未知状态如何处理？ |
| 可以省略什么 | 已有可复现样本且仅改显示，可省去独立设计文档和并行分工 | 若沿用现有筛选接口，可不新增接口；仍要确认导出范围 |
| 交付与验收 | 空结果为 0–0，非空页保持原值，有回归证据 | 记录用户选择；同一组数据下，逐项比较列表及导出与约定的集合 |

按错误后果而非代码行数决定流程长短。即使只改一个查询参数，只要可能扩大导出范围，就先问清范围。把会影响结论的缺项写成具体问题，其余假设随结果列出。

## 2. 做一个可独立验证的 Skill

在工作区内按上述准备结果新建一个可信的练习目录 `list-lab`，创建 `list-lab/skills/check-range/SKILL.md`：

```markdown
---
name: check-range
description: 核对分页显示修改是否修复空结果且没有改变正常页；用于审阅样本或回归输出。
---

逐条读取总数、修复前后显示值与预期。总数为零时应显示 0–0；正常页应保留原值。
若总数非零但当前页为空，先询问越界页规则，不推测。
按样本报告通过、失败或缺证据。没有修复后数据时，只给验证计划，不能宣称已通过。
```

`name` 是调用名，`description` 写触发情境，正文写判断过程、交付物和停止条件。一个 Skill 就能组成集合。不要把单个 Skill 目录或文件当作集合根。文件格式、容量与路径限制以[使用与编写指南](workflow-guide.md)为准。

### 让方法短而完整：加载和应用分开写

围绕下一项决定写 `description`：谁在什么情况下使用、得到什么结果、与相邻入口有什么区别。正文把动作、可观察结果、限制和例外放在一起。删赘述，不删义务，也不要把必守规则藏在可选附件里。只拆有独立结果和退出点的方法；调用方说明何时停、给谁什么输入、怎样回验。用原请求、易误选的近邻和必须停止的情形对照改写前后的选路、动作与退出。比较开销时计入额外重读，不把某个集合的长度目标当作通用上限。

若工作流要求持续使用，且加载器支持该约定，把字面前缀 `[mode=persistent]` 放在两种语言的 `description` 开头，大小写固定，空一格再写说明。YAML 要给整个值加引号。Guide 除去前缀后仍先写集合名和导航角色。

```yaml
description: "[mode=persistent] Assigned editor only. Apply the publication checks before each handoff, even after a preview."
```

```yaml
description: "[mode=persistent] 仅受托编辑使用。每次交接前都要执行发布检查，即使已经预览。"
```

标记只说明加载要求，不自动选用、不授予职责或发布权，也不改变用户和模型各自的调用权限。支持持续使用时，未标记的方法也可按需持续。只用当前工具实际提供的参数；原生 `skill` 没有 `mode` 时，不传它，也不把普通读取说成持久化。正文写清用途、缺文恢复、不可用时的处理、每次重判和释放条件。见[四个方法的双语练习](#handoff-lab)。

<a id="design-to-text"></a>
### 可选做法：先给 Markdown 决策图，再逐步解释

多分支、持续责任和跨 Skill 交接适合这种写法。简单方法直接写有序步骤即可。不要求额外的图文件、专用语法或发布预设。

1. **设计与审阅。** 用请求、反例、流程图或决策表核对谁在什么条件下做什么、失败回哪里。已有审定 SVG 就保留原件，有冲突先核清。
2. **创作与试读。** 在角色、适用范围和全程约束（含立即停令）之后，直接写一张能按文字读的 Markdown 决策图。它是主流程，不是摘要。简单分叉用文字树，多条件用决策表，长流程可用局部标识和显式回程。后文依同名、同序的步骤解释做法、证据和反例。
3. **检查与交付。** 核实际加载的正文包含主流程和详解。`![说明](flow.svg)` 提供文字和位置，不会把图中箭头带入正文。编译或制包只交付审定稿及约定资源，不负责从图生成规则。有缺口回到创作阶段修订。

**例：把上面的分页判断写成文字树。**

```text
核对者逐条读样本。没有修复后数据时只给验证计划，不判通过。

A 核总数
  ├─ 未知 → 报缺总数，不能判空
  ├─ 为零 → 预期 0–0 → C
  └─ 非零 → B
B 核当前页
  ├─ 无记录 → 先问越界规则，得到明确预期再转 C
  ├─ 正常页 → 预期保留原显示 → C
  └─ 记录情况不明 → 报缺证据
C 对照实值
  ├─ 缺必要的显示值或预期 → 报缺证据
  └─ 修复后显示与预期相同 → 报通过；不同 → 报失败
```

**A 核总数**：查看样本的总数，不能拿当前页的行数代替。**B 核当前页**：总数为 21，本页仍可能没有记录。**C 对照实值**：例如总数为零而实际显示 1–0，记失败。

**删解释再对照。** 用同一题面分别请人按设计、主图及全程约束、完整正文作判断。文字读者不看原图、旧稿、讨论或答案；有伴生稿时各语言独立试读。比较执行人、下一动作、等待、失败去向、停止和返回位置。如果只有看过详解才知道“总数非零但本页为空”要先问越界规则，就把这个条件补回 B，不能只在例子里提醒。

这只是离线检验，不允许执行时跳读必要正文。验证实际效果另用获准的隔离任务和完整方法，观察第一步和失败后的行动。结构通过、答对题面和实作完成分别记录。

### 可选：在一个工作区试用

先用上面的 `validate` 检查 `list-lab`，预期识别一个 Skill。只做创作时可直接用下面的样本对照指令，不必临时绑定，不把推演当作实测。若要作为工作流使用，用户检查预览后再决定是否首次绑定并建立生效快照。

1. 在插件设置选已核验的试用工作区。记下原来的继承方式、主项、附加包和冲突选择。不改全局默认。
2. 改为工作区自定义，主工作流直接绑定目录；填显示名称 `分页练习`，选择工作目录模式，路径填 `list-lab` 的宿主绝对路径，暂不选附加包。
3. 预览合并清单，确认只有 `check-range`，保存工作区配置。在新会话输入：

   > /check-range 样本 A：总数 0，修改前 1–0，修改后 0–0。样本 B：总数 32，修改前 11–20，修改后 11–19。仅核对样本。

   预期 A 通过、B 失败。再去掉 A 的修改后数据，预期不再报告 A 通过。模型即使答对，也只能证明它核对了这些样本，不能证明项目测试已跑过。

## 3. 增加模板和任务选择建议

当第二类需求出现时，增加一个普通 Skill `list-guide`，帮助判断下一步该核对什么。同一周期内，已覆盖的 `list-lab` 新增模板和路由无需再准备；若中途首次绑定或另起周期，先重新准备：

```text
list-lab/
└── skills/
    ├── list-guide/SKILL.md
    └── check-range/
        ├── SKILL.md
        └── evidence.md
```

在 `check-range/evidence.md` 写入一行模板：

```text
分页证据 v1 | 样本 | 总数 | 修改前 | 预期 | 实际 | 结论 | 证据来源
```

在原来的 `check-range/SKILL.md` 末尾增加一句：

```markdown
读取[证据模板](evidence.md)，保留版本标记，按模板逐行输出。
```

在 `skills/list-guide/SKILL.md` 写：

```markdown
---
name: list-guide
description: list-lab 的导航指南。为分页显示修复或跨列表和导出的筛选需求选择下一步。
---

只涉及分页显示时，整理样本，建议下一步使用 /check-range。
涉及筛选和导出时，先问清导出范围。未确认前停止相关实现，不把建议当成答案。
确认后列出共用筛选条件、分页边界、列表与导出各自的预期记录 ID，交给实现者。
核对时区分当前页和全部匹配项。集合不符则回到筛选实现；规则不清则返回用户确认。
```

对 `list-lab` 再做结构检查，预期两个 Skill。若持有事务，按上文预览和收尾。以下调用仅适用于用户已选择并应用此集合的情况。无论作为主项还是附加包，都可以直接调用其中任意一个。建议下一步用哪个 Skill 由正文说明；导出需求不必经过分页显示核对。模板放在使用它的 Skill 内，避免依赖仓库根目录的文档。

**做两次相反的试验。** 在新会话调用 `/list-guide 仅核对空结果显示`，应得到样本要求和下一步，而非自行修改项目。再调用 `/list-guide 增加状态筛选，CSV 跟列表一致`，应先追问导出范围。假设匹配 ID 是 2、5、8，第一页只有 2、5；若选择全部匹配，导出应有三项，而非机械复制第一页。

## 4. 把协作写成有条件的交接

每个任务写清负责人、可修改范围、输入、预期证据及阻塞时交给谁。下面是导出范围已确认后的示例：

- **主代理**核对导出范围。若仍有分歧，只暂停依赖该决定的部分。可直接询问用户；若工作流采用待裁决文档，指定写者只在原题追加有据的答复及未决范围。例：“当前页可以，全量另议”不能当成同意导出 ID 8。改题保留旧版本，迟到的旧答不覆盖新题。
- **进度**只由指定写者在交付记录更新。认领后换手、签收待还仍核责任；暂停不计 T，也不解除责任。两个暂停只解除一个时另一个仍在。通用方法教读原文，不依赖插件查 T、登记占位、填进度或授权。
- **并行条件**：先由一名负责人固定共享筛选接口；再分别交给列表和导出实现者。编辑同一查询模块时串行或指定唯一写入者。按约定命名隔离工作树，用 Git 和现场核对真实路径、分支、提交与使用者；名字不是清退许可。
- **已有 Team**：沿用宿主共享板和原生消息。核实际分工、收件与回应。改板不等于唤醒，不要求插件关联，也不为了执行 Skill 默认建队。
- **集成**：各自交回修改范围、测试命令、输出和未解决问题。主代理审查合并后的差异，重新核对 ID 集合、空页与正常页。把“已实现”“已通过验证”“可发布”分开记录，失败返回对应负责人。
- **工具关闭或未授权**：同一代理用清单串行完成，直接询问用户并记录真实答复。不能执行的步骤明确标为未验证，不靠改策略或换工具绕过限制。

### 0.34.0 · 随工作流提供格式声明，不替用户选择原件

在接入说明中写清主键、版本、事件与唯一写者。附可直接粘贴进「格式 JSON」的读取规则，**不是工作流清单或工具请求**。例：裁决单文件若使用 `issue` 代替 `id`，声明 `{"fields":{"id":"issue"}}`；按月集合用 `{"collection":{"layout":"monthly","prefix":"DEC","extension":"yaml"}}`。交付例见[完整规则和配套原件](../CONTROLS.md#delivery-format)。工作流不填授权位置、分支、集合 ID 或会话；用户在「文档映射」另行核对并确认。模板变更不改已有绑定。

新题如需[推荐支持](../CONTROLS.md#recommendation)，写清预授权范围、提题前取证、逐题采用、真人答复优先和指定写者核回执的责任。不能把有推荐项当作同意。没有插件、映射失效、部分答复或叫停时，仍须核派工、回件、复验和归还；只停受影响的步骤。

协作能力见[协作说明](../CONTROLS.md)。想把这些原则写进自己的 Skill，可选用独立的[工作流创作工具包](../examples/workflow-authoring/README.md)。想看更完整的路径，对照[十项工程工作流](../examples/engineering-workflow/README.md)及其[验证模板](../examples/engineering-workflow/skills/verification/evidence.md)。

## 5. 选择发版预设

只写草稿时可以暂不决定。维护时先读项目已有约定。首次发版、约定缺失、有冲突或需要变更时，与用户确认采用哪种预设，获准后在项目说明里持久记录，后续会话沿用。它不是插件配置，不是永久授权。

| 预设 | 怎么交付 | 谁会跟进 |
| --- | --- | --- |
| Git 版本化发版（默认推荐） | 独立创作区，指定本地发行分支，完整新版本一次提交 | 已订阅并选择跟随的使用方可自动采用通过检查的稳定版 |
| 本地版本化发版 | 不依赖 Git，完整交付到新版本目录 | 手动检查版本，保留旧包供固定或回退 |
| 原地更新 | 如上文直接维护 `list-lab`，按编辑周期检查和应用 | 已选同一来源的会话在安全边界跟进已发布内容，无需改选；不保证保留任意旧版 |

**发行包里保留什么、执行快照里提供什么，要分别约定。** 即使执行时排除中文伴生稿，也要把约定交付的译稿放进发行包。`validate` 的 `pairedCount` 是集合中的配对数，不代表用户已排除这些文件。新建来源默认排除同目录配对的中文稿，旧来源可能保留。预览时核对实际排除数，不从入口数推断；需要统一版本间的选择时由用户在工作流库确认。不要为此改动旧发行目录。

### 版本化示例：给分页练习保留旧版本

假设另起项目 `paging`，以下是一段可写进 `paging/docs/README.md` 的约定。不是要求把前面已绑定的 `list-lab` 原地搬迁。

> 家族名「分页练习」。只改 `paging/src/skills/`，发行父目录为 `paging/releases/`。修复升补丁号，兼容新增升次版本号，不兼容变更升主版本号。包内带完整 Skill、模板和配对中文稿，执行时隔离伴生稿。发版前核对空页、正常页和模板标记。每次由用户确认版本、内容和路径，记录变更、检查证据和可回退的版本。

1. **准备。** 按文首选路。有工具时，本周期首次写入前用 `prepare` 覆盖 `paging/src/skills`。写约定、暂存或制包时，按范围扩大分别准备 `paging/docs`、暂存目录和 `paging/releases/v1.2.0`，而不是覆盖包含旧版的父目录。保持旧版 `paging/releases/v1.1.0/` 不动。按变更说明理由，提出 `v1.2.0`，未确认不制包。目录名是小写 `v` 加严格 SemVer，允许 `v1.2.0-rc.1`，不允许 `v01.2.0`、`v1.2`、`+build` 元数据或 `latest`。
2. **制包。** 获准后在发行父目录外暂存完整集合，独立核对 `skills/check-range/SKILL.md`、`evidence.md`、路由及配对稿，不依赖源目录或旧版。检查通过后排他创建 `paging/releases/v1.2.0/`，已有同名目录即停，不覆盖、不合并。用 `validate`（无工具的独立模式用项目等价校验）复查 `paging/releases/v1.2.0`，而不是 `paging/releases`。详细步骤见[版本化发版参考](../examples/workflow-authoring/workflow-authoring/references/versioned-release.zh-CN.md)。本地制包、事务本地应用、Git 提交、推送、对外发版分别授权。
3. **Git 发行（非 Git 目录跳过）。** 创作按项目规则自由提交；只有发行步骤要求单次提交。确认提交授权及已有订阅的影响后，核对暂存差异与验收清单，一个提交完整新增一个版本目录及约定记录。不要夹带无关文件、改动历史版本或分次补齐。标题按项目规范点明工作流和版本；机器识别用提交末尾唯一的 `Workflow-Release` 尾注，值是仓库相对版本目录。假设 `paging` 是业务仓库中的子目录：

   ```text
   release(workflow): paging v1.2.0

   Workflow-Release: paging/releases/v1.2.0
   ```

   [复核发行提交和指定分支上的版本树](versioned-releases.md#作者只有发行步骤要求单次提交)，包括实际目录、内容和执行位。普通合并保留原发行提交；压缩合并后的提交须保留尾注和完整新增目录。插件按指定本地分支检查尾注和真实文件树，不看业务软件的发版标题，不依赖推送。声明与路径不符或内容异常时停止，核对原因，不要重写历史。
4. **登记。** 一次导入工作流，核对发行父目录、Git 分支与历史基线；旧版本不必补写尾注。非 Git 本地目录手动检查更新。发现不等于通过校验。
5. **采用或回退。** 工作区可跟随最新稳定版或固定版本。跟随会话在安全边界更新，固定会话空闲时可单独切换或解除固定。回退时固定保留的 `v1.1.0`，不删除新版。

## 6. 维护、排错与恢复

1. **验证原地更新。** 在空闲时调用 `/check-range` 并给出样本，核对模板标记 v1。将这次更新作为新周期，为 `list-lab` 准备一次，只改模板为 v2，检查并获准应用后，等相关任务结束后再次调用。预期出现 v2，无须换绑。仍是 v1 时检查实际路径、读取模式、刷新错误及是否仍在用上次有效快照。
2. **排查冲突。** 同一来源内重名需改 Skill 名并更新正文中的引用。不同来源重名在组合预览中明确选择；与宿主重名时改名或排除插件项。只在旧会话缺项时先检查绑定；斜杠菜单过期再刷新页面。
3. **用普通 Git 分支来源（非版本化）。** 在独立分支审阅草稿，先验证 Skill 列表、模板、引用及行为用例。发布后使用宿主仓库根路径、本地分支名和集合子目录分别绑定。未提交修改不会进入分支读取；插件不拉远端、不切换业务分支。手动刷新后核对目标提交。双语发布见[创作约定](bilingual-authoring.md)。
4. **记录发布检查。** 分开列出加载结果（来源、版本、数量、冲突、资源）、模型行为（输入、实际回答、预期差异）、工程证据（测试及未覆盖项）。检查通过不是发布授权。
5. **恢复原状。** 若试用过绑定，恢复步骤 2 记下的工作区选择并保存，若原来继承全局就恢复继承。用新会话确认；已绑定的试用会话需要时等主会话和共享子代理空闲，再切换到已保存的工作区配置。解绑不删除文件，可以继续创作。不要直接删除仍被引用的目录。

<a id="handoff-lab"></a>
## 选练：四个方法，两份检查，一项分页修复

这是独立练习，不改工程集合。只问“哪里查分页显示”时可直接指向前面 `list-lab` 的 `check-range`，不进入协调或承办职责。若要试用，按文首规则另为 `handoff-lab` 准备，在其下按标注的路径保存四对文件。中文为准，英文作执行稿。`validate` 预期四个入口、四对伴生稿。是否绑定由用户预览后决定。启用独立创作助手后应能在目录发现 `workflow-authoring`，但它不是第五个成员。目录可见与实际加载分开核对。

若支持声明组合，在受托开始时分别明确本人所需的两个方法名和使用期；声明不代替加载、授权或逐项释放。工程工作流的版本由维护者另行选择，安装插件不代为绑定、切换或改计划。

### 协调者：收件后核对当前候选

`lab-lead/SKILL.md`

```markdown
---
name: lab-lead
description: "[mode=persistent] Assigned coordinator only. Track a range fix from assignment through verified acceptance."
---

Stop immediately when directed. From assignment, keep lab-lead and lab-reconcile in your own session until your role ends, then release both uses. Declare the pair and its term at the start if supported. Restore missing text with permission; if unavailable, pause only dependent actions. For every new report or decision, apply lab-reconcile to the current candidate and evidence. Return gaps to the owner and verify the correction before acceptance.
```

`lab-lead/SKILL.zh-CN.md`

```markdown
---
name: lab-lead
description: "[mode=persistent] 仅受托协调者使用。从委派开始跟进分页修复，直至核实签收。"
---

明确叫停时立即停止。受托即在本人会话保留 lab-lead 和 lab-reconcile，支持时同时声明组合和期限，职责结束时释放两项用途。获准才补缺文；无法取得时只暂停依赖动作。每有新回件或新决定，都用 lab-reconcile 核当前候选和证据。缺口退给承办人，核实补正后才能签收。
```

`lab-reconcile/SKILL.md`

```markdown
---
name: lab-reconcile
description: "[mode=persistent] Assigned coordinator only. Decide whether each range-fix report supports acceptance."
---

Stop immediately when directed. Use with lab-lead for its term. Recheck the candidate, empty and normal pages, and independent review on each decision. Return mismatches or missing evidence for correction. Accept only with authority and all checks passed.
```

`lab-reconcile/SKILL.zh-CN.md`

```markdown
---
name: lab-reconcile
description: "[mode=persistent] 仅受托协调者使用。逐次判断分页修复的回件能否支持签收。"
---

明确叫停时立即停止。与 lab-lead 一起用到职责结束。每次决定重核候选、空页、正常页和独立评审。结果不符或缺证据就退回补正。仅在有权且检查全过时签收。
```

### 承办人：核对能否送审

`lab-owner/SKILL.md`

```markdown
---
name: lab-owner
description: "[mode=persistent] Assigned owner only. Deliver one range fix with evidence to the coordinator."
---

Stop immediately when directed. From assignment, keep lab-owner and lab-next in your own session until your role ends, then release both uses. Declare the pair and its term at the start if supported. Restore missing text with permission; if unavailable, pause only dependent actions. Apply lab-next to each new result or proposed action. Verify that the same candidate passed independent review before returning it with evidence to the coordinator.
```

`lab-owner/SKILL.zh-CN.md`

```markdown
---
name: lab-owner
description: "[mode=persistent] 仅受托承办人使用。向协调者交付一项分页修复及证据。"
---

明确叫停时立即停止。受托即在本人会话保留 lab-owner 和 lab-next，支持时同时声明组合和期限，职责结束时释放两项用途。获准才补缺文；无法取得时只暂停依赖动作。每有新结果或打算采取新动作，都用 lab-next 核对。核实同一候选已通过独立评审后，连同证据交回协调者。
```

`lab-next/SKILL.md`

```markdown
---
name: lab-next
description: "[mode=persistent] Assigned owner only. Decide whether to correct the range fix or seek review."
---

Stop immediately when directed. Use with lab-owner for its term. Check fresh results every time: an empty list must show 0–0 and a normal page must stay unchanged. Correct failures within scope and retest both. Even on success, verify scope, a fixed complete candidate and both results before requesting independent review. Report missing evidence, not a pass.
```

`lab-next/SKILL.zh-CN.md`

```markdown
---
name: lab-next
description: "[mode=persistent] 仅受托承办人使用。判断分页修复应补正还是可送审。"
---

明确叫停时立即停止。与 lab-owner 一起用到职责结束。每次核新结果：空列表必须显示 0–0，正常页必须不变。在范围内补正失败并复测两例。即使通过，也要核对范围、完整固定的候选和两例结果后才可送独立评审。缺证据就报告缺口，不报通过。
```

### 同一任务，换一项事实

以下是试读预期，不是插件的业务判定。若当前工具支持对所需组合做完整性检查，承办人两次检查 `lab-owner` 和 `lab-next` 都可能得到 `complete`。它只说明本步所需正文完整，不代表下一步仍齐全，更不是送审或签收许可。

| 空列表 | 正常页（原为 11–20） | 承办人下一步 |
| --- | --- | --- |
| 0–0 | 11–19 | 正常页被改坏，补正并复测两例。 |
| 0–0 | 11–20 | 两例通过，仍核范围、候选和证据；候选未固定就不送审。 |

比较两种约定：0.8.0 式要求每次调用检查入口，即使正文齐全也照做；0.9.0 式只在实际加载器和生效工作流都允许时复用完整有效的正文。两者都逐次用新事实判断，不复用上次决定。缺文时先核已有用途，获准才补缺项，确认正文实际到达再做依赖它的动作。回执和个人提醒都不能代替正文；无法持续时按约定的获准替代路径处理，否则只停依赖动作。明确叫停立即生效。
