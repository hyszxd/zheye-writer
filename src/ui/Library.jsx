import React,{useMemo,useState} from 'react'
import {ArrowDown,ArrowUp,ArrowDownAZ,ArrowLeft,BookOpen,BookPlus,Check,ChevronRight,FileInput,FileText,Files,FolderOpen,NotebookPen,Pencil,Plus,Trash2,X} from 'lucide-react'
import {Dialog,Icon,useApp,all,newBook,num,count,bookCount,datestr,discard} from './shared'
import './library.css'
import {Preflight} from './Tools'
import {Project} from './Project'
import {withOutline,record,checkpoint} from './timeline.mjs'

const api=window.zheye

function BookFields({title,setTitle,author,setAuthor,focus=false}){
  return <div className="lib-fields">
    <label>作品名称<input className="field" data-start={focus||undefined} value={title} onChange={e=>setTitle(e.target.value)} maxLength={120} placeholder="输入书名" required/></label>
    <label>作者<input className="field" value={author} onChange={e=>setAuthor(e.target.value)} maxLength={80} placeholder="可选，填写笔名"/></label>
  </div>
}

function BookDetails({bookId}){
  const {state,modal,edit,navigate,toast}=useApp()
  const item=state.books.find(b=>b.id===bookId)
  const [title,setTitle]=useState(item?.title||''),[author,setAuthor]=useState(item?.author||'')
  const back=()=>modal(<Shelf/>)
  const save=e=>{
    e.preventDefault()
    if(!title.trim())return
    if(item){
      edit((b,c,d)=>{
        const target=d.books.find(x=>x.id===bookId)
        Object.assign(target,{title:title.trim(),author:author.trim(),updated:Date.now()})
      },false)
      back()
    }else{
      const created=newBook(title.trim(),author.trim())
      edit((b,c,d)=>{d.books.push(created);d.active=created.id},false)
      navigate('write')
      toast('已创建《'+created.title+'》')
    }
  }
  return <Dialog title={item?'编辑作品信息':'新建作品'} width={520} close={back} footer={<>
    <button className="btn" onClick={back}>取消</button>
    <button form="lib-book" type="submit" className="btn primary" disabled={!title.trim()}>{item?'保存':'开始写作'}</button>
  </>}>
    <form id="lib-book" onSubmit={save}>
      <BookFields {...{title,setTitle,author,setAuthor}} focus/>
    </form>
  </Dialog>
}

export function Shelf(){
  const {state,book,edit,confirm,modal,navigate,toast}=useApp()
  const [query,setQuery]=useState(''),[busy,setBusy]=useState(false)
  const books=useMemo(()=>state.books.map(b=>({b,size:bookCount(b),chapters:all(b).length}))
    .sort((x,y)=>Number(y.b.id===book.id)-Number(x.b.id===book.id)||y.b.updated-x.b.updated),[state.books,book.id])
  const filtered=books.filter(({b})=>(b.title+' '+b.author).toLowerCase().includes(query.trim().toLowerCase()))
  const open=id=>{
    if(id!==book.id)edit((b,c,d)=>{d.active=id},false)
    navigate('write')
  }
  const remove=b=>{
    if(state.books.length<2)return
    confirm('删除作品','《'+b.title+'》的 '+all(b).length+' 章正文、大纲、设定和历史版本将移入回收站。导入时的原文件会保留。',()=>{
      edit((_,c,d)=>{
        if(d.books.length<2)return
        discard(d,{kind:'作品',value:b})
        d.books=d.books.filter(x=>x.id!==b.id)
        if(d.active===b.id)d.active=d.books[0].id
      },false)
      if(b.id===book.id)navigate('write')
      modal(<Shelf/>)
    })
  }
  async function pick(){
    setBusy(true)
    try{
      const files=await api.importText()
      if(files?.length)modal(<ImportPanel files={files}/>)
    }catch(e){toast('导入失败，'+e.message)}
    finally{setBusy(false)}
  }
  return <Dialog title="我的书架" width={630} footer={<>
    <button className="btn lib-left" onClick={()=>modal(<Trash/>)}><Trash2 size={15}/>回收站{state.trash?.length?' · '+state.trash.length:''}</button>
    <button className="btn" onClick={()=>modal(<Project/>)}>整书迁移</button>
    <button className="btn" onClick={pick} disabled={busy} title="导入 TXT、Markdown 稿件或大纲"><FileInput size={16}/>导入稿件</button>
    <button className="btn primary" onClick={()=>modal(<BookDetails/>)}><Plus size={17}/>新建作品</button>
  </>}>
    {books.length>4&&<input className="field lib-query" aria-label="搜索书架" placeholder="按书名或作者搜索" value={query} onChange={e=>setQuery(e.target.value)}/>}
    <div className="lib-books">
      {filtered.map(({b,size,chapters})=>{
        const active=b.id===book.id
        return <div className={'lib-book'+(active?' lib-active':'')} key={b.id}>
          <button className="lib-open" title={'打开《'+b.title+'》'} onClick={()=>open(b.id)}>
            <span className="lib-cover" aria-hidden="true">{Array.from(b.title.replace(/^[《「“\s]+/,''))[0]||'墨'}</span>
            <span className="lib-info">
              <span className="lib-row"><strong className="lib-cut">{b.title}</strong>{active&&<span className="lib-badge">当前作品</span>}</span>
              <span className="lib-meta lib-cut">{b.author&&b.author+' · '}{chapters} 章 · {num(size)} 字 · {datestr(b.updated)} 编辑</span>
            </span>
          </button>
          <Icon icon={Pencil} label="编辑作品信息" size={16} onClick={()=>modal(<BookDetails bookId={b.id}/>)}/>
          <Icon icon={Trash2} className="lib-remove" label={books.length===1?'书架至少保留一部作品':'删除作品'} size={16} disabled={books.length===1} onClick={()=>remove(b)}/>
        </div>
      })}
      {!filtered.length&&<p className="muted">没有找到匹配的作品。</p>}
    </div>
  </Dialog>
}

