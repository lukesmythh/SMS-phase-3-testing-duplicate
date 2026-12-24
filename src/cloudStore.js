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

// Keep stable snapshots independent of editors that mutate the working rows.
const cache = new Map()
const snapshotOf=map=>new Map(Array.from(map,([key,row])=>[key,JSON.stringify(row)]))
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

async function loadCollection(key, isCurrent = () => true) {
  const snapshot = await getDocs(collection(db, key))
  const current = new Map(snapshot.docs.map(item => [item.id, item.data()]))
  if (isCurrent()) cache.set(key, snapshotOf(current))
  return current
}

export async function loadSchoolCollection(key, isCurrent) {
  return Array.from((await loadCollection(key, isCurrent)).values())
}

export async function loadSchoolData(isCurrent) {
  const result = {}
  const keys = ['school_students', 'school_classes', 'school_branding', 'school_academic_year']
  const collections = await Promise.all(keys.map(key => loadCollection(key, isCurrent)))
  collections.forEach((current, i)=>{
    const key = keys[i]
    if(key==='school_branding')result.branding=current.get('current')||{}
    else if(key==='school_academic_year')result.academicYear=current.get('current')?.value||''
    else result[key.slice(7)]=Array.from(current.values())
  })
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
      if (!old || old !== JSON.stringify(record)) {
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

    cache.set(key, snapshotOf(desired))
    return true
  })

  saveQueues.set(key, next)
  return next
}

// Counter is outside the student collection and is never deleted with a student.
async function assignStudentCodes(records, minimum, existing, isCurrent = () => true) {
  const refs = records.map(record => doc(db, 'school_students', String(record.id)))
  const counter = doc(db, 'school_metadata', 'student_sequence')
  const saved = await runTransaction(db, async tx => {
    const [sequence, ...current] = await Promise.all([tx.get(counter), ...refs.map(ref => tx.get(ref))])
    if (!isCurrent()) return []
    const start = Math.max(Number(sequence.data()?.last || 0), minimum)
    let last = start
    const result = current.map((snapshot, index) => {
      const live = snapshot.data()
      if (live?.studentCode || (existing && !live)) return live
      if (!Number.isSafeInteger(last) || last < 0 || last >= 999999999) throw Error('Invalid student sequence')
      const student = { ...(live || records[index]), studentCode: 'KEA-' + String(++last).padStart(6, '0') }
      tx.set(refs[index], student)
      return student
    })
    if (last > start) tx.set(counter, { last })
    return result
  })
  if (isCurrent()) {
    const known = cache.get('school_students')
    saved.forEach((student, index) => {
      const id = String(records[index].id)
      if (student) known?.set(id, JSON.stringify(student))
      else known?.delete(id)
    })
  }
  return saved
}

export async function assignStudentCode(record, minimum = 0) {
  const [saved] = await assignStudentCodes([record], minimum, false)
  return saved
}

export async function assignMissingStudentCodes(students, minimum, isCurrent) {
  const missing = students.filter(student => !student.studentCode)
  if (!missing.length) return students
  const updated = new Map()
  for (let start = 0; start < missing.length && isCurrent(); start += 100) {
    const chunk = missing.slice(start, start + 100)
    const saved = await assignStudentCodes(chunk, minimum, true, isCurrent)
    saved.forEach((student, index) => updated.set(chunk[index].id, student))
  }
  return students.map(student => updated.has(student.id) ? updated.get(student.id) : student).filter(Boolean)
}

export async function freshAttendance(){
  const rows = await getDocs(collection(db,'school_attendance'))
  cache.set('school_attendance',new Map(rows.docs.map(d=>[d.id,JSON.stringify(d.data())])))
  return rows.docs.map(d=>d.data())
}

// Pair every promotion decision with its student change in the same transaction.
export async function saveDecisions(pairs,confirmed){
  await Promise.all([...saveQueues.values()])
  for(let start=0;start<pairs.length;start+=100){
    const chunk=pairs.slice(start,start+100)
    const saved=await runTransaction(db,async tx=>{
      const refs=chunk.map(({entry})=>doc(db,'school_students',String(entry.studentId)))
      const before=await Promise.all(refs.map(ref=>tx.get(ref)))
      return chunk.map(({student,entry},i)=>{
        const live=before[i].data()
        if(!live||live.className!==entry.fromClass||live.promotionHistory?.some(p=>p.fromYear===entry.fromYear&&p.toYear===entry.toYear))
          throw Error('Student class or promotion history changed. Reload and check the student record.')
        const changes={status:student.status,academicYear:student.academicYear,promotionHistory:[...(live.promotionHistory||[]),entry]}
        if(student.className!==entry.fromClass)Object.assign(changes,{className:student.className,section:student.section})
        tx.update(refs[i],changes)
        tx.set(doc(db,'school_promotions',entry.id),entry)
        return {student:{...live,...changes},entry}
      })
    })
    for(const {student,entry} of saved){
      cache.get('school_students')?.set(String(student.id),JSON.stringify(student))
      cache.get('school_promotions')?.set(entry.id,JSON.stringify(entry))
    }
    confirmed(saved)
  }
}
