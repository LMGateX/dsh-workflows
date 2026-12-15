# DSH Workflows 0.9.0 实现说明

版本化来源复用库、绑定和快照。`discover` 只列本地版本候选；`versioned: true` 的来源以 `path` 定位发行父目录，`subdir` 固定具体版本，只有版本条目进入库，绑定不解析浮动别名。存储写入时在同一次 CAS 校验身份与历史引用。见[发布契约](versioned-releases.md)。

`prepare` 是主会话的集合级写前准备，复用现有来源发布键和存储，不建立每文件或每轮锁。跨来源是多个受版本保护的操作，不提供全局原子提交。见[编辑周期](editing-cycle.md)。

工作区创作助手由独立配置控制，沿用原生 Provider，不加入来源绑定或发布记录。`workflows_edit` 的路径操作在主会话身份校验后独立于来源 ID 分派：`protection.ts` 只读检查当前宿主绑定，`validate.ts` 只读解析工作区集合。见[条件保护契约](authoring-protection.md)。

[需求](requirements.md) · [使用与格式](workflow-guide.md) · [宿主接口依据](host-capabilities.md) · [回归证据](release-validation.md)

## 运行路径与代码边界

| 边界 | 入口 | 行为 |
| --- | --- | --- |
| 注册 | `src/index.ts` | 每次挂载同步注册一个 `dsh-workflows` Provider；Host 未完成、身份不明或卸载均不提供 Skills。 |
| 授权 | `src/host.ts` | 沿用宿主认证与工作区证明，使用 owner 而非调用者提交的路径决定范围。远程配置必须通过操作员检查，写入前再核对工作区、会话与运行状态。 |
| 协议 | `src/workflows/types.ts`、`contract.ts`、`src/controls/remote-contract.ts` | `workflowsControls.workflows` 的 read、preview、save、refresh、switch；严格校验字段。界面只拿清单和元数据，不下发正文或缓存目录。 |
| 存储 | `src/workflows/host.ts` | `workflows_source_bindings` 域。一个 CAS 文档保存库、工作区覆盖和按 owner 绑定的会话。全局设置修订独立于首次绑定产生的存储修订，拒绝陈旧设置。 |
| 内容 | `src/workflows/source-tree.ts`、`loader.ts`、`cache.ts` | 磁盘和 Git 均先构造树视图，再识别集合目录、校验、读取普通资源及发布内容寻址快照。Matt 仍由 `src/provider.ts` 校验原版哈希。 |
| 组合 | `src/workflows/settings.ts`、`manager.ts` | 主项与附加包都只贡献 Skills 和资源，不注入流程提示。先解决同名，再生成原生候选。`get` 再查当前授权和版本，不能仅凭已知名称加载。 |
| 界面 | `src/client-workflows.ts`、`src/client.ts` | 使用原生插件设置入口、主题变量和可选语言服务。配置草稿、来源预览、组合预览与会话切换分开；过期请求不得覆盖新选择。 |

## 内置来源（0.3.0）

- `matt` 仍按原渠道和访问规则加载。`bilingual/mattpocock/` 是平铺的英文与中文对照资料，不进入 Matt 的加载路径。
- `@dsh/superpowers` 指向包内 `bilingual/superpowers/`，按普通 Skills 集合走通用加载器，强制 `hideCompanions: true`。配对中文稿不进入执行快照，根目录的中文索引也不是 Skill。不注册平台钩子，不在线获取上游内容。
- 两个内置项都可作主项或附加包，无需写入本地来源列表。沿用组合、同名处理、会话绑定和授权规则，不改变 Provider 优先级。安装双语资料不触发绑定变更。

## 数据与版本

SourceCache 按规范化位置、分支与资源过滤策略分组串行处理。每个自定义来源使用独立的 DSH Storage Domain（`workflows_publication_` 加来源摘要前缀，记录核对完整键）。模式、暂停、事务身份、完整稳定快照和指纹同一 CAS，先持久后切换；与工作流绑定文档分离，设置与工具不传正文。旧 guards 仅在独立记录缺失时作为升级基线；旧版已丢失的编辑者身份不能推断，保持暂停。

