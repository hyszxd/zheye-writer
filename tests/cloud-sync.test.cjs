'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {createStore}=require('../src/main/store.cjs')
const {createCloud}=require('../src/main/cloud.cjs')
const {createTransport}=require('../src/main/cloud-transport.cjs')
const {bookKey,decode,describe,fingerprint}=require('../src/main/cloud-format.cjs')

const fixture=()=>({
  id:'novel-1', title:'借一封未寄的信', author:'折页行舟测试', updated:123456,
  active:'chapter', outline:'围绕一封无人认领的信。',daily:{},notes:[],
  volumes:[{id:'volume',title:'正文',chapters:[{
    id:'chapter',title:'第一章',text:'他推开门。',summary:'一封信',history:[]
  }]}]
})
const privateCredential='MOCK-API-KEY-NEVER-PUBLISH'
const passphrase='虚构测试口令-only-for-this-test'
const key=bookKey(fixture())
const localDir=folder=>({mode:'folder',space:'折页行舟 测试',folder,books:['novel-1'],interval:0})
const content=b=>b.volumes[0].chapters[0].text
const revision=(book,text)=>{
  const copy=structuredClone(book)
  copy.volumes[0].chapters[0].text=text
  return copy
}
const data=book=>({
  version:1,books:book?[book]:[],active:book?.id||'',
  prefs:{token:privateCredential},
  trash:[{title:'不该同步的回收站'}]
})

// No secrets, network drives or real user profiles. This reversible test double
// stands in for Electron safeStorage; the production cloud payload codec runs as is.
const safeStorage={
  isEncryptionAvailable:()=>true,
  encryptString:s=>Buffer.from(s).reverse(),
  decryptString:b=>Buffer.from(b).reverse().toString()
}

function setup(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'zheye-cloud-sync-'))
  const folder=path.join(root,'网盘')
  fs.mkdirSync(folder)
  const instances=[]
  function device(name,book,transport=createTransport){
    const dir=path.join(root,name)
    fs.mkdirSync(dir,{recursive:true})
    const store=createStore(path.join(dir,'library'))
    if(book!==undefined)store.save(data(book))
    const call={},events=[]
    const cloud=createCloud({
      dir,safeStorage,transport,window:()=>null,
      locations:{store:()=>store,checkCloudFolder:target=>{
        assert.equal(path.dirname(target),folder)
      }},
      dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[folder]})},
      handle:(key,fn)=>{call[key]=fn},
      notify:state=>events.push(state)
    })
    cloud.start()
    instances.push(cloud)
    return {call,cloud,events,dir,
      local:()=>store.load()?.books[0],
      save:b=>{store.save(data(b));cloud.localChanged()},
      async enable(options={}){
        const target=await call.cloudPick()
        return call.cloudEnable({...localDir(target),...options})
      }}
  }
  t.after(()=>{
    for(const d of instances)d.close()
    assert.equal(path.dirname(root),os.tmpdir())
    assert.match(path.basename(root),/^zheye-cloud-sync-\w+$/)
    fs.rmSync(root,{recursive:true,maxRetries:6,retryDelay:100})
  })
  return {folder,device}
}
const row=state=>state.rows.find(r=>r.key===key)
const same=(a,b)=>assert.equal(fingerprint(a),fingerprint(b))

