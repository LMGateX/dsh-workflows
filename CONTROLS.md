# DSH Workflows 0.38.1 · 协作指南 / Collaboration guide

<a id="delivery-map"></a>
## 文档映射 / Document mappings

**先决定谁写原件。** 交付和裁决可以分别绑定。只在工作流指定的原文维护进度和结论；插件不写项目文件、不扫描仓库、不运行文档代码。只用 Skills 或临时问用户不必建文档。升级前先看[旧接口清单与切换条件](MIGRATION.md#management-cutover)。

**Choose the authoritative writer first.** Delivery and decisions bind independently. Maintain progress and conclusions only in the workflow’s source. The plugin does not write project files, scan the repository or run document code. Skills and direct questions require no mapping. [Reconcile before upgrading](MIGRATION.md#management-cutover).

### 核源、绑定、解绑 / Check, bind, detach

**按需使用 / On demand.** 若目录已提供[一次性映射指南](examples/workflows-mapping/workflows-mapping/SKILL.zh-CN.md)，用 `/workflows-mapping` 或普通读取一次。通常在会话首次接入时核源、绑定、回读即可；不要持续加载、逐轮重绑或调用创作助手代办。设置页和工具共用原绑定。

If the catalog offers the [one-time mapping guide](examples/workflows-mapping/workflows-mapping/SKILL.md), invoke `/workflows-mapping` or read it once in normal mode. Usually check, bind and verify at session setup. Do not keep it active, bind every turn or invoke the authoring assistant for this. Settings and the tool share the binding.

**Agent 直接操作（推荐）。** 已启用对应功能且获准时，告诉普通主会话要绑定哪一份交付原件、哪一份裁决文件或目录。Agent 查指定检出，按工作流和原件填写字段，无需用户再粘贴 JSON。界面与工具共用绑定；访问权限和推荐支持授权仍由用户管理。

```js
const call = request => tools.workflows_mapping({ request })
inspect(await call({ action: "help" }))
inspect(await call({ action: "mapped", kind: "delivery" }))
inspect(await call({ action: "mapped", kind: "decisions" }))
```

按种类逐页沿用 `next`，相符就停。`map` 传 `kind`、`operationId`、`expectedRevision`（该类 `configuration`）和 `mapping`；把下例格式字段与 `workflowId`、`source`、交付 `batch` 合在一层，裁决目录把 `id`、`branch` 放入 `collection`。回读核实绑定、字段和原件修订。`mappingOmitted` 表示格式过大，不是无绑定。获准 `unmap` 时传批次 `batch` 或裁决 `workflowId`，不传 `mapping`。换树另按交接要求。

**Agent path (recommended).** With access enabled, ask the ordinary main-session agent to bind the designated originals. The calls above return the contract and the first page for each kind. Follow `next` unchanged. Supply fields from the actual original in `mapping`, not a nested format string. Use that kind’s `configuration` for `expectedRevision`. Reread the saved mapping and source health. Neither binding nor inspection authorizes a recommendation. User settings remain available as an alternative.

### 设置页备选 / Settings alternative

1. 在 Web 插件设置中核对工作区，启用完整协作和「任务与子代理参考窗口」，在「协作与资源 → 访问权限」核实「协作观测」「文档映射」。交付还需启用交付文档进度，裁决还需启用待裁决事项。保存配置后再选会话。只用收件箱不必绑定原件。
2. 获权用户在「文档映射 → 选择映射会话」选择本工作区的**普通主会话**。不支持子会话、创作会话和 Team（含 Lead）。无法确认会话或本地读取权限时先核宿主，不能借别的会话代读或靠设置页唤醒冷会话。
3. 选择「文档类型」，核对已绑定来源及健康；有「加载更多来源」时读到末页。尚未绑定不等于读取失败。按下例分别填 ID、批次或集合、相对路径；在「格式 JSON」粘贴工作流给出的**格式声明**，没有模板就按自己的原文填写。只声明字段、阶段、暂停或目录布局，不写路径、身份、分支或授权。模板更新不会静默改动已确认的绑定。
4. 核实原件已就绪，点「核对绑定」，逐项检查后「确认绑定」，回读来源。换源先「解绑 → 确认解绑」再绑定；集合换树先按[交接步骤](MIGRATION.md#document-handoff)留存观察修订。解绑不删文件、不重置已见版本。遇未确认、版本冲突或中途撤权，重读当前配置与来源，不盲重试、不沿用旧凭据。

1. Check the workspace, full collaboration and **Task and subagent windows**, then **Collaboration & resources → Access** for **Collaboration observations** and **Document mapping**. Enable delivery progress or pending decisions for the corresponding source. Save before selecting a session. Inbox needs no mapping.
2. In **Document mappings → Session for document mappings**, an authorized user selects an **ordinary main session** in that workspace. No children, authoring sessions or Team leads. If the session or local access cannot be verified, check the host. Settings cannot borrow another session’s rights or wake a cold session.
3. Choose **Document type**, review source health and select **Load more sources** to the last page. No sources bound differs from a failed read. Fill in the identity and relative path separately. Paste a workflow declaration into **Format JSON** or provide your own. It describes fields, stages, pauses or layout, not a location, branch, identity or grant. Template updates never replace confirmed rules.
4. Prepare the original, select **Review binding**, verify each field, **Confirm binding** and check the saved source. To replace a source, **Unbind → Confirm unbind**, then bind again. Before moving a collection, preserve its observation revision for [handoff](MIGRATION.md#document-handoff). Unbinding keeps files and version checks. If unconfirmed, stale or revoked, reread before acting; do not blindly retry or reuse credentials.

**来源。** 只用主工作区内的本地相对路径，可明确指定 `.agents/worktrees/<名称>/…`。不用绝对路径、其他隐藏目录、软链接或 `..`。每份文件不超过 1 MiB。普通行表字段按字面读取。普通行表改动递增正整数 `revision`；合法新增条目不用重绑。重复键、未知事件、同版异文、回退、不可读或混版时先核源，受影响合计按未知处理，不填零、不补位、不恢复旧会话账。撤权停止展示；换会话重新核源与权限。 除下述旧调度参考显式转换外，同一工作区的同一来源和节，交接或解绑后也不能改用不同字段重新解释旧内容。多源汇总再核一遍工作区与原文；这不是跨文件事务，写者仍应协调发布。

Use local paths relative to the main workspace, optionally under `.agents/worktrees/<name>/…`. No absolute paths, other hidden directories, symlinks or `..`. At most 1 MiB per file. Ordinary row mappings use literal keys and increasing positive `revision` values. Valid additions need no rebind. Duplicate keys, unknown events, conflicting or older revisions, unavailable or mixed sources mean unknown totals, not zero or a fallback ledger. Recheck the source. Stop display on revocation; verify rights and sources again on handoff. Except for explicit dispatch conversion, keep selectors stable for the same workspace, source and section even across handoff or detach. Multiple sources are checked again against their original workspace and text. This is not a cross-file transaction; coordinate publication.

<a id="grouped-delivery"></a>
### 分组事件映射 / Grouped event logs

在获权的普通主会话用 `/workflows-mapping`，或用 `skill` 普通读取同名内置指南。操作工具从下一次请求起可见；斜杠首步先核原件。看完、回读或取消后调用 `{"request":{"action":"end"}}`，不解绑。日常请求不带这个工具；缺权限、同名冲突或目录不可用时，核设置和实际来源，不用外部同名指南代替。裁决推荐的权限不随它改变。

In an authorized ordinary main session, invoke `/workflows-mapping` or read the built-in Skill normally. The tool appears on the next request. Inspect the source first. After readback or cancellation call `{"request":{"action":"end"}}`. Turn end also closes the tool, not the binding. An external namesake cannot enable it. Settings remain available independently.

**只选择一个入口。** 例如工作流 `software-engineering-workflow`、批次 `GW1`、工作区相对路径 `.agents/worktrees/workbench-center-integration/docs/implementation/delivery/plans/GW1/control.yaml`。选择「工作树」和实际检出分支 `workbench-center-integration`，把下面的规则放入「格式 JSON」，或点「填入分组日志示例」。不读其他角色文件，不生成进度表。

```json
{
  "projection": {
    "batch": "plan",
    "groups": "events",
    "items": "items",
    "publication": "published_in",
    "sequence": "seq",
    "node": "node",
    "stage": "kind",
    "id": "id",
    "target": "for",
    "title": "label",
    "owner": "owner",
    "reason": "reason",
    "states": {
      "idle": [
        "unassigned"
      ],
      "inProgress": [
        "claimed",
        "adopted",
        "dispatched",
        "received",
        "submitted",
        "integrated",
        "rejected",
        "accepted"
      ],
      "completed": [
        "return_verified"
      ],
      "hold": [
        "hold"
      ],
      "lift": [
        "lifted"
      ],
      "label": [
        "display"
      ],
      "ignore": [
        "amend",
        "permit_correction",
        "review_route"
      ],
      "transfer": [
        "transferred"
      ]
    }
  }
}
```

- 路径与分支不是格式字段。工具请求把 `checkout: {branch, read}` 与 `source`、`projection` 并列。指定 `working-tree` 使用实际检出，含未提交及未跟踪文件；`git` 读取指定本地分支的固定提交，不切分支、不拉远端。两者都要求本地 Git 提交，认工作区内的主树或真实登记的工作树。未选分支保留原文件读取方式。
- `batch`、`groups` 从文档读取，`publication`、`items` 从各组读取，其余从单条事件读取，支持点分字段路径。字段可改名，不写代码。支持裸 YAML、严格 JSON、Markdown 指定二级标题下的单一围栏。组号及全局序号从 1 连续，按其升序归并；组数为修订。事件标识唯一。阶段集合不可重叠，不认识的事件拒绝而非忽略。
- `label` 只改标题；`transfer` 不重算开工。`hold` 按节点和事件 ID 暂停，`lift` 的 `target` 只解除一条。完成与仍有效的暂停冲突则拒绝。仅 `display` 的行未知。原件有效但覆盖不全时显示已知数和未知项，T 未知，不以相减推算未开始。观察不代表可派工或技术签收。
- 「核对绑定」检查参数；可点「预览原件」只读计算覆盖。确认时若预览内容变化，重新核对。旧调度绑定请先点「准备转为分组日志」，必须先预览原件和规则再确认。工具转换同一来源用 `upgrade:{source,revision}`，先 `preview`，核对规则版本后在 `map` 顶层用返回的 `pin` 填 `previewPin`。工具不返回业务统计，重启后未确认的预览需重做。保留旧修订和稳定节点，不允许其他会话仍绑定相同原件时换解释，不用解绑重置水位。
- 映射只读数据，不接受脚本。各来源的解析和归并在共享工作线程池按负载调度。工作区、分支、原文或权限有疑点时，不拿旧进度补空。

Select one authorized source. In the UI use the grouped-log example or the format above; provide the checkout separately. `working-tree` includes local edits; `git` reads a pinned local commit without switching branches. The tool takes `checkout:{branch,read}` beside `source` and `projection`. Fields can use dotted paths relative to the document, publication or item. Ascending contiguous group and event numbers start at one. Labels are not phases. A transfer keeps the stage, and a lift cancels only its referenced hold. Explicit release is completion. Partial coverage shows known counts and unknown entries, not a fabricated T. Preview reads the file without writing and pins confirmation. Converting a legacy reference requires a preview and explicit confirmation (`preview` then `map` with `previewPin`), at the same source and revision with no competing binding. No scripts or linked documents run.

<a id="delivery-format"></a>
### 交付示例 / Delivery example

**单文件。** 任意合规 `.md` 文件沿用下例唯一二级标题和围栏；`.yaml` / `.yml` 使用同样的数据，无需标题或围栏，格式 JSON 省略 `section` 或设为 `root`。打开来源会显示整份文件。

**旧版兼容：只看调度。** 单独绑定计划控制册时，在交付映射中填入其 `plan` 作为批次，使用裸 YAML 和 `{"mode":"control"}`。只支持 `delivery-reference/1` 的 P 册，发布组倒排，组内事件按序；组数是观察修订。已有普通交付来源不能混用。只读已知调度，不代表验收、完成率或 T，不要求另写总览。允许滞后，以原件为准。

**One file.** Use a named section and fence in any allowed `.md` file. For `.yaml` or `.yml` read the whole mapping, omitting `section` or setting it to `root`. Opening the source shows the entire document. To view dispatch only, bind one plain YAML `delivery-reference/1` P journal, use its plan as batch and `{"mode":"control"}` as the format. Newest groups come first; the group count is the observed revision. Do not mix with ordinary mappings. This may lag and never supplies acceptance, completion or T.

**只读一册的例子 / One-source example.** GW1 只绑定 `control.yaml`。不因其中有路径就读取其他角色原件或旧册，不增设进度文件。`display` 只有标题；`current` 只说明来源可读。不要把未见阶段的节点当作未开始或已完成。普通映射中若以 `return_verified` 为完成，`accepted` 仍在办。

For GW1, bind only `control.yaml`. Do not follow links to other roles’ originals or a legacy ledger, or create a progress file. A `display` event gives a title; `current` only confirms readability. Missing stages are neither idle nor complete. In an ordinary mapping that completes at `return_verified`, `accepted` is still in progress.

「交付」：工作流 ID / **Workflow ID** `flow`，批次 / **Batch** `B07`，相对路径 / **Relative path** `plans/B07/delivery.md`。格式声明 / **Format JSON**:

```json
{
  "section": "delivery", "rows": "nodes", "key": ["batch", "node"], "revision": "revision",
  "display": {"title": "title", "stage": "events[].kind", "owner": "events[].owner", "reason": "events[].reason"},
  "occupancy": {
    "idle": ["unassigned"], "acquire": ["claimed"],
    "retain": ["dispatched", "transferred", "submitted", "accepted"],
    "overlay": ["hold", "lifted"], "release": ["return_verified"]
  },
  "pause": {"start": ["hold"], "end": ["lifted"], "ref": "ref", "target": "event_ref"}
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

在 Markdown 原件的唯一指定二级标题下放一个 YAML 或 JSON 围栏。`key` 先取文档批次，再取行内节点；默认柄 `B07/D01`，可用 `handles` 保留既定身份。`display` 读字段或一个扁平事件序列。按项目把阶段分到互斥的 `occupancy` 类别；`pause` 声明暂停与解除事件及关联键。不同暂停用不同引用，解除只指向仍生效的那一项。 新绑定只在事件流的 `occupancy.overlay` 同时列出 `hold` 和 `lifted` 时默认采用这对事件（`ref` / `event_ref`）。改名需显式声明 `pause`。单字段把 `hold` 列入 `retain` 或 `idle` 后还须指定 `pause: {start: ["hold"], end: []}` 才视为暂停。

**界面预期：T 0、阻塞 2，不重复显示进行中。** D01 只解除了 A，仍有 B；D02 未认领。二者均不占 T。要等名额再恢复时，保持有效暂停直到批准继续。暂停不解除责任。S 统计原生运行；`S 8+5+?2/20` 表示直属 8、更深 5、深度未知 2，总共 15。分母是参考值，不是硬限制。悬停、聚焦或点开 S/T 查组成，点 T 查进行中节点；点阻塞查原因，点文档查来源。

Use one YAML or JSON fence under the unique named level-two heading in the Markdown source. `key` selects the document batch and row node. The default handle is `B07/D01`; `handles` can retain existing identities. `display` selects literal fields or a flat event stream. Use disjoint `occupancy` classes and declare pause events and reference keys in `pause`. Give each hold its own reference and lift only an active hold. For new bindings only an event stream declaring both `hold` and `lifted` in `occupancy.overlay` defaults to that pair (`ref` / `event_ref`). Declare `pause` for renamed events. For a single field, list `hold` in `retain` or `idle` and specify `pause: {start: ["hold"], end: []}` to treat it as paused.

**Expected UI: T 0, 2 blocked, no duplicate Active count.** D01 still has pause B. D02 is unclaimed. Neither counts towards T. Keep an effective pause while waiting for permission and room to resume; a pause does not end ownership. S observes native runs: `S 8+5+?2/20` means 8 direct, 5 deeper and 2 of unknown depth, 15 total. Denominators are targets, not limits. Hover, focus or open S/T for details. Select T for active nodes, Blocked for reasons and the document icon for sources.

**Agent 只读 T 参考值。** 工作区 `windows.injectT` 默认关，按需开启后只提示用户配置的参考值。节点、占用和余量只在 GUI 展示；工具、提示和历史不提供这些派生值。Agent 直接读获权原文。轮内 T/S 调值随下一次自然请求在尾部更新，连续保存可合并，清空有说明；不重写已发前缀、不唤醒。新轮次或压缩恢复只取当前值。

**Agents receive only the T target** when opted in per workspace (`windows.injectT`, off by default). Read the authorized document directly. Derived node status, occupancy and availability are UI-only, not tool, prompt or history output. Mid-turn T/S edits can coalesce into a notice at the end of the next natural request, including an explicit reset. No prefix rewrite or wake-up. New turns and recovery use current values only.

<a id="decision-map"></a>
### 待你裁决 / Pending decisions

「裁决单文件」/ **Decision file**：工作流 ID / **Workflow ID** `export`，相对路径 / **Relative path** `plans/questions.yaml`。默认格式 / **Format JSON**:

```json
{}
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

- 工作区相对 `.md`、`.yaml` 或 `.yml`。可用裸 YAML 或唯一围栏；指定 `section` 时用唯一同名二级标题下的单个围栏。`rows`、`revision` 缺省分别取 `decisions`、`revision`；可在格式 JSON 中用 `{"fields":{"id":"issue"}}` 读取原文 `issue`。
- `Q-7` 只算一道待答题。甲组可先用，乙组仍待定。展开原题读背景、选项和影响，点选只插入草稿，须本人发送，右栏只读。跳过、取消、沉默和推荐都不是答复。无映射用原生提问或直接询问；来源失效时保留消息，恢复后核对，不另立题库。
- 写者核对真实消息与题面后递增文档版本，向原 `proposed.ref` 追加事件。`partial` 留下 `remaining`；明确解决用 `resolved`，带 `target`、`sourceRef`、`answer`，可加 `selectedOptionKey`。`withdrawn` 带目标和来源，撤回不是批准；`reopened` 另给新 `ref`。改题、选项或范围时保留稳定 ID，把旧行完整放入平铺 `history`，递增 `questionRevision`，以新 `proposed.ref` 开始。旧题迟件不能覆盖新题。

Use a workspace-relative `.md`, `.yaml` or `.yml` file with raw YAML or one fence. With `section`, put one fence under that unique level-two heading. `rows` defaults to `decisions`, `revision` to `revision`; use `{"fields":{"id":"issue"}}` in Format JSON to read `issue` as the ID.

Q-7 is one pending question: A can start, B remains undecided. Expand it for context, choices and impact. Choosing inserts a draft; send it yourself. The sidebar is read-only. Skipping, cancellation, silence and recommendations are not answers. Without a mapping, ask directly. If a bound source fails, keep messages for reconciliation, not a new ledger.

The writer checks the actual message against the question, increments the document revision and appends to the original proposal. `partial` keeps `remaining`; `resolved` requires `target`, `sourceRef` and `answer`, optionally `selectedOptionKey`. Withdrawal (`withdrawn`) needs target and source and is not approval; `reopened` also needs a fresh `ref`. For a changed question, option or scope, keep the ID and complete prior rows in flat `history`, increment `questionRevision` and start a fresh proposal reference. Do not apply late answers to a new version.

<a id="decision-collection"></a>
### 权威树的一题一档 / Decision collection

可改选「裁决集合」，使用指定写者的专用目录。例：工作流 ID `reports`、相对路径 `docs/decisions`、集合 ID `pilot`、检出分支 `main`。目录须存在；先核对真实分支，不照抄示例。

Alternatively choose **Decision collection** for a dedicated directory in the writer’s checkout. Example: **Workflow ID** `reports`, **Relative path** `docs/decisions`, **Collection ID** `pilot`, **Checked-out branch** `main`. Verify the actual directory and branch first. **Format JSON**:

```json
{"collection":{"layout":"monthly","prefix":"DEC","extension":"yaml"}}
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
- 每页 10 道待答题。来源所示修订是集合观察修订，不是单题文件修订。换树前见[交接说明](MIGRATION.md#document-handoff)。
- Only pending collection questions appear, ten per page. Source status shows the collection observation revision, not a member file revision. See [handoff](MIGRATION.md#document-handoff) before moving the source.

**读取边界 / Limits.** 每集合 / per collection: 512 months, 100,000 files (excluding month directories), 1 MiB/file, 128 MiB total, 4,096 pending files up to 16 MiB combined. 读取不完整、超过限制或监听失效时核源，不靠旧计数派工。Watches are hints, not a cross-file transaction. Recheck the source in Document mappings after external changes.

- 集合根必须互不包含，不得再把某月设为另一集合。显式核对、交接或采用前完整读取；仅模型自然续步可以在同一授权和连续目录观察下分批恢复，中间结果不作完整计数。失去覆盖就重核，撤权、退出或闲置释放目录与索引。
- Collection roots may not overlap, even through a second binding to a month. Explicit verification, handoff and adoption require a full read. A model step can resume a bounded pass only under continuous authorized observation. Partial progress is not a count. Revocation, disposal and idle expiry discard the corresponding index.

<a id="recommendation"></a>
### 推荐支持预授权 / Recommendation support

获权用户只能为已打开的普通主会话开启新授权，入口在「待你裁决」详情或设置 →「裁决与授权 → 推荐支持预授权」。在设置中选 Team 或子会话，只能按原权查看或关闭所属主会话的已有授权。先核对主会话 ID、实例和服务端有效状态；选中会话不会转移权限。默认关闭，12 小时只是预选；可限时或持续至关闭。刷新不续期，浏览或绑定不发凭据，授权不自动采用。上面的两道题均已有部分答复，不能追认。

An authorized user can enable support only for an open ordinary main session. Use pending decision details or **Settings → Decisions & authorization → Recommendation preauthorization**. Selecting a Team or child session in settings only lets authorized users inspect or disable the owning main session’s existing grant. Verify the main session ID, instance and effective server status. Selection does not transfer rights. It starts off. Twelve hours is a suggested duration, not a grant. Choose a fixed duration or until disabled. Refresh does not renew; viewing or binding issues no credentials. Neither partly answered example qualifies.

### 按需查看工具说明

获权主会话用 `workflows_recommendation`，不传 `kind`。`{"request":{"action":"help"}}` 只看契约，不给当前数据或授权。例：预授权有效时，新题 Q-8 明确且唯一推荐 A。

Use `workflows_recommendation` in the authorized main session. Omit `kind`. `{"request":{"action":"help"}}` describes the contract, not current data or rights. Suppose a new Q-8 uniquely recommends A during a valid grant.

1. **提题前**调用 `{"request":{"action":"prepare"}}`。按 `workflowId` 核 `recommendations`；逐页将 `next` 原样用作 `request` 直到 `null`，换版重查。保留同一项的 `challenge`、`policyEpochId`、`policyRevision`。不返回题单、绑定管理或全量配置。
2. 指定写者将该 `challenge` 放在新题首个 `proposed` 事件。单文件须是紧接的下一修订；集合须在下一观察修订首次出现，成员文件修订为 1。只考虑面向用户、首版无历史、仅含提议、仍待答的题。先核真人答复和未决范围；用户已答 B 则按 B 处理。须本人确认、缺证、冲突、失效、关闭或过期均不新采用；有必要只问仍缺的部分。
3. 逐题提交 `request`：`action: "adopt"`、新 `operationId`、`workflowId`、`decisionId`、`questionRevision`、`documentRevision`、`optionKey` 和原三项凭据。单文件填含新题的文档修订，集合填成员文件修订。只以 `status: "adopted"` 对应的 `receipt` 为准；结局不明仅按原号原参核回执。回放不能授权新题。指定写者核题面、版本及回执后记回原件；回执本身不关题，不是人工答复、施工、提交或发布许可。

发放凭据后，主会话有新的真人输入提交到 DSH（含入队）即使原文未更新也要重新核对，旧凭据不能用于新采用。以提交存储操作前最后一次核验为界；原生日志与插件写入不具备共同事务。草稿、未提交输入、其他会话及此后到达的消息仍由写者核对。

1. **Before proposing**, send `{"request":{"action":"prepare"}}`. Match `recommendations` by `workflowId`. Use each `next` unchanged as `request` until `null`; restart on version change. Keep that entry’s `challenge`, `policyEpochId` and `policyRevision`. This is not a question list, mapping manager or policy reader.
2. The writer includes that `challenge` on the first `proposed` event in the next consecutive document revision or, for a collection, the next observation with a new file at revision 1. Check the original and human input first. Only a new pending question addressed to the user, first version, no history and only a proposal can qualify. An actual B beats A. Never adopt on personal confirmation, missing proof, conflict, invalidation, withdrawal or expiry. Ask only about unresolved points.
3. For each eligible question send `action: "adopt"` in `request` with a fresh `operationId`, `workflowId`, `decisionId`, `questionRevision`, `documentRevision` (single document or member file), `optionKey` and those three credentials. Require `status: "adopted"` and the matching `receipt`. For an uncertain result check only with identical arguments and ID. Replay cannot authorize a new question. The writer verifies the question, version and receipt, then records it in the original. The receipt does not itself close a question, represent a human reply or authorize implementation, commit or release.

New human input committed to the owner session (including queued input) invalidates the prior challenge for new adoptions even if the document is unchanged. The last check precedes the storage request; the native log and plugin write are not one transaction. The writer must check drafts, uncommitted input, other conversations and later arrivals separately.

<a id="session-delivery"></a>
## 普通主会话：收件箱与授权

**当前收件箱**：核对工作区、已保存配置及来源。保存后动态生效，无需重启。选「查看主会话」可就地看所选会话的新件投递方式，包括撤权等未接管原因；选择只是查看，不会改变授权。未选时只看工作区。若其他页面改过设置，点工作区旁的「重读」核对最新配置。

**只想让某个工作区先收短通知？** 在 Web 插件设置中打开「收件与回流」→「收件路由」→「由 Workflows 接管收件箱」。无需先建或选择主会话，也不必切换 Skill 加载器。

1. 核对工作区。**全局默认**初始为「关」。只给甲开启时，把甲的「工作区设置」选为「开」，点「保存工作区设置」。乙选「继承全局」会跟随后续全局变更；要让乙始终走原生，显式选「关」。恢复继承只移除该工作区覆盖。改全局要另点「保存全局默认」。
2. 看保存后的**配置、来源和投递说明**。全局与工作区分开保存，但共用收件箱修订。断线、只读、设置不可用或保存未确认时，核对连接、工作区和插件版本，点「重读」再决定是否重改。模型不能设置收件箱或会话授权。
3. **已保存不等于已接管。** 需要普通主会话、协作与协作观测权限、本步可用的 `workflows_inbox` 和实际收件读办权限。Team、协作关闭、归属不明或权限不足走原生。用「查看主会话」核对新件投递方式，最终以投递时核权和原件为准。

未配置交付策略或会话例外时，开启接管只默认授予合格主会话的协调者读取和处置**本会话直属回件**的权限。以接收主会话核实的控制工作区为准，不随浏览器页签或工作树切换。新主会话沿用设置，已有主会话从下一安全边界起切换新件；已在途的消息不改道，旧信不重投。同区主会话不共享信箱。已有明确会话授权优先，拒绝或撤权不会被开关覆盖。

### 收到通知后怎么查

- **关时走原生。** 开启后，只有能核实来源、持久取回原件且本步可查的直属消息和宿主结算，才以短通知代替模型首次收到的全文。发信、回执、唤醒、取消、退回和结算仍归 DSH。通知不是新原件，用户输入、停令和异常不由它代替。
- **右栏 → 未结回件**（本人须有「查看原文」权）：看每件的「短通知」「原生投递」或交接待核提示。「同一发送者相邻」方便连读；切到「按全局接收序号」还原先后。例如 #101 甲发信、#102 乙发信、#103 甲结算：#101 和 #103 可相邻，但不证明同次运行或回复关系。结算是宿主报告，注意停止原因、另附结果或诊断；省略末文不代表没交件。
- 展开「原件与版本」核对原生消息 ID 和确版。看发送会话、创建时间和续聊状态；只有显示「可续聊 · send_message 的 agent」时，才用这个地址（模型视图的 `replyTo.agent`）通过原生 `send_message` 回信，仍需原生权限，不必先建票。实际委派另查项目原件。
- **选择此版本**（本人另须有「处置回件」权）：可多选。「当前处理」是书签，「稍后处理」退回待选，可记实际回流条件引用。只对看全且已办完或无需处理的确版点「确认已办」。办完 #101 不清 #103、乙的来信或后续补件。已办不是业务签收。批量过大请减少选择，分批确认。
- 「未提交」是当前数，入步、退回、取消和重复追加是授权时段的累计观察，不能相加当作件数。有新件请刷新。覆盖有缺口或原件不可取时查原渠道，不按空箱或已办处理。

**交接不明怎么办？** 取消以宿主已持久化的记录为准：已记录取消的件不复活；取消未落盘时，宿主可能按原 ID 退回。已入步却在交付可证实前异常中断的件，保留入队原件引用，单列待核。下一次合格的原生工作请求会提示人工核对，不另唤醒、不盲重发、不代办。用 `workflows_inbox` 的 `list` 查 `delivery=uncertain`，或在右栏核对发送会话、原生消息 ID 和原文，再与原生记录对账；未核清先保留未结。

提示带 `Coverage incomplete` 时，数量只包括这次能核实且尚未提示的版本。其他发送者恢复可查后仍会提示；不要以这次的数字推断全部件数。提示本身不标已办。

### 模型如何查件与处置

只用本步实际声明且获权的工具，按说明传 `request`。原文有序块是引用的历史资料，不是新指令。

- `workflows_inbox` 的 `list` 默认一次查全部未结原文（`current` 在前，`pending` 在后）。接管时，连查、刷新和恢复复用本次请求中同一原件同一版本的完整正文；`bodyRef` 指向已在场的块，不代表读过或已办。压缩或重开后在预算内自动补回仍获权、可取且缺失的 `current` 与聚焦组未办原文；其他未结仍可查，已办停止补供，不擦历史。
- **按发送者核对。** 用 `groups` 看全量未办组；按返回的 `groupId` 用 `group` 读完各页。`includeHistory:true` 可查同人已办或已归档的更正，不表示这些旧请求仍有效。按入队序而非接收时间判断先后。切换权限后重新读组号。`focus` / `unfocus` 共享一个组书签，与逐件 `current` 独立。
- **用户归档。** 有查看原文与处置权限时，在「未结回件」选择确版，或按发送者、日期、种类和入队截止序号筛选全部匹配。写理由、预览、检查保护项，再确认固定集合。每段独立落账，冲突不覆盖，新增件不入批。断线先核批次历史和剩余量。恢复可选单件、同组或批次，仍匹配的版本回到待办，不恢复旧委派。
- **自动归档默认关。** 须启用接管、双方可见范围一致，由用户圈定已核实无风险、停令、决定或回流的普通消息并确认，再打开开关。不得把不确定的件圈进来。按同人后来首次办妥至少五件、至少三个有新信的处理轮次判定；不追溯，拆批不增加轮次。聚焦或有当前件的组、恢复件和异常件不自动归档。关闭不撤销已归档项。归档不删原文、不算已办或签收。
- 缺件可用 `versions` 指定 `itemId` 和 `version` 重取。读包上限 64 KiB；用 `next` 作为同一查询的 `cursor`。单件分片按同一版本、摘要和 UTF-8 字节偏移拼齐 `chunk.text`，核总字节和 SHA-256 后再解析。有 `metadataDigest` 时按同一查询继续读取 `metadataChunk.text`，用独立偏移和摘要拼齐另附的结算摘要。按 `arrivalSeq`（缺省取 `seq`）及同批 `arrivalIndex` 还原全局顺序，不能用展示位置代替版本。超过容量、宿主剪枝或 PTC 只展示节选都不能算看全。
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
- 空步仍核权限、路由和中断；关闭接管不删除旧件。遇到新申领、交接存疑、目录或版本不明时仍会核查完整来源。`done` 退出自动恢复，不抹掉聊天或原始日志。
- 不需要定期重启或清空收件箱。分清工作区设置、插件包是否启用、下次启动的 Skill 加载器三件事。整包是否需重启以 DSH 管理器的应用回执为准。

### 收件策略与会话授权

**先核旧证据。** 已有权限的用户可在普通主会话右栏「协作 → 旧交付证据」按已知工作流 ID 和任务标识查旧记录。不能据此派工、换手或报告。改授权前先按原权保全，旧事实权不能新授。

1. 「收件与回流 → 收件策略」选择全局默认或工作区。核对启用状态、本人和协调者的原文读取及处置权限，处置须先允许读取。整组保存，恢复继承才跟随上级；包括明确关闭在内的独立选择需单独保存。
2. 「会话授权」中核对所选主会话和实际协调者，按需单独保存或恢复继承。有效授权关闭或协调者缺少读、办任一项，均不接管。接管不自动授权操作员或成员。收件提示 L1 仅在接管生效、协调者可读可办且无新件的续步提示，不另唤醒；L0 不提示，不影响路由。预设和模型不能代授。
3. 收件路由、策略、会话授权各自保存，退出或换目标前核回执。断线、冲突或结果不明时重读实际来源，不重放旧草稿。保存不补授历史；切换以接收端核权和入队边界为准。接回旧件前先保存启用状态和操作员原文权限，仅使用同一接收会话已核未结的原生 `messageId`，不猜 ID。

**切回原生**：把目标工作区设「关」并保存。新件按切换边界回到原生；原有会话跟踪权限不因此取消，已接管未结件在原权限下仍可找回。要撤回读权请另改生效的交付策略，并检查下级覆盖和会话例外；撤权后不能用旧游标或自动补供继续取文。单宿主写，交付域不另存来信正文，关闭不抹去原生日志、既有工具结果或已准入请求。见[迁移与回退](MIGRATION.md)。

Check **Collaboration → Legacy delivery evidence** under the original access before changing grants. Use a known workflow and task ID, not a roster. Old evidence access cannot be granted anew. **Inbox & follow-up** keeps routing, policy and session grants separate. Verify each save. Recheck the effective source on conflict. A session override wins; restoring inheritance follows the parent again. L1 inbox reminders apply only on continuation steps without new mail during active takeover. L0 suppresses reminders, not delivery. Takeover requires coordinator access to read and act on originals and cannot retroactively grant access. Turning routing off returns new arrivals to native delivery; revoke read rights separately.

## 先选工作区，再决定要启用什么

0.16.0 的「Skill 加载器」按 Web 配置档单独保存，重启后核对当前实现；「Skill 加载 → 允许持久化加载」按全局或工作区保存，缺省允许，不要求开启协作。只关闭持久化使受影响用途失效。原生与接管模式都应对 `skill` 和 `workflows_skill_use` 同时配置权限。见[加载器与退出](docs/workflow-guide.md#temporary-uses)。

用户在设置中核实默认值、工作区覆盖与显式关闭，检查全部变更后保存。遇修订冲突重读重建草稿，不丢弃离线工作区的覆盖；不再委托模型读写配置。

在顶部选择配置编辑范围，到「概览」核对总闸和工作区协作开关。「本工作区插件总开关」同时控制本插件的 Skills 分发和协作。保持总开关开启时，两者可独立使用：

- **只用协作**：在「工作流管理」的「工作区绑定」中自定义并关闭工作流，保存工作流设置。关闭会同时移除附加包，不关闭协作。再打开「协作管理总闸（全局）」和「本工作区协作管理」。
- **只用 Skills**：保留工作流绑定，关闭「本工作区协作管理」。无需关闭影响所有工作区的全局协作总闸。

工作流绑定与协作策略分别保存。新会话使用新绑定；默认工作流提供 Matt Pocock 的 Skills。映射中的 `workflowId` 是原件的逻辑标识，不是 Skills 来源。当前模型工具使用 `workflows_*` 前缀。历史说明中未标注产品名的 0.4.5 至 0.24.0-alpha 系列版本号记录前身插件的演进，不是当前 DSH Workflows 的版本或安装证明。

<a id="team-project-rules"></a>
## 普通与 Team：状态不是派单 / Status is not dispatch

- 任务以项目原件为准。按实际委派用 DSH 原生派工与消息；成员、执行、交回、复验、签收及归还分别核对。未结事项不因旧入口退出而解除。
- Team 继续用宿主共享板和消息。改板不等于发信或唤醒。插件不维护关联、成员报告或 Team 专属计数；普通会话入口不向 Team 或 Lead 开放。
- 工作树由工作流和 Git 管理。使用获权的原生 `enter_worktree`、`exit_worktree`，另查规范路径、仓库、分支、提交、实际使用和保管。名称与退出都不是清退许可或删除证据。插件不登记、探测或回放建树事件。
- 按实际委派确认职责、写区和交回对象，直接加载受托工作所需的 Skill。

Read project originals. Use native dispatch, messages and Team boards; changing a board is not notification or wake-up. There is no plugin Team link, report, counter or lead exception. Check actual delegation, returns, rechecks and acceptance separately. Use native DSH and Git for worktrees. Check path, repository, branch, commit, users and custody; a name or exit proves neither cleanup rights nor deletion.

## 通知与历史 / Notifications and history

个人提醒中可选三音上行Toast、双音Modal、上滑Pop-up或短促Bubble；四个Qvantor CC0原作者压缩预览随包提供，运行时不联网，来源和完整许可见[音频来源](<assets/notification-sounds/SOURCE.json>)及[CC0](<assets/notification-sounds/CC0-1.0.txt>)。短音型与静音间隔在1–60秒预算内有限重复，不time-stretch。老偏好缺选择时默认Toast，声音仍默认关闭；明确试听才尝试解锁，浏览器/OS/后台策略仍可能阻止听见，错误状态始终可见。偏好仅本浏览器，不改变业务策略。

<a id="6-工具与实际权限"></a>
### 工具与实际权限 / Tool access

模型工具声明不授予权限。用户在「数据与历史」按权分页、核详情与覆盖。历史副本不等于源旧版本、当前记录或原生对话。没有新的上下文选择；旧保护仍有效，已清理内容不补录。删除前明确获权、核对象和修订、保全原证；中断先查原回执。不为升级清库。「交付监督记录」只供按原权追溯，不再采集活动、自动检查或发起监督模型请求。

Tool visibility is not a grant. Authorized users can page through **Data & history** and check details. Copies, old source versions, current state and native chats are distinct. No new context selection; old protections remain. Deleted data is not backfilled. Cleanup requires explicit authority, exact targets and revisions, and prior preservation of originals. Check prior receipts after interruptions. Do not purge to upgrade. **Delivery supervision history** remains restricted; there is no new activity collection, automated supervision check or supervision model call.
