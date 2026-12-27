'use strict'
// node scripts/test-lan-ui.cjs [path/to/折页行舟.exe]
// Substitute only a loopback adapter in a disposable Electron process.
// No adapter in the host's real network is ever opened by this test.
const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const https=require('node:https')
const tls=require('node:tls')
const assert=require('node:assert/strict')
const {_electron}=require('playwright-core')
const {createStore}=require('../src/main/store.cjs')
const {serializeBook,readBook}=require('../src/main/project.cjs')
const root=path.resolve(__dirname,'..')
const exe=process.argv[2]&&path.resolve(process.argv[2])
const temp=path.join(root,'.check')
const ip='127.0.0.1'

const sample={id:'test',title:'屋檐下的春天',author:'',outline:'一封迟到的信',notes:[],active:'c1',daily:{},
  updated:Date.now(),volumes:[{id:'v',title:'正文',chapters:[
    {id:'c1',title:'第一章 落雨',text:'她敲了三下。',summary:'门后的回声',history:[]},
    {id:'c2',title:'第二章 窗边',text:'灯没有亮。',summary:'',history:[]}
  ]}]}

async function simulatedPhone(status){
  const [version,host,port,direction,pin,token]=status.code.split('|')
  assert.equal(host,ip)
  assert.equal(version,'ZYE1')
  assert.equal(direction,status.direction)
  const nonce=crypto.randomBytes(16).toString('hex')
  const ca=await new Promise((resolve,reject)=>{
    // Only inspect the self-signed certificate during this initial handshake.
    // Never send credentials until the QR fingerprint and SAN match.
    const socket=tls.connect({host,port,rejectUnauthorized:false},()=>{
      const {raw}=socket.getPeerCertificate()
      socket.destroy()
      try{
        assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),pin)
        const cert=new crypto.X509Certificate(raw)
        assert.equal(cert.checkIP(host),host)
        resolve(cert.toString())
      }catch(e){reject(e)}
    })
    socket.once('error',reject)
  })
  return (route,data)=>new Promise((resolve,reject)=>{
    const req=https.request({host,port,ca,agent:false,method:data?'POST':'GET',path:route,timeout:5000,
      headers:{'Authorization':'Bearer '+token,'X-Zheye-Client':nonce,
        'Content-Type':route==='/book'?'application/octet-stream':'application/json','Content-Length':data?.length||0}
    },res=>{
      const parts=[]
      res.on('data',b=>parts.push(b))
      res.on('error',reject)
      res.on('end',()=>{
        const bytes=Buffer.concat(parts)
        const body=res.headers['content-type'].includes('json')?JSON.parse(bytes.toString()):readBook(bytes)
        resolve({code:res.statusCode,body})
      })
    })
    req.on('error',reject)
    req.on('timeout',()=>req.destroy(Error('局域网测试超时')))
    req.end(data)
  })
}
async function main(){
  fs.mkdirSync(temp,{recursive:true})
  assert.equal(fs.realpathSync(temp),temp)
  const profile=fs.mkdtempSync(path.join(temp,'transfer-'))
  const store=createStore(path.join(profile,'library'))
  store.save({version:1,books:[sample],active:sample.id,prefs:{}})
  let app,p
  const button=name=>p.getByRole('button',{name,exact:true}).first()
  const click=name=>button(name).click()
  const shot=name=>p.screenshot({path:path.join(temp,name+'.png'),scale:'css'})
  const errors=[]
  try{
    app=await _electron.launch({cwd:root,executablePath:exe||require('electron'),timeout:18000,
      args:[...(exe?[]:['.']),'--user-data-dir='+profile,'--disable-gpu','--disable-background-networking',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']})
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile)
    p=await app.firstWindow()
    p.setDefaultTimeout(5500)
    p.on('pageerror',e=>errors.push(e.message))
    await p.waitForSelector('.cm-content')
    await app.evaluate(({app,BrowserWindow,ipcMain})=>{
      const win=BrowserWindow.getAllWindows()[0]
      win.setSize(1300,870)
      const load=process.getBuiltinModule('node:module').createRequire(app.getAppPath()+'/package.json')
      const {createLan}=load('./src/main/lan.cjs')
      const handle=(name,fn)=>{
        ipcMain.removeHandler(name)
        ipcMain.handle(name,async(e,...args)=>{
          try{
            if(e.sender!==win.webContents)throw Error('Wrong window')
            return {ok:true,data:await fn(...args)}
          }catch(e){return {ok:false,error:e.message}}
        })
      }
      const lan=createLan({loopback:true,handle,notify:s=>{if(!win.isDestroyed())win.webContents.send('lanUpdate',s)}})
      win.on('closed',lan.close)
    })
    const status=()=>p.evaluate(()=>window.zheye.lanStatus())
    const start=async direction=>{
      await click('手机互传')
      assert.equal((await status()).phase,'idle')
      const startButton=button(direction==='send'?'发送当前作品':'接收手机作品')
      await p.waitForFunction(()=>document.querySelector('.lt-directions button')?.disabled===false)
      const selected=await p.locator('#lt-ip').inputValue()
      assert.equal(selected,ip)
      if(direction==='send')await shot('lan-start')
      await startButton.click()
      await p.waitForSelector('.lt-pair img')
      const s=await status()
      assert.equal(s.direction,direction)
      return simulatedPhone(s)
    }
    const connect=async request=>{
      const response=await request('/hello',Buffer.from(JSON.stringify({device:'测试手机'})))
      assert.equal(response.body.phase,'confirm')
      await p.waitForSelector('.lt-digits')
      assert.equal(await p.locator('.lt-digits').textContent(),response.body.phrase)
      return response.body
    }
    const first=await start('send')
    await connect(first)
    assert.equal((await first('/book')).code,403)
    await click('拒绝')
    await p.waitForSelector('.lt-directions')
    assert.equal((await status()).phase,'idle')
    await p.keyboard.press('Escape')
    const closed=await start('receive')
    await p.keyboard.press('Escape')
    await p.waitForFunction(async()=>((await window.zheye.lanStatus()).phase==='idle'))
    await assert.rejects(closed('/state'))
    console.log('PASS opening the UI leaves sharing off, rejection and dialog close disable the listener')

    const down=await start('send')
    await connect(down)
    await shot('lan-confirm')
    await click('允许发送')
    await p.waitForSelector('.lt-center .spin')
    assert.deepEqual((await down('/book')).body,sample)
    await click('完成')
    const up=await start('receive')
    await connect(up)
    await click('允许接收')
    await p.waitForSelector('.lt-center .spin')
    const received=structuredClone(sample)
    received.volumes[0].chapters[0].text='她在门外敲了三下，又敲了三下。'
    received.volumes[0].chapters[1].text='这扇窗亮了。'
    received.marks=[{id:'m',kind:'回头改',time:Date.now(),text:'这句可再斟酌',at:0,chapterId:'c1',quote:'敲了三下',done:false}]
    assert.equal((await up('/book',serializeBook(received))).body.phase,'received')
    await p.waitForSelector('.lt-review')
    assert.deepEqual(store.load().books,[sample])
    await p.getByLabel('采用手机 · 回头改').check()
    await p.getByLabel('采用手机 · 第一章 落雨').check()
    await shot('lan-compare')
    await click('合并 2 项')
    await click('确认合并所选项')
    await p.locator('dialog').waitFor({state:'detached'})
    const books=store.load().books
    assert.equal(books.length,2)
    assert.deepEqual(books[0].marks,received.marks)
    assert.equal(books[0].volumes[0].chapters[0].text,received.volumes[0].chapters[0].text)
    assert.equal(books[0].volumes[0].chapters[1].text,sample.volumes[0].chapters[1].text)
    assert.deepEqual(books[1].volumes,sample.volumes)
    assert.notEqual(books[1].id,sample.id)
    assert.equal((await status()).phase,'idle')
    const other=await start('receive')
    await connect(other)
    await click('允许接收')
    await p.waitForSelector('.lt-center .spin')
    const newBook={...received,id:'second',title:'另一部新作'}
    assert.equal((await other('/book',serializeBook(newBook))).code,200)
    await p.waitForSelector('.lt-review')
    assert.equal(store.load().books.length,2)
    assert.equal(await p.locator('.dialogFoot button').count(),1)
    await click('加入书架')
    await p.locator('dialog').waitFor({state:'detached'})
    assert.deepEqual(store.load().books[0],newBook)
    assert.deepEqual(errors,[])
    console.log('PASS pinned TLS, pairing approval, one-book send, selective chapter and annotation merge with backup')
  }catch(e){
    if(p&&!p.isClosed())await shot('lan-error').catch(()=>{})
    throw e
  }finally{
    if(app)await app.close()
    assert.equal(fs.realpathSync(profile),profile)
    assert.equal(path.dirname(profile),temp)
    assert.match(path.basename(profile),/^transfer-[A-Za-z0-9]{6}$/)
    fs.rmSync(profile,{recursive:true,maxRetries:8,retryDelay:250})
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
