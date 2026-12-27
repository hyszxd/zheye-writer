import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ArrowRight,BookOpen,CheckCircle2,Clock3,Copy,Download,FilePlus2,GitMerge,LoaderCircle,Monitor,RefreshCw,ShieldCheck,Smartphone,Wifi} from 'lucide-react'
import {Dialog,Icon,Select,all,bookCount,num,useApp} from './shared'
import {receiveBook,transferDiff,transportBook} from './local-book.mjs'
import {Diff} from './Diff'
import './local-transfer.css'

const api=window.zheye
const summary=b=>all(b).length+' 章 · '+num(bookCount(b))+' 字'
const titles={replace:'采用手机整书',merge:'合并所选项'}
function priority({label}){
  if(/virtual|vmnet|vmware|vbox|hyper-v|vethernet|docker|wsl|tap-|tun|vpn|tail[s]?cale|zerotier|loopback|bluetooth|虚拟|隧道|蓝牙|本地连接\*/i.test(label))return 3
  if(/wi-?fi|无线|wlan/i.test(label))return 0
  return /ethernet|以太网/i.test(label)?1:2
}
function Review({incoming}){
  const {state,commitLibrary,cloud,navigate,toast,modal}=useApp()
  const local=state.books.find(b=>b.id===incoming.id)
  const sync=cloud?.config?.enabled&&cloud.config.books.includes(incoming.id)
  const [busy,wait]=useState(false),[error,report]=useState(''),[action,ask]=useState('')
  const [chosen,pick]=useState(new Set()),[index,focus]=useState(0)
  const items=useMemo(()=>local?transferDiff(local,incoming):all(incoming).map(c=>({key:c.id,title:c.title,right:c.text,tag:'章节'})),[local,incoming])
  const item=items[index]
  const close=()=>{if(!busy)modal(null)}
  async function save(mode){
    if(busy)return
    wait(true);report('')
    try{
      await commitLibrary(d=>{receiveBook(d,incoming,mode,chosen)})
      navigate('write')
      toast(mode==='copy'?'已另存为独立副本':local?'已更新，原稿已留在书架「传输前备份」中':'作品已加入书架')
    }catch(e){report(e.message);ask('')}
    finally{wait(false)}
  }
  const message={
    replace:'采用手机的全部内容和历史。电脑原稿会留在书架中，作为独立备份。',
    merge:'选中项采用手机版本，保留本机其他内容。新增章节追加在卷末，合并前自动备份。'
  }
  return <Dialog title="核对手机稿" width={1030} close={close} footer={action?<><div className="lt-question">{message[action]}</div>
    <div className="spacer"/><button className="btn" disabled={busy} onClick={()=>ask('')}>返回</button>
    <button className="btn primary" disabled={busy} onClick={()=>save(action)}>{busy?'保存中…':'确认'+titles[action]}</button>
  </>:<>
    {local&&<button className="btn" disabled={busy} onClick={close}>保留本机稿</button>}<div className="spacer"/>
    {local&&<button className="btn" disabled={busy} onClick={()=>save('copy')}><FilePlus2 size={15}/>另存副本</button>}
    {local&&<button className="btn" disabled={busy} onClick={()=>ask('replace')}>采用手机整书</button>}
    {local?<button className="btn primary" disabled={busy||!chosen.size} onClick={()=>ask('merge')}><GitMerge size={15}/>合并 {chosen.size} 项</button>:
    <button className="btn primary" disabled={busy} onClick={()=>save('new')}><Download size={16}/>加入书架</button>}
  </>}>
    <div className="lt-head"><BookOpen size={18}/><strong>{incoming.title}</strong><div className="spacer"/>{local&&<span>本机 {summary(local)}　 /　</span>}<span>手机 {summary(incoming)}</span></div>
    <p className="lt-tip">{local?'左侧为电脑原文，右侧为手机稿。勾选要采用的手机内容，或另存整书副本。':'这部作品尚未在本机建立关联。请预览正文，再决定是否保存到书架。'}</p>
    {sync&&<p className="lt-warn">本书在电脑上已启用云存档，更新原书会参加既有云同步。若只想保留在本机，请另存副本。</p>}
    {error&&<p className="lt-warn" role="alert">{error}</p>}
    {item?<div className="lt-review">
      <aside>{items.map((row,i)=><div key={row.key} className={i===index?'selected':''}>
        {row.available&&<input type="checkbox" aria-label={'采用手机 · '+row.title} disabled={!!action} checked={chosen.has(row.key)} onChange={e=>{
          const s=new Set(chosen)
          if(e.target.checked)s.add(row.key);else s.delete(row.key)
          pick(s);focus(i)
        }}/>}
        <button onClick={()=>focus(i)}><b>{row.title||'未命名'}</b><small>{row.tag}</small></button>
      </div>)}</aside>
      {local?<section><Diff key={item.key} before={item.left} after={item.right}/></section>:
        <article key={item.key}><b>{item.title}</b><p>{item.right||'本章暂无正文。'}</p></article>}
    </div>:<div className="empty"><CheckCircle2 size={28}/>正文和可合并的资料没有差异。历史或统计可能不同。</div>}
  </Dialog>
}

