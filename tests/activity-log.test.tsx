import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'activity-log',
  component: 'Pane',
  requestId: 'activity-log',
  props: {
    title: 'Activity log',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

test('logs calls with counts, on every surface', async ($, on) => {
  on('tool.call', (_, e) => {
    if (e.tool === 'Bash') return { result: {}, isError: true } as never
    if (e.tool === 'Write') return { deny: 'no' }
    return { result: {} } as never
  })

  await $.tool.call({ tool: 'Read', file_path: 'C:\\work\\src\\app.ts' })
  await $.tool.call({ tool: 'Bash', command: 'npm test' })
  await $.tool.call({ tool: 'Write', file_path: '/work/out.txt', content: '' })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    for (const text of [
      /^app\.ts {2}src$/,
      /^npm test$/,
      /^out\.txt {2}work$/,
      /^Edited$/,
      /^Problems$/,
      /^2$/,
      /^failed$/,
      /^blocked$/,
      /^None working$/,
      /^✓$/,
      /^✗$/,
      /^⊘$/,
    ]) {
      expect(await ui.find({ type: 'Text', text })).toBeDefined()
    }
    await ui.unmount()
  }
})

test('filters, then clears', async ($, on) => {
  on('tool.call', () => ({ result: {} }) as never)
  await $.tool.call({ tool: 'Read', file_path: '/work/a.ts' })
  await $.tool.call({ tool: 'Bash', command: 'npm test' })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'filter-commands' })
  expect(await ui.find({ type: 'Text', text: /a\.ts/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /npm test/ })).toBeDefined()

  await ui.press({ key: 'filter-problems' })
  expect(await ui.find({ type: 'Text', text: /Nothing matches/ })).toBeDefined()

  await ui.press({ key: 'clear' })
  expect(await ui.find({ type: 'Text', text: /Nothing yet/ })).toBeDefined()
  // Both totals were 1 before the clear.
  expect(await ui.find({ type: 'Text', text: /^1$/ })).toBeUndefined()
  await ui.unmount()
})

test('a call still runs, once, when logging fails', async ($, on) => {
  let runs = 0
  on('state.set', () => {
    throw new Error('state is down')
  })
  on('tool.call', () => {
    runs += 1
    return { result: {} } as never
  })

  const ran = await $.tool.call({ tool: 'Bash', command: 'npm test' })
  expect(ran.deny).toBeUndefined()
  expect(runs).toBe(1)
})

test('shows subagents working, then finished, then cleared', async ($, on) => {
  const clock = mock.clock(on)
  let listed = [
    {
      id: 'a1',
      type: 'Explore',
      description: 'Find the config',
      status: 'running',
      startTime: Date.now() - 5000,
    },
  ]
  on('agent.list', () => ({ value: listed }) as never)
  on('command.register', () => ({ value: { command: 'activity' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }) as never)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(1000)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    for (const text of [
      /^1 working$/,
      /^Find the config$/,
      /^Explore$/,
      /^Thinking$/,
    ]) {
      expect(await ui.find({ type: 'Text', text })).toBeDefined()
    }
    await ui.unmount()
  }

  listed = listed.map(one => ({ ...one, status: 'completed' }))
  await clock.advance(1000)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(
    await ui.find({ type: 'Text', text: /^None working$/ }),
  ).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^✓$/ })).toBeDefined()

  // Cleared while the engine still lists it: it stays cleared.
  await ui.press({ key: 'clear' })
  await clock.advance(1000)
  expect(await ui.find({ type: 'Text', text: /Find the config/ })).toBeUndefined()
  await ui.unmount()
})