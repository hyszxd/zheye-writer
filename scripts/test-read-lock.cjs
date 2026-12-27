'use strict'
// node scripts/test-read-lock.cjs [path/to/desktop.exe]
// The optional executable can be either desktop edition. No live profile is used.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { _electron } = require('playwright-core')
const { createStore } = require('../src/main/store.cjs')

const root = path.resolve(__dirname, '..')
const exe = process.argv[2] && path.resolve(process.argv[2])
const check = path.join(root, '.check')
const first = '石桥的尽头是一家修钟表的小店。'
const second = '门铃响了三次，柜台后面始终没有人。'
const beforeLock = '窗台上多了一只小铜钟。'
const afterUnlock = '她试着敲了一下。'
const blocked = '这几个字不应进入书稿'
const chapter = (id, title, text) => ({ id, title, text, summary: '本章梗概', history: [] })
const shelf = {
  version: 1, active: 'novel', prefs: {}, books: [{
    id: 'novel', title: '旧城的钟声', author: '', active: 'one',
    outline: '三次钟响', daily: {}, updated: Date.now(),
    notes: [{id:'place', title:'石桥', kind:'地点', text:'小店外的桥。'}],
    volumes: [{id: 'volume', title:'正文', chapters:[
      chapter('one', '第一章 石桥', first),
      chapter('two', '第二章 钟声', second)
    ]}]
  }]
}

