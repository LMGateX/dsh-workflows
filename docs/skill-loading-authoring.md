# 作者指导与加载文案｜0.16.0

本页是[加载规格](skill-loading-spec.md)的文案约定。实际参数与分支见[使用指南](workflow-guide.md#temporary-uses)。标记、参数和检查结果的拼写在中英文中相同。通用规则不依赖工程工作流。

<a id="chapter"></a>
## 内置 `workflow-authoring` 双语短节

下列四段对照[English](../examples/workflow-authoring/workflow-authoring/SKILL.md) 的 **Compose** 与[简中](../examples/workflow-authoring/workflow-authoring/SKILL.zh-CN.md) 的**编写**。生效正文以包内上述文件为准。

### Keep each method short and complete

Write for the next decision. In `description`, distinguish the caller, trigger and result from the nearest alternative. Do not outline the procedure. For required persistence use the loader’s exact marker (`[mode=persistent]` where supported) in both languages.

Place each action with its observable result, limits and exceptions. Shorten wording, not obligations. Cut redundant examples; keep the smallest contrast that prevents a mistake. Never hide a required rule in an optional resource. Split only an independently useful outcome with its own exit. The caller names the trigger, inputs, recipient and return check.

Distinguish **load** from **apply**. For continued use specify the purpose, how to restore missing instructions, the fallback and when to release. Reuse complete current text where both loader and workflow allow it; apply each required check to fresh facts. Honor mandatory calls. A receipt is not the method.

Compare routing, actions and exits before and after on a real request, a near miss and a must-stop case. Include extra reads when judging savings.

### 让每个方法短而完整

围绕下一项决定写。`description` 写调用者、触发条件和结果，区分最易误选的相邻入口，不复述步骤。要求持续使用时，两种语言用加载器规定的同一标记（支持时为 `[mode=persistent]`）。

把动作、可观察结果、限制和例外放在一起。精炼表达，不削减义务。删重复例子，留下能防止误判的最短对照。不得把必守规则藏在可选资源里。能独立产出、有自己的退出点才拆。调用方写触发、输入、接收方和回验。

区分**加载**和**应用**。持续使用时，说明用途、缺文恢复、不可用时的处理及释放时机。仅在加载器与生效工作流都允许时复用完整有效的正文；每次用新事实执行必要检查。有强制调用要求仍须照做。回执不是方法。

用真实请求、易误选的近邻和必须停止的情形，对比改写前后的选路、动作和退出。评估节省时计入额外重读。

### 编写指南中的示例，不强塞入每一篇 Skill

```yaml
description: "[mode=persistent] Assigned editor only. Apply the publication checks before each handoff, even after a preview."
```

```yaml
description: "[mode=persistent] 仅受托编辑使用。每次交接前都要执行发布检查，即使已经预览。"
```

仅用短标记说明加载要求，正文仍须说清委派、何时重判、退出、工具缺失时怎么做。非标记方法也能按需持续。标记不授予发布权、不自动选用、不影响用户可调与模型可调的区分。YAML 以 `[` 开头的描述须整体加引号。若 Guide 也带标记，除去此前缀后首句仍从集合名和导航角色开始。不要把工程集合的 180 字符、8 KiB 复查线当成通用拒收条件。

<a id="contract"></a>
## 模型可见合同

只在替换加载器实际生效且允许持久化时使用以下规则。初始目录、替换目录、工具定义与 PTC SDK 共用相同字面量；按各自职责分配，不重复注入整段。保留原生关于目录完整性、有效名称、直接用户调用和权限的限制。

**目录（初次、更新同义）**

> Use the current catalog. For a named or clearly matching Skill, obtain its complete instructions by exact name before acting. `[mode=persistent]` means you MUST load with `mode="persistent"` if missing. Reuse a complete active method without reloading only when the effective workflow allows it. Honor mandatory calls. Apply each required check to current facts; never reuse a past decision. A user-supplied complete direct invocation does not need another ordinary read.

**`skill` 工具与参数**

> Load a Skill by its exact catalog name. `[mode=persistent]` requires `mode="persistent"`. Otherwise choose `mode="normal"` for one read or `mode="persistent"` for continued use. A persistent receipt is not the body. Confirm the complete method in the next Workflows section.

- `name`：当前目录中的准确名称；`mode`：`normal` / `persistent`，未标记默认 `normal`。已标记但未传或传错时，提示 `Requires mode="persistent"`。
- `persistent` 示例：`skill({name:"editor", mode:"persistent"})`。首次选择产生一个可查用途；同版同用途重试或重读不加一。要一起保持的方法由工作流一次声明所需集合，声明不代为加载或授权。变更的操作号、修订、用途及结果未明的处理见[计划中的操作规则](skill-loading-plan.md#operations)。
- 没有真实 `mode` 参数时，只按当前 `skill` 接口调用。不得生成不受支持的参数或宣称“已持久化”。未接管时不改原生工具声明。

**`workflows_skill_use` 使用期操作**

> Check required Skill bodies, inspect current uses or end by `useId`. `check` is read-only: name the required methods, not the business intent. `complete` describes this check only, not the next step or a business verdict. Add a use only when it must end independently.

```ts
// PTC example: this is the end of the existing program, not another turn.
const state = await tools.workflows_skill_use({
  request: { action: "check", required: ["editor", "publication-check"] }
})
inspect(state)
```

```jsonl
{"status":"complete"}
{"status":"incomplete","missing":[{"skill":"publication-check","reason":"not-provided"}]}
{"status":"unknown","reason":"unverified"}
```

这是短结果约定，`not-provided` 不表示永久失效。`required` 是独立非空集合，不从已选清单反推，不接受 `intent`。同一程序先等上一项工作完成，再查询；保留原工作结果，短反馈用 `inspect` 或等效区段送达。已有等价反馈不再输出。若缺文可获准补载，不依此回执在原程序直接作出需要新指令的决定。后续组装才是当前依据。

<a id="settings"></a>
## 设置页和错误文案

| 位置 | 中文 | English |
| --- | --- | --- |
| Profile | 由 Workflows 接管 Skill 加载器（重启生效） | Use the Workflows Skill loader after restart |
| 状态 | 当前加载器 / 下次启动 / 待重启 / 未能确认 | Current loader / Next startup / Restart required / Unverified |
| 提示 | 保存不会重启 DSH。关后重启将恢复原生加载器。 | Saving does not restart DSH. Turn off and restart to restore the native loader. |
| 全局 / 工作区 | 允许持久化加载 · 继承全局 / 开 / 关 | Allow persistent loading · Inherit / On / Off |
| 撤回 | 禁止后停止提供持续正文，原用途失效；普通读取与个人提醒不受此项影响。 | Turning this off invalidates uses and withdraws persistent bodies. Ordinary reads and personal reminders are unchanged. |
| 预算 | 新方法未加入：余量不足。已在用的方法未被挤出。 | Not added: insufficient headroom. Existing methods were not displaced. |
| 未接管 | 此预设采用其他声明，未接管；请检查实际来源。 | Another declaration controls this preset. Check its source. |

“已保存”只用于收到确定回执；“当前加载器”按实际预设与模块证据显示，混合时分行，不能用单一全局绿灯。实际已缺文、撤文未证实、策略冲突、来源失效和结果未知各报真实状态。不得把技术检查称为“决策通过”。
