# Versioned release: one collection per version

## Agree before writing

Read the project agreement. For example, keep editable Skills in `list-lab/src/skills/`, the agreement in `list-lab/docs/README.md` and packages under `list-lab/releases/`. Reuse the agreed layout, not necessarily these names. Record the family name, version policy, resource and companion policy, checks and release history there. The plugin does not read this agreement. If absent or inconsistent, ask before settling the layout.

Compare the changes with the last release. Propose a version with reasons, compatibility impact and a rollback target. Use lowercase `v` plus strict SemVer, e.g. `v1.2.0-rc.1` or `v1.2.0`. No `+build`, leading zeros in numeric identifiers, floating aliases or branch selection. Check existing directories and history. Get explicit user confirmation of the exact version, contents and destination before creating the package. Without confirmation, return the proposal only.

## Make an independent package

1. Prepare only the editable collection (`list-lab/src/skills`) before editing. Do not prepare the project or release parent: they include historical versions. On expansion, prepare each new disjoint directory once before writing (e.g. `list-lab/docs` for notes, a staging directory and the exact new `list-lab/releases/v1.2.0` target, which may not yet exist). Never prepare per file. Stop if blocked, coverage is uncertain or a destination is outside the workspace; arrange a separate authorized handoff. Coordinate concurrent writers.
2. Assemble a clean staging collection outside the release parent. Copy only reviewed Skills and all required templates, scripts and resources, preserving relative paths and executable bits. Follow the companion agreement. Exclude unrelated drafts, repository metadata and caches. Use real copies, not symlinks, hard links, deltas or references back to the source or another version.
3. Run `validate` on staging. Check the expected Skill list, routes, handoffs and relative resources with only that package available. Compare normal and boundary cases with the agreed behavior. On failure, stop before delivery.
4. After approval for local package creation, place the complete collection at `list-lab/releases/v1.2.0/` with a no-replace operation. Never overwrite, merge into or delete an existing target, even if empty or identical. If exclusive delivery cannot be guaranteed or a collision occurs, stop and ask. Run `validate` on the actual version directory, not its parent. Verify the file inventory and resources again. If verification fails, report it, withhold adoption and propose a new version rather than patching in place.

## Hand back without switching consumers

Report the exact path, version, changes, checks and remaining approvals. Update the agreed history within permission. Local package creation, local application (`finish` for an open transaction), Git push and external release each need separate authorization. Follow the Skill’s transaction closeout for protected sources; finishing an edit does not register a package or switch a session.

In the library, the user supplies the family name and absolute release parent. Discovery lists candidate directories, including prereleases, not validated packages. If empty or failed, stop. The user picks an exact version, previews it, then saves it as a separate entry. Registration does not enable it. The user selects that entry in the workspace, previews the combination and saves. Existing sessions stay on their selection until manually switched while idle. To roll back, reselect the retained old entry and repeat the switch; leave both packages intact.
