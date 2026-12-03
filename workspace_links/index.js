/**
 * dsh-workspace-links —— 宿主半边。
 *
 * 作用：把「本机其它目录」（例如某个版本 V12.0.0 的代码仓、设计稿目录）
 * 登记为当前工作区的关联工作区，并让 DSH 真正把它们作为工作区打开：
 *  - 侧栏底部按钮 → 面板（client 半边）里添加/打开/删除关联；
 *  - 打开 = ctx.workspaceRegistry.create(path)，GUI 通过 workspace/follow 流自动出现；
 *  - Agent 侧注册工具 linked_workspaces（list/add/remove），并在系统提示里列出
 *    已关联目录，使当前会话知道「代码 / 设计稿 / 需求文档」分别在哪。
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

export const name = 'dsh-workspace-links'

const ROUTE_BASE = '/plugin/workspace-links'

/** 关联项的类型标签（只用于展示与提示词描述）。 */
const KINDS = ['code', 'design', 'docs', 'data', 'other']

function profileDir() {
  if (process.env.DSH_PROFILE_DIR !== undefined && process.env.DSH_PROFILE_DIR !== '') {
    return process.env.DSH_PROFILE_DIR
  }
  const profile = process.env.DSH_PROFILE ?? 'desktop'
  return path.join(os.homedir(), '.dsh', 'profiles', profile)
}

function storeFile() {
  return path.join(profileDir(), 'workspace-links.json')
}

/** 同步读取（系统提示词装配阶段用）。 */
function readStoreSync() {
  try {
    const data = JSON.parse(fs.readFileSync(storeFile(), 'utf8'))
    if (Array.isArray(data.links)) return data
  } catch {}
  return { links: [] }
}

async function readStore() {
  try {
    const data = JSON.parse(await fsp.readFile(storeFile(), 'utf8'))
    if (Array.isArray(data.links)) return data
  } catch {}
  return { links: [] }
}

async function writeStore(data) {
  const file = storeFile()
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
  await fsp.rename(tmp, file)
}

/** 校验并规范一个绝对目录路径。 */
async function normalizeDirectory(input) {
  const raw = typeof input === 'string' ? input.trim() : ''
  if (raw === '') throw new Error('目录路径不能为空')
  if (!path.isAbsolute(raw)) throw new Error(`需要绝对路径，收到：${raw}`)
  const resolved = path.resolve(raw)
  let stat
  try {
    stat = await fsp.stat(resolved)
  } catch {
    throw new Error(`目录不存在：${resolved}`)
  }
  if (!stat.isDirectory()) throw new Error(`不是目录：${resolved}`)
  return resolved
}

function normalizeKind(input) {
  const kind = typeof input === 'string' ? input.trim().toLowerCase() : ''
  return KINDS.includes(kind) ? kind : 'other'
}

function linkView(link) {
  return {
    id: link.id,
    name: link.name,
    path: link.path,
    kind: link.kind,
    note: link.note ?? '',
    createdAt: link.createdAt,
  }
}

/** 处理一个 HTTP 路由（JSON in/out）。 */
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
      const payload = JSON.stringify(result ?? { ok: true })
      res.statusCode = 200
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(payload)
    } catch (error) {
      res.statusCode = 400
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    }
  }
}

/** 提示词里列出的「已关联工作区」区块。 */
function promptBlock() {
  const { links } = readStoreSync()
  if (links.length === 0) return ''
  const lines = links.map(link => {
    const kindLabel = { code: '代码', design: '设计稿', docs: '文档', data: '数据', other: '其它' }[link.kind] ?? '其它'
    return `- ${link.name}（${kindLabel}）：${link.path}`
  })
  return [
    '## 已关联工作区（dsh-workspace-links）',
    '下面这些目录由用户登记为本工作区的关联目录。它们是独立的工作区，可用绝对路径直接读取；',
    '涉及代码实现、设计稿比对、需求文档引用时，优先到对应目录里找文件，而不是只看当前工作区。',
    ...lines,
  ].join('\n')
}

