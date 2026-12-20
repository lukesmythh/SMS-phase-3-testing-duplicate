(()=>{
 const standalone=matchMedia('(display-mode: standalone)')
 const installed=()=>standalone.matches||navigator.standalone===true
 const app=document.getElementById('app')
 let promptEvent=null,finished=false
 const button=document.createElement('button')
 button.type='button'
 button.id='kea-install'
 button.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="1.8" fill="none" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 14v6h16v-6"/></svg> Install app'
 const box=document.createElement('dialog')
 box.id='kea-help'
 box.setAttribute('aria-labelledby','kea-title')
 box.innerHTML='<img src="/kea-192.png" width="56" height="56" alt=""><h2 id="kea-title">Install KEA SMS</h2><p></p><small>You need an internet connection to view or save school records.</small><form method="dialog"><button>Close</button></form>'
 document.body.append(box)
 function mount(){
  if(finished||installed()){button.remove();return}
  const host=app.querySelector('.login-card:has(#loginForm) .secure-note, #staff.portal .portalCredit, .main > footer')
  if(host&&button.parentElement!==host)host.prepend(button)
 }
 new MutationObserver(mount).observe(app,{childList:true,subtree:true})
 mount()
 standalone.addEventListener?.('change',mount)
 window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();promptEvent=event;mount()
 })
 window.addEventListener('appinstalled',()=>{finished=true;button.remove();box.close()})
 button.onclick=async()=>{
  if(promptEvent){
   const event=promptEvent
   promptEvent=null
   try{await event.prompt();await event.userChoice;return}catch{}
  }
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
  box.querySelector('p').textContent=window.self!==window.top?
   'Open the deployed site in its own browser tab to install it.':
   ios?'Open this site in Safari. Tap Share, then Add to Home Screen. Enable Open as Web App if shown, then tap Add.':
   'Open the browser menu and choose Install app or Add to Home screen if available. On a Chromebook, look for the install icon in the address bar. If already installed, open KEA SMS from your apps.'
  box.showModal()
 }
 const notice=document.createElement('div')
 notice.id='kea-offline';notice.setAttribute('role','status')
 notice.textContent='Offline · Reconnect and check saved records before submitting again.'
 document.body.prepend(notice)
 function connection(){notice.hidden=navigator.onLine}
 addEventListener('online',connection);addEventListener('offline',connection);connection()
 if('serviceWorker' in navigator && window.isSecureContext && self===top){
  navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).then(reg=>{
   let requested=false
   const update=document.createElement('button')
   update.textContent='Update app'
   update.style.cssText='position:fixed;bottom:90px;right:12px;z-index:60;background:#172f51;color:white;border:0;padding:12px;border-radius:8px'
   update.onclick=()=>{
    if(!confirm('Save any unfinished work first. Reload this tab to update the app?'))return
    requested=true
    if(reg.waiting)reg.waiting.postMessage('KEA_UPDATE')
    else location.reload()
   }
   navigator.serviceWorker.addEventListener('controllerchange',()=>{
    update.remove()
    if(requested)location.reload()
   })
   const check=()=>{if(reg.waiting&&navigator.serviceWorker.controller)document.body.append(update)}
   const watch=()=>reg.installing?.addEventListener('statechange',check)
   check();watch();reg.addEventListener('updatefound',watch)
  }).catch(e=>console.warn('KEA offline page unavailable',e))
 }
})()
