(function () {
  window.__ModuleLoader__.load({
    id: 'dsh-plugin-switch',
    factory: (require) => {
      const React = require('react')
      const { useCallback, useEffect, useMemo, useState } = React

      const API = '/api/plugin-switch'

      const styles = {
        root: {
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: '10px 10px 14px',
          boxSizing: 'border-box',
          fontSize: 12,
          color: 'inherit',
        },
        bar: { display: 'flex', alignItems: 'center', gap: 6 },
        input: {
          flex: 1,
          minWidth: 0,
          padding: '4px 8px',
          fontSize: 12,
          color: 'inherit',
          background: 'transparent',
          border: '1px solid rgba(127,127,127,.35)',
          borderRadius: 6,
          outline: 'none',
        },
        ghost: {
          padding: '4px 8px',
          fontSize: 12,
          color: 'inherit',
          background: 'transparent',
          border: '1px solid rgba(127,127,127,.35)',
          borderRadius: 6,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        },
        meta: { opacity: 0.6, fontSize: 11, padding: '0 2px' },
        list: { flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 4 },
        row: {
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 8px',
          border: '1px solid rgba(127,127,127,.18)',
          borderRadius: 8,
        },
        dot: (entry) => ({
          width: 7,
          height: 7,
          borderRadius: '50%',
          flex: '0 0 auto',
          background: entry.disabled ? 'rgba(127,127,127,.45)' : entry.running ? '#2fbf71' : 'rgba(127,127,127,.45)',
          boxShadow: entry.disabled ? 'none' : entry.running ? '0 0 0 3px rgba(47,191,113,.15)' : 'none',
        }),
        text: { flex: 1, minWidth: 0 },
        name: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        id: { opacity: 0.55, fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        toggle: (on, busy) => ({
          padding: '3px 10px',
          fontSize: 11,
          lineHeight: '16px',
          color: on ? '#c0392b' : 'inherit',
          background: 'transparent',
          border: '1px solid rgba(127,127,127,.35)',
          borderRadius: 999,
          cursor: busy ? 'progress' : 'pointer',
          opacity: busy ? 0.5 : 1,
          flex: '0 0 auto',
        }),
        error: { color: '#c0392b', fontSize: 11, padding: '2px 4px' },
        empty: { opacity: 0.5, fontSize: 11, padding: 8 },
      }

      function Row({ entry, busy, onToggle }) {
        const active = !entry.disabled && entry.running
        return React.createElement('div', { style: styles.row },
          React.createElement('span', { style: styles.dot(entry) }),
          React.createElement('div', { style: styles.text },
            React.createElement('div', { style: styles.name, title: entry.name }, entry.name),
            React.createElement('div', { style: styles.id, title: entry.id },
              entry.pinned ? `${entry.id} · 已记住` : entry.id),
          ),
          React.createElement('button', {
            style: styles.toggle(active, busy),
            disabled: busy,
            title: active ? '停用这个条目' : '启用这个条目',
            onClick: () => onToggle(entry),
          }, busy ? '…' : active ? '停用' : '启用'),
        )
      }

      function Panel() {
        const [entries, setEntries] = useState([])
        const [query, setQuery] = useState('')
        const [error, setError] = useState(null)
        const [busy, setBusy] = useState('')
        const [loaded, setLoaded] = useState(false)

        const load = useCallback(async () => {
          try {
            const res = await fetch(`${API}/list`, { cache: 'no-store' })
            const data = await res.json()
            if (!data.ok) throw new Error(data.error || '读取失败')
            setEntries(data.entries)
            setError(null)
          } catch (cause) {
            setError(String(cause && cause.message ? cause.message : cause))
          } finally {
            setLoaded(true)
          }
        }, [])

        useEffect(() => { load() }, [load])

        const toggle = useCallback(async (entry) => {
          const active = !entry.disabled && entry.running
          setBusy(entry.id)
          try {
            const res = await fetch(`${API}/toggle`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: entry.id, disable: active }),
            })
            const data = await res.json()
            if (!data.ok) throw new Error(data.error || '操作失败')
            setError(null)
          } catch (cause) {
            setError(String(cause && cause.message ? cause.message : cause))
          } finally {
            setBusy('')
            await load()
          }
        }, [load])

        const shown = useMemo(() => {
          const q = query.trim().toLowerCase()
          const rows = q
            ? entries.filter((e) => e.id.toLowerCase().includes(q) || e.name.toLowerCase().includes(q))
            : entries
          return rows.slice().sort((a, b) => {
            const rank = (e) => (!e.disabled && e.running ? 0 : e.disabled ? 1 : 2)
            return rank(a) - rank(b) || a.name.localeCompare(b.name)
          })
        }, [entries, query])

        const running = entries.filter((e) => !e.disabled && e.running).length

        return React.createElement('div', { style: styles.root },
          React.createElement('div', { style: styles.bar },
            React.createElement('input', {
              style: styles.input,
              placeholder: '搜索插件或 id',
              value: query,
              onChange: (event) => setQuery(event.target.value),
            }),
            React.createElement('button', { style: styles.ghost, onClick: load, title: '刷新' }, '刷新'),
          ),
          React.createElement('div', { style: styles.meta },
            `${running} 个运行中 / 共 ${entries.length} 个条目${loaded ? '' : ' · 读取中…'}`),
          error ? React.createElement('div', { style: styles.error }, error) : null,
          React.createElement('div', { style: styles.list },
            shown.length === 0
              ? React.createElement('div', { style: styles.empty }, loaded ? '没有匹配的条目' : '')
              : shown.map((entry) => React.createElement(Row, {
                key: entry.id,
                entry,
                busy: busy === entry.id,
                onToggle: toggle,
              })),
          ),
        )
      }

      const inject = ['betterSidebar']

      function apply(ctx) {
        ctx.effect(() => ctx.betterSidebar.registerTab({
          id: 'dsh-plugin-switch:panel',
          title: () => '插件开关',
          description: () => '列出所有 Loader 条目，随时停用或启用插件与 MCP 服务器',
          order: 60,
          component: () => React.createElement(Panel),
        }))
      }

      return { inject, apply }
    },
  })
})()
