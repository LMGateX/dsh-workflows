import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { ClientSessionSnapshot, ControlsRemote, SessionObservation } from './client.js'
import type { HostJson } from './controls/remote-contract.js'

type Text = (zh: string, en: string) => string
type Mode = 'delivery' | 'decisions' | 'collection'
interface Props {
  t: Text
  view: ClientSessionSnapshot
  remote: ControlsRemote
  observer: SessionObservation
  active?: boolean
}
function authority(view: ClientSessionSnapshot) {
  const { caller, instance, policy } = view
  return JSON.stringify([view.sessionId, instance.instrumentInstanceId, instance.ownerSessionId, instance.controlWorkspaceId, caller.principalId, policy.configurationRevision])
}
function unavailable(view: ClientSessionSnapshot, mode: Mode, t: Text) {
  const { policy, caller, instance } = view
  if (caller.kind !== 'user' || caller.sessionId !== null || view.sessionId !== instance.ownerSessionId || view.team || view.records?.scope?.kind === 'assigned')
    return t('仅用户可为普通主会话管理文档。', 'Only users can manage documents in an ordinary main session.')
  if (!policy.workspaceVerified || policy.controlWorkspaceId !== instance.controlWorkspaceId || !policy.collaborationEnabled || policy.decisionOnly)
    return t('请核实工作区并开启完整协作。', 'Verify this workspace and enable full collaboration.')
  if (policy.tools?.record !== true || !policy.tools.window || !policy.features.windows?.requested)
    return t('请开启参考窗口，并在访问权限中允许协作观测和文档映射。', 'Enable windows, then allow collaboration observations and document mapping under Access.')
  if (mode === 'delivery' ? policy.features.ticketProgress?.status !== 'configured' : policy.features.pendingDecisions?.status !== 'configured')
    return mode === 'delivery' ? t('请先开启交付文档进度。', 'Enable delivery progress first.') : t('请先开启待裁决事项。', 'Enable pending decisions first.')
  return null
}
export function DocumentMappingPanel(props: Props) {
  const { t, view, observer } = props
  const [mode, setMode] = useState<Mode>('delivery')
  const blocked = unavailable(view, mode, t)
  if (observer.sessionId !== view.sessionId) return h('p', { role: 'status' }, t('会话不符，请重新选择。', 'Session mismatch. Select the session again.'))
  const title = t('文档映射', 'Document mappings')
  const type = t('文档类型', 'Document type')
  return h('section', { 'aria-label': title }, h('h4', null, title),
    h('div', { 'data-settings-scope': '', style: { overflowWrap: 'anywhere' } },
      h('label', null, type + ' ', h('select', { 'aria-label': type, value: mode, onChange: (event: ChangeEvent<HTMLSelectElement>) => setMode(event.currentTarget.value as Mode) },
        h('option', { value: 'delivery' }, t('交付', 'Delivery')), h('option', { value: 'decisions' }, t('裁决单文件', 'Decision file')),
        h('option', { value: 'collection' }, t('裁决集合', 'Decision collection')))),
      h('span', null, t('工作区 ', 'Workspace ') + view.instance.controlWorkspaceId + t(' · 主会话 ', ' · Main session ') + view.sessionId)),
    blocked ? h('p', { role: 'status' }, blocked) : h(MappingEditor, { ...props, mode, key: authority(view) + mode }))
}

