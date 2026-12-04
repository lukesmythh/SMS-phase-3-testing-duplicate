import { collection, doc, getDocFromServer, getDocsFromServer, query, runTransaction, serverTimestamp, where } from 'firebase/firestore'
import { db } from './firebase.js'

export const feeCategories = {
  arrears: 'Arrears', admission: 'Admission Charge', tuition: 'Tuition Fee',
  annual: 'Annual Charge', examination: 'Examination Fee', supplies: 'Tie, Belt, Diary, etc.',
  late: 'Late Payment Fee', readmission: 'Re-Admission Charge', activity: 'Activity Charge', other: 'Other'
}
export const scheduledFees = ['annual', 'examination', 'supplies', 'activity']
export const months = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'))

export const feeDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
export const monthName = month => new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2020, Number(month) - 1, 1)))
export const inr = amount => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 }).format(amount / 100)

export function paise(text) {
  const value = String(text ?? '').trim() || '0'
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) throw Error('Enter a valid amount in rupees with up to two decimal places.')
  const [rupees, fraction = ''] = value.split('.')
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'))
}

export function validSession(value) {
  return /^20\d{2}$/.test(value)
}

export function validFeeDate(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

export function collectionMonth(month) {
  return { '03': '02', '06': '05' }[month] || month
}

export function feeFlag(year, month, date) {
  const period = `${year}-${collectionMonth(month)}`
  if (date > `${period}-25`) return 'Past cutoff · review ₹20 fine'
  if (date > `${period}-15`) return 'Review ₹20 late fine'
  if (date > `${period}-10`) return 'Normal payment window ended'
  return ''
}

export function monthlyTotals(ledger, month) {
  const row = ledger.months[month]
  const charges = Object.values(row?.charges || {}).reduce((sum, value) => sum + value, 0)
  const paid = row?.paid || 0
  return { charges, paid, balance: charges - paid }
}

export function makeLedger(year, student, schedule, start, arrears, credit, note) {
  const studentInfo = Object.fromEntries(
    ['id', 'name', 'className', 'section', 'roll', 'studentCode', 'admissionNo', 'admissionNumber',
      'guardian', 'fatherName', 'phone', 'mobile', 'admissionDate']
      .filter(key => student[key] != null).map(key => [key, student[key]])
  )
  const rows = Object.fromEntries(months.map(month => [month, { charges: {}, paid: 0 }]))
  for (const month of months.filter(month => month >= start)) {
    if (schedule.tuition) rows[month].charges.tuition = schedule.tuition
    for (const key of scheduledFees) {
      const entry = schedule.charges[key]
      if (entry?.month === month && entry.amount) rows[month].charges[key] = entry.amount
    }
  }
  if (arrears) rows[start].charges.arrears = arrears
  return { session: year, studentId: String(student.id), student: studentInfo, months: rows, credit, openingCredit: credit, openingNote: note, startMonth: start }
}

export function allocatePayment(ledger, selected, amount, useCredit, keepAdvance) {
  const ordered = [...new Set(selected)].sort()
  if (ordered.some(month => !months.includes(month))) throw Error('Choose valid fee months.')
  if (!Number.isSafeInteger(amount) || amount <= 0) throw Error('Enter a payment amount greater than zero.')
  if (useCredit && amount > ledger.credit) throw Error('Amount exceeds the available advance credit.')
  let remaining = amount
  const allocations = []
  for (const month of ordered) {
    const applied = Math.min(remaining, monthlyTotals(ledger, month).balance)
    if (applied > 0) allocations.push({ month, amount: applied })
    remaining -= applied
  }
  if (remaining && (useCredit || !keepAdvance)) throw Error('Amount exceeds selected balances. Adjust the amount or allow the remainder as advance.')
  return { allocations, advance: useCredit ? 0 : remaining, credit: useCredit ? ledger.credit - amount : ledger.credit + remaining }
}

const ledgerRef = (year, id) => doc(db, 'school_fee_ledgers', `${year}_${encodeURIComponent(id)}`)
const scheduleRef = (year, className) => doc(db, 'school_fee_schedules', `${year}_${encodeURIComponent(className)}`)
const receiptRef = (year, number) => doc(db, 'school_fee_receipts', `${year}_${encodeURIComponent(number)}`)
const load = async reference => (await getDocFromServer(reference)).data()

export const loadFeeLedger = (year, id) => load(ledgerRef(year, id))
export const loadFeeSchedule = (year, className) => load(scheduleRef(year, className))

function checkVersion(current, expected) {
  if (current?.version !== expected?.version || Boolean(current) !== Boolean(expected)) {
    throw Error('This record changed on another device. Reopen it before saving.')
  }
}

export async function saveFeeSchedule(year, className, data, expected) {
  const reference = scheduleRef(year, className)
  const next = { ...data, session: year, className, version: crypto.randomUUID() }
  await runTransaction(db, async tx => {
    checkVersion((await tx.get(reference)).data(), expected)
    tx.set(reference, next)
  })
  return next
}

export async function createFeeLedger(year, student, expectedSchedule, start, arrears, credit, note) {
  const reference = ledgerRef(year, student.id)
  const schedule = scheduleRef(year, student.className)
  const version = crypto.randomUUID()
  return runTransaction(db, async tx => {
    const [current, currentSchedule] = await Promise.all([tx.get(reference), tx.get(schedule)])
    if (current.exists()) return current.data()
    checkVersion(currentSchedule.data(), expectedSchedule)
    const next = { ...makeLedger(year, student, expectedSchedule, start, arrears, credit, note), version }
    tx.set(reference, next)
    return next
  })
}

export async function updateFeeCharge(ledger, month, category, amount) {
  const reference = ledgerRef(ledger.session, ledger.studentId)
  const version = crypto.randomUUID()
  return runTransaction(db, async tx => {
    const current = (await tx.get(reference)).data()
    checkVersion(current, ledger)
    const charges = { ...current.months[month].charges, [category]: amount }
    const next = { ...current, months: { ...current.months, [month]: { ...current.months[month], charges } }, version }
    if (monthlyTotals(next, month).balance < 0) throw Error('This would reduce the month’s charges below the amount already paid.')
    tx.set(reference, next)
    return next
  })
}

export async function recordFeePayment(ledger, payment) {
  const reference = ledgerRef(ledger.session, ledger.studentId)
  const receipt = receiptRef(ledger.session, payment.number)
  const version = crypto.randomUUID()
  return runTransaction(db, async tx => {
    const [savedLedger, existingReceipt] = await Promise.all([tx.get(reference), tx.get(receipt)])
    const current = savedLedger.data()
    if (existingReceipt.exists()) {
      const existing = existingReceipt.data()
      if (existing.requestId === payment.requestId && existing.studentId === ledger.studentId) return { ledger: current, receipt: existing }
      throw Error('That receipt number is already used in this session.')
    }
    checkVersion(current, ledger)
    const { allocations, advance, credit } = allocatePayment(current, payment.months, payment.amount, payment.useCredit, payment.keepAdvance)
    const rows = structuredClone(current.months)
    for (const allocation of allocations) rows[allocation.month].paid += allocation.amount
    const next = { ...current, months: rows, credit, version }
    const entry = {
      ...payment, session: ledger.session, studentId: ledger.studentId, student: ledger.student,
      allocations, advance, creditAfter: credit, balanceAfter: months.reduce((sum, month) => sum + monthlyTotals(next, month).balance, 0),
      createdAt: serverTimestamp()
    }
    tx.set(reference, next)
    tx.set(receipt, entry)
    return { ledger: next, receipt: entry }
  })
}

export async function loadFeeRecords(name, field, value) {
  const snapshot = await getDocsFromServer(query(collection(db, name), where(field, '==', value)))
  return snapshot.docs.map(item => item.data())
}
