import { boolean, capacity, freeze, id, invalid, record, revision } from './validation.js'

export interface FeaturePatch { readonly enabled?: boolean }
export type DecisionInteractionMode = 'native-question' | 'async-decision'
export interface PendingDecisionsPatch extends FeaturePatch {
  readonly interactionMode?: DecisionInteractionMode
}
export interface WindowPatch extends FeaturePatch {
  readonly ticketWindowSize?: number
  readonly runningSubagentLimit?: number
  /** Explicit workspace consent, never an inherited default or an admission setting. */
  readonly injectT?: boolean
}
export interface DisplayPatch {
  readonly header?: boolean
  readonly inputSummary?: boolean
  readonly rightPanel?: boolean
  readonly sessionList?: boolean
  readonly timeline?: boolean
}
/** Model tool selection is independent of record creation, UI and native host permissions. */
export const TOOL_NAMES = ['record', 'window', 'assign', 'delegate', 'worktree', 'resource', 'history', 'controls', 'audit', 'team'] as const
export type ToolName = typeof TOOL_NAMES[number]
export type ToolSelection = Readonly<Record<Exclude<ToolName, 'record'>, boolean> & { record: boolean | 'decisions' }>

export interface RecoveryPolicy {
  readonly mode: 'smart' | 'compression'
  readonly preference: 'cache' | 'balanced' | 'space'
}

export interface WorkspacePolicyPatch {
  readonly recovery?: Partial<RecoveryPolicy>
  readonly tools?: Partial<ToolSelection>
  /** Per-workspace master gate; the safe initial is closed. */
  readonly workspace?: FeaturePatch & { readonly decisionOnly?: boolean }
  /** Per-workspace Skill distribution; the safe initial is open. */
  readonly skills?: FeaturePatch & { readonly persistentUse?: boolean }
  readonly binding?: FeaturePatch
  readonly lifecycle?: FeaturePatch
  readonly windows?: WindowPatch
  readonly ticketProgress?: FeaturePatch
  readonly pendingDecisions?: PendingDecisionsPatch
  readonly display?: DisplayPatch
}
export interface PolicyIntent {
  /** Save protocol only. Legacy writers cannot replace policies with new leaves. */
  readonly policyVersion?: 2
  readonly extensionEnabled: boolean
  readonly defaults: WorkspacePolicyPatch
  readonly workspaceOverrides: Readonly<Record<string, WorkspacePolicyPatch>>
}
export interface PolicySnapshot extends Omit<PolicyIntent, 'policyVersion'> { readonly revision: number }

export const FEATURE_NAMES = ['binding', 'lifecycle', 'windows', 'ticketProgress', 'pendingDecisions'] as const
export const DISPLAY_NAMES = ['header', 'inputSummary', 'rightPanel', 'sessionList', 'timeline'] as const
export type FeatureName = typeof FEATURE_NAMES[number]
export type PolicySource = 'workspace' | 'global' | 'safe-initial'
export type PolicyField =
  | `tools.${ToolName}`
  | 'recovery.mode' | 'recovery.preference'
  | 'workspace.enabled' | 'workspace.decisionOnly' | 'skills.enabled' | 'skills.persistentUse'
  | 'binding.enabled' | 'lifecycle.enabled' | 'windows.enabled'
  | 'ticketProgress.enabled' | 'pendingDecisions.enabled' | 'pendingDecisions.interactionMode'
  | 'windows.ticketWindowSize' | 'windows.runningSubagentLimit' | 'windows.injectT'
  | 'display.header' | 'display.inputSummary' | 'display.rightPanel' | 'display.sessionList' | 'display.timeline'

