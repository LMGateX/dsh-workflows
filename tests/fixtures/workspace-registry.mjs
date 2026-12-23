// Session ownership is indexed independently of header.cwd, including cold sessions.
// Keep the directory on the environment only: legacy row.path/status must not work.
export function fakeWorkspaceRegistry(entries = [], defaultMember = () => false) {
  const rows = new Map(), directories = new Map()
  function add({ id, path, title = id, sessionIds = [] }) {
    const defaultEnvironmentId = `environment:${id}`
    directories.set(defaultEnvironmentId, path)
    rows.set(id, { id, title, sessionIds, defaultEnvironmentId })
  }
  entries.forEach(add)
  return {
    add,
    get: id => rows.get(id),
    list: () => [...rows.values()],
    resolveBySession(sessionId) {
      for (const row of rows.values()) if (row.sessionIds.includes(sessionId)) return row
      return defaultMember(sessionId) ? rows.get('W') : undefined
    },
    environments: {
      mainDirectory(id) {
        if (!directories.has(id)) throw new Error(`Unknown fixture environment: ${id}`)
        return directories.get(id)
      },
      async unavailable(resources) {
        const paths = new Set(directories.values())
        return resources.filter(resource => resource.kind !== 'dir' || !paths.has(resource.path))
      },
    },
  }
}
