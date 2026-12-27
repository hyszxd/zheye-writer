import React, { useMemo, useState } from 'react'
import { BookOpen, FileDown, FileUp, CheckCircle2, ShieldCheck } from 'lucide-react'
import { Dialog, useApp, all, bookCount, num } from './shared'
import { recoveryCopy } from './Settings'

function Summary({ book }) {
  const facts = useMemo(() => {
    const chapters = all(book)
    const steps = chapters.reduce((n, c) => n + (c.track?.steps.length || 0), book.outlineTrack?.steps.length || 0)
    const snaps = chapters.reduce((n, c) => n + (c.history?.length || 0), book.outlineHistory?.length || 0)
    return [
      num(chapters.length) + ' 章', num(bookCount(book)) + ' 字', num(book.notes.length) + ' 张设定',
      num(book.events?.length || 0) + ' 个事件', num(book.marks?.length || 0) + ' 条批注',
      num(steps) + ' 步历史', num(snaps) + ' 份快照'
    ]
  }, [book])
  return <div style={{ background:'var(--soft)', borderRadius:10, padding:'16px 18px', margin:'0 0 17px' }}>
    <div style={{ display:'flex', gap:10, alignItems:'center', color:'var(--accent)' }}>
      <BookOpen size={19}/>
      <h3 style={{ color:'var(--ink)', overflowWrap:'anywhere' }}>{book.title || '未命名作品'}</h3>
    </div>
    {book.author && <div style={{ marginTop:8, overflowWrap:'anywhere' }}>{book.author}</div>}
    <div className="muted" style={{ marginTop:10, fontSize:13, lineHeight:1.9 }}>
      {facts.slice(0, 5).join(' · ')}<br/>{facts.slice(5).join(' · ')}
    </div>
  </div>
}

export function Project() {
  const { book, state, edit, navigate, modal, toast } = useApp()
  const [incoming, preview] = useState(null)
  const [file, setFile] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const close = () => { if (!busy) modal(null) }
  async function transfer(exporting) {
    if (busy) return
    setBusy(true)
    setError('')
    setFile('')
    try {
      if (exporting) setFile(await window.zheye.saveProject(book) || '')
      else preview(await window.zheye.readProject())
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  function accept() {
    const copy = recoveryCopy(incoming, state.books)
    edit((b, c, d) => {
      d.books.unshift(copy)
      d.active = copy.id
    }, false)
    navigate('write')
    toast('已将《' + copy.title + '》作为副本加入书架')
  }
  return <Dialog title={incoming ? '确认导入整书' : '整书备份与迁移'} width={560} close={close} footer={incoming ? <>
    <button className="btn" onClick={() => preview(null)}>取消导入</button>
    <button className="btn primary" onClick={accept}>确认导入副本</button>
  </> : <>
    <button className="btn" disabled={busy} onClick={close}>关闭</button>
    <div className="spacer"/>
    <button className="btn" disabled={busy} onClick={() => transfer(false)}><FileUp size={16}/>导入整书</button>
    <button className="btn primary" disabled={busy} onClick={() => transfer(true)}><FileDown size={16}/>导出整书</button>
  </>}>
    <Summary book={incoming || book}/>
    {incoming ? <p className="explain">确认后，折页行舟会在书架中创建并打开一部独立副本。已有作品和同名书稿都会保留。</p> : <>
      <p className="explain">将当前作品保存为 .zheye 文件，换电脑后可在这里导入。文件包含正文、试写稿、大纲、设定、人物关系、事件、批注、修改历史、写作统计和本书校对词表。正在进行的冲刺计时留在本机。</p>
      <div className="mj-pref-note">
        <ShieldCheck size={18}/><span>备份不含密钥、应用设置、回收站或其他作品。文件未经加密，历史中可能留有删改前的原文，请妥善保管。</span>
      </div>
    </>}
    {file && <div role="status" className="mj-pref-status" style={{ overflowWrap:'anywhere', userSelect:'text' }}>
      <CheckCircle2 size={16}/>已导出到 {file}
    </div>}
    {error && <p role="alert" className="mj-pref-status mj-pref-error">{error}</p>}
  </Dialog>
}
