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
function listServers(manager, tools, configTexts, storeServers = new Set()) {
  const views = typeof manager?.list === 'function' ? manager.list() : []

  // 先把真实注册的工具按服务名分组：`mcp__<server>__<tool>` → server → [tool]
  const byServer = new Map()
  let definitions = []
  try {
    // DSH 0.4 起工具注册表把 definitions() 改成了 getAll()；旧版没有 getAll，
    // 保留 definitions() 兜底。两个都不在（headless/未注入）就当没有工具。
    if (typeof tools?.getAll === 'function') definitions = tools.getAll()
    else if (typeof tools?.definitions === 'function') definitions = tools.definitions()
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
    const source = registered.get(serverName)?.source ?? 'config'
    // 面板自己那份原始配置（url/headers/命令）只有自建条目有；config 条目的地址从文本里捞
    const raw = registered.get(serverName)?.raw
    return {
      name: serverName,
      configured: view?.configured !== false,
      status: normalizeStatus(view?.status),
      url: raw !== undefined ? (raw.url ?? (raw.command ? `${raw.command} ${(raw.args ?? []).join(' ')}`.trim() : '')) : findServerUrl(configTexts, serverName),
      // 请求头只回引用模板（`Authorization: Bearer ${credential:XXX}`），不回展开后的明文
      headers: raw?.headers ?? {},
      command: raw?.command ?? '',
      args: raw?.args ?? [],
      transport: raw?.transport === 'stdio' ? 'stdio' : 'streamable-http',
      tools: serverTools,
      toolCount: serverTools.length,
      managed: true,
      // source=store 表示这条是面板里添加的，可以在面板里改/删；config 的要改 cordis.patch.yml
      source,
      editable: source === 'store',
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

  // 插件配置里声明、但登记失败的服务（多半是凭据没配 / URL 写错）：
  // 这些不会出现在 mcpManager.list() 里，必须显式补进面板，否则用户只看到「空」。
  const failed = []
  for (const [serverName, reason] of configFailures) {
    if (known.has(serverName)) continue
    const source = registered.get(serverName)?.source ?? (storeServers.has(serverName) ? 'store' : 'config')
    failed.push({
      name: serverName,
      configured: true,
      status: { state: 'failed', label: '接管失败', ok: false, detail: reason },
      url: findServerUrl(configTexts, serverName),
      tools: [],
      toolCount: 0,
      managed: false,
      source,
      editable: source === 'store',
    })
  }

  return [...managedServers, ...extra, ...failed].sort((a, b) => a.name.localeCompare(b.name))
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

/**
 * 给面板自建的条目补上原始配置（transport / headers / command / args）。
 *
 * 这些字段只在编辑时用得到，放进来是因为 `list()` 的 `McpManagedServerView`
 * 本身不保存原始配置；`config` 来源的条目不需要（配置在 cordis.patch.yml 里）。
 */
function enrichFromStore(servers, store) {
  for (const server of servers) {
    if (server.editable !== true) continue
    const raw = store.servers[server.name]
    if (raw === undefined) continue
    server.transport = raw.transport === 'stdio' ? 'stdio' : 'streamable-http'
    server.headers = raw.headers ?? {}
    server.command = raw.command ?? ''
    server.args = Array.isArray(raw.args) ? raw.args : []
  }
  return servers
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

// ---------------------------------------------------------------------------
// 自建服务接管：把 `${credential:REF}` 模板解析成字面值后再登记进 mcpManager
// ---------------------------------------------------------------------------

/** 模板 token：`${credential:NAME}` —— 与 dsh-mcp-client 认的语法保持一致。 */
const CREDENTIAL_TOKEN = /\$\{credential:([^}]+)\}/g

/**
 * 把一段配置字符串里的所有 `${credential:REF}` 换成 credentials 服务解析出的明文。
 *
 * 为什么不让 dsh-mcp-client 自己去解析：
 *  `dsh-mcp-client` 的 `inject` 里没有 credentials，它只在构造 `McpTemplateBinding` 时
 *  动态 `ctx.get('credentials')` 一次；实测在 profile 里 credentials 提供者明明 active，
 *  它仍然拿到 undefined 并抛 `MCP credential templates require a credentials provider`，
 *  导致整个 MCP 插件激活失败、界面里一个服务都看不到。
 *  本插件 inject 了 credentials，apply 时服务一定已就绪，所以改由这里解析；
 *  解析完交给 mcpManager 的是**字面值**，子实例里 refs 为空，自然绕开那道检查。
 *
 * @param value - 原始配置字符串（url / header 值）
 * @param credentials - `ctx.credentials`，需已就绪
 * @param where - 出错时提示用的配置位置
 * @returns 解析后的字符串；没有模板时原样返回
 * @throws 引用的凭据不存在时抛错，让配置问题在启动阶段就暴露，而不是连上再 401
 */
async function expandCredentialTemplates(value, credentials, where) {
  if (typeof value !== 'string' || !value.includes('${credential:')) return value
  const refs = [...value.matchAll(CREDENTIAL_TOKEN)].map(match => match[1])
  // 一次性并发解析：同一 header 里可能引用多个凭据
  const resolved = await Promise.all(refs.map(ref => credentials.resolve(ref)))
  let index = 0
  for (const ref of refs) {
    const hit = resolved[index]
    index += 1
    if (hit === undefined || typeof hit.value !== 'string' || hit.value === '') {
      throw new Error(`${where}: 凭据 ${ref} 未配置（${credentialFileHint()}）`)
    }
  }
  // 单遍替换：每遇到一个 token 就按序取下一个已解析值，避免解析值里本身含 `${` 被二次展开
  const values = resolved.map(hit => hit.value)
  let index2 = 0
  return value.replace(CREDENTIAL_TOKEN, () => {
    const replacement = values[index2] ?? ''
    index2 += 1
    return replacement
  })
}

/** 缺凭据时给一句可操作提示（不打印真实值，避免把密钥写进日志）。 */
function credentialFileHint() {
  return '在 ~/.dsh/.credentials.yaml 的 refs 下补一行，或交给 credentials-local 的写接口'
}

// ---------------------------------------------------------------------------
// 面板自建服务：持久化到 ~/.dsh/mcp-manager/servers.json
// ---------------------------------------------------------------------------

/**
 * 面板「添加服务」写入的配置文件。
 *
 * 为什么不写 profile 的 cordis.patch.yml：那份文件是 dsh 的配置文件，
 * 里面还有 dsh-mac 自动托管的一段，程序化改写容易和宿主互相覆盖；
 * 本插件自己维护一份 JSON，既不碰宿主文件，也能做到「改完立刻生效不用重启」。
 */
const STORE_FILE = path.join(os.homedir(), '.dsh', 'mcp-manager', 'servers.json')

/** 服务名校验：与 dsh-mcp-client 的 SERVER_NAME_PATTERN 保持一致。 */
const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/** 当前已登记的服务名 → { dispose, source }；source 区分「配置文件声明」与「面板添加」。 */
const registered = new Map()

/**
 * 读面板自建的服务器清单。
 *
 * 文件不存在 / JSON 坏了都返回空清单：面板是管理界面，不能因为一个坏文件
 * 让整个插件激活失败（那样用户连界面都打不开，只能去翻日志）。
 */
function loadStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'))
    if (parsed !== null && typeof parsed === 'object' && parsed.servers !== null && typeof parsed.servers === 'object') {
      return { version: 1, servers: { ...parsed.servers } }
    }
  } catch {
    // 读不到就当没有
  }
  return { version: 1, servers: {} }
}

/**
 * 落盘面板自建的服务器清单。
 *
 * 走「临时文件 + rename」的原子写，并把权限收紧到 600 —— 条目里可能含
 * 用户直接粘贴的明文令牌，不能让同机其他用户读到。
 */
function persistStore(store) {
  fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true, mode: 0o700 })
  const tempFile = `${STORE_FILE}.${process.pid}.tmp`
  fs.writeFileSync(tempFile, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 })
  fs.renameSync(tempFile, STORE_FILE)
  try {
    fs.chmodSync(STORE_FILE, 0o600)
  } catch {
    // 权限收紧失败不影响功能（例如某些挂载点不支持 chmod）
  }
}

