import {reminders,attendanceNote,caution,isClosed,openCalendar} from './calendarFeed.js'
import './teachers.css'
import app,{auth,db} from './firebase.js'
import {initializeApp,deleteApp} from 'firebase/app'
import {initializeAuth,inMemoryPersistence,createUserWithEmailAndPassword,signOut,EmailAuthProvider,reauthenticateWithCredential,updatePassword} from 'firebase/auth'
import {doc,collection,getDocFromServer,getDocsFromServer,query,where,setDoc,addDoc,runTransaction,serverTimestamp,writeBatch} from 'firebase/firestore'
import {currentAcademicYear,examinations,examResultRef,formatAcademicYear,normalizeSchoolAcademicYear} from './examinations.js'
import {classSubjects,uniqueSubjects} from './subjects.js'
const T='school_teachers', E='staff_entries', A='school_attendance'
const ref=(c,id)=>doc(db,c,String(id))
const read=async(c,id)=>(await getDocFromServer(ref(c,id))).data()
const rows=async(c,...filters)=>(await getDocsFromServer(query(collection(db,c),...filters))).docs.map(d=>({...d.data(),key:d.id}))
const eq=(k,v)=>where(k,'==',v)
export const adminUser=async u=>!!(await read('school_admins',u.uid))?.active
export const staffList=()=>rows(T)
const h=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const options=(list,v)=>list.map(x=>`<option ${x===v?'selected':''}>${h(x)}</option>`).join('')
const day=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'})
const statuses=['Present','Absent','Late']
const table=(heads,body)=>`<div class="tscroll"><table><thead><tr>${heads.map(x=>`<th>${h(x)}</th>`).join('')}</tr></thead><tbody>${body.map(r=>`<tr>${r.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${heads.length}">No records yet.</td></tr>`}</tbody></table></div>`
export async function createAccount(email,password){
 const secondary=initializeApp(app.options,crypto.randomUUID())
 try{
  const a=initializeAuth(secondary,{persistence:inMemoryPersistence})
  const result=await createUserWithEmailAndPassword(a,email,password)
  return result.user.uid
 }finally{await deleteApp(secondary)}
}
export function teacherPortal(root,admin){
 const uid=auth.currentUser.uid
 let team=[],entries=[],index=0,date=day(),month=date.slice(0,7),page=admin?'Teachers':'Overview',editing=null
 if(admin?.reviews)page='Reviews'
 const tabs=admin?['Teachers','Staff attendance','Reviews','Homework','Timetable']:['Overview','Attendance','Monthly report','Marks','Homework','Timetable','My attendance','Leave','Password','Calendar']
 const $=s=>root.querySelector(s)
 const all=s=>Array.from(root.querySelectorAll(s))
 const button=(key,label)=>`<button type="button" data-task="${key}">${h(label)}</button>`
 const field=(label,name,type='text',value='',attrs='required')=>`<label>${h(label)}<input name="${name}" type="${type}" value="${h(value)}" ${attrs}></label>`
 const form=(content,label)=>`<form>${content}<button class="go">${label}</button></form>`
 let save,collectSchedule,actions={}
 async function busy(fn){
  if(root.inert)return
  root.inert=true
  try{await fn()}catch(e){if(!root.querySelector('section'))root.lastElementChild.textContent='Unable to load. Refresh to retry.';alert(e.message)}finally{root.inert=false}
 }
 root.onclick=e=>{
  const b=e.target.closest('[data-task]')
  if(!b)return
  const k=b.dataset.task
  busy(async()=>{
   if(k==='logout')return signOut(auth)
   if(tabs.includes(k)){if(page==="Overview"&&k==="Attendance")date=day();page=k;editing=null}
   else await actions[k]?.()
   await render()
  })
 }
 root.onsubmit=e=>{
  e.preventDefault()
  const data=Object.fromEntries(new FormData(e.target))
  busy(async()=>{const message=await save(data);await render();if($('output'))$('output').textContent=typeof message==='string'?message:'Saved successfully.'})
 }
 root.onchange=e=>{
  const k=e.target.dataset.filter
  if(!k)return
  if(k==='class')index=Number(e.target.value)
  if(k==='day')date=e.target.value||day()
  if(k==='month')month=e.target.value||day().slice(0,7)
  busy(render)
 }
 async function render(){
  actions={};save=null
  root.className='';root.innerHTML=`<div class="tbar"><strong>${admin?'Staff workspace':'Teacher workspace'}</strong>${button('logout','Sign out')}</div><p>Loading…</p>`
  const kind={Leave:'Leave',Marks:'Marks',Homework:'Homework','Staff attendance':'Staff','My attendance':'Staff',Attendance:'Correction'}[page]
  const filters=admin?[]:[eq('uid',uid)]
  if(kind)filters.push(eq('kind',kind))
  if(page==='Staff attendance')filters.push(eq('date',date))
  const [profiles,data]=await Promise.all([admin?staffList():read(T,uid),kind||page==='Reviews'?rows(E,...filters):[]])
  const me=admin?null:profiles
  if(!admin&&!me?.active){root.lastElementChild.textContent='No active teacher profile. Contact your administrator.';return}
  team=admin?profiles:[{...me,key:uid}]
  if(admin)admin.count(team.filter(t=>t.active).length)
  entries=data
  entries.sort((a,b)=>Number(b.state==='Pending')-Number(a.state==='Pending')||String(b.created).localeCompare(String(a.created)))
  const groups=me?.groups||[]
  if(!groups[index])index=0
  const g=groups[index]
  const name=id=>team.find(t=>t.key===id)?.name||id
  const pick=`<select aria-label="Class" data-filter="class">${groups.map((x,i)=>`<option value="${i}" ${i===index?'selected':''}>${h(x.label)}</option>`).join('')}</select>`
  const calendar=`<input aria-label="Date" data-filter="day" type="date" value="${date}" max="${day()}">`
  const monthly=`<input aria-label="Month" data-filter="month" type="month" value="${month}">`
  const entry=(kind,data)=>addDoc(collection(db,E),{uid,kind,created:new Date().toISOString(),state:'Pending',...data})
  const history=kind=>table(['Date','Details','Status'],entries.filter(r=>r.kind===kind).map(r=>[h(r.date),h(r.details),h(r.state)]))
  let body=''
  if(page==='Teachers'){
   actions.new=()=>editing={}
   actions.cancel=()=>editing=null
   body='<input type="search" id="findStaff" aria-label="Search teachers" placeholder="Name, email or subject"><select id="staffStatus" aria-label="Teacher status"><option>All</option><option>Active</option><option>Inactive</option></select>'+button('new','Add teacher')+table(['Teacher','Classes & subjects','Status','Manage'],team.map((t,i)=>{
    actions['edit'+i]=()=>editing=t
    actions['toggle'+i]=()=>setDoc(ref(T,t.key),{active:!t.active},{merge:true})
    return [h(t.name)+'<br>'+h(t.email),h(t.groups?.map(x=>x.label+' · '+x.subjects.join(', ')).join(' / ')),t.active?'Active':'Inactive',button('edit'+i,'Edit')+button('toggle'+i,t.active?'Deactivate':'Activate')]
   }))
   if(editing){
    const t=editing
    body=form('<style>#staff .periodLine{display:flex;align-items:end;flex-wrap:wrap;gap:8px;padding:12px;background:#f1f6fc;border-radius:10px;margin:10px 0}#staff .periodLine label{margin:0;min-width:112px;flex:1}#staff .periodLine :is(select,input){display:block;width:100%;margin:4px 0 0;box-sizing:border-box}#staff form h3{margin:22px 0 8px;color:#174887}#staff [role=alert]{color:#a42424}#staff #weekly{margin:15px 0}</style><h3>1 · Teacher details</h3><p>* Required fields</p>'+field('Full name *','full','text',t.name)+field('Email *','email','email',t.email,t.key?'readonly':'required')+field('Phone','phone','tel',t.phone,'')+(t.key?'':'<label>Teacher login<select id="loginMode"><option value="new">Create a new teacher login</option><option value="link">Link an existing Firebase login</option></select></label><p id="loginHint"></p>'+field('Temporary password for new login','pass','password','','minlength="8" autocomplete="new-password"')+'<button type="button" id="reveal">Show password</button>'+field('Existing Firebase UID, if already registered','existing','text','',''))+
    '<h3>2 · Teaching assignments *</h3><p>Assign at least one section. Example: English, Mathematics.</p><h4>Enter subjects separated by commas for each assigned section. Leave other sections blank.</h4>'+
    admin.classes.map((c,i)=>{
     const configured=classSubjects(admin.classes,c.name)
     return field(c.name+' · '+c.section,'group'+i,'text',t.groups?.find(x=>x.id===c.id)?.subjects.join(', '),'')+
      (configured.length?'<small>Class subjects: '+h(configured.join(', '))+'</small>':'')
    }).join('')+
    '<h3>3 · Weekly timetable</h3><p>Example: Monday · 09:00 – 09:45 · 2-A · English. Edit any period directly.</p><div id="periods"></div><button type="button" id="addPeriod">+ Add period</button><h3>Weekly preview</h3><div id="weekly"></div><label>Notes and previous timetable (excluded from conflict checks)<textarea name="notes" placeholder="Optional notes">'+h(t.notes??t.schedule)+'</textarea></label>',t.key?'Save profile':'Create profile')+button('cancel','Cancel')
    save=async d=>{
     if(!d.full.trim())throw Error('Enter a teacher name.')
     const groups=[],access={}
     admin.classes.forEach((c,i)=>{
      const subjects=uniqueSubjects(d['group'+i].split(','))
      if(!subjects.length)return
      const configured=classSubjects(admin.classes,c.name)
      const previous=t.groups?.find(group=>group.id===c.id)?.subjects||[]
      const unknown=subjects.find(subject=>!configured.includes(subject)&&!previous.includes(subject))
      if(configured.length&&unknown)throw Error(c.name+' · '+c.section+': choose the subject spelling from the class list ('+unknown+').')
      groups.push({id:c.id,name:c.name,section:c.section,label:c.name+' · '+c.section,subjects})
      ;(access[c.name]??={})[c.section]=true
     })
     if(!groups.length)throw Error('Assign at least one class and subject.')
     d.existing=(d.existing||'').trim()
     d.pass=d.pass||''
     if(!t.key&&$('#loginMode').value==='link'&&(!d.existing||d.existing.includes('/')))throw Error('Enter the matching Firebase user UID.')
     if(!t.key&&!d.existing.trim()&&d.pass.length<8)throw Error('Enter a temporary password of at least eight characters or an existing UID.')
     const scheduleData=await collectSchedule()
     const id=t.key||d.existing.trim()||await createAccount(d.email,d.pass)
     if(!t.key&&await read(T,id))throw Error('Profile already exists. Use Edit.')
     if(!t.key){
      $('[name=existing]').value=id
      $('#loginMode').value='link'
      $('#loginMode').onchange()
     }
     await setDoc(ref(T,id),{name:d.full.trim(),email:d.email,phone:d.phone,groups,access,...scheduleData,active:t.active??true})
     editing=null
    }
   }
  }else if(page==='Calendar'){body='<div id="teacherCalendar"></div>'
  }else if(page==='Overview'){
   body=''
   groups.forEach((g,i)=>{actions['section'+i]=()=>{index=i;date=day();page='Attendance'}})
  }else if(page==='Timetable'){
   body=team.map(t=>`<h3>${h(t.name)}</h3><pre>${h(t.schedule||'No periods scheduled. Administrator can add periods in Edit profile.')}</pre>`).join('')
  }else if(page==='Password'){
   body=form(field('Current password','old','password')+field('New password','next','password','','required minlength="8"'),'Update password')
   save=async d=>{const u=auth.currentUser;await reauthenticateWithCredential(u,EmailAuthProvider.credential(u.email,d.old));await updatePassword(u,d.next)}
  }else if(page==='Leave'){
   body=form(field('From','date','date',day())+field('Through','end','date',day())+field('Reason','reason'),'Request leave')+history('Leave')
   save=d=>{if(d.date>d.end)throw Error('Check the dates.');return entry('Leave',{date:d.date,details:d.end+' · '+d.reason})}
  }else if(page==='Staff attendance'){
   const batch=writeBatch(db)
   body=calendar+form(table(['Teacher','Status'],team.map((t,i)=>{
    const key='staff_'+t.key+'_'+date
    const old=entries.find(r=>r.key===key)
    return [h(t.name),`<select name="status${i}">${options(['',...statuses,'Leave'],old?.state)}</select>`]
   })),'Save staff attendance')
   save=async d=>{team.forEach((t,i)=>{if(d['status'+i])batch.set(ref(E,'staff_'+t.key+'_'+date),{uid:t.key,date,kind:'Staff',state:d['status'+i],created:date})});await batch.commit()}
  }else if(page==='My attendance'){
   const mine=entries.filter(r=>r.kind==='Staff'&&r.date.startsWith(month))
   body=monthly+table(['Date','Status'],mine.map(r=>[h(r.date),h(r.state)]))
  }else if(page==='Homework'){
   if(g){
    body=pick+form(`<select name="subject">${options(g.subjects)}</select>`+field('Due date','date','date',day())+field('Assignment','details'),'Add homework')
    save=d=>entry('Homework',{...d,group:g.label,state:'Open'})
   }
   body+=table(['Teacher','Class','Subject','Due','Assignment','Status'],entries.filter(r=>r.kind==='Homework').map((r,i)=>{
    actions['close'+i]=()=>setDoc(ref(E,r.key),{state:'Closed'},{merge:true})
    return [h(name(r.uid)),h(r.group),h(r.subject),h(r.date),h(r.details),r.state==='Open'?button('close'+i,'Close'):h(r.state)]
   }))
  }else if(page==='Reviews'){
   body='<p>Review marks, leave and changes to saved attendance here. First attendance saves appear directly under Attendance.</p>'+button('Reviews','Refresh requests')+table(['Teacher','Request','Date','Details','Decision'],entries.filter(r=>['Marks','Leave','Correction'].includes(r.kind)).map((r,i)=>{
    actions['yes'+i]=()=>review(r,true,admin)
    actions['no'+i]=()=>review(r,false,admin)
    return [h(name(r.uid)),h(r.kind),h(r.date),h(r.details),r.state==='Pending'?button('yes'+i,'Approve')+button('no'+i,'Reject'):h(r.state)]
   }))
  }else if(!g)body='Ask your administrator to assign a section.'
  else{
   const roster=(await rows('school_students',eq('className',g.name),eq('section',g.section))).sort((a,b)=>Number(a.roll)-Number(b.roll))
   const label=s=>s.roll+' · '+s.name
   body=pick
   if(!roster.length)body+='<p>No students assigned to this section.</p>'
   else if(page==='Marks'){
    body+=form(`<select name="exam">${Object.entries(examinations).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select><select name="subject">${options(g.subjects)}</select>`+field('Maximum','maximum','number',100,'required min="1"')+table(['Student','Score or AB'],roster.map((s,i)=>[h(label(s)),`<input name="m${i}" placeholder="Skip">`])),'Submit for approval')+history('Marks')
    save=async d=>{
     const marks=roster.flatMap((s,i)=>{
      const v=d['m'+i].trim().toUpperCase()
      if(!v)return []
      if(v!=='AB'&&(!Number.isFinite(+v)||+v<0||+v>+d.maximum))throw Error('Check score for '+s.name)
      return [{id:s.key,v}]
     })
     if(!marks.length)throw Error('Enter a score.')
     const savedYear=(await read('school_academic_year','current'))?.value
     const year=normalizeSchoolAcademicYear(savedYear||currentAcademicYear())
     if(!year)throw Error('Ask your administrator to save a valid academic year before submitting marks.')
     await entry('Marks',{year,date:day(),group:g.id,subject:d.subject,exam:d.exam,maximum:+d.maximum,marks,details:[formatAcademicYear(year),g.label,examinations[d.exam],d.subject,...marks.map(m=>label(roster.find(s=>s.key===m.id))+' '+m.v+'/'+d.maximum)].join(' · ')})
    }
   }else{
    const monthlyView=page==='Monthly report'
    const records=await monthRecords(roster,monthlyView?month:date.slice(0,7))
    if(monthlyView){
     body+=monthly+button('print','Print / PDF')+table(['Student',...statuses,'Attendance'],roster.map((s,i)=>{
      const list=records[i].filter(a=>a.date.startsWith(month))
      const nums=statuses.map(k=>list.filter(a=>a.status===k).length)
      return [h(label(s)),...nums,list.length?((nums[0]+nums[2])*100/list.length).toFixed(1)+'%':'—']
     }))+'<p>Late counts as attended. Only recorded days are included.</p>'
     actions.print=()=>window.print()
    }else{
     const old=records.map(list=>list.find(a=>a.date===date)?.status)
     body+=calendar+form(table(['Student','Saved','Status'],roster.map((s,i)=>[h(label(s)),h(old[i]||'—'),`<select name="s${i}">${options(statuses,old[i])}</select>`]))+'<p>Changes to saved attendance go to the administrator for approval.</p>','Save attendance')
     const days=new Map()
     for(const list of records)for(const a of list){
      if(!a.date?.startsWith(date.slice(0,7))||!statuses.includes(a.status))continue
      if(!days.has(a.date))days.set(a.date,[0,0,0])
      days.get(a.date)[statuses.indexOf(a.status)]++
     }
     const requests=entries.filter(r=>r.kind==='Correction'&&roster.some(s=>s.key===r.id))
     const displayDate=v=>new Date(v+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})
     body+='<article><h3>Saved attendance · '+h(g.label)+'</h3><p>'+displayDate(date)+' · '+old.filter(Boolean).length+' of '+roster.length+' students saved</p>'+
      (days.size?table(['Date','Present','Absent','Late','Total saved'],Array.from(days.keys()).sort().reverse().map(key=>{
       const counts=days.get(key)
       return [displayDate(key),...counts,counts.reduce((a,b)=>a+b,0)]
      })):'<p>No attendance saved for this month.</p>')+
      '<small>Selected month · Current class roster</small></article><article><h3>Attendance correction requests</h3>'+
      (requests.length?table(['Date','Details','Status'],requests.map(r=>[h(r.date),h(r.details),h(r.state)])):'<p>No corrections requested for this class.</p>')+'</article>'
     save=async d=>{
      if(roster.some((s,i)=>old[i]&&old[i]!==d['s'+i]&&requests.some(r=>r.id===s.key&&r.date===date&&r.state==='Pending')))throw Error('A correction is already pending for this student and date. Check Reviews before resubmitting.')
      const fresh=old.filter(v=>!v).length
      const changes=old.filter((v,i)=>v&&d['s'+i]!==v).length
      if(!fresh&&!changes)return 'Attendance already saved. No changes to submit.'
      const warning=caution(date)
      if(fresh&&isClosed(date))throw Error(warning+'. Ask the administrator to mark a working day or record attendance. Existing records have not changed.')
      if(warning&&!confirm(date+' · '+warning+' Submit attendance anyway?'))return 'Attendance submission cancelled.'
      for(let start=0;start<roster.length;start+=10){
      const batch=writeBatch(db)
      roster.slice(start,start+10).forEach((s,j)=>{
       const i=start+j
       const status=d['s'+i]
       if(!old[i])batch.set(ref(A,s.key+'_'+date),{studentId:s.key,date,status})
       else if(status!==old[i])batch.set(doc(collection(db,E)),{uid,kind:'Correction',state:'Pending',created:new Date().toISOString(),date,id:s.key,status,previous:old[i],details:g.label+' · '+label(s)+' · '+old[i]+' → '+status})
      })
      await batch.commit()
      }
      return [fresh?'Attendance saved for '+fresh+' student(s).':'',changes?changes+' correction request(s) sent for administrator approval.':''].join(' ').trim()
     }
    }
   }
  }
  root.innerHTML=`<div class="tbar"><strong>${h(me?.name||'Staff workspace')}</strong>${!admin?button('logout','Sign out'):''}</div><nav>${tabs.map(t=>button(t,t)).join('')}</nav><section><h2>${page}</h2><output></output>${body}</section>`
  if(admin){
   const pending=entries.filter(r=>r.state==='Pending')
   const reviewTab=$('nav [data-task="Reviews"]')
   reviewTab.textContent=page==='Reviews'?'Reviews ('+pending.length+')':'Reviews'
   if(page==='Reviews'){
    root.dataset.pending=pending.map(r=>r.key).sort().join(',')
   }
  }
  if(page==='Teachers'){
   if(editing)collectSchedule=scheduleEditor(root,editing,admin.classes)
   else enhanceDirectory(root,team)
  }
  if(!admin){
   root.className='portal'+(page==='Overview'?' home':'')
   root.insertAdjacentHTML('beforeend','<style>'+portalStyle+'</style>')
   decorate(root,me,groups,entries,page,button)
   if(page==='Attendance'&&$('section form')){
    $('section form').insertAdjacentHTML('beforebegin','<p class="calWarn"></p>')
    attendanceNote($('.calWarn'),()=>date)
   }
  }
  if(!admin&&['Attendance','Marks','Leave','My attendance','Monthly report'].includes(page)){
   $('section h2').insertAdjacentHTML('afterend',button(page,'Refresh saved records'))
  }
  all('nav button').find(b=>b.dataset.task===page)?.classList.add('go')
 }
 root.reloadReviews=()=>{if(page==='Reviews'&&!root.inert)busy(render)}
 busy(render)
}
async function review(r,approve,admin){
 if(approve&&r.kind==='Correction'&&!confirm('Approve attendance change for '+r.date+'?\n'+r.details))return
 await runTransaction(db,async tx=>{
  const target=ref(E,r.key)
  const current=(await tx.get(target)).data()
  if(current?.state!=='Pending')throw Error('Request already processed.')
  if(approve){
   if(current.uid!==r.uid||current.kind!==r.kind||current.created!==r.created)throw Error('Request changed. Refresh and try again.')
   const t=(await tx.get(ref(T,r.uid))).data()
   if(!t?.active)throw Error('Inactive profile.')
   const check=async id=>{
    const s=(await tx.get(ref('school_students',id))).data()
    if(!s||!t.access[s.className]?.[s.section])throw Error('Class assignment changed.')
    return s
   }
   if(r.kind==='Correction'){
    const s=await check(r.id)
    const a=ref(A,r.id+'_'+r.date)
    const old=(await tx.get(a)).data()
    if(old?.status!==r.previous||old.studentId!==r.id||old.date!==r.date||!statuses.includes(r.status))throw Error('Record changed. Reject and request a new correction.')
    
    tx.update(a,{status:r.status})
   }
   if(r.kind==='Marks'){
    const g=t.groups.find(x=>x.id===r.group)
    if(!g?.subjects.includes(r.subject)||!Object.hasOwn(examinations,r.exam)||!(r.maximum>0&&Number.isFinite(r.maximum))||!r.marks.length||r.marks.length>450)throw Error('Check subjects and marks.')
    const year=normalizeSchoolAcademicYear(admin.year)
    const requestYear=normalizeSchoolAcademicYear(current.year)
    if(!requestYear)throw Error('This marks request has no valid academic year.')
    if(year!==requestYear)throw Error('This request is for '+formatAcademicYear(requestYear)+'. Switch to that academic year before approving.')
    const changes=[],summary=[]
    for(const m of r.marks){
     const s=await check(m.id)
     if(s.className!==g.name||s.section!==g.section)throw Error('Student moved classes.')
     const a=examResultRef(year,r.exam,m.id)
     const old=(await tx.get(a)).data()||{}
     const marks=(old.marks||[]).filter(x=>x.subject.toLowerCase()!==r.subject.toLowerCase())
     const absent=m.v==='AB',obtained=absent?0:Number(m.v)
     if(!Number.isFinite(obtained)||obtained<0||obtained>r.maximum)throw Error('Invalid score')
     marks.push({subject:r.subject,obtained,maximum:r.maximum,absent})
     const passMark=old.passMark??33
     summary.push(s.name+' · '+m.v+'/'+r.maximum)
     changes.push([a,{...old,marks,passMark,remarks:old.remarks||'',calculation:admin.calculateReport(marks,passMark),academicYear:year,examId:r.exam,studentId:m.id,attendancePeriodId:year+'_'+r.exam,version:crypto.randomUUID(),updatedAt:serverTimestamp()}])
    }
    if(!confirm('Publish or replace '+r.subject+' · '+examinations[r.exam]+' · '+formatAcademicYear(year)+'?\n'+summary.join('\n')))throw Error('Cancelled')
    changes.forEach(([a,data])=>tx.set(a,data))
   }
  }
  tx.update(target,{state:approve?'Approved':'Rejected',reviewedBy:auth.currentUser.uid})
 })
}

