# 迁移、升级与回退 / Migration

DSH Workflows is separate from the original Matt Pocock adapter. Keep your old profile backup and release archive. Never run two providers of the same bundled Skills unless you have resolved their overlapping names.

## 从原插件迁移

1. 核对 DSH 版本严格为 `0.3.0-rc.1`，保存原插件版本、配置、持久数据与原发行包。先完成在途任务，不要直接复用正在等待旧工具调用的会话。
2. 在插件管理器禁用 `@lmgatex/dsh-mattpocock-skills`。无需删除其数据。按[安装说明](README.zh-CN.md)安装 `@lmgatex/dsh-workflows`。
3. 新包使用 `dsh-workflows` 插件标识、独立的 `workflows_*` 存储和模型工具、`workflowsControls` 远程接口。默认内置 Matt 的 stable 渠道。不导入原项目协作授权、票据或历史。按需重新确认工作区与协作设置。
4. 更新项目约定中指向旧模型工具的名称，参考[协作说明](CONTROLS.md)。不要批量替换业务文档或上游 Skills。新建会话核对清单，再启用附加包。

## 从 0.2.0 升级到 0.3.0

- 等相关任务结束，备份目标 profile、`workflows_*` 存储和旧发行包。核对宿主仍为 `0.3.0-rc.1`，按[安装说明](README.zh-CN.md)校验新包。升级后核对原有渠道、默认组合、工作区和会话绑定，不需要迁移业务数据。
- 新增的 Superpowers 不会自动启用，也不会替换已有的本地同名来源。若要改用内置包，先在组合中取消对应本地包，选择内置项并预览保存；旧会话需空闲后单独切换。Matt 双语资料只供对照，不要再登记成第二份来源。
- 0.2.0 不认识内置 `@dsh/superpowers`。回退前停止写入、另存新增数据，并准备恢复升级前的兼容绑定和旧发行包。只改全局默认不能清除工作区或历史会话中的引用。

## 从 0.1.0 升级到 0.2.0

- 先等在途任务结束，备份当前 profile、旧发行包和 `workflows_*` 存储。继续使用原插件标识和存储域。既有来源默认不隐藏伴生稿；无需重建工作区、会话绑定或协作数据。
- 若管理器拒绝同名重复安装，先核对备份及旧包可用性，通过管理器移除 **DSH Workflows 包** 后再安装新归档，保留数据，不删除存储。核对插件行、启用状态、渠道、工作区选择、会话绑定和授权。完成后刷新已打开的页面。
- 旧版解析器不接受 `hideCompanions`。需要回退时，先另存升级后的新数据并停止相关写入；恢复升级前的兼容设置和旧发行包，不要整体覆盖其他插件的配置。

## 升级与回退

- 同一插件以后升级时，先查目标包的 `engines.dsh` 和迁移说明。在隔离配置中核对工作区选择、资源访问和协作工具，再对目标 profile 使用新版本的已校验发行包。不要假定新版本存储可由旧版本读取。
- 回退本次首次迁移：禁用新插件；若使用 CLI 移除 Web 包，命令为 `dsh plugin --profile web remove @lmgatex/dsh-workflows`。重新启用原版并恢复原配置，按管理器提示重启或重载。不要向旧库写入新插件的存储文档。
- 移除来源不删除源文件；移除插件不保证删除持久数据或会话记录。撤权不能撤回模型已经收到的历史文本。
- 新插件的历史会话选择保留至显式切换或来源移除，不能用退出实时会话列表推断永久删除。
