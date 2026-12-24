import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'

export const examinations = {
  'first-term': 'Unit-I',
  'half-yearly': 'Term-I',
  'second-term': 'Unit-II',
  annual: 'Term-II'
}

export function examResultRef(academicYear, examId, studentId) {
  return doc(db, 'school_exam_results', `${academicYear}_${examId}_${encodeURIComponent(studentId)}`)
}

export function normalizeAcademicYear(value) {
  const match = String(value ?? '').trim().match(/^(\d{4})-(\d{2}|\d{4})$/)
  if (!match) return ''
  const end = String(Number(match[1]) + 1)
  if (end.length !== 4 || match[2] !== (match[2].length === 2 ? end.slice(-2) : end)) return ''
  return `${match[1]}-${end}`
}

export function normalizeSchoolAcademicYear(value) {
  const legacyEndYear = String(value ?? '').trim()
  // Older school settings and teacher requests stored only the session's ending year.
  if (/^[1-9]\d{3}$/.test(legacyEndYear)) {
    return normalizeAcademicYear(`${Number(legacyEndYear) - 1}-${legacyEndYear}`)
  }
  return normalizeAcademicYear(value)
}

export function formatAcademicYear(value) {
  const year = normalizeAcademicYear(value)
  return year ? `${year.slice(0, 4)}-${year.slice(-2)}` : value
}

export function currentAcademicYear(date = new Date()) {
  const year = Number(new Intl.DateTimeFormat('en-IN', {
    year: 'numeric', timeZone: 'Asia/Kolkata'
  }).format(date))
  return `${year}-${year + 1}`
}

export function parseExaminationMarks(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (!lines.length) throw Error('Enter marks for at least one subject.')
  const subjects = new Set()
  return lines.map((line, index) => {
    const [subject, earned, possible, ...extra] = line.split(',').map(value => value.trim())
    const absent = earned?.toUpperCase() === 'AB'
    const obtained = absent ? 0 : Number(earned)
    const maximum = Number(possible)
    if (!subject || !earned || !possible || extra.length ||
        !Number.isFinite(obtained) || !Number.isFinite(maximum) ||
        maximum <= 0 || obtained < 0 || obtained > maximum) {
      throw Error(`Line ${index + 1}: enter a subject, marks obtained and a positive maximum. Marks must be between zero and the maximum.`)
    }
    const key = subject.toLowerCase()
    if (subjects.has(key)) throw Error(`Line ${index + 1}: ${subject} appears more than once.`)
    subjects.add(key)
    return { subject, obtained, maximum, ...(absent ? { absent } : {}) }
  })
}

