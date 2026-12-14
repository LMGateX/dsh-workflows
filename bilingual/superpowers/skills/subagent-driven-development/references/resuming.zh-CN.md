# 从已有台账恢复执行

这是 superpowers:subagent-driven-development 的一部分。此计划的工作区中已有台账 `<workspace>/progress.md`。

如果台账首行指向你的计划文件，凡是有 `Task <N>: complete` 记录的任务都已完成——不要重新派发；从第一个没有该记录的任务继续。如果某个任务的最后一条记录是修复轮次，说明它仍在修复循环中：从下一轮继续。如果台账首行指向另一个计划文件，或旧的扁平路径 `.superpowers/sdd/progress.md` 下有遗留台账，那就是其他计划的进度：保留原样，为自己的计划新建台账。
