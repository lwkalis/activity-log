export type Kind = 'read' | 'edit' | 'command' | 'other'
export type Status = 'running' | 'done' | 'failed' | 'blocked'
export type Filter = 'all' | 'files' | 'commands' | 'problems'

export type Entry = {
  id: string
  kind: Kind
  label: string
  detail: string
  status: Status
  startedAt: number
  ms?: number
  /** The subagent that made the call; absent for the main conversation. */
  agentId?: string
}

export type Agent = {
  id: string
  type: string
  description: string
  state: 'working' | 'idle' | 'done' | 'failed' | 'stopped'
  startedAt: number
  /** When the panel first saw it finished. */
  endedAt?: number
}

export type Log = {
  /** Oldest first, capped; the totals below count everything. */
  entries: Entry[]
  reads: number
  edits: number
  commands: number
  problems: number
}

declare module 'claude-code' {
  interface PluginState {
    'activity-log': { log: Shaped<Log>; filter: Shaped<Filter>; agents: Shaped<Agent[]> }
  }
}
