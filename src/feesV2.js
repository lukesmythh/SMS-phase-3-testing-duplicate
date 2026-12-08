import {
  allocatePayment, collectionMonth, createFeeLedger, feeCategories, feeDate, feeFlag, inr,
  loadFeeLedger, loadFeeRecords, loadFeeSchedule, monthName, months, monthlyTotals, paise,
  recordFeePayment, saveFeeSchedule, scheduledFees, updateFeeCharge, validFeeDate, validSession
} from './feeLedger.js'
import { normalizeAcademicYear } from './examinations.js'
import './feesV2.css'

function feeSessionKey(value) {
  const year = value.trim()
  const key = validSession(year) ? year : normalizeAcademicYear(year).slice(0, 4)
  return validSession(key) ? key : ''
}

const identity = student => student.admissionNo || student.admissionNumber || student.studentCode || ''
const studentGroup = student => [student.className, student.section].filter(Boolean).join(' / ')

export function mountFeesV2(root, { students, classes, branding, previousFees = [], receiver, escapeHTML: e }) {
  const today = feeDate()
  const year = Number(today.slice(0, 4))
  const session = `${year}-${String(year + 1).slice(-2)}`
  const classNames = [...new Set([...classes.map(item => item.name), ...students.map(student => student.className)].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const studentOrder = [...students].sort((a, b) => String(a.name).localeCompare(String(b.name)))
  const tabs = { student: 'Student Fee Card', setup: 'Fee Setup', collections: 'Collections' }
  const reportLabels = Object.entries(feeCategories)
  const moneyField = 'type="number" step="0.01" min="0" max="99999999.99"'
  const option = (value, name) => `<option value="${e(value)}">${e(name)}</option>`
  const monthOptions = months.map(month => option(month, monthName(month))).join('')
  const classOptions = classNames.map(name => option(name, name)).join('')
  const sessionField = `<label>Session <input name="session" placeholder="2026-27" value="${session}" required></label>`
  let ledger
  let receipts = []
  let selected
  let setup
  let feeSchedule
  let collectionRows = []
  let dueRows = []
  let busy = false

  root.innerHTML = `
    <nav class="fee-v2-tabs" aria-label="Fee views">
      ${Object.entries(tabs).map(([id, name]) => `<button type="button" data-fee-tab="${id}" aria-pressed="false">${name}</button>`).join('')}
    </nav>
    <p class="form-help" role="status" hidden></p>
    <div class="fee-v2-view"></div>`
  const view = root.querySelector('.fee-v2-view')
  const feedback = root.querySelector('[role="status"]')

  function message(value) {
    feedback.textContent = value
    feedback.hidden = !value
  }

  async function work(action, pending) {
    if (busy) return
    busy = true
    root.inert = true
    root.setAttribute('aria-busy', 'true')
    message(pending)
    try {
      await action()
    } catch (error) {
      console.error(error)
      message(error.code === 'permission-denied' ? 'Firebase denied access to this fee record. Check staff permissions.' : error.message || 'The request failed. Please try again.')
    } finally {
      root.inert = false
      root.removeAttribute('aria-busy')
      busy = false
    }
  }

  function showTab(tab) {
    for (const button of root.querySelectorAll('[data-fee-tab]')) {
      button.setAttribute('aria-pressed', String(button.dataset.feeTab === tab))
    }
    message('')
    if (tab === 'student') {
      view.innerHTML = `
        <form id="feeV2Student" class="fee-v2-fields">
          ${sessionField}
          <label>Search students <input id="feeV2StudentSearch" type="search" placeholder="Name, admission number or roll number"></label>
          <label>Student <select name="studentId" required></select></label>
          <button type="submit" class="primary-btn">Open fee card</button>
        </form>
        <div id="feeV2StudentCard"></div>`
      filterStudents('')
      selected = null
    }
    if (tab === 'setup') {
      view.innerHTML = `
        <form id="feeV2Setup" class="fee-v2-fields">
          ${sessionField}
          <label>Class <select name="className" required><option value="">Choose a class</option>${classOptions}</select></label>
          <button type="submit" class="primary-btn">Load fee schedule</button>
        </form>
        <div id="feeV2Schedule"></div>`
    }
    if (tab === 'collections') {
      view.innerHTML = `
        <form id="feeV2Collections" class="fee-v2-fields">
          ${sessionField}
          <label>From <input name="from" type="date"></label>
          <label>To <input name="to" type="date"></label>
          <label>Class <select name="className"><option value="">All classes</option>${classOptions}</select></label>
          <label>Section <select name="section"><option value="">All sections</option>${[...new Set([...classes, ...students].map(item => item.section).filter(Boolean))].sort().map(value => option(value, value)).join('')}</select></label>
          <label>Receipt no. <input name="receipt" type="search"></label>
          <button type="submit" class="primary-btn">Show collections</button>
        </form>
        <div id="feeV2CollectionResults"></div>`
    }
  }

  function filterStudents(text) {
    const select = root.querySelector('#feeV2Student select')
    const match = text.trim().toLowerCase()
    select.innerHTML = '<option value="">Choose a student</option>' + studentOrder.filter(student =>
      [student.name, student.studentCode, student.admissionNo, student.admissionNumber, student.roll, studentGroup(student)]
        .join(' ').toLowerCase().includes(match)
    ).map(student => option(student.id, [student.name, identity(student), studentGroup(student)].filter(Boolean).join(' · '))).join('')
  }

  function receiptTable(entries) {
    if (!entries.length) return '<p>No receipts match.</p>'
    return `<div class="table-scroll"><table><thead><tr><th scope="col">Receipt</th><th scope="col">Date</th><th scope="col">Student</th><th scope="col">Amount</th><th scope="col">Type</th><th scope="col">Action</th></tr></thead>
      <tbody>${entries.map((item, index) => `<tr><td>${e(item.number)}</td><td>${e(item.date)}</td><td>${e(item.student.name)}</td><td>${inr(item.amount)}</td><td>${item.useCredit ? 'Advance applied' : 'Payment'}</td><td><button type="button" class="edit-btn" data-print-fee-receipt="${index}">Print</button></td></tr>`).join('')}</tbody></table></div>`
  }

  function summary(ledger, asOf = today) {
    return months.reduce((sum, month) => {
      const totals = monthlyTotals(ledger, month)
      sum.charges += totals.charges
      sum.paid += totals.paid
      sum.balance += totals.balance
      if (`${ledger.session}-${collectionMonth(month)}-10` < asOf) sum.overdue += totals.balance
      return sum
    }, { charges: 0, paid: 0, balance: 0, overdue: 0 })
  }

  function previousFeeHistory(studentId) {
    const history = previousFees.filter(item => String(item.studentId) === String(studentId))
    if (!history.length) return ''
    const amount = value => inr(Math.round(Number(value || 0) * 100))
    return `<details class="fee-v2-details">
      <summary>Previous fee records (${history.length})</summary>
      <p>Use the academic year and payment history to verify any opening arrears. Enter new payments in Record Payment on this fee card.</p>
      <div class="table-scroll"><table>
        <thead><tr><th scope="col">Academic year</th><th scope="col">Total fee</th><th scope="col">Paid</th><th scope="col">Balance</th><th scope="col">Payment history</th></tr></thead>
        <tbody>${history.map(item => `<tr>
          <th scope="row">${e(item.academicYear || '—')}</th>
          <td>${amount(item.totalFee)}</td><td>${amount(item.amountPaid)}</td>
          <td>${amount(Math.max(0, Number(item.totalFee || 0) - Number(item.amountPaid || 0)))}</td>
          <td>${item.payments?.map(payment => `${e(payment.date || '—')} · ${amount(payment.amount)}`).join('<br>') || '—'}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </details>`
  }

  function studentCard() {
    const host = root.querySelector('#feeV2StudentCard')
    const student = ledger?.student ?? selected.student
    host.innerHTML = `
      <div class="fee-v2-profile">
        <div><h3>${e(student.name)}</h3><p>Session ${e(selected.year)} · Admission ${e(identity(student) || '—')} · Class ${e(studentGroup(student) || '—')} · Roll ${e(student.roll ?? '—')}</p>
        <p>Parent / guardian ${e(student.fatherName || student.guardian || '—')} · Mobile ${e(student.phone || student.mobile || '—')}</p></div>
        ${ledger ? '<button type="button" class="edit-btn" id="feeV2PrintCard">Print Fee Card</button>' : ''}
      </div>`
    if (!ledger) {
      host.insertAdjacentHTML('beforeend', feeSchedule ? `
        <form id="feeV2OpenLedger">
          <h3>Start student fee card</h3>
          <p>Choose the first month to charge online. Enter prior dues or unused advance from the paper card as opening amounts.</p>
          <div class="fee-v2-fields">
            <label>First month <select name="start">${monthOptions}</select></label>
            <label>Opening arrears (₹) <input name="arrears" ${moneyField}></label>
            <label>Opening advance (₹) <input name="credit" ${moneyField}></label>
            <label>Opening note <input name="note" maxlength="300" placeholder="Paper card reference"></label>
          </div>
          <button type="submit" class="primary-btn">Create fee card</button>
        </form>` : '<p class="form-help">Set up a fee schedule for this session and class in Fee Setup, then reopen this student.</p>')
      host.insertAdjacentHTML('beforeend', previousFeeHistory(student.id))
      return
    }

    const total = summary(ledger)
    host.insertAdjacentHTML('beforeend', `
      <p class="fee-v2-summary"><strong>Session charges:</strong> ${inr(total.charges)} · <strong>Applied:</strong> ${inr(total.paid)} · <strong>Session balance:</strong> ${inr(total.balance)} · <strong>Advance available:</strong> ${inr(ledger.credit)}</p>
      <div class="fee-v2-columns">
        <div>
          <h3>Monthly Ledger</h3>
          <div class="table-scroll"><table class="fee-v2-months"><thead><tr><th scope="col">Month</th><th scope="col">Charges</th><th scope="col">Paid</th><th scope="col">Balance</th><th scope="col">Status</th></tr></thead>
          <tbody>${months.map(month => {
            const { charges, paid, balance } = monthlyTotals(ledger, month)
            const period = collectionMonth(month)
            const flag = balance ? feeFlag(ledger.session, month, today) : ''
            const state = !charges ? 'No charges' : !balance ? 'Paid' : paid ? 'Part paid' : `${ledger.session}-${period}-10` < today ? 'Overdue' : `${ledger.session}-${period}-01` > today ? 'Upcoming' : 'Pending'
            const detail = Object.entries(ledger.months[month].charges).filter(([, amount]) => amount)
              .map(([key, amount]) => `${feeCategories[key]} ${inr(amount)}`).join(' · ')
            const note = period !== month ? `Collect in ${monthName(period)}` : ''
            return `<tr><th scope="row">${monthName(month)} ${e(ledger.session)}${note ? `<small>${note}</small>` : ''}</th><td>${inr(charges)}${detail ? `<small>${e(detail)}</small>` : ''}</td><td>${inr(paid)}</td><td>${inr(balance)}</td><td>${state}${flag ? `<small class="fee-v2-flag">${flag}</small>` : ''}</td></tr>`
          }).join('')}</tbody></table></div>
        </div>
        <form id="feeV2Payment" class="fee-v2-payment">
          <h3>Record Payment</h3>
          <fieldset><legend>Months to apply</legend><div class="fee-v2-month-picker">
            ${months.filter(month => monthlyTotals(ledger, month).balance > 0).map(month => `<label><input type="checkbox" name="month" value="${month}"> ${monthName(month)}</label>`).join('') || '<p>No outstanding charges.</p>'}
          </div></fieldset>
          <label>Type <select name="type"><option value="payment">New payment</option>${ledger.credit > 0 ? '<option value="credit">Apply existing advance</option>' : ''}</select></label>
          <label>Amount (₹) <input name="amount" ${moneyField} required></label>
          <label>Receipt no. <input name="number" maxlength="40" placeholder="Auto-generated if blank"></label>
          <label>Receiving date <input name="date" type="date" value="${today}" required></label>
          <label>Receiver <input name="receiver" value="${e(receiver || '')}" maxlength="120" required></label>
          <label><input type="checkbox" name="advance"> Keep any unallocated amount as advance</label>
          <button class="edit-btn" type="button" id="feeV2ReviewPayment">Preview allocation</button>
          <p id="feeV2Allocation" aria-live="polite"></p>
          <div class="fee-v2-payment-actions">
            <button class="primary-btn" type="submit">Save payment</button>
            <button class="edit-btn" type="submit" data-print-after-save>Save &amp; Print Receipt</button>
          </div>
        </form>
      </div>
      <details class="fee-v2-details">
        <summary>Set a monthly charge</summary>
        <form id="feeV2Charge" class="fee-v2-fields">
          <label>Month <select name="month">${monthOptions}</select></label>
          <label>Category <select name="category">${reportLabels.map(([key, label]) => option(key, label)).join('')}</select></label>
          <label>Total for this category (₹) <input name="amount" ${moneyField} required></label>
          <button class="primary-btn" type="submit">Save charge</button>
        </form>
        <p>Enter the new total for that category. Enter 0 to clear a charge that has not been paid.</p>
      </details>
      <details class="fee-v2-details" ${receipts.length ? 'open' : ''}><summary>Receipt History</summary>${receiptTable(receipts)}</details>
      ${previousFeeHistory(ledger.studentId)}`)
  }

  function listReceipts(year, all, id) {
    return all.filter(item => item.session === year && (!id || item.studentId === String(id)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  }

  function selectedMonths(form) {
    const chosen = new Set(new FormData(form).getAll('month'))
    for (const [dueMonth, nextMonth] of [['02', '03'], ['05', '06']]) {
      if (chosen.has(dueMonth) && monthlyTotals(ledger, nextMonth).balance > 0) chosen.add(nextMonth)
    }
    return [...chosen].sort()
  }

  function readPayment(form) {
    const data = Object.fromEntries(new FormData(form))
    if (!validFeeDate(data.date) || data.date > today) throw Error('Choose a valid receiving date on or before today.')
    if (!data.receiver.trim()) throw Error('Enter the receiver’s name.')
    const useCredit = data.type === 'credit'
    const amount = paise(data.amount)
    const chosen = selectedMonths(form)
    const keepAdvance = !useCredit && Boolean(data.advance)
    const allocation = allocatePayment(ledger, chosen, amount, useCredit, keepAdvance)
    const flags = [...new Set(chosen.map(month => feeFlag(ledger.session, month, data.date)).filter(Boolean))]
    return { data, useCredit, chosen, amount, keepAdvance, allocation, flags }
  }

  function previewPayment(form) {
    const item = readPayment(form)
    const lines = item.allocation.allocations.map(part => `${monthName(part.month)} ${inr(part.amount)}`)
    if (item.allocation.advance) lines.push(`Advance ${inr(item.allocation.advance)}`)
    for (const month of item.chosen) {
      const balance = monthlyTotals(ledger, month).balance - (item.allocation.allocations.find(part => part.month === month)?.amount ?? 0)
      lines.push(`${monthName(month)} balance after payment ${inr(balance)}`)
    }
    root.querySelector('#feeV2Allocation').textContent = [...lines, ...item.flags].join(' · ')
    return item
  }

  function printDocument(title, content, popup = window.open('', '_blank', 'width=950,height=780')) {
    if (!popup) return message('Allow pop-ups for this site to print the fee card or receipt.')
    popup.opener = null
    popup.document.write(`<!doctype html><html lang="en"><meta charset="UTF-8"><title>${e(title)}</title>
      <style>
        @page{margin:12mm} body{font:12px Arial,sans-serif;color:#16233b} h1,h2,p{margin:0 0 8px}
        table{border-collapse:collapse;width:100%;margin:12px 0} th,td{border:1px solid #9dabbd;padding:5px;text-align:right}
        th:first-child,td:first-child{text-align:left} thead{display:table-header-group} tr{break-inside:avoid}
        .header{text-align:center;border-bottom:2px solid #243b60;margin-bottom:14px;padding-bottom:6px}
        .header img{display:block;max-width:70px;max-height:60px;object-fit:contain;margin:0 auto 6px}
        .signature{margin-top:30px;text-align:right}
        @media print{button{display:none}}
      </style>
      <div class="header"><img src="${e(/^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(branding.logo || '') ? branding.logo : new URL('/school-logo.png', location.href).href)}" alt=""><h1>${e(branding.schoolName || 'Kids Enlighten Academy')}</h1><p>${e(branding.address || '')}</p><p>${e([branding.phone, branding.email].filter(Boolean).join(' · '))}</p></div>
      ${content}<button type="button">Print / Save as PDF</button></html>`)
    popup.document.close()
    popup.document.querySelector('button').addEventListener('click', () => popup.print())
  }

  function printableIdentity(student) {
    return `<p><strong>${e(student.name)}</strong> · Admission No. ${e(identity(student) || '—')} · Class / Section ${e(studentGroup(student) || '—')} · Roll ${e(student.roll ?? '—')}</p><p>Parent / Guardian ${e(student.fatherName || student.guardian || '—')} · Mobile ${e(student.phone || student.mobile || '—')} · Admission date ${e(student.admissionDate || '—')}</p>`
  }

  function printCard() {
    const monthReceipts = month => receipts.filter(item => item.allocations.some(part => part.month === month))
    const rows = [
      ...reportLabels.map(([key, name]) => [name, month => ledger.months[month].charges[key] ? inr(ledger.months[month].charges[key]) : '—']),
      ['Total', month => inr(monthlyTotals(ledger, month).charges)],
      ['Paid', month => inr(monthlyTotals(ledger, month).paid)],
      ['Balance due', month => inr(monthlyTotals(ledger, month).balance)],
      ['Advance received', month => {
        const amount = receipts.filter(item => item.date.startsWith(`${ledger.session}-${month}`)).reduce((sum, item) => sum + item.advance, 0)
        return amount ? inr(amount) : '—'
      }],
      ['Receipt No.', month => monthReceipts(month).map(item => item.number).join(', ') || '—'],
      ['Receiving date', month => monthReceipts(month).map(item => item.date).join(', ') || '—'],
      ['Receiver', month => monthReceipts(month).map(item => item.receiver).join(', ') || '—']
    ]
    printDocument('Student Fee Card', `<style>@page{size:A4 landscape}body{font-size:10px}td{overflow-wrap:anywhere}</style>
      <h2>Fee Card · Session ${e(ledger.session)}</h2>${printableIdentity(ledger.student)}
      <table><thead><tr><th>Fee details</th>${months.map(month => `<th>${monthName(month)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([label, value]) => `<tr><th scope="row">${e(label)}</th>${months.map(month => `<td>${e(value(month))}</td>`).join('')}</tr>`).join('')}</tbody></table>
      <p>Opening advance: ${inr(ledger.openingCredit || 0)} · Advance available: ${inr(ledger.credit)}${ledger.openingNote ? ` · ${e(ledger.openingNote)}` : ''}</p>
      <p class="signature">Receiver’s signature ____________________</p>`)
  }

  function printReceipt(item, popup) {
    printDocument('Fee Receipt ' + item.number, `
      <h2>${item.useCredit ? 'Advance allocation slip' : 'Fee receipt'} · ${e(item.number)}</h2>
      <p>Receiving date ${e(item.date)} · Session ${e(item.session)}</p>${printableIdentity(item.student)}
      <table><thead><tr><th>Month / allocation</th><th>Amount</th></tr></thead>
        <tbody>${item.allocations.map(part => `<tr><td>${monthName(part.month)} ${e(item.session)}</td><td>${inr(part.amount)}</td></tr>`).join('')}
        ${item.advance ? `<tr><td>Added as advance</td><td>${inr(item.advance)}</td></tr>` : ''}
        <tr><th>${item.useCredit ? 'Existing advance applied' : 'Total received'}</th><td>${inr(item.amount)}</td></tr></tbody></table>
      <p>Session balance after entry: ${inr(item.balanceAfter)} · Advance available: ${inr(item.creditAfter)}</p>
      <p class="signature">Received by ${e(item.receiver)} · Signature ____________________</p>`, popup)
  }

  function showCollections(filters) {
    const host = root.querySelector('#feeV2CollectionResults')
    const matchesGroup = student =>
      (!filters.className || student.className === filters.className) &&
      (!filters.section || student.section === filters.section)
    const number = filters.receipt.trim().toUpperCase()
    collectionRows = collectionRows.filter(item => matchesGroup(item.student) &&
      (!filters.from || item.date >= filters.from) && (!filters.to || item.date <= filters.to) &&
      (!number || item.number.includes(number)))
    dueRows = dueRows.filter(item => matchesGroup(item.student))
    const received = collectionRows.reduce((sum, item) => sum + (item.useCredit ? 0 : item.amount), 0)
    const dues = dueRows.map(item => ({ ...item, total: summary(item) }))
    const overdue = dues.reduce((sum, item) => sum + item.total.overdue, 0)
    const advance = dues.reduce((sum, item) => sum + item.credit, 0)
    host.innerHTML = `
      <h3>Receipts</h3><p>Total received for the selected filters: <strong>${inr(received)}</strong></p>
      ${receiptTable(collectionRows)}
      <h3>Current student balances</h3><p>As of ${today}, by session, class and section. Includes students with a fee card.</p>
      <p>Overdue: <strong>${inr(overdue)}</strong> · Advance available: <strong>${inr(advance)}</strong></p>
      ${dues.some(item => item.total.overdue || item.credit) ? `<div class="table-scroll"><table><thead><tr><th scope="col">Student</th><th scope="col">Class / Section</th><th scope="col">Overdue</th><th scope="col">Session balance</th><th scope="col">Advance available</th></tr></thead>
        <tbody>${dues.filter(item => item.total.overdue || item.credit).map(item => `<tr><th scope="row">${e(item.student.name)}</th><td>${e(studentGroup(item.student))}</td><td>${inr(item.total.overdue)}</td><td>${inr(item.total.balance)}</td><td>${inr(item.credit)}</td></tr>`).join('')}</tbody></table></div>` : '<p>No overdue balances or available advances.</p>'}`
  }

  const payments = new WeakMap()
  root.addEventListener('input', event => {
    if (event.target.id === 'feeV2StudentSearch') filterStudents(event.target.value)
    const form = event.target.closest('#feeV2Payment')
    if (form) root.querySelector('#feeV2Allocation').textContent = ''
  })

  root.addEventListener('click', event => {
    if (busy) return
    const tab = event.target.closest('[data-fee-tab]')
    if (tab) return showTab(tab.dataset.feeTab)
    if (event.target.closest('#feeV2ReviewPayment')) {
      try {
        previewPayment(root.querySelector('#feeV2Payment'))
        message('')
      } catch (error) {
        message(error.message)
      }
    }
    if (event.target.closest('#feeV2PrintCard') && ledger) printCard()
    const receipt = event.target.closest('[data-print-fee-receipt]')
    if (receipt) {
      const list = root.querySelector('#feeV2Collections') ? collectionRows : receipts
      const item = list[Number(receipt.dataset.printFeeReceipt)]
      if (item) printReceipt(item)
    }
  })

  root.addEventListener('submit', event => {
    event.preventDefault()
    if (busy) return
    const form = event.target
    const data = Object.fromEntries(new FormData(form))
    if (Object.hasOwn(data, 'session')) {
      data.session = feeSessionKey(data.session)
      if (!data.session) return message('Enter a session such as 2026-27 or 2026.')
    }
    if (form.id === 'feeV2Setup') {
      if (!classNames.includes(data.className)) return
      root.querySelector('#feeV2Schedule').replaceChildren()
      return work(async () => {
        const schedule = await loadFeeSchedule(data.session, data.className)
        setup = { year: data.session, className: data.className, schedule }
        root.querySelector('#feeV2Schedule').innerHTML = `
          <h3>Fee schedule · ${e(data.className)} · ${e(data.session)}</h3>
          <p>Applies when a new student fee card is created. Enter student-specific charges on that student’s card.</p>
          <form id="feeV2SaveSchedule">
            <div class="fee-v2-fields"><label>Monthly tuition (₹) <input name="tuition" ${moneyField} value="${(schedule?.tuition || 0) / 100}" required></label></div>
            ${scheduledFees.map(key => `<div class="fee-v2-fields">
              <label>${feeCategories[key]} (₹) <input name="${key}" ${moneyField} value="${(schedule?.charges[key]?.amount || 0) / 100}"></label>
              <label>Due month <select name="${key}Month">${months.map(month => `<option value="${month}" ${schedule?.charges[key]?.month === month ? 'selected' : ''}>${monthName(month)}</option>`).join('')}</select></label>
            </div>`).join('')}
            <button type="submit" class="primary-btn">Save fee schedule</button>
          </form>`
        message('')
      }, 'Loading fee schedule…')
    }
    if (form.id === 'feeV2SaveSchedule') {
      return work(async () => {
        const charges = Object.fromEntries(scheduledFees.map(key => [key, { amount: paise(data[key]), month: data[key + 'Month'] }]))
        setup.schedule = await saveFeeSchedule(setup.year, setup.className, { tuition: paise(data.tuition), charges }, setup.schedule)
        message('Fee schedule saved.')
      }, 'Saving fee schedule…')
    }
    if (form.id === 'feeV2Student') {
      const student = students.find(item => String(item.id) === data.studentId)
      if (!student) return message('Choose a student.')
      root.querySelector('#feeV2StudentCard').replaceChildren()
      return work(async () => {
        const [saved, allReceipts] = await Promise.all([
          loadFeeLedger(data.session, student.id),
          loadFeeRecords('school_fee_receipts', 'studentId', data.studentId)
        ])
        feeSchedule = saved ? null : await loadFeeSchedule(data.session, student.className || '')
        selected = { student, year: data.session }
        ledger = saved
        receipts = listReceipts(data.session, allReceipts, student.id)
        studentCard()
        message('')
      }, 'Loading fee card…')
    }
    if (form.id === 'feeV2OpenLedger') {
      return work(async () => {
        if (!months.includes(data.start)) throw Error('Choose the first month.')
        ledger = await createFeeLedger(selected.year, selected.student, feeSchedule, data.start, paise(data.arrears), paise(data.credit), data.note.trim())
        studentCard()
        message('Student fee card created.')
      }, 'Creating fee card…')
    }
    if (form.id === 'feeV2Charge') {
      return work(async () => {
        if (!months.includes(data.month) || !Object.hasOwn(feeCategories, data.category)) throw Error('Choose a fee month and category.')
        ledger = await updateFeeCharge(ledger, data.month, data.category, paise(data.amount))
        studentCard()
        message('Monthly charge saved.')
      }, 'Saving charge…')
    }
    if (form.id === 'feeV2Payment') {
      let item
      try {
        item = previewPayment(form)
        if (item.data.number.trim() && !/^[A-Z0-9 -]{1,40}$/i.test(item.data.number.trim())) {
          throw Error('Use letters, numbers, spaces or hyphens in a receipt number.')
        }
      } catch (error) {
        return message(error.message)
      }
      const reviewed = root.querySelector('#feeV2Allocation').textContent
      if (!confirm(`Save ${inr(item.amount)}?\n\n${reviewed}`)) return
      const wantsPrint = event.submitter?.hasAttribute('data-print-after-save')
      const printWindow = wantsPrint ? window.open('', '_blank', 'width=950,height=780') : null
      if (printWindow) {
        printWindow.opener = null
        printWindow.document.body.textContent = 'Saving fee receipt…'
      }
      return work(async () => {
        const fingerprint = JSON.stringify(item)
        let draft = payments.get(form)
        if (!draft || draft.fingerprint !== fingerprint) {
          const requestId = crypto.randomUUID()
          draft = {
            fingerprint,
            payment: {
              requestId, number: item.data.number.trim().toUpperCase() || 'RCP-' + requestId.replaceAll('-', '').slice(0, 15).toUpperCase(),
              date: item.data.date, receiver: item.data.receiver.trim(), months: item.chosen,
              amount: item.amount, useCredit: item.useCredit, keepAdvance: item.keepAdvance
            }
          }
          payments.set(form, draft)
        }
        let saved
        try {
          saved = await recordFeePayment(ledger, draft.payment)
        } catch (error) {
          printWindow?.close()
          throw error
        }
        ledger = saved.ledger
        receipts = listReceipts(ledger.session, [saved.receipt, ...receipts.filter(entry => entry.number !== saved.receipt.number)])
        studentCard()
        message(`Saved ${saved.receipt.number}. Use Print in Receipt History for a copy.`)
        if (printWindow && !printWindow.closed) printReceipt(saved.receipt, printWindow)
      }, 'Saving payment…')
    }
    if (form.id === 'feeV2Collections') {
      if ((data.from && !validFeeDate(data.from)) || (data.to && !validFeeDate(data.to)) || (data.from && data.to && data.from > data.to)) {
        return message('Enter a valid date range.')
      }
      root.querySelector('#feeV2CollectionResults').replaceChildren()
      return work(async () => {
        const [allReceipts, ledgers] = await Promise.all([
          loadFeeRecords('school_fee_receipts', 'session', data.session),
          loadFeeRecords('school_fee_ledgers', 'session', data.session)
        ])
        collectionRows = listReceipts(data.session, allReceipts)
        dueRows = ledgers
        showCollections(data)
        message('')
      }, 'Loading collections…')
    }
  })
  showTab('student')
}
