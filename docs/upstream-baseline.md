# 原版基线：v0.24.0-alpha.22

2026-12-14（UTC+08:00），[V01](release-validation.md) 的原版侧。独立检出 [LMGateX/dsh-mattpocock-skills 标签](https://github.com/LMGateX/dsh-mattpocock-skills/tree/v0.24.0-alpha.22)，`git describe --tags --exact-match` 与 `git rev-parse HEAD` 确认提交 [`0a91d8c7fa78683b55ba219650f8e38a3fd79a30`](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/package.json)。以下结果针对原包 `@lmgatex/dsh-mattpocock-skills`，不能替代新包的回归、安装或工作区隔离验收。

## 原版实测

Linux，Node 24.22.3、pnpm 11.8.0。独立临时 HOME、TMPDIR、DSH_HOME，清空继承环境后用 npm 11.19.1 拉取 [DSH 0.3.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1)（禁用安装脚本），核实 CLI 版本。按[开发说明](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/README.md#current-development-verification)与[验包器](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/scripts/verify-package.mjs)验证。

| 验证 | 结果 |
| --- | --- |
| 冻结依赖、Host 编译、Client 类型检查及构建、干净树 prepack | 通过；78 项生成文件，Client JS 605,435 字节 |
| 分发源再生成比对、vendor 校验 | 通过；85 个文件、296,048 字节；根 SHA-256 `70a9375e80b05d578f0329ff30d97ab7d08fef9c5a6a78a0df5dbfe986e5beb8` |
| 临时打包端到端校验、另存归档严格校验 | 通过；183 个常规文件（98 + 85），733,705 字节；本地归档 SHA-256 `9c81f6a4fa0b195284e88f8774110a723eb54449b43fc6066f6fdccbcc9dab74`，非下载资产证明 |
| 源码全量测试 | 1,881 通过，0 失败、取消、跳过 |
| 归档绑定测试 | 1,881 通过，0 失败、取消、跳过 |

另在原生 Cordis Context + SkillRegistry 内，分别注册原版检出与解包后的 `createMattPocockSkillProvider`，执行[官方仓库夹具](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/tests/fixtures/phase4-registry-verifier.mjs)的语料检查分支。逐渠道逐项核对列表、调用标志、按名获取、正文后缀与资源路径。两边报告逐字节相同：stable SHA-256 `29cd2c8662f1d342c61b2841ee8fb55551901e05011422edf11fa6c2c46dbec3`，beta `e0852724b74bab557b8c53ceb4c91c4f490b130479f89ea2bbd631199834a8e5`。这是独立语料验证，不是挂载授权测试。未安装插件、未接入既有 Profile、未操作生产会话或登录态网页。

## 功能对照

[配置](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/cordis.patch.yml)默认 stable；[清单](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/generated/catalog.json)的 stable 和 beta 目前同为这 27 项，并不表示两个渠道永久相同。

- 源清单允许模型和用户调用（11）：`code-review`、`codebase-design`、`diagnosing-bugs`、`domain-modeling`、`grilling`、`pr`、`prototype`、`research`、`tdd`、`wizard`、`writing-for-agents`。
- 源清单标为用户主导（16）：`ask-matt`、`grill-me`、`grill-with-docs`、`handoff`、`implement`、`implement-spec`、`improve-codebase-architecture`、`retro`、`setup-matt-pocock-skills`、`teach`、`to-questionnaire`、`to-spec`、`to-tickets`、`triage`、`wait-what`、`wayfinder`。

[适配器](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/src/provider.ts)按 DSH 内置级别注册，用户可用 `/技能名`，模型可用 `skill` 按名称读取全部 27 项。后 16 项保留 user-only 提示，读取不代表同意执行。正文按需校验，原文作为未改写后缀，相对资源基于各自目录。[实际挂载](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/src/index.ts)还要求可核验的工作区授权，不能将独立 Registry 的 27 项视为任意会话都可见。

[协作对照](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/CONTROLS.md)：分别核对仅技能、仅待你裁决、完整协作和工作区继承；任务与票据、进度与历史、异步答复、Team 角色、委派与 Worktree、监督与资源窗口。完整协作有十项模型工具选择，工具开关不授予权限。核对输入摘要、侧栏与提醒，尤其是进度未返回时待裁决计数仍独立显示、切换会话或撤权不复用旧数。

## 复验要点

[来源锁](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/source-lock.json)指定 [distribution v0.3.1](https://github.com/LMGateX/mattpocock-skills-distribution/tree/1058f7f3601835b49d55ce3f2f5eac4b3e7266e1) 与 [Matt v1.3.2](https://github.com/mattpocock/skills/tree/d1478fcb140db0b93c0c8df17bcfd311844749d0)。首次只取分发标签时校验失败：缺少指向锁定 Matt 提交的上游标签。补取分发仓库所有标签仍失败，因该仓库的同名 v1.3.2 解引用到分发提交。改用新目录从两个权威仓库分别取标签后通过，无需修改锁或验证器。分发时保留 [LMGateX MIT](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/LICENSE) 与 [Matt Pocock MIT](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/vendor/mattpocock-skills/LICENSE) 的版权和许可文本。

以下命令在干净原版检出、已隔离环境中运行；`T` 是检出目录外的新临时目录。

```bash
set -eu
git clone --no-tags --single-branch -b v0.3.1 https://github.com/LMGateX/mattpocock-skills-distribution.git "$T/source"
git -C "$T/source" fetch --no-tags origin tag v0.3.1
git -C "$T/source" fetch --no-tags https://github.com/mattpocock/skills.git tag v1.3.2
export MATTPOCOCK_SKILLS_SOURCE="$T/source"
npm install --prefix "$T/host" --ignore-scripts --no-audit --no-fund @deepseek-ai/dsh@0.3.0-rc.1
export DSH_CONTROLS_HOST_ROOT="$T/host/node_modules/@deepseek-ai/dsh"
export DSH_NAVIGATION_HOST_ROOT="$DSH_CONTROLS_HOST_ROOT" DSH_RECOVERY_HOST_ROOT="$DSH_CONTROLS_HOST_ROOT"
export DSH_SKILL_LOADER_REQUIRED=1 DSH_NAVIGATION_NATIVE_REQUIRED=1 DSH_RECOVERY_NATIVE_REQUIRED=1
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec tsc -p tsconfig.json --outDir "$T/out" --declarationDir "$T/types"
pnpm exec tsc -p tsconfig.client.json --noEmit
node scripts/build-client.mjs --out "$T/out/client.js" --declaration "$T/types/client.d.ts"
node scripts/verify-vendor.mjs
node scripts/update-source.mjs --source "$T/source" --check
node scripts/verify-package.mjs --prepack
node scripts/verify-package-e2e.mjs
node --test --test-concurrency=5 tests/*.test.mjs
```

留存归档时按[端到端脚本](https://github.com/LMGateX/dsh-mattpocock-skills/blob/0a91d8c7fa78683b55ba219650f8e38a3fd79a30/scripts/verify-package-e2e.mjs)用 `pnpm pack --json --skip-manifest-obfuscation --out "$A"`，将绝对路径归档、SHA-256、字节数、源码提交和 pnpm 版本设为只读，传给 `verify-package.mjs --tarball` 的配套参数。严格验包后解压，将 `DSH_MATTPOCOCK_BUNDLE_ROOT` 指向解包的 package 目录、`DSH_CONTROLS_CLIENT_BUNDLE` 指向其中的 lib/client.js，重跑同一测试命令。仅支持绑定的夹具切换到归档，源码专用断言仍检查原版检出。
