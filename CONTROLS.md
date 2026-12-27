# DSH Workflows 协作仪器：设置、派发、当前状态与历史清理

<a id="delivery-map"></a>
## 文档映射与 T 提示 / Delivery maps and T hints

从 0.26.0 开始，普通主会话可以把**一个批次的交付记录**同时放在任务引用和 T 视图里。原始记录由项目指定的写者维护。点开 T 只看占位节点；在任务引用中看全部节点、负责人、阶段和原因。两处取同一版，不另填进度。原有宿主回执单独列出，不与文档数相加。

**输入框上方。** 绑定文档后，从左到右依次是设置齿轮、文档图标、待你裁决、S、进行中、阻塞、完成和节点总数。待你裁决为零时只隐藏该计数，齿轮仍可用。点文档图标，展开批次、完整相对路径、未开始数和文档 T。点路径在 DSH 右侧栏预览原文，点 T 查看所有保位节点和单列的宿主回执。多份文档合计进度。某份过期或不可读时，合计未知，仍可点开其余有效路径。窄屏按组换行。

直接点状态文字看节点：**进行中**（蓝色，斜线后为 T 参考值，未配置时只显示数量）、**阻塞**（橙色）、**完成**（绿色）。阻塞不计入进行中。详情按批次列出标题、负责人、阶段与占位；阻塞原因直接显示，来源和回执按需展开。再点同一状态、点「关闭详情」或在详情内按 Esc 返回。阻塞和完成为零时隐藏；有参考值时保留「进行中 0/参考值」。有来源过期或不可读时进度和 T 显示未知，不用小计或宿主回执代替。

例如：8 个进行中、1 个冻结保位、57 个未开始，常驻行显示「进行中 8/8 · 阻塞 1 · 共 66 个节点」。展开文档可看到「T 9/8 · 含 1 个阻塞保位」。`hold` 本身不新增或释放 T，`lifted` 解除暂停；签收仍在办，进入 `release` 类别（例 `return_verified`）才计入完成。这里的完成是文档状态，不是插件签收或释放宿主位置。

**Composer.** In progress counts active nodes against the T target, excluding blocked nodes. Select a colored count for its nodes, owners and reasons. The document icon reveals the paths, unstarted count and actual T occupancy, including any blocked nodes still holding a place. Select a path for the native right-sidebar preview or T for occupancy details. Press Escape in the details to return. Stale or unavailable sources make progress and T unknown.

**是否告诉 Agent？** 插件设置 → 选择工作区 → 协作与资源 → 向 Agent 上下文注入 T 占位摘要。未配置即关；不能通过全局默认开启。保存后下一次组装上下文生效，不改历史消息、面板、按需查询、S、宿主限制或已有占位。开启时带来源、可得的读取时点与修订，注明非权威、非实时、可能滞后。有映射时不回退到宿主数字；无映射时标明宿主窗口。来源异常或放不下说明时不给出 T 数值。

### 按需查看工具说明

普通会话保留常用动作、关键限制和可校验的参数类型。准备绑定文档、替换策略或清理历史时，先向**原工具**发送 `{"request":{"action":"help"}}`，从返回的 `contract` 查看完整字段、规则和示例。支持 `workflows_record`、`workflows_window`、`workflows_controls`、`workflows_history`；只裁决模式使用 `workflows_decision` 自己的说明。帮助只读，不代替当前数据、修订号或操作授权。

**On-demand reference.** Send `{"request":{"action":"help"}}` to the available tool for its full contract. This returns static instructions, not access to another tool, current records, a revision or permission to act.

### 绑定一次，不复制任务状态

在普通主会话启用协作、窗口、完整记录工具和窗口工具，经授权用 `workflows_window` 提交。先查 `{"action":"mapped"}`，首次 `configuration` 为 0。下例中的每个对象是 `request` 的内容。

```json
{
  "action": "map", "operationId": "bind-b07", "expectedRevision": 0,
  "mapping": {
    "workflowId": "delivery", "batch": "B07", "source": "plans/B07/delivery.md",
    "section": "delivery", "rows": "nodes", "key": ["batch", "node"], "revision": "revision",
    "display": {"title": "title", "stage": "events[].kind", "owner": "events[].owner", "reason": "events[].reason"},
    "occupancy": {
      "idle": ["unassigned"], "acquire": ["claimed"],
      "retain": ["dispatched", "adopted", "received", "transferred", "rejected", "submitted", "integrated", "accepted", "returning"],
      "overlay": ["hold", "lifted", "superseded"], "release": ["return_verified"]
    }
  }
}
```

示例数据片段（仅演示映射，项目的原件与事件校验仍由项目负责）：

````md
## delivery
```yaml
batch: "B07"
revision: 42
nodes: [{"node":"D01","title":"预览","events":[{"kind":"claimed"},{"kind":"dispatched","owner":"Ari"},{"kind":"hold","reason":"待核原件"}]}]
```
````

- 只读经确认的主工作区本地相对路径 `delivery.md`，不跟随软链接、不取远端。自 0.27.1 起，可显式指定 `.agents/worktrees/<工作树名>/…/delivery.md`，例如 `.agents/worktrees/integration/plans/B07/delivery.md`。只允许这个开头的 `.agents`，其余隐藏目录、空段、`.`、`..` 和绝对路径仍不接受。只接受指定二级标题中的单个 YAML/JSON 围栏（文件 ≤1 MiB）；结构键按字面读取。`key` 依次是文档批次字段、行内节点字段；`rows` 是非空数组。也可以把 `display.stage` 指向单个 `phase` 字段，完全使用项目自定值。不给命令、模板、递归或脚本。
- `events[].kind` 显示最后事件；`owner`、标题取最近提供的值，`reason` 取本次原因。`overlay` 只改变显示，不能单独确立占位。已交件、已签收、换人都不放位。插件不解释依赖、证明审批或认证交付。检查器与 lead 以项目最新原文为准。
- 默认本地柄为 `B07/D01`，原位接续可在 `mapping` 加 `"handles":{"D01":"VT03"}`。按实例、工作区、批次和节点隔离，同实例不能重复批次、重复文件或共用一个组和柄。每实例至多 8 个来源、1,024 个节点，每个来源至多 512 行。**映射不授予工具或子级数据访问权，也不隐式创建可派发的已登记柄。** 历史报告保留供查证；绑定期间同柄 `set-task-progress` 被拒绝。
- 维护文档时递增正整数 `revision`。刷新或重新读取生效。丢行、同版异文、文档回退、改根、重复键、未知阶段或不可读时显示待核，不推算空位、不自动释放。新增节点需用当前 `configuration` 更新绑定。`mapped` 返回来源、文档数和分页行；`next` 非空时原样传回，换版重查。`{"action":"unmap","batch":"B07","operationId":"detach-b07","expectedRevision":1}` 只撤展示，不删除原文或释放宿主位置。
- 若项目要求宿主操作，须另有授权且实际柄已登记。例：**仅在最新阶段是 `claimed` 时**，`{"action":"sync","operationId":"claim-d01","expectedRevision":1,"batch":"B07","node":"D01","revision":42}` 申请该柄；与上例 `hold` 不同，后者不能申请。处于 `release` 集合时须带原宿主回执中的 `generation`。核对真实返回及 `workflows_record` 的 `window-ticket`；T 是用户设置的参考值，不是准入上限。文档有八项施工、一项暂停保位时仍显示 `9/8`；降低参考值不会强制释放。符合条件的显式申领不因达到或超过参考值而被拒；未登记、错版或代次不符仍不能办理。没有自动补派、旧位再占或自动释放，`map` 与显示刷新也不会操作宿主。写结果不明时用原请求、原操作号核对，不换号重发。

**English.** In an enabled ordinary owner session, use `workflows_window` → `mapped`, then `map` with the returned configuration revision. Paths may start with `.agents/worktrees/<name>/` under the main workspace. No other hidden directories or symlinks are accepted. Use literal fields or one flat event sequence. The default handle is `batch/node`; `handles` can retain an existing ID. Read-only document views do not grant access, register tasks, change host leases or run project code. `sync` is a separate authorized host operation for a registered handle, with the exact current source revision and (for release) host generation. `unmap` only detaches the display. T is advisory even for explicit claims: usage can exceed the reference, and lowering it never frees a slot. Never interpret a stale source as zero or add host receipts to document counts. In workspace settings opt in to T context hints only where needed; they are off by default and may lag. Check the lead’s latest document and project checks before acting.

## 任务占位与交付节点 / Task occupancy and delivery nodes

使用交付节点计划时，按项目映射登记任务引用。例：同组 `flow` 中的 `B07/D20` 和 `B08/D20` 是两个本地句柄，即使标题相同也分别查。一个节点覆盖两张需求票，仍只占一个 T；登记本身不占位。主责看当前委派，复验看各例外原消费方，入队时的关联不随换手改写。进度标记不代表签收或交还。

For delivery-node plans, register the mapped handle, not a requirement ID. In group `flow`, `B07/D20` and `B08/D20` stay distinct even with identical titles. One node covering two requirements uses one T slot; registration alone uses none. Check the current task owner separately from the original consumer due to recheck each exception. An arrival snapshot does not track later handoffs. A progress mark is not acceptance or release.

L1 只在已有合格请求里提示。短码可直接显示，复杂柄仍用摘要。不要拆显示串或把摘要当作写入键。获权后查 `workflows_responsibility list/get` 或 `workflows_record` 的原始两字段。

L1 uses existing eligible requests only. Compact pairs can appear directly; opaque handles retain a digest. Never parse the label or write the digest. Read both fields from the authorized responsibility or record view.

<a id="session-delivery"></a>
## 普通主会话：收件箱与交付跟踪

**当前收件箱**：核对工作区、已保存配置及来源。保存后动态生效，无需重启。选「查看主会话」可就地看所选会话的新件投递方式，包括撤权等未接管原因；选择只是查看，不会改变授权。未选时只看工作区。若其他页面改过设置，点工作区旁的「重读」核对最新配置。

**只想让某个工作区先收短通知？** 在 Web 插件设置中打开「收件与回流」→「收件箱」→「由 Workflows 接管收件箱」。无需先建或选择主会话，也不必切换 Skill 加载器。

1. 核对工作区。**全局默认**初始为「关」。只给甲开启时，把甲的「工作区设置」选为「开」，点「保存工作区设置」。乙选「继承全局」会跟随后续全局变更；要让乙始终走原生，显式选「关」。恢复继承只移除该工作区覆盖。改全局要另点「保存全局默认」。
2. 看保存后的**配置、来源和投递说明**。全局与工作区分开保存，但共用收件箱修订。断线、只读、设置不可用或保存未确认时，核对连接、工作区和插件版本，点「重读」再决定是否重改。模型不能通过 `workflows_controls` 设置收件箱或会话授权。
3. **已保存不等于已接管。** 需要普通模式、完整协作、「协作记录」允许完整记录，以及本步实际可用的 `workflows_record` 和 `workflows_inbox`。Team、仅待你裁决、协作关闭、归属不明或不满足权限条件时保留原生投递。看具体主会话可进入「责任与交付 → 会话授权」，核对「本会话新件」；最终以投递时的核权和原件记录为准。

