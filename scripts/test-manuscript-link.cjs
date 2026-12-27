'use strict'
const {_electron}=require('playwright-core')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {setTimeout:wait}=require('node:timers/promises')
const {createStore}=require('../src/main/store.cjs')

const exe=process.argv[2]
const parent=fs.realpathSync.native(os.tmpdir())
const tmp=fs.mkdtempSync(path.join(parent,'zheye-link-'))
const profile=path.join(tmp,'profile'),root=path.join(tmp,'原稿')
const store=createStore(path.join(profile,'library'))
const book=()=>store.load().books.find(b=>b.id==='b')
const chapters=()=>book().volumes.flatMap(v=>v.chapters)
const first='第一章 月台',second='第二章 车票',outline='全书大纲 v6.0.md'
const exclude=['第七章 旧稿.md','第八章 旧的.md']
const source=(name,text)=>fs.writeFileSync(path.join(root,name),text,'utf8')
const manuscript=(title,text)=>source(title+'.md','# '+title+'\n\n'+text+'\n')
const errors=[]
let app,page

async function launch(){
  const paths={APPDATA:path.join(tmp,'roaming'),LOCALAPPDATA:path.join(tmp,'local')}
  for(const dir of Object.values(paths))fs.mkdirSync(dir,{recursive:true})
  app=await _electron.launch({
    executablePath:exe?path.resolve(exe):require('electron'),
    args:[...(exe?[]:[path.resolve(__dirname,'..')]),'--user-data-dir='+profile,
      '--disable-gpu','--disable-background-networking','--disable-background-timer-throttling'],
    env:{...process.env,...paths},timeout:18000
  })
  assert.equal(path.relative(profile,await app.evaluate(({app})=>app.getPath('userData'))),'')
  page=await app.firstWindow()
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(5000)
  await page.locator('.cm-content').waitFor()
  assert.equal(await page.locator('.chapterTitle').inputValue(),first)
}
async function close(){
  await Promise.all([app.waitForEvent('close',{timeout:8000}),page.locator('[aria-label="关闭窗口"]').click()])
  app=null
}
async function until(label,check,timeout=14000){
  const end=Date.now()+timeout
  do{
    if(await check())return
    await wait(150)
  }while(Date.now()<end)
  assert.fail(label+' 超时，当前书稿 '+JSON.stringify({chapters:chapters().map(c=>[c.title,c.text]),outline:book().outline,errors}))
}
const displayed=async()=>page.locator('.cm-content').innerText()
async function checkBoth(text){
  assert.equal(await displayed(),text)
  assert.deepEqual(chapters().map(c=>[c.title,c.text]),[[first,text],[second,'检票了。']])
  assert.equal(chapters()[0].id,'c1')
  assert.deepEqual(await page.locator('.chap button span').allTextContents(),[first,second])
}
async function test(){
  fs.mkdirSync(root)
  fs.mkdirSync(profile)
  manuscript(first,'原稿')
  for(const name of exclude)manuscript(name.slice(0,-3),'旧稿不得导入')
  source(outline,'沿着铁轨找人。')
  fs.writeFileSync(path.join(profile,'manuscript-link.json'),JSON.stringify({bookId:'b',root,exclude}))
  store.save({version:1,active:'b',prefs:{},books:[{id:'b',title:'空站来信',active:'c1',
    author:'',outline:'沿着铁轨找人。',daily:{},notes:[],updated:Date.now(),
    volumes:[{title:'正文',id:'v',chapters:[{id:'c1',title:first,text:'原稿',history:[],summary:''}]}]}]})
  await launch()
  // Allow the baseline pass to finish before changing the source for the first time.
  await wait(5500)
  assert.equal(await displayed(),'原稿')
  assert.deepEqual(chapters().map(c=>c.title),[first])
  manuscript(first,'站台下起了小雨。')
  await until('正文实时更新',async()=>chapters()[0].text==='站台下起了小雨。'&&await displayed()==='站台下起了小雨。')
  console.log('PASS live manuscript update on disk and in the open editor')
  manuscript(second,'检票了。')
  source(outline,'列车已经进站。')
  await until('新增章节',async()=>chapters().some(c=>c.title===second)&&await page.locator('.chap').count()>=2)
  await checkBoth('站台下起了小雨。')
  await until('大纲更新',()=>book().outline.includes('列车已经进站。'))
  console.log('PASS new chapter, exclusions and outline')
  const local='我在折页行舟亲手改过这一句。'
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText(local)
  await page.keyboard.press('Control+s')
  await until('编辑器保存',()=>chapters()[0].text===local)
  manuscript(first,'外部的另一种写法。')
  await wait(8000)
  await checkBoth(local)
  await close()
  await launch()
  await wait(5500)
  await checkBoth(local)
  await page.getByText('1 项待核对',{exact:true}).click()
  await page.getByRole('button',{name:'本次保留折页行舟稿'}).click()
  await page.locator('[aria-label="核对稿件"]').waitFor({state:'detached'})
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1000)
  await checkBoth(local)
  manuscript(first,'复核后选用的新稿。')
  await page.getByText('1 项待核对',{exact:true}).click({timeout:13000})
  await page.getByRole('button',{name:'采用文件稿'}).click()
  await until('手动采用',()=>chapters()[0].text==='复核后选用的新稿。')
  await page.keyboard.press('Escape')
  await checkBoth('复核后选用的新稿。')
  assert.ok(chapters()[0].history.some(c=>c.text===local))
  await page.getByText('本地联动',{exact:true}).click()
  await page.getByRole('button',{name:'暂停联动'}).click()
  manuscript(first,'暂停期间的另一版。')
  await wait(5000)
  await checkBoth('复核后选用的新稿。')
  await page.getByText('联动暂停',{exact:true}).click()
  await page.getByRole('button',{name:'恢复联动'}).click()
  await until('恢复联动',()=>chapters()[0].text==='暂停期间的另一版。')
  await close()
  assert.equal(chapters()[0].text,'暂停期间的另一版。')
  assert.ok(fs.readFileSync(path.join(root,first+'.md'),'utf8').includes('暂停期间的另一版。'))
  assert.deepEqual(errors,[])
  console.log('PASS editor-side conflict preserved across scans and restart')
}
test().finally(async()=>{
  if(app)await app.close().catch(()=>{})
  const target=fs.realpathSync.native(tmp)
  if(target===tmp&&path.dirname(target)===parent&&/^zheye-link-[a-zA-Z0-9]{6}$/.test(path.basename(target))){
    fs.rmSync(target,{recursive:true,maxRetries:5,retryDelay:200})
  }
}).catch(e=>{console.error(e);process.exitCode=1})
