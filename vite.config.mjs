export default {
  base:'./',
  build:{
    outDir:'dist', target:'chrome130',
    rollupOptions:{output:{manualChunks:{
      editor:['@codemirror/state','@codemirror/view','@codemirror/commands'],
      react:['react','react-dom']
    }}}
  }
}
