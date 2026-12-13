# Bounded UI summaries and observation scheduling

> **Current alpha.13 follow-up:** [Reading continuity and UI read performance](<SUMMARY_READING_PERFORMANCE.md>) keeps the selected reading position through a classified interruption without replaying an unproved body, splits collapsed input progress from complete history, and preserves the existing permission and freshness deadlines. The release/installation scope in this page describes earlier batches.

> **Separate accepted design, not yet implemented (2026-11-04):** [Bounded model-tool outputs](<BOUNDED_TOOL_OUTPUTS.md>) fixes plugin-owned typed results before they reach Host logging/spill. This UI summary seam is not a complete model read and must not replace obligations, source facts or the consumption durability frontier. Neither design requires unrelated DSH patches.

## Accepted scope

The follow-up optimization separates mounted list decorations and display-policy gates from full instrument detail. It changes repository source and isolated mechanical tests only; it does not install a package, modify a running SDK/Profile, restart a service, rewrite vendored Skills, change channels/provider precedence, delete business history or replace model consumption.

## Public read seam

The existing authenticated Remote namespace adds readSummaries(request, signal?). A request has 1–32 unique selected session IDs and optional opaque SHA-256 versions, never principals, owner IDs, assignments or read grants. Results are individually current (small summary + version), unchanged (matching version) or unavailable (mechanical reason). One response is bounded to 256 KiB. The strict codec and cancellation channel are shared by Host and Client; signals never become JSON fields.

Each small summary contains authenticated caller/instance identity, effective display-policy/gate fields, business and viewer revisions, counting scope and pending-user-decision count, plus health only for the fields actually returned. Unknown records are null with an explicit records-unknown reason, not zero. This model does not contain native S counts, resource/worktree facts, histories, changes, decision text, status dictionaries or complete policy grants, so it does not claim to certify those domains.

Every item rechecks current access and retained session association, without ensure/register or cold Agent activation. Assigned children retain the same all-related-tickets/creator-only filtering as full records. Hidden/read/focus preferences and management OFF do not remove obligations. A version includes mount identity, actual principal/session/instance, current scope fingerprint, source/viewer revisions, effective policy and returned health. It is only a transfer hint: a known version never skips authorization, source-health checks or revocation ordering.

## Source and ordering

SessionInstruments.readSummary uses the existing validated source document and a separate immutable-document current-only decision index; it does not call full read/snapshot or construct histories then trim them. The derived index contains only fields required for counting and authorization. It has no separate persistence table, new durable format or eventual-consistency gap; CAS failures cannot publish an uncommitted index. Current rows and creator identity survive checkpoint/selected source-history cleanup.

Cold source/domain hydrate and complete source validation still have history-dependent cost under the existing storage contract. The optimization removes repeated full history projections/clones from hot summary work and full Runtime aggregation/serialization from the list path; it does not claim cold loading is O(1).

Summary items participate in the existing OrderedEffects permission barrier. Items yield between bounded batch members rather than holding the queue for the complete batch. They do not run resource/Git inspection, windows/native count work, worktree replay, history capture or notification acknowledgement, and do not register fake consumption commits. Model preStep/postExecute retain their full fixed durability frontier and original permission/CAS ordering. Any owner-scoped invalidation must retain a global policy/grant barrier; queue isolation is accepted only with measured evidence and a proof of revocation ordering, not indiscriminate Promise.all.

## Client lifecycle

**alpha.9 refinement:** an elapsed deadline cannot be bypassed by promise-vs-timer ordering. A previously ready result waiting for a physical slot also loses its current status when its confirmation deadline expires. Keep the physical concurrency cap until the actual transport settles; a single scheduler handles due and expiry work. Combined full/summary surfaces recheck the same reading identity for rendering and actions; a currently verified positive small summary may show neutral pending UI without reusing a previous lease display vote or business data.

One scheduler manages the mounted held session set, batches at most 32 IDs with at most two in-flight batches and one shared timer. Same-session holders share a result; each item has its own generation fence plus a hold-lifetime epoch. Continuously held refreshes may invalidate their earlier ready value on genuine error/deadline; after last release and reacquisition, old-lifetime failures and deadlines cannot publish an error or impose backoff on the new holder cohort. Releasing one item cannot cancel transport still required by another item; the last generation-matching held member becoming irrelevant (including refresh supersession), the last relevant holder, or plugin teardown cancels it. A noncooperative aborted transport still occupies its physical flight slot until settlement; its deadline marks every still-held attached entry unknown even if a refresh has advanced that entry’s generation. Unchanged is accepted only with the matching locally held value/version. Missing/duplicate/foreign rows, unavailable status, malformed data and transport errors become unknown, never zero or stale-current facts.

Hidden documents back off to at least 30 seconds; repeated errors back off exponentially with a bounded delay; becoming visible schedules a single recovery refresh. Saved-policy refresh/foreground recovery must still discover display enablement made by another client. A mounted row is not proof of viewport visibility: the public native slot only exposes its selected session ID, so no host DOM query or fabricated visibility guarantee is added.

