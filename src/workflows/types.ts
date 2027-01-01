// Shared wire types. Never send Skill bodies or resource cache paths to the client.
export const SUPERPOWERS_ID = '@dsh/superpowers'
export interface Source { git?: { branch: string; commit: string; tree: string }; versioned?: true; id: string; name: string; path: string; branch?: string; subdir?: string; hideCompanions?: boolean }
// path = directory or repository root (absolute or workspace-relative); subdir relative to path.
export interface SkillInfo { name: string; description: string }
export interface ActiveUseCount { workspaceId: string; skill: string; count: number }
export interface EventReminders { onMessage?: string; onSettled?: string }
export interface LoadedSkill extends SkillInfo, EventReminders { content: string; resourcePath: string; roleContext?: string; usualRole?: string }
export interface ReleaseEvidence {
  status: 'verified' | 'unverified'
  sourceKind: 'git' | 'directory'
  workflowId: string
  revision: string
  hideCompanions: boolean
  sourceCommit?: string
  manifestSha256?: string
}
export interface ReleaseDetails { releaseVersion?: string; releaseEvidence?: ReleaseEvidence }
export interface Info extends ReleaseDetails { companions?: { paired: number; excluded: number }; sourceCommit?: string; id: string; name: string; revision: string; skills: SkillInfo[] }
export interface Loaded extends Info { skills: LoadedSkill[] }
// primary: 'matt' or SUPERPOWERS_ID = built-in, null = disabled, 'local' = inline, otherwise library id.
export interface Binding { follow?: string[]; sessionMode?: 'follow' | 'pin'; primary: string | null; local?: Source; extras: string[]; winners: Record<string,string> }
export interface Library { sources: Source[]; fallback: Binding }
export interface WorkflowSettings { library: Library; binding: Binding | null } // null inherits
export interface Stored extends WorkflowSettings { authoringEnabled?: boolean; revision: number }
export const operations = ['status', 'auto', 'manual', 'begin', 'finish', 'cancel', 'apply', 'hold', 'preview', 'takeover'] as const
export type Operation = typeof operations[number]
export interface Publication { mode: 'auto' | 'manual'; state: 'active' | 'pending' | 'editing' | 'held' | 'failed'; revision?: string; editId?: string; error?: string; startedAt?: number; baseRevision?: string; takeoverToken?: string }
export interface Inspection { path: string; name: string; branch?: string; head?: string; releases: Source[]; warnings: string[] }
export interface WorkflowRequest { hideCompanions?: boolean; inspection?: Inspection; mode?: 'follow' | 'pin'; versionId?: string; enabled?: boolean; operation?: Operation; sourceId?: string; editId?: string; takeoverToken?: string; fromAgent?: boolean; scope?: 'library' | 'global' | 'workspace'; workspaceId: string; sessionId?: string; action: 'companions' | 'inspect' | 'subscribe' | 'discover' | 'authoring' | 'read' | 'preview' | 'save' | 'refresh' | 'switch' | 'publication'; source?: Source; settings?: WorkflowSettings; revision?: number }
// switch = adopt saved workspace selection in current session; preview source or draft settings
export interface SessionRelease extends Omit<Info, 'skills'> { skills: string[] }
export interface WorkflowView extends Stored { inspection?: Inspection; warnings?: string[]; releases?: string[]; authoringConflicts?: string[]; publications?: Record<string, Publication>; inheritingWorkspaceIds?: string[]; canSwitch?: boolean; lastGood?: Info[]; usage?: Record<string,string[]>; effective: Binding; session?: Binding; sessionReleases?: SessionRelease[]; preview?: Info; sources: Info[]; conflicts: Record<string,string[]>; skills: (SkillInfo & {source: string})[]; errors: string[]; refreshedAt: number }
