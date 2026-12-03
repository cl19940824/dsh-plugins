/**
 * dsh-workspace-links —— 浏览器半边。
 *
 * 侧栏底部「关联」按钮 → 打开关联工作区面板：登记本地其它目录（代码仓 / 设计稿 /
 * 文档），一键把它们作为真实工作区加入 DSH 侧栏（宿主调 workspaceRegistry.create）。
 * 宿主半边还注册了 linked_workspaces 工具，Agent 可以查看/登记这些目录。
 */
window.__ModuleLoader__.load({
  id: 'dsh-workspace-links',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback } = React

    const KIND_LABEL = { code: '代码', design: '设计稿', docs: '文档', data: '数据', other: '其它' }
    const KIND_ORDER = ['code', 'design', 'docs', 'data', 'other']

    // ---------- 状态（跨 slot 共享） ----------
    let opened = false
    const listeners = new Set()
    function setOpened(next) {
      opened = next
      for (const listener of listeners) listener()
    }
    function useOpened() {
      const [value, setValue] = useState(opened)
      useEffect(() => {
        const update = () => setValue(opened)
        listeners.add(update)
        return () => { listeners.delete(update) }
      }, [])
      return value
    }

    // ---------- 通信 ----------
    function carrier() {
      const transport = globalThis.__DSH_TRANSPORT__
      if (transport !== undefined && typeof transport.fetch === 'function') {
        return (url, init) => transport.fetch(url, init)
      }
      return (url, init) => globalThis.fetch(url, init)
    }

    async function callApi(action, body) {
      const url = new URL(`plugin/workspace-links/${action}`, document.baseURI).href
      const init = body === undefined
        ? { method: 'GET' }
        : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
      const response = await carrier()(url, init)
      let data
      try {
        data = await response.json()
      } catch {
        throw new Error(`请求失败：HTTP ${response.status}`)
      }
      if (data.ok === false) throw new Error(data.error ?? '请求失败')
      if (!response.ok) throw new Error(`请求失败：HTTP ${response.status}`)
      return data
    }

    // ---------- 样式 ----------
    const surface = 'var(--dsw-alias-bg-layer-1, #ffffff)'
    const surface2 = 'var(--dsw-alias-bg-layer-2, #f4f5f7)'
    const text = 'var(--dsw-alias-label-primary, #17181c)'
    const border = 'var(--dsw-alias-border-l2, #e3e4e8)'
    const accent = 'var(--dsw-alias-brand-primary, #2f6fed)'
    const danger = 'var(--dsw-alias-state-error-primary, #d14343)'

    const styles = {
      card: {
        position: 'fixed', inset: 0, zIndex: 2000, display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        background: 'var(--dsw-alias-bg-mask-1, rgba(0,0,0,0.32))',
      },
      panel: {
        width: 'min(620px, calc(100vw - 48px))', maxHeight: 'calc(100vh - 96px)',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
        background: surface, color: text, borderRadius: 'var(--dsw-radius-lg, 12px)',
        border: `1px solid ${border}`, boxShadow: 'var(--dsw-shadow-lv3, 0 18px 48px rgba(0,0,0,0.22))',
      },
      header: { display: 'flex', alignItems: 'center', gap: 8, padding: '14px 16px', borderBottom: `1px solid ${border}` },
      title: { fontSize: 15, fontWeight: 600, flex: 1 },
      close: { border: 'none', background: 'transparent', color: text, opacity: 0.6, cursor: 'pointer', fontSize: 18, lineHeight: 1 },
      body: { padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 },
      hint: { fontSize: 12, color: text, opacity: 0.62, lineHeight: 1.55 },
      form: { display: 'flex', flexDirection: 'column', gap: 8, padding: 12, background: surface2, borderRadius: 'var(--dsw-radius-md, 8px)' },
      row: { display: 'flex', gap: 8 },
      input: {
        flex: 1, minWidth: 0, height: 30, padding: '0 10px', fontSize: 13,
        color: text, background: surface, border: `1px solid ${border}`,
        borderRadius: 'var(--dsw-radius-sm, 6px)', outline: 'none',
      },
      select: {
        height: 30, fontSize: 13, color: text, background: surface,
        border: `1px solid ${border}`, borderRadius: 'var(--dsw-radius-sm, 6px)',
      },
      primary: {
        height: 30, padding: '0 12px', fontSize: 13, cursor: 'pointer',
        color: 'var(--dsw-alias-label-primary-inverted, #ffffff)',
        background: 'var(--dsw-alias-button-primary-fill, #2f6fed)', border: 'none',
        borderRadius: 'var(--dsw-radius-sm, 6px)', whiteSpace: 'nowrap',
      },
      ghost: {
        height: 28, padding: '0 10px', fontSize: 12, cursor: 'pointer', color: text,
        background: 'transparent', border: `1px solid ${border}`,
        borderRadius: 'var(--dsw-radius-sm, 6px)', whiteSpace: 'nowrap',
      },
      ghostDanger: {
        height: 28, padding: '0 10px', fontSize: 12, cursor: 'pointer', color: danger,
        background: 'transparent', border: `1px solid ${border}`,
        borderRadius: 'var(--dsw-radius-sm, 6px)', whiteSpace: 'nowrap',
      },
      item: { display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', border: `1px solid ${border}`, borderRadius: 'var(--dsw-radius-md, 8px)' },
      itemMain: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 },
      itemTitle: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 },
      badge: { fontSize: 11, fontWeight: 500, padding: '1px 6px', borderRadius: 999, background: surface2, border: `1px solid ${border}`, opacity: 0.85 },
      path: { fontSize: 12, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', opacity: 0.68, wordBreak: 'break-all' },
      empty: { padding: '18px 0', textAlign: 'center', fontSize: 13, opacity: 0.55 },
      error: { fontSize: 12, color: danger, whiteSpace: 'pre-wrap' },
      footer: { padding: '10px 16px', borderTop: `1px solid ${border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
      footerButton: {
        display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 10px',
        fontSize: 12, cursor: 'pointer', color: text, background: 'transparent',
        border: `1px solid ${border}`, borderRadius: 'var(--dsw-radius-sm, 6px)',
      },
    }

    const LINK_ICON = h('svg', {
      width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round',
    }, h('path', { d: 'M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L11 4.93' }), h('path', { d: 'M14 11a5 5 0 0 0-7.07 0L4.81 13.12a5 5 0 0 0 7.07 7.07L13 19.07' }))

    // ---------- 输入框工具栏按钮 ----------
    function ComposerLinkButton() {
      const [hover, setHover] = useState(false)
      return h('button', {
        type: 'button',
        style: {
          ...styles.footerButton,
          height: 26,
          padding: '0 8px',
          gap: 5,
          border: 'none',
          background: hover ? 'var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,0.12))' : 'transparent',
          opacity: hover ? 1 : 0.78,
          borderRadius: 'var(--dsw-radius-sm, 6px)',
        },
        title: '关联工作区：把代码仓、设计稿、文档目录加入侧栏',
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        onClick: () => setOpened(!opened),
      }, LINK_ICON, h('span', null, '关联'))
    }

    // ---------- 面板 ----------
    function Panel() {
      const visible = useOpened()
      const [links, setLinks] = useState([])
      const [loading, setLoading] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [form, setForm] = useState({ name: '', path: '', kind: 'code' })
      const [busy, setBusy] = useState(false)

      const refresh = useCallback(async () => {
        setLoading(true)
        setError('')
        try {
          const data = await callApi('list')
          setLinks(data.links ?? [])
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason))
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => {
        if (visible) void refresh()
      }, [visible, refresh])

      if (!visible) return null

      const submit = async () => {
        setBusy(true)
        setError('')
        setNotice('')
        try {
          await callApi('add', form)
          setForm({ name: '', path: '', kind: 'code' })
          await refresh()
          setNotice('已登记')
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason))
        } finally {
          setBusy(false)
        }
      }

      const open = async (link) => {
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const data = await callApi('open', { id: link.id })
          setNotice(`已加入侧栏：${data.title ?? link.name}。在侧栏点它 → 新建会话，即可在该目录里工作。`)
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason))
        } finally {
          setBusy(false)
        }
      }

      const remove = async (link) => {
        if (!globalThis.confirm(`从关联列表移除「${link.name}」？目录本身不会被删除。`)) return
        setBusy(true)
        setError('')
        setNotice('')
        try {
          await callApi('remove', { id: link.id })
          await refresh()
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason))
        } finally {
          setBusy(false)
        }
      }

      const item = (link) => h('div', { key: link.id, style: styles.item },
        h('div', { style: styles.itemMain },
          h('div', { style: styles.itemTitle },
            h('span', null, link.name),
            h('span', { style: styles.badge }, KIND_LABEL[link.kind] ?? '其它')),
          h('div', { style: styles.path, title: link.path }, link.path)),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('button', { type: 'button', style: styles.primary, disabled: busy, onClick: () => void open(link) }, '加入侧栏'),
          h('button', { type: 'button', style: styles.ghostDanger, disabled: busy, onClick: () => void remove(link) }, '移除')))

      return h('div', { style: styles.card, onMouseDown: (event) => { if (event.target === event.currentTarget) setOpened(false) } },
        h('div', { style: styles.panel },
          h('div', { style: styles.header },
            h('div', { style: styles.title }, '关联工作区'),
            h('button', { type: 'button', style: styles.close, onClick: () => setOpened(false) }, '×')),
          h('div', { style: styles.body },
            h('div', { style: styles.hint },
              '把本机其它目录（例如某个版本的代码仓、设计稿目录、文档仓库）登记进来。',
              '「加入侧栏」后它会作为独立工作区出现在左侧；在那边新建会话就能写代码，',
              '而当前工作区里的需求/设计稿决定要做什么 —— 两边用绝对路径互相引用即可。',
              '「关联工作区」工具也已注册，Agent 能自己查这些目录。'),
            h('div', { style: styles.form },
              h('div', { style: styles.row },
                h('input', {
                  style: styles.input, placeholder: '显示名，例如 V12.0.0 代码',
                  value: form.name, onChange: (event) => setForm({ ...form, name: event.target.value }),
                }),
                h('select', {
                  style: styles.select, value: form.kind,
                  onChange: (event) => setForm({ ...form, kind: event.target.value }),
                }, KIND_ORDER.map((kind) => h('option', { key: kind, value: kind }, KIND_LABEL[kind])))),
              h('div', { style: styles.row },
                h('input', {
                  style: styles.input, placeholder: '绝对路径，例如 /Users/you/Code/MyApp',
                  value: form.path, onChange: (event) => setForm({ ...form, path: event.target.value }),
                  onKeyDown: (event) => { if (event.key === 'Enter' && !busy) void submit() },
                }),
                h('button', { type: 'button', style: styles.primary, disabled: busy || form.path.trim() === '', onClick: () => void submit() }, '添加'))),
            error !== '' ? h('div', { style: styles.error }, error) : null,
            notice !== '' ? h('div', { style: { ...styles.hint, color: accent } }, notice) : null,
            loading ? h('div', { style: styles.empty }, '加载中…') : null,
            !loading && links.length === 0 ? h('div', { style: styles.empty }, '还没有关联目录。') : null,
            links.map(item)),
          h('div', { style: styles.footer },
            h('span', { style: { fontSize: 12, opacity: 0.6 } },
              links.length === 0 ? '' : `共 ${links.length} 个关联`),
            h('button', { type: 'button', style: styles.ghost, disabled: loading, onClick: () => void refresh() }, '刷新'))))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.input.right', () =>
          ctx.slots.register({ name: 'conversation.input.right', id: 'workspace-links', order: 30 }, ComposerLinkButton))
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: 'workspace-links-panel', order: 800 }, Panel))
      },
    }
  },
})