Badge and SourceCard annotation use the small read model. Header/input use it as an outer display gate, and mount a full-observation child only while that presentation is enabled. Visible header/input retain their existing complete content and accessible text. Details and explicitly selected settings inspection continue to use full snapshots. Full-observer cache entries are protected by holders/subscriptions and reclaimed by bounded idle LRU/TTL without invalidating live references or introducing multiple active observers for one session. This TTL applies to transient UI memory only, never business records or historical retention.

### Input summary first-paint and policy verification

- Once the lightweight result positively verifies the current Session’s collaboration and input-display permission, the input seat shows a noninteractive loading state while the first full read is pending. It renders no counts, business text, or actions before the matching full result. An unverified lightweight read, explicit OFF/hidden, mismatched identity, or a first full failure does not acquire display permission. Existing handling for a recovered/failed full read after a prior authorized render is unchanged.
- If the mounted Host cannot obtain its current policy proof for a summary member, that is unavailable, not a verified OFF state. Retry this member once from the beginning through the same authorization and FIFO, after releasing the first attempt’s turn, with the same call signal and no change to the client deadline. Never retry a verified OFF, identity/workspace mismatch or access denial on this path. After the bounded retry, missing proof still suppresses presentation. No old allow, body, count, or neutral UI is replayed after the lightweight gate fails.

The isolated repair does not change the [workspace silence and authority rules](<WORKSPACE_SILENT_MODE.md>), scheduler cadence, Remote wire shape, model consumption, artifacts already installed in the live Profile, or the running Web service. First-paint improvement is not proof of a specific cold-source or network latency in the live Session.

<a id="input-summary-warm-recovery"></a>

### 输入框上方「协作进度摘要」：热态续期与阅读身份换代（2026-12-03）

**诊断基线。** 现场报告是「输入框还在，已显示的摘要频繁消失，几秒后恢复」，不是首次打开慢。以下为插件 `v0.24.0-alpha.9`、DSH `0.2.3-alpha.3` 的隔离对照；没有登录态页面的插槽、RPC 与呈现时间线，不能据此认定现场原因、频率或耗时。浏览器摘要读取也不是模型的 `consumption-timeout`。本批实施状态及制品证据以[验收记录](<VERIFICATION.md>)为准。

**先分清消失的是哪一层。** 原生输入框和 `conversation.input.dock` 是并列位置。即使宿主没有卸载插槽，插件也能单独撤下摘要：`readSummaries` 验证当前 Session 的协作及输入区显示许可；缺少这份证明时，外层连加载壳都不画。`readSession` 才提供 T/S、票和裁决等完整内容。若轻量许可仍有效、同一阅读身份此前已正常显示，仅完整读取失败则留下无正文、计数和操作的恢复壳；首次完整读取等待时可显示加载壳，首次已失败则不能靠这次失败取得显示许可。隔离注册项中连续三次轻量读取失败再恢复，每次均观察到摘要消失再出现，夹具输入节点、草稿和焦点未变。[两层读取的对照](<../tests/client-ui-refresh.test.mjs>)；[既有首屏与身份测试](<../tests/client-recovery-native.test.mjs>)。

