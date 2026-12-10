// DSH MCP Manager — client entry.
// 侧栏底部入口 + 覆盖层面板：列出已接入的 MCP 服务、连接状态与真实注册的工具清单。
window.__ModuleLoader__.load({
  id: 'dsh-mcp-manager-ui',
  factory(require) {
    const React = require('react')
    const { useState, useEffect } = React
    const h = React.createElement

    // ---------------- 模块级 store ----------------
    // 入口按钮与面板分处两个槽位，靠一个极小的 store 共享「有没有服务、连没连上」。
    const state = {
      open: false,
      servers: [],
      loading: false,
      error: null,
      loaded: false,
      busyName: null,
      expanded: {},
    }
    const listeners = new Set()
    const emit = () => listeners.forEach((fn) => fn({ ...state }))
    const set = (patch) => { Object.assign(state, patch); emit() }
    function useStore() {
      const [snap, setSnap] = useState({ ...state })
      useEffect(() => {
        const fn = (s) => setSnap(s)
        listeners.add(fn)
        return () => listeners.delete(fn)
      }, [])
      return snap
    }

    // ---------------- 与宿主通信 ----------------
    // 走 dsh 的传输层（带登录态）；没有传输层时退回同源 fetch。
    function carrier() {
      const t = globalThis.__DSH_TRANSPORT__
      if (t && typeof t.fetch === 'function') return t.fetch.bind(t)
      return globalThis.fetch.bind(globalThis)
    }
    function endpoint(action) {
      return new URL(`plugin/mcp-manager/${action}`, document.baseURI).toString()
    }
    function parseMaybe(s) {
      try { return JSON.parse(s) } catch { return s }
    }
    async function callApi(action, body) {
      const res = await carrier()(endpoint(action), {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const data = parseMaybe(await res.text())
      if (!res.ok) {
        throw new Error(`请求失败（HTTP ${res.status}）${typeof data === 'string' ? `：${data}` : ''}`)
      }
      if (data && typeof data === 'object' && data.ok === false) {
        throw new Error(String(data.error || '操作失败'))
      }
      return data
    }

    async function refresh() {
      set({ loading: true })
      try {
        const data = await callApi('list')
        set({
          loading: false,
          loaded: true,
          error: null,
          servers: Array.isArray(data && data.servers) ? data.servers : [],
        })
      } catch (e) {
        set({ loading: false, loaded: true, error: String((e && e.message) || e) })
      }
    }

    // ---------------- 样式 ----------------
    // 颜色全部走 dsh 的主题变量，浅色/深色主题下都成立。
    const styles = {
      subtleButton: {
        display: 'inline-flex', alignItems: 'center', gap: 6, height: 28, padding: '0 8px',
        border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer',
        fontSize: 12, borderRadius: 'var(--dsw-radius-sm, 6px)', opacity: 0.78,
        fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
      },
      overlay: {
        position: 'fixed', inset: 0, zIndex: 4000, display: 'flex', alignItems: 'center',
        justifyContent: 'center', background: 'var(--dsw-alias-bg-mask-1, rgba(22,24,26,0.46))',
        padding: 24,
      },
      dialog: {
        width: 'min(720px, 94vw)', maxHeight: '84vh', display: 'flex', flexDirection: 'column',
        background: 'var(--dsw-alias-bg-layer-1, #17191c)',
        border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.12))',
        borderRadius: 'var(--dsw-radius-panel, 16px)',
        boxShadow: 'var(--dsw-shadow-lv3, 0 16px 48px rgba(0,0,0,0.45))', overflow: 'hidden',
      },
      header: {
        display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px',
        borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.1))',
      },
      title: { fontSize: 15, fontWeight: 600, color: 'inherit', margin: 0, flex: 1 },
      iconButton: {
        border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer',
        fontSize: 18, lineHeight: 1, opacity: 0.7, padding: 4, borderRadius: 6, fontFamily: 'inherit',
      },
      body: { padding: '16px 18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 },
      hint: { margin: 0, fontSize: 12, lineHeight: 1.6, opacity: 0.62 },
      list: { display: 'flex', flexDirection: 'column', gap: 8 },
      item: {
        padding: '10px 12px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.1))',
        borderRadius: 'var(--dsw-radius-md, 8px)',
        background: 'var(--dsw-alias-bg-base, #101214)',
      },
      row: { display: 'flex', alignItems: 'center', gap: 10 },
      dot: { width: 8, height: 8, borderRadius: 999, flexShrink: 0 },
      name: { fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      badge: {
        fontSize: 11, opacity: 0.65, border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.14))',
        borderRadius: 999, padding: '0 6px', lineHeight: '16px', flexShrink: 0,
      },
      meta: {
        marginTop: 6, fontSize: 12, opacity: 0.55, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      },
      detail: { marginTop: 4, fontSize: 12, opacity: 0.6, lineHeight: 1.5, wordBreak: 'break-all' },
      toolList: {
        marginTop: 8, paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 6,
        borderTop: '1px dashed var(--dsw-alias-border-l2, rgba(255,255,255,0.12))',
      },
      toolName: { fontSize: 12, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
      toolDesc: { fontSize: 11.5, opacity: 0.5, lineHeight: 1.5, marginTop: 2 },
      ghostButton: {
        height: 26, padding: '0 9px', background: 'transparent',
        border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.14))',
        color: 'inherit', borderRadius: 'var(--dsw-radius-sm, 6px)', cursor: 'pointer',
        fontSize: 12, fontFamily: 'inherit', flexShrink: 0,
      },
      error: { margin: 0, fontSize: 12.5, color: 'var(--dsw-alias-state-error-primary, #f0857f)', lineHeight: 1.5 },
      empty: { margin: 0, fontSize: 12.5, opacity: 0.55, lineHeight: 1.6 },
      footer: {
        padding: '12px 18px', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.1))',
        display: 'flex', alignItems: 'center', gap: 10,
      },
      count: { flex: 1, fontSize: 12, opacity: 0.5 },
    }

    const OK_COLOR = 'var(--dsw-alias-state-success-primary, #4cc38a)'
    const WARN_COLOR = 'var(--dsw-alias-state-warning-primary, #f2b544)'
    const BAD_COLOR = 'var(--dsw-alias-state-error-primary, #f0857f)'

    const PLUG_ICON = h('svg', {
      width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
    },
      h('path', { d: 'M6 3v2M10 3v2' }),
      h('rect', { x: 3.5, y: 5, width: 9, height: 5, rx: 1.5 }),
      h('path', { d: 'M8 10v3' }))

    const CLOSE_ICON = h('svg', {
      width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round',
    },
      h('path', { d: 'M4 4l8 8M12 4l-8 8' }))

    /** 状态 → 圆点颜色。 `connected` 绿，连接中/重连黄，其余红。 */
    function dotColor(status) {
      if (status && status.ok) return OK_COLOR
      const s = status && status.state
      if (s === 'connecting' || s === 'reconnecting') return WARN_COLOR
      return BAD_COLOR
    }

    /** 侧栏底部入口：显示服务数与是否连通，点击开面板。 */
    function SidebarEntry(props) {
      const snap = useStore()
      useEffect(() => { if (!snap.loaded) refresh() }, [snap.loaded])

      const total = snap.servers.length
      const okCount = snap.servers.filter((s) => s.status && s.status.ok).length
      const color = total === 0 ? BAD_COLOR : okCount === total ? OK_COLOR : WARN_COLOR
      const dot = h('span', { style: { ...styles.dot, background: color, width: 7, height: 7 } })
      // 侧栏收起时只留图标，避免挤成两行
      const label = props && props.wide === false ? null : h('span', null, 'MCP')
      const count = props && props.wide === false ? null : h('span', { style: { opacity: 0.5 } }, `${okCount}/${total}`)

      return h('button', {
        type: 'button',
        style: { ...styles.subtleButton, width: '100%', justifyContent: 'flex-start' },
        title: total === 0
          ? '还没有接入任何 MCP 服务'
          : snap.servers.map((s) => `${s.name}：${s.status.label}（${s.toolCount} 个工具）`).join('\n'),
        onClick: () => { set({ open: true }); refresh() },
      }, PLUG_ICON, label, count && h('span', { style: { flex: 1 } }), dot)
    }

    /** 覆盖层面板：逐个服务展示状态、地址、工具清单，并支持探测/重连。 */
    function Panel() {
      const snap = useStore()
      useEffect(() => { if (snap.open) refresh() }, [snap.open])
      if (!snap.open) return null

      async function act(action, name) {
        set({ busyName: name, error: null })
        try {
          await callApi(action, { name })
          // 探测/重连之后状态可能立刻变化，稍等一拍再拉，避免读到旧快照
          await new Promise((r) => setTimeout(r, 600))
          await refresh()
        } catch (e) {
          set({ error: String((e && e.message) || e) })
        } finally {
          set({ busyName: null })
        }
      }

      function toggle(name) {
        const next = { ...snap.expanded }
        next[name] = !next[name]
        set({ expanded: next })
      }

      const rows = snap.servers.map((s) => {
        const busy = snap.busyName === s.name
        const expanded = Boolean(snap.expanded[s.name])
        // managed 由宿主 listServers 给出：false 表示服务可用但不在 mcpManager 监管下
        const managed = s.managed !== false
        const toolRows = (s.tools || []).map((t) => h('div', { key: t.name },
          h('div', { style: styles.toolName }, t.name),
          t.description ? h('div', { style: styles.toolDesc }, t.description) : null))

        return h('div', { key: s.name, style: styles.item },
          h('div', { style: styles.row },
            h('span', { style: { ...styles.dot, background: dotColor(s.status) } }),
            h('span', { style: styles.name }, s.name),
            h('span', { style: styles.badge }, s.status.label),
            h('span', { style: { flex: 1 } }),
            // 不在 mcpManager 监管下的服务（由 dsh-mcp-client 插件实例直供）没有 probe/restart 通道，
            // 按钮置灰而不是隐藏：让用户一眼看出「这个服务在，但只能改配置重启」。
            h('button', {
              type: 'button', style: { ...styles.ghostButton, opacity: managed ? 1 : 0.4 }, disabled: busy || !managed,
              title: managed ? '真实握手一次，确认服务端可达且工具清单一致' : '该服务不在 mcpManager 监管下，无法探测',
              onClick: () => act('probe', s.name),
            }, busy ? '探测中…' : '探测'),
            h('button', {
              type: 'button', style: { ...styles.ghostButton, opacity: managed ? 1 : 0.4 }, disabled: busy || !managed,
              title: managed ? '重建该服务的连接（配置改了之后用）' : '该服务不在 mcpManager 监管下，改配置后需重启服务',
              onClick: () => act('restart', s.name),
            }, '重连')),
          s.url ? h('div', { style: styles.meta, title: s.url }, s.url) : null,
          s.status.detail ? h('div', { style: styles.detail }, s.status.detail) : null,
          h('div', { style: { ...styles.detail, cursor: 'pointer', opacity: 0.7 } , onClick: () => toggle(s.name) },
            `${expanded ? '收起' : '展开'} ${s.toolCount} 个工具`),
          expanded
            ? h('div', { style: styles.toolList },
              toolRows.length ? toolRows : h('p', { style: styles.empty }, '当前没有注册到任何工具：服务可能未连通，或该服务本身不提供工具。'))
            : null)
      })

      return h('div', {
        style: styles.overlay,
        onClick: (e) => { if (e.target === e.currentTarget) set({ open: false }) },
      },
        h('div', { style: styles.dialog },
          h('div', { style: styles.header },
            h('h3', { style: styles.title }, 'MCP 服务'),
            h('button', { type: 'button', style: styles.iconButton, title: '关闭', onClick: () => set({ open: false }) }, CLOSE_ICON)),
          h('div', { style: styles.body },
            h('p', { style: styles.hint },
              '这里列的是运行时真正接管了的 MCP 服务，工具清单来自模型此刻可调用的工具注册表。两种形态：受 mcpManager 监管的服务（可探测 / 重连）与由 dsh-mcp-client 插件实例直接提供的服务（工具照常可用，但只能改配置后重启）。新增服务需要往 profile 的 MCP 配置里加一条，或用带配置补丁的 bundle。'),
            snap.error ? h('p', { style: styles.error }, snap.error) : null,
            h('div', { style: styles.list },
              rows.length ? rows : h('p', { style: styles.empty }, '还没有接入任何 MCP 服务。')),
            h('p', { style: styles.hint },
              '需要排查「模型看不到某个 MCP 工具」时：先看这里的状态是否为「已连接」，再展开确认识工具在清单里；也可以用 Agent 工具 mcp_servers（action=list/probe/restart）从对话侧确认。')),
          h('div', { style: styles.footer },
            h('span', { style: styles.count },
              `${snap.servers.filter((s) => s.status && s.status.ok).length}/${snap.servers.length} 可用`),
            h('button', { type: 'button', style: styles.ghostButton, disabled: snap.loading, onClick: () => refresh() },
              snap.loading ? '刷新中…' : '刷新'))))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.footer.action', () =>
          ctx.slots.register({ name: 'sidebar.footer.action', id: 'mcp-manager', order: 40 }, SidebarEntry))
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: 'mcp-manager-panel', order: 820 }, Panel))
      },
    }
  },
})
