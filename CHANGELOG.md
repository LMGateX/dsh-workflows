# DSH Workflows 0.1.0

首个独立发行版，仅面向 DSH `0.3.0-rc.1`。

- 默认提供原版 Matt Pocock 渠道及 27 个 Skills。每个工作区可继承默认、指定工作流、直接绑定目录或关闭插件 Skills。
- 普通 Skills 目录和可选 `workflow.yaml`；支持附加包、同名选择、来源预览和加载诊断。
- 读取工作目录或指定本地分支的任意子目录。跟踪已提交变化，保留执行中的快照，不改业务分支。
- 独立配置和协作工具，保留任务、待你裁决、Team、子代理、Worktree 和进度展示。
- 来源：[原项目 v0.24.0-alpha.22](https://github.com/LMGateX/dsh-mattpocock-skills/releases/tag/v0.24.0-alpha.22)。不自动迁移，建议先停用原插件。

## 安装与限制

下载本页 `.tgz` 附件和 `SHA256SUMS`，按[中文说明](https://github.com/LMGateX/dsh-workflows/blob/v0.1.0/README.zh-CN.md)校验后安装，不要使用自动生成的源码压缩包。仅绑定可信的 Host 目录。原生斜杠菜单可能需在会话激活后重载页面；不会自动拉取远端分支。

[工作流编写与示例](https://github.com/LMGateX/dsh-workflows/blob/v0.1.0/docs/workflow-guide.md) · [升级与回退](https://github.com/LMGateX/dsh-workflows/blob/v0.1.0/MIGRATION.md)
