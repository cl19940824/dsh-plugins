/**
 * dsh-thinking-strength —— 为「当前模型」声明 / 删除 reasoningEfforts（host 半边）
 * =====================================================================
 *
 * 浏览器半边是一个勾选框（渲染在 `conversation.input.right`）：
 *
 *   - 勾选状态 = 当前模型在 llm-pi-ai 配置里是否声明了 `reasoningEfforts`；
 *   - 勾上   → 经 DSH 的 settings 服务往 profile 配置里该模型的
 *             `providers.<provider>.models[].reasoningEfforts` **补全**一份默认档位：
 *             `{ off: null, low: low, high: high, max: max }`；
 *   - 取消   → 从该模型条目里**删除** `reasoningEfforts` 字段。
 *
 * 为什么改的是配置而不是 llm 请求：DSH 的 llm 校验层
 * （resolveCallWithInfo）只接受「模型目录声明过的档位」；模型没声明时任何显式
 * reasoningEffort 都会抛 UNSUPPORTED_REASONING_EFFORT。`reasoningEfforts` 就是
 * llm-pi-ai 给手写 provider 模型声明能力的字段 —— 它物化成 reasoning:true +
 * thinkingLevelMap，内置 ModelSelect 的 effort 面板才会出现，`reasoning_effort`
 * 才会随请求发出（openai-completions 默认走 `params.reasoning_effort = wire`）。
 *
 * 生效方式（DSH 0.4+）：通过 `settings.update(ns, patch, revision)` 写回当前 profile
 * 的补丁层并触发配置热重载，不再自行解析 / 改写 YAML；profile 由当前运行的
 * configEditor 决定，不再依赖 DSH_PROFILE_DIR 等环境变量。
 */

/** 稳定的 cordis 插件名（= entry id）。 */
export const name = 'dsh-thinking-strength'

const TAG = '[dsh-thinking-strength]'
const API_STATE = '/api/dsh-thinking-strength.state'
const API_SET = '/api/dsh-thinking-strength.set'

/** 勾上时补全的默认档位：off 不传参（= 上游默认），其余档位直发 wire 值。 */
const DEFAULT_EFFORTS = { off: null, low: 'low', high: 'high', max: 'max' }

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
}

function reasonOf(error) {
  const message = String(error?.message ?? error)
  const code = typeof error?.code === 'string' ? error.code.trim() : ''
  if (code.length === 0 || message.includes(code)) return message
  return `${code}: ${message}`
}

/* -------------------------------------------------------------------------- */
/* 当前 profile 中 llm-pi-ai 的实时配置定位                                        */
/* -------------------------------------------------------------------------- */

/**
 * 在当前 profile 里定位 llm-pi-ai 条目和它的 settings 描述符。
 * @param {{ settings?: any, configEditor?: any }} services
 * @returns {{ ns: string, desc: any, file: string }}
 */
function llmTarget(services) {
  const { settings, configEditor } = services
  if (!settings || !configEditor || typeof settings.describe !== 'function') {
    throw new Error('settings / configEditor 服务不可用（需要 DSH 0.4+）')
  }
  const entries = typeof configEditor.entries === 'function' ? configEditor.entries() : []
  const entry = entries.find((e) => e?.options?.name === '@deepseek-ai/dsh-llm-pi-ai')
    ?? entries.find((e) => e?.options?.id === 'llm-pi-ai')
  if (!entry) throw new Error('llm-pi-ai 未在当前 profile 中配置')
  const ns = entry.options.id
  const desc = settings.describe().find((d) => d.ns === ns)
  if (!desc) throw new Error('llm-pi-ai 未提供可编辑的实时配置（settings）')
  return { ns, desc, file: String(configEditor.documentPath ?? '') }
}

/** 取某一层（生效值 desc.value 或用户覆盖值 desc.user）里 provider 的 models 数组。 */
function modelsIn(section, provider) {
  const route = section?.providers?.[provider]
  return route && Array.isArray(route.models) ? route.models : null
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

/** 从 Request 里取查询参数（兼容绝对/相对 URL）。 */
function queryParamsOf(request) {
  const urlText = String(request.url ?? '')
  const qIndex = urlText.indexOf('?')
  return new URLSearchParams(qIndex >= 0 ? urlText.slice(qIndex + 1) : '')
}

/** 用 Response.json 的 status 判断错误类别：找不到条目/模型 → 404，其余 → 500。 */
function statusOf(error) {
  const message = reasonOf(error)
  return /未在当前 profile|未提供可编辑|未在 llm-pi-ai 的|没有 models/.test(message) ? 404 : 500
}

/* -------------------------------------------------------------------------- */
/* 面板 / API                                                                   */
/* -------------------------------------------------------------------------- */

export function apply(ctx) {
  ctx.inject(['connection', 'settings', 'configEditor'], (scoped) => {
    const conn = scoped.connection
    const services = { settings: scoped.settings, configEditor: scoped.configEditor }

    /** 读状态：当前模型有没有声明 reasoningEfforts（每次读 settings 生效值）。 */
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
        const models = provider && model ? modelsIn(target.desc.value, provider) : null
        const modelInfo = models?.find((m) => m?.id === model)
        const has = modelInfo?.reasoningEfforts !== undefined
        return json({ ok: true, provider, model, has, profile: profileNameOf(target.file), patch: target.file })
      } catch (error) {
        return json({ ok: false, error: reasonOf(error) }, statusOf(error))
      }
    }

    /** 写状态：勾上补全 reasoningEfforts，取消删除该字段（只动当前模型条目）。 */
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
        if (!userModels) {
          return json({ ok: false, error: `模型 "${model}" 未在 llm-pi-ai 的 ${provider}.models 中找到` }, 404)
        }
        const index = userModels.findIndex((m) => m?.id === model)
        if (index < 0) {
          return json({ ok: false, error: `模型 "${model}" 未在 llm-pi-ai 的 ${provider}.models 中找到` }, 404)
        }
        const nextModels = userModels.map((m, i) => {
          if (i !== index) return m
          if (enabled) return { ...m, reasoningEfforts: { ...DEFAULT_EFFORTS } }
          const { reasoningEfforts: _removed, ...rest } = m
          return rest
        })
        await services.settings.update(target.ns, { providers: { [provider]: { models: nextModels } } }, target.desc.revision)
        console.error(`${TAG} ${enabled ? '已补全' : '已删除'} reasoningEfforts：${provider} / ${model} -> ${target.file}`)
        return json({ ok: true, provider, model, enabled, profile: profileNameOf(target.file), patch: target.file })
      } catch (error) {
        return json({ ok: false, error: reasonOf(error) }, statusOf(error))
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

    let target = null
    try { target = llmTarget(services) } catch { /* 启动时 llm-pi-ai 可能还没就绪，接口会再报 */ }
    console.error(`${TAG} patch = ${target ? target.file : '（llm-pi-ai 配置当前不可用）'}`)
  })
}

/** profile 名 = patch 文件所在目录名。 */
function profileNameOf(file) {
  const parts = String(file).split(/[\\/]/).filter(Boolean)
  return parts.length >= 2 ? parts[parts.length - 2] : ''
}

export const inject = []

export default { name, apply }
