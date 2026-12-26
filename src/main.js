import {resetCalendar,reminders,attendanceNote,caution,openCalendar} from './calendarFeed.js'
import {previewReport} from './reportPrint.js'
import { onSnapshot, collection, query, where, runTransaction, doc } from 'firebase/firestore'
import { db as syncDB } from './firebase.js'
let stopInbox,stopRoll,livePending=[],rollDirty=false
function bindInbox(){
 stopInbox?.()
 stopInbox=onSnapshot(query(collection(syncDB,'staff_entries'),where('state','==','Pending')),snap=>{
  reviewItems=snap.docs.map(d=>d.data())
  livePending=snap.docs.map(d=>d.id).sort()
  paintInbox()
 },err=>{console.error(err);livePending=null;reviewItems=null;paintInbox()})
}
function paintInbox(){
 showPending(reviewItems)
 const root=document.querySelector('#staff')
 const tab=root?.querySelector('nav [data-task="Reviews"]')
 if(!tab||!livePending)return
 tab.textContent='Reviews ('+livePending.length+')'
 if(tab.classList.contains('go')&&root.dataset.pending!==livePending.join(',')){
   if(root.inert)setTimeout(paintInbox,350)
   else root.reloadReviews?.()
 }
}
function watchRoll(){
 stopRoll?.()
 const table=document.querySelector('#attendanceTable'), save=document.querySelector('#saveAttendanceBtn')
 if(table&&save){table.inert=true;save.disabled=true}
 const date=document.querySelector('#attendanceDate')?.value||today()
 stopRoll=onSnapshot(query(collection(syncDB,'school_attendance'),where('date','==',date)),snap=>{
  if(!['dashboard','attendance'].includes(currentPage))return
  if(table&&save){table.inert=false;save.disabled=false}
  attendance=snap.docs.map(d=>d.data())
  if(currentPage==='dashboard'){
   rollStats(snap.docs.map(d=>d.data()))
  }else if(!rollDirty)renderAttendanceTable()
  else document.querySelector('#rollNotice').textContent='Records changed. Unsaved choices are preserved. Refresh to see the latest.'
 },err=>{console.error(err);const n=document.querySelector('#rollNotice')||document.querySelector('#dailyCount');if(n)n.textContent='Attendance sync failed. Reload to retry.'})
}
import { teacherPortal, adminUser, staffList } from './teachers.js'
import { readParentAccount } from './parentData.js'
import { bloodGroups, openStudentIdCard } from './studentIdCard.js'
import { uniqueSubjects } from './subjects.js'
let teacherCount = 0
import { downloadCloudBackup, validateCloudBackup, restoreCloudBackup } from './schoolBackup.js'
import { validateFeeBackup, restoreFeeBackup } from './feeBackup.js'
function mountFeesV2(root,settings){
 root.textContent='Loading…'
 import('./feesV2.js').then(mod=>{if(root.isConnected)return mod.mountFeesV2(root,settings)}).catch(e=>{console.error(e);root.textContent='Unable to load this module. Please reopen it.'})
}
import { feeDate, inr, loadFeeRecords, months, monthlyTotals } from './feeLedger.js'
import { getAuth } from 'firebase/auth'
import {readStudents, validateStudents, downloadTemplate} from './studentImport.js'

import './style.css'
import { icon, chrome, overview, showPending, rollStats, feeChart } from './portalUI.js'
let reviewItems=null
function mountBulkMarks(root,settings){
 root.textContent='Loading…'
 import('./bulkMarks.js').then(mod=>{if(root.isConnected)return mod.mountBulkMarks(root,settings)}).catch(e=>{console.error(e);root.textContent='Unable to load this module. Please reopen it.'})
}
function mountExamReportCards(root,settings){
 root.textContent='Loading…'
 import('./examReportCards.js').then(mod=>{if(root.isConnected)return mod.mountExamReportCards(root,settings)}).catch(e=>{console.error(e);root.textContent='Unable to load this module. Please reopen it.'})
}
function mountExamAttendance(root,settings){
 root.textContent='Loading…'
 import('./examAttendance.js').then(mod=>{if(root.isConnected)return mod.mountExamAttendance(root,settings)}).catch(e=>{console.error(e);root.textContent='Unable to load this module. Please reopen it.'})
}
import { currentAcademicYear, formatAcademicYear, mountExaminations, normalizeAcademicYear, normalizeSchoolAcademicYear } from './examinations.js'
import { loginUser, watchLogin, logoutUser } from './auth.js'
import { loadSchoolData, loadSchoolCollection, saveSchoolData, assignStudentCode, assignMissingStudentCodes, saveDecisions } from './cloudStore.js'

// ==========================================
// 1. DATA STORAGE
// ==========================================

const STORAGE = {
  students: 'school_students',
  classes: 'school_classes',
  attendance: 'school_attendance',
  fees: 'school_fees',
  reports: 'school_reports',
  branding: 'school_branding',
  promotions: 'school_promotions',
  academicYear: 'school_academic_year'
}

function readData(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]')
  } catch {
    return []
  }
}

let students = readData(STORAGE.students)
let classes = readData(STORAGE.classes)
let attendance = []
let fees = readData(STORAGE.fees)
let reports = readData(STORAGE.reports)
let branding = (() => { try { return JSON.parse(localStorage.getItem(STORAGE.branding) || '{}') } catch { return {} } })()
let promotions = readData(STORAGE.promotions)
let activeAcademicYear = normalizeSchoolAcademicYear(localStorage.getItem(STORAGE.academicYear)) || currentAcademicYear()

let cloudReady = false
let cloudErrorShown = false

function cacheRecord(key,value){
  try{localStorage.setItem(key,value)}
  catch(error){
    console.warn('Could not update the device copy of '+key,error)
    try{localStorage.removeItem(key)}catch{}
  }
}

function saveData(key, data) {
  // Keep a local copy for the existing backup feature and offline convenience.
  const cached=key===STORAGE.academicYear?String(data):JSON.stringify(data)
  if(key===STORAGE.branding)localStorage.setItem(key,cached)
  else cacheRecord(key,cached)

  if (!cloudReady) return Promise.resolve(true)

  return saveSchoolData(key, data).catch(error => {
    console.error('Cloud save failed:', error)
    if (!cloudErrorShown) {
      cloudErrorShown = true
      alert('Your change could not be saved to the school cloud database. Please check your internet connection and sign in again. Details are in the browser console.')
    }
    return false
  })
}

let editingId = null
let editingClassId = null
let currentPage = 'dashboard'
const deferredSchoolData = new Map()

const app = document.querySelector('#app')

function showLogin() {
  app.innerHTML = `
    <div class="login-page">
      <div class="login-card">

        <div class="school-brand">
          <img src="/school-logo.png" alt="Kids Enlighten Academy Logo">
          <h1>KIDS ENLIGHTEN ACADEMY</h1>
          <p>LET YOUR LIGHT SHINE</p>
        </div>

        <div class="login-heading">
          <h2>Welcome Back!</h2>
          <p>Sign in to your School Management Portal</p>
        </div>

        <form id="loginForm">
          <label for="loginEmail">Email Address</label>
          <input
            type="email"
            id="loginEmail"
            placeholder="Enter your email address"
            required
          >

          <label for="loginPassword">Password</label>
          <input
            type="password"
            id="loginPassword"
            placeholder="Enter your password"
            required
          >

          <button type="submit" id="loginButton">
            Sign In to Your Account
          </button>

          <p id="loginMessage"></p>
        </form>

        <div class="secure-note">
          Access for administrators, teachers and parents
        </div>

        <div class="developer-credit">
          <img src="/smythworld-logo.png" alt="SmythWorld Logo">

          <div class="credit-details">
            <strong>Developed by SmythWorld IT Solutions</strong>

            <a href="https://www.smythworld.netlify.app" target="_blank">
              🌐 www.smythworld.netlify.app
            </a>

            <a href="https://wa.me/919635471621" target="_blank">
              💬 WhatsApp: +91 96354 71621
            </a>

            <a href="tel:+919635471621">
              ☎ Phone: +91 96354 71621
            </a>
          </div>
        </div>

        <div class="copyright">
          © 2026 KIDS ENLIGHTEN ACADEMY
        </div>

      </div>
    </div>
  `

  document.querySelector('#loginForm').addEventListener('submit', async (event) => {
    event.preventDefault()

    const email = document.querySelector('#loginEmail').value
    const password = document.querySelector('#loginPassword').value
    const message = document.querySelector('#loginMessage')
    const button = document.querySelector('#loginButton')

    message.textContent = 'Signing in...'
    button.disabled = true

    try {
      await loginUser(email, password)
    } catch (error) {
      console.error('Firebase login error:', error)
      message.textContent = 'Login failed. Please check your credentials.'
      button.disabled = false
    }
  })
}

if (!app) {
  throw new Error('The HTML page must contain an element with id="app".')
}

function today() {
  return new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Kolkata"})
}


function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char])
}

function money(value) {
  return '₹' + Number(value || 0).toLocaleString('en-IN')
}

function studentName(id) {
  return students.find(s => s.id === id)?.name || 'Deleted student'
}

function studentOptions(selected = '') {
  return students.map(s => `
    <option value="${escapeHTML(s.id)}"
      ${s.id === selected ? 'selected' : ''}>
      ${escapeHTML(s.name)} — ${escapeHTML(s.roll)}
    </option>
  `).join('')
}

function classOptions(selected = '') {
  const names = [...new Set(
    classes.map(c => c.name).filter(Boolean)
  )]

  return names.map(name => `
    <option value="${escapeHTML(name)}"
      ${name === selected ? 'selected' : ''}>
      ${escapeHTML(name)}
    </option>
  `).join('')
}

function navigation(active) {
  const links = [
    ['dashboard', '▦ Dashboard'],
    ['students', '👨‍🎓 Students'],
    ['classes', '🏫 Classes'],
    ['teachers', 'Teachers'],
    ['parents', 'Parents'],
    ['attendance', '📅 Attendance'],
    ['calendar','Calendar'],
    ['exam-attendance', '📅 Exam Attendance'],
    ['fees', '💰 Fees'],
    ['examinations', '📝 Examinations'],
    ['bulk-marks', '📋 Bulk Marks Entry'],
    ['exam-report-cards', '📄 Exam Report Cards'],
    ['reports', '📄 Legacy Annual Report Card'],
    ['branding', '🏷️ School Branding'],
    ['backup', '💾 Backup & Restore'],
    ['promotion', '🎓 Student Promotion']
  ]

  return `
    <aside class="sidebar">
      <div class="brandV"><img alt=""><h2>${escapeHTML(branding.schoolName || 'Kids Enlighten Academy')}</h2></div>
      <nav>
        ${links.map(([page, label]) => `
          <a href="#" data-page="${page}"
            class="${active === page ? 'active' : ''}">
            ${icon(page)}${escapeHTML(label.replace(/^[^a-zA-Z]+/,''))}
          </a>
        `).join('')}
        
      </nav><button type="button" id="logoutButton">${icon("exit")} Sign out</button>
    </aside>
  `
}

