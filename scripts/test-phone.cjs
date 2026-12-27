'use strict'
// UI smoke test for the actual Android asset bundle. A disposable headless
// browser emulates the Java bridge; no phone, profile or network access needed.
// Run after building android/assets. This does not test native code or hardware.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
const {readBook,serializeBook}=require('../src/main/project.cjs')
const root=path.resolve(__dirname,'..')
const output=path.join(root,'.check')
const assets=path.join(root,'android','assets')
const origin='https://appassets.androidplatform.net'
const story='第七码头的信'
const title='第一章　风向'
const old='钟楼在六点钟响了。'
const text='钟楼在六点钟响了。\n\n船靠岸时，林葵在空无一人的候船室里发现了一把湿漉漉的伞。\n\n她认得伞柄上的名字。那是十年前从这里出发，再也没有回来的人。\n\n“你还是迟到了。”\n\n声音从身后传来。'
const next=text.replace('六点钟','五点一刻').replace('湿漉漉的伞','刚从雨里收回来的黑伞')

function nativeMock(){
  const mock=window.__phoneTest={calls:[],direction:'send',approved:false,book:null,failSave:false}
  window.Native={
    load(){return localStorage.getItem('fixture')||''},
    save(data){
      if(mock.failSave)return '模拟本机存储不可用'
      JSON.parse(data)
      localStorage.setItem('fixture',data)
      return ''
    },
    call(id,action,raw){
      const args=JSON.parse(raw)
      mock.calls.push({action,args})
      let result=true
      if(action==='scan')result='TEST_PAIR_ONLY'
      else if(action==='lanPair'||action==='lanState'){
        result={direction:mock.direction,ip:'192.168.0.2',expires:Date.now()+300000,
          phase:mock.approved?'approved':'confirm',phrase:'056839'}
      }else if(action==='lanTransfer'){
        if(!mock.approved)throw Error('缺少电脑许可')
        result=mock.direction==='send'?{book:structuredClone(mock.book)}:{sent:true}
      }else if(action==='import')result=mock.file
      else if(!['lanCancel','export','share','speak','stop','finish'].includes(action))throw Error('Unexpected bridge call '+action)
      queueMicrotask(()=>window.nativeReply(id,true,result))
    }
  }
}
async function main(){
  fs.mkdirSync(output,{recursive:true})
  for(const name of ['index.html','index.js','index.css','logo.png'])assert.ok(fs.existsSync(path.join(assets,name)),'Missing Android asset '+name)
  const browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-gpu']})
  const context=await browser.newContext({isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',viewport:{width:390,height:844},serviceWorkers:'block'})
  const errors=[]
  let page
  const shot=async name=>{
    await page.locator('.toast').waitFor({state:'hidden'})
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))})
    const overflow=await page.evaluate(()=>Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth)
    assert.ok(overflow<=2,name+': horizontal overflow '+overflow)
    await page.screenshot({path:path.join(output,'phone-'+name+'.png'),scale:'css',animations:'disabled'})
  }
  const press=name=>page.getByRole('button',{name,exact:true}).first().click()
  const role=name=>page.getByRole('button',{name,exact:true}).first()
  const fill=(selector,s)=>page.locator(selector).first().fill(s)
  const stored=()=>page.evaluate(()=>JSON.parse(window.Native.load()))
  const logs=action=>page.evaluate(k=>window.__phoneTest.calls.filter(e=>e.action===k),action)
  const saved=async expected=>{
    await page.waitForFunction(s=>JSON.parse(window.Native.load()||'null')?.books[0]?.volumes[0].chapters[0].text===s,expected)
  }
  const nativeBack=async()=>page.evaluate(()=>window.nativeEvent('back',null))
  async function reboot(){
    if(page)await page.close()
    page=await context.newPage()
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(5200)
    await page.goto(origin+'/index.html')
    await page.waitForSelector('.brandRow')
  }
  async function sync(){
    await page.locator('nav button').filter({hasText:/互传|同步/}).click()
    await role('扫一扫').waitFor()
  }
  try{
    await context.route('**/*',async route=>{
      const u=new URL(route.request().url())
      if(u.origin===origin&&['/index.html','/index.js','/index.css','/logo.png'].includes(u.pathname))
        return route.fulfill({path:path.join(assets,u.pathname.slice(1))})
      if(u.origin===origin&&u.pathname==='/favicon.ico')return route.fulfill({status:204})
      errors.push('Unexpected network request to '+u.host)
      return route.abort()
    })
    await context.addInitScript(nativeMock)
    await reboot()
    await shot('empty')
    assert.equal(await page.locator('.bookOpen').count(),0)
    assert.equal((await logs('lanPair')).length,0)
    await press('新建作品')
    await page.getByPlaceholder('给故事起个名字').fill(story)
    await page.getByPlaceholder('笔名（可选）').fill('青苔')
    await press('开始写作')
    await fill('.chapter-title',title)
    await fill('textarea.prose',old)
    await saved(old)
    await fill('textarea.prose',text)
    await saved(text)
    await press('撤销')
    assert.equal(await page.locator('textarea.prose').inputValue(),old)
    await press('重做')
    await saved(text)
    await page.locator('.top').filter({hasText:'已存本机'}).waitFor()
    await shot('writing')
    await reboot()
    assert.equal((await stored()).books[0].title,story)
    await shot('library')
    await page.locator('.continue').click()
    assert.equal(await page.locator('.chapter-title').inputValue(),title)
    assert.equal(await page.locator('textarea.prose').inputValue(),text)
    await press('撤销');await saved(old);await press('重做');await saved(text)
    console.log('PASS empty library, typing, autosave, undo/redo and new page with persisted history')

    await press('批注')
    await press('下次接着写')
    await fill('.sheet textarea','灯是谁打开的？')
    await press('保存批注')
    await press('灵感')
    await page.locator('.sheet').getByRole('button',{name:'人物',exact:true}).click()
    await page.getByPlaceholder('名称（留空取首句）').fill('林葵')
    await page.getByPlaceholder('别名，用顿号分隔').fill('小葵、阿葵')
    await fill('.sheet textarea','候船室检票员，十年前的信一直藏在她的抽屉里。')
    await press('保存卡片')
    const source=(await stored()).books[0]
    assert.equal(source.marks[0].kind,'下次接着写')
    assert.deepEqual(source.notes[0].aliases,['小葵','阿葵'])
    assert.deepEqual(readBook(serializeBook(source)).notes,source.notes)
    await press('阅读模式')
    await page.locator('.read-body p').nth(1).click()
    await press('从此朗读')
    assert.ok((await logs('speak'))[0].args.text.startsWith('船靠岸时'))
    await press('停止')
    await press('排版')
    await page.locator('.paper-list button.warm').click()
    await page.getByLabel('行距').selectOption('2.35')
    await press('关闭')
    await shot('reader')
    await page.setViewportSize({width:686,height:380})
    assert.equal(await page.locator('.reader textarea,.reader [contenteditable=true]').count(),0)
    await press('解锁编辑')
    await press('继续阅读')
    await page.locator('.read-body').waitFor()
    await press('阅读目录');await page.getByRole('dialog').getByRole('button').filter({hasText:title}).click()
    await press('解锁编辑')
    await press('确认解锁')
    await page.locator('textarea.prose').waitFor()
    await page.locator('textarea.prose').evaluate(el=>{el.scrollTop=0})
    await shot('landscape')
    assert.ok((await page.locator('textarea.prose').boundingBox()).height>60)
    await page.setViewportSize({width:360,height:700})
    await press('目录')
    await press('资料')
    await page.locator('.noteGrid .note').waitFor()
    await shot('notes')
    await press('批注')
    await page.locator('button.excerpt').click()
    await page.locator('.prose').waitFor()
    await nativeBack()
    await reboot()
    assert.equal((await stored()).prefs.leading,2.35)
    await press('夜间模式')
    await shot('night')
    await press('日间模式')
    await page.locator('.journal').click()
    await page.locator('.item').filter({hasText:'每日目标'}).click()
    await fill('.sheet input','2200')
    await press('确定')
    assert.equal((await stored()).prefs.goal,2200)
    await page.getByText('优先锁定阅读',{exact:true}).click()
    await reboot();await page.locator('.continue').click()
    await page.locator('.read-body').waitFor();await nativeBack()
    await page.locator('.journal').click()
    await page.getByText('优先锁定阅读',{exact:true}).click()
    assert.equal((await stored()).books[0].volumes[0].chapters[0].text,text)
    console.log('PASS protected reading: no editable manuscript, unlock confirmation and persistent reading preference')
    await shot('settings')
    assert.equal((await logs('lanPair')).length,0)
    console.log('PASS marked passage, character aliases, desktop-compatible book, reading, TTS request, paper and dark mode')

    await sync()
    await shot('sync')
    assert.equal((await logs('lanPair')).length,0)
    await page.evaluate(()=>{window.__phoneTest.direction='receive'})
    await press('粘贴完整配对文本')
    await page.getByLabel('完整配对文本').fill('TEST_PAIR_ONLY')
    await press('连接电脑')
    await page.locator('.phrase').waitFor()
    assert.deepEqual((await logs('lanPair'))[0].args,{code:'TEST_PAIR_ONLY'})
    assert.equal((await logs('lanTransfer')).length,0)
    assert.equal(await page.getByLabel('选择发送的作品').inputValue(),source.id)
    assert.equal(await page.locator('.pairing .primary').isDisabled(),true)
    await shot('pair')
    await page.evaluate(()=>{window.__phoneTest.approved=true})
    await role('发送这本书').waitFor()
    assert.equal((await logs('lanTransfer')).length,0)
    await press('发送这本书')
    await role('完成').waitFor()
    const payload=(await logs('lanTransfer'))[0].args
    assert.deepEqual(Object.keys(payload),['book'])
    assert.equal(readBook(serializeBook(payload.book)).volumes[0].chapters[0].text,text)
    await press('完成')
    console.log('PASS manual pairing sends no manuscript until both devices opt in and author confirms one book')

    const incoming=structuredClone(source)
    incoming.volumes[0].chapters[0].text=next
    delete incoming.volumes[0].chapters[0].track
    incoming.notes[0].text='电脑端另改的人物设定'
    await page.evaluate(book=>Object.assign(window.__phoneTest,{direction:'send',approved:false,book}),incoming)
    await page.setViewportSize({width:390,height:844})
    await press('扫一扫')
    await page.locator('.phrase').waitFor()
    assert.equal((await logs('lanTransfer')).length,1)
    await page.evaluate(()=>{window.__phoneTest.approved=true})
    await page.locator('.review').waitFor()
    assert.deepEqual((await logs('lanTransfer'))[1].args,{})
    await saved(text)
    await page.getByLabel('采用'+title,{exact:true}).check()
    await page.locator('.review button.grow').first().click()
    await page.locator('.df-changed').first().waitFor()
    await shot('diff')
    await press('关闭')
    await shot('receive')
    await press('合并 1 项')
    await saved(text)
    await press('确认')
    await saved(next)
    const merged=await stored()
    assert.equal(merged.books.length,2)
    assert.equal(merged.books[0].notes[0].text,source.notes[0].text)
    assert.equal(merged.books[1].volumes[0].chapters[0].text,text)
    await page.locator('.continue').click()
    await page.evaluate(()=>{window.__phoneTest.failSave=true})
    await fill('textarea.prose',old)
    await page.evaluate(()=>window.nativeEvent('pause',null))
    await page.locator('button.noticeBox').waitFor()
    assert.equal((await stored()).books[0].volumes[0].chapters[0].text,next)
    await page.evaluate(()=>{window.__phoneTest.failSave=false})
    await page.locator('button.noticeBox').click()
    await saved(old)
    console.log('PASS writing goal, interruption, persistence failure notice and explicit retry')
    assert.deepEqual(errors,[])
    console.log('PASS mobile preview, explicit per-chapter merge, original copy and retained notes; all appassets served from disk')
  }catch(e){
    console.error(errors)
    if(page&&!page.isClosed()){
      console.error((await page.locator('body').innerText()).slice(0,600))
      await page.screenshot({path:path.join(output,'phone-error.png'),scale:'css'}).catch(()=>{})
    }
    throw e
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
