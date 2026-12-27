'use strict'
// Local opt-in, scoped to this Windows profile. The renderer cannot supply paths.
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {parseNotes}=require('./exchange.cjs')
const hash=s=>createHash('sha256').update(s).digest('hex')
const chapter=/^第([〇零一二三四五六七八九十百千万两\d]+)章(?:\s+.*)?\.md$/u
const cards=['折页行舟设定卡 正文事实.csv','折页行舟设定卡 作者底稿.csv']
const decode=data=>new TextDecoder('utf8',{fatal:true}).decode(data).replace(/\r\n?/g,'\n')
function scanLink(profile,last='',now=Date.now()){
  const config=path.join(profile,'manuscript-link.json')
  if(!fs.existsSync(config))return {disabled:true}
  const json=decode(fs.readFileSync(config))
  const {bookId,root,exclude=[]}=JSON.parse(json)
  if(!bookId||!path.isAbsolute(root)||!Array.isArray(exclude)||!fs.lstatSync(root).isDirectory())
    throw Error('请检查本地联动目录。')
  const files=[],warnings=[]
  let total=0
  function include(dir,name,type){
    const file=path.join(dir,name),s=fs.lstatSync(file,{throwIfNoEntry:false})
    if(!s)return
    if(!s.isFile()||s.size>12*1024*1024){warnings.push('已跳过异常文件 '+name);return}
    if((total+=s.size)>80*1024*1024)throw Error('联动目录超过 80 MB，请分开保存历史版本。')
    files.push({name,file,type,size:s.size,mtime:s.mtimeMs,ctime:s.ctimeMs})
  }
  const names=fs.readdirSync(root).filter(name=>!exclude.includes(name)).sort()
  for(const name of names)if(chapter.test(name))include(root,name,'chapter')
  const outline=names.filter(n=>/^全书大纲(?: v\d+(?:\.\d+)*)?\.md$/i.test(n))
    .sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).at(-1)
  if(outline)include(root,outline,'outline')
  include(root,'世界书.md','world')
  const dir=path.join(root,'世界书资料')
  if(fs.lstatSync(dir,{throwIfNoEntry:false})?.isDirectory())
    for(const n of cards)include(dir,n,'notes')
  const rev=hash(JSON.stringify([json,files,warnings]))
  if(last===rev)return null
  // Wait out temporary truncations and editor save/rename pairs.
  if(files.some(f=>now>=f.mtime&&now-f.mtime<1300))return null
  const data={bookId,root,rev,chapters:[],notes:[],warnings,world:'',outline:null}
  for(const f of files){
    const raw=decode(fs.readFileSync(f.file)),stat=fs.lstatSync(f.file)
    if(stat.mtimeMs!==f.mtime||stat.ctimeMs!==f.ctime||stat.size!==f.size||!stat.isFile())return null
    if(!raw.trim()){warnings.push('已跳过空文件 '+f.name);continue}
    if(f.type==='chapter'){
      const header=raw.match(/^#[ \t]+([^\n]+)\n+/)
      const title=header?.[1].trim()||path.basename(f.name,'.md')
      const text=raw.slice(header?.[0].length||0).replace(/\n+$/,'')
      if(!text.trim()||!chapter.test(title+'.md')){warnings.push('章节标题或正文不完整 '+f.name);continue}
      data.chapters.push({title,text,file:f.name})
    }else if(f.type==='world')data.world=raw
    else if(f.type==='outline')data.outline=raw.replace(/\n+$/,'')
    else data.notes.push(...parseNotes(raw,'csv'))
  }
  return data
}
module.exports={scanLink}
