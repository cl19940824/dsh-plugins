/**
 * dsh-mcp-manager-ui —— 宿主半边。
 *
 * 职责：把 dsh 运行时里已经接入的 MCP 服务（`ctx.mcpManager` 管理的实例）暴露成
 * 一组给 Web 客户端用的 HTTP 路由，外加一个给 Agent 用的 `mcp_servers` 工具。
 *
 * 为什么这么做：
 *  - dsh 的 MCP 接入（dsh-mcp-client）本身没有管理界面，用户装了 MCP 之后在界面上
 *    完全看不到「连了哪些服务、通没通、有哪些工具」，只能靠模型调用工具时才知道；
 *  - 本插件不自己实现 MCP 协议，只做「查询 + 触发重连/探测」，真正的连接、工具注册、
 *    重连退避全部复用运行时已有的 `mcpManager` 服务，因此不会与官方实现打架；
 *  - 工具清单从 `ctx.tools` 的真实注册表里按 `mcp__<server>__` 前缀取，看到的就是
 *    模型此刻真正能调用的工具，而不是配置文件的「应该有哪些」。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const name = 'dsh-mcp-manager-ui'

/** 客户端面板与外部脚本共用的路由前缀。 */
const ROUTE_BASE = '/plugin/mcp-manager'

/** MCP 工具在 dsh 里的注册前缀；`mcp__<serverName>__<tool>`。 */
const TOOL_PREFIX = 'mcp__'

// ---------------------------------------------------------------------------
// 配置读取（只读，用于给界面补上 URL / 传输方式等运行时视图里没有的信息）
// ---------------------------------------------------------------------------

/**
 * 定位当前 profile 目录。
 *
 * 与 workspace_links 保持同一套约定：优先 `DSH_PROFILE_DIR`，其次 `~/.dsh/profiles/<profile>`。
 * 之所以不用 `import.meta.url` 反推，是因为插件以 link 方式装进 profile，
 * 真实路径可能指向源码目录，反推不出运行中的 profile。
 */
function profileDir() {
  if (process.env.DSH_PROFILE_DIR !== undefined && process.env.DSH_PROFILE_DIR !== '') {
    return process.env.DSH_PROFILE_DIR
  }
  const profile = process.env.DSH_PROFILE ?? 'desktop'
  return path.join(os.homedir(), '.dsh', 'profiles', profile)
}

/**
 * 扫描 profile 里所有可能声明 MCP 服务的 YAML 配置文本。
 *
 * 只做「文本级」查找：MCP 条目既可能写在 profile 的 `cordis.patch.yml`，
 * 也可能写在某个 bundle 自己的补丁里。这里不解析 YAML（避免引入依赖），
 * 只在文本里定位 `serverName:` / `url:` 这类键值，够界面展示用。
 */
function readConfigTexts() {
  const root = profileDir()
  const texts = []
  // 1) profile 自己的层栈补丁与基础配置
  for (const file of ['cordis.patch.yml', 'cordis.yml']) {
    try {
      const full = path.join(root, file)
      if (fs.existsSync(full)) texts.push({ file: full, text: fs.readFileSync(full, 'utf8') })
    } catch {
      // 读不到就当没有：配置只用于展示，不能影响主流程
    }
  }

  // 2) 用 link: 装进 profile 的 bundle：它们的服务条目通常写在自己包的 cordis.patch.yml 里，
  //    不扫这些文件，界面就查不到 URL（例如 uniknow-mcp 的 serverName/url 只在自己包里）。
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    const deps = { ...(manifest?.dependencies ?? {}), ...(manifest?.devDependencies ?? {}) }
    for (const spec of Object.values(deps)) {
      if (typeof spec !== 'string' || !spec.startsWith('link:')) continue
      const target = spec.slice('link:'.length)
      const patchFile = path.join(target, 'cordis.patch.yml')
      if (fs.existsSync(patchFile)) {
        texts.push({ file: patchFile, text: fs.readFileSync(patchFile, 'utf8') })
      }
    }
  } catch {
    // package.json 读不懂就只保留 profile 自身的配置
  }
  return texts
}