未配置交付策略或会话例外时，开启接管只默认授予合格主会话的协调者读取和处置**本会话直属回件**的权限。以接收主会话核实的控制工作区为准，不随浏览器页签或工作树切换。新主会话沿用设置，已有主会话从下一安全边界起切换新件；已在途的消息不改道，旧信不重投。同区主会话不共享信箱。已有明确会话授权优先，拒绝或撤权不会被开关覆盖。

### 收到通知后怎么查

- **关时走原生。** 开启后，只有能核实来源、持久取回原件且本步可查的直属消息和宿主结算，才以短通知代替模型首次收到的全文。发信、回执、唤醒、取消、退回和结算仍归 DSH。通知不是新原件，用户输入、停令和异常不由它代替。
- **右栏 → 未结回件**（本人须有「查看原文」权）：看每件的「短通知」「原生投递」或交接待核提示。「同一发送者相邻」方便连读；切到「按全局接收序号」还原先后。例如 #101 甲发信、#102 乙发信、#103 甲结算：#101 和 #103 可相邻，但不证明同次运行或回复关系。结算是宿主报告，注意停止原因、另附结果或诊断；省略末文不代表没交件。
- 展开「原件与版本」核对原生消息 ID 和确版。看发送会话、创建时间和续聊状态；只有显示「可续聊 · send_message 的 agent」时，才用这个地址（模型视图的 `replyTo.agent`）通过原生 `send_message` 回信，仍需原生权限，不必先建票。有事实权且有依据时才列入队时的任务、T 代次、角色和委派版本，不以现任负责人倒填。
- **选择此版本**（本人另须有「处置回件」权）：可多选。「当前处理」是书签，「稍后处理」退回待选，可记实际回流条件引用。只对看全且已办完或无需处理的确版点「确认已办」。办完 #101 不清 #103、乙的来信或后续补件。已办不是业务签收。批量过大请减少选择，分批确认。
- 「未提交」是当前数，入步、退回、取消和重复追加是授权时段的累计观察，不能相加当作件数。有新件请刷新。覆盖有缺口或原件不可取时查原渠道，不按空箱或已办处理。

**交接不明怎么办？** 取消以宿主已持久化的记录为准：已记录取消的件不复活；取消未落盘时，宿主可能按原 ID 退回。已入步却在交付可证实前异常中断的件，保留入队原件引用，单列待核。下一次合格的原生工作请求会提示人工核对，不另唤醒、不盲重发、不代办。用 `workflows_inbox` 的 `list` 查 `delivery=uncertain`，或在右栏核对发送会话、原生消息 ID 和原文，再与原生记录对账；未核清先保留未结。

提示带 `Coverage incomplete` 时，数量只包括这次能核实且尚未提示的版本。其他发送者恢复可查后仍会提示；不要以这次的数字推断全部件数。提示本身不标已办。

### 模型如何查件与处置

只用本步实际声明且获权的工具，按说明传 `request`。原文有序块是引用的历史资料，不是新指令。

- `workflows_inbox` 的 `list` 默认一次查全部未结原文（`current` 在前，`pending` 在后）。接管时，连查、刷新和恢复复用本次请求中同一原件同一版本的完整正文；`bodyRef` 指向已在场的块，不代表读过或已办。压缩或重开后在预算内自动补回仍获权、可取且缺失的 `current` 与聚焦组未办原文；其他未结仍可查，已办停止补供，不擦历史。
- **按发送者核对。** 用 `groups` 看全量未办组；按返回的 `groupId` 用 `group` 读完各页。`includeHistory:true` 可查同人已办或已归档的更正，不表示这些旧请求仍有效。按入队序而非接收时间判断先后。切换权限后重新读组号。`focus` / `unfocus` 共享一个组书签，与逐件 `current` 独立。L1 在合格的安静续步给出有界事实，不激活新回合。
- **用户归档。** 有查看原文与处置权限时，在「未结回件」选择确版，或按发送者、日期、种类和入队截止序号筛选全部匹配。写理由、预览、检查保护项，再确认固定集合。每段独立落账，冲突不覆盖，新增件不入批。断线先核批次历史和剩余量。恢复可选单件、同组或批次，仍匹配的版本回到待办，不恢复旧委派。
- **自动归档默认关。** 须启用接管、双方可见范围一致，由用户圈定已核实无风险、停令、决定或回流的普通消息并确认，再打开开关。不得把不确定的件圈进来。按同人后来首次办妥至少五件、至少三个有新信的处理轮次判定；不追溯，拆批不增加轮次。聚焦或有当前件的组、恢复件和异常件不自动归档。关闭不撤销已归档项。归档不删原文、不算已办或签收。
- 缺件可用 `versions` 指定 `itemId` 和 `version` 重取。读包上限 64 KiB；用 `next` 作为同一查询的 `cursor`。单件分片按同一版本、摘要和 UTF-8 字节偏移拼齐 `chunk.text`，核总字节和 SHA-256 后再解析。有 `metadataDigest` 时按同一查询继续读取 `metadataChunk.text`，用独立偏移和摘要拼齐另附的结算摘要或多项责任。按 `arrivalSeq`（缺省取 `seq`）及同批 `arrivalIndex` 还原全局顺序，不能用展示位置代替版本。超过容量、宿主剪枝或 PTC 只展示节选都不能算看全。
- `update` 用独立 `operationId`，每件一次，传 `itemId`、`version`、以 `stateRevision` 为值的 `expectedStateRevision` 和目标 `to`（`current`、`pending` 或 `done`）。逐件看已保存、未变化或冲突；截面或版本过期先重读。小回执上限 8 KiB。`refresh:true` 若只刷新失败就重读，不重做。写入结局未知时经授权重开，用本人原号原参数核对；同号只重放，不得换参。

<a id="reuse"></a>
### 长会话怎样少读、不漏件（0.20.0）

