/* Interface language for an event (Noam only). 28/12/2026: every event (was the Demo only), Guests always English, Vendors added.
   Opens from "Edit event" on the events page, and from the language button in the event's own header (KaiLangDialog.open(slug)). */
(function(){
 'use strict';
 if (window.KaiLangDialog) return;
 var dialog=document.createElement('dialog');dialog.className='kl-settings';dialog.dir='rtl';dialog.lang='he';dialog.setAttribute('aria-labelledby','kl-title');
 dialog.innerHTML='<form><header><button type="button" class="kl-close" aria-label="סגירה">×</button><div><small id="kl-ev">הגדרות פורטל</small><h2 id="kl-title">הגדרות האירוע</h2></div></header><div class="kl-body"><h3 style="margin-top:0">לשוניות שהאירוע מציג</h3><section id="kl-tabs"></section><p>מסתיר בלבד, לא מוחק. אפשר להחזיר בכל רגע.</p><h3>שפת הממשק</h3><p>ההגדרה חלה על כל מי שנכנס לפורטל של האירוע הזה (אתה והזוג).</p><section class="kl-fixed"><div class="kl-row"><span>אורחים</span><span><b>תמיד באנגלית</b></span></div></section><section><label for="kl-default">שפה לשאר הלשוניות</label><select id="kl-default" name="default"><option value="he">עברית</option><option value="en">English</option></select><small>הלו״ז, השאלות, התקציב, המשימות והספקים</small></section><h3>אפשר לשנות לשונית אחת בנפרד</h3><section id="kl-modules"></section><p>משנה רק את הממשק: כפתורים, כותרות וכיוון. טקסט שכבר נכתב לא מתורגם.</p></div><footer><p class="kl-error" role="alert"></p><button class="btn primary" type="submit">שמירה</button></footer></form>';
 function attach(){document.body.appendChild(dialog);}
 if(document.body)attach();else document.addEventListener('DOMContentLoaded',attach);
 var snapshot=null,busy=false,dirty=false,request=0,slug='',opener=null,after=null;
 // 28/12/2026: which tabs the event shows (settings.Tabs); off = hidden, never deleted
 var TABS=[['sched','לו״ז','plan'],['sched2','לו״ז 2 (רק אתה)',''],['brief','שאלות / בריף טקס','plan'],['budget','תקציב (הישן)','budget'],['budget2','תקציב (החדש)','budget'],['tasks','משימות',''],['vendors','ספקים',''],['ebook','ספר האירוע (רק אתה)','']],tabsSnap={};
 var modules={sched:'לו״ז',brief:'שאלות / בריף טקס',budget:'תקציב',tasks:'משימות',vendors:'ספקים'};
 function close(){if(busy)return;if(dirty&&!window.confirm('לצאת בלי לשמור את הגדרות השפה?'))return;dialog.close();if(opener)try{opener.focus();}catch(e){}}
 dialog.querySelector('.kl-close').onclick=close;dialog.addEventListener('cancel',function(e){e.preventDefault();close();});
 function hints(){dialog.querySelectorAll('[data-inherited]').forEach(function(el){var sel=dialog.querySelector('select[name="'+el.dataset.inherited+'"]');el.textContent=sel.value==='inherit'?(document.getElementById('kl-default').value==='he'?'עברית':'English'):'';});}
 dialog.addEventListener('change',function(){dirty=true;hints();});
 async function open(s,btn,done){var ticket=++request;slug=s;opener=btn||null;after=done||null;if(btn)btn.disabled=true;try{
  await KAI.ready();var res=await KAI.sb.rpc('kai_portal_language_admin',{p_slug:s});if(res.error)throw res.error;var r=res.data;if(ticket!==request)return;
  var tr=await KAI.sb.rpc('kai_event_tabs',{p_slug:s});var tv=(tr.data&&tr.data.ok)?tr.data:{tabs:{},has:{}};tabsSnap=tv.tabs||{};var tb=document.getElementById('kl-tabs');tb.replaceChildren();
  TABS.forEach(function(t){if(t[2]&&!tv.has[t[2]])return;var row=document.createElement('label');row.className='kl-row';var name=document.createElement('span');name.textContent=t[1];var cb=document.createElement('input');cb.type='checkbox';cb.name='tab-'+t[0];cb.style.cssText='width:22px;height:22px';
   cb.checked=t[0]==='budget'?(tabsSnap.budget===undefined?tabsSnap.budget2===false:tabsSnap.budget!==false):t[0]==='vendors'?!!tv.has.vendors&&tabsSnap.vendors!==false:t[0]==='tasks'?!!tv.has.tasks&&tabsSnap.tasks!==false:tabsSnap[t[0]]!==false;row.append(name,cb);tb.appendChild(row);});
  snapshot=r.config;dirty=false;document.getElementById('kl-ev').textContent=(r.couple||s)+' · הגדרות פורטל';
  var langs=Object.keys(snapshot.modules||{}).filter(function(k){return k!=='guests';}).map(function(k){return snapshot.modules[k];});
  // an event that only ever had single tabs in Hebrew (e.g. Mai & Omri) opens with "Hebrew" as the main choice when all its tabs are Hebrew
  document.getElementById('kl-default').value=snapshot.default==='he'||(langs.length&&langs.every(function(x){return x==='he';})&&Object.keys(modules).filter(function(k){return r.modules[k];}).every(function(k){return (snapshot.modules||{})[k]==='he';}))?'he':'en';
  var container=document.getElementById('kl-modules');container.replaceChildren();
  Object.keys(modules).forEach(function(k){if(r.modules[k]!==true)return;var row=document.createElement('label');row.className='kl-row';var name=document.createElement('span');name.textContent=modules[k];var wrap=document.createElement('span'),sel=document.createElement('select');sel.name=k;sel.setAttribute('aria-label',modules[k]);
   [['inherit','כמו שאר הלשוניות'],['he','עברית'],['en','English']].forEach(function(v){var o=document.createElement('option');o.value=v[0];o.textContent=v[1];sel.appendChild(o);});
   var cur=(snapshot.modules||{})[k];sel.value=!cur||cur===document.getElementById('kl-default').value?'inherit':cur;var hint=document.createElement('small');hint.dataset.inherited=k;wrap.append(sel,hint);row.append(name,wrap);container.appendChild(row);
  });hints();dialog.querySelector('.kl-error').textContent='';dialog.showModal();document.getElementById('kl-default').focus();
 }catch(e){window.alert('לא ניתן לטעון את הגדרות השפה. נסה שוב.');}finally{if(btn)btn.disabled=false;}}
 dialog.querySelector('form').onsubmit=async function(e){e.preventDefault();if(busy||!snapshot)return;var vals={default:document.getElementById('kl-default').value,modules:{guests:'en'}};dialog.querySelectorAll('#kl-modules select').forEach(function(s){vals.modules[s.name]=s.value;});busy=true;var buttons=dialog.querySelectorAll('button,select');buttons.forEach(function(b){b.disabled=true;});var err=dialog.querySelector('.kl-error');err.textContent='';
  try{await KAI.ready();var tabs={};dialog.querySelectorAll('#kl-tabs input[type=checkbox]').forEach(function(c){tabs[c.name.slice(4)]=c.checked;});var tres=await KAI.sb.rpc('kai_event_tabs',{p_slug:slug,p_tabs:tabs});if(tres.error||!(tres.data&&tres.data.ok))throw (tres.error||Error('tabs'));
   var res=await KAI.sb.rpc('kai_portal_language',{p_slug:slug,p_values:vals,p_revision:snapshot.revision});if(res.error)throw res.error;snapshot=res.data.config;dirty=false;dialog.close();if(after)after(snapshot);}
  catch(ex){err.textContent=String(ex&&ex.message).includes('LANGUAGE_CONFLICT')?'ההגדרות עודכנו ממכשיר אחר. סגור ופתח שוב לפני שמירה.':'לא ניתן לשמור. הבחירה שלך נשארה כאן. בדוק חיבור ונסה שוב.';}
  finally{busy=false;buttons.forEach(function(b){b.disabled=false;});}
 };
 window.KaiLangDialog={open:open};
 // Events page: a button in the "Edit event" window, for the event being edited
 var eventForm=document.getElementById('form-ev');
 if(eventForm){var trigger=document.createElement('button');trigger.type='button';trigger.className='btn';trigger.textContent='Tabs & language · לשוניות ושפה';trigger.hidden=true;eventForm.insertBefore(trigger,eventForm.querySelector('.act'));
  document.addEventListener('click',function(e){var b=e.target.closest('[data-editev]');if(b){trigger.hidden=false;trigger.dataset.slug=b.dataset.editev;}});
  trigger.onclick=function(){open(trigger.dataset.slug,trigger);};}
})();