**路径一：成功的 `unchanged` 也可能让摘要多空一轮。** 前台健康状态下，旧摘要的确认期限从上次确认起算（5 秒刷新间隔 + 10 秒）；新请求的 10 秒期限从真正发出起算。`current` 带可独立验证的轻量摘要，`unchanged` 只有版本，不能代替已失效的正文。[alpha.9 调度与回包接纳](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0c6ea3d58c6de9a922a7680d023cf1142537159b/src/client.ts#L397-L459)。

| 相对时间（虚拟时钟） | alpha.9 的隔离结果 |
|---|---|
| 0 → 5 → 8 秒 | 身份、权限和数据不变。0 秒确认；5 秒应刷新；8 秒才发出带原版本的请求。 |
| 15 秒 | 旧确认到期，撤下摘要并清除版本。即使新请求还在途，也不能继续显示旧数据。 |
| 15.2 秒 | 请求只用了 7.2 秒，合法返回 `unchanged`；本地已无有效基线，alpha.9 按读取失败退避。 |
| 20.2 秒 | 下一次不带版本的轻量请求取得 `current`，摘要恢复。应消除的是额外 5 秒，不是第 15 秒的安全失效。 |

对照：同一时序下 alpha.8 未撤下旧确认，不作为回滚目标。alpha.9 在 14.9 秒收到匹配的 `unchanged` 没有空窗；在 15.2 秒收到 `current` 则当场恢复。65 个已热会话、两批各占一槽时，排在后面的会话也能走出上述时序，全程无需制造传输失败。Host 逐项核权、整批返回；[完整读取阻塞轻量读取的 FIFO 对照](<../tests/summary-performance.test.mjs>)证明排队可以发生，不证明现场有 65 行或某个慢源。

**路径二：同一 Session 的两路读取可能暂时属于不同读者。** 轻量摘要先核验了新身份 B，另一个持有者却让完整结果仍为 `ready(A)`。A 不可展示，也不是“正在为 B 加载”，所以整区可以为空，直至下一次匹配的完整读取。隔离对照中，普通业务修订保持显示；只换实际读者则撤下摘要，重新读取匹配结果后恢复。读者比较的是 Session、仪器实例／owner、工作区和实际 caller；普通计数、对象字段顺序或新的注入回调都不是换人。反过来完整结果先换身份也不能越过旧轻量许可。切回前台会刷新轻量摘要，但不保证完整读取的定时器同步触发。[身份比较](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0c6ea3d58c6de9a922a7680d023cf1142537159b/src/client.ts#L1023-L1028)；[完整读取与加载壳判定](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0c6ea3d58c6de9a922a7680d023cf1142537159b/src/client.ts#L1111-L1129)。

**优化方向（不改变 Remote 协议）：缺哪种结果，只补哪一次读。**

1. **缺有效轻量基线，补轻量 `current`。** 当前输入席位延迟出队、旧确认不足以覆盖本次请求预算时，直接省略版本提示。若已发出条件请求，只有同一持有期、同一代次、未过本次请求截止且版本确实匹配，只因本地确认到期而无法采用 `unchanged` 时，才合并安排一次无版本轻量重读；不等普通失败退避，不由多席位重复发起。不复活旧数据，也不把错版本、真超时、传输错误、不可用、撤权或取消当作这类补读。补读仍失败则回到正常错误处理，不循环。完整预算是保守判定：即使只比正常出队点晚 1 ms，前台输入也可能收一份有正文的小摘要，而不是短版本回执。代价限于前台输入 Session；普通列表保留条件读取，不靠增加确认宽限来换取字节节省。
2. **当前输入席位优先，但不增加物理请求上限。** 在客户端组批前给已挂载的输入席位单会话或小批的机会，不让正在使用的会话必须等同批列表慢成员。保持同会话共享、列表公平、每批最多 32 个会话、最多两个未结算批次和一个轻量调度计时器。双方都有到期项时让列表有界前进；真正换席可在当前公平轮次多优先一次，连续换席不能反复清掉未服务的列表轮次。取消不等于物理槽已释放；不因提高优先级而抢占已发请求，不越过 Host 的策略／授权写入 FIFO。
3. **缺新读者的完整结果，补一次 `readSession`。** 新轻量许可已确认但完整结果仍属 A 时，立即撤下 A 的正文、计数、选中详情及旧动作；各席位复用或合并一次对当前 Session 的完整读取，按当前域、代次、读者 B、有效范围与显示许可接纳结果。只有出队时已有匹配读者证明的在途读才可作为 B 的补读复用。完整读先拿到 B 且之后轻量确认 B 时，保留 B 并隔离仍在途的旧结果，不多发请求；不是每次票数、业务修订、重绘或前台事件都刷新完整结果。
4. **显示许可和内容可用性分别判断。** 当前轻量许可仍有效且为匹配读者实际等待读取时，可显示无内容、无按钮的中性壳。若只改变输入显示、未改变读者，输入独立进入等待；仍然获准的 Header／详情保留共享快照、DOM 与未提交答复。首次无许可、明确关闭、撤权或许可本身未知时不画占位；最后释放、域或会话改变、迟到回包均不得恢复旧内容。不能靠延长 TTL、保留旧计数或 CSS 延迟隐藏来换取“不闪”。
5. **补上两个已知的恢复等待。** 旧持有期的轻量在途请求在真正最后释放后不再占用该 Session 的新逻辑读取，但仍占物理槽到结算；新持有期不继承旧错误。完整读取在浏览器回前台时，只针对仍持有、已逾正常刷新点且没有当前读取在途的隐藏定时器合并追赶一次；不把前台恢复当成所有完整结果失效。

如需区分现场路径，应对齐插槽挂载／卸载、前后台、轻量请求出队与回包类别、确认是否过期、两路读者是否匹配及「无区域／加载／恢复／正文」的转换。只需相对时间、原因类别和代次关系，不记会话标识、凭据、草稿或业务正文，不注入模型；本记录不启用生产采集。

## Verification seams and matrix

Tests cross SessionInstruments.readSummary, RuntimeFacade.readSummaries, actual mounted Remote codecs/transport, and the actual closed Client bundle/React mount. Storage/RPC/clock gates synchronize fault and ordering cases; private implementation calls are not replacement test surfaces.

The matrix covers 0/20/150/300 mounted sessions, stable/mutating/error/recovery, visible/hidden/foreground, one/multiple clients, large history with fixed current decisions, independent owners and assigned viewers. Record RPCs, JSON bytes, unchanged reuse, current-index rebuild/history traversal evidence, queue wait versus execution and preStep delay separately. Required invariants include strict request/response bounds, no full Runtime side effects on summary reads, current authorization even on unchanged, cancellation/late-result fencing, OFF/hidden obligation retention and no source-history deletion. Mechanical fixtures are not live Web or OOM causality certification.
