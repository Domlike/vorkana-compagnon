/* Seuils nets et coûts permanents confirmés, distincts des dommages soignables. */
(() => {
  const style = document.createElement('style');
  style.textContent = '.permanent-health-sidebar{margin-top:7px;padding:6px 8px;border-left:3px solid #b49a69;font-size:11px;line-height:1.4}.permanent-health-sidebar strong{display:block;color:#e3c990}.permanent-health-sidebar small{display:block;color:#c2c9c2}';
  document.head.append(style);
  function renderPermanentState() {
    const h = P.combat.health;
    const permanent = Number(h.permanentDamage) || 0;
    const maximum = Number(h.death) + permanent;
    const value = document.getElementById('globalHealthDamage');
    const fill = document.getElementById('globalHealthFill');
    if (value && fill && maximum > 0) {
      const remaining = Number(value.textContent.split('/')[0].trim());
      value.textContent = `${remaining} / ${maximum}`;
      value.title = `Vie actuelle / maximum avant coûts permanents · ${permanent} dommage(s) permanent(s)`;
      fill.style.width = `${remaining / maximum * 100}%`;
      const track = fill.parentElement;
      track.setAttribute('aria-valuemax', String(maximum));
      track.setAttribute('aria-valuenow', String(remaining));
      track.setAttribute('aria-valuetext', `${remaining} sur ${maximum}, dont ${permanent} point(s) permanent(s) indisponible(s)`);
      const unconscious = track.querySelector('.unconscious');
      if (unconscious) unconscious.style.left = `${Math.max(0, (h.death - h.unconscious) / maximum * 100)}%`;
    }
    const sidebar = document.querySelector('.sidebar-state');
    if (!sidebar) return;
    let box = document.getElementById('permanentHealthSidebar');
    if (!box) {
      box = document.createElement('div');
      box.id = 'permanentHealthSidebar';
      box.className = 'permanent-health-sidebar';
      sidebar.querySelector('.sidebar-wounds').after(box);
    }
    const title = document.createElement('strong');
    title.textContent = `Dommages permanents · ${permanent}`;
    box.replaceChildren(title);
    for (const source of h.permanentSources || []) {
      const line = document.createElement('small');
      const label = source.label === 'Serment de sang des Quatre Pelles' ? 'Serment des Quatre Pelles' : source.label;
      line.textContent = `${source.points} · ${label}${source.startDate ? ' · depuis le '+source.startDate : ''} — fin ${source.endDate || 'à confirmer'}`;
      box.append(line);
    }
    if (!permanent) box.title = 'Aucun dommage permanent documenté.';
  }
  const previousStrip = healthRenderGlobalStrip;
  healthRenderGlobalStrip = function (...args) {
    const result = previousStrip.apply(this, args);
    renderPermanentState();
    return result;
  };
  function render() {
    const host = document.getElementById('page-home');
    if (!host) return;
    let panel = document.getElementById('permanentHealthDetail');
    if (!panel) {
      panel = document.createElement('details');
      panel.id = 'permanentHealthDetail';
      panel.className = 'card';
      host.append(panel);
    }
    const h = P.combat.health;
    const permanent = h.permanentDamage || 0;
    const rank = P.talentsKnown.find(t => t.name === 'Endurance')?.rank || 0;
    const summary = document.createElement('summary');
    summary.textContent = `Santé · Mort ${h.death} · Inconscience ${h.unconscious} · Dommages permanents ${permanent}`;
    const calculation = document.createElement('p');
    calculation.textContent = `Constitution ${P.attributes.Constitution.value}, Endurance rang ${rank}. Mort : ${h.death + permanent - rank * h.enduranceDeath} + ${rank} × ${h.enduranceDeath} − ${permanent} = ${h.death}. Inconscience : ${h.unconscious + permanent - rank * h.enduranceUnconscious} + ${rank} × ${h.enduranceUnconscious} − ${permanent} = ${h.unconscious}.`;
    const sources = document.createElement('p');
    sources.textContent = (h.permanentSources || []).map(s => `${s.label} · ${s.points} point(s)`).join(' ; ') || 'Aucun dommage permanent documenté.';
    const note = document.createElement('p');
    note.textContent = 'Ces coûts sont déjà déduits des deux seuils. Les récupérations soignent les dommages courants. Les blessures graves restent suivies séparément.';
    panel.replaceChildren(summary, calculation, sources, note);
  }
  const previous = renderHealthState;
  renderHealthState = function (...args) {
    const result = previous.apply(this, args);
    render();
    return result;
  };
  render();
  healthRenderGlobalStrip();
})();
