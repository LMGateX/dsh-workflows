# DSH Workflows 工作流

[English](README.md) · [获取 v0.21.0](https://github.com/LMGateX/dsh-workflows/releases/tag/v0.21.0) · [使用与编写指南](https://github.com/LMGateX/dsh-workflows/blob/v0.21.0/docs/workflow-guide.md) · [协作管理](CONTROLS.md)

让每个 DSH 工作区选择自己的 Skills 集合。默认使用内置 Matt Pocock，也可选择团队维护的目录。模型可见主工作流和附加包的有效成员归属，不注入流程指令，也不自动加载入口。任务、待你裁决、Team、子代理和 Worktree 管理不要求使用某套工作方法。

**权限提示：`workflows_skill_use` 是独立工具。** 按工具名限制 `skill` 的部署须同时覆盖新入口。未覆盖它的第三方动态审批组合不适用。目录可见不授予执行权限。

在 Web 插件设置的 **Skill 加载器** 中可选择下次启动改用 Workflows。默认原生；安装、升级和保存都不会自动切换。**协作与提醒 → 允许持久化加载** 独立控制全局与工作区（缺省允许），不是接管开关。见[实际使用与尾查](docs/workflow-guide.md#temporary-uses)。

## 上下文回收

用途结束立即停用，旧文不代表仍有效。全局或工作区可选**智能回收**（默认均衡）或**仅随压缩回收**，撤权优先。弹性工作线程只计算插件自己的大批回件索引，不接管 DSH 调度或打开会话日志。升级不会打开已关闭的加载器或收件箱。见[设置与使用](docs/workflow-guide.md#recovery)。

## 工作区收件箱（0.21.0）

**长会话优化。** 空步不再逐个核查历史子会话。选中件在可验证时按确版和发送者恢复；真实交接和显式全量读取仍核完整覆盖。已持有原件时可给 `list` 加 `excludeVersions: [{itemId, version}]`；核对全部未结状态时不加过滤，缺原文用 `versions` 重取。两者不能同时传。

普通读取优先复用已经展示的确版正文，不回头擦掉先前的工具输出。普通读取后再转为持久选用，可能保留一份历史和一份当前受管正文。工具原值不变。见[使用示例与边界](CONTROLS.md#reuse)。

**当前收件箱**显示工作区已保存的开关和来源，动态生效，无需重启。可在同一卡片的「查看主会话」中选择会话，核对新件走 Workflows 短通知还是原生投递及原因。没有选择时只显示工作区状态；无法确认时标为未核实。

在 Web 插件设置的「Skill 加载器」旁找到**收件箱 → 由 Workflows 接管收件箱**。无需先选会话或切换加载器。全局默认初始为「关」。选工作区，选「继承全局」「开」或「关」，点「保存工作区设置」。继承会移除本区覆盖。核对来源和投递说明；保存未确认先重读，已保存不等于已接管。

- **关时走原生投递。** 开启后，合格的直属消息和宿主结算首次进入模型时以短通知代替全文。回执、唤醒和取消仍归 DSH。普通主会话须启用完整协作、允许完整记录且本步收件工具实际可用。Team、仅待你裁决、无法核实的情形仍走原生。新会话沿用；已有会话从下一安全边界起切换新件，在途不改道。
- **每位协调者默认只能读取、处置自己主会话的直属回件。** 已有会话授权、拒绝和撤权优先。从 0.17.0 升级不自动接管。在「会话授权、责任与提醒」中另设本人（操作员）与成员权限、L0/L1 提醒。右栏「在办与例外」记录已有责任，关联不派工。L0 不关闭短通知。按名称限制工具时请覆盖 `workflows_inbox`、`workflows_responsibility`。
- **先看原件再处置。** `workflows_inbox` 的 `list` 一次查当前和待选原文；同一请求内重复查阅复用相同版本，压缩后只自动补回仍有权且缺失的 `current`。本人获权后在右栏「未结回件」按发送者或接收序号核对原文、停止原因，有事实权可查入队时责任。只有核实 `replyTo.agent` 才按该地址用原生 `send_message` 回信。办完某版不连带办结另一份结算，也不等于签收。
- **异常中断后**，已持久化的取消有效；未落盘的取消可能按原 ID 退回。已入步却交接不明的件保留原件引用，在下一次合格原生工作请求提示待核（`delivery=uncertain`）。请人工核对原生记录，不自动重发、不另唤醒。要退回原生投递，请在工作区保存「关」，不直接降级。原权限下仍可找回未结件。

**待你裁决**：展开事项就能先读完整问题和全文背景，再看选项、推荐及影响，无需另开背景或翻找聊天。输入区点选只插入草稿，须亲自发送，也可在右栏登记答复。

**推荐支持预授权**：在输入区摘要点「裁决设置」（有待答事项时点「待你裁决 N」），选择期限，点「显式开启推荐支持」，核对范围后点「确认开启」。取消或在确认前改期限不会保存。该授权只适用于本主会话及当前受权后代中新建且符合条件的事项，不授予执行权限。保存后请看实际生效状态。

持续方法按窗口净余量供给，不再把宿主触压线当作第二个上限。见[操作说明](CONTROLS.md#session-delivery)及[升级注意事项](MIGRATION.md)。

## 安装

仅支持 [DSH 0.3.0-rc.4](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.4)。以下示例面向 Linux Web 配置，需 GitHub CLI。按授权备份目标配置。**只有从旧 Matt Pocock 适配器迁移时**才先停用 `@lmgatex/dsh-mattpocock-skills` 以避免重名；同包升级不需要先禁用或卸载 `@lmgatex/dsh-workflows`。如必须保留降级可能，升级前先看[迁移与回退](MIGRATION.md)。请下载发行附件，不是 GitHub 自动生成的源码压缩包。

要让模型调用 Skill 或协作工具，请新建**标准模式**会话。内置**聊天模式**只向模型提供可用的网页工具；出现斜杠菜单候选不代表聊天模式能加载 Skill。

以下为 **0.21.0 示例**，请在对应发行附件和校验清单可用后执行：

```sh
gh release download v0.21.0 --repo LMGateX/dsh-workflows -p 'lmgatex-dsh-workflows-0.21.0.tgz' -p 'SHA256SUMS'
sha256sum -c SHA256SUMS
dsh plugin --profile web add "$PWD/lmgatex-dsh-workflows-0.21.0.tgz"
```

按插件管理器提示完成安装，刷新 Web 后确认加载的是对应版本。保留在用的 DSH 和资料；不要为接管编辑预设。目录位于 **DSH Host 所在机器**，仅选择模型获准读取的可信内容。

如需接管 Skill 加载器，勾选「由 Workflows 接管 Skill 加载器（重启生效）」并单独保存，获准重启同一 Web 配置档后，逐项核对 Standard、PTC、Creator 的 **当前加载器** 和会话工具。仅支持出厂声明，不抢占自定义，不给 Chat、Minimal 补工具。实际有 `mode` 时可直接持续选用，`[mode=persistent]` 前缀要求显式 `persistent`。下一步见完整正文才能复用；`check` 的 `complete` 不是业务通过。

退回时取消勾选、核对活动用途与未知范围、确认影响并保存，重启后核实原生。退回不结束用途；关闭持久化则使范围内用途失效。**降级不要直接换包**，见[迁移与回退](MIGRATION.md)。

## 本会话工作方法

作者可在 Skill 提供可选短指导。受托人通过 `workflows_role` 明确[选用或清除](docs/workflow-guide.md#personal-role)，仅查阅其他 Skill 不换职责。提示不授予权限；普通与 Team 模式只提供协作事实，派工方式由工作流决定。

**可选模型提示（默认关闭）。** 操作者可在启动目标 profile 时用 `--patch <路径>` 配置覆盖层设置 Host 行 `dsh-workflows` 的 `eventReminders`。不是工作区或浏览器的复选框，不弹窗。覆盖会替换整行 `config`，请保留现用渠道、委派等字段。以下示例仅适用于其他选项均为默认值的配置：

```yaml
- id: dsh-workflows
  config:
    channel: stable
    delegate: false
    eventReminders: true
```

使用完整协作，允许完整记录且本步可用 `workflows_record`。获权协调端还须明确选用[声明事件提示的工作方法](docs/workflow-author-guide.md#event-reminders)。收到直属消息或结束通知时，本步可附一条指路语，不额外唤醒或自动执行。关闭不影响原生消息。

## 版本化工作流

在 **工作流库 → 添加工作流** 选择 **版本化工作流（推荐）**，输入可信目录，识别后核对发行分支和版本，确认导入一次即可。到工作区选择 **跟随最新稳定版** 或 **固定指定版本**。登记不等于启用。新会话默认跟随工作区；旧版已存绑定保持固定，可在空闲时解除固定或单独指定主版本。

使用 `/workflow-authoring` 做 [Git 版本化发布](docs/versioned-releases.md) 时，创作可自由提交，只有发行步骤要求在一个提交内完整新增版本目录。标题写明工作流和版本，尾注如 `Workflow-Release: software-engineering-workflow/releases/v0.1.3`。插件在使用和读取或刷新设置时核对指定本地分支、声明和实际提交树，不拉取远端。非 Git 版本目录手动检查更新。

## 使用内置 Skills

在「工作流与 Skills → 工作区配置 → 工作流创作助手」点「启用创作助手」，即可使用 `/workflow-authoring`。默认关闭，无需启用主工作流。未绑定的集合也能检查，不会自动绑定或发布。

先与助手约定完成标志，例如中英文稿统一发版。首次写入前，主会话用 `workflows_edit` 的 `prepare` 传入集合或最小共同目录的工作区相对路径。只在需要保护时恢复或新建事务。遇到 `blocked` 先停笔协调，部分事务可能已经开始。事务保护的是已发布版本，不锁文件。

范围内跨文件、跨轮修改不必重复准备。扩大范围、绑定变化、接管、换会话或先前结果不再可信时重新确认。阶段检查与最终验收用 `validate`。提交或推送不会结束事务。达到约定节点后逐来源预览，获准才在本地应用，最后用 `status` 核验。明确放弃才取消。Git 推送、外部发版另需授权。

初始默认仍是 Matt Pocock。想只在一个项目试用 **Superpowers**，展开「工作流与 Skills」，在「工作区配置」选「本工作区自定义」。将它设为主工作流，或保留原主项、在附加包中勾选它。预览并保存后，新建会话试用 `/using-superpowers`。内置 15 项 Skills 及配套资源，不安装平台钩子，也不提供上游平台专用工具。升级不会改选工作流。

中文对照索引：[Matt Pocock](bilingual/mattpocock/README.md) · [Superpowers](bilingual/superpowers/README.md)。阅读无需启用或绑定目录。中文译稿仅供参考，执行以英文原文为准。Matt 沿用原渠道，不新增入口；内置 Superpowers 始终隔离配对中文稿。

## 原地更新已绑定的本地工作流

在「工作区配置 → 来源更新」选择更新方式。默认自动：首次加载后，连续保存合并到最后一次检测到变化的 15 秒后再校验。手动模式只提示变化，点「校验并应用」才生效。指向同一位置、分支及过滤策略的来源共享更新状态。运行中的任务及子代理继续使用原快照。

长时间改写前，先选已有会话，点「开始编辑」。编辑事务没有时限，无需续约。重启后可用原会话继续编辑。DSH 会先核对访问权限，再从持久化的稳定快照恢复 Skill 正文和资源，不会发布未完成的修改。

预览候选版本、检查交接关系后，点「完成编辑并应用」。取消编辑会暂停发布，不会回滚磁盘文件。内置创作助手使用 `workflows_edit` 执行这些步骤。要换会话继续改写，请在「来源更新」选择目标会话并确认接管，原事务 ID 随即失效。

## 配置本地工作流

**工作流库 / 全局默认 / 工作区配置** 分别保存；已有会话在工作区内切换。新建自定义来源默认从执行资源排除同目录配对的中文伴生稿，可取消勾选。旧来源保持原选择；同一家族各版本设置不一致时，先统一策略再新增版本。是否保留译稿都只认 `SKILL.md` 为入口。安装包附[创作指南](docs/workflow-author-guide.md)、[工程示例](examples/engineering-workflow/README.md)与[内置创作助手](examples/workflow-authoring/README.md)，不自动启用。

1. 展开「工作流与 Skills」，确认工作区。只希望改变当前项目时，选「本工作区自定义」，不要改全局默认。
2. 将主工作流设为「直接绑定目录」。若工作区为本源码仓库，可填写 `examples/notice`；或填任意 Host 可读目录。填写来源显示名称。
3. 预览并保存。新会话可用 `/draft-notice`、`/check-notice`。固定会话需空闲后显式切换。原生菜单可能缓存旧结果，Agent 激活后可重载页面。
4. 跨分支共享时设置仓库根路径、本地分支 `main`、子目录 `engineering/process`。只读提交，不会切换分支或拉取远程。调试未提交的内容时切回工作目录模式。
5. 从全局库选附加包，按来源解决重名。只想保留协作时，关闭主工作流，不要关闭插件总开关。

插件只识别集合根下的 `<名称>/SKILL.md` 或 `skills/<名称>/SKILL.md`，忽略外层 `workflow.yaml`。两处都有时会报错，请明确选 `skills/` 子目录或拆分集合。只想试用单个 Skill，可绑定 `examples/notes`，调用 `/brief-note`。

[迁移与回退](MIGRATION.md) · [实现与技术边界](https://github.com/LMGateX/dsh-workflows/blob/v0.21.0/docs/architecture.md) · [验收记录](https://github.com/LMGateX/dsh-workflows/blob/v0.21.0/docs/release-validation.md) · [开发计划](https://github.com/LMGateX/dsh-workflows/blob/v0.21.0/docs/workflow-design.md)

基于 [LMGateX/dsh-mattpocock-skills v0.24.0-alpha.22](https://github.com/LMGateX/dsh-mattpocock-skills/tree/v0.24.0-alpha.22) 独立开发。[MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)。