export function mountExaminations(root, { year, students, escapeHTML, calculateResult }) {
  root.innerHTML = `
    <form id="examLookup">
      <div class="promotion-grid">
        <label>Academic year
          <input name="academicYear" value="${escapeHTML(formatAcademicYear(year))}" required placeholder="2026-27">
        </label>
        <label>Examination
          <select name="examId" required>
            ${Object.entries(examinations).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}
          </select>
        </label>
        <label>Student
          <select name="studentId" required>
            <option value="">Select student</option>
            ${students.map(student => `<option value="${escapeHTML(student.id)}">${escapeHTML(student.name)} — ${escapeHTML(student.className)} — Roll ${escapeHTML(student.roll)}</option>`).join('')}
          </select>
        </label>
      </div>
      <button class="primary-btn" type="submit">Open examination record</button>
    </form>
    <p role="status" class="form-help" hidden></p>
    <div id="examEditor"></div>`

  const lookup = root.querySelector('#examLookup')
  const status = root.querySelector('[role="status"]')
  const editor = root.querySelector('#examEditor')
  const openButton = lookup.querySelector('button')
  let unsavedChanges = false

  function showStatus(message) {
    status.textContent = message
    status.hidden = !message
  }

  lookup.addEventListener('submit', async event => {
    event.preventDefault()
    const selection = Object.fromEntries(new FormData(lookup))
    const academicYear = normalizeAcademicYear(selection.academicYear)
    if (!academicYear) {
      showStatus('Enter an academic year such as 2026-27.')
      return
    }

    const { examId, studentId } = selection
    const student = students.find(item => String(item.id) === studentId)
    if (!student || !Object.hasOwn(examinations, examId)) return
    if (unsavedChanges && !confirm('Open another record and discard unsaved changes?')) return
    const attendancePeriodId = `${academicYear}_${examId}`
    const reference = examResultRef(academicYear, examId, studentId)
    openButton.disabled = true
    showStatus('Loading examination record…')

    try {
      const snapshot = await getDocFromServer(reference)
      if (!root.isConnected) return
      renderEditor(snapshot.data(), {
        reference, studentId, academicYear, examId, attendancePeriodId, student
      })
      showStatus(snapshot.exists() ? 'Saved record loaded.' : 'Enter marks to create this record.')
    } catch (error) {
      console.error('Could not load examination record', error)
      showStatus('Could not load the examination record. Check your connection and try again.')
    } finally {
      openButton.disabled = false
    }
  })

  function renderEditor(existing, { reference, studentId, academicYear, examId, attendancePeriodId, student }) {
    let version = existing?.version
    unsavedChanges = false
    editor.innerHTML = `
      <h3>${examinations[examId]} · ${escapeHTML(student.name)} · ${formatAcademicYear(academicYear)}</h3>
      <p>Attendance period: ${examinations[examId]} · ${formatAcademicYear(academicYear)}</p>
      <form id="examResult">
        <label>Subject marks
          <textarea name="marks" rows="6" maxlength="10000" required aria-describedby="marksFormat"
            placeholder="English,42,50&#10;Mathematics,72,100"></textarea>
        </label>
        <p id="marksFormat">Enter one subject per line: Subject, Marks obtained (or AB for absent), Maximum marks.</p>
        <div class="promotion-grid">
          <label>Pass mark (%)
            <input name="passMark" type="number" min="0" max="100" step="any" required>
          </label>
        </div>
        <label>Remarks <textarea name="remarks" maxlength="2000" rows="3"></textarea></label>
        <p class="exam-summary" aria-live="polite"></p>
        <button class="primary-btn" type="submit">Save examination record</button>
      </form>`
    const form = editor.querySelector('form')
    const summary = form.querySelector('.exam-summary')
    form.elements.marks.value = existing?.marks.map(mark => `${mark.subject},${mark.absent ? 'AB' : mark.obtained},${mark.maximum}`).join('\n') ?? ''
    form.elements.passMark.value = existing?.passMark ?? 33
    form.elements.remarks.value = existing?.remarks ?? ''

    function showCalculation(calculation) {
      const { total, maximum, percentage, grade, result } = calculation
      summary.textContent = `${total} / ${maximum} · ${percentage.toFixed(1)}% · Grade ${grade} · ${result}`
    }

    if (existing) showCalculation(existing.calculation)
    form.addEventListener('input', () => {
      unsavedChanges = true
      summary.textContent = ''
    })

    form.addEventListener('submit', async event => {
      event.preventDefault()
      if (openButton.disabled) return
      let marks
      try {
        marks = parseExaminationMarks(form.elements.marks.value)
      } catch (error) {
        showStatus(error.message)
        return
      }

      const passMark = form.elements.passMark.valueAsNumber
      const calculation = calculateResult(marks, passMark)
      if (!Number.isFinite(calculation.maximum) || !Number.isFinite(calculation.total)) {
        showStatus('The combined marks are too large. Check the values and try again.')
        return
      }
      const nextVersion = crypto.randomUUID()
      const record = {
        studentId, academicYear, examId, attendancePeriodId, marks, passMark, calculation,
        remarks: form.elements.remarks.value.trim(),
        version: nextVersion,
        updatedAt: serverTimestamp()
      }

      for (const control of form.elements) control.disabled = true
      openButton.disabled = true
      showStatus('Saving examination record…')
      try {
        await runTransaction(db, async transaction => {
          const current = await transaction.get(reference)
          if (current.data()?.version !== version) {
            throw Error('exam-record-changed')
          }
          transaction.set(reference, record)
        })
        version = nextVersion
        unsavedChanges = false
        if (root.isConnected) {
          showCalculation(calculation)
          showStatus('Examination record saved.')
        }
      } catch (error) {
        console.error('Could not save examination record', error)
        showStatus(error.message === 'exam-record-changed'
          ? 'This record changed after you opened it. Copy any unsaved entries before reopening the record.'
          : 'Could not save the examination record. Check your connection and try again.')
      } finally {
        for (const control of form.elements) control.disabled = false
        openButton.disabled = false
      }
    })
  }
}
