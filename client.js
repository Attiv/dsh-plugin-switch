function bundleRows(items) {
  return items.filter(item => typeof item?.name === 'string' && item.name.length &&
    item.installed === true && item.availability === 'profile')
    .map(item => ({ name: item.name, enabled: item.enabled, issue: Boolean(item.error) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

window.__ModuleLoader__.load({
  id: 'dsh-plugin-switch',
  factory(require) {
    const { createElement: h, useEffect, useMemo, useState } = require('react')
    const NS = 'attiv.plugin-switch'
    const locale = {
      zh: {
        title: '插件开关', heading: '已安装的扩展', filter: '按名称查找',
        note: '管理会打开内置插件详情。启用、停用和权限均由 DeepSeek Harness 处理。',
        enabled: '已启用', disabled: '已停用', issue: '未加载', loading: '正在读取插件…',
        empty: '没有匹配的扩展。', failed: '无法读取插件列表。', manage: '管理',
      },
      en: {
        title: 'Plugin switches', heading: 'Installed extensions', filter: 'Find by name',
        note: 'Manage opens the built-in plugin page. DeepSeek Harness handles enablement and permissions.',
        enabled: 'Enabled', disabled: 'Disabled', issue: 'Not loaded', loading: 'Loading plugins…',
        empty: 'No matching extensions.', failed: 'Could not read the plugin list.', manage: 'Manage',
      },
    }

    function Panel({ remote, openPackage, t }) {
      const [query, setQuery] = useState('')
      const [state, setState] = useState({ rows: [], status: 'loading' })
      useEffect(() => {
        let active = true
        let version = 0
        const refresh = async () => {
          const request = ++version
          try {
            const rows = bundleRows(await remote.pluginManager.listBundles())
            if (active && request === version) setState({ rows, status: 'ready' })
          } catch {
            if (active && request === version) setState({ rows: [], status: 'failed' })
          }
        }
        const unsubscribe = typeof remote.$on === 'function'
          ? remote.$on('plugin-manager/changed', refresh) : undefined
        void refresh()
        return () => {
          active = false
          if (typeof unsubscribe === 'function') unsubscribe()
        }
      }, [remote])
      const visible = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return state.rows.filter(row => row.name.toLowerCase().includes(needle))
      }, [state.rows, query])
      return h('section', { style: { padding: '16px', display: 'grid', gap: '12px' } },
        h('h2', { style: { margin: 0 } }, t('heading')),
        h('p', { style: { margin: 0, opacity: 0.72 } }, t('note')),
        h('input', {
          type: 'search', value: query, placeholder: t('filter'), 'aria-label': t('filter'),
          onChange: event => setQuery(event.target.value),
        }),
        state.status !== 'ready' || visible.length === 0
          ? h('p', { role: 'status' }, t(state.status === 'ready' ? 'empty' : state.status))
          : h('ul', { style: { margin: 0, padding: 0, listStyle: 'none' } },
            ...visible.map(row => h('li', {
              key: row.name,
              style: { display: 'flex', gap: '12px', alignItems: 'center', padding: '8px 0' },
            },
            h('span', { style: { flex: 1, overflowWrap: 'anywhere' } }, row.name),
            h('span', { role: 'status' }, t(row.issue ? 'issue' : row.enabled ? 'enabled' : 'disabled')),
            h('button', { type: 'button', disabled: typeof openPackage !== 'function',
              onClick: () => { if (typeof openPackage === 'function') openPackage(row.name) },
              'aria-label': `${t('manage')}: ${row.name}` }, t('manage')),
            ))),
      )
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.pluginManager', 'remoteAccess'],
      apply(ctx) {
        // Never substitute a private route when the native Plugins API is unavailable.
        if (typeof ctx.remoteAccess?.whenAccess !== 'function' ||
            typeof ctx.slots?.inject !== 'function' || typeof ctx.slots?.register !== 'function' ||
            typeof ctx.locale?.bind !== 'function' || typeof ctx.locale?.register !== 'function' ||
            typeof ctx.effect !== 'function' || !ctx.remote) return
        ctx.effect(() => ctx.locale.register(NS, locale), 'plugin-switch: locale')
        const t = ctx.locale.bind(NS)
        ctx.remoteAccess.whenAccess('pluginManager/listBundles', () =>
          ctx.slots.inject('plugins.tab', () => ctx.slots.register({
            name: 'plugins.tab', id: 'dsh-plugin-switch:installed', order: 60,
            label: () => t('title'), locale: NS,
          }, props => h(Panel, { remote: ctx.remote, openPackage: props?.openPackage, t }))),
        )
      },
    }
  },
})
