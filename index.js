import { readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'plugin-switch'
export const inject = ['loader', 'webServer', 'tools']

const API = '/api/plugin-switch'

/**
 * Sidecar state. Deliberately NOT the cordis patches: rewriting YAML would drop
 * comments and fight whatever the user hand-edited. This file only records the
 * switches this plugin was told to flip, and is re-applied on every Host boot.
 */
const stateFile = () => process.env.DSH_PLUGIN_SWITCH_STATE
  ?? join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'plugin-switch-state.json')

/** id -> { disabled: boolean } */
let overrides = {}
let stateLoaded = Promise.resolve()

async function loadState() {
  try {
    const parsed = JSON.parse(await readFile(stateFile(), 'utf8'))
    const map = parsed?.overrides
    if (map === null || typeof map !== 'object' || Array.isArray(map)) return {}
    const clean = {}
    for (const [id, value] of Object.entries(map)) {
      if (value !== null && typeof value === 'object' && typeof value.disabled === 'boolean') {
        clean[id] = { disabled: value.disabled }
      }
    }
    return clean
  } catch {
    return {}
  }
}

async function saveState() {
  await writeFile(stateFile(), `${JSON.stringify({ version: 1, overrides }, null, 2)}\n`, 'utf8')
}

/** Every loader entry that actually mounts a plugin (groups carry no name). */
function entries(ctx) {
  return [...ctx.loader.entries()].filter((entry) => typeof entry.options?.name === 'string')
}

function row(entry) {
  const id = String(entry.options.id ?? '')
  return {
    id,
    name: String(entry.options.name ?? ''),
    disabled: Boolean(entry.options.disabled),
    running: Boolean(entry.fiber),
    pinned: Object.hasOwn(overrides, id),
  }
}

/**
 * Resolve by exact id, exact package name, then a unique substring. Ambiguous
 * keys return every candidate so the caller can disambiguate instead of
 * guessing which plugin the user meant.
 */
function resolve(ctx, key) {
  const all = entries(ctx)
  if (!key) return { error: 'missing "id"' }
  const exact = all.find((entry) => String(entry.options.id) === key)
    ?? all.find((entry) => String(entry.options.name) === key)
  if (exact) return { entry: exact }
  const partial = all.filter((entry) =>
    String(entry.options.id).includes(key) || String(entry.options.name).includes(key))
  if (partial.length === 1) return { entry: partial[0] }
  if (partial.length === 0) return { error: `no loader entry matches "${key}"` }
  return {
    error: `"${key}" matches ${partial.length} entries, use an exact id: ${partial
      .map((entry) => `${entry.options.id} (${entry.options.name})`)
      .join(', ')}`,
  }
}

function format(rows) {
  if (rows.length === 0) return 'no loader entries'
  return rows
    .map((r) => `${r.disabled ? '⏸' : r.running ? '▶' : '·'} ${r.id}  ${r.name}`)
    .join('\n')
}

/**
 * Stop or start one loader entry in place.
 *
 * `update({ disabled })` is the loader's own lifecycle: it disposes the running
 * fiber on disable, and re-initialises it on enable. The change lives in the
 * composed tree only — patch files are untouched, so a Host restart restores
 * whatever the profile declares. That is exactly the "temporary switch" this
 * plugin is for.
 */
async function setRunning(entry, running) {
  await entry.update({ disabled: !running })
  if (running && !entry.fiber) await entry.init()
  return row(entry)
}

/**
 * Flip one entry and remember the choice.
 *
 * The sidecar record is what makes the switch survive a Host restart: on the
 * next boot the loader composes the profile as declared, then this plugin
 * re-applies every recorded switch once the entries appear.
 */