test('first upload, second device downloads, one-sided update then divergent copies, stale conflict guard, resolution and history',async t=>{
  const {folder,device}=setup(t)
  const initial=fixture(),a=device('A',initial),b=device('B',null)
  assert.equal(a.call.cloudStatus().configured,false)
  assert.deepEqual(fs.readdirSync(folder),[])
  const draft=localDir(await a.call.cloudPick())
  assert.deepEqual(await a.call.cloudTest(draft),{books:0,versions:0})
  assert.equal(a.call.cloudStatus().configured,false)
  const first=row(await a.enable())
  assert.equal(first.type,'sent')
  assert.equal(first.versions.length,1)
  const received=row(await b.enable({books:[]}))
  assert.equal(received.type,'remote')
  assert.equal(b.local(),undefined)
  const imported=await b.call.cloudPreview(received.heads[0])
  same(imported,initial)
  b.save(imported)
  assert.equal(row(await b.enable()).type,'clean')
  const revised=revision(initial,'她推开门。')
  a.save(revised)
  assert.equal(a.call.cloudStatus().pending,true)
  assert.equal(row(await a.call.cloudSync()).type,'sent')
  const remote=row(await b.call.cloudSync())
  assert.equal(remote.type,'behind')
  same(b.local(),initial)
  const alternative=revision(initial,'一个陌生人推开门。')
  b.save(alternative)
  const conflict=row(await b.call.cloudSync())
  assert.equal(conflict.type,'conflict')
  assert.equal(conflict.versions.length,2)
  same(await b.call.cloudPreview(conflict.heads[0]),revised)
  same(b.local(),alternative)
  await assert.rejects(b.call.cloudSync({key,heads:first.heads}),/变化|重新/)
  await assert.rejects(b.call.cloudSync({key,heads:conflict.heads,expectedContent:fingerprint(initial)}),/变化|重新/)
  const merged=revision(initial,'她推开门，陌生人站在门后。')
  b.save(merged)
  const resolved=row(await b.call.cloudSync({key,heads:conflict.heads,expectedContent:fingerprint(merged)}))
  assert.equal(resolved.type,'sent')
  assert.equal(resolved.versions.length,3)
  same(await b.call.cloudPreview(first.heads[0]),initial)
  const updated=row(await a.call.cloudSync())
  assert.equal(updated.type,'behind')
  a.save(await a.call.cloudPreview(updated.heads[0]))
  assert.equal(row(await a.call.cloudSync()).type,'clean')
  same(a.local(),merged)
  // A cursor-only change is not a cloud revision.
  const moved={...a.local(),updated:123456789}
  moved.volumes[0].chapters[0].cursor=1
  a.save(moved)
  assert.equal(row(await a.call.cloudSync()).versions.length,3)
  const source=path.join(folder,draft.space,first.heads[0])
  const decoded=await decode(fs.readFileSync(source),first.heads[0],'')
  assert.ok(!JSON.stringify(decoded).includes(privateCredential))
  assert.equal(decoded.prefs,undefined)
  assert.equal(decoded.trash,undefined)
})

test('concurrent writers on the same synchronized folder produce separate tips and an immutable two-parent resolution',async t=>{
  const {device}=setup(t)
  let release,waiting=0,hold=false
  const gate=new Promise(resolve=>{release=resolve})
  const transport=(config,signal)=>{
    const inner=createTransport(config,signal)
    return {...inner,async put(name,bytes){
      if(hold){if(++waiting===2)release();await gate}
      return inner.put(name,bytes)
    }}
  }
  const initial=fixture()
  const a=device('A',initial,transport),b=device('B',initial,transport)
  await a.enable();await b.enable()
  a.save(revision(initial,'A 版本。'));b.save(revision(initial,'B 版本。'))
  hold=true
  await Promise.all([a.call.cloudSync(),b.call.cloudSync()])
  hold=false
  const c=row(await a.call.cloudSync())
  assert.equal(c.type,'conflict')
  assert.equal(c.heads.length,2)
  const items=[]
  for (const name of c.heads) items.push(await a.call.cloudPreview(name))
  assert.deepEqual(items.map(content).sort(),['A 版本。','B 版本。'])
  const resolved=row(await a.call.cloudSync({key,heads:c.heads}))
  assert.equal(resolved.heads.length,1)
  assert.equal(resolved.versions.length,4)
  assert.deepEqual(describe(resolved.heads[0]).parents.sort(),c.heads.map(n=>describe(n).id).sort())
})

