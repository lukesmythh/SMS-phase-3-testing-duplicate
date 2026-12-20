// Standalone, script-free report document. Keep the source form and its edits intact.
export function previewReport(owner,markup,css){
  const dialog=document.createElement('dialog')
  dialog.setAttribute('aria-label','Report card print preview')
  dialog.style.cssText='width:96vw;max-width:920px;height:94dvh;max-height:96vh;border:none;border-radius:12px;margin:auto;padding:0;background:#edf1f6'
  dialog.innerHTML=`<div style="display:flex;height:100%;flex-direction:column">
  <div style="padding:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:white">
   <button class="primary-btn" disabled>Print</button><button class="primary-btn" disabled>Download PDF</button>
   <button class="edit-btn" style="margin-left:auto">Close</button>
   <p role="status" style="width:100%;font-size:14px;color:#263952">Preparing A4 preview…</p>
  </div><iframe title="A4 report card" sandbox="allow-same-origin allow-modals" style="width:100%;flex:1;min-height:0;border:none"></iframe></div>`
  const [print,download,close]=dialog.querySelectorAll('button')
  const frame=dialog.querySelector('iframe'),status=dialog.querySelector('p')
  const rules='*{margin:0;padding:0;box-sizing:border-box}body{margin:0;background:white;font:10px Arial,sans-serif;color:#202938}'+css+`
   @page{size:A4 portrait;margin:8mm}
   .paper{width:193mm;margin:0 auto;print-color-adjust:exact;-webkit-print-color-adjust:exact}
   .paper :is(#examReportSheet,.sheet){width:100%;margin:0;min-height:278mm;overflow-wrap:anywhere}
   .paper .legacy-report-heading h2{font-size:36px}
   .paper tr,.paper .sign,.paper .legacy-report-signatures{break-inside:avoid}
   .paper .table-scroll{overflow:visible}
   .paper table{max-width:100%}
   @media print{body .paper{zoom:var(--fit,1)!important}}
  `
  const observer=new MutationObserver(()=>{if(!owner.isConnected)dialog.close()})
  const resize=new ResizeObserver(()=>scale())
  function scale(){
    const paper=frame.contentDocument?.querySelector('.paper')
    if(paper)paper.style.zoom=Math.min(1,frame.clientWidth/(193*96/25.4))
  }
  dialog.onclose=()=>{resize.disconnect();observer.disconnect();dialog.remove()}
  close.onclick=()=>dialog.close()
  print.onclick=()=>{
    status.textContent='Choose a printer or Save as PDF in the print dialog. If it does not open, use Download PDF.'
    try{frame.contentWindow.focus();frame.contentWindow.print()}
    catch{status.textContent='Printing blocked. Try Download PDF or open the school site in a full browser tab.'}
  }
  frame.onload=async()=>{
    const doc=frame.contentDocument,paper=doc?.querySelector('.paper')
    if(!paper||!dialog.open)return
    await Promise.all([...doc.images].map(img=>img.decode().catch(()=>img.remove())))
    if(!dialog.open)return
    const factor=Math.min(1,Math.floor(1000*279*96/25.4/paper.offsetHeight)/1000)
    paper.style.setProperty('--fit',factor>=0.75?factor:1)
    scale();resize.observe(frame)
    print.disabled=download.disabled=false
    status.textContent=factor<0.75?'Long report. Use Print → Save as PDF for multiple pages.':'Check your report, then print or download an A4 PDF.'
    download.onclick=async()=>{
      if(factor<0.75){print.click();return}
      download.disabled=true
      status.textContent='Preparing PDF…'
      try{
        const file=await createPDF(paper,rules)
        if(!dialog.open)return
        const link=document.createElement('a')
        link.href=URL.createObjectURL(file)
        link.download='KEA-report-card.pdf'
        dialog.append(link);link.click();link.remove()
        setTimeout(()=>URL.revokeObjectURL(link.href),60000)
        status.textContent='Download requested. If no file appears, select Print → Save as PDF.'
      }catch(err){
        console.warn('PDF export unavailable',err)
        status.textContent='Direct download unavailable in this browser. Use Print → Save as PDF.'
      }finally{download.disabled=false}
    }
  }
  frame.srcdoc='<!doctype html><html><head><meta charset="utf-8"><title>Report card</title><style>'+rules+'</style></head><body><div class="paper">'+markup+'</div></body></html>'
  document.body.append(dialog);dialog.showModal()
  observer.observe(document.getElementById('app'),{childList:true,subtree:true})
}

async function createPDF(paper,rules){
  const copy=paper.cloneNode(true)
  copy.removeAttribute('style')
  const originals=paper.querySelectorAll('img')
  copy.querySelectorAll('img').forEach((item,i)=>{
    const img=originals[i],canvas=document.createElement('canvas')
    const scale=Math.min(1,1100/Math.max(img.naturalWidth,img.naturalHeight))
    canvas.width=Math.round(img.naturalWidth*scale);canvas.height=Math.round(img.naturalHeight*scale)
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
    item.src=canvas.toDataURL('image/png')
  })
  const style=document.createElement('style')
  style.textContent=rules+' .paper{font:10px Arial,sans-serif;color:#202938;background:white}'
  copy.prepend(style)
  const w=Math.ceil(193*96/25.4),h=Math.max(paper.offsetHeight,paper.scrollHeight)+3
  const xml=new XMLSerializer().serializeToString(copy)
  const img=new Image()
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w*2}" height="${h*2}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}">${xml}</foreignObject></svg>`)
  await img.decode()
  const canvas=document.createElement('canvas')
  canvas.width=w*2;canvas.height=h*2
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(img,0,0)
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data
  let ink=0
  for(let i=0;i<pixels.length;i+=16)if(pixels[i]<180)ink++
  if(ink<1000)throw Error('Empty image')
  const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.96))
  return wrapJPEG(jpeg,canvas.width,canvas.height)
}

// Single A4 page with embedded JPEG. Byte offsets include the binary stream.
export function wrapJPEG(jpeg,width,height){
  const parts=[],offsets=[0]
  let bytes=0
  function put(data){parts.push(data);bytes+=typeof data==='string'?data.length:data.size}
  function object(id,body){offsets.push(bytes);put(id+' 0 obj\n'+body+'\nendobj\n')}
  put('%PDF-1.4\n')
  object(1,'<< /Type /Catalog /Pages 2 0 R >>')
  object(2,'<< /Type /Pages /Count 1 /Kids [3 0 R] >>')
  object(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Card 4 0 R >> >> /Contents 5 0 R >>')
  offsets.push(bytes)
  put(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`)
  put(jpeg);put('\nendstream\nendobj\n')
  const k=Math.min(549/width,795/height),w=width*k,h=height*k
  const commands=`q ${w} 0 0 ${h} ${(595.28-w)/2} ${819-h} cm /Card Do Q\n`
  object(5,`<< /Length ${commands.length} >>\nstream\n${commands}endstream`)
  const start=bytes
  put('xref\n0 6\n0000000000 65535 f \n')
  for(const n of offsets.slice(1))put(String(n).padStart(10,'0')+' 00000 n \n')
  put('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n')
  return new Blob(parts,{type:'application/pdf'})
}
