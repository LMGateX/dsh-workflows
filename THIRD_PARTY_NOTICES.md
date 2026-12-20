# Third-Party Notices

## Qvantor notification sounds (CC0 1.0)

Four original Freesound compressed previews by Qvantor are distributed byte-for-byte and embedded as base64 in the browser bundle. Playback applies RMS-based gain calibration and short fades; it does not time-stretch the source. The source pages, authorship, durations, byte sizes and SHA-256 are listed in [audio provenance](<assets/notification-sounds/SOURCE.json>); the complete [CC0 1.0 Universal legal text](<assets/notification-sounds/CC0-1.0.txt>) is included. The default is UI Toast Notification; UI Modal Open Chime, UI Pop-up Open and UI Bubble Pop are selectable. No author endorsement or blanket clearance of third-party rights is implied. These are local package assets; the client does not contact Freesound during playback.

## Matt Pocock Skills

This package is an unofficial DeepSeek Harness adapter for files selected from [mattpocock/skills](https://github.com/mattpocock/skills).

Current provenance:

- Upstream release: `v1.3.2`
- Upstream commit: `d1478fcb140db0b93c0c8df17bcfd311844749d0`
- Source distribution: `LMGateX/mattpocock-skills-distribution`
- Distribution tag: `v0.3.1`
- Distribution commit: `1058f7f3601835b49d55ce3f2f5eac4b3e7266e1`

The Matt Pocock Skills files are licensed under the MIT License:

> Copyright (c) 2026 Matt Pocock

The complete upstream MIT license will remain alongside the vendored source at `vendor/mattpocock-skills/LICENSE`. The adapter's own license is in the repository root `LICENSE`.

The [bilingual reference](bilingual/mattpocock/README.md) groups the 27 Skill directories from [v1.3.2](https://github.com/mattpocock/skills/tree/d1478fcb140db0b93c0c8df17bcfd311844749d0) under one `skills/` directory. It includes the [upstream license](bilingual/mattpocock/LICENSE) and [file mapping and checksums](bilingual/mattpocock/baseline.json). It is not a second built-in source.

## Superpowers

The [bundled collection](bilingual/superpowers/README.md) contains 15 Skills and their resources from [obra/superpowers v7.1.0](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195), commit `522986dabe61efd8bee711a6ffe30df679cf6195`. It does not install upstream platform hooks. See the [MIT license](bilingual/superpowers/LICENSE) and [file mapping and checksums](bilingual/superpowers/baseline.json).

> Copyright (c) 2025 Jesse Vincent

The Simplified Chinese companion drafts and indexes for both collections are unofficial additions for readers. The English originals govern built-in execution. No affiliation with or endorsement by either upstream author is implied.

## DeepSeek Harness compatible SubagentRuntime (historical; removed in 0.13.0)

> Historical attribution: the plugin-owned compatible implementation was removed in 0.13.0. The links below point to the v0.12.0 source for attribution and audit; they are not part of the current package.

The plugin-owned compatible implementation in [native-subagent-0.2.1-alpha.1.js](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/v0.12.0/compatibility/native-subagent-0.2.1-alpha.1.js>) was derived from the public `@deepseek-ai/dsh-subagent` 0.2.1-alpha.1 entry, pinned to [upstream commit 5badb15009ae1756c3afe0ae0cef1faafc290ccc](https://github.com/deepseek-ai/deepseek-harness/tree/5badb15009ae1756c3afe0ae0cef1faafc290ccc). The source, recipe, reviewed transformations, shared public imports and artifact hashes were recorded in [provenance](<https://github.com/LMGateX/dsh-mattpocock-skills/blob/v0.12.0/compatibility/native-subagent.provenance.json>).

> Copyright (c) 2026 DeepSeek

This component was licensed under the MIT License. Its complete upstream permission, notice and disclaimer text was embedded at the beginning of the distributed implementation. The plugin does not claim DeepSeek endorsement, modify the installed SDK, or replace native permission and continuation ownership.

## DeepSeek Harness Skill loader

The optional Workflows Skill loader and catalog adapt the [upstream loader](https://github.com/deepseek-ai/deepseek-harness/blob/22a53e17f6b4c38096bfa655da76c46f2f9887b3/packages/skill/tool-skill/src/index.ts) from `@deepseek-ai/dsh-tool-skill` 0.3.0-rc.4. The modifications add a policy-aware tool definition, loading modes and catalog transitions.

```text
MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Base adapter and runtime parser

Based on [LMGateX/dsh-mattpocock-skills v0.24.0-alpha.22](https://github.com/LMGateX/dsh-mattpocock-skills/tree/v0.24.0-alpha.22), MIT, Copyright (c) 2026 LMGateX. See [LICENSE](LICENSE). No local user workflow is included in the release.

The separately installed runtime dependency [yaml 2.9.0](https://www.npmjs.com/package/yaml/v/2.9.0) uses the following license:

```text
Copyright Eemeli Aro <eemeli@gmail.com>

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```
