'use strict'
const {app,BrowserWindow,ipcMain,dialog,safeStorage,shell,Menu,session,Tray,nativeImage}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const {fileURLToPath}=require('node:url')
const {createLocations}=require('./locations.cjs')
const {createLan}=require('./lan.cjs')
const {createCloud}=require('./cloud.cjs')
const {decode,parseManuscript,exportManuscript}=require('./manuscript.cjs')
const {createConnections}=require('./connections.cjs')
app.setName('折页行舟')
app.setAppUserModelId('cn.zheye.writer')
if(!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData',path.join(app.getPath('appData'),'ZheyeWriter'))
const profile=app.getPath('userData')
const {scanLink}=require('./manuscript-link.cjs')
const page=path.join(__dirname,'../../dist/index.html')
let win,controller,cloud,connections,lan,loaded=false
const locations=createLocations({app,dialog,shell,session,handle,window:()=>win,cloudFolder:()=>cloud?.folder()||''})
function trusted(event){
  return event.sender===win?.webContents && event.senderFrame===win.webContents.mainFrame &&
    fileURLToPath(event.senderFrame.url)===page
}
function handle(name,fn){
  ipcMain.handle(name,async (e,...args)=>{
    try{
      if(!trusted(e))throw Error('请从折页行舟窗口操作。')
      return {ok:true,data:await fn(...args)}
    } catch(e){return {ok:false,error:e.message||'操作失败。'}}
  })
}
handle('boot',()=>{
  const state=locations.store().load()
  loaded=true
  cloud.start()
  return {state,dir:locations.paths().library,manuscriptEnabled:fs.existsSync(path.join(profile,'manuscript-link.json')),...connections.boot(),cloud:cloud.status(),maximized:win.isMaximized()}
})
function save(state){
  if(!loaded)throw Error('书架尚未读取。')
  const result=locations.store().save(state)
  cloud.localChanged()
  return result
}
handle('save',save)
handle('manuscriptCheck',last=>scanLink(profile,last))
ipcMain.on('flush',(event,state)=>{
  try{
    if(!trusted(event))throw Error('没有访问权限')
    save(state)
    event.returnValue=true
  }catch{event.returnValue=false}
})
handle('backups',()=>locations.store().backups())
handle('restore',name=>locations.store().restore(name))
handle('openData',async()=>{const r=await shell.openPath(locations.paths().library);if(r)throw Error(r)})
handle('importText',async()=>{
  const choice=await dialog.showOpenDialog(win,{title:'导入小说或大纲',filters:[{name:'文本和 Markdown',extensions:['txt','md','markdown']}],properties:['openFile','multiSelections']})
  if(choice.canceled)return null
  const result=[]
  let total=0
  for(const file of choice.filePaths){
    total+=fs.statSync(file).size
    if(total>40*1024*1024)throw Error('本次导入超过 40 MB，请分批导入。')
    const raw=decode(fs.readFileSync(file))
    result.push({name:path.basename(file),raw,book:parseManuscript(raw,path.basename(file))})
  }
  return result
})
const {encodeNotes,parseNotes}=require('./exchange.cjs')
handle('saveProject',async book=>{
  const bytes=require('./project.cjs').serializeBook(book)
  const title=book.title.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,90)||'折页行舟'
  const choice=await dialog.showSaveDialog(win,{title:'导出整书',defaultPath:title+'.zheye',filters:[{name:'折页行舟作品',extensions:['zheye']}]})
  if(choice.canceled)return null
  if(!/\.zheye$/i.test(choice.filePath))throw Error('文件名须以 .zheye 结尾。')
  return writeOutput(choice.filePath,bytes)
})
handle('readProject',async()=>{
  const choice=await dialog.showOpenDialog(win,{title:'选择整书备份',filters:[{name:'折页行舟作品',extensions:['zheye']}],properties:['openFile']})
  if(choice.canceled)return null
  const file=choice.filePaths[0],s=fs.statSync(file)
  if(!/\.zheye$/i.test(file)||!s.isFile()||s.size>128*1024*1024)throw Error('请选择不超过 128 MB 的 .zheye 文件。')
  return require('./project.cjs').readBook(fs.readFileSync(file))
})
handle('importNotes',async()=>{
  const choice=await dialog.showOpenDialog(win,{title:'导入设定',filters:[{name:'设定表格或 Markdown',extensions:['csv','md','markdown']}],properties:['openFile','multiSelections']})
  if(choice.canceled)return null
  let bytes=0
  return choice.filePaths.flatMap(file=>{
    bytes+=fs.statSync(file).size
    if(bytes>12*1024*1024)throw Error('设定超过 12 MB，请分批导入。')
    const raw=decode(fs.readFileSync(file))
    const csv=/\.csv$/i.test(file)
    const notes=parseNotes(raw,csv?'csv':'md')
    return notes.length||csv?notes:[{kind:'灵感',title:path.parse(file).name,text:raw,aliases:[]}]
  })
})
handle('exportNotes',async(notes,format)=>{
  const buf=encodeNotes(notes,format)
  const choice=await dialog.showSaveDialog(win,{title:'导出设定',defaultPath:'设定库.'+format,filters:[{name:'设定库',extensions:[format]}]})
  if(choice.canceled)return null
  return writeOutput(choice.filePath,buf)
})
handle('exportBook',async (book,format)=>{
  if(!['txt','md','docx','epub','pdf'].includes(format))throw Error('不支持这种格式。')
  const title=(book.fileName||book.title).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100)||'未命名作品'
  const choice=await dialog.showSaveDialog(win,{title:'导出书稿',defaultPath:title+'.'+format,
    filters:[{name:({txt:'纯文本',md:'Markdown',docx:'Word 文档',epub:'EPUB 电子书',pdf:'PDF 样稿'})[format],extensions:[format]}]})
  if(choice.canceled)return null
  const bytes=await (format==='pdf'?require('./pdf.cjs').makePdf(book):format==='epub'?require('./epub.cjs').makeEpub(book):exportManuscript(book,format))
  return writeOutput(choice.filePath,bytes)
})
function writeOutput(target,bytes){
  const temp=target+'.'+Date.now()+'.tmp'
  try{ fs.writeFileSync(temp,bytes,{flag:'wx',flush:true});fs.renameSync(temp,target) }
  catch(e){try{fs.unlinkSync(temp)}catch{}throw e}
  return target
}
handle('ask',async ({connectionId,model,messages,thinking})=>{
  if(controller)throw Error('请先停止正在进行的请求。')
  controller=new AbortController()
  try{return await connections.generate({connectionId,model,messages,thinking:!!thinking,signal:controller.signal,
    onDelta:value=>{ if(win&&!win.isDestroyed())win.webContents.send('delta',value) }})}
  finally{controller=null}
})
handle('cancel',()=>controller?.abort())
handle('platform',()=>shell.openExternal('https://platform.deepseek.com/api_keys'))
function restoreWindow(){
  if(!win||win.isDestroyed())return
  if(!win.isVisible())win.setSkipTaskbar(false)
  if(win.isMinimized())win.restore()
  if(!win.isVisible())win.show()
  if(!win.isFocused())win.focus()
}
// Keep a single native icon and its menu for the whole window lifetime. A second
// click must still land on our icon after the first click shows the window.
function ensureTray(){
  if(win.zheyeTray&&!win.zheyeTray.icon.isDestroyed())return true
  let icon
  try{
    const image=nativeImage.createFromPath(path.join(__dirname,'../../assets/logo.png'))
    if(image.isEmpty())throw Error('missing icon')
    icon=new Tray(image.resize({width:32,height:32,quality:'best'}))
    icon.setToolTip('折页行舟 · 点击打开，右键查看菜单')
    const menu=Menu.buildFromTemplate([
      {label:'打开折页行舟',click:restoreWindow},
      {type:'separator'},
      {label:'退出折页行舟',click:()=>win?.close()}
    ])
    icon.setContextMenu(menu)
    icon.on('click',restoreWindow)
    icon.on('double-click',restoreWindow)
    win.zheyeTray={icon,menu}
    return true
  }catch{
    if(icon&&!icon.isDestroyed())icon.destroy()
    return false
  }
}
function hideInTray(){
  if(!ensureTray())throw Error('系统托盘图标创建失败，写作窗口已保留。')
  try{
    win.setSkipTaskbar(true)
    win.hide()
  }catch{
    win.setSkipTaskbar(false)
    restoreWindow()
    throw Error('无法隐藏到系统托盘，写作窗口已保留。')
  }
}
handle('windowOp',cmd=>{
  if(cmd==='minimize')win.minimize()
  if(cmd==='tray')hideInTray()
  if(cmd==='maximize')win.isMaximized()?win.unmaximize():win.maximize()
  if(cmd==='close')win.close()
})
function show(){
  connections=createConnections({dir:profile,safeStorage,handle})
  cloud=createCloud({dir:profile,safeStorage,handle,dialog,window:()=>win,locations,notify:status=>{
    if(win&&!win.isDestroyed())win.webContents.send('cloudUpdate',status)
  }})
  lan=createLan({handle,notify:state=>{
    if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('lanUpdate',state)
  }})
  Menu.setApplicationMenu(null)
  const {width,height}=require('electron').screen.getPrimaryDisplay().workAreaSize
  win=new BrowserWindow({width:Math.min(1500,width),height:Math.min(960,height),minWidth:960,minHeight:620,frame:false,show:false,
    icon:path.join(__dirname,'../../assets/logo.png'),backgroundColor:'#fafbf9',title:'折页行舟',
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,spellcheck:false}})
  // Pairing is foreground-only. Closing, hiding or reloading the UI revokes the session.
  win.on('hide',()=>lan.close())
  win.on('minimize',()=>lan.close())
  win.webContents.on('render-process-gone',()=>lan.close())
  win.webContents.on('did-start-loading',()=>lan.close())
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.session.setPermissionRequestHandler((wc,permission,callback)=>callback(false))
  win.webContents.on('context-menu',(_,params)=>{
    if(params.isEditable||params.selectionText)Menu.buildFromTemplate([
      {label:'剪切',role:'cut',enabled:params.editFlags.canCut},{label:'复制',role:'copy',enabled:params.editFlags.canCopy},
      {label:'粘贴',role:'paste',enabled:params.editFlags.canPaste},{type:'separator'},{label:'全选',role:'selectAll'}
    ]).popup({window:win})
  })
  win.on('maximize',()=>win.webContents.send('maximize',true))
  win.on('unmaximize',()=>win.webContents.send('maximize',false))
  win.webContents.on('will-prevent-unload',event=>{
    restoreWindow()
    const result=dialog.showMessageBoxSync(win,{type:'warning',title:'折页行舟',message:'书稿保存失败，仍然退出吗？',detail:'建议先留在编辑器中，导出最新书稿。',buttons:['留在编辑器','放弃未保存的内容并退出'],defaultId:0,cancelId:0})
    if(result===1)event.preventDefault()
  })
  win.once('ready-to-show',()=>win.show())
  win.on('closed',()=>{
    const icon=win.zheyeTray?.icon
    if(icon&&!icon.isDestroyed())icon.destroy()
    controller?.abort();lan.close();cloud.close();win=null
  })
  ensureTray()
  win.loadFile(page)
}
if(!app.requestSingleInstanceLock())app.quit()
else{
  app.on('second-instance',restoreWindow)
  app.whenReady().then(show)
  app.on('window-all-closed',()=>app.quit())
}