[Skill 回收设置](docs/workflow-guide.md#recovery)不改变确版回件处置。普通查询复用可证完整副本；显式指定 `versions` 可以重新展示全文，不为此抹掉已经发送的旧原件。稳定仪表说明确实在场才可省略，新事实仍须交付。

大批索引会按积压、可用并行度、CPU 和内存余量自动扩缩，空闲退出。池仅接收事件分类和数字范围；读取、权限复核、回信和处置仍由原路径负责。小批量、资源不足或工作线程不可用时不依赖池完成。

例如，已经完整核过甲的原件，乙刚有回件。把甲的 `itemId` 和 `version` 原样作为一对传入，排除这份原件；甲的其他版本、结算和乙的回件仍会出现。下例只展示查询形式，变量来自上次完整读取，不要把未读完的分片当作已知。

```ts
const known = [{ itemId: checked.itemId, version: checked.version }]
const page = await tools.workflows_inbox({request: {action: "list", excludeVersions: known}})
inspect(page)
```

- `excludeVersions` 只排除指定版本的**原件**，不是状态变更订阅。筛选后的 `total` 为 0 不代表没有未结件；需要最新书签和状态时去掉过滤。`versions` 只取指定确版。两者互斥；使用时数组非空，同一 `itemId` 一次，续页保留原数组及顺序。游标失效则从新查询重开，不能跨截面拼块。
- PTC 可原样 `inspect(page)`，也可 `inspect(item.seq, item.sender, item.blocks)` 查看未分片正文；后者不含处置所需的全部元数据。只有原始派发与完整输出能对应时才合并；`bodyRef` 不是独立原件。看不到完整正文就重取，不能把折叠提示当成读过。
- 空步仍核权限、路由和中断；关闭接管不删除旧件。遇到新申领、交接存疑、目录或版本不明时仍会核查完整来源。选中件恢复不连带加载责任历史；授权下显式查询仍可核对。`done` 退出自动恢复，不抹掉聊天或原始日志。
- 不需要定期重启或清空收件箱。分清工作区设置、插件包是否启用、下次启动的 Skill 加载器三件事。整包是否需重启以 DSH 管理器的应用回执为准。

### 会话授权、责任与提醒

**给项目设置一次。** 进入「责任与交付 → 交付策略」，核对顶部范围。只给甲项目使用时选甲工作区，不改全局。检查启用状态、提醒级别和本人（操作员）、协调者、成员三栏权限，特别是读原文和处置，再点「确认并保存策略」。全局默认影响所有继承它的工作区；工作区覆盖影响区内所有继承它的主会话。以整组为单位覆盖，不会从上级补齐未勾选的权利。工作区或会话当前继承的值已经符合要求，但不希望以后跟随上级（例如保持关闭）时，勾选「即使值相同，也单独保存整组，不跟随上级」再确认保存。工作区选「恢复继承」或全局选「清除全局默认」后仍要确认保存，再查实际值和来源。

**给一个主会话例外。** 在「责任与交付」顶栏选「会话授权」，选择主会话，核实实际受托的协调者，逐项确认后点「确认并保存本会话授权」。例如甲已开启，但某次只想走原生，就给该会话明确关闭；改变甲的策略不会覆盖这项拒绝。要重新跟随，选择「恢复继承」并保存，而不是照抄上级值。**实际交付授权关闭，或协调者缺少读原文、处置中的任一项，都阻止接管。** 清除默认不等于拒绝；未配置时另核收件箱开关。

「责任与交付 → 交付监督」也单独保存。切换范围会保留监督草稿，保存时会一并提交列出的所有范围，包括模型路由与启用状态；先核对范围再提交。

交付策略和会话例外各自保存，不在普通策略草稿中。切换目标、断线或退出会丢弃未保存的独立授权草稿。离开前先确认回执；断线、修订冲突或结果不明时重读当前范围，核实来源后再编辑，不重放旧草稿。工具、预设和模型都不能替用户确认授权。只继承策略，不按名字继承身份；实际委派、责任槽、票位、例外、收件和提醒进度仍属于原主会话。

- 收件箱接管开关本身不授予本人（操作员）或成员权限，也不授予协调者查看事实、关联／换手／结束或报告例外的权限。以上须另授。关联和报告须先允许查看事实，处置须先允许查看原文。成员仅能在当前直属、实际受派且关联自己的范围内查看或报告，不读协调者收件。
- **会话交付跟踪**以各主会话在合格边界核实的日志位置为起点。新建、保存后刷新或后续工作步核权；继承变化不补授过去无权读取的原文。工作区接管另按入队时的切换边界判定，不按发信时间或后来的提交时间改道。要接回旧件，先保存启用及本人原文权限，再填同接收会话确实未办的原生 `messageId`（每行一项），保存。不要填会话 ID、序号或猜测的定位。未核历史仍去原渠道查；关闭这项授权会截断本段，重开从新起点开始，原已覆盖段和处置记录保留。
- **右栏 → 在办与例外**：持位 T、实时运行 S、正在运行的已关联整票人、未关联和缺回流是不同口径，可重叠。部分覆盖下无运行证据不是零。先查当前任务引用、真实委派版本和直属候选，再关联；只在确实换手时替换。没有票位用 `generation:null`，曾持位已释放还要按读回值传 `lastGeneration`。角色、例外和报告不发信、不授予执行权、不改票、不释放 T。看到供方结束或交件仍须按原断言复验。
- `workflows_responsibility` 的 `list/get` 查责任与例外，`link/supersede/end/report` 记录确版事实。重复事实未改变记录时显示「未变化」及实际修订。
- **责任提醒与收件独立。** L0 仅观察，仍能收接管短通知。L1 需要协调者事实权，只随已有合格工作请求附一条简讯，最多四项，优先变化并为漏显同级事项补位。用户输入优先；同一回合不重复，未装下不算展示。不主动续轮。`eventReminders` 另设。

**切回原生**：把目标工作区设「关」并保存。新件按切换边界回到原生；原有会话跟踪权限不因此取消，已接管未结件在原权限下仍可找回。要撤回读权请另改生效的交付策略，并检查下级覆盖和会话例外；撤权后不能用旧游标或自动补供继续取文。单宿主写，交付域不另存来信正文，关闭不抹去原生日志、既有工具结果或已准入请求。见[迁移与回退](MIGRATION.md)。

### 申请、答复与回流

**已办信件不等于办完任务。** 先查右栏「在办与例外」或 `workflows_responsibility`。用 `list` 找本人有权的条目，`get` 按任务取含历史的完整截面。整票 owner、当前下一人、审批者与供方可以不同。负责人取当前同代、本人可见的整票关联；待收或待验人是另一消费方时，显示「消费方」，不把他改称整票负责人。单票详情不缩小覆盖核查范围。没有当前关联就先核实际委派；关联不等于授予权限。成员不收协调者提醒，按本人范围主动查，再走原渠道联系协调者。

`capabilities` 返回本人授权、关联、覆盖和条件提醒级别；授权不保证具体动作一定可用。没有工具时查会话设置，不能用收件、旧游标或历史回执绕过。以下四项各需查看事实且默认关闭，不能由报告权限替代：

| 权限 | 可授对象 | 作用 |
|---|---|---|
| `inquire` | 协调者、成员、操作员 | 按 `handle` 或 `scopeRef` 二选一，可另指定 `slot`。只返回本人范围内唯一当前关联的角色、范围、修订和联系方式状态；`directory` 只证目录可见，`unknown` 不代表无人。 |
| `propose` | 协调者或成员中的关联 owner | 对本人待核例外提交或修订方案，引用所需角色、范围、依据、回流条件和复验点。新方案不继承批准。 |
| `decide` | 协调者 | 对准确版本批准、说明退回条件或转呈；不能自批、代答维护者问题、派工或改权限。 |
| `delivery` | 协调者、成员 | 发方申报已发或不明，收方申报收到，区分申请和答复。不是发信动作或自动送达证明。 |

1. 先按任务、代次、槽和委派核对 `report` 的例外。新报的 `consumerRef` 必须是当前槽的 `memberRef`。同一缺口有多个消费方，按各自有效委派分槽申报，每人只复验自己的记录。只填脱敏引用。供方在跑并不等于在做此事；只有协调者申报的启动依据与该项供方关联、实测在途和回流条件匹配时才显示已核等待。原人以新证据报告 `rechecked`；失败、单纯收件、批准或归档都不是通过。
   - 旧件按 `get` 返回的代次（含无 T 的 `lastGeneration`）、槽、委派修订和 `exceptionId` 找到原断言 `assertionRef` 与证据 `evidenceRef`。`recheckRoute:lead` 仅允许有权协调者本人在仍有效的原槽复验。`legacy-review` / `manual` 表示旧件待人工核对，不是失接或已结；通过有权渠道在原票记录本人核对结果和正式处置依据。如仍需处理，在消费方本人的有效槽另报，沿用原断言、以证据引用原票处置，再由本人复验。另槽通过不会核销旧件。
2. 三项新写沿用原写入参数，另传 `exceptionId`、`expectedExceptionRevision`、`expectedProposalRevision`（尚无申请为 0）。每次实际申请、答复或传递记录都改变申请修订。批准后仍须实际送回并核实收到；不明时人工确认。界面只查看这些记录，不代写。
3. 按同一查询用 `cursor: next` 续页直到 `next` 为空；按票柄、代次、槽、委派修订及例外号拼齐 `partialRow`、`partialLink` 和 `partialException` 历史。视图过期从头读。写入结果不明时只用原操作号原参数核对，不换号重复做。独审和归因资料按比较与轴追溯，不按报告条数计算轮次。
4. L1 一次显示四项后还有遗漏时，即使事实未变也在下一合格直属事件请求补位；频繁变化的其他项不能挤掉最早遗漏。同一回合重试不消费第二次。没有合格请求就按需查。`check-next` 只提醒人工核后续动作与作业，不自动续跑或判定失职。

## 先选工作区，再决定要启用什么

0.16.0 的「Skill 加载器」按 Web 配置档单独保存，重启后核对当前实现；「Skill 加载 → 允许持久化加载」按全局或工作区保存，缺省允许，不要求开启协作。只关闭持久化使受影响用途失效，不清个人提醒。原生与接管模式都应对 `skill` 和 `workflows_skill_use` 同时配置权限。见[加载器与退出](docs/workflow-guide.md#temporary-uses)。

`workflows_controls` 修改策略须先取同一修订的完整意图，在 `intent` 内传 `policyVersion:2`、`extensionEnabled`、`defaults`、`workspaceOverrides`。`skills.persistentUse` 可省略以继承，不能以 `null` 代替；保存是完整替换，不是局部补丁。已有或新增这一叶时拒绝无版本旧写入。遇 `revision-conflict` 重读并重建草稿；`unknown-workspace` 先核实目标；`access-denied` 不自授权。策略允许不代表本步已授权。

在顶部选择配置编辑范围，到「概览」核对总闸和工作区协作开关。「本工作区插件总开关」同时控制本插件的 Skills 分发和协作。保持总开关开启时，两者可独立使用：

- **只用协作**：在「工作流管理」的「工作区绑定」中自定义并关闭工作流，保存工作流设置。关闭会同时移除附加包，不关闭协作。再打开「协作管理总闸（全局）」和「本工作区协作管理」。
- **只用 Skills**：保留工作流绑定，关闭「本工作区协作管理」。无需关闭影响所有工作区的全局协作总闸。

工作流绑定与协作策略分别保存。新会话使用新绑定；默认工作流提供 Matt Pocock 的 Skills。协作记录中的 `workflowId` 是任务分组，不是 Skills 来源。当前模型工具使用 `workflows_*` 前缀。历史说明中未标注产品名的 0.4.5 至 0.24.0-alpha 系列版本号记录前身插件的演进，不是当前 DSH Workflows 的版本或安装证明。

## 阅读和答复「待你裁决」

点输入框上方的「展开 Workflows 摘要」或展开时首行右侧的 ▴「收起 Workflows 摘要」切换整个区域。首次窄屏收起、宽屏展开；浏览器分开记住两种宽度的选择，存储不可用时仍可切换。收起后仍可看有权查看的待裁决提示；不关闭显示开关、通知或订阅，不改变计数、权限或已读状态。以下输入区操作先展开摘要。

输入区取得有效的裁决计数后，即使工作流或 T/S 进度仍在加载，也会显示「待你裁决 N」。这时可点「查看完整协作摘要」重新核权并读取详情；正常状态仍点「待你裁决 N」展开。授权过期、切换会话或当前角色不可见时，不沿用上次的裁决数。

在输入区、右栏或设置页所选会话中展开一项，先读**完整问题和全文背景**，再看选项、建议、影响与代价。长背景无需再次展开。推荐能唯一对应选项时才置首标记；没有记录的内容不会靠聊天推断。提问时把要决定什么、必要事实与约束、可行选项、推荐理由及影响写在同一事项里，让未读过会话的人也能判断。只阅读不算答复。

- **在聊天中答复**：输入区点选项或「我有自己的看法……」只插入文字，未发送、未登记。核对草稿并亲自发送，再由模型按实际答复更新原事项。
- **直接登记**：右栏点「阅读 / 编辑」（仅裁决模式为「答复此项」）。点选项只填入答复框；核对答复、状态和是否仍待裁决，再点「按明确选择记录裁决」。

## 完整协作：只给模型需要的工具

打开插件设置 →「协作与资源」，先选「配置编辑范围」。全局协作总闸影响所有工作区；插件总开关、工作区协作、模式和下列选项可以逐项继承全局默认。旧配置没有工具偏好时保留原来的工具集。

| 分类与页内入口 | 决定什么 |
| --- | --- |
| 协作与资源 → 模型工具 | 模型可以调用的工具。按记录与查阅、任务与委派、工作区与监督分成三组，共十项。 |
| 协作与资源 → 功能与上限 | 是否允许新增任务或裁决、窗口参考值等。选择工具并不授予额外权限。 |
| 界面与通知 → 界面显示 | 会话标题栏、输入区摘要、右侧面板、列表提醒和工具记录标注。 |

**示例：只给模型裁决和工作树登记。** 在「概览」开启「本工作区协作管理」，到「协作与资源」选择「完整协作」模式。在「模型工具」里点「全部清空」，把「协作记录」改为「裁决专用」，再启用「工作树登记」。在「功能与上限」里开启「待裁决事项」以允许新问题；需要时到「裁决与授权 → 交互偏好」选择异步裁决优先。检查保存前预览并保存。

「协作记录」选完整记录时，模型获得完整记录工具与协作摘要；选裁决专用时，只有主会话获得裁决工具与裁决摘要；禁用时不提供记录工具或自动记录摘要。其他工具均可独立选择。托管委派与监督记录还要求相应服务已启用，Team 工具须匹配原生角色。禁用工具不等于关闭后台观测、隐藏界面或隔离数据：完整记录和历史等入口仍可按权限读取关联信息。如要连同其他协作管理一并暂停，请使用下方「仅待你裁决」。

普通策略切换分类或范围仍保留草稿。「概览」可按预设预览差异，确认加入草稿后再统一保存或放弃。一次保存提交所有范围的普通策略改动；恢复整个工作区的继承会移除该区全部普通策略覆盖，并非只清工具，不删除记录。工作流绑定、加载器、收件接管、交付授权、限期推荐支持和个人提醒不随这次保存提交。

## 只需要「待你裁决」？

在插件设置中选择本工作区，在「概览」保持「本工作区插件总开关」开启，打开全局协作总闸和「本工作区协作管理」，再到「协作与资源」将「协作管理模式」设为「仅待你裁决」并保存。全局总闸已开时，只需要更改该工作区。原有配置未选择此模式的，仍按「完整协作」运行。

- 有待答问题时，在输入框上方点「待你裁决 N」展开，在右栏点「答复此项」保存。默认移出待决列表；如果只是部分答复，可勾选「保存后仍待你裁决」。没有问题时，点输入区的齿轮打开「裁决设置」。也可以直接在会话中回复，由模型登记。
- 此模式自动启用裁决，未指定偏好时默认异步裁决、显示输入区摘要。若之前明确关闭了摘要或右栏，请在「界面与通知」开启。原生提问优先、浏览器提醒与推荐支持仍按各自设置生效。
- 协作工具中主会话只获得 `workflows_decision` 和裁决提示。子代理不获得本插件的协作工具或摘要。票、任务引用、T/S、子代理管理、工作树观察和监督暂停；不影响 DSH 原生能力，也不删除旧数据或释放已有占位。切回「完整协作」恢复原配置。

以下有关任务、窗口、工作树和监督的说明仅适用于完整协作。

<a id="team-project-rules"></a>

## 普通与 Team：状态不是派单（DSH Workflows 0.13.0）

此约定取代旧版要求普通主会话当轮派片或接手、Team 统一派整票和派助手的模板。项目原有指令不会被插件修改。**实际工作、分工、何时暂停、交回和验收由委托与工作流约定。** 持位、运行、收到消息和业务结果是不同事实。

- 普通模式中，T 是显式持有的任务句柄，S 是有证据的正在运行的下级数。`runningCoverage` 区分正在运行、未见运行和覆盖未知；`pendingDispatches` 只覆盖可核的托管派发，不证明原生收件箱为空。
- 原生 Team 模式下，M 是进行中共享任务的非 Lead 持有人去重数；运行诊断另列，清单不全时不能按零处理。原生改派权属于 Lead，改板不会发信或唤醒成员。程序收件不证明已执行。直属关系不代表承担整票，也不授予全局工具。
- `workflows_team link` 关联持有中的 T 代次和当前原生任务 ID、修订；`unlink` 只解除指定关联。本人是当前直属持有人时，可对已关联任务用 `status` 核对关联 ID、代次、任务修订、`modeToken` 和 `reportRevision`，用该修订作为 `expectedReportRevision` 提交 `report`（进展、等待或候选）。模式或归属变化后，旧报告不是当前事实。候选报告不意味着待集成、验收或释放。
- 任务引用的 `set-task-progress` 标记是作者陈述。`blocked` 和 `delivered` 分别表示所引用任务整体受阻或已验收，并非局部停点或程序实证。终态标记不自动释放 T；`release` 和 `reacquire` 都须指定精确代次。

[本人工作方法提醒](docs/workflow-guide.md#personal-role) 用 `workflows_role`，不在协作工具组内。只用 Skills、仅待你裁决、完整协作中均按本会话 Skills 权限生效。不会为此建立任务、通知上级、改变 Team 或恢复停办的工作。

> **模型工具输出（0.10.0 起）：** [插件模型工具输出减负](<docs/BOUNDED_TOOL_OUTPUTS.md>) 已实施：默认 schema-2 有界当前视图/小回执、按授权版本分段取正文，覆盖插件各工具的同类大返回。它不要求 DSH 补丁、改宿主配置或清理旧 spill；历史 snapshot 返回不作为当前调用格式。

## 0.24.0-alpha.11：工具调用排错与续读

PTC 模式请在 `run_code` 里调用 `tools.workflows_record({request:{action:"read"}})`。窗口汇总在返回的 `windows`，`window-ticket`／`window-execution` 是合法明细查询。`policy.detail` 是该概览的响应字段，不是查询类别；只传同一调用者收到的 `policy.detail.locator`，用 `tools.workflows_record({request:{action:"detail",locator}})` 续读。分页 `revisions` 若所需领域为 `null`，先读概览或该领域，不用其他水位替代；外层超时取消写入后先核实当前状态，不盲目重试。见[工具诊断契约](<docs/MODEL_TOOL_DIAGNOSTICS.md>)。

## 0.24.0-alpha.8：模型摘要何时刷新

合格的模型步骤重新核权；健康且相关来源版本不变时复用事实，相关持久提交及原生状态变化在下一准入可见，不主动唤醒模型。需要核验的无版本来源（如保留资源的 Git 物理状态）仍按有界期限观察。自动读超时只记诊断，不向模型打断式追加；相同语义的恢复、运输 ACK 和无关修订也不补发。需要当前授权事实时仍可显式读取，旧快照不是当前容量、完成或释放证明。日志独立计读取、构造、超时、候选和实际原生追加；不计旧历史重放，不记录正文。见[当前投递与失败合同](<docs/CONSUMPTION.md#actionable-model-delivery>)。

## 协作快照按步骤和任务范围投递（本批实施契约）

[本批契约](<docs/CONSUMPTION.md#snapshot-delivery>)把自动快照收口到模型步骤准入，不再由每个工具结果或 PTC 内层转发追加。每个实际代理会话每步最多新增一份；有效上下文里已有等价状态时不重发。主代理仍收全局 T/S、结局、待处置义务与裁决摘要；子代理只在任务显式关联时收与该任务直接相关且已授权的短摘要，未关联不推送。工具仍可按现有权限主动查询，原生消息、观察记录和历史都保留。超时时只给短诊断，不附旧正文；恢复后再给当前状态。本批通过门禁后发布并安装同一制品；磁盘安装不等于当前会话已生效，不自动重启。

## 0.24.0-alpha.1：适配 DSH 0.2.3-alpha.2

原生 `enter_worktree`（工具可用时）新建成功才产生观测；重用与 `exit_worktree` 不产生创建记录；历史 `create_worktree` 仍可回放。普通派发使用继承当前有效目录的原生 `subagent` / `subagent_fork`，再以 `workflows_assign` 授受权仪器范围。宿主 header 仅保存原项目，故显式 `workflows_delegate.worktree` 拒绝新请求，不写创建意图或派发，不推翻已有回执。见[兼容性核对](<docs/HOST_COMPATIBILITY.md>)。

## 0.23.0：工具调用契约与当前行动摘要分层

[精简契约](<docs/CONTEXT_COMPACTION_CONTRACT.md>)固定第一、第二批：工具说明按能力保留必要字段／效果，自动注入压缩重复叙述、已知空类别与普通结束明细，诊断材料经现有受权读取恢复。保留旧义务、结果适用／排除条件、T/S真实覆盖、unknown与当前事实完整变化检测；OFF不命令新增管理操作，也不清旧账。工具envelope仍schemaVersion2／representationVersion2，next／cursor／locator、64KiB读／8KiB回执错误与V5回滚边界不变。不delta-only、不永久一次注入，compaction／撤权／stale恢复与durability frontier保持。**本批不为现有本机DSH安装或激活、不改Profile或重启服务**；交付实测另见[验证摘要](<docs/VERIFICATION.md>)。

## 0.22.0：结构化结果、准确契约与可执行续读

完整类型和验收依据见[本批模型接口契约](<docs/MODEL_INTERFACE_CONTRACT.md>)。旧文本答复保持；能力`structuredDecisionResults:true`才可写`result:{answer,selectedOptionKey?,source?,included?,excluded?}`。source是作者引用而非真人认证，适用／排除条件保存在result内部；不新增顶层included/excluded，也不凭选项key自动采用／清await。首次结构结果原子升级V5，写后旧版回退需兼容数据，详见[迁移边界](<MIGRATION.md>)。

模型schemaVersion2另标representationVersion2；短文本和小对象保持精确类型，超长字段从原位置省略并列入previews。预览不是可覆盖原记录的完整输入；按locator取正文，UTF-8 JSON片段全部拼齐后再parse。分页与正文提供next:{tool,request}；record当前query可用target对象免手写组合键。assigned当前续读不会导向无权history，audit来源unknown／not-recorded与真实0分开，持久episodes不冒充memory-only。

各工具按action说明类型和省略／null／清除；controls仍完整intent替换、同修订重建完整策略后保存，window代次、资源只读、父链权限、history协调者限制及delegate默认关闭不变。当前公开SDK虽支持嵌套object/array/oneOf schema，本轮保留既有request:json+集中描述和严格parser，避免复制两套不一致校验；不声称generic json已强制嵌套类型。**本批不安装现有本机Profile、不激活或重启DSH**；交付状态另记[验证摘要](<docs/VERIFICATION.md>)。

## 0.21.1：推荐采纳与待决上下文恢复

在现有1850字符裁决注入预算内，优先展示当前pending-user候选、其他pending-user、其余pending，再保留旧awaiting兼容核对。精简行携带精确推荐支持；过长字段只给状态与受权当前读取入口，不截断key/身份制造可执行凭证。未展示事项仍有真实总数/更多/完整集合签名及查询；不自动清旧账。

合法candidate应在同一decisionId显式adopt，不重复请求已由当前预授权覆盖的同一次路径选择。采用前取得当前businessRevision，不能拿decisionRevision/sourceRevision当CAS；关闭/到期/撤权/人工先答后重新读取，不盲目重试。选择“由维护方提供只读runtime”不授权本会话下载、安装或修改SDK，实际输入未到仍需等待；选择、权限和落实分别成立。无有效候选或更高优先级要求本人确认时继续原流程。

保持仅新项资格、后端重验与真实agent来源、原答复/await/任务约束、OFF/未知/历史围栏，不新增开关、自动采用器或业务迁移。发布、安装、Host与浏览器实际加载状态见[验证摘要](<docs/VERIFICATION.md>)，不以版本号代替证明。完整修复契约见[推荐采纳与恢复](<docs/RECOMMENDATION_ADOPTION_RECOVERY.md>)。

S列表名称同时更正为与DSH原生子代理tab相同的 `projectionValues.subagent.label`，缺失时显示短ID。会话title/displayTitle可能来自首条prompt摘要，不再用它们顶替原生子代理名；技术详情保留来源核对。本插件不要求Root额外填写标题，原生subagent.description本来就会生成显示label，不改该工具契约。

## 0.21.0：活跃读取性能

仅优化插件只读路径：完整投影按可证明的 owner 相关 live 事实失效；同一可信 RC1 Session 首个已验证 descriptor 正事实跨普通追加复用；取消沿已开始的读取链传递，不再启动后续源工作。缺少依据仍保守回退；权限、未知状态、FIFO、物理观察与已接受写入的持久化义务不放宽。

仍要求 DSH >=0.2.2-rc.1、Node >=24.9.0，仅 RC1 验收。不加新开关或业务 schema，不默认开启管理、不改共享 SDK、不自动重启。磁盘安装不是宿主/浏览器激活证明；既往 CPU 根因和生产降幅未证实。见[契约](<docs/PERFORMANCE_ACTIVE_READS.md>)及[验证摘要](<docs/VERIFICATION.md>)。

## 0.20.0：更多期限、持续生效与标题层次

本批仍要求 **DSH >=0.2.2-rc.1、Node >=24.9.0**，仅在 **DSH 0.2.2-rc.1** 验收；0.19.0 的安装/激活/摘要规则继续有效。

### 推荐支持期限

1. 在输入区裁决详情或设置页选择会话后，限时可选 **1/2/4/8/12/24 小时**，表单默认 **12 小时**（默认不代表已开启）。也可以选择 **持续生效**：没有自动到期，只有你再次关闭才失效。
2. 两种模式都必须显式确认。限时到期后须重新开启；持续模式不自动续期、不因刷新/切页/重启改变。关闭都会使尚未采用的候选失效，但保留已采用历史与已发生的外部副作用。
3. 预授权生效时，裁决/T/S 状态行只显示短标记 **“推荐支持 启用”**；悬停/可访问名称仅补充启用说明（持续模式注明“持续生效”，限时的精确到期时间以预授权面板为准）。非生效不显示，未知不画成关闭。

### 子代理标题

可导航的子代理标题使用与 S 相同的紫色，保留粗体和下划线；父链未知或不可导航的标题仍为灰色。颜色只表示“真实、可导航的 S 子代理”，不扩大会话权限、地址或计数。

持续策略写入后，旧 0.19.0 会把空到期判为 `invalid-state`，回滚不是仅换包；见[迁移边界](<MIGRATION.md>)。本批没有新增 V5、自动迁移或默认开启。

## 0.19.0：限时推荐支持与零值摘要

本批要求 **DSH >=0.2.2-rc.1、Node >=24.9.0**，仅在 **DSH 0.2.2-rc.1** 验收。历史 alpha.4／双宿主门禁不再适用；下限允许更高版本不表示已对其测试。版本号拒绝由当前宿主真实兼容接口核验，不能把包落盘、可启用、Host 激活或浏览器加载混为一谈。

> 本节描述本批控制约定；版本号不证明已发布、已安装或当前页面已加载。最终源码、精确制品及安装/激活事实分别见[验证摘要](<docs/VERIFICATION.md>)；完整字段和权限边界见[本批契约](<docs/COLLABORATION_RECOMMENDATION_SUPPORT.md>)。下方各历史版本的交付范围不取代本批最新授权。

### 用户怎样开启

1. 在输入区裁决详情内使用“按推荐继续（限时预授权）”，或进入设置页的独立会话预授权区。待答数为 0 仍有配置入口；设置页必须明确选择会话，默认不替你选第一个会话/工作区，也不从 cwd 猜所属主会话。
2. 先核对服务器解析出的主会话、仪器实例与受权后代范围。仅当前任务组生效，独立会话/fork 不继承。管理/工作区/裁决功能实际关闭时不能新开；已有策略仍可显式关闭，不必先打开管理。
3. 选择 1、4 或 8 小时（表单默认 8 小时，不代表已经开启），明确确认后才保存。到期时刻以服务器回执为准；刷新、切页、重挂载和重启不续期，过期后须重新明确开启。
4. 关闭会使尚未采用的候选失效，但保留此前真实采用的历史；不会回滚已发生的外部副作用。保存中、冲突、来源/传输未知会明确显示；未知不是关闭，也不是授权成功。冲突先重新读取；结果不明时保留原操作 ID/载荷核对，不另发一份猜测重试。

默认关闭，不因安装启用管理或预授权；此策略也不扩大文件、费用、外发、发布、宿主/沙箱权限，不保证离线 root 自动唤醒或无限运行。

### 代理怎样采用

- 先读取真实 capability 与当前受权事实。新支持使用独立可选 Remote，旧端缺能力仅显示不支持，不破坏普通阅读，也不回退为全局策略写入。代理没有开启/续期本策略的模型工具入口，即使有旧的 policy-write grant 也不能自开。
- 首次登记真实新用户问题时，recommendation 必须严格等于 options 中唯一选项 key；理由可放背景。自由文字或 label 仍可阅读，但不猜成许可。首次未获绑定的旧项、普通编辑或 reopen 不能补授资格，不扫描旧 backlog。
- put-decision 成功返回 candidate 仍是未决问题。代理依据该支持，再用现有 workflows_record/apply 在 **同一 decisionId** 提交 adopt-decision-recommendation；value 为 optionKey、decisionRevision、policyEpochId、policyRevision，expectedRevision 仍使用当前业务修订。后端再次核验实际权限/assignment、源修订、策略/到期和精确选项，持久提交后才是 adopted，无须用户逐项再点一次。
- 采用显示为“按预授权策略选择”，作者仍是实际 agent，不冒充用户刚刚亲答；保留选项、源修订和原授权来源。原 result、awaiting、引用、约束与任务承诺不自动清除，采用不代表任务落实或业务完成。真正人工答复继续原受认证路径，旧采用不得覆盖先提交的人工修正。
- 失效/不可用/不合格不是批准，按原任务权限和交互模式处理；合法 candidate 应先显式采用，而不是再重复请求一次人工点击。恢复时当前与历史可查；必要执行约束沿原任务/有效上下文承接，不强开 awaiting 或批量改 included/excluded 来缓存结果。

### 摘要、来源和升级边界

摘要只去掉冗余“裁决 · ”前缀；明确待用户数为 0 才隐藏主提醒，unknown 不当 0。T/S、详情三 tab 与需要时的灰色记录核对保留。合法的 1→0 更新不突然关闭正在阅读的事项，也不抢输入框焦点；真实换域/撤权仍即时清理旧状态。S 标题仍只取宿主目录；原生服务缺失/撤下时导航可撤销降级，不让 agent 填标题或制造地址。

预授权单独持久保存，读取/开关本身不迁移旧仪器；首次真正获得创建绑定的新事项才在同 CAS 写入 V4。旧版本不能读 V4，首次新格式写入后的回滚不是仅换旧包，详见[迁移边界](<MIGRATION.md>)。安装、Host 重组与浏览器加载分别核验；不通过改无关配置制造 HMR，不擅自重启当前服务。

## 0.18.0 输入区阅读与个人铃声

输入区与详情固定以“裁决、T、S”三个入口切换；裁决标题旁的“记录核对”仍保留原独立分类与计数，不作为第四主分类。T首行突出真实外部任务号或明确本地handle及标题。S仅读取DSH已有标题/parent数据，按真实父子关系折叠；有原生地址与当前权限时点击标题打开原生子代理侧栏，缺能力/父链不明显示说明，不唤醒模型或让agent补字段。S.used仍是宿主实时口径，有限观测列表不是完整名册。

暂时读取失败会撤掉旧正文、数字和旧操作；已获当前会话显示许可时留下中性恢复外壳，而非把旧事实当current。首次未知或明确关闭/身份切换不借旧数据授许可。此产品改进不证明已定位所有现场闪烁原因，也不保证宿主不会卸载dock。

裁决选项各为独立文字段落；建议能唯一匹配选项key/完整label时置首并标注推荐，其他自由建议不猜。点选项或“我有自己的看法……”仅通过原生inputActions插入两行纯文本，不发送、不写已读/批准或清pending/await。非空选择、草稿已变化/锁定或旧宿主缺API时明确提示，不覆盖全文/引用chips；仍需你检查并亲自发送。

个人提醒中可选三音上行Toast、双音Modal、上滑Pop-up或短促Bubble；四个Qvantor CC0原作者压缩预览随包提供，运行时不联网，来源和完整许可见[音频来源](<assets/notification-sounds/SOURCE.json>)及[CC0](<assets/notification-sounds/CC0-1.0.txt>)。短音型与静音间隔在1–60秒预算内有限重复，不time-stretch。老偏好缺选择时默认Toast，声音仍默认关闭；明确试听才尝试解锁，浏览器/OS/后台策略仍可能阻止听见，错误状态始终可见。偏好仅本浏览器，不改变业务策略。

0.18.0 批次只隔离开发/测试并发布，**该历史批次不为现有本机DSH安装或激活**，不改当前Profile/共享SDK/GUI或重启；源码、精确制品、隔离fixture与实际GUI验收分别记录。

## 协作能力与版本沿革

前身插件在 0.20.0 时的协作能力如下（机械验收、精确制品与发布状态见[验证摘要](<docs/VERIFICATION.md>)；包版本不代表本机安装版本）：参考 T/S、工作树绑定与创建观测、持久关系登记、有界当前投影、主动历史查询、显式历史副本与源旧历史清理、native-observed 执行事实、dispose 后迟到 end 的覆盖处理，以及 Host/Client 接口均已实现。0.10.2 的默认模型面仍是七个固定工具 + 条件审计工具；旧版执行工具已移除，托管委派 默认不注册，只有 profile 显式设置 `delegate: true` 时才作为可选第八项启用。0.9.0 将执行事实的 `initialCwd` 迁移为来源明确的 `headerCwd`，不再由 header 路径相等生成实际初始目录/工作树关联；delegate 的结果分别报告 creation、binding、assignment。没有新增模型工具、Remote 方法或存储域。0.10.2 只修正模型工具请求描述，不改变运行面。包内容、安装状态和当前进程实际启用仍是三件事，安装不会自动开启管理或改写启动请求。0.10.2 的本机安装/重启为当时历史，不作为当前版本证明；当前安装版本与运行时加载应分别核验。

> **2026-11-04 事实边界（0.9.0 源码实施）：** `headerCwd` 只是 child header 的来源值，不证明实际初始目录、当前目录或目录使用。已接受/不确定的 delegate 操作必须保留已有 child，不应改用 native 重建；必要时对同一真实 child 显式 `workflows_assign`。`recording: failed` 不再单独表示“没有创建”，而要与 `creation`/`binding`/`assignment` 分项读取。迟到 end 使用已保存的 owner/session/run 事实处理，旧 run 不会覆盖新 run；无法归属时在既有 health 明示覆盖缺口。详见[事实边界与恢复设计](<docs/INSTRUMENT_FACT_BOUNDARIES.md>)。

**业务判断由 agent 按 Skills、用户约定和任务文档作出。** 仪器记录进度、待办、真实绑定和执行事实，不另设统一完成标准、容量审批或工作树处置审批。主代理自己用已授权的 Git/Shell 工具准备、合并和清理工作树。

| 能力 | 仓库实现 | 使用时要看什么 |
|---|---|---|
| 设置与会话仪器 | 全局默认、工作区覆盖、owner 归属、受授票范围、原生客户端入口 | 管理默认关闭；保存设置不等于安装启用 |
| T/S | 占用、参考值、超额、统计覆盖程度；T 与 S 独立，S 的在跑数是宿主的实时运行状态（live Agent.status，idle 常驻不计），读取为内存投影，并按 `S.depth` 给出 direct/deeper/unknown 深度结构 | S 枚举不完整或成员资格不可读时是明示下界（总数未知）；超限或未知不拒绝派发，不另要求批准；被计为 running 的 run 无 end 消失时按子代理自身日志的公开词表产生 item（不可读时明示 unobservable）并唤醒主代理 |
| 绑定式创建（delegate，opt-in） | 创建前技术授权、持久意图、原生 continuable 创建、header 来源核对、worktree binding 与票范围 assignment；结果分别报告 creation / binding / assignment。普通无绑定 lane 改由宿主原生 `subagent`/`subagent_fork` 创建 | 默认不注册；只有 profile 显式 `delegate: true` 才启用。只在需要 ticket↔tree 强绑定或持久意图/幂等时使用；header 不证明实际 cwd 时保持 binding unconfirmed/unknown；已接受/不确定的操作不要另建 child，先核对返回的已有 child，必要时对它显式 assign。`workflows_worktree reconcile` 只修 binding，不补 assignment。native + assign 是今后普通新 lane 的默认路径 |
| 续聊 | 原生 send_message 继续同一个 child、历史和目录 | 后续消息不是重新创建，不用它改绑旧 child 的 cwd |
| 工作树状态 | active / discarded / cleaned 的实际作者报告，与程序绑定事实分别保存 | discarded 未清理仍提醒；cleaned 退出当前视图，保留历史 |
| 当前注入 | 新鲜读取、按类别有界摘要、待办计数、查询定位、变更去重 | 摘要不是全部正文，unknown 不是 0 |
| 主动历史 | 本会话授权范围的摘要分页、冻结查询截点、按需详情和覆盖说明 | 来源未曾记录或已删除的区间明确标缺口 |
| 数据整理 | 历史副本 purge；records / windows / worktrees 的源 checkpoint 与定向旧历史删除 | 保留当前/最新值及技术去重保护；不删除原生聊天或磁盘工作树 |
| 旧资源账本 | 兼容读取与旧关系检查 | 写入入口关闭；自有树需可信程序成功清理来源才退出，borrowed retired 仅脱离关系，仍保留提示 |

前身插件 0.4.5 的历史设置（当前开关见文首）：协作管理采用两级总闸：「协作管理总闸（全局）」全局唯一，「本工作区总闸」按工作区解析且默认关闭；两级都打开后本工作区的「协作功能」才生效，原因分别显示为「全局总闸已关闭」「本工作区总闸已关闭」。技能分发改为按工作区独立的「本工作区技能分发」开关（默认开启），不经过协作总闸；保存策略后技能目录立即刷新，无需重启。原生文件权限、工具权限及其他宿主限制继续适用；T/S 参考值不替代这些权限。

0.13.0 起不再随包提供兼容 provider、旧 SDK 补丁、启动设置或旧 CLI。增强 cwd 只使用宿主原生 `startActivation` seam：0.13.0 当时声明 `engines.dsh: "~0.2.1-alpha.2"` 并拒绝 `0.2.1-alpha.1`；当前 0.20.0 已改为 `>=0.2.2-rc.1`，仅验 rc.1；没有原生 seam 时能力为 unsupported，显式 cwd 的委托失败关闭。完整验收范围见[验证摘要](<docs/VERIFICATION.md>)。

## 历史兼容记录：创建子代理时指定工作树

> 以下旧版能力记录不是现行宿主承诺。在 DSH 0.3.0-rc.2 上，工作区头部不是实际初始目录证明；`nativeInitialChildCwd` 未支持时明确指定 `worktree` 的托管派发在创建前拒绝。

`workflows_delegate` 的显式 cwd 直接交给宿主原生 `startActivation`；会话工作目录 owner 记录初始目录。没有这个原生 seam 时，能力报告 `nativeInitialChildCwd: unsupported`，显式 cwd 的委托在创建 child 之前失败关闭；省略 cwd 则继续继承父目录。0.13.0 不再有启动设置、下次启动请求、兼容 provider、`mattpocock-native-subagent` 行或旧 CLI。

插件不擅自更改 Profile 中手工写入的旧行或旧设置；升级时由维护者按 [MIGRATION.md](MIGRATION.md#plugin-0130-native-cwd-migration) 清理显式覆盖并从备份恢复旧 SDK 补丁。关闭／重装 bundle 不改变已有 child 的 cwd／身份，不删除树、绑定或原生历史；原生 send_message 和只读历史仍可用。插件不负责 Git 工作树的创建、合并和删除，也不扩大原生文件／工具权限。

旧版启动/组合文档保留为历史，不再描述当前运行路径：[启动支持说明](<docs/STARTUP_CWD_SUPPORT.md>)、[插件管理兼容说明](<docs/PLUGIN_MANAGED_COMPATIBILITY.md>)。

## 0.16.0 任务引用：单一业务来源与本地协作

任务正文、验收、依赖、领取和业务关闭仍在项目约定来源维护。仪器只在需要T、任务授权或关联时保存引用；普通研究／原生派发不强制先建workflow或票，不维护另一份done。

`workflows_record` 的 `apply` 新增 `put-task-reference`：command保留operationId／expectedRevision／workflowId／references，使用localTicketId作为稳定本地handle，value只允许source／locator／label。source可为external（instance／project／taskId）、repository（repositoryAnchor／relativePath／可选anchor）或unverified；均为作者声明，不认证源状态／权限。locator可更新但不触发网络／文件读取；创建后的source身份不能静默替换。没有新statuses、任务正文、summary或disposition字段。

- Workflow可用 `axes: []` 作协作分组。同workflow内引用与旧票handle不碰撞，已声明同源tuple使用同handle；unverified不自动去重，旧externalRef不自动认证／合并。同源跨workflow的两个T单元不冒称外部两项独立任务。
- T的reserve／reacquire、assignment.ticketIds和decision.ticketIds均可使用引用或旧票handle；新占位／授权／绑定式创建在本地对象读取unknown时拒绝猜测。release仍独立，只表示退出本会话推进集合，不要求先写delivered／blocked，不自动关闭来源票／decision或结束child。
- taskReferences与旧tickets分开读／展示，引用数不混入旧业务状态统计。record／history的新查询kind为 `task-reference`；当前恢复只证明local-current，源状态未观察保持未知。旧端缺引用能力明确不支持，不回退造空壳票。
- Assignment只给真实direct child，后代有效范围为同实例实际父链的当前交集，operator经child上下文赋权不绕过祖先。收窄会使旧scope正文／历史／locator不可用；重新扩大可恢复保留grant的有效部分。协调者读取／设置权和来源外部权限各自成立。
- 旧票仍以真实作者报告显示，保留原业务值／历史／显式收尾；新引用没有业务状态，不能显示成“尚未报告业务状态”的缺口。无源读取能力时不抓取、不要求模型补状态、不认证tracker current。
- 新引用首次写入在原CAS中升级Instrument V3，V1/V2读取不迁移。旧binary明确拒绝V3，回退限制见[迁移说明](<MIGRATION.md>)。不运行生产迁移、批量清账或88项核账。
- 稳定指导与易变通知在同一owned快照中分区，缺baseline／压缩后仍完整恢复；仅pending-release通知新增／清空也构成变化。TTL用单调elapsed clock，登记时间仍由程序记录wall时刻，模型不能提供createdAt。监督只给观察，不规定插入新的subagent任务。

本节描述本批Interface；实际源码／制品／独立复核结果以[验证摘要](<docs/VERIFICATION.md>)为准。发布不等于本机安装或当前GUI加载，管理总闸与原生工具权限不自动改变。

## 0.15.0 裁决阅读与记录核对

- 输入区、右侧详情和设置页所选会话使用逐项原生折叠，先显示问题摘要、可读工作流、状态和时间；完整问题/选项/建议/影响可读，长背景/结果/来源/标识/技术原文按需展开。（前身版本的阅读方式；本版展开事项即显示全文背景，见[阅读和答复](#阅读和答复待你裁决)。）
- 时间是授权只读元数据：registration.recordedAt/revision 表示可证明的首次登记，updatedAt 来自最新业务版本；旧宿主缺字段、来源证据不足或首次版本无读取权限时显示创建未知，不用 history[0] 猜。个人已读/隐藏与刷新不改变业务更新时间。
- 常驻关注不再把原 awaiting 标记叫执行待办；“记录核对”保留兼容 awaiting 和非用户 pending 的授权清单，显示原标记数并说明不等于未完成任务数。两种标记可重叠，不合成为一个待办总数。rightPanel 关闭仍可就地阅读；显示偏好不清义务。
- 新用户问题仍以 pending=true 且 addressee=user 声明，不按 agent 作者过滤。普通技术选择回文档、执行回任务；明确答复更新原事项、保留真实作者与旧标记，不凭文本/票状态自动结束。兼容记录核对不自动转任务、清账或删除历史。
- 稳定编辑器的“保存意图”分为记录用户答复与登记核账处置。核账不要求新答复，保留原 result/context 前缀与非目标字段，追加 authored 说明/任务去向和操作者明确保留的必要旧来源转录；可编辑预填转录，保留必要原作者/修订指针，不认证其内容。本地显示按既有 65536 上限拼接后的长度，越界阻止提交，不静默截断原背景或来源；本次 references 单独填写，不替代持久来源。pending/await 默认保持，只有显式选择才写；可选状态留空保留原值，原 CAS/冲突草稿与显式重新读取不变。
- 活动消费仍保留 pending 或 awaiting，已决结论仍遵循原显式纳入语义。未来处置旧标记之前需确保任务承接及必要上下文，不把“移交”写成“已完成”。

## 1. 设置与任务归属

0.14.1 改善设置页视觉层次：范围与两级总闸优先展示，协作功能、参考上限、显示位置分别分组；使用 DSH 主题语义色与原生主保存按钮，声音/页面/桌面提醒采用响应式独立区域。策略、监督、个人提醒仍独立保存，草稿明确显示未保存状态，编辑不会自动提交。该呈现优化不改变来源、稀疏继承、CAS 或提醒授权语义；包中实现不等于当前 GUI 已加载。

安装并启用后，在插件设置页保存全局默认或工作区显式覆盖。“继承”删除该项覆盖，“开/关”为显式值。保存携带读取草稿时的修订；发生冲突先重读，再决定修改，避免覆盖新设置。T/S 默认未配置，不猜参考值。

一个 owner session 管理一个仪器实例。独立主会话即使用同一工作区也有独立记录；受授子代理共享原 owner 仪器，只能读写实际获授的 workflow/ticket 范围。普通 fork 不是自动加入另一主会话账本。工作树 cwd 变化不迁移原控制工作区。

显示开关只管理顶部、输入区、右栏、列表与时间线呈现，不清记录、不释放占位、不消除待办。客户端支持同页选择已有 Session 查看仪器与历史；导航列表不是授权，读取不会恢复冷会话或创建模型。界面入口随安装和原生可见性提供，本指南不承诺当前运行页面已经更新。

### 裁决交互与浏览器提醒（0.14.0 起）

服务器策略中的「原生提问优先 / 异步裁决优先」随全局默认、工作区叶字段覆盖和修订冲突检查保存；恢复继承只删除该叶覆盖。缺省为原生提问优先，仅在管理与裁决功能实际配置时激活。两种模式共用裁决约定，只改变提出渠道与等待方式；它不是硬拦截，不覆盖更高优先级指令或明确等待确认。关闭功能不删除旧义务，也不命令新增登记。

异步答复直接使用 DSH Session 下方原生输入框及宿主原有发送、排队/插队；插件不另设聊天输入框、不自动解析聊天或代替用户裁决。agent 理解答复后显式更新原事项。原生提问的跳过/取消/未答不等于许可，owned child 受宿主限制时交回主代理；异步模式可继续不依赖裁决的工作，没有独立工作时正常结束当前轮而不冒称整体完成。

浏览器提醒与服务器策略、监督设置分开保存，只作用于同源的当前浏览器，不跨设备同步，也不按账号隔离。默认关闭声音、声长 5 秒、音量 50%；页面非模态提醒默认开启并在 8 秒后消失（0 为手动关闭）；桌面提醒默认关闭，须显式请求浏览器权限。支持有限时长试音、停止声音及实际能力诊断；系统桌面通知的显示时间由浏览器/操作系统决定。提醒消失不关闭已打开的事项正文，也不写已读/隐藏/裁决。

观察范围只有原生已挂载的打开 Session（包括仍挂载的后台页签），不是所有冷会话或完整后台服务。首次连接已有待办只显示积压提示，不逐条补播声音；未知、授权或历史覆盖缺口时保守重建基线并明示，不保证 exactly-once。桌面文字保持通用，不显示问题正文；点击仅在当前身份与事项仍有效时打开只读阅读。完整范围、隐私和覆盖限制见[裁决交互与设置契约](<docs/DECISION_INTERACTION_AND_SETTINGS.md>)。

### 输入框上方摘要（0.12.0 基线，0.14.0 阅读保持增量）

启用输入区显示后，待你裁决、待落实和 T/S 常驻提醒不跟随工作流进度滚动。直接点击相应文字即可在原位展开只读详情；同类再点收起，异类切换，默认不展开。文本按钮可键盘访问，即使右侧详情入口关闭也能查看；后台更新不打开侧栏、不抢输入焦点。0.14.0 中，打开的裁决阅读固定当时的事项身份：新问题、状态转移和计数归零不自动替换/关闭，另有显式关闭入口；切 Session/实例或授权范围变化即时清除，未知/不可读时不展示缓存旧正文。侧栏编辑器保持固定位置，后台修订不覆盖草稿，也不伪造更新后的 CAS。

T 蓝色、S 青紫色、待你裁决红色、待落实琥珀色；差额保持普通正文色，包括负数。确定为零的超出与工作流状态计数省略，未知仍显示；完整状态定义和零值计数在 T 详情二级区保留。查看不会写已读/隐藏/裁决，也不唤醒模型；仍可在聊天中自然语言回答。put-decision 本身不自动意味着待用户裁决：只有显式 pending=true 且 addressee.kind=user 的事项进入该清单，待落实旗标独立。

T 明细来自 held=true 的显式占位，不由票业务标签推断；受授明细只是授权子集，不从子集重算实例总数。S 总数仍取宿主实时计数，详情仅列本次返回且 activity=running 的原生观测，默认最近快照最多 64 行，**始终可能不完整**；下界/未知/受限如实标明，不将租约审计或条数相等当作完整在跑名册。详见[具体交互与覆盖边界](<docs/INPUT_SUMMARY_DISCLOSURES.md>)。这些是包中客户端行为，不代表当前本机 GUI 已加载新版本。

## 2. 旧版工作树派发示例（仅历史）

> 以下 `create_worktree`、显式 `cwd` 和强绑定示例属于历史宿主，不是现行工具步骤。当前以实际工具声明和能力为准。原生工作树观察不是强绑定，`workflows_assign` 只改变有权范围，不是任命。

> 2026-11-03 已接受“原生派发优先 + 强绑定 delegate”；2026-11-04 的 0.9.0 进一步收窄目录事实并补齐恢复：普通无绑定 lane 用宿主原生创建，插件只观察/登记；`workflows_delegate` 仍默认不注册。原生生命周期事实写入 owner runtime 文档，读取时给出 activity 与 inferred lane，并只对 coordinator 返回；dispose 后到达的已发布 end 使用已有 owner/run 事实处理。`headerCwd` 不证明实际初始 cwd，也不再产生 initial-cwd 工作树关联。详见[设计](<docs/NATIVE_DISPATCH_FIRST.md>)、[事实边界](<docs/INSTRUMENT_FACT_BOUNDARIES.md>)与[验证](<docs/VERIFICATION.md>)。

**默认路径（native-first，普通无绑定 lane）**

1. 主代理按任务约定判断是否需要工作树；需要写隔离时用宿主 `create_worktree`（或已有 Git 工具）建树并核对原生权限。只读研究/review 可共享稳定检出，不要求每个 lane 建树。插件会自动观测成功的 `create_worktree`。
2. 用宿主 `subagent`（或 `subagent_fork`）创建 child，显式传 `cwd`；省略 `cwd` 保持原生继承。配置、模型路由和权限沿用原生父代理规则。
3. 有票时用 `workflows_assign` 对真实直接 child 登记 workflow/ticket；没有票的研究 lane 省略。
4. 后续用原生 `send_message` 继续同一 child，不为一次追问另建 child，也不修改它已有的 cwd。
5. 主代理自己决定合并与清理；这条路径只产生 observation + assignment，没有强 binding。观测看注入快照；用 `workflows_worktree` 读取 binding，处置树观测时用 `update-observation`。`cleaned` 是作者声明，不是宿主物理删除回执。

**delegate 默认关闭。** 需要试用时，在插件 profile 配置中显式加 `delegate: true` 并重新加载/重启；不启用时模型面没有该工具，native 路径、assignment、binding/observation 读取和历史卡片不受影响。是否安装、是否启用、当前进程是否已加载仍是三件事。

**强绑定路径（可选，默认不注册；只有 profile 设置 `delegate: true` 时才可用）**

1. 先准备/创建树，再调用 `workflows_delegate`，传 `worktree`、`workflowId`、`ticketIds`、`operationId`。它在创建前持久化意图，以该树为请求初始 cwd 创建 child，核对实际 `child/parent/cwd` header（只作为来源值），创建 binding（task/ticketIds）并尝试 assignment。creation 被接受不等于 binding 或 assignment 已完成。
2. 读取返回的 creation/binding/assignment、childId 与登记状态。持久意图不是已绑定证明；header 核对匹配只支持声明式 binding，不证明实际初始/当前目录。
3. 省略 `worktree` 时仍会记录继承 cwd 的 binding，但它不是某棵专用树的强绑定；若 lane 之后自己用 `create_worktree` 建树，那棵树只进 observation，不会自动改写这条 binding。

**当前失败后的安全操作：** 原生接受回执中的 childId 必须保留，不因 header/binding 失败改用 native 再创建同一任务。confirm 失败会跳过 assign，同 operationId 回放不自动补票范围，reconcile 也只核对 binding；核验当前父子关系与权限后，可对已有 child 显式调用 `workflows_assign`。不确定是否创建/授权成功时先查原操作与真实 child，不凭请求中的 ticketIds 当授予证明。0.9.0 已把 creation/binding/assignment 作为独立结果字段返回；重放可另带当前 `recovery`，但不重派、不隐式授权。省略 worktree 也不让 header 变成实际初始目录证明。

delegate 的持久意图/幂等也适用于省略 `worktree` 的托管创建；本指南只展开强绑定场景。

delegate 请求示例（强绑定 lane）：

~~~json
{
  "request": {
    "description": "实现票 A",
    "prompt": "按已认可的任务约定完成实现并报告进度。",
    "provider": "spawn",
    "worktree": "/已授权的绝对工作树目录",
    "operationId": "本次创建的稳定操作标识",
    "workflowId": "flow",
    "ticketIds": ["A"]
  }
}
~~~

上述“可信技术授权 → 持久意图 → 原生副作用 → 持久会话检查与实际绑定核对”只适用于 **delegate 的强绑定路径**。预检查不创建 child，也不是可反复使用的权限令牌；真正创建时再次检查父身份、当前权限与目录。权限不足、目录映射不支持或安装版没有公开初始 cwd 能力时明确返回失败/unsupported；不先写一条仿佛已获授权的创建意图。native-first 路径由宿主自己的 `create_worktree`/`subagent({cwd})` 授权与核对负责；省略 cwd 的普通派发保持原生继承。

**ticket↔worktree 的权威记录是 worktree binding**：delegate 创建，`workflows_worktree` 读/更新/重核对，`workflows_history` 查历史。`workflows_assign` 只写 child↔ticket 权限；已移除的旧版执行工具从未包含 cwd/bindingId，不能回答 ticket↔tree（0.7.0 不再注册；旧会话记录只读保留）。


已有绑定读取、状态更新及重核对使用 workflows_worktree。更新请求形状：

~~~json
{"request":{"action":"update","command":{"operationId":"清理报告操作标识","bindingId":"已有绑定ID","expectedRevision":7,"state":"cleaned","notes":"按任务约定完成了工作树清理"}}}
~~~

这里的 expectedRevision 是该绑定行的修订，不是整个 owner 文档修订。cleaned 退出持续注入但不默认删历史；复用同一路径的新工作必须建立新 child/新绑定，不能复活或改绑旧关系。创建已经接受而保存失败时保留 child 身份并核对，不把它报成“未创建”诱发重复派发。

## 3. 票、裁决与当前注入

workflow 自定义进度轴、状态键、含义和互斥/重叠计数。仪器不根据 done、closed、中文“完成”等自由标签推断交付或退出当前范围。票的实现报告、集成、补修及交付由任务约定判断。

待裁决 pending 与待落实 awaitingImplementation 分别保存。已读、隐藏、切换 workflow 或通知消费不解除它们。仍 pending/awaiting 的跨 workflow 事项继续提示；两者解除后，旧问题与选项转为主动历史。需要长期适用的有效结论，可明确纳入当前 context，仅显示简短 result 与来源。

下表是 owner root 的协调范围，不是发给普通子代理的自动摘要，也不授予主动读取权限。

| 内容 | 自动当前视图 | 主动读取 |
|---|---|---|
| 当前推进的流程/票 | 明确当前范围、简要进度、计数与来源 | 保留的各版本与变更 |
| 裁决 | 未解除 pending/awaiting；显式保留的有效结论 | 问题、选项、答复与落实历史 |
| T | held 的票占位与参考值 | 占位、释放和重新占位记录 |
| S | 当前实时运行状态、未核对事实、参考值和 countKnown | 历史执行、结束/释放回执与实际来源 |
| 新工作树关系 | 未 cleaned 的绑定/意图；discarded 未清理仍提醒 | 包括已 cleaned 的保留历史 |
| 原生执行事实 | 最近 64 行 native-observed（state/outcome/读取时 activity；worktree=observed，lane=inferred） | `workflows_history` 的 `kind: native-execution`，按 owner 文档修订保留版本 |
| 配置、授权与通知 | 当前策略、必要限制、尚待处理的技术计数 | 实际已捕获的历史；旧未记录区间标 snapshot-only/缺口 |
| 个人已读/隐藏 | 不代替业务待办判断 | 使用个人视图读取，不混入共享 owner 历史 |

自动文本每细类别使用固定机械预算，提供 shown / total / more 和查询定位；长字段标 truncated。预算不限制可创建的票、待办或工作树数量。未列明细仍保留待办计数和 unknown 健康计数，不能把“没展开”读成“没有”。

原生执行事实来自 `agent/created`、`subagent/start`、`subagent/end`、`agent/disposed` 的宿主事件，一行对应一个 native child session（`executionId` 即 `sessionId`），不是每回合一行；重复事件与热重载复用同一行。`activity` 是读取时 live Agent 状态，不持久化；`outcome` 只来自宿主公开的 `stopReason`，没有 end 就是 null。worktree 关联只在 child 初始 cwd 与当前 `create_worktree` 观测路径**精确相等**时出现，标 `observed`；lane 从 assignment/binding 读取，标 `inferred`；两者都不是强 binding、不表示目录被使用，也不是任务完成回执。写入与工作树观测一样遵循协作管理总闸：管理关闭时不新增、不更新事实，已有行仍可读取，重新启用后恢复。旧 runtime 文档无该字段时按空数组解析。

按[本批消费契约](<docs/CONSUMPTION.md#snapshot-delivery>)，只在准入的 pre-step 读取并发布新状态，等相关已登记的持久化操作，不等子代理整个运行。post-execute 仍观察事实，不发新快照；system context 仍只放短查询指针。已注入的原生对话历史不被擦除。

## 4. T/S 是参考上限

- **T** 记录显式票占位、释放与按代次重新占位，独立于 S。无票研究无需虚构票。
- **S** 是宿主的实时运行状态：属于该 owner 子树、在成员资格内、且当前 `Agent.status` 为 running 的子代理数；目录行的 `activity` 是会话驻留而非执行，常驻 idle 子代理不计入。本插件自己的执行租约只作为派发审计，不再参与计数。作者的完成报告不是程序结束回执。 S 同时给出结构：`S.depth` 按到 owner 的边距分为 `direct`（直接子代理）、`deeper`（2 级及更深）与 `unknown`（live 父链不可测量），三者恒等于 `used`，`levels` 列出各层精确计数，来源无法测量深度时 `depth` 为 null；宿主的活动名额按 continuable 血缘共池，孙代与直接子代占同一名额，因此各深度同等计入。
- 输入区的 `S 2+3+?1/20` 表示直接 2、更深 3、深度未知 1，合计 6，容量 20。后两项用相同的较小字号显示，零值省略；悬停查看完整分项，点击查看在跑详情。没有深度数据时只显示总数和容量，不猜层级。
- 成员资格只在成员变更节点从原生目录刷新，状态翻转零遍历更新计数；普通读取是 O(live agents) 内存投影，不重复产生目录 IO。基线读取、插件热重载与 DSH 重启由 durable runtimeId 归因为 re-establishment，只重建计数，不产生 item、不唤醒。
- 展示 used、capacity、overage、gap 与统计覆盖程度。宿主枚举完整且无 diagnostic 行时 countKnown=true，数字精确；服务缺失、查询被拒或存在 diagnostic 行时 countKnown=false、countReason 给出机械原因，used 是明示下界、总数未知；unknown 既不是零占用，也不是派发禁令。
- 被计为 running 的 run 既无 `subagent/end` 也无 idle 转换却消失时，只读该 child 自身日志的最后一个 `turn/end`（或 `subagent/end` 的 stopReason），按公开词表在快照的 `nativeStops` 报告真实结局或明示 `unobservable`（附证据指针），并沿用 notification 通道唤醒主代理；同一失败 turn 以 `itemId=sessionId[:runId]:turn` 与既有 durable notification 行去重，后续 turn 再次失败是新 item，重新观测到 running、start 边或迟到 end 后清除。目录不可读时不宣称任何结局。
- 超出参考值、参考值调小或宿主统计不全都不增加容量审批，不拒绝原本有效的派发，也不强制取消已有执行。agent 根据任务安排推进规模。

0.7.0 不再注册 旧版 execute：普通 child 直接用原生 `subagent({cwd})`/`subagent_fork`，后续用 `send_message`；执行事实由原生生命周期观察。程序回执仍由宿主事件取得，模型不能自报。

## 5. 主动历史查询与显式清理

使用 workflows_history 查询本会话授权范围的保留记录。初次 query 冻结 cut；后续分页保持相同筛选及 nextCursor。摘要页不是正文，detail 按 historyIds 读取；coverage 明示真实来源、snapshot-only、purged 或未记录缺口。

~~~json
{"request":{"action":"query","query":{"kind":"worktree","recordId":"绑定ID","limit":20}}}
~~~

~~~json
{"request":{"action":"detail","historyIds":["上一页返回的历史ID"]}}
~~~

三种整理动作分开使用：

| 动作 | 实际作用 | 保留与边界 |
|---|---|---|
| set-context | 明确普通对象是否持续注入 | 不改业务值、不删除历史；未 cleaned 工作树不能被隐藏 |
| purge | 删除显式选择的历史副本正文/来源/摘要 | 保留墓碑、序号与抑制水位；不声称源记录也已删除 |
| compact-source / purge-source | 在 records、windows 或 worktrees 源域建立 checkpoint／删除指定旧版本正文 | 保留当前/最新值、创建作者、代次/租约与必要去重摘要；源删除同时处理对应历史副本，分域报告结果 |

源清理先查询 sourceRevisions，再用对应源域的 expectedRevision；HistoryPage.revision、businessRevision 和某条 row 的修订都不是可互换的源 CAS 修订。未知 sourceRevision 用 null，清理不可用，不能补零。

例如只清理某绑定截至指定版本的源旧历史：

~~~json
{"request":{"action":"purge-source","domain":"worktrees","request":{"operationId":"本次清理的稳定操作标识","expectedRevision":12,"throughRevision":9,"bindingIds":["绑定ID"]}}}
~~~

records/windows 使用显式 targets，worktrees 使用 bindingIds；均保留最新版本。选择的是对象与旧版本范围，不提供任意字段级擦除、全部作用域一键删除或自动 TTL。删除旧版本正文也不保证所有位置的同一句文本消失：当前/最新值、其他未选对象、必要作者及技术摘要可能仍保留。原生聊天、Git 分支与磁盘树均不属于这些数据操作。

历史副本域与三个源域没有跨域原子事务。操作可能返回 partial、failed-or-uncertain 或回执保存不确定：先核对已处理的副本与实际源修订，使用同一 operationId 追查/重试，不能宣称全部成功或假装回滚已持久副作用。源域发生不确定写时先关闭并重开真实存储 handle；源暂不可用时，已有历史副本仍可查询，sourceRefresh/coverage 如实说明状态。

**没有默认保留期限。** 已清理树退出当前提醒但历史保留；废弃未清理树仍提醒。永久删除必须由实际 owner/用户在已有权限范围显式选择；“清掉提醒”、删除历史副本、删除源旧历史与清理磁盘树不是同一操作。详细契约见[历史核心](<docs/HISTORY_CORE.md>)及[工作树绑定](<docs/WORKTREE_BINDINGS.md>)。

## 6. 工具与实际权限

| 模型工具 | 用途 |
|---|---|
| workflows_controls | 读取设置；有显式策略委托时保存 |
| workflows_record | 读取本会话仪器，提交作者的流程/票/裁决记录 |
| workflows_decision | 裁决专用记录，供主会话使用 |
| workflows_team | 按原生 Team 角色关联票位与共享任务，查询状态或报告进展 |
| workflows_audit | 读取获授权的监督记录 |
| workflows_window | T 占位、释放与重新占位 |
| workflows_resource | 旧资源只读检查，写入已关闭 |
| workflows_assign | 对真实直接子代理登记受授票范围 |
| workflows_history | 分页历史、详情、当前范围及显式副本/源旧历史整理 |
| workflows_worktree | **读取/更新绑定**、观测处置、程序重核对；不创建 binding |
| workflows_delegate | **opt-in 强绑定创建**：只有 profile `delegate: true` 时注册；创建 child 并写 worktree binding/task/tickets；仅在需要 ticket↔tree 强绑定、持久意图/幂等/创建前范围检查时使用；普通无绑定 lane 用原生 subagent + assign |

工具使用真实调用 Agent/session，不接受正文自报 principal、owner、作者或执行回执。策略委托可撤销，子代理不能自授权。源清理由实际 owner coordinator 或认证用户执行；Session 导航和输入的 operationId 都不是授权。原生/preset 隐藏工具时按不可用处理，不绕过。

**ticket↔worktree 看 binding，不看 assignment/execution**：binding 由 opt-in delegate 写、worktree 读/更新；assignment 只写 child↔ticket 权限；已移除的 execute 从未包含 cwd/bindingId。0.7.1 的 native-observed execution fact 只回答“这个 native child 最近一次观测到的生命周期”，**不是** binding；读取时工作树/lane 关联已明确标 `observed`/`inferred`。

0.8.0 默认工具面是七项（controls、record、window、resource、assign、history、worktree）+ 条件审计工具；托管委派 是显式 `delegate: true` 的可选第八项。当时客户端仍声明九个 wire key，供 opt-in delegate 与历史卡片；历史 0.6.0 发行版的九个固定工具（含 旧版 execute）记录保留为历史。C 已实施但不新增工具/Remote 方法；强绑定写入口仍只有 delegate。

## 6.1. 0.10.0 模型结果迁移

本节对应[有界工具输出设计](<docs/BOUNDED_TOOL_OUTPUTS.md>)；验收/发布状态以[验证摘要](<docs/VERIFICATION.md>)为准，不代表本机已经升级。

成功的插件模型 DTO 显式标 schemaVersion:2；错误保留原 SDK 错误协议，并限制插件诊断。读取、分页、正文片段与 audit 的最终 UTF-8 JSON 不超过 65,536 bytes；写回执和插件诊断不超过 8,192 bytes。限制发生在 typed execute 返回前，包含 envelope 和 JSON 转义，不是只截短工具卡。没有 full 回退参数；内部核心与 Remote 的完整结果不变。旧 PTC 使用 result.snapshot 的代码须按[迁移说明](<MIGRATION.md>)改读当前视图/写回执，不静默兼容。

- record read 是完整的**当前恢复发现入口**：包含真实修订、授权范围、业务义务计数、T/S/unknown 和各类 shown/total/more/coverage/query。集合先给计数和 query 而非整张表；rows 空而 more=true 不表示没有待办。按返回 query 分页可找流程、票、裁决、状态计数、窗口票/执行、失败结局、待释放占位、工作树、资源、执行关联与能力/health。hidden、OFF 或新 focus 不抹掉已有义务；restricted/unknown 不是空数据。
- 写操作返回 receipt，不再附整份 snapshot。appliedRevision 是原操作生效时的修订，不一定是当前修订；下一次业务命令用 businessRevision，viewer 命令用 viewerRevision，源清理仍用其对应源 CAS。工作树源只返回 current row，不报告原操作原子回执时，appliedRevision=null 并说明覆盖不可得，replayed 可为 unknown；businessRevision/businessState 是当前行，不能当作本次请求的原写入、把 null 当 0 或从 current revision 推断旧 operationId 的原提交。保留 window generation/ignored 以及 delegate 的分项事实；partial/unknown 不当成功，不因输出精简而再次创建 child。
- 正文被省略时返回 record detail locator。它只定位某一来源、权限和版本，不是授权。每一片重新检查真实调用者与源；跨 owner/fork、撤权或 scope 变化不可续读。源更改、清理、移出 coverage 或插件重新挂载后重新获取定位符，不混接旧片。
- content.data 是所选对象的 canonical JSON **文本片段**。先解析外层工具结果，再按 offset/nextOffset 顺序连接 data；这些位置是 UTF-8 bytes，不是 JavaScript 字符索引。以 done、totalBytes 和 contentHash 核验完整性，再解析拼接后的 JSON。末尾重读返回空片段和 done=true。
- current 分页可能因实时 S/Agent/来源变化而明确 revision-conflict；重开第一页，不用 generatedAt 或 Git checkedAt 假造稳定正文。历史 query 的 cut 冻结行集合，不能阻止显式 purge；detail 的 remainingHistoryIds 是预算递延，missingHistoryIds 才是真正缺失。
- controls read 标 completeIntent:false。只有具备原策略权限的调用者，读齐同 revision 的 defaults/workspace 页及其正文后，才能构造既有全量 replacement intent；只把显示页回填会误删未见配置。audit 继续声明 memory-only、缺口与 unobservable；resource 实时物理检查与保留的登记值分开，不把登记当磁盘证明。

当前决策页示例（取续页时复制实际 nextCursor，保持筛选）：

~~~json
{"request":{"action":"read","query":{"kind":"decision","limit":20}}}
~~~

按该页实际定位符读正文：

~~~json
{"request":{"action":"detail","locator":"上一页实际返回的 locator","offset":0}}
~~~

本次只在隔离源码/制品环境交付。**没有为本机 DSH/Profile 安装，没有改共享 SDK、重启运行服务、回收既有 spill 或 npm 发布。** 输出放大得到处理不等于已证明/消除了全部 Node 匿名内存问题，也不会自动删除已有宿主工具日志。

## 7. 通知与工程部署

用户或获授子代理提交业务更新后，先保存待通知记录，在线主会话接收独立来源通知；不等待发送方结束，不为通知擅自恢复冷主会话。收件箱接收不等于持久消费，确认匹配消息追加及原生 flush 后才记技术消费；重试可能重复。技术消费不清除 pending/awaiting，也不证明模型已落实业务。

仓库中的源码、宿主补丁、包构建与安装部署分别验收。全套测试、严格构建和精确打包结果由本轮集成完成记录统一登记；本指南不预填正在进行的最终结果。实际启用须使用已核验的包与宿主能力，再检查现有运行服务和页面。普通 Skills 的不可变来源、通道及既有发布授权边界保持不变。
