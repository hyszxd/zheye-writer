// Match offsets are always UTF-16 offsets into the original chapter, as in CodeMirror.
export const DEFAULT_WATCH = ['下意识', '不由自主', '情不自禁', '忍不住', '微微一笑', '不禁', '缓缓']
export const RESULTS_PER_KIND = 500
export const MAX_WORDS = 80
export const MAX_LENGTH = 48
const WINDOW = 200
const CHUNK = 16384
const OPEN = new Map(Array.from('“‘「『（(【[《〈〔{').map((ch, i) => [ch, '”’」』）)】]》〉〕}'[i]]))
const QUOTES = '“‘「『'
const BRACKETS = /[“”‘’「」『』（）()【】\[\]《》〈〉〔〕{}"]/g
const REPEATED = /([，,、；;：:])\1+|(?<!。)。。(?!。)|(?:的的|了了|着着|得得|在在)|((?:因为|所以|但是|已经|然后|而且|如果|于是|可以|需要|这个|那个|突然|终于|竟然|开始|还是))\2/g
const HAN = /[\u3400-\u9fff]/
const AVOID = /^(?:的的确确|了了无几|了了可数)/

export function parseWatch(value) {
  const words = [...new Set(value.split(/[\r\n,，、;；]+/).map(s => s.trim()).filter(Boolean))]
  if (words.length > MAX_WORDS) throw Error('每部作品最多设置 ' + MAX_WORDS + ' 个关注词。')
  if (words.some(s => s.length > MAX_LENGTH)) throw Error('请将每个关注词控制在 ' + MAX_LENGTH + ' 个字符以内。')
  return words
}

function watchPattern(words) {
  const patterns = [...words].filter(Boolean).sort((a, b) => b.length - a.length)
    .map(word => word.replace(/[.*+?^$()|[\]\\]/g, '\\$&'))
  return patterns.length ? new RegExp(patterns.join('|'), 'gu') : null
}

function likelyTypo(text, at, word) {
  if (word.length !== 2 || !HAN.test(word[0])) return true
  const before = text[at - 1], after = text[at + 2]
  // Preserve stutters, AABB expressions and common words ending in these characters.
  if (before === word[0] || after === word[0] || AVOID.test(text.slice(at, at + 4))) return false
  if ((before && before === text[at - 2] && HAN.test(before)) ||
      (after && after === text[at + 3] && HAN.test(after))) return false
  if (word === '的的' && before && '目标'.includes(before)) return false
  if (word === '在在' && before && '现正实存自'.includes(before)) return false
  if (word === '了了' && ((before && '明知完终'.includes(before)) || after === '解')) return false
  if (word === '着着' && after && '急火陆手迷凉装落重'.includes(after)) return false
  if (word === '得得' && after && '到意体当力罪知'.includes(after)) return false
  return true
}

function reference(chapterId, line, from, to) {
  return { chapterId, line, from, to }
}

// Chunking allows the view to cancel a long scan without shipping drafts to a worker
// or making a second copy of the entire book. Only duplicate paragraphs span chapters.
export function* scanProof(chapters, words = DEFAULT_WATCH, ignored = []) {
  const watch = watchPattern(words)
  const byId = new Map(chapters.map(c => [c.id, c.text]))
  const paragraphs = new Map(), skip = new Set(ignored)
  const items = [], truncated = new Set(), counts = {}
  const report = (kind, title, loc, other) => {
    if (truncated.has(kind)) return
    const text = byId.get(loc.chapterId)
    const key = JSON.stringify([kind, loc.chapterId, loc.from, loc.to,
      text.slice(loc.from, Math.min(loc.to, loc.from + 32)), other?.chapterId, other?.from])
    if (skip.has(key)) return
    if ((counts[kind] || 0) >= RESULTS_PER_KIND) { truncated.add(kind); return }
    counts[kind] = (counts[kind] || 0) + 1
    items.push({ kind, title, key, loc, other })
  }
  const total = chapters.reduce((sum, c) => sum + c.text.length, 0) || 1
  let scanned = 0, lastYield = 0
  for (const { id, text } of chapters) {
    const nearby = new Map(), stack = []
    let line = 1, until = 0, straight = null
    const missing = open => report('pairs', '没有找到配对的 ' + open.end, open.loc)
    for (let start = 0; start < text.length; line++) {
      const eol = text.indexOf('\n', start)
      const end = eol < 0 ? text.length : eol
      const raw = text.slice(start, end)
      const body = raw.trim()
      const first = start + raw.length - raw.trimStart().length
      let duplicate = false
      if (!truncated.has('paragraph') && body.length >= 16 && /[\p{L}\p{N}]/u.test(body)) {
        const prior = paragraphs.get(body)
        const loc = reference(id, line, first, first + body.length)
        if (prior) {
          report('paragraph', prior.chapterId === id ? '本章有两段文字相同' : '与前面章节的段落相同', loc, prior)
          duplicate = true
        } else paragraphs.set(body, loc)
      }
      for (let offset = start; offset < end; offset += CHUNK) {
        const stop = Math.min(offset + CHUNK, end)
        const part = text.slice(offset, Math.min(stop + MAX_LENGTH, end))
        // Look ahead at the chunk boundary, but only emit matches starting in this block.
        if (watch && !truncated.has('watch')) {
          for (const m of part.matchAll(watch)) {
            const at = offset + m.index
            if (at >= stop || truncated.has('watch')) break
            report('watch', '关注词「' + m[0] + '」', reference(id, line, at, at + m[0].length))
          }
        }
        if (!truncated.has('typo')) {
          for (const m of part.matchAll(REPEATED)) {
            const at = offset + m.index
            if (at >= stop || truncated.has('typo')) break
            if (likelyTypo(text, at, m[0])) {
              report('typo', HAN.test(m[0][0]) ? '字词可能多打了一次' : '相同标点连续出现',
                reference(id, line, at, at + m[0].length))
            }
          }
        }
        if (!truncated.has('pairs')) {
          for (const m of part.matchAll(BRACKETS)) {
            const at = offset + m.index, token = m[0]
            if (at >= stop || truncated.has('pairs')) break
            const loc = reference(id, line, at, at + 1)
            if (token === '"') {
              if (text[at - 1] !== '\\') straight = straight ? null : loc
            } else if (OPEN.has(token)) {
              // A speaker's multi-paragraph quotation may reopen at each paragraph.
              if (at === first && QUOTES.includes(token) && stack.at(-1)?.token === token) continue
              if (stack.length < 256) stack.push({ token, end: OPEN.get(token), loc })
            } else if (stack.at(-1)?.end === token) stack.pop()
            else if (stack.at(-2)?.end === token) { missing(stack.pop()); stack.pop() }
            else report('pairs', '没有找到 ' + token + ' 的左半边', loc)
          }
        }
        if (!duplicate && !truncated.has('phrase')) {
          for (const run of part.matchAll(/[\u3400-\u9fff]{4,}/g)) {
            const begin = offset + run.index
            const last = Math.min(stop - 1, begin + run[0].length - 4)
            for (let at = begin; at <= last; at++) {
              if (nearby.size > 512) {
                for (const [key, pos] of nearby) if (at - pos.from > WINDOW) nearby.delete(key)
              }
              const gram = text.slice(at, at + 4)
              const prior = nearby.get(gram)
              const current = { from: at, line, shown: prior?.shown ?? -WINDOW }
              nearby.set(gram, current)
              if (!prior || at < until || at - current.shown < WINDOW) continue
              const prev = prior.from, distance = at - prev
              if (distance < 4 || distance > WINDOW) continue
              if (text[at - 1] === text[prev - 1] && HAN.test(text[at - 1])) continue
              let n = 4
              while (n < distance && n < 96 && text[at + n] === text[prev + n] && HAN.test(text[at + n])) n++
              if (n === 4 && distance > 100) continue
              const phrase = text.slice(at, at + n)
              if (new Set(phrase).size < 3) continue
              report('phrase', '相近位置出现相同短语', reference(id, line, at, at + n),
                reference(id, prior.line, prev, prev + n))
              current.shown = at
              until = at + n
            }
          }
        }
        if (scanned + stop - lastYield >= CHUNK) {
          lastYield = scanned + stop
          yield lastYield / total
        }
      }
      start = end + 1
      if (scanned + start - lastYield >= CHUNK) {
        lastYield = scanned + start
        yield Math.min(1, lastYield / total)
      }
    }
    if (straight) report('pairs', '英文双引号没有成对出现', straight)
    for (const open of stack) missing(open)
    scanned += text.length
  }
  const order = new Map(chapters.map((c, i) => [c.id, i]))
  items.sort((a, b) => order.get(a.loc.chapterId) - order.get(b.loc.chapterId) || a.loc.from - b.loc.from)
  return { items, truncated: [...truncated] }
}