async function main() {
  fs.mkdirSync(check, { recursive:true })
  assert.equal(fs.realpathSync(check), check)
  const profile = fs.mkdtempSync(path.join(check,'read-lock-'))
  const store = createStore(path.join(profile,'library'))
  const errors = []
  let app, page

  // A reader may update its own preferences, current chapter or cursor.
  // All manuscript content, ordering, history and daily totals must stay intact.
  const content = () => store.load().books.map(({ id, title, author, volumes, outline, notes, daily }) => ({
    id, title, author, outline, notes, daily,
    volumes: volumes.map(v => ({ ...v, chapters: v.chapters.map(({cursor,...c}) => c) }))
  }))
  async function until(test, label) {
    const deadline=Date.now()+6000
    do {
      if (await test()) return
      await delay(60)
    } while (Date.now()<deadline)
    throw Error('等待超时：'+label)
  }
  try {
    store.save(shelf)
    app = await _electron.launch({
      cwd:root, executablePath:exe||require('electron'), timeout:18000,
      args:[...(exe?[]:['.']), '--user-data-dir='+profile,'--disable-gpu',
        '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
      env:{...process.env,APPDATA:path.join(profile,'roaming'),LOCALAPPDATA:path.join(profile,'local')}
    })
    assert.equal(path.resolve(await app.evaluate(({app})=>app.getPath('userData'))),profile)
    await app.context().route(/^https?:/i,route=>{
      errors.push('Unexpected network request')
      return route.abort()
    })
    page=await app.firstWindow()
    page.setDefaultTimeout(5500)
    page.on('pageerror',err=>errors.push(err.message))
    const button = (name,base=page) => base.getByRole('button',{name,exact:true})
    const press = k => page.keyboard.press(k)
    const editor = page.locator('.cm-content')
    const reader = page.locator('main.locked-reader')
    const article = reader.locator('article.locked-text')
    const picker = reader.getByRole('combobox',{name:'选择章节',exact:true})
    const dialog = page.locator('dialog[open]').filter({hasText:'退出锁定阅读'})
    const fontSize = () => article.evaluate(el=>parseFloat(getComputedStyle(el.querySelector('p')||el).fontSize))
    const waitText = text => article.filter({hasText:text}).waitFor()
    const checkReadOnly = async (expected) => {
      assert.ok(await reader.isVisible())
      assert.equal(await article.evaluate(el=>el.isContentEditable),false)
      assert.equal(await reader.locator('textarea:visible, [contenteditable=true]:visible, input[type=text]:visible').count(),0)
      assert.equal(await page.locator('.cm-content:visible, .chapterTitle:visible, .aux textarea:visible, .chap:visible').count(),0)
      assert.equal(await page.locator('dialog[open]').count(),0)
      const value = await article.textContent()
      assert.ok(value.includes(expected))
      assert.ok(!value.includes(blocked))
    }
    const unlock = async confirm => {
      await dialog.waitFor()
      await button(confirm?'确认解锁':'继续阅读',dialog).click()
      await dialog.waitFor({state:'detached'})
      if(confirm){
        await reader.waitFor({state:'hidden'})
        await editor.waitFor()
      } else await article.waitFor()
    }
    await editor.waitFor()
    assert.equal(await page.locator('.bookName strong').textContent(),shelf.books[0].title)
    assert.equal(await editor.textContent(),first)
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1290,850))
    await editor.click()
    await press('Control+End')
    await page.keyboard.insertText(beforeLock)
    await press('Control+s')
    await until(()=>content()[0].volumes[0].chapters[0].text===first+beforeLock,'进入阅读前保存')
    const baseline=content()
    assert.ok(baseline[0].volumes[0].chapters[0].track?.steps?.length,'Test requires undo history')
    await press('F10')
    await waitText(first+beforeLock)
    await checkReadOnly(first+beforeLock)
    await article.click()
    await page.keyboard.insertText(blocked)
    for(const k of ['a','Backspace','Delete','Control+z','Control+y','Control+h','Control+n','Control+d','Control+m','F11']){
      await press(k)
      await checkReadOnly(first+beforeLock)
    }
    assert.deepEqual(content(),baseline)
    console.log('PASS F10 locks the manuscript and blocks typing, undo/redo, replace, new chapter and edit shortcuts')

    const secondValue=await picker.locator('option').filter({hasText:'第二章 钟声'}).getAttribute('value')
    assert.ok(secondValue,'Expected chapter picker with second chapter')
    await picker.selectOption(secondValue)
    await waitText(second)
    await button('上一章',reader).click()
    await waitText(first+beforeLock)
    await button('下一章',reader).click()
    await waitText(second)
    const initialSize=await fontSize()
    await button('阅读排版',reader).click()
    await button('增大字号').click()
    await until(async()=>await fontSize()>initialSize,'增大阅读字号')
    await button('减小字号').click()
    await until(async()=>await fontSize()===initialSize,'恢复阅读字号')
    const leading=page.getByRole('combobox',{name:'阅读行距',exact:true})
    const oldLeading=await leading.inputValue()
    const alternate=await leading.evaluate((el,current)=>Array.from(el.options).find(o=>o.value!==current)?.value,oldLeading)
    assert.ok(alternate,'Expected alternate reading line height')
    await leading.selectOption(alternate)
    assert.equal(await leading.inputValue(),alternate)
    await button('暖纸').click()
    if(await button('增大字号').isVisible())await button('阅读排版',reader).click()
    await article.click()
    await checkReadOnly(second)
    await page.screenshot({path:path.join(check,'desktop-reading.png'),scale:'css'})
    await delay(750)
    assert.deepEqual(content(),baseline)
    console.log('PASS chapter selector, previous/next, font size, line height and paper settings keep the manuscript intact')

    await press('Escape')
    await unlock(false)
    await checkReadOnly(second)
    await button('解锁编辑',reader).click()
    await unlock(true)
    assert.deepEqual(content(),baseline)
    await page.locator('button[aria-label="锁定阅读"]').click()
    await article.waitFor()
    await press('F10')
    await unlock(false)
    await button('解锁编辑',reader).click()
    await unlock(true)
    assert.deepEqual(content(),baseline)
    console.log('PASS cancel and confirm unlock, including toolbar entry and F10 confirmation')

    // Writing must resume normally regardless of whether the reader retained
    // its last chapter or returned the author to the original editor position.
    await page.locator('.chap').first().click()
    await editor.filter({hasText:first+beforeLock}).waitFor()
    await editor.click()
    await press('Control+End')
    await page.keyboard.insertText(afterUnlock)
    await press('Control+s')
    await until(()=>content()[0].volumes[0].chapters[0].text===first+beforeLock+afterUnlock,'解锁后的正常编辑')
    assert.equal(content()[0].volumes[0].chapters[1].text,second)
    assert.equal(content()[0].volumes[0].chapters.length,2)
    assert.deepEqual(errors,[])
    console.log('PASS normal writing and saving resume after explicit unlock')
  } finally {
    if(app)await app.close()
    assert.equal(fs.realpathSync(profile),profile)
    assert.equal(path.dirname(profile),check)
    assert.match(path.basename(profile),/^read-lock-\w+$/)
    fs.rmSync(profile,{recursive:true,maxRetries:8,retryDelay:250})
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
