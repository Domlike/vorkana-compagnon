(()=>{'use strict';
const names=['ZraUl','Kalha','KalZakath','Barbak','Ogunta','Jaskar','GulRak'];const file=decodeURIComponent(location.pathname.split('/').pop()||'index.html');const index=names.findIndex(n=>file.startsWith(n+'_Dossier_'));const params=new URLSearchParams(location.search);const role=params.get('role')==='gm'?'gm':'player';if(index>=0)params.set('player','pj_'+index);
function link(target){const u=new URL((/\/Poste_MJ\//i.test(location.pathname)&&target.startsWith('index.html')?'../Site_Joueurs/':'')+target,location.href);if(target.startsWith('Vorkana_Compagnon_de_voyage_V019c.html')){u.search='';for(const k of ['room','player']){const v=params.get(k);if(v&&(k==='player'?/^pj_[0-6]$/.test(v):/^[a-zA-Z0-9_-]{1,64}$/.test(v)))u.searchParams.set(k,v)}return u.href;}const doc=u.searchParams.get('document');u.search=params.toString();u.searchParams.delete('role');u.searchParams.delete('preview');u.searchParams.delete('document');if(doc)u.searchParams.set('document',doc);return u.href;}
const style=document.createElement('style');style.textContent='.vorkana-return{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.vorkana-return a{display:inline-block;padding:9px 12px;border:1px solid #6c846a;border-radius:8px;background:#20362b;color:#f1eadc;font:14px/1.4 Segoe UI,sans-serif;text-decoration:none}.vorkana-return a:hover,.vorkana-return a:focus-visible{background:#356a47;outline:2px solid #d6b56f;outline-offset:2px}';document.head.append(style);
if(index>=0||file==='Vorkana_Cercle.html'){
const nav=document.createElement('nav');nav.className='vorkana-return';nav.setAttribute('aria-label','Navigation entre les espaces');const entries=[['index.html','← Portail'],['Vorkana_Compagnon_de_voyage_V019c.html','Compagnon de voyage']];if(index<0&&role!=='gm'){const current=params.get('player')||'',m=/^pj_([0-6])$/.exec(current),n=m?Number(m[1]):-1;if(n>=0&&n<names.length)entries.push([names[n]+'_Dossier_Adepte.html','Mon dossier']);}
if(index>=0){
 const reading=typeof vorkanaReadings!=='undefined'&&vorkanaReadings[names[index]];

 entries.length=0;
 nav.classList.add('adept-links');
 style.textContent+=`
 aside .adept-links{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:0 8px;margin:10px auto 2px;box-sizing:border-box;width:100%;max-width:380px}
 aside .adept-links a{box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:4px;min-height:56px;padding:6px 0;border-radius:7px;border-color:#485e4f;background:#20352b;color:#f6efdb;font:600 clamp(10px,3vw,11px)/1.2 "Segoe UI",sans-serif;white-space:nowrap}
 aside .adept-links a:hover,aside .adept-links a:focus-visible{background:#365842;border-color:#d6b56f;outline-offset:0}
 aside .adept-links svg{width:23px;height:23px;display:block;stroke:#e6c685;fill:none;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
 `;
 const shortcuts=[
 ['Portail','Portail',link('index.html'),'M3 10 12 3l9 7M5 9v12h5v-7h4v7h5V9'],
 ['OneNote','OneNote'+(reading?' · '+reading.title+' — Nouvelle Aube (nouvel onglet)':''),reading?.url,'M6 4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1ZM3 7h4M3 12h4M3 17h4M11 16V8l5 8V8'],
 ['Vie du PJ','Vie de mon personnage',link('Vorkana_Cercle.html#resources'),'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-1a8 6 0 0 1 16 0v1Z'],
 ['Échanges MJ','Historique des échanges MJ',link('Vorkana_Cercle.html#requests'),'M4 3h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H8l-5 4v-4a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2ZM6 7h8M6 10h5M10 17h6l5 4V10']
 ];
 for(const [caption,title,url,path] of shortcuts){
  if(!url)continue;
  const a=document.createElement('a');a.href=url;a.title=title;a.setAttribute('aria-label',title);
  if(caption==='OneNote'){a.target='_blank';a.rel='noopener noreferrer'}
  a.innerHTML='<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="'+path+'"/></svg>';
  a.append(document.createTextNode(caption));nav.append(a);
 }
 if(window.VorkanaReperes?.interludeOpen!==false&&params.has('activity')&&location.hash==='#notes')window.addEventListener('load',()=>{
  const title=document.getElementById('interludeTitle'),body=document.getElementById('interludeText');
  if(title&&!title.value&&body&&!body.value){title.value=params.get('activity');body.focus();}
 },{once:true});
if(params.get('composer')==='mj')window.addEventListener('load',()=>{
  const input=document.getElementById('zmsgText'),to=document.getElementById('zmsgTo');
  if(input&&to){const dock=input.closest('details');if(dock)dock.open=true;to.value='gm';to.dispatchEvent(new Event('change'));input.focus();input.scrollIntoView({block:'center'});}
 },{once:true});
}
for(const [target,label] of entries){const a=document.createElement('a');a.href=link(target);a.textContent=label;nav.append(a);}const anchor=index>=0?document.querySelector('aside #nav'):document.querySelector('main .top');if(anchor)anchor.before(nav);else document.body.prepend(nav);
}
if(file==='index.html')document.querySelectorAll('a[href]').forEach(a=>{const target=new URL(a.href);if(target.origin!==location.origin||a.getAttribute('href').startsWith('#'))return;const n=names.findIndex(name=>target.pathname.endsWith(name+'_Dossier_Adepte.html'));a.href=link(a.getAttribute('href'));if(n>=0){const u=new URL(a.href);u.searchParams.set('player','pj_'+n);a.href=u.href;}});
})();
