export const types={Holiday:'#b42343',Event:'#14764f',Exam:'#1854a8','Parent meeting':'#a94719','Staff meeting':'#7043a0','Fee deadline':'#946004','Working day':'#09676d','Half day':'#445b87'}
export const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'})
export const time=d=>new Date(d+'T00:00:00Z')
export const iso=t=>new Date(t).toISOString().slice(0,10)
export const add=(d,n)=>iso(+time(d)+86400000*n)
export const valid=d=>typeof d==='string'&&/^(19|20|21)\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(+time(d))&&iso(time(d))===d
export const fmt=(d,options={day:'numeric',month:'short',weekday:'short'})=>time(d).toLocaleDateString('en-GB',{...options,timeZone:'UTC'})
export function validate(e){
 if(!valid(e.start)||!valid(e.end)||e.end<e.start||!Object.hasOwn(types,e.kind)||!['Once','Weekly','Monthly'].includes(e.repeat)||typeof e.title!=='string'||!e.title.trim()||e.title.length>100||typeof e.notes!=='string'||e.notes.length>700||typeof e.group!=='string')throw Error('Check the event name, category and dates.')
 if(e.repeat!=='Once'&&(e.start!==e.end||!valid(e.until)||e.until<e.start))throw Error('Use one event day for a series and select a valid repeat end date.')
 if(e.group&&['Holiday','Working day','Half day'].includes(e.kind))throw Error('School closures and working days apply to all classes.')
 return e
}
export function occurs(e,d){
 if(d<e.start)return false
 if(e.repeat==='Once')return d<=e.end
 return d<=e.until&&(e.repeat==='Weekly'?time(d).getUTCDay()===time(e.start).getUTCDay():d.slice(8)===e.start.slice(8))
}
export function dayInfo(events,d){
 const items=events.filter(e=>occurs(e,d))
 const has=k=>items.some(e=>e.kind===k)
 const sunday=time(d).getUTCDay()===0
 const half=has('Half day')&&!has('Working day')
 const closed=!half&&!has('Working day')&&(has('Holiday')||sunday)
 return {d,items,closed,half,sunday}
}
export function span(events,start,n){
 return Array.from({length:n},(_,i)=>dayInfo(events,add(start,i)))
}
export function monthDays(events,d){
 const start=d.slice(0,7)+'-01'
 const dt=time(start)
 dt.setUTCMonth(dt.getUTCMonth()+1,0)
 return span(events,start,dt.getUTCDate())
}
