import { db } from './firebase.js'
import {
  collection,
  doc,
  getDocs,
  runTransaction,
  writeBatch
} from 'firebase/firestore'

// One Firestore document per record keeps growing lists (especially attendance)
// from becoming a single oversized document.
const COLLECTIONS = {
  school_students: 'school_students',
  school_classes: 'school_classes',
  school_attendance: 'school_attendance',
  school_fees: 'school_fees',
  school_reports: 'school_reports',
  school_promotions: 'school_promotions'
}

const cache = new Map()
const saveQueues = new Map()

function docIdFor(key, record) {
  if (key === 'school_attendance') {
    return `${record.studentId}_${record.date}`.replaceAll('/', '_')
  }
  return String(record.id)
}

function recordsForCloud(key, value) {
  if (key === 'school_branding') {
    // The logo is kept locally for now; image uploads will be connected to Storage separately.
    const { logo, ...branding } = value || {}
    return [{ id: 'current', ...branding }]
  }
  if (key === 'school_academic_year') return [{ id: 'current', value: String(value) }]
  return Array.isArray(value) ? value : []
}

export async function loadSchoolData() {
  const result = {}

  for (const [key, collectionName] of Object.entries(COLLECTIONS)) {
    const snapshot = await getDocs(collection(db, collectionName))
    const current = new Map()
    const records = snapshot.docs.map(item => {
      const data = item.data()
      current.set(item.id, data)
      return data
    })
    cache.set(key, current)
    result[key.replace('school_', '')] = records
  }

  const brandingSnapshot = await getDocs(collection(db, 'school_branding'))
  const brandingCache = new Map()
  brandingSnapshot.docs.forEach(item => brandingCache.set(item.id, item.data()))
  cache.set('school_branding', brandingCache)
  result.branding = brandingCache.get('current') || {}

  const yearSnapshot = await getDocs(collection(db, 'school_academic_year'))
  const yearCache = new Map()
  yearSnapshot.docs.forEach(item => yearCache.set(item.id, item.data()))
  cache.set('school_academic_year', yearCache)
  result.academicYear = yearCache.get('current')?.value || ''

  return result
}

export function saveSchoolData(key, value) {
  const previous = saveQueues.get(key) || Promise.resolve()
  const next = previous.catch(() => {}).then(async () => {
    const collectionName = COLLECTIONS[key] || key
    const records = recordsForCloud(key, value)
    const desired = new Map(records.map(record => [docIdFor(key, record), record]))
    const known = cache.get(key) || new Map()
    const operations = []

    for (const [id, record] of desired) {
      const old = known.get(id)
      if (!old || JSON.stringify(old) !== JSON.stringify(record)) {
        operations.push({ type: 'set', id, record })
      }
    }

    for (const id of known.keys()) {
      if (!desired.has(id)) operations.push({ type: 'delete', id })
    }

    // Firestore batches are limited to 500 writes. Use a safe margin.
    for (let start = 0; start < operations.length; start += 450) {
      const batch = writeBatch(db)
      operations.slice(start, start + 450).forEach(operation => {
        const reference = doc(db, collectionName, operation.id)
        if (operation.type === 'set') batch.set(reference, operation.record)
        else batch.delete(reference)
      })
      await batch.commit()
    }

    cache.set(key, desired)
    return true
  })

  saveQueues.set(key, next)
  return next
}

// Counter is outside the student collection and is never deleted with a student.
export async function assignStudentCode(record, minimum = 0, existing = false) {
  const ref = doc(db, 'school_students', String(record.id))
  const counter = doc(db, 'school_metadata', 'student_sequence')
  const saved = await runTransaction(db, async tx => {
    const current = await tx.get(ref)
    const sequence = await tx.get(counter)
    if (current.exists() && current.data().studentCode) return current.data()
    if (existing && !current.exists()) throw Error('Student no longer exists. Reload the application.')
    const last = Math.max(Number(sequence.data()?.last || 0), minimum)
    if (!Number.isSafeInteger(last) || last < 0 || last >= 999999999) throw Error('Invalid student sequence')
    const next = last + 1
    const result = {...(current.exists() ? current.data() : record), studentCode: 'KEA-' + String(next).padStart(6, '0')}
    tx.set(counter, {last: next})
    tx.set(ref, result)
    return result
  })
  cache.get('school_students')?.set(String(saved.id), saved)
  return saved
}
