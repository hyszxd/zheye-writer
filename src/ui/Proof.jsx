import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ScanText, PanelsTopLeft, Copy, Repeat2, Quote, Keyboard, Tags, ChevronRight,
  RotateCcw, EyeOff, CheckCircle2, BookOpen, ArrowRight, RefreshCw, ShieldCheck
} from 'lucide-react'
import { Dialog, useApp, all, num } from './shared'
import { scanProof, parseWatch, DEFAULT_WATCH, MAX_WORDS, RESULTS_PER_KIND } from './proof.mjs'
import './proof.css'

const filters = [
  ['all', '全部提示', PanelsTopLeft, '点选下方原文，可回到对应章节修改。'],
  ['paragraph', '重复段落', Copy, '核对首尾去空白后完全相同的长段落。选择全书可查跨章重复。'],
  ['phrase', '近距重复', Repeat2, '检查同章内相距较近、连续相同的四字及以上短语。'],
  ['pairs', '符号配对', Quote, '检查每章的引号、书名号和括号，长对话的分段引号可自行判断。'],
  ['typo', '疑似多打', Keyboard, '检查相邻的重复标点和易多打的字词，略过常见停顿和语气标点。'],
  ['watch', '关注词', Tags, '留意口头禅、易混人名或投稿前想检查的表达。可自行调整词表。']
]
const labels = Object.fromEntries(filters)
const empty = []
const PAGE = 32

function WatchDialog({ words }) {
  const { modal, edit, toast } = useApp()
  const [value, setValue] = useState(words.join('\n'))
  const [error, setError] = useState('')
  function save() {
    try {
      const list = parseWatch(value)
      edit(b => { b.watchWords = list }, false)
      modal(null)
      toast(list.length ? '已更新本书的关注词' : '已关闭本书的关注词提醒')
    } catch (e) { setError(e.message) }
  }
  return <Dialog title="本书关注词" width={510} footer={<>
    <button className="btn" onClick={() => { setValue(DEFAULT_WATCH.join('\n')); setError('') }}>恢复默认词表</button>
    <div className="spacer"/>
    <button className="btn" onClick={() => modal(null)}>取消</button>
    <button className="btn primary" onClick={save}>保存词表</button>
  </>}>
    <p className="mp-help">每行一个词，也可用逗号或顿号分隔，最多 {MAX_WORDS} 个。按原文匹配，清空后保存可关闭提醒。</p>
    <textarea className="field mp-words" aria-label="关注词列表" placeholder="输入口头禅、易写错的人名或自定义词语…"
      value={value} onChange={e => { setValue(e.target.value); setError('') }}/>
    {error && <p role="alert" className="danger">{error}</p>}
  </Dialog>
}

function Passage({ chapter, loc, jump, order }) {
  const { from, to, line } = loc
  const text = chapter.text
  // Only render a short context. Jumping still selects the full range, including long paragraphs.
  const pre = text.slice(Math.max(0, from - 26), from).replace(/^.*\n/s, '').trimStart()
  const post = text.slice(to, to + 26).split('\n')[0].trimEnd()
  const hit = to - from > 84 ? text.slice(from, from + 48) + '…' + text.slice(to - 24, to) : text.slice(from, to)
  return <button className="mp-passage" onClick={() => jump(chapter.id, from, to)} title="在正文中定位">
    <span className="mp-at">
      {order && <strong>{order}</strong>}
      <span>{chapter.title || '未命名章节'}</span>第 {num(line)} 行
    </span>
    <span className="mp-line">{pre}<mark>{hit}</mark>{post}</span>
    <ChevronRight size={16}/>
  </button>
}

