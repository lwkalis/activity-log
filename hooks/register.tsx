import { atom, read, update } from 'claude-code'
import type { AgentInfo, Register } from 'claude-code'

import type { Agent, Entry, Filter, Kind, Log, Status } from '../types'

const PANE = 'activity-log'
const TITLE = 'Activity log'
const MAX_ENTRIES = 200
const MAX_FINISHED_AGENTS = 5

const EMPTY: Log = { entries: [], reads: 0, edits: 0, commands: 0, problems: 0 }

// Change a shape tag when its value's fields change: stored values outlive a reload.
const log = atom({ plugin: 'activity-log', key: 'log' } as const, EMPTY, {
  shape: 'log-1',
})
const filter = atom(
  { plugin: 'activity-log', key: 'filter' } as const,
  'all' as Filter,
  { shape: 'filter-1' },
)

const agents = atom(
  { plugin: 'activity-log', key: 'agents' } as const,
  [] as Agent[],
  { shape: 'agents-1' },
)

const KINDS: Record<string, { kind: Kind; label: string }> = {
  Read: { kind: 'read', label: 'Read' },
  Edit: { kind: 'edit', label: 'Edit' },
  Write: { kind: 'edit', label: 'Write' },
  NotebookEdit: { kind: 'edit', label: 'Edit' },
  Bash: { kind: 'command', label: 'Run' },
  PowerShell: { kind: 'command', label: 'Run' },
}

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'files', label: 'Files' },
  { id: 'commands', label: 'Commands' },
  { id: 'problems', label: 'Problems' },
]

const isProblem = (status: Status) => status === 'failed' || status === 'blocked'

const isShown = (entry: Entry, by: Filter) =>
  by === 'all' ||
  (by === 'files' && (entry.kind === 'read' || entry.kind === 'edit')) ||
  (by === 'commands' && entry.kind === 'command') ||
  (by === 'problems' && isProblem(entry.status))

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 160)

/** The most telling argument of a call: a file's name, a command, a query. */
const detailOf = (input: Record<string, unknown>): string => {
  const path = input.file_path ?? input.notebook_path
  if (typeof path === 'string') {
    return path.split(/[\\/]/).slice(-2).join('/')
  }
  for (const key of ['description', 'command', 'pattern', 'query', 'url', 'skill']) {
    const value = input[key]
    if (typeof value === 'string' && value.trim() !== '') return oneLine(value)
  }
  return ''
}

/** `mcp__server__some_tool` reads as `some tool`. */
const labelOf = (tool: string) =>
  KINDS[tool]?.label ??
  (tool.startsWith('mcp__')
    ? (tool.split('__').pop() ?? tool).replace(/_/g, ' ')
    : tool)