/**
 * 把一条「插件配置里声明的 MCP 服务」登记进 mcpManager。
 *
 * 关键点：`mcpManager.register()` 会让服务进入 `mcpManager.list()`，
 * 于是面板能显示状态、能探测、能重连 —— 这正是直接用 dsh-mcp-client 条目做不到的。
 *
 * @param ctx - 插件上下文（必须已注入 mcpManager / credentials）
 * @param name - 服务名，对应工具前缀 `mcp__<name>__`
 * @param raw - 配置里的原始条目（url/headers 里可含凭据模板）
 */
async function registerConfiguredServer(ctx, name, raw) {
  const transport = raw.transport === 'stdio' ? 'stdio' : 'streamable-http'
  const where = `servers.${name}`
  // 只解析会参与连接的字段：manager 的 templatedStrings() 也只认 url 与 headers
  const entry = { transport }
  if (transport === 'stdio') {
    entry.command = await expandCredentialTemplates(raw.command ?? '', ctx.credentials, `${where}.command`)
    entry.args = Array.isArray(raw.args)
      ? await Promise.all(raw.args.map((arg, i) => expandCredentialTemplates(arg, ctx.credentials, `${where}.args[${i}]`)))
      : []
    const env = {}
    for (const [key, value] of Object.entries(raw.env ?? {})) {
      env[key] = await expandCredentialTemplates(String(value), ctx.credentials, `${where}.env.${key}`)
    }
    entry.env = env
    if (typeof raw.cwd === 'string') entry.cwd = raw.cwd
  } else {
    entry.url = await expandCredentialTemplates(raw.url ?? '', ctx.credentials, `${where}.url`)
    const headers = {}
    for (const [key, value] of Object.entries(raw.headers ?? {})) {
      headers[key] = await expandCredentialTemplates(String(value), ctx.credentials, `${where}.headers.${key}`)
    }
    entry.headers = headers
  }
  // 可选调优项原样透传，没配就不传，交给 manager 的默认值
  for (const key of ['toolCallTimeoutMs', 'startupTimeoutMs', 'closeTimeoutMs']) {
    if (typeof raw[key] === 'number') entry[key] = raw[key]
  }
  if (raw.reconnect !== undefined) entry.reconnect = raw.reconnect

  const dispose = ctx.mcpManager.register(name, entry)
  // 登记表里留一份 disposer：面板「移除/修改」时要先撤掉旧登记再登记新的，
  // 否则 mcpManager 会因为「server already configured or registered」直接拒绝。
  const { __source, ...rawConfig } = raw
  registered.set(name, { dispose, source: __source ?? 'config', raw: rawConfig })
  ctx.logger?.info?.(`mcp-manager: 已接管 MCP 服务「${name}」(${transport})`)
}

