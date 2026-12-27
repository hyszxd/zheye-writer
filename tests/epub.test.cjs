'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const JSZip=require('jszip')
const {makeEpub}=require('../src/main/epub.cjs')

const book={
  title:'岛 & 风',author:'阿<七>',outline:'绝密梗概',
  volumes:[
    {title:'第一卷 海上',chapters:[{title:'第一章 <夜>',text:'　　海面有光。\r\n\r\n<&>\u0001𠀀🌙',history:[{text:'绝密旧稿'}]}]},
    {title:'第二卷 归途',chapters:[{title:'第二章 归来',text:'尾声。'}]}
  ]
}
test('EPUB first local entry is the stored 20-byte mimetype, with no extra field',async()=>{
  const buf=await makeEpub(book)
  assert.ok(Buffer.isBuffer(buf))
  assert.equal(buf.readUInt32LE(0),0x04034b50)
  assert.equal(buf.readUInt16LE(8),0)
  assert.equal(buf.readUInt32LE(18),20)
  assert.equal(buf.readUInt16LE(26),8)
  assert.equal(buf.readUInt16LE(28),0)
  assert.equal(buf.toString('ascii',30,58),'mimetypeapplication/epub+zip')
})

test('EPUB metadata, volume navigation, spine, text safety and private material exclusion',async()=>{
  const zip=await JSZip.loadAsync(await makeEpub(book),{checkCRC32:true})
  const read=file=>zip.file(file).async('string')
  assert.match(await read('META-INF/container.xml'),/full-path="EPUB\/package.opf"/)
  const opf=await read('EPUB/package.opf')
  assert.match(opf,/<dc:title>岛 &amp; 风<\/dc:title>/)
  assert.match(opf,/<dc:creator>阿&lt;七&gt;<\/dc:creator>/)
  assert.match(opf,/properties="nav"/)
  assert.match(opf,/<dc:language>zh-CN/)
  assert.match(opf,/dcterms:modified">\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/)
  assert.deepEqual([...opf.matchAll(/idref="([^"]+)"/g)].map(m=>m[1]),['title','chapter1','chapter2'])
  const nav=await read('EPUB/nav.xhtml')
  assert.match(nav,/epub:type="toc"/)
  assert.match(nav,/第一卷 海上<\/span><ol><li><a href="chapter1.xhtml">第一章 &lt;夜&gt;/)
  assert.match(nav,/第二卷 归途<\/span><ol><li><a href="chapter2.xhtml">第二章 归来/)
  const chapter=await read('EPUB/chapter1.xhtml')
  assert.match(chapter,/class="indented">　　海面有光。/)
  assert.match(chapter,/class="gap"/)
  assert.match(chapter,/&lt;&amp;&gt;�𠀀🌙/)
  assert.match(await read('EPUB/chapter2.xhtml'),/尾声。/)
  for(const name of Object.keys(zip.files)){
    const data=await read(name)
    assert.doesNotMatch(data,/绝密/)
    for(const [,href] of data.matchAll(/href="([^"]+)"/g))assert.ok(zip.file('EPUB/'+href))
  }
})

test('single default volume and missing author add no empty labels',async()=>{
  const zip=await JSZip.loadAsync(await makeEpub({title:'夜灯',volumes:[{title:'正文',chapters:[{title:'第一章',text:''}]}]}))
  assert.doesNotMatch(await zip.file('EPUB/nav.xhtml').async('string'),/正文/)
  assert.doesNotMatch(await zip.file('EPUB/chapter1.xhtml').async('string'),/正文/)
  assert.doesNotMatch(await zip.file('EPUB/package.opf').async('string'),/<dc:creator>/)
})
