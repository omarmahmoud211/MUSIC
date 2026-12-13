// Runs every screen check in this folder (the files named *_screens.mjs), one
// after the other, in a hidden browser.
//
//   npm run screens:check                       against http://localhost:5173 (run "npm run dev" first)
//   npm run screens:check -- <address>          against another copy, such as the live site
//   npm run screens:check -- <address> admin    only the checks whose file name contains "admin"

import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const [address = 'http://localhost:5173', only = ''] = process.argv.slice(2)

const files = readdirSync(here)
  .filter((name) => name.endsWith('_screens.mjs') && name.includes(only))
  .sort()
if (files.length === 0) {
  console.error(`No screen check matches "${only}".`)
  process.exit(1)
}

const failed = []
for (const name of files) {
  console.log(`\n=== ${name} ===`)
  const run = spawnSync(process.execPath, [join(here, name), address], { stdio: 'inherit' })
  if (run.status !== 0) failed.push(name)
}

console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : `\nAll ${files.length} screen checks passed.`)
process.exit(failed.length ? 1 : 0)
