'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const fs = require('node:fs/promises')
const { createTransport, validateTransport } = require('../src/main/cloud-transport.cjs')

const good = 'mj-abc-123.mjsave'
const user = '读者@local', password = '模拟应用密码仅测试'
const encoded = 'Basic ' + Buffer.from(user + ':' + password).toString('base64')
const config = { mode:'webdav', url:'https://dav.example.invalid/书 稿', user, password }

async function temporary(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zheye-transport-'))
  t.after(async () => {
    assert.equal(path.dirname(dir), os.tmpdir())
    assert.match(path.basename(dir), /^zheye-transport-[a-zA-Z0-9]+$/)
    await fs.rm(dir, { recursive:true, maxRetries:6, retryDelay:100 })
  })
  return dir
}

async function fakeDav(t, handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const part of req) chunks.push(part)
    handler(req, res, Buffer.concat(chunks))
  })
  await new Promise((resolve,reject) => { server.once('error', reject);server.listen(0,'127.0.0.1',resolve) })
  t.after(() => {server.closeAllConnections();server.close()})
  const origin = 'http://127.0.0.1:' + server.address().port
  return { ...config, url:origin + '/书%20稿/', space:'中文 & 空格' }
}

test('rejects unsafe endpoints, invalid directory segments and unsafe file names before any I/O', async () => {
  assert.equal(validateTransport(config).space, 'Zheye')
  assert.equal(validateTransport(config).url, 'https://dav.example.invalid/%E4%B9%A6%20%E7%A8%BF/')
  for (const url of ['http://dav.example.invalid','ftp://localhost/dav','https://u:p@localhost/dav',
    'https://dav.example.invalid/dav?secret=1', 'https://x/a/../b', 'https://x/a%2fb', 'https://x/%2e%2e/b']) {
    assert.throws(() => createTransport({ ...config,url }), {code:'INVALID'})
  }
  for (const space of ['..', '.', 'a/b', 'a\\b', 'con', 'name.', 'A:']) {
    assert.throws(() => createTransport({ ...config,space }), {code:'INVALID'})
  }
  const remote = createTransport(config)
  for (const name of ['mj-../abc', '../'+good, 'mj-_.mjsave', 'mj-'+'1'.repeat(181)+'.mjsave',good+'\n']) {
    await assert.rejects(remote.read(name),{code:'INVALID'})
    await assert.rejects(remote.put(name,Buffer.from('x')),{code:'INVALID'})
  }
})

test('folder transport atomically publishes just one writer, rejects replacement and ignores other files',async t=>{
  const folder = await temporary(t)
  const opt = {mode:'folder',folder,space:'书稿空间 1'}
  const a = createTransport(opt), b = createTransport(opt)
  await Promise.all([a.init(),b.init()])
  const dir = path.join(folder,opt.space)
  await fs.writeFile(path.join(dir,'mine.txt'),'untouched')
  const results = await Promise.allSettled([a.put(good,Buffer.from('A')), b.put(good,Buffer.from('B'))])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(results.find(r=>r.status==='rejected').reason.code,'EXISTS')
  assert.deepEqual(await a.list(),[good])
  const data = await a.read(good)
  assert.equal(data.toString(),results[0].status==='fulfilled'?'A':'B')
  await assert.rejects(b.put(good,Buffer.from('replace')),{code:'EXISTS'})
  assert.deepEqual(await fs.readFile(path.join(dir,good)),data)
  assert.deepEqual((await fs.readdir(dir)).sort(),['mine.txt',good].sort())
  await assert.rejects(a.read('mj-missing.mjsave'),{code:'NOT_FOUND'})
  const stopped = createTransport(opt,AbortSignal.abort())
  await assert.rejects(stopped.list(),{code:'ABORTED'})
})

test('folder refuses linked space, non-file objects and unknown parent', async t=>{
  const folder = await temporary(t), target=path.join(folder,'outside')
  await fs.mkdir(target)
  await fs.symlink(target,path.join(folder,'Linked'),'junction')
  const a=createTransport({mode:'folder',folder,space:'Linked'})
  await assert.rejects(a.init(),{code:'INVALID'})
  await assert.rejects(a.put(good, Buffer.from('X')),{code:'INVALID'})
  assert.deepEqual(await fs.readdir(target),[])
  const b=createTransport({mode:'folder',folder})
  await b.init()
  await fs.mkdir(path.join(folder,'Zheye',good))
  assert.deepEqual(await b.list(),[])
  await assert.rejects(b.read(good),{code:'INVALID'})
  await assert.rejects(createTransport({mode:'folder',folder:path.join(folder,'missing')}).init(),{code:'NOT_FOUND'})
})

