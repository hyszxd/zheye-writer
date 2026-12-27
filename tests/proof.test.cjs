const { test, before } = require('node:test')
const assert = require('node:assert/strict')
let scanProof, parseWatch, RESULTS_PER_KIND
before(async () => {
  ({ scanProof, parseWatch, RESULTS_PER_KIND } = await import('../src/ui/proof.mjs'))
})
const ch = (...texts) => texts.map((text, i) => ({ text, id: String(i) }))
function run(chapters, watch = [], ignored = []) {
  const gen = scanProof(chapters, watch, ignored)
  let previous = 0, frames = 0
  while (true) {
    const step = gen.next()
    if (step.done) return { ...step.value, frames }
    assert.ok(step.value >= previous && step.value <= 1)
    frames++
    previous = step.value
  }
}
const hit = (chapters, ref) => chapters[+ref.chapterId].text.slice(ref.from, ref.to)

test('跨章重复段落的两个引用都能定位原文，短对白不算长段', () => {
  const para = '我第一次遇见她的那个春天，后山的梨树还没有开花。'
  const chapters = ch('🛤️\n　　' + para + '\n“好。”', '“好。”\n\n' + para + ' ')
  const { items } = run(chapters)
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'paragraph')
  assert.equal(items[0].loc.line, 3)
  assert.equal(items[0].other.line, 2)
  assert.equal(hit(chapters, items[0].other), para)
  assert.equal(hit(chapters, items[0].loc), para)
  assert.deepEqual(run(chapters.slice(1)).items, [])
})

test('同段只报最大重复短语，跨行保留偏移；超过距离或跨章不报', () => {
  const line = '他摸了摸上衣口袋，过了一会，\n她也摸了摸上衣口袋。'
  const chapters = ch(line)
  const { items } = run(chapters)
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'phrase')
  assert.equal(items[0].other.line, 1)
  assert.equal(items[0].loc.line, 2)
  assert.equal(hit(chapters, items[0].other), '摸了摸上衣口袋')
  assert.equal(hit(chapters, items[0].loc), '摸了摸上衣口袋')
  assert.equal(run(ch('走向那间小屋' + ' '.repeat(201) + '走向那间小屋')).items.length, 0)
  assert.equal(run(ch('走向那间小屋', '走向那间小屋')).items.length, 0)
  assert.equal(run(ch('风声渐远，风声渐远。风声渐远。')).items.length, 1)
})

test('重复段落不再叠加近距提示，忽略一处不影响其他类别', () => {
  const para = '第三天清早，他又推开了那扇摇摇欲坠的木门。'
  const chapters = ch(para + '\n' + para + '\n她突然突然停下脚步。')
  const a = run(chapters)
  assert.deepEqual(a.items.map(i => i.kind), ['paragraph', 'typo'])
  assert.deepEqual(run(chapters, [], [a.items[0].key]).items, a.items.slice(1))
  assert.deepEqual(run(chapters).items, a.items)
})

test('中文引号支持嵌套与分段，括号和英文引号按章节查漏', () => {
  assert.deepEqual(run(ch('“我记得她说过‘不要怕’。\n“你看，《春》也写了。”\n（好）【笑】「『嗯』」[]{}')).items, [])
  const chapters = ch('“回头见。', '半边】\n未闭合（', '"你好。')
  const { items } = run(chapters)
  assert.deepEqual(items.map(i => hit(chapters, i.loc)), ['“', '】', '（', '"'])
  assert.ok(items.every(i => i.kind === 'pairs'))
})

test('不打扰日常叠词、口吃、常见语气标点和有意停顿', () => {
  assert.deepEqual(run(ch('慢慢想想，看看……我我我！哈哈哈！！真的？？好吧——的的确确，实实在在，寥寥几人。目的的意义，他了解了了解情况的办法。')).items, [])
  const chapters = ch('他的的朋友，，来了了。。因为因为没赶上车。')
  const { items } = run(chapters)
  assert.deepEqual(items.map(i => hit(chapters, i.loc)), ['的的', '，，', '了了', '。。', '因为因为'])
})

test('关注词按字面匹配、去重、优先长词，关闭后不提示', () => {
  const words = parseWatch(' 微微，微微一笑、微微\n[测试] ; A+B ')
  assert.deepEqual(words, ['微微', '微微一笑', '[测试]', 'A+B'])
  const chapters = ch('她微微一笑。[测试] A+B')
  const { items } = run(chapters, words)
  assert.deepEqual(items.map(i => hit(chapters, i.loc)), ['微微一笑', '[测试]', 'A+B'])
  assert.equal(run(chapters).items.length, 0)
  assert.throws(() => parseWatch('甲'.repeat(49)))
  assert.throws(() => parseWatch(Array.from({ length: 81 }, (_, i) => i).join(',')))
})

test('长篇分块可中断，跨块匹配且每类结果有上限', () => {
  const text = 'a'.repeat(16382) + '天色将晚，他望着远方。天色将晚。\n'
  const chapters = ch(text + '口头禅\n'.repeat(550) + '汉'.repeat(1000000) + '”')
  const gen = scanProof(chapters)
  assert.equal(gen.next().done, false)
  assert.equal(gen.return().done, true)
  const result = run(chapters, ['天色将晚', '口头禅'])
  assert.ok(result.frames > 20)
  assert.equal(result.items.filter(i => i.kind === 'watch').length, RESULTS_PER_KIND)
  assert.equal(result.items.filter(i => i.kind === 'phrase').length, 1)
  assert.deepEqual(result.truncated, ['watch'])
  assert.equal(hit(chapters, result.items[0].loc), '天色将晚')
  assert.equal(result.items.at(-1).kind, 'pairs')
})
