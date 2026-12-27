import React,{useState,useEffect} from 'react'
import {ArrowLeft,CloudDownload,ShieldCheck,ArrowRight,CloudUpload,LoaderCircle,FilePlus2,GitMerge} from 'lucide-react'
import {Dialog,Select,useApp,bookCount,num,all} from './shared'
import {recoveryCopy} from './Settings'
import {Diff} from './Diff'
const api=window.zheye
const stamp=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
function dataLines(b){
  if(!b)return ''
  const titles=new Map(all(b).map(c=>[c.id,c.title]))
  const title=cid=>titles.get(cid)||''
  return [b.title,b.author,...b.volumes.map(v=>v.title+' · '+v.chapters.map(c=>c.title).join(' / ')),b.styleGuide||'',
    ...b.notes.map(n=>[n.kind,n.title,n.aliases?.join('、'),n.text,title(n.plantId),title(n.dueId),title(n.payoffId)].filter(Boolean).join(' · ')),
    ...(b.events||[]).map(e=>[e.title,e.time,e.place,e.people.join('、'),e.text,e.thread,title(e.chapterId)].filter(Boolean).join(' · ')),
    ...(b.marks||[]).map(x=>[x.kind,x.text,x.quote,x.done?'完成':'待办'].join(' · ')),
    ...(b.relations||[]).map(x=>[x.from,x.to,x.text].join(' · '))].filter(Boolean).join('\n')
}
function differences(local,remote){
  const rows=[]
  const before=new Map(local?all(local).map(c=>[c.id,c]):[])
  const after=new Map(remote?all(remote).map(c=>[c.id,c]):[])
  for(const key of new Set([...before.keys(),...after.keys()])){
    const l=before.get(key),r=after.get(key)
    if(l&&r&&l.title===r.title&&l.text===r.text&&l.summary===r.summary&&l.stage===r.stage&&JSON.stringify(l.variants)===JSON.stringify(r.variants))continue
    const text=c=>c?[c.title,c.stage||'',c.summary?'章纲 · '+c.summary:'',c.text,...(c.variants||[]).map(v=>'试写 · '+v.title+'\n'+v.text)].filter(Boolean).join('\n'):''
    rows.push({key,title:(r||l).title,left:text(l),right:text(r),label:!r?'仅本机':!l?'仅云端':'有改动',chapter:true,remote:r})
  }
  if((local?.outline||'')!==(remote?.outline||''))rows.push({key:'outline',title:'全书大纲',left:local?.outline||'',right:remote?.outline||'',label:'大纲'})
  const left=dataLines(local),right=dataLines(remote)
  if(left!==right)rows.push({key:'notes',title:'书名、目录与资料',left,right,label:'资料'})
  return rows
}
function mergedBook(local,remote,chosen){
  const out=structuredClone(local)
  const chapters=new Map(all(out).map(c=>[c.id,c]))
  for(const v of remote.volumes){
    for(const c of v.chapters){
      if(!chosen.has(c.id))continue
      if(chapters.has(c.id)){
        const x=chapters.get(c.id)
        for(const k of Object.keys(x))delete x[k]
        Object.assign(x,structuredClone(c))
      }else{
        let dest=out.volumes.find(x=>x.id===v.id)
        if(!dest){dest={id:v.id,title:v.title,chapters:[]};out.volumes.push(dest)}
        dest.chapters.push(structuredClone(c))
      }
    }
  }
  if(chosen.has('outline')){
    out.outline=remote.outline
    out.outlineHistory=remote.outlineHistory||[]
    if(remote.outlineTrack)out.outlineTrack=remote.outlineTrack
    else delete out.outlineTrack
  }
  out.updated=Date.now()
  return out
}
export function Review({row,back}){
  const {state,modal,toast,commitLibrary,flushLocal,navigate,cloud}=useApp()
  const [name,choose]=useState(row.heads[0]||row.versions[0]?.name||'')
  const [remote,receive]=useState(null),[error,report]=useState(''),[busy,wait]=useState(false),[working,setWorking]=useState(false)
  const [pick,focus]=useState(0),[chosen,change]=useState(new Set()),[confirm,ask]=useState('')
  const local=state.books.find(b=>b.id===row.localId)
  const groups=React.useMemo(()=>differences(local,remote),[local,remote])
  const item=groups[pick]||groups[0]
  const older=!!name&&!row.heads.includes(name)
  useEffect(()=>{
    if(!name)return
    let live=true
    wait(true);receive(null);focus(0);report('');change(new Set());ask('')
    api.cloudPreview(name).then(b=>{if(live)receive(b)}).catch(e=>{if(live)report(e.message)}).finally(()=>{if(live)wait(false)})
    return ()=>{live=false}
  },[name])
  async function apply(action){
    setWorking(true);report('')
    let committed=false
    try{
      if(action==='copy'){
        const copy=recoveryCopy(remote,state.books)
        await commitLibrary(d=>{d.books.unshift(copy);d.active=copy.id})
        navigate('write');toast('已另存本机副本，不会自动上传')
        return
      }
      if(action==='keep'){
        if(!await flushLocal())throw Error('本地书稿尚未保存。')
      }else{
        const book=action==='merge'?mergedBook(local,remote,chosen):structuredClone(remote)
        const archived=local&&recoveryCopy(local,state.books)
        if(local?.sprint)book.sprint=local.sprint
        await commitLibrary(d=>{
          const i=d.books.findIndex(b=>b.id===book.id)
          if(i>=0){
            if(!archived)throw Error('同编号作品已存在，请刷新。')
            d.books[i]=book
            d.books.push(archived)
          }else d.books.unshift(book)
          d.active=book.id
        })
        committed=true
      }
      await api.cloudSync({key:row.key,heads:row.heads})
      navigate('write')
      toast(action==='keep'?'已将本机稿作为当前版本':local?'同步完成，替换前的本机稿已另存副本。':'已接入本机书架')
    }catch(e){
      if(committed){back();toast('已保存本机版本，云端需再次检查。'+e.message)}
      else report(e.message)
    }finally{setWorking(false);ask('')}
  }
  const titles={copy:'另存副本',keep:'使用本机稿',take:local?'使用云端稿':'接入本机并同步',merge:'按章合并'}
  const explanation={
    copy:'会把选中版本加入书架，不关联云端，不覆盖现有书稿。',
    keep:'勾选这部作品并上传本机整书，云端原版本保留在历史中。',
    take:local?'将勾选同步并采用所选云端整书和历史，当前本机稿会在书架另存一份。':'下载这部作品并勾选同步，之后本机的修改也会写入云端。',
    merge:'采用已勾选的云端章节和大纲，保留本机其他正文、资料和目录，新增章放在相应卷末。会另存本机整书副本并同步合并稿。'
  }
  const blocked=busy||working||cloud.busy
  const footer=confirm?<><p className="cs-question">{explanation[confirm]}</p><div className="spacer"/><button disabled={working} className="btn" onClick={()=>ask('')}>取消</button><button className="btn primary" disabled={blocked} onClick={()=>apply(confirm)}>{working?'正在处理…':'确认'+titles[confirm]}</button></>:
    <><button className="btn" onClick={back}><ArrowLeft size={14}/>返回</button><div className="spacer"/>
      {remote&&<button className="btn" disabled={blocked} onClick={()=>ask('copy')}><FilePlus2 size={15}/>另存副本</button>}
      {local&&!older&&<button className="btn" disabled={blocked} onClick={()=>ask('keep')}><CloudUpload size={15}/>使用本机稿</button>}
      {remote&&local&&chosen.size>0&&!older&&<button className="btn primary" disabled={blocked} onClick={()=>ask('merge')}><GitMerge size={15}/>合并 {chosen.size} 项</button>}
      {remote&&!older&&<button className={'btn '+(chosen.size?'':'primary')} onClick={()=>ask('take')} disabled={blocked}><CloudDownload size={15}/>{titles.take}</button>}</>
  const versions=row.versions.map(v=>[v.name,(row.heads.includes(v.name)?'当前':'历史')+' · '+stamp(v.time)+' · '+v.name.split('-')[3].slice(0,6)])
  return <Dialog title="云存档 · 版本比对" width={1060} close={()=>{if(!working)back()}} footer={footer}>
    <div className="cs-row cs-picker"><b>{row.title}</b><div className="spacer"/>{versions.length>0&&<Select aria-label="云端版本" disabled={blocked||!!confirm} value={name} options={versions} onChange={choose}/>}</div>
    {error&&<p className="cs-feedback danger" role="alert">{error}</p>}
    {busy?<div className="empty"><LoaderCircle className="spin"/>读取云端版本…</div>:!remote?<div className="empty">无法读取所选版本，书稿仍保留在本机。</div>:<>
      <div className="cs-row cs-count"><span>本机 · {local?num(bookCount(local))+' 字':'没有这部作品'}</span><ArrowRight size={15}/><span>云端 · {num(bookCount(remote))} 字</span>
      <div className="spacer"/>{older?'历史版本可另存为副本':row.heads.length>1?'存在多个并行版本，可在上方逐个查看':'未自动改动本机稿'}</div>
      {groups.length?<div className="cs-review">
        <aside>{groups.map((r,i)=><div className={'cs-diff-item '+(i===pick?'sel':'')} key={r.key}>
          {local&&!older&&(r.remote||r.key==='outline')&&<input type="checkbox" title="合并时采用此云端项" aria-label={'采用云端 · '+r.title} disabled={!!confirm} checked={chosen.has(r.key)} onChange={e=>{const x=new Set(chosen);if(e.target.checked)x.add(r.key);else x.delete(r.key);change(x);focus(i)}}/>}
          <button onClick={()=>focus(i)}><b>{r.title}</b><small>{r.label}</small></button></div>)}</aside>
        <div className="cs-diff"><Diff key={item.key} before={item.left} after={item.right}/></div>
      </div>:<div className="empty"><ShieldCheck size={26}/>两版可见书稿一致。历史快照和统计可能不同。</div>}
      <p className="cs-hint">左侧原文为本机稿，右侧为所选云端稿。{local&&!older?'勾选要从云端采用的章节或大纲，再点击合并。':'查看后可另存副本。'}</p>
    </>}
  </Dialog>
}
