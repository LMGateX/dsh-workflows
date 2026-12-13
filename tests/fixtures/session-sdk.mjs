import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const hostRoot = process.env.DSH_CONTROLS_HOST_ROOT
const requireSDK = createRequire(hostRoot
  ? pathToFileURL(join(hostRoot, 'package.json'))
  : new URL('../../package.json', import.meta.url))

// Resolve from the same Host anchor as the adapter under test. Native Session
// identity must survive the loaded SDK's instanceof and Store attachment checks.
export const loadSDK = name => import(pathToFileURL(requireSDK.resolve(name)).href)
const [{ Context }, { checkSessionLog }, { appendInheritedSeedMarker, ArraySessionData, SessionDataService }, { Session, SessionStore }] = await Promise.all([
  loadSDK('@deepseek-ai/cordis'), loadSDK('@deepseek-ai/dsh-session'),
  loadSDK('@deepseek-ai/dsh-session-data'), loadSDK('@deepseek-ai/dsh-session-store'),
])

// The published SDK does not include the upstream memory testkit. Keep only
// storage in memory; Session log validation, state folds and lifecycle are native.
export class TestSessionDataService extends SessionDataService {
  async createData(header, { seed, inheritedEventCount, parentSource, signal }) {
    signal?.throwIfAborted()
    const log = checkSessionLog(header.id, header, seed, inheritedEventCount, 'snapshot')
    if (parentSource !== undefined) appendInheritedSeedMarker(log)
    return new ArraySessionData(log, this)
  }

  async open(id) {
    this.assertLive(id)
    throw new Error(`No stored Session in fixture: ${id}`)
  }
}

export function createTestSessionStore(ctx) {
  new TestSessionDataService(ctx)
  return new SessionStore(ctx)
}

const detachedCtx = new Context()
createTestSessionStore(detachedCtx)
await detachedCtx.fiber.await()

// Detached native Session. Let the Store add only the markers its create mode owns:
// a non-empty replay or an explicitly seeded fork, not an empty unseeded log.
export function createTestSession(id, seed, header, inheritedEventCount, projections) {
  const data = new ArraySessionData(checkSessionLog(id, header, seed, inheritedEventCount, 'snapshot'), detachedCtx.sessionData)
  return Session.fromData(data, { mode: 'create', projections })
}

// Own the data until this context disposes the published Session. Unlike a
// detached Session, this one runs the Store's native lifecycle and publication.
export async function mountTestSession(ctx, store, id, meta) {
  const data = await ctx.sessionData.create(id, meta)
  try {
    const session = store.prepare(data, { mode: 'create' })
    await data.flush()
    ctx.effect(() => {
      const detach = store.enter(session)
      try { store.announce(session) } catch (error) { detach(); throw error }
      return async () => { try { detach() } finally { await data.close() } }
    }, 'mountTestSession')
    return session
  } catch (error) {
    await data.close()
    throw error
  }
}