function layout(page, title, subtitle, content) {
  queueMicrotask(()=>{paintInbox();if(['dashboard','attendance'].includes(currentPage))watchRoll()})
  stopRoll?.();rollDirty=false
  currentPage = page
  app.innerHTML = `
    <div class="layout">
      ${navigation(page)}
      <main class="main">
        <header>
          <div>
            <h1>${title}</h1>
            <p>${subtitle}</p>
          </div>
        </header>
        ${content}
        <footer>© ${feeDate().slice(0, 4)} ${escapeHTML(branding.schoolName||"Kids Enlighten Academy")}<br>Made with ❤️ by <strong><a href="https://smythworld.netlify.app/" target="_blank" rel="noopener noreferrer">SmythWorld IT Solutions</a></strong></footer>
      </main>
      </div>
      `
    
      chrome(page,formatAcademicYear(activeAcademicYear),branding.logo)
      document.querySelector('#logoutButton').addEventListener('click', async () => {
        try {
          await logoutUser()
        } catch (error) {
          console.error('Logout error:', error)
          alert('Unable to log out. Please try again.')
        }
      })
    }

// ==========================================
// 2. DASHBOARD
// ==========================================

function showDashboard() {
  const feeSession = feeDate().slice(0, 4)
  layout('dashboard','Dashboard',new Date(today()+'T12:00:00').toLocaleDateString('en-IN',{dateStyle:'full'}),overview(students.length,teacherCount,classes.length))
  document.querySelector('.kpis').insertAdjacentHTML('afterend','<button type="button" class="calNotice" data-page="calendar"></button>')
  reminders(document.querySelector('.calNotice'))
  const plot=document.querySelector('#feePlot')
  const collected = document.querySelector('#dashboardFeeReceived')
  const pending = document.querySelector('#dashboardFeePending')
  Promise.all([
    loadFeeRecords('school_fee_receipts', 'session', feeSession),
    loadFeeRecords('school_fee_ledgers', 'session', feeSession)
  ]).then(([receipts, ledgers]) => {
    feeChart(plot,receipts,feeDate(),inr)
    collected.textContent = inr(receipts.reduce((sum, receipt) => sum + (receipt.useCredit ? 0 : receipt.amount), 0))
    pending.textContent = inr(ledgers.reduce((sum, ledger) =>
      sum + months.reduce((balance, month) => balance + monthlyTotals(ledger, month).balance, 0), 0))
  }).catch(error => {
    console.error('Could not load dashboard fee totals:', error)
    collected.textContent = pending.textContent = 'Unavailable'
  })
}

async function openDeferredPage(page, title, key, render) {
  layout(page, title, '', '<p class="panel" id="schoolRecordsStatus" role="status">Loading records…</p>')
  const status = document.querySelector('#schoolRecordsStatus')
  let request = deferredSchoolData.get(key)
  if (!request) {
    const isCurrent = () => deferredSchoolData.get(key) === request
    request = loadSchoolCollection(key, isCurrent).then(rows => {
      if (!isCurrent()) return
      if (key === STORAGE.fees) fees = rows
      if (key === STORAGE.reports) reports = rows
      if (key === STORAGE.promotions) promotions = rows
      cacheRecord(key, JSON.stringify(rows))
    })
    deferredSchoolData.set(key, request)
  }
  try {
    await request
    if (status.isConnected) render()
  } catch (error) {
    console.error(error)
    if (deferredSchoolData.get(key) === request) deferredSchoolData.delete(key)
    if (status.isConnected) status.textContent = 'Could not load records. Reopen this page to retry.'
  }
}

// ==========================================
// 3. STUDENT MANAGEMENT
// ==========================================

function showStudents() {
  layout('students', 'Student Management',
    'Add, update and manage student records', `
      <section class="student-summary">
        <div class="card">
          <span>Total Registered Students</span>
          <h2>${students.length}</h2>
        </div>
      </section>

      <section class="panel student-panel">
        <div class="table-heading">
          <h3>Student Records</h3>
          <input type="search" id="studentSearch"
            placeholder="Search ID, name, roll or phone...">
          <button class="primary-btn" id="addStudentBtn">+ Add New Student</button>
        </div>
        <div class="table-scroll">
          <div id="studentTable"></div>
        </div>
      </section>

      <section class="panel" style="margin-top:16px;padding:16px">
        <h3>Bulk Student Import</h3><p>Use the template. Dates: YYYY-MM-DD. Classes must already exist. Maximum 1000 rows.</p>
        <button type="button" class="primary-btn" id="studentTemplate">Download Excel Template</button>
        <input type="file" id="studentImportFile" accept=".xlsx,.csv">
        <button type="button" class="primary-btn" id="studentPreview">Preview</button>
        <div id="studentImportPreview"></div>
        <button type="button" class="primary-btn" id="studentCommit" disabled>Import Valid Students</button>
        <p id="studentImportStatus" aria-live="polite"></p>
      </section>
      <div class="modal" id="studentModal">
        <div class="modal-content">
          <div class="modal-heading">
            <h2 id="studentModalTitle">Add New Student</h2>
            <button type="button" class="close-btn" data-close="studentModal">×</button>
          </div>
          <form id="studentForm">
            <label>Student Full Name *</label>
            <input name="name" required>

            <label>Roll Number *</label>
            <input name="roll" required>

            <label>Class *</label>
            <select name="className" required>
  <option value="">Select Class</option>
  ${classOptions()}
</select>

            <label>Section</label>
            <select name="section"><option value="">Unassigned</option></select>

            <label>Gender *</label>
            <select name="gender" required>
              <option value="">Select Gender</option>
              <option>Male</option>
              <option>Female</option>
              <option>Other</option>
            </select>

            <label>Date of Birth</label>
            <input type="date" name="dob">

            <label>Blood Group</label>
            <select name="bloodGroup"><option value="">Not recorded</option>${bloodGroups.map(group => `<option>${group}</option>`).join('')}</select>

            <label for="studentFatherName">Father's Name</label>
            <input id="studentFatherName" name="fatherName">

            <label for="studentMotherName">Mother's Name</label>
            <input id="studentMotherName" name="motherName" maxlength="120">

            <label for="studentGuardianName">Guardian Name (optional)</label>
            <input id="studentGuardianName" name="guardian">

            <label>Phone Number</label>
            <input name="phone" type="tel">

            <label>Address</label>
            <textarea name="address"></textarea>

            <button type="submit" class="primary-btn save-btn">Save Student</button>
          </form>
        </div>
      </div>
    `
  )
  renderStudentTable()
  let preview=[]; let busy=false
  const file=document.querySelector('#studentImportFile'), output=document.querySelector('#studentImportPreview'), commit=document.querySelector('#studentCommit'), status=document.querySelector('#studentImportStatus'), previewButton=document.querySelector('#studentPreview')
  const reset=()=>{preview=[];output.innerHTML='';commit.disabled=true;status.textContent=''}
  file.onchange=reset
  document.querySelector('#studentTemplate').onclick=()=>downloadTemplate().catch(e=>alert(e.message))
  previewButton.onclick=async()=>{reset();if(!file.files[0])return alert('Choose a file first.');file.disabled=true;previewButton.disabled=true;try{preview=validateStudents(await readStudents(file.files[0]),students,classes);output.innerHTML='<div class="table-scroll"><table><thead><tr><th>Row</th><th>Name</th><th>Roll</th><th>Class</th><th>Section</th><th>Mother&#39;s Name</th><th>Status</th></tr></thead><tbody>'+preview.map(x=>`<tr><td>${x.row}</td><td>${escapeHTML(x.record.name)}</td><td>${escapeHTML(x.record.roll)}</td><td>${escapeHTML(x.record.className)}</td><td>${escapeHTML(x.record.section||'Unassigned')}</td><td>${escapeHTML(x.record.motherName || "—")}</td><td>${escapeHTML(x.errors.join('; ')||'Ready')}</td></tr>`).join('')+'</tbody></table></div>';const count=preview.filter(x=>!x.errors.length).length;status.textContent=`${count} valid, ${preview.length-count} invalid`;commit.disabled=!count}catch(e){status.textContent=e.message}finally{file.disabled=false;previewButton.disabled=false}}
  commit.onclick=async()=>{if(busy||!cloudReady)return;const valid=validateStudents(preview.filter(x=>!x.errors.length),students,classes).filter(x=>!x.errors.length);if(!valid.length||!confirm(`Import ${valid.length} valid students? Invalid rows will be skipped.`))return;busy=true;commit.disabled=true;file.disabled=true;previewButton.disabled=true;let done=0;try{for(const x of valid){const saved=await assignStudentCode({id:crypto.randomUUID(),...x.record},maxStudentCode());students.push(saved);cacheRecord(STORAGE.students,JSON.stringify(students));done++;status.textContent=`Saved ${done} of ${valid.length}`;}status.textContent=`Imported ${done} students. ${preview.length-done} rows skipped.`}catch(e){status.textContent=`Saved ${done} confirmed records before an error: ${e.message}. Reload and preview again before retrying.`}finally{busy=false;file.disabled=false;previewButton.disabled=false;preview=[];renderStudentTable()}}
}

function maxStudentCode(){return students.reduce((max,s)=>Math.max(max,Number(/^KEA-(\d+)$/.exec(s.studentCode||'')?.[1]||0)),0)}

