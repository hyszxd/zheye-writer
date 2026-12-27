import React,{useState,useEffect,useRef} from 'react'
import {ScanLine,ArrowRight,ArrowDown,ShieldCheck,Shield,KeyRound,FileDown,History,Check,Monitor,Smartphone,Wifi,RefreshCw,ChevronRight,BookOpen,Clock3,CheckCircle2,Unplug,Share2,MoreHorizontal} from 'lucide-react'
import {usePhone,Ask,Top,Line,Picker,ExportBook,Sheet,total,human} from './common'
import {request} from './bridge.mjs'
import {all,count,num,id} from '../../src/ui/shared'
import {transferDiff,receiveBook,transportBook} from '../../src/ui/local-book.mjs'
import {Diff} from '../../src/ui/Diff'

function Devices({send}){
  return <div className="devices">
    <div className="device"><span><Monitor/></span>电脑</div>
    <div className={'flow '+(send?'':'reverse')}><i/><i/><i/><div><ArrowRight size={17}/></div><i/><i/><i/></div>
    <div className="device"><span><Smartphone/></span>本机</div>
  </div>
}
export function Sync(){
  const {book,db,sheet,go,accept,openFile,flush,toast,quickScan}=usePhone()
  const [text,type]=useState(''),[manual,show]=useState(false),[session,set]=useState(null),[busy,wait]=useState('')
  const [target,select]=useState(book?.id||''),[error,note]=useState(''),[sent,finish]=useState('')
  const [now,update]=useState(Date.now()),token=useRef(0)
  const chosen=db.books.find(b=>b.id===target)
  const stop=()=>{
    token.current++
    request('lanCancel').catch(()=>{})
    set(null);wait('');select(book?.id||'');type('');finish('')
  }
  useEffect(()=>{
    if(quickScan.current){quickScan.current=false;pair(true)}
    return ()=>{token.current++;request('lanCancel').catch(()=>{})}
  },[])
  useEffect(()=>{
    if(!session&&busy!=='连接中')return
    const leave=()=>{stop();note('已转入后台，本次配对已关闭。')}
    window.addEventListener('zye-pause',leave)
    return ()=>window.removeEventListener('zye-pause',leave)
  },[session,busy])
  useEffect(()=>{
    if(!session)return
    const run=token.current
    const timer=setInterval(()=>{
      update(Date.now())
      if(Date.now()>=session.expires){stop();note('配对已过期，请在电脑端重新生成二维码。')}
    },1000)
    let id,active=true
    async function poll(){
      if(!active||run!==token.current)return
      try{
        const state=await request('lanState')
        if(!active||run!==token.current)return
        if(state.phase==='approved')set(state)
        else if(state.phase!=='confirm')throw Error('电脑已停止配对。')
        else id=setTimeout(poll,1500)
      }catch(e){if(active&&run===token.current){stop();note(e.message)}}
    }
    if(session.phase==='confirm')id=setTimeout(poll,1500)
    return ()=>{active=false;clearInterval(timer);clearTimeout(id)}
  },[session])
  async function pair(scan){
    if(busy||!flush())return
    const run=++token.current
    note('');wait(scan?'等待扫码':'连接中')
    try{
      const code=scan?await request('scan'):text.trim()
      if(run!==token.current)return
      wait('连接中');type('')
      const info=await request('lanPair',{code})
      if(run!==token.current)return
      update(Date.now());set(info);show(false)
    }catch(e){if(token.current===run){stop();note(e.message);if(scan)show(true)}}
    finally{if(run===token.current)wait('')}
  }
  async function transfer(){
    if(!session||session.phase!=='approved'||busy||!flush())return
    wait('传输中');note('')
    const run=token.current
    try{
      const result=await request('lanTransfer',session.direction==='send'?{}:{book:transportBook(chosen)})
      if(run!==token.current)return
      stop()
      if(result.sent)finish(chosen.title)
      else accept(result.book)
    }catch(e){if(run===token.current){stop();note(e.message)}}
  }
  // A scan requests one transfer. Never auto-send a manuscript, or apply an incoming one.
  useEffect(()=>{
    if(session?.phase==='approved'&&session.direction==='send'&&!busy)transfer()
  },[session,busy])
  const remaining=Math.max(0,Math.floor(((session?.expires||0)-now)/1000))
  const fromPc=session?.direction==='send'
  return <main className="scroll inner">
    <div className="section-heading"><h1>设备互传</h1><span className="status"><ShieldCheck size={14}/>{session?'本次配对':'默认关闭'}</span></div>
    {sent?<div className="panel pairing centered"><CheckCircle2 size={44}/><h2>已发送《{sent}》</h2><p>请在电脑上比对并确认接收。本次连接已关闭。</p><button className="button primary wide" onClick={()=>finish('')}>完成</button></div>:
    session?<div className="panel pairing">
      <Devices send={fromPc}/>
      <h2>{fromPc?'接收电脑作品':'发送作品到电脑'}</h2>
      <p>{session.ip}　·　剩余 {Math.floor(remaining/60)} 分 {remaining%60} 秒</p>
      <div className="phrase">{session.phrase.slice(0,3)} {session.phrase.slice(3)}</div>
      <p className="verify">核对电脑上的数字，一致再点允许。</p>
      {!fromPc&&<><Picker label="选择发送的作品" value={target} options={db.books.length?db.books.map(b=>[b.id,b.title]):[['','暂无作品']]} onChange={select}/>
        {chosen?<p>将发送 {all(chosen).length} 章、设定、历史和批注。不会发送本机设置、回收站或其他作品。</p>:!db.books.length&&<p>手机还没有作品，请先在书架新建或导入。</p>}</>}
      {fromPc?<div className="waiting">{busy||'等待电脑允许后预览…'}</div>:<button className="button primary wide" disabled={!!busy||session.phase!=='approved'||!chosen} onClick={transfer}>{busy||(session.phase!=='approved'?'等待电脑允许…':'发送这本书')}</button>}
      <button className="button plain wide" onClick={stop}>取消并断开</button>
    </div>:<>
      <div className="panel pairing">
        <div className="wifi-ring"><Wifi size={29}/></div>
        <h2>与电脑面对面互传</h2>
        <p>同一 Wi-Fi 下，点电脑顶栏的手机图标，选发送或接收，再用手机扫一扫。</p>
        <button className="button primary wide" onClick={()=>pair(true)} disabled={!!busy}><ScanLine size={19}/>{busy||'扫一扫'}</button>
        {!manual?<button className="inline-btn" onClick={()=>show(true)}><KeyRound size={15}/>粘贴完整配对文本</button>:<div>
          <textarea rows={3} className="field code" aria-label="完整配对文本" placeholder="粘贴电脑上复制的 ZYE1|… 配对文本" value={text} onChange={e=>type(e.target.value)} maxLength={256}/>
          <button className="button wide" disabled={!text.trim()||!!busy} onClick={()=>pair(false)}>连接电脑</button></div>}
        {busy&&<button className="inline-btn" onClick={stop}>取消连接</button>}
      </div>
      {error&&<div className="noticeBox">{error}</div>}
      <h3 className="subhead">不在同一网络</h3>
      <div className="panel"><Line icon={FileDown} label="导入本地文件" sub="整书备份、TXT 或 Markdown" onClick={openFile}/>
      {book&&<Line icon={Share2} label="通过系统分享" sub={'《'+book.title+'》 · 可选蓝牙等渠道'} onClick={()=>sheet(<ExportBook target={book}/>)}/>}</div>
      <div className="fine tip"><Shield size={16}/><span>无需账号，不扫描附近设备。二维码仅用一次，5 分钟内有效。每次都要双方确认，退出互传页即断开。</span></div>
    </>}
  </main>
}
function Detail({item}){
  return <Sheet title={item.title}><div className="mobile-diff"><Diff before={item.left} after={item.right}/></div></Sheet>
}
export function Receive({incoming}){
  const {db,change,go,back,toast,sheet,clearIncoming,replaceShelf}=usePhone()
  const local=db.books.find(b=>b.id===incoming.id)
  const rows=React.useMemo(()=>transferDiff(local,incoming),[local,incoming])
  const [selected,set]=useState(new Set())
  const toggle=r=>{const next=new Set(selected);if(next.has(r.key))next.delete(r.key);else next.add(r.key);set(next)}
  const apply=action=>{
    const run=()=>{
      try{
        const next=structuredClone(db)
        receiveBook(next,incoming,action,selected)
        if(!replaceShelf(next))return
        clearIncoming();go('home')
        toast(local&&action!=='copy'?'已保存，本机原稿已另存备份':'作品已加入书架')
      }catch(e){toast(e.message)}
    }
    if(action==='new'||action==='copy'){run();return}
    sheet(<Ask title={action==='merge'?'合并所选内容？':'采用电脑整书？'} description={action==='merge'?'只替换勾选项。新增章追加在对应卷末，本机未选内容保留。合并前另存原稿。':'当前本机稿将另存为备份，接收版本会成为当前稿。'} action={run}/>)
  }
  return <div className="screen">
    <Top title="接收预览" sub="确认前不会更改书稿"/>
    <main className="scroll inner review">
      <div className="panel result"><BookOpen size={26}/><div className="grow"><h2>{incoming.title}</h2><p>{all(incoming).length} 章 · {num(total(incoming))} 字 · {incoming.notes.length} 张设定卡</p></div></div>
      {local?<><p className="muted">本机已有这部作品。点标题核对原文，勾选要从对方采用的内容。</p>
        <div className="panel">{rows.map(r=><div key={r.key} className="item"><input type="checkbox" aria-label={'采用'+r.title} disabled={!r.available} checked={selected.has(r.key)} onChange={()=>toggle(r)}/><button className="grow" onClick={()=>sheet(<Detail item={r}/>)}><b>{r.title}</b><small>{r.tag}</small></button><ChevronRight size={15}/></div>)}</div>
        {!rows.length&&<p>两边的正文和主要资料一致，历史或光标位置可能不同。</p>}</>:
        <><h3>章节预览</h3><div className="panel">{all(incoming).slice(0,80).map(c=><details key={c.id}><summary>{c.title} · {num(count(c.text))} 字</summary><article>{c.text.slice(0,600)}</article></details>)}</div></>}
    </main>
    <div className="actionBar">
      {local?<><button onClick={()=>apply('copy')}>另存副本</button><button onClick={()=>apply('replace')}>使用整书</button><button className="primary button" disabled={!selected.size} onClick={()=>apply('merge')}>合并 {selected.size} 项</button></>:<button className="primary button grow" onClick={()=>apply('new')}>加入书架</button>}
    </div>
  </div>
}
