import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import * as host from './index.js'

test('uses the authorized settings tab and no host write or agent tool', async () => {
  let plugin, registration, grants = false
  const src = await readFile(new URL('./client.js', import.meta.url), 'utf8')
  const sandbox = { window: { __ModuleLoader__: { load: mod => { plugin = mod } } } }
  vm.runInNewContext(src + '\nthis.project = bundleRows', sandbox)
  assert.equal(plugin.id, 'dsh-plugin-switch')
  const h = (_tag, props) => props
  const client = plugin.factory(name => name === 'react' ? { createElement: h } : assert.fail(name))
  const fake = {
    effect: fn => fn(),
    locale: { register() {}, bind: () => value => value },
    remote: { pluginManager: {} },
    remoteAccess: { whenAccess(name, fn) { assert.equal(name, 'pluginManager/listBundles'); if (grants) return fn() } },
    slots: {
      inject(name, fn) { assert.equal(name, 'plugins.tab'); return fn() },
      register(opts, component) { registration = { opts, component }; return () => {} },
    },
  }
  client.apply(fake)
  assert.equal(registration, undefined)
  grants = true
  client.apply(fake)
  assert.equal(registration.opts.id, 'dsh-plugin-switch:installed')
  assert.equal(typeof registration.component({ openPackage() {} }).openPackage, 'function')
  assert.deepEqual(Object.keys(host), ['apply'])
  assert.doesNotThrow(() => host.apply({}))
  const projected = sandbox.project([
    { name: 'builtin', installed: true, availability: 'installation' },
    { name: 'available', installed: false, availability: 'profile' },
    { name: 'broken', installed: true, enabled: true, error: {}, availability: 'profile' },
    { name: 'external', installed: true, enabled: false, availability: 'profile' },
  ])
  assert.deepEqual(JSON.parse(JSON.stringify(projected)), [
    { name: 'broken', enabled: true, issue: true },
    { name: 'external', enabled: false, issue: false },
  ])
})

test('unavailable management contracts cannot grant access or break the panel', async () => {
  let plugin, render, cleanup
  const sandbox = { window: { __ModuleLoader__: { load: mod => { plugin = mod } } } }
  vm.runInNewContext(await readFile(new URL('./client.js', import.meta.url), 'utf8') + '\nthis.project = bundleRows', sandbox)
  const states = []
  const component = plugin.factory(() => ({
    createElement: (type, props, ...children) => ({ type, props, children }),
    useEffect: fn => { cleanup = fn() }, useMemo: fn => fn(),
    useState: initial => [initial, next => { states.push(next) }],
  }))
  let loads = 0
  const ctx = {
    effect: fn => fn(),
    locale: { register() {}, bind: () => id => id },
    remote: { pluginManager: { async listBundles() { loads++; return [] } } },
    slots: { inject: (_slot, f) => f(), register: (_, f) => { render = f } },
  }
  assert.doesNotThrow(() => component.apply(ctx))
  assert.equal(render, undefined)
  assert.equal(loads, 0)
  ctx.remoteAccess = { whenAccess: (_, f) => f() }
  component.apply(ctx)
  const panel = render({})
  panel.type(panel.props)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(loads, 1)
  assert.equal(states[0].status, 'ready')
  assert.doesNotThrow(() => cleanup())
  assert.equal(sandbox.project([null, { availability: 'profile', installed: true }]).length, 0)
  delete ctx.remote.pluginManager.listBundles
  panel.type(panel.props)
  await Promise.resolve()
  assert.equal(states.at(-1).status, 'failed')
  cleanup()
})