function renderStudentTable(search = '',pageNo=0) {
  const container = document.querySelector('#studentTable')
  if (!container) return

  const q = search.toLowerCase().trim()
  const filtered = students.filter(s =>
    `${s.studentCode || ''} ${s.name} ${s.roll} ${s.className} ${s.phone || ''}`.toLowerCase().includes(q)
  )

  const start=pageNo*40
  const visible=filtered.slice(start,start+40)
  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Student ID</th><th>Roll No.</th><th>Student Name</th><th>Class</th>
          <th>Gender</th><th>Phone</th><th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${filtered.length ? visible.map(s => `
          <tr>
            <td>${escapeHTML(s.studentCode || 'Pending')}</td>
            <td>${escapeHTML(s.roll)}</td>
            <td>${escapeHTML(s.name)}</td>
            <td>${escapeHTML(s.className)} · ${escapeHTML(s.section||'Unassigned')}</td>
            <td>${escapeHTML(s.gender)}</td>
            <td>${escapeHTML(s.phone || '-')}</td>
            <td class="actions">
              <button class="edit-btn" data-edit-student="${escapeHTML(s.id)}">Edit</button>
              <button type="button" class="edit-btn" data-id-card="${escapeHTML(s.id)}">Print ID</button>
              <button class="delete-btn" data-delete-student="${escapeHTML(s.id)}">Delete</button>
            </td>
          </tr>
        `).join('') : '<tr><td colspan="7">No student records found.</td></tr>'}
      </tbody>
    </table>
    ${filtered.length>40?`<div class="pager"><button type="button" id="backPage" ${start?'':'disabled'}>Previous</button> ${start+1}–${start+visible.length} of ${filtered.length} <button type="button" id="nextPage" ${start+40>=filtered.length?'disabled':''}>Next</button></div>`:''}
  `
  labelCells(container)
  container.querySelector('#backPage')?.addEventListener('click',()=>renderStudentTable(search,pageNo-1))
  container.querySelector('#nextPage')?.addEventListener('click',()=>renderStudentTable(search,pageNo+1))
}

function openStudentModal(student = null) {
  editingId = student?.id || null
  const form = document.querySelector('#studentForm')
  form.reset()
  const classField = form.elements.className
  const sectionField = form.elements.section
  function updateSections(className, selected = '') {
    const sections = [...new Set(classes.filter(item => item.name === className).map(item => item.section).filter(Boolean))]
    sectionField.replaceChildren(new Option('Unassigned', ''), ...sections.map(section => new Option(section, section)))
    if (sections.includes(selected)) sectionField.value = selected
  }
  updateSections(student?.className, student?.section)
  classField.onchange = () => updateSections(classField.value)

  document.querySelector('#studentModalTitle').textContent =
    student ? 'Edit Student' : 'Add New Student'
  form.querySelector('.save-btn').textContent =
    student ? 'Update Student' : 'Save Student'

  if (student) {
    Object.entries(student).forEach(([key, value]) => {
      if (form.elements[key]) form.elements[key].value = value ?? ''
    })
    if (student.fatherName == null) {
      form.elements.fatherName.value = student.guardian ?? ''
      form.elements.guardian.value = ''
    }
  }

  document.querySelector('#studentModal').classList.add('show')
}

// ==========================================
// 4. CLASS MANAGEMENT
// ==========================================

function showClasses() {
  layout('classes', 'Class Management',
    'Add and manage classes and sections', `
      <section class="panel student-panel">
        <div class="table-heading">
          <h3>Class Records</h3>
          <input type="search" id="classSearch" placeholder="Search class or section...">
          <button class="primary-btn" id="addClassBtn">+ Add New Class</button>
        </div>
        <div id="classTableContainer" class="table-scroll"></div>
      </section>

      <div class="modal" id="classModal">
        <div class="modal-content">
          <div class="modal-heading">
            <h2 id="classModalTitle">Add New Class</h2>
            <button type="button" class="close-btn" data-close="classModal">×</button>
          </div>
          <form id="classForm">
            <label>Class Name *</label>
            <input name="name" required placeholder="e.g. Class 1">

            <label>Section *</label>
            <input name="section" required placeholder="e.g. A">

            <label>Class Teacher (Optional)</label>
            <input name="classTeacher">

            <label>Exam subjects (optional)</label>
            <input name="subjects" placeholder="English, Mathematics, Hindi">
            <small>Separate subjects with commas. Sections of the same class share this list.</small>

            <button type="submit" class="primary-btn save-btn">Save Class</button>
          </form>
        </div>
      </div>
    `
  )
  renderClassTable()
}

function renderClassTable(search = '') {
  const container = document.querySelector('#classTableContainer')
  if (!container) return

  const q = search.toLowerCase().trim()
  const filtered = classes.filter(c =>
    `${c.name} ${c.section} ${c.classTeacher || ''}`.toLowerCase().includes(q)
  )

  container.innerHTML = `
    <table>
      <thead><tr><th>Class</th><th>Section</th><th>Class Teacher</th><th>Actions</th></tr></thead>
      <tbody>
        ${filtered.length ? filtered.map(c => `
          <tr>
            <td>${escapeHTML(c.name)}</td>
            <td>${escapeHTML(c.section)}</td>
            <td>${escapeHTML(c.classTeacher || '-')}</td>
            <td class="actions">
              <button class="edit-btn" data-edit-class="${escapeHTML(c.id)}">Edit</button>
              <button class="delete-btn" data-delete-class="${escapeHTML(c.id)}">Delete</button>
            </td>
          </tr>
        `).join('') : '<tr><td colspan="4">No class records found.</td></tr>'}
      </tbody>
    </table>
  `
}

function openClassModal(record = null) {
  editingClassId = record?.id || null
  const form = document.querySelector('#classForm')
  form.reset()

  document.querySelector('#classModalTitle').textContent =
    record ? 'Edit Class' : 'Add New Class'

  form.querySelector('.save-btn').textContent =
    record ? 'Update Class' : 'Save Class'

  if (record) {
    form.elements.name.value = record.name
    form.elements.section.value = record.section
    form.elements.classTeacher.value = record.classTeacher || ''
    form.elements.subjects.value = Array.isArray(record.subjects) ? record.subjects.join(', ') : ''
  }

  document.querySelector('#classModal').classList.add('show')
}

// ==========================================
// 5. ATTENDANCE MANAGEMENT
// ==========================================

function showAttendance() {
  layout('attendance', 'Attendance Management',
    'Record and manage daily student attendance', `
      <section class="panel">
        <div class="table-heading">
          <h3>Daily Attendance</h3>
          <label>Date <input type="date" id="attendanceDate" value="${today()}"></label>
          <label>Class
            <select id="attendanceClass">
              <option value="">All Classes</option>
              ${classOptions()}
            </select>
          </label>
        </div>
        <p class="calWarn"></p><p id="rollNotice" role="status"></p><div id="attendanceTable" class="table-scroll"></div>
        <button class="primary-btn" id="saveAttendanceBtn">Save Attendance</button>
      </section>
    `
  )
  attendanceNote(document.querySelector('.calWarn'),()=>document.querySelector('#attendanceDate').value)
  renderAttendanceTable()
}

function showExamAttendance() {
  layout('exam-attendance', 'Exam Attendance', 'Record student attendance totals for each examination period', `
    <section class="panel examination-panel" id="examAttendancePanel"></section>`)
  mountExamAttendance(document.querySelector('#examAttendancePanel'), { year: activeAcademicYear, students, escapeHTML })
}

function renderAttendanceTable() {
  const container = document.querySelector('#attendanceTable')
  if (!container) return

  const date = document.querySelector('#attendanceDate').value
  const selectedClass = document.querySelector('#attendanceClass').value

  const list = students.filter(s =>
    !selectedClass || s.className === selectedClass
  )

  const savedById=new Map(attendance.filter(a=>a.date===date).map(a=>[String(a.studentId),a]))
  container.innerHTML = `
    <table>
      <thead>
        <tr><th>Roll No.</th><th>Student Name</th><th>Section</th><th>Saved</th><th>Status</th></tr>
      </thead>
      <tbody>
        ${list.length ? list.map(s => {
          const saved = savedById.get(String(s.id))
          const status = saved?.status || ''
          return `
            <tr>
              <td>${escapeHTML(s.roll)}</td>
              <td>${escapeHTML(s.name)}</td>
              <td>${escapeHTML(s.className)} · ${escapeHTML(s.section||'')}</td><td>${escapeHTML(status||'Not marked')}</td>
              <td>
                <select class="attendance-status" data-old="${escapeHTML(status)}" data-student-id="${escapeHTML(s.id)}">
                  <option value="">Select status</option>${['Present','Absent','Late'].map(v =>
                    `<option ${v === status ? 'selected' : ''}>${v}</option>`
                  ).join('')}
                </select>
              </td>
            </tr>
          `
        }).join('') : '<tr><td colspan="5">No students found. Add students first.</td></tr>'}
      </tbody>
    </table>
  `
  labelCells(container)
}

function labelCells(container){
 const headers=Array.from(container.querySelectorAll('th'),h=>h.textContent)
 container.querySelectorAll('tbody td:not([colspan])').forEach(td=>td.dataset.title=headers[td.cellIndex]||'')
}

async function saveAttendanceForDate(){
 const date=document.querySelector('#attendanceDate').value
 const changes=[...document.querySelectorAll('.attendance-status')].filter(x=>x.value&&x.value!==x.dataset.old).map(x=>({studentId:x.dataset.studentId,date,status:x.value,old:x.dataset.old}))
 if(!date||!changes.length)return alert('Choose a date and mark at least one changed status.')
 const warning=caution(date)
 if(warning&&!confirm(date+' · '+warning+' Save attendance anyway?'))return
 const panel=document.querySelector('#attendanceTable').closest('section')
 panel.inert=true
 try{
  for(let start=0;start<changes.length;start+=200){
   await runTransaction(syncDB,async tx=>{
    const part=changes.slice(start,start+200)
    const refs=part.map(x=>doc(syncDB,'school_attendance',x.studentId+'_'+date))
    const before=await Promise.all(refs.map(r=>tx.get(r)))
    part.forEach(({old,...record},i)=>{
     if((before[i].data()?.status||'')!==old)throw Error('Attendance changed since opening this page. Reopen Attendance and check the saved values.')
     tx.set(refs[i],record,{merge:true})
    })
   })
  }
  if(panel.isConnected){rollDirty=false;document.querySelector('#rollNotice').textContent='Attendance saved.';watchRoll()}
 }catch(e){alert(e.message+' Reopen Attendance to check which rows saved.')}
 finally{panel.inert=false}
}

// ==========================================
// 6. FEE MANAGEMENT
// ==========================================

function showFees() {
  layout('fees', 'Fees', 'Student fee cards, payment receipts and collections', '<section class="panel" id="feeV2Panel"></section>')
  const user = getAuth().currentUser
  mountFeesV2(document.querySelector('#feeV2Panel'), {
    students, classes, branding, previousFees: fees, receiver: user?.displayName || user?.email || '', escapeHTML
  })
}

function showLegacyFees() {
  layout('fees', 'Fee Management',
    'View or update fees recorded before the monthly fee cards', `
      <section class="panel">
        <div class="table-heading">
          <h3>Legacy Fee Records</h3><button class="edit-btn" data-page="fees">Back to Fees</button>
          <input type="search" id="feeSearch" placeholder="Search student...">
          <button class="primary-btn" id="addFeeBtn">+ Add Fee Record</button>
        </div>
        <div id="feeTable" class="table-scroll"></div>
      </section>

      <div class="modal" id="feeModal">
        <div class="modal-content">
          <div class="modal-heading">
            <h2 id="feeModalTitle">Add Fee Record</h2>
            <button type="button" class="close-btn" data-close="feeModal">×</button>
          </div>
          <form id="feeForm">
            <label>Student *</label>
            <select name="studentId" required>
              <option value="">Select Student</option>
              ${studentOptions()}
            </select>

            <label>Academic Year *</label>
            <input name="academicYear" value="${escapeHTML(formatAcademicYear(activeAcademicYear))}" required>

            <label>Total Fee (₹) *</label>
            <input name="totalFee" type="number" min="0" step="0.01" required>

            <label>Amount Already Paid (₹)</label>
            <input name="amountPaid" type="number" min="0" step="0.01" value="0">

            <button type="submit" class="primary-btn save-btn">Save Fee Record</button>
          </form>
        </div>
      </div>
    `
  )
  renderFeeTable()
}

function renderFeeTable(search = '') {
  const container = document.querySelector('#feeTable')
  if (!container) return

  const q = search.toLowerCase().trim()
  const filtered = fees.filter(f =>
    `${studentName(f.studentId)} ${f.academicYear}`.toLowerCase().includes(q)
  )

  container.innerHTML = `
    <table>
      <thead>
        <tr><th>Student</th><th>Academic Year</th><th>Total Fee</th><th>Paid</th><th>Balance</th><th>Actions</th></tr>
      </thead>
      <tbody>
        ${filtered.length ? filtered.map(f => `
          <tr>
            <td>${escapeHTML(studentName(f.studentId))}</td>
            <td>${escapeHTML(formatAcademicYear(f.academicYear))}</td>
            <td>${money(f.totalFee)}</td>
            <td>${money(f.amountPaid)}</td>
            <td>${money(Math.max(0, Number(f.totalFee) - Number(f.amountPaid)))}</td>
            <td class="actions">
              <button class="edit-btn" data-edit-fee="${escapeHTML(f.id)}">Edit</button>
              <button class="primary-btn" data-payment="${escapeHTML(f.id)}">Add Payment</button>
              <button class="delete-btn" data-delete-fee="${escapeHTML(f.id)}">Delete</button>
            </td>
          </tr>
        `).join('') : '<tr><td colspan="6">No fee records found.</td></tr>'}
      </tbody>
    </table>
  `
}

function openFeeModal(record = null) {
  const form = document.querySelector('#feeForm')
  form.reset()
  editingId = record?.id || null

  document.querySelector('#feeModalTitle').textContent =
    record ? 'Edit Fee Record' : 'Add Fee Record'

  form.querySelector('.save-btn').textContent =
    record ? 'Update Fee Record' : 'Save Fee Record'

  form.elements.academicYear.value = formatAcademicYear(record?.academicYear || currentAcademicYear())

  if (record) {
    form.elements.studentId.value = record.studentId
    form.elements.totalFee.value = record.totalFee
    form.elements.amountPaid.value = record.amountPaid
  }

  document.querySelector('#feeModal').classList.add('show')
}

async function addFeePayment(id) {
  const record = fees.find(f => f.id === id)
  if (!record) return

  const amount = Number(prompt('Enter payment amount in ₹:'))
  if (!Number.isFinite(amount) || amount <= 0) {
    alert('Enter a valid payment amount.')
    return
  }

  if (amount + Number(record.amountPaid || 0) > Number(record.totalFee)) {
    if (!confirm('This payment is more than the remaining balance. Continue?')) return
  }

  const old=structuredClone(record)
  record.amountPaid = Number(record.amountPaid || 0) + amount
  record.payments = record.payments || []
  record.payments.push({ amount, date: today() })

  const panel=document.querySelector('.layout')
  panel.inert=true
  try{
    if(!await saveData(STORAGE.fees, fees)){
      fees=fees.map(f=>f===record?old:f)
      cacheRecord(STORAGE.fees,JSON.stringify(fees))
      return
    }
    if(panel.isConnected)renderFeeTable(document.querySelector('#feeSearch')?.value || '')
    alert('Payment recorded successfully.')
  }finally{panel.inert=false}
}

// ==========================================
// 7. ANNUAL REPORT CARDS
// ==========================================

function showBackup() {
  const keys = Object.keys(localStorage).filter(key => key.startsWith('school_')).sort()
  const lastBackup = localStorage.getItem('school_last_backup')
  layout('backup', 'Backup & Restore', 'Protect your school records with a downloadable backup.', `
    <section class="panel backup-panel">
      <h2>Download a backup</h2>
      <p>Download one JSON with school records, daily and exam attendance, exam marks, saved reports, old and new fees, receipts, calendar events and branding.</p>
      <p><b>Data items found:</b> ${keys.length} &nbsp; <b>Last backup:</b> ${lastBackup ? escapeHTML(new Date(lastBackup).toLocaleString()) : 'Not recorded yet'}</p>
      <button type="button" class="primary-btn" id="downloadBackupBtn">Download Backup Now</button>
    </section>
    <section class="panel backup-panel">
      <h2>Restore from a backup</h2>
      <p><b>Warning:</b> A full restore replaces the current school records with the selected snapshot, including fees and receipts. Download a fresh backup first and pause data entry on other devices during restore.</p>
      <label for="backupFile">Choose a backup file (.json)</label>
      <input type="file" id="backupFile" accept=".json,application/json">
      <button type="button" class="primary-btn" id="restoreBackupBtn">Restore Selected Backup</button>
    </section>
    <section class="panel backup-panel">
      <h2>Backup reminder</h2>
      <p>Download a backup regularly and keep a copy somewhere safe, such as Google Drive. This app cannot upload backups automatically.</p>
      <label><input type="checkbox" id="backupReminder"> Remind me on this device to back up weekly</label>
      <p class="muted">Reminder preference is stored in this browser only. It cannot guarantee a notification if the app is closed.</p>
    </section>
  `)
  const reminder = document.querySelector('#backupReminder')
  if (reminder) reminder.checked = localStorage.getItem('school_backup_reminder') === 'yes'
}

async function createSchoolBackup() {
  const logo = branding.logo ?? ''
  const reminder = localStorage.getItem('school_backup_reminder')
  return {
    app: 'School Management System',
    formatVersion: 3,
    createdAt: new Date().toISOString(),
    cloudRecords: await downloadCloudBackup(),
    deviceSettings: { logo, reminder }
  }
}

function showBranding() {
  layout('branding', 'School Branding Settings', 'These details will appear automatically on printed report cards', `
    <section class="panel branding-panel">
      <form id="brandingForm">
        <div class="branding-grid">
          <div><label>School name *</label><input name="schoolName" required value="${escapeHTML(branding.schoolName || '')}" placeholder="Your School Name"></div>
          <div><label>School logo</label><input name="logo" type="file" accept="image/*"><small>Upload a JPG or PNG logo. It is stored in this browser.</small>${branding.logo ? `<img class="logo-preview" src="${branding.logo}" alt="School logo">` : ''}</div>
          <div class="wide"><label>Full address</label><textarea name="address" rows="2">${escapeHTML(branding.address || '')}</textarea></div>
          <div><label>Phone</label><input name="phone" value="${escapeHTML(branding.phone || '')}"></div>
          <div><label>Email</label><input name="email" type="email" value="${escapeHTML(branding.email || '')}"></div>
          <div><label>Website</label><input name="website" value="${escapeHTML(branding.website || '')}"></div>
          <div><label>Government Registration No.</label><input name="registration" value="${escapeHTML(branding.registration || '')}"></div>
          <div><label>DISE / UDISE Code</label><input name="udise" value="${escapeHTML(branding.udise || '')}"></div>
          <div><label>School motto</label><input name="motto" value="${escapeHTML(branding.motto || '')}"></div>
          <div><label>Principal name</label><input name="principal" value="${escapeHTML(branding.principal || '')}"></div>
          <div><label>Report card heading</label><input name="reportTitle" value="${escapeHTML(branding.reportTitle || 'FINAL TERM REPORT CARD')}"></div>
        </div>
        <button class="primary-btn save-btn" type="submit">Save School Branding</button>
      </form>
    </section>`)
}

function showExaminations() {
  layout('examinations', 'Examinations', 'Enter and review individual student marks by examination', `
    <section class="panel examination-panel" id="examinationsPanel"></section>`)
  mountExaminations(document.querySelector('#examinationsPanel'), {
    year: activeAcademicYear, students, escapeHTML, calculateResult: calculateReport
  })
}

function showBulkMarks() {
  layout('bulk-marks', 'Bulk Marks Entry', 'Check subject progress and enter marks for a class', `
    <section class="panel examination-panel" id="bulkMarksPanel"></section>`)
  mountBulkMarks(document.querySelector('#bulkMarksPanel'), {
    year: activeAcademicYear, classes, students, escapeHTML, calculateResult: calculateReport, staffList
  })
}

function showExamReportCards() {
  layout('exam-report-cards', 'Exam Report Cards', 'Generate, preview and print a student report for one examination', `
    <section class="panel examination-panel" id="examReportPanel"></section>`)
  mountExamReportCards(document.querySelector('#examReportPanel'), { year: activeAcademicYear, students, branding, escapeHTML })
}

function showReports() {
  layout('reports', 'Annual Report Cards', 'Create, search and print annual student report cards', `
    <section class="panel">
      <div class="table-heading"><h3>Report Cards</h3><input type="search" id="reportSearch" placeholder="Search student or year..."><button class="primary-btn" id="addReportBtn">+ Create Report Card</button></div>
      <div id="reportTable" class="table-scroll"></div>
    </section>
    <div class="modal" id="reportModal"><div class="modal-content report-modal">
      <div class="modal-heading"><h2>Create Annual Report Card</h2><button type="button" class="close-btn" data-close="reportModal">×</button></div>
      <form id="reportForm">
        <label>Student *</label><select name="studentId" required><option value="">Select Student</option>${studentOptions()}</select>
        <label>Academic Year *</label><input name="academicYear" value="${escapeHTML(formatAcademicYear(activeAcademicYear))}" required>
        <p class="form-help">Enter one subject per line in this exact order: Subject, Unit I (out of 50), Half Yearly (out of 100), Unit II (out of 50), Annual (out of 100).</p>
        <label>Subject-wise examination marks *</label>
        <textarea name="marks" rows="9" required placeholder="ENGLISH LANGUAGE,40,78,42,85&#10;ENGLISH LITERATURE,38,75,40,82&#10;MATHEMATICS,45,90,48,89"></textarea>
        <label>Pass Mark (%)</label><input name="passMark" type="number" min="0" max="100" value="33" required>
        <label>Attendance (Present / Working days)</label><input name="attendance" placeholder="180 / 200">
        <label>Co-scholastic area (one per line: Subject, Half Yearly Grade, Annual Grade)</label><textarea name="coScholastic" rows="3" placeholder="Drawing,A+,A+"></textarea>
        <label>Personality development (one per line: Trait, Half Yearly Grade, Annual Grade)</label><textarea name="personality" rows="4" placeholder="Confidence,A+,A+&#10;Neatness,A,A+"></textarea>
        <label>Rank</label><input name="rank" placeholder="1st">
        <label>Remarks</label><textarea name="remarks" rows="2"></textarea>
        <label>Class Teacher Name</label><input name="teacherName">
        <label>Principal Name</label><input name="principalName" value="${escapeHTML(branding.principal || '')}">
        <button type="submit" class="primary-btn save-btn">Save Final Report Card</button>
      </form>
    </div></div>`)
  renderReportTable()
}

function parseMarks(value) {
  return value.split('\n').map(x=>x.trim()).filter(Boolean).map(line=>{
    const a=line.split(',').map(x=>x.trim())
    if(a.length !== 5) throw new Error('Each subject line needs 5 values: Subject, Unit I, Half Yearly, Unit II, Annual.')
    const nums=a.slice(1).map(Number)
    if(!a[0] || nums.some((n,i)=>!Number.isFinite(n)||n<0||n>[50,100,50,100][i])) throw new Error('Check marks: maximums are 50, 100, 50 and 100.')
    return {subject:a[0], unit1:nums[0], halfYearly:nums[1], unit2:nums[2], annual:nums[3], obtained:nums.reduce((x,y)=>x+y,0), maximum:300}
  })
}
function calculateReport(marks, passMark) {
  const total=marks.reduce((x,m)=>x+m.obtained,0), maximum=marks.reduce((x,m)=>x+m.maximum,0), percentage=maximum?total/maximum*100:0
  const gradeFor=p=>p>=90?'A+':p>=80?'A':p>=70?'B+':p>=60?'B':p>=50?'C':p>=40?'D':p>=passMark?'E':'F'
  return {total,maximum,percentage,grade:gradeFor(percentage),result:marks.every(m=>!m.absent && m.obtained/m.maximum*100>=passMark)?'PASSED':'FAILED'}
}
function renderReportTable(search='') {
  const el=document.querySelector('#reportTable'); if(!el)return
  const q=search.toLowerCase().trim(), rows=reports.filter(r=>`${studentName(r.studentId)} ${r.academicYear}`.toLowerCase().includes(q))
  el.innerHTML=`<table><thead><tr><th>Student</th><th>Academic Year</th><th>Total</th><th>Percentage</th><th>Grade</th><th>Result</th><th>Action</th></tr></thead><tbody>${rows.length?rows.map(r=>`<tr><td>${escapeHTML(studentName(r.studentId))}</td><td>${escapeHTML(formatAcademicYear(r.academicYear))}</td><td>${r.calculation.total}/${r.calculation.maximum}</td><td>${Number(r.calculation.percentage).toFixed(1)}%</td><td>${escapeHTML(r.calculation.grade)}</td><td>${escapeHTML(r.calculation.result)}</td><td class="actions"><button class="primary-btn" data-print-report="${escapeHTML(r.id)}">Print / PDF</button><button class="edit-btn" data-edit-report="${escapeHTML(r.id)}">Edit</button><button class="delete-btn" data-delete-report="${escapeHTML(r.id)}">Delete</button></td></tr>`).join(''):'<tr><td colspan="7">No report cards found.</td></tr>'}</tbody></table>`
}
function openReportModal(record=null) {
 const f=document.querySelector('#reportForm'); f.reset(); editingId=record?.id||null
 if(record){f.elements.studentId.value=record.studentId;f.elements.academicYear.value=formatAcademicYear(record.academicYear);f.elements.marks.value=record.marks.map(m=>`${m.subject},${m.unit1??0},${m.halfYearly??0},${m.unit2??0},${m.annual??m.obtained??0}`).join('\n');f.elements.passMark.value=record.passMark;f.elements.attendance.value=record.attendance||'';f.elements.coScholastic.value=(record.coScholastic||[]).map(x=>`${x.subject},${x.half},${x.annual}`).join('\n');f.elements.personality.value=(record.personality||[]).map(x=>`${x.subject},${x.half},${x.annual}`).join('\n');f.elements.rank.value=record.rank||'';f.elements.remarks.value=record.remarks||'';f.elements.teacherName.value=record.teacherName||'';f.elements.principalName.value=record.principalName||''}
 document.querySelector('#reportModal').classList.add('show')
}
function parseGradeLines(value){return value.split('\n').map(x=>x.trim()).filter(Boolean).map(line=>{const a=line.split(',').map(x=>x.trim());return {subject:a[0],half:a[1]||'',annual:a[2]||''}})}
function printReport(id) {
 const r=reports.find(x=>String(x.id)===String(id));if(!r)return alert('Report unavailable. Reopen the report list.');const s=r.studentSnapshot || students.find(x=>x.id===r.studentId)||{};const b=branding
 const esc=escapeHTML, m=r.marks||[], total=(r.calculation||{}).total||0, max=(r.calculation||{}).maximum||m.length*300, pct=Number(r.calculation?.percentage||0)
 const colTotals=['unit1','halfYearly','unit2','annual'].map(k=>m.reduce((a,x)=>a+Number(x[k]||0),0))
 const grade=p=>p>=90?'A+':p>=80?'A':p>=70?'B+':p>=60?'B':p>=50?'C':p>=40?'D':p>=Number(r.passMark||33)?'E':'F'
 const markRows=m.map(x=>`<tr><td>${esc(x.subject)}</td><td>${esc(x.unit1??0)}</td><td>${esc(x.halfYearly??0)}</td><td>${esc(x.unit2??0)}</td><td>${esc(x.annual??x.obtained??0)}</td><td>300</td><td>${esc(x.obtained??0)}</td><td>${(Number(x.obtained||0)/300*100).toFixed(1)}%</td><td>${grade(Number(x.obtained||0)/300*100)}</td></tr>`).join('')
 const css=`
 @page{size:A4 portrait;margin:8mm}*{box-sizing:border-box}body{font:10px Arial,sans-serif;color:#202938;margin:0}.sheet{border:1.5px solid #243b60;padding:5px;min-height:278mm}.logo{max-width:135px;max-height:100px;object-fit:contain;display:block;margin:0 auto 4px}.school{text-align:center;color:#345b87;font-size:30px;font-weight:bold;margin:3px 0}.center{text-align:center;margin:3px 0}.title{background:#dce6fa;border-top:1px solid #8798b2;border-bottom:1px solid #8798b2;text-align:center;font-size:15px;font-weight:bold;padding:6px;margin:12px 0 7px}.student{display:grid;grid-template-columns:1fr 1fr;gap:3px 14px;margin:8px 0 10px}.student div{border-bottom:1px solid #aaa;padding:4px 2px}.student b{display:inline-block;min-width:110px}.marks,.mini{width:100%;border-collapse:collapse;margin:5px 0 12px}.marks th,.marks td,.mini th,.mini td{border:1px solid #6c7788;padding:4px 3px;text-align:center}.marks th{background:#3e628d;color:white}.marks td:first-child,.marks th:first-child{text-align:left}.marks .summary td{background:#dce6fa;font-weight:bold}.lower{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:8px}.mini th{background:#3e628d;color:white}.remarks{border:1px solid #888;padding:8px;margin-top:12px;min-height:38px}.result{text-align:center;border:1px solid #888;padding:8px;font-weight:bold;margin-top:12px}.sign{display:flex;justify-content:space-between;margin-top:65px}.sign div{width:28%;text-align:center;border-top:1px solid #333;padding-top:5px}.bottom{display:flex;justify-content:space-between;margin-top:10px}@media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
 `
 const markup=`<div class="sheet">${b.logo?`<img class="logo" src="${esc(b.logo)}">`:''}<h1 class="school">${esc(b.schoolName||'YOUR SCHOOL NAME')}</h1><p class="center">${esc(b.address||'School Address')}</p><p class="center">${[b.phone?'Phone: '+b.phone:'',b.email?'Email: '+b.email:'',b.website||'',b.registration?'Govt. Regd No: '+b.registration:'',b.udise?'DISE Code: '+b.udise:''].filter(Boolean).map(esc).join(' | ')}</p>${b.motto?`<p class="center"><i>${esc(b.motto)}</i></p>`:''}<div class="title">${esc(b.reportTitle||'FINAL TERM REPORT CARD')} ${esc(formatAcademicYear(r.academicYear))}</div><div class="student"><div><b>ADMISSION NO.:</b>${esc(s.admissionNo||s.admissionNumber||s.roll||'-')}</div><div><b>STANDARD:</b>${esc(s.className||'-')}</div><div><b>STUDENT'S NAME:</b>${esc(s.name||'-')}</div><div><b>DOB:</b>${esc(s.dob||s.dateOfBirth||'-')}</div><div><b>FATHER'S NAME:</b>${esc(s.fatherName||'-')}</div><div><b>MOTHER'S NAME:</b>${esc(s.motherName||'-')}</div></div><table class="marks"><thead><tr><th>SUBJECTS (Scholastics Area)</th><th>Unit-I</th><th>Term-I</th><th>Unit-II</th><th>Term-II</th><th>F.M.</th><th>M.O.</th><th>PER (%)</th><th>GRADE</th></tr><tr><th>(Max Marks)</th><th>50</th><th>100</th><th>50</th><th>100</th><th>300</th><th></th><th></th><th></th></tr></thead><tbody>${markRows}<tr class="summary"><td>Overall Marks</td>${colTotals.map(x=>`<td>${x}</td>`).join('')}<td>${esc(max)}</td><td>${esc(total)}</td><td>${pct.toFixed(1)}%</td><td>${esc(r.calculation?.grade||'-')}</td></tr><tr class="summary"><td>Percentage</td>${colTotals.map((x,i)=>`<td>${(x/(m.length*[50,100,50,100][i]||1)*100).toFixed(1)}%</td>`).join('')}<td></td><td></td><td>${pct.toFixed(1)}%</td><td></td></tr><tr class="summary"><td>Grade</td>${colTotals.map((x,i)=>`<td>${grade(x/(m.length*[50,100,50,100][i]||1)*100)}</td>`).join('')}<td></td><td></td><td></td><td>${esc(r.calculation?.grade||'-')}</td></tr><tr><td>Rank</td><td colspan="8">${esc(r.rank||'-')}</td></tr></tbody></table><div class="lower"><div><table class="mini"><tr><th colspan="3">ATTENDANCE</th></tr><tr><th></th><th>Term-I</th><th>Term-II</th></tr><tr><td>Present days / Working days</td><td>${esc(r.attendance||'-')}</td><td>${esc(r.attendance||'-')}</td></tr></table><table class="mini"><tr><th colspan="3">SUBJECTS (Co-Scholastic Area)</th></tr><tr><th></th><th>Term-I</th><th>Term-II</th></tr>${(r.coScholastic||[]).map(x=>`<tr><td>${esc(x.subject)}</td><td>${esc(x.half)}</td><td>${esc(x.annual)}</td></tr>`).join('')}</table></div><div><table class="mini"><tr><th colspan="3">SUBJECTS (Personality Development)</th></tr><tr><th></th><th>Term-I</th><th>Term-II</th></tr>${(r.personality||[]).map(x=>`<tr><td>${esc(x.subject)}</td><td>${esc(x.half)}</td><td>${esc(x.annual)}</td></tr>`).join('')}</table></div></div><div class="remarks"><b>Remarks:</b> ${esc(r.remarks||'-')}</div><div class="result">Results: ${esc(r.calculation?.result||'-')}</div><div class="bottom"><span>Date: ${new Date().toLocaleDateString('en-GB')}</span></div><div class="sign"><div>Signature of Class Teacher<br>${esc(r.teacherName||'')}</div><div></div><div>Signature of Principal<br>${esc(r.principalName||b.principal||'')}</div></div></div>`
 previewReport(document.querySelector('#reportSearch'),markup,css)

}

// ==========================================
// STUDENT PROMOTION & ACADEMIC YEAR MANAGEMENT
// ==========================================
function nextAcademicYear(year) {
  const match = String(year).match(/^(\d{4})\s*[-/]\s*(\d{4})$/)
  if (match) return `${Number(match[1]) + 1}-${Number(match[2]) + 1}`
  const start = Number(String(year).slice(0, 4))
  return Number.isFinite(start) ? `${start + 1}-${start + 2}` : year
}

function showPromotion() {
  const nextYear = nextAcademicYear(activeAcademicYear)
  const activeStudents = students.filter(s => s.status !== 'Transferred')
  const promoted = promotions.filter(p => p.toYear === activeAcademicYear && p.status === 'Promoted').length
  const repeated = promotions.filter(p => p.toYear === activeAcademicYear && p.status === 'Repeated').length
  const transferred = promotions.filter(p => p.toYear === activeAcademicYear && p.status === 'Transferred').length
  const classNames = [...new Set([...classes.map(c => c.name), ...students.map(s => s.className)].filter(Boolean))]
  layout('promotion', 'Student Promotion & Academic Year', 'Promote students individually or as a class while retaining their history.', `
    <section class="cards promotion-stats">
      <div class="card"><span>Active students</span><h2>${activeStudents.length}</h2></div>
      <div class="card"><span>Promoted this year</span><h2>${promoted}</h2></div>
      <div class="card"><span>Repeated</span><h2>${repeated}</h2></div>
      <div class="card"><span>Transferred</span><h2>${transferred}</h2></div>
    </section>
    <section class="panel promotion-panel">
      <h3>Academic year settings</h3>
      <p>Choose the active academic year. Changing it does not modify previous records.</p>
      <div class="inline-fields"><label>Active academic year<input id="activeAcademicYear" value="${escapeHTML(formatAcademicYear(activeAcademicYear))}"></label><button class="primary-btn" id="saveAcademicYearBtn">Save Academic Year</button></div>
      <p class="muted">Suggested next year: ${escapeHTML(formatAcademicYear(nextYear))}</p>
    </section>
    <section class="panel promotion-panel">
      <h3>Bulk class promotion</h3>
      <div class="promotion-grid">
        <label>From class<select id="bulkFromClass"><option value="">Select current class</option>${classNames.map(c=>`<option>${escapeHTML(c)}</option>`).join('')}</select></label>
        <label>To class<select id="bulkToClass"><option value="">Select destination class</option>${classNames.map(c=>`<option>${escapeHTML(c)}</option>`).join('')}</select></label>
        <label>Next academic year<input id="bulkToYear" value="${escapeHTML(formatAcademicYear(nextYear))}"></label>
        <label>Action<select id="bulkStatus"><option value="Promoted">Promote selected</option><option value="Repeated">Repeat in same class</option><option value="Transferred">Mark transferred</option></select></label>
      </div>
      <div id="bulkStudentList" class="table-scroll"><p class="muted">Choose a current class to load its students.</p></div>
      <button class="primary-btn" id="bulkPromotionBtn">Apply to selected students</button>
    </section>
    <section class="panel promotion-panel">
      <h3>Individual student promotion</h3>
      <div class="promotion-grid">
        <label>Student<select id="individualStudent"><option value="">Select student</option>${activeStudents.map(s=>`<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)} — ${escapeHTML(s.roll)} (${escapeHTML(s.className)})</option>`).join('')}</select></label>
        <label>Destination class<select id="individualToClass"><option value="">Select destination</option>${classNames.map(c=>`<option>${escapeHTML(c)}</option>`).join('')}</select></label>
        <label>Next academic year<input id="individualToYear" value="${escapeHTML(formatAcademicYear(nextYear))}"></label>
        <label>Action<select id="individualStatus"><option value="Promoted">Promoted</option><option value="Repeated">Repeated</option><option value="Transferred">Transferred</option></select></label>
      </div>
      <label>Remarks<textarea id="individualRemarks" rows="2" placeholder="Optional remarks"></textarea></label>
      <button class="primary-btn" id="individualPromotionBtn">Save Individual Decision</button>
    </section>
    <section class="panel promotion-panel">
      <h3>Promotion history</h3>
      <input type="search" id="promotionSearch" placeholder="Search student, class or academic year...">
      <div id="promotionHistory" class="table-scroll"></div>
    </section>
  `)
  renderPromotionHistory()
}

