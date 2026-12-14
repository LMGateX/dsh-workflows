# Terminology and behavior checks

Use the project glossary first. Add only ambiguous terms, with the scope, preferred wording and a counterexample. A term can mean something else in another project.

| 中文 | English | Test the distinction |
| --- | --- | --- |
| 明确授权 | explicit authorization | Asking is not obtaining permission. Silence does not grant it. |
| 用户裁决 | user decision | An agent recommendation is not the user’s choice. |
| 直属子代理 | direct child agent | A descendant several levels down is not a direct child. |
| 票据 | ticket | A branch name alone does not establish a ticket assignment. |
| 路由 Skill | router Skill | Recommends a path in prose; it does not schedule tasks. |

Preserve `MUST`, `MUST NOT`, `SHOULD` and `MAY` as distinct obligations. Check the scope of negation and exceptions: “only if approved” states a prerequisite, not a command to proceed whenever approved. Keep Skill and tool names, IDs, paths, commands, enum values and placeholders stable. Check the links in each version separately.

Example: replace “Ask before publishing” with “Do not publish without explicit authorization for this release.” This tightens the rule. With approval for the specified release, check the remaining prerequisites; with approval only for a preview, stop. Report both as expected behavior unless actually tested.
