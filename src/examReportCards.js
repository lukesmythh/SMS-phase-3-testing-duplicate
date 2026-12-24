import {previewReport} from './reportPrint.js'
import printStyles from './examReportCards.css?inline'
import { collection, doc, getDocsFromServer, getDocFromServer, limit, query, runTransaction, serverTimestamp, startAfter, where } from 'firebase/firestore'
import { db } from './firebase.js'
import { examinations, examResultRef, formatAcademicYear, normalizeAcademicYear } from './examinations.js'
import { examAttendanceRef } from './examAttendance.js'
import './examReportCards.css'

const examIds = Object.keys(examinations)
const periodColumns = Object.values(examinations)
const attendanceIds = ['half-yearly', 'annual']
const periodNames = examinations
const personalityTraits = [
  ['courteousness', 'Courteousness & Obedience'],
  ['confidence', 'Confidence'],
  ['neatness', 'Neatness'],
  ['regularity', 'Regularity and Punctuality']
]
const reportTitles = Object.fromEntries(examIds.map(id => [
  id, id === 'annual' ? 'Final Term Report Card' : `${periodNames[id]} Report Card`
]))

async function loadLinkedRecords(year, examId, studentId) {
  const resultIds = examId === 'annual' ? examIds : [examId]
  const read = async ref => (await getDocFromServer(ref)).data() ?? null
  const [results, attendance, student] = await Promise.all([
    Promise.all(resultIds.map(async id => [id, await read(examResultRef(year, id, studentId))])),
    Promise.all(attendanceIds.map(async id => [id, await read(examAttendanceRef(year, id, studentId))])),
    read(doc(db, 'school_students', studentId))
  ])
  return {
    results: Object.fromEntries(results.map(([id, result]) => [
      id, result?.marks?.length ? {
        marks: result.marks, calculation: result.calculation, passMark: result.passMark ?? 33,
        remarks: result.remarks ?? ''
      } : null
    ])),
    termAttendance: Object.fromEntries(attendance.map(([id, data]) => [
      id, data ? {
        presentDays: data.presentDays, workingDays: data.workingDays,
        absentDays: data.absentDays, percentage: data.percentage
      } : null
    ])),
    student
  }
}
const formatNumber = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 6 })
const formatPercent = value => value == null ? '—' : `${value.toFixed(1)}%`

function reportNotesRef(academicYear, examId, studentId) {
  return doc(db, 'school_exam_report_notes', `${academicYear}_${examId}_${encodeURIComponent(studentId)}`)
}

const normalizeTrait = name => String(name ?? '').toLowerCase().replace(/\band\b/g, '&').replace(/[^a-z]/g, '')

function termPersonalityGrades(saved) {
  return Object.fromEntries(personalityTraits.map(([key, label]) => [
    key, saved?.personalityGrades?.[key] ??
      saved?.personality?.find(({ name }) => normalizeTrait(name) === normalizeTrait(label))?.grade ?? ''
  ]))
}

async function loadOtherTermReport(year, examId, studentId) {
  if (!attendanceIds.includes(examId)) return null
  const id = attendanceIds.find(term => term !== examId)
  const ref = reportNotesRef(year, id, studentId)
  return { id, ref, data: (await getDocFromServer(ref)).data() }
}

function reportFamilyNames(student) {
  return {
    fatherName: student.fatherName ?? student.guardian ?? '',
    guardian: student.fatherName == null ? '' : student.guardian ?? '',
    motherName: student.motherName ?? ''
  }
}

function reportDetails(saved, result) {
  return {
    remarks: saved?.remarks ?? [
      saved?.teacherRemarks ?? result.remarks, saved?.principalRemarks
    ].filter(value => value?.trim()).join('\n'),
    coScholastic: saved?.coScholastic ?? [],
    personality: saved?.personality ?? []
  }
}

function subjectGrade(percentage, passMark) {
  const grades = [[90, 'A+'], [80, 'A'], [70, 'B+'], [60, 'B'], [50, 'C'], [40, 'D']]
  return grades.find(([minimum]) => percentage >= minimum)?.[1] ?? (percentage >= passMark ? 'E' : 'F')
}

function parseReportGrades(text, label) {
  const grades = []
  for (const [index, line] of text.split('\n').entries()) {
    if (!line.trim()) continue
    const [name, grade, ...extra] = line.split(',').map(part => part.trim())
    if (!name || !grade || extra.length) {
      throw Error(`${label}, line ${index + 1}: enter a name and grade separated by one comma.`)
    }
    grades.push({ name, grade })
  }
  return grades
}

