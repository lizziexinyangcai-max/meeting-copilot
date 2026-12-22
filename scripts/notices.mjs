import {readFile, readdir, writeFile} from 'node:fs/promises'
import {join} from 'node:path'

// Only include notice text from the locked production packages. Electron,
// Chromium and WebRTC also ship their original distribution notices.
export async function writeNotices(dest){
  const {packages}=JSON.parse(await readFile('package-lock.json','utf8'))
  const output=['Third-party notices · Meeting Copilot']
  for(const [folder,pkg] of Object.entries(packages)){
    if(!folder||pkg.dev||pkg.optional||folder.includes('sherpa-onnx'))continue
    const files=(await readdir(folder)).filter(f=>/^(license|licence|copying|notice)(\..*)?$/i.test(f))
    const paths=files.map(f=>join(folder,f))
    if(folder==='node_modules/@hyzyla/pdfium')paths.push(join(folder,'THIRD_PARTY_NOTICES.md'))
    // saxes v6 does not include its LICENSE in the npm archive.
    if(folder==='node_modules/saxes'&&pkg.version==='6.0.0')paths.push('scripts/saxes.LICENSE')
    if(!paths.length)throw Error('Missing dependency license for '+folder)
    output.push(folder.split('node_modules/').at(-1)+' '+pkg.version+' · '+pkg.license)
    for(const path of paths)output.push((await readFile(path,'utf8')).trim())
  }
  await writeFile(join(dest,'THIRD-PARTY-NOTICES.txt'),output.join('\n\n')+'\n')
}
