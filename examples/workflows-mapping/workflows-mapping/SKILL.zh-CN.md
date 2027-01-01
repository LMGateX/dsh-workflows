---
name: workflows-mapping
description: 普通 DSH 主会话一次性配置或修复交付、裁决文档绑定。不是日常查进度、创作工作流或作业务裁决。
---

# 一次性接入已有文档

收到核对、绑定、迁址或解绑请求时按普通模式读一次，通常在会话开始时使用。不持续加载，不逐轮执行，不因文档正常更新重复绑定。咨询只解释。换会话不继承授权。

## 先核原件

1. 确认普通主会话、具体请求和指定的本地检出、分支与原件。用工作区相对路径；工作版可能有未提交内容。不切分支、不改权限、不新建进度文件、不重复登记、不代答、不改工作流。
2. 用 `workflows_mapping` 传 `request: {action:"help"}` 查安装版契约。工具不可用就说明缺口，用户也可用设置页。不借其他会话操作。
3. 只核指定类型：`request: {action:"mapped",kind:"delivery"}` 或 `request: {action:"mapped",kind:"decisions"}`。逐页原样传 `next` 到底；版本变化从头读。核实际路径、字段、适用分支、修订和健康。`mappingOmitted` 不等于空。相同绑定复用。只要求检查就到此为止。

## 只映射指定范围

- **交付**：填 `workflowId`、`source`、`batch` 和实际格式。0.37.0 单份调度日志用裸 YAML 和 `mode:"control"`，批次填计划 ID，不加普通选择器。GW1 **只绑定** `control.yaml`。不跟读旧交付册、节点报告或目标处置。`display` 只给出节点名称，不证明完成或 T。
- **普通交付表**：声明 `rows`、`key`（批次、节点）、`revision`、`display`、互斥的 `occupancy` 分组及可选的 `pause` 规则。Markdown 另填 `section`。覆盖实际阶段。若 `accepted` 仍待归还，应保留在办；把 `return_verified` 映为释放。同一节点两条独立暂停仍只算一个阻塞节点。不猜缺失阶段，不传未支持的选择器或代码。
- **裁决目录**：填 `workflowId`、`source` 和 `collection:{id,branch,layout:"monthly",prefix:"DEC",extension:"yaml"}`，沿用原集合 ID、实际检出分支、布局及文件约定。不从批次猜 ID，不覆盖章节或行字段。单份裁决文件省略 `collection`。一类绑定变了，不连带改另一类。

## 核实后退出配置流程

获准变更时用 `request: {action:"map",kind,operationId,expectedRevision,mapping}`。新操作用新号，预期修订取所选类型的 `configuration`，不用文件修订。重读全部分页，核实保存的来源、格式、修订和 `current` 状态。说明显示的是调度参考还是进度。可读不证明信息完整或已获授权。

冲突或效果不明，先核原效，不盲重试。只有操作和输入完全相同才复用操作号。仅获明确授权才用 `unmap`，交付用 `batch`、裁决用 `workflowId` 代替映射。水位保留。目录迁址须保留旧观察、核实所有旧读者已解绑，新绑定带 `handoff:{source,revision}`。不为重置历史解绑。查完结束本次使用，原任务仅按其原有授权继续。
