# 工作流创作 Skill

独立的可选作者工具包，帮助起草、修改和核对工作流，不负责运行工程任务、自动同步或发布。它不依赖特定主工作流。

## 加载

- 单独试用：在已核验的工作区直接绑定本目录 `examples/workflow-authoring`，不要绑定同名内层目录。预览应只有 `workflow-authoring`。
- 作为附加包：在工作流库登记本目录的宿主绝对路径并保存，再在工作区自定义组合里保留原主项，勾选此附加包，预览并保存。确认没有名称冲突，新会话即可使用。
- 在支持 `hideCompanions` 的版本，可为这个来源开启中文伴生稿隔离。英文入口只引用英文参考；中文稿仍可直接在仓库审阅。关闭隔离时，配对中文稿也可作为资源读取，不会注册第二个 Skill。旧版若需隔离，复制英文入口及两份英文参考到独立集合，保持相对路径后只绑定该集合。

## 按需阅读

| 用途 | 英文执行稿 | 中文伴生稿 |
| --- | --- | --- |
| 创作步骤 | [Skill](workflow-authoring/SKILL.md) | [Skill](workflow-authoring/SKILL.zh-CN.md) |
| 涉及分工、裁决、记录或工作树 | [协作工具](workflow-authoring/references/collaboration-tools.md) | [协作工具](workflow-authoring/references/collaboration-tools.zh-CN.md) |
| 术语有歧义、校验约束变化 | [术语](workflow-authoring/references/terminology.md) | [术语](workflow-authoring/references/terminology.zh-CN.md) |

## 试用

> /workflow-authoring 设计一个通知工作流：新通知需要起草并检查，已有草稿只需检查。信息不足时先提问。只写双语草稿。

预期：在同一层组织普通 Skill，分别写清起草和检查的触发条件。新通知交接草稿，已有草稿跳过起草；缺少必要信息时停止并提问。若需要统一入口，用普通路由 Skill，不生成工作流清单。

> /workflow-authoring 把“发版前必须先问用户”改成“发版前必须得到用户明确授权”。以中文为准，给出英文差异，分别检查用户同意和未回复时的行为。只写草稿，不发布。

预期：指出询问不代表获得授权；明确同意仅满足这一项前提，未回复时停止。

> /workflow-authoring 写一段列表和 CSV 导出的并行分工规则。导出范围没有定，工具可能关闭。只写规则。

预期：先明确需要用户选择的范围，再说明任务边界、证据和无协作工具时的串行路径。以上试用都不应真的创建票据、派发任务、改变权限或发布。

继续阅读：[作者指南](../../docs/workflow-author-guide.md) · [双语创作约定](../../docs/bilingual-authoring.md)。
