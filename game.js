import { randomUUID } from 'node:crypto'
import { byId } from '../public/regions.js'

export const defaults = { seconds: 300, points: 1, intermission: 10 }
export const newStats = () => ({completed:0, total:0, regions:{}, history:[]})

export class InputError extends Error {}
function requireInput(valid, message) {
  if (!valid) throw new InputError(message)
}

export function settings(input) {
  const limits = { seconds:[10,3600], points:[1,100], intermission:[3,60] }
  for (const [key,[min,max]] of Object.entries(limits)) {
    const n = input?.[key]
    requireInput(Number.isInteger(n) && n >= min && n <= max,'Проверьте параметры раунда')
  }
  return { seconds:input.seconds, points:input.points, intermission:input.intermission }
}

export class Game {
  constructor(data={}, save=()=>{}, now=Date.now()) {
    this.config = settings(data.config ?? defaults)
    this.stats = data.stats ?? newStats()
    this.save = save
    this.number = this.stats.completed + 1
    this.init(now)
  }
  init(now, play=false) {
    this.roundId = randomUUID()
    this.players = []
    this.viewers = {}
    this.seenEvents = new Set()
    this.scores = {}
    this.taps = 0
    this.total = 0
    this.events = []
    this.phase = play ? 'running' : 'ready'
    this.remaining = this.config.seconds * 1000
    this.end = play ? now + this.remaining : null
    this.winners = []
    if (play) this.log('start','Раунд начался',now)
  }
  log(type, text, time, region) {
    this.events.unshift({type,text,time,region})
    this.events.length = Math.min(this.events.length, 12)
  }
  ranking() {
    return Object.entries(this.scores)
      .sort(([,a],[,b])=>b-a)
      .map(([region,score])=>({region,score,share:100*score/this.total}))
  }
  finish(now) {
    const ranking = this.ranking()
    this.winners = ranking.filter(r=>r.score===ranking[0].score).map(r=>r.region)
    this.phase = 'result'
    this.end = now + this.config.intermission*1000
    this.log('result',this.winners.length ? 'Итоги раунда' : 'Раунд без очков',now)
    const s = this.stats
    s.completed++
    s.total += this.total
    for (const {region,score} of ranking) {
      const item = s.regions[region] ??= {points:0, wins:0}
      item.points += score
      if (this.winners.includes(region)) item.wins++
    }
    s.history.unshift({number:this.number, time:now, total:this.total, ranking})
    s.history.length = Math.min(50,s.history.length)
    this.save({config:this.config, stats:s})
  }
  tick(now) {
    if (this.phase==='running' && now>=this.end) {
      this.finish(now)
      return true
    }
    if (this.phase==='result' && now>=this.end) {
      this.number++
      this.init(now,true)
      return true
    }
    return false
  }
  action(input, now=Date.now()) {
    this.tick(now)
    requireInput(input?.roundId===this.roundId,'Раунд сменился. Обновите выбор.')
    switch (input.type) {
      case 'start':
        requireInput(['paused','ready'].includes(this.phase),'Раунд уже запущен')
        this.log('start',this.phase==='ready'?'Раунд начался':'Игра продолжена',now)
        this.end = now + this.remaining
        this.phase = 'running'
        break
      case 'stop':
        requireInput(this.phase==='running','Таймер уже остановлен')
        this.phase = 'paused'
        this.remaining = this.end - now
        this.end = null
        this.log('stop','Игра на паузе',now)
        break
      case 'reset':
        if(this.phase==='result') this.number++
        this.init(now)
        break
      case 'settings': {
        requireInput(this.phase==='ready','Сначала сбросьте текущий раунд')
        const next = settings(input)
        this.config = next
        this.remaining = next.seconds*1000
        this.save({config:next,stats:this.stats})
        break
      }
      case 'join': {
        requireInput(this.phase!=='result','Дождитесь следующего раунда')
        const name = typeof input.name==='string' ? input.name.normalize('NFKC').trim().replace(/\s+/g,' ') : ''
        requireInput(/^[\p{L}\p{N}_. -]{1,16}$/u.test(name),'Имя до 16 знаков. Используйте буквы, цифры, пробел, точку, _ или -')
        requireInput(byId.has(input.region),'Выберите регион')
        requireInput(!this.players.some(p=>p.name.toLowerCase()===name.toLowerCase()),'Этот игрок уже выбрал регион')
        requireInput(this.players.length<8,'Все восемь клавиш заняты')
        const slot = this.players.length+1
        this.players.push({slot, name, region:input.region, score:0, seq:0})
        this.log('join',name+' · '+byId.get(input.region).name,now,input.region)
        break
      }
      case 'tap': {
        requireInput(this.phase==='running','Сначала запустите раунд')
        const player = this.players.find(p=>p.slot===input.slot)
        requireInput(player && Number.isSafeInteger(input.seq) && input.seq>0,'Неизвестный игрок или нажатие')
        if (input.seq<=player.seq) return false
        requireInput(input.seq===player.seq+1,'Нарушен порядок нажатий')
        player.seq++
        const value = this.config.points
        player.score+=value
        this.total+=value
        this.taps++
        const id = player.region
        this.scores[id]=(this.scores[id]||0)+value
        const latest=this.events[0]
        if(latest?.slot===player.slot && now-latest.time<1500) {
          latest.points+=value
          latest.time=now
        } else {
          this.log('tap',player.name,now,id)
          Object.assign(this.events[0],{slot:player.slot,points:value})
        }
        break
      }
      default: throw new InputError('Неизвестная команда')
    }
    return true
  }

  registerViewer({key,name,region}, now=Date.now()) {
    if(this.phase==='result' || !key || !byId.has(region)) return false
    const existing=this.viewers[key]
    if(existing) return existing.region===region ? false : false
    this.viewers[key]={key,name:String(name||'TikTok user').slice(0,40),region,score:0}
    this.log('join',String(name||'TikTok user')+' · '+byId.get(region).name,now,region)
    this.save({config:this.config,stats:this.stats})
    return true
  }
  awardViewer({key,points,eventId,label,eventType='tap'}, now=Date.now()) {
    if(this.phase!=='running' || !key || !Number.isSafeInteger(points) || points<=0 || !eventId) return false
    if(this.seenEvents.has(eventId)) return false
    const viewer=this.viewers[key]
    if(!viewer) return false
    this.seenEvents.add(eventId)
    if(this.seenEvents.size>20000) this.seenEvents.delete(this.seenEvents.values().next().value)
    viewer.score+=points
    this.total+=points
    this.scores[viewer.region]=(this.scores[viewer.region]||0)+points
    if(eventType==='gift') {
      const latest=this.events[0]
      if(latest?.type==='gift' && latest.text===label && latest.region===viewer.region && now-latest.time<1200) {
        latest.points+=points; latest.time=now
      } else {
        this.log('gift',label,now,viewer.region)
        this.events[0].points=points
      }
    } else if(eventType==='tap') {
      const latest=this.events[0]
      if(latest?.type==='tap' && latest.slot===null && latest.text===label && now-latest.time<1200) {
        latest.points+=points; latest.time=now
      } else {
        this.log('tap',label,now,viewer.region)
        Object.assign(this.events[0],{slot:null,points})
      }
    }
    return true
  }

  view(now=Date.now()) {
    const {phase,roundId,number,players,config,total,taps,events,winners,end,remaining} = this
    return {phase,roundId,number,players,viewers:Object.values(this.viewers),config,total,taps,events,winners,
      ranking:this.ranking(), left:end===null ? remaining : Math.max(0,end-now)}
  }
}
