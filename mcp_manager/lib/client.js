// DSH MCP Manager — client entry.
// 侧栏底部入口 + 覆盖层面板：列出已接入的 MCP 服务、连接状态与真实注册的工具清单，
// 并支持在界面里直接添加 / 修改 / 删除面板自建的 MCP 服务（脚本型 stdio 或 HTTP 皆可）。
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
      // form 为 null 时显示列表；非 null 时显示「添加/修改」表单
      form: null,
      saving: false,
      storeFile: '',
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
        const detail = data && typeof data === 'object' && data.error ? String(data.error) : typeof data === 'string' ? data : ''
        throw new Error(`请求失败（HTTP ${res.status}）${detail ? `：${detail}` : ''}`)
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
          storeFile: typeof data?.storeFile === 'string' ? data.storeFile : '',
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
      primaryButton: {
        height: 28, padding: '0 12px', background: 'var(--dsw-alias-bg-accent, #3b6cf6)',
        border: '1px solid transparent', color: '#fff', borderRadius: 'var(--dsw-radius-sm, 6px)',
        cursor: 'pointer', fontSize: 12, fontFamily: 'inherit', flexShrink: 0,
      },
      error: { margin: 0, fontSize: 12.5, color: 'var(--dsw-alias-state-error-primary, #f0857f)', lineHeight: 1.5 },
      empty: { margin: 0, fontSize: 12.5, opacity: 0.55, lineHeight: 1.6 },
      footer: {
        padding: '12px 18px', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.1))',
        display: 'flex', alignItems: 'center', gap: 10,
      },
      count: { flex: 1, fontSize: 12, opacity: 0.5 },
      // ---- 表单 ----
      field: { display: 'flex', flexDirection: 'column', gap: 4 },
      label: { fontSize: 12, opacity: 0.7 },
      input: {
        height: 30, padding: '0 8px', background: 'var(--dsw-alias-bg-base, #101214)',
        border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.14))',
        borderRadius: 'var(--dsw-radius-sm, 6px)', color: 'inherit', fontSize: 12.5,
        fontFamily: 'inherit', outline: 'none', width: '100%', boxSizing: 'border-box',
      },
      textarea: {
        minHeight: 72, padding: '6px 8px', background: 'var(--dsw-alias-bg-base, #101214)',
        border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.14))',
        borderRadius: 'var(--dsw-radius-sm, 6px)', color: 'inherit', fontSize: 12.5,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', outline: 'none',
        width: '100%', boxSizing: 'border-box', resize: 'vertical', lineHeight: 1.5,
      },
      segment: { display: 'flex', gap: 6 },
      segmentButton: {
        height: 26, padding: '0 10px', background: 'transparent',
        border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.14))',
        color: 'inherit', borderRadius: 'var(--dsw-radius-sm, 6px)', cursor: 'pointer',
        fontSize: 12, fontFamily: 'inherit',
      },
      segmentButtonActive: {
        height: 26, padding: '0 10px', background: 'var(--dsw-alias-bg-accent, #3b6cf6)',
        border: '1px solid transparent', color: '#fff',
        borderRadius: 'var(--dsw-radius-sm, 6px)', cursor: 'pointer', fontSize: 12, fontFamily: 'inherit',
      },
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

    // ---------------- 表单数据 ----------------
    /** 新建表单的初值：默认 HTTP + 留一行 Authorization 示例，减少用户查文档。 */
    function emptyForm() {
      return {
        name: '',
        previousName: '',
        transport: 'streamable-http',
        url: '',
        command: '',
        args: '',
        // 头写成「每行 Key: Value」比表格式键值对更好粘贴；支持 ${credential:REF}
        headers: 'Authorization: Bearer ${credential:MCP_TOKEN}',
        // 令牌直接填在界面里，保存时由宿主写进凭据库，配置里只留引用名
        tokenRef: 'MCP_TOKEN',
        tokenValue: '',
      }
    }

    /** 从请求头文本里找出第一个 `${credential:REF}` 的引用名。 */
    function firstCredentialRef(text) {
      const match = /\$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}/.exec(String(text || ''))
      return match ? match[1] : ''
    }

    /** 把已有服务转成表单初值（编辑场景）。 */
    function formFromServer(server) {
      const headers = server.headers && typeof server.headers === 'object' ? server.headers : {}
      const headerText = Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\n')
      return {
        name: String(server.name || ''),
        previousName: String(server.name || ''),
        transport: server.transport === 'stdio' ? 'stdio' : 'streamable-http',
        url: String(server.url || ''),
        command: String(server.command || ''),
        args: Array.isArray(server.args) ? server.args.join(' ') : '',
        headers: headerText,
        tokenRef: firstCredentialRef(headerText),
        tokenValue: '',
      }
    }

    /**
     * 解析「每行 Key: Value」的请求头文本。
     *
     * 只在第一个冒号处切分：值里常有 `Bearer xxx`、URL 里的 `https://`
     * 甚至 `a:b:c`，按最后一个冒号切会切坏。
     */
    function parseHeaders(text) {
      const out = {}
      for (const line of String(text || '').split('\n')) {
        const trimmed = line.trim()
        if (trimmed === '' || trimmed.startsWith('#')) continue
        const index = trimmed.indexOf(':')
        if (index <= 0) continue
        const key = trimmed.slice(0, index).trim()
        const value = trimmed.slice(index + 1).trim()
        if (key !== '' && value !== '') out[key] = value
      }
      return out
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
        onClick: () => { set({ open: true, form: null }); refresh() },
      }, PLUG_ICON, label, count && h('span', { style: { flex: 1 } }), dot)
    }

    /**
     * 令牌输入块：把令牌写进本机凭据库，而不是写进服务配置。
     *
     * 输入框只负责收集明文，真正的落盘由宿主调 `credentials.set()` 完成；
     * 下面那行「已配置（sk-…abcd）」是查询回来的状态，方便确认令牌已经生效。
     */
    function TokenField({ snap, patch }) {
      const draft = snap.form
      const [info, setInfo] = useState({ loading: false, text: '', ok: false })

      useEffect(() => {
        const ref = draft.tokenRef.trim()
        if (ref === '') { setInfo({ loading: false, text: '', ok: false }); return }
        let alive = true
        setInfo({ loading: true, text: '', ok: false })
        callApi(`token-info?ref=${encodeURIComponent(ref)}`)
          .then((data) => {
            if (!alive) return
            const configured = data && data.configured === true
            const masked = data && typeof data.masked === 'string' ? data.masked : ''
            setInfo({
              loading: false,
              ok: configured,
              text: configured
                ? `已配置${masked ? `（${masked}）` : ''}${data.source === 'env' ? '，来源：环境变量' : ''}`
                : '尚未配置，填入令牌后保存即可',
            })
          })
          .catch(() => { if (alive) setInfo({ loading: false, ok: false, text: '读取凭据状态失败' }) })
        return () => { alive = false }
      }, [draft.tokenRef])

      return h('div', { style: { ...styles.field, gap: 6, marginTop: 2 } },
        h('span', { style: styles.label }, '令牌（可选，保存时写入本机凭据库）'),
        h('div', { style: { display: 'flex', gap: 8 } },
          h('input', {
            style: { ...styles.input, flex: '0 0 44%' },
            value: draft.tokenRef,
            placeholder: '凭据名，如 UNIKNOW_API_TOKEN',
            onChange: (e) => patch({ tokenRef: e.target.value }),
          }),
          h('input', {
            style: styles.input, type: 'password', value: draft.tokenValue,
            placeholder: '令牌值；留空表示不改动',
            autoComplete: 'off', spellCheck: false,
            onChange: (e) => patch({ tokenValue: e.target.value }),
          })),
        h('p', { style: { ...styles.hint, opacity: info.ok ? 0.55 : 0.45 } },
          info.loading ? '读取凭据状态…' : info.text,
          info.ok && draft.tokenValue === ''
            ? `　留空保存则沿用现有令牌；请求头里写 \${credential:${draft.tokenRef.trim()}} 即可。`
            : ''))
    }

    /**
     * 「添加 / 修改服务」表单。
     *
     * 传输方式用两个按钮切换，只显示该传输需要的字段：
     * HTTP 要 URL 与请求头；stdio 要启动命令、参数与（可选的）环境变量。
     */
    function ServerForm({ snap }) {
      const draft = snap.form
      const patch = (next) => set({ form: { ...draft, ...next } })

      function submit(e) {
        if (e) e.preventDefault()
        if (snap.saving) return
        const payload = {
          name: draft.name.trim(),
          previousName: draft.previousName,
          transport: draft.transport,
        }
        if (draft.transport === 'stdio') {
          payload.command = draft.command
          payload.args = draft.args.split(/\s+/).filter((token) => token !== '')
        } else {
          payload.url = draft.url
          payload.headers = parseHeaders(draft.headers)
        }
        // 只有填了值才提交令牌：留空表示「沿用凭据库里已有的值」
        if (draft.tokenRef.trim() !== '' && draft.tokenValue !== '') {
          payload.token = { ref: draft.tokenRef.trim(), value: draft.tokenValue }
        }
        if (tokenOnly) payload.tokenOnly = true
        set({ saving: true, error: null })
        callApi('save', payload)
          .then(() => refresh())
          .then(() => set({ saving: false, form: null }))
          .catch((err) => set({ saving: false, error: String((err && err.message) || err) }))
      }

      const isStdio = draft.transport === 'stdio'
      const editing = draft.previousName !== ''
      // 「只换令牌」模式：端点字段全部只读，只允许改令牌 + 重连
      const tokenOnly = draft.readOnlyEndpoint === true

      return h('form', { style: { display: 'flex', flexDirection: 'column', gap: 10 }, onSubmit: submit },
        h('div', { style: styles.field },
          h('span', { style: styles.label }, '服务名（会成为工具前缀 mcp__<名字>__）'),
          h('input', {
            style: styles.input, value: draft.name, autoFocus: !tokenOnly, disabled: tokenOnly,
            placeholder: 'unicorn、github、notion…（1–32 位字母/数字/_/-）',
            onChange: (e) => patch({ name: e.target.value }),
          })),
        h('div', { style: styles.field },
          h('span', { style: styles.label }, '传输方式'),
          h('div', { style: styles.segment },
            h('button', {
              type: 'button',
              style: isStdio ? styles.segmentButton : styles.segmentButtonActive, disabled: tokenOnly,
              onClick: () => patch({ transport: 'streamable-http' }),
            }, 'HTTP（streamable-http）'),
            h('button', {
              type: 'button',
              style: isStdio ? styles.segmentButtonActive : styles.segmentButton, disabled: tokenOnly,
              onClick: () => patch({ transport: 'stdio' }),
            }, '本地命令（stdio）'))),
        isStdio
          ? h('div', { style: styles.field },
            h('span', { style: styles.label }, '启动命令'),
            h('input', {
              style: styles.input, value: draft.command,
              placeholder: 'npx  /  node  /  uvx',
              onChange: (e) => patch({ command: e.target.value }),
            }),
            h('span', { style: styles.label }, '参数（空格分隔）'),
            h('input', {
              style: styles.input, value: draft.args,
              placeholder: '-y @modelcontextprotocol/server-filesystem /Users/me',
              onChange: (e) => patch({ args: e.target.value }),
            }))
          : h('div', { style: styles.field },
            h('span', { style: styles.label }, '服务地址'),
            h('input', {
              style: styles.input, value: draft.url, disabled: tokenOnly,
              placeholder: 'https://example.com/mcp',
              onChange: (e) => patch({ url: e.target.value }),
            })),
        !isStdio
          ? h('div', { style: styles.field },
            h('span', { style: styles.label }, '请求头（每行一个 Key: Value）'),
            h('textarea', {
              style: { ...styles.textarea, opacity: tokenOnly ? 0.55 : 1 }, value: draft.headers, spellCheck: false, readOnly: tokenOnly,
              onChange: (e) => patch({ headers: e.target.value }),
            }),
            h('p', { style: styles.hint },
              '请求头里写 ${credential:你的凭据名}，真实令牌存在下面的「令牌」里，配置里不留明文。'))
          : h('p', { style: styles.hint }, 'stdio 服务的凭据建议通过环境变量传入；需要的话也可以在参数里写 ${credential:KEY}。'),
        // 令牌块对两种传输都显示：stdio 用它给参数里的 ${credential:...} 提供值
        h(TokenField, { snap, patch }),
        h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 } },
          h('button', {
            type: 'button', style: styles.ghostButton,
            onClick: () => set({ form: null, error: null }),
          }, '取消'),
          h('button', {
            type: 'submit', style: { ...styles.primaryButton, opacity: snap.saving ? 0.6 : 1 },
            disabled: snap.saving,
          }, snap.saving ? '保存中…' : tokenOnly ? '保存令牌并重连' : editing ? '保存修改' : '添加并连接')))
    }

    /** 覆盖层面板：逐个服务展示状态、地址、工具清单，并支持探测/重连/改/删。 */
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

      /** 删除前确认一次：删掉后模型立刻看不到这个服务的工具。 */
      function remove(server) {
        const ok = globalThis.confirm
          ? globalThis.confirm(`删除 MCP 服务「${server.name}」？它的工具会立刻从模型侧消失。`)
          : true
        if (!ok) return
        set({ busyName: server.name, error: null })
        callApi('delete', { name: server.name })
          .then(() => refresh())
          .catch((e) => set({ error: String((e && e.message) || e) }))
          .finally(() => set({ busyName: null }))
      }

      const rows = snap.servers.map((s) => {
        const busy = snap.busyName === s.name
        const expanded = Boolean(snap.expanded[s.name])
        // managed 由宿主 listServers 给出：false 表示服务可用但不在 mcpManager 监管下
        const managed = s.managed !== false
        // editable 只对「面板添加」的条目为真；配置文件里的条目要改 cordis.patch.yml
        const editable = s.editable === true
        const toolRows = (s.tools || []).map((t) => h('div', { key: t.name },
          h('div', { style: styles.toolName }, t.name),
          t.description ? h('div', { style: styles.toolDesc }, t.description) : null))

        return h('div', { key: s.name, style: styles.item },
          h('div', { style: styles.row },
            h('span', { style: { ...styles.dot, background: dotColor(s.status) } }),
            h('span', { style: styles.name }, s.name),
            h('span', { style: styles.badge }, s.status.label),
            // 来源徽标：自建条目能改/删/换令牌，配置文件条目只能改 cordis.patch.yml
            h('span', { style: styles.badge, opacity: 0.45 }, s.editable ? '面板添加' : '配置文件'),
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
            }, '重连'),
            !editable && firstCredentialRef(Object.values(s.headers || {}).join('\n'))
              ? h('button', {
                type: 'button', style: styles.ghostButton, disabled: busy,
                title: '只替换令牌（写入凭据库后重连），不动 cordis.patch.yml',
                onClick: () => set({ form: { ...formFromServer(s), readOnlyEndpoint: true }, error: null }),
              }, '改令牌')
              : null,
            editable
              ? h('button', {
                type: 'button', style: styles.ghostButton, disabled: busy,
                title: '修改地址 / 请求头后立刻重连',
                onClick: () => set({ form: formFromServer(s), error: null }),
              }, '修改')
              : null,
            editable
              ? h('button', {
                type: 'button', style: { ...styles.ghostButton, color: BAD_COLOR }, disabled: busy,
                title: '从面板移除该服务',
                onClick: () => remove(s),
              }, '删除')
              : null),
          s.url ? h('div', { style: styles.meta, title: s.url }, s.url) : null,
          // 把「这个服务用哪个凭据」直接摆在行里，避免用户不知道去哪里换令牌
          firstCredentialRef(Object.values(s.headers || {}).join('\n'))
            ? h('div', { style: { ...styles.detail, opacity: 0.5 } },
              `令牌：\${credential:${firstCredentialRef(Object.values(s.headers || {}).join('\n'))}}，点「修改」可替换`)
            : null,
          s.status.detail ? h('div', { style: styles.detail }, s.status.detail) : null,
          h('div', { style: { ...styles.detail, cursor: 'pointer', opacity: 0.7 }, onClick: () => toggle(s.name) },
            `${expanded ? '收起' : '展开'} ${s.toolCount} 个工具`),
          expanded
            ? h('div', { style: styles.toolList },
              toolRows.length ? toolRows : h('p', { style: styles.empty }, '当前没有注册到任何工具：服务可能未连通，或该服务本身不提供工具。'))
            : null)
      })

      return h('div', {
        style: styles.overlay,
        onClick: (e) => { if (e.target === e.currentTarget) set({ open: false, form: null }) },
      },
        h('div', { style: styles.dialog },
          h('div', { style: styles.header },
            h('h3', { style: styles.title },
              snap.form
                ? (snap.form.readOnlyEndpoint
                  ? `更换令牌：${snap.form.previousName}`
                  : snap.form.previousName ? `修改 MCP 服务：${snap.form.previousName}` : '添加 MCP 服务')
                : 'MCP 服务'),
            h('button', {
              type: 'button', style: styles.iconButton, title: '关闭',
              onClick: () => set({ open: false, form: null }),
            }, CLOSE_ICON)),
          h('div', { style: styles.body },
            snap.error ? h('p', { style: styles.error }, snap.error) : null,
            snap.form
              ? h(ServerForm, { snap })
              : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
                h('p', { style: styles.hint },
                  '这里列的是运行时真正接管了的 MCP 服务，工具清单来自模型此刻可调用的工具注册表。受 mcpManager 监管的服务可以探测 / 重连 / 改配置；点「添加」能直接接入新的 MCP 服务，改完立刻生效，不用重启。'),
                h('div', { style: styles.list },
                  rows.length ? rows : h('p', { style: styles.empty }, '还没有接入任何 MCP 服务，点下面的「添加服务」开始。')),
                h('p', { style: styles.hint },
                  '需要排查「模型看不到某个 MCP 工具」时：先看这里的状态是否为「已连接」，再展开确认工具在清单里；也可以用 Agent 工具 mcp_servers（action=list/probe/restart/add/remove）从对话侧确认。'))),
          h('div', { style: styles.footer },
            h('span', { style: styles.count },
              snap.form
                ? (snap.storeFile ? `配置存档：${snap.storeFile}` : '')
                : `${snap.servers.filter((s) => s.status && s.status.ok).length}/${snap.servers.length} 可用`),
            snap.form
              ? null
              : h('button', {
                type: 'button', style: styles.primaryButton,
                onClick: () => set({ form: emptyForm(), error: null }),
              }, '添加服务'),
            h('button', {
              type: 'button', style: styles.ghostButton, disabled: snap.loading,
              onClick: () => refresh(),
            }, snap.loading ? '刷新中…' : '刷新'))))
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
