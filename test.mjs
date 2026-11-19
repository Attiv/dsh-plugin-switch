import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = await mkdtemp(join(tmpdir(), 'plugin-switch-test-'))
process.env.DSH_PLUGIN_SWITCH_STATE = join(dir, 'state.json')

const { apply } = await import('./index.js')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function fakeEntry({ id, name, disabled = false, running = true }) {
  const entry = {
    options: { id, name, disabled },
    fiber: running ? {} : undefined,
    calls: [],
    async update(options) {
      entry.calls.push(['update', options])
      Object.assign(entry.options, options)
      if (options.disabled) entry.fiber = undefined
    },
    async init() {
      entry.calls.push(['init'])
      entry.fiber = {}
    },
  }
  return entry
}

function harness(entries, { stateFile } = {}) {
  if (stateFile !== undefined) process.env.DSH_PLUGIN_SWITCH_STATE = stateFile
  const routes = new Map()
  const tools = []
  const cleanups = []
  const ctx = {
    loader: { entries: () => entries },
    webServer: { register: ({ path, handler }) => routes.set(path, handler) },
    tools: { register: (tool) => tools.push(tool) },
    logger: { warn: () => {} },
    effect: (fn) => { cleanups.push(fn()) },
  }
  apply(ctx)
  return { routes, tools, dispose: () => cleanups.splice(0).forEach((fn) => fn?.()) }
}

function fakeRes() {
  const out = { status: 0, headers: null, body: '' }
  out.writeHead = (status, headers) => { out.status = status; out.headers = headers }
  out.end = (body) => { out.body = body }
  return out
}

function fakeReq(body, headers = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  return {
    headers,
    async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk },
  }
}

test('lists loader entries as JSON', async () => {
  const { routes, dispose } = harness([
    fakeEntry({ id: 'rea-mcp', name: '@deepseek-ai/dsh-mcp-client' }),
    fakeEntry({ id: 'tool-web', name: '@deepseek-ai/dsh-tool-web', disabled: true, running: false }),
  ])
  const res = fakeRes()
  await routes.get('/api/plugin-switch/list')(fakeReq(), res)
  assert.equal(res.status, 200)
  const data = JSON.parse(res.body)
  assert.equal(data.ok, true)
  assert.deepEqual(data.entries.map((e) => [e.id, e.running, e.disabled]), [
    ['rea-mcp', true, false],
    ['tool-web', false, true],
  ])
  dispose()
})

test('disables a running entry and records the choice', async () => {
  const entry = fakeEntry({ id: 'rea-mcp', name: '@deepseek-ai/dsh-mcp-client' })
  const stateFile = join(dir, 'record.json')
  const { routes, dispose } = harness([entry], { stateFile })
  const res = fakeRes()
  await routes.get('/api/plugin-switch/toggle')(fakeReq({ id: 'rea-mcp', disable: true }), res)
  assert.equal(res.status, 200)
  assert.deepEqual(JSON.parse(res.body).entry, {
    id: 'rea-mcp', name: '@deepseek-ai/dsh-mcp-client', disabled: true, running: false, pinned: true,
  })
  const saved = JSON.parse(await readFile(stateFile, 'utf8'))
  assert.deepEqual(saved.overrides, { 'rea-mcp': { disabled: true } })
  dispose()
})

test('enables a stopped entry and re-initialises it', async () => {
  const entry = fakeEntry({ id: 'rea-mcp', name: '@deepseek-ai/dsh-mcp-client', disabled: true, running: false })
  const { routes, dispose } = harness([entry], { stateFile: join(dir, 'enable.json') })
  const res = fakeRes()
  await routes.get('/api/plugin-switch/toggle')(fakeReq({ id: 'rea-mcp', disable: false }), res)
  assert.equal(res.status, 200)
  assert.deepEqual(entry.calls, [['update', { disabled: false }], ['init']])
  assert.equal(JSON.parse(res.body).entry.disabled, false)
  dispose()
})

test('re-applies a saved switch on the next boot', async () => {
  const stateFile = join(dir, 'restore.json')
  const first = fakeEntry({ id: 'rea-mcp', name: '@deepseek-ai/dsh-mcp-client' })
  const firstRun = harness([first], { stateFile })
  await firstRun.routes.get('/api/plugin-switch/toggle')(fakeReq({ id: 'rea-mcp', disable: true }), fakeRes())
  firstRun.dispose()

  const entry = fakeEntry({ id: 'rea-mcp', name: '@deepseek-ai/dsh-mcp-client' })
  const second = harness([entry], { stateFile })
  await sleep(700)
  assert.equal(entry.options.disabled, true)
  assert.equal(entry.fiber, undefined)
  assert.deepEqual(entry.calls[0], ['update', { disabled: true }])
  second.dispose()
})

test('resolves by package name and unique substring', async () => {
  const entry = fakeEntry({ id: 'rea-mcp', name: '@deepseek-ai/dsh-mcp-client' })
  const { routes, dispose } = harness([entry], { stateFile: join(dir, 'resolve.json') })
  for (const key of ['@deepseek-ai/dsh-mcp-client', 'rea']) {
    const res = fakeRes()
    await routes.get('/api/plugin-switch/toggle')(fakeReq({ id: key, disable: false }), res)
    assert.equal(res.status, 200, key)
  }
  dispose()
})

test('rejects ambiguous keys and bad bodies', async () => {
  const { routes, dispose } = harness([
    fakeEntry({ id: 'rea-mcp-a', name: '@deepseek-ai/dsh-mcp-client' }),
    fakeEntry({ id: 'rea-mcp-b', name: '@deepseek-ai/dsh-mcp-client-copy' }),
  ], { stateFile: join(dir, 'ambiguous.json') })
  const ambiguous = fakeRes()
  await routes.get('/api/plugin-switch/toggle')(fakeReq({ id: 'mcp', disable: true }), ambiguous)
  assert.equal(ambiguous.status, 404)
  assert.match(JSON.parse(ambiguous.body).error, /matches 2 entries/)

  const bad = fakeRes()
  await routes.get('/api/plugin-switch/toggle')(fakeReq({ id: 'x' }), bad)
  assert.equal(bad.status, 400)
  dispose()
})

test('rejects cross-site writes', async () => {
  const { routes, dispose } = harness([fakeEntry({ id: 'rea-mcp', name: '@deepseek-ai/dsh-mcp-client' })], {
    stateFile: join(dir, 'cross.json'),
  })
  const res = fakeRes()
  await routes.get('/api/plugin-switch/toggle')(
    fakeReq({ id: 'rea-mcp', disable: true }, { origin: 'https://evil.example', host: '127.0.0.1:1' }),
    res,
  )
  assert.equal(res.status, 403)
  dispose()
})

test('refuses to switch itself off', async () => {
  const entry = fakeEntry({ id: 'plugin-switch', name: 'dsh-plugin-switch' })
  const { routes, dispose } = harness([entry], { stateFile: join(dir, 'self.json') })
  const res = fakeRes()
  await routes.get('/api/plugin-switch/toggle')(fakeReq({ id: 'plugin-switch', disable: true }), res)
  assert.equal(res.status, 500)
  assert.match(JSON.parse(res.body).error, /switch off the switch itself/)
  dispose()
})
