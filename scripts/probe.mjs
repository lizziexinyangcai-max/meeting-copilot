import { execFileSync } from 'node:child_process'
execFileSync(process.execPath, ['scripts/package.mjs', '--probe', '--open', ...process.argv.slice(2)], {stdio:'inherit'})