const duration = (ms: number) => {
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const seconds = Math.round(ms / 1000)
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

const LOOK = {
  running: { mark: '●', color: 'warning' },
  done: { mark: '✓', color: 'success' },
  failed: { mark: '✗', color: 'error' },
  blocked: { mark: '⊘', color: 'error' },
} as const

const AGENT_LOOK = {
  working: { mark: '●', color: 'warning' },
  idle: { mark: '○', color: 'inactive' },
  done: { mark: '✓', color: 'success' },
  failed: { mark: '✗', color: 'error' },
  stopped: { mark: '⊘', color: 'inactive' },
} as const

const stateOf = (status: AgentInfo['status']): Agent['state'] => {
  switch (status) {
    case 'completed':
      return 'done'
    case 'failed':
      return 'failed'
    case 'killed':
      return 'stopped'
    case 'idle':
      return 'idle'
    default:
      return 'working'
  }
}

const isLive = (agent: Agent) =>
  agent.state === 'working' || agent.state === 'idle'

/** Brings the panel's agents up to date with the engine's list. */
const merge = (known: Agent[], listed: AgentInfo[], at: number): Agent[] => {
  const seen = listed.flatMap(info => {
    const before = known.find(one => one.id === info.id)
    const agent: Agent = {
      id: info.id,
      type: info.type,
      description: oneLine(info.description),
      state: stateOf(info.status),
      startedAt: info.startTime,
    }
    if (isLive(agent)) return [agent]

    // One already finished when first seen was cleared, or predates the panel.
    return before ? [{ ...agent, endedAt: before.endedAt ?? at }] : []
  })
  // The engine drops an agent some time after it ends.
  const dropped = known
    .filter(one => !listed.some(info => info.id === one.id))
    .map(one =>
      isLive(one) ? { ...one, state: 'stopped' as const, endedAt: at } : one,
    )
  const all = [...seen, ...dropped]
  const finished = all
    .filter(one => !isLive(one))
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))

  return [
    ...all.filter(isLive).sort((a, b) => a.startedAt - b.startedAt),
    ...finished.slice(0, MAX_FINISHED_AGENTS),
  ]
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'activity',
      description: 'Open the activity log panel',
    })
    void $.ui.open({ id: PANE, title: TITLE })

    let isSyncing = false
    $.clock.every(1000, async () => {
      if (isSyncing) return
      isSyncing = true
      try {
        const known = await read($, agents)
        const merged = merge(known, await $.agent.list(), Date.now())
        if (JSON.stringify(merged) !== JSON.stringify(known)) {
          await update($, agents, () => merged)
        } else if (merged.some(isLive)) {
          // Nothing changed but the running times.
          $.ui.invalidate('ui.render')
        }
      } finally {
        isSyncing = false
      }
    })

    return next(e)
  })

  on('command.run', { command: 'activity' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })

    return { text: 'Activity log opened.' }
  })

  on('tool.call', async ($, e, next) => {
    const id = e.tool_use_id
    const kind = KINDS[e.tool]?.kind ?? 'other'
    const startedAt = Date.now()
    const entry: Entry = {
      id,
      kind,
      label: labelOf(e.tool),
      detail: detailOf(e as unknown as Record<string, unknown>),
      status: 'running',
      startedAt,
      ...(e.agentId === undefined ? {} : { agentId: e.agentId }),
    }
    await update($, log, now => ({
      ...now,
      entries: [...now.entries, entry].slice(-MAX_ENTRIES),
      reads: now.reads + (kind === 'read' ? 1 : 0),
      edits: now.edits + (kind === 'edit' ? 1 : 0),
      commands: now.commands + (kind === 'command' ? 1 : 0),
    }))

    // Stays `failed` when the call is interrupted and `next` throws.
    let status: Status = 'failed'
    try {
      const ran = await next(e)
      status =
        ran.deny !== undefined ? 'blocked' : ran.isError ? 'failed' : 'done'

      return ran
    } finally {
      const ms = Date.now() - startedAt
      await update($, log, now => {
        // Cleared while it ran: it is no longer part of the log.
        if (!now.entries.some(one => one.id === id)) return now

        return {
          ...now,
          problems: now.problems + (isProblem(status) ? 1 : 0),
          entries: now.entries.map(one =>
            one.id === id ? { ...one, status, ms } : one,
          ),
        }
      })
    }
    // A failure to log must never stop the call itself.
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const now = await read($, log)
    const by = await read($, filter)
    const team = await read($, agents)
    const working = team.filter(one => one.state === 'working').length
    const doing = (id: string) => {
      const last = now.entries.filter(one => one.agentId === id).pop()

      return last ? `${last.label}  ${last.detail}`.trim() : 'Thinking'
    }
    const shown = now.entries.filter(entry => isShown(entry, by)).reverse()

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
          <Text>{`${now.reads} read`}</Text>
          <Text>{`${now.edits} edited`}</Text>
          <Text>{`${now.commands} run`}</Text>
          <Text color={now.problems > 0 ? 'error' : undefined}>
            {`${now.problems} ${now.problems === 1 ? 'problem' : 'problems'}`}
          </Text>
        </Box>
        <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
          {FILTERS.map(({ id, label }) => (
            <Button
              key={`filter-${id}`}
              label={label}
              variant={by === id ? 'primary' : 'secondary'}
              onPress={() => update($, filter, () => id)}
            />
          ))}
          <Button
            key="clear"
            label="Clear"
            dimColor
            onPress={async () => {
              await update($, log, () => EMPTY)
              await update($, agents, list => list.filter(isLive))
            }}
          />
        </Box>
        {team.length > 0 && (
          <Box flexDirection="column">
            <Text bold>{`Subagents: ${working} working`}</Text>
            {team.map(agent => (
              <Box flexDirection="column">
                <Box flexDirection="row" gap={1}>
                  <Text color={AGENT_LOOK[agent.state].color}>
                    {AGENT_LOOK[agent.state].mark}
                  </Text>
                  <Box flexGrow={1} flexShrink={1}>
                    <Text wrap="truncate-end">
                      {`${agent.description || 'Subagent'} (${agent.type})`}
                    </Text>
                  </Box>
                  <Text dimColor>
                    {duration((agent.endedAt ?? Date.now()) - agent.startedAt)}
                  </Text>
                </Box>
                {agent.state === 'working' && (
                  <Box paddingLeft={2}>
                    <Text dimColor wrap="truncate-end">
                      {doing(agent.id)}
                    </Text>
                  </Box>
                )}
              </Box>
            ))}
          </Box>
        )}
        <Box flexDirection="column" overflowY="scroll">
          {shown.length === 0 && (
            <Text dimColor>
              {now.entries.length === 0
                ? 'Nothing yet. Claude’s actions will appear here.'
                : 'Nothing matches this filter.'}
            </Text>
          )}
          {shown.map(entry => (
            <Box flexDirection="row" gap={1}>
              <Text color={LOOK[entry.status].color}>
                {LOOK[entry.status].mark}
              </Text>
              <Box flexGrow={1} flexShrink={1}>
                <Text wrap="truncate-end">
                  {entry.detail === ''
                    ? entry.label
                    : `${entry.label}  ${entry.detail}`}
                </Text>
              </Box>
              <Text dimColor>
                {entry.ms === undefined ? 'running' : duration(entry.ms)}
              </Text>
            </Box>
          ))}
        </Box>
      </Box>
    )
  })
}
