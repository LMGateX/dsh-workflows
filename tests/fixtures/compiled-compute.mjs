import assert from 'node:assert/strict'
import { realpathSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Workers resolve their entry relative to the compiled pool, outside the source
// loader. Select the same package for both the dispatcher and reference kernel.
const bundle = process.env.DSH_MATTPOCOCK_BUNDLE_ROOT
assert(bundle === undefined || (isAbsolute(bundle) && process.env.DSH_CONTROLS_HOST_ROOT),
  'archive/installed bundle verification requires absolute package and exact SDK paths')
const lib = bundle === undefined ? new URL('../../lib/', import.meta.url)
  : pathToFileURL(join(realpathSync(bundle), 'lib') + '/')
export const { ComputePool } = await import(new URL('compute/pool.js', lib))
export const { capacity } = await import(new URL('compute/resources.js', lib))
export const { indexBatch } = await import(new URL('controls/delivery-index-batch.js', lib))
export const roomy = () => ({ parallelism: 4, quota: 4, idle: 1, bytes: 2 ** 30 })
