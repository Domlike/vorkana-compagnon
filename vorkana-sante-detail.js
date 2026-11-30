/* Seuils nets et coûts permanents confirmés, distincts des dommages soignables. */
(() => {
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
})();
