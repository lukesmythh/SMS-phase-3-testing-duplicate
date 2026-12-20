import './calendar.css'
import {doc,runTransaction,writeBatch} from 'firebase/firestore'
import {db} from './firebase.js'
import {observe,calendar} from './calendarFeed.js'
import {types,today,add,fmt,monthDays,time,iso,span,validate} from './calendarDays.js'
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const btn=(key,label,cls='')=>'<button type="button" data-cal="'+esc(key)+'" class="'+cls+'">'+esc(label)+'</button>'
const options=(values,pick)=>values.map(([v,label])=>'<option value="'+esc(v)+'" '+(v===pick?'selected':'')+'>'+esc(label)+'</option>').join('')
const names=['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
const offset=d=>(time(d).getUTCDay()+6)%7
const eventKey=e=>JSON.stringify([e.title.trim().toLowerCase(),e.start,e.end,e.kind,e.group,e.repeat,e.until])
const publicDays=[
 ['01-01','New Year’s Day'],['01-12','Swami Vivekananda Jayanti'],['01-23','Netaji Jayanti'],['01-26','Republic Day'],
 ['02-11','Saraswati Puja'],['03-10','Eid-ul-Fitr'],['03-22','Doljatra'],['03-26','Good Friday'],
 ['04-14','Ambedkar Jayanti'],['04-15','Bengali New Year & Ram Navami'],['04-19','Mahavir Jayanti'],
 ['05-01','May Day'],['05-17','Bakrid'],['05-20','Buddha Purnima'],['06-16','Muharram'],
 ['07-06','Dr Syama Prasad Mookerjee Jayanti'],['08-25','Janmashtami'],['09-29','Mahalaya'],
 ['10-02','Gandhi Jayanti'],['10-06','Durga Puja · Saptami'],['10-07','Durga Puja · Ashtami'],
 ['10-08','Durga Puja · Nabami'],['10-09','Durga Puja · Nabami'],['10-15','Lakshmi Puja'],['10-28','Kali Puja'],
 ['11-04','Chhat Puja'],['12-25','Christmas']
].map(([md,title])=>({title,start:'2027-'+md,end:'2027-'+md,repeat:'Once',until:'',kind:'Holiday',group:'',notes:'West Bengal • 4418-F(P2) • List I • 03 Dec 2026'}))
export function mount(host,admin,groups,school){
 const classes=groups.map(g=>[String(g.id),g.label||g.name+' · '+g.section])
 const label=e=>classes.find(([id])=>id===e.group)?.[1]||'Previous class'
 let focus=today(),mode=matchMedia('(max-width:750px)').matches?'Week':'Month',all=[],events=[],status='',filter=''
 host.className='schoolCal'
 const item=e=>'<button type="button" data-cal="event:'+esc(e.id)+'" class="calEvent" style="--tone:'+types[e.kind]+'">'+esc(e.title)+(e.group?' · '+esc(label(e)):'')+'</button>'
 const summary=days=>days.filter(x=>!x.closed).length+' working days · '+days.filter(x=>x.half).length+' half days included'
 function agenda(days){
  return days.filter(x=>x.items.length).map(x=>'<div class="calRow"><strong>'+fmt(x.d)+'</strong><div>'+x.items.map(item).join('')+'</div></div>').join('')||'<p>No events scheduled.</p>'
 }
 function render(){
  events=all.filter(e=>!e.group||(admin?!filter||filter===e.group:classes.some(([id])=>id===e.group)&&(!filter||filter===e.group)))
  const days=monthDays(events,focus),year=focus.slice(0,4)
  const title=mode==='Year'?year:fmt(focus,{month:'long',year:'numeric'})
  const week=span(events,add(focus,-offset(focus)),7)
  const cell=x=>'<div class="'+(x.closed?'closed ':'')+(x.d===focus?'picked':'')+'">'+btn('day:'+x.d,Number(x.d.slice(-2)),x.d===today()?'now':'')+(mode==='Month'?x.items.map(item).join(''):x.items.length?'<i></i>':'')+'</div>'
  const grid='<div class="calGrid '+mode+'">'+names.map(n=>'<b>'+n+'</b>').join('')+(mode==='Month'?'<div></div>'.repeat(offset(days[0].d))+days.map(cell).join(''):week.map(cell).join(''))+'</div>'
  const yearly=()=>Array.from({length:12},(_,i)=>{
    const first=year+'-'+String(i+1).padStart(2,'0')+'-01',m=monthDays(events,first)
    return '<article>'+btn('month:'+first,fmt(first,{month:'long'}),'monthJump')+'<small>'+summary(m)+'</small>'+agenda(m)+'</article>'
  }).join('')
  host.innerHTML='<div class="calBar">'+btn('today','Today')+'<select id="calGroup" aria-label="Filter class">'+options([['','All classes'],...classes],filter)+'</select>'+btn('print','Print / PDF')+(admin?btn('wb','WB public holidays 2027')+btn('import','Excel import')+btn('new','＋ Add event','solid'):'')+'</div>'+
  '<div class="calBar">'+btn('prev','‹ Previous')+'<strong>'+title+'</strong>'+btn('next','Next ›')+'<div>'+['Month','Week','Agenda','Year'].map(m=>btn(m,m,m===mode?'solid':'')).join('')+'</div></div>'+
  '<p role="status">'+esc(status)+'</p><div class="calPaper"><h2>'+esc(school)+' · '+title+'</h2>'+
  (mode==='Year'?'<div class="calYear">'+yearly()+'</div>':'<small>'+summary(days)+' · Sundays closed unless overridden</small>'+
  (mode==='Agenda'?agenda(days):grid)+(mode==='Week'?'<h3>Week of '+fmt(week[0].d)+'</h3>'+agenda(week):''))+
  '<div class="calLegend">'+Object.entries(types).map(([k,c])=>'<span style="color:'+c+'">● '+k+'</span>').join('')+'</div></div>'
  host.querySelector('select').onchange=e=>{filter=e.target.value;render()}
 }
 observe(host,(rows,msg)=>{all=rows;status=msg;render()})
 function popup(title,body,submit,action){
  const box=document.createElement('dialog')
  box.className='calDialog'
  box.innerHTML='<form><h2>'+esc(title)+'</h2>'+body+'<p role="alert"></p><div class="calBar">'+btn('cancel','Close')+(submit?'<button class="solid">'+submit+'</button>':'')+'</div></form>'
  host.parentElement.append(box)
  box.querySelector('[data-cal=cancel]').onclick=()=>box.close()
  box.onclose=()=>box.remove()
  const form=box.querySelector('form')
  form.onsubmit=async e=>{
   e.preventDefault();e.stopPropagation()
   if(!action||form.inert)return
   form.inert=true
   try{await action(Object.fromEntries(new FormData(form)));box.close();render()}
   catch(err){box.querySelector('[role=alert]').textContent=err.message}
   finally{form.inert=false}
  }
  box.showModal()
  return box
 }
 function edit(old){
  const e=old||{title:'',start:focus,end:focus,kind:'Event',repeat:'Once',group:filter,notes:''}
  if(!admin)return popup(e.title,'<p>'+esc(e.kind)+' · '+esc(e.group?label(e):'All classes')+'</p><p>'+esc(e.start)+' – '+esc(e.until||e.end)+' · '+esc(e.repeat)+'</p><p>'+esc(e.notes)+'</p>')
  const target=old?doc(calendar,e.id):doc(calendar)
  const commit=data=>runTransaction(db,async tx=>{
   const current=await tx.get(target)
   if(old?(!current.exists()||current.data().version!==old.version):current.exists())throw Error('Calendar changed. Reopen this event.')
   if(data&&old?.id.startsWith('wb-public-')&&data.start!==old.start){
     tx.delete(target)
     tx.set(doc(calendar),{...data,version:crypto.randomUUID()})
   }else if(data)tx.set(target,{...data,version:crypto.randomUUID()})
   else tx.delete(target)
  })
  const field=(name,title,type='date',value=e[name])=>'<label>'+title+'<input name="'+name+'" type="'+type+'" required maxlength="100" value="'+esc(value)+'"></label>'
  const box=popup(old?'Edit event':'Add event',field('title','Event title','text')+
   '<label>Category<select name="kind">'+options(Object.keys(types).map(k=>[k,k]),e.kind)+'</select></label>'+
   '<label>Class<select name="group">'+options([['','All classes'],...classes],e.group)+'</select></label>'+
   field('start','Start date')+field('end','End date')+
   '<label>Repeat<select name="repeat">'+options(['Once','Weekly','Monthly'].map(v=>[v,v]),e.repeat)+'</select></label>'+
   field('until','Repeat through')+'<label>Details<textarea name="notes" maxlength="700" placeholder="Time, venue or instructions">'+esc(e.notes)+'</textarea></label>'+
   '<small>Visible to school staff. Keep private information out of calendar entries. Working days override closures. Changes apply to the entire series.</small>'+(old?btn('delete','Delete event','danger'):''),'Save event',async d=>{
    d.title=d.title.trim();d.group=d.group||'';d.end=d.end||d.start;d.until=d.until||''
    validate(d)
    if(all.some(x=>x.id!==old?.id&&eventKey(x)===eventKey(d)))throw Error('This event already exists.')
    await commit(d);focus=d.start;filter=d.group
   })
  const f=box.querySelector('form').elements
  function sync(){
   const series=f.repeat.value!=='Once'
   f.end.disabled=series;f.end.parentElement.hidden=series
   f.until.disabled=!series;f.until.parentElement.hidden=!series
   f.group.disabled=['Holiday','Working day','Half day'].includes(f.kind.value)
   if(f.group.disabled)f.group.value=''
  }
  f.kind.onchange=f.repeat.onchange=sync
  f.start.onchange=()=>{if(!old||f.end.value<f.start.value)f.end.value=f.start.value}
  sync()
  if(old)box.querySelector('.danger').onclick=async ev=>{
   if(!confirm('Delete this event and all its occurrences?'))return
   ev.target.disabled=true
   try{await commit(null);box.close()}catch(err){box.querySelector('[role=alert]').textContent=err.message;ev.target.disabled=false}
  }
 }
 function governmentDays(){
  if(status)return alert(status+' Wait for calendar sync before importing.')
  const check=d=>span(all,d,1)[0].items.find(x=>['Holiday','Working day','Half day'].includes(x.kind))
  const rows=publicDays.map(e=>{
    const other=check(e.start)
    return '<label class="wbDay"><input type="checkbox" name="'+e.start+'" '+(other?'disabled':'checked')+'><span>'+fmt(e.start)+' · '+esc(e.title)+(other?'<br><small>Skipped · '+esc(other.kind)+' already scheduled</small>':'')+'</span></label>'
  }).join('')
  const box=popup('West Bengal · 2027','<p><a href="https://wbpay.in/wp-content/uploads/2026/12/4418-fp2-west-bengal-holiday-list-2027.pdf" target="_blank" rel="noopener">4418-F(P2) · Public holidays · List I</a></p><p>Choose school closures. Saturday dates are included. Bank-only, office and sectional holidays are excluded. Sundays are already closed. Check later moon-sighting notices separately.</p>'+btn('toggle','Clear selection')+'<p class="wbCount"></p>'+rows,'Import selected',async data=>{
    if(status)throw Error(status)
    const chosen=publicDays.filter(e=>data[e.start]&&!check(e.start))
    if(!chosen.length)throw Error('Select at least one available date.')
    if(!confirm('Mark '+chosen.length+' dates as school holidays for all classes? Existing attendance will be kept.'))throw Error('No dates imported.')
    await runTransaction(db,async tx=>{
      const refs=chosen.map(e=>doc(calendar,'wb-public-'+e.start))
      const existing=await Promise.all(refs.map(ref=>tx.get(ref)))
      chosen.forEach((e,i)=>{
        if(existing[i].exists())throw Error('A holiday was already imported or moved. Reopen the list and review '+e.start+'.')
        tx.set(refs[i],{...validate(e),version:crypto.randomUUID()})
      })
    })
    focus=chosen[0].start;mode='Year';filter=''
  })
  const inputs=[...box.querySelectorAll('input:enabled')],toggle=box.querySelector('[data-cal=toggle]')
  const refresh=()=>{
    const n=inputs.filter(el=>el.checked).length
    box.querySelector('.wbCount').textContent=n+' of 27 dates selected'
    toggle.textContent=n?'Clear selection':'Select available'
    box.querySelector('button.solid').disabled=!n
  }
  toggle.onclick=()=>{const on=!inputs.some(el=>el.checked);inputs.forEach(el=>el.checked=on);refresh()}
  box.onchange=refresh;refresh()
 }
 function importDays(){
  const box=popup('Import school holidays',btn('template','Download blank Excel template')+'<p>First worksheet of .xlsx · up to 200 holidays. Use columns Title, Start, End. Use YYYY-MM-DD or Excel dates. End may be blank.</p><input type="file" name="file" required accept=".xlsx">','Review import',async({file})=>{
   if(file.size>5000000)throw Error('Choose a workbook under 5 MB.')
   const {default:Excel}=await import('exceljs'),book=new Excel.Workbook()
   await book.xlsx.load(await file.arrayBuffer())
   const sheet=book.worksheets[0],batch=writeBatch(db),seen=new Set(all.map(eventKey)),added=[]
   if(!sheet||sheet.rowCount>201||[1,2,3].map(i=>sheet.getCell(1,i).text.trim().toLowerCase()).join()!=='title,start,end')throw Error('Check column headings and row count.')
   const value=c=>c.value instanceof Date?iso(c.value):c.text.trim()
   sheet.eachRow((row,i)=>{
    if(i===1)return
    const [title,start,end]=[1,2,3].map(n=>value(row.getCell(n)))
    const data=validate({title,start,end:end||start,kind:'Holiday',group:'',notes:'',repeat:'Once',until:'',version:crypto.randomUUID()})
    if(!seen.has(eventKey(data))){seen.add(eventKey(data));added.push(title+' · '+start+' – '+data.end);batch.set(doc(calendar),data)}
   })
   if(!added.length)throw Error('No new holidays found.')
   if(confirm('Add '+added.length+' holidays?\n'+added.slice(0,10).join('\n')+(added.length>10?'\n…':'')))await batch.commit()
  })
  box.querySelector('[data-cal=template]').onclick=async()=>{
   try{
    const {default:Excel}=await import('exceljs'),book=new Excel.Workbook()
    const sheet=book.addWorksheet('Holidays',{views:[{state:'frozen',ySplit:1}]})
    sheet.columns=['Title','Start','End'].map((header,i)=>({header,width:i?21:42,style:{numFmt:'@'}}))
    sheet.getRow(1).height=24
    sheet.getRow(1).eachCell(c=>{c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF162F55'}};c.font={bold:true,color:{argb:'FFFFFFFF'}}})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
    link.download='KEA-holidays.xlsx';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
   }catch{box.querySelector('[role=alert]').textContent='Template unavailable. Reconnect and try again.'}
  }
 }
 host.onclick=ev=>{
  const k=ev.target.closest('[data-cal]')?.dataset.cal
  if(!k)return
  if(k==='print')return window.print()
  if(k==='new'&&admin)return edit()
  if(k==='wb'&&admin)return governmentDays()
  if(k==='import'&&admin)return importDays()
  if(k.startsWith('event:'))return edit(events.find(e=>e.id===k.slice(6)))
  if(k.startsWith('day:')){
   focus=k.slice(4)

   const rows=span(events,focus,1)[0].items
   render()
   const box=popup(fmt(focus),rows.map(item).join('')+(rows.length?'':'<p>No events scheduled.</p>')+(admin?btn('new','＋ Add event','solid'):''))
   box.querySelectorAll('.calEvent,.solid').forEach(b=>b.onclick=()=>{box.close();edit(rows.find(e=>e.id===b.dataset.cal.slice(6)))})
   return
  }
  if(k.startsWith('month:')){focus=k.slice(6);mode='Month'}
  else if(k==='today')focus=today()
  else if(k==='next'||k==='prev'){
   const n=k==='next'?1:-1
   if(mode==='Week')focus=add(focus,n*7)
   else{const m=time(focus.slice(0,7)+'-01');m.setUTCMonth(m.getUTCMonth()+n*(mode==='Year'?12:1));focus=iso(m)}
  }else mode=k
  render()
 }
}
