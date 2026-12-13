# Team 子会话冷读：为什么在线可写，续聊却失败

**基线：插件 `0.24.0-alpha.18`（`4ce75de`），已安装 DSH `0.3.0-alpha.1`，JSONL / Session V4。** 下文 `dsh-*` 均指安装版 `@deepseek-ai` 下同名包，不代表其他版本或存储后端。

**已知样本：** 6/6 个子会话冷读失败，原生 `send_message` 报 `unavailable`。在 alpha.18 及此前的相关路径中，`agent/pre-step` 越过了写入边界：`system/message` 先于对应的 `step/start` 落盘。问题是顺序，不是空文本。样本不能推算发生率，也不能用 `unavailable` 单独诊断原因。

## 从写入到冷读

1. 基线 [Host](<../src/host.ts>) 的 `reconcileSilentReplay` 在预备步骤中调用 [stripOwnedCollaborationReplay](<../src/silent-replay.ts>)。它用 `session.append(writes)` 替换当前表面节点：去掉旧 SDK 可写系统消息，完全撤下自有内容可写空系统消息，保留部分运行上下文则写用户消息。只扫描系统和用户节点，不写 `tool/result`。
2. `dsh-agent-loop/src/agent.ts` 的 `turn` 先记 `turn/start`，再经 `preStep` 提议步号，确认进入才记 `step/start`。拒绝、取消或首步输入为空都可能没有这一步。`dsh-session-store/src/index.ts` 的 `#appendEvents` 校验表面变更；同包 `src/validation.ts` 的 `validateSessionLog` 检查结构并重放表面，均不能代替下项的生命周期检查。
3. `dsh-session-persistence-jsonl/src/format.ts` 的 `SessionLogScanner.finish` 调用 `dsh-session-format-v3-to-v4/src/validation.ts` 的 `assertReleasedV4Relationships`。虽然包名含迁移，当前 V4 也按原始事件顺序检查；后来补开步骤或再次遮盖消息都不会跳过早先的违规行。
4. `dsh-subagent/src/manager.ts` 的 `sendMessage → deliverToMember` 遇到不驻留的子代理才走 `restoreTarget → observeContinuation`。`dsh-session-query/src/observation.ts` 的 `SessionObservationReader.read` 优先读活会话，冷缓存未命中则经 `loadSource` 打开只读数据。观察失败（取消除外）会被包装为 `NOT_RESUMABLE` / `unavailable`，保留 `cause`；其他恢复异常也可能同文案。

## 哪些事件受限

以下是 `dsh-session-format-v3-to-v4/src/relationships.ts` 中 `Relationships.accept`、`requireStep`、`tool`、`dispatch` 和 `foldSurface` 的约束，不是新的故障样本。

| 事件 | 冷读要求 |
| --- | --- |
| `turn/*`、`step/*` | 轮从 1 递增，每轮步从 1 递增，不能重叠；先关步再关轮，允许零步轮。关步或关轮不能遗留未结算的工具请求。 |
| `system/message`、`developer/message`、`assistant/attempt`、`assistant/message` | 必须匹配当时已打开的轮和步；替换或空内容不豁免。开发者消息新增工具还要引用较早的 `request/header` 中唯一完整的对应定义。 |
| `user/message` | 没有通用的开步检查；替换仍须满足表面约束，`compact-checkpoint` 替换还要匹配压缩记录。不能把用户消息当空系统节点：`dsh-session/src/surface.ts` 的 `deriveEventMessage` 仍返回用户消息。 |
| `tool/call`、追加 `tool/result` | 在同一步内，先由 `assistant/message` 声明调用，按 ID、名称和参数匹配一次开始，再按 ID 结算一次；未开始只接受严格的 `TOOL_NOT_STARTED` 修复形态。结果为工具角色，`toolCallId` 与 `source.callId` 相同（`dsh-session-format-v3-to-v4/src/tool-role.ts` 的 `assertV4ToolResultMessage`）。 |
| 替换 `tool/result` | 关系检查要求开轮，不重新配对或结算。另据 `dsh-session-store/src/surface.ts` 的 `assertToolResultRewrite`，只能替换当前一个工具结果，原 `data` 中仅 `message.content` 可变，不能换步号、身份或错误状态。 |
| `request/header`、`request/context`、`tool/ptc-dispatch-start`、`tool/ptc-dispatch` | 要求开轮；PTC 另核对根、父、子调用及开始与结算的匹配，不等同于顶层工具结果。 |

