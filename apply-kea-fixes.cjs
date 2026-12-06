const fs = require('node:fs')
const updates = new Map()
for (const section of fs.readFileSync('KEA-live-fixes.patch', 'utf8').replace(/\r\n/g, '\n').split(/^diff --git /m).slice(1)) {
  const file = section.match(/^\+\+\+ b\/(.+)$/m)?.[1]
  if (!['index.html', 'src/main.js', 'public/_headers'].includes(file) || updates.has(file)) throw Error('Unexpected patch file: ' + file)
  const isNew = /^--- \/dev\/null$/m.test(section)
  if (isNew && fs.existsSync(file)) throw Error(file + ' already exists')
  let source = isNew ? '' : fs.readFileSync(file, 'utf8')
  const hunks = section.split(/^@@ .* @@[^\n]*\n/m).slice(1)
  if (!hunks.length) throw Error('No changes found for ' + file)
  for (const hunk of hunks) {
    const lines = hunk.split('\n').filter(line => /^[ +\-]/.test(line))
    const old = lines.filter(line => line[0] !== '+').map(line => line.slice(1)).join('\n')
    const next = lines.filter(line => line[0] !== '-').map(line => line.slice(1)).join('\n')
    if (isNew) {
      if (old || hunks.length !== 1) throw Error('Invalid new file: ' + file)
      source = next + '\n'
    } else {
      const at = source.indexOf(old)
      if (!old || at < 0 || at !== source.lastIndexOf(old)) throw Error('Patch does not match ' + file)
      source = source.slice(0, at) + next + source.slice(at + old.length)
    }
  }
  updates.set(file, source)
}
if (updates.size !== 3) throw Error('Expected changes for three files')
for (const [file, source] of updates) fs.writeFileSync(file, source)
console.log('Updated:', [...updates.keys()].join(', '))
