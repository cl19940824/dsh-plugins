// DSH Workspace Links — client entry.
// Registers the 关联 entry in the composer toolbar and the panel in shell.overlay.
window.__ModuleLoader__.load({
  id: 'dsh-workspace-links',
  factory(require) {
    const React = require('react')
    const { useState, useEffect } = React
    const h = React.createElement

    // ---------------- module store ----------------
    const state = {
      open: false,
      links: [],
      loading: false,
      error: null,
      notice: null,
      loaded: false,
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

    // ---------------- transport ----------------
    function carrier() {
      const t = globalThis.__DSH_TRANSPORT__
      if (t && typeof t.fetch === 'function') return t.fetch.bind(t)
      return globalThis.fetch.bind(globalThis)
    }
    function endpoint(action) {
      return new URL(`plugin/workspace-links/${action}`, document.baseURI).toString()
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
      const text = await res.text()
      const data = parseMaybe(text)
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
        set({ loading: false, loaded: true, links: Array.isArray(data && data.links) ? data.links : [], error: null })
      } catch (e) {
        set({ loading: false, loaded: true, error: String((e && e.message) || e) })
      }
    }

    // ---------------- styles ----------------
    const styles = {
      subtleButton: {
        display: 'inline-flex', alignItems: 'center', gap: 4, height: 26, padding: '0 8px',
        border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer',
        fontSize: 12, borderRadius: 'var(--dsw-radius-sm, 6px)', opacity: 0.78,
        fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
      },
      chip: {
        display: 'inline-flex', alignItems: 'center', gap: 4, height: 24, maxWidth: 170,
        padding: '0 7px', border: 'none', cursor: 'pointer', fontFamily: 'inherit',
        background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.12))',
        color: 'inherit', borderRadius: 'var(--dsw-radius-sm, 6px)', fontSize: 12, opacity: 0.9,
      },
      chipText: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      overlay: {
        position: 'fixed', inset: 0, zIndex: 4000, display: 'flex', alignItems: 'center',
        justifyContent: 'center', background: 'var(--dsw-alias-bg-mask-1, rgba(22,24,26,0.46))',
        padding: 24,
      },
      dialog: {
        width: 'min(660px, 94vw)', maxHeight: '84vh', display: 'flex', flexDirection: 'column',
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
      body: { padding: '16px 18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 },
      hint: { margin: 0, fontSize: 12, lineHeight: 1.6, opacity: 0.62 },
      form: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignItems: 'center' },
      input: {
        boxSizing: 'border-box', width: '100%', height: 36, padding: '0 10px',
        background: 'var(--dsw-alias-bg-base, #101214)',
        border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.14))',
        borderRadius: 'var(--dsw-radius-md, 8px)', color: 'inherit', fontSize: 13, fontFamily: 'inherit',
      },
      select: {
        boxSizing: 'border-box', width: '100%', height: 36, padding: '0 8px',
        background: 'var(--dsw-alias-bg-base, #101214)',
        border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.14))',
        borderRadius: 'var(--dsw-radius-md, 8px)', color: 'inherit', fontSize: 13, fontFamily: 'inherit',
      },
      primaryButton: {
        height: 34, padding: '0 14px', border: 'none',
        background: 'var(--dsw-alias-button-primary-fill, #4d6bfe)',
        color: 'var(--dsw-alias-label-primary-inverted, #fff)',
        borderRadius: 'var(--dsw-radius-md, 8px)', cursor: 'pointer', fontSize: 13, fontWeight: 500, fontFamily: 'inherit',
      },
      ghostButton: {
        height: 30, padding: '0 10px', background: 'transparent',
        border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.14))',
        color: 'inherit', borderRadius: 'var(--dsw-radius-sm, 6px)', cursor: 'pointer',
        fontSize: 12, fontFamily: 'inherit',
      },
      list: { display: 'flex', flexDirection: 'column', gap: 8 },
      item: {
        display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.1))',
        borderRadius: 'var(--dsw-radius-md, 8px)',
        background: 'var(--dsw-alias-bg-base, #101214)',
      },
      itemMain: { flex: 1, minWidth: 0 },
      itemName: { fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 },
      badge: {
        fontSize: 11, opacity: 0.6, border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.14))',
        borderRadius: 999, padding: '0 6px', lineHeight: '16px', flexShrink: 0,
      },
      itemPath: {
        marginTop: 4, fontSize: 12, opacity: 0.55, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      },
      error: { margin: 0, fontSize: 12.5, color: 'var(--dsw-alias-state-error-primary, #f0857f)', lineHeight: 1.5 },
      notice: { margin: 0, fontSize: 12.5, color: 'var(--dsw-alias-brand-primary, #7aa2ff)', lineHeight: 1.5 },
      empty: { margin: 0, fontSize: 12.5, opacity: 0.55, lineHeight: 1.6 },
      footer: {
        padding: '12px 18px', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.1))',
        display: 'flex', alignItems: 'center', gap: 10,
      },
      count: { flex: 1, fontSize: 12, opacity: 0.5 },
    }

    const LINK_ICON = h('svg', {
      width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
    },
      h('path', { d: 'M6.5 9.5l3-3' }),
      h('path', { d: 'M7 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1' }),
      h('path', { d: 'M9 11.5l-1 1A2.5 2.5 0 014.5 9l1-1' }))

    const FOLDER_ICON = h('svg', {
      width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
    },
      h('path', { d: 'M2 4.5A1.5 1.5 0 013.5 3h3l1.5 2H13a1 1 0 011 1v5.5a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 012 11.5z' }))

    const CLOSE_ICON = h('svg', {
      width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round',
    },
      h('path', { d: 'M4 4l8 8M12 4l-8 8' }))

    const KINDS = [
      { value: 'code', label: '代码' },
      { value: 'design', label: '设计稿' },
      { value: 'docs', label: '文档' },
      { value: 'data', label: '数据' },
      { value: 'other', label: '其他' },
    ]
    function kindLabel(k) {
      const hit = KINDS.find((x) => x.value === k)
      return hit ? hit.label : '其他'
    }

    // ---------------- composer entry ----------------
    // Shows the linked folders right above the composer, plus the 关联 button.
    function ComposerEntry() {
      const snap = useStore()
      useEffect(() => { if (!snap.loaded) refresh() }, [snap.loaded])

      const open = () => set({ open: true })

      if (!snap.loaded || snap.links.length === 0) {
        return h('button', {
          type: 'button',
          style: { ...styles.subtleButton, gap: 5, padding: '0 9px' },
          title: '把代码仓、设计稿、文档目录登记为联动文件夹',
          onClick: open,
        }, LINK_ICON, h('span', null, '关联'))
      }

      const shown = snap.links.slice(0, 2)
      const extra = snap.links.length - shown.length
      const chips = shown.map((l) => h('button', {
        key: l.id,
        type: 'button',
        style: { ...styles.chip, marginRight: 4 },
        title: `${l.path}\n点击管理联动文件夹`,
        onClick: open,
      }, FOLDER_ICON, h('span', { style: styles.chipText }, l.name)))
      if (extra > 0) {
        chips.push(h('button', {
          key: 'more', type: 'button', style: { ...styles.chip, marginRight: 4 }, title: '查看全部联动文件夹', onClick: open,
        }, `+${extra}`))
      }
      chips.push(h('button', {
        key: 'add', type: 'button',
        style: { ...styles.chip, width: 24, justifyContent: 'center', padding: 0, opacity: 0.6 },
        title: '管理联动文件夹', onClick: open,
      }, '+'))
      return h('span', { style: { display: 'inline-flex', alignItems: 'center' } }, ...chips)
    }

    // ---------------- panel ----------------
    function Panel() {
      const snap = useStore()
      const [name, setName] = useState('')
      const [path, setPath] = useState('')
      const [kind, setKind] = useState('code')
      const [busy, setBusy] = useState(false)
      useEffect(() => { if (snap.open) refresh() }, [snap.open])

      if (!snap.open) return null

      async function guard(fn) {
        setBusy(true); set({ error: null, notice: null })
        try { await fn() } catch (e) { set({ error: String((e && e.message) || e) }) }
        finally { setBusy(false) }
      }
      async function add() {
        await guard(async () => {
          const d = await callApi('add', { name, path, kind })
          if (d && d.existing) set({ notice: '这个目录已经在列表里了。' })
          else set({ notice: `已加入：${d.link.name}` })
          setName(''); setPath('')
          await refresh()
        })
      }
      async function remove(link) {
        await guard(async () => {
          await callApi('remove', { id: link.id })
          set({ notice: `已移除：${link.name}` })
          await refresh()
        })
      }

      const rows = snap.links.map((l) => h('div', { key: l.id, style: styles.item },
        h('div', { style: styles.itemMain },
          h('div', { style: styles.itemName },
            h('span', null, l.name),
            h('span', { style: styles.badge }, kindLabel(l.kind))),
          h('div', { style: styles.itemPath, title: l.path }, l.path)),
        h('button', {
          type: 'button', style: styles.ghostButton, disabled: busy,
          onClick: () => remove(l),
        }, '移除')))

      return h('div', { style: styles.overlay, onClick: (e) => { if (e.target === e.currentTarget) set({ open: false }) } },
        h('div', { style: styles.dialog },
          h('div', { style: styles.header },
            h('h3', { style: styles.title }, '联动文件夹'),
            h('button', { type: 'button', style: styles.iconButton, title: '关闭', onClick: () => set({ open: false }) }, CLOSE_ICON)),
          h('div', { style: styles.body },
            h('p', { style: styles.hint },
              '把本机其它目录（代码仓、设计稿、文档）登记为「联动文件夹」：它们会出现在输入框上方的联动标签里，Agent 也能从系统提示词里看到这些绝对路径。不会往左侧工作区列表里加任何东西。'),
            snap.error ? h('p', { style: styles.error }, snap.error) : null,
            snap.notice ? h('p', { style: styles.notice }, snap.notice) : null,
            h('div', { style: styles.form },
              h('input', { style: styles.input, placeholder: '显示名（可留空，取目录名）', value: name, onChange: (e) => setName(e.target.value) }),
              h('input', { style: styles.input, placeholder: '绝对路径，如 /Users/you/Code/MyApp', value: path, onChange: (e) => setPath(e.target.value) })),
            h('div', { style: styles.form },
              h('select', { style: styles.select, value: kind, onChange: (e) => setKind(e.target.value) },
                KINDS.map((k) => h('option', { key: k.value, value: k.value }, k.label))),
              h('button', {
                type: 'button', style: styles.primaryButton, disabled: busy || path.trim() === '',
                onClick: add,
              }, busy ? '处理中…' : '添加联动')),
            h('div', { style: styles.list }, rows.length ? rows : h('p', { style: styles.empty }, '还没有联动文件夹。添加一个后，它会显示在输入框上方，点标签即可管理。'))),
          h('div', { style: styles.footer },
            h('span', { style: styles.count }, `共 ${snap.links.length} 个联动文件夹`),
            h('button', { type: 'button', style: styles.ghostButton, onClick: () => refresh() }, '刷新'))))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.input.right', () =>
          ctx.slots.register({ name: 'conversation.input.right', id: 'workspace-links', order: 30 }, ComposerEntry))
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: 'workspace-links-panel', order: 800 }, Panel))
      },
    }
  },
})