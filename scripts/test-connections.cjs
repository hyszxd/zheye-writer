'use strict'
// Build the renderer before this test. Uses only a temporary library and
// loopback provider, exercises the packaged binary if a path is passed.
const {_electron}=require('playwright-core')
const fs=require('node:fs')
const path=require('node:path')
const http=require('node:http')
const assert=require('node:assert/strict')
const {createStore}=require('../src/main/store.cjs')
const root=path.resolve(__dirname,'..'), checks=path.join(root,'.check')
const key='test-only-connection-secret'
const quote='雨停了。'
const rest='没有选中_本地内容_ONLY'
const fixture={version:1,active:'book',prefs:{},books:[{
  id:'book',title:'不应上传的标题_ONLY',author:'',outline:'未引用的大纲_ONLY',notes:[],updated:Date.now(),
  active:'c',daily:{},volumes:[{id:'v',title:'正文',chapters:[{id:'c',title:'第一章',text:quote+rest,history:[],summary:''}]}]
}]}
async function main(){
  const attempts=[]
  const server=http.createServer(async(req,res)=>{
    const data=[]
    for await(const c of req)data.push(c)
    const body=data.length?JSON.parse(Buffer.concat(data).toString('utf8')):null
    attempts.push({url:req.url,auth:req.headers.authorization,body})
    res.setHeader('Content-Type','application/json')
    if(req.url.includes('/v1/')&&req.headers.authorization!=='Bearer '+key){res.writeHead(401);res.end('fail');return}
    if(req.url.includes('/local/')&&req.headers.authorization){res.writeHead(401);res.end('leak');return}
    if(req.url==='/v1/models'){res.end(JSON.stringify({data:[{id:'novel-1'},{id:'novel-2'}]}));return}
    if(body?.stream){
      res.setHeader('Content-Type','text/event-stream')
      res.write('data: {"choices":[{"delta":{"content":"好"}}]}\n\n')
      res.end('data: [DONE]\n\n')
    }else res.end(JSON.stringify({choices:[{message:{content:'云散了。'},finish_reason:'stop'}]}))
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  const endpoint='http://127.0.0.1:'+server.address().port
  fs.mkdirSync(checks,{recursive:true})
  const dir=fs.mkdtempSync(path.join(checks,'connections-'))
  const store=createStore(path.join(dir,'library'))
  let app,p
  const errors=[]
  const executable=process.argv[2]&&path.resolve(process.argv[2])
  async function start(){
    app=await _electron.launch({cwd:root,executablePath:executable||require('electron'),
      args:[...(executable?[]:['.']),'--user-data-dir='+dir,'--disable-gpu','--disable-background-networking',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],timeout:15000})
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),dir)
    p=await app.firstWindow()
    p.setDefaultTimeout(4700)
    p.on('pageerror',e=>errors.push(e.message))
    await p.locator('.cm-content').waitFor()
  }
  const button=name=>p.getByRole('button',{name,exact:true})
  const click=name=>button(name).first().click()
  const label=s=>p.getByLabel(s,{exact:true})
  const status=()=>p.evaluate(()=>window.zheye.aiStatus())
  const snap=name=>p.screenshot({path:path.join(checks,name+'.png'),scale:'css'})
  const formInput=i=>p.locator('.ai-form-grid input').nth(i)
  const selectModel=()=>p.locator('.aip-model')
  try{
    store.save(fixture)
    await start()
    await click('配置 DeepSeek API Key')
    await click('新建连接')
    await formInput(0).fill('小说助手')
    await formInput(1).fill(endpoint+'/v1/chat/completions')
    await p.locator('#ai-profile-key').fill(key)
    await click('拉取模型')
    await label('模型列表').selectOption('novel-2')
    await label('流式回复').uncheck()
    await p.locator('.ai-controls summary').click()
    await label('温度').fill('0.65')
    await label('输出上限').fill('512')
    await click('发送测试消息')
    await p.getByRole('status').filter({hasText:'测试成功'}).waitFor()
    assert.equal(attempts.length,2)
    assert.equal(attempts[0].url,'/v1/models')
    assert.equal(attempts[1].url,'/v1/chat/completions')
    assert.deepEqual(attempts[1].body.messages,[{role:'user',content:'请只回复 OK。'}])
    assert.ok(!JSON.stringify(attempts).includes('_ONLY'))
    await click('保存并使用')
    await p.locator('#ai-profile-key[placeholder^=留空]').waitFor()
    const first=await status()
    assert.equal(first.connections[1].model,'novel-2')
    assert.equal(first.connections[1].base,endpoint+'/v1')
    assert.ok(!JSON.stringify(first).includes(key))
    const data=fs.readFileSync(path.join(dir,'connections.bin'))
    assert.ok(!data.includes(key)&&!data.includes(Buffer.from(key,'utf16le')))
    console.log('PASS connection setup, full URL normalization, encrypted profile, fixed probe excludes manuscript')
    await app.close()
    await start()
    assert.equal((await status()).activeConnection,first.activeConnection)
    assert.equal(await selectModel().textContent(),'小说助手 · novel-2')
    await click('设置')
    await click('AI 接口')
    await p.locator('.ai-controls summary').click()
    await snap('ai-connection')
    await p.locator('dialog').getByTitle('关闭').click()
    await p.locator('.cm-content').click()
    await p.keyboard.press('Control+Home')
    for(let i=0;i<quote.length;i++)await p.keyboard.press('Shift+ArrowRight')
    await p.locator('.statusbar .accent').waitFor()
    await click('润色文段')
    await p.locator('.contextBtn').click()
    await click('预览完整提示词')
    const preview=await p.locator('.promptPreview>div').allTextContents()
    await click('确定引用')
    await p.locator('.composer .send').click()
    await p.locator('.response').filter({hasText:'云散了。'}).waitFor()
    const packet=attempts[2].body
    assert.deepEqual(packet.messages,[{role:'system',content:preview[0]},{role:'user',content:preview[1]}])
    assert.ok(packet.messages[1].content.includes(quote))
    assert.ok(!JSON.stringify(packet).includes('_ONLY'))
    assert.equal(packet.model,'novel-2')
    assert.equal(packet.max_tokens,512)
    assert.equal(packet.temperature,.65)
    assert.equal(packet.stream,false)
    assert.ok(!('thinking' in packet))
    console.log('PASS restart, exact selected text and preview, filtered context, nonstreaming and generation parameters')
    await click('选择连接和模型')
    await click('novel-1')
    await selectModel().filter({hasText:'novel-1'}).waitFor()
    await click('选择连接和模型')
    await click('接口设置 / 新建连接')
    await formInput(1).fill(endpoint+'/local')
    await label('模型 ID').fill('local-1')
    assert.ok(await button('发送测试消息').isDisabled())
    await click('新建连接')
    await formInput(0).fill('本地模型')
    await formInput(1).fill(endpoint+'/local')
    await label('模型 ID').fill('local-1')
    await label('此接口免密').check()
    await click('发送测试消息')
    await p.getByRole('status').filter({hasText:'测试成功'}).waitFor()
    assert.equal(attempts.at(-1).auth,undefined)
    assert.equal(attempts.at(-1).body.stream,true)
    await click('保存并使用')
    await p.locator('.aip-model').filter({hasText:'本地模型'}).waitFor()
    assert.ok((await p.locator('.contextBtn').textContent()).includes('添加引用'))
    await click('删除连接')
    await click('确认删除')
    await p.locator('#mj-apikey').waitFor()
    assert.equal((await status()).connections.length,2)
    await p.locator('dialog').getByTitle('关闭').click()
    await p.keyboard.press('Control+s')
    await p.waitForTimeout(200)
    assert.equal(store.load().books[0].volumes[0].chapters[0].text,quote+rest)
    const manuscript=JSON.stringify(store.load())
    assert.ok(!manuscript.includes(key)&&!manuscript.includes(endpoint)&&!manuscript.includes('novel-2'))
    assert.deepEqual(errors,[])
    console.log('PASS model switching, endpoint isolation, keyless loopback, manual model, streaming, removal and local manuscript privacy')
  }catch(e){
    if(p&&!p.isClosed()){await snap('ai-connection-error');console.error(errors)}
    throw e
  }finally{
    await app?.close()
    server.closeAllConnections()
    await new Promise(r=>server.close(r))
    if(fs.realpathSync(dir)===dir&&path.dirname(dir)===checks&&path.basename(dir).startsWith('connections-'))fs.rmSync(dir,{recursive:true,maxRetries:5,retryDelay:180})
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
