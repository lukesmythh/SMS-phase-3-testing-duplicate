import {collection,onSnapshot} from 'firebase/firestore'
import {db} from './firebase.js'
import {dayInfo,today,monthDays,span,fmt,validate} from './calendarDays.js'
export const calendar=collection(db,'school_calendar')
let events=[],state='',stop
const views=new Map()
function update(){
 for(const [host,draw] of views)if(host.isConnected){try{draw(events,state)}catch(err){console.error(err)}}else views.delete(host)
}
export function resetCalendar(){
 stop?.();stop=null;events=[];state='';views.clear()
}
export function observe(host,draw){
 for(const el of views.keys())if(!el.isConnected)views.delete(el)
 views.set(host,draw)
 if(!stop){
  state='Loading calendar…'
  stop=onSnapshot(calendar,{includeMetadataChanges:true},snap=>{
   let invalid=false
   events=snap.docs.flatMap(doc=>{try{return [{...validate(doc.data()),id:doc.id}]}catch{invalid=true;return []}})
   state=invalid?'Check invalid calendar records.':snap.metadata.fromCache?'Calendar awaiting sync…':''
   update()
  },()=>{events=[];state='Calendar unavailable. Check calendar access.';update()})
 }
 draw(events,state)
}
export function isClosed(d){return dayInfo(events,d).closed}
export function caution(d){
 const x=dayInfo(events,d)
 if(x.closed)return 'School closed · '+(x.items.filter(e=>e.kind==='Holiday').map(e=>e.title).join(', ')||'Sunday')
 if(x.half)return 'Half day · check the class schedule.'
 return state
}
export function attendanceNote(host,date){
 observe(host,()=>{host.textContent=caution(date())})
}
export function reminders(host,groups){
 observe(host,(all,status)=>{
  const events=all.filter(e=>!groups||!e.group||groups.some(g=>String(g.id)===e.group))
  const d=today(),days=span(events,d,7),month=monthDays(events,d)
  const list=days.flatMap(day=>day.items.map(e=>[day.d,e.title]))
  const next=span(events,d,367).find(day=>day.items.some(e=>e.kind==='Holiday')&&day.closed)
  host.replaceChildren()
  const put=(tag,t)=>{const el=document.createElement(tag);el.textContent=t;host.append(el)}
  put('strong','School calendar · Next 7 days')
  if(status)put('small',status)
  if(!events.length&&status)return
  put('small',month.filter(x=>!x.closed).length+' working days this month'+(next?' · Next holiday '+fmt(next.d):''))
  for(const [date,title] of list.slice(0,5))put('div',(date===d?'Today':fmt(date))+' · '+title)
  if(!list.length)put('div','No events scheduled this week.')
  if(list.length>5)put('small','View calendar for '+(list.length-5)+' more.')
 })
}
export function openCalendar(root,...args){
 root.textContent='Loading calendar…'
 import('./calendar.js').then(({mount})=>{if(root.isConnected)mount(root,...args)}).catch(err=>{
  console.error(err);root.textContent='Calendar could not load. Reconnect and reopen Calendar.'
 })
}
