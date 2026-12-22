# 为什么空收件箱也会拖慢每一步？

> **0.19.0 版本说明**：下文保留当时的研究基线和方案，不是当前版本跑分。A、B、C、D 在同一版本实现。见[实现说明](architecture.md)、[实际门禁与结果](release-validation.md#v0190)以及[复测入口](../tests/fixtures/skill-loader-web/README.md#inbox-perf)。

2026-12-22 · DSH Web `0.3.0-rc.4`（JSONL/Zstd），Node `24.22.3`，Workflows `0.18.0`／`0.18.1`。时间均为 UTC+8。本文是现场研究和改进建议，**不是修复公告**。未改宿主、在用配置、会话、插件实现或工作流。

**结论：关掉新件接管有效，但不等于停止检查旧件。** 在已经接管过的主会话里，即使本步没有来信、没有选中件，插件仍可能在模型请求前检查所有历史直属子会话的身份。该宿主的 JSONL 后端按 ID 取一个不在线子会话的头，需要遍历全部项目目录。两层循环叠加，足以单独占满一个 CPU 核数秒。新建且从未接管的对照没有这项开销。

重启且停用整个包后，同一会话的步间中位数从 31.014 秒降到 0.122 秒。**不等于插件独占原来的 31 秒**：独立实验复现了其中一条约 4.3 秒的高开销路径；旧进程没有可用的逐函数 CPU 剖面，且停包和重启不是独立变量。

## 1. 现场：哪段时间消失了

只统计同一轮中相邻完整步骤。步间 = 本步 `step/start` − 上一步 `step/end`；步周期 = 本步 `step/end` − 上一步 `step/end`。首步没有同轮前驱，不把用户思考时间算进去。P95 用排序后第 `ceil(0.95 × n)` 项；中位数按偶数取中间两项平均。表内按秒四舍五入。样本不包含跨压缩间隔。

| 状态（轮次 / 步） | n | 步间中位数 | 步间 P95 | 步间 ≥20 秒 | 步周期中位数 |
|---|---:|---:|---:|---:|---:|
| 639 / 182–188，已装 0.18.0，接管区间之前 | 7 | 0.192 | 2.186 | 0 | 22.889 |
| 640 / 2–6，已接管，无回件通知 | 5 | 33.178 | 51.013 | 5 | 52.007 |
| 641 / 2–63，12 条短通知，后段热更 | 62 | 32.491 | 60.512 | 61 | 60.943 |
| 642 / 2–23，0.18.1，全轮无回件通知 | 22 | 31.014 | 56.055 | 21 | 45.444 |
| ↳ 642 / 2–17，收件箱关闭边界之前 | 16 | 31.717 | 56.055 | 16 | 47.888 |
| ↳ 642 / 19–22，已关闭新件，仍可调用插件 | 4 | 28.426 | 30.385 | 4 | 43.691 |
| 643 / 2–47，重启后整个包停用 | 46 | 0.122 | 4.325 | 0 | 20.498 |

两行缩进样本属于第 642 轮，不能重复相加。第 18 步紧邻切换；第 23 步间隔 71.532 秒，跨越疑似包开关操作，未放进单开关比较。关闭后四步间隔分别为 20.914、30.385、27.364、29.488 秒。

在第 642 轮，上述 22 个步周期共 1,162.205 秒，步间占 753.394 秒（64.8%）；从 `step/start` 到首个记录的流事件中位数 4.060 秒，到助手消息落日志中位数 8.491 秒。第 643 轮这两个中位数是 5.451 和 15.724 秒。请求长度、生成量和工具工作不同；首个流事件也不是供应商的首 token 计费数据。主要改善发生在下一次模型流开始**之前**。

宿主 `@deepseek-ai/dsh-agent-loop/src/agent.ts:286–312,330–385`：先捕获工具、装配系统提示并执行 `agent/pre-step`，通过后才记 `step/start`。步间还包含事件循环排队、其他中间件和宿主准备，不是某个插件的独占计时。

### 开关是否生效

- 15:57:15 安装 0.18.0，17:37:10 安装 0.18.1，回执均为 `applied`。两个标签间 `src/` 仅三处客户端文件变化，交接核心相同。
- 本主会话的接管范围为半开区间 `[121097, 122737)`。首条对应 16:18:00 的入队事件；右界在第 642 轮第 18 步开始后、助手消息前。18:00:50 工作区关闭值及对应路由均已写入，修订和配置身份吻合。12 件均已 `done`。这是新件路由关闭的证据；没有新信可用来观察切换后的现场投递。
- 18:03:57 第 22 步仍有一次成功的 `workflows_skill_use`。关闭 Inbox 不应同时卸载 Skill。没有旧进程停用整包的管理器回执，不根据配置文件修改时间倒推卸载完成。
- 18:08:45 新进程启动。重启后包管理器显示 `installed: true, enabled: false`；完整插件列表无两个入口，本轮没有 Workflows 工具。不能据此认定整包停用永远需要重启。
- 进程与单步不是同一指标。新进程主线程从 18:11:22.815 到 18:25:21.808 的用户态＋内核态累计 CPU 增长 638.10 秒，约占单核 **76.1%**（按线程计数，100 ticks/s）。这段含正常工作和本次研究，不是空闲基线。不能把报告的旧进程 98% 全归给插件，也不能说新进程 CPU 已正常。

## 2. 源码：为什么关掉之后仍然贵

1. [工具可见性和同步](../src/host.ts#L2728-L2753)在安全边界执行。关闭时[结束接管区间](../src/controls/delivery-store.ts#L317-L335)，不是撤销旧件读取权。[默认授权](../src/controls/delivery-store.ts#L289-L297)对已有路由、未显式授权或拒绝的主会话保留正文和处置权。
2. [请求准备](../src/host.ts#L4102-L4114)依据当前声明、权限与协作模式调用 [propose](../src/controls/delivery-service.ts#L283-L315)。`current` 为空只能跳过选中件恢复。另一个分支在 `reuse && permitsTakeover(grant)` 成立时检查 `workspace.configured || lastRange.end !== null`。关闭后 `end` 是数值，因此仍进分支。它没有要求本步一定有候选信。
3. 分支先 `await b.source()`，才在 [交接计划](../src/controls/delivery-handoff.ts#L35-L54)内判断是否有候选或中断待核件。无候选时能省去持久化确认，但此时[成员目录](../src/controls/delivery-source.ts#L37-L88)已查过。每批 8 个，每个不在活动注册表中的 `continuable` 都要调一次 `sessionPersistence.stat`。这是读身份头，不是读取子会话正文。历史成员数不同于当前并发数。
4. 原版 `@deepseek-ai/dsh-session-persistence-jsonl/src/index.ts:598–622,1672–1715,1796–1806,1859–1874,1910–1936`：`stat` 调 `findLog`。为排除跨项目同 ID 和旧格式，每个项目都要检查两个旧路径，并枚举该 ID 的会话目录；命中第一个项目也不能停。

该会话曾登记 245 个可续聊直属成员；本机 JSONL 根目录有 194 个项目目录。若这 245 个都不在线且都已落盘，一次建目录就有 `245 × 194 = 47,530` 个成员／项目组合，仅两个旧路径检查和一次目录枚举就对应约 142,590 次文件系统请求，另有项目枚举和读头。**这是条件推算，不是旧进程系统调用实录。** 旧进程每步实际在线成员数未知。

不要把 `!==` 简单反过来。按[首次入队坐标](../src/controls/delivery-inbox-source.ts#L137-L189)决定路由，关闭前排队、关闭后才申领的件仍须保持原渠道。中断、取消、重放、显式拒绝和失权也不能被快路径绕开。

## 3. 对照：没有新件也能复现

从 `43c6db7eb10d9662445249829e61cd40990f2d75` 的本地构建读取核心模块，逐字节对照 0.18.1 正式包（SHA-256 `9e0ac677c9dab46638d810270a40cf77197da302b72a70ecace4b12cfc1d5e30`）。使用原版 JSONL 持久层和已发布的 `createDeliveryService`；临时目录、会话头和事件均为合成，父会话、授权上下文、表和注册表为最小夹具。无模型、无网络、无网页轮询。只计 `propose`，不包括造数据、`synchronize`、工具声明和完整宿主权限排队。

| 同一空箱实验 | 项目目录 | 直属数 | `stat` 次数 | 墙钟 ms | 主线程 CPU ms |
|---|---:|---:|---:|---:|---:|
| 从未开启 | 1 | 245 | 0 | <1 | <1 |
| 开启 | 1 | 245 | 245 | 127 | 120 |
| 开启 | 194 | 8 | 8 | 143 | 142 |
| 开启 | 194 | 245 | 245 | 4,375 | 4,327 |
| 关闭后第 1 步 | 194 | 245 | 245 | 4,293 | 4,255 |
| 关闭后第 2 步 | 194 | 245 | 245 | 4,385 | 4,359 |
| 同样关闭，全部在注册表 | 194 | 245 | 0 | 6 | 8 |

表中每行是一次实测，不是百分位数；极短样本的两种计时起止点、粒度不同。另一次从 194 个目录起步的独立运行中，从未开启为 0 次，开启、关闭第 1、2 步均为 245 次（4,387、4,262、4,266 ms）。开关变化与目录开销不是一回事。

反向检查：按第 642 轮日志前缀在独立进程内回放索引计算，保留原事件次序及坐标，不访问子会话存储。首次处理 122,508 条事件，交接索引约 101 ms、结果复用计划约 955 ms；后续 15 步同一作用域合计只读各自新增的 205 个事件，分别约 131 ms 和 4 ms。该实验简化了宿主消息派生、权限和目录，不代表整机耗时。它不支持“每一步都把整个约 168 MiB 压缩日志重新解压”的解释。冷建或作用域变化仍有代价。见[交接索引](../src/controls/delivery-inbox-source.ts#L302-L345)及[结果索引](../src/controls/delivery-surface-results.ts#L75-L106)。

## 4. 优化方案：先判本步需要什么，再决定读多少（设计，未合入）

只改 `dsh-workflows`。不改宿主、其他插件、预设、用户开关和权限。第一批不改存储格式、工具签名、工作区／会话授权和首次投递规则。建议先交付 **A 空步分流 + B 同步合读**，随后验证 **C 按确版恢复**，最后再扩展 **D 正文复用**。性能计数随 A 一起做，不等全部改完再加。

### 4.1 为什么先做 A 和 B

**新增证据一：现场事件差分回放。** 取第 640–642 轮的全部 `step/start`（包括首步，故与 §1 步间样本数不同）。按 `agent/inbox/spliced` 的队列、位置、移除和取消重建候选批次。A 组每步调用 0.18.1 `planHandoff`，B 组只在存在潜在直属件或可能有未提示中断时调用同一个函数。独立索引，统一以历史目录模拟成员、持久化确认返回成功，比较消息顺序、来源和内容，忽略生成通知自身的随机 ID。再用原生消息 ID 和来源序号核对现场短通知。

| 轮次 | 评估步数 | 可跳过交接计划 | 仍需完整交接检查 | 短通知 | 两组输出差异 |
|---|---:|---:|---:|---:|---:|
| 640 | 6 | 6 | 0 | 0 | 0 |
| 641 | 63 | 60 | 3 | 12 | 0 |
| 642 | 23 | 23 | 0 | 0 | 0 |
| 合计 | 92 | 89 | 3 | 12 | 0 |

第 641 轮第 40、41、47 步分别有 1、5、6 条，12 条原件坐标与日志顺序一致。三轮均正常结束。**96.7% 是交接计划的可跳过比例，不是端到端提速、实机调用率或 CPU 降幅。** 此回放未还原运行时全部授权、其他中间件最终采纳、真实存储确认或冷成员数量。显式 `list` 和 `update` 不因所在步骤没有新信而跳过。

**新增证据二：选中一件会走两次目录。** 用 245 个合成冷成员、一个发送者、一件确版消息，在实际 `createDeliveryService` 的 `synchronize → propose → invoke(list/update) → propose` 路径上计数。这里用内存头部和可控持久化确认，只数子会话 `stat`，不计主会话确认、不将次数换算为秒。基线检查了短通知、选中原文、状态变更结果。

| 路径（245 个成员均不在线） | 基线次数 | A+B 目标 | C 成功后的目标 |
|---|---:|---:|---:|
| 无新申领，仅 `pending` 或全部 `done`，没有待核 | 245 | 0 | 0 |
| 主动 `list` | 245 | 保持完整读取 | 完整读取不变 |
| 无新申领，1 个 `current`，接管开／已关闭 | 490 / 490 | ≤245 / ≤245 | 常规确版命中各 ≤1 |
| 有直属新件，无 `current` | 245 | ≤245 | 仍以完整覆盖为准 |
| `update(done, refresh:true)` | 490 | 不跨提交复用 | 刷新仍读提交后的新状态 |

适用条件：仅默认正文和处置授权、无额外责任事实查询、来源稳定。`current` 的 490 来自[恢复和交接两次打开来源](../src/controls/delivery-service.ts#L295-L315)；更新加刷新的 490 跨越[持久化提交](../src/controls/delivery-service.ts#L219-L251)，不能按同一种重复消掉。

### 4.2 A：在提案内部跳过无用交接，不跳过提案

插入点是 [propose](../src/controls/delivery-service.ts#L283-L347) 的交接分支、`b.source()` **之前**。继续经过真实声明、工作区和实例、Team、授权及 `cut.verify()`。复用[最终核验过的申领批次](../src/host.ts#L4174-L4195)，而非用户正文、收件箱未结数或“最近到件时间”。

```text
候选件 = 已核申领批次含 agent-message 或 subagent-settled（宁可多判）
待核可能性 = 无须提示 / 可能有 / 证据不足
需要交接 = 原有交接许可条件成立 && (候选件 || 待核可能性 != 无须提示)
需要恢复 = 原有正文权限成立 && 存在 current
若两者均否：不为这两个分支打开来源；继续检查其他独立工作
若任一为是：执行 B；失败沿原先的原生投递、缺口及撤回规则处理
```

这里的“无须提示”只用于排除一次交接。不可返回伪造的空箱，不得把 `originals` 强制改为 false，不能提前退出整个 `prepare`。确版重取、结果复用、L1、权限变化引起的旧区段撤除、Skill 预算和本次请求见证均独立运行。

**待核判定的最小实现。** 现有[中断待核](../src/controls/delivery-inbox-source.ts#L199-L229)只在 `interrupted/error` 的 `turn/end` 将已入步未落定件列入 `review`；[真实提交的待核通知](../src/controls/delivery-inbox-source.ts#L249-L264)才清除对应范围。用这一必要条件做保守排除，不再实现第二套收件箱。

1. 每个原生接收 Session 持有一份弱引用关联的小记录：创建身份、非继承边界、路由身份及最早接管起点、已连续读到的排他上界、最近异常结束序号、已提交待核通知覆盖至何处。只读事件类型和可信来源字段，不存正文、成员授权或完整事件数组。
2. 对已有接管路由，从最早可能产生该类待核的接管点开始，分段读到本次固定上界；能证明更早记录无关才缩小范围。热步仅处理增量。只认正式追加、合法格式且 `through` 在通知之前的待核提示；未提交提案、读取原件、`done` 数量和压缩摘要都不能单独推进覆盖。
3. 没有未覆盖异常且无候选，才跳过交接。发现异常但没有实件时，先走原核验，允许多查，绝不漏报。为避免一次普通取消造成永久慢步，再用完整事件链证明该轮不可能有已申领且入步未落定的直属件；证明不了则保留慢路及原因计数。不能凭一次目录缺失或一次失败读取清空疑点。
4. 取消、缺段、身份／作用域变化、重开、重试或并发推进时重新核定上界；读不完整不发布新游标。队列首入坐标与在途归属仍只由原索引判定。不能证明可跳过时走完整路径；不能证明有权时不补正文、不发新通知。

**反例已在合成环境检查。** 空申领但此前已入步后中断，下一条普通用户输入仍应随附人工核对提示；提示真实提交后不再提示。开时入队、关后申领的旧件仍是短通知，关后新入件走原生。故既不能直接 `if (!configured) return`，也不能只看 `claimed.length`。

### 4.3 B：一次准备只开一次相同来源

在一次 `propose` 的同一调用者、同一接收实例、同一授权与固定日志上界内，按需取得一个读取句柄。用它分别构造 `authorizedSource`（选中件，可能含获权的责任事实）和 `sourceOf`（交接）；不把责任数据混入另一视图。恢复、交接各自处理失败，在各次异步读后及交付前复核，统一 `finally` 释放。来源变化或失败时不能把已取得的数据当备用授权；失效后重新核定或沿原退路处理。

不跨步骤、重试、不同权限、不同日志上界、撤权或写入提交共用句柄。`update(refresh:true)` 继续对新到件可见；刷新失败只重读，不重发写操作。独立的 `facts`／责任目录另计，不拿这部分冒充已消除。

### 4.4 C：选中件按确版恢复，完整交接仍要求完整证据

只加速内部 `current` 路径。已有[完整核验的原件](../src/controls/delivery-inbox-source.ts#L373-L393)留下有界、会话私有的坐标索引：`(itemId, version) → 原生序号、消息 ID、发送者创建身份、类型、首次入队坐标`。不保存信件副本。冷启动或索引缺失先走原逻辑，缓存淘汰只影响性能。

- 每步从实际状态重选 `current`，核验路由、授权、目录变更与新增事件。按发送者去重查询身份，并按原坐标复核版本与内容；不能只用“以前见过”或 ID 命中。仅面向[受管正文](../src/controls/delivery-surface.ts#L16-L30)，不以局部结果生成全量覆盖、回信地址、前序关系或责任历史。
- 仅当同版本、无冲突／排除／重放、选择顺序和可见信息均可证实时使用。任何未核身份、名字冲突、受影响的增量、版本或来源变化，回退完整读；完整读亦不能证明则报告缺口。先与原版逐件比对，不能证明等价就保留 B，不借性能名义改变权限。
- **不能把局部目录直接交给新件交接。** 合成反例：其他一个历史子会话头缺失，原版目录标 `gap`，真实发送者来信保持原生；强行只提供发送者，反而变成短通知。见[目录覆盖](../src/controls/delivery-source.ts#L37-L87)和[候选条件](../src/controls/delivery-inbox-source.ts#L342-L355)。全量 `list`、带回复寻址的交接、处置及覆盖统计先保留完整核验。

### 4.5 D：正文复用与 CPU 减负分开交付

保留[现行全量阅读保证](delivery-spec.md#inbox-takeover-proof)。不把既有 `list` 静默改成只列标题。增量读取可作为独立选项；已持有确版键时优先用已有 `versions` 批量读取。对普通 Skill 与 Inbox 的标准页，只在实际请求里存在同来源、同版本、完整且可验证的正文时省去重复展示。不改程序拿到的原始值和审计记录。

| 场景 | 已观察或已实现 | 建议的保证 |
|---|---|---|
| 普通 Skill | 第 630、632、633 轮输出同一 4,348 字符正文，至第 635 轮压缩才共同被替换。[普通读取](../src/loader.ts#L209-L225)直接返回内容。 | 当前请求有相同来源、版本和完整正文才复用；保留普通工具调用语义，包括资源、调用参数和程序读取内容的能力。缺失、截断、版本变化时重新获取。 |
| 持久 Skill | [每个方法一个正文块](../src/workflows/use-budget.ts#L72-L106)，[按块替换](../src/workflows/skill-use.ts#L88-L112)。第 641 轮热更先撤 7 块，再补 7 块，不是 14 块同时驻存。 | 同一方法多用途独立退出；跨普通／持久模式检查同源完整副本。不得把选择回执、目录或摘要当正文；仍按本步事实重判。 |
| Inbox | 第 641 轮第 40、41 步把同一件的 `blocks` 拆出打印，主要正文块 413 字符出现两份；第 44 步 `done` 后仍留至第 63 步压缩。标准页可[改为正文引用](../src/controls/delivery-surface-results.ts#L284-L336)，任意拆印不能可靠核验。 | 区分目录与原件，提供增量、按版本批取和强制重读。被裁剪、压缩、切换会话或正文不全时不能只给引用。`done` 停止自动再供，退出受管正文，不删除原始记录或改写任意工具输出。 |

只对插件能证明来源且能控制的模型可见区段承诺正文唯一。PTC 内部工具值、外层展示结果、请求内有效正文、持久日志是四件事；程序任意复制、翻译、拆印结果不承诺全局去重。以标准和 PTC 两种真实请求分别检查同一步、跨步、混合模式、分页与分块、未输出内部结果、重试、撤权和压缩恢复。不要依赖 Agent 永远采用某种打印格式。

### 4.6 建议验收和退回条件

- **先加计数。** 在外层交接准备分别记排队、核权、空步判断、打开来源、目录规模、实际冷成员 `stat` 次数、增量事件量、正文恢复和退回原因。分开统计显式工具读、刷新和责任查询。窗口汇总，不逐步往模型追加诊断；不记录正文或身份。旧[内层计时](../src/host.ts#L3815-L3834)和[补供计时](../src/controls/delivery-step.ts#L105-L126)不能替代此项。
- **先验行为再验时间。** 在[切换](../tests/delivery-switch.test.mjs)、[交接](../tests/delivery-handoff.test.mjs)、[来源](../tests/delivery-source.test.mjs)、[正文](../tests/delivery-surface.test.mjs)及[挂载](../tests/delivery-mounted.test.mjs)覆盖冷启动、空步、仅待选、已办、选中、中断、空申领、旧在途、同名、目录缺口、取消、重开、重试、压缩、撤权和并发新件。比对原件坐标、顺序、提示次数、可见正文和持久回执；漏一件、越权一次或改变原生退路即不通过。
- **硬计数门槛。** 从未开启、开启无事、曾开已关且无遗留需求，热步交接分支均须 0 次子会话 `stat`、0 次完整成员枚举、0 次全历史重扫。稳定的一次提案中 A+B 至多一次相同来源目录；确有新的授权边界或日志上界则分开记。
- **建议时间门槛，未实测达标。** 同一隔离机上，固定版本和负载，1 / 194 个项目目录，0 / 8 / 245 个冷成员及混合在线组；冷建单报，每组至少 30 个热步，报告中位数、P95、最大值、主线程 CPU 与请求量。空步插件交接准备目标 P95 ≤ 50 ms；真实挂载对照同配置未开接管基线，步间 P95 增量目标 ≤ 250 ms。不能把微实验的 4 秒或现场的 31 秒当成承诺节省量。
- **交付次序。** A+B 优先，在无 D、无 C 的情况下独立验收；C 先离线双算，不能证明结果一致就退回 B；D 单独验请求展示和兼容性。异常时回到旧的完整核验，不通过简单关箱、提高并发、TTL 缓存授权或让用户定期重启来达标。全程不要求用户切换现有配置。

## 附：可复现实验（仅限隔离研究）

在已按锁构建的 0.18.1 源码根目录，用 Node 24.22.3 的 `--input-type=module` 从标准输入执行下面的 JS。`DSH_INSTALL_DIR` 指向原版 rc.4 CLI；`TMPDIR` 与 `HOME` 指向自备、空闲的私有磁盘实验目录。不使用在用配置档、真实会话或网络。脚本只在新建的 `inbox-lab-*` 下生成 245 个无正文会话头和空目录；结束后核实打印的实际路径，再清理该专用子目录。结果中 `end: null` 表示开区间，数值表示已经关闭。断言与字段对应基线版本，并非修复后应保留的性能断言。

```js
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import { join, isAbsolute } from "node:path"
import { mkdir, mkdtemp, statfs, realpath } from "node:fs/promises"
import assert from "node:assert/strict"
import { createDeliveryService } from "./lib/controls/delivery-service.js"

const { TMPDIR, DSH_INSTALL_DIR } = process.env
assert(isAbsolute(TMPDIR) && isAbsolute(DSH_INSTALL_DIR))
const parent = await realpath(TMPDIR)
assert(parent !== "/tmp" && !parent.startsWith("/tmp/") && (await statfs(parent)).type !== 0x01021994)
const root = await mkdtemp(join(parent, "inbox-lab-"))
console.log("synthetic root:", root)
const sdk = createRequire(join(DSH_INSTALL_DIR, "package.json"))
const load = name => import(pathToFileURL(sdk.resolve("@deepseek-ai/" + name)))
const { Context } = await load("cordis")
const { JsonlSessionPersistence } = await load("dsh-session-persistence-jsonl")
const db = new JsonlSessionPersistence(new Context(), { root, compression: "zstd" })
const owner = "fixture-owner", header = { id: owner, createdAt: 1700000000000 }
const kids = []
for (let i = 1; i <= 245; i++) {
  const child = { version: 4, id: "child-" + String(i).padStart(30, "0"),
    createdAt: header.createdAt + i, origin: "subagent", parentSession: owner,
    delegationDepth: 1, cwd: "/virtual/isolated/workspace", isSeeded: false }
  const file = await db.create(child)
  await file.flush(); await file.close()
  kids.push({ ...child, mode: "continuable", name: "test-" + i })
}
assert.equal((await db.stat(kids[0].id)).header.parentSession, owner)

let calls = 0, hits = 0, resident = false, size = 245, revision = 0, configured = false, row
const persistence = { async stat(id, options) {
  calls++; const snap = await db.stat(id, options)
  if (snap?.header.parentSession === owner) hits++
  return snap
} }
const live = { header, seq: 0, inheritedEventCount: 0,
  readEvents: async (a, b) => Array.from({ length: b - a }, (_, i) =>
    ({ seq: a + i, type: "step/end", data: { turn: 1, step: a + i + 1 } })) }
const agent = { id: owner, session: live }
const childSessions = new Map(kids.map(h => [h.id, { header: h }]))
const ctx = {
  agents: { get: id => id === owner ? agent : undefined },
  sessions: { get: id => id === owner ? live : resident ? childSessions.get(id) : undefined },
  sessionPersistence: persistence, get(name) { return this[name] },
  sessionQuery: { async observeSession() { return { source: "live", header,
    inheritedEventCount: 0, cursor: live.seq - 1, [Symbol.dispose]() {},
    projections: { values: { subagentCatalog: kids.slice(0, size) } } } } }
}
const cut = { instance: { ownerSessionId: owner, instrumentInstanceId: "I", controlWorkspaceId: "W" },
  coordinator: true, ownerCreatedAt: header.createdAt, leadRef: "lead", actorRef: "lead",
  proof: "fixture", current: () => true, verify: async () => {}, commit: async fn => fn() }
const table = { get: () => row, put: async (_, v) => { row = v },
  update: async (_, fn) => { row = fn(row) } }
const service = createDeliveryService(ctx, { withDeliveryContext: (c, id, s, w, fn) => fn(cut) },
  async () => table, async () => ({ forWorkspace: () =>
    ({ revision, configured, epoch: "test", valid: () => true }) }), async () => {})
await service.ready()
const caller = { kind: "agent", principalId: "agent:" + owner, sessionId: owner }
async function step(label, enabled, n, registered = false) {
  if (configured !== enabled) { configured = enabled; revision++ }
  const signal = AbortSignal.timeout(90000)
  live.seq++; size = n; resident = registered; calls = hits = 0
  await service.synchronize(caller, "W", signal)
  const offered = service.names(agent, owner, "W").includes("workflows_inbox")
  const start = performance.now(), cpu = process.threadCpuUsage()
  const result = await service.propose(caller, signal, 1, offered, false, [])
  const wall = performance.now() - start, used = process.threadCpuUsage(cpu)
  assert.equal(hits, calls)
  if (offered) assert(result?.valid() && result.handoff && !result.current.length)
  console.log({ label, offered, end: row?.route?.ranges.at(-1)?.end, calls,
    ms: Math.round(wall), mainMs: Math.round((used.user + used.system) / 1000) })
}
await step("never", false, 245)
await step("one-project", true, 245)
for (let i = 1; i < 194; i++) await mkdir(join(root, "--project-" + i + "--"))
await step("eight", true, 8)
await step("open", true, 245)
await step("closed-1", false, 245)
await step("closed-2", false, 245)
await step("closed-live", false, 245, true)
```
