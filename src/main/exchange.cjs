'use strict'
const tags=['人物','地点','世界观','伏笔','灵感']
const headings=['分类','名称','别名','内容','埋设章','预计回收章','实际回收章']
const clean=s=>String(s??'').replace(/\r\n?/g,'\n')
function cells(text){
  const rows=[]
  let quoted=false,buf='',row=[]
  for(let i=0;i<text.length;i++){
    let c=text[i]
    if(quoted&&c==='"'&&text[i+1]==='"'){buf+='"';i++}
    else if(c==='"'&&(quoted||buf===''))quoted=!quoted
    else if(!quoted&&(c===','||c==='\n')){
      row.push(buf);buf=''
      if(c==='\n'){rows.push(row);row=[]}
    }else buf+=c
  }
  if(quoted)throw Error('CSV 文件存在未闭合的双引号。')
  if(row.length||buf)rows.push([...row,buf])
  return rows
}
function standard(row){
  const [category,title,aliases,text,plant,due,payoff]=row.map(clean)
  if(!title?.trim())return
  return {kind:tags.includes(category?.trim())?category.trim():'灵感',title:title.trim(),text:text||'',
    aliases:(aliases||'').split(/[，、,;；|]/).map(s=>s.trim()).filter(Boolean),plant,due,payoff}
}
function parseNotes(raw,format){
  const text=clean(raw).replace(/^\uFEFF/,'')
  if(format==='csv'){
    const [fields,...data]=cells(text)
    const keys=[['分类','类型','kind','type'],['名称','标题','姓名','人物','名字','title','name'],['别名','昵称','aliases'],['内容','描述','正文','详情','人物介绍','text','content','description'],['埋设章'],['预计回收章'],['实际回收章']]
    const columns=keys.map(options=>fields?.findIndex(f=>options.includes(f.trim().toLowerCase()))??-1)
    if(columns[1]<0)throw Error('CSV 第一行需要「名称」列。可另设分类、别名、内容、埋设章、预计回收章、实际回收章。')
    return data.map(row=>{
      const values=columns.map(i=>clean(row[i]).replace(/^'(?=[ \t]*[=+@-])/,''))
      const more=row.map((c,i)=>c&&!columns.includes(i)?(fields[i]||'备注')+' · '+c:'').filter(Boolean)
      values[3]=[values[3],...more].filter(Boolean).join('\n')
      return standard(values)
    }).filter(Boolean)
  }
  const split=text.split(/(?=^##[ \t]+)/m)
  return split.flatMap((section,i)=>{
    const match=section.match(/^##[ \t]+(?:【(.+?)】[ \t]*)?(.+?) *\n?$/m)
    if(!match)return []
    const rows=section.slice(match.index+match[0].length).replace(/^\n/,'').split('\n')
    const fields=[match[1]||'灵感',match[2],'','','','','']
    while(rows.length&&/^> (别名|埋设章|预计回收章|实际回收章)：/.test(rows[0])){
      const line=rows.shift(),idx=line.indexOf('：')
      fields[headings.indexOf(line.slice(2,idx))]=line.slice(idx+1)
    }
    fields[3]=rows.join('\n').replace(/^\n/,'').replace(/\n\n$/,'').replace(/^\\(?=\\*##[ \t])/gm,'')
    return [standard(fields)]
  }).filter(Boolean)
}
function encodeNotes(notes,format){
  const data=notes.map(n=>[n.kind,n.title,(n.aliases||[]).join('、'),n.text,n.plant,n.due,n.payoff].map(clean))
  if(format==='csv'){
    const quote=s=>'"'+s.replace(/^(?=[ \t]*[=+@-])/,"'").replace(/"/g,'""')+'"'
    return Buffer.from('\uFEFF'+[headings,...data].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n')
  }
  if(format!=='md')throw Error('不支持的格式。')
  return Buffer.from('# 设定库\n\n'+data.map(r=>{
    const meta=[2,4,5,6].map(i=>r[i]?'> '+headings[i]+'：'+r[i]+'\n':'').join('')
    return '## 【'+r[0]+'】'+r[1]+'\n'+meta+'\n'+r[3].replace(/^(?=\\*##[ \t])/gm,'\\')+'\n\n'
  }).join(''))
}
module.exports={encodeNotes,parseNotes}
