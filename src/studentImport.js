import ExcelJS from 'exceljs'
export const fields = ['name','roll','className','gender','dob','guardian','phone','address','motherName']
export const headers = ['Student Name','Roll Number','Class','Gender','Date of Birth','Guardian Name','Phone Number','Address',"Mother's Name"]
export function parseCSV(text) {
  const rows=[]; let row=[], cell='', quoted=false
  text=text.replace(/^\uFEFF/,'')
  for(let i=0;i<text.length;i++) { const c=text[i]; if(c==='"') { if(quoted && text[i+1]==='"'){cell+='"';i++} else if(quoted || !cell) quoted=!quoted; else throw Error('Invalid CSV quotation') } else if(!quoted && (c===',' || c==='\n' || c==='\r')) { row.push(cell);cell=''; if(c!==','){rows.push(row);row=[];if(c==='\r'&&text[i+1]==='\n')i++} } else cell+=c }
  if(quoted) throw Error('Unclosed CSV quotation'); row.push(cell);rows.push(row);return rows
}
export async function readStudents(file) {
  if(file.size>5*1024*1024) throw Error('File must be under 5 MB.')
  let rows=[]
  if(/\.csv$/i.test(file.name)) rows=parseCSV(await file.text())
  else if(/\.xlsx$/i.test(file.name)) { const book=new ExcelJS.Workbook();await book.xlsx.load(await file.arrayBuffer());const sheet=book.worksheets[0];if(!sheet)throw Error('No worksheet found');if(sheet.rowCount>1001)throw Error('Maximum 1000 students per import');sheet.eachRow({includeEmpty:true},r=>rows.push(Array.from({length:headers.length},(_,i)=>{const c=r.getCell(i+1);return c.value instanceof Date?c.value.toISOString().slice(0,10):c.text}))) }
  else throw Error('Choose an XLSX or CSV file.')
  const first=rows.shift()||[];const expectedHeaders = String(first[headers.length - 1] ?? '').trim() ? headers : headers.slice(0, -1)
  if(expectedHeaders.some((h,i)=>String(first[i]||'').trim().toLowerCase()!==h.toLowerCase()))throw Error('Use the downloaded template with its original column headings.')
  const records=rows.map((r,i)=>({row:i+2,record:Object.fromEntries(fields.map((f,j)=>[f,String(r[j]??'').trim()]))})).filter(x=>Object.values(x.record).some(Boolean));if(!records.length||records.length>1000)throw Error('Import 1–1000 student rows at a time.');return records
}
export function validateStudents(rows,students,classes){const norm=x=>String(x??'').trim().toLowerCase();const key=r=>JSON.stringify([norm(r.className),norm(r.roll)]);const seen=new Set(students.map(key));return rows.map(({row,record:r})=>{const errors=[];const cls=classes.find(c=>norm(c.name)===norm(r.className));if(cls)r.className=cls.name;else errors.push('Unknown class');if(r.motherName?.length>120)errors.push("Mother's name must be 120 characters or fewer");if(!r.name||!r.roll)errors.push('Name and roll required');const gender=['Male','Female','Other'].find(g=>norm(g)===norm(r.gender));if(gender)r.gender=gender;else errors.push('Invalid gender');if(r.dob&&(!/^\d{4}-\d{2}-\d{2}$/.test(r.dob)||Number.isNaN(Date.parse(r.dob))||new Date(r.dob).toISOString().slice(0,10)!==r.dob))errors.push('Use YYYY-MM-DD for DOB');if(seen.has(key(r)))errors.push('Duplicate class and roll');if(!errors.length)seen.add(key(r));return {row,record:r,errors}})}
export async function downloadTemplate(){const book=new ExcelJS.Workbook();const sheet=book.addWorksheet('Students');sheet.addRow(headers);sheet.columns.forEach(c=>{c.width=23;c.numFmt='@'});sheet.getRow(1).font={bold:true};const blob=new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='KEA-student-template.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
