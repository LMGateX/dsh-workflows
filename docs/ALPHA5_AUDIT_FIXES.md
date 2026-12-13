# 0.24.0-alpha.5：协作正确性、诊断和性能修复

2026-12-02，所有者在扩大审计后批准本批**全部一起修复**，经隔离测试后非强制推送、GitHub 预发布、下载同包回验并通过官方入口安装现有 Web Profile。此页记录规格与门槛，不是交付声明。原始会话、安装配置与业务数据不进入公开仓库。宿主固定 `0.2.3-alpha.3`；不改共享 SDK、业务数据/持久历史、不启动替代服务、不做 npm publish、不改 vendor/channel/provider 优先级。安装不自动重启。

## 逐项封闭的切片

| 切片 | 公开/现有调用接缝 | 接受结果 |
|---|---|---|
| A 原生事实 | 真实 Host 生命周期/工具观察、Runtime、worktree registry | 同 `runId` 终局不被晚 start 覆盖；不能让旧 run 清掉新 run、改变原生 S/通知。真实成功创建换代能登记，旧核验不能认证新代。重放同一 PTC call 的缺失位置不与已知位置冲突，真冲突不误采，后续缺失调用可补。保留原始记录、归属、身份/代次、权限与事实覆盖。 |
| B 衍生历史 | typed record/history + 真实挂载 Host/Domain | 合法组件组合在完整历史链、定位、context、suppression 和读取中可往返；旧键保持可读、无迁移，不降低单组件限制。单次 pre-open 故障在同挂载可按精确失败 promise 重试；成功/uncertain handle 保持唯一，坏数据严拒、不得重置。修复初次与正常 source/cut 失效的捕获工作放大，不跳合格历史或语义比较。 |
| C 解析/持久工量 | Windows V1/V2、runtime bindings、History parser，真实 JSON bridge | 同一 256/512/1,024 规模门槛每次翻倍候选检查不超过 2.6×；一次解析/索引关联、去掉能够证明冗余的复制和重验证。跨记录约束、损坏拒绝、generation/lease/去重、atomic CAS、失效与 uncertainty 保持。分别测 cold/first/hot/CAS/heartbeat；官方 JSON 的每次实际落盘仍必须完成其原子承诺，不迁移布局来规避。 |
| D Web/Remote 与队列 | 真闭合客户端、实际 Remote/gateway、独立会话并发 | 切换时渲染层不能提交上一实例的监督正文；过时读可取消，空监督只取已授权 owner 及审计源，不进入完整业务投影。batch unchanged 仍重核当前源/授权，减少重复身份读取，保持真实 signal 与边界。只读取消可及时返回并阻止无用后续工作，在已证实纯读取的等待点可结束等待；写入、未知副作用和权限屏障不允许越过。保持真实来源和原生能力边界，不伪造释放。 |
| E 监督与诊断 | 真实写入 ledger、typed 工具、Host/Runtime | 24h owner/ticket 汇总独立于最近 50 条预览；支持写涌现使用独立判据和真实可证明的时间，unknown 不冒充已知。保留 opt-in 布局和纯 advisory。每次必要核权不变，量测去掉多余完整投影。插件自产的模型工具失败、health 和回执不传出后端异常原文；稳定机械原因和原 cancellation 保留，不能篡改原生/其他插件输出。 |
| F 模型历史输出 | typed model tool history/query/detail/readContent 和 PTC | 页内避免逐行重读/搜索整份保留源，输出预算筛掉的行不预付逐项授权和全量编码；共享只在同一核验的 immutable cut 下。相同正文切片避免每片整份编码/hash，cache 有界；任意来源/版本/权限改变、purge/CAS 均重新证明，预算、定位器、排序和 PTC wire 不变。 |
| G 自动快照与诊断 | 实际 Cordis pre-step、native surface、固定 frontier | 准备中的候选不能覆盖仍生效的 baseline；外层 reject/取消/改写不丢旧证明，真正恢复入模后的新故障仍给告警。保持 alpha.4 root/worker scope、revocation 和 one-per-step。热可见性查找不反复扫描完整历史，不能把日志存在当入模。只在宿主诊断中给有界、限频、脱敏阶段统计（frontier、FIFO、read/validation、同步/event-loop 区别，区分缓存命中）；不附模型上下文、不记录业务正文、原始异常、路径或身份。不改 1s 或把 JS timer 伪称 CPU 硬上限。 |

## 验收与不变量

复用扩大审计演示过的真实接口：在每个切片先记录同一接口的失败信号，再改到绿色；补有权限拒绝、版本竞争、不同会话、正反向重放、断链、取消、业务/未知来源负例。合成数字不能证明现场发生率或 provider token/缓存收益。保留固定每实例已登记提交集合与全局 policy/grant 写入顺序，不延长 timeout、降低状态鲜度、丢数据或跳过来源/授权来过门槛。

所有切片集成后核查源差异、严格 Host/Client、生成一致、精确 SDK 全量与定向、正式单包验收（含实际 Client、PluginManager、原生 Host 与双渠道 headless）。通过综合门槛以前不推、不发、不装。freeze clean commit 和新标签后非强制推主线、GitHub Release；下载回验归档及所有发布资产，用该下载同一包经 Plugin Manager 安装，核对 profile、磁盘与 `application` 分开验证。