function enhanceDirectory(root,team){
 const search=root.querySelector('#findStaff')
 const filter=root.querySelector('#staffStatus')
 const apply=()=>root.querySelectorAll('tbody tr').forEach((row,i)=>{
  if(team[i])row.hidden=!row.textContent.toLowerCase().includes(search.value.trim().toLowerCase())||(filter.value!=='All'&&!!team[i].active!==(filter.value==='Active'))
 })
 search.oninput=filter.onchange=apply
}
function scheduleEditor(root,teacher,classes){
 const form=root.querySelector('section form'),el=name=>form.elements.namedItem(name)
 const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
 const list=form.querySelector('#periods'),preview=form.querySelector('#weekly')
 const subjects=i=>(el('group'+i)?.value||'').split(',').map(x=>x.trim()).filter(Boolean)
 const title=i=>classes[i].name+' · '+classes[i].section
 const help=(name,s)=>{if(el(name))el(name).placeholder=s}
 help('full','e.g. Anita Sharma');help('email','e.g. teacher@example.com');help('phone','e.g. 9876543210')
 help('pass','At least 8 characters');help('existing','Paste the UID from Firebase Authentication')
 const toggle=form.querySelector('#reveal')
 if(toggle){
  const mode=form.querySelector('#loginMode')
  mode.onchange=()=>{
   const link=mode.value==='link'
   for(const control of [el('existing'),el('pass')]){
    const visible=control.name==='existing'?link:!link
    control.closest('label').style.display=visible?'':'none'
    control.disabled=!visible
    control.required=visible
    if(!visible)control.value=''
   }
   toggle.style.display=link?'none':''
   el('pass').type='password'
   toggle.textContent='Show password'
   form.querySelector('#loginHint').textContent=link?'In Firebase Authentication → Users, copy the User UID beside the same email in this project.':'Enter a temporary password of at least 8 characters. Share it privately and ask the teacher to change it after signing in.'
  }
  mode.onchange()
 }
 if(toggle)toggle.onclick=()=>{const p=el('pass');p.type=p.type==='password'?'text':'password';toggle.textContent=p.type==='password'?'Show password':'Hide password'}
 const rows=()=>Array.from(list.children)
 const read=()=>rows().map(row=>{
  const [day,start,end,c,s]=Array.from(row.querySelectorAll('select,input'),x=>x.value)
  return {day,start,end,classId:c,subject:s}
 })
 const describe=p=>[p.day,p.start+' – '+p.end,classes.find(x=>String(x.id)===p.classId)?.name+' · '+classes.find(x=>String(x.id)===p.classId)?.section,p.subject]
 const ordered=()=>read().sort((a,b)=>days.indexOf(a.day)-days.indexOf(b.day)||a.start.localeCompare(b.start))
 const issue=(items,team=[])=>{
  for(const [i,p] of items.entries()){
   if(!p.classId||!p.subject||!p.start||!p.end)return 'Complete period '+(i+1)+' or remove it.'
   if(p.start>=p.end)return 'Period '+(i+1)+' must end after it starts.'
   const overlaps=x=>x.day===p.day&&x.start<p.end&&p.start<x.end
   if(items.slice(0,i).some(overlaps))return 'This teacher has overlapping periods on '+p.day+'.'
   const other=team.find(t=>t.active&&t.key!==teacher.key&&t.periods?.some(x=>x.classId===p.classId&&overlaps(x)))
   if(other)return 'This section is already scheduled with '+other.name+' on '+p.day+' at '+p.start+'.'
  }
  return ''
 }
 function update(){
  const items=ordered(),warning=issue(read())
  preview.innerHTML=warning?'<p role="alert">'+h(warning)+'</p>':items.length?table(['Day','Time','Section','Subject'],items.map(p=>describe(p).map(h))):'<p>Add a period to preview the week.</p>'
 }
 function refresh(row,period){
  const [,c,s]=row.querySelectorAll('select')
  const id=period?.classId??c.value,subject=period?.subject??s.value
  c.innerHTML='<option value="">Select section</option>'+classes.map((x,i)=>subjects(i).length?'<option value="'+h(x.id)+'">'+h(title(i))+'</option>':'').join('')
  c.value=id
  if(!c.value)c.value=''
  const i=classes.findIndex(x=>String(x.id)===c.value)
  s.innerHTML='<option value="">Select subject</option>'+options(subjects(i),subject)
  s.value=subjects(i).includes(subject)?subject:''
 }
 classes.forEach((c,i)=>{
  help('group'+i,['e.g. English, Mathematics','e.g. Science, Hindi','e.g. Computer, GK','e.g. English, EVS'][i%4])
  el('group'+i).onchange=()=>{rows().forEach(r=>refresh(r));update()}
 })
 function add(p={}){
  const row=document.createElement('div')
  row.className='periodLine'
  row.innerHTML='<label>Day<select required>'+options(days,p.day)+'</select></label><label>From<input required type="time" value="'+h(p.start||'')+'"></label><label>To<input required type="time" value="'+h(p.end||'')+'"></label><label>Class<select required></select></label><label>Subject<select required></select></label><button type="button">Remove</button>'
  list.append(row);refresh(row,p)
  row.querySelector('button').onclick=()=>{row.remove();update()}
  row.onchange=e=>{if(e.target===row.querySelectorAll('select')[1])refresh(row);update()}
  update()
 }
 form.querySelector('#addPeriod').onclick=()=>{
  if(!classes.some((_,i)=>subjects(i).length)){preview.textContent='First enter subjects beside an assigned section above.';return}
  add()
 }
 ;(teacher.periods||[]).forEach(add);update()
 return async()=>{
  const warning=issue(read(),await staffList())
  if(warning)throw Error(warning)
  const periods=ordered(),notes=el('notes').value
  return {periods,notes,schedule:[...periods.map(p=>describe(p).join(' | ')),notes].filter(Boolean).join('\n')}
 }
}