async function applySwitch(ctx, entry, disable) {
  await stateLoaded
  const id = String(entry.options.id ?? '')
  if (disable && id === 'plugin-switch') throw new Error('refusing to switch off the switch itself')
  await setRunning(entry, !disable)
  overrides[id] = { disabled: disable }
  try {
    await saveState()
  } catch (cause) {
    ctx.logger?.warn?.(`plugin-switch: cannot save ${stateFile()}: ${cause?.message ?? cause}`)
  }
  return row(entry)
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

async function readJson(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/** Reject cross-site writes; same-origin fetches from the DSH page are allowed. */
function sameOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

export function apply(ctx) {
  stateLoaded = loadState().then((saved) => {
    overrides = saved
  })

  // Re-apply the remembered switches as the loader mounts entries. Polling
  // instead of a one-shot hook: MCP clients and lazy plugins appear seconds
  // after the Host is up, and the order is not guaranteed.
  ctx.effect(() => {
    let stopped = false
    let ticks = 0
    const timer = setInterval(() => { void tick() }, 500)
    timer.unref?.()
    const tick = async () => {
      if (stopped) return
      ticks += 1
      await stateLoaded
      let pending = false
      for (const [id, value] of Object.entries(overrides)) {
        const entry = entries(ctx).find((candidate) => String(candidate.options.id) === id)
        if (!entry) {
          pending = true
          continue
        }
        const settled = Boolean(entry.options.disabled) === value.disabled
          && (value.disabled ? !entry.fiber : Boolean(entry.fiber))
        if (settled) continue
        try {
          await setRunning(entry, !value.disabled)
        } catch {
          pending = true
        }
      }
      if (!pending || ticks > 240) clearInterval(timer)
    }
    void tick()
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, 'plugin-switch: restore saved switches')

  ctx.webServer.register({
    kind: 'exact',
    path: `${API}/list`,
    handler: async (_req, res) => {
      try {
        await stateLoaded
        sendJson(res, 200, { ok: true, entries: entries(ctx).map(row) })
      } catch (cause) {
        sendJson(res, 500, { ok: false, error: String(cause?.message ?? cause) })
      }
    },
  })

  ctx.webServer.register({
    kind: 'exact',
    path: `${API}/toggle`,
    handler: async (req, res) => {
      if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'cross-site request rejected' })
      let body
      try {
        body = await readJson(req)
      } catch (cause) {
        return sendJson(res, 400, { ok: false, error: `invalid JSON body: ${cause?.message ?? cause}` })
      }
      const { id, disable } = body ?? {}
      if (typeof id !== 'string' || typeof disable !== 'boolean') {
        return sendJson(res, 400, { ok: false, error: 'expected { id: string, disable: boolean }' })
      }
      const { entry, error } = resolve(ctx, id)
      if (error) return sendJson(res, 404, { ok: false, error })
      try {
        const next = await applySwitch(ctx, entry, disable)
        return sendJson(res, 200, { ok: true, entry: next, persisted: true })
      } catch (cause) {
        return sendJson(res, 500, { ok: false, error: String(cause?.message ?? cause) })
      }
    },
  })

  // Chat fallback: the sidebar tab is the primary surface; this keeps scripted
  // sessions and the CLI usable without a browser.
  ctx.tools.register(defineTool({
    name: 'plugin_switch',
    description: 'List, stop or start a DSH loader entry (a plugin or an MCP server) at runtime. The same controls live in the sidebar "插件开关" panel.',
    parameters: {
      action: { type: 'string', enum: ['list', 'disable', 'enable'], required: true },
      id: { type: 'string', description: 'Loader entry id (e.g. "rea-mcp") or package name (e.g. "@deepseek-ai/dsh-mcp-client").' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value ?? '') }],
    },
    async execute({ action, id }) {
      if (action === 'list') {
        const all = entries(ctx).map(row)
        return `${all.filter((r) => !r.disabled && r.running).length} running / ${all.length} entries\n${format(all)}`
      }
      const { entry, error } = resolve(ctx, id)
      if (error) return error
      const running = action === 'enable'
      if (running === (Boolean(entry.fiber) && !entry.options.disabled)) {
        return `${entry.options.id} is already ${running ? 'running' : 'stopped'}`
      }
      try {
        const next = await applySwitch(ctx, entry, !running)
        return `${running ? 'started' : 'stopped'} ${next.id} (${next.name})`
      } catch (cause) {
        return `${running ? 'start' : 'stop'} ${entry.options.id} failed: ${cause?.message ?? cause}`
      }
    },
  }))
}
