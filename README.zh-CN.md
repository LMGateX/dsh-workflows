# DSH Workflows 工作流

[English](README.md) · [获取 v0.2.0](https://github.com/LMGateX/dsh-workflows/releases/tag/v0.2.0) · [使用与编写指南](https://github.com/LMGateX/dsh-workflows/blob/main/docs/workflow-guide.md) · [协作管理](CONTROLS.md)

让每个 DSH 工作区选择自己的工作流。默认保留内置 Matt Pocock，也可以直接用普通 Skills 集合或自带 `workflow.yaml` 的团队工作流。一个主包决定入口与阶段，可选的附加包补充技能。任务、待你裁决、Team、子代理和 Worktree 管理不要求使用某套工作方法。

## 安装

仅支持 [DSH 0.3.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1)。以下示例面向 Linux Web 配置，需 GitHub CLI。先备份目标配置；如已安装原插件，先禁用以避免重名。请下载发行附件，不是 GitHub 自动生成的源码压缩包。

```sh
gh release download v0.2.0 --repo LMGateX/dsh-workflows -p 'lmgatex-dsh-workflows-0.2.0.tgz' -p 'SHA256SUMS'
sha256sum -c SHA256SUMS
dsh plugin --profile web add "$PWD/lmgatex-dsh-workflows-0.2.0.tgz"
```

按插件管理器提示决定是否重启，刷新 Web 后进入插件设置。目录位于 **DSH Host 所在机器**。只选择可信内容，模型可以读取其中的指令。

## 第一次配置

**工作流库 / 全局默认 / 工作区配置** 分别保存；已有会话在工作区内切换。来源可选「识别中文伴生文件」。安装包附[创作指南](docs/workflow-author-guide.md)、[工程示例](examples/engineering-workflow/README.md)与[可选创作包](examples/workflow-authoring/README.md)，不自动启用。

1. 展开「工作流与 Skills」，确认工作区。只希望改变当前项目时，选「本工作区自定义」，不要改全局默认。
2. 将主工作流设为「直接绑定目录」。若工作区为本源码仓库，可填写 `examples/notice-b`；或填任意 Host 可读目录。普通 A 格式不需要描述文件，B 格式可配置阶段。
3. 预览并保存。新会话可用 `/draft-notice`、`/check-notice`。已绑定会话需空闲后显式切换。原生菜单可能缓存旧结果，Agent 激活后可重载页面。
4. 跨分支共享时设置仓库根路径、本地分支 `main`、子目录 `engineering/process`。只读提交，不会切换分支或拉取远程。调试未提交的内容时切回工作目录模式。
5. 从全局库选附加包，按来源解决重名。只想保留协作时，关闭主工作流，不要关闭插件总开关。

[迁移与回退](MIGRATION.md) · [实现与技术边界](https://github.com/LMGateX/dsh-workflows/blob/v0.2.0/docs/architecture.md) · [验收记录](https://github.com/LMGateX/dsh-workflows/blob/v0.2.0/docs/release-validation.md) · [开发计划](https://github.com/LMGateX/dsh-workflows/blob/v0.2.0/docs/workflow-design.md)

基于 [LMGateX/dsh-mattpocock-skills v0.24.0-alpha.22](https://github.com/LMGateX/dsh-mattpocock-skills/tree/v0.24.0-alpha.22) 独立开发。[MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)。
