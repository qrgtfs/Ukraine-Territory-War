// Recover files extracted without paths. Never replace an existing file.
const fs = require('node:fs')
const path = require('node:path')
const groups = {
  src: ['check.js','game.js','server.js','storage.js','tiktok.js'],
  public: ['regions.js','map.json','app.js','style.css','icon.svg','index.html'],
  'public/fonts': ['barlow-condensed-latin-800-italic.woff2','manrope-latin-wght-normal.woff2','manrope-cyrillic-wght-normal.woff2','Manrope.txt','Barlow.txt'],
  test: ['game.test.js','server.test.js']
}
const missing = []
for (const [folder, names] of Object.entries(groups)) {
  for (const name of names) {
    const target = path.join(__dirname,folder,name)
    if (fs.existsSync(target)) continue
    const flat = path.join(__dirname,name)
    if (fs.existsSync(flat)) {
      fs.mkdirSync(path.dirname(target),{recursive:true})
      fs.copyFileSync(flat,target,fs.constants.COPYFILE_EXCL)
      console.log('Restored '+folder+'/'+name)
    } else if (folder!=='test' && !name.endsWith('.txt')) missing.push(folder+'/'+name)
  }
}
if(missing.length) {
  console.error('Missing files: '+missing.join(', ')+'\nUse Extract All on the full ZIP in a new folder.')
  process.exitCode=1
}
