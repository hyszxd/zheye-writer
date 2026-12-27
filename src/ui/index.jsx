import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {produce} from 'immer'
import {BookOpenText,LibraryBig,Network,NotebookPen,ChartNoAxesColumn,Moon,Sun,Minus,Square,X,Copy,ChevronDown,CheckCheck,FileOutput,AlertCircle,LoaderCircle,Minimize2,Settings} from 'lucide-react'
import {ctx,useApp,day,newBook,defaults,active,current,Dialog,Icon,fontOptions} from './shared'
import {Shelf,SettingsDialog,ExportDialog,NewChapter,SearchDialog} from './dialogs'
import {Variants} from './Variants'
import {Versions} from './Versions'
import {LockedReader,UnlockReading} from './LockedReader'
import {LockKeyhole} from 'lucide-react'
import {Catalog,Editor,Outline} from './editor'
import {Notes,Stats} from './Extras'
import Assistant from './assistant'
import {Timeline} from './Timeline.jsx'
import {Proof} from './Proof.jsx'
import {Exchange} from './Exchange'
import {MarkDialog} from './Reference'
import {Milestone,ScanText} from 'lucide-react'
import './style.css'
import './panels.css'
import './workspace.css'
import {LocalTransfer} from './LocalTransfer'
import {Smartphone} from 'lucide-react'
import {CloudBadge} from './CloudSettings'
import {ManuscriptBadge,useManuscriptLink} from './ManuscriptLink.jsx'
import {ToolsDialog,useReader,WorkStatus} from './Tools'
import {LayoutGrid} from 'lucide-react'
const api=window.zheye
const views=[['write','写作',BookOpenText],['outline','大纲',Network],['notes','设定',NotebookPen],['timeline','时序',Milestone],['proof','校对',ScanText],['stats','统计',ChartNoAxesColumn]]
function Bar({saved,save,maximized}){
  const {book,modal,isFocus,setFocus,prefs,flushLocal,toast,locked}=useApp()
  const trayOnClose=prefs.closeAction==='minimize'
  async function closeWindow(){
    try{
      if(trayOnClose&&saved!=='saved'&&!await flushLocal()){
        toast('书稿尚未保存，窗口已保留。请检查保存位置。')
        return
      }
      await api.windowOp(trayOnClose?'tray':'close')
    }catch(e){toast(e.message)}
  }
  return <header className="topbar">
    {locked?<><strong className="lr-brand"><LockKeyhole size={17}/>锁定阅读</strong><i className="sep"/><span className="lr-book-cut">{book.title}</span></>:<>
    {isFocus?<button className="txt" onClick={()=>setFocus(false)}><Minimize2 size={16}/>退出专注</button>:<span className="brand">折页行舟</span>}
    <i className="sep"/>
    <button className="bookName" title="切换作品 · 我的书架" onClick={()=>modal(<Shelf/>)}><LibraryBig size={18}/><strong>{book.title}</strong><ChevronDown size={15}/></button>
    <WorkStatus/></>}
    <button onClick={save} className={'saveState '+(saved==='error'?'danger':'')} title="立即保存  Ctrl+S">
      {saved==='error'?<><AlertCircle size={15}/>保存失败 · 重试</>:saved==='saved'?<><CheckCheck size={17}/>已自动保存</>:<><LoaderCircle className="spin" size={14}/>保存中</>}
    </button>
    {!locked&&<><ManuscriptBadge/>
    <Icon icon={Smartphone} label="手机互传" onClick={()=>modal(<LocalTransfer/>)}/>
    <CloudBadge open={()=>modal(<SettingsDialog tab="cloud"/>)}/>
    <button className="btn exportBtn" onClick={()=>modal(<ExportDialog/>)}><FileOutput size={16}/>导出</button></>}
    <i className="sep"/>
    <div className="windowBtns">
      <Icon icon={Minus} label="最小化" onClick={()=>api.windowOp('minimize')}/>
      <Icon icon={maximized?Copy:Square} size={14} label={maximized?'还原':'最大化'} onClick={()=>api.windowOp('maximize')}/>
      <Icon icon={X} size={19} label="关闭窗口"
        title={trayOnClose?'最小化到系统托盘 · Ctrl+Q 退出折页行舟':'退出折页行舟  Ctrl+Q'}
        onClick={closeWindow}/>
    </div>
  </header>
}
function Nav(){
  const {view,navigate,prefs,setting,modal}=useApp()
  return <nav className="rail">
    <button className="logo" title="我的书架" aria-label="我的书架" onClick={()=>modal(<Shelf/>)}>
      <svg width="40" height="40" viewBox="0 0 64 64"><path d="M10 54C24 33 36 30 54 9 32 10 21 17 17 30l7-3-9 8-1 9z" fill="#fffced"/><path d="M19 46 49 19 45 32 34 34 42 36Q36 46 19 46Z" fill="#9bd9c4"/><circle cx="48" cy="48" r="4.5" fill="#f3ba7a"/></svg>
    </button>
    {views.map(([v,l,I])=><button key={v} onClick={()=>navigate(v)} className={'navItem '+(v===view?'on':'')}><I size={21}/>{l}</button>)}
    <div style={{flex:1}}/>
    <Icon icon={LayoutGrid} size={20} label="写作工具  Ctrl+K" onClick={()=>modal(<ToolsDialog/>)}/>
    <Icon icon={prefs.dark?Sun:Moon} size={20} label={prefs.dark?'切换日间模式':'切换夜间模式'} onClick={()=>setting({dark:!prefs.dark})}/>
    <Icon icon={Settings} size={20} label="设置" onClick={()=>modal(<SettingsDialog/>)}/>
  </nav>
}
function App({boot:initial}){
  const [boot,updateBoot]=useState(initial)
  const [cloud,changeCloud]=useState(initial.cloud)
  useEffect(()=>api.cloudUpdate(changeCloud),[])
  async function refreshAI(){
    const data=await api.aiStatus()
    updateBoot(old=>({...old,...data}))
    setKey(data.hasKey)
    return data
  }
  async function refreshLocations(){
    const info=await api.locationStatus()
    updateBoot(old=>({...old,dir:info.paths.library}))
    return info
  }
  const [state,setState]=useState(()=>{
    if(boot.state?.books.length)return boot.state
    const b=newBook()
    return {version:1,active:b.id,books:[b],prefs:defaults}
  })
  const stateRef=useRef(state),last=useRef(boot.state),timer=useRef(),auto=useRef(),firstDirty=useRef(0)
  const [saved,setSaved]=useState('saved'),[notice,setNotice]=useState(''),[popup,modal]=useState(null)
  const [maximized,setMaximized]=useState(boot.maximized)
  const [hasKey,setKey]=useState(boot.hasKey)
  const [view,setView]=useState('write'),[isFocus,setFocus]=useState(false)
  const [left,setLeft]=useState(true),[right,setRight]=useState(true)
  const [selection,setSelection]=useState({from:0,to:0,text:'',line:1,column:1})
  const [today,setToday]=useState(day())
  const editor=useRef(),pendingJump=useRef(),command=useRef()
  const prefs={...defaults,...state.prefs}
  const book=active(state),ch=current(book)
  const locked=!!prefs.lockedReading,entering=useRef(false)
  const toast=useCallback(s=>{setNotice(s);clearTimeout(timer.current);timer.current=setTimeout(()=>setNotice(''),3500)},[])
  const confirm=(title,msg,fn)=>modal(<Dialog title={title} footer={<><button className="btn" onClick={()=>modal(null)}>取消</button><button className="btn primary" onClick={()=>{modal(null);fn()}}>确认</button></>}><p className="explain">{msg}</p></Dialog>)
  const writingFile=useRef(false),queued=useRef(false),showSave=useRef(false),backupIssue=useRef('')
  const manuscript=useManuscriptLink({stateRef,last,setState,writingFile,toast,popup:popup||locked,editor,enabled:boot.manuscriptEnabled})
  const save=useCallback(async(show=false)=>{
    clearTimeout(auto.current)
    showSave.current||=show
    if(writingFile.current){queued.current=true;return}
    writingFile.current=true
    try{
      do{
        queued.current=false
        const data=stateRef.current
        firstDirty.current=0
        const result=await api.save(data)
        if(result?.warning&&result.warning!==backupIssue.current)toast(result.warning)
        backupIssue.current=result?.warning||''
        last.current=data
        if(data===stateRef.current){setSaved('saved');break}
      }while(queued.current)
      if(showSave.current&&last.current===stateRef.current)toast(backupIssue.current||'书稿已保存到本机')
    }catch(e){setSaved('error');toast('保存失败，请先导出书稿。'+e.message)}
    finally{writingFile.current=false;showSave.current=false}
  },[])
  useLayoutEffect(()=>{
    stateRef.current=state
    if(state===last.current)return
    setSaved('pending')
    if(!firstDirty.current)firstDirty.current=Date.now()
    clearTimeout(auto.current)
    auto.current=setTimeout(()=>save(),Math.max(0,Math.min(550,firstDirty.current+3000-Date.now())))
  },[state,save])
  useEffect(()=>{
    const end=e=>{if(last.current!==stateRef.current&&!api.flush(stateRef.current)){e.preventDefault();e.returnValue=false}}
    const blur=()=>{if(last.current!==stateRef.current)save()}
    const key=e=>command.current(e)
    window.addEventListener('beforeunload',end)
    window.addEventListener('blur',blur)
    window.addEventListener('keydown',key,true)
    const unsub=api.maximize(setMaximized)
    const tick=setInterval(()=>setToday(day()),20000)
    return ()=>{window.removeEventListener('beforeunload',end);window.removeEventListener('blur',blur);window.removeEventListener('keydown',key,true);unsub();clearInterval(tick);clearTimeout(auto.current)}
  },[])
  const edit=useCallback((fn,touch=true)=>setState(s=>produce(s,d=>{
    const b=active(d)
    fn(b,current(b),d)
    if(touch)b.updated=Date.now()
  })),[])
  const setting=patch=>edit((b,c,d)=>{d.prefs={...defaults,...d.prefs,...patch}},false)
  const navigate=v=>{setFocus(false);setView(v);modal(null)}
  const go=(cid,from,to)=>{
    navigate('write')
    if(from!==undefined)pendingJump.current={cid,from,to:to??from}
    if(ch.id!==cid)edit(b=>{b.active=cid},false)
    else requestAnimationFrame(()=>{if(editor.current&&pendingJump.current){editor.current.select(from,to??from);pendingJump.current=null}})
  }
  const reader=useReader(ch,prefs,selection,toast)
  const openExchange=()=>modal(<Exchange/>)
  const showSide=tab=>{setRight(true);setFocus(false);setView('write');window.dispatchEvent(new CustomEvent('show-side',{detail:tab}))}
  const runAI=action=>{setRight(true);setFocus(false);window.dispatchEvent(new CustomEvent('ai-action',{detail:action}))}
  async function lockReading(){
    const start=editor.current
    if(locked||popup||!start||entering.current)return
    if(start.view.composing){toast('请先完成输入法选字，再锁定阅读');return}
    entering.current=true
    try{
      if(!await flushLocal()){toast('请先保存当前稿件，再进入锁定阅读。');return}
      if(start!==editor.current||document.querySelector('dialog[open]'))return
      reader.stop()
      setting({lockedReading:true})
    }finally{entering.current=false}
  }
  const askUnlock=()=>modal(<UnlockReading unlock={()=>{reader.stop();setting({lockedReading:false})}}/>)
  command.current=e=>{
    const key=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey
    if(ctrl&&key==='s'){e.preventDefault();save(true);return}
    if(popup)return
    if(ctrl&&key==='q'&&!e.altKey&&!e.shiftKey&&!e.isComposing){
      e.preventDefault()
      if(!e.repeat)api.windowOp('close')
      return
    }
    if(locked){
      if(key==='escape'||key==='f10'){
        e.preventDefault();if(!e.repeat)askUnlock()
      }else if(key==='f9'){
        e.preventDefault();if(!e.repeat){if(reader.status)reader.stop();else reader.start('chapter')}
      }else if((ctrl&&!['c','a'].includes(key))||['f8','f11','backspace','delete'].includes(key)){
        e.preventDefault();e.stopPropagation()
      }
      return
    }
    if(key==='f10'&&view==='write'){e.preventDefault();if(!e.repeat)lockReading();return}
    if(key==='escape'&&isFocus){setFocus(false);return}
    if(key==='d'&&ctrl&&view==='write'){e.preventDefault();modal(<Variants/>);return}
    if(key==='f9'){e.preventDefault();reader.status?reader.stop():reader.start(view==='write'&&selection.text?'selection':'chapter');return}
    if(key==='k'&&ctrl){e.preventDefault();modal(<ToolsDialog/>);return}
    if(key==='f8'){e.preventDefault();showSide('ref');return}
    if(key==='m'&&ctrl&&view==='write'){e.preventDefault();modal(<MarkDialog/>);return}
    if(key==='f11'){e.preventDefault();setView('write');setFocus(v=>!v);return}
    if(!ctrl)return
    if((key==='z'||key==='y')&&view==='write'&&!e.target.closest('input,textarea,select,[contenteditable]')&&editor.current){
      e.preventDefault()
      editor.current.back(key==='y'||e.shiftKey?1:-1)
      return
    }
    if(key==='h'&&e.shiftKey){e.preventDefault();modal(<Versions outline={view==='outline'}/>);return}
    if(key==='f'||key==='h'){e.preventDefault();modal(<SearchDialog replacing={key==='h'}/>)}
    if(key==='n'){e.preventDefault();modal(<NewChapter/>)}
    if(key==='b'){e.preventDefault();setLeft(v=>!v)}
    if(key==='j'){e.preventDefault();setRight(v=>!v)}
    if(key==='e'){e.preventDefault();modal(<ExportDialog/>)}
    if(key==='o'){e.preventDefault();modal(<Shelf/>)}
  }
  const flushLocal=async()=>{
    while(writingFile.current)await new Promise(resolve=>setTimeout(resolve,20))
    await save(false)
    return last.current===stateRef.current
  }
  const commitLibrary=async fn=>{
    if(!await flushLocal())throw Error('未能保存当前书架，取消合并。')
    const value=produce(stateRef.current,fn)
    if(!api.flush(value))throw Error('书架写入失败，没有采用云端版本。')
    last.current=stateRef.current=value
    setState(value);setSaved('saved')
  }
  const value={locked,lockReading,askUnlock,reader,refreshAI,refreshLocations,flushLocal,commitLibrary,cloud,manuscript,connections:boot.connections,activeConnection:boot.activeConnection,models:boot.models,openExchange,showSide,state,book,ch,prefs,edit,setting,modal,toast,confirm,view,navigate,isFocus,setFocus,left,setLeft,right,setRight,
    editor,selection,setSelection,pendingJump,go,hasKey,setKey,boot,today,runAI}
  const writing=view==='write'&&!locked,font=fontOptions.find(f=>f[0]===prefs.font)||fontOptions[0]
  return <ctx.Provider value={value}><div className={'app '+(prefs.dark?'dark ':prefs.paper==='cream'?'cream ':prefs.paper==='green'?'green ':'')+(isFocus?'focused':'')} style={{'--font':font[2],'--size':prefs.size+'px','--leading':prefs.leading}}>
    {!locked&&!isFocus&&<Nav/>}
    <div className="desk">
      <Bar saved={saved} save={()=>save(true)} maximized={maximized}/>
      <div className="body">
        {locked&&<LockedReader/>}
        {writing&&left&&!isFocus&&<Catalog/>}
        {writing&&<Editor key={ch.id}/>}
        {view==='outline'&&<Outline/>}
        {view==='notes'&&<Notes/>}
        {view==='timeline'&&<Timeline/>}
        {view==='proof'&&<Proof/>}
        {view==='stats'&&<Stats/>}
        <div className="aux" hidden={!writing||!right||isFocus}><Assistant key={book.id}/></div>
      </div>
    </div>
    {popup}
    {notice&&<div popover="manual" className="notice" ref={e=>{if(e&&!e.matches(':popover-open'))e.showPopover()}}>{notice}</div>}
  </div></ctx.Provider>
}
const root=createRoot(document.querySelector('#root'))
api.boot().then(boot=>root.render(<App boot={boot}/>)).catch(e=>root.render(<div className="fatal"><h2>未能打开本地书架</h2><p>{e.message}</p><button onClick={async()=>{try{if(await api.locationRecover())location.reload()}catch(err){document.querySelector('.fatal p').textContent=err.message}}}>重新连接书架</button><button onClick={()=>api.openData()}>查看数据目录</button><button onClick={()=>api.windowOp('close')}>关闭</button></div>))