export interface EffectivePolicy {
  readonly configurationRevision: number
  readonly recovery: RecoveryPolicy
  readonly controlWorkspaceId: string
  readonly workspaceVerified: boolean
  readonly extensionEnabled: boolean
  /** Per-workspace gate, resolved; the safe initial is closed. */
  readonly workspaceEnabled: boolean
  readonly decisionOnly: boolean
  readonly tools: ToolSelection
  /** Skill distribution preference for this workspace, resolved; the safe initial is open. */
  readonly skillsEnabled: boolean
  /** Policy eligibility only; actual use also needs current session, tool and source checks. */
  readonly persistentUse: {
    readonly requested: boolean
    readonly allowed: boolean
    readonly reason: SkillUseBlock | 'workspace-unverified' | null
  }
  /** Positive, verified eligibility for collaboration; raw gate preferences are not sufficient. */
  readonly collaborationEnabled: boolean
  readonly features: Readonly<Record<FeatureName, {
    readonly requested: boolean
    /** configured is policy intent, NOT a claim of installed/enforced host capability. */
    readonly status: 'disabled' | 'configured' | 'unsupported'
    readonly reason: 'extension-disabled' | 'workspace-disabled' | 'skills-disabled' | 'feature-disabled' | 'workspace-unverified' | 'window-capacity-unset' | 'decision-only' | null
  }>>
  readonly windows: { readonly ticketWindowSize: number | null; readonly runningSubagentLimit: number | null; readonly injectT: boolean }
  readonly pendingDecisions: { readonly interactionMode: DecisionInteractionMode }
  readonly display: Required<DisplayPatch>
  readonly sources: Readonly<Record<PolicyField, PolicySource>>
}

export function fullCollaboration(policy: EffectivePolicy | undefined): policy is EffectivePolicy & { decisionOnly: false } {
  return policy?.collaborationEnabled === true && !policy.decisionOnly
}

export function recordTool(policy: EffectivePolicy): ToolSelection['record'] {
  return !policy.decisionOnly && policy.tools.record === true
}

/** Select names, not authority. Actual registration and caller authorization are still mandatory. */
export function selectedTools(policy: EffectivePolicy, owner: boolean): string[] {
  if (!fullCollaboration(policy)) return []
  const result: string[] = []
  for (const key of TOOL_NAMES) {
    // Preserve old sparse preferences for round-trips, never as a new grant.
    if (key === 'worktree' || key === 'resource' || policy.tools[key] !== true) continue
    if (key === 'window') {
      if (owner && recordTool(policy) && policy.features.windows.requested) result.push('workflows_mapping')
    } else result.push('workflows_' + key)
  }
  return result
}

/** No new-work automation and no guessed numeric capacities. */
export const INITIAL_POLICY: PolicySnapshot = freeze({
  revision: 0, extensionEnabled: false, defaults: {}, workspaceOverrides: {},
})
const DISPLAY_INITIAL = { header: true, inputSummary: false, rightPanel: true, sessionList: false, timeline: true } as const

function parseInteractionMode(value: unknown, where: string): DecisionInteractionMode {
  if (value !== 'native-question' && value !== 'async-decision') invalid(where + ' must be native-question or async-decision')
  return value
}