function loadBulkStudents() {
  const from = document.querySelector('#bulkFromClass')?.value
  const box = document.querySelector('#bulkStudentList')
  if (!box) return
  const list = students.filter(s => s.className === from && s.status !== 'Transferred')
  box.innerHTML = list.length ? `<table><thead><tr><th><input type="checkbox" id="selectAllBulk"></th><th>Roll</th><th>Name</th><th>Current class</th></tr></thead><tbody>${list.map(s=>`<tr><td><input type="checkbox" class="bulk-student-check" value="${escapeHTML(s.id)}" checked></td><td>${escapeHTML(s.roll)}</td><td>${escapeHTML(s.name)}</td><td>${escapeHTML(s.className)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No active students found in this class.</p>'
}

function applyPromotion(student, status, toClass, toYear, remarks='') {
  if (!student || !toYear.trim()) throw new Error('Select a student and enter the next academic year.')
  const fromYear = activeAcademicYear
  const duplicate = promotions.some(p => p.studentId === student.id && p.fromYear === fromYear && p.toYear === toYear.trim())
  if (duplicate) throw new Error(`${student.name} already has a promotion decision for ${toYear}.`)
  const fromClass = student.className || ''
  if (status === 'Promoted' && !toClass) throw new Error('Choose a destination class for promotion.')
  const entry = { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()+Math.random()), studentId: student.id, studentName: student.name, roll: student.roll, fromClass, toClass: status === 'Repeated' ? fromClass : (status === 'Transferred' ? fromClass : toClass), fromYear, toYear: toYear.trim(), status, remarks, date: today() }
  student={...student}
  student.status = status === 'Transferred' ? 'Transferred' : 'Active'
  if (status === 'Promoted' && student.className !== toClass) {
    student.className = toClass
    student.section = ''
  }
  if (status === 'Repeated') student.className = fromClass
  student.academicYear = toYear.trim()
  return {student,entry}
}

