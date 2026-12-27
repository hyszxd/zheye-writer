'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const crypto=require('node:crypto')
const tls=require('node:tls')
const https=require('node:https')
const {createLan}=require('../src/main/lan.cjs')
const {serializeBook,readBook}=require('../src/main/project.cjs')

const ip='127.0.0.1'
const client=()=>crypto.randomBytes(16).toString('hex')
const fixture=()=>({
  id:'b',title:'桥下晚风',author:'书写测试',outline:'过河。',active:'c',updated:0,daily:{},notes:[],
  volumes:[{id:'v',title:'正文',chapters:[{id:'c',title:'第一章',text:'风停时，码头灯亮了。',summary:'',history:[]}]}]
})
function device(t,opts={}){
  const actions={},events=[]
  const host=createLan({loopback:true,...opts,handle:(name,fn)=>{actions[name]=fn},notify:event=>events.push(event)})
  t.after(()=>host.close())
  return {events,...actions}
}
function pairing(status){
  assert.equal(status.phase,'waiting')
  assert.equal(status.expires>0,true)
  assert.match(status.qr,/^data:image\/png;base64,/)
  const [version,address,p,direction,pin,token]=status.code.split('|')
  assert.equal(version,'ZYE1')
  assert.equal(direction,status.direction)
  assert.match(pin,/^[0-9a-f]{64}$/)
  assert.match(token,/^[a-zA-Z0-9_-]{32}$/)
  assert.equal(address,ip)
  return {port:Number(p),pin,token}
}

// Inspect only the TLS handshake on our loopback fixture. No credentials or
// HTTP data are sent until the pinned certificate and IP SAN both match.
function pinned({port,pin}){
  return new Promise((resolve,reject)=>{
    const socket=tls.connect({host:ip,port,rejectUnauthorized:false,minVersion:'TLSv1.2'},()=>{
      const {raw}=socket.getPeerCertificate()
      socket.destroy()
      try{
        assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),pin)
        const cert=new crypto.X509Certificate(raw)
        assert.equal(cert.checkIP(ip),ip)
        resolve(cert.toString())
      }catch(e){reject(e)}
    })
    socket.once('error',reject)
  })
}
async function phone(status){
  const invite=pairing(status),ca=await pinned(invite),nonce=client()
  function request(path,method='GET',bytes=null,options={}){
    return new Promise((resolve,reject)=>{
      const payload=bytes===null?null:Buffer.isBuffer(bytes)?bytes:Buffer.from(JSON.stringify(bytes))
      const headers={
        Authorization:'Bearer '+(options.token||invite.token),
        'X-Zheye-Client':options.nonce||nonce,
        'Content-Type':Buffer.isBuffer(bytes)?'application/octet-stream':'application/json; charset=utf-8',
        'Content-Length':payload?.length||0,...options.headers
      }
      const req=https.request({host:ip,port:invite.port,ca,path,method,agent:false,headers,timeout:4000},res=>{
        const chunks=[]
        res.on('data',b=>chunks.push(b))
        res.on('error',reject)
        res.on('end',()=>{
          const data=Buffer.concat(chunks)
          resolve({code:res.statusCode,body:res.headers['content-type'].includes('json')?JSON.parse(data.toString('utf8')):data})
        })
      })
      req.on('timeout',()=>req.destroy(Error('Timeout')))
      req.on('error',reject)
      req.end(payload)
    })
  }
  return {invite,nonce,request,hello:()=>request('/hello','POST',{device:'试写手机'})}
}
async function approve(d,p){
  const hello=await p.hello()
  assert.equal(hello.code,200)
  assert.equal(hello.body.phase,'confirm')
  assert.match(hello.body.phrase,/^\d{6}$/)
  const pending=d.lanStatus()
  assert.equal(pending.phrase,hello.body.phrase)
  assert.equal(pending.device,'试写手机')
  assert.equal(pending.code,'')
  assert.equal(pending.qr,'')
  assert.ok(!JSON.stringify(hello.body).includes('桥下晚风'))
  assert.equal((await p.request('/state')).body.phase,'confirm')
  d.lanApprove(true)
  assert.equal((await p.request('/state')).body.phase,'approved')
}
async function closed(p){
  await assert.rejects(p.request('/state'),e=>['ECONNREFUSED','ECONNRESET','EPIPE'].includes(e.code))
}

