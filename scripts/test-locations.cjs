'use strict'
// Run after npm run build, optionally passing the packaged executable as argv[2].
const {_electron}=require('playwright-core')
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {createStore}=require('../src/main/store.cjs')

const base=path.resolve(__dirname,'..'),check=path.join(base,'.check')
const exe=process.argv[2]?path.resolve(process.argv[2]):null
fs.mkdirSync(check,{recursive:true})
const root=fs.mkdtempSync(path.join(check,'locations-'))
const profile=path.join(root,'profile'),dest=path.join(root,'D 盘')
fs.mkdirSync(dest)
const original=path.join(profile,'library'),lib=path.join(dest,'折页行舟书架')
const backups=path.join(dest,'折页行舟备份'),cache=path.join(dest,'折页行舟缓存')
const draft='太阳还没升起，旧码头已经挤满了人。'
const edited='第一班渡船还没来。'
const fixture={version:1,active:'b',prefs:{},books:[{id:'b',title:'岸上人',author:'',updated:Date.now(),active:'c',outline:'渡船上的一夜',daily:{},notes:[],volumes:[{id:'v',title:'正文',chapters:[{id:'c',title:'第一章',text:draft,summary:'',history:[]}]}]}]}
const current=folder=>JSON.parse(fs.readFileSync(path.join(folder,'library.json'),'utf8')).books[0].volumes[0].chapters[0].text
const errors=[]
let app,p
const button=name=>p.getByRole('button',{name,exact:true}).first().click()
const screenshot=name=>p.screenshot({path:path.join(check,name+'.png'),scale:'css'})
async function launch(expected){
  app=await _electron.launch({
    cwd:base,executablePath:exe||require('electron'),timeout:18000,
    args:[...exe?[]:['.'],'--user-data-dir='+profile,'--disable-gpu','--disable-background-networking']
  })
  assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile)
  assert.equal(await app.evaluate(({app})=>app.getPath('sessionData')),expected)
  p=await app.firstWindow()
  p.setDefaultTimeout(4300)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await app.evaluate(({BrowserWindow,dialog},folder)=>{
    BrowserWindow.getAllWindows()[0].setSize(1270,835)
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})
  },dest)
  await p.waitForSelector('.cm-content')
}
async function enter(){
  await button('设置')
  await button('存储位置')
  await p.waitForSelector('.loc-pane')
}
async function migrate(){
  await button('应用更改')
  await button('确认迁移')
  await p.locator('.loc-pane [role=status]').filter({hasText:/位置已/}).waitFor()
}
async function close(){
  const quit=app.waitForEvent('close',{timeout:6000})
  await button('关闭窗口').catch(()=>{})
  await quit
  app=null
}
;(async()=>{
  try{
    createStore(original).save(fixture)
    await launch(profile)
    await enter()
    for(const k of ['书架','备份','缓存'])await button('更改'+k+'位置')
    await p.locator('.loc-changed').nth(2).waitFor()
    assert.equal(await p.locator('.loc-changed').count(),3)
    await screenshot('locations-choice')
    await migrate()
    assert.equal(current(lib),draft)
    assert.equal(current(original),draft)
    assert.equal(fs.existsSync(path.join(profile,'locations.json')),true)
    assert.equal(await app.evaluate(({app})=>app.getPath('sessionData')),profile)
    await button('清理缓存')
    await p.locator('.loc-pane [role=status]').filter({hasText:'已清理'}).waitFor()
    await button('备份与恢复')
    assert.ok((await p.locator('.mj-pref-path').innerText()).includes(lib))
    await p.keyboard.press('Escape')
    await p.locator('.cm-content').click()
    await p.keyboard.press('Control+End')
    await p.keyboard.insertText(edited)
    await p.keyboard.press('Control+s')
    await p.locator('.saveState').filter({hasText:'已自动保存'}).waitFor()
    assert.equal(current(lib),draft+edited)
    assert.equal(current(original),draft)
    assert.equal(createStore(lib,{folder:backups}).restore('previous.json').books[0].volumes[0].chapters[0].text,draft)
    await close()
    console.log('PASS migrated library + backups and cleared only the HTTP cache')
    await launch(cache)
    assert.equal(await p.locator('.cm-content').textContent(),draft+edited)
    await enter()
    await screenshot('locations')
    await button('恢复默认位置')
    await migrate()
    await p.keyboard.press('Escape')
    await close()
    assert.equal(current(lib),draft+edited)
    assert.equal(current(original),draft+edited)
    await launch(profile)
    assert.equal(await p.locator('.cm-content').textContent(),draft+edited)
    const info=await p.evaluate(()=>window.zheye.locationStatus())
    assert.equal(info.pendingRestart,false)
    assert.deepEqual(info.paths,info.defaults)
    assert.deepEqual(errors,[])
    await close()
    console.log('PASS sessionData switch, reopen latest manuscript and restore defaults')
  }catch(e){
    console.error(errors)
    if(p&&!p.isClosed())await screenshot('locations-error').catch(()=>{})
    throw e
  }finally{
    if(app)await app.close()
    if(fs.realpathSync(root)===root&&path.dirname(root)===check&&/^locations-[a-zA-Z0-9]+$/.test(path.basename(root))){
      fs.rmSync(root,{recursive:true,maxRetries:6,retryDelay:180})
    }
  }
})().catch(e=>{console.error(e);process.exitCode=1})
