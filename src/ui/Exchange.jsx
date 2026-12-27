import React,{useState,useMemo} from 'react'
import {Dialog,Select,useApp,id,all} from './shared'
import {Download,Upload,Search,ArrowRight,Copy,FileText,FileSpreadsheet,Check} from 'lucide-react'
function exportable(b){
  const chapters=new Map(all(b).map(c=>[c.id,c.title]))
  return b.notes.map(n=>({...n,plant:chapters.get(n.plantId),due:chapters.get(n.dueId),payoff:chapters.get(n.payoffId)}))
}
export function Exchange(){
  const {state,book,modal,edit,toast,go}=useApp()
  const [query,search]=useState(''),[filter,setFilter]=useState('*'),[imported,setImport]=useState(null),[marked,mark]=useState([])
  const [view,setView]=useState('notes'),[busy,wait]=useState(false)
  const result=useMemo(()=>{
    if(imported)return imported
    const key=query.trim().toLowerCase(),items=[]
    for(const b of state.books){
      if(filter!=='*'&&filter!==b.id)continue
      if(view==='notes'){
        for(const note of exportable(b)){
          if([note.title,note.kind,note.text,...(note.aliases||[])].some(t=>t.toLowerCase().includes(key)))items.push({...note,origin:b.title,bid:b.id})
        }
      }else if(key){
        for(const c of all(b)){
          const i=c.text.toLowerCase().indexOf(key)
          if(i>=0||c.title.toLowerCase().includes(key))items.push({id:c.id,bid:b.id,origin:b.title,title:c.title,kind:'正文',text:c.text.slice(Math.max(i-48,0),Math.max(i,0)+64+key.length),i})
        }
      }
    }
    return items
  },[view,query,filter,imported,state.books])
  const selected=result.filter(n=>marked.includes(n.id))
  const available=result.filter(n=>!n.bid||n.bid!==book.id)
  const reset=()=>{mark([]);setImport(null);search('');setFilter('*')}
  function copy(){
    const map=new Map(all(book).map(c=>[c.title,c.id]))
    const notes=selected.map(n=>({id:id(),kind:n.kind,title:n.title,text:n.text,aliases:n.aliases||[],
      plantId:map.get(n.plant)||'',dueId:map.get(n.due)||'',payoffId:map.get(n.payoff)||''}))
    edit(b=>{b.notes.unshift(...notes)})
    modal(null);toast('已复制 '+notes.length+' 张设定卡，原有内容保留')
  }
  async function transfer(format){
    wait(true)
    try{
      if(format==='import'){
        const notes=await window.zheye.importNotes()
        if(!notes)return
        if(!notes.length){toast('没有识别到设定卡');return}
        const list=notes.map(n=>({...n,id:id()}))
        setImport(list);mark(list.map(n=>n.id));setView('notes')
      }else{
        const data=exportable(book)
        if(!data.length){toast('本书还没有设定');return}
        if(await window.zheye.exportNotes(data,format))toast('已导出本书 '+data.length+' 张设定卡')
      }
    }catch(e){toast(e.message)}
    finally{wait(false)}
  }
  function open(n){
    if(n.bid!==book.id)edit((b,c,d)=>{d.active=n.bid},false)
    go(n.id,Math.max(n.i,0),n.i<0?0:n.i+query.trim().length)
  }
  return <Dialog width={810} title={imported?'导入设定 · 确认内容':'跨书检索与设定复用'} footer={<>
    {imported?<button className="btn" onClick={reset}>返回</button>:<>
      <button className="btn" disabled={busy} onClick={()=>transfer('import')}><Upload size={15}/>导入设定</button>
      <button className="btn" disabled={busy} onClick={()=>transfer('md')}><FileText size={15}/>导出 MD</button>
      <button className="btn" disabled={busy} onClick={()=>transfer('csv')}><FileSpreadsheet size={15}/>导出 CSV</button>
    </>}
    <div className="spacer"/>
    {view==='notes'&&<button disabled={!selected.length} className="btn primary" onClick={copy}>复制 {selected.length} 项到本书</button>}
  </>}>
    {!imported&&<div className="searchLine">
      <Select value={view} options={[['notes','设定卡'],['text','章节正文']]} onChange={v=>{reset();setView(v)}}/>
      <input className="field" data-start value={query} onChange={e=>search(e.target.value)} placeholder={view==='notes'?'搜索名称、别名、分类或内容':'输入关键词，按章节查看匹配'}/>
      <Select value={filter} options={[['*','全部作品'],...state.books.map(b=>[b.id,b.title])]} onChange={setFilter}/>
    </div>}
    <div className="ex-tip"><span>共 {result.length} 项</span>
      {view==='notes'&&<>
        <button onClick={()=>mark(available.map(n=>n.id))}>全选可复制项</button><button onClick={()=>mark([])}>全不选</button>
        <span className="right">复制到《{book.title}》</span></>}
    </div>
    <div className="ex-rows">
      {result.map(n=><div className="ex-card" key={n.id}>
        {view==='notes'&&<input type="checkbox" aria-label={n.title} checked={marked.includes(n.id)} disabled={n.bid===book.id} onChange={e=>mark(e.target.checked?[...marked,n.id]:marked.filter(k=>k!==n.id))}/>}
        <details><summary><span>{n.kind}</span><strong>{n.title}</strong><small>{n.origin}{n.bid===book.id?' · 本书':''}</small></summary>
          <article>{n.aliases?.join('、')}{n.aliases?.length?'\n':''}{n.text}</article></details>
        {view==='text'&&<button className="btn" onClick={()=>open(n)}>定位<ArrowRight size={14}/></button>}
      </div>)}
      {!result.length&&<div className="empty"><Search size={24}/>{view==='text'&&!query?'输入正文关键词':'暂无匹配内容'}</div>}
    </div>
    {view==='notes'&&<p className="ex-tip">{imported?'点开标题核对内容。同名卡会另存，伏笔按章名匹配。':'导出范围为当前作品的全部设定。CSV 表头可用「分类、名称、别名、内容」，MD 用二级标题分卡。'}</p>}
  </Dialog>
}
