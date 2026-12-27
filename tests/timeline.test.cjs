const test=require('node:test')
const assert=require('node:assert/strict')
const {getTrack,stateAt,record,moveTo,checkpoint,withOutline,outlineDoc}=require('../src/ui/timeline.mjs')
function fresh(){return {title:'夜航',text:'海',summary:'',history:[]}}
test('adjacent edits group, pauses/changes/snapshots seal a step, undo/redo on disk',()=>{
 let doc=fresh()
 for(const [now,text] of ['海上','海上有','海上有雾'].entries())record(doc,{text},{now,group:'typing'})
 assert.equal(getTrack(doc).steps.length,1)
 checkpoint(doc,'原稿')
 record(doc,{text:'海上有雾。'},{group:'typing',now:10})
 record(doc,{title:'雾'},{group:'title',now:11})
 record(doc,{summary:'出海'},{group:'summary',now:12})
 assert.equal(getTrack(doc).steps.length,4)
 moveTo(doc,1)
 assert.deepEqual(stateAt(doc,1),{text:'海上有雾',title:'夜航',summary:''})
 doc=JSON.parse(JSON.stringify(doc))
 moveTo(doc,4)
 assert.deepEqual(stateAt(doc,4),{text:'海上有雾。',title:'雾',summary:'出海'})
 moveTo(doc,0)
 assert.equal(doc.text,'海')
 record(doc,{text:'旧船'},{group:'typing',now:15})
 assert.equal(doc.history[0].text,'海上有雾。')
 assert.equal(doc.history[0].summary,'出海')
 assert.equal(getTrack(doc).steps.length,1)
})
test('120-step ring preserves the initial state of its oldest remaining edit',()=>{
 const doc=fresh()
 for(let i=1;i<=189;i++)record(doc,{text:'海风🥶'+i})
 assert.equal(getTrack(doc).steps.length,120)
 for(let n=0;n<=120;n++)assert.equal(stateAt(doc,n).text,'海风🥶'+(69+n))
 for(let i=0;i<32;i++)checkpoint(doc,'快照'+i,true)
 assert.equal(doc.history.length,25)
})
test('random Unicode, repeated newlines, multi-field restore and serialized history',()=>{
 const doc=fresh(),states=[stateAt(doc,0)]
 let seed=432
 const next=n=>{seed=seed*16807%2147483647;return Math.floor(n*seed/2147483647)}
 const text=()=>Array.from({length:next(80)},()=>Array.from('书稿🌛🌜，。✍️ \n')[next(10)]).join('')
 for(let i=0;i<100;i++){
   const val={text:text(),title:'章'+i,summary:text()}
   record(doc,val)
   states.push(val)
 }
 for(let t=0;t<350;t++){
   const i=next(states.length)
   moveTo(doc,i)
   assert.deepEqual(stateAt(doc,i),states[i])
 }
})
test('outline revision history is independent of chapter history',()=>{
 const b={outline:'梗概'}
 withOutline(b,o=>record(o,{text:'全书大纲'},{name:'导入'}))
 withOutline(b,o=>moveTo(o,0))
 assert.equal(b.outline,'梗概')
 assert.equal(stateAt(outlineDoc(b),1).text,'全书大纲')
})
