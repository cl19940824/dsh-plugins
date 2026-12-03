/**
 * dsh-scroll-diag —— 临时诊断插件（host 半边）
 *
 * 只做一件事：开一条同源鉴权的 POST /api/scroll-diag，把浏览器那半边打上来的
 * 滚动状态快照按行追加到 /tmp/dsh-scroll-diag.log。定位完问题就删掉这个目录。
 */
import { appendFileSync } from 'node:fs'

const TAG = '[dsh-scroll-diag]'
const API_PATH = '/api/scroll-diag'
const LOG_PATH = '/tmp/dsh-scroll-diag.log'

export function apply(ctx) {
  ctx.inject(['connection'], (scoped) => {
    try {
      scoped.connection.fetch.register({
        path: API_PATH,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            const text = await request.text()
            appendFileSync(LOG_PATH, text.slice(0, 60000) + '\n')
          } catch (error) {
            console.error(`${TAG} 写日志失败：${String(error?.message ?? error)}`)
          }
          return Response.json({ ok: true })
        }
      })
      console.error(`${TAG} 诊断接口 = ${API_PATH} -> ${LOG_PATH}`)
    } catch (error) {
      console.error(`${TAG} 注册 ${API_PATH} 失败：${String(error?.message ?? error)}`)
    }
  })
}