type JsonObject = { [key: string]: HostJson }
interface Draft {
  workflowId: string; source: string; batch: string; format: string
  collectionId: string; branch: string; transfer: boolean; previous: string; revision: string
}
const delivery = {
  section: 'delivery', rows: 'nodes', key: ['batch', 'node'], revision: 'revision',
  display: { title: 'title', stage: 'events[].kind', owner: 'events[].owner', reason: 'events[].reason' },
  occupancy: { idle: ['unassigned'], acquire: ['claimed'], retain: ['dispatched', 'transferred', 'submitted', 'accepted'],
    overlay: ['hold', 'lifted'], release: ['return_verified'] },
  pause: { start: ['hold'], end: ['lifted'], ref: 'ref', target: 'event_ref' },
}
function emptyDraft(mode: Mode): Draft {
  const example = mode === 'delivery' ? delivery : mode === 'collection' ? { collection: { layout: 'monthly', prefix: 'DEC', extension: 'yaml' } } : {}
  return { workflowId: '', source: '', batch: '', collectionId: '', branch: '', transfer: false, previous: '', revision: '', format: JSON.stringify(example, null, 2) }
}
function object(value: unknown): value is JsonObject { return value !== null && typeof value === 'object' && !Array.isArray(value) }
function validRevision(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 }
// Only interpretation rules may come from a workflow. Host validation remains authoritative.
function checkFormat(mode: Mode, source: string, value: unknown, t: Text): asserts value is JsonObject {
  const invalid = new Error(t('格式 JSON 只能含本类型的读取规则。请单独填写路径、分支和标识。', 'Format JSON accepts reading rules only. Enter paths, branch and IDs separately.'))
  const keys = mode === 'delivery' ? ['section', 'rows', 'key', 'revision', 'display', 'occupancy', 'pause', 'handles']
    : mode === 'collection' ? ['collection', 'fields'] : ['section', 'rows', 'revision', 'fields']
  if (!object(value)) throw invalid
  if (mode === 'delivery' && value.mode === 'control') {
    if (Object.keys(value).length !== 1) throw invalid
    if (!/[.]ya?ml$/u.test(source)) throw new Error(t('调度参考只支持纯 YAML 控制册。', 'Dispatch reference requires a plain YAML control file.'))
    return
  }
  const list = (v: HostJson) => Array.isArray(v) && v.every(item => typeof item === 'string')
  const nested: Record<string, string[]> = {
    collection: ['layout', 'prefix', 'extension'], display: ['title', 'stage', 'owner', 'reason'],
    occupancy: ['acquire', 'retain', 'idle', 'overlay', 'release'], pause: ['start', 'end', 'ref', 'target'],
    fields: ['id', 'questionRevision', 'addressee', 'question', 'context', 'impact', 'options', 'key', 'label', 'recommendation',
      'events', 'kind', 'ref', 'target', 'answer', 'remaining', 'sourceRef', 'selectedOptionKey', 'history', 'challenge', 'personalConfirmation'],
  }
  for (const [key, field] of Object.entries(value)) {
    if (!keys.includes(key)) throw invalid
    if (key === 'key') { if (!list(field)) throw invalid }
    else if (key === 'handles' || nested[key]) {
      if (!object(field)) throw invalid
      for (const [name, child] of Object.entries(field)) {
        if (nested[key] && !nested[key].includes(name)) throw invalid
        const array = key === 'occupancy' || key === 'pause' && (name === 'start' || name === 'end')
        if (array ? !list(child) : typeof child !== 'string') throw invalid
      }
    } else if (typeof field !== 'string') throw invalid
  }
  if (mode !== 'delivery') return
  if (source.endsWith('.md') ? !value.section : value.section !== undefined && value.section !== 'root')
    throw new Error(t('Markdown 需填写 section；纯 YAML 请省略 section 或设为 root。', 'Set section for Markdown. For plain YAML omit section or set it to root.'))
  if (!value.rows || !value.key || !value.display || !value.occupancy)
    throw new Error(t('交付格式 JSON 需要 rows、key、display 和 occupancy。', 'Delivery Format JSON requires rows, key, display and occupancy.'))
}
export function workspacePath(source: string) {
  const parts = source.split('/')
  const tree = parts[0] === '.agents' && parts[1] === 'worktrees' && parts.length >= 4
  return source.length <= 256 && parts.length <= 24 && parts.slice(tree ? 2 : 0).every(p => /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(p))
}
function checkPath(mode: Mode, source: string, t: Text) {
  if (!workspacePath(source) || /[.](md|ya?ml)$/u.test(source) !== (mode !== 'collection')) {
    throw new Error(mode === 'collection' ? t('集合需填写工作区相对目录。', 'Enter a workspace-relative collection directory.')
      : t('单文件需填写 .md、.yaml 或 .yml 相对路径。', 'Enter a workspace-relative .md, .yaml or .yml path.'))
  }
}
function binding(mode: Mode, draft: Draft, t: Text): JsonObject {
  const { workflowId, batch, source } = draft
  if (!workflowId.trim() || mode === 'delivery' && !batch.trim()) throw new Error(t('请填写工作流 ID 以及交付所需的批次。', 'Enter the workflow ID and, for delivery, the batch.'))
  checkPath(mode, source, t)
  let format: unknown
  try { format = JSON.parse(draft.format) } catch { throw new Error(t('格式 JSON 无法解析，请检查引号、逗号与括号。', 'Invalid format JSON. Check quotes, commas and brackets.')) }
  checkFormat(mode, source, format, t)
  const mapping = { ...format, workflowId, source, ...(mode === 'delivery' ? { batch } : {}) }
  if (mode !== 'collection') return { action: 'map', mapping }
  if (!draft.collectionId.trim() || !draft.branch.trim()) throw new Error(t('请填写集合 ID 和实际检出分支。', 'Enter the collection ID and checked-out branch.'))
  const collection = { ...(object(format.collection) ? format.collection : {}), id: draft.collectionId, branch: draft.branch }
  const request = { action: 'map', mapping: { ...mapping, collection } }
  if (!draft.transfer) return request
  checkPath('collection', draft.previous, t)
  if (!/^(0|[1-9][0-9]*)$/u.test(draft.revision) || !validRevision(Number(draft.revision)))
    throw new Error(t('请填写原目录和原集合观察修订（整数）。', 'Enter the previous directory and the observed collection revision (integer).'))
  return { ...request, handoff: { source: draft.previous, revision: Number(draft.revision) } }
}
const grid = { display: 'grid', gap: 12, minWidth: 0, marginTop: 12 }
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } as const
const control = { font: 'inherit', color: 'inherit', background: 'var(--dsw-alias-bg-base)', border: 'var(--wf-line)',
  padding: '7px 10px', minWidth: 0, width: '100%', borderRadius: 8, boxSizing: 'border-box' } as const