test('offline, cancellation, retry, pause, restart and unlink preserve the remote and the manuscript',async t=>{
  const {folder,device}=setup(t)
  let offline=false,waiting=false
  function transport(c,signal){
    const actual=createTransport(c,signal)
    return {...actual,async list(){
      signal.throwIfAborted()
      if(offline)throw Error('模拟离线')
      if(waiting)await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('取消')),{once:true}))
      return actual.list()
    }}
  }
  const a=device('A',fixture(),transport)
  const first=row(await a.enable())
  const revised=revision(fixture(),'离线时写下的句子。')
  offline=true;a.save(revised)
  await assert.rejects(a.call.cloudSync(),/离线/)
  assert.ok(a.call.cloudStatus().pending)
  same(a.local(),revised)
  offline=false;waiting=true
  const running=a.call.cloudSync()
  await assert.rejects(a.call.cloudSync(),/正在/)
  a.call.cloudCancel()
  await assert.rejects(running,/已停止/)
  waiting=false
  assert.equal(row(await a.call.cloudSync()).type,'sent')
  assert.equal(a.call.cloudStatus().pending,false)
  const dir=path.join(folder,localDir(folder).space)
  assert.equal(fs.readdirSync(dir).length,2)
  a.cloud.close()
  const restarted=device('A')
  assert.equal(row(await restarted.call.cloudSync()).type,'clean')
  assert.equal(restarted.call.cloudPause().config.enabled,false)
  await assert.rejects(restarted.call.cloudSync(),/启用/)
  await assert.rejects(restarted.call.cloudPreview(first.heads[0]),/启用/)
  assert.equal(restarted.call.cloudForget().configured,false)
  assert.equal(fs.existsSync(path.join(a.dir,'cloud-account.bin')),false)
  assert.equal(fs.readdirSync(dir).length,2)
  same(restarted.local(),revised)
})

test('an automatic interval retries an offline change, survives restart, and stops when paused',async t=>{
  const {device}=setup(t)
  let timer,online=true
  const set=globalThis.setTimeout,clear=globalThis.clearTimeout
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{
    if(ms!==60000&&ms!==1800)return set(fn,ms,...args)
    timer={fn,ms}
    return timer
  })
  t.mock.method(globalThis,'clearTimeout',handle=>{
    if(timer&&handle===timer)timer=undefined
    else clear(handle)
  })
  const transport=(cfg,signal)=>{
    if(!online)throw Error('网络已断开')
    return createTransport(cfg,signal)
  }
  const a=device('A',fixture(),transport)
  await a.enable({interval:1})
  assert.equal(timer.ms,60000)
  a.save(revision(fixture(),'离线草稿'))
  online=false
  await timer.fn()
  assert.ok(a.cloud.status().pending)
  assert.match(a.cloud.status().error,/断开/)
  assert.equal(timer.ms,60000)
  online=true
  await timer.fn()
  assert.equal(row(a.cloud.status()).type,'sent')
  assert.equal(row(a.cloud.status()).versions.length,2)
  assert.equal(a.cloud.status().pending,false)
  a.cloud.close()
  assert.equal(timer,undefined)
  const reopened=device('A')
  assert.equal(timer.ms,1800)
  await timer.fn()
  assert.equal(row(reopened.cloud.status()).type,'clean')
  reopened.call.cloudPause()
  assert.equal(timer,undefined)
})

test('a previously synchronized but now missing remote is not silently re-created',async t=>{
  const {device,folder}=setup(t)
  const original=fixture(),a=device('A',original)
  await a.enable()
  const space=path.join(folder,localDir(folder).space)
  const moved=path.join(folder,'earlier')
  fs.renameSync(space,moved)
  assert.equal(row(await a.call.cloudSync()).type,'missing')
  assert.deepEqual(fs.readdirSync(space),[])
  assert.equal(fs.readdirSync(moved).length,1)
  same(a.local(),original)
})

test('encrypted cloud refuses incorrect credentials or damaged payload without changing either local copy',async t=>{
  const {device,folder}=setup(t)
  const opts={encrypted:true,secret:passphrase}
  const a=device('A',fixture()),b=device('B',null)
  const first=row(await a.enable(opts)),name=first.heads[0]
  assert.equal(describe(name).encrypted,true)
  const file=path.join(folder,localDir(folder).space,name)
  const bytes=fs.readFileSync(file)
  assert.ok(!bytes.includes(Buffer.from(fixture().title)))
  assert.ok(!JSON.stringify(a.events).includes(passphrase))
  await assert.rejects(b.enable({...opts,secret:'not-the-right-password'}),/解密|口令/)
  await assert.rejects(b.enable({encrypted:false}),/加密/)
  assert.equal(b.call.cloudStatus().configured,false)
  await b.enable({...opts,books:[]})
  same(await b.call.cloudPreview(name),fixture())
  const damaged=Buffer.from(bytes)
  damaged[damaged.length-2]^=1
  fs.writeFileSync(file,damaged)
  await assert.rejects(b.call.cloudPreview(name),/解密|损坏|不完整/)
  await assert.rejects(a.call.cloudSync(),/解密|损坏|不完整/)
  assert.equal(a.call.cloudStatus().rows[0].type,'failed')
  assert.equal(b.local(),undefined)
  same(a.local(),fixture())
})