function parsePatch(value: unknown, where: string, workspaceOverride = false): WorkspacePolicyPatch {
  const raw = record(value, where, [...FEATURE_NAMES, 'workspace', 'skills', 'tools', 'display', 'recovery'])
  const result: Record<string, unknown> = {}
  for (const feature of FEATURE_NAMES) {
    if (!Object.hasOwn(raw, feature)) continue
    const keys = feature === 'windows' ? ['enabled', 'ticketWindowSize', 'runningSubagentLimit', ...(workspaceOverride ? ['injectT'] : [])]
      : feature === 'pendingDecisions' ? ['enabled', 'interactionMode'] : ['enabled']
    const group = record(raw[feature], where + '.' + feature, keys)
    const parsed: Record<string, unknown> = {}
    for (const key of keys) {
      if (!Object.hasOwn(group, key)) continue
      parsed[key] = key === 'enabled' || key === 'injectT' ? boolean(group[key], where + '.' + feature + '.' + key)
        : key === 'interactionMode' ? parseInteractionMode(group[key], where + '.' + feature + '.' + key)
        : capacity(group[key], where + '.' + feature + '.' + key)
    }
    if (Object.keys(parsed).length > 0) result[feature] = parsed
  }
  for (const gate of ['workspace', 'skills'] as const) {
    if (!Object.hasOwn(raw, gate)) continue
    const keys = gate === 'workspace' ? ['enabled', 'decisionOnly'] : ['enabled', 'persistentUse']
    const group = record(raw[gate], where + '.' + gate, keys)
    const parsed: Record<string, boolean> = {}
    for (const key of keys) if (Object.hasOwn(group, key)) parsed[key] = boolean(group[key], where + '.' + gate + '.' + key)
    if (Object.keys(parsed).length) result[gate] = parsed
  }
  if (Object.hasOwn(raw, 'recovery')) {
    const group = record(raw.recovery, where + '.recovery', ['mode', 'preference'])
    if (Object.hasOwn(group, 'mode') && group.mode !== 'smart' && group.mode !== 'compression') {
      invalid(where + '.recovery.mode must be smart or compression')
    }
    if (Object.hasOwn(group, 'preference') && group.preference !== 'cache' && group.preference !== 'balanced' && group.preference !== 'space') {
      invalid(where + '.recovery.preference must be cache, balanced or space')
    }
    if (Object.keys(group).length) result.recovery = {
      ...(Object.hasOwn(group, 'mode') ? { mode: group.mode } : {}),
      ...(Object.hasOwn(group, 'preference') ? { preference: group.preference } : {}),
    }
  }
  if (Object.hasOwn(raw, 'tools')) {
    const group = record(raw.tools, where + '.tools', TOOL_NAMES)
    const parsed: Partial<Record<ToolName, boolean | 'decisions'>> = {}
    for (const key of TOOL_NAMES) {
      if (!Object.hasOwn(group, key)) continue
      parsed[key] = key === 'record' && group[key] === 'decisions' ? 'decisions' : boolean(group[key], where + '.tools.' + key)
    }
    if (Object.keys(parsed).length) result.tools = parsed
  }
  if (Object.hasOwn(raw, 'display')) {
    const group = record(raw.display, where + '.display', DISPLAY_NAMES)
    const parsed: Record<string, boolean> = {}
    for (const key of DISPLAY_NAMES) if (Object.hasOwn(group, key)) parsed[key] = boolean(group[key], where + '.display.' + key)
    if (Object.keys(parsed).length > 0) result.display = parsed
  }
  return result as WorkspacePolicyPatch
}

// Decode stored preferences losslessly, including retired gates. Session registration
// also round-trips snapshots and must not rewrite policy as a side effect.
function parsePolicyFields(value: unknown): PolicyIntent {
  const raw = record(value, 'policy', ['policyVersion', 'extensionEnabled', 'defaults', 'workspaceOverrides'])
  if (raw.policyVersion !== undefined && raw.policyVersion !== 2) invalid('unsupported policyVersion; use 2')
  const overrides = record(raw.workspaceOverrides, 'policy.workspaceOverrides')
  const entries = Object.entries(overrides).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, patch]) => [id(key, 'workspace id'), parsePatch(patch, 'workspaceOverrides.' + key, true)] as const)
    .filter(([, patch]) => Object.keys(patch).length > 0)
  return freeze({
    ...(raw.policyVersion === 2 ? { policyVersion: 2 as const } : {}),
    extensionEnabled: boolean(raw.extensionEnabled, 'policy.extensionEnabled'),
    defaults: parsePatch(raw.defaults, 'policy.defaults'),
    workspaceOverrides: Object.fromEntries(entries),
  })
}

// A retired restriction is never consent to broader access. Materialize the old
// gate as OFF in editable drafts so the user can explicitly enable collaboration.
function collaborationPatch(patch: WorkspacePolicyPatch, defaults?: WorkspacePolicyPatch): WorkspacePolicyPatch {
  const gate = patch.workspace
  if (!gate || !gate.decisionOnly && !defaults?.workspace?.decisionOnly) return patch
  // An explicit full-mode exception to a restricted default retains exactly its old gate.
  const enabled = gate.decisionOnly === false && (gate.enabled ?? defaults?.workspace?.enabled ?? false)
  return { ...patch, workspace: { enabled } }
}

/** A save replaces a complete sparse intent; removing a field restores inheritance. */
export function parsePolicyIntent(value: unknown): PolicyIntent {
  const parsed = parsePolicyFields(value)
  return freeze({ ...parsed, defaults: collaborationPatch(parsed.defaults),
    workspaceOverrides: Object.fromEntries(Object.entries(parsed.workspaceOverrides)
      .map(([key, patch]) => [key, collaborationPatch(patch, parsed.defaults)])) })
}

export function parsePolicySnapshot(value: unknown): PolicySnapshot {
  const raw = record(value, 'policy snapshot', ['revision', 'extensionEnabled', 'defaults', 'workspaceOverrides'])
  return freeze({ ...parsePolicyFields({ extensionEnabled: raw.extensionEnabled, defaults: raw.defaults,
    workspaceOverrides: raw.workspaceOverrides }), revision: revision(raw.revision, 'policy revision') })
}