const hint = { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, margin: 0 }
function button(label: string, onClick: () => void, disabled = false, primary = false) {
  return h('button', { type: 'button', onClick, disabled, ...(primary ? { 'data-settings-apply': '' } : { 'data-settings-preset': '' }) }, label)
}
function MappingFields({ t, draft, mode, update }: { t: Text; draft: Draft; mode: Mode; update: (draft: Draft) => void }) {
  function input(field: Exclude<keyof Draft, 'transfer'>, label: string, placeholder?: string) {
    return h('label', null, label, h('input', { type: 'text', 'aria-label': label, value: draft[field], style: control, placeholder,
      onChange: (event: ChangeEvent<HTMLInputElement>) => update({ ...draft, [field]: event.currentTarget.value }) }))
  }
  const format = t('格式 JSON', 'Format JSON')
  const transfer = t('交接集合', 'Transfer collection')
  const columns = { ...grid, gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,180px),1fr))', marginTop: 0 }
  return h('div', { style: grid },
    h('strong', null, t('绑定新来源', 'Bind a new source')),
    h('div', { style: columns },
      input('workflowId', t('工作流 ID', 'Workflow ID')), mode === 'delivery' && input('batch', t('批次', 'Batch'))),
    input('source', t('相对路径', 'Relative path'), mode === 'delivery' ? 'plans/B07/delivery.md' : mode === 'collection' ? 'docs/decisions' : 'plans/questions.yaml'),
    mode === 'delivery' && h('p', { style: hint }, t('.md 用 section 指定二级标题；.yaml 或 .yml 读取整个映射，省略 section 或设为 root。', 'For .md, set section to a level-two heading. For .yaml or .yml, omit section or set it to root to read the whole mapping.')),
    mode === 'delivery' && h('p', { style: hint },
      t('调度参考：只绑定一份控制册，批次填 plan 的值，格式 JSON 只填 ', 'Dispatch reference: bind one control file. Set Batch to the plan value and Format JSON to '),
      h('code', null, '{"mode":"control"}'), t('。不统计交付进度。', '. No delivery metrics.')),
    mode === 'collection' && h('div', { style: columns }, input('collectionId', t('集合 ID', 'Collection ID')), input('branch', t('检出分支', 'Checked-out branch'))),
    h('p', { style: hint }, t('只读主工作区内的本地原件。换源请先解绑；解绑不会删除文件。', 'Read-only, local to the main workspace. Unbind before switching sources. This never deletes files.')),
    mode === 'collection' && h('div', { style: grid },
      h('label', null, h('input', { type: 'checkbox', 'aria-label': transfer, checked: draft.transfer,
        onChange: (event: ChangeEvent<HTMLInputElement>) => update({ ...draft, transfer: event.currentTarget.checked }) }), ' ' + transfer),
      draft.transfer && h('p', { style: hint }, t('先停止写入，在所有会话解绑原目录。使用相同集合 ID、格式与完整内容；交接不搬动文件。', 'Pause writes and unbind the old directory in all sessions. Keep the same ID, format and exact contents. Transfer does not move files.')),
      draft.transfer && h('div', { style: columns }, input('previous', t('原目录', 'Previous directory')), input('revision', t('原集合观察修订', 'Previous collection revision')))),
    h('label', null, format, h('textarea', { 'aria-label': format, style: { ...control, fontFamily: 'monospace' }, rows: mode === 'delivery' ? 7 : 3,
      value: draft.format, spellCheck: false, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => update({ ...draft, format: event.currentTarget.value }) })),
    h('p', { style: hint }, t('核对示例，或粘贴工作流模板、自定义字段。格式只决定怎样读，不含路径或权限。', 'Review the example or paste a workflow template or custom fields. The format describes how to read, not paths or permissions.')))
}
function failure(error: unknown) {
  return error instanceof Error ? error.message : object(error) ? [error.code, error.message].filter(item => typeof item === 'string').join(': ') : String(error)
}
interface Source { id: string; path: string; status: 'current' | 'unavailable' | 'stale'; revision: number | null; collection?: string }
interface Page { configuration: number; version: string; sources: Source[]; next: JsonObject | null }
function appendPage(data: JsonObject, kind: string, previous: Page | undefined, t: Text): Page {
  const { configuration, sources, next, version } = data
  const invalid = new Error(t('来源列表不完整或已变更', 'Incomplete or changed source list'))
  if (!validRevision(configuration) || !Array.isArray(sources) || typeof version !== 'string' || !version
    || previous && (previous.configuration !== configuration || previous.version !== version || !sources.length)) throw invalid
  const rows = [...(previous?.sources ?? [])]
  for (const item of sources) {
    if (!object(item)) throw invalid
    const id = kind === 'delivery' ? item.batch : item.workflowId
    const { source, revision, status, collectionId } = item
    if (typeof id !== 'string' || !id || rows.some(r => r.id === id) || typeof source !== 'string' || !source
      || status !== 'current' && status !== 'unavailable' && status !== 'stale'
      || (revision === null ? status === 'current' : !validRevision(revision) || status === 'unavailable')) throw invalid
    rows.push({ id, path: source, status, revision: validRevision(revision) ? revision : null,
      ...(typeof collectionId === 'string' ? { collection: collectionId } : {}) })
  }
  if (next === null) return { configuration, version, sources: rows, next }
  if (!object(next) || next.action !== 'mapped' || next.kind !== undefined && next.kind !== kind || next.version !== version
    || next.offset !== rows.length || !sources.length) throw invalid
  return { configuration, version, sources: rows, next: { action: 'mapped', offset: rows.length, version } }
}
function sourceLabel(item: Source, t: Text) {
  const status = item.status === 'current' ? t('可读取', 'Current') : item.status === 'stale' ? t('版本冲突', 'Version conflict') : t('无法读取', 'Unavailable')
  const version = item.collection ? t('集合 ', 'Collection ') + item.collection + t(' · 观察修订 ', ' · Observed revision ') : t('原文修订 ', 'Source revision ')
  return item.id + ' · ' + item.path + ' · ' + status + (item.revision === null ? '' : ' · ' + version + item.revision)
}
interface Review { request: JsonObject; detach?: Source }
function MappingReview({ draft, mode, t, review }: { draft: Draft; mode: Mode; t: Text; review: Review }) {
  if (review.detach) return h('div', null, sourceLabel(review.detach, t),
    h('p', { style: hint }, t('只移除本会话绑定，不会删除原件。交接集合前请记下目录和观察修订。', 'Removes this session binding only, not the original. Note the directory and observed revision before a transfer.')))
  return h('div', { style: grid },
    h('strong', null, draft.source),
    object(review.request.mapping) && review.request.mapping.mode === 'control' && h('span', null,
      t('调度参考 · 仅供查看，不统计交付进度。', 'Dispatch reference · read only, no delivery metrics.')),
    h('span', null, t('工作流 ID：', 'Workflow ID: ') + draft.workflowId,
      mode === 'delivery' && t(' · 批次：', ' · Batch: ') + draft.batch,
      mode === 'collection' && t(' · 集合：', ' · Collection: ') + draft.collectionId + t(' · 检出分支：', ' · Checked-out branch: ') + draft.branch),
    draft.transfer && h('span', null, t('从以下目录交接：', 'Transfer from: ') + draft.previous + t(' · 观察修订 ', ' · Observed revision ') + draft.revision),
    h('pre', { style: { whiteSpace: 'pre-wrap', margin: 0, overflow: 'auto', maxHeight: '16rem' }, tabIndex: 0, 'aria-label': t('完整绑定规则', 'Full binding rules') },
      JSON.stringify({ mapping: review.request.mapping, handoff: review.request.handoff }, null, 2)))
}