test('first upload requires a verified readback and fails paused without modifying local text',async t=>{
  const {device}=setup(t)
  const a=device('first',fixture(),(c,signal)=>{
    const inner=createTransport(c,signal)
    return {...inner,read:async()=>Buffer.from('invalid remote payload')}
  })
  await assert.rejects(a.enable({interval:5}),/校验/)
  assert.equal(a.call.cloudStatus().config.enabled,false)
  assert.equal(a.call.cloudStatus().rows[0].type,'failed')
  same(a.local(),fixture())
})

test('WebDAV round-trip through loopback only, scoped credentials, opt-in book selection, network retry',async t=>{
  const {device}=setup(t)
  const remote=new Map(), requests=[]
  let online=true,created=false
  const password='应用密码测试',user='用户'
  const auth='Basic '+Buffer.from(user+':'+password).toString('base64')
  const server=http.createServer(async(req,res)=>{
    const chunks=[]
    for await(const b of req)chunks.push(b)
    const body=Buffer.concat(chunks)
    requests.push({method:req.method,path:req.url,valid:req.headers.authorization===auth})
    if(!online)return res.writeHead(503).end()
    if(req.headers.authorization!==auth)return res.writeHead(401).end()
    if(req.method==='MKCOL'){created=true;return res.writeHead(201).end()}
    if(!created)return res.writeHead(404).end()
    if(req.method==='PROPFIND'){
      let xml='<D:multistatus xmlns:D="DAV:">'
      for(const name of remote.keys())xml+='<D:response><D:href>'+req.url+name+'</D:href></D:response>'
      return res.writeHead(207,{'Content-Type':'application/xml'}).end(xml+'</D:multistatus>')
    }
    const name=req.url.split('/').at(-1)
    if(req.method==='PUT'){
      if(req.headers['if-none-match']!=='*'||remote.has(name))return res.writeHead(412).end()
      remote.set(name,body);return res.writeHead(201).end()
    }
    if(!remote.has(name))return res.writeHead(404).end()
    res.writeHead(200).end(remote.get(name))
  })
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  t.after(()=>{server.closeAllConnections();server.close()})
  const url='http://127.0.0.1:'+server.address().port+'/dav/'
  const opts={mode:'webdav',url,user,password,secret:passphrase,encrypted:true,books:['novel-1'],space:'折页行舟',interval:0}
  const source=fixture()
  source.privateKey=privateCredential
  const a=device('A',source),b=device('B',null)
  const state=data(source)
  state.books.push({...fixture(),id:'unselected',title:'另一本未授权的作品'})
  createStore(path.join(a.dir,'library')).save(state)
  const first=row(await a.call.cloudEnable(opts))
  assert.equal(first.type,'sent')
  assert.equal(remote.size,1)
  const [name,bytes]=remote.entries().next().value
  const received=await decode(bytes,name,passphrase)
  assert.equal(received.title,source.title)
  for(const secret of [privateCredential,password,passphrase,'另一本未授权的作品','不该同步的回收站']){
    assert.ok(!JSON.stringify(received).includes(secret))
    assert.ok(!JSON.stringify(a.events).includes(secret))
  }
  const entry=row(await b.call.cloudEnable({...opts,books:[]}))
  assert.equal(entry.type,'remote')
  assert.deepEqual(await b.call.cloudPreview(entry.heads[0]),received)
  const before=requests.length
  await assert.rejects(a.call.cloudTest({...opts,password:'',url:url+'elsewhere/'}),/重新输入/)
  assert.equal(requests.length,before)
  online=false
  a.save(revision(fixture(),'网络恢复后再同步。'))
  await assert.rejects(a.call.cloudSync(),/503/)
  assert.equal(a.call.cloudStatus().pending,true)
  online=true
  assert.equal(row(await a.call.cloudSync()).type,'sent')
  assert.equal(remote.size,2)
  assert.ok(requests.every(x=>x.valid&&x.path.startsWith('/dav/'+encodeURIComponent('折页行舟')+'/')))
})
