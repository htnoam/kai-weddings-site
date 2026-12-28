/* Event settings (Noam only): which tabs the event shows, and the interface language (Guests always English).
   28/12/2026: every event; the compact iPhone-style window with two sections. Opens from "Edit event" on the events page
   and from "Tabs & language" in the event's own header (KaiLangDialog.open(slug, button, afterSave)). */
(function(){
 'use strict';
 if (window.KaiLangDialog) return;
 var I=function(d){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';};
 // [key, name, colour, icon, needs] – needs: what the event must have for the tab to be offered
 var MAIN=[['sched','לו״ז','#FF9500',I('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>'),'plan'],
  ['brief','שאלות / בריף טקס','#AF52DE',I('<path d="M5 5h14v11H9l-4 4z"/>'),'plan'],
  ['budget2','תקציב','#34C759',I('<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/>'),'budget'],
  ['tasks','משימות','#007AFF',I('<path d="M5 12l4 4 10-10"/>'),''],
  ['vendors','ספקים','#5856D6',I('<path d="M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18"/>'),'']];
 var MINE=[['sched2','לו״ז 2','#8E8E93',I('<path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M9 11h6M9 14.5h6"/>'),''],
  ['ebook','ספר האירוע','#8E8E93',I('<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/>'),''],
  ['budget','תקציב ישן','#C7C7CC',I('<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/>'),'budget']];
 var MODS={sched:'לו״ז',brief:'שאלות',budget:'תקציב',tasks:'משימות',vendors:'ספקים'};
 var dialog=document.createElement('dialog');dialog.className='kl-settings';dialog.dir='rtl';dialog.lang='he';dialog.setAttribute('aria-labelledby','kl-title');
 dialog.innerHTML='<form><header><div class="kl-hrow"><div><small id="kl-ev"></small><h2 id="kl-title">הגדרות האירוע</h2></div><button type="button" class="kl-close" aria-label="סגירה">✕</button></div>'+
  '<div class="kl-seg" id="kl-seg"><button type="button" class="on" data-p="tabs">לשוניות</button><button type="button" data-p="lang">שפה</button></div></header>'+
  '<div class="kl-body" id="kl-p-tabs"></div><div class="kl-body" id="kl-p-lang" hidden></div>'+
  '<footer><p class="kl-error" role="alert"></p><button class="kl-save" type="submit" disabled>שמירה</button></footer></form>';
 function attach(){document.body.appendChild(dialog);}
 if(document.body)attach();else document.addEventListener('DOMContentLoaded',attach);
 var snapshot=null,busy=false,dirty=false,request=0,slug='',opener=null,after=null,has={},main='en',per={},avail={};
 var $=function(id){return dialog.querySelector('#'+id);};
 function setDirty(){dirty=true;dialog.querySelector('.kl-save').disabled=false;dialog.querySelector('.kl-error').textContent='';}
 function close(){if(busy)return;if(dirty&&!window.confirm('לצאת בלי לשמור?'))return;dialog.close();if(opener)try{opener.focus();}catch(e){}}
 dialog.querySelector('.kl-close').onclick=close;dialog.addEventListener('cancel',function(e){e.preventDefault();close();});
 $('kl-seg').addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;[].forEach.call(this.children,function(x){x.classList.toggle('on',x===b);});$('kl-p-tabs').hidden=b.dataset.p!=='tabs';$('kl-p-lang').hidden=b.dataset.p!=='lang';});
 function row(t,on){return '<label class="kl-row'+(on?'':' off')+'"><span class="kl-ic" style="background:'+t[2]+'">'+t[3]+'</span><span class="kl-nm"><b>'+t[1]+'</b></span><span class="kl-sw"><input type="checkbox" name="tab-'+t[0]+'" aria-label="'+t[1]+'"'+(on?' checked':'')+'><i></i></span></label>';}
 function drawTabs(tabs){
  var isOn=function(k){return k==='budget'?(tabs.budget===undefined?tabs.budget2===false:tabs.budget!==false):k==='vendors'?!!has.vendors&&tabs.vendors!==false:k==='tasks'?!!has.tasks&&tabs.tasks!==false:tabs[k]!==false;};
  var ok=function(t){return !t[4]||has[t[4]];};
  $('kl-p-tabs').innerHTML='<p class="kl-cap">מה האירוע הזה מציג. כיבוי מסתיר בלבד, לא מוחק.</p>'+
   '<div class="kl-card">'+MAIN.filter(ok).map(function(t){return row(t,isOn(t[0]));}).join('')+'</div>'+
   '<p class="kl-cap">רק אצלך</p><div class="kl-card">'+MINE.filter(ok).map(function(t){return row(t,isOn(t[0]));}).join('')+'</div>'+
   '<div class="kl-card"><div class="kl-row"><span class="kl-ic" style="background:#1C1C1E">'+I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/>')+'</span><span class="kl-nm"><b>אורחים</b></span><span class="kl-lock">תמיד מוצג</span></div></div>';
 }
 function pick(name,v,opts){return '<div class="kl-pick" data-n="'+name+'">'+opts.map(function(o){return '<button type="button" data-v="'+o[0]+'" class="'+(v===o[0]?'on':'')+'">'+o[1]+'</button>';}).join('')+'</div>';}
 function drawLang(){
  $('kl-p-lang').innerHTML='<p class="kl-cap">שפת הכפתורים, הכותרות והכיוון. טקסט שכבר נכתב לא מתורגם.</p>'+
   '<div class="kl-card kl-big"><div class="kl-row"><span class="kl-nm"><b>כל הלשוניות</b><span>חוץ מאורחים</span></span>'+pick('main',main,[['he','עברית'],['en','English']])+'</div>'+
   '<div class="kl-row"><span class="kl-nm"><b>אורחים</b></span><span class="kl-lock">תמיד באנגלית</span></div></div>'+
   '<p class="kl-cap">לשונית אחת אחרת? (לא חובה)</p><div class="kl-card">'+Object.keys(MODS).filter(function(k){return avail[k];}).map(function(k){return '<div class="kl-row"><span class="kl-nm"><b>'+MODS[k]+'</b></span>'+pick(k,per[k]||'inherit',[['inherit','כמו כולן'],['he','עברית'],['en','EN']])+'</div>';}).join('')+'</div>';
 }
 $('kl-p-tabs').addEventListener('change',function(e){var r=e.target.closest('.kl-row');if(r){r.classList.toggle('off',!e.target.checked);setDirty();}});
 $('kl-p-lang').addEventListener('click',function(e){var b=e.target.closest('[data-v]');if(!b)return;var n=b.parentNode.dataset.n;if(n==='main')main=b.dataset.v;else per[n]=b.dataset.v;drawLang();setDirty();});
 async function open(s,btn,done){var ticket=++request;slug=s;opener=btn||null;after=done||null;if(btn)btn.disabled=true;try{
  await KAI.ready();
  var res=await KAI.sb.rpc('kai_portal_language_admin',{p_slug:s});if(res.error)throw res.error;var r=res.data;
  var tr=await KAI.sb.rpc('kai_event_tabs',{p_slug:s});var tv=(tr.data&&tr.data.ok)?tr.data:{tabs:{},has:{}};
  if(ticket!==request)return;
  snapshot=r.config;has=tv.has||{};avail=r.modules||{};$('kl-ev').textContent=r.couple||s;
  var mods=snapshot.modules||{},keys=Object.keys(MODS).filter(function(k){return avail[k];});
  // the main language: the setting's own, or Hebrew when every tab of the event was set to Hebrew one by one (e.g. Mai & Omri)
  main=snapshot.default==='he'||(keys.length&&keys.every(function(k){return mods[k]==='he';}))?'he':'en';
  per={};keys.forEach(function(k){if(mods[k]&&mods[k]!==main)per[k]=mods[k];});
  drawTabs(tv.tabs||{});drawLang();
  dirty=false;dialog.querySelector('.kl-save').disabled=true;dialog.querySelector('.kl-error').textContent='';
  $('kl-seg').firstChild.click();dialog.showModal();
 }catch(e){window.alert('לא ניתן לטעון את ההגדרות. נסה שוב.');}finally{if(btn)btn.disabled=false;}}
 dialog.querySelector('form').onsubmit=async function(e){e.preventDefault();if(busy||!snapshot||!dirty)return;
  var tabs={};dialog.querySelectorAll('#kl-p-tabs input[type=checkbox]').forEach(function(c){tabs[c.name.slice(4)]=c.checked;});
  var vals={default:main,modules:{guests:'en'}};Object.keys(MODS).forEach(function(k){if(avail[k])vals.modules[k]=per[k]||'inherit';});
  busy=true;var buttons=dialog.querySelectorAll('button,input');buttons.forEach(function(b){b.disabled=true;});var err=dialog.querySelector('.kl-error');err.textContent='';
  try{await KAI.ready();
   var tres=await KAI.sb.rpc('kai_event_tabs',{p_slug:slug,p_tabs:tabs});if(tres.error||!(tres.data&&tres.data.ok))throw (tres.error||Error('tabs'));
   var res=await KAI.sb.rpc('kai_portal_language',{p_slug:slug,p_values:vals,p_revision:snapshot.revision});if(res.error)throw res.error;
   snapshot=res.data.config;dirty=false;dialog.close();if(after)after(snapshot);}
  catch(ex){err.textContent=String(ex&&ex.message).includes('LANGUAGE_CONFLICT')?'ההגדרות עודכנו ממכשיר אחר. סגור ופתח שוב לפני שמירה.':'לא ניתן לשמור. הבחירה שלך נשארה כאן. בדוק חיבור ונסה שוב.';}
  finally{busy=false;buttons.forEach(function(b){b.disabled=false;});dialog.querySelector('.kl-save').disabled=!dirty;}
 };
 window.KaiLangDialog={open:open};
 // Events page: a button in the "Edit event" window, for the event being edited
 var eventForm=document.getElementById('form-ev');
 if(eventForm){var trigger=document.createElement('button');trigger.type='button';trigger.className='btn';trigger.textContent='Tabs & language · לשוניות ושפה';trigger.hidden=true;eventForm.insertBefore(trigger,eventForm.querySelector('.act'));
  document.addEventListener('click',function(e){var b=e.target.closest('[data-editev]');if(b){trigger.hidden=false;trigger.dataset.slug=b.dataset.editev;}});
  trigger.onclick=function(){open(trigger.dataset.slug,trigger);};}
})();
