'use strict'
const path=require('node:path')
const fs=require('node:fs')
const {writeAtomic}=require('./store.cjs')
const {createTransport,validateTransport}=require('./cloud-transport.cjs')
const {bookKey,fingerprint,describe,versionName,groupVersions,encode,decode}=require('./cloud-format.cjs')
const identity=c=>JSON.stringify([c.mode,c.folder,c.url,c.user,c.space])
const levels=[0,1,3,5,10,15,30,60]
const different='云端版本已变化，请刷新列表重新比对。'
function createCloud({dir,safeStorage,handle,dialog,window:win,locations,notify=()=>{},transport=createTransport}){
  const vault=path.join(dir,'cloud-account.bin')
  let config=null,seen={},rows=[],controller=null,lastTime=0,error='',pending=false,clock,ready=false
  let lastMessage='',active=false,broken=false,chosenFolder='',generation=0
  const folder=()=>config?.mode==='folder'?path.join(config.folder,config.space):''
  const load=()=>locations.store().load()?.books||[]
  function status(){
    const {password,secret,...publicData}=config||{}
    return {configured:!!config,broken,config:config?{...publicData,encrypted:!!secret}:null,
      rows,busy:!!controller,lastTime,error,pending,message:lastMessage}
  }
  function push(){
    try{notify(status())}catch{}
  }
  function persist(c=config,tracked=seen,stamp=lastTime){
    if(!safeStorage.isEncryptionAvailable())throw Error('本机凭据加密不可用，已停止保存云设置。')
    const data=safeStorage.encryptString(JSON.stringify({version:1,config:c,tracked,lastTime:stamp}))
    writeAtomic(vault,data)
    config=c;seen=tracked;lastTime=stamp;broken=false
  }
  function start(){
    if(ready)return
    ready=true
    if(!fs.existsSync(vault))return
    try{
      const data=JSON.parse(safeStorage.decryptString(fs.readFileSync(vault)))
      const c=data.config
      if(data.version!==1||!Array.isArray(c.books)||!levels.includes(c.interval))throw Error()
      validateTransport(c)
      config=c;seen=data.tracked||{};lastTime=data.lastTime||0
      if(config.enabled){pending=true;schedule(1800)}
    }catch{
      error='无法解锁本机云设置。请检查 Windows 账户或清除连接后重新配置，云端文件将保留。'
      broken=true
    }
  }
  function schedule(ms){
    clearTimeout(clock)
    if(config?.enabled&&config.interval>0){
      clock=setTimeout(()=>sync(null,false).catch(()=>{}),ms??config.interval*60000)
      clock.unref?.()
    }
  }
  function localChanged(){
    if(!config?.enabled)return
    generation++
    if(!pending){pending=true;push()}
  }
  function cancel(){controller?.abort()}
  function close(){clearTimeout(clock);active=false;cancel()}
  function checkedDestination(c){
    if(c.mode==='folder')locations.checkCloudFolder(path.join(c.folder,c.space))
  }
  async function exclusive(fn,report=true){
    if(controller)throw Error('正在处理另一个云存档操作，请稍后重试。')
    clearTimeout(clock)
    const task=new AbortController()
    controller=task
    if(report)error=''
    push()
    try{return await fn(task.signal)}
    catch(e){
      const msg=task.signal.aborted?'已停止本次同步，本地书稿不受影响。':(e.message||'云存档操作失败。')
      if(report){error=msg;pending=true}
      throw Error(msg)
    }finally{
      controller=null
      if(active)schedule()
      push()
    }
  }
  function buildConfig(draft){
    if(!draft||typeof draft!=='object')throw Error('请填写云设置。')
    const typed={...draft}
    // Credentials are never returned to the renderer. Do not reuse one against a new endpoint.
    if(typed.mode==='webdav'&&!typed.password&&config?.mode==='webdav'){
      const target=validateTransport({...typed,password:'probe'})
      if(target.url!==config.url||target.user!==config.user)throw Error('更换地址或账号后请重新输入应用密码。')
      typed.password=config.password
    }
    const c=validateTransport(typed)
    if(c.mode==='folder'&&c.folder!==chosenFolder&&c.folder!==config?.folder)throw Error('请通过文件夹选择器指定同步位置。')
    checkedDestination(c)
    const same=config&&identity(c)===identity(config)
    const secret=draft.encrypted?(draft.secret||(same&&config.secret)||''):''
    if(draft.encrypted&&(typeof secret!=='string'||secret.trim().length<8||secret.length>512))throw Error('请填写 8 至 512 位同步口令，换设备时需要输入相同口令。')
    const selected=Array.isArray(draft.books)?draft.books:[]
    const books=load().filter(b=>selected.includes(b.id)).map(b=>b.id)
    return {...c,secret,enabled:true,interval:levels.includes(+draft.interval)?+draft.interval:5,books}
  }
  async function connect(c,signal){
    checkedDestination(c)
    const client=transport(c,signal)
    await client.init()
    const names=await client.list()
    const list=names.map(describe).filter(Boolean)
    if(list.some(v=>v.encrypted!==!!c.secret))throw Error('这个子目录使用不同的加密设置。请使用原设置或换一个空目录。')
    return {client,names}
  }
  async function setup(draft,save){
    const c=buildConfig(draft)
    return exclusive(async signal=>{
      const {client,names}=await connect(c,signal)
      const groups=groupVersions(names)
      const first=groups.values().next().value?.heads[0]
      if(first&&c.secret)await decode(await client.read(first.name),first.name,c.secret)
      signal.throwIfAborted()
      if(save){
        const same=config&&identity(config)===identity(c)
        persist(c,same?seen:{},same?lastTime:0)
        rows=[];pending=true;error='';lastMessage='设置已保存'
      }
      return {books:groups.size,versions:names.length}
    },false)
  }
  const read=async(client,v,c)=>decode(await client.read(v.name),v.name,c.secret)
  async function inspect(client,key,group,book,c,signal,resolve,tracked,verify){
    const local=book&&(c.books.includes(book.id)||resolve)?fingerprint(book):null
    const base=tracked[key]
    let {items,heads}=group||{items:[],heads:[]}
    const enabled=book?c.books.includes(book.id):false
    const row={key,localId:book?.id||'',title:book?.title||'',type:'local',enabled}
    function result(type){
      return {...row,type,heads:heads.map(h=>h.name),versions:items.map(({name,time})=>({name,time}))}
    }
    if(resolve){
      if(!book||!Array.isArray(resolve.heads)||JSON.stringify(heads.map(x=>x.name).sort())!==JSON.stringify([...resolve.heads].sort()))throw Error(different)
      if(!enabled)c.books.push(book.id)
      row.enabled=true
      if(resolve.expectedContent&&resolve.expectedContent!==local)throw Error('本地书稿已变化，请重新打开比对。')
    }
    if(!enabled&&book&&!resolve)return result('paused')
    if(!book){
      if(heads.length){
        row.title=base?.name===heads[0].name&&base?.title?base.title:(await read(client,heads[0],c)).title
      }
      return result('remote')
    }
    if(!heads.length&&base&&!resolve)return result('missing')
    if(heads.length>1&&!resolve)return result('conflict')
    if(heads.length===1){
      const head=heads[0],unchanged=base?.name===head.name
      let remote
      try{
        remote=unchanged&&!verify?base.digest:fingerprint(await read(client,head,c))
        if(unchanged&&base.digest!==remote)throw Error('已同步的版本内容发生异常变化，停止自动上传。')
      }catch(e){
        if(!resolve)throw e
        // Only an explicit choice of the local version may supersede a damaged tip.
        remote=null
      }
      if(remote===local){
        tracked[key]={name:head.name,digest:local,title:book.title}
        return result('clean')
      }
      if(!unchanged&&!resolve)return result(base?.digest===local?'behind':'conflict')
    }
    // Publish only immutable descendants. Concurrent writers create distinct tips,
    // which are detected on the next listing even if their clocks disagree.
    do{
      signal.throwIfAborted()
      const parents=heads.slice(0,2).map(x=>x.id)
      const name=versionName(key,parents,!!c.secret)
      const bytes=await encode(book,name,c.secret)
      signal.throwIfAborted()
      await client.put(name,bytes)
      const echoed=await client.read(name)
      if(!echoed.equals(bytes))throw Error('写入后校验不一致，未确认同步。请检查存储服务。')
      const v=describe(name)
      heads=[v,...heads.slice(2)]
      items=[v,...items]
      tracked[key]={name,digest:local,title:book.title}
    }while(heads.length>1)
    return result('sent')
  }
  async function sync(resolve,verify=true){
    if(!config?.enabled)throw Error('请先启用云存档。')
    await exclusive(async signal=>{
      const before=generation
      const c={...config,books:[...config.books]}
      const {client,names}=await connect(c,signal)
      const groups=groupVersions(names),tracked={...seen}
      const books=new Map(load().map(b=>[bookKey(b),b]))
      const keys=new Set([...books.keys(),...groups.keys()])
      const next=[],failures=[]
      if(resolve&&!books.has(resolve.key))throw Error('本地作品已发生变化，请重新打开。')
      for(const key of keys){
        signal.throwIfAborted()
        const book=books.get(key),group=groups.get(key)
        if(!group&&!c.books.includes(book?.id)&&resolve?.key!==key)continue
        try{
          const row=await inspect(client,key,group,book,c,signal,resolve?.key===key?resolve:null,tracked,verify)
          next.push(row)
        }catch(e){
          if(signal.aborted||resolve?.key===key)throw e
          failures.push(e.message)
          next.push({key,title:book?.title||'无法读取的云端作品',localId:book?.id||'',type:'failed',issue:e.message,
            heads:(group?.heads||[]).map(v=>v.name),versions:(group?.items||[]).map(v=>({name:v.name,time:v.time}))})
        }
      }
      signal.throwIfAborted()
      const count=type=>next.filter(r=>type.includes(r.type)).length
      const uploaded=count(['sent'])
      const awaiting=count(['conflict','behind','missing','remote'])
      persist(c,tracked,failures.length?lastTime:Date.now())
      rows=next
      lastMessage=[uploaded?'已写入 '+uploaded+' 部作品':'没有新内容需要上传',awaiting?awaiting+' 部待确认':''].filter(Boolean).join(' · ')
      pending=before!==generation||!!failures.length
      if(failures.length)throw Error(failures[0])
    })
    return status()
  }
  handle('cloudStatus',status)
  handle('cloudPick',async()=>{
    const choice=await dialog.showOpenDialog(win(),{title:'选择网盘客户端正在同步的本机文件夹',properties:['openDirectory','createDirectory']})
    if(choice.canceled)return null
    chosenFolder=path.resolve(choice.filePaths[0])
    return chosenFolder
  })
  handle('cloudTest',draft=>setup(draft,false))
  handle('cloudEnable',async draft=>{
    await setup(draft,true)
    try{return await sync()}
    catch(e){
      // An unsuccessful initial write is not consent to keep retrying a new account.
      clearTimeout(clock)
      persist({...config,enabled:false})
      error='首次同步未完成，已暂停。'+e.message
      push()
      throw Error(error)
    }
  })
  handle('cloudSync',resolve=>sync(resolve))
  handle('cloudCancel',cancel)
  handle('cloudPause',()=>{
    if(!config||controller)throw Error('请先停止当前操作。')
    persist({...config,enabled:false})
    clearTimeout(clock);error='';lastMessage='已暂停';pending=false;push()
    return status()
  })
  handle('cloudForget',()=>{
    if(controller)throw Error('请先停止当前操作。')
    fs.rmSync(vault,{force:true})
    clearTimeout(clock)
    config=null;seen={};lastTime=0;error='';lastMessage='';broken=false;rows=[];pending=false;chosenFolder=''
    push();return status()
  })
  handle('cloudPreview',name=>exclusive(async signal=>{
    if(!config?.enabled)throw Error('请启用云存档后再读取版本。')
    checkedDestination(config)
    const v=describe(name)
    if(!v||!rows.some(r=>r.versions.some(i=>i.name===name)))throw Error('请刷新云端列表。')
    const client=transport(config,signal)
    await client.init()
    return read(client,v,config)
  },false))
  return {folder,start(){active=true;start()},status,sync,localChanged,cancel,close}
}
module.exports={createCloud}