export function renderExamReportCard({ title, examId, academicYear, student, branding, result, periodResults, termAttendance, notes, issuedOn, escapeHTML: e }) {
  const schoolName = branding.schoolName?.trim() || 'Kids Enlighten Academy'
  const customHeading = branding.reportTitle?.trim()
  const heading = customHeading && customHeading.toLowerCase() !== 'final term report card' &&
    customHeading.toLowerCase() !== title.toLowerCase() ? customHeading : ''
  const uploadedLogo = /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(branding.logo || '')
  const logo = uploadedLogo ? branding.logo : '/school-logo.png'
  const isFinal = examId === 'annual'
  const activeIds = isFinal ? examIds : [examId]
  const records = { ...periodResults, [examId]: result }
  const number = value => formatNumber.format(value)
  const subjects = new Map()
  for (const id of activeIds) {
    for (const mark of records[id]?.marks ?? []) {
      const key = mark.subject.trim().replace(/\s+/g, ' ').toLowerCase()
      if (!subjects.has(key)) subjects.set(key, { name: mark.subject, scores: {} })
      subjects.get(key).scores[id] = mark
    }
  }
  const activeMarks = [...subjects.values()]
  const incomplete = isFinal && (!activeMarks.length || activeMarks.some(({ scores }) => activeIds.some(id => !scores[id])))
  const totals = activeMarks.flatMap(({ scores }) => Object.values(scores))
  const total = totals.reduce((sum, mark) => sum + (mark.absent ? 0 : mark.obtained), 0)
  const maximum = totals.reduce((sum, mark) => sum + mark.maximum, 0)
  const percentage = isFinal ? (maximum ? total / maximum * 100 : null) : result.calculation.percentage
  const passMark = result.passMark ?? 33
  const failed = activeMarks.some(({ scores }) => {
    const marks = Object.values(scores)
    return marks.reduce((sum, mark) => sum + (mark.absent ? 0 : mark.obtained), 0) /
      marks.reduce((sum, mark) => sum + mark.maximum, 0) * 100 < passMark
  })
  const grade = isFinal ? (incomplete ? 'Pending' : subjectGrade(percentage, passMark)) : result.calculation.grade
  const outcome = isFinal ? (incomplete ? 'Pending – marks missing' : failed ? 'FAIL' : 'PASS') : result.calculation.result
  const periodCells = valueFor => examIds.map(id => `<td>${valueFor(id)}</td>`).join('')
  const periodCalc = id => activeIds.includes(id) ? records[id]?.calculation : null
  const details = [
    ['Admission no.', student.admissionNo || student.admissionNumber || student.studentCode],
    ['Standard', student.className],
    ["Student's name", student.name],
    ['Section', student.section],
    ['DOB', student.dob || student.dateOfBirth],
    ['Roll number', student.roll],
    ["Father's Name", student.fatherName ?? student.guardian],
    ["Mother's Name", student.motherName]
  ]
  const contacts = [
    branding.phone && 'Phone: ' + branding.phone,
    branding.email && 'Email: ' + branding.email,
    branding.website,
    branding.registration && 'Govt. Regd No: ' + branding.registration,
    branding.udise && 'DISE Code: ' + branding.udise
  ].filter(Boolean)
  const attendanceRows = [
    ['Present days / Working days', data => data ? `${data.presentDays} / ${data.workingDays}` : '—'],
    ['Absent days', data => data?.absentDays ?? '—'],
    ['Attendance percentage', data => formatPercent(data?.percentage)]
  ]

  function gradeRows(grades) {
    return grades?.length
      ? grades.map(({ name, grade }) => `<tr><th scope="row">${e(name)}</th><td>${e(grade)}</td></tr>`).join('')
      : '<tr><td colspan="2">—</td></tr>'
  }

  const personalityTable = notes.termGrades ? `
    <thead><tr><th colspan="3">SUBJECTS (Personality Development)</th></tr>
      <tr><th scope="col">Trait</th>${attendanceIds.map(id => `<th scope="col">${e(periodNames[id])}</th>`).join('')}</tr></thead>
    <tbody>${personalityTraits.map(([key, label]) => `<tr><th scope="row">${e(label)}</th>${attendanceIds.map(id => `<td>${e(notes.termGrades[id][key] || '—')}</td>`).join('')}</tr>`).join('')}
    ${(notes.personality ?? []).filter(({ name }) => !personalityTraits.some(([, label]) =>
      normalizeTrait(name) === normalizeTrait(label))).map(({ name, grade }) =>
      `<tr><th scope="row">${e(name)}</th>${attendanceIds.map(id => `<td>${e(id === examId ? grade : '—')}</td>`).join('')}</tr>`).join('')}</tbody>`
    : `<thead><tr><th colspan="2">SUBJECTS (Personality Development)</th></tr></thead>
      <tbody>${gradeRows(notes.personality)}</tbody>`

  return `
    <img class="legacy-report-watermark" src="${e(logo)}" alt="" aria-hidden="true">
    <div class="legacy-report-heading">
      <img src="${e(logo)}" alt="School logo">
      <h2>${e(schoolName)}</h2>
      ${branding.address ? `<p class="legacy-report-address">${e(branding.address)}</p>` : ''}
      ${contacts.length ? `<p>${contacts.map(e).join(' | ')}</p>` : ''}
      ${branding.motto ? `<p class="legacy-report-motto"><i>${e(branding.motto)}</i></p>` : ''}
    </div>
    <h3 class="legacy-report-title">${heading ? `${e(heading)}<br>` : ''}${e(title)} · ${e(formatAcademicYear(academicYear))}</h3>
    <dl class="legacy-report-student">
      ${details.map(([label, value]) => `<div><dt>${e(label)}</dt><dd>${e(value ?? '—') || '—'}</dd></div>`).join('')}
    </dl>
    <div class="table-scroll">
      <table class="legacy-report-marks">
        <thead>
          <tr><th scope="col">SUBJECTS (Scholastics Area)</th>${periodColumns.map(label => `<th scope="col">${label}</th>`).join('')}<th scope="col">F.M.</th><th scope="col">M.O.</th><th scope="col">PER (%)</th><th scope="col">GRADE</th></tr>
          <tr><th scope="row">(Max Marks)</th>${examIds.map(id => {
            const maximums = new Set(activeIds.includes(id) ? records[id]?.marks.map(mark => mark.maximum) : [])
            return `<th>${maximums.size === 1 ? number([...maximums][0]) : maximums.size ? 'Varies by subject' : '—'}</th>`
          }).join('')}<th colspan="4"></th></tr>
        </thead>
        <tbody>
          ${activeMarks.map(({ name, scores }) => {
            const marks = Object.values(scores)
            const rowMax = marks.reduce((sum, mark) => sum + mark.maximum, 0)
            const rowTotal = marks.reduce((sum, mark) => sum + (mark.absent ? 0 : mark.obtained), 0)
            const percent = rowTotal / rowMax * 100
            const absent = marks.every(mark => mark.absent)
            const missing = activeIds.some(id => !scores[id])
            return `<tr><th scope="row">${e(name)}</th>${periodCells(id => {
              const mark = scores[id]
              return mark ? (mark.absent ? 'AB' : number(mark.obtained)) : '—'
            })}<td>${number(rowMax)}</td><td>${!isFinal && absent ? 'AB' : number(rowTotal)}</td><td>${(!isFinal && absent) ? '—' : formatPercent(percent)}</td><td>${missing || absent ? '—' : subjectGrade(percent, passMark)}</td></tr>`
          }).join('')}
          <tr class="legacy-report-summary"><th scope="row">Overall Marks</th>${periodCells(id => periodCalc(id) ? number(periodCalc(id).total) : '—')}<td>${number(maximum)}</td><td>${number(total)}</td><td>${formatPercent(percentage)}</td><td>${e(grade)}</td></tr>
          <tr class="legacy-report-summary"><th scope="row">Percentage</th>${periodCells(id => formatPercent(periodCalc(id)?.percentage))}<td></td><td></td><td></td><td></td></tr>
          <tr class="legacy-report-summary"><th scope="row">Grade</th>${periodCells(id => e(periodCalc(id)?.grade ?? '—'))}<td></td><td></td><td></td><td>${e(grade)}</td></tr>
          <tr><th scope="row">Rank</th><td colspan="8">—</td></tr>
        </tbody>
      </table>
    </div>
    <div class="legacy-report-lower">
      <div>
        <table class="legacy-report-mini">
          <thead><tr><th colspan="3">ATTENDANCE</th></tr><tr><th scope="col"></th>${attendanceIds.map(id => `<th scope="col">${periodNames[id]}</th>`).join('')}</tr></thead>
          <tbody>${attendanceRows.map(([label, value]) => `<tr><th scope="row">${label}</th>${attendanceIds.map(id => `<td>${e(value(termAttendance?.[id]))}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
        <table class="legacy-report-mini">
          <thead><tr><th colspan="2">SUBJECTS (Co-Scholastic Area)</th></tr></thead>
          <tbody>${gradeRows(notes.coScholastic)}</tbody>
        </table>
      </div>
      <table class="legacy-report-mini">
        ${personalityTable}
      </table>
    </div>
    <section class="legacy-report-remarks">
      <b>Remarks</b>
      <p>${(notes.remarks || '—').split('\n').map(e).join('<br>')}</p>
    </section>
    <p class="legacy-report-result">Results: ${e(outcome)}</p>
    <p class="legacy-report-date">Date: ${new Date(issuedOn || Date.now()).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' })}</p>
    <div class="legacy-report-signatures">
      <div>Signature of Class Teacher</div>
      <div>Signature of Principal${branding.principal ? `<br>${e(branding.principal)}` : ''}</div>
    </div>`
}

export function mountExamReportCards(root, { year, students, branding, escapeHTML: e }) {
  const classOf = student => String(student.className ?? '').trim()
  const sectionOf = student => String(student.section ?? '').trim()
  const naturalOrder = new Intl.Collator(undefined, { numeric: true })
  const classNames = [...new Set(students.map(classOf).filter(Boolean))].sort(naturalOrder.compare)
  root.innerHTML = `
    <div class="exam-report-tabs exam-report-controls" role="group" aria-label="Exam report views">
      <button type="button" id="showSavedExamReports" aria-pressed="true">Saved Reports</button>
      <button type="button" id="showGenerateExamReport" aria-pressed="false">Generate Report</button>
    </div>
    <section id="savedExamReports" class="exam-report-controls">
      <label>Search saved reports
        <input id="savedReportSearch" type="search" placeholder="Search student, roll number or admission number">
      </label>
      <div class="saved-report-filters">
        <label>Academic year <input id="savedReportYear" value="${e(formatAcademicYear(year))}" placeholder="2026-27"></label>
        <label>Exam <select id="savedReportExam"><option value="">All exams</option>${Object.entries(periodNames).map(([id, name]) => `<option value="${id}">${e(name)}</option>`).join('')}</select></label>
        <label>Class <select id="savedReportClass"></select></label>
        <label>Section <select id="savedReportSection"></select></label>
      </div>
      <button type="button" id="resetSavedExamReports" class="edit-btn">Reset filters</button>
      <p id="savedReportLoading" role="status" hidden></p>
      <div id="savedExamReportResults"></div>
    </section>
    <form id="examReportLookup" class="exam-report-controls" hidden>
      <div class="promotion-grid">
        <label>Academic year <input name="year" value="${e(formatAcademicYear(year))}" placeholder="2026-27" required></label>
        <label>Report card
          <select name="examId">${Object.entries(reportTitles).map(([id, title]) => `<option value="${id}">${id === 'annual' ? 'Term-II · ' : ''}${title}</option>`).join('')}</select>
        </label>
        <label>Class
          <select name="className" required>
            <option value="">Select class</option>
            ${classNames.map((name, index) => `<option value="${index}">${e(name)}</option>`).join('')}
            <option value="all">All classes</option>
          </select>
        </label>
        <label>Section
          <select name="section" disabled><option value="">All sections</option></select>
        </label>
        <label>Student
          <select name="studentId" required disabled><option value="">Select a class first</option></select>
        </label>
      </div>
      <button type="submit" class="primary-btn">Generate report card</button>
    </form>
    <p id="examReportStatus" role="status" class="form-help exam-report-controls" hidden></p>
    <div id="examReportOutput"></div>`

  const lookup = root.querySelector('form')
  const status = root.querySelector('#examReportStatus')
  const { className: reportClass, section: reportSection, studentId: reportStudent } = lookup.elements
  const output = root.querySelector('#examReportOutput')
  const generate = lookup.querySelector('button')
  const savedList = root.querySelector('#savedExamReports')
  const savedTab = root.querySelector('#showSavedExamReports')
  const generateTab = root.querySelector('#showGenerateExamReport')
  const search = root.querySelector('#savedReportSearch')
  const yearFilter = root.querySelector('#savedReportYear')
  const examFilter = root.querySelector('#savedReportExam')
  const classFilter = root.querySelector('#savedReportClass')
  const sectionFilter = root.querySelector('#savedReportSection')
  const results = root.querySelector('#savedExamReportResults')
  const listStatus = root.querySelector('#savedReportLoading')
  const cache = new Map()
  const pageSize = 20
  let page = 1
  let entries = []
  let matched = []
  let dirty = false
  let listRequest = 0
  let loadingYear = ''

  function setBusy(busy) {
    for (const control of [generate, savedTab, generateTab, yearFilter]) control.disabled = busy
  }

  function message(text) {
    status.textContent = text
    status.hidden = !text
  }

  function switchView(view) {
    savedTab.setAttribute('aria-pressed', view !== 'generate')
    generateTab.setAttribute('aria-pressed', view === 'generate')
    savedList.hidden = view !== 'saved'
    lookup.hidden = view !== 'generate'
    if (view !== 'report') output.replaceChildren()
    message('')
  }

  function fillOptions(select, values, label) {
    const previous = select.value
    const options = [...new Set(values.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }))
    select.innerHTML = `<option value="">${label}</option>` + options.map(value => `<option value="${e(value)}">${e(value)}</option>`).join('')
    if (options.some(value => String(value) === previous)) select.value = previous
  }

  function updateReportStudents() {
    const selectedClass = reportClass.value
    const classRoster = selectedClass === 'all' ? students : students.filter(student =>
      classOf(student) === classNames[Number(selectedClass)]
    )
    const sections = selectedClass && selectedClass !== 'all' ? classRoster.map(sectionOf) : []
    fillOptions(reportSection, sections, 'All sections')
    reportSection.disabled = reportSection.options.length < 2
    const roster = selectedClass ? classRoster.filter(student =>
      !reportSection.value || sectionOf(student) === reportSection.value
    ) : []
    roster.sort((a, b) => naturalOrder.compare(String(a.roll ?? ''), String(b.roll ?? '')) ||
      naturalOrder.compare(String(a.name ?? ''), String(b.name ?? '')))
    reportStudent.disabled = roster.length === 0
    const placeholder = !selectedClass ? 'Select a class first' : roster.length ? 'Select student' : 'No students found'
    reportStudent.innerHTML = `<option value="">${placeholder}</option>` + roster.map(student =>
      `<option value="${e(student.id)}">${e(student.name)} — ${e(classOf(student))}${sectionOf(student) ? ' / ' + e(sectionOf(student)) : ''} — Roll ${e(student.roll)}</option>`
    ).join('')
  }

  function filterReports(resetPage = true) {
    if (resetPage) page = 1
    fillOptions(classFilter, entries.map(({ snapshot }) => snapshot.student.className), 'All classes')
    fillOptions(sectionFilter, entries
      .filter(({ snapshot }) => !classFilter.value || String(snapshot.student.className) === classFilter.value)
      .map(({ snapshot }) => snapshot.student.section), 'All sections')
    const keywords = search.value.trim().toLowerCase().split(/\s+/)
    matched = entries.filter(({ snapshot }) => {
      const { student, examId } = snapshot
      const fields = [student.name, student.roll, student.admissionNo, student.admissionNumber, student.studentCode]
      const searchable = fields.join(' ').toLowerCase()
      return keywords.every(word => searchable.includes(word)) &&
        (!examFilter.value || examId === examFilter.value) &&
        (!classFilter.value || String(student.className) === classFilter.value) &&
        (!sectionFilter.value || String(student.section) === sectionFilter.value)
    })
    renderResults()
  }

  function renderResults() {
    const pages = Math.max(1, Math.ceil(matched.length / pageSize))
    page = Math.min(page, pages)
    const first = (page - 1) * pageSize
    results.innerHTML = `<h3 aria-live="polite">${matched.length} saved ${matched.length === 1 ? 'report' : 'reports'}</h3>`
    if (!matched.length) {
      results.insertAdjacentHTML('beforeend', '<p>No saved reports match your filters.</p>')
      return
    }
    const visible = matched.slice(first, first + pageSize)
    results.insertAdjacentHTML('beforeend', `
      <div class="table-scroll"><table class="saved-report-table">
        <thead><tr><th scope="col">Student</th><th scope="col">Admission No.</th><th scope="col">Class / Section</th><th scope="col">Roll No.</th><th scope="col">Exam</th><th scope="col">Action</th></tr></thead>
        <tbody>${visible.map(({ snapshot }, index) => {
          const { student, examId } = snapshot
          const studentClass = [student.className, student.section].filter(Boolean).join(' / ')
          return `<tr><th scope="row">${e(student.name)}</th><td>${e(student.admissionNo || student.admissionNumber || student.studentCode || '—')}</td><td>${e(studentClass || '—')}</td><td>${e(student.roll ?? '—')}</td><td>${e(periodNames[examId])}</td><td><button type="button" class="primary-btn" data-saved-report="${first + index}" aria-label="Open report for ${e(student.name)}">Open</button></td></tr>`
        }).join('')}</tbody>
      </table></div>
      <div class="saved-report-pagination">
        <span>${first + 1}–${first + visible.length} of ${matched.length}</span>
        <div>
          <button type="button" class="edit-btn" data-report-page="${page - 1}" ${page === 1 ? 'disabled' : ''}>Previous</button>
          <label>Page <select id="savedReportPage" aria-label="Page">${Array.from({ length: pages }, (_, index) => index + 1).map(number => `<option ${number === page ? 'selected' : ''}>${number}</option>`).join('')}</select> of ${pages}</label>
          <button type="button" class="edit-btn" data-report-page="${page + 1}" ${page === pages ? 'disabled' : ''}>Next</button>
        </div>
      </div>`)
  }

  async function loadReports(resetPage = true) {
    if (generate.disabled) return
    const academicYear = normalizeAcademicYear(yearFilter.value)
    if (academicYear && academicYear === loadingYear) {
      if (resetPage) filterReports()
      return
    }
    const request = ++listRequest
    const isCurrent = () => root.isConnected && request === listRequest
    const progress = text => {
      listStatus.textContent = text
      listStatus.hidden = !text
    }
    loadingYear = academicYear
    entries = []
    results.replaceChildren()
    if (!academicYear) return progress('Enter an academic year such as 2026-27.')
    try {
      if (!cache.has(academicYear)) {
        progress('Loading saved report cards…')
        const source = query(collection(db, 'school_exam_report_notes'), where('academicYear', '==', academicYear))
        const saved = []
        const sortByName = (a, b) => String(a.snapshot.student.name).localeCompare(String(b.snapshot.student.name))
        let cursor
        let size = pageSize
        let showFirstPage = true
        while (isCurrent()) {
          const batch = await getDocsFromServer(query(source, ...(cursor ? [startAfter(cursor)] : []), limit(size)))
          if (!isCurrent()) return
          for (const document of batch.docs) {
            const record = document.data()
            if (record.snapshot?.student && Object.hasOwn(examinations, record.snapshot.examId)) saved.push(record)
          }
          if (batch.size < size) break
          if (showFirstPage && saved.length >= pageSize) {
            entries = saved.slice().sort(sortByName)
            filterReports(resetPage)
            progress('First reports loaded. Search and filters will include all reports when loading finishes.')
            showFirstPage = false
            await new Promise(resolve => setTimeout(resolve, 0))
          }
          cursor = batch.docs.at(-1)
          size = 150
        }
        if (!isCurrent()) return
        saved.sort(sortByName)
        cache.set(academicYear, saved)
      }
      if (!isCurrent()) return
      entries = cache.get(academicYear)
      filterReports(resetPage)
      progress('')
    } catch (error) {
      console.error(error)
      if (isCurrent()) progress('Could not finish loading saved report cards. Choose Saved Reports to retry.')
    } finally {
      if (isCurrent()) loadingYear = ''
    }
  }

  async function openSavedList() {
    if (generate.disabled || (dirty && !confirm('Discard unsaved report details?'))) return
    dirty = false
    switchView('saved')
    await loadReports(false)
  }

  savedTab.addEventListener('click', openSavedList)
  generateTab.addEventListener('click', () => {
    if (generate.disabled || (dirty && !confirm('Discard unsaved report details?'))) return
    dirty = false
    switchView('generate')
  })
  reportClass.addEventListener('change', () => {
    reportSection.value = ''
    updateReportStudents()
  })
  reportSection.addEventListener('change', updateReportStudents)
  yearFilter.addEventListener('change', () => loadReports())
  search.addEventListener('input', () => filterReports())
  for (const filter of [examFilter, classFilter, sectionFilter]) {
    filter.addEventListener('change', () => filterReports())
  }
  root.querySelector('#resetSavedExamReports').addEventListener('click', () => {
    if (generate.disabled) return
    yearFilter.value = formatAcademicYear(year)
    search.value = examFilter.value = classFilter.value = sectionFilter.value = ''
    loadReports()
  })
  results.addEventListener('change', event => {
    if (event.target.id !== 'savedReportPage') return
    page = Number(event.target.value)
    renderResults()
    results.querySelector('#savedReportPage')?.focus()
  })
  results.addEventListener('click', async event => {
    if (generate.disabled) return
    const pageButton = event.target.closest('[data-report-page]')
    if (pageButton) {
      page = Number(pageButton.dataset.reportPage)
      renderResults()
      results.querySelector('#savedReportPage')?.focus()
      return
    }
    const open = event.target.closest('[data-saved-report]')
    if (!open) return
    const entry = matched[Number(open.dataset.savedReport)]
    const { snapshot, studentId } = entry
    setBusy(true)
    message('Loading linked report records…')
    try {
      const reference = reportNotesRef(snapshot.academicYear, snapshot.examId, studentId)
      const [linked, otherTerm, freshNotes] = await Promise.all([
        loadLinkedRecords(snapshot.academicYear, snapshot.examId, studentId),
        loadOtherTermReport(snapshot.academicYear, snapshot.examId, studentId),
        getDocFromServer(reference).then(doc => doc.data())
      ])
      if (!root.isConnected) return
      switchView('report')
      showReport({
        ...snapshot,
        result: linked.results[snapshot.examId] || snapshot.result,
        periodResults: linked.results,
        termAttendance: linked.termAttendance,
        student: {
          ...snapshot.student,
          ...(linked.student && reportFamilyNames(linked.student))
        },
        title: reportTitles[snapshot.examId],
        branding: { ...snapshot.branding, logo: branding.logo }, escapeHTML: e
      }, reference, freshNotes ?? entry, otherTerm)
      message('Saved report opened with linked marks and attendance.')
      output.querySelector('#backToSavedExamReports')?.focus()
    } catch (error) {
      console.error(error)
      message('Could not load linked report records. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  })
  loadReports()

  lookup.addEventListener('submit', async event => {
    event.preventDefault()
    if (generate.disabled) return
    const selection = Object.fromEntries(new FormData(lookup))
    const academicYear = normalizeAcademicYear(selection.year)
    const { examId, studentId } = selection
    const student = students.find(item => String(item.id) === studentId)
    if (!academicYear) return message('Enter an academic year such as 2026-27.')
    if (!student || !Object.hasOwn(reportTitles, examId)) return
    if (dirty && !confirm('Discard unsaved report details and generate another preview?')) return

    dirty = false
    setBusy(true)
    output.replaceChildren()
    message('Loading marks and attendance…')
    try {
      const notesRef = reportNotesRef(academicYear, examId, studentId)
      const [linked, notes, savedBranding, otherTerm] = await Promise.all([
        loadLinkedRecords(academicYear, examId, studentId),
        getDocFromServer(notesRef).then(doc => doc.data()),
        getDocFromServer(doc(db, 'school_branding', 'current')).then(doc => doc.data()),
        loadOtherTermReport(academicYear, examId, studentId)
      ])
      const result = linked.results[examId] ?? (
        examId === 'annual' && Object.values(linked.results).some(Boolean)
          ? { marks: [], calculation: {}, passMark: 33 }
          : null
      )
      if (!root.isConnected) return
      if (!result) {
        return message('No saved marks for this student and examination. Enter marks in Examinations or Bulk Marks Entry first.')
      }

      const { logo, ...schoolDetails } = savedBranding || branding
      const snapshot = {
        examId, academicYear, issuedOn: new Date().toISOString(),
        student: { ...Object.fromEntries([
          'id', 'name', 'className', 'section', 'roll', 'admissionNo', 'admissionNumber',
          'studentCode', 'dob', 'dateOfBirth'
        ].filter(key => student[key] != null).map(key => [key, student[key]])),
          ...reportFamilyNames(linked.student ?? student)
        },
        result: { marks: result.marks, calculation: result.calculation, passMark: result.passMark ?? 33 },
        periodResults: linked.results, termAttendance: linked.termAttendance, branding: schoolDetails
      }
      let saved = notes
      if (!notes?.snapshot) {
        saved = await runTransaction(db, async transaction => {
          const current = (await transaction.get(notesRef)).data()
          if (current?.snapshot) return current
          const record = {
            ...current, ...reportDetails(current, result), studentId, academicYear, snapshot,
            version: crypto.randomUUID(), updatedAt: serverTimestamp()
          }
          transaction.set(notesRef, record)
          return record
        })
        cache.delete(formatAcademicYear(academicYear))
      }
      if (!root.isConnected) return
      showReport({
        ...snapshot, issuedOn: saved.snapshot.issuedOn, title: reportTitles[examId],
        branding: { ...schoolDetails, logo: branding.logo }, escapeHTML: e
      }, notesRef, saved, otherTerm)
      const messageText = notes?.snapshot
        ? 'Preview generated. Save report details to update the saved copy with current marks and attendance.'
        : 'Report card saved. Reopen it anytime from Saved report cards.'
      message(messageText)

    } catch (error) {
      console.error(error)
      message('Could not load the report card. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  })

  function showReport(report, reference, savedNotes, otherTerm) {
    let version = savedNotes?.version
    let otherVersion = otherTerm?.data?.version
    let notes = reportDetails(savedNotes, report.result)
    if (otherTerm) {
      notes.termGrades = {
        [report.examId]: termPersonalityGrades(savedNotes),
        [otherTerm.id]: termPersonalityGrades(otherTerm.data)
      }
    }
    const gradeField = (id, key) => `personality-${id}-${key}`
    const personalityEditor = otherTerm ? `
      <fieldset>
        <legend>Subject (Personality Development)</legend>
        <div class="table-scroll">
          <table>
            <thead><tr><th scope="col">Trait</th>${attendanceIds.map(id => `<th scope="col">${e(periodNames[id])}</th>`).join('')}</tr></thead>
            <tbody>${personalityTraits.map(([key, label]) => `
              <tr><th scope="row">${e(label)}</th>
                ${attendanceIds.map(id => `<td><input type="text" name="${gradeField(id, key)}"
                  aria-label="${e(label + ' ' + periodNames[id])}" size="6" maxlength="12"></td>`).join('')}
              </tr>`).join('')}</tbody>
          </table>
        </div>
      </fieldset>` : ''
    output.innerHTML = `
      <button type="button" class="edit-btn exam-report-controls" id="backToSavedExamReports">Back to Saved Reports</button>
      <form class="exam-report-controls">
        <h3>Report card details</h3>
        <p>Enter one activity and grade per line in Co-Scholastic Area, separated by a comma.</p>
        <div class="promotion-grid">
          <label>Co-Scholastic Area <textarea name="coScholastic" rows="3" maxlength="2000" placeholder="Drawing,A"></textarea></label>
          ${otherTerm ? '' : '<label>Personality Development <textarea name="personality" rows="3" maxlength="2000" placeholder="Confidence,A+"></textarea></label>'}
          <label>Remarks <textarea name="remarks" rows="3" maxlength="4001"></textarea></label>
        </div>
        ${personalityEditor}
        <button type="submit" class="primary-btn">Save report details</button>
        <button type="button" class="primary-btn" id="printExamReport">Print / Save as PDF</button><p id="printHelp" role="status"></p>
      </form>
      <article id="examReportSheet" aria-label="Report card preview"></article>`
    output.querySelector('#backToSavedExamReports').addEventListener('click', openSavedList)
    const form = output.querySelector('form')
    const sheet = output.querySelector('article')
    const print = output.querySelector('#printExamReport')
    form.elements.remarks.value = notes.remarks
    for (const field of otherTerm ? ['coScholastic'] : ['coScholastic', 'personality']) {
      form.elements[field].value = notes[field].map(({ name, grade }) => `${name},${grade}`).join('\n')
    }
    if (otherTerm) {
      for (const id of attendanceIds) {
        for (const [key] of personalityTraits) form.elements[gradeField(id, key)].value = notes.termGrades[id][key]
      }
    }
    sheet.innerHTML = renderExamReportCard({ ...report, notes })
    const help=output.querySelector('#printHelp')
    print.addEventListener('click', () => {
      if(dirty){
        help.textContent='Save report details first so the PDF includes your changes.'
        form.querySelector('[type=submit]').focus()
        return
      }
      previewReport(sheet,sheet.outerHTML,printStyles)
    })
    form.addEventListener('input', () => {
      dirty = true
      help.textContent='Save report details before printing your changes.'
      message('Save the report details to update the preview and enable printing.')
    })

    form.addEventListener('submit', async event => {
      event.preventDefault()
      if (generate.disabled) return
      const inputs = Object.fromEntries(new FormData(form))
      const { remarks, coScholastic, personality } = inputs
      let nextNotes
      try {
        nextNotes = {
          remarks: remarks.trim(),
          coScholastic: parseReportGrades(coScholastic, 'Co-Scholastic Area'),
          personality: otherTerm ? notes.personality : parseReportGrades(personality, 'Personality Development')
        }
      } catch (error) {
        return message(error.message)
      }
      const termGrades = otherTerm ? Object.fromEntries(attendanceIds.map(id => [
        id, Object.fromEntries(personalityTraits.map(([key]) => [key, inputs[gradeField(id, key)].trim()]))
      ])) : null
      const otherTermChanged = otherTerm && personalityTraits.some(([key]) =>
        termGrades[otherTerm.id][key] !== notes.termGrades[otherTerm.id][key])
      const nextVersion = crypto.randomUUID()
      for (const control of form.elements) control.disabled = true
      setBusy(true)
      message('Saving report details…')
      try {
        await runTransaction(db, async transaction => {
          const current = await transaction.get(reference)
          if (current.data()?.version !== version) throw Error('exam-report-notes-changed')
          if (otherTermChanged) {
            const otherRecord = (await transaction.get(otherTerm.ref)).data()
            if (otherRecord?.version !== otherVersion) throw Error('exam-report-notes-changed')
            transaction.set(otherTerm.ref, {
              studentId: savedNotes.studentId, academicYear: report.academicYear,
              personalityGrades: termGrades[otherTerm.id], version: nextVersion, updatedAt: serverTimestamp()
            }, { merge: true })
          }
          const { branding: { logo, ...schoolDetails }, escapeHTML, title, attendance: legacyAttendance, ...snapshot } = report
          transaction.set(reference, {
            ...current.data(), ...nextNotes, studentId: savedNotes.studentId, academicYear: report.academicYear,
            ...(termGrades && { personalityGrades: termGrades[report.examId] }),
            snapshot: { ...snapshot, branding: schoolDetails },
            version: nextVersion, updatedAt: serverTimestamp()
          })
        })
        version = nextVersion
        if (otherTermChanged) otherVersion = nextVersion
        notes = termGrades ? { ...nextNotes, termGrades } : nextNotes
        dirty = false
        sheet.innerHTML = renderExamReportCard({ ...report, notes })
        cache.delete(report.academicYear)
        if (loadingYear === report.academicYear) {
          listRequest++
          loadingYear = ''
        }
        message('Report card details saved.')
      } catch (error) {
        console.error(error)
        message(error.message === 'exam-report-notes-changed'
          ? 'Another user updated these report details. Copy your edits before generating a new preview.'
          : 'Could not save the report details. Check your connection and try again.')
      } finally {
        for (const control of form.elements) control.disabled = false
        if(!dirty)help.textContent=''
        setBusy(false)
      }
    })
  }
}
