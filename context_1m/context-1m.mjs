/**
 * dsh-context-1m —— 为「当前模型」声明 / 改写上下文窗口（host 半边）
 * =====================================================================
 *
 * 浏览器半边是一个勾选框（渲染在 `conversation.input.right`）：
 *
 *   - 勾选状态 = 当前模型在 llm-pi-ai 配置里**是否声明了 onTokens**（默认 1,000,000）；
 *   - 勾上   → 通过 `settings.update()` 更新 llm-pi-ai 的实时配置（该模型的
 *             `providers.<provider>.models[]`），写入 `contextWindow: <onTokens>`；
 *   - 取消   → 写入 `contextWindow: <offTokens>`（逐模型 `models` 表优先，
 *             否则用全局 `offTokens`），**不再删除该字段**。
 *
 * 为什么不删字段：llm-pi-ai 在模型没声明时用 provider 的 `defaultContextWindow`
 * 兜底，而它的默认值是 1e6。所以「取消 = 删字段」会让窗口**仍然是 1M**，
 * 勾选框等于失效；同时把用户手写的诚实值（例如 384000）一起丢掉。
 * 现在取消勾选会显式写回一个安全值，勾选状态也改成「等于 onTokens 才算勾上」，
 * UI 状态与真实语义一致。
 *
 * 为什么这关系到自动压缩：compaction-basic 的触发阈值是
 *   floor(min(W × thresholdRatio, W − O − headroomTokens))
 * 其中 W 就是这个 `contextWindow`。把 W 谎报成 1M 会把阈值顶到 ~800k，
 * 于是压缩永远等不到真实上限。声明值必须诚实（或用 offTokens 写回诚实值）。
 *
 * 生效方式（DSH 0.4+）：配置写入完全交给 `settings` / `configEditor` 服务，
 * 由 config-editor 做补丁合成、加锁、校验与热重载，不再自己定位或改写
 * `cordis.patch.yml`（0.4 起直接改文件不会触发热重载，且可能被配置编辑器覆盖）。
 */

import z from '@deepseek-ai/schemastery'
import { basename, dirname } from 'node:path'

/** 稳定的 cordis 插件名（entry id 可能与安装时选择的 id 不同，这里只用于日志/展示）。 */
export const name = 'dsh-context-1m'

const TAG = '[dsh-context-1m]'
const API_STATE = '/api/dsh-context-1m.state'
const API_SET = '/api/dsh-context-1m.set'

/** 勾上时写入的上下文窗口（token）：1M。 */
const CONTEXT_1M = 1000000
/** 取消勾选且未命中逐模型表时写回的安全值（token）。 */
const CONTEXT_OFF = 128000

/** Loader 需要的 Config：全部可在 profile 的 `cordis.patch.yml` 里覆盖。 */
export const Config = z.object({
  /** 勾选时写入的 contextWindow（token）。 */
  onTokens: z.number().step(1).min(1024).max(10000000).default(CONTEXT_1M),
  /** 取消勾选且未命中 `models` 时写回的 contextWindow（token）。 */
  offTokens: z.number().step(1).min(1024).max(10000000).default(CONTEXT_OFF),
  /** 逐模型的取消勾选写回值（命中时优先于 offTokens）。 */
  models: z
    .array(
      z.object({
        provider: z.string(),
        model: z.string(),
        tokens: z.number().step(1).min(1024).max(10000000)
      })
    )
    .default([])
})

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
}

function reasonOf(error) {
  const message = String(error?.message ?? error)
  const code = typeof error?.code === 'string' ? error.code.trim() : ''
  if (code.length === 0 || message.includes(code)) return message
  return `${code}: ${message}`
}

function normalizePolicy(config) {
  const on = Number.isFinite(config?.onTokens) ? config.onTokens : CONTEXT_1M
  const off = Number.isFinite(config?.offTokens) ? config.offTokens : CONTEXT_OFF
  const models = Array.isArray(config?.models) ? config.models : []
  return { on, off, models }
}

/** 取消勾选时要写回的窗口：先查逐模型表，再退回全局 off。 */
function offTokensFor(policy, provider, model) {
  for (const entry of policy.models) {
    if (entry?.provider === provider && entry?.model === model && Number.isFinite(entry.tokens)) {
      return entry.tokens
    }
  }
  return policy.off
}

/** 当前模型（浏览器半边投影为空时的回退）。 */
function defaultModel(ctx) {
  try {
    const agentDefault = ctx.get('agentDefaultModel')
    const s = agentDefault && typeof agentDefault.currentSelection === 'function' ? agentDefault.currentSelection() : null
    if (s && typeof s.provider === 'string' && typeof s.model === 'string') return { provider: s.provider, model: s.model }
  } catch { /* ignore */ }
  return null
}

