import { collection, doc, getDocsFromServer, runTransaction, Timestamp } from 'firebase/firestore'
import { db } from './firebase.js'

const feeCollections = {
  school_fee_schedules: 'className',
  school_fee_ledgers: 'studentId',
  school_fee_receipts: 'number'
}

function serialize(collectionName, data) {
  if (collectionName !== 'school_fee_receipts' || !data.createdAt) return data
  return { ...data, createdAt: data.createdAt.toJSON() }
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
  }
  return value
}

const same = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right))

export async function downloadFeeBackup() {
  const snapshots = await Promise.all(Object.keys(feeCollections).map(async name => {
    const snapshot = await getDocsFromServer(collection(db, name))
    return [name, snapshot.docs.map(item => ({ id: item.id, data: serialize(name, item.data()) }))]
  }))
  return Object.fromEntries(snapshots)
}

export function validateFeeBackup(backup) {
  const invalid = () => new Error('The backup contains invalid fee records.')
  if (!backup || Object.keys(backup).length !== Object.keys(feeCollections).length) throw invalid()
  return Object.entries(feeCollections).flatMap(([name, key]) => {
    const rows = backup[name]
    if (!Array.isArray(rows)) throw invalid()
    const ids = new Set()
    return rows.map(row => {
      const { id, data } = row || {}
      if (typeof id !== 'string' || !data || typeof data.session !== 'string' ||
          typeof data[key] !== 'string' || !data[key] ||
          id !== data.session + '_' + encodeURIComponent(data[key]) ||
          !/^\d{4}$/.test(data.session) || ids.has(id)) throw invalid()
      ids.add(id)
      const record = { ...data }
      if (name === 'school_fee_receipts' && record.createdAt != null) {
        const { seconds, nanoseconds } = record.createdAt
        if (!Number.isInteger(seconds) || !Number.isInteger(nanoseconds)) throw invalid()
        record.createdAt = new Timestamp(seconds, nanoseconds)
      }
      return { name, id, record }
    })
  })
}

export async function restoreFeeBackup(records) {
  const current = await downloadFeeBackup()
  const expected = new Map(records.map(({ name, id, record }) => [name + '/' + id, serialize(name, record)]))
  const conflict = new Error('Current fee records differ from this backup. Fee restore requires an empty database or records that already match the backup.')
  for (const [name, rows] of Object.entries(current)) {
    if (rows.some(({ id, data }) => !same(data, expected.get(name + '/' + id)))) throw conflict
  }

  const existing = new Set(Object.entries(current).flatMap(([name, rows]) => rows.map(({ id }) => name + '/' + id)))
  const missing = records.filter(({ name, id }) => !existing.has(name + '/' + id))
  for (let start = 0; start < missing.length; start += 100) {
    const group = missing.slice(start, start + 100)
    await runTransaction(db, async tx => {
      const refs = group.map(({ name, id }) => doc(db, name, id))
      const snapshots = await Promise.all(refs.map(ref => tx.get(ref)))
      snapshots.forEach((snapshot, index) => {
        const { name, record } = group[index]
        if (!snapshot.exists()) tx.set(refs[index], record)
        else if (!same(serialize(name, snapshot.data()), serialize(name, record))) throw conflict
      })
    })
  }
}