所有表面替换都要定位当前连续区间，`sourceEventSeqs` 覆盖被替换节点；受保护的系统首节点只能由系统消息单独替换。

## 对照与修复边界

**合成实测：** 仅在内存向 `validateSessionLog` 和 `assertReleasedV4Relationships`（传 `KNOWN_SESSION_EVENT_TYPES`）分别送入同一组合成事件，不读取真实历史。第一步写系统首节点和用户节点后关步；在第二步开始前用空系统消息替换该用户节点，前者通过、后者报 `system/message does not match an open turn and step`。只把替换移至匹配的第二步内，两者通过。反例：步间替换工具结果时改动 `data.step`，关系检查通过，表面检查拒绝。两类检查不可互相替代；这不是完整持久化或续聊测试。

**由此划定的边界：** 预备步号不是写入许可。`dsh-agent-loop/src/agent.ts` 的 `step → prepareRequest` 在开步后、构造模型请求前触发 `agent/request`，重试可重复进入；`dsh-session-store/src/index.ts` 的 `publicationEntry` 禁止在同一受管会话的 `session/event` 发布中同步重入追加。因此不能仅凭预备步号写入、靠伪造边界补齐，或假定每步只触发一次请求。`dsh-session-data-persisted/src/index.ts` 的 `openRead` 在读取后才以 `dsh-session/src/repair.ts` 的 `interruptedTurnClosers` 在内存补齐未闭合尾部，不能改正此前的乱序。防止新写错不等于恢复旧历史。

## alpha.19 的改动和验收范围

- [Host](<../src/host.ts>) 在 `agent/pre-step` 取得 `enter` 后只登记待清理的会话、轮和步，并为过期的原生工具历史请求新序列。收到匹配的 `step/start` 后用微任务避开同步追加；在精确版本的 `prepareRequest` 等待点后续代码运行前完成。关闭步骤、结束轮次、取消或会话替换时丢弃旧提案。不写伪造的起止记录，不接入已弃用的 `agent/request`。位置替换本身使宿主的 `contentGeneration` 变化，触发请求序列重建。没有受保护系统首节点的旧表面不能安全地写空系统节点，保留该项并记格式缺口。

- [PTC 清理](<../src/silent-ptc-sdk.ts>) 区分静默、已核实直属成员和离队。旧实现连直属成员唯一的 `mattpocock_team` 也会移除，而原生 `systemUpdates` 不会为没变化的 SDK 自动补发。新逻辑保留直属成员的专用声明，旧全局声明仍撤下，离队时再清理专用声明和角色。声明不是执行凭据。

- [成员关联和报告](<../src/runtime.ts>)：协作关闭时已存在的成员可能没登记。提示组装只读，确认直属身份且获得步骤准入后才补缺、重新核权；显式 `status` 也能建立已核实的关联。模式关开会使当前报告不可见，不能仅靠回到 0 的可见报告修订拒绝旧首报。`status` 返回与关联和模式绑定的 `modeToken`，提交 `report` 时先验证它再判断幂等。旧请求需重新读取状态，不迁移存储格式。

[原生循环回归](<../tests/workspace-silent-host.test.mjs>)覆盖 native / PTC、普通切换 / 已在途切换。旧实现四条路径均被原生 V4 关系校验拒绝。修复后用隔离压缩 JSONL 落盘，关闭写端，在没有活会话的另一个上下文通过 `SessionQueryEngine.observeSession` 冷读并比较系统和用户输入。另测模拟直属子会话第二步和离队后冷读、[协作后开](<../tests/decision-interaction.test.mjs>)及[迟到报告](<../tests/ticket-closeout-dispatch.test.mjs>)。这不是生产旧日志修复，也不证明真实模型遵循或每次 `send_message` 均可用。
