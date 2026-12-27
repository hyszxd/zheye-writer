import React,{useMemo,useState,useRef,useEffect} from 'react'
import {ArrowRight,Undo2,Redo2,Camera,Bookmark,FilePenLine} from 'lucide-react'
import {Dialog,Select,useApp,all,datestr,travel,putChange,count,num} from './shared'
import {capture,checkpoint,fields,getTrack,stateAt,moveTo,outlineDoc,withOutline,record} from './timeline.mjs'
import {Diff} from './Diff'
import './versions.css'
const titleMap={title:'章名',text:'正文',summary:'章纲'}
const describe=(i,steps)=>i?'#'+i+' '+steps[i-1].name:'起始版本'
function CompareDraft({outline}){
  const {book,ch,modal,toast}=useApp()
  const doc=outline?outlineDoc(book):ch
  const [drafts,set]=useState([]),[selected,choose]=useState(0)
  const [pending,busy]=useState(false)
  const back=()=>modal(<Versions outline={outline}/>)
  async function load(){
    busy(true)
    try{
      const files=await window.zheye.importText()
      if(!files?.length)return
      const rows=files.flatMap(f=>outline?[{title:f.name,text:f.raw.replace(/\r\n?/g,'\n')}]:
        all(f.book).map(c=>({...c,label:f.name+'  /  '+c.title})))
      if(!rows.length){toast('没有识别到正文');return}
      const match=rows.findIndex(c=>c.title===doc.title)
      choose(Math.max(0,match));set(rows)
    }catch(e){toast(e.message)}
    finally{busy(false)}
  }
  return <Dialog title="对比旧稿" width={970} close={back} footer={<>
    <button className="btn" onClick={back}>返回历史</button><div className="spacer"/>
    <button className="btn primary" onClick={()=>modal(null)}>完成</button>
  </>}>
    <div className="vh-h">
      <button className="btn" disabled={pending} onClick={load}>选择旧稿文件</button>
      {drafts.length>0&&<Select options={drafts.map((d,i)=>[String(i),d.label||d.title])} value={String(selected)} onChange={v=>choose(+v)}/>}
      <ArrowRight size={16}/><strong>当前稿 · {doc.title}</strong>
    </div>
    {drafts.length?<div style={{height:'min(52vh, 520px)',marginTop:16}}><Diff before={drafts[selected].text} after={doc.text}/></div>:
      <div className="empty"><FilePenLine size={28}/>选择 TXT 或 Markdown 旧稿，可从合订本中选章比对。<small>仅在本机读取，两个版本都保留原样。</small></div>}
  </Dialog>
}
export function Versions({outline=false}){
  const {book,ch,edit,toast,modal,confirm}=useApp()
  const doc=outline?outlineDoc(book):ch
  const {steps,index}=getTrack(doc),history=doc.history||[]
  const [snap,tab]=useState(false)
  const [selected,pick]=useState(index),[version,setVersion]=useState(0)
  const [against,compare]=useState('auto'),[focus,choose]=useState('')
  const [naming,name]=useState(false),[label,type]=useState('')
  const selectedRef=useRef()
  const s=snap?history[version]:steps[selected-1]
  const compareIndex=against==='auto'?(snap||!selected?index:selected-1):against==='now'?index:+against
  const comparison=useMemo(()=>{
    const left=stateAt(doc,compareIndex)
    const right=snap?capture(history[version]||doc):stateAt(doc,selected)
    const changed=fields.filter(k=>left[k]!==right[k])
    return {left,right,changed}
  },[doc,selected,snap,version,compareIndex])
  const {left,right,changed}=comparison
  const field=changed.includes(focus)?focus:changed[0]||'text'
  const labelFor=i=>describe(i,steps)+(i===index?'（当前）':'')
  const opts=[['auto',snap||!selected?'当前稿':'上一步'],['now','当前稿'],...Array.from({length:steps.length+1},(_,i)=>[String(i),labelFor(i)]).reverse()]
  const batchChapters=!outline&&!snap&&s?.batch?all(book).filter(c=>getTrack(c).steps.some(t=>t.batch===s.batch)):[]
  const batchUndo=batchChapters.length>1&&batchChapters.every(c=>{
    const t=getTrack(c);return t.steps[t.index-1]?.batch===s.batch
  })
  const reset=()=>{compare('auto');choose('');name(false)}
  function select(i){
    if(snap)setVersion(i)
    else pick(i)
    reset()
  }
  function jump(i){
    if(outline)edit(b=>withOutline(b,o=>moveTo(o,i)))
    else edit((b,c)=>travel(b,c,i))
    tab(false);pick(i);reset()
  }
  function save(){
    const tag=label.trim()||'手动快照'
    if(outline)edit(b=>withOutline(b,o=>checkpoint(o,tag,true)))
    else edit((b,c)=>checkpoint(c,tag,true))
    tab(true);setVersion(0);type('');reset()
    toast('已保存当前稿快照')
  }
  function undoBatch(){
    confirm('撤销本次全书替换？','将 '+batchChapters.length+' 个章节一起退回替换之前。之后仍可在每章历史中重做。',()=>{
      edit(b=>{for(const c of all(b)){
        const t=getTrack(c)
        if(t.steps[t.index-1]?.batch===s.batch)travel(b,c,t.index-1)
      }})
      toast('已撤销 '+batchChapters.length+' 章的替换')
    })
  }
  function recover(){
    if(snap){
      confirm('恢复快照「'+s.label+'」？','恢复前自动保存当前稿，历史中也可以撤销这次恢复。',()=>{
        if(outline)edit(b=>withOutline(b,o=>{checkpoint(o,'恢复前',true);record(o,capture(s),{name:'恢复快照'})}))
        else edit((b,c)=>putChange(b,c,capture(s),{name:'恢复快照',snapshot:'恢复前'}))
        toast('已恢复快照')
      })
    }else{
      jump(selected);modal(null);toast('已回到'+describe(selected,steps)+'，可从历史中重做')
    }
  }
  useEffect(()=>{selectedRef.current?.scrollIntoView({block:'nearest'})},[snap,selected,version])
  const empty=snap&&!history.length
  const rows=snap?history.map((v,i)=>({i,name:v.label,time:v.time,desc:num(count(v.text))+' 字 · '+v.title})):
    [{i:0,name:'起始版本',desc:steps.length?'可回到的最早状态':'开始写作后会自动记录改动'}].concat(steps.map((v,i)=>({i:i+1,name:v.name,desc:v.detail,time:v.time}))).reverse()
  return <Dialog title={<span className="vh-title">改动历史<small>{doc.title}</small></span>} width={1090}
    footer={<>
      <button className="btn" disabled={index===0} onClick={()=>jump(index-1)}><Undo2 size={15}/>撤销一步</button>
      <button className="btn" disabled={index>=steps.length} onClick={()=>jump(index+1)}><Redo2 size={15}/>重做一步</button>
      <button className="btn" onClick={()=>modal(<CompareDraft outline={outline}/>)}>对比旧稿</button>
      <div className="spacer"/>
      {batchUndo&&<button className="btn" onClick={undoBatch}>撤销全部 {batchChapters.length} 章替换</button>}
      <button className="btn" onClick={()=>modal(null)}>关闭</button>
      <button className="btn primary" onClick={recover} disabled={snap?empty||!changed.length:index===selected}>{snap?'恢复此快照':index===selected?'当前版本':'回到这一步'}</button>
    </>}>
    <div className="vh-root">
      <aside>
        <div className="vh-tabs">{['历史步骤','快照'].map((t,i)=><button key={t} className={!!i===snap?'selected':''} onClick={()=>{tab(!!i);reset();pick(index);setVersion(0)}}>{t} <small>{i?history.length:steps.length}</small></button>)}</div>
        <div className="vh-list">
          {rows.map(v=>{
            const active=(snap?version:selected)===v.i
            return <button key={v.i} ref={active?selectedRef:null} className={(active?'selected ':'')+(!snap&&v.i>index?'future':'')} onClick={()=>select(v.i)} title={v.desc}>
              <div><b>{v.name}</b>{!snap&&index===v.i&&<em>当前</em>}<small>{v.time?datestr(v.time):''}</small></div>
              <span>{v.desc}</span>
            </button>
          })}
          {empty&&<p className="explain">保存当前稿快照，给一个写作阶段起个名字。</p>}
        </div>
        {naming?<form className="vh-name" onSubmit={e=>{e.preventDefault();save()}}>
          <input className="field" autoFocus value={label} placeholder="快照名称（可选）" onChange={e=>type(e.target.value)} maxLength={36}/>
          <button className="btn primary">保存</button>
        </form>:<button className="btn vh-save" onClick={()=>name(true)}><Camera size={16}/>保存当前稿快照</button>}
      </aside>
      <main>
        {empty?<div className="empty"><Bookmark size={28}/>还没有快照</div>:<>
          <div className="vh-h"><Select value={against} onChange={compare} options={opts.filter(([k])=>!(k==='now'&&(snap||!selected)))}/><ArrowRight size={16}/><strong>{snap?s?.label:labelFor(selected)}</strong>
            <div className="spacer"/>
            {changed.map(k=><button className={'vh-field '+(field===k?'selected':'')} key={k} onClick={()=>choose(k)}>{outline?'大纲':titleMap[k]}</button>)}
          </div>
          {s?.detail&&against==='auto'&&<div className="vh-detail" title={s.detail}>{s.detail}</div>}
          <div className="vh-compare"><Diff key={field} before={left[field]} after={right[field]}/></div>
        </>}
      </main>
    </div>
    <div className="vh-foot">点击步骤预览，选择左上方的对比版本查看差异。{outline?'大纲':'每章'}最多保留 120 步、25 份快照。回退后继续写，会自动保存原先的最新稿。</div>
  </Dialog>
}