async function commitPromotions(pairs){
  if(!cloudReady)throw Error('Reconnect before saving promotions.')
  const panel=document.querySelector('.layout')
  panel.inert=true
  let count=0
  try{
    await saveDecisions(pairs,chunk=>{
      for(const {student,entry} of chunk){
        const i=students.findIndex(s=>s.id===student.id)
        if(i>=0)students[i]=student
        promotions.push(entry)
        count++
      }
      cacheRecord(STORAGE.students,JSON.stringify(students))
      cacheRecord(STORAGE.promotions,JSON.stringify(promotions))
    })
  }catch(err){throw Error(count+' decisions confirmed. Reload before retrying. '+err.message)}
  finally{panel.inert=false}
}

function renderPromotionHistory(search='') {
  const el = document.querySelector('#promotionHistory'); if (!el) return
  const q = search.toLowerCase().trim()
  const rows = [...promotions].reverse().filter(p => `${p.studentName} ${p.roll} ${p.fromClass} ${p.toClass} ${p.fromYear} ${p.toYear} ${p.status}`.toLowerCase().includes(q))
  el.innerHTML = `<table><thead><tr><th>Student</th><th>From</th><th>To</th><th>Academic year</th><th>Status</th><th>Date</th></tr></thead><tbody>${rows.length ? rows.map(p=>`<tr><td>${escapeHTML(p.studentName)} (${escapeHTML(p.roll)})</td><td>${escapeHTML(p.fromClass)}</td><td>${escapeHTML(p.toClass)}</td><td>${escapeHTML(formatAcademicYear(p.fromYear))} → ${escapeHTML(formatAcademicYear(p.toYear))}</td><td><span class="status-pill ${p.status.toLowerCase()}">${escapeHTML(p.status)}</span></td><td>${escapeHTML(p.date)}</td></tr>`).join('') : '<tr><td colspan="6">No promotion history yet.</td></tr>'}</tbody></table>`
}

