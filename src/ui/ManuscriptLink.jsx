import React,{useEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {FolderSync,Pause,RefreshCw,Play} from 'lucide-react'
import {Dialog,useApp} from './shared'
import {Diff} from './Diff'
import {planLink} from './manuscriptLink.mjs'

export function useManuscriptLink({stateRef,last,setState,writingFile,toast,popup,editor,enabled}){
  const [info,setInfo]=useState(null)
  const showing=useRef(false),rev=useRef(''),running=useRef(false)
  showing.current=!!popup
  async function poll(force=false,decision=null){
    const state=stateRef.current
    const safe=()=>state===stateRef.current&&last.current===state&&!writingFile.current&&
      !editor.current?.view?.composing&&(!showing.current||force)
    if(!enabled||running.current||state.manuscriptPaused||!safe())return
    running.current=true
    try{
      const source=await window.zheye.manuscriptCheck(force?'':rev.current)
      if(!safe())return
      if(!source){if(force)toast('文件刚保存，稍后会再检查。');return}
      if(source.disabled){setInfo(null);return}
      const plan=await planLink(state,source,decision)
      if(!safe())return
      const {next,changed,warnings,conflicts,resolved}=plan
      if(next){
        // Apply to the exact clean state used for the comparison. Normal save, backup and
        // beforeunload still run. A user keystroke takes priority over a scan.
        flushSync(()=>setState(s=>s===state?next:s))
        if(stateRef.current!==next)return
      }
      rev.current=source.rev
      setInfo({source,warnings,conflicts})
      if(decision&&!resolved)toast('内容已有变化，请重新核对。')
      else if(conflicts.length)toast('联动发现 '+conflicts.length+' 处差异，已保留折页行舟稿。')
      else if(changed)toast('本地联动已更新 '+changed+' 项')
      else if(force)toast(decision?'已保留折页行舟稿':'已检查本地稿件')
    }catch(e){
      rev.current=''
      setInfo({error:e.message})
    }finally{running.current=false}
  }
  const check=useRef()
  check.current=poll
  useEffect(()=>{
    if(!enabled)return
    const run=()=>check.current()
    run()
    const interval=setInterval(run,2900)
    window.addEventListener('focus',run)
    return ()=>{clearInterval(interval);window.removeEventListener('focus',run)}
  },[enabled])
  const pause=()=>{
    rev.current=''
    setState(s=>({...s,manuscriptPaused:!s.manuscriptPaused}))
  }
  return {info,pause,refresh:d=>poll(true,d)}
}

export function ManuscriptBadge(){
  const {manuscript:{info},state,book,modal}=useApp()
  if(!info&&!state.manuscriptPaused)return null
  if(info?.source&&info.source.bookId!==book.id)return null
  const count=info?.conflicts?.length||0
  const issue=info?.error||info?.warnings?.length
  const label=state.manuscriptPaused?'联动暂停':count?count+' 项待核对':issue?'检查联动':'本地联动'
  return <button className="txt" style={{fontSize:12,color:count||issue?'var(--danger)':'var(--accent)'}}
    title="本地联动 · 查看本地稿件与同步状态" onClick={()=>modal(<ManuscriptDialog/>)}>
    <FolderSync size={16}/>{label}
  </button>
}

function ManuscriptDialog(){
  const {state,manuscript:{info,pause,refresh},modal}=useApp()
  const {source,conflicts=[],warnings=[],error}=info||{}
  const [key,choose]=useState(''),[world,show]=useState(false)
  const conflict=conflicts.find(c=>c.key===key)||conflicts[0]
  const paused=state.manuscriptPaused
  return <Dialog title="本地联动" width={840} footer={<>
    <button className="btn" onClick={()=>{pause();modal(null)}}>{paused?<Play size={15}/>:<Pause size={15}/>}{paused?'恢复联动':'暂停联动'}</button>
    <span style={{flex:1}}/>
    {source?.world&&<button className="btn" onClick={()=>show(!world)}>{world?'返回联动详情':'查看世界书'}</button>}
    <button disabled={paused} className="btn primary" onClick={()=>refresh()}><RefreshCw size={15}/>立即检查</button>
  </>}>
    {world&&source?.world?<pre style={{font:'inherit',whiteSpace:'pre-wrap',userSelect:'text',lineHeight:1.9}}>{source.world}</pre>:<>
      <p style={{userSelect:'text',overflowWrap:'anywhere'}}>{source?.root}</p>
      <p className="explain">从本机文件夹读取章稿、大纲与设定卡。折页行舟里的编辑不会写回文件。两边都改动时，先保留折页行舟稿。删除源文件不会删除书稿。</p>
      {source&&<p>{source.chapters.length} 个章稿文件　{source.notes.length} 张设定卡　{source.outline!==null?'已连接大纲':''}</p>}
      {error&&<p className="danger">{error}</p>}
      {warnings.map((w,i)=><p className="danger" key={i}>{w}</p>)}
      {!!conflict&&<>
        <select aria-label="核对稿件" className="field" value={conflict.key} onChange={e=>choose(e.target.value)}>
          {conflicts.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <p>原文为折页行舟稿，修改后为文件稿。采用文件稿会更新当前条目，原文件保持不变。</p>
        <div style={{height:'min(36vh,340px)'}}><Diff key={conflict.key} before={conflict.before} after={conflict.after}/></div>
        <div style={{display:'flex',justifyContent:'flex-end',gap:12,marginTop:12}}>
          <button className="btn" disabled={paused} onClick={()=>refresh({...conflict,keep:true})}>本次保留折页行舟稿</button>
          <button className="btn" disabled={paused} onClick={()=>refresh({...conflict,keep:false})}>采用文件稿</button>
        </div>
      </>}
    </>}
  </Dialog>
}