function Trash(){
  const {state,edit,modal,toast}=useApp()
  const back=()=>modal(<Shelf/>)
  const items=state.trash||[]
  function recover(item){
    edit((b,c,d)=>{
      const value=item.value
      if(item.kind==='作品')d.books.push(value)
      else{
        const dest=d.books.find(x=>x.id===item.bookId)
        if(!dest)return
        if(item.kind==='人物关系'){dest.relations??=[];dest.relations.push(value)}
        else if(item.kind==='事件'){dest.events??=[];dest.events.splice(item.index,0,value)}
        else if(item.kind==='设定')dest.notes.unshift(value)
        else{
          const vol=dest.volumes.find(v=>v.id===item.volumeId)||dest.volumes.at(-1)
          vol.chapters.splice(item.pos,0,value)
        }
        dest.updated=Date.now()
      }
      d.trash=d.trash.filter(x=>x.id!==item.id)
    },false)
    toast('已恢复「'+item.value.title+'」')
  }
  return <Dialog title="回收站" width={580} close={back} footer={<button className="btn" onClick={back}>返回书架</button>}>
    <p className="explain">保留最近删除的 30 项。章节、设定和事件会放回原作品中。</p>
    {!items.length&&<div className="empty">回收站是空的</div>}
    {items.map(item=>{
      const ready=item.kind==='作品'||state.books.some(b=>b.id===item.bookId)
      return <div key={item.id} className="lineChoice">
        <div className="lib-info"><strong className="lib-cut">{item.value.title}</strong>
          <span className="lib-meta lib-cut">{item.kind} · {item.bookName&&'《'+item.bookName+'》 · '}{datestr(item.time)}</span>
        </div><button className="btn" disabled={!ready} onClick={()=>recover(item)}>{ready?'恢复':'请先恢复作品'}</button>
      </div>
    })}
  </Dialog>
}

// Windows sorts Chinese numerals as ordinary text. Convert only ordinal
// markers for sorting and keep all displayed names exactly as supplied.
function sortKey(name){
  return name.replace(/第([〇零一二三四五六七八九十百千万两]+)(?=[卷章回节话])/g,(_,digits)=>{
    let total=0,part=0,n=0
    for(const c of digits){
      const unit={十:10,百:100,千:1000,万:10000}[c]
      if(unit===10000){total+=(part+n||1)*unit;part=n=0}
      else if(unit){part+=(n||1)*unit;n=0}
      else n=n*10+(c==='两'?2:Math.max(0,'零一二三四五六七八九'.indexOf(c)))
    }
    return '第'+(total+part+n)
  })
}

function collect(files,single,outline){
  const volumes=[]
  let words=0,chapters=0
  const rows=files.map(file=>{
    const raw=file.raw.replace(/\r\n?/g,'\n')
    const title=file.name.replace(/\.(txt|md|markdown)$/i,'')||'未命名章节'
    const groups=single||outline?[{title:'正文',chapters:[{title,text:raw}]}]:file.book.volumes
    let size=0,total=0
    for(const v of groups){
      const last=volumes.at(-1)
      if(last&&v.title==='正文'&&last.title==='正文'){
        for(const chapter of v.chapters)last.chapters.push(chapter)
      }
      else volumes.push({title:v.title,chapters:[...v.chapters]})
      total+=v.chapters.length
      for(const c of v.chapters)size+=count(c.text)
    }
    words+=size
    chapters+=total
    return {file,groups,size,total}
  })
  return {volumes,rows,words,chapters}
}

