'use strict'

// Each invitation owns exactly one HTTPS listener, one peer and one book.
// The QR pins the certificate. Possession of the QR alone is insufficient:
// the desktop author must also approve the pending phone in person.
const os=require('node:os')
const net=require('node:net')
const https=require('node:https')
const {randomBytes,randomInt,timingSafeEqual,createHash,X509Certificate}=require('node:crypto')
const {serializeBook,readBook,serializeWire=serializeBook,readWire=readBook}=require('./project.cjs')

const TTL=5*60*1000
const MAX=128*1024*1024
const blank=()=>({phase:'idle',ip:'',direction:'',expires:0,qr:'',code:'',device:'',phrase:'',error:'',title:''})
const ipNumber=ip=>ip.split('.').reduce((n,b)=>(n<<8)|Number(b),0)>>>0
const privateIp=ip=>net.isIPv4(ip)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
function adapters(interfaces,loopback){
  if(loopback)return [{label:'测试回环',ip:'127.0.0.1',mask:0xffffffff}]
  const list=[]
  for(const [label,addresses] of Object.entries(interfaces())){
    for(const {address:ip,internal,netmask} of addresses||[]){
      if(internal||!privateIp(ip)||!net.isIPv4(netmask)||list.some(v=>v.ip===ip))continue
      const mask=ipNumber(netmask)
      if(!/^1+0+$/.test(mask.toString(2)))continue
      list.push({label,ip,mask})
    }
  }
  const wifi=s=>Number(/wi-?fi|无线|wlan/i.test(s))
  return list.sort((a,b)=>wifi(b.label)-wifi(a.label))
}
function sameSubnet(network,ip){
  if(network.ip==='127.0.0.1')return ip===network.ip
  return privateIp(ip)&&ip!==network.ip&&((ipNumber(network.ip)^ipNumber(ip))&network.mask)===0
}
function equal(actual,expected){
  if(!expected||typeof actual!=='string'||actual.length!==expected.length)return false
  const value=Buffer.from(actual,'latin1')
  return timingSafeEqual(value,Buffer.from(expected,'latin1'))
}
function json(res,status,obj){
  if(res.destroyed||res.writableEnded)return
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(obj))
}
async function body(req,limit){
  const chunks=[]
  let total=0
  for await(const chunk of req){
    total+=chunk.length
    if(total>limit)throw Error('接收内容过大。')
    chunks.push(chunk)
  }
  if(!req.complete)throw Error('连接中断。')
  return Buffer.concat(chunks,total)
}
async function temporaryCertificate(ip){
  const {generate}=require('selfsigned')
  const pem=await generate([{name:'commonName',value:'Zheye LAN'}],{
    keyType:'ec',curve:'P-256',algorithm:'sha256',
    notBeforeDate:new Date(Date.now()-86400000),notAfterDate:new Date(Date.now()+86400000),
    extensions:[
      {name:'basicConstraints',cA:false,critical:true},
      {name:'keyUsage',digitalSignature:true,critical:true},
      {name:'extKeyUsage',serverAuth:true},
      {name:'subjectAltName',altNames:[{type:7,ip}]}
    ]
  })
  const pin=createHash('sha256').update(new X509Certificate(pem.cert).raw).digest('hex')
  return {pin,key:pem.private,cert:pem.cert}
}

