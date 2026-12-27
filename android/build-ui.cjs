const fs=require('node:fs'),path=require('node:path'),esbuild=require('esbuild')
process.chdir(__dirname)
fs.mkdirSync('assets',{recursive:true})
const result=esbuild.buildSync({absWorkingDir:__dirname,entryPoints:['ui/index.jsx'],outfile:'assets/index.js',platform:'browser',format:'iife',target:'chrome91',metafile:true,bundle:true,charset:'utf8',minify:true,define:{'process.env.NODE_ENV':'"production"'},legalComments:'inline'})
fs.copyFileSync('ui/index.html','assets/index.html')
fs.copyFileSync('../assets/logo.png','assets/logo.png')
const pkgs=new Set()
for(const filename of Object.keys(result.metafile.inputs)){
  const matched=/node_modules\/([^/]+)/.exec(filename)
  if(matched)pkgs.add(matched[1])
}
const notices=['折页行舟 · Android\n自有代码采用 GPL-3.0-only。应用内 assets/licenses/ 包含完整 GPLv3 及 ZXing Core 的 Apache 2.0 许可和声明。']
for(const p of [...pkgs].sort()){
  const root=path.resolve('..','node_modules',p),meta=require(path.join(root,'package.json'))
  const file=fs.readdirSync(root).find(f=>/^licen[sc]e(\.md|\.txt)?$/i.test(f))
  if(!file)throw Error('License missing: '+p)
  notices.push(p+' '+meta.version+' · '+meta.license+'\n\n'+fs.readFileSync(path.join(root,file),'utf8'))
}
fs.writeFileSync('THIRD_PARTY_NOTICES.txt',notices.join('\n\n--------------------------------\n\n'))
console.log('Android assets built:',[...pkgs])
