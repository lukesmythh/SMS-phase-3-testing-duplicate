import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'
import { examinations, formatAcademicYear, normalizeAcademicYear } from './examinations.js'

export function examAttendanceRef(academicYear, examId, studentId) {
  return doc(db, 'school_exam_attendance', `${academicYear}_${examId}_${encodeURIComponent(studentId)}`)
}

export function calculateAttendance(workingDays, presentDays) {
  if (!Number.isSafeInteger(workingDays) || workingDays < 0 || workingDays > 366) {
    throw Error('Working days must be a whole number between 0 and 366.')
  }
  if (!Number.isSafeInteger(presentDays) || presentDays < 0 || presentDays > workingDays) {
    throw Error('Present days must be a whole number between 0 and the number of working days.')
  }
  return {
    workingDays,
    presentDays,
    absentDays: workingDays - presentDays,
    percentage: workingDays ? presentDays / workingDays * 100 : null
  }
}

export function mountExamAttendance(root, { year, students, escapeHTML }) {
  const e = escapeHTML
  root.innerHTML = `
    <form id="examAttendanceLookup">
      <div class="promotion-grid">
        <label>Academic year <input name="year" value="${e(formatAcademicYear(year))}" placeholder="2026-27" required></label>
        <label>Attendance period
          <select name="examId">
            ${Object.entries(examinations).map(([id, label]) => `<option value="${id}">${label} Attendance</option>`).join('')}
          </select>
        </label>
        <label>Student
          <select name="studentId" required>
            <option value="">Select student</option>
            ${students.map(student => `<option value="${e(student.id)}">${e(student.name)} — ${e(student.className)}${student.section ? ' / ' + e(student.section) : ''} — Roll ${e(student.roll)}</option>`).join('')}
          </select>
        </label>
      </div>
      <button class="primary-btn">Open attendance record</button>
    </form>
    <p role="status" class="form-help" hidden></p>
    <div id="examEditor"></div>`

  const lookup = root.querySelector('form')
  const openButton = lookup.querySelector('button')
  const status = root.querySelector('[role="status"]')
  const editor = root.querySelector('#examEditor')
  let dirty = false

  function showStatus(text) {
    status.hidden = false
    status.textContent = text
  }

  lookup.addEventListener('submit', async event => {
    event.preventDefault()
    if (openButton.disabled) return
    const { year, examId, studentId } = Object.fromEntries(new FormData(lookup))
    const academicYear = normalizeAcademicYear(year)
    const student = students.find(item => String(item.id) === studentId)
    if (!academicYear) return showStatus('Enter an academic year such as 2026-27.')
    if (!student || !Object.hasOwn(examinations, examId)) return
    if (dirty && !confirm('Discard unsaved attendance changes and open another record?')) return
    const reference = examAttendanceRef(academicYear, examId, studentId)
    openButton.disabled = true
    showStatus('Loading exam attendance…')
    try {
      const snapshot = await getDocFromServer(reference)
      if (!root.isConnected) return
      renderEditor(snapshot.data(), { reference, student, studentId, academicYear, examId })
      showStatus(snapshot.exists() ? 'Saved attendance loaded.' : 'Enter working days and present days for this period.')
    } catch (error) {
      console.error(error)
      showStatus('Could not load exam attendance. Check your connection and try again.')
    } finally {
      openButton.disabled = false
    }
  })

  function renderEditor(existing, { reference, student, studentId, academicYear, examId }) {
    let version = existing?.version
    dirty = false
    editor.innerHTML = `
      <h3>${examinations[examId]} Attendance · ${e(student.name)} · ${e(formatAcademicYear(academicYear))}</h3>
      <form>
        <div class="promotion-grid">
          <label>Working days <input name="workingDays" type="number" min="0" max="366" step="1" required></label>
          <label>Present days <input name="presentDays" type="number" min="0" max="366" step="1" required></label>
        </div>
        <p class="exam-summary" aria-live="polite"></p>
        <button class="primary-btn">Save exam attendance</button>
      </form>`
    const form = editor.querySelector('form')
    const { workingDays, presentDays } = form.elements
    const summary = form.querySelector('.exam-summary')
    workingDays.value = existing?.workingDays ?? ''
    presentDays.value = existing?.presentDays ?? ''

    function renderSummary(totals) {
      const percentage = totals.percentage === null ? '—' : `${totals.percentage.toFixed(1)}%`
      summary.textContent = `Absent days: ${totals.absentDays} · Attendance: ${percentage}`
    }

    if (existing) renderSummary(existing)
    form.addEventListener('input', () => {
      dirty = true
      try {
        renderSummary(calculateAttendance(workingDays.valueAsNumber, presentDays.valueAsNumber))
      } catch {
        summary.textContent = ''
      }
    })

    form.addEventListener('submit', async event => {
      event.preventDefault()
      if (openButton.disabled) return
      let totals
      try {
        totals = calculateAttendance(workingDays.valueAsNumber, presentDays.valueAsNumber)
      } catch (error) {
        showStatus(error.message)
        return
      }
      const nextVersion = crypto.randomUUID()
      const record = {
        studentId, academicYear, examId, attendancePeriodId: `${academicYear}_${examId}`,
        ...totals, version: nextVersion, updatedAt: serverTimestamp()
      }

      for (const control of form.elements) control.disabled = true
      openButton.disabled = true
      showStatus('Saving exam attendance…')
      try {
        await runTransaction(db, async transaction => {
          const snapshot = await transaction.get(reference)
          if (snapshot.data()?.version !== version) throw Error('exam-attendance-changed')
          transaction.set(reference, record)
        })
        version = nextVersion
        dirty = false
        renderSummary(totals)
        showStatus('Exam attendance saved.')
      } catch (error) {
        console.error(error)
        showStatus(error.message === 'exam-attendance-changed'
          ? 'This attendance record changed after you opened it. Copy unsaved totals before reopening the record.'
          : 'Could not save exam attendance. Check your connection and try again.')
      } finally {
        for (const control of form.elements) control.disabled = false
        openButton.disabled = false
      }
    })
  }
}