// The optional test adapters cannot be selected through renderer IPC.
function createLan({handle,notify=()=>{},interfaces=os.networkInterfaces,loopback=false,now=Date.now}){
  let active=null,last=blank()
  const available=()=>adapters(interfaces,loopback)
  function publish(status){
    last=status
    try{notify({...last})}catch{}
    return {...last}
  }
  function unbind(s,graceful=false){
    s.stopped=true
    clearTimeout(s.timer)
    s.token=s.client=s.payload=null
    s.abort.abort()
    if(s.server?.listening)s.server.close()
    const sockets=s.sockets
    const drop=()=>{for(const socket of sockets)socket.destroy()}
    if(graceful&&sockets.size)setTimeout(drop,1500).unref()
    else drop()
  }
  function stop(reason='',graceful=false){
    const s=active
    active=null
    if(s){unbind(s,graceful);s.incoming=null}
    return publish(reason?{...blank(),phase:'error',error:reason}:blank())
  }
  function expire(s){
    if(active===s&&!s.stopped)stop('本次配对已超时，请重新生成二维码。')
  }
  function live(s){
    if(active!==s||s.stopped)return false
    if(now()>=s.expires){expire(s);return false}
    return true
  }
  function status(){
    if(active)live(active)
    return {...last}
  }
  function done(s,phase,title){
    if(!live(s))return
    unbind(s,true)
    // Keep the parsed copy only until the author opens the local comparison.
    s.timer=setTimeout(()=>{if(active===s)stop(phase==='received'?'待接收稿件已超时清除，请重新传输。':'')},TTL)
    s.timer.unref()
    publish({...last,phase,title,expires:0,qr:'',code:'',phrase:''})
  }
  function publicState(){
    const {phase,direction,phrase,expires}=last
    return {phase,direction,phrase,expires}
  }
  async function route(s,req,res){
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Connection','close')
    res.setHeader('X-Content-Type-Options','nosniff')
    const reject=(status,error)=>json(res,status,{error})
    if(!live(s))return reject(410,'配对已结束。')
    const peer=req.socket.remoteAddress
    const client=req.headers['x-zheye-client']
    if(!sameSubnet(s.network,peer)||!equal(req.headers.authorization,s.token)||
      !/^[a-f0-9]{32}$/.test(client||'')||req.headers.origin||
      (s.client&&(!equal(client,s.client)||peer!==s.peer)))return reject(403,'配对凭据无效或已有其他设备连接。')
    const op=req.method+' '+req.url
    const n=Number(req.headers['content-length']||0)
    if(op==='POST /hello'){
      if(last.phase!=='waiting'||s.joining)return reject(409,'配对码已使用，请重新配对。')
      if(n>1024)return reject(413,'设备信息过长。')
      s.joining=true
      try{
        const info=JSON.parse((await body(req,1024)).toString('utf8'))
        if(!live(s))return
        const device=typeof info?.device==='string'
          ?info.device.replace(/[\p{Cc}\p{Cf}]/gu,'').trim().slice(0,50):''
        s.client=client;s.peer=peer
        const phrase=String(randomInt(1_000_000)).padStart(6,'0')
        publish({...last,phase:'confirm',device:device||'Android 手机',phrase,qr:'',code:''})
        return json(res,200,publicState())
      }catch{return reject(400,'无法读取设备信息。')}
      finally{s.joining=false}
    }
    if(!s.client)return reject(403,'请先发起配对。')
    if(op==='POST /cancel'){
      json(res,200,{phase:'idle'})
      stop('',true)
      return
    }
    if(op==='GET /state')return json(res,200,publicState())
    if(op!==(last.direction==='send'?'GET /book':'POST /book'))return reject(404,'操作不匹配。')
    if(last.phase!=='approved')return reject(403,'请先在电脑上核对并允许。')
    if(s.transferring)return reject(409,'正在传输，不能重复操作。')
    if(last.direction==='send'){
      s.transferring=true
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':s.payload.length})
      res.once('finish',()=>done(s,'sent',last.title))
      res.once('close',()=>{if(live(s)&&!res.writableFinished)stop('发送中断，请重新配对。')})
      return res.end(s.payload)
    }
    if(!Number.isSafeInteger(n)||n<1||req.headers['transfer-encoding'])return reject(411,'缺少有效的文件长度。')
    if(n>MAX)return reject(413,'一次最多接收 128 MB 的作品。')
    if(!/^application\/octet-stream(?:;|$)/i.test(req.headers['content-type']||''))return reject(415,'文件格式不正确。')
    s.transferring=true
    try{
      const bytes=await body(req,n)
      if(!live(s))return
      if(bytes.length!==n)throw Error('传输未完成。')
      const book=readWire(bytes)
      if(!live(s))return
      s.incoming=book
      json(res,200,{phase:'received'})
      done(s,'received',book.title)
    }catch{
      if(!live(s))return
      const message='未收到完整、有效的作品，书架没有改动，请重新配对。'
      reject(400,message)
      stop(message,true)
    }
  }
  async function start({ip,direction,book}={}){
    if(active)throw Error('请先结束当前配对。')
    const network=available().find(x=>x.ip===ip)
    if(!network)throw Error('请选择当前可用的局域网 IPv4 地址。')
    if(!['send','receive'].includes(direction))throw Error('请选择传输方向。')
    const payload=direction==='send'?serializeWire(book):null
    const s={network,payload,sockets:new Set(),abort:new AbortController(),expires:now()+TTL}
    active=s
    s.timer=setTimeout(()=>expire(s),TTL)
    s.timer.unref()
    try{
      const {pin,key,cert}=await temporaryCertificate(ip)
      if(!live(s))return status()
      const secret=randomBytes(24).toString('base64url')
      s.token='Bearer '+secret
      const server=s.server=https.createServer({
        key,cert,minVersion:'TLSv1.2',handshakeTimeout:8000,maxHeaderSize:8192,
        headersTimeout:10000,requestTimeout:120000
      },(req,res)=>route(s,req,res).catch(()=>{
        if(live(s))stop('局域网传输失败，请重新配对。')
      }))
      server.maxConnections=8
      server.setTimeout(30000)
      server.prependListener('connection',socket=>{
        if(!live(s)||!sameSubnet(network,socket.remoteAddress)){socket.destroy();return}
        s.sockets.add(socket)
        socket.once('close',()=>s.sockets.delete(socket))
      })
      await new Promise((resolve,reject)=>{
        s.abort.signal.addEventListener('abort',()=>reject(Error('已取消')),{once:true})
        server.once('error',reject)
        server.listen({host:ip,port:0,exclusive:true,signal:s.abort.signal},()=>{
          server.off('error',reject)
          server.on('error',()=>{if(live(s))stop('局域网连接中断，请重新配对。')})
          resolve()
        })
      })
      if(!live(s))return status()
      const code=['ZYE1',ip,server.address().port,direction,pin,secret].join('|')
      const qr=await require('qrcode').toDataURL(code,{errorCorrectionLevel:'M',scale:7,margin:4})
      if(!live(s))return status()
      return publish({...blank(),phase:'waiting',ip,direction,expires:s.expires,code,qr,title:payload?book.title:''})
    }catch{
      if(!live(s))return status()
      const message='无法开启局域网配对。请确认网络连接，重新选择本机地址。'
      stop(message)
      throw Error(message)
    }
  }
  handle('lanAdapters',()=>available().map(({ip,label})=>({ip,label})))
  handle('lanStart',start)
  handle('lanStatus',status)
  handle('lanStop',()=>stop())
  handle('lanApprove',allow=>{
    if(!active||!live(active)||last.phase!=='confirm')throw Error('没有待确认的配对请求。')
    if(allow!==true)return stop()
    return publish({...last,phase:'approved'})
  })
  handle('lanTake',()=>{
    const book=active?.incoming
    if(last.phase!=='received'||!book)throw Error('当前没有待接收的作品。')
    stop()
    return book
  })
  return {close:()=>stop()}
}

module.exports={createLan}
