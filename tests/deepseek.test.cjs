'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { checkKey, generate, DEFAULT_MODEL, MODELS } = require('../src/main/deepseek.cjs')

const key = 'dummy-offline-token'
const messages = [{ role: 'user', content: '测试输入' }]
const options = { key, messages }
const event = (delta, finish_reason = null) => 'data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] })
const done = 'data: [DONE]'

test('连接测试仅使用 /models，不发送书稿或跟随重定向', async t => {
  const response = Response.json({ data: [...MODELS.map(id => ({ id })), {}, null] })
  const fetch = t.mock.method(globalThis, 'fetch', async () => response)
  assert.deepEqual(await checkKey({ key: ' ' + key + ' ' }), MODELS)
  const [url, init] = fetch.mock.calls[0].arguments
  assert.equal(url, 'https://api.deepseek.com/models')
  assert.equal(init.method, 'GET')
  assert.equal(init.body, undefined)
  assert.equal(init.redirect, 'error')
  assert.equal(init.headers.Authorization, 'Bearer ' + key)
})

test('逐字节 UTF-8 流，含心跳、跨行分块、空增量、思考内容和无换行结束符', async t => {
  const data = [
    ': keep-alive', '', event({ role: 'assistant', content: '' }),
    event({ reasoning_content: '不会写进正文' }), event({ content: '夜雨' }),
    '', event({ content: '。🌧️\n' }), event({}, 'stop'), '', done
  ].join('\r\n')
  const stream = new ReadableStream({
    start(controller) {
      for (const byte of Buffer.from(data)) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    }
  })
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(stream))
  const deltas = []
  const result = await generate({ ...options, model: MODELS[1], thinking: true, onDelta: s => deltas.push(s) })
  assert.deepEqual(deltas, ['夜雨', '。🌧️\n'])
  assert.equal(result, deltas.join(''))
  const [url, init] = fetch.mock.calls[0].arguments
  assert.equal(url, 'https://api.deepseek.com/chat/completions')
  assert.equal(init.method, 'POST')
  assert.equal(init.redirect, 'error')
  const body = JSON.parse(init.body)
  assert.equal(body.model, MODELS[1])
  assert.deepEqual(body.messages, messages)
  assert.equal(body.stream, true)
  assert.equal(body.thinking.type, 'enabled')
  assert.ok(!init.body.includes(key))
})

test('默认关闭思考，剔除未声明的消息字段', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(event({ content: '好。' }) + '\n\n' + done + '\n'))
  const result = await generate({ key, messages: [{ ...messages[0], extra: '私有字段' }] })
  assert.equal(result, '好。')
  const body = JSON.parse(fetch.mock.calls[0].arguments[1].body)
  assert.equal(body.model, DEFAULT_MODEL)
  assert.equal(body.thinking.type, 'disabled')
  assert.deepEqual(body.messages, messages)
})

test('密钥、模型、消息格式不合法或已取消时不发请求', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {})
  await assert.rejects(checkKey({ key: '' }), /API Key/)
  await assert.rejects(checkKey({ key: 'bad\nkey' }), /API Key/)
  await assert.rejects(generate({ ...options, model: 'https://example.org' }), /模型/)
  await assert.rejects(generate({ key, messages: [{}] }), /写作要求/)
  await assert.rejects(generate({ ...options, signal: AbortSignal.abort() }), { name: 'AbortError' })
  assert.equal(fetch.mock.callCount(), 0)
})

test('取消后停止发出后续增量', async t => {
  const controller = new AbortController()
  const stream = [event({ content: '一' }), event({ content: '二' }), done].join('\n')
  t.mock.method(globalThis, 'fetch', async () => new Response(stream))
  const deltas = []
  await assert.rejects(generate({
    ...options, signal: controller.signal,
    onDelta(text) { deltas.push(text); controller.abort() }
  }), { name: 'AbortError' })
  assert.deepEqual(deltas, ['一'])
})

test('HTTP 状态、网络异常不回显密钥和原文，不自动重试', async t => {
  const secret = key + messages[0].content
  const statuses = [401, 402, 429, 503]
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    if (statuses.length) return new Response(secret, { status: statuses.shift() })
    throw new Error(secret)
  })
  for (const pattern of [/验证失败/, /余额/, /频繁/, /繁忙/, /网络/]) {
    await assert.rejects(generate(options), error => {
      assert.match(error.message, pattern)
      assert.ok(!error.message.includes(key) && !error.message.includes(messages[0].content))
      return true
    })
  }
  assert.equal(fetch.mock.callCount(), 5)
})

test('空响应、格式错误、异常终止和输出截断不作为完整结果', async t => {
  let data
  t.mock.method(globalThis, 'fetch', async () => new Response(data))
  for (const [value, pattern] of [
    ['{}', /可用/],
    [done, /正文/],
    ['data: invalid', /解析/],
    [event({ content: '未完成' }), /中断/],
    [event({}, 'length'), /上限/],
    [event({}, 'content_filter'), /过滤/],
    [event({}, 'insufficient_system_resource'), /中断/],
    ['data: {"error":{"message":"example"}}', /失败/]
  ]) {
    data = value
    await assert.rejects(value === '{}' ? checkKey({ key }) : generate(options), pattern)
  }
})