export function Proof() {
  const { book, ch, go, edit, modal, toast, confirm } = useApp()
  const [whole, setWhole] = useState(false)
  const [filter, setFilter] = useState('all')
  const [word, setWord] = useState('')
  const [pageSize, showMore] = useState(PAGE)
  const [revision, refresh] = useState(0)
  const [report, setReport] = useState(null)
  const [progress, setProgress] = useState(0)
  const scroll = useRef(null)
  const words = book.watchWords ?? DEFAULT_WATCH
  const ignored = book.proofIgnored || empty
  const chapters = useMemo(() => whole ? all(book) : [ch], [whole, book.volumes, ch])
  const byId = useMemo(() => new Map(chapters.map(c => [c.id, c])), [chapters])
  const recheck = () => refresh(v => v + 1)
  useEffect(() => {
    setReport(null)
    setProgress(0)
    const scan = scanProof(chapters, words, ignored)
    let timer
    function advance() {
      const start = performance.now()
      let step
      do {
        step = scan.next()
        if (step.done) {
          setReport({ ...step.value, chapters, words })
          return
        }
      } while (performance.now() - start < 10)
      setProgress(Math.round(step.value * 100))
      timer = setTimeout(advance, 0)
    }
    timer = setTimeout(advance, 0)
    return () => { clearTimeout(timer); scan.return() }
    // Ignoring one result is a local filter, never trigger a full scan for that.
  }, [chapters, words, revision])
  const ready = report?.chapters === chapters && report.words === words
  const { visible, counts, watchCounts } = useMemo(() => {
    const skip = new Set(ignored), counts = {}, watchCounts = new Map(), visible = []
    if (ready) for (const row of report.items) {
      if (skip.has(row.key)) continue
      counts.all = (counts.all || 0) + 1
      counts[row.kind] = (counts[row.kind] || 0) + 1
      let hit
      if (row.kind === 'watch') {
        const { chapterId, from, to } = row.loc
        hit = byId.get(chapterId).text.slice(from, to)
        watchCounts.set(hit, (watchCounts.get(hit) || 0) + 1)
      }
      if (filter === 'all' || (row.kind === filter && (filter !== 'watch' || !word || word === hit))) visible.push(row)
    }
    return { visible, counts, watchCounts }
  }, [ready, report, ignored, filter, word, byId])
  useEffect(() => {
    showMore(PAGE)
    if (scroll.current) scroll.current.scrollTop = 0
  }, [filter, word, whole, report])
  function ignore(row) {
    edit(b => { b.proofIgnored = [...(b.proofIgnored || []), row.key].slice(-2000) }, false)
    toast('已忽略这处提示，可在校对页重置')
  }
  function reset() {
    confirm('重置本书的忽略记录？', '之前忽略的提示将重新参与检查。正文和关注词保持原样。', () => {
      edit(b => { b.proofIgnored = [] }, false)
      setWord('')
      recheck()
    })
  }
  function jump(cid, from, to) { go(cid, from, to) }
  const editWords = () => { setWord(''); modal(<WatchDialog words={words}/>) }
  const limited = ready && (filter === 'all' ? report.truncated.length > 0 : report.truncated.includes(filter))
  const noText = !chapters.some(c => c.text.trim())
  return <div className="mp-screen">
    <div className="mp-shell">
      <header className="mp-head">
        <h1>校对</h1>
        <span className="mp-scope" title={whole ? book.title : ch.title}>
          {whole ? book.title + ' · ' + num(chapters.length) + ' 章' : ch.title || '未命名章节'}
        </span>
        <div className="mp-range" role="group" aria-label="校对范围">
          {['本章', '全书'].map((label, i) => <button key={label} aria-pressed={whole === !!i}
            onClick={() => { setWhole(!!i); setWord('') }}>{label}</button>)}
        </div>
        <button className="btn" onClick={editWords}><Tags size={16}/>设置关注词</button>
        <button className="btn primary" onClick={recheck} disabled={!ready}><RefreshCw size={15}/>重新检查</button>
      </header>
      <div className="mp-grid">
        <aside className="mp-aside">
          <div className="mp-filters">
            {filters.map(([type, label, Symbol]) => <button key={type} aria-pressed={filter === type}
              onClick={() => { setFilter(type); setWord('') }}>
              <Symbol size={16}/>{label}
              <span>{ready ? num(counts[type] || 0) + ((type === 'all' ? report.truncated.length : report.truncated.includes(type)) ? '+' : '') : '–'}</span>
            </button>)}
          </div>
          <button className="mp-reset" disabled={!ignored.length} onClick={reset}><RotateCcw size={14}/>重置已忽略（{num(ignored.length)}）</button>
          <p className="mp-privacy"><ShieldCheck size={15}/>仅在本机检查，提示供你判断，不会自动改稿。</p>
        </aside>
        <main className="mp-results">
          <div className="mp-subtitle">
            <h2>{labels[filter]}{ready && <small>{num(visible.length)}{limited ? '+' : ''} 处</small>}</h2>
            <p>{filters.find(f => f[0] === filter)[3]}</p>
            {limited && <p>每类最多列出 {RESULTS_PER_KIND} 处。可切换到本章或忽略后重新检查。</p>}
            {filter === 'watch' && words.length > 0 && <div className="mp-chips">
              {words.map(w => <button key={w} aria-pressed={word === w} onClick={() => setWord(w === word ? '' : w)}>
                {w}<span>{watchCounts.get(w) || 0}</span>
              </button>)}
            </div>}
          </div>
          <div className="mp-list" ref={scroll}>
            {!ready ? <div className="mp-empty" role="status"><ScanText size={33}/>
              <h3>正在检查{whole ? '全书' : '本章'}… {progress}%</h3>
              <progress value={progress} max="100"/>
            </div> : !visible.length ? <div className="mp-empty" role="status">
              {noText ? <BookOpen size={32}/> : <CheckCircle2 size={32}/>}
              <h3>{noText ? '还没有正文' : filter === 'watch' && !words.length ? '关注词提醒已关闭' : '暂无需要核对的地方'}</h3>
              {noText ? <button className="btn" onClick={() => go(ch.id)}>开始写作 <ArrowRight size={15}/></button>
                : filter === 'watch' ? <button className="btn" onClick={editWords}>设置关注词</button>
                : !whole && chapters.length === 1 && book.volumes.some(v => v.chapters.some(c => c.id !== ch.id))
                  ? <button className="btn" onClick={() => setWhole(true)}>检查全书 <ArrowRight size={15}/></button>
                  : <p>这里仅检查部分常见写作问题，交稿前仍建议通读。</p>}
            </div> : visible.slice(0, pageSize).map(row => <article key={row.key} className="mp-item">
              <div className="mp-label">
                <span className={'mp-tag mp-' + row.kind}>{labels[row.kind]}</span>
                <b title={row.title}>{row.title}</b>
                <button onClick={() => ignore(row)} title="忽略这处提示"><EyeOff size={14}/>忽略</button>
              </div>
              {row.other && <Passage chapter={byId.get(row.other.chapterId)} loc={row.other} jump={jump} order="前一处"/>}
              <Passage chapter={byId.get(row.loc.chapterId)} loc={row.loc} jump={jump} order={row.other ? '后一处' : ''}/>
            </article>)}
            {visible.length > pageSize && <button className="btn mp-more" onClick={() => showMore(n => n + PAGE)}>
              展开后续提示 · 还有 {num(visible.length - pageSize)} 处
            </button>}
          </div>
        </main>
      </div>
    </div>
  </div>
}
