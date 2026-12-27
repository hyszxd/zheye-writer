'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const http=require('node:http')
const {createConnections,endpoint}=require('../src/main/connections.cjs')

const deepKey='deepseek-offline-example'
const key='custom-offline-example'
const model='my-chat'
const prompt='小说片段_不应随测试提交'
const messages=[{role:'user',content:prompt,other:'不可见'}]
const demo={name:'本机',base:'https://writer.example.test/v1',model,key}
function setup(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zheye-api-'))
  t.after(()=>{if(path.dirname(dir)===os.tmpdir()&&path.basename(dir).startsWith('zheye-api-'))fs.rmSync(dir,{recursive:true,force:true})})
  // Test double, verifies that Electron's secret storage is used in both directions.
  const safeStorage={isEncryptionAvailable:()=>true,
    encryptString:s=>Buffer.from(s,'utf16le'),decryptString:b=>b.toString('utf16le')}
  function open(){
    const api={}
    const app=createConnections({dir,safeStorage,handle:(name,fn)=>{api[name]=fn}})
    return {...app,api}
  }
  return {dir,safeStorage,open,...open()}
}
test('API 路径规整、局域网支持及公网明文拦截',()=>{
  assert.equal(endpoint(' https://example.test/base/v1/chat/completions/ '),'https://example.test/base/v1')
  assert.equal(endpoint('https://example.test/models/'),'https://example.test')
  for(const host of ['127.0.0.1','localhost','[::1]','10.1.1.1','172.16.0.5','192.168.0.50']) {
    assert.equal(endpoint('http://'+host+':1234/v1/'),'http://'+host+':1234/v1')
  }
  for(const url of ['http://example.test','http://192.168.0.1.bad.example','https://example.test/v1?sk=abc','https://a:pw@example.test','file:///bad','ftp://bad','localhost:9911']){
    assert.throws(()=>endpoint(url))
  }
})
test('内置密钥独立、自定义多配置重载，模型切换、移除和地址隔离',async t=>{
  const {api,dir,open,generate,boot}=setup(t)
  assert.equal(boot().hasKey,false)
  api.key(deepKey)
  const info=api.aiSave({...demo,models:[model,'b','b',null]})
  assert.deepEqual(info.models,[model,'b'])
  assert.ok(!JSON.stringify(info).includes(key))
  assert.ok(!fs.readFileSync(path.join(dir,'connections.bin')).includes(key))
  const a=info.activeConnection
  const b=api.aiSave({name:'第二个',base:'http://localhost:8088/v1',model:'测试'}).activeConnection
  assert.equal(open().boot().activeConnection,b)
  assert.equal(boot().hasKey,true)
  assert.equal(boot().connections[2].hasKey,false)
  const first=api.aiSelect(a,'b').connections[1]
  assert.equal(first.model,'b')
  assert.throws(()=>api.aiSave({...first,base:'https://other.example/'}),/重新填写/)
  const fn=t.mock.method(globalThis,'fetch',async()=>Response.json({data:[{id:'b'}]}))
  await assert.rejects(api.aiModels({...first,base:demo.base+'/new'}),/重新填写/)
  await assert.rejects(generate({model:'b',connectionId:b,messages}),/切换/)
  await assert.rejects(generate({model,connectionId:a,messages}),/切换/)
  assert.equal(fn.mock.callCount(),0)
  assert.deepEqual(await api.aiModels(first),['b'])
  assert.equal(fn.mock.calls[0].arguments[1].headers.Authorization,'Bearer '+key)
  await api.testKey('')
  assert.equal(fn.mock.calls[1].arguments[1].headers.Authorization,'Bearer '+deepKey)
  api.aiRemove(a)
  assert.equal(boot().activeConnection,'deepseek')
  api.aiRemove(b)
  assert.equal(boot().connections.length,1)
  assert.equal(boot().hasKey,true)
  assert.equal(api.key(null),false)
  assert.equal(boot().hasKey,false)
})
test('模型名单、测试消息与正文请求分开，非流式温度、上限和私有字段控制',async t=>{
  const {api,generate}=setup(t)
  const fetch=t.mock.method(globalThis,'fetch',async(_,o)=>o.method==='GET'?
    Response.json({data:[{id:model},{id:key}]}):
    Response.json({choices:[{finish_reason:'stop',message:{reasoning_content:'思考内容',content:'正文'}}]}))
  const draft={...demo,stream:false,temperature:'0',maxTokens:'1024',tokenField:'max_completion_tokens',topP:0.7}
  assert.deepEqual(await api.aiModels({...draft,model:''}),[model])
  await api.aiCheck({...draft,messages})
  const {activeConnection:connectionId}=api.aiSave(draft)
  const answer=await generate({connectionId,model,messages,thinking:true})
  assert.equal(answer,'正文')
  const [list,probe,message]=fetch.mock.calls.map(c=>c.arguments)
  assert.equal(list[0],demo.base+'/models')
  assert.equal(list[1].body,undefined)
  assert.equal(probe[0],demo.base+'/chat/completions')
  assert.equal(JSON.parse(probe[1].body).messages[0].content,'请只回复 OK。')
  assert.ok(!probe[1].body.includes(prompt))
  assert.deepEqual(JSON.parse(message[1].body),{model,stream:false,temperature:0,top_p:0.7,max_completion_tokens:1024,messages:[{role:'user',content:prompt}]})
  for(const call of [list,probe,message])assert.equal(call[1].redirect,'error')
})
test('本机 HTTP 无密钥，模型可手填，SSE 分片、停止、错误内容脱敏',async t=>{
  const {api,generate}=setup(t)
  const calls=[]
  const server=http.createServer((req,res)=>{
    calls.push({path:req.url,auth:req.headers.authorization})
    if(req.url==='/v1/models'){res.writeHead(404).end(prompt+key);return}
    if(req.url==='/v2/chat/completions'){res.writeHead(401).end(prompt+key);return}
    req.resume()
    res.writeHead(200,{'content-type':'text/event-stream'})
    res.write('data: {"choices":[{"delta":{"content":"夜')
    res.write('雨"}}]}\n\n')
    res.end('data: {"choices":[{"delta":{"content":"又来。"},"finish_reason":"stop"}]}\n\n')
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>{server.closeAllConnections();server.close()})
  const base='http://127.0.0.1:'+server.address().port
  const local={name:'本地免密',base:base+'/v1/chat/completions',model}
  await assert.rejects(api.aiModels(local),e=>/手动/.test(e.message)&&!e.message.includes(prompt))
  const {activeConnection:connectionId}=api.aiSave(local)
  const deltas=[]
  const opts={connectionId,model,messages}
  assert.equal(await generate({...opts,onDelta:t=>deltas.push(t)}),'夜雨又来。')
  assert.deepEqual(deltas,['夜雨','又来。'])
  assert.equal(calls[1].auth,undefined)
  await assert.rejects(generate({...opts,signal:AbortSignal.abort()}),{name:'AbortError'})
  assert.equal(calls.length,2)
  await assert.rejects(api.aiCheck({...local,base:base+'/v2',key}),e=>!e.message.includes(prompt)&&!e.message.includes(key))
})
test('模型参数与密钥错误拒写，保存失败不改变活动连接',async t=>{
  const {api,safeStorage}=setup(t)
  for(const patch of [{model:''},{temperature:3},{topP:-1},{maxTokens:1.5},{key:'newline\nsecret'}])assert.throws(()=>api.aiSave({...demo,...patch}))
  const p=api.aiSave(demo).connections[1]
  assert.equal(api.aiSave({...p,clearKey:true}).connections[1].hasKey,false)
  safeStorage.isEncryptionAvailable=()=>false
  assert.throws(()=>api.aiSelect('deepseek'),/加密/)
  assert.equal(api.aiStatus().activeConnection,p.id)
})
