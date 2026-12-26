import { collection, doc, getDocFromServer, getDocsFromServer, query, runTransaction, where, writeBatch } from 'firebase/firestore'
import { db } from './firebase.js'
import { add, span, today, validate } from './calendarDays.js'
import { loadFeeLedger, months, monthlyTotals } from './feeLedger.js'

const account = uid => doc(db, 'school_parent_accounts', uid)
export const readParentAccount = async uid => (await getDocFromServer(account(uid))).data()
export async function listParentAccounts() {
  return (await getDocsFromServer(collection(db, 'school_parent_accounts'))).docs.map(row => ({ ...row.data(), uid: row.id }))
}
export async function saveParentAccount(uid, profile, previousVersion) {
  await runTransaction(db, async tx => {
    const before = await tx.get(account(uid))
    if (before.exists() !== Boolean(previousVersion) || before.data()?.version !== previousVersion) {
      throw Error('This parent account has changed. Reopen Parents before editing.')
    }
    tx.set(account(uid), { ...profile, version: crypto.randomUUID() })
  })
}
const readRows = async (name, ...conditions) =>
  (await getDocsFromServer(query(collection(db, name), ...conditions))).docs.map(row => row.data())

export async function readParentViews(ids) {
  return Promise.all(ids.map(async id => ({
    id, data: (await getDocFromServer(doc(db, 'school_parent_views', id))).data()
  })))
}

export function makeParentView({ student, classId, days, attendance, ledger, receipts, legacy, homework, teachers, date, session, publishedAt }) {
  const group = student.className + ' · ' + student.section
  return {
    name: String(student.name || ''),
    studentCode: String(student.studentCode || ''),
    className: String(student.className || ''),
    section: String(student.section || ''),
    publishedAt,
    attendance: attendance.filter(row => row.date >= add(date, -89) && row.date <= date && ['Present','Absent','Late'].includes(row.status))
      .map(({date,status}) => ({date,status})).sort((a,b) => b.date.localeCompare(a.date)),
    fees: {
      session,
      months: ledger ? months.map(month => ({ month, ...monthlyTotals(ledger, month) })) : [],
      legacy: ledger ? [] : legacy.filter(row => String(row.academicYear ?? '').slice(0,4) === session)
        .map(row => ({ total: Number(row.totalFee || 0), paid: Number(row.amountPaid ?? row.paid ?? 0) })),
      receipts: receipts.filter(row => row.session === session)
        .map(row => ({ date: String(row.date || ''), number: String(row.number || ''), amount: Number(row.amount || 0), useCredit: Boolean(row.useCredit) }))
        .sort((a,b) => b.date.localeCompare(a.date)).slice(0,100)
    },
    updates: days.flatMap(day => day.items
      .filter(event => event.kind !== 'Staff meeting' && (!event.group || event.group === classId))
      .map(event => ({ date: day.d, title: event.title, kind: event.kind }))).slice(0,100),
    homework: classId ? homework.filter(row => row.group === group && row.date >= add(date, -30))
      .map(row => ({ date: String(row.date || ''), subject: String(row.subject || ''), details: String(row.details || '').slice(0,2000) }))
      .sort((a,b) => a.date.localeCompare(b.date)).slice(0,60) : [],
    timetable: classId ? teachers.filter(teacher => teacher.active).flatMap(teacher => (teacher.periods || [])
      .filter(period => String(period.classId) === classId)
      .map(({day,start,end,subject}) => ({ day:String(day || ''), start:String(start || ''), end:String(end || ''), subject:String(subject || '') }))) : []
  }
}

export async function publishParentViews(ids, classes) {
  const date = today(), session = date.slice(0,4)
  const [events, homework, teachers] = await Promise.all([
    readRows('school_calendar'), readRows('staff_entries', where('kind','==','Homework')), readRows('school_teachers')
  ])
  const days = span(events.filter(event => {
    try { validate(event); return true } catch { return false }
  }), date, 45)
  const activeHomework = homework.filter(row => row.state === 'Open')
  const publishedAt = new Date().toISOString()
  const views = await Promise.all(ids.map(async id => {
    const student = (await getDocFromServer(doc(db, 'school_students', id))).data()
    if (!student) throw Error('A linked student no longer exists. Update the parent account first.')
    const classId = String(classes.find(group =>
      group.name === student.className && group.section === student.section)?.id ?? '')
    const [attendance, ledger, receipts, legacy] = await Promise.all([
      readRows('school_attendance', where('studentId','==',id)), loadFeeLedger(session,id),
      readRows('school_fee_receipts', where('studentId','==',id)), readRows('school_fees', where('studentId','==',id))
    ])
    return makeParentView({ student, classId, days, attendance, ledger, receipts, legacy, homework: activeHomework,
      teachers, date, session, publishedAt })
  }))
  const batch = writeBatch(db)
  ids.forEach((id,index) => batch.set(doc(db,'school_parent_views',id),views[index]))
  await batch.commit()
}
