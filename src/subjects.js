export const subjectKey = name => String(name ?? '').trim().toLowerCase()

export function uniqueSubjects(names) {
  const subjects = new Map()
  for (const name of names) {
    const key = subjectKey(name)
    if (key && !subjects.has(key)) subjects.set(key, String(name).trim())
  }
  return Array.from(subjects.values())
}

export function classSubjects(classes, className) {
  return uniqueSubjects(classes.filter(item => item.name === className)
    .flatMap(item => Array.isArray(item.subjects) ? item.subjects : []))
}
