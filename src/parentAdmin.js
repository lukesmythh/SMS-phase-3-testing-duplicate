import { createAccount } from './teachers.js'
import { listParentAccounts, publishParentViews, saveParentAccount } from './parentData.js'
import './parentPortal.css'

export async function mountParentAdmin(root, students, classes) {
  root.innerHTML = `
    <p>Verify the guardian and student links before enabling access. Publish again after attendance, fees, calendar, homework or timetable changes.</p>
    <div class="parent-admin-actions"><button class="primary-btn" id="newParent">Add parent</button></div>
    <p role="status">Loading parent accounts…</p>
    <form class="parent-admin-form" hidden>
      <label>Parent name <input name="name" maxlength="100" required></label>
      <label>Email <input name="email" type="email" maxlength="254" autocomplete="off" required></label>
      <fieldset id="parentAccountSetup"><legend>Parent Firebase login</legend>
        <label>Existing Firebase UID <input name="uid" maxlength="128" autocomplete="off"></label>
        <p>Leave UID blank to create a login with the temporary password below.</p>
        <label>Temporary password <input name="password" type="password" minlength="8" autocomplete="new-password"></label>
      </fieldset>
      <label>Find student by name, ID or class <input type="search" name="childSearch"></label>
      <label>Student <select name="child"></select></label>
      <button class="edit-btn" type="button" id="linkParentChild">Link selected student</button>
      <div id="linkedParentChildren"></div>
      <label><input type="checkbox" name="active" checked> Enable parent access</label>
      <div class="parent-admin-actions">
        <button class="primary-btn" type="submit">Save parent</button>
        <button class="edit-btn" id="cancelParentEdit" type="button">Cancel</button>
      </div>
    </form>
    <div id="parentAccounts" class="parent-scroll"></div>`
  const select = sel => root.querySelector(sel)
  const form = select('form'), status = select('[role=status]'), results = select('#parentAccounts')
  const fields = form.elements, setup = select('#parentAccountSetup')
  const roster = new Map(students.map(student => [String(student.id),student]))
  let profiles = [], linked = new Set(), editing = null
  const label = id => {
    const student = roster.get(id)
    return student ? [student.name,student.studentCode,student.className,student.section].filter(Boolean).join(' · ') : 'Unavailable student'
  }
  function renderLinks() {
    const search = fields.childSearch.value.trim().toLowerCase()
    const available = [...roster.keys()].filter(id => !linked.has(id) && label(id).toLowerCase().includes(search))
    fields.child.replaceChildren(new Option('Select student',''),...available.slice(0,60).map(id => new Option(label(id),id)))
    const list = select('#linkedParentChildren')
    list.replaceChildren()
    for (const id of linked) {
      const p = document.createElement('p'), remove = document.createElement('button')
      remove.type = 'button'; remove.className = 'edit-btn'; remove.textContent = 'Remove'
      remove.onclick = () => { linked.delete(id); renderLinks() }
      p.append(label(id)+' ',remove)
      list.append(p)
    }
    if (!linked.size) list.textContent = 'No children linked yet.'
  }
  function open(profile = null) {
    editing = profile
    form.reset()
    fields.name.value = profile?.name ?? ''
    fields.email.value = profile?.email ?? ''
    fields.email.readOnly = Boolean(profile)
    fields.active.checked = profile?.active ?? true
    setup.hidden = setup.disabled = Boolean(profile)
    linked = new Set(profile?.childIds || [])
    form.hidden = false
    renderLinks()
    fields.name.focus()
  }
  function renderAccounts() {
    results.innerHTML = '<table><thead><tr><th>Parent</th><th>Children</th><th>Status</th><th>Actions</th></tr></thead><tbody></tbody></table>'
    const tbody = results.querySelector('tbody')
    for (const profile of profiles) {
      const row = tbody.insertRow()
      row.insertCell().textContent = profile.name + ' · ' + profile.email
      row.insertCell().textContent = (profile.childIds || []).map(label).join(', ')
      row.insertCell().textContent = profile.active ? 'Active' : 'Inactive'
      const actions = row.insertCell(), edit = document.createElement('button'), publish = document.createElement('button')
      edit.type = publish.type = 'button'
      edit.className = publish.className = 'edit-btn'
      edit.textContent = 'Edit'; publish.textContent = 'Publish updates'
      edit.onclick = () => open(profile)
      publish.onclick = () => busy(async () => {
        await publishParentViews(profile.childIds || [], classes)
        return 'Published attendance, fees, school updates, homework and timetable.'
      }, 'Publishing parent updates…')
      publish.disabled = !profile.active || !profile.childIds?.length
      actions.append(edit,' ',publish)
    }
    if (!profiles.length) tbody.insertRow().insertCell().textContent = 'No parent accounts yet.'
  }
  async function busy(action, message) {
    root.inert = true
    status.textContent = message
    try { status.textContent = await action() }
    catch (error) { console.error(error); status.textContent = error.message || 'Could not save. Try again.' }
    finally { root.inert = false }
  }
  select('#newParent').onclick = () => open()
  select('#cancelParentEdit').onclick = () => { form.hidden = true }
  fields.childSearch.oninput = renderLinks
  select('#linkParentChild').onclick = () => {
    if (!fields.child.value) return
    if (linked.size >= 20) { status.textContent = 'Link up to 20 children per parent account.'; return }
    linked.add(fields.child.value)
    renderLinks()
  }
  form.onsubmit = event => {
    event.preventDefault()
    busy(async () => {
      const name = fields.name.value.trim()
      const email = fields.email.value.trim()
      const active = fields.active.checked
      if (!name || (active && !linked.size)) throw Error('Enter a name and link at least one student for active access.')
      if (active && [...linked].some(id => !roster.has(id))) throw Error('Remove unavailable students before enabling access.')
      let uid = editing?.uid || fields.uid.value.trim()
      if (uid.includes('/') || uid === '.' || uid === '..') throw Error('Enter a valid Firebase UID.')
      if (!uid) {
        if (fields.password.value.length < 8) throw Error('Enter an existing UID or a temporary password of at least eight characters.')
        uid = await createAccount(email, fields.password.value)
        fields.uid.value = uid
        fields.password.value = ''
      }
      await saveParentAccount(uid, { name,email,active,childIds:[...linked] }, editing?.version)
      form.hidden = true
      profiles = await listParentAccounts()
      renderAccounts()
      return 'Parent account saved. Choose Publish updates to share current information.'
    }, 'Saving parent account…')
  }
  await busy(async () => {
    profiles = await listParentAccounts()
    renderAccounts()
    return ''
  }, 'Loading parent accounts…')
}