function MappingEditor({ t, view, remote, observer, active = true, mode }: Props & { mode: Mode }) {
  const kind = mode === 'delivery' ? 'delivery' : 'decisions'
  const [draft, setDraft] = useState(() => emptyDraft(mode))
  const [page, setPage] = useState<Page | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [error, setError] = useState(''), [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const flight = useRef<AbortController | null>(null)
  const identity = authority(view)
  function current() {
    const state = observer.getSnapshot()
    if (active && state.status === 'ready' && authority(state.value) === identity && !unavailable(state.value, mode, t)) return true
    setPage(null); setReview(null); setMessage(''); setDraft(emptyDraft(mode))
    setError(t('会话或权限已变更，请重新读取来源。', 'Session or permissions changed. Reload sources.'))
    return false
  }
  async function request(change?: JsonObject, previous?: Page) {
    if (flight.current || !current()) return
    const controller = new AbortController()
    flight.current = controller
    setBusy(true); setError(''); setMessage(''); setReview(null)
    const call = async (body: JsonObject) => {
      const result = await remote.documentMapping(view.sessionId, { kind, ...body }, controller.signal)
      controller.signal.throwIfAborted()
      if (!result.ok) throw result.error
      if (!current() || !object(result.value)) throw new Error(t('会话或响应不符', 'Session or response mismatch'))
      return result.value
    }
    let committed: number | undefined
    try {
      if (change) {
        const receipt = await call(change)
        if (receipt.operationId !== change.operationId || receipt.action !== change.action || !validRevision(change.expectedRevision)
          || !validRevision(receipt.appliedRevision) || receipt.appliedRevision !== change.expectedRevision + 1 || !validRevision(receipt.configuration) || receipt.configuration < receipt.appliedRevision)
          throw new Error(t('回执不符', 'Receipt mismatch'))
        committed = receipt.configuration
        const action = change.action === 'map' ? t('已绑定', 'Bound') : t('已解绑', 'Unbound')
        const target = review?.detach ?? { id: kind === 'delivery' ? draft.batch : draft.workflowId, path: draft.source }
        setMessage(action + ' · ' + target.id + ' · ' + target.path + t(' · 操作修订 ', ' · Applied revision ')
          + receipt.appliedRevision + ' · ' + String(receipt.operationId))
        setDraft(emptyDraft(mode))
        void observer.refresh().catch(() => {})
      }
      const read = await call(previous?.next ?? { action: 'mapped' })
      const verified = appendPage(read, kind, previous, t)
      if (committed !== undefined && verified.configuration < committed) throw new Error(t('读回修订过旧', 'Older revision returned'))
      setPage(verified)
    } catch (cause) {
      if (!controller.signal.aborted && current()) {
        setPage(null)
        const reason = failure(cause)
        const text = committed !== undefined ? t('当前来源未知，请重新读取。', 'Current sources unknown. Reload to verify.')
          : /conflict|changed|concurrent-update/iu.test(reason)
          ? t('版本冲突，未确认。请重新读取，核对来源修订与格式。', 'Version conflict. Not confirmed. Reload and check the source revision and format.')
          : t('未确认。请核对本地文件、权限和格式后重新读取。', 'Not confirmed. Check the local source, permissions and format, then reload.')
        setError(text + ' ' + reason + (change && committed === undefined ? ' · ' + String(change.operationId) : ''))
      }
    } finally {
      if (flight.current === controller) { flight.current = null; setBusy(false) }
    }
  }
  useLayoutEffect(() => () => { flight.current?.abort(); flight.current = null }, [observer, remote, active])
  useEffect(() => {
    if (active) void request()
    else { setPage(null); setReview(null); setBusy(false); setMessage(''); setError('') }
  }, [observer, remote, active])
  function prepare(detach?: Source) {
    if (!page || !current()) return
    try {
      const action = detach ? { action: 'unmap', [kind === 'delivery' ? 'batch' : 'workflowId']: detach.id } : binding(mode, draft, t)
      if (!detach && page.sources.length && object(action.mapping) && action.mapping.mode === 'control')
        throw new Error(t('调度参考只能单独绑定。请先核对并解绑已有交付来源。', 'Dispatch reference requires a single source. Check and unbind existing delivery sources first.'))
      if (!detach && page.sources.some(item => item.id === (kind === 'delivery' ? draft.batch : draft.workflowId)))
        throw new Error(t('该批次或工作流已绑定，请先核对旧来源并解绑。', 'Already bound. Check and unbind the previous source first.'))
      const bytes = crypto.getRandomValues(new Uint8Array(16))
      const operationId = 'mapping-' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
      setReview({ request: { ...action, expectedRevision: page.configuration, operationId }, ...(detach ? { detach } : {}) })
      setError(''); setMessage('')
    } catch (cause) { setError(failure(cause)) }
  }
  return h('div', { style: grid },
    h('div', { style: row }, button(t('重新读取来源', 'Reload sources'), () => void request(), busy),
      page && h('span', null, t('配置修订 ', 'Configuration revision ') + page.configuration)),
    message && h('div', { role: 'status', style: { overflowWrap: 'anywhere' } }, message),
    busy ? h('progress', { 'aria-label': t('正在核对来源…', 'Checking sources…') }) : page && (review
      ? h('div', { style: grid }, h('strong', null, review.detach ? t('请核对要解绑的来源', 'Check the source to unbind') : t('请核对来源和格式', 'Check the source and format')),
        h(MappingReview, { draft, mode, t, review }),
        h('div', { style: row }, button(t('取消', 'Cancel'), () => setReview(null)),
          button(review.detach ? t('确认解绑', 'Confirm unbind') : t('确认绑定', 'Confirm binding'), () => void request(review.request), false, true)))
      : h('div', { style: grid },
        page.sources.length === 0 ? h('span', null, t('尚未绑定来源', 'No sources bound')) : h('div', { style: grid },
          h('strong', null, kind === 'delivery' ? t('交付批次', 'Delivery batches') : t('裁决来源（单文件和集合）', 'Decision sources (files and collections)')),
          page.sources.map(item => h('div', { key: item.id, style: { ...row, justifyContent: 'space-between' } },
            h('span', null, sourceLabel(item, t)), button(t('解绑', 'Unbind'), () => prepare(item))))),
        page.next ? h('div', null, button(t('加载更多来源', 'Load more sources'), () => void request(undefined, page)),
          h('p', { style: hint }, t('请核对所有来源后再新增。', 'Check all sources before adding another.')))
          : h('div', { style: grid }, h(MappingFields, { t, draft, mode, update: setDraft }),
            h('div', null, button(t('核对绑定', 'Review binding'), () => prepare(), false, true))))),
    error && h('div', { role: 'alert' }, error))
}
