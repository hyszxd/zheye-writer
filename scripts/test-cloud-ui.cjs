'use strict'
// node scripts/test-cloud-ui.cjs [path/to/折页行舟.exe]
// Two isolated Windows profiles and a local stand-in for a desktop sync client.
// Only the OS directory picker is stubbed. The app does its own encryption,
// storage, discovery, conflict comparison and publication via the real IPC API.
const { _electron } = require('playwright-core')
const path=require('node:path')
const fs=require('node:fs')
const http=require('node:http')
const assert=require('node:assert/strict')
const {createStore}=require('../src/main/store.cjs')

const root=path.resolve(__dirname,'..')
const output=path.join(root,'.check')
fs.mkdirSync(output,{recursive:true})
const temp=fs.mkdtempSync(path.join(output,'cloud-ui-'))
const folder=path.join(temp,'云盘同步')
fs.mkdirSync(folder)
const dir=path.join(folder,'Zheye')
const exe=process.argv[2]&&path.resolve(process.argv[2])
const profile=name=>path.join(temp,'device-'+name)
const library=name=>createStore(path.join(profile(name),'library'))
const files=()=>fs.readdirSync(dir).filter(file=>file.endsWith('.mjsave'))
const passphrase='offline-test-only-云档-001'
const first='江边的雾升起来时，老渡口的钟响了。\n\n阿夏翻过船票，背面写着她的名字。'
const second='“今晚不开船。”\n\n船长把绳索从木桩上解下，放在了她的脚边。'
const firstA='江边的雾散了一半，老渡口的钟响了三下。\n\n阿夏翻过船票，背面是她小时候的字迹。'
const secondB='“今晚只载一个人。”\n\n船长把绳索从木桩上解下，朝她伸出手。'
function book(id,title){
  const chapters=['第一章　船票','第二章　渡口'].map((title,i)=>({id:id+'-ch'+i,title,text:[first,second][i],summary:'',history:[]}))
  return {id,title,author:'林屿',updated:Date.now(),active:chapters[0].id,outline:'渡口夜雨。',daily:{},
    notes:[{id:'note-'+id,kind:'人物',title:'阿夏',text:'灯塔管理员'}],
    volumes:[{id:'v-'+id,title:'正文',chapters}]}
}
const novel=book('novel','渡口来信')
const other=book('other','山中旧事')
const scratch=book('scratch','窗外的灯')
const texts=b=>b.volumes[0].chapters.map(c=>c.text)
const getNovel=name=>library(name).load().books.find(b=>b.id===novel.id)
function seed(name,books){
  library(name).save({version:1,active:books[0].id,books,prefs:{}})
}

