/* Vorkana — demande de jet caché. Le résultat ne quitte jamais le poste MJ. */
(function(){
'use strict';
const S=window.EarthdawnSync;
if(!S||typeof P==='undefined'||typeof L==='undefined')return;
const $=id=>document.getElementById(id);
const type='vorkana-hidden-roll-',room=()=>S.status().room;
const revision=()=>String(window.VorkanaSessionReference?.version||'');
const ready=()=>!!window.VorkanaSessionAuthority?.ready;
const uid=()=>globalThis.crypto?.randomUUID?.()||`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const stateKey=()=>`${room()}:${hello?.sessionId||"no-session"}:${P.playerId}`;
let hello=null, lastHello=0, hint='', mounted=false;
const book=()=>L.hiddenRollRequests ||= {};
const current=()=>book()[stateKey()];
const pending=()=>current()?.stage==='pending'||current()?.stage==='received';
function connected(){return hello?.room===room()&&hello.reference===revision()&&Date.now()-lastHello<30000;}
function render(){
 const b=$('ncHiddenRoll'), retry=$('ncHiddenRetry'), status=$('ncHiddenStatus');
 if(!b||!retry||!status)return;
 const r=current(), waiting=pending();
 b.disabled=!ready()||!connected()||waiting||!!combatFlow().active;
 retry.hidden=!waiting;retry.disabled=!connected();
 let msg=hint;
 if(combatFlow().active)msg='Jets cachés disponibles hors combat. Les actions de combat gardent leur circuit actuel.';
 else if(waiting)msg=r.stage==='received'?'Demande reçue par le MJ. Attendez la résolution.':'Demande envoyée ; réception non confirmée. Réessayer renvoie la même demande.';
 else if(!connected())msg='En attente de la liaison avec le poste MJ.';
 else if(r?.stage==='rolled')msg='Jet caché effectué par le MJ. Aucun résultat n’est affiché.';
 else if(r?.stage==='rejected')msg='Demande refusée ou annulée par le MJ. Aucun coût appliqué.';
 else if(!msg)msg='Le MJ recevra le test et décidera de sa résolution. Vous ne verrez ni le résultat ni le degré de réussite.';
 status.textContent=msg;
}
function ping(){
 if(!ready()||!revision())return;
 S.sendToGM({type:type+'ping',reference:revision(),playerId:P.playerId});
}
function send(r){
 S.sendToGM({type:type+'request',request:r.request,playerId:P.playerId});
}
function start(){
 if(!ready()||!connected()||pending()||combatFlow().active)return;
 const a=ncCurrentAction(), spec=ncCurrentAdjustedSpec();
 if(!a||!Number.isInteger(spec.step)||spec.step<1||spec.step>40)return;
 if(typeof refCanNC==='function'&&!refCanNC())return;
 const karma=a.karma==='required'||(a.karma==='optional'&&!!$('ncUseKarma')?.checked)?1:0;
 const effort=Number(a.effort)||0,recovery=Number(a.recoveryCost)||0;
 if(karma>Number(L.draft.karma)||recovery>Number(P.combat.recovery.maxPerDay)-Number(L.draft.recoveriesUsed||0)){
  hint='Ressources insuffisantes.';render();return;
 }
 if((karma||effort||recovery)&&!confirm(`Confirmer le jet caché et ses coûts si le MJ le résout : ${karma} Karma, ${effort} Effort, ${recovery} récupération ?`))return;
 const request={id:'hr-'+uid(),room:room(),playerId:P.playerId,reference:revision(),sessionId:hello.sessionId,actionId:String(a.id),label:String(spec.label||a.label),source:String(a.source||''),level:spec.step,baseLevel:spec.baseStep,modifier:spec.manualModifier||0,woundModifier:spec.woundModifier||0,oculus:spec.oculusBonus||0,costs:{karma,effort,recovery}};
 const r={request,stage:'pending'};
 book()[stateKey()]=r;save();hint='';
 // Clear any previous visible result: the hidden roll does not call the ordinary roller.
 const result=$('ncResult');if(result){result.className='nc-result empty';result.textContent='Jet caché : résultat réservé au MJ.';}
 send(r);render();
}
function receive(ev){
 const d=ev.detail?.payload,e=ev.detail?.envelope;
 if(!e||e.sender?.role!=='gm'||e.room!==room()||!d||d.playerId!==P.playerId)return;
 if(d.type===type+'ready'&&d.reference===revision()&&typeof d.sessionId==='string'){
  hello={room:e.room,reference:d.reference,sessionId:d.sessionId};lastHello=Date.now();render();return;
 }
 if(d.type!==type+'receipt')return;
 const r=current();if(!r||d.id!==r.request.id||d.reference!==r.request.reference||d.sessionId!==r.request.sessionId||!['received','rolled','rejected'].includes(d.stage))return;
 // Late packets cannot put a completed request back into the queue.
 if(['rolled','rejected'].includes(r.stage))return;
 r.stage=d.stage;save();render();
}
function mount(){
 if(mounted)return;
 const normal=$('ncAutoRoll');if(!normal)return;
 mounted=true;
 const block=document.createElement('div');block.className='nc-hidden-controls';
 block.style.cssText='margin-top:8px;padding:8px;border:1px solid #b9a98b;border-radius:6px';
 const b=document.createElement('button');b.type='button';b.id='ncHiddenRoll';b.className='nc-primary';b.textContent='Jet caché — MJ uniquement';b.onclick=start;
 const retry=document.createElement('button');retry.type='button';retry.id='ncHiddenRetry';retry.textContent='Renvoyer la même demande';retry.onclick=()=>{if(pending()&&connected())send(current());};
 const status=document.createElement('small');status.id='ncHiddenStatus';status.setAttribute('role','status');status.style.cssText='display:block;margin:6px 0';
 block.append(b,retry,status);normal.closest('.nc-resolution')?.after(block);
 window.addEventListener('earthdawn-sync-message',receive);
 window.addEventListener('vorkana-room-changed',()=>{hello=null;hint='';ping();render();});
 setInterval(()=>{if(!connected()||Date.now()-lastHello>=15000)ping();render();},8000);setInterval(render,1000);ping();render();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
