import { collection, doc, getDocsFromServer, Timestamp, writeBatch } from 'firebase/firestore'
import {validate as validateEvent} from './calendarDays.js'
import { db } from './firebase.js'

const extra = ['school_teachers','staff_entries']
const parentCollections = ['school_parent_accounts','school_parent_views']
const collections = [
  ...extra,...parentCollections,'school_calendar',
  'school_students', 'school_classes', 'school_attendance', 'school_fees',
  'school_reports', 'school_promotions', 'school_branding', 'school_academic_year',
  'school_exam_results', 'school_exam_attendance', 'school_exam_report_notes',
  'school_fee_schedules', 'school_fee_ledgers', 'school_fee_receipts', 'school_metadata'
]
const timestampFields = {
  school_exam_results: 'updatedAt',
  school_exam_attendance: 'updatedAt',
  school_exam_report_notes: 'updatedAt',
  school_fee_receipts: 'createdAt'
}

async function readCollection(name) {
  return (await getDocsFromServer(collection(db, name))).docs
}

export async function downloadCloudBackup() {
  const entries = await Promise.all(collections.map(async name => {
    const documents = await readCollection(name)
    const field = timestampFields[name]
    return [name, documents.map(document => {
      const data = document.data()
      const timestamp = data[field]
      if (field && timestamp instanceof Timestamp) {
        data[field] = { seconds: timestamp.seconds, nanoseconds: timestamp.nanoseconds }
      }
      return { id: document.id, data }
    })]
  }))
  return Object.fromEntries(entries)
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function validateCloudBackup(backup) {
  const invalid = () => new Error('The full backup is missing collections or contains invalid records.')
  if (!isRecord(backup) || Object.keys(backup).some(k=>!collections.includes(k))) throw invalid()
  const legacy=extra.every(k=>!Object.hasOwn(backup,k))
  return new Map(collections.map(name => {
    if(parentCollections.includes(name)&&!Object.hasOwn(backup,name))return [name,null]
    if(name==='school_calendar'&&!Object.hasOwn(backup,name))return [name,null]
    if(legacy && extra.includes(name)) return [name,null]
    if (!Object.hasOwn(backup, name) || !Array.isArray(backup[name])) throw invalid()
    const documents = new Map()
    for (const row of backup[name]) {
      if (!isRecord(row) || typeof row.id !== 'string' || !row.id ||
          row.id.includes('/') || /^(__.*__|\.{1,2})$/.test(row.id) ||
          new TextEncoder().encode(row.id).length > 1500 ||
          documents.has(row.id) || !isRecord(row.data)) throw invalid()
      const data = { ...row.data }
      if(name==='school_calendar')validateEvent(data)
      const field = timestampFields[name]
      if (field && data[field] != null) {
        const { seconds, nanoseconds } = data[field]
        if (!Number.isInteger(seconds) || !Number.isInteger(nanoseconds)) throw invalid()
        data[field] = new Timestamp(seconds, nanoseconds)
      }
      documents.set(row.id, data)
    }
    return [name, documents]
  }))
}

export async function restoreCloudBackup(backup) {
  const current = await Promise.all(collections.map(readCollection))
  const writes = []
  const deletions = []
  collections.forEach((name, index) => {
    const records = backup.get(name)
    if(records===null) return
    for (const [id, data] of records) {
      writes.push({ ref: doc(db, name, id), data })
    }
    for (const record of current[index]) {
      if (!records.has(record.id)) deletions.push({ ref: record.ref })
    }
  })

  const operations = [...writes, ...deletions]
  for (let start = 0; start < operations.length; start += 100) {
    const batch = writeBatch(db)
    for (const { ref, data } of operations.slice(start, start + 100)) {
      if (data) batch.set(ref, data)
      else batch.delete(ref)
    }
    await batch.commit()
  }
}
