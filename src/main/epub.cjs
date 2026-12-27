'use strict'

const {randomUUID}=require('node:crypto')
const JSZip=require('jszip')

const xmlHeader='<?xml version="1.0" encoding="UTF-8"?>\n'
const escapes={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}
function escape(value){
  return String(value??'').replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,'\ufffd')
    .replace(/[&<>"']/g,c=>escapes[c])
}
function xhtml(title,body){
  return xmlHeader+'<!DOCTYPE html>\n'+
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN" lang="zh-CN">'+
    '<head><title>'+escape(title)+'</title><link rel="stylesheet" type="text/css" href="style.css"/></head>'+
    '<body>'+body+'</body></html>'
}
const css='body{font-family:serif;line-height:1.85;margin:5%;overflow-wrap:anywhere}'+
  'h1,h2{font-weight:bold;text-align:center;line-height:1.5;page-break-after:avoid}'+
  'h1{font-size:1.4em;margin:1.7em 0 1.5em}h2{font-size:1em;margin:1.4em 0 .6em}'+
  '.title{text-align:center;padding-top:20%}.title h1{font-size:1.8em;margin-bottom:1em}'+
  'p{margin:0 0 .32em;text-indent:2em;white-space:pre-wrap;orphans:2;widows:2}'+
  '.indented{ text-indent:0 }.gap{margin:0;height:.65em}'+
  'nav ol{padding-left:1.3em;list-style:none}nav li{margin:.45em 0}nav a{color:inherit;text-decoration:none}'

function bodyText(text){
  return text.split(/\r\n?|\n/).map(line=>{
    if(!line.trim())return '<p class="gap">&#160;</p>'
    return (/^\s/u.test(line)?'<p class="indented">':'<p>')+escape(line)+'</p>'
  }).join('\n')
}

async function makeEpub(book){
  const zip=new JSZip()
  const title=book.title||'未命名作品'
  const author=book.author||''
  const manifest=['<item id="css" href="style.css" media-type="text/css"/>']
  const spine=[],toc=[]
  function file(name,content){zip.file(name,content,{createFolders:false})}
  function page(id,label,body,nav=false){
    const href=id+'.xhtml'
    file('EPUB/'+href,xhtml(label,body))
    manifest.push('<item id="'+id+'" href="'+href+'" media-type="application/xhtml+xml"'+(nav?' properties="nav"':'')+'/>')
    if(!nav)spine.push('<itemref idref="'+id+'"/>')
    return '<a href="'+href+'">'+escape(label)+'</a>'
  }
  // OCF requires this exact ASCII string as the first, uncompressed entry.
  zip.file('mimetype','application/epub+zip',{compression:'STORE'})
  file('META-INF/container.xml',xmlHeader+
    '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles>'+
    '<rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  file('EPUB/style.css',css)
  const bookTitle=/^《.*》$/.test(title)?title:'《'+title+'》'
  const cover=page('title',title,'<section epub:type="titlepage" class="title"><h1>'+escape(bookTitle)+'</h1>'+
    (author?'<div>'+escape(author)+' 著</div>':'')+'</section>')
  const showVolume=book.volumes.length>1||book.volumes[0]?.title!=='正文'
  let n=0
  for(const [vi,vol] of book.volumes.entries()){
    const entries=[]
    for(const [ci,ch] of vol.chapters.entries()){
      const label=ch.title||'未命名章节'
      const heading=showVolume&&ci===0?'<h2>'+escape(vol.title)+'</h2>':''
      const link=page('chapter'+(++n),label,'<section epub:type="chapter">'+heading+'<h1>'+escape(label)+
        '</h1>'+bodyText(ch.text)+'</section>')
      entries.push('<li>'+link+'</li>')
    }
    if(!showVolume)toc.push(...entries)
    else if(entries.length)toc.push('<li><span>'+escape(vol.title)+'</span><ol>'+entries.join('')+'</ol></li>')
    else toc.push('<li>'+page('volume'+vi,vol.title,'<h1>'+escape(vol.title)+'</h1>')+'</li>')
  }
  page('nav','目录','<nav epub:type="toc" id="toc"><h1>目录</h1><ol>'+
    (toc.length?toc.join('\n'):'<li>'+cover+'</li>')+'</ol></nav>',true)
  const modified=new Date().toISOString().replace(/\.\d{3}Z$/,'Z')
  file('EPUB/package.opf',xmlHeader+
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="zh-CN">'+
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'+
    '<dc:identifier id="pub-id">urn:uuid:'+randomUUID()+'</dc:identifier>'+
    '<dc:title>'+escape(title)+'</dc:title><dc:language>zh-CN</dc:language>'+
    (author?'<dc:creator>'+escape(author)+'</dc:creator>':'')+
    '<meta property="dcterms:modified">'+modified+'</meta></metadata>'+
    '<manifest>'+manifest.join('\n')+'</manifest><spine>'+spine.join('\n')+'</spine></package>')
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:6}})
}

module.exports={makeEpub}
