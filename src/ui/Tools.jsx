import React,{useEffect,useState,useRef} from 'react'
import {useApp,Dialog,Select,Icon,all,count,num,day,bookCount,id} from './shared'
import {NewNote,MarkDialog,dueNotes} from './Reference'
import {Timer,Play,Pause,Square,NotebookPen,UserRound,Flag,ArrowRight,Search,BookOpen,CheckCheck,Headphones,Bookmark,PanelRight,History,ClipboardCheck,Lightbulb,Volume2,FileStack,CalendarRange,SquarePen,CircleCheck,TriangleAlert,Clock,Hand,Layers3,Package} from 'lucide-react'
import {SettingsDialog} from './Settings'
import {Versions} from './Versions'
import {Boards} from './Boards'
import {Variants} from './Variants'
import {GitBranch} from 'lucide-react'
import {Smartphone} from 'lucide-react'
import {LocalTransfer} from './LocalTransfer'
import {Project} from './Project'

export function useReader(ch,prefs,selection,toast){
  const [voices,setVoices]=useState([]),[status,setStatus]=useState(''),[current,set]=useState([0,0])
  const token=useRef(0),talk=useRef()
  function stop(){
    token.current++
    window.speechSynthesis?.cancel()
    setStatus('');talk.current=null
  }
  useEffect(()=>{
    const t=window.speechSynthesis
    if(!t)return
    const list=()=>setVoices(t.getVoices().filter(v=>v.localService&&/^zh|^cmn/i.test(v.lang)))
    list()
    t.addEventListener('voiceschanged',list)
    return ()=>{t.removeEventListener('voiceschanged',list);stop()}
  },[])
  useEffect(()=>{stop()},[ch.id])
  const voice=voices.find(v=>v.name===prefs.voice)||voices[0]
  function start(mode){
    if(!voice){toast('没有可用的本地中文语音，请检查 Windows 语言设置。');return}
    stop()
    const t=window.speechSynthesis,run=token.current
    const source=mode==='selection'?selection.text:mode==='position'?ch.text.slice(selection.from):ch.text
    const chunks=source.split(/\n+/).flatMap(p=>p.match(/.{1,140}(?:[。！？；，]|$)|.{1,140}/gu)||[]).map(s=>s.trim()).filter(Boolean)
    if(!chunks.length){toast('这段没有可朗读的文字');return}
    function read(i){
      if(token.current!==run)return
      if(i>=chunks.length){stop();toast('朗读结束');return}
      const u=new SpeechSynthesisUtterance(chunks[i])
      u.lang=voice.lang;u.voice=voice;u.rate=prefs.rate||1
      talk.current=u
      u.onend=()=>{if(token.current===run)read(i+1)}
      u.onerror=()=>{if(run===token.current){stop();toast('朗读中断，可尝试切换本地语音。')}}
      set([i+1,chunks.length])
      setStatus('reading');t.speak(u)
    }
    read(0)
  }
  function toggle(){
    if(!status)return start(selection.text?'selection':'chapter')
    if(status==='reading'){speechSynthesis.pause();setStatus('paused')}
    else{speechSynthesis.resume();setStatus('reading')}
  }
  return {status,current,voice,voices,start,stop,toggle}
}
function ReaderDialog(){
  const {reader,prefs,setting,modal,selection}=useApp()
  const [scope,pick]=useState(selection.text?'selection':'chapter')
  return <Dialog title="本地朗读校稿" width={490} footer={<><button className="btn" onClick={()=>modal(null)}>返回</button>
    <button className="btn primary" disabled={!reader.voice} onClick={()=>{modal(null);reader.start(scope)}}><Play size={15}/>开始朗读</button></>}>
    <p className="explain">使用 Windows 本机中文语音。朗读期间仍可修改正文，重新开始会读取最新版本。</p>
    <div className="lineChoice">朗读范围<Select value={scope} onChange={pick} options={[['chapter','本章全文'],['position','从光标起'],...(selection.text?[['selection','只读选段']]:[])]}/></div>
    <div className="lineChoice">本机语音{reader.voices.length?<Select value={reader.voice.name} options={reader.voices.map(v=>[v.name,v.name.split(' - ')[0]])} onChange={voice=>setting({voice})}/>:<span className="muted">请在 Windows 中安装中文语音</span>}</div>
    <div className="lineChoice">语速<Select value={prefs.rate||1} options={[.7,.85,1,1.15,1.3,1.5,1.8].map(r=>[r,r+' ×'])} onChange={v=>setting({rate:+v})}/></div>
  </Dialog>
}
export function Quest(){
  const {book,edit,modal}=useApp()
  const [minutes,change]=useState(25),[goal,target]=useState(500)
  function start(){
    edit(b=>{b.sprint={at:Date.now(),end:Date.now()+minutes*60000,minutes,goal,base:totalNet(book)}})
    modal(null)
  }
  return <Dialog title="写作冲刺" footer={<button className="btn primary" onClick={start} disabled={!minutes||!goal||minutes>180||goal>100000||minutes<1||goal<1}><Timer size={15}/>开始计时</button>}>
    <p className="explain">在限定时间内写完一个小目标。可以中途暂停，到点只作提醒，仍可继续写。</p>
    <label className="lineChoice">时长（1–180 分钟）<input className="field" type="number" style={{width:110}} aria-label="冲刺时长" value={minutes} onChange={e=>change(Math.floor(+e.target.value))}/></label>
    <label className="lineChoice">目标字数<input className="field" type="number" style={{width:110}} aria-label="冲刺字数" value={goal} onChange={e=>target(Math.floor(+e.target.value))}/></label>
  </Dialog>
}
const totalNet=b=>Object.values(b.daily||{}).reduce((a,n)=>a+n,0)
export function WorkStatus(){
  const {book,reader,edit,toast,modal,showSide,view,prefs}=useApp()
  const [now,tick]=useState(Date.now())
  const s=book.sprint
  const live=s&&!s.paused,net=s?totalNet(book)-s.base:0
  const time=s?Math.max(0,Math.ceil((s.end-(s.paused||now))/1000)):0
  const resume=(book.marks||[]).find(m=>m.kind==='下次接着写'&&!m.done)
  function finish(auto=false){
    edit(b=>{
      b.sessions??=[]
      b.sessions.unshift({at:s.at,end:Date.now(),goal:s.goal,net,minutes:s.minutes,completed:auto})
      b.sessions.length=Math.min(60,b.sessions.length);delete b.sprint
    },false)
    toast((auto?'时间到':'冲刺结束')+'，净增 '+net+' 字，目标 '+s.goal+' 字')
  }
  function pause(){
    tick(Date.now())
    edit(b=>{
      if(s.paused){b.sprint.end+=Date.now()-s.paused;delete b.sprint.paused}
      else b.sprint.paused=Date.now()
    },false)
  }
  useEffect(()=>{
    if(!live)return
    tick(Date.now())
    const t=setInterval(()=>tick(Date.now()),1000)
    return ()=>clearInterval(t)
  },[s?.at,live])
  useEffect(()=>{if(live&&s.end<=Date.now())finish(true)},[time,live,s?.at])
  return <div className="work-status">
    {resume&&!reader.status&&!s&&<button className="txt resume" title={resume.text} onClick={()=>showSide('marks')}><Bookmark size={14}/>下次接着写</button>}
    {reader.status&&<div className="live"><Volume2 size={14}/>{reader.current.join('/')}<Icon size={13} icon={reader.status==='paused'?Play:Pause} label={reader.status==='paused'?'继续朗读':'暂停朗读'} onClick={reader.toggle}/><Icon icon={Square} size={12} label="停止朗读" onClick={reader.stop}/></div>}
    {s&&<div className="live"><Timer size={14}/>{Math.floor(time/60)}:{String(time%60).padStart(2,'0')}<span>{net}/{s.goal} 字</span>
      <Icon size={13} icon={s.paused?Play:Pause} label={s.paused?'继续冲刺':'暂停冲刺'} onClick={pause}/><Icon icon={Square} size={12} label="结束冲刺" onClick={()=>finish()}/></div>}
  </div>
}
export function Preflight({one=false,back}){
  const {book,ch,modal,go,navigate,showSide}=useApp()
  const allCh=all(book),chapters=one?[ch]:allCh,rows=[],seen=new Set()
  for(const c of chapters){
    if(!c.text.trim())rows.push(['空白章节',c.title,()=>go(c.id)])
    if(!c.title.trim()||seen.has(c.title))rows.push(['章名重复或空缺',c.title||'未命名',()=>go(c.id)])
    seen.add(c.title)
    const m=/待补充|待修改|待续写|先占位|此处补|TODO|XXX|（待填）|【待定】/i.exec(c.text)
    if(m)rows.push(['疑似占位符',c.title+' · '+m[0],()=>go(c.id,m.index,m.index+m[0].length)])
    if(c.stage!=='定稿')rows.push([c.stage||'草稿',c.title,()=>go(c.id)])
  }
  for(const m of book.marks||[])if(!m.done&&m.kind!=='书签'&&chapters.some(c=>c.id===m.chapterId))rows.push([m.kind,m.text,()=>{go(m.chapterId);showSide('marks')}])
  for(const n of dueNotes(book,chapters.at(-1)))rows.push(['待回收伏笔',n.title,()=>navigate('notes')])
  return <Dialog title={one?'本章交稿检查':'全书交稿检查'} width={630} close={back} footer={<>
    <button className="btn" onClick={()=>navigate('proof')}>打开文字校对</button>
    <div className="spacer"/><button className="btn primary" onClick={()=>back?back():modal(null)}>{back?'返回导出':'完成'}</button></>}>
    <p className="explain">共 {chapters.length} 章，{num(chapters.reduce((s,c)=>s+count(c.text),0))} 字。列出可能遗漏的内容，是否修改由你决定。</p>
    <div className="fl-list">{rows.map(([name,text,fn],i)=><button key={i} onClick={fn}><small>{name}</small><span>{text}</span><ArrowRight size={14}/></button>)}</div>
    {!rows.length&&<div className="empty"><CircleCheck className="accent" size={30}/>没有发现空章、重名、占位符或到期待办。</div>}
  </Dialog>
}
export function ToolsDialog(){
  const {book,modal,showSide,navigate,openExchange,reader}=useApp()
  const [q,search]=useState('')
  const open=el=>()=>modal(el)
  const actions=[
    ['试写分支','Ctrl+D',GitBranch,open(<Variants/>)],
    ['手机互传','',Smartphone,open(<LocalTransfer/>)],
    ['分屏参照','F8',PanelRight,()=>{modal(null);showSide('ref')}],
    ['回头改 · 批注','Ctrl+M',SquarePen,open(<MarkDialog/>)],
    ['下次接着写','',Bookmark,open(<MarkDialog kind="下次接着写"/>)],
    ['快速记人物','',UserRound,open(<NewNote/>)],
    ['快速记伏笔','',Flag,open(<NewNote kind="伏笔"/>)],
    ['写作冲刺','',Timer,open(<Quest/>)],
    ['朗读校稿','F9',Headphones,open(<ReaderDialog/>)],
    ['故事看板与关系图','',Layers3,open(<Boards/>)],
    ['跨书搜索与复用','',FileStack,openExchange],
    ['交稿检查','',ClipboardCheck,open(<Preflight/>)],
    ['改动历史','Ctrl+Shift+H',History,open(<Versions/>)],
    ['整书备份迁移','',Package,open(<Project/>)],
    ['本地文字校对','',CheckCheck,()=>navigate('proof')],
    ['故事时间线','',CalendarRange,()=>navigate('timeline')],
    ['设置和快捷键','',NotebookPen,open(<SettingsDialog/>)]
  ].filter(x=>x[0].includes(q))
  return <Dialog title="写作工具" width={650}>
    <input className="field" data-start value={q} onChange={e=>search(e.target.value)} placeholder="搜索工具名称…" onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!(actions[0]?.[0]==='写作冲刺'&&book.sprint))actions[0]?.[3]()}}/>
    <div className="tool-grid">{actions.map(([label,key,I,fn])=><button key={label} disabled={label==='写作冲刺'&&!!book.sprint} onClick={fn}><I size={17}/>{label}<small>{key}</small></button>)}</div>
    {!actions.length&&<div className="empty">没有找到这个工具</div>}
  </Dialog>
}
