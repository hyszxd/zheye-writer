import React,{useState,useMemo} from 'react'
import {Plus,ArrowUpRight,BookOpen,ChevronRight,MoreHorizontal,FileDown,Search,PenLine,Trash2,FolderPlus,FilePlus2,CloudOff,ScanLine,ArrowRight,ArrowLeft,NotebookPen,Moon,Sun,Eye,Send,Clock3,ShieldCheck,Bookmark,SlidersHorizontal,Smartphone,FolderOpen,FileText,Headphones,BookMarked,LibraryBig,ChevronDown,Settings2,RotateCcw,Save,Lock,Wifi,Archive,History,ClipboardPenLine,Check,Flag,UserRound,MapPin,Globe2,Lightbulb,Palette} from 'lucide-react'
import {num,day,count,id,all,chapter,current} from '../../src/ui/shared'
import {record,withOutline} from '../../src/ui/timeline.mjs'
import {Line,Top,Action,Sheet,Picker,Ask,Naming,NewBook,ExportBook,newChapterDialog,total,human,usePhone} from './common'
import {Crane} from '../../src/ui/illustration'
import {request} from './bridge.mjs'
import {receiveBook,transportBook} from '../../src/ui/local-book.mjs'

function Lake(){
  return <svg className="lake" aria-hidden="true" viewBox="0 0 380 182" preserveAspectRatio="xMaxYMid slice">
    <defs>
      <linearGradient id="sky" x2=".4" y2="1"><stop stopColor="#e6f2ea"/><stop offset=".6" stopColor="#f8f4de"/><stop offset="1" stopColor="#d5e8df"/></linearGradient>
      <linearGradient id="water" x2=".1" y2="1"><stop stopColor="#f5f3d5"/><stop offset="1" stopColor="#a2cdc3"/></linearGradient>
      <linearGradient id="hills" x2=".1" y2="1"><stop stopColor="#478476"/><stop offset="1" stopColor="#a6c5ae"/></linearGradient>
      <linearGradient id="fog"><stop stopColor="#e4f1ea"/><stop offset=".3" stopColor="#e4f1ea" stopOpacity=".96"/><stop offset=".74" stopColor="#e4f1ea" stopOpacity="0"/></linearGradient>
    </defs>
    <rect width="380" height="182" fill="url(#sky)"/>
    <circle cx="290" cy="59" r="27" fill="#efb779"/>
    <path d="M260 51h38m4 0h9m-42 4h-34m62 13h47m-23 4h-14" stroke="#fff7e4" strokeWidth="2" strokeLinecap="round"/>
    <path d="M0 98Q50 82 80 91T130 84L155 73 167 75 174 69 185 76 195 75 211 63 217 65 224 59 235 71 244 74 254 83 273 85 287 80 299 82 315 76 325 65 333 61 340 56 350 52 355 49 370 57 380 55V127H0Z" fill="#aecbbc"/>
    <path d="M0 102Q68 72 145 85L158 81 172 88 192 84 205 72 211 74 221 82 232 84 254 93 262 98 296 104 323 99 337 93 343 86 351 82 372 60 380 63V121H0Z" fill="url(#hills)"/>
    <path d="M315 110L323 98 335 94 346 85 359 81 365 71 379 66 390 65V126H301Z" fill="#458478"/>
    <path d="M0 112Q125 99 222 107T380 107V182H0Z" fill="url(#water)"/>
    <g strokeLinecap="round" strokeWidth="1.3"><path d="M218 118h42m8 0h39m-27-4h23m-32 14h52m-62 7h38m19 1h17m-92 8h56m-36 6h27m-44 9h83m-46 6h18" stroke="#fef9db"/><path d="M155 132h38m15 10h31m-20 11h53m36-3h44m-10-27h28m-55 48h42m-8-11h21" stroke="#82aea2"/></g>
    <path d="M380 92L366 95 350 106 343 107 328 114 307 119 380 118Z" fill="#2e7165"/>
    {[[377,72,37],[357,96,18],[363,86,23],[371,77,25],[338,102,10],[348,99,14],[333,106,7]].map(([x,y,h])=><path key={x} transform={'translate('+x+' '+y+') scale('+h/20+')'} d="M0 0L-3.5 8H-1L-5 14H-2L-6 19 6 19 2 14H5L1 8H3Z" fill="#25665a"/>)}
    <g transform="translate(271 139)"><path d="M-27 -3q20 5 58-1l-10 7h-39Z" fill="#254e45"/><path d="M-15-4L-4-42-3-7Z" fill="#d58251"/><path d="M-2-43Q9-38 14-10L-1-6Z" fill="#fffcef"/><path d="M-3-46V-1m19-6 4 7" stroke="#795e42" strokeWidth="1.3"/><path d="M-21 6h38m-27 4h33m-28 3h11" stroke="#548e80"/></g>
    <path d="M215 37q6-1 9 4 2-5 8-7m-3 12q4 0 6 3 3-4 7-4m-3-15q4-1 6 2 2-4 6-5" stroke="#386b61" strokeWidth="1.3" fill="none" strokeLinecap="round"/>
    <path d="M381 146L362 151 354 162 341 163 310 182H380Z" fill="#548e7d"/>
    <rect width="380" height="182" fill="url(#fog)"/>
  </svg>
}
export function Library(){
  const {db,book,go,prefs,sheet,open,openFile,setting,scanNow}=usePhone()
  const [q,set]=useState('')
  const books=db.books.filter(b=>[b.title,b.author].some(s=>s.includes(q.trim()))).sort((a,b)=>b.updated-a.updated)
  const today=db.activity?.[day()]||0
  return <main className="scroll inner home">
    <div className="brandRow"><img src="./logo.png" width="37" height="37"/><h1>折页行舟</h1><span className="grow"/>
      <Action label="扫码互传" icon={ScanLine} onClick={scanNow}/>
      <Action label={prefs.dark?'日间模式':'夜间模式'} icon={prefs.dark?Sun:Moon} onClick={()=>setting({dark:!prefs.dark})}/>
      <Action label="新建作品" icon={Plus} className="act primary" onClick={()=>sheet(<NewBook/>)}/></div>
    <button className="journal" onClick={()=>go('settings')}>
      <Lake/><div><span>今日净增</span><div className="progressBig"><strong>{num(today)}</strong> / {num(prefs.goal)} 字</div>
        <div className="progressTrack"><span style={{width:Math.max(0,Math.min(100,today*100/prefs.goal))+'%'}}/></div>
        <span>{today>=prefs.goal?'今日目标已达成':today>0?'还差 '+num(prefs.goal-today)+' 字':'写下今天的第一句'}</span></div>
    </button>
    {book&&<button className="continue" onClick={()=>go(prefs.preferRead?'reader':'write')}><span className="round">{prefs.preferRead?<Eye size={17}/>:<PenLine size={17}/>}</span><div className="grow"><small>{prefs.preferRead?'继续阅读':'继续写作'}</small><b className="cut">{book.title} · {current(book).title}</b></div><ArrowRight size={19}/></button>}
    <div className="subhead row"><h2>我的作品 <small>{db.books.length}</small></h2><span className="grow"/><button onClick={openFile}><FileDown size={17}/>导入</button></div>
    {db.books.length>3&&<div className="search"><Search size={17}/><input placeholder="搜索书名或作者" value={q} onChange={e=>set(e.target.value)}/></div>}
    {db.books.length?<div className="books">{books.map((b,i)=><div className="bcard" key={b.id}>
      <button onClick={()=>open(b.id,prefs.preferRead?'reader':'book')} className="bookOpen">
        <div className={'cover cover'+(i%4)}><span>{Array.from(b.title).slice(0,4).join('')}</span><i/></div>
        <div className="grow"><h3 className="cut">{b.title}</h3><p>{all(b).length} 章　{num(total(b))} 字</p><small>{human(b.updated)} 编辑</small></div>
      </button>
      <Action label={'管理'+b.title} icon={MoreHorizontal} onClick={()=>sheet(<BookMenu b={b}/>)}/>
    </div>)}{!books.length&&<p className="empty">没有匹配的作品</p>}</div>:
    <div className="panel welcome">
      <h3>故事从这里开始</h3><p>可以在手机上直接写，也可以接着电脑上的进度写。</p>
      <button className="button primary wide" onClick={()=>sheet(<NewBook/>)}><Plus size={18}/>新建作品</button>
      <button className="button wide" onClick={()=>go('sync')}><ScanLine size={18}/>从电脑接收</button>
    </div>}
    <p className="footnote"><ShieldCheck size={14}/>仅存本机 · 互传须双方确认</p>
  </main>
}
export function BookMenu({b}){
  const {book,db,sheet,change,go,open,toast}=usePhone()
  return <Sheet title={b.title}>
    <Line icon={NotebookPen} label="编辑书名和作者" onClick={()=>sheet(<NewBook editing={b}/>)}/>
    <Line icon={BookMarked} label="查看目录" onClick={()=>open(b.id)}/>
    <Line icon={Eye} label="阅读和朗读" onClick={()=>open(b.id,'reader')}/>
    <Line icon={Send} label="备份、导出与分享" onClick={()=>sheet(<ExportBook target={b}/>)}/>
    <Line icon={Trash2} label="移入回收站" onClick={()=>sheet(<Ask title="移入回收站？" description={'《'+b.title+'》将移至本机回收站。保留最近删除的 20 项。'} button="移入回收站" action={()=>{
      change(s=>{s.trash.unshift({id:id(),type:'作品',value:b});s.trash.length=Math.min(20,s.trash.length);s.books=s.books.filter(x=>x.id!==b.id);if(b.id===s.active)s.active=s.books[0]?.id||''},true);go('home')
    }}/>)}/>
  </Sheet>
}
export function Book(){
  const api=usePhone(),{book,ch,sheet,go,change,atChapter}=api
  const [q,set]=useState(''),[tab,select]=useState('目录')
  const result=q?all(book).flatMap(c=>{
    const i=c.text.indexOf(q)
    return i>=0||c.title.includes(q)?[{c,i}]:[]
  }):[]
  return <div className="screen">
    <Top title={book.title} sub={all(book).length+' 章 · '+num(total(book))+' 字'}><Action label="阅读" icon={Eye} onClick={()=>go('reader')}/><Action label="管理作品" icon={MoreHorizontal} onClick={()=>sheet(<BookMenu b={book}/>)}/></Top>
    <div className="tabs bar">{['目录','大纲','资料','批注'].map(v=><button key={v} className={tab===v?'sel':''} onClick={()=>select(v)}>{v}</button>)}</div>
    {tab==='目录'?<><main className="scroll inner">
      <div className="search"><Search size={17}/><input placeholder="搜索全书正文和章节标题" value={q} onChange={e=>set(e.target.value)}/></div>
      {q?<div className="panel">{result.map(({c,i})=><Line key={c.id} label={c.title} sub={i<0?'章名匹配':c.text.slice(Math.max(0,i-22),i+q.length+36)} onClick={()=>atChapter(c.id,Math.max(0,i),i>=0?i+q.length:0)}/>)}{!result.length&&<p className="empty">未找到结果</p>}</div>:
       book.volumes.map(v=><div key={v.id}>
         <div className="row subhead"><h3 className="cut"><FolderOpen size={16}/>{v.title}</h3><span className="grow"/><Action label={'在'+v.title+'中新建章节'} icon={Plus} onClick={()=>newChapterDialog(api,v)}/></div>
         <div className="panel">{v.chapters.map(c=><Line key={c.id} label={c.title||'未命名章节'} className={'item '+(c.id===ch.id?'selected':'')} sub={c.summary?c.summary.slice(0,50):null} end={<small>{num(count(c.text))} 字</small>} onClick={()=>atChapter(c.id)}/>)}
           {!v.chapters.length&&<Line label="添加第一章" icon={Plus} onClick={()=>newChapterDialog(api,v)}/>}</div>
       </div>)}
    </main>
    <div className="actionBar"><button className="button" onClick={()=>sheet(<Naming title="新建分卷" initial={'第'+(book.volumes.length+1)+'卷'} action={title=>change(()=>book.volumes.push({id:id(),title,chapters:[]}))}/>)}><FolderPlus size={16}/>新建分卷</button><button className="button primary grow" onClick={()=>newChapterDialog(api)}><Plus size={17}/>新建章节</button></div></>:
    tab==='大纲'?<div className="outlineBody"><label>全书大纲</label><textarea value={book.outline} onChange={e=>{const text=e.target.value;change(()=>withOutline(book,o=>record(o,{text},{group:'outline'})))}} placeholder="记下故事主线、人物动机和关键转折…"/></div>:
    tab==='资料'?<Notes inside/>:<Marks/>}
  </div>
}
const icons={人物:UserRound,地点:MapPin,世界观:Globe2,伏笔:Flag,灵感:Lightbulb}
export function NoteEdit({n,seed='',kind='灵感'}){
  const {book,change,sheet,toast}=usePhone()
  const [draft,set]=useState(()=>n?{...n}:{title:'',text:seed,kind,id:id(),aliases:[],plantId:kind==='伏笔'?book.active:'',dueId:'',payoffId:''})
  const update=key=>({value:draft[key]||'',onChange:e=>set({...draft,[key]:e.target.value})})
  const save=()=>{
    const val={...draft,title:draft.title.trim()||draft.text.trim().slice(0,24)}
    if(!val.title)return
    if(val.kind==='人物'&&val.aliasInput!==undefined)val.aliases=val.aliasInput.split(/[、,，；;]+/).map(s=>s.trim()).filter(Boolean)
    delete val.aliasInput
    if(val.kind!=='人物')val.aliases=[]
    if(val.kind!=='伏笔')val.plantId=val.dueId=val.payoffId=''
    change(()=>{if(n)book.notes[book.notes.findIndex(x=>x.id===n.id)]=val;else book.notes.unshift(val);book.updated=Date.now()},true)
    sheet(null);toast('已保存到《'+book.title+'》')
  }
  const chapters=[['','未指定'],...all(book).map(c=>[c.id,c.title])]
  return <Sheet title={n?'编辑资料':'记录灵感'}>
    <div className="tabs compact">{Object.keys(icons).map(k=><button key={k} className={draft.kind===k?'sel':''} onClick={()=>set({...draft,kind:k})}>{k}</button>)}</div>
    <input className="field" placeholder="名称（留空取首句）" {...update('title')} maxLength={120}/>
    {draft.kind==='人物'&&<input className="field" placeholder="别名，用顿号分隔" value={draft.aliasInput??draft.aliases?.join('、')??''} onChange={e=>set({...draft,aliasInput:e.target.value})}/>}
    <textarea className="field" rows={5} placeholder="写下想法、设定或一句对白…" {...update('text')}/>
    {draft.kind==='伏笔'&&[['plantId','埋设章'],['dueId','计划回收'],['payoffId','实际回收']].map(([k,t])=><div className="fieldRow" key={k}>{t}<Picker label={t} options={chapters} value={draft[k]||''} onChange={v=>set({...draft,[k]:v})}/></div>)}
    <div className="row buttons">{n&&<button className="button danger" onClick={()=>sheet(<Ask title="删除这张卡片？" description="卡片会移到本机回收站。" action={()=>{change(s=>{s.trash.unshift({id:id(),type:'卡片',value:n,bookId:book.id});s.trash.length=Math.min(s.trash.length,20);book.notes=book.notes.filter(x=>x.id!==n.id)},true)}}/>)}>删除</button>}
      <button className="button primary grow" disabled={!draft.title.trim()&&!draft.text.trim()} onClick={save}>保存卡片</button></div>
  </Sheet>
}
export function Notes({inside=false}){
  const {db,book,sheet,change}=usePhone()
  const [q,set]=useState(''),[kind,choose]=useState('全部')
  const found=(book?.notes||[]).filter(n=>(kind==='全部'||kind===n.kind)&&[n.title,n.text,...n.aliases||[]].some(v=>v.includes(q)))
  const list=book?all(book):[]
  const due=n=>n.kind==='伏笔'?(list.some(c=>c.id===n.payoffId)?'已回收':list.some(c=>c.id===n.dueId)&&list.findIndex(c=>c.id===book.active)>=list.findIndex(c=>c.id===n.dueId)?'到期未回收':'未回收'):''
  return <main className="scroll inner">
    <div className="section-heading"><h1>{inside?'作品资料':'灵感手记'}</h1>
      <Action label="新建卡片" icon={Plus} className="act primary" onClick={()=>sheet(book?<NoteEdit/>:<NewBook/>)}/></div>
    {!book?<div className="panel welcome"><Crane/><h3>让灵感跟着故事走</h3><p>先建一本书，就能收纳人物、伏笔和随手写的对白。</p><button className="button primary wide" onClick={()=>sheet(<NewBook/>)}>新建作品</button></div>:<>
      {!inside&&<Picker label="当前作品" value={book.id} onChange={v=>change(s=>{s.active=v})} options={db.books.map(b=>[b.id,b.title])}/>}
      <div className="search"><Search size={16}/><input placeholder="搜索名称、别名、内容" value={q} onChange={e=>set(e.target.value)}/></div>
      <div className="chips">{['全部',...Object.keys(icons)].map(k=><button key={k} className={kind===k?'sel':''} onClick={()=>choose(k)}>{k}</button>)}</div>
      <div className="noteGrid">{found.map(n=>{
        const I=icons[n.kind]||Lightbulb
        return <button key={n.id} className="panel note" onClick={()=>sheet(<NoteEdit n={n}/>)}>
          <div className="row"><span className="tag"><I size={14}/>{n.kind}</span>{due(n)&&<small className={due(n)==='到期未回收'?'danger':''}>{due(n)}</small>}</div>
          <b>{n.title}</b><p>{n.text||'轻点补充详情'}</p></button>})}</div>
      {!found.length&&<div className="panel welcome"><Crane/><h3>{q?'没有找到相关卡片':'记下刚冒出来的想法'}</h3><button className="button wide" onClick={()=>sheet(<NoteEdit kind={kind==='全部'?'灵感':kind}/>)}><Plus size={16}/>新建卡片</button></div>}
      {inside&&<><h3 className="subhead">故事时序 · {book.events?.length||0}</h3>{(book.events||[]).map(e=><details key={e.id}><summary>{e.time}　{e.title}</summary><article>{[e.place,e.people.join('、'),e.text].join('\n')}</article></details>)}
        <h3 className="subhead">人物关系</h3>{(book.relations||[]).map(e=><details key={e.id}><summary>{e.from} → {e.to}</summary><article>{e.text}</article></details>)}</>}
    </>}
  </main>
}
export function Marks(){
  const {book,atChapter,change,toast}=usePhone()
  const [show,set]=useState(false)
  const items=(book.marks||[]).filter(m=>!!m.done===show)
  return <main className="scroll inner"><div className="tabs"><button className={!show?'sel':''} onClick={()=>set(false)}>待办与书签</button><button className={show?'sel':''} onClick={()=>set(true)}>已完成</button></div>
    {items.map(m=><div className="panel mark" key={m.id}>
      <div className="row"><b>{m.kind}</b><small>{human(m.time)}</small></div><p>{m.text}</p>
      <button className="excerpt" onClick={()=>{
        const c=all(book).find(c=>c.id===m.chapterId)
        if(!c){toast('关联章节不存在');return}
        let pos=c.text.startsWith(m.quote,m.at)?m.at:c.text.indexOf(m.quote)
        if(pos<0){toast('原文有改动，已定位到附近');pos=Math.min(m.at,c.text.length)}
        atChapter(c.id,pos,pos+m.quote.length)
      }}>{m.quote||'查看原文'}</button>
      <button className="inline-btn" onClick={()=>change(()=>{m.done=!m.done})}><Check size={14}/>{show?'重新打开':'标为完成'}</button>
    </div>)}
    {!items.length&&<div className="empty">暂无批注。写作时点书签按钮就能添加。</div>}
  </main>
}
