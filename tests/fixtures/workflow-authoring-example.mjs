import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Exercise the examples shipped in the guide, not a second copy of the collection.
export async function writeAuthoringExample(root, bundle = process.env.DSH_MATTPOCOCK_BUNDLE_ROOT ?? join(import.meta.dirname, '../..')) {
  const guide = await readFile(join(bundle, 'docs/workflow-author-guide.md'), 'utf8')
  const blocks = guide.matchAll(/^`(lab-[a-z]+)\/(SKILL(?:\.zh-CN)?\.md)`\r?\n\r?\n```markdown\r?\n([\s\S]*?)^```\r?$/gm)
  const path = join(root, 'handoff-lab')
  await mkdir(path)
  let count = 0
  for (const [, name, file, text] of blocks) {
    await mkdir(join(path, name), { recursive: true })
    await writeFile(join(path, name, file), text, { flag: 'wx' })
    count++
  }
  assert.equal(count, 8, 'expected four bilingual Skills in the author guide')
  return path
}