/**
 * 从补丁文本里粗取某个 serverName 的 URL。
 *
 * 局限：同一段 `- id:` 块内才匹配，跨块不会误配；解析失败返回空串，
 * 界面会退化成只显示服务名 —— 宁可少显示，也不显示错的 URL。
 */
function findServerUrl(configTexts, serverName) {
  for (const { text } of configTexts) {
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i += 1) {
      // 同一个服务名可能出现在不同写法里：mcp-client 条目用 `serverName: uniknow`，
      // mcp-manager 条目用 `servers: { uniknow: { ... } }`；两种都要认，否则界面缺 URL。
      const serverNameMatch = lines[i].match(/^\s*serverName:\s*['"]?([^'"#]+?)['"]?\s*(?:#.*)?$/)
      const mapKeyMatch = lines[i].match(/^\s*['"]?([A-Za-z0-9_.-]+)['"]?:\s*\{?\s*(?:#.*)?$/)
      const localName = serverNameMatch !== null ? serverNameMatch[1].trim() : (mapKeyMatch !== null ? mapKeyMatch[1] : null)
      if (localName !== serverName) continue
      // 从本行往下最多找 30 行，遇到下一个同类键就停，避免串到别的服务
      for (let j = i + 1; j < Math.min(lines.length, i + 30); j += 1) {
        if (/^\s*serverName:\s*/.test(lines[j])) break
        const m = lines[j].match(/^\s*url:\s*['"]?([^'"#]+)['"]?\s*(?:#.*)?$/)
        if (m !== null) return m[1].trim()
        // `uniknow: { transport: ... , url: ... }` 这种单行写法：url 可能在同一行
        const inline = lines[i].match(/url:\s*['"]?([^'"#},\s]+)/)
        if (inline !== null) return inline[1].trim()
      }
    }
  }
  return ''
}

// ---------------------------------------------------------------------------
// 运行时视图
// ---------------------------------------------------------------------------

/**
 * 把 `mcpManager.list()` 的原始视图整理成客户端好渲染的形状。
 *
 * @param {object} manager - `ctx.mcpManager`
 * @param {object} tools - `ctx.tools`
 * @param {Array} configTexts - 配置文本（补 URL）
 * @returns {Array} 服务列表
 */
function listServers(manager, tools, configTexts) {
  const views = typeof manager?.list === 'function' ? manager.list() : []

  // 先把真实注册的工具按服务名分组：`mcp__<server>__<tool>` → server → [tool]
  const byServer = new Map()
  let definitions = []
  try {
    definitions = typeof tools?.definitions === 'function' ? tools.definitions() : []
  } catch {
    definitions = []
  }
  for (const definition of definitions) {
    const toolName = String(definition?.name ?? '')
    if (!toolName.startsWith(TOOL_PREFIX)) continue
    const rest = toolName.slice(TOOL_PREFIX.length)
    const split = rest.indexOf('__')
    if (split <= 0) continue
    const server = rest.slice(0, split)
    const tool = rest.slice(split + 2)
    if (!byServer.has(server)) byServer.set(server, [])
    byServer.get(server).push({
      name: tool,
      description: String(definition?.description ?? '').slice(0, 400),
    })
  }

  // mcpManager 监管的服务：状态来自真实连接监管
  const managedServers = views.map(view => {
    const serverName = String(view?.name ?? '')
    const serverTools = (byServer.get(serverName) ?? []).sort((a, b) => a.name.localeCompare(b.name))
    return {
      name: serverName,
      configured: view?.configured !== false,
      status: normalizeStatus(view?.status),
      url: findServerUrl(configTexts, serverName),
      tools: serverTools,
      toolCount: serverTools.length,
      managed: true,
    }
  })

  // 除 mcpManager 监管的服务外，还有一类「直接由 dsh-mcp-client 插件实例提供」的服务
  // （例如自带配置的 bundle）：它们的工具确实注册在 ctx.tools 里、模型也确实能调用，
  // 但不经过 mcpManager.register()，所以 list() 看不到。用工具前缀反推补上，
  // 否则面板会出现「工具明明能用，却说没有服务」的假象。
  const known = new Set(managedServers.map(server => server.name))
  const extra = []
  for (const [serverName, serverTools] of byServer) {
    if (known.has(serverName)) continue
    const sorted = [...serverTools].sort((a, b) => a.name.localeCompare(b.name))
    extra.push({
      name: serverName,
      configured: true,
      status: {
        state: 'registered',
        label: '已接入',
        ok: true,
        detail: '由 dsh-mcp-client 插件实例直接提供，不在 mcpManager 监管下（不可探测/重连）',
      },
      url: findServerUrl(configTexts, serverName),
      tools: sorted,
      toolCount: sorted.length,
      managed: false,
    })
  }

  return [...managedServers, ...extra].sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * 判断某个服务是否真的由 `mcpManager` 监管 —— 决定能不能探测/重连。
 *
 * 直接在 `list()` 里找：不用额外缓存，避免配置刚改完时视图滞后。
 */
function isManaged(manager, serverName) {
  try {
    const views = typeof manager?.list === 'function' ? manager.list() : []
    return views.some(view => String(view?.name ?? '') === serverName)
  } catch {
    return false
  }
}

/**
 * 把运行时的状态对象压成「界面一眼能看懂」的一行摘要。
 *
 * 兼容 mcp-manager 的联合类型：closed / waiting-credentials / connecting /
 * connected / reconnecting / gave-up / reconnect-disabled / unclosed-generation /
 * disabled / failed(load|cleanup)。
 */
function normalizeStatus(status) {
  const state = String(status?.state ?? 'unknown')
  switch (state) {
    case 'connected':
      return { state, label: '已连接', ok: true, toolCount: Number(status?.toolCount ?? 0), detail: '' }
    case 'connecting':
      return { state, label: '连接中', ok: false, detail: `第 ${Number(status?.attempt ?? 0) + 1} 次尝试` }
    case 'reconnecting':
      return {
        state,
        label: '重连中',
        ok: false,
        detail: `已失败 ${Number(status?.attempt ?? 0)}/${Number(status?.maxAttempts ?? 0)} 次：${String(status?.lastError ?? '')}`,
      }
    case 'waiting-credentials':
      return { state, label: '等待凭据', ok: false, detail: String(status?.lastError ?? '') }
    case 'disabled':
      return { state, label: '已停用', ok: false, detail: '配置里 enabled: false' }
    case 'failed':
      return {
        state,
        label: status?.reason === 'cleanup' ? '清理失败' : '加载失败',
        ok: false,
        detail: String(status?.lastError ?? (status?.reason === 'cleanup' ? '未能确认连接已关闭' : '')),
      }
    case 'closed':
      return { state, label: '已断开', ok: false, detail: '' }
    case 'gave-up':
      return { state, label: '已放弃重连', ok: false, detail: String(status?.lastError ?? '') }
    case 'reconnect-disabled':
      return { state, label: '断开（未开重连）', ok: false, detail: String(status?.lastError ?? '') }
    default:
      return { state, label: state, ok: false, detail: '' }
  }
}

// ---------------------------------------------------------------------------
// HTTP 工具
// ---------------------------------------------------------------------------

/**
 * 包一层 JSON 进出的 HTTP 处理器。
 *
 * 与 workspace_links 的写法保持一致的错误约定：异常统一 `{ ok: false, error }` + 400，
 * 让客户端只需判断 `ok` 与 `error`，不必区分状态码语义。
 */
function jsonHandler(fn) {
  return async (req, res) => {
    try {
      let body = {}
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const raw = Buffer.concat(chunks).toString('utf8')
        body = raw === '' ? {} : JSON.parse(raw)
      }
      const result = await fn(body, req)
      res.statusCode = 200
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify(result ?? { ok: true }))
    } catch (error) {
      res.statusCode = 400
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    }
  }
}

/**
 * 带超时的探测：`mcpManager.probe()` 要真的握手一次，服务端不通时可能挂很久。
 *
 * 超时不代表探测失败的原因一定是网络，所以文案写「超时」而不是「连接失败」。
 */
async function probeWithTimeout(manager, serverName, timeoutMs = 20000) {
  const probe = manager.probe(serverName)
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`探测超时（${Math.round(timeoutMs / 1000)}s）`)), timeoutMs)
  })
  try {
    return await Promise.race([probe, timeout])
  } finally {
    clearTimeout(timer)
  }
}

export function apply(ctx) {
  // 配置文本只读一次缓存起来：探测/重连不频繁，没必要每次重读磁盘
  let configTexts = []
  const reloadConfig = () => {
    configTexts = readConfigTexts()
  }
  reloadConfig()

  // ---- 工具：让 Agent 自己也能看/测 MCP 服务 ----
  ctx.tools.register({
    name: 'mcp_servers',
    description:
      '管理当前会话可用的 MCP 服务：action=list 列出已接入的 MCP 服务、连接状态与工具清单；' +
      'action=probe 需给 name，对指定服务做一次真实握手探测；action=restart 需给 name，重建连接。' +
      '当模型怀疑「某个 MCP 工具不可用」时，先用它确认连接状态。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'probe', 'restart'], description: '操作类型' },
        name: { type: 'string', description: 'probe/restart 时的服务名（即 mcp__<name>__ 里的 name）' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [
        { type: 'text', text: `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`` },
      ],
    },
    async execute(args) {
      if (args.action === 'list') {
        reloadConfig()
        const servers = listServers(ctx.mcpManager, ctx.tools, configTexts)
        return {
          servers: servers.map(s => ({
            name: s.name,
            configured: s.configured,
            state: s.status.state,
            label: s.status.label,
            detail: s.status.detail,
            managed: s.managed,
            url: s.url,
            tools: s.tools.map(t => t.name),
          })),
        }
      }
      if (args.action === 'probe') {
        const serverName = String(args.name ?? '').trim()
        if (serverName === '') throw new Error('probe 需要 name（服务名）')
        if (!isManaged(ctx.mcpManager, serverName)) {
          throw new Error(`「${serverName}」由 dsh-mcp-client 插件实例直接提供，不在 mcpManager 监管下，无法从面板探测；它的工具是否可用，请看 action=list 里的工具清单`)
        }
        const result = await probeWithTimeout(ctx.mcpManager, serverName)
        return { ok: true, name: serverName, result }
      }
      if (args.action === 'restart') {
        const serverName = String(args.name ?? '').trim()
        if (serverName === '') throw new Error('restart 需要 name（服务名）')
        if (!isManaged(ctx.mcpManager, serverName)) {
          throw new Error(`「${serverName}」不在 mcpManager 监管下，无法重连；改它的配置后需要重启服务`)
        }
        await ctx.mcpManager.restart(serverName)
        return { ok: true, name: serverName }
      }
      throw new Error(`未知 action：${String(args.action)}`)
    },
  })

  // ---- Web 路由：给 client 面板用 ----
  const routes = [
    ['list', jsonHandler(async () => {
      reloadConfig()
      return {
        ok: true,
        servers: listServers(ctx.mcpManager, ctx.tools, configTexts),
        profile: profileDir(),
      }
    })],
    ['probe', jsonHandler(async body => {
      const serverName = String(body.name ?? '').trim()
      if (serverName === '') throw new Error('缺少 server name')
      if (!isManaged(ctx.mcpManager, serverName)) {
        throw new Error(`「${serverName}」不在 mcpManager 监管下，无法从面板探测`)
      }
      const result = await probeWithTimeout(ctx.mcpManager, serverName)
      return { ok: true, name: serverName, result }
    })],
    ['restart', jsonHandler(async body => {
      const serverName = String(body.name ?? '').trim()
      if (serverName === '') throw new Error('缺少 server name')
      if (!isManaged(ctx.mcpManager, serverName)) {
        throw new Error(`「${serverName}」不在 mcpManager 监管下，无法重连`)
      }
      await ctx.mcpManager.restart(serverName)
      return { ok: true, name: serverName }
    })],
  ]
  for (const [routeName, handler] of routes) {
    ctx.effect(
      () => ctx.webServer.register({ kind: 'exact', path: `${ROUTE_BASE}/${routeName}`, handler }),
      `mcp-manager: route ${routeName}`,
    )
  }

  ctx.logger?.info?.('mcp-manager 已加载：MCP 管理面板就绪')
}

export const inject = ['tools', 'webServer', 'mcpManager']

export default { name, apply, inject }