test('off by default, lists only private IPv4 addresses and refuses arbitrary bind addresses',async t=>{
  const row=address=>({address,netmask:'255.255.255.0'})
  const d=device(t,{loopback:false,interfaces:()=>({
    LAN:[row('172.16.3.2'),row('172.32.1.1'),row('224.3.4.5')],
    WLAN:[row('192.168.4.2'),row('127.0.0.1'),row('0.0.0.0'),{...row('10.0.0.2'),internal:true}],
    usb:[row('10.9.8.7'),row('169.254.123.4'),row('::1')]
  })})
  assert.equal(d.lanStatus().phase,'idle')
  assert.deepEqual(d.lanAdapters().map(x=>x.ip),['192.168.4.2','172.16.3.2','10.9.8.7'])
  for(const address of ['0.0.0.0','127.0.0.1','192.168.1.23','::1'])
    await assert.rejects(d.lanStart({ip:address,direction:'receive'}),/IPv4/)
  assert.equal(d.lanStatus().phase,'idle')
  assert.equal(d.events.length,0)
})
test('one invitation authorizes exactly one pinned download; rejects stale tokens, second phones and unauthenticated reads',async t=>{
  const d=device(t)
  const book={...fixture(),privateKey:'should-not-leave-computer',prefs:{fake:'private'}}
  const p=await phone(await d.lanStart({ip,direction:'send',book}))
  await assert.rejects(d.lanStart({ip,direction:'send',book}),/当前配对/)
  assert.throws(()=>d.lanApprove(true),/待确认/)
  assert.equal((await p.request('/book')).code,403)
  assert.equal((await p.request('/hello','POST',{device:'bad'},{token:'wrong'})).code,403)
  assert.equal((await p.request('/hello','POST',{device:'bad'},{headers:{Origin:'https://example.com'}})).code,403)
  assert.equal(d.lanStatus().phase,'waiting')
  const hello=await p.hello()
  assert.equal(hello.body.phase,'confirm')
  assert.equal((await p.hello()).code,409)
  assert.equal((await p.request('/book')).code,403)
  assert.equal((await p.request('/hello','POST',{}, {nonce:client()})).code,403)
  d.lanApprove(true)
  assert.equal((await p.request('/book','GET',null,{nonce:client()})).code,403)
  assert.equal((await p.request('/book','POST',serializeBook(book))).code,404)
  const content=await p.request('/book')
  assert.equal(content.code,200)
  assert.deepEqual(readBook(content.body),fixture())
  assert.equal(d.lanStatus().phase,'sent')
  await closed(p)
  assert.throws(()=>d.lanTake(),/没有待接收/)
  d.lanStop()
  const fresh=await phone(await d.lanStart({ip,direction:'receive'}))
  assert.notEqual(fresh.invite.token,p.invite.token)
  assert.notEqual(fresh.invite.pin,p.invite.pin)
  assert.equal((await fresh.request('/hello','POST',{}, {token:p.invite.token})).code,403)
})
test('phone upload requires confirmation and explicit one-time local pickup, never mutates library',async t=>{
  const d=device(t)
  const p=await phone(await d.lanStart({ip,direction:'receive'}))
  const bytes=serializeBook(fixture())
  assert.equal((await p.request('/book','POST',bytes)).code,403)
  await approve(d,p)
  assert.equal((await p.request('/book')).code,404)
  assert.equal((await p.request('/book','POST',null)).code,411)
  assert.equal((await p.request('/book','POST',Buffer.from('a'),{headers:{'Content-Length':128*1024*1024+1}})).code,413)
  const result=await p.request('/book','POST',bytes)
  assert.equal(result.code,200)
  assert.equal(result.body.phase,'received')
  assert.equal(d.lanStatus().phase,'received')
  assert.equal(d.lanStatus().title,fixture().title)
  assert.ok(!JSON.stringify(d.events).includes(fixture().volumes[0].chapters[0].text))
  await closed(p)
  assert.deepEqual(d.lanTake(),fixture())
  assert.equal(d.lanStatus().phase,'idle')
  assert.throws(()=>d.lanTake(),/没有待接收/)
})
test('corrupt upload is rejected and ends the session',async t=>{
  const d=device(t)
  const p=await phone(await d.lanStart({ip,direction:'receive'}))
  await approve(d,p)
  const bytes=serializeBook(fixture())
  bytes[bytes.length-1]^=1
  assert.equal((await p.request('/book','POST',bytes)).code,400)
  assert.equal(d.lanStatus().phase,'error')
  assert.throws(()=>d.lanTake())
  await closed(p)
})
test('denial, authenticated cancellation, expiration and interruption during startup leave no listener',async t=>{
  let now=Date.now()
  const d=device(t,{now:()=>now})
  const open=()=>d.lanStart({ip,direction:'receive'})
  const startup=open()
  d.lanStop()
  assert.equal((await startup).phase,'idle')
  assert.equal(d.events.some(e=>e.phase==='waiting'),false)
  const denied=await phone(await open())
  await denied.hello()
  d.lanApprove(false)
  await closed(denied)
  const cancel=await phone(await open())
  await approve(d,cancel)
  assert.equal((await cancel.request('/cancel','POST')).body.phase,'idle')
  await closed(cancel)
  const late=await phone(await open())
  now+=300001
  assert.equal(d.lanStatus().phase,'error')
  assert.equal(d.lanStatus().code,'')
  await closed(late)
  const stop=await phone(await open())
  d.lanStop()
  await closed(stop)
  assert.equal(d.lanStatus().phase,'idle')
})
