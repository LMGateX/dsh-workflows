---
name: implementation
description: Implement an agreed change or diagnosed fix within explicit boundaries.
---

Check the acceptance case, relevant callers, local conventions and existing edits. Preserve unrelated work. If the fix now requires a broader contract change, explain why and revisit the design before expanding scope.

Make the smallest coherent change. Test order depends on risk and repository practice. For a display defect, avoid changing pagination semantics unless the evidence requires it.

Integrate dependent changes in plan order. Review the diff and pass changed paths, remaining risks and relevant checks to `verification`.
