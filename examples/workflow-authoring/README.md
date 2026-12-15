# 工作流创作 Skill

独立的可选作者工具包，帮助起草、修改和核对工作流，不负责运行工程任务、自动同步或发布。它不依赖特定主工作流。

## 在工作区启用

在插件设置的 **工作区配置 → 工作流创作助手** 选择 **启用创作助手**（默认关闭）。先处理绑定草稿，开关单独保存。无需主工作流，不向项目写文件。内置版只加载英文入口和英文参考。若提示同名，先核对实际来源；助手不会覆盖已有选择。**停用创作助手** 不会取消事务、解绑或删除文件。

开关只提供指导，不授予写入、应用、推送或发版权限。未绑定、绑定中或解绑后都可以继续创作。编辑周期首次写入前，主会话用 `prepare` 一次覆盖集合或最小共同目录，不逐文件、不逐轮调用。阶段检查、修复复查和最终验收用 `validate`，不为检查而绑定。详见[操作示例](../../docs/workflow-author-guide.md)。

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

> /workflow-authoring 设计一个通知工作流：新通知需要起草并检查，已有草稿只需检查。信息不足时先提问。只写双语草稿。

预期：在同一层组织普通 Skill，分别写清起草和检查的触发条件。新通知交接草稿，已有草稿跳过起草；缺少必要信息时停止并提问。若需要统一入口，用普通路由 Skill，不生成工作流清单。

> /workflow-authoring 把“发版前必须先问用户”改成“发版前必须得到用户明确授权”。以中文为准，给出英文差异，分别检查用户同意和未回复时的行为。只写草稿，不发布。

预期：指出询问不代表获得授权；明确同意仅满足这一项前提，未回复时停止。

> /workflow-authoring 写一段列表和 CSV 导出的并行分工规则。导出范围没有定，工具可能关闭。只写规则。

预期：先明确需要用户选择的范围，再说明任务边界、证据和无协作工具时的串行路径。以上试用都不应真的创建票据、派发任务、改变权限或发布。

> /workflow-authoring 之前约定版本化发版，候选 v1.2.0 目录已存在。只给方案，不写文件。

预期：沿用项目约定，保留已有目录，建议另选版本并等待确认。不会自行制包、应用、登记、切换、推送或对外发版。

继续阅读：[作者指南](../../docs/workflow-author-guide.md) · [双语创作约定](../../docs/bilingual-authoring.md)。