/** The exact sparse patch (not effective values); workspace IDs are opaque. */
export function policyPatch(intent: PolicyIntent, workspace: string | null): WorkspacePolicyPatch {
  if (workspace === null) return intent.defaults
  return Object.hasOwn(intent.workspaceOverrides, workspace) ? intent.workspaceOverrides[workspace]! : {}
}

/** Apply the save-time master-gate transition to complete, parsed sparse intents.
 * Keep the other leaves untouched, including inactive feature and display settings.
 */
export function protectSkillsTransition(previous: PolicyIntent, draft: PolicyIntent): PolicyIntent {
  const skills = (patch: WorkspacePolicyPatch, defaults: WorkspacePolicyPatch) => patch.skills?.enabled ?? defaults.skills?.enabled ?? true
  const workspace = (patch: WorkspacePolicyPatch, defaults: WorkspacePolicyPatch) => patch.workspace?.enabled ?? defaults.workspace?.enabled ?? false
  const toggleDefaults = skills({}, previous.defaults) !== skills({}, draft.defaults)
  const resetDefaults = toggleDefaults && workspace({}, draft.defaults)
  const defaults = resetDefaults ? { ...draft.defaults, workspace: { ...draft.defaults.workspace, enabled: false } } : draft.defaults
  const overrides = new Map(Object.entries(draft.workspaceOverrides))
  for (const key of new Set([...Object.keys(previous.workspaceOverrides), ...overrides.keys()])) {
    const oldSkills = skills(policyPatch(previous, key), previous.defaults)
    const patch = overrides.get(key) ?? {}
    const newSkills = skills(patch, draft.defaults)
    if (oldSkills !== newSkills && workspace(patch, defaults)) {
      // Includes an inherited ON or a simultaneous explicit attempt to turn both gates on.
      overrides.set(key, { ...patch, workspace: { ...patch.workspace, enabled: false } })
    } else if (oldSkills && newSkills && workspace(patch, draft.defaults) && !workspace(patch, defaults)) {
      // A pinned Skills-on exception should not be turned off by a synthesized default reset.
      overrides.set(key, { ...patch, workspace: { ...patch.workspace, enabled: true } })
    }
  }
  return parsePolicyIntent({ ...draft, defaults, workspaceOverrides: Object.fromEntries(overrides) })
}

export function requiresPolicyVersion2(intent: PolicyIntent): boolean {
  const configured = (patch: WorkspacePolicyPatch) => patch.skills?.persistentUse !== undefined || patch.recovery !== undefined
    || patch.windows?.injectT !== undefined
  return configured(intent.defaults) || Object.values(intent.workspaceOverrides).some(configured)
}

export type SkillUseBlock = 'skills-disabled' | 'persistent-use-disabled'

function useBlock(skillsEnabled: boolean, persistentUse: boolean): SkillUseBlock | null {
  return !skillsEnabled ? 'skills-disabled' : !persistentUse ? 'persistent-use-disabled' : null
}

/** For administrative cleanup of saved references only, never for admission.
 * null selects the defaults for workspaces not mentioned in either snapshot.
 * Only skills-disabled also withdraws a personal role. */
export function skillUseBlock(policy: PolicyIntent, workspace: string | null): SkillUseBlock | null {
  const local = policyPatch(policy, workspace).skills
  const defaults = policy.defaults.skills
  return useBlock(local?.enabled ?? defaults?.enabled ?? true, local?.persistentUse ?? defaults?.persistentUse ?? true)
}

/** After durable OFF, publish denial synchronously, then revoke affected uses.
 * Failed cleanup does not undo OFF and must not be reported as confirmed. */
export function hasDisabledSkillUses(policy: PolicyIntent): boolean {
  return skillUseBlock(policy, null) !== null || Object.keys(policy.workspaceOverrides).some(key => skillUseBlock(policy, key) !== null)
}

/** Before committing ON, retry cleanup using the durable predecessor (even
 * after restart). An unconfirmed cleanup must abort that commit. */
