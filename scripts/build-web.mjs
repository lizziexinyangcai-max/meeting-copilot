import { build } from 'esbuild'
import { build as vite } from 'vite'
import { mkdir, rm } from 'node:fs/promises'

await rm('dist-web',{recursive:true,force:true})
await mkdir('dist-web',{recursive:true})
await Promise.all([
  vite({base:'./',plugins:[{name:'official-aa-frame',transformIndexHtml(html){
    return html.replace("connect-src 'self'", "connect-src 'self'; frame-src https://artificialanalysis.ai/leaderboards/models")
  }}],build:{outDir:'dist-web/ui'}}),
  build({entryPoints:['src/web/server.ts'],outfile:'dist-web/server.cjs',bundle:true,platform:'node',format:'cjs',target:'node24'}),
])
