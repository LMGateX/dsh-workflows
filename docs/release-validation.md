# DSH Workflows 验收计划与结果记录

下表区分自动验证、组合测试与未覆盖范围，证据和复现步骤见下文。

| 编号 | 操作与判据 | 状态 |
| --- | --- | --- |
| V01 | 对照原标签与新包的构建、渠道、Skill 名称及正文、协作入口；验证旧插件配置未改变 | 基线、命名空间与隔离安装通过 |
| V02 | 三种目录分别覆盖 A/B；从非 Home 目录读取相对资源；测试空目录、双匹配、错误入口和不可读路径 | 格式、目录、资源与异常样例通过 |
| V03 | 并开两个不同绑定的工作区和一个关闭工作流的工作区；分别检查列表、斜杠调用、按名称读取和全局默认变化 | 原生 Registry、Agent、工具及 DOM 分项通过；未实测冷浏览器菜单 |
| V04 | 业务分支缺少目标目录时绑定自选分支；只推进目标分支，比较两端实际提交、正文、相对资源及工作树前后状态 | 通过 |
| V05 | 连续保存、手动刷新、破坏描述文件、删除并恢复分支；记录变更到可用的时间、错误提示、旧版本状态和恢复结果 | 自动与手动刷新、失败恢复通过 |
| V06 | 执行中更改绑定及内容，检查父子任务、Worktree、重启恢复、明确撤权以及过期刷新结果 | 存储重开、运行冻结、撤权及 UI 分项通过 |
| V07 | 主包与两个附加包制造重名，再与宿主重名；验证解决前后的实际调用对象和移除效果 | 通过 |
| V08 | 交叉检查 Matt、外部 A、自建 B、无工作流与协作关闭、仅裁决、完整协作；按计划第 5 阶段逐项回归，特别覆盖慢进度读取和权限变化 | 分项回归通过；非全排列 |
| V09 | 从干净检出按公开说明构建、安装、升级及回退；核对发布目标、许可、第三方声明、制品与版本说明 | 构建及隔离安装通过；首版无同名旧版可升级 |

## 验证环境与复现

- Linux、Node 24.22.3、pnpm 11.8.0、Git 2.47.2。使用单独安装的 `@deepseek-ai/dsh@0.3.0-rc.1` 及匹配 SDK，参见[原版复核](upstream-baseline.md)。每次运行使用空白 HOME、DSH_HOME、TMPDIR，禁用遥测。没有把插件装进日常使用的 DSH。
- 源码：`pnpm install --frozen-lockfile --ignore-scripts`，`pnpm run build`，`node scripts/verify-vendor.mjs`，`node --test --test-concurrency=5 tests/*.test.mjs`。宿主相关变量和发行源检出要求见原版复核。
- 严格打包：在干净提交执行 `node scripts/verify-package.mjs --prepack`，再运行 `pnpm pack --json --skip-manifest-obfuscation --out <绝对路径>`；记录 SHA-256、字节、提交及 pnpm 版本，设置为只读，使用 `verify-package.mjs --tarball` 核对精确清单、模式、逐字节内容及生成物。
- 原生安装：`scripts/verify-isolated-dsh.mjs` 对检出和只读归档分别创建新的 headless 配置，核对配置、渠道和原生 Registry；`tests/plugin-manager-compatibility.test.mjs` 另测 Web 组成下的真实 PluginManager 与 Typert 调用，不启动 Web 监听。
- 归档绑定：按原版复核设置 `DSH_MATTPOCOCK_BUNDLE_ROOT` 和 `DSH_CONTROLS_CLIENT_BUNDLE`，另传只读 `DSH_CONTROLS_TARBALL` 和 `DSH_CONTROLS_TARBALL_SHA256` 重跑。绑定入口使用解包代码；源码专用测试仍检查检出，不能把两轮数量相加当作不同用例。

## 2026-12-14：0.1.0

1. 先对原标签执行独立验证，详见[结果](upstream-baseline.md)。导入后首次子集 142 项通过。首轮迁移回归有 59 项失败：新增语言服务被错误写成强依赖、测试只处理 controls 子目录、历史工具改名前后排序发生变化、开发中生成物未同步。改用可选语言服务，扩展测试解析范围，校正排序并统一重建，UI 专项 97 项、其余复测子集 123 项通过。
2. 注入错误的 idle 参数曾导致快照测试未释放；按真实事件传入 ID 后通过。新原生重名测试也明确区分无会话工作区编辑与目标会话已首次读取的情形。干净检出 `108aebd` 全量 1,896 项通过。
3. 初次绑定裸归档 1,895 项通过、1 项失败：未安装依赖的解包目录没有 yaml。真实安装正常。测试夹具现在验证归档声明的 yaml 版本与锁定版本一致后再解析；真实安装测试仍由插件管理器直接消费归档。新增宿主同名和 A/B 示例组合用例。
4. 最终候选 `a052ecb55590a9ee00485bae7750ce8f3ee47d90`：严格验包 203 个普通文件、0 符号链接、724598 字节，SHA-256 `397c9c300933b6d98744abadcdc2697293f9a098f35eadd23c9fb95a2037f801`。源码和归档的独立 headless 安装报告逐字节一致，stable、beta 分别 27 项；未经核验的工作区拒绝加载。 源码全量与绑定只读发行包两轮各 **1,898 项通过、0 失败、0 跳过**。

## 验收边界

- 原生 Agent、Remote 及 Registry：`tests/plugin-manager-compatibility.test.mjs`、`workflow-host.test.mjs`、`workflow-manager.test.mjs`。覆盖安装、切换、配置恢复、操作员限制、子代理归属、跨工作区同名内容及冲突。未在个人 profile 或实际浏览器中操作。
- 加载与刷新：`tests/workflow-loader.test.mjs`、`workflow-manager.test.mjs`。临时仓库和两个 Worktree 验证分支读取；另用双工作区真实注册表验证无需点击刷新的变化通知，单次约 2.1 秒，不是性能保证。
- 协作与 UI：原生激活、DOM 操作、慢响应、裁决、Team、历史、工具选择、Worktree 等按测试场景覆盖，并非每种工作流与每种协作模式的全排列实机验收。未调用真实模型、未启动替代服务器、未做人工视觉验收或多版本原位升级。冷会话斜杠菜单限制见[宿主分析](host-capabilities.md)。