启动不枚举快照。通过当前授权和绑定后按需恢复，目录和正文由已校验快照重建，活跃任务仍钉住原资源。每来源只保留最近一次发布，不作历史归档。解除绑定不等于擦除备份；未绑定时不提供内容。与其他 DSH 域一样，只支持单一宿主写入。见[发布契约](workflow-design.md#刷新与会话隔离)。

- 配置页通过已授权客户端目录补充标题，宿主按核验成功的工作区列出继承和引用，历史引用仅保留匿名占用提示。
- 本地来源的 `hideCompanions` 默认关闭。开启后在完成原始资源安全检查后、解析正文链接和发布资源前剔除同目录配对中文稿。Git 来源用 `sourceCommit` 跟踪提交，`revision` 始终标识执行内容，未改变执行文件的提交不触发目录失效。

`library.sources[]` 用登记 ID 标识来源，显示名称来自登记或直接绑定设置，不以目录名为唯一键。磁盘和 Git 都在选定的根（含可选子目录）查找 `<名称>/SKILL.md` 或 `skills/<名称>/SKILL.md`。两处都匹配时报错，不合并、不递归查找；外层 `workflow.yaml` 不参与解析。

全局库使用 Host 绝对路径。`binding:null` 继承 `library.fallback`，`primary:null` 关闭插件 Skills；`matt` 和 `@dsh/superpowers` 分别指内置 Matt Pocock 和 Superpowers，`local` 携带工作区内联来源，其余为登记 ID。`extras[]` 不得重复或包含主包。`winners` 的键是 Skill 名，值是来源 ID 或表示排除插件项的 `@host`。

- 全局登记不会向所有会话注册所有来源。工作区覆盖不会修改全局默认；按 library、global、workspace 各自提交，客户端保留其他范围原值，宿主拒绝跨范围更改，仍由同一修订号防止并发覆盖。旧版无 scope 请求保留原子保存兼容性。应用到当前会话是单独的 switch，要求主会话及关联任务空闲。
- 第一次经验证的读取会固定会话选择。旧会话按 owner ID 和工作区校验，不能跨工作区复用。删除仍被默认或工作区引用的来源会被拒绝；成功删除会将残留历史引用设为关闭，防止随后重用相同 ID。普通改选不等于撤权。
- `agent/pre-step` 提前固定执行快照，避免原生列表缓存跳过 list。运行中父子共享 owner 快照；最后的相关 Agent 空闲后释放，下一次读取使用有效更新。身份与权限始终优先。手动变更已引用的库路径属于重新配置，应先等任务结束。
- Git 模式只针对本地分支，先确定提交，再从同一树读取元数据和 blob。无需 checkout、merge、fetch 或临时 Worktree；未提交文件只在磁盘模式可见。
- 活跃来源约每两秒复核一次，磁盘以文件与目录状态为信号，分支按引用检查；单来源在途加载合并。重建先校验，再原子发布。注册表失效会触发重新收集，Web 客户端自身菜单另有缓存。
- 读取错误不拼接部分包。按工作区、根路径、绑定和来源查找最后一个完整组合；最多缓存 128 个组合。无旧组合时拒绝该组。重启后可恢复有完整持久快照的最新发布内容，不保证恢复更早的历史组合。
- 运行时资源从已验证文件重建到插件私有临时目录，卸载只清理该目录，不删除持久记录。仅预览的内存条目闲置约一分钟后回收，已发布的文件保留到卸载供历史引用。频繁生成大量新版本会增加磁盘用量；宿主异常退出时可能残留临时文件。会话绑定不因退出实时列表而删除。

## 原项目耦合与兼容边界

独立包、插件、Remote、存储域、模型工具、消息来源和客户端标签均换用新标识。旧 `mattpocock_*` 工具名不作为别名。协作仪器中的 workflow、ticket、decision 仍是独立的业务记录。切换技能不重写业务历史；未启用 Matt 时不要求运行其初始化 Skill。旧总开关仍控制整个插件，单独关闭工作流则不影响协作。

原生同名规则优先，检测范围限当前 live Agent 的胜者。不能枚举被其他来源遮蔽的次席。不要同时挂载两个发布 Matt 的插件。当前版本不负责全局加载器、远程执行机器目录同步、永久历史版本归档或流程自动编排。
