# DSH Workflows 0.33.0 · 协作指南 / Collaboration guide

<a id="delivery-map"></a>
## 文档映射 / Document mappings

**先决定谁写原件。** 交付和裁决可以分别绑定。只在工作流指定的原文维护进度和结论；插件不写项目文件、不扫描仓库、不运行文档代码。只用 Skills 或临时问用户不必建文档。升级前先看[旧接口清单与切换条件](MIGRATION.md#source-identity)。

**Choose the authoritative writer first.** Delivery and decisions bind independently. Maintain progress and conclusions only in the workflow’s source. The plugin does not write project files, scan the repository or run document code. Skills and direct questions require no mapping. [Reconcile before upgrading](MIGRATION.md#source-identity).

### 按需查看工具说明

向获权的 `workflows_mapping`、`workflows_record`、`workflows_controls` 或 `workflows_history` 发送 `{"request":{"action":"help"}}` 查看本工具的静态契约。帮助不是当前数据、修订或授权。下例均为 **`request` 内部对象**，两个示例各从本类空配置开始。

Send `{"request":{"action":"help"}}` to an available tool above for its own static contract, not current data, a revision or permission. Examples below show the **contents of `request`**. Each example starts with an empty configuration of its kind.

### 核源、绑定、解绑 / Check, bind, detach

1. 获权普通主会话核对工作区协作、窗口功能、完整记录读取权限与文档映射工具。交付另须开启交付文档进度，裁决另须开启待裁决事项。`workflows_mapping` 先查 `{"action":"mapped"}`（默认 `kind: "delivery"`）或 `{"action":"mapped","kind":"decisions"}`。只核对 `configuration` 和绑定来源健康，按原样续读 `next` 直到 `null`；换版从头读。无节点、阶段、题单、计数或余量。推荐凭据例外见下。
2. 用本类当前 `configuration` 作 `expectedRevision`，每次变更用新 `operationId`。先备好下例原件再 `map`。写入结果不明用原号原参核实，冲突重读。不要把绑定修订、原文 `revision`、题面版本或授权修订混用。
3. 解绑用 `{"action":"unmap","batch":"B07","operationId":"detach-b07","expectedRevision":1}` 或 `{"action":"unmap","kind":"decisions","workflowId":"export","operationId":"detach-export","expectedRevision":1}`，示例假设相应配置仍为 1。不改项目原件；相关按源授权和关联不再可用。

In an authorized ordinary main session, check workspace collaboration, window support, full record access and the mapping tool. Enable delivery progress for delivery mappings or pending decisions for decision mappings. Call `workflows_mapping` → `mapped` for the right kind (default `delivery`). Follow `next` unchanged to `null`; restart if the version changes. It reports binding configuration and source health, not rows, phases, question lists, totals or capacity. See the credential exception below. Prepare each source, then `map` with that kind’s current `configuration` as `expectedRevision`, not a document, question or policy revision. Use a fresh operation ID per change; verify an uncertain write with the same ID and arguments. Re-read on conflict. The `unmap` examples assume configuration 1. Detaching does not edit documents. Dependent grants and links become unavailable.

**来源。** 只用主工作区内的本地相对路径，可明确指定 `.agents/worktrees/<名称>/…`。不用绝对路径、其他隐藏目录、软链接或 `..`。每份文件不超过 1 MiB。字段按字面读取。改动递增正整数 `revision`；合法新增条目不用重绑。重复键、未知事件、同版异文、回退、不可读或混版时先核源，受影响合计按未知处理，不填零、不补位、不恢复旧会话账。撤权停止展示；换会话重新核源与权限。 同一工作区的同一来源和节，交接或解绑后也不能改用不同字段重新解释旧内容。多源汇总再核一遍工作区与原文；这不是跨文件事务，写者仍应协调发布。

Use local paths relative to the main workspace, optionally under `.agents/worktrees/<name>/…`. No absolute paths, other hidden directories, symlinks or `..`. Use literal keys, at most 1 MiB per file and increasing positive `revision` values. Valid additions need no rebind. Duplicate keys, unknown events, conflicting or older revisions, unavailable or mixed sources mean unknown totals, not zero or a fallback ledger. Recheck the source. Stop display on revocation; verify rights and sources again on handoff. Keep selectors stable for the same workspace, source and section even across handoff or detach. Multiple sources are checked again against their original workspace and text. This is not a cross-file transaction; coordinate publication.

### 交付示例 / Delivery example

```json
{
  "action": "map", "kind": "delivery", "operationId": "bind-b07", "expectedRevision": 0,
  "mapping": {
    "workflowId": "flow", "batch": "B07", "source": "plans/B07/delivery.md",
    "section": "delivery", "rows": "nodes", "key": ["batch", "node"], "revision": "revision",
    "display": {"title": "title", "stage": "events[].kind", "owner": "events[].owner", "reason": "events[].reason"},
    "occupancy": {
      "idle": ["unassigned"], "acquire": ["claimed"],
      "retain": ["dispatched", "transferred", "submitted", "accepted"],
      "overlay": ["hold", "lifted"], "release": ["return_verified"]
    },
    "pause": {"start": ["hold"], "end": ["lifted"], "ref": "ref", "target": "event_ref"}
  }
}
```

`plans/B07/delivery.md`:

````md
## delivery
```yaml
batch: B07
revision: 42
nodes:
  - node: D01
    title: Export
    events:
      - {kind: claimed, owner: Ari}
      - {kind: hold, ref: A, reason: Review}
      - {kind: hold, ref: B, reason: Evidence}
      - {kind: lifted, event_ref: A}
  - node: D02
    title: Preview
    events:
      - {kind: unassigned}
      - {kind: hold, ref: C, reason: Scope}
```
````

在 `delivery.md` 的唯一指定二级标题下放一个 YAML 或 JSON 围栏。`key` 先取文档批次，再取行内节点；默认柄 `B07/D01`，可用 `handles` 保留既定身份。`display` 读字段或一个扁平事件序列。按项目把阶段分到互斥的 `occupancy` 类别；`pause` 声明暂停与解除事件及关联键。不同暂停用不同引用，解除只指向仍生效的那一项。 新绑定只在事件流的 `occupancy.overlay` 同时列出 `hold` 和 `lifted` 时默认采用这对事件（`ref` / `event_ref`）。改名需显式声明 `pause`。单字段把 `hold` 列入 `retain` 或 `idle` 后还须指定 `pause: {start: ["hold"], end: []}` 才视为暂停。

**界面预期：T 0、阻塞 2，不重复显示进行中。** D01 只解除了 A，仍有 B；D02 未认领。二者均不占 T。要等名额再恢复时，保持有效暂停直到批准继续。暂停不解除责任。S 统计原生运行；`S 8+5+?2/20` 表示直属 8、更深 5、深度未知 2，总共 15。分母是参考值，不是硬限制。悬停、聚焦或点开 S/T 查组成，点 T 查进行中节点；点阻塞查原因，点文档查来源。

Use one YAML or JSON fence under the unique named level-two heading in `delivery.md`. `key` selects the document batch and row node. The default handle is `B07/D01`; `handles` can retain existing identities. `display` selects literal fields or a flat event stream. Use disjoint `occupancy` classes and declare pause events and reference keys in `pause`. Give each hold its own reference and lift only an active hold. For new bindings only an event stream declaring both `hold` and `lifted` in `occupancy.overlay` defaults to that pair (`ref` / `event_ref`). Declare `pause` for renamed events. For a single field, list `hold` in `retain` or `idle` and specify `pause: {start: ["hold"], end: []}` to treat it as paused.

**Expected UI: T 0, 2 blocked, no duplicate Active count.** D01 still has pause B. D02 is unclaimed. Neither counts towards T. Keep an effective pause while waiting for permission and room to resume; a pause does not end ownership. S observes native runs: `S 8+5+?2/20` means 8 direct, 5 deeper and 2 of unknown depth, 15 total. Denominators are targets, not limits. Hover, focus or open S/T for details. Select T for active nodes, Blocked for reasons and the document icon for sources.

**Agent 只读 T 参考值。** 工作区 `windows.injectT` 默认关，按需开启后只提示用户配置的参考值。节点、占用和余量只在 GUI 展示；工具、提示、责任和历史不提供这些派生值。Agent 直接读获权原文。轮内 T/S 调值随下一次自然请求在尾部更新，连续保存可合并，清空有说明；不重写已发前缀、不唤醒。新轮次或压缩恢复只取当前值。

**Agents receive only the T target** when opted in per workspace (`windows.injectT`, off by default). Read the authorized document directly. Derived node status, occupancy and availability are UI-only, not tool, prompt, responsibility or history output. Mid-turn T/S edits can coalesce into a notice at the end of the next natural request, including an explicit reset. No prefix rewrite or wake-up. New turns and recovery use current values only.

<a id="decision-map"></a>
### 待你裁决 / Pending decisions

```json
{
  "action": "map", "kind": "decisions", "operationId": "bind-export", "expectedRevision": 0,
  "mapping": {"workflowId": "export", "source": "plans/questions.yaml"}
}
```

`plans/questions.yaml`:

```yaml
revision: 12
decisions:
  - id: Q-7
    questionRevision: 1
    addressee: user
    question: Which groups should get export access first?
    context: Group A is ready. B is still training.
    options: [{key: A, label: Only A}, {key: B, label: Both groups}]
    recommendation: A
    impact: A smaller pilot reduces errors. Both groups would give earlier feedback.
    events:
      - {kind: proposed, ref: p1}
      - {kind: partial, target: p1, sourceRef: reply-17, answer: A can start, remaining: "Include B now?"}
```

- 工作区相对 `.md`、`.yaml` 或 `.yml`。可用裸 YAML 或唯一围栏；指定 `section` 时用唯一同名二级标题下的单个围栏。`rows`、`revision` 缺省分别取 `decisions`、`revision`；`fields` 可按需改同名字段，如 `{"id":"issue"}` 对应原文 `issue`。
- `Q-7` 只算一道待答题。甲组可先用，乙组仍待定。展开原题读背景、选项和影响，点选只插入草稿，须本人发送，右栏只读。跳过、取消、沉默和推荐都不是答复。无映射用原生提问或直接询问；来源失效时保留消息，恢复后核对，不另立题库。
- 写者核对真实消息与题面后递增文档版本，向原 `proposed.ref` 追加事件。`partial` 留下 `remaining`；明确解决用 `resolved`，带 `target`、`sourceRef`、`answer`，可加 `selectedOptionKey`。`withdrawn` 带目标和来源，撤回不是批准；`reopened` 另给新 `ref`。改题、选项或范围时保留稳定 ID，把旧行完整放入平铺 `history`，递增 `questionRevision`，以新 `proposed.ref` 开始。旧题迟件不能覆盖新题。

Use a workspace-relative `.md`, `.yaml` or `.yml` file with raw YAML or one fence. With `section`, put one fence under that unique level-two heading. `rows` defaults to `decisions`, `revision` to `revision`; `fields` overrides literal names, e.g. `{"id":"issue"}` reads `issue`.

Q-7 is one pending question: A can start, B remains undecided. Expand it for context, choices and impact. Choosing inserts a draft; send it yourself. The sidebar is read-only. Skipping, cancellation, silence and recommendations are not answers. Without a mapping, ask directly. If a bound source fails, keep messages for reconciliation, not a new ledger.

The writer checks the actual message against the question, increments the document revision and appends to the original proposal. `partial` keeps `remaining`; `resolved` requires `target`, `sourceRef` and `answer`, optionally `selectedOptionKey`. Withdrawal (`withdrawn`) needs target and source and is not approval; `reopened` also needs a fresh `ref`. For a changed question, option or scope, keep the ID and complete prior rows in flat `history`, increment `questionRevision` and start a fresh proposal reference. Do not apply late answers to a new version.

<a id="decision-collection"></a>
### 权威树的一题一档 / Decision collection

也可以用一个专用目录代替上面的单文件。由项目指定唯一获权写者和权威工作树。以下示例假定普通主会话对当前主工作区有权，目录已存在、检出分支确为 `main`，裁决配置修订为 0。用你核实的值替换，勿按示例猜测。

Instead of a single file, map one dedicated directory in the designated writer’s checkout. Verify the local root, actual branch and current `mapped.configuration` first. The example assumes an empty mapping configuration, an existing directory and branch `main`. Send the inner request shown below.

```json
{"action":"map","kind":"decisions","operationId":"bind-reports","expectedRevision":0,
 "mapping":{"workflowId":"reports","source":"docs/decisions","collection":{"id":"pilot","branch":"main"}}}
```

`docs/decisions/2026-12/DEC-20261228-0001.yaml`:

```yaml
schema: 1
id: DEC-20261228-0001
revision: 2
questionRevision: 1
createdAt: "2026-12-28T14:30:25Z"
addressee: user
question: Which groups should receive export access?
options: [{key: A, label: Group A}, {key: B, label: Both groups}]
recommendation: A
recommendationReason: Only A has completed training.
events:
  - {kind: proposed, ref: p1, at: "2026-12-28T14:30:25Z"}
  - {kind: partial, target: p1, at: "2027-01-03T10:00:00Z", sourceRef: reply-27, answer: A can start, remaining: "Include B too?"}
```

- 读本地工作版（含未提交文件），不等业务合并。只看指定主树或其同仓 `.agents/worktrees/<名称>/…` 下获准的检出，核分支，不替你换树。默认 `layout: monthly`，按 UTC 建题月 `YYYY-MM` 分目录；`flat` 不分月。`prefix` 默认 `DEC`，`extension` 为 `yaml`（默认）或 `yml`。根内不放 README、草稿、链接或额外文件，先在范围外校验，再完整投放。每题单个 UTF-8 对象，编号日与 `createdAt` 一致，四位序号从 0001 起。文件和题面修订从 1 起，事件 `at` 与 `createdAt` 用 UTC 到秒。原文只追加证据；同题各版不能重用提议或答复引用。
- The source is the working copy, including uncommitted files, in the authorized main checkout or its registered `.agents/worktrees/<name>/…` checkout. Never follow a child’s cwd. Under `collection`, choose `layout: monthly` (default, UTC creation month) or `flat`, `prefix` (default `DEC`) and `extension: yaml` (default) or `yml`. Only matching directories and regular single-link members are allowed. Prepare drafts outside. Use one UTF-8 object per file; match ID and creation day, serial 0001–9999. Start both revisions at 1. Use UTC seconds ending in `Z`. Never reuse proposal or reply references across versions of a question.
- `intake` 可追加 `{ref,sourceRef}` 提报；`topics`、`relatesTo` 供检索，`dependsOn` 和 `supersedes` 分别引用集合中的其他题，各自无环。改题将原题面、ID、题面版本、选项等题面字段及事件存入平铺 `history`，不含文件元数据、提报、关联及嵌套历史，题面版本连续加一。撤回不是批准。旧题消失、同版异文、历史缺失、权限或来源不明均不视为已解决。
- Optional `intake` holds distinct `{ref,sourceRef}` requests. `topics` and `relatesTo` are labels and references. `dependsOn` and `supersedes` each require existing questions and no cycles. Preserve earlier faces (ID, question revision, question, addressee, options, applicable recommendation fields and events) in flat `history`, without file metadata, intake or links. Increment question revision by one for a changed question. Withdrawal is not approval. A missing file, revised history, ambiguous access or stale source never means all questions are closed.
- 展示只列集合待答题，每页 10 题。`mapped` 强核来源，不返回题单；`sources[].revision` 是集合观察修订，不是单题文件修订。若已获真实预授权，只能在下一观察修订首次出现的初版题使用事前挑战，`adopt.documentRevision` 传成员文件的 `1`。换树前见[交接说明](MIGRATION.md#collection-cutover)。
- Only pending collection rows appear, ten per page. `mapped` rechecks the source; it does not list questions. `sources[].revision` is the collection observation revision. For authorized adoption only, the initial file must first appear at the next observed revision after the challenge. Use the member revision `1` for `adopt.documentRevision`. See [handoff](MIGRATION.md#collection-cutover) before moving the source.

**读取边界 / Limits.** 每集合 / per collection: 512 months, 100,000 files (excluding month directories), 1 MiB/file, 128 MiB total, 4,096 pending files up to 16 MiB combined. 读取不完整、超过限制或监听失效时核源，不靠旧计数派工。Watches are hints, not a cross-file transaction. Use `mapped` for an explicit recheck after external changes.

- 集合根必须互不包含，不得再把某月设为另一集合。显式核对、交接或采用前完整读取；仅模型自然续步可以在同一授权和连续目录观察下分批恢复，中间结果不作完整计数。失去覆盖就重核，撤权、退出或闲置释放目录与索引。
- Collection roots may not overlap, even through a second binding to a month. Explicit verification, handoff and adoption require a full read. A model step can resume a bounded pass only under continuous authorized observation. Partial progress is not a count. Revocation, disposal and idle expiry discard the corresponding index.

### 推荐支持 / Recommendation support

仅用户可另行授权。获权主会话在写新题**之前**按 `kind: "decisions"` 主动查 `mapped`，从 `recommendations` 取对应 `workflowId` 的 `challenge` 和 `policyEpochId`、`policyRevision`。集合规则另见上节。单文档只在此来源紧接的下一修订为同批新题首个 `proposed` 事件附原 `challenge`。仅首版、无历史、仅有提议且推荐键唯一匹配的题可考虑采用。先核在先真人答复、本人确认要求及授权有效性；上例已部分答复，不合格。

确有资格才向 `workflows_mapping` 提交 `kind: "decisions"`、`action: "adopt"`、`operationId`、`workflowId`、`decisionId`、`questionRevision`、`documentRevision`、`optionKey` 和上述三项凭据。仅 `adopted` 成功回执可作采用依据；写者核原题后据此记回原文。缺证、过期、冲突或 `personalConfirmation: true` 时不采用，直接核问用户。采用不是新的真人答复或施工许可。

发放凭据后，主会话有新的真人输入提交到 DSH（含入队）即使原文未更新也要重新核对，旧凭据不能用于新采用。以提交存储操作前最后一次核验为界；原生日志与插件写入不具备共同事务。草稿、未提交输入、其他会话及此后到达的消息仍由写者核对。

Only users can authorize support. **Before writing a new question**, an authorized main session requests `mapped` for `decisions` and matches `recommendations` by `workflowId`. For collections, see above. For a single document put its exact `challenge` on the initial `proposed` event only for new questions in that source’s next consecutive revision. Only first versions with no history, just the proposal and a unique matching recommended key qualify for consideration. Check prior human replies, personal confirmation requirements and current authority first. The partly answered example is ineligible.

Use the `adopt` fields above with that challenge, policy epoch and revision. Only an `adopted` receipt proves adoption. The writer verifies and records it against the original question. If proof is missing, expired, conflicting or `personalConfirmation: true`, do not adopt; consult the user. Adoption is not a new human reply or permission to execute.

New human input committed to the owner session (including queued input) invalidates the prior challenge for new adoptions even if the document is unchanged. The last check precedes the storage request; the native log and plugin write are not one transaction. The writer must check drafts, uncommitted input, other conversations and later arrivals separately.

L1 只在已有合格请求里提示。短码可直接显示，复杂柄仍用摘要。不要拆显示串或把摘要当作写入键。获权后查 `workflows_responsibility list/get` 或 `workflows_record` 的原始两字段。

L1 uses existing eligible requests only. Compact pairs can appear directly; opaque handles retain a digest. Never parse the label or write the digest. Read both fields from the authorized responsibility or record view.

<a id="session-delivery"></a>
## 普通主会话：收件箱与交付跟踪

**当前收件箱**：核对工作区、已保存配置及来源。保存后动态生效，无需重启。选「查看主会话」可就地看所选会话的新件投递方式，包括撤权等未接管原因；选择只是查看，不会改变授权。未选时只看工作区。若其他页面改过设置，点工作区旁的「重读」核对最新配置。

**只想让某个工作区先收短通知？** 在 Web 插件设置中打开「收件与回流」→「收件箱」→「由 Workflows 接管收件箱」。无需先建或选择主会话，也不必切换 Skill 加载器。

1. 核对工作区。**全局默认**初始为「关」。只给甲开启时，把甲的「工作区设置」选为「开」，点「保存工作区设置」。乙选「继承全局」会跟随后续全局变更；要让乙始终走原生，显式选「关」。恢复继承只移除该工作区覆盖。改全局要另点「保存全局默认」。
2. 看保存后的**配置、来源和投递说明**。全局与工作区分开保存，但共用收件箱修订。断线、只读、设置不可用或保存未确认时，核对连接、工作区和插件版本，点「重读」再决定是否重改。模型不能通过 `workflows_controls` 设置收件箱或会话授权。
3. **已保存不等于已接管。** 需要普通模式、启用协作并允许完整身份记录，以及本步实际可用的 `workflows_record` 和 `workflows_inbox`。Team、协作关闭、归属不明或不满足权限条件时保留原生投递。看具体主会话可进入「责任与交付 → 会话授权」，核对「本会话新件」；最终以投递时的核权和原件记录为准。

未配置交付策略或会话例外时，开启接管只默认授予合格主会话的协调者读取和处置**本会话直属回件**的权限。以接收主会话核实的控制工作区为准，不随浏览器页签或工作树切换。新主会话沿用设置，已有主会话从下一安全边界起切换新件；已在途的消息不改道，旧信不重投。同区主会话不共享信箱。已有明确会话授权优先，拒绝或撤权不会被开关覆盖。

### 收到通知后怎么查

- **关时走原生。** 开启后，只有能核实来源、持久取回原件且本步可查的直属消息和宿主结算，才以短通知代替模型首次收到的全文。发信、回执、唤醒、取消、退回和结算仍归 DSH。通知不是新原件，用户输入、停令和异常不由它代替。
- **右栏 → 未结回件**（本人须有「查看原文」权）：看每件的「短通知」「原生投递」或交接待核提示。「同一发送者相邻」方便连读；切到「按全局接收序号」还原先后。例如 #101 甲发信、#102 乙发信、#103 甲结算：#101 和 #103 可相邻，但不证明同次运行或回复关系。结算是宿主报告，注意停止原因、另附结果或诊断；省略末文不代表没交件。
- 展开「原件与版本」核对原生消息 ID 和确版。看发送会话、创建时间和续聊状态；只有显示「可续聊 · send_message 的 agent」时，才用这个地址（模型视图的 `replyTo.agent`）通过原生 `send_message` 回信，仍需原生权限，不必先建票。有事实权且有依据时才列入队时的任务、角色和委派版本，不以现任负责人倒填。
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

交付策略和会话例外各自保存，不在普通策略草稿中。切换目标、断线或退出会丢弃未保存的独立授权草稿。离开前先确认回执；断线、修订冲突或结果不明时重读当前范围，核实来源后再编辑，不重放旧草稿。工具、预设和模型都不能替用户确认授权。只继承策略，不按名字继承身份；实际委派、责任槽、例外、收件和提醒进度仍属于原主会话。

- 收件箱接管开关本身不授予本人（操作员）或成员权限，也不授予协调者查看事实、关联／换手／结束或报告例外的权限。以上须另授。关联和报告须先允许查看事实，处置须先允许查看原文。成员仅能在当前直属、实际受派且关联自己的范围内查看或报告，不读协调者收件。
- **会话交付跟踪**以各主会话在合格边界核实的日志位置为起点。新建、保存后刷新或后续工作步核权；继承变化不补授过去无权读取的原文。工作区接管另按入队时的切换边界判定，不按发信时间或后来的提交时间改道。要接回旧件，先保存启用及本人原文权限，再填同接收会话确实未办的原生 `messageId`（每行一项），保存。不要填会话 ID、序号或猜测的定位。未核历史仍去原渠道查；关闭这项授权会截断本段，重开从新起点开始，原已覆盖段和处置记录保留。
- **右栏 → 在办与例外**：实时运行 S、正在运行的已关联整票人、未关联和缺回流是不同口径，可重叠。部分覆盖下无运行证据不是零。先查当前原文节点、真实委派版本和直属候选，再关联；只在确实换手时替换。关联不传 `generation` 或 `lastGeneration`。角色、例外和报告不发信、不授予执行权、不改变交付原文。看到供方结束或交件仍须按原断言复验。
- `workflows_responsibility`：从 `list` 或 `get` 读取当前行。每次写入（含初次关联、换手、结束、报告和申请回流）都带该行的 `sourceToken`，字段名为 `expectedSource`，并核相应修订。没有来源凭据就不写。切换来源会拒绝旧草稿，即使操作号首次使用且同名槽修订相同。先刷新、重新核对目标和委派，再重新填写，不给原草稿自动换凭据。
- For any ordinary responsibility write, send the original row’s `sourceToken` from `list` or `get` as `expectedSource` alongside the required revisions. This checks the target, not authorization. If the source changes, refresh and confirm the task before composing a new request; never attach a fresh token to an old draft.
- **责任提醒与收件独立。** L0 仅观察，仍能收接管短通知。L1 需要协调者事实权，只随已有合格工作请求附一条简讯，最多四项，优先变化并为漏显同级事项补位。用户输入优先；同一回合不重复，未装下不算展示。不主动续轮。`eventReminders` 另设。

**切回原生**：把目标工作区设「关」并保存。新件按切换边界回到原生；原有会话跟踪权限不因此取消，已接管未结件在原权限下仍可找回。要撤回读权请另改生效的交付策略，并检查下级覆盖和会话例外；撤权后不能用旧游标或自动补供继续取文。单宿主写，交付域不另存来信正文，关闭不抹去原生日志、既有工具结果或已准入请求。见[迁移与回退](MIGRATION.md)。

### 申请、答复与回流

**已办信件不等于办完任务。** 先查右栏「在办与例外」或 `workflows_responsibility`。用 `list` 找本人有权的条目，`get` 按任务取含历史的完整截面。整票 owner、当前下一人、审批者与供方可以不同。负责人取当前有效、本人可见的整票关联；待收或待验人是另一消费方时，显示「消费方」，不把他改称整票负责人。单票详情不缩小覆盖核查范围。没有当前关联就先核实际委派；关联不等于授予权限。成员不收协调者提醒，按本人范围主动查，再走原渠道联系协调者。

`capabilities` 返回本人授权、关联、覆盖和条件提醒级别；授权不保证具体动作一定可用。没有工具时查会话设置，不能用收件、旧游标或历史回执绕过。以下四项各需查看事实且默认关闭，不能由报告权限替代：

| 权限 | 可授对象 | 作用 |
|---|---|---|
| `inquire` | 协调者、成员、操作员 | 按 `handle` 或 `scopeRef` 二选一，可另指定 `slot`。只返回本人范围内唯一当前关联的角色、范围、修订和联系方式状态；`directory` 只证目录可见，`unknown` 不代表无人。 |
| `propose` | 协调者或成员中的关联 owner | 对本人待核例外提交或修订方案，引用所需角色、范围、依据、回流条件和复验点。新方案不继承批准。 |
| `decide` | 协调者 | 对准确版本批准、说明退回条件或转呈；不能自批、代答维护者问题、派工或改权限。 |
| `delivery` | 协调者、成员 | 发方申报已发或不明，收方申报收到，区分申请和答复。不是发信动作或自动送达证明。 |

1. 先按任务、槽和委派核对 `report` 的例外。新报的 `consumerRef` 必须是当前槽的 `memberRef`。同一缺口有多个消费方，按各自有效委派分槽申报，每人只复验自己的记录。只填脱敏引用。供方在跑并不等于在做此事；只有协调者申报的启动依据与该项供方关联、实测在途和回流条件匹配时才显示已核等待。原人以新证据报告 `rechecked`；失败、单纯收件、批准或归档都不是通过。
   - 旧件按 `get` 返回的槽、委派修订和 `exceptionId` 找到原断言 `assertionRef` 与证据 `evidenceRef`。`recheckRoute:lead` 仅允许有权协调者本人在仍有效的原槽复验。`legacy-review` / `manual` 表示旧件待人工核对，不是失接或已结；通过有权渠道在原票记录本人核对结果和正式处置依据。如仍需处理，在消费方本人的有效槽另报，沿用原断言、以证据引用原票处置，再由本人复验。另槽通过不会核销旧件。
2. 三项新写沿用原写入参数，另传 `exceptionId`、`expectedExceptionRevision`、`expectedProposalRevision`（尚无申请为 0）。每次实际申请、答复或传递记录都改变申请修订。批准后仍须实际送回并核实收到；不明时人工确认。界面只查看这些记录，不代写。
3. 按同一查询用 `cursor: next` 续页直到 `next` 为空。按任务柄合并 `partialRow`；同一柄下，只有 `historyId`、槽和委派修订都相同时才能合并 `partialLink`，不同历史关联可能同槽同修订。`get` 的 `partialException` 时间线只在同一当前或历史关联内按槽和 `exceptionId` 拼接。视图过期丢弃分片，从头读。写入结果不明时只用原操作号原参数核对，不换号重复做。独审和归因资料按比较与轴追溯，不按报告条数计算轮次。
4. L1 一次显示四项后还有遗漏时，即使事实未变也在下一合格直属事件请求补位；频繁变化的其他项不能挤掉最早遗漏。同一回合重试不消费第二次。没有合格请求就按需查。`check-next` 只提醒人工核后续动作与作业，不自动续跑或判定失职。

## 先选工作区，再决定要启用什么

0.16.0 的「Skill 加载器」按 Web 配置档单独保存，重启后核对当前实现；「Skill 加载 → 允许持久化加载」按全局或工作区保存，缺省允许，不要求开启协作。只关闭持久化使受影响用途失效，不清个人提醒。原生与接管模式都应对 `skill` 和 `workflows_skill_use` 同时配置权限。见[加载器与退出](docs/workflow-guide.md#temporary-uses)。

`workflows_controls` 修改策略须先取同一修订的完整意图，在 `intent` 内传 `policyVersion:2`、`extensionEnabled`、`defaults`、`workspaceOverrides`。`skills.persistentUse` 可省略以继承，不能以 `null` 代替；保存是完整替换，不是局部补丁。已有或新增这一叶时拒绝无版本旧写入。遇 `revision-conflict` 重读并重建草稿；`unknown-workspace` 先核实目标；`access-denied` 不自授权。策略允许不代表本步已授权。

在顶部选择配置编辑范围，到「概览」核对总闸和工作区协作开关。「本工作区插件总开关」同时控制本插件的 Skills 分发和协作。保持总开关开启时，两者可独立使用：

- **只用协作**：在「工作流管理」的「工作区绑定」中自定义并关闭工作流，保存工作流设置。关闭会同时移除附加包，不关闭协作。再打开「协作管理总闸（全局）」和「本工作区协作管理」。
- **只用 Skills**：保留工作流绑定，关闭「本工作区协作管理」。无需关闭影响所有工作区的全局协作总闸。

工作流绑定与协作策略分别保存。新会话使用新绑定；默认工作流提供 Matt Pocock 的 Skills。协作记录中的 `workflowId` 是任务分组，不是 Skills 来源。当前模型工具使用 `workflows_*` 前缀。历史说明中未标注产品名的 0.4.5 至 0.24.0-alpha 系列版本号记录前身插件的演进，不是当前 DSH Workflows 的版本或安装证明。

<a id="team-project-rules"></a>
## 普通与 Team：状态不是派单 / Status is not dispatch

- 不登记分组或任务。`workflows_record` 只读。使用交付映射的 `workflowId` 与 `localTicketId`（默认 `批次/节点` 或已声明的别名）。同一组的 `B07/D20` 和 `B08/D20` 不同。`workflows_assign` 只向实际直属子代理授予父链及原文允许的范围；按任务委派也要先核源。空白会话可直接绑定。历史引用不能授权；未绑定、失效、换源不凭同名承接，不回落到无票路径。
- 具备完整读取、窗口、交付进度与 Team 权限的真实 Team Lead 还可绑定交付来源，不开放 Team 裁决绑定。由 Lead 用 `workflows_team` 的 `link` 关联交付原文当前映射的 `workflowId`、`localTicketId` 与原生 `taskId`、`taskRevision`，`unlink` 指定 `taskId`、`taskRevision`、`linkId`。改板不发信、不唤醒。当前直属持有人用 `status` 查 `taskId`，按原 `taskRevision`、`linkId`、`modeToken` 和 `reportRevision`（写作 `expectedReportRevision`）提交 `report`。不传 T 代次，候选报告不等于验收。
- 工作树由工作流和 Git 管理。使用获权的原生 `enter_worktree`、`exit_worktree`，另查规范路径、仓库、分支、提交、实际使用和保管。名称与退出都不是清退许可或删除证据。插件不登记、探测或回放建树事件。
- [本人工作方法提醒](docs/workflow-guide.md#personal-role)用 `workflows_role`，不授予业务权限。`workflows_history` 只按授权处理仍支持的记录；不从旧记录、历史或恢复提示找回已退役操作。完整读取按 `next` 续读，核同版同权；不能用预览覆盖正文。

Bind the original directly; record queries are read-only. Use mapped workflow and node keys; history cannot grant access. Scope child access to the real direct child within the parent chain. Authorized Team leads may bind delivery only and link current mapped identities to native task revisions; holders check `status` before reporting. Neither linking nor changing a board sends mail, wakes a member or grants access. Original lead and owner duties still govern submission, rechecks, acceptance and return. Use native DSH and Git for worktrees. Check path, repository, branch, commit, users and custody; a name or exit proves neither cleanup rights nor deletion. Personal reminders grant no permissions. Follow authorized continuations for supported history only; never write from previews.

## 通知与历史 / Notifications and history

个人提醒中可选三音上行Toast、双音Modal、上滑Pop-up或短促Bubble；四个Qvantor CC0原作者压缩预览随包提供，运行时不联网，来源和完整许可见[音频来源](<assets/notification-sounds/SOURCE.json>)及[CC0](<assets/notification-sounds/CC0-1.0.txt>)。短音型与静音间隔在1–60秒预算内有限重复，不time-stretch。老偏好缺选择时默认Toast，声音仍默认关闭；明确试听才尝试解锁，浏览器/OS/后台策略仍可能阻止听见，错误状态始终可见。偏好仅本浏览器，不改变业务策略。

<a id="6-工具与实际权限"></a>
### 工具与实际权限 / Tool access

工具声明不授予权限。`workflows_history` 的 `query` 冻结查询截面，续页保留筛选和游标；用 `detail` 按 `historyIds` 核对原件和覆盖。历史副本和源记录分开，清理须明确授权、确认对象与修订、先保全原证。不要通过清理来切换版本。

A tool declaration is not a grant. Keep the same filters and cursor for a frozen history query. Check details and coverage before relying on a summary. Historical copies and source records are distinct. Cleanup requires explicit authority, exact targets and revisions, and prior preservation of originals. Do not purge to upgrade.
