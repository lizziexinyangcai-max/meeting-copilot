// Maintainer-only: regenerate the public, offline seed from the licensed fields.
import { readFile,writeFile } from 'node:fs/promises'
import { fromWatch,awCredit,awLicence } from '../src/shared/aw-index.ts'
const snapshot=fromWatch(JSON.parse(await readFile(process.argv[2],'utf8')))
const content=[
  '// ArtificialWatch Bench Index, '+snapshot.generatedAt.slice(0,10)+'. ArtificialWatch. '+awCredit,
  '// CC BY 4.0 '+awLicence+' — AA percentiles only, filtered and sorted.',
  'export const bundledIndex={',
  '  generatedAt:'+JSON.stringify(snapshot.generatedAt)+',asOf:'+JSON.stringify(snapshot.asOf)+',',
  '  models:[',
  ...snapshot.models.map(row=>'    '+JSON.stringify(row)+','),
  '  ]',
  '}',
].join('\n')
await writeFile('src/shared/aw-snapshot.ts',content+'\n')
console.log('公开模型百分位',snapshot.models.length,snapshot.generatedAt)
