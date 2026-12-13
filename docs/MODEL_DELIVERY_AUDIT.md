# 模型自动投递：超时不等于有事要告诉模型

状态：**以 alpha.8 为审查基线；所有者已批准 alpha.9 实施**。适用于已装 `v0.24.0-alpha.8`（源码 `4d5e1c3`），精确 DSH `0.2.3-alpha.3`。审查工树起点 `cab2445` 仅比标签多交付说明。新合同和交付范围见[已接受设计](DESIGN.md#model-delivery-reliability-alpha9)，旧行为保留作固定基线。其他子系统的发现与门禁见[跨模块审查](PLUGIN_RELIABILITY_AUDIT.md)。

## 1. 投诉是否成立？

- **是，而且这一次确实是新增消息。** 对指定会话仅在内存分类其原生持久事件，不打印正文、工具参数或身份：重启后同一轮先有一条仪器正文，约 **16 秒**后、下一步骤又有一条 `stale: consumption-timeout`；两条均为 `user/message` 的 `surfaceOp: append`。不是只在界面重放。重启后的第一份正文与重启前最后一份不逐字相同；不能把它也算作已证实的重复。
- **能定位到投递规则，不能定位该次读慢的内部原因。** 这段记录不包含本次 `frontier/queue/projection` 的逐会话耗时证明；没有观察到业务更新，不等于 Git、源健康、其他 owner 或 native 状态都没有变化。这里不引用生产正文／日志，不推断 provider token、命中率、CPU 或线上总体发生率。
- **上一版解决了另一半问题。** [alpha.8 契约](CONSUMPTION.md#event-driven-model-consumption)明写“第一条短告警仍立即…投递”；[既有用例](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/tests/snapshot-baseline.test.mjs#L383-L428>)甚至要求在上一条健康正文后收到第一次告警。它抑制的是告警已可见之后的短时「恢复→再失败」，不是抑制第一次无行动意义的超时。源码／制品测试全绿不等于这条产品规则合理。

### 事实链：四件事不可合并

1. **要不要重读？** 已知来源与 owner 原生状态不变可用 prepared cut；写入在途、源不确定或需观察的外部事实可要求重读。本自动快照监听失效事件不唤醒空闲模型；原有业务通知／原生消息是独立例外。[入口与两层缓存](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1785-L1808>)。
2. **读到了什么？** 1 秒是 `readForConsumption` 内固定提交集合及本次快照读取／校验的预算，不包前后绝大部分核权，也不抢占同步 JS。超时只说明没有新的可验证读数。`stale` 由本 Runtime 同缓存键以前 `captured` 决定，`unknown` 是没有该标记；两者都不是模型见过哪条消息的证据。[预算、计时和故障缓存](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/controls/consumption.ts#L609-L721>)。
3. **要不要说？** 目前超时被组装为一段短正文；`install` 按范围和文本与已可见／候选消息比较。新诊断当然不等于健康正文，故可产生候选。两次成功确认仅在新结果是健康时进入。[诊断文案](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/controls/consumption.ts#L545-L548>)、[呈现状态与候选](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1650-L1752>)、[最终分派](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1828-L1853>)。
4. **说过没有？** proposed、实际原生 append、在有效投影可见、随下次请求再次派生，是四种不同观察。已拒绝／改写／被压缩或继承的历史不能当作刚送达。重启会新建 Agent/Session 和本包内存证明；SDK 恢复旧日志本身不会为每条旧消息再发一次实时追加事件。[Host 可见性检查](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/host.ts#L2379-L2397>)、[相同 ID 换对象仍重装的原测试](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/tests/snapshot-baseline.test.mjs#L186-L205>)。

## 2. 建议批准的投递规则

**默认规则：读取健康是给程序看的；只有经核验、会改变当前接收者下一步行动的信息，才有理由新增模型消息。** 不能证明新鲜时既不补发旧事实，也不把旧事实升级为当前。不是把 1 秒改长、把“最近”定义成 30 秒、累计 N 次 timeout 再推，或索性关闭所有变更通知。

| 当前受权情形 | 新增自动仪器消息（拟议） | 程序仍做什么 |
|---|---|---|
| 上一步／前不久已有同范围正文；这次只是 timeout，一次、连续、隔步振荡均同 | **0**；不发 stale、不发旧正文，也不为抵销一个从未发出的告警再发同正文 | 标该读数未证实，匿名归因；下一次正常准入再按来源重试，不忙等，不主动唤醒 |
| 重启、换对象、首次进入、压缩后找不到可信 baseline；本次只有 timeout | **0**；不能证明“已投递”也不等于必须通知失败 | 保留待恢复需求，不从历史文本获得权限；首次真正需要的当前状态取得并核权后再恢复 |
| 无业务变化，证实同一行动状态；发生无关配置修订、工具读、缓存淘汰或运输 ACK | **0**；中间工作可重做，不能仅因修订数字不同就发送 | 当前源／写入版本、存储不确定和真实核权照常检查；审计／工具仍保留完整修订 |
| 当前受权、确有新待决／待处理停止、释放代次或改变决策的 T/S、任务关联、有效策略等；本步已有原生同义通知 | 新语义在一个准入步骤内**至多一条**；已由可信同范围消息充分表达则不重复。只有经验证的事实可发；不把普通计数、所有层级细节变化都当成行动 | 标明范围、事实/未知边界和授权读取入口；不能用旧正文补齐缺项；真实回复／结算／用户输入原样保留 |
| 已独立证实某个必须处理的具体义务，但详情暂不可读 | 可就**这个事实**投递一次最小提示，而不是就超时唤醒或播报；无独立可靠事实则 **0** | 与真正业务 outbox 用同一义务身份去重；未证实不确认／清除该义务；以后首次成功读取即交付新义务，不等二次确认 |
| 授权关闭、撤回、接收者不明、原生 reject/cancel、未获任务关联 child | **0** 个本包自动正文；不覆盖原生决定、不借其他人或旧 scope 的证明 | 保持 native/PTC 已有静默投影、原取消原因、发布和实际迭代复核；不得把隐藏当作已处理 |
| 显式工具／界面需要当前详情或某一动作需要当前容量／代次 | **操作返回渠道**准确报 unavailable/unknown/conflict，不另造自动 `user/message` | 工具／操作在自己的权威处校验；旧消息只是曾经的观察，不给完成、容量、释放或批准背书。不要求模型每步重新调用工具 |

**“有事”是一组可测试的字段，不靠模型猜。** 保留当前完整读取与审计的全量变化指纹；另为每个受权接收者产生行动键。键包括义务 ID 与版本、待决/处置状态、任务关联／角色、释放代次、有效策略与确实影响决策的容量/覆盖转变。举例：同样 1 条待决但从 A 换成 B 必须能分辨；普通深度统计抖动、其他空间修订、已送达 ACK 等不应重发，详情仍可查。同一步 20 个相关更新合并一次，以最新已核实状态为准。通用“更新了”通知不等于已告诉模型具体新义务，不能用它吞掉首次必要明细；改为按内容和作用域判断是否已充分表达。

**冷启动与兼容不走捷径。** 对权限已核验但只有旧格式消息的情况，先分“本次是否有值得投递的事”，再问“它是否已经送达”。旧 snapshot 的 `kind/form/sections` 不含完整生产者、角色、scope、业务世代证明；不得只靠 sessionId、时间戳、文本、短哈希、raw log 或 inherited seed 认领。新格式可带有界的表示版本、范围绑定、行动版本和来源凭据，优先利用受信的本会话 own 原生事件及有效投影；正文匹配独立当前重读，任何 scope/权限仍另验。若本版 SDK 不能以受信方式证明旧投递，普通无动作更新可以静默，但不能据此把新义务标已送达；需要重建的首份授权 baseline 最多一次。不改历史、不新增常驻扫描器／无界持久回执。[现有形状及识别](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/host.ts#L67-L94>)。

实施上优先用**不需要跨重启回执**的方式达到 D1（不发布没有行动含义的读失败）。冷态成功去重是另一项：先验证原生 own occurrence、受众绑定和最新实际有效内容能否一同证明，再决定是否需要新回执。不能证明时保守重建必要的授权事实，不为省一条消息引入迁移或将新的 source 字段本身当作可信凭证。

**保护旧消息的含义。** 在既有的、按角色和许可生成的短指引或下一次真正需要发的健康正文中，明确“快照是当时的观察；需要以当前值执行的动作看权威读取和原生校验”。不借改文案再每步插一条，不因未有快照就指使普通 child 轮询。已提交的旧消息不清除；显式写入的 CAS、代次、撤权和不确定持久结果的限制不变。

**已经留在历史里的 alpha.8 告警**不删除、不重复提醒，也不要求用户手工清理。下次真正需要当前事实时，以一次新鲜、受权的业务投影或显式读取覆盖其时点含义；后台恢复不专发“恢复正常”。真实持久写已发而结果不确定、已核实的来源缺口、授权撤销分别按本身的语义处理，不能统称 timeout 后全部屏蔽。

## 3. 事件驱动和性能：审查发现

| 编号 | 证据、影响 | 建议、验收 |
|---|---|---|
| D1 首次超时过度投递；恢复同正文还可能加读 | 同轮相邻两次真实追加，代码和既有回归见 §1。故障窗口结束后还可强制绕过两层做第二次独立读。不是在证明业务更新 | 解耦 `read outcome`、`actionable change`、`delivery proof`。没有已发的业务撤回／新义务时，超时与同义恢复均 0 次追加、0 次仅为确认提示的额外全量构造；显式读取保留真实错误 |
| D2 重新挂载后的可见性不等于重新授权 | per-Agent/Session 的 `baselines` 不能跨对象复用，这是正确的授权隔离；副作用是相同可见正文也可再装一次。冷重放与这次已证实的新告警不能混称 | 按 §2 处理“是否有事”和“是否送达”。验证重启/换对象、fresh/timeout、原生重写、压缩、fork 继承和已有有效 action；不能用跨重启的许可或仅凭内容压掉新义务 |
| D3 运输 ACK 放大为业务正文 | operator 新增一个一直 pending 的事项；合法 owner 通知 104 B。真实原生追加、flush 和 ACK 前后四步的新快照字节为 **11717 / 0 / 11684 / 0**，两份 facts 唯一顶层差异是 `health.notifications` 从 accepted 变 current；待决仍为 1。[运输状态进入模型事实](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1119-L1121>)、[ACK](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1967-L1978>) | 将普通投递记账排除在行动等价判定外，保留确实影响处置的不可达/失败及初次业务通知。普通 accepted→consumed 后 0 新模型字节；绝不据“看过快照”伪造 ACK 或取消未确认通知的可靠重投 |
| D4 不该有快照的 child 收到“缺快照就重读”的指导 | 已登记但无任务的 child 连续两步 0 快照是对的；热 system context 却带 230 B 指针，推荐专属 history/worktree。合成显式 record 读得 6671 B 的空 assigned 视图，另两种读被拒；这是误导性指导，**没观察到真实模型因此调用**。[child 准入](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1779-L1784>)、[通用指针及历史权限](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L2144-L2148>) | 无关联时优先不显示指针；已指派只提示角色可用入口，并说明只有动作确实需要当前事实才读。保留合法显式读取；子摘要既有限制 4 KiB。静态工具说明、按需工具结果不是自动快照次数 |
| E1 无关空间的策略变更竟会发完整正文 | 隔离双工作区仅改变 B 的 `windows.ticketWindowSize`，A 的正文仅 `policy.configRevision` 与 `windows.configRevision` 变，却 1 次重建、1 次追加。[策略修订](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/controls/policy.ts#L163-L195>)、[正文含全域修订](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/controls/consumption.ts#L322-L352>) | 区分配置 CAS 版本和接收者行动版本；显式读、授权和写前版本不能删。B 的覆盖／授权变化不使 A 追加；A 真正开关／能力／有效上限变化仍按本步可见性投递 |
| E2 失效过宽，部分来源又失效过窄 | 已证明属于另一根 B 的 child 父节点冷掉，A 的 S 仍 known、成员和本地值不变，A 仍因全局 `reusable=false` 跨旧期限／B 状态改变各重建一次（无新增）。另有先记录无 owner 的 native-execution 失败，随后核实归属，显式 owner 读已 unknown，自动热读跨 60s 仍不变，直到另一操作把它弄脏。[全索引切面](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L205-L270>)、[只处理一种晚归属](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L580-L588>)、[native 故障筛选](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1103-L1116>) | 共享归属变更处理：已证明无关者不作 A 的依赖；不明归属保持保守，获证/丢证立即使前后相关实例失效。验双根、父冷掉、同 ID 换对象、归属获得/撤销，不泄露其他 owner 行 |
| E3 逻辑只读也触发写屏障／失败误报 | 已打开的旧资源 Remote 只允许 read，但 Runtime 将它交给 `track`。隔离：一次纯读抛普通异常、0 次 CAS，下一步发 `durability-commit-failed`，后来相同正文又发。幂等重放、未命中读取、无改动 history 查、其他 owner 无变化 grant 也可造成重建而 0 新消息。[追踪与 frontier](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1253-L1265>)、[旧资源路径](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1981-L1988>)、[许可共享串行与 no-op](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/host.ts#L1830-L1846>) | 区分已证明的纯读、可能写、已发 CAS、结果不确定。只读失败不能制造持久失败，无法证明时不走捷径。写前同步登记，CAS 已发必须等真结果；固定 frontier、FIFO、权限均不变 |
| E4 Git/资源与受众范围 | 冻结包合成：仅退休 owned 资源（不在模型资源行），连续三次到 2s 都各重建并做 Git 检查，0 新消息；同一共享资源行的另一 owner 更新也可引起 1 次重建。反例：保留有效的 owned 资源在文件变更时应刷新。[资源查询与物理观察](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/controls/resources.ts#L251-L293>)、[输出过滤](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/controls/consumption.ts#L346-L359>)、[自动刷新条件](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1188-L1200>) | 按自动表示实际依赖决定物理检查，安全区分本地、共享租约、别名、退出后的仍有义务；仅隐藏且完全不贡献语义者不扫。完整 Remote／工具不减观察；无版本但相关的 Git 保持有界非滑动重查 |
| P1 命中缓存仍可能线性遍历整个活跃注册表 | 隔离稳定 A，同正文、0 构造、0 追加：7 次内存 controls 读、6 次工作区 status、4 次 agents.list；注册表 2/102/1002 行对应枚举 8/408/4008 行。不是 7 次磁盘 I/O。原回归实际断言上限 16，不是 7 是所有路径上限。[运行切面](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L205-L270>)、[最终核验](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L2127-L2142>)、[原回归](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/tests/consumption-mounted-authority.test.mjs#L58-L76>) | 先在同一个同步核验点共享 native 成员索引；优先读取 owner 已证明的成员和真实依赖。跨 await/实际投递仍重新验，纯运行状态不依赖“必有事件”。预算看枚举行数、完整派生次数、读数和字节，不只看 cache hit |
| P2 冷启动首次成功后可能无事仍重建 | 一个已确认 native S 的冷挂载，前两步间无新增业务事件。在首个视图构造中打开之前未开的源，读前证明 `[未开,未开,0,未开]` 到读末已全为 `0`；成功视图保留**读前**证明，第二步内外缓存都 miss，第三步才命中。三个步骤的构建/新候选 `1/1、1/0、0/0`；controls 调用 `90/57/7`。只把第二次 records 读拖到真实预算，实际就多出一个 timeout append。这是对投诉的一条可复现路径，**不是现场耗时归因**。[先采样后懒开](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1041-L1057>)、[保存 cut](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/runtime.ts#L1188-L1199>)、[懒开来源](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/host.ts#L2048-L2083>) | 仅在当前授权、原预算和排序内，对必要源先完成打开再取 A，或由同一不可变源同时给出值/版本，结尾验 B，绝不事后用新 token 给旧正文盖章。稳定且本应可证的第二步 0 构建/0 追加；开源中发生真写入/不确定/撤权时仍须重核或静默拒绝 |

**并非所有健康检查都值得消除。** 本地 child 真正 idle→running 的合成对照是读/构造/追加 `1/1/1`，另一 owner 的普通 record 写是 `0/0/0`；同表写入结果不确定可能意味着整张 SDK 表不可证，两条 owner 路径均不得返回旧事实。库内 canonical 排序、完整尾部签名/渲染和前后授权仍有成本，但同步 CPU/格式化及最终交接不都在 1 秒内；可见性已证且纯追加的原生对照追加 100 条也只完整派生 1 次，不是每步重扫历史。[表健康](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/controls/versioned-storage.ts#L98-L115>)、[纯追加对照](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/tests/snapshot-baseline.test.mjs#L481-L495>)。

**分清生产者。** `mattpocock-controls` snapshot 是本提案主要入口；通知的 `owner.steer`、监督显式开启后才可能产生的告警、用户/子代理原生消息、原生 schedule、工具 typed result、工具 schema 和动态 runtime-context sections 并非同一路。SDK 按整组 section 比较；别的 section 变时可能带上原有指针，但不等于新 snapshot。模型显式读值与 version/CAS 保持不变；`tools/post-execute` 本身不再产出自动 snapshot。[独立业务通知](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/host.ts#L2399-L2414>)、[原生结果及上下文](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/4d5e1c3b2b45023e6efb3a0b0d0b2080c7ebdf37/src/host.ts#L2987-L3051>)。

### 可复核方法与指标

用固定包、同版 SDK、内存存储、实际 Session/native waterfall；读取器或单个公开 promise 作闸门，使用虚拟 elapsed/确认事件，不用生产耗时触发 RED。既有可执行对照：`node --test --test-name-pattern="visible timeout survives|loss of timeout visibility|Agent replacement and native Session replacement" tests/snapshot-baseline.test.mjs`（把 SDK 与 bundle root 指向精确隔离副本）。这些用例在旧版通过是**旧契约**的阳性对照；新验收断言数的是 `session/event` 和有效投影，而非准备出的数组。

另外用已安装 alpha.8 的字节，经真实 SDK `SessionStore` 记录三种首次 miss（热 owner／恢复 owner／恢复 assigned child）：实际新增 **[1,1,1]**，按拟议规则应为 **[0,0,0]**，断言如预期失败。独立只还原共享存储+原生事件时，新追加本来就是 0；热故障是 `stale`，真正冷键第一次故障是 `unknown`。热 owner 的健康→单次超时→同文成功→第二次成功，现状新增 `[1,1,0,1]`。新义务首个成功读已经能立即送达；无关联 child 对照 0 读/0 快照。确认后应保留这些正对照而反转噪声断言。

SDK 对照：还原一个已提交 marker 和一个待 claim 的 inbox；派生 100 次看到旧 marker 100 次、新 append 0、未 claim 的 peer 出现 0。fork 可以看见继承的 marker 但 `isOwnSeq=false`；压缩替换后 raw event 仍在而有效出现数为 0。当前 SDK 的 `sessionQuery.readSurface` 选择有效节点的原事件，**不保证**已应用内容投影；最终以 `Session.deriveMessages()` 的内容为准。主源：`@deepseek-ai/dsh-agent-loop` 0.2.3-alpha.3 `resume`、`agent/pre-step` 与 `buildRequest`；`@deepseek-ai/dsh-session` 的 SessionStore 与 SessionSurface，以及 `@deepseek-ai/dsh-session-query` 的 `readSurface`。

验收轨迹：记录 admitted → 失效原因/作用域类 → 实际读取/排队/构造 → 验证/渲染 → 候选 → 最终迭代 → 实际追加（按业务/通知/诊断分）→ 有效投影是否已有同义内容。另计静默原因、确认/故障结果、全局枚举行数、授权/外部等待、输入 UTF-8 字节和时间分布。只用有界匿名汇总；任何日志不得为此新建 `user/message`，不把历史 replay、派生次数、provider tokens、数据库 I/O 与内存调用或模拟耗时画等号。

额外衡量从 Host 收到 pre-step 到交给 native 的**插件净时长**（下游自身时间分开），并拆分冷开、前后核权、FIFO、外部观察、同步格式化和最终可见性。1 秒内层超时不是整步 SLA。若需要再加外层截止，只讨论可放弃的自动读取，并在未证授权时静默/拒绝本包效果；不让已发 CAS 脱离队列，不牺牲原生输入。对 1002 居留行的单一 child 状态变化，原一份候选 getter+遍历测到 15 次 list/15030 行；优化目标是在同一个同步核验点只取一次所需索引，保持跨 await、最终 getter/迭代的独立校验。热 owner 的 7 次只作同路径对照，不外推为其他角色硬预算。

## 4. 确认后实施顺序及禁止事项

1. **先写失败用例。** 以同一准入流验证「健康实发→下一步超时（无新义务）→相同正文恢复」新增数 **1,0,0**；连续 20 次超时均 **0**；上一快照已不可见／完全冷读超时也 **0**。补齐外层 reject/cancel/同 ID 改写、当前 scope/OFF、原生同行消息保序。分清发出/拒绝/恢复，不拿 raw 历史作证明。
2. **改投递决策，不改读取真实性。** 将失败从“默认模型文本”改成程序状态，动作事实、范围与真实可见回执驱动发布。保持 `nativeAppends=0` 时 `timeouts/readAttempts` 照实增长。覆盖「有新义务但详情超时」不吞已证明义务、恢复时第一读立即交付，以及正常 native 结果/工具返回不被过滤。
3. **优化触发与成本。** 按 D3–D4、E1–E4、P1–P2 和跨模块表逐因修复。使用相同 2/102/1002 数据集；无关 owner/无效 ACK/无动作更新的额外模型消息为 0，已证明本地不变跨 2s 与 60s 的完整重建为 0；有效外部 Git、撤权、真实持久不确定或本地运行状态变化照常进入正对照。
4. **并行修复业务正确性与其他子系统**，见[跨模块优先级与验收](PLUGIN_RELIABILITY_AUDIT.md)。不要为了让模型安静而掩盖提前赋权、取消后仍写、丢通知、错误终局或不新鲜的 UI。按每条的真实负例、成功对照和故障语义验收。
5. **独立复核及隔离交付门禁。** 精确 DSH／Node、源码、Host／Client 类型、生成物、单一候选归档、两渠道无模型 Headless；安装件回归后才可称候选通过。不凭跑分承诺线上 p95。依照[本批新增明确授权](DESIGN.md#model-delivery-reliability-alpha9) push、发布与同件安装；仍不重启、迁移或追改历史。

<details><summary>可直接重跑的最小 RED：没有新业务写，两步却实际追加两条</summary>

从冻结仓库根运行；Node 24，`DSH_CONTROLS_HOST_ROOT` 指向隔离的匹配 SDK，`DSH_MATTPOCOCK_BUNDLE_ROOT` 指向冻结包的包根。不启动模型或 Profile。仅模拟一个没有版本证明的可选来源使读到期，只在第二次读上加闸；没有伪造业务事件。对照：有充分证明的稳定热命中允许正常 0 新增。alpha.8 实测结论是 `actual 2 / expected 1`。

```sh
"$DSH_NODE_EXECUTABLE" --input-type=module - <<'JS'
import assert from "node:assert/strict"
import { test } from "node:test"
import { mountedFixture, loadSDK, policy, signal } from "./tests/fixtures/runtime-host.mjs"
const { SessionStore } = await loadSDK("@deepseek-ai/dsh-session")
test("一次普通刷新超时不应产生第二条模型消息", async t => {
  let now = 0; t.mock.method(performance, "now", () => now)
  let blocked = false, release; const latch = new Promise(ok => { release = ok })
  const seen = []
  const f = await mountedFixture(t, { futureNativeActivityKnown: true,
    configureBeforeMount({ctx, root}) {
      root.session = new SessionStore(ctx).create(root.id, { meta: { cwd: "/fixture" } })
      t.after(ctx.on("session/event", (s,e) => { if (s === root.session && e.type === "user/message" && e.data.source.kind === "mattpocock-controls") seen.push(e.data.content[0].text) }))
    },
    runtimeCreated(_, p) { const proof = p.consumptionStorageProof.bind(p), read = p.readPolicyGrants.bind(p)
      p.consumptionStorageProof = (...args) => [...proof(...args), undefined] // 模拟一个没有版本证明的可选来源
      p.readPolicyGrants = async (...args) => { if (blocked) await latch; return read(...args) } },
  })
  await f.saveEnabledFixturePolicy(policy())
  async function step(n) { const d = await f.ctx.waterfall("agent/pre-step", {agent:f.root,messages:[],turn:1,step:n,signal:signal()}, async () => ({kind:"enter",messages:[]}))
    for (const m of d.messages) f.root.session.append("user/message", m, {surfaceOp:"append"}) }
  try { await step(1); assert.match(seen[0], /Current runtime facts/); blocked = true; now += 2001; await step(2)
    assert.equal(seen.length, 1, "无新义务；第二步不得新增仪器消息")
  } finally { release() }
})
JS
```
</details>
