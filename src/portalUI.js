import './portalUI.css'
const paths={
 calendar:'M3 5h18v16H3z M3 10h18 M8 3v4m8-4v4M8 14h2m4 0h2M8 17h2',
 dashboard:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',
 students:'M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 4q6 4 0 7m1 4q4 1 4 6',
 teachers:'M5 21q0-7 7-7t7 7M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
 classes:'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
 attendance:'M3 5h18v16H3z M3 10h18 M8 3v4m8-4v4M8 15l3 3 5-5',
 fees:'M3 6h18v14H3zM3 11h18M7 16h4',
 examinations:'M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4',
 reports:'M5 3h10l4 4v14H5zM9 10h6m-6 4h6m-6 4h4',
 branding:'M3 4h18v16H3z M3 17l6-6 5 5 3-3 4 4M16 8h1',
 backup:'M4 14v6h16v-6M12 3v12m-5-5 5 5 5-5',
 promotion:'M4 17l7-7 4 4 6-8m-6 0h6v6',
 menu:'M3 5h18M3 12h18M3 19h18',
 bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 2 4 0',
 exit:'M10 3H3v18h7M8 12h13m-5-5 5 5-5 5',
 'bulk-marks':'M4 20V9m8 11V4m8 16V12'
}
export const icon=k=>`<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]||paths.reports}"/></svg>`
const labels={dashboard:'Home',students:'Students',attendance:'Attendance',fees:'Fees'}
let collapsed=false
export function chrome(page,year,logo){
 const layout=document.querySelector('.layout'),nav=layout.querySelector('.sidebar')
 layout.classList.add('kea');layout.dataset.view=page
 const img=nav.querySelector('img')
 img.onerror=()=>{img.onerror=null;img.src='/school-logo.png'}
 img.src=logo||'/school-logo.png'
 nav.insertAdjacentHTML('afterbegin','<button class="drawerClose" aria-label="Close menu">×</button>')
 const header=layout.querySelector('.main>header')
 header.insertAdjacentHTML('beforebegin',`<div class="topline"><button class="menuToggle" aria-label="Toggle menu">${icon('menu')}</button><span class="mobileName"></span><button data-page="promotion" class="yearPick" title="Manage academic year">Academic year · ${year} ⌄</button><button id="pendingStaff" data-page="staff-reviews">${icon('bell')}<b id="approvalNumber">…</b></button><button class="account" title="Account and sign out"><i>AD</i><span>Administrator ⌄</span></button><div class="accountBox" hidden><button id="accountLogout">Sign out</button></div></div>`)
 layout.querySelector('.mobileName').textContent=nav.querySelector('h2').textContent
 layout.insertAdjacentHTML('beforeend',`<button class="shade" aria-label="Close menu"></button><div class="dock">${Object.entries(labels).map(([k,v])=>`<button data-page="${k}" class="${k===page?'selected':''}">${icon(k)}${v}</button>`).join('')}<button class="more">${icon('menu')}More</button></div>`)
 const small=matchMedia('(max-width: 960px)')
 const toggle=()=>{if(small.matches)layout.classList.toggle('openMenu');else{collapsed=!collapsed;layout.classList.toggle('compact',collapsed)}}
 layout.classList.toggle('compact',collapsed)
 layout.querySelectorAll('.menuToggle,.more,.shade,.drawerClose').forEach(b=>b.onclick=toggle)
 layout.querySelector('.account').onclick=()=>{const box=layout.querySelector('.accountBox');box.hidden=!box.hidden}
 layout.querySelector('#accountLogout').onclick=()=>nav.querySelector('#logoutButton').click()
 layout.onkeydown=e=>{if(e.key==='Escape'){layout.classList.remove('openMenu');layout.querySelector('.accountBox').hidden=true}}
 if(page==='dashboard')header.insertAdjacentHTML('beforeend',`<div class="dashQuick"><button data-page="new-student">＋ Add student</button><button data-page="attendance">${icon('attendance')} Take attendance</button><button data-page="exam-report-cards">Report cards</button></div>`)
 window.scrollTo(0,0)
}
export function overview(students,teachers,classes){
 return `<div class="kpis">${[['students','Students',students],['teachers','Teachers',teachers],['classes','Classes',classes],['attendance','Attendance','<span id="dailyPercent">—</span>']].map(([key,label,value])=>`<button data-page="${key}"><span>${icon(key)}${label}</span><strong>${value}</strong></button>`).join('')}</div>
 <div class="overviewGrid">
 <section class="rollBox"><h2>Attendance overview</h2><div class="rollBody"><div class="ring"><b>—</b></div><div class="key"><div>Present <b id="here">—</b></div><div>Late <b id="late">—</b></div><div>Absent <b id="away">—</b></div></div></div><small id="dailyCount">Loading today’s attendance…</small></section>
 <section class="feeBox"><h2>Fee collection</h2><strong id="thisMonth">—</strong> <small>This month</small><div id="feePlot"></div><small>Session collected <b id="dashboardFeeReceived">—</b> · Pending <b id="dashboardFeePending">—</b></small></section>
 <section class="reviewsBox"><h2>Pending approvals</h2>${[['Correction','Attendance correction','attendance'],['Leave','Leave request','teachers'],['Marks','Exam marks','reports']].map(([kind,label,key])=>`<button data-page="staff-reviews" data-kind="${kind}">${icon(key)}<span>${label}<small>Checking…</small></span><b>Review ›</b></button>`).join('')}</section>
 </div>`
}
export function showPending(items){
 const count=document.querySelector('#approvalNumber')
 if(!count)return
 count.textContent=items?items.length:'!'
 count.parentElement.setAttribute('aria-label',items?'Teacher approvals '+items.length:'Approvals unavailable')
 document.querySelectorAll('.reviewsBox button').forEach(b=>{
 const n=items?.filter(x=>x.kind===b.dataset.kind).length
 b.querySelector('small').textContent=items?n+' request'+(n===1?'':'s')+' pending':'Unavailable'
 })
}
export function rollStats(list){
 const n=k=>list.filter(r=>r.status===k).length,p=n('Present'),l=n('Late'),a=n('Absent'),total=p+l+a
 const pct=total?Math.round(100*(p+l)/total)+'%':'—'
 const ring=document.querySelector('.ring')
 ring.style.background=total?'conic-gradient(#159b88 '+100*p/total+'%,#df9a36 0 '+100*(p+l)/total+'%,#ced7e3 0)':'#e7edf5'
 ring.firstChild.textContent=document.querySelector('#dailyPercent').textContent=pct
 for(const [id,v] of Object.entries({here:p,late:l,away:a}))document.getElementById(id).textContent=v
 document.querySelector('#dailyCount').textContent=total+' marked today · Late counts as present'
}
export function feeChart(host,receipts,date,inr){
 if(!host?.isConnected)return
 const m=Number(date.slice(5,7))
 const sums=Array.from({length:m},(_,i)=>receipts.reduce((sum,r)=>sum+(!r.useCredit&&r.date?.slice(0,7)===date.slice(0,5)+String(i+1).padStart(2,'0')?r.amount:0),0))
 const peak=Math.max(1,...sums)
 document.querySelector('#thisMonth').textContent=inr(sums.at(-1))
 host.innerHTML=sums.map((v,i)=>`<div title="${inr(v)}"><i style="height:${v/peak*88}px"></i>${new Date(2026,i,1).toLocaleString('en',{month:'short'})}</div>`).join('')
}
