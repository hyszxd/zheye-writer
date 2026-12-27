import {load,persist,request} from './bridge.mjs'
import React,{useEffect,useRef,useState,useCallback} from 'react'
import {createRoot} from 'react-dom/client'
import {BookOpen,NotebookPen,Wifi,SlidersHorizontal,Plus,BookMarked,Smartphone,History,FileDown,FolderOpen,Check,CheckCircle2,RotateCcw,Target,Trash2,Eye,Sun,ShieldCheck,Moon,Headphones,CloudOff,Share2,PenLine,KeyRound,ArrowRight,FileArchive} from 'lucide-react'
import {all,current,day,num,id} from '../../src/ui/shared'
import {transportBook} from '../../src/ui/local-book.mjs'
import {Context,Action,Line,Top,Sheet,Ask,Naming,NewBook,ExportBook,Picker,splitText,usePhone,total,human} from './common'
import {Sync,Receive} from './Sync'
import {Writing,Reader,Appearance} from './Writing'
import {Library,Book,Notes} from './Library'
import './phone.css'

const tabs=[['home','书架',BookOpen],['notes','灵感',NotebookPen],['sync','互传',Wifi],['settings','我的',SlidersHorizontal]]
function Trash(){
  const {db,change,toast}=usePhone()
  function restore(entry){
    const b=db.books.find(b=>b.id===entry.bookId)
    if(entry.type==='卡片'&&!b){toast('先恢复这张卡所属的作品');return}
    change(()=>{
      if(entry.type==='卡片'){
        if(b.notes.some(n=>n.id===entry.value.id))entry.value.id=id()
        b.notes.unshift(entry.value)
      }else{
        if(db.books.some(x=>x.id===entry.value.id))entry.value.id=id()
        db.books.unshift(entry.value);db.active=entry.value.id
      }
      db.trash=db.trash.filter(x=>x.id!==entry.id)
    },true)
    toast('已恢复到本机')
  }
  return <Sheet title="回收站">{db.trash.length?db.trash.map(t=><Line key={t.id} label={t.value.title} sub={t.type} end={<span className="tag">恢复</span>} arrow={false} onClick={()=>restore(t)}/>):<p className="empty">还没有移除的作品或卡片</p>}</Sheet>
}
function Preferences(){
  const {db,book,prefs,setting,sheet,go,toast,openFile,accept}=usePhone()
  const days=Array.from({length:7},(_,i)=>{
    const d=new Date();d.setDate(d.getDate()-6+i)
    return {label:i===6?'今天':(d.getMonth()+1)+'/'+d.getDate(),n:db.activity?.[day(d)]||0}
  })
  const max=Math.max(1,...days.map(d=>Math.abs(d.n)))
  const goal=()=>sheet(<Naming title="每日写作目标" initial={String(prefs.goal)} action={s=>{
    if(!/^[1-9]\d{0,5}$/.test(s)){toast('请输入 1 到 999999 的整数');return}
    setting({goal:Number(s)})
  }}/>)
  async function previous(){
    try{
      const old=await request('restorePrevious')
      if(!old?.books?.length){toast('上一版书架没有作品');return}
      sheet(<Sheet title="上一版书架"><p className="hint">选择一本作品预览，确认后才恢复。</p>{old.books.map(b=><Line key={b.id} label={b.title} sub={num(total(b))+' 字'} onClick={()=>{sheet(null);accept(b)}}/>)}</Sheet>)
    }catch(e){toast(e.message)}
  }
  return <main className="scroll inner">
    <div className="section-heading"><h1>我的写作</h1><span className="status"><ShieldCheck size={14}/>仅存本机</span></div>
    <div className="panel chart"><div className="row"><b>本机近七天净增</b><span>{num(days.reduce((s,d)=>s+d.n,0))} 字</span></div>
      <div className="days">{days.map((d,i)=><div key={i}><small>{num(d.n)}</small><i className={d.n<0?'below':''} style={{height:Math.max(3,Math.abs(d.n)*60/max)+'px'}}/><small>{d.label}</small></div>)}</div>
    </div>
    <h3 className="subhead">偏好</h3>
    <div className="panel">
      <Line icon={Target} label="每日目标" end={<small>{num(prefs.goal)} 字</small>} onClick={goal}/>
      <Line icon={Sun} label="排版、纸色与朗读" onClick={()=>sheet(<Appearance/>)}/>
      <Line icon={Eye} label="优先锁定阅读" sub="从书架打开作品时直接进入只读模式" arrow={false} end={<i className={'switch '+(prefs.preferRead?'on':'')}/>} onClick={()=>setting({preferRead:!prefs.preferRead})}/>
      <Line icon={Moon} label="夜间模式" arrow={false} end={<i className={'switch '+(prefs.dark?'on':'')}/>} onClick={()=>setting({dark:!prefs.dark})}/>
    </div>
    <h3 className="subhead">本地数据</h3>
    <div className="panel">
      <Line icon={FileDown} label="导入作品" onClick={openFile}/>
      {book&&<Line icon={FileArchive} label="备份与分享当前作品" sub={book.title} onClick={()=>sheet(<ExportBook target={book}/>)}/>}
      <Line icon={History} label="从上一版书架恢复" onClick={previous}/>
      <Line icon={Trash2} label="回收站" end={<small>{db.trash.length} 项</small>} onClick={()=>sheet(<Trash/>)}/>
      <Line icon={Wifi} label="局域网互传" sub="每次单独授权，不在后台连接" onClick={()=>go('sync')}/>
    </div>
    <p className="fine tip"><ShieldCheck size={16}/>离线写作，无需登录。作品保存在应用私有目录。卸载、换机或清除数据前，请先导出备份。<br/>折页行舟 · Android 1.0　GPL-3.0-only</p>
  </main>
}
function App({initial}){
  const db=initial
  const [page,route]=useState('home'),[incoming,setBook]=useState(null),[panel,sheet]=useState(null)
  const [notice,show]=useState(''),[saved,status]=useState('saved'),[,redraw]=useState(0)
  const book=db.books.find(b=>b.id===db.active)||db.books[0],ch=book&&current(book)
  const [prefs,setPref]=useState(()=>({size:19,leading:1.95,font:'sans-serif',dark:false,paper:'white',rate:1,indent:false,goal:3000,...db.prefs}))
  const quickScan=useRef(false),time=useRef(),writes=useRef(),pending=useRef(false),first=useRef(0),jump=useRef(null),backAction=useRef(),lastPage=useRef('home')
  const toast=useCallback(msg=>{show(String(msg));clearTimeout(time.current);time.current=setTimeout(()=>show(''),3300)},[])
  const flush=useCallback(()=>{
    clearTimeout(writes.current)
    if(!pending.current)return true
    try{persist(db);pending.current=false;first.current=0;status('saved');return true}
    catch(e){status('error');toast(e.message||'本机保存失败，请先导出作品。');return false}
  },[db])
  function change(fn,now=false){
    const today=day(),before=book?.daily?.[today]||0
    fn(db)
    // Only count changes made on this phone, never restored copies or imported totals.
    const delta=(book?.daily?.[today]||0)-before
    if(delta){db.activity??={};db.activity[today]=(db.activity[today]||0)+delta}
    pending.current=true;first.current||=Date.now()
    redraw(n=>n+1)
    if(now)return flush()
    status('busy')
    clearTimeout(writes.current)
    writes.current=setTimeout(flush,Math.max(0,Math.min(550,first.current+3000-Date.now())))
    return true
  }
  function replaceShelf(next){
    try{
      persist(next)
      clearTimeout(writes.current);pending.current=false;first.current=0
      Object.assign(db,next);redraw(n=>n+1);status('saved');return true
    }catch(e){toast(e.message);return false}
  }
  function setting(update){
    const p={...prefs,...update}
    setPref(p);change(s=>{s.prefs=p},true)
  }
  function go(view){
    flush();sheet(null)
    if(view!=='receive')setBook(null)
    route(view)
  }
  function open(key,what='book'){
    if(!db.books.some(b=>b.id===key))return
    change(s=>{s.active=key},true);go(what)
  }
  function atChapter(cid,from,to){
    if(!all(book).some(c=>c.id===cid))return
    if(from!=null)jump.current={cid,from,to:to??from}
    change(()=>{book.active=cid},true);go('write')
  }
  function accept(b){
    try{
      const data=transportBook(b)
      lastPage.current=page==='sync'?'sync':'home'
      setBook(data);go('receive')
    }catch(e){toast(e.message||'无法读取作品。')}
  }
  const scanNow=()=>{quickScan.current=true;go('sync')}
  const back=()=>{
    if(panel){sheet(null);return}
    if(page==='home'){if(flush())request('finish').catch(e=>toast(e.message));return}
    if(page==='receive'){sheet(<Ask title="放弃这份预览？" description="它还没有写入书架。退出后需要重新接收或导入。" button="放弃预览" action={()=>go(lastPage.current)}/>);return}
    if(page==='reader'){go('home');return}
    go(page==='write'?'book':'home')
  }
  backAction.current=back
  async function openFile(){
    if(!flush())return
    try{
      const f=await request('import')
      if(f?.format==='zheye')accept(f.book)
      else if(f?.format==='txt')accept(splitText(f.title||'',f.text))
    }catch(e){toast(e.message)}
  }
  useEffect(()=>{
    const askBack=e=>{if(e.type==='zye-back'||e.key==='Escape')backAction.current()}
    const warn=e=>toast(e.detail)
    const hide=()=>{if(document.hidden)flush()}
    window.addEventListener('zye-back',askBack)
    window.addEventListener('keydown',askBack)
    window.addEventListener('zye-pause',flush)
    window.addEventListener('zye-warning',warn)
    window.addEventListener('pagehide',flush)
    document.addEventListener('visibilitychange',hide)
    return ()=>{clearTimeout(time.current);clearTimeout(writes.current);window.removeEventListener('zye-back',askBack);window.removeEventListener('keydown',askBack);window.removeEventListener('zye-pause',flush);window.removeEventListener('zye-warning',warn);window.removeEventListener('pagehide',flush);document.removeEventListener('visibilitychange',hide)}
  },[])
  const nav=tabs.some(t=>t[0]===page)
  return <Context.Provider value={{quickScan,scanNow,db,book,ch,go,open,atChapter,jump,sheet,back,change,prefs,setting,flush,saved,openFile,toast,accept,replaceShelf,clearIncoming:()=>setBook(null)}}>
    <div className={'phone '+(prefs.dark?'dark':prefs.paper)} style={{'--fontSize':prefs.size+'px','--leading':prefs.leading,'--face':prefs.font}}>
      {page==='home'&&<Library/>}
      {page==='settings'&&<Preferences/>}
      {page==='notes'&&<Notes/>}
      {page==='sync'&&<Sync/>}
      {page==='receive'&&incoming&&<Receive incoming={incoming}/>}
      {page==='book'&&book&&<Book/>}
      {page==='write'&&ch&&<Writing key={ch.id}/>}
      {page==='reader'&&ch&&<Reader key={ch.id}/>}
      {nav&&<nav>{tabs.map(([p,label,I])=><button key={p} aria-pressed={p===page} onClick={()=>go(p)}><I size={21}/><span>{label}</span></button>)}</nav>}
      {panel}
      {notice&&<div className="toast" role="status">{notice}</div>}
    </div>
  </Context.Provider>
}
const root=createRoot(document.getElementById('root'))
try{
  const db=load()
  db.trash??=[];db.prefs??={}
  db.books.forEach(transportBook)
  root.render(<App initial={db}/>)
}catch(e){root.render(<div style={{padding:'50px 22px'}}><h2>书架暂时无法打开</h2><p>{e.message}</p><button onClick={()=>location.reload()}>重试</button></div>)}
