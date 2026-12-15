# Versioned release: one collection per version

## Agree before writing

Read the project agreement. For example, keep editable Skills in `list-lab/src/skills/`, the agreement in `list-lab/docs/README.md` and packages under `list-lab/releases/`. Reuse the agreed layout, not necessarily these names. Record the family name, version policy, resource and companion policy, checks and release history there. The plugin does not read this agreement. If absent or inconsistent, ask before settling the layout.

Compare the changes with the last release. Propose a version with reasons, compatibility impact and a rollback target. Use lowercase `v` plus strict SemVer, e.g. `v1.2.0-rc.1` or `v1.2.0`. No `+build`, leading zeros in numeric identifiers, or floating aliases. Check existing directories and history. Get explicit user confirmation of the exact version, contents and destination before creating the package. Without confirmation, return the proposal only.

## Make an independent package

1. Prepare only the editable collection (`list-lab/src/skills`) before editing. Do not prepare the project or release parent: they include historical versions. On expansion, prepare each new disjoint directory once before writing (e.g. `list-lab/docs` for notes, a staging directory and the exact new `list-lab/releases/v1.2.0` target, which may not yet exist). Never prepare per file. Stop if blocked, coverage is uncertain or a destination is outside the workspace; arrange a separate authorized handoff. Coordinate concurrent writers.
2. Assemble a clean staging collection outside the release parent. Copy only reviewed Skills and all required templates, scripts and resources, preserving relative paths and executable bits. Follow the companion agreement. Exclude unrelated drafts, repository metadata and caches. Use real copies, not symlinks, hard links, deltas or references back to the source or another version.
3. Run `validate` on staging. Check the expected Skill list, routes, handoffs and relative resources with only that package available. Compare normal and boundary cases with the agreed behavior. On failure, stop before delivery.
4. After approval for local package creation, place the complete collection at `list-lab/releases/v1.2.0/` with a no-replace operation. Never overwrite, merge into or delete an existing target, even if empty or identical. If exclusive delivery cannot be guaranteed or a collision occurs, stop and ask. Run `validate` on the actual version directory, not its parent. Verify the file inventory and resources again. If verification fails, report it, withhold adoption and propose a new version rather than patching in place.

Keep agreed companion drafts in the package even if the runtime excludes them. New custom sources exclude `X.zh-CN.md` by default only when `X.md` exists in the same directory with matching case. Existing choices persist. The `pairedCount` from `validate` counts pairs, not exclusions. Check the preview for actual exclusions; never infer them from the Skill count. If releases disagree, ask the user to unify the family policy before importing more versions. Do not edit released files or change settings to resolve this.

## Publish one Git release (skip for local directories without Git)

Agree on the repository, local release branch and repository-relative release parent. Creative work may span any number of commits under project rules. Only the release step is atomic. Before committing, confirm authorization: reaching the selected branch can update existing subscribers without a push.

1. Check the staged diff. In one commit introduce one complete new version directory and its agreed release notes. Match every staged file and executable bit to the verified package. Stop on unrelated staged changes, missing resources or changes to old versions. Never commit a partial package and complete it later.
2. Name the workflow and version in the subject, respecting project conventions. For automatic recognition, include exactly one `Workflow-Release` trailer in the final trailer block. Use the exact repository-relative version directory with forward slashes, not an absolute path, display label or tag. Example:

```text
release(workflow): list-lab v1.2.0

Workflow-Release: list-lab/releases/v1.2.0
```

3. Verify the committed tree and trailer, not the working copy. The declared directory must be new in that commit and unchanged when it reaches the selected branch. Preserve the original release commit on normal merge; on squash, keep the trailer and complete addition in the resulting commit. A product release, a different workflow, or a matching subject alone does not qualify. If evidence is missing or inconsistent, report it and stop; never rewrite history or patch a published version.

## Hand back without changing subscription settings

Report path, version, checks, release commit and branch status if applicable, changes and pending approvals. Package creation, local application (`finish` for an open transaction), Git commit, push and external release each need separate authorization. Follow the Skill’s closeout for protected sources. Neither a commit nor a push closes an edit.

Import the family once. Confirm historical versions as a baseline without rewriting old commits. For local directories without Git, check releases manually. Discovery is not validation. Workspaces can follow the latest stable release or pin a version; prereleases require explicit selection. Following sessions adopt workspace changes at safe boundaries; pinned sessions stay put until manually switched while idle or unpinned. To roll back, pin the retained older version; leave both packages intact.
