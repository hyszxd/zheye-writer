import React, {useLayoutEffect,useMemo,useRef,useState} from 'react'
import {CheckCircle2,Columns2,AlignLeft} from 'lucide-react'
import {diffArrays,diffChars} from 'diff'
import {count,num} from './shared.jsx'
import './diff.css'

// Include the line ending in the paragraph. A final newline or an extra blank
// line must survive the comparison even though it contributes zero words.
const lines = s => s ? s.split(/(?<=\n)/) : []

// A linear fallback for large rewrites. Keep exact common ends, including
// supplementary characters, and mark the middle as a single replacement.
function edges(a, b) {
  const n = Math.min(a.length, b.length)
  let start = 0, end = 0
  while (start < n && a[start] === b[start]) start++
  while (start + end < n && a[a.length - end - 1] === b[b.length - end - 1]) end++
  return [
    { value: a.slice(0, start) },
    { value: a.slice(start, a.length - end), removed: true },
    { value: b.slice(start, b.length - end), added: true },
    { value: b.slice(b.length - end) }
  ].filter(p => p.value.length)
}

// With repeated spaces, a shortest edit can move a Chinese character instead
// of the space beside it. Anchor on the actual text for spacing-only edits.
function spacing(a, b) {
  if (a.replace(/\s/gu, '') !== b.replace(/\s/gu, '')) return null
  const left = a.split(/(\S)/u), right = b.split(/(\S)/u)
  const parts = []
  for (let i = 0; i < left.length; i++) {
    if (left[i] === right[i]) {
      const prev = parts.at(-1)
      if (prev && !prev.removed && !prev.added) prev.value += left[i]
      else if (left[i]) parts.push({ value: left[i] })
    } else parts.push(...edges(left[i], right[i]))
  }
  return parts
}

function compare(before, after) {
  const rows = []
  const stats = { added: 0, removed: 0, changes: 0, coarse: false, spaces: false }
  const deadline = Date.now() + 65
  let oldLine = 1, newLine = 1, changing = false, parts = []

  function flush() {
    if (!parts.length) return
    const row = { parts, left: null, right: null, changed: false }
    for (const p of parts) {
      const breaks = p.value.split('\n').length - 1
      if (!p.added) { row.left ??= oldLine; oldLine += breaks }
      if (!p.removed) { row.right ??= newLine; newLine += breaks }
      if (p.added || p.removed) {
        row.changed = true
        if (!changing) stats.changes++
        stats[p.added ? 'added' : 'removed'] += count(p.value)
        if (/\s/u.test(p.value)) stats.spaces = true
        changing = true
      } else changing = false
    }
    rows.push(row)
    parts = []
  }

  // Keep paragraphs together when a line was split or joined. Only a shared
  // newline ends a paired row. Both panes then start at the same vertical point.
  function append(changes) {
    for (const p of changes) {
      if (p.removed || p.added) parts.push(p)
      else for (const value of lines(p.value)) {
        parts.push({ value })
        if (value.endsWith('\n')) flush()
      }
    }
    flush()
  }

  function block(old, next) {
    if (!old.length && !next.length) return
    if (old.length && next.length) {
      const a = old.join(''), b = next.join('')
      const remaining = deadline - Date.now()
      const changes = spacing(a, b) || remaining > 0 && diffChars(a, b, {
        timeout: Math.min(28, remaining), maxEditLength: 960
      })
      if (changes) return append(changes)
      stats.coarse = true
    }
    for (let i = 0; i < Math.max(old.length, next.length); i++) {
      const a = old[i], b = next[i]
      if (!a) append([{ value: b, added: true }])
      else if (!b) append([{ value: a, removed: true }])
      else append(edges(Array.from(a), Array.from(b)).map(p => ({ ...p, value: p.value.join('') })))
    }
  }

  const a = lines(before), b = lines(after)
  const groups = diffArrays(a, b, { timeout: 18, maxEditLength: 1000 }) || edges(a, b)
  let old = [], next = []
  for (const group of groups) {
    if (group.removed) old = old.concat(group.value)
    else if (group.added) next = next.concat(group.value)
    else {
      block(old, next)
      old = []; next = []
      for (const value of group.value) append([{ value }])
    }
  }
  block(old, next)
  return { rows, stats }
}

function visibleRows(rows, full) {
  const result = []
  let hidden = 0
  for (let i = 0; i < rows.length; i++) {
    if (!full && !rows[i].changed && !rows[i - 1]?.changed && !rows[i + 1]?.changed) {
      hidden++
      continue
    }
    if (hidden) result.push({ hidden, index: i - hidden })
    hidden = 0
    result.push({ ...rows[i], index: i })
  }
  if (hidden) result.push({ hidden, index: rows.length - hidden })
  return result
}

const symbols = {
  ' ': ['·', '空格'], '　': ['□', '全角空格'], '\t': ['→', '制表符'],
  '\n': ['↵', '换行'], '\r': ['␍', '回车']
}