/** 找当前 profile 里提供 provider 字典的 llm-pi-ai 条目。 */
function llmTarget(services) {
  const { settings, configEditor } = services
  if (!settings || !configEditor) throw new Error('settings / configEditor 服务不可用（需要 DSH 0.4+）')
  const entries = typeof configEditor.entries === 'function' ? configEditor.entries() : []
  const entry = entries.find((e) => e.options?.name === '@deepseek-ai/dsh-llm-pi-ai') || entries.find((e) => e.options?.id === 'llm-pi-ai')
  if (!entry) throw new Error('llm-pi-ai 未在当前 profile 中配置')
  const ns = entry.options.id
  const desc = settings.describe().find((d) => d.ns === ns)
  if (!desc) throw new Error('llm-pi-ai 未提供可编辑的实时配置')
  return { ns, desc, file: configEditor.documentPath }
}

/** 取某个 section 里 provider 的 models 数组（没有返回 null）。 */
function modelsIn(section, provider) {
  const route = section?.providers?.[provider]
  return route && Array.isArray(route.models) ? route.models : null
}

/** 从 Request 里取查询参数（兼容绝对/相对 URL）。 */
function queryParamsOf(request) {
  const urlText = String(request.url ?? '')
  const qIndex = urlText.indexOf('?')
  return new URLSearchParams(qIndex >= 0 ? urlText.slice(qIndex + 1) : '')
}

export function apply(ctx, config) {
  const policy = normalizePolicy(config)
  ctx.inject(['connection', 'settings', 'configEditor'], (scoped) => {
    const conn = scoped.connection
    const services = { settings: scoped.settings, configEditor: scoped.configEditor }

    /** 读状态：当前模型的 contextWindow 是否等于 onTokens（默认 1M）。 */
    const handleState = async (request) => {
      try {
        const params = queryParamsOf(request)
        let provider = (params.get('provider') ?? '').trim()
        let model = (params.get('model') ?? '').trim()
        if (!provider || !model) {
          const def = defaultModel(ctx)
          provider = def?.provider ?? ''
          model = def?.model ?? ''
        }
        const target = llmTarget(services)
        const modelInfo = provider && model ? modelsIn(target.desc.value, provider)?.find((m) => m?.id === model) : undefined
        const raw = modelInfo?.contextWindow
        const declared = typeof raw === 'number' ? raw : undefined
        // 勾选语义：显式声明了 onTokens 才算「已勾选 1M」。声明了别的值（如 384000）
        // 显示为未勾选，但 declared 会如实带回，避免 UI 骗人。
        const checked = declared === policy.on
        return json({
          ok: true,
          provider,
          model,
          has: checked,
          checked,
          declared: declared ?? null,
          onTokens: policy.on,
          offTokens: offTokensFor(policy, provider, model),
          profile: basename(dirname(target.file)),
          patch: target.file
        })
      } catch (error) {
        return json({ ok: false, error: reasonOf(error) }, 500)
      }
    }

    /** 写状态：勾上写 onTokens，取消写 offTokens（逐模型表优先），都不删字段。 */
    const handleSet = async (request) => {
      try {
        let body
        try {
          body = await request.json()
        } catch {
          return json({ ok: false, error: '请求体不是合法 JSON' }, 400)
        }
        const provider = typeof body?.provider === 'string' ? body.provider.trim() : ''
        const model = typeof body?.model === 'string' ? body.model.trim() : ''
        const enabled = body?.enabled === true
        if (!provider || !model) return json({ ok: false, error: '缺少 provider / model' }, 400)

        const target = llmTarget(services)
        const userModels = modelsIn(target.desc.user, provider)
        const index = userModels ? userModels.findIndex((m) => m?.id === model) : -1
        if (index < 0) {
          return json({ ok: false, error: `模型 "${model}" 未在 llm-pi-ai 的 ${provider}.models 中找到` }, 404)
        }

        const tokens = enabled ? policy.on : offTokensFor(policy, provider, model)
        const nextModels = userModels.map((m, i) => (i === index ? { ...m, contextWindow: tokens } : m))
        await services.settings.update(
          target.ns,
          { providers: { [provider]: { models: nextModels } } },
          target.desc.revision
        )
        console.error(`${TAG} 已写入 contextWindow：${provider} / ${model} -> ${tokens}（${target.file}）`)
        return json({
          ok: true,
          provider,
          model,
          enabled,
          tokens,
          profile: basename(dirname(target.file)),
          patch: target.file
        })
      } catch (error) {
        const message = reasonOf(error)
        const status = /未在 llm-pi-ai|未在当前 profile|没有 models/.test(message) ? 404 : 500
        return json({ ok: false, error: message }, status)
      }
    }

    const routes = [
      { path: API_STATE, methods: ['GET'], fetch: (request) => handleState(request) },
      { path: API_SET, methods: ['POST'], fetch: (request) => handleSet(request) }
    ]
    // 一条一条注册、各自 try：热重载时一条失败不连累另一条
    for (const route of routes) {
      try {
        conn.fetch.register({ ...route, requestBody: 'buffered' })
        console.error(`${TAG} 接口已注册：${route.methods.join('/')} ${route.path}`)
      } catch (error) {
        console.error(`${TAG} 注册 ${route.path} 失败：${reasonOf(error)}`)
      }
    }

    console.error(`${TAG} 已就绪 · on=${policy.on} off=${policy.off} models=${policy.models.length}`)
  })
}

export const inject = []

export default { name, apply, Config }