export function restoresSkillUses(before: PolicyIntent, after: PolicyIntent): boolean {
  const restores = (key: string | null) => skillUseBlock(before, key) !== null && skillUseBlock(after, key) === null
  return restores(null) || Object.keys(before.workspaceOverrides).some(restores) || Object.keys(after.workspaceOverrides).some(restores)
}

/** Pure server-side resolution; display preferences never control functional eligibility. */
export function resolvePolicy(policy: PolicySnapshot, controlWorkspaceId: string, workspaceVerified: boolean): EffectivePolicy {
  const parsed = parsePolicySnapshot(policy)
  const workspaceId = id(controlWorkspaceId, 'controlWorkspaceId')
  boolean(workspaceVerified, 'workspaceVerified')
  const override = collaborationPatch(policyPatch(parsed, workspaceId), parsed.defaults)
  const defaults = collaborationPatch(parsed.defaults)
  const sources = {} as Record<PolicyField, PolicySource>
  type Leaf = RecoveryPolicy[keyof RecoveryPolicy] | boolean | number | DecisionInteractionMode | 'decisions' | null
  const choose = (group: keyof WorkspacePolicyPatch, key: string, initial: Leaf): Leaf => {
    const workspace = override[group] as Record<string, unknown> | undefined
    const global = defaults[group] as Record<string, unknown> | undefined
    const field = (group + '.' + key) as PolicyField
    if (workspace && Object.hasOwn(workspace, key)) { sources[field] = 'workspace'; return workspace[key] as Leaf }
    if (global && Object.hasOwn(global, key)) { sources[field] = 'global'; return global[key] as Leaf }
    sources[field] = 'safe-initial'
    return initial
  }
  const recovery = {
    mode: choose('recovery', 'mode', 'smart') as RecoveryPolicy['mode'],
    preference: choose('recovery', 'preference', 'balanced') as RecoveryPolicy['preference'],
  }
  const windows = {
    ticketWindowSize: choose('windows', 'ticketWindowSize', null) as number | null,
    runningSubagentLimit: choose('windows', 'runningSubagentLimit', null) as number | null,
    injectT: choose('windows', 'injectT', false) === true && workspaceVerified,
  }
  const tools = Object.fromEntries(TOOL_NAMES.map(key => [key, choose('tools', key, true)])) as ToolSelection
  sources['workspace.decisionOnly'] = 'safe-initial'
  const pendingDecisions = { interactionMode: choose('pendingDecisions', 'interactionMode', 'native-question') as DecisionInteractionMode }
  const workspaceEnabled = choose('workspace', 'enabled', false) as boolean
  const skillsEnabled = choose('skills', 'enabled', true) as boolean
  const requestedUse = choose('skills', 'persistentUse', true) as boolean
  const useReason = workspaceVerified ? useBlock(skillsEnabled, requestedUse) : 'workspace-unverified'
  const persistentUse: EffectivePolicy['persistentUse'] = { requested: requestedUse, allowed: useReason === null, reason: useReason }
  const collaborationEnabled = parsed.extensionEnabled && workspaceEnabled && skillsEnabled && workspaceVerified
  const features = {} as Record<FeatureName, EffectivePolicy['features'][FeatureName]>
  for (const feature of FEATURE_NAMES) {
    const requested = choose(feature, 'enabled', false) as boolean
    const reason = !skillsEnabled ? 'skills-disabled' : !parsed.extensionEnabled ? 'extension-disabled' : !workspaceEnabled ? 'workspace-disabled' : !requested ? 'feature-disabled'
      : !workspaceVerified ? 'workspace-unverified'
      : feature === 'windows' && (windows.ticketWindowSize === null || windows.runningSubagentLimit === null) ? 'window-capacity-unset' : null
    features[feature] = { requested, status: reason === null ? 'configured'
      : reason === 'workspace-unverified' || reason === 'window-capacity-unset' ? 'unsupported' : 'disabled', reason }
  }
  const display = Object.fromEntries(DISPLAY_NAMES.map(key => [key, choose('display', key, DISPLAY_INITIAL[key])])) as Required<DisplayPatch>
  return freeze({ configurationRevision: parsed.revision, controlWorkspaceId: workspaceId, workspaceVerified,
    extensionEnabled: parsed.extensionEnabled, workspaceEnabled, decisionOnly: false, tools, skillsEnabled, persistentUse, recovery, collaborationEnabled, features, windows, pendingDecisions, display, sources })
}
