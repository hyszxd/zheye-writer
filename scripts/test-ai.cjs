'use strict'

// Run after npm run build. This test uses a private profile, a synthetic novel
// and a controlled SSE stream. No live DeepSeek credentials are needed.
const { _electron } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createStore } = require('../src/main/store.cjs')

const root = fs.realpathSync(path.join(__dirname, '..'))
const check = path.join(root, '.check')
const key = 'offline-fake-key-for-zheye-tests'
const model = 'deepseek-v4-pro'
const excerpt = '门响了。'
const rest = '未选正文_PRIVATE_BODY'
const outline = '提灯行路_PRIVATE_OUTLINE'
const original = excerpt + rest
const partial = '窗外，'
const answer = partial + '雪刚停。'
const edit = '作者刚刚补写的一句。'
const fixture = {
  version:1, active:'book', prefs:{}, books:[{
    id:'book', title:'离线测试_PRIVATE_TITLE', author:'PRIVATE_AUTHOR', updated:Date.now(),
    active:'ch2', daily:{}, outline,
    notes:[{id:'n', kind:'人物', title:'PRIVATE_NOTE_TITLE', text:'PRIVATE_NOTE'}],
    volumes:[{id:'vol', title:'正文', chapters:[
      {id:'ch1', title:'第一章', text:'PRIVATE_PREVIOUS', summary:'', history:[]},
      {id:'ch2', title:'第二章', text:original, summary:'PRIVATE_SUMMARY', history:[]}
    ]}]
  }]
}

