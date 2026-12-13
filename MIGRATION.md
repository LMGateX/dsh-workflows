# 迁移、升级与回退 / Migration

This is a separate plugin, not an in-place upgrade. Keep your old profile backup and release archive. Never run two providers of the same bundled Skills unless you have resolved their overlapping names.

## 从原插件迁移

1. 核对 DSH 版本严格为 `0.3.0-rc.1`，保存原插件版本、配置、持久数据与原发行包。先完成在途任务，不要直接复用正在等待旧工具调用的会话。
2. 在插件管理器禁用 `@lmgatex/dsh-mattpocock-skills`。无需删除其数据。按[安装说明](README.zh-CN.md)安装 `@lmgatex/dsh-workflows`。
3. 新包使用 `dsh-workflows` 插件标识、独立的 `workflows_*` 存储和模型工具、`workflowsControls` 远程接口。默认内置 Matt 的 stable 渠道。不导入原项目协作授权、票据或历史。按需重新确认工作区与协作设置。
4. 更新项目约定中指向旧模型工具的名称，参考[协作说明](CONTROLS.md)。不要批量替换业务文档或上游 Skills。新建会话核对清单，再启用附加包。

## 升级与回退

- 同一插件以后升级时，先查目标包的 `engines.dsh` 和迁移说明。在隔离配置中核对工作区选择、资源访问和协作工具，再对目标 profile 使用新版本的已校验发行包。不要假定新版本存储可由旧版本读取。
- 回退本次首次迁移：禁用新插件；若使用 CLI 移除 Web 包，命令为 `dsh plugin --profile web remove @lmgatex/dsh-workflows`。重新启用原版并恢复原配置，按管理器提示重启或重载。不要向旧库写入新插件的存储文档。
- 移除来源不删除源文件；移除插件不保证删除持久数据或会话记录。撤权不能撤回模型已经收到的历史文本。
- 新插件的历史会话选择保留至显式切换或来源移除，不能用退出实时会话列表推断永久删除。首次发布没有更早的同名版本可做原位降级测试。
