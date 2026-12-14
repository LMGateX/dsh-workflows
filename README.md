# DSH Workflows

[中文](README.zh-CN.md) · [Download v0.2.0](https://github.com/LMGateX/dsh-workflows/releases/tag/v0.2.0) · [Workflow authoring guide (中文)](https://github.com/LMGateX/dsh-workflows/blob/main/docs/workflow-guide.md)

Use different Skills in different DeepSeek Harness workspaces. Keep the bundled Matt Pocock set in one project, use a local team library in another, or read a workflow from `main` while coding on a feature branch. Collaboration controls are independent.

**Host:** [DSH 0.3.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1) only. Tested on Linux with Node 24.22.3 and pnpm 11.8.0. Use the GitHub release bundle, not the source archive.

## Install into the intended profile

Back up the target profile first. Disable the original Matt Pocock adapter to avoid duplicate skill names. The following example targets the Web profile and requires GitHub CLI and `sha256sum`:

```sh
gh release download v0.2.0 --repo LMGateX/dsh-workflows -p 'lmgatex-dsh-workflows-0.2.0.tgz' -p 'SHA256SUMS'
sha256sum -c SHA256SUMS
dsh plugin --profile web add "$PWD/lmgatex-dsh-workflows-0.2.0.tgz"
```

Follow any restart notice from the plugin manager, then reload Web. In the plugin settings expand **Workflows & Skills**. Select the workspace, customize its primary workflow and preview the result before saving. Global library registration alone does not activate a source. Existing sessions keep their selection; explicitly switch an idle session to adopt the workspace settings.

## Try it

1. With the source checkout as your workspace, select **Bind a directory**, enter `examples/notice-b` as the path and choose working tree mode. Preview the two Skills and save.
2. Start a new session. Invoke `/draft-notice` with an event description, then `/check-notice`. Stages provide guidance, not automatic execution.
3. For a team workflow, enter the repository root, a **local** branch such as `main`, and the relative subdirectory. No checkout, merge or fetch is performed. Only working tree mode includes uncommitted changes.
4. Add another trusted folder to the global library and select it as an optional pack. Resolve duplicate names or exclude the plugin copy. To use collaboration without workflow Skills, turn off the primary workflow, not the plugin master switch.

The host reads local paths, not files on a remote browser. Treat Skill instructions as trusted input. Only selected Skill directories and their ordinary files are snapshotted. Refresh is asynchronous; running tasks retain their snapshot. Native slash suggestions may need a Web reload after the Agent is live. See [migration and limitations](MIGRATION.md) and [collaboration controls](CONTROLS.md).

## Author workflows

Save library, global defaults and workspace settings independently. Opt into **Hide Chinese companions** per source. The archive includes a [design guide](docs/workflow-author-guide.md), [engineering example](examples/engineering-workflow/README.md) and [optional authoring pack](examples/workflow-authoring/README.md).

## Develop

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
node scripts/verify-vendor.mjs
pnpm test
```

Some suites require an isolated host and the pinned distribution sources. [Verification](https://github.com/LMGateX/dsh-workflows/blob/v0.2.0/docs/release-validation.md) distinguishes these runs from default tests. See [architecture](https://github.com/LMGateX/dsh-workflows/blob/v0.2.0/docs/architecture.md), [requirements](https://github.com/LMGateX/dsh-workflows/blob/v0.2.0/docs/requirements.md) and [change log](https://github.com/LMGateX/dsh-workflows/blob/v0.2.0/CHANGELOG.md).

Derived from [dsh-mattpocock-skills v0.24.0-alpha.22](https://github.com/LMGateX/dsh-mattpocock-skills/tree/v0.24.0-alpha.22). [MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md). No affiliation with DeepSeek or Matt Pocock.