test('WebDAV creates only the requested collection and uses UTF-8 authentication, escaped URL, conditional PUT and direct child listing',async t=>{
  const log = [], files=new Map()
  let created=false
  const opt=await fakeDav(t,(req,res,bytes)=>{
    log.push({method:req.method,url:req.url,auth:req.headers.authorization===encoded,depth:req.headers.depth})
    const target=req.url.split('/').at(-1)
    if(req.method==='PROPFIND'){
      if(!created)return res.writeHead(404).end()
      const prefix=req.url
      const wrap=(href,xml='')=>'<d:response><d:href>'+href+'</d:href>'+xml+'</d:response>'
      const names=[...files.keys(),prefix+good,'http://'+req.headers.host+prefix+good,'wrong.txt',
        '../mj-outside.mjsave','https://elsewhere.invalid'+prefix+'mj-evil.mjsave','other/mj-x.mjsave','mj-abc-123.mjsave.tmp']
      const doc = '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">'+wrap(prefix)+
        names.map(name=>wrap(name)).join('')+wrap('mj-dir.mjsave','<d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat>')+'</d:multistatus>'
      res.writeHead(207,{'Content-Type':'application/xml; charset=utf-8'})
      res.write(doc.slice(0,doc.length/2))
      return res.end(doc.slice(doc.length/2))
    }
    if(req.method==='MKCOL'){created=true;return res.writeHead(201).end()}
    if(req.method==='PUT'){
      if(req.headers['if-none-match']!=='*')return res.writeHead(400).end()
      if(files.has(target))return res.writeHead(412).end()
      files.set(target,bytes)
      return res.writeHead(201).end()
    }
    if(!files.has(target))return res.writeHead(404).end()
    res.writeHead(200).end(files.get(target))
  })
  const a=createTransport(opt)
  await a.init()
  const value=Buffer.from('测试二进制\n\0🌿内容')
  await a.put(good,value)
  await assert.rejects(a.put(good,Buffer.from('replace')),{code:'EXISTS'})
  assert.deepEqual(await a.list(),[good])
  assert.deepEqual(await a.read(good),value)
  await assert.rejects(a.read('mj-other.mjsave'),{code:'NOT_FOUND'})
  await a.init()
  const prefix='/'+encodeURIComponent('书 稿')+'/'+encodeURIComponent(opt.space)+'/'
  assert.ok(log.every(x=>x.url.startsWith(prefix)&&x.auth))
  assert.equal(log.filter(x=>x.method==='MKCOL').length,1)
  assert.deepEqual(log.filter(x=>x.method==='PROPFIND').map(x=>x.depth),['0','1','0'])
})

test('WebDAV refuses redirects and malformed XML, limits payloads and never includes credentials in errors',async t=>{
  let code=401, output=password, headers={},calls=0
  const opt=await fakeDav(t,(req,res)=>{calls++;res.writeHead(code,headers).end(output)})
  const dav=createTransport(opt)
  for (const [status,expected] of [[401,'AUTH'],[403,'AUTH'],[429,'RATE_LIMIT'],[507,'SPACE'],[302,'REDIRECT']]) {
    code=status;headers=status===302?{Location:'/do-not-follow'}:{}
    await assert.rejects(dav.list(),e=>e.code===expected&&!e.message.includes(password)&&!e.message.includes(user))
  }
  assert.equal(calls,5)
  headers={}
  code=207
  for(const body of ['<html>login</html>','<d:multistatus xmlns:d="DAV:">','<!DOCTYPE x><multistatus/>']){
    output=body;await assert.rejects(dav.list(),{code:'XML'})
  }
  output='<multistatus xmlns="DAV:"><response><href>mj-a.mjsave</href></response></multistatus>'
  assert.deepEqual(await dav.list(),['mj-a.mjsave'])
  code=200; headers={'Content-Length':String(143*1024*1024)}
  await assert.rejects(dav.read(good),{code:'SIZE'})
  await assert.rejects(createTransport(opt,AbortSignal.abort()).list(),{code:'ABORTED'})
})