// ==========================================
// 8. NAVIGATION AND BUTTON EVENTS
// ==========================================

app.addEventListener('click', async event => {
  const pageLink = event.target.closest('[data-page]')
  if (pageLink) {
    event.preventDefault()
    const page = pageLink.dataset.page

    if(page==='new-student'){showStudents();openStudentModal()}
    else if (page === 'dashboard') showDashboard()
    else if (page === 'students') showStudents()
    else if (page === 'parents') {
      layout('parents','Parent Portal','Manage guardian logins and publish student information','<section class="panel" id="parentAdminPanel">Loading parents…</section>')
      const panel = document.querySelector('#parentAdminPanel')
      import('./parentAdmin.js').then(({ mountParentAdmin }) => {
        if (panel.isConnected) return mountParentAdmin(panel, students, classes)
      }).catch(error => {
        console.error(error)
        if (panel.isConnected) panel.textContent = 'Could not open Parents. Reopen this page to try again.'
      })
    }
    else if (page === 'classes') showClasses()
    else if (page === 'attendance') {
      try { showAttendance() } catch(e){ alert(e.message) }
    }
    else if(page==='calendar'){
      layout('calendar','School Calendar','Events, holidays and working days','<div id="calendarRoot"></div>')
      openCalendar(document.querySelector('#calendarRoot'),true,classes,branding.schoolName||'Kids Enlighten Academy')
    }
    else if (page === 'exam-attendance') showExamAttendance()
    else if (page === 'fees') openDeferredPage('fees', 'Fees', STORAGE.fees, showFees)
    else if (page === 'legacy-fees') openDeferredPage('fees', 'Fees', STORAGE.fees, showLegacyFees)
    else if (page === 'examinations') showExaminations()
    else if (page === 'bulk-marks') showBulkMarks()
    else if (page === 'exam-report-cards') showExamReportCards()
    else if (page === 'reports') openDeferredPage('reports', 'Annual Report Cards', STORAGE.reports, showReports)
    else if (page === 'branding') showBranding()
    else if (page === 'backup') showBackup()
    else if (page === 'promotion') openDeferredPage('promotion', 'Student Promotion', STORAGE.promotions, showPromotion)
    else if(page==='teachers'||page==='staff-reviews'){
      layout('teachers','Teachers','Staff, teaching assignments and approvals','<div id="staff"></div>')
      teacherPortal(document.querySelector('#staff'), {reviews:page==='staff-reviews',classes,students,calculateReport,year:activeAcademicYear, count:n=>teacherCount=n})
    }
    return
  }

  const backupButton = event.target.closest('#downloadBackupBtn, #restoreBackupBtn')
  if (backupButton?.id === 'downloadBackupBtn') {
    const restoreButton = document.querySelector('#restoreBackupBtn')
    backupButton.disabled = restoreButton.disabled = true
    try {
      const backup = await createSchoolBackup()
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `school-backup-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      localStorage.setItem('school_last_backup', new Date().toISOString())
      alert('Backup downloaded. Keep this file somewhere safe.')
      if (currentPage === 'backup') showBackup()
    } catch (error) {
      console.error('Backup download failed:', error)
      alert('Could not download a complete backup. Check your connection and try again.')
    } finally {
      backupButton.disabled = restoreButton.disabled = false
    }
    return
  }

  if (event.target.closest('#restoreBackupBtn')) {
    const fileInput = document.querySelector('#backupFile')
    const file = fileInput?.files?.[0]
    if (!file) return alert('Please choose a backup JSON file first.')
    const downloadButton = document.querySelector('#downloadBackupBtn')
    backupButton.disabled = downloadButton.disabled = true
    try {
      const backup = JSON.parse(await file.text())
      if (backup?.app !== 'School Management System' ||
          ![1, 2, 3].includes(backup.formatVersion)) {
        throw new Error('This does not look like a valid School Management System backup.')
      }
      if (backup.formatVersion === 3) {
        const records = validateCloudBackup(backup.cloudRecords)
        const { logo, reminder } = backup.deviceSettings ?? {}
        if (typeof logo !== 'string' || ![null, 'yes', 'no'].includes(reminder)) {
          throw new Error('The backup contains invalid device settings.')
        }
        if (!confirm('Restore the full backup? This replaces current school data, including fees and receipts. Records added after the backup that are absent from it will be removed. Download a fresh backup and pause other data entry first.')) return
        try {
          await restoreCloudBackup(records)
        } catch (error) {
          console.error('Full restore failed:', error)
          throw new Error('The restore did not finish. Some batches may have been saved. Retry with the same file before resuming data entry.')
        }
        localStorage.setItem(STORAGE.branding, JSON.stringify({ ...(records.get('school_branding').get('current') || {}), logo }))
        if (reminder === null) localStorage.removeItem('school_backup_reminder')
        else localStorage.setItem('school_backup_reminder', reminder)
        alert('Full backup restored. The page will reload now.')
        window.location.reload()
        return
      }
      if (!backup.data || typeof backup.data !== 'object') {
        throw new Error('This backup is missing its school data.')
      }
      const entries = Object.entries(backup.data)
      const allowedKeys = new Set([...Object.values(STORAGE), 'school_backup_reminder', 'school_last_backup'])
      if (!entries.length || entries.some(([key, value]) => !allowedKeys.has(key) || typeof value !== 'string')) {
        throw new Error('The backup file contains invalid school data.')
      }
      const parsedEntries = entries
        .filter(([key]) => key !== 'school_backup_reminder' && key !== 'school_last_backup')
        .map(([key, value]) => [key, key === STORAGE.academicYear ? value : JSON.parse(value)])
      if (parsedEntries.some(([key, value]) => {
        if (key === STORAGE.academicYear) return false
        if (key === STORAGE.branding) return !value || typeof value !== 'object' || Array.isArray(value)
        return !Array.isArray(value) || value.some(record => !record || typeof record !== 'object')
      })) throw new Error('The backup file contains invalid school records.')
      const feeRecords = backup.formatVersion === 2 ? validateFeeBackup(backup.feeRecords) : null
      const feeMessage = feeRecords
        ? ` This backup contains ${feeRecords.length} fee records.`
        : ' This older backup leaves fee schedules, student fee cards, and receipts as they are.'
      if (!confirm(`Restore school data from this backup? This can replace current school records.${feeMessage} Download a fresh backup before proceeding.`)) return

      const deferredKeys = [STORAGE.fees, STORAGE.reports, STORAGE.promotions]
      await Promise.all(parsedEntries.filter(([key]) => deferredKeys.includes(key)).map(([key]) => loadSchoolCollection(key)))
      if (feeRecords?.length) await restoreFeeBackup(feeRecords)
      for (const [key, value] of parsedEntries) {
        await saveSchoolData(key, value)
      }
      entries.forEach(([key, value]) => localStorage.setItem(key, value))
      alert('Backup restored to the school cloud. The page will reload now.')
      window.location.reload()
    } catch (error) {
      alert(error.message || 'Could not restore this backup. Check your connection and retry.')
    } finally {
      backupButton.disabled = downloadButton.disabled = false
    }
    return
  }

  if (event.target.closest('#saveAcademicYearBtn')) {
    const value = normalizeAcademicYear(document.querySelector('#activeAcademicYear')?.value)
    if (!value) return alert('Enter an academic year, for example 2026-27.')
    if(!await saveData(STORAGE.academicYear, value))return
    activeAcademicYear = value
    if(currentPage!=='promotion')return
    alert('Active academic year saved.')
    showPromotion()
    return
  }
  if (event.target.closest('#bulkPromotionBtn')) {
    const ids = [...document.querySelectorAll('.bulk-student-check:checked')].map(x=>x.value)
    const status = document.querySelector('#bulkStatus').value
    const toClass = document.querySelector('#bulkToClass').value
    const toYear = normalizeAcademicYear(document.querySelector('#bulkToYear').value)
    if (!toYear) return alert('Enter a next academic year such as 2027-28.')
    if (!ids.length) return alert('Select at least one student.')
    if (status === 'Promoted' && !toClass) return alert('Select a destination class.')
    if (!confirm(`Apply ${status.toLowerCase()} to ${ids.length} selected student(s) for ${toYear}?`)) return
    const duplicate = ids.map(id => students.find(s=>s.id===id)).find(st => promotions.some(p => p.studentId === st?.id && p.fromYear === activeAcademicYear && p.toYear === toYear.trim()))
    if (duplicate) return alert(`${duplicate.name} already has a promotion decision for ${toYear}. No students were changed.`)
    try {
      await commitPromotions(ids.map(id => applyPromotion(students.find(s=>s.id===id), status, toClass, toYear, 'Bulk class action')))
      alert(`${ids.length} student decision(s) saved.`)
      showPromotion()
    } catch (error) { alert(error.message) }
    return
  }
  if (event.target.closest('#individualPromotionBtn')) {
    const id = document.querySelector('#individualStudent').value
    const status = document.querySelector('#individualStatus').value
    const toClass = document.querySelector('#individualToClass').value
    const toYear = normalizeAcademicYear(document.querySelector('#individualToYear').value)
    const remarks = document.querySelector('#individualRemarks').value
    try {
      await commitPromotions([applyPromotion(students.find(s=>s.id===id), status, toClass, toYear, remarks)])
      alert('Student promotion decision saved.')
      showPromotion()
    } catch (error) { alert(error.message) }
    return
  }
  if (event.target.closest('#selectAllBulk')) {
    document.querySelectorAll('.bulk-student-check').forEach(x=>x.checked=event.target.checked)
  }

  const close = event.target.closest('[data-close]')
  if (close) {
    document.getElementById(close.dataset.close)?.classList.remove('show')
    editingId = null
    editingClassId = null
  }

  if (event.target.closest('#addStudentBtn')) openStudentModal()
  if (event.target.closest('#addClassBtn')) openClassModal()
  if (event.target.closest('#addFeeBtn')) openFeeModal()
  if (event.target.closest('#addReportBtn')) openReportModal()

  if (event.target.closest('#saveAttendanceBtn')) saveAttendanceForDate()

  const editStudent = event.target.closest('[data-edit-student]')
  if (editStudent) {
    const record = students.find(s => s.id === editStudent.dataset.editStudent)
    if (record) openStudentModal(record)
  }

  const idCard = event.target.closest('[data-id-card]')
  if (idCard && cloudReady) {
    const student = students.find(row => String(row.id) === idCard.dataset.idCard)
    if (student && !student.studentCode) return alert('A student ID has not been assigned. Reload the student list and try again.')
    if (student) openStudentIdCard(student, branding, document.querySelector('#studentTable'))
  }

  const deleteStudent = event.target.closest('[data-delete-student]')
  if (deleteStudent) {
    const id = deleteStudent.dataset.deleteStudent
    const record = students.find(s => s.id === id)
    if (record && confirm(`Delete ${record.name}?`)) {
      students = students.filter(s => s.id !== id)
      saveData(STORAGE.students, students)
      renderStudentTable(document.querySelector('#studentSearch')?.value || '')
    }
  }

  const editClass = event.target.closest('[data-edit-class]')
  if (editClass) {
    const record = classes.find(c => c.id === editClass.dataset.editClass)
    if (record) openClassModal(record)
  }

  const deleteClass = event.target.closest('[data-delete-class]')
  if (deleteClass) {
    const id = deleteClass.dataset.deleteClass
    const record = classes.find(c => c.id === id)
    if (record && confirm(`Delete ${record.name} - ${record.section}?`)) {
      classes = classes.filter(c => c.id !== id)
      saveData(STORAGE.classes, classes)
      renderClassTable(document.querySelector('#classSearch')?.value || '')
    }
  }

  const editFee = event.target.closest('[data-edit-fee]')
  if (editFee) {
    const record = fees.find(f => f.id === editFee.dataset.editFee)
    if (record) openFeeModal(record)
  }

  const deleteFee = event.target.closest('[data-delete-fee]')
  if (deleteFee) {
    const id = deleteFee.dataset.deleteFee
    if (confirm('Delete this fee record?')) {
      fees = fees.filter(f => f.id !== id)
      saveData(STORAGE.fees, fees)
      renderFeeTable(document.querySelector('#feeSearch')?.value || '')
    }
  }

  const payment = event.target.closest('[data-payment]')
  if (payment) addFeePayment(payment.dataset.payment)

  const editReport = event.target.closest('[data-edit-report]')
  if (editReport) {
    const record = reports.find(r => r.id === editReport.dataset.editReport)
    if (record) openReportModal(record)
  }

  const deleteReport = event.target.closest('[data-delete-report]')
  if (deleteReport) {
    const id = deleteReport.dataset.deleteReport
    if (confirm('Delete this report card?')) {
      reports = reports.filter(r => r.id !== id)
      saveData(STORAGE.reports, reports)
      renderReportTable(document.querySelector('#reportSearch')?.value || '')
    }
  }

  const print = event.target.closest('[data-print-report]')
  if (print) printReport(print.dataset.printReport)
})

// ==========================================
// 9. SEARCH AND SELECTOR EVENTS
// ==========================================

app.addEventListener('input', event => {
  if (event.target.id === 'studentSearch') renderStudentTable(event.target.value)
  if (event.target.id === 'classSearch') renderClassTable(event.target.value)
  if (event.target.id === 'feeSearch') renderFeeTable(event.target.value)
  if (event.target.id === 'reportSearch') renderReportTable(event.target.value)
  if (event.target.id === 'promotionSearch') renderPromotionHistory(event.target.value)
})

app.addEventListener('change', event => {
  if(event.target.matches('.attendance-status'))rollDirty=true
  if(event.target.id==='attendanceDate'){document.querySelector('.calWarn').textContent=caution(event.target.value);rollDirty=false;watchRoll()}
  if(event.target.id==='attendanceClass')rollDirty=false
  if (event.target.id === 'bulkFromClass') loadBulkStudents()
  if (event.target.id === 'promotionSearch') renderPromotionHistory(event.target.value)
  if (event.target.id === 'backupReminder') {
    localStorage.setItem('school_backup_reminder', event.target.checked ? 'yes' : 'no')
  }
  if (event.target.id === 'attendanceDate' ||
      event.target.id === 'attendanceClass') {
    renderAttendanceTable()
  }
})

// ==========================================
// 10. FORM SUBMISSIONS
// ==========================================

app.addEventListener('submit', async event => {
  if (event.defaultPrevented) return
  const form = event.target
  const formData = new FormData(form)
  const record = Object.fromEntries(formData.entries())
  if (typeof record.academicYear === 'string') {
    record.academicYear = normalizeAcademicYear(record.academicYear) || record.academicYear.trim()
  }

  if (form.id === 'studentForm') {
    event.preventDefault()
    for (const field of ['fatherName', 'motherName', 'guardian']) {
      record[field] = record[field].trim()
    }
    record.name = record.name.trim()
    record.roll = record.roll.trim()

    const duplicate = students.some(s =>
      s.roll.toLowerCase() === record.roll.toLowerCase() &&
      s.className.toLowerCase() === record.className.toLowerCase() &&
      s.id !== editingId
    )
    if (duplicate) return alert('This roll number is already registered in this class.')

    if (editingId) {
      students = students.map(s => s.id === editingId ? { ...s, ...record } : s)
    } else {
      if (!cloudReady) return alert('Connect to the school cloud first.')
      const button=form.querySelector('.save-btn');if(button.disabled)return;button.disabled=true
      try { students.push(await assignStudentCode({id:crypto.randomUUID(), ...record},maxStudentCode())) } catch(e) { alert('Student could not be confirmed: '+e.message+'. Reload before retrying.');return } finally {button.disabled=false}
    }

    saveData(STORAGE.students, students)
    document.querySelector('#studentModal').classList.remove('show')
    editingId = null
    showStudents()
  }

  if (form.id === 'classForm') {
    event.preventDefault()
    record.name = record.name.trim()
    record.section = record.section.trim().toUpperCase()
    record.classTeacher = record.classTeacher.trim()
    record.subjects = uniqueSubjects(record.subjects.split(','))
    if (record.subjects.some(subject => subject.length > 100)) return alert('Subject names must be 100 characters or shorter.')

    const duplicate = classes.some(c =>
      c.name.toLowerCase() === record.name.toLowerCase() &&
      c.section.toLowerCase() === record.section.toLowerCase() &&
      c.id !== editingClassId
    )
    if (duplicate) return alert('This class and section already exist.')

    if (editingClassId) {
      classes = classes.map(c => c.id === editingClassId ? { ...c, ...record } : c)
    } else {
      classes.push({ id: Date.now().toString(), ...record })
    }

    saveData(STORAGE.classes, classes)
    document.querySelector('#classModal').classList.remove('show')
    editingClassId = null
    showClasses()
  }

  if (form.id === 'feeForm') {
    event.preventDefault()
    record.totalFee = Number(record.totalFee)
    record.amountPaid = Number(record.amountPaid || 0)

    if (record.amountPaid < 0 || record.totalFee < 0) {
      return alert('Fee amounts cannot be negative.')
    }

    if (record.amountPaid > record.totalFee &&
        !confirm('Paid amount is more than the total fee. Continue?')) return

    const duplicate = fees.some(f =>
      f.studentId === record.studentId &&
      (normalizeAcademicYear(f.academicYear) || f.academicYear) === record.academicYear &&
      f.id !== editingId
    )
    if (duplicate) return alert('A fee record already exists for this student and academic year. Edit that record instead.')

    if (editingId) {
      const old = fees.find(f => f.id === editingId)
      fees = fees.map(f => f.id === editingId
        ? { ...f, ...record, payments: old?.payments || [] }
        : f)
    } else {
      fees.push({
        id: Date.now().toString(),
        ...record,
        payments: record.amountPaid > 0
          ? [{ amount: record.amountPaid, date: today() }]
          : []
      })
    }

    saveData(STORAGE.fees, fees)
    document.querySelector('#feeModal').classList.remove('show')
    editingId = null
    showFees()
  }

  if (form.id === 'brandingForm') {
    event.preventDefault()
    const button = form.querySelector('button[type="submit"]')
    if (button.disabled) return
    button.disabled = true
    const { logo: file, ...details } = record
    try {
      let logo = branding.logo || ''
      if (file.size) {
        logo = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result)
          reader.onerror = () => reject(reader.error)
          reader.readAsDataURL(file)
        })
      }
      const nextBranding = { ...branding, ...details, logo }
      const saved = await saveData(STORAGE.branding, nextBranding)
      if (!saved) return
      branding = nextBranding
      if (form.isConnected) {
        alert('School branding saved successfully.')
        showBranding()
      }
    } catch (error) {
      console.error('Could not save school branding:', error)
      alert('Could not save school branding. If you selected a logo, try a smaller image.')
    } finally {
      button.disabled = false
    }
  }

  if (form.id === 'reportForm') {
    event.preventDefault()

    let marks
    try {
      marks = parseMarks(record.marks)
    } catch (error) {
      return alert(error.message)
    }

    const passMark = Number(record.passMark)
    if (!Number.isFinite(passMark) || passMark < 0 || passMark > 100) {
      return alert('Pass mark must be between 0 and 100.')
    }

    const calculation = calculateReport(marks, passMark)

    const duplicate = reports.some(r =>
      r.studentId === record.studentId &&
      (normalizeAcademicYear(r.academicYear) || r.academicYear) === record.academicYear &&
      r.id !== editingId
    )
    if (duplicate) return alert('A report card already exists for this student and academic year. Edit the existing report instead.')

    const saved = {
      id: editingId || Date.now().toString(),
      studentId: record.studentId,
      studentSnapshot: (() => {
        const st = students.find(x => x.id === record.studentId) || {}
        return {
          name: st.name || '',
          roll: st.roll || '',
          admissionNo: st.admissionNo || '',
          admissionNumber: st.admissionNumber || '',
          className: st.className || '',
          dob: st.dob || '',
          dateOfBirth: st.dateOfBirth || '',
          fatherName: st.fatherName ?? st.guardian ?? '',
          phone: st.phone || '',
          mobile: st.mobile || ''
        }
      })(),
      academicYear: record.academicYear.trim(),
      marks,
      passMark,
      calculation,
      remarks: record.remarks,
      teacherName: record.teacherName,
      principalName: record.principalName,
      attendance: record.attendance,
      coScholastic: parseGradeLines(record.coScholastic || ''),
      personality: parseGradeLines(record.personality || ''),
      rank: record.rank
    }

    if (editingId) reports = reports.map(r => r.id === editingId ? saved : r)
    else reports.push(saved)

    saveData(STORAGE.reports, reports)
    document.querySelector('#reportModal').classList.remove('show')
    editingId = null
    showReports()
  }
})

// ==========================================
// 11. START APPLICATION
// ==========================================

watchLogin(async (user) => {
  resetCalendar()
  deferredSchoolData.clear()
  stopInbox?.();stopRoll?.();livePending=[];reviewItems=null
  if (user) {
    cloudReady = false
    cloudErrorShown = false
    app.innerHTML = '<div class="login-page"><div class="login-card"><progress aria-label="Loading school records"></progress><h2>Loading school records…</h2><p>Please wait while your secure school data is loaded.</p></div></div>'

    try {
      const administrator=await adminUser(user)
      if(getAuth().currentUser?.uid!==user.uid)return
      if (!administrator) {
        const parent = await readParentAccount(user.uid).catch(error => {
          // Existing teacher sign-in also works while the parent rules are being rolled out.
          if (error.code !== 'permission-denied') throw error
          return null
        })
        if (getAuth().currentUser?.uid !== user.uid) return
        if (parent) {
          const { mountParentPortal } = await import('./parentPortal.js')
          if (getAuth().currentUser?.uid !== user.uid) return
          app.innerHTML = '<div id="parentPortal"></div>'
          return await mountParentPortal(document.querySelector('#parentPortal'), user.uid)
        }
        app.innerHTML='<div id="staff"></div>'
        return teacherPortal(document.querySelector('#staff'))
      }
      const isCurrent = () => getAuth().currentUser?.uid === user.uid
      const [team,cloud]=await Promise.all([staffList(),loadSchoolData(isCurrent)])
      if (!isCurrent()) return
      teacherCount=team.filter(t=>t.active).length
      students = cloud.students
      const roster = await assignMissingStudentCodes(students, maxStudentCode(), isCurrent)
      if (!isCurrent()) return
      students = roster
      classes = cloud.classes
      attendance = []
      fees = []
      reports = []
      promotions = []
      // The logo remains in this browser for now; other branding settings sync to Firestore.
      branding = { ...(cloud.branding.id ? cloud.branding : branding), logo: branding.logo || '' }
      activeAcademicYear = normalizeSchoolAcademicYear(cloud.academicYear) || currentAcademicYear()

      cacheRecord(STORAGE.students, JSON.stringify(students))
      cacheRecord(STORAGE.classes, JSON.stringify(classes))

      try{localStorage.setItem(STORAGE.branding, JSON.stringify(branding))}catch(error){console.warn("Device branding cache full",error)}
      cacheRecord(STORAGE.academicYear, activeAcademicYear)

      if(getAuth().currentUser?.uid!==user.uid)return
      cloudReady = true
      bindInbox()
      showDashboard()
    } catch (error) {
      if(getAuth().currentUser?.uid!==user.uid)return
      console.error('Could not load school records from Firestore:', error)
      app.innerHTML = '<div class="login-page"><div class="login-card"><h2>Could not load school records</h2><p>The account is signed in, but the school database could not be reached. Check your internet connection and Firestore security rules, then reload this page.</p><button id="retryCloudLoad" type="button">Try Again</button><button id="cloudLogout" type="button">Log Out</button></div></div>'
      document.querySelector('#retryCloudLoad')?.addEventListener('click', () => window.location.reload())
      document.querySelector('#cloudLogout')?.addEventListener('click', () => logoutUser())
    }
  } else {
    cloudReady = false
    showLogin()
  }
})