function decorate(root,me,groups,entries,page,button){
 const today=new Date(day()+'T12:00:00')
 const weekday=today.toLocaleDateString('en-IN',{weekday:'long'})
 const periods=(me.periods||[]).filter(p=>p.day===weekday).sort((a,b)=>a.start.localeCompare(b.start))
 const $=s=>root.querySelector(s)
 const nav=$('nav'),section=$('section')
 const icons=['M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','M5 5h14v16H5z M9 3h6v4H9z M8 14l3 3 5-6','M4 20V9m8 11V4m8 16V12','M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4','M12 6Q6 2 2 5v14q5-3 10 0 5-3 10 0V5q-5-3-10 1v13','M3 5h18v16H3z M3 10h18 M8 3v4m8-4v4','M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2','M3 12L21 3l-6 18-4-7z M11 14L21 3','M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3']
 icons.push(icons[5])
 nav.querySelectorAll('button').forEach((b,i)=>{
 b.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[i]+'"/></svg>')
 if(b.dataset.task===page)b.setAttribute('aria-current','page')
 })
 const bar=$('.tbar'),heading=section.querySelector('h2')
 const year=today.getFullYear()
 bar.innerHTML='<strong>Teacher portal</strong><span class="year">Academic year '+year+'–'+String(year+1).slice(-2)+'</span><details class="teacherAccount"><summary aria-label="Teacher profile and logout"><i>'+h(me.name.trim().split(/\s+/).map(s=>s[0]).slice(0,2).join('').toUpperCase())+'</i><span>'+h(me.name)+'</span> ▾</summary><div>'+button('Password','Change password')+button('logout','Logout')+'</div></details>'
 const account=bar.querySelector('.teacherAccount')
 root.onpointerdown=ev=>{if(!account.contains(ev.target))account.open=false}
 root.onkeydown=ev=>{
  if(ev.key==='Escape'&&account.open){
   account.open=false
   account.querySelector('summary').focus()
  }
 }
 account.onfocusout=ev=>{if(ev.relatedTarget&&!account.contains(ev.relatedTarget))account.open=false}

 read('school_academic_year','current').then(r=>{
  const session=normalizeSchoolAcademicYear(r?.value)
  if(session)bar.querySelector('.year').textContent='Academic year '+formatAcademicYear(session)
 }).catch(()=>{})
 nav.querySelector('[data-task=Timetable]').after(nav.querySelector('[data-task=Calendar]'))
 nav.querySelectorAll('button')[7].insertAdjacentHTML('beforebegin','<small>Personal</small>')
 let branding={}
 try{branding=JSON.parse(localStorage.getItem('school_branding')||'{}')||{}}catch{}
 const school=String(branding.schoolName||'').trim()||'Kids Enlighten Academy'
 if(page==='Calendar')openCalendar($('#teacherCalendar'),false,groups,school)
 if(page==='Overview'){
   section.insertAdjacentHTML('beforeend','<button type="button" class="calNotice" data-task="Calendar"></button>')
   reminders($('.calNotice'),groups)
 }
 const logo=String(branding.logo||'')
 nav.insertAdjacentHTML('afterbegin','<div class="brand"></div><small>Workspace</small>')
 function addBrand(target){
  const img=document.createElement('img')
  img.alt='';img.className='schoolEmblem'
  img.onerror=()=>{if(img.getAttribute('src')==='/school-logo.png')img.remove();else img.src='/school-logo.png'}
  img.src=/^(data:image\/|https:\/\/|\/[^/])/i.test(logo)?logo:'/school-logo.png'
  const name=document.createElement('span')
  name.textContent=school
  target.replaceChildren(img,name)
 }
 addBrand(nav.querySelector('.brand'))
 const mobile=document.createElement('div')
 mobile.className='mobileSchool'
 addBrand(mobile)
 bar.prepend(mobile)
 root.querySelector('.portalCredit')?.remove()
 section.insertAdjacentHTML('afterend','<div class="portalCredit"><div>© '+year+' '+h(school)+'</div><div class="maker"><img src="/smythworld-logo.png" alt=""><span>Developed by <a href="https://smythworld.netlify.app/" target="_blank" rel="noopener noreferrer">SmythWorld IT Solutions</a></span></div><div class="contactLinks"><a href="https://smythworld.netlify.app/" target="_blank" rel="noopener noreferrer">Website</a> · <a href="https://wa.me/919635471621" target="_blank" rel="noopener noreferrer">WhatsApp</a> · <a href="tel:+919635471621">+91 96354 71621</a></div></div>')
 const maker=root.querySelector('.maker img')
 maker.onerror=()=>maker.remove()

 nav.insertAdjacentHTML('beforeend',button('logout','Sign out'))
 nav.lastElementChild.insertAdjacentHTML('afterbegin','<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M10 3H3v18h7M8 12h13m-5-5 5 5-5 5"/></svg>')
 heading.insertAdjacentHTML('afterend','<small>'+h(today.toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'}))+'</small>')
 if(page==='Overview'){
  const subjectCount=new Set(groups.flatMap(g=>g.subjects.map(s=>s.trim().toLowerCase()))).size
  const stats=[[groups.length,'Assigned classes'],[subjectCount,'Subjects'],[periods.length,'Periods today']]
  const classes=table(['Class','Subjects','Attendance','Action'],groups.map((g,i)=>['<b>'+h(g.label.replace(' · ','-'))+'</b>',h(g.subjects.join(', ')),'<span class="state">Checking…</span>',button('section'+i,'Open attendance')]))
  const slots=periods.map(p=>'<div class="slot"><span>'+h(p.start)+' – '+h(p.end)+'</span><b>'+h(p.subject)+'</b><span>'+h(groups.find(g=>String(g.id)===String(p.classId))?.label)+'</span></div>').join('')
  heading.insertAdjacentHTML('beforebegin','<div class="quick">'+button('Attendance','Take attendance')+button('Marks','Enter marks')+'</div>')
  section.insertAdjacentHTML('beforeend','<div class="metrics">'+stats.map(([n,label])=>'<div><b>'+n+'</b>'+label+'</div>').join('')+'</div><article><h3>My classes</h3>'+classes+'</article><article><header><h3>Today’s timetable</h3>'+button('Timetable','View full week →')+'</header>'+(slots||'<p>No periods scheduled for '+weekday+'.</p>')+'</article>')
  const stamp=day()
  section.querySelectorAll('.state').forEach(async (node,i)=>{
   const g=groups[i]
   try{
    const roster=await rows('school_students',eq('className',g.name),eq('section',g.section))
    const saved=await classRecords(roster,[eq('date',stamp)])
    const n=saved.filter(list=>list.some(a=>statuses.includes(a.status))).length
    const complete=n>0&&n===roster.length
    node.textContent=!roster.length?'No students':complete?'Submitted':n?'Partial ('+n+'/'+roster.length+')':'Pending'
    node.dataset.kind=!roster.length?'empty':complete?'done':'pending'
    node.closest('tr').querySelector('button').textContent=complete?'View attendance':n?'Continue attendance':'Take attendance'
   }catch{node.textContent='Unavailable'}
  })
 }
 if(page==='Attendance'&&$('form')){
  const form=$('form'),selects=Array.from(form.querySelectorAll('select'))
  form.insertAdjacentHTML('afterbegin','<div class="tally" aria-live="polite"></div><input type="search" aria-label="Search students" placeholder="Search by name or roll number">')
  function count(){
   selects.forEach(s=>s.dataset.status=s.value)
   $('.tally').innerHTML=statuses.map(k=>'<b data-status="'+k+'">'+k+' '+selects.filter(s=>s.value===k).length+'</b>').join('')
  }
  form.addEventListener('change',count);count()
  form.querySelector('input[type=search]').oninput=e=>selects.forEach(s=>{const tr=s.closest('tr');tr.hidden=!tr.cells[0].textContent.toLowerCase().includes(e.target.value.trim().toLowerCase())})
  form.querySelector('button.go').textContent='Save full class attendance'
 }
}
const portalStyle=`
#staff.portal .teacherAccount{position:relative;margin-left:auto;z-index:40}
#staff.portal .teacherAccount summary{display:flex;align-items:center;gap:8px;cursor:pointer;min-height:44px;list-style:none}
#staff.portal .teacherAccount summary::-webkit-details-marker{display:none}
#staff.portal .teacherAccount summary span{max-width:32vw;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
#staff.portal .teacherAccount>div{position:absolute;right:0;top:100%;background:white;border:1px solid #dbe3ee;border-radius:10px;padding:5px;width:195px;box-shadow:0 8px 24px #142e5025}
#staff.portal .teacherAccount button{width:100%;text-align:left;min-height:44px;border:0;background:white;color:#142e50}
#staff.portal .teacherAccount button[data-task="logout"]{color:#a72134;border-top:1px solid #edf1f5}
#staff.portal .teacherAccount button:hover,#staff.portal .teacherAccount button:focus-visible{background:#edf3fb}
@media(max-width:600px){#staff.portal .teacherAccount summary span{display:none}}
#staff.portal{display:grid;grid-template-columns:235px minmax(0,1fr);grid-template-rows:auto 1fr;min-height:100vh;max-width:none;padding:0;background:#f3f6fb;color:#152d49;font:15px/1.5 system-ui}
#staff.portal *{box-sizing:border-box}
#staff.portal nav{grid-column:1;grid-row:1/3;display:flex;align-items:stretch;flex-direction:column;flex-wrap:nowrap;background:#102746;padding:22px 14px;margin:0;gap:5px}
#staff.portal nav button{display:flex;align-items:center;gap:13px;background:transparent;color:#cfdeef;border:none;text-align:left;padding:13px;margin:0;font-size:14px}
#staff.portal nav button:is(:hover,.go){background:#255ccb;color:white}
#staff.portal .brand{color:white;font-size:19px;font-weight:750;padding:8px 14px 22px;border-bottom:1px solid #34506e;margin-bottom:16px}
#staff.portal small{display:block;color:#556c83;font-size:13px;font-weight:500}
#staff.portal .brand small{color:#8ee3da;margin-top:6px}
#staff.portal .tbar{grid-column:2;border-radius:0;background:white;color:#142e50;margin:0;padding:12px 4%;border-bottom:1px solid #dfe7ef;font-size:14px}
#staff.portal .tbar i{display:inline-grid;place-items:center;background:#d7f5ed;color:#066b61;border-radius:50%;width:38px;height:38px;margin-right:10px;font-style:normal}
#staff.portal section{grid-column:2;min-width:0;margin:clamp(12px,3vw,42px);align-self:start;padding:clamp(14px,2vw,30px)}
#staff.portal section h2{font-size:clamp(24px,3vw,34px);letter-spacing:-.04em;margin:5px 0 20px}
#staff.portal.home section{background:none;box-shadow:none;padding:0}
#staff.portal .metrics,#staff.portal .panes{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin:24px 0}
#staff.portal .panes{grid-template-columns:1fr 1fr}
#staff.portal article,#staff.portal .metrics div{background:white;border:1px solid #dee7f1;border-radius:16px;padding:20px;box-shadow:0 4px 10px #10274605;min-width:0}
#staff.portal .metrics div{font-size:14px;color:#52667c}
#staff.portal .metrics b{display:block;color:#215abe;font-size:32px}
#staff.portal .metrics div:nth-child(2) b{color:#087865}
#staff.portal .metrics div:nth-child(3) b{color:#ac570c}
#staff.portal .metrics div:last-child b{color:#7144bd}
#staff.portal h3{margin:0 0 14px;font-size:19px}
#staff.portal .classRow,#staff.portal .slot{display:flex;align-items:center;gap:12px;width:100%;text-align:left;padding:15px 8px;border:0;border-top:1px solid #e3eaf2;border-radius:0;margin:0;overflow-wrap:anywhere}
#staff.portal .classRow b{padding:8px;background:#eaf1ff;color:#2054a5;border-radius:8px;white-space:nowrap}
#staff.portal .classRow span{flex:1}
#staff.portal .quick button:first-child{background:#2259ce;color:white;border-color:#2259ce}
#staff.portal .tally{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0}
#staff.portal .tally b{padding:7px 12px;border-radius:20px}
#staff.portal [data-status=Present]{background:#e0f8ed;color:#076343}
#staff.portal [data-status=Absent]{background:#ffe7e9;color:#aa203b}
#staff.portal [data-status=Late]{background:#fff0d6;color:#904705}
#staff.portal button:focus-visible{outline:3px solid #63b5fa}
@media(max-width:950px){#staff.portal{display:block}#staff.portal nav{flex-direction:row;overflow:auto;padding:8px}#staff.portal nav button{white-space:nowrap;padding:11px}#staff.portal .brand{display:none}#staff.portal .metrics{grid-template-columns:1fr 1fr;gap:10px}#staff.portal .panes{grid-template-columns:1fr}#staff.portal .metrics div{padding:12px}#staff.portal .tscroll table{min-width:0}#staff.portal td,#staff.portal th{padding:7px 4px;font-size:13px}#staff.portal td select{padding:9px 4px;margin:0}}
@media print{#staff.portal{display:block;background:white}#staff.portal nav,#staff.portal .tbar{display:none}#staff.portal section{margin:0;padding:0;box-shadow:none}}#staff.portal{background:#f3f5f8;color:#142139;grid-template-columns:235px minmax(0,1fr)}
#staff.portal nav{background:white;border-right:1px solid #dce2ea;padding:16px 12px;gap:4px}
#staff.portal nav button{color:#25344a;font-weight:500;padding:12px}
#staff.portal nav button:is(:hover,.go){background:#e7edf6;color:#102e59;font-weight:650}
#staff.portal nav small{font-size:11px;text-transform:uppercase;letter-spacing:1px;font-weight:700;padding:20px 12px 6px;border-top:1px solid #dfe4ec;margin-top:12px}
#staff.portal nav .brand{display:flex;align-items:center;gap:10px;color:#10294e;font-size:17px;line-height:1.35;border:0;padding:10px;margin:0}
#staff.portal nav button:last-child{margin-top:auto;border-top:1px solid #dde3ea;border-radius:0}
#staff.portal .tbar{gap:12px;justify-content:flex-start;padding:14px 3.5%;margin:0}
#staff.portal .tbar strong{margin-right:auto;font-size:19px}
#staff.portal .tbar i{color:#21324c;background:#edf0f4;margin:0;font-style:normal;font-weight:700}
#staff.portal .year{border-right:1px solid #d7dce5;padding-right:20px}
#staff.portal section{box-shadow:none;border-radius:10px}
#staff.portal section h2{margin:0;line-height:1.2}
#staff.portal section>small{margin:5px 0 24px;font-size:15px}
#staff.portal .quick{float:right}
#staff.portal button{font-size:14px;border-radius:6px}
#staff.portal .quick button{padding:11px 18px;border:1px solid #192f4c}
#staff.portal .quick button:first-child,#staff.portal form button.go{background:#172f51;color:white;border-color:#172f51}
#staff.portal .metrics,#staff.portal article{clear:both;background:white;border:1px solid #d8dfe8;box-shadow:none;border-radius:10px;margin:22px 0;padding:20px 24px}
#staff.portal .metrics{grid-template-columns:repeat(3,1fr);gap:0;text-align:center;padding:16px 0}
#staff.portal .metrics div{border:none;box-shadow:none;padding:0 6px;border-radius:0;color:#32415a}
#staff.portal .metrics div+div{border-left:1px solid #dce2ea}
#staff.portal .metrics div:nth-child(n) b{color:#142139;font-size:29px;line-height:1.3}
#staff.portal article button{background:none;padding:0;color:#173f7d;text-decoration:underline;text-underline-offset:3px;border:none;font-weight:500}
#staff.portal article button:hover{color:#091e40}
#staff.portal article header{display:flex;justify-content:space-between;align-items:baseline;background:none;padding:0;color:inherit}
#staff.portal article .tscroll{margin:0}
#staff.portal .slot{display:grid;grid-template-columns:1fr 1fr .6fr}
#staff.portal article th{background:#f0f3f7}
#staff.portal article table{min-width:0}
#staff.portal .state:before{content:'';display:inline-block;width:9px;height:9px;border-radius:100%;background:#94a3b8;margin-right:8px}
#staff.portal .state[data-kind=done]:before{background:#23965a}
#staff.portal .state[data-kind=pending]:before{background:#e6a112}
@media(max-width:950px){#staff.portal nav .brand,#staff.portal nav small{display:none}#staff.portal nav button:last-child{margin:0;border:0}#staff.portal .tbar{display:flex}#staff.portal nav{padding:6px}}
@media(max-width:680px){#staff.portal .year{display:none}#staff.portal .quick{float:none;display:flex;margin:12px 0}#staff.portal .quick button{padding:10px;flex:1}#staff.portal .metrics div{font-size:12px}#staff.portal article{padding:13px}#staff.portal.home table thead{display:none}#staff.portal.home table tr{display:grid;grid-template-columns:1fr 1.4fr;align-items:center;border-top:1px solid #ddd;padding:8px 0}#staff.portal.home table td{border:none}#staff.portal .slot{font-size:13px;grid-template-columns:1.4fr 1fr .65fr;gap:4px}#staff.portal h3{font-size:16px}}
@media print{#staff.portal nav,#staff.portal .tbar{display:none}}
#staff.portal{grid-template-rows:auto 1fr auto}
#staff.portal nav{grid-row:1/4}
#staff.portal nav .brand{flex-direction:column;text-align:center;font-size:17px;overflow-wrap:anywhere}
#staff.portal .schoolEmblem{width:76px;height:76px;object-fit:contain;flex:none}
#staff.portal .mobileSchool{display:none}
#staff.portal .portalCredit{grid-column:2;text-align:center;border-top:1px solid #dce3ee;padding:16px 10px 22px;color:#50627b;font:13px/1.7 system-ui}
#staff.portal .maker{display:flex;gap:7px;align-items:center;justify-content:center;margin:4px 0}
#staff.portal .maker img{width:30px;height:30px;object-fit:contain}
#staff.portal .portalCredit a{color:#173f70;text-decoration:none;font-weight:600}
#staff.portal .portalCredit a:hover{text-decoration:underline}
@media(max-width:950px){#staff.portal nav .brand{display:none}#staff.portal .mobileSchool{display:flex;align-items:center;gap:10px;font-weight:700;font-size:16px;flex:1}#staff.portal .mobileSchool img{width:44px;height:44px}#staff.portal .tbar strong{display:none}#staff.portal .tbar{flex-wrap:wrap}}
@media(max-width:560px){#staff.portal .mobileSchool{flex-basis:100%}#staff.portal .tbar{gap:6px}}
@media print{#staff.portal .contactLinks{display:none}}
`
// Bound each group to stay within the access-call budget for student checks.
async function classRecords(roster,filters){
 const groups=[]
 for(let i=0;i<roster.length;i+=5)groups.push(roster.slice(i,i+5))
 const batches=await Promise.all(groups.map(async group=>{
  try{return await rows(A,where('studentId','in',group.map(s=>s.key)),...filters)}
  catch(e){
   if(e.code!=='permission-denied'&&e.code!=='invalid-argument'&&e.code!=='failed-precondition')throw e
   if(e.code==='failed-precondition'&&filters.length>1)throw e
   return (await Promise.all(group.map(s=>rows(A,eq('studentId',s.key),...filters)))).flat()
  }
 }))
 const map=new Map(roster.map(s=>[s.key,[]]))
 for(const batch of batches)for(const record of batch)map.get(record.studentId)?.push(record)
 return roster.map(s=>map.get(s.key))
}
let useIndex=true
async function monthRecords(roster,month){
 if(useIndex)try{
  return await classRecords(roster,[where('date','>=',month+'-01'),where('date','<=',month+'-31')])
 }catch(e){if(e.code!=='failed-precondition')throw e;useIndex=false}
 return (await classRecords(roster,[])).map(items=>items.filter(x=>x.date.startsWith(month)))
}
