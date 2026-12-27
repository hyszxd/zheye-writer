'use strict'

const MODELS = Object.freeze(['deepseek-flash', 'deepseek-v4-pro'])
const DEFAULT_MODEL = MODELS[0]
const API = 'https://api.deepseek.com'

// Only these local messages may cross IPC. The service or network library
// could echo the request, including manuscript text or authentication data.
class DeepSeekError extends Error {}

const errors = {
  400: '请求格式有误，请检查模型和输入内容。',
  401: 'API Key 验证失败，请检查密钥。',
  402: 'DeepSeek 账户余额不足。',
  403: '当前账户无权使用这项服务。',
  408: '请求超时，请检查网络后重试。',
  413: '内容过长，请分段发送。',
  422: '请求参数有误，请检查模型和输入内容。',
  429: '请求过于频繁，请稍后重试。',
  500: 'DeepSeek 服务异常，请稍后重试。',
  503: 'DeepSeek 服务繁忙，请稍后重试。'
}

async function request(key, signal, body, read, profile, probe = false) {
  const token = typeof key === 'string' ? key.trim() : ''
  if (!profile && !token) throw new DeepSeekError('请先设置 DeepSeek API Key。')
  if (token && !/^[!-~]+$/.test(token)) throw new DeepSeekError('API Key 格式有误，请重新粘贴。')
  const timeout = AbortSignal.timeout(probe ? 35_000 : body ? 600_000 : 20_000)
  const active = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    active.throwIfAborted()
    const response = await fetch((profile?.base || API) + (body ? '/chat/completions' : '/models'), {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: active,
      headers: {
        ...(token && { Authorization: 'Bearer ' + token }),
        Accept: body?.stream ? 'text/event-stream' : 'application/json',
        ...(body && { 'Content-Type': 'application/json' })
      },
      body: body ? JSON.stringify(body) : undefined
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      if (profile && response.status === 404) throw new DeepSeekError(body
        ? '找不到对话接口或模型，请核对地址是否需要 /v1 和模型 ID。'
        : '此接口不提供模型列表，或地址缺少 /v1。也可以手动填写模型 ID。')
      throw new DeepSeekError(errors[response.status] || `DeepSeek 请求失败（HTTP ${response.status}）。`)
    }
    const result = await read(response, active)
    active.throwIfAborted()
    return result
  } catch (error) {
    if (signal?.aborted) throw new DOMException('已停止请求。', 'AbortError')
    const label = profile ? '自定义接口' : 'DeepSeek'
    if (timeout.aborted) throw new DeepSeekError('等待 ' + label + ' 响应超时，请稍后重试。')
    if (error instanceof DeepSeekError) throw new DeepSeekError(error.message.replaceAll('DeepSeek',label))
    if (error instanceof SyntaxError) throw new DeepSeekError('无法解析 ' + label + ' 的响应，请核对接口格式。')
    throw new DeepSeekError('与 ' + label + ' 的连接异常，请检查网络和地址。')
  }
}

