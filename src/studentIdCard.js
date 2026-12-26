import './studentIdCard.css'

const e = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch])
export const bloodGroups = ['A+','A-','B+','B-','AB+','AB-','O+','O-']

export function cardMarkup(student, branding, photo = '') {
  const logo = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(branding.logo || '')
    ? branding.logo : '/school-logo.png'
  const dob = student.dob || student.dateOfBirth || ''
  const date = /^\d{4}-\d\d-\d\d$/.test(dob) ? dob.split('-').reverse().join('/') : dob
  const rows = [
    ['Student ID', student.studentCode], ['Student Name', student.name],
    ['Guardian’s Name', student.guardian || student.fatherName || student.motherName],
    ['Class', [student.className,student.section].filter(Boolean).join(' / ')],
    ['D.O.B.', date], ['Blood Group', student.bloodGroup], ['Contact No.', student.phone || student.mobile]
  ]
  return `<article class="id-card">
    <header><div class="crest"><img src="${e(logo)}" alt="School logo"></div>
      <div class="registration"><span>Estd. 2014</span><span>Govt. Regd. No. ${e(branding.registration || 'SO221587')}</span></div>
      <h1>${e(branding.schoolName || 'Kids Enlighten Academy')}</h1>
      <p>DISE No. ${e(branding.udise || '19220617104')}</p>
    </header>
    <div class="photo">${photo ? `<img src="${e(photo)}" alt="Student photo">` : '<span>Student photo</span>'}</div>
    <dl>${rows.map(([label,value]) => `<div><dt>${label}</dt><dd>${e(value || '—')}</dd></div>`).join('')}</dl>
    <footer>${branding.address ? e(branding.address) : 'Gangutia Tea Estate<br>P.O. Kalchini, Dist. Alipurduar (W.B.)<br>PIN 735 217'}</footer>
  </article>`
}

const printStyles = `
*{box-sizing:border-box}
body{margin:12px;background:#edf1f6;font:8pt Arial,sans-serif;color:#15233b}
.id-card{width:54mm;min-height:86mm;margin:auto;background:#fff;display:flex;flex-direction:column;overflow:hidden;border:.33mm solid #6b4152;border-radius:2.1mm;break-inside:avoid;print-color-adjust:exact;-webkit-print-color-adjust:exact}
header,footer{background:#502a43;color:#f5d164;text-align:center}
.crest{background:#e3b940;border-radius:0 0 48% 48% / 0 0 45% 45%;height:16mm;display:grid;place-items:center}
.crest img{width:13mm;height:13mm;object-fit:contain}
.registration{display:flex;justify-content:space-between;gap:1mm;padding:1.15mm 1.5mm 0;font-size:5.1pt}
h1{margin:1mm 1mm .5mm;font-size:9.2pt;font-weight:900;text-transform:uppercase;line-height:1.06;color:#fff}
header p{margin:.7mm 0 1.3mm;font-size:6pt;font-weight:700}
.photo{width:13mm;height:16mm;margin:2mm auto 1mm;border:.35mm solid #6b4152;border-radius:1.15mm;overflow:hidden;display:grid;place-items:center;font-size:5pt;color:#665c64}
.photo img{width:100%;height:100%;object-fit:cover}
dl{margin:0 1.75mm 1.4mm;display:grid;gap:.7mm;font-size:6.05pt;line-height:1.17}
dl div{display:grid;grid-template-columns:17mm 1fr;gap:.7mm;align-items:end;min-height:2.55mm}
dt{font-weight:700}dd{margin:0;border-bottom:.16mm solid #b6aeb2;overflow-wrap:anywhere}
dl div:first-child dd{font-weight:800;letter-spacing:.13mm}
footer{margin-top:auto;padding:1.2mm;border-top:.46mm solid #e3b940;font-size:6.25pt;font-weight:bold;line-height:1.18;text-transform:uppercase;overflow-wrap:anywhere}
@page{size:A4 portrait;margin:12mm}
@media print{body{margin:0;background:white}.id-card{margin:0}}
`

export function openStudentIdCard(student, branding, owner) {
  const dialog = document.createElement('dialog')
  dialog.className = 'student-id-dialog'
  dialog.setAttribute('aria-labelledby','idCardPreviewTitle')
  dialog.innerHTML = `<header><h2 id="idCardPreviewTitle">Student ID card</h2>
    <button type="button" class="edit-btn" data-close-id>Close</button></header>
    <label>Student photo (optional) <input type="file" accept="image/png,image/jpeg,image/webp"></label>
    <div class="id-card-controls"><button type="button" class="primary-btn" disabled>Print / Save as PDF</button></div>
    <p role="status">Use 100% scale for the card’s print size. Photos selected here are used for this print only.</p>
    <iframe title="Student ID card preview" sandbox="allow-same-origin allow-modals"></iframe>`
  const photo = dialog.querySelector('input'), frame = dialog.querySelector('iframe')
  const print = dialog.querySelector('.id-card-controls button'), status = dialog.querySelector('[role=status]')
  const observer = new MutationObserver(() => { if (!owner.isConnected) dialog.close() })
  let photoURL = '', generation = 0
  function preview() {
    print.disabled = true
    frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><title>Student ID card</title><style>'+printStyles+
      '</style></head><body>'+cardMarkup(student, branding, photoURL)+'</body></html>'
  }
  photo.onchange = () => {
    const file = photo.files[0]
    if (file && (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 10000000)) {
      status.textContent = 'Choose a PNG, JPG or WebP image under 10 MB.'
      photo.value = ''
      return
    }
    if (photoURL) URL.revokeObjectURL(photoURL)
    photoURL = file ? URL.createObjectURL(file) : ''
    generation++
    preview()
  }
  frame.onload = async () => {
    const stamp = generation
    const images = Array.from(frame.contentDocument?.images || [])
    if (!images.length) return
    await Promise.all(images.map(image => image.decode().catch(() => { image.replaceWith('Image unavailable') })))
    if (stamp === generation && dialog.open) print.disabled = false
  }
  print.onclick = () => { frame.contentWindow.focus(); frame.contentWindow.print() }
  dialog.querySelector('[data-close-id]').onclick = () => dialog.close()
  dialog.onclose = () => { if (photoURL) URL.revokeObjectURL(photoURL); observer.disconnect(); dialog.remove() }
  document.body.append(dialog)
  dialog.showModal()
  observer.observe(document.querySelector('#app'),{childList:true,subtree:true})
  preview()
}