function changedText(value, atEnd) {
  // Symbols are CSS decorations. Keep the real text selectable for copying.
  const segments = value.match(/ +|　+|\t+|\r|\n|[^ \t\r\n　]+/g) || []
  return segments.map((s, i) => {
    const symbol = symbols[s[0]]
    if (!symbol) return s
    const lineBreak = s === '\n' && !(atEnd && i === segments.length - 1)
    return <span key={i} className={'df-space' + (lineBreak ? ' df-break' : '')}
      title={symbol[1]} data-symbol={symbol[0].repeat(s.length)}>{s}</span>
  })
}

function Cell({ row, side, full, expand }) {
  const parts = row.parts.filter(p => !(side === 'left' && p.added || side === 'right' && p.removed))
  const number = side === 'both' ? row.right ?? row.left : row[side]
  if (!parts.length) return <div className="df-void" aria-hidden="true"/>
  return <div className="df-cell">
    <span className="df-line" aria-hidden="true">{number}</span>
    <div className="df-words">{parts.map((p, i) => {
      const last = i === parts.length - 1
      if (p.added) return <ins key={i}>{changedText(p.value, last)}</ins>
      if (p.removed) return <del key={i}>{changedText(p.value, last)}</del>
      const text = last && p.value.endsWith('\n') ? p.value.slice(0, -1) : p.value
      if (full || text.length <= 112) return text
      const chars = Array.from(text)
      if (chars.length <= 112) return text
      return <React.Fragment key={i}>
        {chars.slice(0, 38).join('')}
        <button type="button" className="df-more" onClick={expand} title="展开全文" aria-label="展开全文">…</button>
        {chars.slice(-38).join('')}
      </React.Fragment>
    })}</div>
  </div>
}

export function Diff({ before = '', after = '' }) {
  const [split, setSplit] = useState(true)
  const [full, setFull] = useState(false)
  const scroller = useRef(null)
  const { rows, stats } = useMemo(() => compare(before, after), [before, after])
  const shown = useMemo(() => visibleRows(rows, full), [rows, full])
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
  }, [rows])

  // Keep the paragraph in view when revealing surrounding unchanged text.
  const anchor = useRef(null)
  const reveal = (value, index) => {
    const el = index == null ? null : scroller.current?.querySelector('[data-row="' + index + '"]')
    anchor.current = el ? { index, y: el.getBoundingClientRect().top } : null
    setFull(value)
  }
  useLayoutEffect(() => {
    if (!scroller.current) return
    const saved = anchor.current
    const el = saved && scroller.current.querySelector('[data-row="' + saved.index + '"]')
    if (el) scroller.current.scrollTop += el.getBoundingClientRect().top - saved.y
    else scroller.current.scrollTop = 0
    anchor.current = null
  }, [full])

  const empty = !stats.changes && (!full || !rows.length)
  return <section className={'df-root ' + (split ? 'df-split' : 'df-inline')} aria-label="文稿对比">
    <div className="df-tools">
      <div className="df-stats" title="增删字数包含标点，忽略空白和换行">
        <strong>{num(stats.changes)} 处改动</strong>
        <span className="df-minus">删 {num(stats.removed)} 字</span>
        <span className="df-plus">增 {num(stats.added)} 字</span>
      </div>
      <div className="df-switch" role="group" aria-label="对比方式">
        <button type="button" aria-pressed={split} onClick={() => setSplit(true)}><Columns2 size={14}/>前后对照</button>
        <button type="button" aria-pressed={!split} onClick={() => setSplit(false)}><AlignLeft size={14}/>行内合并</button>
      </div>
      <label className="df-all"><input type="checkbox" checked={full} disabled={!rows.length}
        onChange={e => reveal(e.target.checked)}/>全文</label>
    </div>
    <div className="df-frame">
      {empty ? <div className="df-empty"><CheckCircle2 size={28}/><strong>两版内容相同</strong>
        {rows.length > 0 && <button type="button" onClick={() => reveal(true)}>查看全文</button>}
      </div> : <>
        {split && <div className="df-head"><span>原文</span><span>修改后</span></div>}
        <div className="df-scroll" ref={scroller} tabIndex={0} aria-label="内容差异">
          {shown.map(row => row.hidden ?
            <button type="button" className="df-gap" key={'gap' + row.index} data-row={row.index}
              onClick={() => reveal(true, row.index)}>展开 {num(row.hidden)} 段未改动内容</button>
            : <div key={row.index} data-row={row.index} className={'df-row' + (row.changed ? ' df-changed' : '')}>
              {(split ? ['left', 'right'] : ['both']).map(side =>
                <Cell key={side} row={row} side={side} full={full} expand={() => reveal(true, row.index)}/>)}
            </div>)}
        </div>
      </>}
    </div>
    {(stats.coarse || stats.spaces) && <div className="df-hints">
      {stats.spaces && <span>· 空格　□ 全角空格　→ 制表符　↵ 换行</span>}
      {stats.coarse && <span title="为避免长时间等待，部分大段改写按整段差异统计">部分改动已按段标记</span>}
    </div>}
  </section>
}
