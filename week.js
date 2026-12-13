// Týždenný pohľad: rozdelí otvorené úlohy do dní podľa deadlinu, odhadu času a kapacity dní.
window.Week = (() => {
  const $ = s => document.querySelector(s);
  const A = () => window.App;
  const DAYS = ['Pondelok', 'Utorok', 'Streda', 'Štvrtok', 'Piatok', 'Sobota', 'Nedeľa'];
  const DEF_CAP = [3, 3, 3, 3, 3, 1, 0];
  const est = t => t.est || 1;
  const h = n => (Math.round(n * 100) / 100).toString().replace('.', ',') + ' h';
  let cap = DEF_CAP.slice();
  try { const c = JSON.parse(localStorage.getItem('diar-cap')); if (Array.isArray(c) && c.length === 7) cap = c.map(Number); } catch (e) {}

  // Pondelok týždňa; v nedeľu sa predvolene plánuje nasledujúci týždeň.
  function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  const now = new Date();
  let start = mondayOf(now);
  if (now.getDay() === 0) start.setDate(start.getDate() + 7);

  const days = () => [...Array(7)].map((_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return A().ymd(d); });

  function plan() {
    const app = A(), ds = days(), td = app.today();
    const open = app.tasks.filter(t => t.status !== 'done');
    const usable = ds.filter(d => d >= td);
    if (!usable.length) { app.toast('Tento týždeň už prebehol.'); return; }
    const load = {}; ds.forEach(d => load[d] = 0);
    // Úlohy, ktoré si už ručne zaradil na budúce dni tohto týždňa, ostávajú.
    open.filter(t => t.planned && usable.includes(t.planned)).forEach(t => load[t.planned] += est(t));
    const todo = open.filter(t => !t.planned || t.planned < td);
    const rank = t => t.status === 'doing' ? 0 : 1;
    todo.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || rank(a) - rank(b) || a.createdAt - b.createdAt);
    const capOf = d => cap[ds.indexOf(d)];
    const before = todo.map(t => [t, t.planned]);
    let placed = 0, tight = [];
    for (const t of todo) {
      const lastOk = t.due ? usable.filter(d => d <= t.due) : usable;
      const window_ = lastOk.length ? lastOk : (t.due && t.due < usable[0] ? [usable[0]] : null);
      if (!window_) continue; // deadline až po tomto týždni a nie je kam: necháme na neskôr
      let day = window_.find(d => capOf(d) - load[d] >= est(t));
      if (!day) {
        if (!t.due || t.due > ds[6]) continue; // bez naliehavosti: nepreťažujeme
        day = window_.reduce((a, b) => (capOf(b) - load[b] > capOf(a) - load[a] ? b : a));
        tight.push(t);
      }
      t.planned = day; load[day] += est(t); placed++;
    }
    const changed = before.filter(([t, p]) => t.planned !== p);
    Promise.all(changed.map(([t]) => app.saveTask(t))).then(() => {
      app.render();
      const msg = placed ? `Naplánovaných ${placed} úloh` + (tight.length ? `, ${tight.length} sa nezmestí do kapacity pred deadlinom` : '') : 'Nie je čo plánovať, všetko je zaradené.';
      app.toast(msg, changed.length ? async () => { for (const [t, p] of changed) { t.planned = p; await app.saveTask(t); } app.render(); } : null);
    });
  }

  function row(t, ds) {
    const app = A(), c = app.catOf(t.cat);
    const opts = ['<option value="">Nezaradená</option>', ...ds.map((d, i) => `<option value="${d}"${t.planned === d ? ' selected' : ''}>${DAYS[i]}</option>`)].join('');
    return `<li class="wItem" data-id="${app.esc(t.id)}" data-s="${t.status}">
      <span class="dot" style="--c:${c ? app.esc(c.color) : 'var(--line)'}"></span>
      <div class="body" data-act="edit" role="button" tabindex="0"><h3>${app.esc(t.title)}</h3>
        <div class="sub"><span class="st ${t.status}">${app.STATUS[t.status]}</span>${app.dueBadge(t)}<span>${h(est(t))}${t.est ? '' : ' (odhad)'}</span>${(() => { const si = app.stepInfo(t); return si.n ? `<span>${si.d}/${si.n} krokov</span>` : ''; })()}</div></div>
      <select class="move" aria-label="Presunúť na deň">${opts}</select></li>`;
  }

  let tab = 'plan';
  function render() {
    const app = A(); if (!app || $('#weekView').hidden) return;
    const ds = days(), td = app.today(), all = app.tasks;
    const end = app.parseYmd(ds[6]);
    $('#wTitle').textContent = app.parseYmd(ds[0]).toLocaleDateString('sk-SK', { day: 'numeric', month: 'numeric' }) + ' – ' + end.toLocaleDateString('sk-SK', { day: 'numeric', month: 'numeric', year: 'numeric' });
    document.querySelectorAll('.wTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
    $('#wPlanBox').hidden = tab !== 'plan'; $('#wWrap').hidden = tab !== 'wrap';
    if (tab === 'wrap') { Wrap.render(start, ds); return; }
    let totH = 0, totCap = 0;
    $('#wDays').innerHTML = ds.map((d, i) => {
      const list = all.filter(t => t.planned === d).sort((a, b) => (a.status === 'done') - (b.status === 'done') || (a.due || '9999').localeCompare(b.due || '9999'));
      const used = list.filter(t => t.status !== 'done').reduce((s, t) => s + est(t), 0);
      const dues = all.filter(t => t.due === d && t.status !== 'done' && !(t.planned && t.planned <= d));
      totH += used; if (d >= td) totCap += cap[i];
      const pct = cap[i] ? Math.min(100, used / cap[i] * 100) : (used ? 100 : 0);
      const over = used > cap[i];
      return `<section class="day${d === td ? ' today' : ''}${d < td ? ' past' : ''}">
        <header><h3>${DAYS[i]} <span>${app.parseYmd(d).getDate()}. ${app.parseYmd(d).getMonth() + 1}.</span></h3>
          <span class="load${over ? ' over' : ''}">${h(used)} / ${h(cap[i])}</span></header>
        <div class="bar"><i style="width:${pct}%" class="${over ? 'over' : ''}"></i></div>
        <ul>${list.map(t => row(t, ds)).join('') || '<li class="none">Voľno</li>'}</ul>
        ${dues.length ? `<p class="dueNote">Deadline v tento deň, ale úloha nie je naplánovaná včas: ${dues.map(t => app.esc(t.title)).join(', ')}</p>` : ''}
      </section>`;
    }).join('');
    const rest = all.filter(t => t.status !== 'done' && (!t.planned || !ds.includes(t.planned)));
    rest.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    $('#wRest').innerHTML = rest.length ? `<h3>Nezaradené do tohto týždňa (${rest.length})</h3><ul>${rest.map(t => row(t, ds)).join('')}</ul>` : '';
    $('#wInfo').textContent = `Naplánované ${h(totH)} z kapacity ${h(totCap)} na zostávajúce dni. Úlohy bez odhadu počítam ako 1 h.`;
  }

  function capDialog() {
    $('#capList').innerHTML = DAYS.map((d, i) => `<label class="capRow"><span>${d}</span><input type="number" min="0" max="16" step="0.5" inputmode="decimal" value="${cap[i]}" data-i="${i}"></label>`).join('');
    $('#capDlg').showModal();
  }
  $('#capForm').addEventListener('submit', () => {
    document.querySelectorAll('#capList input').forEach(inp => { const v = parseFloat(String(inp.value).replace(',', '.')); cap[+inp.dataset.i] = v >= 0 ? v : 0; });
    try { localStorage.setItem('diar-cap', JSON.stringify(cap)); } catch (e) {}
    render();
  });
  $('#wCapBtn').addEventListener('click', capDialog);
  $('#wPlan').addEventListener('click', plan);
  $('.wTabs').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    tab = b.dataset.t;
    // Súhrn sa predvolene pozerá na aktuálny (končiaci) týždeň, nie na budúci.
    const cur = mondayOf(new Date()); if (tab === 'wrap' && start > cur) start = cur;
    render();
  });
  $('#wPrev').addEventListener('click', () => { start.setDate(start.getDate() - 7); render(); });
  $('#wNext').addEventListener('click', () => { start.setDate(start.getDate() + 7); render(); });
  const view = $('#weekView');
  view.addEventListener('change', async e => {
    if (!e.target.classList.contains('move')) return;
    const t = A().tasks.find(x => x.id === e.target.closest('[data-id]').dataset.id);
    t.planned = e.target.value || null; await A().saveTask(t); A().render();
  });
  view.addEventListener('click', e => {
    const el = e.target.closest('[data-act=edit]'); if (el) A().openTask(el.closest('[data-id]').dataset.id);
  });
  view.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.act === 'edit') { e.preventDefault(); e.target.click(); }
  });
  return { render };
})();