function Preview({row,outline}){
  return <div className="lib-preview">
    {row.groups.map((v,vi)=><React.Fragment key={vi}>
      {v.title!=='正文'&&<b>{v.title}</b>}
      {v.chapters.slice(0,60).map((c,i)=><div key={i}>
        {!outline&&<span>{c.title}</span>}
        <p>{c.text.trim().slice(0,outline?320:76)||'（空章）'}{c.text.trim().length>(outline?320:76)?'…':''}</p>
      </div>)}
      {v.chapters.length>60&&<p>本卷共 {v.chapters.length} 章，仅预览前 60 章。</p>}
    </React.Fragment>)}
  </div>
}

const destinations=[['new','新建作品',BookPlus],['append','追加章节',Files],['outline','导入大纲',NotebookPen]]
function ImportPanel({files}){
  const {book,edit,modal,navigate,toast}=useApp()
  const [items,setItems]=useState(files),[expanded,expand]=useState(files.length===1?files[0]:null)
  const [dest,setDest]=useState('new'),[single,setSingle]=useState(false)
  const [typedTitle,setTitle]=useState(),[typedAuthor,setAuthor]=useState()
  const title=typedTitle??(items.every(f=>f.book.title===items[0].book.title)?items[0].book.title:'未命名作品')
  const author=typedAuthor??(items.find(f=>f.book.author)?.book.author||'')
  const [busy,setBusy]=useState(false)
  const outline=dest==='outline',isNew=dest==='new'
  const {volumes,rows,words,chapters}=useMemo(()=>collect(items,single,outline),[items,single,outline])
  const back=()=>modal(<Shelf/>)
  function move(i,offset){
    const next=[...items]
    next.splice(i+offset,0,...next.splice(i,1))
    setItems(next)
  }
  async function more(){
    setBusy(true)
    try{
      const extra=await api.importText()
      if(extra?.length)setItems([...items,...extra])
    }catch(e){toast('添加失败，'+e.message)}
    finally{setBusy(false)}
  }
  function submit(){
    if(outline){
      const text=items.map(f=>f.raw.replace(/\r\n?/g,'\n')).join('\n\n')
      edit(b=>withOutline(b,o=>{checkpoint(o,'导入大纲前');record(o,{text:o.text?o.text+'\n\n'+text:text},{name:'导入大纲'})}))
      navigate('outline')
      toast('已导入 '+num(words)+' 字大纲')
      return
    }
    if((isNew&&!title.trim())||!chapters)return
    const incoming=newBook(title.trim(),author.trim(),volumes)
    if(isNew){
      edit((b,c,d)=>{d.books.push(incoming);d.active=incoming.id},false)
    }else{
      edit(b=>{
        const [first,...rest]=incoming.volumes
        if(first.title==='正文'&&b.volumes.length){
          const last=b.volumes.at(-1)
          last.chapters=last.chapters.concat(first.chapters)
        }else b.volumes.push(first)
        for(const volume of rest)b.volumes.push(volume)
        b.active=incoming.active
      })
    }
    navigate('write')
    toast('已导入 '+chapters+' 章，共 '+num(words)+' 字')
  }
  return <Dialog title="导入稿件" width={670} close={back} footer={<>
    <button className="btn lib-left" onClick={back}><ArrowLeft size={15}/>返回书架</button>
    <span className="lib-total">{outline?items.length+' 个文件':chapters+' 章'} · {num(words)} 字</span>
    <button className="btn primary" onClick={submit} disabled={busy||(isNew&&!title.trim())||(!outline&&!chapters)}>
      {outline?(book.outline?'追加到大纲':'导入大纲'):isNew?'创建并导入':'确认追加'}
    </button>
  </>}>
    <div className="lib-stack">
      <div className="lib-switch">{destinations.map(([id,label,I])=>
        <button key={id} aria-pressed={dest===id} onClick={()=>setDest(id)}><I size={16}/>{label}</button>
      )}</div>
      {isNew?<BookFields {...{title,setTitle,author,setAuthor}}/>:
        <div className="lib-hint">《{book.title}》 · {outline?(book.outline?'原大纲会保留，新内容按下方顺序追加到末尾。':'将按下方顺序写入文件原文。'):'新章节追加到全书末尾，原章节会保留。'}</div>}
      {!outline&&<div className="lib-radio">
        <label><input type="radio" checked={!single} onChange={()=>setSingle(false)}/>自动识别卷章</label>
        <label title="以文件名为章名，完整保留文件原文及标题行"><input type="radio" checked={single} onChange={()=>setSingle(true)}/>每个文件一章，保留原文</label>
      </div>}
      <div>
        <div className="lib-row lib-toolbar">
          <span className="lib-left">文件顺序与预览</span>
          {items.length>1&&<button onClick={()=>setItems([...items].sort((a,b)=>sortKey(a.name).localeCompare(sortKey(b.name),'zh-CN',{numeric:true})))}><ArrowDownAZ size={15}/>按文件名排序</button>}
          <button disabled={busy} onClick={more}><Plus size={15}/>添加文件</button>
        </div>
        <div className="lib-files">
          {rows.map((row,i)=>{
            const f=row.file,show=expanded===f
            return <div key={i} className="lib-file">
              <div className="lib-row">
                <button className="lib-row lib-toggle" aria-expanded={show} onClick={()=>expand(show?null:f)} title={f.name}>
                  <ChevronRight size={15}/><span className="lib-cut">{f.name}</span>
                  <span className="lib-total">{!outline&&row.total+' 章 · '}{num(row.size)} 字</span>
                </button>
                {items.length>1&&<>
                  <Icon label="上移" icon={ArrowUp} size={15} disabled={i===0} onClick={()=>move(i,-1)}/>
                  <Icon label="下移" icon={ArrowDown} size={15} disabled={i===items.length-1} onClick={()=>move(i,1)}/>
                  <Icon label="从本次导入中移除" icon={X} size={15} onClick={()=>setItems(items.filter((_,j)=>j!==i))}/>
                </>}
              </div>
              {show&&<Preview row={row} outline={outline}/>}
            </div>
          })}
        </div>
      </div>
    </div>
  </Dialog>
}

