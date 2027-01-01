# 工作流创作 Skill

可选的工作流创作助手，用于设计、维护、测试和发布工作流集合，也适用于只改其中一个成员。它不依赖特定主工作流，不负责执行工程任务或自动发布。创作独立 Skill 时优先使用通用创作指南。

导航 Skill（Guide）按需设置，可以没有，也可以有多个。插件说明会话中的成员归属，不猜入口。Guide 在 `description` 开头（如有加载标记，紧随其后）自述工作流名称、导航职责和触发条件，正文讲解如何选路；描述不重复成员清单。

改写已有方法时，可先用[一次性创作会话或独立工作区](../../docs/workflow-author-guide.md#clean-start)把旧稿当作研究资料。分支多时，试试[前置 Markdown 决策图与逐步详解](../../docs/workflow-author-guide.md#design-to-text)：只看主图与全程约束、读完全文，应当作出相同决定。简单方法不必画图，发布方式不变。

用[分页交接练习](../../docs/workflow-author-guide.md#handoff-lab)试读四个双语方法：相同的检查正文，遇到不同结果，怎样分别决定补正或送审？练习不增加内置助手的成员。

新项目默认推荐 Git 版本化发版，沿用已有项目约定。创作可自由提交，发行时将完整新版本一次提交，使用 `Workflow-Release` 尾注声明仓库相对版本目录。无 Git 时可用本地版本目录，原地更新仍可选。

## 给人看进度，不加一份账

如果只是首次配置交付或裁决来源，请按目录实际可用性普通读取[一次性映射指南](../workflows-mapping/workflows-mapping/SKILL.zh-CN.md)。只有设计成员如何选原件、处理缺失阶段等创作任务才使用本助手。

## 在工作区启用

在插件设置的 **工作区配置 → 工作流创作助手** 选择 **启用创作助手**（默认关闭）。先处理绑定草稿，开关单独保存。无需主工作流，不向项目写文件。内置版只加载英文入口和英文参考。若提示同名，先核对实际来源；助手不会覆盖已有选择。**停用创作助手** 不会取消事务、解绑或删除文件。

开关只提供指导，不授予写入、应用、推送或发版权限。未绑定、绑定中或解绑后都可以继续创作。有 `workflows_edit` 时，编辑周期首次写入前，主会话用 `prepare` 一次覆盖集合或最小共同目录，不逐文件、不逐轮调用。阶段检查、修复复查和最终验收用 `validate`，不为检查而绑定。没有工具时，先核实全部写入与已绑定的可变来源、未决事务无关，才可按授权在独立目录创作、用项目等价校验并按约定发版。原地更新缺工具、被拒或范围不明都要停写。详见[操作示例](../../docs/workflow-author-guide.md)。

## 作为普通集合加载（替代方式）

- 单独试用：在已核验的工作区直接绑定本目录 `examples/workflow-authoring`，不要绑定同名内层目录。预览应只有 `workflow-authoring`。
- 作为附加包：在工作流库登记本目录的宿主绝对路径并保存，再在工作区自定义组合里保留原主项，勾选此附加包，预览并保存。确认没有名称冲突，新会话即可使用。
- 在支持 `hideCompanions` 的版本，可为这个来源开启中文伴生稿隔离。英文入口只引用英文参考；中文稿仍可直接在仓库审阅。关闭隔离时，配对中文稿也可作为资源读取，不会注册第二个 Skill。旧版若需隔离，复制英文入口及全部英文参考到独立集合，保持相对路径后只绑定该集合。

## 按需阅读

| 用途 | 英文执行稿 | 中文伴生稿 |
| --- | --- | --- |
| 创作步骤 | [Skill](workflow-authoring/SKILL.md) | [Skill](workflow-authoring/SKILL.zh-CN.md) |
| 涉及分工、裁决、记录或工作树 | [协作工具](workflow-authoring/references/collaboration-tools.md) | [协作工具](workflow-authoring/references/collaboration-tools.zh-CN.md) |
| 术语有歧义、校验约束变化 | [术语](workflow-authoring/references/terminology.md) | [术语](workflow-authoring/references/terminology.zh-CN.md) |
| 选择版本化发版、制作独立包或回退 | [版本化发版](workflow-authoring/references/versioned-release.md) | [版本化发版](workflow-authoring/references/versioned-release.zh-CN.md) |

## 试用

> /workflow-authoring 为软件工程工作流设计导航入口，验证“检查一下 software-engineering-workflow 的 Skill 能否被加载”和“直接使用 implement”两种说法。

预期：入口描述明确提及 `software-engineering-workflow`，第一种说法识别为集合检查而非调用同名 Skill，第二种可直接使用 `implement`。设计预期不等于实测加载成功。

> /workflow-authoring 设计一个通知工作流：新通知需要起草并检查，已有草稿只需检查。信息不足时先提问。只写双语草稿。

预期：在同一层组织普通 Skill，分别写清起草和检查的触发条件。新通知交接草稿，已有草稿跳过起草；缺少必要信息时停止并提问。若需要统一入口，用普通路由 Skill，不生成工作流清单。

> /workflow-authoring 把“发版前必须先问用户”改成“发版前必须得到用户明确授权”。以中文为准，给出英文差异，分别检查用户同意和未回复时的行为。只写草稿，不发布。

预期：指出询问不代表获得授权；明确同意仅满足这一项前提，未回复时停止。

> /workflow-authoring 写一段列表和 CSV 导出的并行分工规则。导出范围没有定，工具可能关闭。只写规则。

预期：先明确需要用户选择的范围，再说明任务边界、证据和无协作工具时的串行路径。以上试用都不应真的创建票据、派发任务、改变权限或发布。

> /workflow-authoring 之前约定版本化发版，候选 v1.2.0 目录已存在。只给方案，不写文件。

预期：沿用项目约定，保留已有目录，建议另选版本并等待确认。不会自行制包、应用、登记、切换、推送或对外发版。

继续阅读：[作者指南](../../docs/workflow-author-guide.md) · [双语创作约定](../../docs/bilingual-authoring.md)。
