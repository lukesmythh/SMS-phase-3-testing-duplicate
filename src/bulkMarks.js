import { getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'
import { examinations, examResultRef, formatAcademicYear, normalizeAcademicYear } from './examinations.js'

const normalize = value => String(value ?? '').trim().toLowerCase()

export function mountBulkMarks(root, { year, classes, students, escapeHTML, calculateResult }) {
  const e = escapeHTML
  const classNames = [...new Set([...classes.map(item => item.name), ...students.map(item => item.className)].filter(Boolean))]
  const options = values => values.map(value => `<option value="${e(value)}">${e(value)}</option>`).join('')
  root.innerHTML = `
    <form id="bulkMarksLookup">
      <div class="promotion-grid">
        <label>Academic year <input name="year" value="${e(formatAcademicYear(year))}" required></label>
        <label>Examination <select name="examId">${Object.entries(examinations).map(([key, name]) => `<option value="${key}">${name}</option>`).join('')}</select></label>
        <label>Class <select name="className" required><option value="">Select class</option>${options(classNames)}</select></label>
        <label>Section <select name="section"><option value="">All sections</option></select></label>
        <label>Subject <input name="subject" maxlength="100" required placeholder="English"></label>
      </div>
      <button class="primary-btn">Load students</button>
    </form>
    <p role="status" class="form-help" hidden></p>
    <div id="bulkMarksEditor"></div>`

  const lookup = root.querySelector('form')
  const lookupButton = lookup.querySelector('button')
  const status = root.querySelector('[role="status"]')
  const editor = root.querySelector('#bulkMarksEditor')
  let dirty = false

  function message(text) {
    status.hidden = false
    status.textContent = text
  }

  lookup.elements.className.addEventListener('change', () => {
    const className = lookup.elements.className.value
    const sections = [...new Set(classes.filter(item => item.name === className).map(item => item.section).filter(Boolean))]
    lookup.elements.section.innerHTML = '<option value="">All sections</option>' + options(sections)
  })

  lookup.addEventListener('submit', async event => {
    event.preventDefault()
    if (lookupButton.disabled) return
    const filters = Object.fromEntries(new FormData(lookup))
    filters.year = normalizeAcademicYear(filters.year)
    filters.subject = filters.subject.trim()
    if (!filters.year) return message('Enter an academic year such as 2026-27.')
    if (!filters.subject || /[,\r\n]/.test(filters.subject)) return message('Enter a subject name without commas.')
    if (dirty && !confirm('Discard unsaved marks and load another list?')) return

    const roster = students.filter(student =>
      student.className === filters.className &&
      student.status !== 'Transferred' &&
      (!student.academicYear || (normalizeAcademicYear(student.academicYear) || student.academicYear) === filters.year) &&
      (!filters.section || normalize(student.section) === normalize(filters.section))
    ).sort((a, b) => String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true }))
    if (!roster.length) {
      editor.replaceChildren()
      dirty = false
      return message('No students match. For section-specific entry, assign sections in Students first.')
    }

    lookupButton.disabled = true
    message('Loading marks…')
    const rows = []
    try {
      // Limit simultaneous server reads for larger rosters.
      for (let offset = 0; offset < roster.length; offset += 25) {
        const group = await Promise.all(roster.slice(offset, offset + 25).map(async student => {
          const ref = examResultRef(filters.year, filters.examId, String(student.id))
          const record = (await getDocFromServer(ref)).data()
          const mark = record?.marks.find(item => normalize(item.subject) === normalize(filters.subject))
          return { student, ref, record, mark }
        }))
        rows.push(...group)
      }
      if (root.isConnected) renderRows(filters, rows)
    } catch (error) {
      console.error(error)
      message('Marks could not be loaded. Check your connection and try again.')
    } finally {
      lookupButton.disabled = false
    }
  })

  function renderRows(filters, rows, savedMessage) {
    dirty = false
    const maximums = [...new Set(rows.map(row => row.mark?.maximum).filter(value => value !== undefined))]
    const initialMaximum = maximums.length === 1 ? maximums[0] : ''
    editor.innerHTML = `
      <h3>${e(filters.subject)} · ${examinations[filters.examId]} · ${e(formatAcademicYear(filters.year))} · Class ${e(filters.className)}${filters.section ? ' / ' + e(filters.section) : ''}</h3>
      <form id="bulkMarksEntry">
        <div class="promotion-grid"><label>Maximum marks <input name="maximum" type="number" step="any" value="${initialMaximum}" required></label></div>
        <p>Enter a mark or select Absent. Leave unsaved rows blank to skip them. Changing the maximum applies it to all entered rows.</p>
        <div class="table-scroll"><table>
          <thead><tr><th>Roll</th><th>Student</th><th>Marks</th><th>Absent</th></tr></thead>
          <tbody>${rows.map(({ student, mark }) => `<tr>
            <td>${e(student.roll)}</td><td>${e(student.name)}${mark ? ` <small>(saved out of ${e(mark.maximum)})</small>` : ''}</td>
            <td><input class="bulk-score" type="number" step="any" min="0" value="${mark && !mark.absent ? e(mark.obtained) : ''}" aria-label="Marks for ${e(student.name)}" ${mark?.absent ? 'disabled' : ''}></td>
            <td><input class="bulk-absent" type="checkbox" aria-label="Absent: ${e(student.name)}" ${mark?.absent ? 'checked' : ''}></td>
          </tr>`).join('')}</tbody>
        </table></div>
        <button class="primary-btn save-btn">Save class marks</button>
      </form>`
    const form = editor.querySelector('form')
    const saveButton = form.querySelector('button')
    const scores = [...form.querySelectorAll('.bulk-score')]
    const absences = [...form.querySelectorAll('.bulk-absent')]
    message(savedMessage || (maximums.length > 1
      ? 'Existing marks have different maximums. Review the saved values before entering a shared maximum.'
      : `${rows.length} students loaded.`))

    form.addEventListener('input', event => {
      dirty = true
      const index = absences.indexOf(event.target)
      if (index >= 0) scores[index].disabled = absences[index].checked
    })

    form.addEventListener('submit', async event => {
      event.preventDefault()
      if (lookupButton.disabled) return
      const maximum = form.elements.maximum.valueAsNumber
      if (!Number.isFinite(maximum) || maximum <= 0) return message('Maximum marks must be greater than zero.')

      const changes = []
      for (const [index, row] of rows.entries()) {
        const absent = absences[index].checked
        const score = scores[index]
        if (!absent && score.value === '') {
          if (row.mark) return message(`Enter marks or select Absent for ${row.student.name}. Existing marks cannot be cleared with a blank cell.`)
          continue
        }
        const obtained = absent ? 0 : score.valueAsNumber
        if (!Number.isFinite(obtained) || obtained < 0 || obtained > maximum) {
          score.focus()
          return message(`Marks for ${row.student.name} must be between 0 and ${maximum}.`)
        }
        if (row.mark && row.mark.maximum === maximum && row.mark.obtained === obtained && Boolean(row.mark.absent) === absent) continue
        const mark = { subject: row.mark?.subject ?? filters.subject, maximum, obtained, ...(absent ? { absent } : {}) }
        const marks = [...(row.record?.marks ?? [])]
        const existingIndex = marks.indexOf(row.mark)
        if (existingIndex >= 0) marks[existingIndex] = mark
        else marks.push(mark)
        const passMark = row.record?.passMark ?? 33
        const calculation = calculateResult(marks, passMark)
        if (!Number.isFinite(calculation.maximum) || !Number.isFinite(calculation.total)) {
          return message(`Combined marks for ${row.student.name} are too large.`)
        }
        changes.push({ row, mark, next: {
          ...row.record, studentId: String(row.student.id), academicYear: filters.year,
          examId: filters.examId, attendancePeriodId: `${filters.year}_${filters.examId}`,
          marks, passMark, calculation, remarks: row.record?.remarks ?? '',
          version: crypto.randomUUID(), updatedAt: serverTimestamp()
        } })
      }
      if (!changes.length) return message('No marks have changed.')
      if (changes.length > 500) return message('Save at most 500 changed rows at a time. Load a smaller section or leave some new rows blank.')

      const controls = [...form.elements].filter(control => !control.disabled)
      for (const control of controls) control.disabled = true
      lookupButton.disabled = true
      message('Saving class marks…')
      try {
        await runTransaction(db, async transaction => {
          const snapshots = await Promise.all(changes.map(({ row }) => transaction.get(row.ref)))
          if (snapshots.some((snapshot, index) => snapshot.data()?.version !== changes[index].row.record?.version)) {
            throw Error('exam-record-changed')
          }
          for (const { row, next } of changes) transaction.set(row.ref, next)
        })
        for (const { row, mark, next } of changes) Object.assign(row, { mark, record: next })
        if (root.isConnected) renderRows(filters, rows, `Saved marks for ${changes.length} students.`)
      } catch (error) {
        console.error(error)
        message(error.message === 'exam-record-changed'
          ? 'A record changed after loading. This save was cancelled. Copy your entries before reloading marks.'
          : 'The save could not be confirmed. Check your connection and try again.')
      } finally {
        for (const control of controls) control.disabled = false
        lookupButton.disabled = false
      }
    })
  }
}