let app,p
const errors=[]
const button=(name,base=p)=>base.getByRole('button',{name,exact:true}).first()
const click=(name,base)=>button(name,base).click()
const snap=name=>p.screenshot({path:path.join(output,name+'.png'),scale:'css'})
const status=()=>p.evaluate(()=>window.zheye.cloudStatus())
const cloudOpen=()=>p.locator('button[aria-label="云存档"]').first().click()
const bookRow=()=>p.locator('.cs-book').filter({hasText:novel.title})
const stateText=async value=>bookRow().locator('.cs-tag').filter({hasText:value}).waitFor()
const press=key=>p.keyboard.press(key)
const untilIdle=async(previous=-1)=>{
  const end=Date.now()+6000
  while(Date.now()<end){
    const next=await status()
    if(!next.busy&&(next.lastTime>previous||next.error))return next
    await p.waitForTimeout(25)
  }
  throw Error('等待云状态更新超时')
}
async function launch(name){
  app=await _electron.launch({
    executablePath:exe||require('electron'),cwd:root,timeout:18000,
    args:[...(exe?[]:['.']),'--user-data-dir='+profile(name),'--disable-gpu','--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']
  })
  assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile(name))
  p=await app.firstWindow()
  p.setDefaultTimeout(5500)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,140))})
  await p.locator('.cm-content').waitFor()
  await app.evaluate(({dialog,BrowserWindow},folder)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})
    BrowserWindow.getAllWindows()[0].setSize(1360,940)
  },folder)
  await p.waitForTimeout(120)
}
async function close(){
  await app.close()
  app=null
}
async function edit(index,value){
  await p.locator('.chap').nth(index).click()
  await p.locator('.cm-content').click()
  await press('Control+a')
  await p.keyboard.insertText(value)
  await press('Control+s')
  await p.locator('.saveState').filter({hasText:'已自动保存'}).waitFor()
}
async function probeWebdav(config){
  const user='本地测试用户',password='only-a-test-password'
  const expected='Basic '+Buffer.from(user+':'+password,'utf8').toString('base64')
  const calls=[],objects=new Map()
  const server=http.createServer(async(req,res)=>{
    const chunks=[]
    for await(const data of req)chunks.push(data)
    calls.push({method:req.method,path:req.url,authenticated:req.headers.authorization===expected})
    if(req.headers.authorization!==expected)return res.writeHead(401).end()
    if(req.method==='PUT'){
      if(req.headers['if-none-match']!=='*'||objects.has(req.url))return res.writeHead(412).end()
      objects.set(req.url,Buffer.concat(chunks))
      return res.writeHead(201).end()
    }
    if(req.method==='GET'){
      if(!objects.has(req.url))return res.writeHead(404).end()
      return res.writeHead(200,{'Content-Type':'application/octet-stream'}).end(objects.get(req.url))
    }
    if(req.method!=='PROPFIND')return res.writeHead(405).end()
    const paths=[req.url,...req.headers.depth==='1'?objects.keys():[]]
    const responses=paths.map(href=>'<d:response><d:href>'+href+'</d:href></d:response>').join('')
    res.writeHead(207,{'Content-Type':'application/xml; charset=utf-8'})
    res.end('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">'+responses+'</d:multistatus>')
  })
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  try{
    await config.locator('.cs-modes button').filter({hasText:'WebDAV'}).click()
    await config.getByLabel('WebDAV 地址').fill('http://127.0.0.1:'+server.address().port+'/dav/')
    await config.getByLabel('账号',{exact:true}).fill(user)
    await config.getByLabel('应用密码',{exact:true}).fill(password)
    await config.getByLabel('同步口令').fill(passphrase)
    await config.locator('.cs-choose label').first().locator('input').check()
    await click('测试连接',config)
    await config.locator('.cs-feedback.accent').waitFor()
    assert.ok(calls.length>=1&&calls.every(c=>c.authenticated&&c.method==='PROPFIND'&&c.path==='/dav/Zheye/'))
    assert.equal(objects.size,0)
    assert.equal((await status()).configured,false)
    await config.getByLabel('存档子目录').fill('新空间')
    assert.equal(await config.locator('.cs-choose input:checked').count(),0)
    await config.getByLabel('存档子目录').fill('Zheye')
    await config.getByLabel('同步口令').fill(passphrase)
    await config.locator('.cs-choose label').filter({hasText:novel.title}).locator('input').check()
    await click('启用并同步',config)
    await stateText('已写入')
    assert.equal(objects.size,1)
    assert.ok(![...objects.values()][0].includes(first))
    const uploaded=await status()
    assert.ok(!JSON.stringify(uploaded).includes(password))
    assert.deepEqual(uploaded.config.books,[novel.id])
    await click('版本记录',bookRow())
    await button('另存副本').waitFor()
    const copy=await p.evaluate(name=>window.zheye.cloudPreview(name),uploaded.rows[0].heads[0])
    assert.deepEqual(texts(copy),[first,second])
    assert.ok(calls.some(c=>c.method==='GET'))
    assert.ok(calls.every(c=>c.authenticated&&c.path.startsWith('/dav/Zheye/')))
    await click('返回',p.locator('dialog'))
    await click('移除连接')
    await click('确认移除')
    await config.waitFor()
    assert.equal(objects.size,1)
    assert.equal((await status()).configured,false)
    console.log('PASS local WebDAV: test only lists, target change resets selection, explicit encrypted upload, readback and unlink')
  }finally{
    server.closeAllConnections()
    server.close()
  }
}
async function configure(upload){
  await cloudOpen()
  const config=p.locator('.cs-account')
  if(upload)await probeWebdav(config)
  await click('选择文件夹',config)
  await p.waitForFunction(folder=>document.querySelector('#cloud-directory')?.value===folder,folder)
  const lock=config.locator('.cs-lock')
  await lock.locator('input[type=checkbox]').check()
  const secret=lock.getByLabel('同步口令')
  await secret.fill(passphrase)
  assert.equal(await config.locator('.cs-choose input:checked').count(),0)
  if(upload)await config.locator('.cs-choose label').filter({hasText:novel.title}).locator('input').check()
  await click('测试连接',config)
  await config.locator('.cs-feedback.accent').waitFor()
  assert.equal((await status()).configured,false)
  if(upload){
    assert.equal(files().length,0)
    await snap('cloud-config')
  }
  await click(upload?'启用并同步':'启用并检查云端',config)
  await p.locator('.cs-home').waitFor()
  await untilIdle()
  const saved=await status()
  assert.deepEqual(saved.config.books,upload?[novel.id]:[])
  assert.equal(saved.config.encrypted,true)
  assert.ok(!JSON.stringify(saved).includes(passphrase))
}
async function sync(){
  const before=(await status()).lastTime
  await click('立即同步',p.locator('.cs-home'))
  const result=await untilIdle(before)
  assert.equal(result.error,'')
  return result
}