const formats=[
  ['docx','Word 文档','分章分页，带页码和中文排版'],
  ['txt','纯文本','UTF-8 编码，适合投稿或复制正文'],
  ['md','Markdown','用多级标题保留卷章结构'],
  ['pdf','PDF 样稿','A4 版面，带标题页和页码'],
  ['epub','EPUB 电子书','带章节目录，可在手机阅读器试读']
]
export function ExportDialog({initialOne=false,initialFormat='docx'}){
  const {book,ch,modal,toast}=useApp()
  const [one,setOne]=useState(initialOne),[format,setFormat]=useState(initialFormat),[busy,setBusy]=useState(false)
  const words=useMemo(()=>one?count(ch.text):bookCount(book),[one,book,ch])
  const close=()=>{if(!busy)modal(null)}
  async function save(){
    if(busy)return
    setBusy(true)
    try{
      const volumes=one?[{title:'正文',chapters:[ch]}]:book.volumes
      const payload={
        title:book.title,author:book.author,fileName:one?book.title+' - '+ch.title:book.title,
        volumes:volumes.map(v=>({title:v.title,chapters:v.chapters.map(({title,text})=>({title,text}))}))
      }
      const path=await api.exportBook(payload,format)
      if(path){modal(null);toast('已导出到 '+path)}
    }catch(e){toast('导出失败，'+e.message)}
    finally{setBusy(false)}
  }
  return <Dialog title="导出书稿" width={500} close={close} footer={<>
    <button className="btn lib-left" disabled={busy} onClick={()=>modal(<Preflight one={one} back={()=>modal(<ExportDialog initialOne={one} initialFormat={format}/>)}/>)}>交稿检查</button>
    <button className="btn" disabled={busy} onClick={close}>取消</button>
    <button className="btn primary" disabled={busy} onClick={save}><FolderOpen size={16}/>{busy?'正在导出…':'选择保存位置'}</button>
  </>}>
    <div className="lib-stack">
      <div className="lib-switch">
        <button aria-pressed={!one} onClick={()=>setOne(false)} disabled={busy}><BookOpen size={16}/>全书</button>
        <button aria-pressed={one} onClick={()=>setOne(true)} disabled={busy}><FileText size={16}/>当前章节</button>
      </div>
      <div className="lib-row lib-hint"><span className="lib-cut">{one?ch.title:'《'+book.title+'》'}</span>
        <span className="lib-total">{!one&&all(book).length+' 章 · '}{num(words)} 字</span>
      </div>
      <div className="lib-formats">{formats.map(([id,label,help])=>
        <button key={id} aria-pressed={format===id} disabled={busy} onClick={()=>setFormat(id)}>
          <span className="lib-ext">.{id}</span>
          <span className="lib-info"><strong>{label}</strong><span className="lib-meta">{help}</span></span>
          {format===id&&<Check size={18}/>}
        </button>
      )}</div>
      <div className="lib-caption">只导出书名、作者、卷章标题和正文。大纲、设定与历史版本不会写入文件。</div>
    </div>
  </Dialog>
}
