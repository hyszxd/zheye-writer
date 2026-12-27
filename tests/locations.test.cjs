'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')
const {createLocations} = require('../src/main/locations.cjs')
const {createStore} = require('../src/main/store.cjs')

const draft = (text='照明灯灭了。')=>({
  version:1,active:'book1',prefs:{dark:false},books:[{id:'book1',title:'长夜',active:'ch1',outline:'路线',
    volumes:[{id:'v',title:'正文',chapters:[{id:'ch1',title:'第一章',text}]}]}]
})
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'zheye-paths-'))
  t.after(()=>{if(path.dirname(root)===os.tmpdir()&&path.basename(root).startsWith('zheye-paths-'))fs.rmSync(root,{recursive:true,force:true})})
  const profile=path.join(root,'user'),target=path.join(root,'磁盘 D')
  const original=path.join(profile,'library')
  createStore(original).save(draft())
  fs.mkdirSync(target)
  const open=({chosen=target,cloud=''}={})=>{
    const api={},session={cache:17121,path:profile,defaultSession:{
      async clearCache(){session.cache=0},
      async getCacheSize(){return session.cache}
    }}
    const app={getPath:()=>profile,setPath:(key,v)=>{assert.equal(key,'sessionData');session.path=v}}
    const dialog={showOpenDialog:async()=>({canceled:!chosen,filePaths:[chosen]})}
    const loc=createLocations({app,session,window:()=>true,shell:{openPath:async()=>''},dialog,
      cloudFolder:()=>cloud,handle:(k,fn)=>{api[k]=fn}})
    return {api,loc,session}
  }
  return {profile,original,root,open,target}
}
async function choose(api,keys=['library','backups','cache']){
  const result=(await api.locationStatus()).paths
  for(const key of keys)result[key]=await api.locationPick(key)
  return result
}
test('three sibling directories, retained original, backup counts, cache relaunch and return to defaults',async t=>{
  const {open,target,profile,original}=setup(t)
  const {api,loc,session}=open({cloud:path.join(target,'cloud')})
  const start=await api.locationStatus()
  assert.equal(start.cacheSize,17121)
  const next=await choose(api)
  const applied=await api.locationApply(next)
  assert.ok(applied.pendingRestart)
  assert.deepEqual(applied.paths,next)
  assert.equal(applied.backupCount,start.backupCount)
  assert.equal(session.path,profile)
  assert.deepEqual(loc.store().load(),draft())
  assert.doesNotThrow(()=>loc.checkCloudFolder(path.join(target,'newcloud')))
  assert.throws(()=>loc.checkCloudFolder(next.cache),/重叠/)
  const running=open()
  assert.equal(running.session.path,next.cache)
  assert.equal((await running.api.locationStatus()).pendingRestart,false)
  assert.equal((await running.api.locationClearCache()).cacheSize,0)
  assert.equal(running.loc.store().save(draft('另一个版本')).warning,'')
  assert.deepEqual(createStore(original).load(),draft())
  assert.deepEqual(running.loc.store().restore('previous.json'),draft())
  const returned=await running.api.locationApply(start.paths)
  assert.ok(returned.pendingRestart)
  assert.deepEqual(createStore(original).load(),draft('另一个版本'))
  assert.deepEqual(createStore(next.library).load(),draft('另一个版本'))
  assert.equal(open().session.path,profile)
  const retained=fs.readdirSync(original).find(n=>n.startsWith('迁移前留存-'))
  assert.ok(retained)
  assert.deepEqual(createStore(path.join(original,retained)).load(),draft())
})
test('missing backup drive cannot block primary; explicit reset keeps local data',async t=>{
  const {open,target}=setup(t)
  const {api}=open()
  const next=await choose(api,['backups'])
  await api.locationApply(next)
  fs.renameSync(next.backups,path.join(target,'offline'))
  const other=open()
  assert.deepEqual(other.loc.store().load(),draft())
  assert.match(other.loc.store().save(draft('继续写')).warning,/备份未完成/)
  assert.equal(fs.existsSync(next.backups),false)
  const status=await other.api.locationStatus()
  assert.ok(status.backupWarning)
  await assert.rejects(other.api.locationApply(status.defaults),/原备份目录/)
  await other.api.locationApply({...status.defaults,allowMissingBackups:true})
  assert.deepEqual(other.loc.store().load(),draft('继续写'))
  assert.deepEqual(other.loc.store().restore('previous.json'),draft('继续写'))
})
test('disconnected library cannot initialize a blank book; deliberate relinking reuses original',async t=>{
  const {open,target}=setup(t)
  const {api}=open()
  const next=await choose(api,['library'])
  await api.locationApply(next)
  const moved=path.join(target,'找回书架')
  fs.renameSync(next.library,moved)
  const {loc,api:rescue}=open({chosen:moved})
  assert.throws(()=>loc.store().load(),/原书架/)
  assert.throws(()=>loc.store().save(draft('空')),/原书架/)
  assert.equal(fs.existsSync(next.library),false)
  assert.equal(await rescue.locationRecover(),true)
  assert.deepEqual(loc.store().load(),draft())
  assert.deepEqual(open().loc.store().load(),draft())
})
test('unrecognized destination, nested directories and cloud conflicts fail closed',async t=>{
  const {open,profile,target,original}=setup(t)
  const {api,loc}=open()
  const next=await choose(api)
  fs.mkdirSync(next.library)
  fs.writeFileSync(path.join(next.library,'library.json'),'outside')
  await assert.rejects(api.locationApply(next),/已有其他内容/)
  assert.equal(fs.readFileSync(path.join(next.library,'library.json'),'utf8'),'outside')
  assert.equal(loc.paths().library,original)
  await assert.rejects(api.locationApply({...next,library:path.join(target,'unselected')}),/请使用/)
  const unsafe=open({chosen:profile})
  await assert.rejects(unsafe.api.locationApply(await choose(unsafe.api,['cache'])),/应用数据目录/)
  const cloud=open({cloud:path.join(next.cache,'archive')})
  await assert.rejects(cloud.api.locationApply(await choose(cloud.api,['cache'])),/云同步目录/)
  assert.deepEqual(open().loc.store().load(),draft())
})
test('failed commit keeps the previous source active even across a restart',async t=>{
  const {profile,open}=setup(t)
  const {api,loc}=open()
  const start=loc.paths(),next=await choose(api)
  const rename=fs.renameSync
  t.mock.method(fs,'renameSync',(a,b)=>{
    if(b===path.join(profile,'locations.json')&&fs.existsSync(b))throw Error('配置只读')
    rename(a,b)
  })
  await assert.rejects(api.locationApply(next),/配置只读/)
  assert.deepEqual(loc.paths(),start)
  assert.deepEqual(open().loc.paths(),start)
  assert.deepEqual(loc.store().load(),draft())
})
test('denied backup-directory access on launch cannot prevent reading the local book',async t=>{
  const {open}=setup(t)
  const {api}=open()
  const next=await choose(api,['backups'])
  await api.locationApply(next)
  const lstat=fs.lstatSync
  t.mock.method(fs,'lstatSync',(p,...args)=>{
    if(p===next.backups)throw Object.assign(Error('模拟磁盘拒绝访问'),{code:'EACCES'})
    return lstat(p,...args)
  })
  const again=open()
  assert.deepEqual(again.loc.store().load(),draft())
  assert.ok((await again.api.locationStatus()).backupWarning)
  assert.ok(again.loc.store().save(draft('本地继续保存')).warning)
  assert.deepEqual(again.loc.store().load(),draft('本地继续保存'))
})
test('an interrupted migration can safely resume into its own marked destination',async t=>{
  const {open}=setup(t)
  const {api}=open()
  const next=await choose(api)
  const rename=fs.renameSync
  const denial=t.mock.method(fs,'renameSync',(a,b)=>{
    if(b===path.join(next.library,'library.json'))throw Error('模拟目标盘空间不足')
    return rename(a,b)
  })
  await assert.rejects(api.locationApply(next),/目标盘空间不足/)
  denial.mock.restore()
  const second=open()
  await second.api.locationApply(await choose(second.api))
  assert.deepEqual(second.loc.paths(),next)
  assert.deepEqual(second.loc.store().load(),draft())
})
test('missing cache drive uses default session data, client can restore defaults',async t=>{
  const {open,target,profile}=setup(t)
  const {api}=open()
  const next=await choose(api,['cache'])
  await api.locationApply(next)
  fs.renameSync(next.cache,path.join(target,'离线缓存'))
  const reopened=open()
  assert.equal(reopened.session.path,profile)
  const status=await reopened.api.locationStatus()
  assert.ok(status.cacheWarning)
  assert.equal((await reopened.api.locationApply(status.defaults)).pendingRestart,false)
})
test('corrupt paths config fails closed with a path to recovery',async t=>{
  const {profile,open,original}=setup(t)
  fs.writeFileSync(path.join(profile,'locations.json'),'{oops')
  const {loc,api}=open({chosen:original})
  assert.throws(()=>loc.store().load(),/重新连接/)
  assert.throws(()=>loc.store().save(draft('不应写入')),/重新连接/)
  assert.equal(await api.locationRecover(),true)
  assert.deepEqual(open().loc.store().load(),draft())
})
