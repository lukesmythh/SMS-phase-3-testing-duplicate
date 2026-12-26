import { readParentAccount, readParentViews } from './parentData.js'
import { inr, monthName } from './feeLedger.js'
import { logoutUser } from './auth.js'
import './parentPortal.css'

const e = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch])
const tabNames = ['Attendance', 'Fees', 'School Updates', 'Homework', 'Timetable']
const days = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
const table = (head, rows, empty) => rows.length ?
  `<div class="parent-scroll"><table><thead><tr>${head.map(label => `<th scope="col">${e(label)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(row => `<tr>${row.map(value => `<td>${e(value)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` :
  `<p>${e(empty)}</p>`

export function parentSection(view, tab) {
  if (tab === 'Attendance') {
    const counts = ['Present','Absent','Late'].map(status => status + ' ' + view.attendance.filter(row => row.status === status).length)
    return `<p>Last 90 days as of publication · ${counts.join(' · ')}</p>` +
      table(['Date','Status'], view.attendance.map(row => [row.date,row.status]), 'No attendance recorded for this period.')
  }
  if (tab === 'Fees') {
    const { session, months, legacy, receipts } = view.fees
    const balance = months.reduce((sum,row) => sum + row.balance,0)
    return `<h3>Fee session ${e(session)}</h3>` +
      (months.length ? `<p>Session balance <strong>${e(inr(balance))}</strong></p>` +
       table(['Month','Charges','Paid','Balance'], months.map(row => [monthName(row.month),inr(row.charges),inr(row.paid),inr(row.balance)]), '') :
       table(['Fee total','Paid','Remaining'], legacy.map(row => [inr(row.total * 100),inr(row.paid * 100),inr((row.total-row.paid)*100)]), 'No fee card has been published for this session.')) +
      '<h3>Payment history</h3>' +
      table(['Date','Receipt number','Amount','Type'],receipts.map(row => [row.date,row.number,inr(row.amount),row.useCredit?'Advance applied':'Payment']), 'No receipts for this session.')
  }
  if (tab === 'School Updates') return table(['Date','Type','Update'],view.updates.map(row => [row.date,row.kind,row.title]),'No upcoming school updates.')
  if (tab === 'Homework') return table(['Due','Subject','Assignment'],view.homework.map(row => [row.date,row.subject,row.details]),'No open homework has been published.')
  const periods = [...view.timetable].sort((a,b) => days.indexOf(a.day)-days.indexOf(b.day) || a.start.localeCompare(b.start))
  return table(['Day','Time','Subject'],periods.map(row => [row.day,row.start+' – '+row.end,row.subject]),'No timetable has been published.')
}

export async function mountParentPortal(root, uid) {
  root.className = 'parent-portal'
  root.innerHTML = `<header class="parent-header"><div><img src="/school-logo.png" alt=""><div><small>Kids Enlighten Academy</small><h1>Parent Portal</h1></div></div>
    <button class="edit-btn" id="parentLogout">Sign out</button></header>
    <main><p id="parentStatus" role="status">Loading your children…</p>
    <section class="parent-panel" hidden>
      <div class="parent-selector"><label for="parentChild">Child</label><select id="parentChild"></select>
      <button class="edit-btn" id="refreshParent">Refresh</button></div>
      <p id="parentPublished"></p>
      <nav aria-label="Parent portal sections">${tabNames.map(name => `<button type="button" class="edit-btn" data-parent-tab="${name}">${name}</button>`).join('')}</nav>
      <section id="parentContent"></section>
    </section></main>`
  const status = root.querySelector('#parentStatus'), panel = root.querySelector('.parent-panel')
  const child = root.querySelector('#parentChild'), refresh = root.querySelector('#refreshParent')
  let views = [], activeTab = 'Attendance'
  root.querySelector('#parentLogout').onclick = () => logoutUser().catch(() => { status.hidden=false;status.textContent='Could not sign out. Try again.' })
  function render() {
    const buttons = root.querySelectorAll('[data-parent-tab]')
    for (const button of buttons) button.setAttribute('aria-pressed', button.dataset.parentTab === activeTab)
    const view = views.find(row => row.id === child.value)?.data
    panel.querySelector('#parentPublished').textContent = view ? 'Published '+new Date(view.publishedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}) : ''
    panel.querySelector('#parentContent').innerHTML = `<h2>${e(activeTab)}</h2>` +
      (view ? parentSection(view, activeTab) : '<p>The school has not published this child’s information yet.</p>')
  }
  async function load() {
    refresh.disabled = true
    panel.hidden = true
    status.hidden = false
    status.textContent = 'Checking your linked children…'
    try {
      const profile = await readParentAccount(uid)
      if (!root.isConnected) return
      if (!profile?.active) { status.textContent = 'Parent access is inactive. Contact the school office.'; return }
      const results = await Promise.allSettled(profile.childIds.map(id => readParentViews([id])))
      if (!root.isConnected) return
      views = results.flatMap(result => result.status === 'fulfilled' ? result.value : [])
      if (!views.length) {
        status.textContent = 'No linked children could be loaded. Try again or contact the school office.'
        status.append(' ', refresh.cloneNode(true))
        const retry = status.lastElementChild
        retry.removeAttribute('id')
        retry.disabled = false
        retry.onclick = load
        return
      }
      const selection = child.value
      child.replaceChildren(...views.map((row,index) => new Option(row.data ?
        row.data.name + ' · ' + [row.data.className,row.data.section].filter(Boolean).join(' / ') : 'Linked child '+(index+1),row.id)))
      if (views.some(row => row.id === selection)) child.value = selection
      status.hidden = results.every(result => result.status === 'fulfilled')
      if (!status.hidden) status.textContent = 'Some linked children could not be loaded.'
      panel.hidden = false
      render()
    } catch (error) {
      console.error(error)
      status.textContent = 'Parent information could not be loaded. Refresh this page to try again.'
    } finally { refresh.disabled = false }
  }
  child.onchange = render
  refresh.onclick = load
  root.querySelector('nav').onclick = event => {
    const button = event.target.closest('[data-parent-tab]')
    if (!button) return
    activeTab = button.dataset.parentTab
    render()
  }
  await load()
}
