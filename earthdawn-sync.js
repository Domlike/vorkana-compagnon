(function () {
  "use strict";

  const VERSION = "0.40"; // liaison V4
  const PLAYER_NAMES = { pj_0: "Zra’Ul", pj_1: "Kalha", pj_2: "Kal’Zakath", pj_3: "Barbak", pj_4: "Ogunta", pj_5: "Jaskar", pj_6: "Gul’Rak" };
  const LOCAL_KEY = "earthdawn-room-envelope-v033";
  const CONFIG = window.EARTHDAWN_REALTIME_CONFIG || {};
  const params = new URLSearchParams(location.search);
  const savedRoom = (() => { try { return localStorage.getItem("earthdawn_room_ed3") || ""; } catch (_) { return ""; } })();
  const state = {
    role: "observer",
    playerId: "",
    name: "",
    clientId: (crypto && crypto.randomUUID) ? crypto.randomUUID() : `client-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    room: cleanRoom(params.get("room") || savedRoom || CONFIG.defaultRoom || "cale-chaos"),
    status: "offline",
    localChannel: null,
    remoteChannel: null,
    remoteClient: null,
    presence: [],
    seen: new Map(),
    started: false,
    pending: [], outbox: [], delivery: {}, memory: "checking", cursor: 0, busy: false,
    generation: 0, retryAt: 0, flushing: false
  };

  function cleanRoom(value) {
    const normalized = String(value || "cale-chaos").trim().toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
    return "ed3-"+(normalized.replace(/^ed3-/, "") || "cale-chaos").slice(0,60);
  }
  function emit(name, detail) { window.dispatchEvent(new CustomEvent(name, { detail })); }
  function setStatus(status, note) {
    state.status = status;
    emit("earthdawn-sync-status", { status, note: note || "", room: state.room, remote: !!state.remoteChannel });
  }
  function remember(id) {
    const now = Date.now();
    state.seen.set(id, now);
    if (state.seen.size > 500) for (const [key, at] of state.seen) if (now - at > 600000) state.seen.delete(key);
  }
  function intendedForMe(envelope) {
    const targets = Array.isArray(envelope.targets) ? envelope.targets : ["all"];
    const payload = envelope.payload || {};
    if (state.role === "gm" && payload.type === "earthdawn-whisper") return true;
    if (payload.type === "earthdawn-whisper" && (envelope.sender?.playerId || envelope.sender?.role) === identity()) return true;
    return targets.includes("all") || targets.includes(state.role) || (state.playerId && targets.includes(state.playerId));
  }
  function receive(envelope, transport) {
    if (!envelope || envelope.room !== state.room || !envelope.eventId || state.seen.has(envelope.eventId)) return;
    remember(envelope.eventId);
    if (!intendedForMe(envelope)) return;
    const payload = { ...(envelope.payload || {}), __earthdawnEnvelope: envelope, __earthdawnTransport: transport };
    const check=state.role==='player'&&payload.linkTicket&&envelope.sender?.role==='gm'&&['earthdawn-cockpit-state','earthdawn-cockpit-hello'].includes(payload.type);
    if(check){latest=payload.combat?.active?'MJ reçu · round '+Number(payload.combat.round):'MJ reçu · hors combat';lastAt=Date.now();}
    const warn=note=>{if(check)latest=note;if(check)send({type:'vorkana-link-ack',ticket:payload.linkTicket,kind:'diagnostic',note},{targets:['gm']});};
    if(window.VorkanaCombatExchange?.acceptSnapshot&&!window.VorkanaCombatExchange.acceptSnapshot(payload)){warn('État ancien');return;}
    if(check&&(!window.VorkanaSessionAuthority?.ready))warn('Initialisation incomplète');
    else if(check&&window.VorkanaSessionReference&&payload.sessionReferenceVersion!==window.VorkanaSessionReference.version)warn('Référence différente');
    if (payload.type === "vorkana-receipt") {
      const entry = state.delivery[payload.messageId] || { recipients: {} };
      entry.recipients ||= {};
      const who = envelope.sender?.playerId || envelope.sender?.role;
      if (who && entry.recipients[who] !== "read") entry.recipients[who] = payload.stage === "read" ? "read" : "received";
      state.delivery[payload.messageId] = entry;
      saveMail(); emit("vorkana-delivery", { messageId: payload.messageId });
      return;
    }
    emit("earthdawn-sync-message", { envelope, payload, transport });
    try { window.dispatchEvent(new MessageEvent("message", { data: payload })); } catch (_) { /* anciens navigateurs */ }
    if (payload.type === "earthdawn-whisper" && envelope.sender?.clientId !== state.clientId && (envelope.sender?.playerId || envelope.sender?.role) !== identity()) receipt(payload, "received");
  }
  function makeEnvelope(payload, options) {
    const opts = options || {};
    return {
    version: VERSION,
      eventId: (crypto && crypto.randomUUID) ? crypto.randomUUID() : `evt-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      room: state.room,
      sentAt: new Date().toISOString(),
      sender: { role: state.role, playerId: state.playerId, name: state.name, clientId: state.clientId },
      targets: Array.isArray(opts.targets) && opts.targets.length ? opts.targets : ["all"],
      payload: { ...(payload || {}), playerId: (payload && payload.playerId) || state.playerId, protocolVersion: "1.2" }
    };
  }
  function sendLocal(envelope) {
    if (state.localChannel) try { state.localChannel.postMessage(envelope); } catch (_) { /* stockage ci-dessous */ }
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify({ nonce: Math.random(), envelope })); } catch (_) { /* file:// privé */ }
  }
  async function sendRemote(envelope) {
    if (!state.remoteChannel) return false;
    try {
      const frame={type:'broadcast',event:'earthdawn',payload:envelope};
      if(envelope.payload?.type==='earthdawn-player-view-render'&&new Blob([JSON.stringify(frame)]).size>195000)return false;
      const result=await state.remoteChannel.send(frame);
      return result === "ok" || result === undefined;
    } catch (_) { return false; }
  }
  function queueRemote(envelope) {
    if(state.flushing)state.dirty=true;
    const p=envelope.payload||{};
    // Absolute snapshots and presence probes supersede their older unsent copy.
    if(p.type==='earthdawn-player-view-render' && state.role==='gm')
      state.pending=state.pending.filter(e=>e.payload?.type!==p.type);
    const live=['earthdawn-cockpit-state','earthdawn-cockpit-hello'];
    if(live.includes(p.type))state.pending=state.pending.filter(e=>!live.includes(e.payload?.type)||JSON.stringify(e.targets)!==JSON.stringify(envelope.targets));
    if(['earthdawn-player-view-request','earthdawn-cockpit-state','earthdawn-cockpit-pong','earthdawn-player-ping','earthdawn-player-ready'].includes(p.type))
      state.pending=state.pending.filter(e=>e.payload?.type!==p.type||JSON.stringify(e.targets)!==JSON.stringify(envelope.targets));
    if(!state.pending.some(e=>e.eventId===envelope.eventId))state.pending.push(envelope);
    saveMail();
  }
  async function flushRemote() {
    if(state.flushing||!state.remoteChannel||state.status!=='online')return;
    state.flushing=true;state.dirty=false;const generation=state.generation;
    try {
      // Preserve journal order, but allow current state and maps to progress independently.
      const lane=e=>['earthdawn-player-ready','earthdawn-player-view-request','earthdawn-player-ping','vorkana-link-ack','earthdawn-cockpit-state','earthdawn-cockpit-hello'].includes(e.payload?.type)?0:
        e.payload?.type==='earthdawn-player-view-render'?2:1;
      const queues=[[],[],[]];
      for(const e of state.pending)queues[lane(e)].push(e);
      for(const group of queues)for(const envelope of group.slice(0,30)){
        if(generation!==state.generation||state.status!=='online')return;
        if(!state.pending.includes(envelope))continue;
        if(state.role==='gm' && state.lastBroadcast){
          const wait=150-(Date.now()-state.lastBroadcast);
          if(wait>0)await new Promise(r=>setTimeout(r,wait));
          if(generation!==state.generation||state.status!=='online')return;
          if(!state.pending.includes(envelope))continue;
        }
        state.lastBroadcast=Date.now();
        const ok=await sendRemote(envelope);
        if(generation!==state.generation)return;
        if(!ok){
          emit('vorkana-send-failed',{type:envelope.payload?.type,targets:envelope.targets});
          if(lane(envelope)===1)break;
          continue;
        }
        state.pending=state.pending.filter(e=>e.eventId!==envelope.eventId);saveMail();
      }
    } finally {if(generation===state.generation){state.flushing=false;if(state.dirty)setTimeout(flushRemote,60);}}
  }
  // Local delivery is independent. Only slow optional probes when alone online.
  const idleProbes=new Map();
  function deferProbe(type){
    if(state.role!=='player'||!['earthdawn-player-ping','vorkana-hidden-roll-ping'].includes(type))return false;
    if(state.status!=='online'||!state.presence.length||state.presence.some(m=>m.role==='gm')){
      idleProbes.delete(type);return false;
    }
    const now=Date.now(),prev=idleProbes.get(type);
    if(prev&&prev.room===state.room&&prev.generation===state.generation&&now-prev.at<60000)return true;
    idleProbes.set(type,{room:state.room,generation:state.generation,at:now});return false;
  }
  function send(payload, options) {
    // Views are ephemeral. Never store them in localStorage behind a stale map.

    if(state.role==='player'&&payload.type==='earthdawn-player-view-request'&&!options?.repeat){
      const token=++attempt;
      for(const ms of [6500,15500,26000])setTimeout(()=>{
        if(token!==attempt||typeof playerVisionWin==='undefined'||!playerVisionWin||playerVisionWin.closed)return;
        if(ms<26000){send(payload,{...options,repeat:true});return;}
        try{const doc=playerVisionWin.document;if(doc.getElementById('map'))return;
          const el=doc.createElement('p');el.textContent='V4 · Aucune carte reçue. Salle '+state.room+' · '+state.status+' · '+state.pending.length+' en attente. Vérifiez la ligne de la fiche dans le cockpit.';doc.body.appendChild(el);
        }catch(_){}
      },ms);
    }
    const envelope = makeEnvelope(payload, options);
    remember(envelope.eventId);
    if(payload.type==='earthdawn-player-view-render' && state.localChannel){
      try{state.localChannel.postMessage(envelope);}catch(_){sendLocal(envelope);}
    }else sendLocal(envelope);
    if (durable(payload)) {
      state.outbox.push(envelope); saveMail();
      if (payload.messageId) { state.delivery[payload.messageId] ||= { recipients: {} }; emit("vorkana-delivery", { messageId: payload.messageId }); }
      pumpMail();
    }
    if (CONFIG.enabled && CONFIG.supabaseUrl && CONFIG.supabasePublishableKey) {
      if(!deferProbe(payload.type)){queueRemote(envelope);flushRemote();}
    }
    return true;
  }

  // Device storage is only the pending-send cache. The shared journal is authoritative
  // once the supplied SQL has been installed; no map HTML or MJ notes are archived.
  const DURABLE_TYPES = new Set(["earthdawn-whisper", "earthdawn-player-proposals", "earthdawn-player-proposal-decisions", "vorkana-market-proposal", "vorkana-market-decision", "vorkana-hub-state", "vorkana-gm-hub-state", "vorkana-market-command", "vorkana-receipt"]);
  function durable(payload) { return DURABLE_TYPES.has(payload?.type); }
  function identity() { return state.playerId || state.role; }
  function mailKey() { return `vorkana_mail_v035_${state.room}_${identity()}_${encodeURIComponent((location.pathname || 'page').replace(/_Dossier_Adepte\.html$/, '_Dossier_Adepte_V0_33_Connecte.html').replace(/Vorkana_Cercle\.html$/, 'Vorkana_Cercle_V0_33.html'))}`; }
  let mailWriteRevision = 0;
  function saveMail() {
    const key = mailKey(), revision = ++mailWriteRevision;
    const report = error => {
      if (key === mailKey() && revision === mailWriteRevision)
        emit("vorkana-storage-result", { source: "Messages en attente", error });
    };
    try {
      const text = JSON.stringify({ outbox: state.outbox, pending: state.pending.filter(e=>!['earthdawn-player-view-render','earthdawn-cockpit-state','earthdawn-cockpit-hello','earthdawn-player-view-request','vorkana-link-ack','earthdawn-cockpit-pong','earthdawn-player-ping','earthdawn-player-ready'].includes(e.payload?.type)), delivery: state.delivery, cursor: state.cursor });
      if (window.VorkanaMailStorage) {
        // Report success only when the transaction has actually committed.
        window.VorkanaMailStorage.ecrire(key, text).then(() => report(), report);
      } else {
        localStorage.setItem(key, text);
        report();
      }
    } catch (error) { report(error);emit("vorkana-storage-error",{note:"Impossible de conserver les envois sur cet appareil."}); }
  }
  function loadMail() {
    let saved;
    try {
      const text = window.VorkanaMailStorage
        ? window.VorkanaMailStorage.lire(mailKey())
        : localStorage.getItem(mailKey());
      saved = JSON.parse(text || "{}");
    } catch (error) {
      emit("vorkana-storage-result", { source: "Messages en attente", error });
      throw error; // Never replace an unreadable saved queue with an empty one.
    }
    state.outbox = Array.isArray(saved.outbox) ? saved.outbox.filter(e => e.room === state.room && durable(e.payload)) : [];
    state.pending = Array.isArray(saved.pending) ? saved.pending.filter(e => !['earthdawn-player-view-render','earthdawn-cockpit-state','earthdawn-cockpit-hello','earthdawn-player-view-request','vorkana-link-ack','earthdawn-cockpit-pong','earthdawn-player-ping','earthdawn-player-ready'].includes(e.payload?.type)&&e.room===state.room&&e.sender?.playerId===state.playerId&&e.sender?.role===state.role) : [];
    state.delivery = saved.delivery || {}; state.cursor = Number(saved.cursor) || 0;
    // Migrate the old queue without deleting its original copy.
    if (window.VorkanaMailStorage) saveMail();
  }
  function memoryStatus(status) { if (state.memory === status) return; state.memory = status; emit("vorkana-memory", { status, pending: state.outbox.length }); }
  function receipt(payload, stage) {
    if (!payload?.messageId) return;
    const target = payload.fromId || payload.__earthdawnEnvelope?.sender?.playerId || "gm";
    send({ type: "vorkana-receipt", messageId: payload.messageId, stage }, { targets: [target] });
  }
  async function pumpMail() {
    if (state.busy || !state.remoteClient || state.status !== "online" || Date.now() < state.retryAt) return;
    const generation = state.generation, room = state.room, client = state.remoteClient;
    state.busy = true;
    try {
      const read = await client.rpc("vorkana_read_events", { p_room: room, p_after: state.cursor });
      if (generation !== state.generation) return;
      if (read.error) {
        memoryStatus(read.error.code === "PGRST202" || read.error.code === "42883" ? "setup" : "unavailable");
        state.retryAt = Date.now() + 30000; return;
      }
      memoryStatus("ready");
      for (const row of read.data || []) {
        receive(row.envelope, "memory");
        state.cursor = Math.max(state.cursor, Number(row.seq) || 0);
      }
      saveMail();
      for (const envelope of state.outbox.slice(0, 25)) {
        const result = await client.rpc("vorkana_append_event", { p_room: room, p_event: envelope });
        if (generation !== state.generation) return;
        if (result.error) { memoryStatus("unavailable"); state.retryAt = Date.now() + 15000; break; }
        state.outbox = state.outbox.filter(e => e.eventId !== envelope.eventId);
        const id = envelope.payload?.messageId;
        if (id && envelope.payload.type === "earthdawn-whisper") {
          state.delivery[id] ||= { recipients: {} }; state.delivery[id].saved = true;
          emit("vorkana-delivery", { messageId: id });
        }
        saveMail();
      }
    } catch (_) { if (generation === state.generation) { memoryStatus("unavailable"); state.retryAt = Date.now() + 15000; } }
    finally { if (generation === state.generation) state.busy = false; }
  }
  async function recoverMessages() {
    if(!state.remoteClient||state.status!=='online')throw Error('La mémoire partagée est accessible après connexion à la salle.');
    const generation=state.generation,room=state.room,client=state.remoteClient;
    let cursor=0,count=0;
    for(;;){
      const result=await client.rpc('vorkana_read_events',{p_room:room,p_after:cursor});
      if(generation!==state.generation)throw Error('La salle a changé. Relancez la recherche.');
      if(result.error)throw Error('La mémoire partagée est indisponible. Les messages locaux sont conservés.');
      const rows=result.data||[];if(!rows.length)break;
      let next=cursor;
      for(const row of rows){
        next=Math.max(next,Number(row.seq)||0);
        const e=row.envelope;
        // History recovery never replays approvals, purchases or combat consequences.
        if(e?.room!==room||e.payload?.type!=='earthdawn-whisper'||!intendedForMe(e))continue;
        if(e.payload.fromId===identity()){state.delivery[e.payload.messageId] ||= {recipients:{}};state.delivery[e.payload.messageId].saved=true;}
        emit('vorkana-history-message',{payload:{...e.payload,__earthdawnEnvelope:e,__earthdawnTransport:'history'}});count++;
      }
      if(next<=cursor)throw Error('La lecture de l’historique n’a pas progressé. Réessayez plus tard.');
      cursor=next;if(rows.length<250)break;
    }
    saveMail();emit('vorkana-delivery',{});return {count};
  }
  function mailSnapshot(){return JSON.parse(JSON.stringify({room:state.room,identity:identity(),outbox:state.outbox,pending:state.pending,delivery:state.delivery,cursor:state.cursor}));}
  function restoreMail(saved){
    if(!saved||saved.room!==state.room||saved.identity!==identity())throw Error('Cette file d’envoi appartient à une autre salle ou un autre personnage.');
    const valid=e=>e&&e.room===state.room&&e.sender?.role===state.role&&e.sender?.playerId===state.playerId&&typeof e.eventId==='string';
    const merge=(current,incoming,filter)=>{const result=current.slice(),ids=new Set(current.map(e=>e.eventId));for(const e of Array.isArray(incoming)?incoming:[])if(valid(e)&&filter(e)&&!ids.has(e.eventId)){result.push(e);ids.add(e.eventId);}return result;};
    state.outbox=merge(state.outbox,saved.outbox,e=>durable(e.payload));
    state.pending=merge(state.pending,saved.pending,e=>!['earthdawn-player-view-render','earthdawn-cockpit-state','earthdawn-cockpit-hello','earthdawn-player-view-request','vorkana-link-ack','earthdawn-cockpit-pong','earthdawn-player-ping','earthdawn-player-ready'].includes(e.payload?.type));
    for(const [id,d] of Object.entries(saved.delivery||{})){
      if(['__proto__','constructor','prototype'].includes(id)||!d||typeof d!=='object')continue;
      const entry=state.delivery[id] ||= {recipients:{}};entry.saved ||= !!d.saved;entry.recipients ||= {};
      for(const [who,stage] of Object.entries(d.recipients||{}))if(!['__proto__','constructor','prototype'].includes(who)&&entry.recipients[who]!=='read'&&['read','received'].includes(stage))entry.recipients[who]=stage;
    }
    state.cursor=Math.min(state.cursor,Math.max(0,Number(saved.cursor)||0));saveMail();
  }

  function normalizedPresence(members) {
    const unique = new Map();
    (Array.isArray(members) ? members : []).forEach(member => {
      if (!member) return;
      const normalized = { ...member, name: member.name || PLAYER_NAMES[member.playerId] || (member.role === "gm" ? "MJ" : "Invité") };
      const identity = normalized.playerId ? `player:${normalized.playerId}` : normalized.role === "gm" ? "role:gm" : `client:${normalized.clientId || normalized.name}`;
      const previous = unique.get(identity);
      if (!previous || Date.parse(normalized.onlineAt || 0) >= Date.parse(previous.onlineAt || 0)) unique.set(identity, normalized);
    });
    return [...unique.values()].sort((a, b) => (a.role === "gm" ? -1 : 0) - (b.role === "gm" ? -1 : 0) || String(a.name).localeCompare(String(b.name), "fr"));
  }
  function updatePresence() {
    if (!state.remoteChannel) {
      state.presence = normalizedPresence([{ role: state.role, playerId: state.playerId, name: state.name, clientId: state.clientId, local: true }]);
      emit("earthdawn-sync-presence", { room: state.room, members: state.presence });
      return;
    }
    const raw = state.remoteChannel.presenceState ? state.remoteChannel.presenceState() : {};
    const members = [];
    Object.values(raw || {}).forEach(list => (Array.isArray(list) ? list : []).forEach(member => members.push(member)));
    state.presence = normalizedPresence(members);
    emit("earthdawn-sync-presence", { room: state.room, members: state.presence });
  }
  function loadSupabaseScript() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const existing = document.querySelector("script[data-earthdawn-supabase]");
      if (existing) { existing.addEventListener("load", resolve, { once: true }); existing.addEventListener("error", reject, { once: true }); return; }
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
      script.async = true;
      script.dataset.earthdawnSupabase = "true";
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }
  async function startRemote() {
    if (!CONFIG.enabled || !CONFIG.supabaseUrl || !CONFIG.supabasePublishableKey) { memoryStatus("local"); setStatus("local", "Synchronisation sur cet appareil"); return; }
    const generation = state.generation;
    setStatus("connecting", "Connexion à la salle en ligne");
    try {
      await loadSupabaseScript();
      if(generation !== state.generation)return;
      state.remoteClient = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabasePublishableKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        realtime: { params: { eventsPerSecond: 20 } }
      });
      state.remoteChannel = state.remoteClient.channel(`earthdawn:${state.room}`, {
        config: { broadcast: { self: false, ack: true }, presence: { key: state.clientId } }
      });
      state.remoteChannel
        .on("broadcast", { event: "earthdawn" }, event => receive(event.payload, "supabase"))
        .on("presence", { event: "sync" }, updatePresence)
        .on("presence", { event: "join" }, updatePresence)
        .on("presence", { event: "leave" }, updatePresence)
        .subscribe(async status => {
          if(generation !== state.generation)return;
          if (status === "SUBSCRIBED") {
            await state.remoteChannel.track({ role: state.role, playerId: state.playerId, name: state.name, clientId: state.clientId, onlineAt: new Date().toISOString() });
            if(generation !== state.generation)return;
            setStatus("online", "Salle en ligne synchronisée");
            updatePresence();
            flushRemote();
            state.outbox.forEach(sendRemote); pumpMail();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            memoryStatus("unavailable");
            setStatus("local", "Réseau indisponible — continuité locale conservée");
          }
        });
    } catch (_) { if(generation === state.generation){memoryStatus("unavailable");setStatus("local", "Service distant indisponible — continuité locale conservée");} }
  }
  function configure(identity) {
    const input = identity || {};
    state.role = input.role || state.role;
    state.playerId = input.playerId || state.playerId;
    state.name = input.name || state.name;
    if (input.room) state.room = cleanRoom(input.room);
    try { localStorage.setItem("earthdawn_room_ed3", state.room); } catch (_) { /* facultatif */ }
    return api;
  }
  function start(room) {
    if (room) configure({ room });
    if (state.started) return api;
    state.started = true;
    loadMail();
    if ("BroadcastChannel" in window) {
      try { state.localChannel = new BroadcastChannel(`earthdawn:${state.room}`); state.localChannel.onmessage = event => receive(event.data, "local"); } catch (_) { /* localStorage reste disponible */ }
    }
    if(!state.storageListenerInstalled){state.storageListenerInstalled=true;window.addEventListener("storage", event => {
      if (event.key !== LOCAL_KEY || !event.newValue) return;
      try { receive(JSON.parse(event.newValue).envelope, "storage"); } catch (_) { /* message incomplet */ }
    });}
    updatePresence();
    startRemote();
    loadDiffusion();
    return api;
  }
  function loadDiffusion(){
    if(!document.createElement||!document.getElementById)return;
    const load=()=>{if(document.getElementById('vorkana-diffusion-loader'))return;const script=document.createElement('script');script.id='vorkana-diffusion-loader';script.src=new URL('vorkana-diffusion.js?v=eco1',location.href).href;script.async=true;document.head.appendChild(script);};
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',load,{once:true});else load();
  }
  function setRoom(room) {
    const next = cleanRoom(room);
    if (next === state.room) return api;
    try { state.localChannel && state.localChannel.close(); } catch (_) {}
    try { state.remoteChannel && state.remoteClient && state.remoteClient.removeChannel(state.remoteChannel); } catch (_) {}
    saveMail(); state.generation++; state.busy = false; state.flushing=false; state.retryAt = 0;
    state.pending = []; state.seen.clear(); state.presence = []; state.memory = "checking";
    state.localChannel = null; state.remoteChannel = null; state.remoteClient = null; state.started = false; state.room = next;
    try { localStorage.setItem("earthdawn_room_ed3", next); } catch (_) {}
    emit("vorkana-room-changed", { room: next });
    return start();
  }
  function invitationUrl(filename, playerId) {
    const base = String(CONFIG.playerBaseUrl || "").trim();
    let url;
    try { url = new URL(filename, base ? (base.endsWith("/") ? base : `${base}/`) : location.href); }
    catch (_) { return `${filename}?room=${encodeURIComponent(state.room)}${playerId ? `&player=${encodeURIComponent(playerId)}` : ""}`; }
    url.searchParams.set("room", state.room);
    if (playerId) url.searchParams.set("player", playerId);
    return url.href;
  }
  const api = {
    roomLabel: (room = state.room) => room === "ed3-cale-chaos" ? "Table de Vorkana" : room,
    version: VERSION, liaison: 4,
    configure,
    start,
    setRoom,
    send,
    sendToPlayer: (playerId, payload) => send(payload, { targets: [playerId] }),
    sendToGM: payload => send(payload, { targets: ["gm"] }),
    invitationUrl,
    recoverMessages,
    mailSnapshot,
    restoreMail,
    markRead: payload => receipt(payload, "read"),
    delivery: id => state.delivery[id] || { recipients: {} },
    retry: () => { state.retryAt = 0; flushRemote();pumpMail(); },
    status: () => ({ role: state.role, playerId: state.playerId, name: state.name, clientId: state.clientId, room: state.room, status: state.status, remote: !!state.remoteChannel, presence: state.presence.slice(), memory: state.memory, pending: new Set([...state.outbox,...state.pending].map(e=>e.eventId)).size })
  };
  window.EarthdawnSync = api;
  let attempt=0,latest='',lastAt=0;
  function showLink(){
    if(state.role!=='player'||typeof document.querySelector!=='function')return;
    const anchor=document.getElementById('cockpitStatus')||document.getElementById('playerModeStatus')||document.getElementById('page-combat');
    if(!anchor)return;
    let badge=document.getElementById('v4-contact');
    if(!badge){
      badge=document.createElement('small');badge.id='v4-contact';
      badge.style.cssText='display:block;width:fit-content;padding:5px 8px;background:#1f3131;color:#ffe4ae;border-radius:4px;font:13px system-ui';
      if(anchor.id==='page-combat')anchor.prepend(badge);else anchor.after(badge);
    }
    const age=lastAt?Math.floor((Date.now()-lastAt)/1000):0;
    badge.textContent='V4 · '+state.room+' · '+(state.status==='online'?'en ligne':'liaison locale')+' · '+(latest||'aucun état MJ reçu')+(lastAt?' · '+age+' s':'');
  }
  setInterval(showLink,3000);
  window.addEventListener('vorkana-room-changed',()=>{lastAt=0;latest='';showLink();});

  window.addEventListener('earthdawn-sync-message',ev=>{
    if(state.role!=='player')return;
    if(ev.detail?.payload?.type==='earthdawn-player-view-render')attempt++;
  });
  window.addEventListener('vorkana-room-changed',()=>attempt++);
  let lastCheck=0;
  setInterval(()=>{
    const others=state.presence.some(m=>m.clientId!==state.clientId);
    if(state.outbox.length||Date.now()-lastCheck>=(others?10000:30000)){
      lastCheck=Date.now();pumpMail();
    }
  },5000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)pumpMail();});
  setInterval(flushRemote, 2500);
})();