export function apply(ctx) {
  // ---- 工具：让 Agent 能列出/登记关联目录 ----
  ctx.tools.register({
    name: 'linked_workspaces',
    description:
      '列出或维护本工作区的关联工作区（用户登记的外部目录，例如 V12.0.0 代码仓、设计稿目录）。' +
      'action=list 列出全部；action=add 需给 name 与绝对路径 path，可选 kind=code|design|docs|data|other；' +
      'action=remove 需给 id。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'remove'], description: '操作类型' },
        id: { type: 'string', description: 'remove 时的关联 id' },
        name: { type: 'string', description: 'add 时的展示名，例如「V12.0.0 代码」' },
        path: { type: 'string', description: 'add 时的绝对目录路径' },
        kind: { type: 'string', enum: KINDS, description: 'add 时的类型' },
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
      const { links } = await readStore()
      if (args.action === 'list') return { links: links.map(linkView) }
      if (args.action === 'add') {
        const resolved = await normalizeDirectory(args.path)
        const name = typeof args.name === 'string' && args.name.trim() !== ''
          ? args.name.trim()
          : path.basename(resolved)
        const existing = links.find(link => link.path === resolved)
        if (existing !== undefined) return { ok: true, existing: linkView(existing) }
        const link = {
          id: crypto.randomUUID(),
          name,
          path: resolved,
          kind: normalizeKind(args.kind),
          note: '',
          createdAt: new Date().toISOString(),
        }
        links.unshift(link)
        await writeStore({ links })
        return { ok: true, link: linkView(link) }
      }
      if (args.action === 'remove') {
        const index = links.findIndex(link => link.id === args.id)
        if (index < 0) throw new Error(`没有 id 为 ${String(args.id)} 的关联`)
        const [removed] = links.splice(index, 1)
        await writeStore({ links })
        return { ok: true, removed: linkView(removed) }
      }
      throw new Error(`未知 action：${String(args.action)}`)
    },
  })

  // ---- 系统提示词：告诉 Agent 有哪些关联目录 ----
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'workspace-links',
    order: 120,
    text: () => promptBlock(),
  }), 'workspace-links: prompt section')

  // ---- Web 路由：给 client 面板与外部脚本用 ----
  const routes = [
    ['list', jsonHandler(async () => {
      const { links } = await readStore()
      return { ok: true, links: links.map(linkView) }
    })],
    ['add', jsonHandler(async body => {
      const resolved = await normalizeDirectory(body.path)
      const { links } = await readStore()
      const existing = links.find(link => link.path === resolved)
      if (existing !== undefined) return { ok: true, existing: linkView(existing) }
      const link = {
        id: crypto.randomUUID(),
        name: typeof body.name === 'string' && body.name.trim() !== '' ? body.name.trim() : path.basename(resolved),
        path: resolved,
        kind: normalizeKind(body.kind),
        note: typeof body.note === 'string' ? body.note : '',
        createdAt: new Date().toISOString(),
      }
      links.unshift(link)
      await writeStore({ links })
      return { ok: true, link: linkView(link) }
    })],
    ['remove', jsonHandler(async body => {
      const { links } = await readStore()
      const index = links.findIndex(link => link.id === body.id)
      if (index < 0) throw new Error(`没有 id 为 ${String(body.id)} 的关联`)
      const [removed] = links.splice(index, 1)
      await writeStore({ links })
      return { ok: true, removed: linkView(removed) }
    })],
    ['open', jsonHandler(async body => {
      const { links } = await readStore()
      const link = links.find(candidate => candidate.id === body.id)
      if (link === undefined) throw new Error(`没有 id 为 ${String(body.id)} 的关联`)
      const registry = ctx.get('workspaceRegistry')
      if (registry === undefined) throw new Error('当前环境没有 workspaceRegistry，无法创建工作区')
      const workspace = await registry.create(link.path)
      return { ok: true, workspaceId: workspace.id, title: workspace.title, path: link.path }
    })],
  ]
  for (const [name, handler] of routes) {
    ctx.effect(
      () => ctx.webServer.register({ kind: 'exact', path: `${ROUTE_BASE}/${name}`, handler }),
      `workspace-links: route ${name}`,
    )
  }

  ctx.logger?.info?.('workspace-links 已加载：%s 个关联目录', readStoreSync().links.length)
}

export const inject = ['tools', 'webServer', 'systemPrompt']

export default { name, apply, inject }
