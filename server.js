import http from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, extname } from 'node:path'
import { spawn } from 'node:child_process'
import { Game, InputError } from './game.js'
import { storage } from './storage.js'
import { TikTokBridge } from './tiktok.js'
import fs from 'node:fs'

const files=['index.html','style.css','app.js','map.json','regions.js','icon.svg',
  'fonts/manrope-latin-wght-normal.woff2','fonts/manrope-cyrillic-wght-normal.woff2',
  'fonts/barlow-condensed-latin-800-italic.woff2']
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.woff2':'font/woff2','.json':'application/json','.svg':'image/svg+xml'}
const host='127.0.0.1'

export function createServer(directory) {
  const clients=new Set()
  const assets=new Map(files.map(f=>['/'+f,readFileSync(new URL('../public/'+f,import.meta.url))]))
  const disk=storage(directory)
  let warning=''
  const game=new Game(disk.data,data=>{
    try { disk.save(data); warning='' }
    catch(e) { console.error(e); warning='Не удалось записать data/game.json. Проверьте доступ к папке.' }
  })
  const liveFile=resolve(directory,'live.json')
  let liveSettings={handle:''}
  try { if(fs.existsSync(liveFile)) liveSettings=JSON.parse(fs.readFileSync(liveFile,'utf8')) } catch {}
  const bridge=new TikTokBridge(game,()=>broadcast())
  function state() {
    return {...game.view(),warning,live:bridge.view()}
  }
  function broadcast() {
    const line='data: '+JSON.stringify(state())+'\n\n'
    for(const client of clients) {
      if(client.writableLength>256*1024) client.destroy()
      else client.write(line)
    }
  }
  const server=http.createServer(async (req,res)=>{
    const expected=host+':'+server.address().port
    const url=req.url.split('?')[0]
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
    function send(code,body) {
      res.writeHead(code,{'Content-Type':mime['.json']})
      res.end(JSON.stringify(body))
    }
    if(req.headers.host!==expected || (req.headers.origin && req.headers.origin!=='http://'+expected))
      return send(403,{error:'Только локальный доступ'})
    if (req.method==='GET') {
      if(url==='/events') {
        res.writeHead(200,{'Content-Type':'text/event-stream','Connection':'keep-alive'})
        clients.add(res)
        res.on('close',()=>clients.delete(res))
        res.write('data: '+JSON.stringify(state())+'\n\n')
        return
      }
      if(url==='/stats') return send(200,game.stats)
      if(url==='/live/status') return send(200,{...bridge.view(),handle:liveSettings.handle||bridge.handle})
      const file=['/','/screen'].includes(url)?'/index.html':url
      if(assets.has(file)) {
        res.writeHead(200,{'Content-Type':mime[extname(file)]})
        return res.end(assets.get(file))
      }
    }
    if(req.method!=='POST'||!['/action','/live/connect','/live/disconnect'].includes(url)) return send(404,{error:'Нет такой страницы'})
    if(req.headers['content-type']!=='application/json' || req.headers.origin!=='http://'+expected)
      return send(403,{error:'Недопустимый запрос'})
    try {
      let body=''
      req.setEncoding('utf8')
      for await(const part of req) {
        body+=part
        if(body.length>2048) return send(413,{error:'Слишком большой запрос'})
      }
      const now=Date.now()
      if(game.tick(now)) broadcast()
      const payload=JSON.parse(body)
      if(url==='/action') { if(game.action(payload,now)) broadcast(); return send(200,{ok:true}) }
      if(url==='/live/connect') {
        const handle=String(payload.handle||'').trim()
        const result=await bridge.connect(handle)
        liveSettings={handle:bridge.handle}
        fs.mkdirSync(directory,{recursive:true}); fs.writeFileSync(liveFile,JSON.stringify(liveSettings,null,2))
        broadcast(); return send(200,{ok:true,live:result})
      }
      await bridge.disconnect(); broadcast(); return send(200,{ok:true,live:bridge.view()})
    } catch(e) {
      if(e instanceof InputError) return send(409,{error:e.message})
      if(e?.code==='ERR_MODULE_NOT_FOUND') return send(503,{error:'TikTok-коннектор не установлен. Запустите install.bat и повторите подключение.'})
      if(url==='/live/connect') return send(502,{error:e.message||'TikTok LIVE не ответил. Проверьте эфир и интернет.'})
      if(e instanceof SyntaxError) return send(400,{error:'Ошибка формата'})
      console.error(e)
      return send(500,{error:'Ошибка сервера'})
    }
  })
  let last=0
  const timer=setInterval(()=>{
    const now=Date.now()
    if(game.tick(now) || now-last>=2000) {
      if(clients.size) broadcast()
      last=now
    }
  },25)
  timer.unref()
  server.on('close',()=>{clearInterval(timer); bridge.disconnect(false)})
  return server
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const port=Number(process.env.GAME_PORT||3210)
  const server=createServer(fileURLToPath(new URL('../data/',import.meta.url)))
  server.on('error',err=>{
    console.error(err.code==='EADDRINUSE' ? 'Port in use. Close the other game window or set GAME_PORT.' : err)
    process.exitCode=1
  })
  server.listen(port,host,()=>{
    const url='http://'+host+':'+server.address().port+'/'
    console.log('UKRAINE TERRITORY WAR LIVE\n'+url+'\nPress Ctrl+C to exit.')
    if(process.platform==='win32' && process.argv.includes('--open')) {
      spawn('explorer.exe',[url],{stdio:'ignore',detached:true}).on('error',()=>console.log('Please open '+url)).unref()
    }
  })
}