function Timer({expires}){
  const [now,setNow]=useState(Date.now())
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),500);return ()=>clearInterval(timer)},[])
  const seconds=Math.max(0,Math.ceil((expires-now)/1000))
  return <span className="lt-time"><Clock3 size={14}/>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>
}
export function LocalTransfer(){
  const {state,book,modal,toast,flushLocal}=useApp()
  const [links,adapters]=useState(null),[ip,setIp]=useState('')
  const [bookId,setBookId]=useState(book.id),[status,show]=useState({phase:'idle'})
  const [error,report]=useState(''),[busy,wait]=useState(false),[incoming,receive]=useState(null)
  const [manual,reveal]=useState(false)
  const mounted=useRef(false),code=useRef(),taking=useRef(false)
  const selected=state.books.find(b=>b.id===bookId)
  const send=status.direction==='send',phase=status.phase,setup=phase==='idle'||phase==='error'
  const operation=send?'电脑发给手机':'电脑接收手机稿'
  async function refresh(){
    report('')
    try{
      const items=(await api.lanAdapters()).sort((a,b)=>priority(a)-priority(b))
      adapters(items)
      setIp(old=>items.some(x=>x.ip===old)?old:items[0]?.ip||'')
    }catch(e){adapters([]);report(e.message)}
  }
  useEffect(()=>{
    mounted.current=true
    const unsub=api.lanUpdate(async s=>{
      if(!mounted.current||taking.current)return
      show(s)
      if(s.phase!=='received')return
      taking.current=true
      try{
        const incoming=transportBook(await api.lanTake())
        if(mounted.current)receive(incoming)
      }catch(e){
        if(mounted.current){show({phase:'idle'});report(e.message)}
      }finally{taking.current=false}
    })
    refresh()
    return ()=>{
      mounted.current=false;unsub()
      api.lanStop().catch(()=>{})
    }
  },[])
  async function action(op){
    if(busy)return
    wait(true);report('')
    try{
      if(op==='send'||op==='receive'){
        if(!await flushLocal())throw Error('请先保存电脑上的书稿。')
        if(!mounted.current||document.hidden)return
        reveal(false)
        await api.lanStart({ip,direction:op,book:op==='send'?transportBook(selected):undefined})
      }else if(op==='stop'){
        await api.lanStop()
        await refresh()
      }else await api.lanApprove(op==='approve')
    }catch(e){report(e.message)}
    finally{wait(false)}
  }
  async function copy(){
    try{await navigator.clipboard.writeText(status.code);toast('已复制完整配对码，请勿转发给他人')}
    catch{code.current?.select();toast('已选中配对码，按 Ctrl+C 复制')}
  }
  if(incoming)return <Review incoming={incoming}/>
  return <Dialog title={<span className="lt-head"><Smartphone size={18}/>手机互传</span>} width={760} footer={<>
    <span className="lt-bottom"><ShieldCheck size={15}/>{setup?'默认关闭，只在本次传输时连接':status.expires?'关闭窗口将立即断开':'连接已关闭'}</span>
    <div className="spacer"/>
    {!setup&&!['confirm','received'].includes(phase)&&<button className="btn" disabled={busy} onClick={()=>action('stop')}>{status.expires?'停止配对':'重新配对'}</button>}
    {setup&&busy&&<span className="lt-bottom"><LoaderCircle className="spin" size={15}/>准备中…</span>}
    {phase==='confirm'&&<><button className="btn danger" disabled={busy} onClick={()=>action('deny')}>拒绝</button>
      <button className="btn primary" disabled={busy} onClick={()=>action('approve')}>{send?'允许发送':'允许接收'}</button></>}
    {phase==='sent'&&<button className="btn primary" onClick={()=>modal(null)}>完成</button>}
  </>}>
    {setup?<div className="lt-config">
      <p className="explain">电脑和手机连同一个 Wi-Fi，点下方按钮，手机扫码即可配对。</p>
      <div className="lt-directions">{[['send','发送当前作品','《'+selected.title+'》'],['receive','接收手机作品','先预览，再保存到电脑']].map(([key,title,sub])=>
        <button key={key} aria-label={title} title={sub} disabled={busy||!ip} onClick={()=>action(key)}>
          <span className="lt-picto">{key==='send'?<Monitor size={21}/>:<Smartphone size={21}/>}<ArrowRight size={14}/>{key==='send'?<Smartphone size={21}/>:<Monitor size={21}/>}</span>
          <span><b>{title}</b><small>{sub}</small></span>
        </button>)}</div>
      <details className="lt-options" open={links?.length===0||undefined}>
      <summary>换作品 / 网卡</summary>
      <div className="lt-option"><label htmlFor="lt-book">发送作品</label><Select id="lt-book" disabled={busy} value={bookId} onChange={setBookId} options={state.books.map(b=>[b.id,b.title+'　·　'+summary(b)])}/></div>
      <div className="lt-option"><label htmlFor="lt-ip">电脑网卡</label>
        <Select id="lt-ip" value={ip} onChange={setIp} disabled={busy||!links?.length} options={links?.length?links.map(l=>[l.ip,l.label+'　·　'+l.ip]):[['',links?'没有检测到局域网地址':'正在读取网卡…']]}/>
        <Icon label="刷新网卡" icon={RefreshCw} disabled={busy} onClick={refresh}/>
      </div>
      </details>
      <div className="lt-info"><Wifi size={18}/><p>无需账号。只传一个整书副本，含历史、设定和批注，不含密钥。每次传输前都需确认。</p></div>
      {links&&!links.length&&<p className="lt-warn">请连接可用的 Wi-Fi 或网线，确认电脑获得私有 IPv4 地址后刷新。</p>}
    </div>:<>
      <div className="lt-head"><Wifi size={17}/><strong>{operation}</strong><div className="spacer"/><span>{status.ip}</span>{status.expires>0&&<Timer expires={status.expires}/>}</div>
      {phase==='waiting'?<div className="lt-pair">
        <img alt="本次传输的配对二维码" src={status.qr}/>
        <section>
          <h3>用手机端扫描二维码</h3>
          {send&&<b className="lt-title">《{status.title}》</b>}
          <p>打开手机的「互传」，扫描左边的二维码。看一眼两边的数字是否相同，无需手输。</p>
          <p>二维码仅本次有效，请勿转发。连不上时可停止配对，换一张网卡再试。</p>
          <button className="lt-link" onClick={()=>reveal(!manual)}>{manual?'收起配对码':'无法扫码？显示配对码'}</button>
          {manual&&<div className="lt-manual"><input readOnly aria-label="完整配对码" ref={code} value={status.code} onFocus={e=>e.target.select()}/><Icon icon={Copy} label="复制配对码" onClick={copy}/></div>}
        </section>
      </div>:<div className="lt-center">
        {phase==='confirm'?<>
          <Smartphone size={29}/><h3>请与「{status.device}」核对数字</h3>
          <div className="lt-digits" aria-label="核对码">{Array.from(status.phrase,(n,i)=><span key={i}>{n}</span>)}</div>
          <p>{send?'即将发送《'+status.title+'》的整书副本。':''}两端数字一致才允许，无需输入。</p>
        </>:phase==='approved'?<>
          <LoaderCircle className="spin" size={28}/><h3>电脑已允许本次传输</h3>
          <p>{send?'等待手机接收，请保持此窗口打开。':'在手机上确认你要发送的作品。'}</p>
        </>:phase==='received'?<>
          <LoaderCircle className="spin" size={28}/><h3>正在打开手机稿预览…</h3>
        </>:<>
          <CheckCircle2 size={32}/><h3>《{status.title}》已发送</h3>
          <p>请在手机端核对并保存，电脑上的原稿保持不变。</p>
        </>}
      </div>}
    </>}
    {(error||status.error)&&<p role="alert" className="lt-warn">{error||status.error}</p>}
  </Dialog>
}