;(async()=>{
  try{
    seed('A',[novel,other])
    seed('B',[scratch])
    await launch('A')
    await configure(true)
    await stateText('已写入')
    assert.equal(files().length,1)
    const raw=fs.readFileSync(path.join(dir,files()[0]))
    assert.ok(!raw.includes(first)&&!raw.includes(passphrase))
    const vault=fs.readFileSync(path.join(profile('A'),'cloud-account.bin'))
    assert.ok(!vault.includes(passphrase)&&!vault.includes(Buffer.from(passphrase,'utf16le')))
    assert.equal((await status()).rows.length,1)
    await snap('cloud')
    await close()
    console.log('PASS A: choose directory, opt-in, connection test, local vault and encrypted initial publication')

    await launch('B')
    await configure(false)
    await stateText('仅云端')
    assert.equal(getNovel('B'),undefined)
    await click('查看并处理',bookRow())
    await click('接入本机并同步')
    await click('确认接入本机并同步')
    await p.locator('dialog').waitFor({state:'detached'})
    assert.equal(await p.locator('.bookName strong').innerText(),novel.title)
    assert.deepEqual(texts(getNovel('B')),[first,second])
    assert.deepEqual((await status()).config.books,[novel.id])
    assert.equal(files().length,1)
    await edit(1,secondB)
    assert.deepEqual(texts(getNovel('B')),[first,secondB])
    await close()
    console.log('PASS B: browse without uploading, attach remote history, edit second chapter offline')

    await launch('A')
    assert.equal((await status()).config.encrypted,true)
    await edit(0,firstA)
    await cloudOpen()
    const pushed=await sync()
    assert.ok(['sent','clean'].includes(pushed.rows[0].type))
    assert.equal(files().length,2)
    assert.deepEqual(texts(getNovel('A')),[firstA,second])
    await close()
    console.log('PASS A: encrypted configuration after restart, changed first chapter only')

    await launch('B')
    await cloudOpen()
    // Startup discovery is automatic for the selected nonzero interval.
    await stateText('版本冲突')
    assert.deepEqual(texts(getNovel('B')),[first,secondB])
    assert.equal(files().length,2)
    await click('查看并处理',bookRow())
    await p.locator('.cs-review').waitFor()
    assert.equal(await p.locator('.cs-diff-item').count(),2)
    const choose=p.locator('.cs-diff-item').filter({hasText:'第一章'})
    await choose.locator('input').check()
    await p.locator('.cs-diff .df-changed').first().waitFor()
    assert.match(await p.locator('.cs-diff').innerText(),/三下/)
    await snap('cloud-conflict')
    await click('合并 1 项')
    await click('确认按章合并')
    await p.locator('dialog').waitFor({state:'detached'})
    const merged=library('B').load()
    assert.deepEqual(texts(getNovel('B')),[firstA,secondB])
    assert.deepEqual(texts(merged.books.find(b=>b.title.includes('恢复副本'))),[first,secondB])
    assert.ok(merged.books.some(b=>b.id===scratch.id))
    assert.equal(files().length,3)
    const found=(await status()).rows.find(r=>r.localId===novel.id)
    assert.equal(found.versions.length,3)
    const preview=name=>p.evaluate(n=>window.zheye.cloudPreview(n),name)
    assert.deepEqual(texts(await preview(found.heads[0])),[firstA,secondB])
    assert.deepEqual(texts(await preview(found.versions[2].name)),[first,second])
    console.log('PASS B: startup conflict, side-by-side comparison, per-chapter merge, archived local copy and history')

    await cloudOpen()
    await click('暂停同步')
    await button('重新启用').waitFor()
    assert.equal((await status()).config.enabled,false)
    await click('移除连接')
    await click('确认移除')
    await p.locator('.cs-account').waitFor()
    assert.equal((await status()).configured,false)
    assert.equal(fs.existsSync(path.join(profile('B'),'cloud-account.bin')),false)
    assert.equal(files().length,3)
    assert.deepEqual(texts(getNovel('B')),[firstA,secondB])
    assert.deepEqual(errors,[])
    await close()
    console.log('PASS B: pause and unlink keep all three versions and both local copies')
  }catch(e){
    if(p&&!p.isClosed())await snap('cloud-error').catch(()=>{})
    console.error(errors)
    throw e
  }finally{
    if(app)await close()
    if(fs.realpathSync(temp)===temp && path.dirname(temp)===output && /^cloud-ui-\w+$/.test(path.basename(temp))){
      fs.rmSync(temp,{recursive:true,maxRetries:6,retryDelay:250})
    }
  }
})().catch(e=>{console.error(e);process.exitCode=1})
