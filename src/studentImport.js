
const baseFields = ['name', 'roll', 'className', 'gender', 'dob']
const baseHeaders = ['Student Name', 'Roll Number', 'Class', 'Gender', 'Date of Birth']
export const fields = [...baseFields, 'fatherName', 'motherName', 'guardian', 'phone', 'address', 'section']
export const headers = [...baseHeaders, "Father's Name", "Mother's Name", 'Guardian Name', 'Phone Number', 'Address', 'Section']
const legacyHeaders = [...baseHeaders, 'Guardian Name', 'Phone Number', 'Address', "Mother's Name"]
const legacyFields = [...baseFields, 'fatherName', 'phone', 'address', 'motherName']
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
  else if(/\.xlsx$/i.test(file.name)) { const {default:ExcelJS}=await import('exceljs');const book=new ExcelJS.Workbook();await book.xlsx.load(await file.arrayBuffer());const sheet=book.worksheets[0];if(!sheet)throw Error('No worksheet found');if(sheet.rowCount>1001)throw Error('Maximum 1000 students per import');sheet.eachRow({includeEmpty:true},r=>rows.push(Array.from({length:headers.length},(_,i)=>{const c=r.getCell(i+1);return c.value instanceof Date?c.value.toISOString().slice(0,10):c.text}))) }
  else throw Error('Choose an XLSX or CSV file.')
  const headerRow = (rows.shift() ?? []).map(value => String(value ?? '').trim().toLowerCase())
  while (headerRow.at(-1) === '') headerRow.pop()
  const format = [
    [headers, fields],
    [headers.slice(0,-1), fields.slice(0,-1)],
    [legacyHeaders, legacyFields],
    [legacyHeaders.slice(0, -1), legacyFields.slice(0, -1)]
  ].find(([labels]) => labels.length === headerRow.length &&
    labels.every((label, index) => label.toLowerCase() === headerRow[index]))
  if (!format) throw Error('Use the downloaded template with its original column headings.')
  const [, importFields] = format
  const records = rows.map((row, index) => ({
    row: index + 2,
    record: {
      fatherName: '', motherName: '', guardian: '',
      ...Object.fromEntries(importFields.map((field, column) => [field, String(row[column] ?? '').trim()]))
    }
  })).filter(item => Object.values(item.record).some(Boolean))
  if (!records.length || records.length > 1000) throw Error('Import 1–1000 student rows at a time.')
  return records
}
export function validateStudents(rows,students,classes){const norm=x=>String(x??'').trim().toLowerCase();const key=r=>JSON.stringify([norm(r.className),norm(r.roll)]);const seen=new Set(students.map(key));return rows.map(({row,record:r})=>{const errors=[];const cls=classes.find(c=>norm(c.name)===norm(r.className));if(cls){
  r.className=cls.name
  const match=classes.find(c=>norm(c.name)===norm(r.className)&&norm(c.section)===norm(r.section))
  if(norm(r.section)&&!match)errors.push('Unknown section for this class')
  else r.section=match?.section||''
 }else errors.push('Unknown class');if(r.motherName?.length>120)errors.push("Mother's name must be 120 characters or fewer");if(!r.name||!r.roll)errors.push('Name and roll required');const gender=['Male','Female','Other'].find(g=>norm(g)===norm(r.gender));if(gender)r.gender=gender;else errors.push('Invalid gender');if(r.dob&&(!/^\d{4}-\d{2}-\d{2}$/.test(r.dob)||Number.isNaN(Date.parse(r.dob))||new Date(r.dob).toISOString().slice(0,10)!==r.dob))errors.push('Use YYYY-MM-DD for DOB');if(seen.has(key(r)))errors.push('Duplicate class and roll');if(!errors.length)seen.add(key(r));return {row,record:r,errors}})}
export async function downloadTemplate(){const {default:ExcelJS}=await import('exceljs');const book=new ExcelJS.Workbook();const sheet=book.addWorksheet('Students');sheet.addRow(headers);sheet.columns.forEach(c=>{c.width=23;c.numFmt='@'});sheet.getRow(1).font={bold:true};const blob=new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='KEA-student-template.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
