// Týždenný súhrn: čo sa dokončilo, čo je rozpracované, kam išla pozornosť.
window.Wrap = (() => {
  const $ = s => document.querySelector(s);
  const est = t => t.est || 1;
  const h = n => (Math.round(n * 10) / 10).toString().replace('.', ',') + ' h';
  const pl = (n, one, few, many) => n === 1 ? one : n >= 2 && n <= 4 ? few : many;
  const uloh = n => n + ' ' + pl(n, 'úloha', 'úlohy', 'úloh');
  let lastText = '';

  function stats(all, from, to, ds) {
    const inR = ts => ts && ts >= from && ts < to;
    const done = all.filter(t => t.status === 'done' && inR(t.doneAt));
    const touched = t => (t.history || []).some(x => x.s !== 'todo' && inR(x.at));
    const doing = all.filter(t => t.status === 'doing' && t.createdAt < to);
    const created = all.filter(t => inR(t.createdAt));
    const planned = all.filter(t => t.planned && ds.includes(t.planned));
    const plannedDone = planned.filter(t => t.status === 'done' && t.doneAt < to);
    const missed = all.filter(t => t.status !== 'done' && t.due && t.due >= ds[0] && t.due <= ds[6]);
    const stalled = planned.filter(t => t.status === 'todo' && !touched(t));
    const steps = []; for (const t of all) for (const x of t.steps || []) if (x.done && inR(x.doneAt)) steps.push({ t, x });
    return { done, doing, created, planned, plannedDone, missed, stalled, steps };
  }

  function focus(app, list) {
    const m = new Map();
    for (const t of list) { const c = app.catOf(t.cat); const k = c ? c.id : ''; const e = m.get(k) || { name: c ? c.name : 'Bez kategórie', color: c ? c.color : 'var(--soft)', h: 0, n: 0 }; e.h += est(t); e.n++; m.set(k, e); }
    const arr = [...m.values()].sort((a, b) => b.h - a.h);
    const tot = arr.reduce((s, x) => s + x.h, 0) || 1;
    arr.forEach(x => x.pct = Math.round(x.h / tot * 100));
    return arr;
  }

  function render(start, ds) {
    const app = App, all = app.tasks;
    const from = start.getTime(), toD = new Date(start); toD.setDate(toD.getDate() + 7); const to = toD.getTime();
    const prevFrom = new Date(start); prevFrom.setDate(prevFrom.getDate() - 7);
    const s = stats(all, from, to, ds);
    const prevDone = all.filter(t => t.status === 'done' && t.doneAt >= prevFrom.getTime() && t.doneAt < from).length;
    const fc = focus(app, [...s.done, ...s.doing]);
    const doneH = s.done.reduce((a, t) => a + est(t), 0);
    const delta = s.done.length - prevDone;
    const esc = app.esc;

    const lines = [];
    lines.push(s.done.length ? `Dokončené: ${uloh(s.done.length)} (${h(doneH)})` + (prevDone || delta ? `, ${delta > 0 ? 'o ' + delta + ' viac' : delta < 0 ? 'o ' + -delta + ' menej' : 'rovnako'} ako minulý týždeň.` : '.') : 'Tento týždeň zatiaľ nič dokončené.');
    if (fc.length) lines.push('Najviac pozornosti: ' + fc.slice(0, 3).map(x => `${x.name} (${x.pct} %)`).join(', ') + '.');
    if (s.steps.length) { const nt = new Set(s.steps.map(z => z.t.id)).size; lines.push(`Dokončené kroky: ${s.steps.length} v ${uloh(nt).replace(/úloha$/, 'úlohe').replace(/úlohy$/, 'úlohách').replace(/úloh$/, 'úlohách')}.`); }
    if (s.planned.length) lines.push(`Z plánu splnené ${s.plannedDone.length} z ${s.planned.length}.`);
    if (s.doing.length) lines.push(`Rozpracované ostáva: ${uloh(s.doing.length)}.`);
    if (s.missed.length) lines.push(`Po termíne alebo nesplnený deadline: ${uloh(s.missed.length)}.`);

    const li = (t, extra = '') => { const c = app.catOf(t.cat); return `<li><span class="dot" style="--c:${c ? esc(c.color) : 'var(--line)'}"></span><span class="t">${esc(t.title)}</span><span class="x">${extra}</span></li>`; };
    const sec = (title, list, fn) => list.length ? `<section class="wSec"><h3>${title} <span>${list.length}</span></h3><ul>${list.map(fn).join('')}</ul></section>` : '';
    const byDone = s.done.slice().sort((a, b) => a.doneAt - b.doneAt);

    $('#wWrap').innerHTML = `
      <div class="kpis">
        <div><b>${s.done.length}</b><span>dokončené</span></div>
        <div><b>${s.doing.length}</b><span>rozpracované</span></div>
        <div><b>${s.created.length}</b><span>nové</span></div>
        <div><b>${s.planned.length ? Math.round(s.plannedDone.length / s.planned.length * 100) + ' %' : '–'}</b><span>plánu splnené</span></div>
      </div>
      <div class="story">${lines.map(l => `<p>${esc(l)}</p>`).join('')}</div>
      ${fc.length ? `<section class="wSec"><h3>Kam išla pozornosť</h3><div class="focus">${fc.map(x => `<div class="fRow"><span class="fName"><span class="dot" style="--c:${esc(x.color)}"></span>${esc(x.name)}</span><span class="fBar"><i style="width:${x.pct}%;background:${esc(x.color)}"></i></span><span class="fVal">${x.pct} %</span></div>`).join('')}</div><p class="meta">Podľa odhadu času dokončených a rozpracovaných úloh (bez odhadu = 1 h).</p></section>` : ''}
      ${sec('Dokončené', byDone, t => li(t, new Date(t.doneAt).toLocaleDateString('sk-SK', { weekday: 'short' })))}
      ${sec('Rozpracované', s.doing, t => { const si = app.stepInfo(t); return li(t, [si.n ? si.d + '/' + si.n + ' krokov' : '', t.due ? 'do ' + app.fmtDay(t.due) : ''].filter(Boolean).join(' · ')); })}
      ${sec('Nesplnený deadline', s.missed, t => li(t, app.fmtDay(t.due)))}
      ${sec('Naplánované, ale nezačaté', s.stalled, t => li(t, app.fmtDay(t.planned)))}
      ${!s.done.length && !s.doing.length && !s.created.length ? '<p class="empty">V tomto týždni nie sú žiadne záznamy.</p>' : ''}
      <div class="weekBtns"><button type="button" id="wCopy">Kopírovať súhrn ako text</button></div>`;

    const title = $('#wTitle').textContent;
    const list = (head, arr, fn) => arr.length ? `\n${head}:\n` + arr.map(t => '- ' + fn(t)).join('\n') : '';
    lastText = `Týždeň ${title}\n\n` + lines.join('\n') + '\n' +
      (fc.length ? '\nZameranie:\n' + fc.map(x => `- ${x.name}: ${x.pct} % (${h(x.h)})`).join('\n') + '\n' : '') +
      list('Dokončené', byDone, t => t.title) + list('Rozpracované', s.doing, t => { const si = app.stepInfo(t); return t.title + (si.n ? ` (${si.d}/${si.n} krokov)` : ''); }) + list('Nesplnený deadline', s.missed, t => t.title + ' (' + app.fmtDay(t.due) + ')');
  }

  document.addEventListener('click', async e => {
    if (e.target.id !== 'wCopy') return;
    try { await navigator.clipboard.writeText(lastText); App.toast('Súhrn skopírovaný.'); }
    catch (err) { App.toast('Kopírovanie nevyšlo.'); }
  });
  return { render };
})();
