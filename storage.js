import fs from 'node:fs'
import path from 'node:path'
import { defaults, settings, newStats } from './game.js'

export function storage(dir) {
  fs.mkdirSync(dir,{recursive:true})
  const file=path.join(dir,'game.json')
  function save(data) {
    fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,2),{flush:true})
    fs.renameSync(file+'.tmp',file)
  }
  if(!fs.existsSync(file)) save({config:defaults,stats:newStats()})
  const data=JSON.parse(fs.readFileSync(file,'utf8'))
  settings(data.config)
  if(!Array.isArray(data.stats?.history) || !data.stats.regions ||
     !Number.isSafeInteger(data.stats.completed) || !Number.isSafeInteger(data.stats.total))
    throw Error('Invalid stats in '+file)
  return {data,save}
}