async function run(app,dir) {
  const actual = await app.evaluate(({app}, opts)=>{
    const state = globalThis.__mock = {calls:[], cancelled:0, pending:null}
    globalThis.fetch = async (url, {method,headers,body,signal,redirect})=>{
      const authorized = headers.Authorization === 'Bearer ' + opts.key
      state.calls.push({url,method,authorized,redirect,body:body ? JSON.parse(body) : null})
      if (!authorized) throw Error('Unexpected test credentials')
      if (url === 'https://api.deepseek.com/models' && method === 'GET')
        return Response.json({data:[{id:opts.model}]})
      if (url !== 'https://api.deepseek.com/chat/completions' || method !== 'POST')
        throw Error('Unexpected network target')
      return new Response(new ReadableStream({
        start(controller) {
          const emit = content => {
            const data = JSON.stringify({choices:[{delta:{content}}]})
            const bytes = new TextEncoder().encode('data: '+data+'\n\n')
            // Split a UTF-8 sequence across chunks.
            const pos = bytes.findIndex(v=>v>127)+1
            controller.enqueue(bytes.slice(0,pos))
            controller.enqueue(bytes.slice(pos))
          }
          const stop = ()=>{
            state.cancelled++
            state.pending = null
            controller.error(signal.reason)
          }
          signal.addEventListener('abort',stop,{once:true})
          state.pending = ()=>{
            signal.removeEventListener('abort',stop)
            emit(opts.answer.slice(opts.partial.length))
            controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'))
            controller.close()
            state.pending = null
          }
          emit(opts.partial)
        }
      }),{headers:{'Content-Type':'text/event-stream'}})
    }
    return app.getPath('userData')
  },{key,model,partial,answer})
  assert.equal(path.resolve(actual),dir,'Test must run under its own userData directory')
  const attempts=[]
  await app.context().route(/^https?:\/\//i,route=>{
    attempts.push(route.request().url())
    return route.abort()
  })
  const p = await app.firstWindow()
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(6500)
  const button = name=>p.getByRole('button',{name,exact:true})
  const click = name=>button(name).click()
  const editor = p.getByLabel('章节正文')
  const content = ()=>editor.locator('.cm-line').allTextContents().then(lines=>lines.join('\n'))
  const calls = ()=>app.evaluate(()=>globalThis.__mock.calls)
  const waitText = (selector,value)=>p.waitForFunction(
    ([sel,text])=>document.querySelector(sel)?.textContent===text,[selector,value],{timeout:6500})
  const failLocally = async (method,args)=>{
    const msg = await p.evaluate(async ([m,a])=>{
      try { await window.zheye[m](...a); return '' }
      catch(e){return e.message}
    },[method,args])
    assert.ok(msg,'expected local validation error: '+method)
  }
  await editor.waitFor()
  assert.equal(await content(),original)
  assert.equal(await p.locator('.bookName strong').innerText(),fixture.books[0].title)
  await failLocally('key',['bad'])
  await failLocally('testKey',[''])
  await failLocally('testKey',['contains space'])
  await failLocally('ask',[{model:'invalid',messages:[]}])
  assert.deepEqual(await calls(),[])
  console.log('PASS isolated fixture, local IPC validation and zero unsolicited requests')

  await click('配置 DeepSeek API Key')
  await p.locator('#mj-apikey').fill(key)
  await click('验证连接')
  await p.getByRole('status').filter({hasText:'连接成功'}).waitFor()
  const validation={url:'https://api.deepseek.com/models',method:'GET',authorized:true,redirect:'error',body:null}
  assert.deepEqual(await calls(),[validation])
  const encrypted = path.join(dir,'deepseek.bin')
  assert.equal(fs.existsSync(encrypted),false)
  await click('保存密钥')
  await p.getByRole('status').filter({hasText:'已加密保存'}).waitFor()
  const cipher = fs.readFileSync(encrypted)
  assert.ok(cipher.length && !cipher.includes(key) && !cipher.includes(Buffer.from(key,'utf16le')))
  assert.equal(await p.locator('#mj-apikey').inputValue(),'')
  await p.locator('#mj-model').selectOption(model)
  await p.getByRole('switch',{name:'深度思考'}).click()
  await p.locator('dialog').getByTitle('关闭').click()
  await failLocally('ask',[{model,messages:[{role:'user',content:'  '}]}])
  assert.deepEqual(await p.evaluate(()=>window.zheye.testKey('')),[model])
  assert.deepEqual(await calls(),[validation,validation])
  console.log('PASS encrypted key save/reload and credentials-only GET /models')

  const select = async n=>{
    await editor.click()
    await p.keyboard.press('Control+Home')
    for(let i=0;i<n;i++)await p.keyboard.press('Shift+ArrowRight')
    await p.locator('.statusbar .accent').waitFor()
    await click('润色文段')
    await p.locator('.contextBtn').filter({hasText:'正文选段'}).waitFor()
  }
  const preview = async extra=>{
    await p.locator('.contextBtn').click()
    if(extra)await p.locator('.contextItems label').filter({hasText:extra}).click()
    await click('预览完整提示词')
    const prompt = await p.locator('.promptPreview>div').allTextContents()
    assert.equal(prompt.length,2)
    await click('确定引用')
    return prompt
  }
  const send = async (prompt,allowed=[])=>{
    await p.locator('.composer .send').click()
    await waitText('.response',partial)
    assert.ok(await button('停止生成').isVisible())
    const packet = (await calls()).at(-1)
    assert.equal(packet.url,'https://api.deepseek.com/chat/completions')
    assert.equal(packet.method,'POST')
    assert.equal(packet.authorized,true)
    assert.equal(packet.redirect,'error')
    assert.equal(packet.body.model,model)
    assert.equal(packet.body.stream,true)
    assert.deepEqual(packet.body.thinking,{type:'enabled'})
    assert.deepEqual(packet.body.messages,[{role:'system',content:prompt[0]},{role:'user',content:prompt[1]}])
    assert.deepEqual(JSON.stringify(packet.body).match(/PRIVATE_\w+/g)||[],allowed)
    assert.ok(!JSON.stringify(packet.body).includes(key))
  }
  const finish = async ()=>{
    await app.evaluate(()=>globalThis.__mock.pending())
    await waitText('.response',answer)
    await button('替换原选段').waitFor()
  }
  await select(excerpt.length)
  const only = await preview()
  assert.ok(only[1].includes('【正文选段】\n'+excerpt+'\n'))
  await send(only)
  await finish()
  assert.equal(await content(),original)
  await click('比对改稿')
  await p.waitForSelector('.df-changed')
  await click('保留原文')
  assert.equal(await content(),original)
  await click('比对改稿')
  await click('采纳并替换')
  assert.equal(await content(),answer+rest)
  await p.keyboard.press('Control+z')
  await waitText('.cm-content',original)
  await p.keyboard.press('Control+y')
  await waitText('.cm-content',answer+rest)
  console.log('PASS partial SSE, full prompt preview equals exact POST, selected prose only, explicit replace')

  await click('清空本轮问答')
  await select(answer.length)
  const expanded=await preview('全书大纲')
  assert.ok(expanded[1].includes(outline))
  await send(expanded,['PRIVATE_OUTLINE'])
  await editor.click()
  await p.keyboard.press('Control+End')
  await p.keyboard.insertText(edit)
  const changed=answer+rest+edit
  await waitText('.cm-content',changed)
  await finish()
  await click('替换原选段')
  await p.locator('.notice').filter({hasText:'原稿已变化'}).waitFor()
  assert.equal(await content(),changed)
  console.log('PASS opt-in outline, stale selection guard after concurrent edit')

  await click('清空本轮问答')
  await click('情节灵感')
  const none=await preview('光标前文')
  assert.ok(none[1].startsWith('作者要求\n'))
  await send(none)
  await click('停止生成')
  await p.locator('.conversation').getByText('已停止请求。').waitFor()
  assert.equal(await app.evaluate(()=>globalThis.__mock.cancelled),1)
  assert.equal(await content(),changed)
  assert.equal((await calls()).length,5)
  await p.keyboard.press('Control+s')
  await p.locator('.saveState').filter({hasText:'已自动保存'}).waitFor()
  const folder=path.join(dir,'library')
  const saved=createStore(folder).load()
  assert.equal(saved.books.length,1)
  const ch=saved.books[0].volumes[0].chapters[1]
  assert.equal(ch.text,changed)
  assert.ok(ch.history.some(v=>v.text===original))
  for(const file of fs.readdirSync(folder,{recursive:true}).filter(f=>f.endsWith('.json'))){
    assert.ok(!fs.readFileSync(path.join(folder,file),'utf8').includes(key))
  }
  assert.deepEqual(attempts,[])
  assert.deepEqual(errors,[])
  console.log('PASS zero-reference question, cancellation, saved snapshot, key absent from book and backups')
}

;(async()=>{
  fs.mkdirSync(check,{recursive:true})
  assert.equal(fs.realpathSync(check),check)
  const dir=path.join(check,'ai-'+Date.now())
  fs.mkdirSync(dir)
  let app
  try {
    // Seed before launch to suppress the application's first-run manuscript import.
    createStore(path.join(dir,'library')).save(fixture)
    app=await _electron.launch({
      cwd:root,executablePath:process.argv[2]?path.resolve(process.argv[2]):require('electron'),timeout:18000,
      args:[...process.argv[2]?[]:['.'],'--user-data-dir='+dir,'--disable-gpu','--disable-background-networking',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']
    })
    await run(app,dir)
  }finally{
    if(app)await app.close()
    const target=fs.realpathSync(dir)
    assert.equal(target,dir)
    assert.equal(path.dirname(target),check)
    assert.match(path.basename(target),/^ai-\d+$/)
    fs.rmSync(target,{recursive:true,maxRetries:8,retryDelay:250})
  }
})().catch(e=>{console.error(e);process.exitCode=1})