async function readJson(response) {
  const chunks = []
  let size = 0
  for await (const chunk of response.body || []) {
    size += chunk.byteLength
    if (size > 16 * 1024 * 1024) throw new DeepSeekError('接口返回内容过大，请缩短请求。')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function models(key, signal, profile) {
  return request(key, signal, null, async response => {
    const result = await readJson(response)
    const data = result?.data ?? result?.models ?? result
    const ids = Array.isArray(data) ? data.map(item => typeof item==='string' ? item : item?.id ?? item?.name).filter(id => typeof id === 'string' && id && (!key || !id.includes(key))) : []
    if (!ids.length) throw new DeepSeekError('没有获取到可用的 DeepSeek 模型。')
    return ids
  }, profile)
}
function checkKey({key,signal}) { return models(key,signal) }
function compatibleModels(profile) { return models(profile.key,undefined,profile) }

// DeepSeek sends one JSON object per data line. Preserve partial UTF-8
// characters and partial lines independently across network chunks.
async function* dataLines(stream) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let tail = ''
  let bytes = 0
  for await (const chunk of stream) {
    bytes += chunk.byteLength
    if (bytes > 32 * 1024 * 1024) throw new DeepSeekError('流式回复过长，请拆分任务后重试。')
    const lines = (tail + decoder.decode(chunk, { stream: true })).split(/\r\n|[\r\n]/)
    tail = lines.pop()
    for (const line of lines) {
      if (line.startsWith('data:')) yield line.slice(5).trim()
    }
  }
  tail += decoder.decode()
  if (tail.startsWith('data:')) yield tail.slice(5).trim()
}

function generate({key,model=DEFAULT_MODEL,messages,signal,onDelta,thinking}){
  return complete({key,model,messages,signal,onDelta,thinking})
}
function compatibleGenerate({profile,messages,signal,onDelta,probe}){
  return complete({profile,key:profile.key,model:profile.model,messages,signal,onDelta,probe})
}
function content(text){
  if (Array.isArray(text)) return text.filter(p=>p?.type==='text' && typeof p.text==='string').map(p=>p.text).join('')
  return typeof text === 'string' ? text : ''
}
function checkFinish(reason){
  if (reason === 'length') throw new DeepSeekError('已达到输出上限，请缩短要求或分段生成。')
  if (reason === 'content_filter') throw new DeepSeekError('DeepSeek 触发内容过滤，请调整输入。')
  if (reason && reason !== 'stop') throw new DeepSeekError('DeepSeek 生成中断，请稍后重试。')
}
async function complete({ key, model, messages, signal, onDelta, thinking = false, profile, probe }) {
  if (!profile && !MODELS.includes(model)) throw new DeepSeekError('请选择可用的 DeepSeek 模型。')
  if (!Array.isArray(messages) || !messages.length) throw new DeepSeekError('请输入写作要求。')
  const body = {
    model, stream: profile ? profile.stream : true,
    messages: messages.map(message => {
      const { role, content } = message || {}
      if (!['system', 'user', 'assistant'].includes(role) || typeof content !== 'string' || !content.trim()) {
        throw new DeepSeekError('请检查要发送的文字和写作要求。')
      }
      return { role, content }
    })
  }
  if (profile) {
    if (profile.temperature !== undefined) body.temperature = profile.temperature
    if (profile.topP !== undefined) body.top_p = profile.topP
    if (profile.maxTokens !== undefined) body[profile.tokenField] = probe ? Math.min(profile.maxTokens,128) : profile.maxTokens
  } else {
    body.thinking = { type: thinking ? 'enabled' : 'disabled' }
    body.max_tokens = thinking ? 16384 : 8192
  }
  return request(key, signal, body, async (response, active) => {
    if (!response.body) throw new DeepSeekError('DeepSeek 没有返回内容。')
    if (!body.stream || (profile && /application\/json/i.test(response.headers.get('content-type')||''))) {
      const data = await readJson(response)
      active.throwIfAborted()
      if (data?.error) throw new DeepSeekError('DeepSeek 生成失败，请检查模型和请求参数。')
      const choice = data?.choices?.[0]
      checkFinish(choice?.finish_reason)
      const reply = content(choice?.message?.content)
      if (!reply.trim()) throw new DeepSeekError('没有收到有效正文，请检查接口是否兼容 Chat Completions。')
      return reply
    }
    let text = ''
    let stopped = false
    for await (const data of dataLines(response.body)) {
      active.throwIfAborted()
      if (!data) continue
      if (data === '[DONE]') {
        if (!text.trim()) throw new DeepSeekError('DeepSeek 没有返回正文，请调整要求后重试。')
        return text
      }
      const event = JSON.parse(data)
      if (event?.error) throw new DeepSeekError('DeepSeek 生成失败，请稍后重试。')
      const choice = event?.choices?.[0]
      const delta = content(choice?.delta?.content)
      if (delta) {
        text += delta
        onDelta?.(delta)
      }
      const reason = choice?.finish_reason
      checkFinish(reason)
      if (reason === 'stop') stopped = true
    }
    if (profile && stopped && text.trim()) return text
    throw new DeepSeekError('连接提前中断，回复可能不完整，请重试。')
  }, profile, probe)
}

module.exports = { DEFAULT_MODEL, MODELS, checkKey, generate, compatibleModels, compatibleGenerate }
