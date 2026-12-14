import { localChoices, regions } from '../public/regions.js'
import { InputError } from './game.js'

const cleanHandle = value => String(value ?? '').trim().replace(/^@/, '').replace(/.*tiktok\.com\/@/i, '').replace(/\/.*$/, '')
const userKey = user => String(user?.userId || user?.userIdStr || user?.id || user?.uniqueId || user?.secUid || '').trim()
const userName = user => String(user?.displayId || user?.uniqueId || user?.nickname || 'TikTok user').slice(0,40)
const chatText = data => data?.content ?? data?.comment ?? data?.message ?? data?.text ?? ''
const normalize = value => String(value||'').toLocaleLowerCase('uk').replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
export function parseRegionMessage(message) {
  // The viewer can write just the region adjective/name: "Запорізька",
  // "Харківська", "Запорожская". The word "область" is never required.
  const text=' '+normalize(message)+' '
  const matches=regions.filter(r=>{
    const aliases=[r.name,r.ru]
    return aliases.some(alias=>{
      const normalized=normalize(alias)
      // Match the short region name on its own or inside a chat sentence.
      // Also accept an optional region suffix, including common abbreviations.
      return text.includes(' '+normalized+' ') ||
        text.includes(' '+normalized+' область ') ||
        text.includes(' '+normalized+' обл ')
    })
  })
  if(matches.length===1)return matches[0].id
  if(matches.length>1)return null
  const city=localChoices(String(message||''))
  return city.length===1?city[0].id:null
}

export class TikTokBridge {
  constructor(game, onChange=()=>{}) {
    this.game=game
    this.onChange=onChange
    this.connection=null
    this.handle=''
    this.status='disconnected'
    this.message='TikTok LIVE не подключён'
    this.startedAt=null
    this.lastEventAt=null
    this.processed=0
  }
  view(){ return {status:this.status,handle:this.handle,message:this.message,startedAt:this.startedAt,lastEventAt:this.lastEventAt,processed:this.processed} }
  update(status,message){this.status=status;this.message=message;this.onChange()}
  async connect(handle){
    handle=cleanHandle(handle)
    if(!/^[A-Za-z0-9._]{2,24}$/.test(handle)) throw new InputError('Введите корректный TikTok username без ссылки')
    await this.disconnect(false)
    this.handle=handle
    this.update('connecting','Подключение к TikTok LIVE…')
    try {
      const {TikTokLiveConnection: Connection, WebcastEvent: Events}=await import('tiktok-live-connector')
      const conn=new Connection(handle,{enableExtendedGiftInfo:true,processInitialData:false})
      this.connection=conn
      conn.on(Events.CHAT,data=>this.chat(data))
      conn.on(Events.LIKE,data=>this.like(data))
      conn.on(Events.GIFT,data=>this.gift(data))
      conn.on('disconnected',()=>{if(this.connection===conn)this.update('disconnected','Соединение с TikTok закрыто')})
      conn.on('error',err=>{this.update('error','TikTok: '+String(err?.message||err).slice(0,180))})
      await conn.connect()
      if(this.connection!==conn) return this.view()
      this.startedAt=Date.now()
      this.update('connected','Подключено к @'+handle)
      return this.view()
    } catch(err) {
      this.connection=null
      this.update('error','Не удалось подключиться: '+String(err?.message||err).slice(0,180))
      throw new Error(this.message)
    }
  }
  async disconnect(notify=true){
    const old=this.connection
    this.connection=null
    if(old){try{await old.disconnect()}catch{}}
    if(notify)this.update('disconnected','TikTok LIVE отключён')
    else {this.status='disconnected';this.message='TikTok LIVE не подключён'}
  }
  chat(data){
    const key=userKey(data.user)
    if(!key)return
    const region=parseRegionMessage(chatText(data))
    if(!region)return
    const result=this.game.registerViewer({key,name:userName(data.user),region},Date.now())
    if(result){this.lastEventAt=Date.now();this.processed++;this.onChange()}
  }
  like(data){
    const key=userKey(data.user)
    if(!key)return
    const count=Math.max(0,Math.min(100000,Number(data.likeCount??data.count)||0))
    if(!count)return
    const total=Number(data.totalLikeCount??data.totalLikes??data.total)||0
    const id=data.msgId||data.common?.msgId||data.messageId||`like:${key}:${total}:${count}`
    const marker='like-event:'+id
    if(this.game.seenEvents.has(marker))return
    this.game.seenEvents.add(marker)
    if(this.game.seenEvents.size>20000)this.game.seenEvents.delete(this.game.seenEvents.values().next().value)
    const viewer=this.game.viewers[key]
    if(!viewer)return
    // Likes are free: 10 accumulated likes become 1 point. Keep remainder across batches.
    const accumulated=(viewer.likeRemainder||0)+count
    const points=Math.floor(accumulated/10)
    viewer.likeRemainder=accumulated%10
    if(!points)return
    const result=this.game.awardViewer({key,points,eventId:'like-score:'+id,label:`${userName(data.user)} · лайки`,eventType:'none'},Date.now())
    if(result){this.lastEventAt=Date.now();this.processed++;this.onChange()}
  }
  gift(data){
    const key=userKey(data.user)
    if(!key)return
    // TikTok emits several updates for streak gifts. Count only the final update.
    const streak=Number(data.giftType??data.gift?.type)===1 || data.streaking===true
    if((streak && data.repeatEnd!==true && data.repeatEnd!==1) || data.repeatEnd===false || data.repeatEnd===0)return
    const repeat=Math.max(1,Math.min(10000,Number(data.repeatCount)||1))
    // Different connector versions place gift metadata in different objects.
    // Do not let an empty extendedGiftInfo hide a valid giftDetails/delta value.
    const candidates=[data.extendedGiftInfo,data.giftDetails,data.gift?.info,data.gift,data]
    const coinFields=['diamondCount','diamond_count','diamond_count_total','coins','coinCount']
    let coins=0
    for(const candidate of candidates){
      if(!candidate || typeof candidate!=='object') continue
      for(const field of coinFields){
        const value=Number(candidate[field])
        if(Number.isFinite(value) && value>0){coins=value;break}
      }
      if(coins>0) break
    }
    // Some payloads provide gift details nested one level deeper.
    if(!coins && data.gift?.giftDetails){
      for(const field of coinFields){const value=Number(data.gift.giftDetails[field]);if(Number.isFinite(value)&&value>0){coins=value;break}}
    }
    const points=Math.max(0,Math.min(1000000,coins*repeat*10))
    // If TikTok omitted the coin value, we cannot safely invent a score.
    if(!points)return
    const id=data.msgId||data.common?.msgId||data.transactionId||data.messageId||`gift:${key}:${data.giftId}:${repeat}:${data.timestamp||Date.now()}`
    const giftName=String(candidates.map(x=>x?.name||x?.giftName).find(Boolean)||data.giftName||'Подарок').slice(0,40)
    const result=this.game.awardViewer({key,points,eventId:'gift:'+id,label:`${userName(data.user)} · ${giftName}`,eventType:'gift'},Date.now())
    if(result){this.lastEventAt=Date.now();this.processed++;this.onChange()}
  }
}