/**
 * 撤掉一个服务：先注销 mcpManager 登记，再从登记表里删除。
 *
 * `dispose()` 由 mcpManager 自己保证幂等，重复调用不会报错；
 * 同时清掉「接管失败」记录，避免移除后还留着一行红字。
 */
function unregisterServer(ctx, name) {
  const record = registered.get(name)
  registered.delete(name)
  configFailures.delete(name)
  if (record === undefined) return
  try {
    record.dispose()
  } catch (error) {
    ctx.logger?.warn?.(`mcp-manager: 注销服务「${name}」时出错：${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * 依次登记配置里声明的全部服务。
 *
 * 单个服务失败不阻断其它服务，也不阻断面板本身 —— 面板最有价值的时候
 * 恰恰是某个服务连不上的时候。
 */
async function registerConfiguredServers(ctx, config) {
  const servers = config?.servers
  if (servers === undefined || servers === null || typeof servers !== 'object') return
  for (const [name, raw] of Object.entries(servers)) {
    try {
      await registerConfiguredServer(ctx, name, { ...(raw ?? {}), __source: 'config' })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      ctx.logger?.warn?.(`mcp-manager: 接管 MCP 服务「${name}」失败：${message}`)
      // 记在面板里，用户刷新就能看到原因，不用翻日志
      configFailures.set(name, message)
    }
  }
}

/** 凭据引用名的合法字符集：与 dsh-credentials 的 REF_PATTERN 保持一致。 */
const CREDENTIAL_REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * 把令牌写进本机凭据库（`~/.dsh/.credentials.yaml` 的 refs 段）。
 *
 * 走 `ctx.credentials.set()` 而不是自己拼 YAML：凭据文件由 credentials-local
 * 独占管理（它带文件锁、原子写、变更通知），外部改写会和它互相覆盖。
 *
 * @param ctx - 插件上下文
 * @param ref - 引用名，例如 `UNIKNOW_API_TOKEN`
 * @param value - 令牌明文；传空串表示删除该引用
 */
async function writeCredential(ctx, ref, value) {
  if (!CREDENTIAL_REF_PATTERN.test(ref)) {
    throw new Error('凭据名不合法：只能是字母/数字/下划线，且不能以数字开头（例如 UNIKNOW_API_TOKEN）')
  }
  const service = ctx.credentials
  if (service === undefined || typeof service.set !== 'function') {
    throw new Error('当前没有可写的凭据提供者（credentials-local 未启用）')
  }
  if (value === '') {
    if (typeof service.unset === 'function') await service.unset(ref)
    return { ref, cleared: true }
  }
  await service.set(ref, value)
  return { ref, cleared: false }
}

/** 读一个凭据的配置状态（只回 masked 预览，绝不回明文）。 */
async function describeCredential(ctx, ref) {
  const service = ctx.credentials
  if (service === undefined || typeof service.describe !== 'function') return { configured: false }
  if (!CREDENTIAL_REF_PATTERN.test(ref)) return { configured: false, invalid: true }
  return await service.describe(ref)
}

/**
 * 过滤界面提交的键值表：丢掉空 key 和空 value。
 *
 * 空的安全头会让不少 MCP 服务直接 400，所以宁可当作「用户没填」。
 */
function filterObject(source) {
  const out = {}
  if (source === null || typeof source !== 'object') return out
  for (const [key, value] of Object.entries(source)) {
    const k = String(key ?? '').trim()
    const v = String(value ?? '').trim()
    if (k !== '' && v !== '') out[k] = v
  }
  return out
}

/** 登记失败的服务名 → 失败原因；面板会把这些原因一并展示。 */
const configFailures = new Map()

export async function apply(ctx, config) {
  // 先登记配置里的服务：面板一打开就应该能看到真实状态
  await registerConfiguredServers(ctx, config)

  // 再登记面板自建的服务：同名时以配置文件为准（配置是工程化的、可进版本库）
  let store = loadStore()
  for (const [name, raw] of Object.entries(store.servers)) {
    if (registered.has(name)) continue
    try {
      await registerConfiguredServer(ctx, name, { ...raw, __source: 'store' })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      ctx.logger?.warn?.(`mcp-manager: 接管自建服务「${name}」失败：${message}`)
      configFailures.set(name, message)
    }
  }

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
      'action=probe 需给 name，对指定服务做一次真实握手探测；action=restart 需给 name，重建连接；' +
      'action=add 需给 name 与 url（或 command），把新服务登记到位并持久化；action=remove 需给 name，' +
      '移除面板自建的服务；action=set_credential 需给 credentialRef 与 credentialValue，把令牌写进本机凭据库；' +
      'action=credential_status 需给 credentialRef，只回是否已配置与掩码预览。' +
      '当模型怀疑「某个 MCP 工具不可用」时，先用它确认连接状态。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'probe', 'restart', 'add', 'remove', 'set_credential', 'credential_status'], description: '操作类型' },
        name: { type: 'string', description: 'probe/restart/remove 时的服务名；add 时的新服务名（即 mcp__<name>__ 里的 name）' },
        transport: { type: 'string', enum: ['streamable-http', 'stdio'], description: 'add 时使用，默认 streamable-http' },
        url: { type: 'string', description: 'add 且为 streamable-http 时的服务地址' },
        headers: { type: 'object', additionalProperties: { type: 'string' }, description: 'add 时的请求头，值可写 ${credential:REF}' },
        command: { type: 'string', description: 'add 且为 stdio 时的启动命令' },
        args: { type: 'array', items: { type: 'string' }, description: 'add 且为 stdio 时的参数' },
        credentialRef: { type: 'string', description: 'set_credential/credential_status 时的凭据名，如 UNIKNOW_API_TOKEN' },
        credentialValue: { type: 'string', description: 'set_credential 时的令牌明文；空串表示删除该凭据' },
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
        const servers = enrichFromStore(
          listServers(ctx.mcpManager, ctx.tools, configTexts, new Set(Object.keys(store.servers))),
          store,
        )
        return {
          // 工具输出必须是「无损 JSON」：显式带上 null，避免 undefined 字段被校验器拒绝
          servers: servers.map(s => ({
            name: s.name,
            configured: s.configured === true,
            state: s.status.state,
            label: s.status.label,
            detail: s.status.detail ?? '',
            managed: s.managed === true,
            source: s.source ?? 'config',
            transport: s.transport ?? 'streamable-http',
            url: s.url ?? '',
            headers: s.headers ?? {},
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
      if (args.action === 'add') {
        const serverName = String(args.name ?? '').trim()
        if (!SERVER_NAME_PATTERN.test(serverName)) {
          throw new Error('服务名不合法：只能是 1–32 位字母、数字、下划线或短横线')
        }
        const transport = args.transport === 'stdio' ? 'stdio' : 'streamable-http'
        const raw = { transport, __source: 'store' }
        if (transport === 'stdio') {
          raw.command = String(args.command ?? '').trim()
          if (raw.command === '') throw new Error('stdio 传输必须给 command')
          raw.args = Array.isArray(args.args) ? args.args.map(String) : []
        } else {
          raw.url = String(args.url ?? '').trim()
          if (!/^https?:\/\//i.test(raw.url)) throw new Error('url 必须以 http:// 或 https:// 开头')
          raw.headers = filterObject(args.headers)
        }
        // 同名先注销：mcpManager 不接受重复登记
        unregisterServer(ctx, serverName)
        try {
          await registerConfiguredServer(ctx, serverName, raw)
        } catch (error) {
          configFailures.set(serverName, error instanceof Error ? error.message : String(error))
          throw error
        }
        const { __source: _drop, ...persisted } = raw
        store.servers[serverName] = persisted
        persistStore(store)
        return { ok: true, name: serverName }
      }
      if (args.action === 'set_credential') {
        const ref = String(args.credentialRef ?? '').trim()
        if (ref === '') throw new Error('set_credential 需要 credentialRef')
        return { ok: true, ...(await writeCredential(ctx, ref, String(args.credentialValue ?? ''))) }
      }
      if (args.action === 'credential_status') {
        const ref = String(args.credentialRef ?? '').trim()
        if (ref === '') throw new Error('credential_status 需要 credentialRef')
        const info = await describeCredential(ctx, ref)
        return {
          ref,
          configured: info?.configured === true,
          source: info?.source ?? '',
          masked: info?.masked ?? '',
        }
      }
      if (args.action === 'remove') {
        const serverName = String(args.name ?? '').trim()
        const record = registered.get(serverName)
        if (record === undefined) throw new Error(`没有名为「${serverName}」的服务`)
        if (record.source !== 'store') throw new Error(`「${serverName}」来自 profile 配置，请改配置文件`)
        unregisterServer(ctx, serverName)
        delete store.servers[serverName]
        persistStore(store)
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
        servers: enrichFromStore(
          listServers(ctx.mcpManager, ctx.tools, configTexts, new Set(Object.keys(store.servers))),
          store,
        ),
        profile: profileDir(),
        storeFile: STORE_FILE,
      }
    })],
    // ---- 面板「添加 / 修改」：登记 + 落盘 ----
    ['save', jsonHandler(async body => {
      const name = String(body.name ?? '').trim()
      // 「只换令牌」：配置文件里的条目不能在面板里改成自建条目，
      // 那样会让同一服务出现两份配置；只写凭据库再重连即可
      if (body.tokenOnly === true) {
        const ref = String(body.token?.ref ?? '').trim()
        const value = String(body.token?.value ?? '')
        if (ref === '' || value === '') throw new Error('换令牌需要同时给出凭据名与新令牌')
        await writeCredential(ctx, ref, value)
        if (isManaged(ctx.mcpManager, name)) await ctx.mcpManager.restart(name)
        return { ok: true, name, tokenOnly: true }
      }
      if (!SERVER_NAME_PATTERN.test(name)) {
        throw new Error('服务名不合法：只能是 1–32 位字母、数字、下划线或短横线（它会成为工具前缀 mcp__<名字>__）')
      }
      const previousName = String(body.previousName ?? '').trim()
      const transport = body.transport === 'stdio' ? 'stdio' : 'streamable-http'
      // 只留连接真正需要的字段：界面里的空行、空 header 不该进配置
      const raw = { transport, __source: 'store' }
      if (transport === 'stdio') {
        raw.command = String(body.command ?? '').trim()
        if (raw.command === '') throw new Error('stdio 传输必须填启动命令')
        raw.args = Array.isArray(body.args) ? body.args.map((a) => String(a)).filter((a) => a !== '') : []
        raw.env = filterObject(body.env)
        if (typeof body.cwd === 'string' && body.cwd.trim() !== '') raw.cwd = body.cwd.trim()
      } else {
        raw.url = String(body.url ?? '').trim()
        if (!/^https?:\/\//i.test(raw.url)) throw new Error('URL 必须以 http:// 或 https:// 开头')
        raw.headers = filterObject(body.headers)
      }
      // 界面里填了新令牌就先写进凭据库，再登记服务：
      // 这样连接时 resolve 到的就是新值，不用先保存再重连两次
      if (body.token !== undefined && body.token !== null) {
        const ref = String(body.token.ref ?? '').trim()
        const value = String(body.token.value ?? '')
        if (ref !== '' && value !== '') await writeCredential(ctx, ref, value)
      }
      // 改名：先把旧名字撤掉，否则会留下一个没人管的旧服务
      if (previousName !== '' && previousName !== name) {
        const previous = registered.get(previousName)
        if (previous !== undefined && previous.source !== 'store') {
          throw new Error(`「${previousName}」来自 profile 配置，不能在面板里改名；请直接改 cordis.patch.yml`)
        }
        unregisterServer(ctx, previousName)
        delete store.servers[previousName]
      }
      // 同名覆盖：先注销旧登记，否则 mcpManager 会拒绝重复注册
      unregisterServer(ctx, name)
      try {
        await registerConfiguredServer(ctx, name, raw)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        configFailures.set(name, message)
        throw new Error(message)
      }
      // __source 只是内存里的标记，不落盘
      const { __source: _ignored, ...persisted } = raw
      store.servers[name] = persisted
      persistStore(store)
      return { ok: true, name }
    })],
    // ---- 令牌：查询状态 / 单独写入（不依赖服务条目） ----
    ['token-info', jsonHandler(async (_body, req) => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const ref = String(url.searchParams.get('ref') ?? '').trim()
      if (ref === '') throw new Error('缺少 ref 参数')
      const info = await describeCredential(ctx, ref)
      return {
        ok: true,
        ref,
        configured: info?.configured === true,
        source: info?.source ?? '',
        masked: info?.masked ?? '',
        writable: info?.writable !== false,
      }
    })],
    ['token', jsonHandler(async body => {
      const ref = String(body.ref ?? '').trim()
      const value = String(body.value ?? '')
      const result = await writeCredential(ctx, ref, value)
      return { ok: true, ...result }
    })],
    // ---- 面板「移除」：只允许删面板自建的条目 ----
    ['delete', jsonHandler(async body => {
      const name = String(body.name ?? '').trim()
      const record = registered.get(name)
      if (record === undefined) throw new Error(`没有名为「${name}」的服务`)
      if (record.source !== 'store') {
        throw new Error(`「${name}」来自 profile 配置（cordis.patch.yml），请改配置文件而不是在面板里删除`)
      }
      unregisterServer(ctx, name)
      delete store.servers[name]
      persistStore(store)
      return { ok: true, name }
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

// credentials 必须进 inject：cordis 会等它就绪再执行 apply，
// 这样解析 `${credential:REF}` 时服务一定在，不重蹈 dsh-mcp-client 的时序坑。
export const inject = ['tools', 'webServer', 'mcpManager', 'credentials']

export default { name, apply, inject }
