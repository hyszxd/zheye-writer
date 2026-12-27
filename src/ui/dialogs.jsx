import React,{useState,useMemo} from 'react'
import {Trash2} from 'lucide-react'
import {useApp,Dialog,InputBox,Select,chapter,id,all,chinese,putChange,write,discard} from './shared'
export {Shelf,ExportDialog} from './Library'
export {SettingsDialog} from './Settings'
export function NewChapter({volume}){
  const {book,ch,edit,go}=useApp()
  const n=all(book).length+1
  const [v,set]=useState(volume||book.volumes.find(v=>v.chapters.some(c=>c.id===ch.id))?.id)
  return <InputBox title="新建章节" button="开始写作" initial={'第'+chinese(n)+'章 '} placeholder="章节标题" extra={<div className="lineChoice">所属分卷<Select value={v} options={book.volumes.map(v=>[v.id,v.title])} onChange={set}/></div>} onSubmit={title=>{
    const c=chapter(title)
    edit(b=>{b.volumes.find(a=>a.id===v).chapters.push(c)})
    go(c.id,0)
  }}/>
}
export function NewVolume(){
  const {book,edit}=useApp()
  return <InputBox title="新建分卷" button="新建" initial={'第'+chinese(book.volumes.length+1)+'卷 '} onSubmit={title=>edit(b=>{b.volumes.push({id:id(),title,chapters:[]})})}/>
}
export function Manage({target}){
  const {book,edit,modal,confirm,toast}=useApp()
  const isVol=book.volumes.some(v=>v.id===target)
  const volume=book.volumes.find(v=>v.id===target||v.chapters.some(c=>c.id===target))
  const item=isVol?volume:volume.chapters.find(c=>c.id===target)
  const group=isVol?book.volumes:volume.chapters
  const [title,setTitle]=useState(item.title),[dest,setDest]=useState(volume.id)
  const [position,setPos]=useState(group.findIndex(e=>e.id===target))
  const label=isVol?'分卷':'章节'
  const list=isVol?group:book.volumes.find(v=>v.id===dest).chapters
  const options=[...list.filter(x=>x.id!==target),null].map((x,i)=>[String(i),x?'第 '+(i+1)+' 位 · 在「'+x.title+'」之前':'移到末尾'])
  const canDelete=isVol?volume.chapters.length===0&&book.volumes.length>1:all(book).length>1
  function apply(){
    edit(b=>{
      const src=isVol?b.volumes:b.volumes.find(v=>v.id===volume.id).chapters
      const destList=isVol?src:b.volumes.find(v=>v.id===dest).chapters
      const x=src.splice(src.findIndex(e=>e.id===target),1)[0]
      if(isVol)x.title=title.trim()
      else putChange(b,x,{title:title.trim()},{name:'重命名章节'})
      destList.splice(+position,0,x)
    })
    modal(null)
  }
  function remove(){
    confirm('删除'+label,'确定删除「'+item.title+'」吗？'+(isVol?'':'章节和历史版本会移入书架回收站。'),()=>{
      edit((b,c,d)=>{
        const src=isVol?b.volumes:b.volumes.find(v=>v.id===volume.id).chapters
        const pos=src.findIndex(x=>x.id===target)
        if(!isVol)discard(d,{kind:'章节',value:item,bookId:b.id,bookName:b.title,volumeId:volume.id,pos})
        src.splice(pos,1)
        if(b.active===target)b.active=all(b)[0].id
      })
      toast('已删除'+label)
    })
  }
  return <Dialog title={'管理'+label} width={460} footer={<>
    <button className="btn danger" disabled={!canDelete} title={canDelete?'删除':isVol?'只能删除空卷，至少保留一卷':'至少保留一章'} onClick={remove}><Trash2 size={15}/>删除{label}</button><div className="spacer"/>
    <button className="btn" onClick={()=>modal(null)}>取消</button><button className="btn primary" disabled={!title.trim()} onClick={apply}>保存</button>
  </>}>
    <input data-start className="field" value={title} maxLength={120} onChange={e=>setTitle(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&title.trim())apply()}}/>
    {!isVol&&<div className="lineChoice">所属分卷<Select value={dest} onChange={v=>{setDest(v);setPos(book.volumes.find(x=>x.id===v).chapters.filter(c=>c.id!==target).length)}} options={book.volumes.map(v=>[v.id,v.title])}/></div>}
    <div className="lineChoice">排列位置<Select value={String(position)} onChange={setPos} options={options}/></div>
  </Dialog>
}
export function SearchDialog({replacing=false}){
  const {book,ch,selection,edit,go,modal,toast,confirm}=useApp()
  const [query,set]=useState(selection.text?.length<100?selection.text:''),[replacement,setR]=useState('')
  const [scope,setScope]=useState('all'),[replace,toggle]=useState(replacing)
  const results=useMemo(()=>{
    const list=[]
    let total=0
    if(query)for(const c of (scope==='all'?all(book):[ch])){
      let i=c.text.indexOf(query)
      while(i!==-1){
        if(list.length<200)list.push({c,i})
        total++
        i=c.text.indexOf(query,i+query.length)
      }
    }
    return {list,total}
  },[query,scope,book])
  const {list,total}=results
  function replaceAll(){
    confirm('替换 '+total+' 处文字？','范围为'+(scope==='all'?'整本书':'当前章')+'的正文。'+(replacement?'将「'+query+'」替换为「'+replacement+'」。':'将删除「'+query+'」。')+'涉及章节会先保存快照。',()=>{
      const batch=id()
      edit((b,c)=>{for(const x of scope==='all'?all(b):[c]){
        if(x.text.includes(query)){
          const pieces=x.text.split(query), times=pieces.length-1
          const detail=(replacement?'「'+query+'」→「'+replacement+'」':'删除「'+query+'」')+' · '+times+' 处'
          write(b,x,pieces.join(replacement),'批量替换前',{batch,detail})
        }
      }})
      toast('已替换 '+total+' 处')
    })
  }
  return <Dialog title="查找与替换" width={620}>
    <div className="searchLine"><input data-start value={query} onChange={e=>set(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&list.length&&!e.nativeEvent.isComposing)go(list[0].c.id,list[0].i,list[0].i+query.length)}} className="field" placeholder="查找正文中的文字"/>
      <Select value={scope} onChange={setScope} options={[['all','全书'],['one','本章']]}/><button className="btn" onClick={()=>toggle(!replace)}>{replace?'收起':'替换'}</button></div>
    {replace&&<div className="searchLine"><input value={replacement} onChange={e=>setR(e.target.value)} className="field" placeholder="替换为（留空将删除）"/>
    <button className="btn primary" disabled={!total||query===replacement} onClick={replaceAll}>全部替换</button></div>}
    <div className="muted searchSummary">{query?'找到 '+total+' 处'+(total>200?'，显示前 200 处':''):'输入关键词，点击结果定位到正文'}</div>
    <div className="results">{list.map(({c,i},j)=><button key={j} onClick={()=>go(c.id,i,i+query.length)}><small>{c.title}</small><span>{c.text.slice(Math.max(0,i-28),i)}<mark>{query}</mark>{c.text.slice(i+query.length,i+query.length+38)}</span></button>)}</div>
  </Dialog>
}
