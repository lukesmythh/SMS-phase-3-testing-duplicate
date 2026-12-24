import { getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'
import { examinations, examResultRef, formatAcademicYear, normalizeAcademicYear } from './examinations.js'
import { classSubjects, subjectKey, uniqueSubjects } from './subjects.js'

const normalize = value => String(value ?? '').trim().toLowerCase()

export function mountBulkMarks(root, { year, classes, students, escapeHTML, calculateResult, staffList }) {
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
      </div>
      <button class="primary-btn">Load students</button>
    </form>
    <p role="status" class="form-help" hidden></p>
    <section id="bulkMarksSubjects" hidden></section>
    <div id="bulkMarksEditor"></div>`

  const lookup = root.querySelector('form')
  const lookupButton = lookup.querySelector('button')
  const status = root.querySelector('[role="status"]')
  const editor = root.querySelector('#bulkMarksEditor')
  const subjectsPanel = root.querySelector('#bulkMarksSubjects')
  let dirty = false
  let loaded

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
    if (!filters.year) return message('Enter an academic year such as 2026-27.')
    if (dirty && !confirm('Discard unsaved marks and load another list?')) return

    const roster = students.filter(student =>
      student.className === filters.className &&
      student.status !== 'Transferred' &&
      (!student.academicYear || (normalizeAcademicYear(student.academicYear) || student.academicYear) === filters.year) &&
      (!filters.section || normalize(student.section) === normalize(filters.section))
    ).sort((a, b) => String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true }))
    if (!roster.length) {
      editor.replaceChildren()
      subjectsPanel.hidden = true
      loaded = null
      dirty = false
      return message('No students match. For section-specific entry, assign sections in Students first.')
    }

    lookupButton.disabled = true
    subjectsPanel.inert = editor.inert = true
    message('Loading marks…')
    const rows = []
    const catalog = classSubjects(classes, filters.className)
    const assignments = catalog.length ? null : staffList().catch(error => {
      console.error(error)
      return null
    })
    try {
      // Limit simultaneous server reads for larger rosters.
      for (let offset = 0; offset < roster.length; offset += 25) {
        const group = await Promise.all(roster.slice(offset, offset + 25).map(async student => {
          const ref = examResultRef(filters.year, filters.examId, String(student.id))
          const record = (await getDocFromServer(ref)).data()
          return { student, ref, record }
        }))
        rows.push(...group)
      }
      const team = assignments ? await assignments : null
      const configured = assignments && team ? uniqueSubjects(team.filter(teacher => teacher.active)
        .flatMap(teacher => teacher.groups || [])
        .filter(group => group.name === filters.className && (!filters.section || normalize(group.section) === normalize(filters.section)))
        .flatMap(group => group.subjects || [])) : catalog
      if (!root.isConnected) return
      loaded = { filters, rows, configured, subject: '' }
      dirty = false
      editor.replaceChildren()
      renderSubjects()
      message(assignments && !team ? 'Saved subjects loaded. Teacher assignments could not be loaded.' : `${rows.length} students loaded. Choose a subject.`)
    } catch (error) {
      console.error(error)
      message('Marks could not be loaded. Check your connection and try again.')
    } finally {
      lookupButton.disabled = false
      subjectsPanel.inert = editor.inert = false
    }
  })

  function subjectMark(row, subject) {
    return row.record?.marks?.find(mark => subjectKey(mark.subject) === subjectKey(subject))
  }

  function renderSubjects() {
    const { filters, rows, configured, subject } = loaded
    const visible = uniqueSubjects([...configured, ...rows.flatMap(row => (row.record?.marks || []).map(mark => mark.subject))])
    const counts = new Map()
    for (const row of rows) {
      for (const key of new Set((row.record?.marks || []).map(mark => subjectKey(mark.subject)))) {
        counts.set(key, (counts.get(key) || 0) + 1)
      }
    }
    const heading = `${formatAcademicYear(filters.year)} · ${examinations[filters.examId]} · ${filters.className}${filters.section ? ' / ' + filters.section : ''}`
    subjectsPanel.hidden = false
    subjectsPanel.innerHTML = `
      <h3>Subject progress · ${e(heading)}</h3>
      ${visible.length ? `
      <label>Subject <select id="bulkSubjectSelect"><option value="">Choose a subject</option>${options(visible)}</select></label>
      <div class="table-scroll"><table>
        <thead><tr><th>Subject</th><th>Marks saved</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>${visible.map((name, index) => {
          const count = counts.get(subjectKey(name)) || 0
          const complete = count === rows.length
          return `<tr><th scope="row">${e(name)}</th><td>${count} / ${rows.length}</td>
            <td>${complete ? 'Complete' : count ? 'In progress' : 'Pending'}</td>
            <td><button type="button" class="edit-btn" data-open-subject="${index}" aria-label="${complete ? 'Edit' : count ? 'Continue' : 'Enter'} marks for ${e(name)}">${complete ? 'Edit marks' : count ? 'Continue entry' : 'Enter marks'}</button></td></tr>`
        }).join('')}</tbody>
      </table></div>` : '<p>No subjects are set up. Add exam subjects in Classes → Edit, then reopen Bulk Marks Entry.</p>'}
      ${visible.some(name => counts.has(subjectKey(name))) && configured.length ? `
        <details><summary>Rename saved subject</summary>
          <form id="renameBulkSubject">
            <label>Saved spelling <select name="from" required><option value="">Select saved subject</option>${options(visible.filter(name => counts.has(subjectKey(name))))}</select></label>
            <label>Correct subject <select name="to" required><option value="">Select class subject</option>${options(configured)}</select></label>
            <button class="edit-btn">Rename subject</button>
          </form>
        </details>` : ''}
    `
    const select = subjectsPanel.querySelector('#bulkSubjectSelect')
    if (select) {
      select.value = subject
      select.addEventListener('change', () => chooseSubject(select.value))
    }
    for (const button of subjectsPanel.querySelectorAll('[data-open-subject]')) {
      button.addEventListener('click', () => chooseSubject(visible[Number(button.dataset.openSubject)]))
    }
    subjectsPanel.querySelector('#renameBulkSubject')?.addEventListener('submit', renameSubject)
  }

  function chooseSubject(subject) {
    if (lookupButton.disabled || subject === loaded.subject) return
    const select = subjectsPanel.querySelector('#bulkSubjectSelect')
    if (dirty && !confirm('Discard unsaved marks and open another subject?')) {
      select.value = loaded.subject
      return
    }
    select.value = loaded.subject = subject
    dirty = false
    editor.replaceChildren()
    if (!subject) return message('Choose a subject.')
    for (const row of loaded.rows) row.mark = subjectMark(row, subject)
    renderRows({ ...loaded.filters, subject }, loaded.rows)
  }

  async function commitUpdates(changes) {
    await runTransaction(db, async transaction => {
      const snapshots = await Promise.all(changes.map(({ row }) => transaction.get(row.ref)))
      if (snapshots.some((snapshot, index) => snapshot.data()?.version !== changes[index].row.record?.version ||
          snapshot.exists() !== Boolean(changes[index].row.record))) {
        throw Error('exam-record-changed')
      }
      for (const { row, next } of changes) transaction.set(row.ref, next)
    })
  }

  async function renameSubject(event) {
    event.preventDefault()
    if (lookupButton.disabled) return
    if (dirty) return message('Save or discard your current edits before renaming a subject.')
    const { from, to } = Object.fromEntries(new FormData(event.currentTarget))
    if (!from || !loaded.configured.includes(to) || subjectKey(from) === subjectKey(to)) return message('Choose two different subjects.')
    const affected = loaded.rows.filter(row => subjectMark(row, from))
    const conflicts = affected.filter(row => {
      const marks = row.record.marks
      return subjectMark(row, to) || marks.filter(mark => subjectKey(mark.subject) === subjectKey(from)).length > 1
    })
    if (conflicts.length) return message(`Rename blocked. Review both subject entries in Examinations for ${conflicts.slice(0, 3).map(row => row.student.name).join(', ')}${conflicts.length > 3 ? ' and others' : ''}. No marks were changed.`)
    if (!affected.length) return message('No saved marks found for that spelling.')
    if (affected.length > 500) return message('Select a smaller section to rename up to 500 records at a time.')
    const { year, examId, className, section } = loaded.filters
    const group = section ? `${className} / ${section}` : `${className} / All sections`
    if (!confirm(`Rename "${from}" to "${to}" for ${affected.length} records in ${group}, ${examinations[examId]} (${formatAcademicYear(year)})?`)) return
    const changes = affected.map(row => ({
      row, next: { ...row.record, marks: row.record.marks.map(mark =>
        subjectKey(mark.subject) === subjectKey(from) ? { ...mark, subject: to } : mark),
        version: crypto.randomUUID(), updatedAt: serverTimestamp() }
    }))
    lookupButton.disabled = true
    subjectsPanel.inert = editor.inert = true
    try {
      await commitUpdates(changes)
      for (const { row, next } of changes) row.record = next
      if (!root.isConnected) return
      loaded.subject = to
      for (const row of loaded.rows) row.mark = subjectMark(row, to)
      renderSubjects()
      renderRows({ ...loaded.filters, subject: to }, loaded.rows, `Renamed ${from} to ${to} in ${affected.length} records.`)
    } catch (error) {
      console.error(error)
      message('Rename could not be confirmed. Reload the class marks and check the subject list before retrying.')
    } finally {
      lookupButton.disabled = false
      subjectsPanel.inert = editor.inert = false
    }
  }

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
      subjectsPanel.inert = true
      message('Saving class marks…')
      try {
        await commitUpdates(changes)
        for (const { row, mark, next } of changes) Object.assign(row, { mark, record: next })
        if (root.isConnected) {
          renderSubjects()
          renderRows(filters, rows, `Saved marks for ${changes.length} students.`)
        }
      } catch (error) {
        console.error(error)
        message(error.message === 'exam-record-changed'
          ? 'A record changed after loading. This save was cancelled. Copy your entries before reloading marks.'
          : 'The save could not be confirmed. Check your connection and try again.')
      } finally {
        for (const control of controls) control.disabled = false
        lookupButton.disabled = false
        subjectsPanel.inert = false
      }
    })
  }
}
