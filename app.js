{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const now = () => Date.now();
const STATUS = { todo: 'Čaká', doing: 'Rieši sa', done: 'Hotová' };
const NEXT = { todo: 'doing', doing: 'done', done: 'todo' };
const ICON = {
  todo: '',
  doing: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="4" fill="currentColor"/></svg>',
  done: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 10.5l3.5 3.5 7.5-8"/></svg>'
};
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => ymd(new Date());
const dayDiff = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 864e5);
const fmtDay = s => parseYmd(s).toLocaleDateString('sk-SK', { weekday: 'short', day: 'numeric', month: 'numeric' });
function dueBadge(t) {
  if (!t.due || t.status === 'done') return t.due ? `<span>deadline ${fmtDay(t.due)}</span>` : '';
  const d = dayDiff(today(), t.due);
  const cls = d < 0 ? 'late' : d <= 2 ? 'soon' : '';
  const txt = d < 0 ? `po termíne (${fmtDay(t.due)})` : d === 0 ? 'deadline dnes' : d === 1 ? 'deadline zajtra' : 'deadline ' + fmtDay(t.due);
  return `<span class="due ${cls}">${txt}</span>`;
}
const stepInfo = t => { const st = (t.steps || []); return { n: st.length, d: st.filter(x => x.done).length, next: st.find(x => !x.done) }; };
const DEFAULT_CATS = [['Práca', '#2f4bd8'], ['Osobné', '#d0567a'], ['Domácnosť', '#d08a10']];

let tasks = [], cats = [];
const ui = { status: 'active', cat: null, view: 'list', editing: null, undo: null };
try { Object.assign(ui, JSON.parse(localStorage.getItem('diar-ui') || '{}'), { editing: null, undo: null }); } catch (e) {}
const saveUi = () => { try { localStorage.setItem('diar-ui', JSON.stringify({ status: ui.status, cat: ui.cat, view: ui.view })); } catch (e) {} };

const fmt = ts => {
  const d = new Date(ts), t = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  const y = new Date(t); y.setDate(t.getDate() - 1);
  const hm = d.toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' });
  if (same(d, t)) return 'dnes ' + hm;
  if (same(d, y)) return 'včera ' + hm;
  return d.toLocaleDateString('sk-SK', { day: 'numeric', month: 'numeric', year: d.getFullYear() === t.getFullYear() ? undefined : 'numeric' });
};
const catOf = id => cats.find(c => c.id === id && !c.deleted);
const liveCats = () => cats.filter(c => !c.deleted).sort((a, b) => a.name.localeCompare(b.name, 'sk'));
const liveTasks = () => tasks.filter(t => !t.deleted);

const changed = () => window.Sync && Sync.schedule();
async function saveTask(t) { t.updatedAt = now(); await DB.put('tasks', t); changed(); }
async function saveCat(c) { c.updatedAt = now(); await DB.put('categories', c); changed(); }
async function reload() { [tasks, cats] = await Promise.all([DB.all('tasks'), DB.all('categories')]); render(); }

function setStatus(t, s) {
  if (t.status === s) return;
  t.status = s;
  (t.history ||= []).push({ s, at: now() });
  t.doneAt = s === 'done' ? now() : null;
}

function catOptions(sel, selected) {
  sel.innerHTML = '<option value="">Bez kategórie</option>' +
    liveCats().map(c => `<option value="${esc(c.id)}"${c.id === selected ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
}

function render() {
  $('#listView').hidden = ui.view !== 'list';
  $('#weekView').hidden = ui.view !== 'week';
  document.querySelectorAll('.views button').forEach(b => b.classList.toggle('on', b.dataset.v === ui.view));
  if (window.Week) Week.render();
  const live = liveTasks();
  const n = s => live.filter(t => t.status === s).length;
  $('#cTodo').textContent = n('todo'); $('#cDoing').textContent = n('doing'); $('#cDone').textContent = n('done');
  $('#cActive').textContent = n('todo') + n('doing');
  document.querySelectorAll('#statusSeg button').forEach(b => b.classList.toggle('on', b.dataset.s === ui.status));

  if (ui.cat && ui.cat !== 'none' && !catOf(ui.cat)) ui.cat = null;
  $('#catChips').innerHTML = [
    `<button type="button" class="chip${!ui.cat ? ' on' : ''}" data-c="">Všetky</button>`,
    ...liveCats().map(c => `<button type="button" class="chip${ui.cat === c.id ? ' on' : ''}" data-c="${esc(c.id)}"><span class="dot" style="--c:${esc(c.color)}"></span>${esc(c.name)}</button>`),
    `<button type="button" class="chip${ui.cat === 'none' ? ' on' : ''}" data-c="none">Bez kategórie</button>`
  ].join('');

  const keep = addCatSel.value; catOptions(addCatSel, keep || ui.lastCat || '');

  let list = live.filter(t =>
    (ui.status === 'all' || (ui.status === 'active' ? t.status !== 'done' : t.status === ui.status)) &&
    (!ui.cat || (ui.cat === 'none' ? !catOf(t.cat) : t.cat === ui.cat)));
  const rank = { doing: 0, todo: 1, done: 2 };
  const dueKey = t => t.due || '9999';
  list.sort((a, b) => rank[a.status] - rank[b.status] || (a.status === 'done' ? b.doneAt - a.doneAt : dueKey(a).localeCompare(dueKey(b)) || b.createdAt - a.createdAt));

  $('#list').innerHTML = list.map(t => {
    const c = catOf(t.cat);
    const when = t.status === 'done' && t.doneAt ? 'dokončená ' + fmt(t.doneAt) : 'pridaná ' + fmt(t.createdAt);
    return `<li class="item" data-id="${esc(t.id)}" data-s="${t.status}">
      <button type="button" class="mark" data-act="cycle" aria-label="Stav: ${STATUS[t.status]}. Zmeniť na ${STATUS[NEXT[t.status]]}">${ICON[t.status]}</button>
      <div class="body" data-act="edit" role="button" tabindex="0">
        <h3>${esc(t.title)}</h3>
        ${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}
        ${(() => { const si = stepInfo(t); if (!si.n) return ''; return `<div class="prog"><span class="sBar"><i style="width:${Math.round(si.d / si.n * 100)}%"></i></span><span>${si.d}/${si.n} krokov</span></div>${si.next && t.status !== 'done' ? `<div class="nextStep"><button type="button" class="tick" data-act="step" data-step="${esc(si.next.id)}" aria-label="Odškrtnúť krok ${esc(si.next.text)}"></button><span>Ďalej: ${esc(si.next.text)}</span></div>` : ''}`; })()}
        <div class="sub"><span class="st ${t.status}">${STATUS[t.status]}</span>${c ? `<span class="cat"><span class="dot" style="--c:${esc(c.color)}"></span>${esc(c.name)}</span>` : ''}${dueBadge(t)}${t.planned && t.status !== 'done' ? `<span>plán: ${fmtDay(t.planned)}</span>` : ''}${t.est ? `<span>${String(t.est).replace('.', ',')} h</span>` : ''}<span>${when}</span></div>
      </div></li>`;
  }).join('');

  const empty = $('#empty');
  empty.hidden = list.length > 0;
  empty.textContent = live.length ? 'V tomto filtri nie sú žiadne úlohy.' : 'Zatiaľ tu nič nie je. Napíš prvú úlohu do poľa hore.';
}

function toast(msg, undoFn, label = 'Späť') {
  $('#toastMsg').textContent = msg;
  ui.undo = undoFn;
  $('#toastUndo').textContent = label;
  $('#toastUndo').hidden = !undoFn;
  $('#toast').hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { $('#toast').hidden = true; ui.undo = null; }, 5000);
}

const addCatSel = $('#addCat');
$('#addForm').addEventListener('submit', async e => {
  e.preventDefault();
  const title = $('#title').value.trim();
  if (!title) return;
  const t = { id: uid(), title, note: '', status: 'todo', cat: addCatSel.value || null, due: $('#addDue').value || null, est: null, planned: null, createdAt: now(), doneAt: null, history: [{ s: 'todo', at: now() }] };
  ui.lastCat = t.cat;
  tasks.push(t); await saveTask(t);
  $('#title').value = ''; $('#addDue').value = '';
  if (ui.status === 'done') ui.status = 'active';
  render(); $('#title').focus();
});

$('#statusSeg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  ui.status = b.dataset.s; saveUi(); render();
});
$('#catChips').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  ui.cat = b.dataset.c || null; saveUi(); render();
});

$('#list').addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const t = tasks.find(x => x.id === el.closest('.item').dataset.id); if (!t) return;
  if (el.dataset.act === 'step') {
    const step = (t.steps || []).find(x => x.id === el.dataset.step); if (!step) return;
    await toggleStep(t, step, true); render();
    const si = stepInfo(t);
    if (si.d === si.n && t.status !== 'done') toast('Všetky kroky hotové.', async () => { setStatus(t, 'done'); await saveTask(t); render(); }, 'Označiť hotovú');
    else toast(`Krok hotový: ${step.text}`, async () => { await toggleStep(t, step, false); render(); });
    return;
  }
  if (el.dataset.act === 'cycle') {
    const prev = t.status;
    setStatus(t, NEXT[t.status]); await saveTask(t); render();
    toast(`„${t.title}“: ${STATUS[t.status]}`, async () => { setStatus(t, prev); await saveTask(t); render(); });
  } else openTask(t);
});
$('#list').addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.act === 'edit') { e.preventDefault(); e.target.click(); }
});

async function toggleStep(t, step, done) {
  step.done = done; step.doneAt = done ? now() : null;
  if (done && t.status === 'todo') setStatus(t, 'doing');
  await saveTask(t);
}
const taskDlg = $('#taskDlg');
function renderSteps() {
  const t = ui.editing; if (!t) return;
  const st = t.steps || [], si = stepInfo(t);
  $('#tSteps').innerHTML = st.map(x => `<li data-step="${esc(x.id)}" class="${x.done ? 'done' : ''}">
    <input type="checkbox" ${x.done ? 'checked' : ''} aria-label="Hotové">
    <input type="text" value="${esc(x.text)}" maxlength="200" aria-label="Text kroku">
    <button type="button" class="ghost" data-up aria-label="Posunúť vyššie">↑</button>
    <button type="button" class="danger" data-del aria-label="Zmazať krok">✕</button></li>`).join('');
  $('#tStepsCount').textContent = si.n ? `${si.d} z ${si.n} hotových` : '';
  $('#tStepsBar').hidden = !si.n; $('#tStepsBar i').style.width = si.n ? Math.round(si.d / si.n * 100) + '%' : '0';
  $('#tAllDone').hidden = !(si.n && si.d === si.n && t.status !== 'done' && $('#tStatus').value !== 'done');
  const lines = ($('#tNote').value || '').split('\n').map(x => x.trim()).filter(Boolean);
  $('#tNoteToSteps').hidden = lines.length < 2;
}
function addStep() {
  const t = ui.editing, v = $('#tStepNew').value.trim(); if (!t || !v) return;
  (t.steps ||= []).push({ id: uid(), text: v, done: false, doneAt: null });
  $('#tStepNew').value = ''; saveTask(t); renderSteps(); render(); $('#tStepNew').focus();
}
$('#tStepAdd').addEventListener('click', addStep);
$('#tStepNew').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addStep(); } });
$('#tSteps').addEventListener('change', async e => {
  const t = ui.editing, li = e.target.closest('li'); if (!t || !li) return;
  const step = t.steps.find(x => x.id === li.dataset.step); if (!step) return;
  if (e.target.type === 'checkbox') { await toggleStep(t, step, e.target.checked); $('#tStatus').value = t.status; }
  else { const v = e.target.value.trim(); if (v) step.text = v; await saveTask(t); }
  renderSteps(); render();
});
$('#tSteps').addEventListener('click', async e => {
  const t = ui.editing, li = e.target.closest('li'); if (!t || !li) return;
  const i = t.steps.findIndex(x => x.id === li.dataset.step); if (i < 0) return;
  if (e.target.closest('[data-del]')) t.steps.splice(i, 1);
  else if (e.target.closest('[data-up]') && i > 0) t.steps.splice(i - 1, 0, t.steps.splice(i, 1)[0]);
  else return;
  await saveTask(t); renderSteps(); render();
});
$('#tAllDone').addEventListener('click', () => { $('#tStatus').value = 'done'; renderSteps(); $('#taskForm').requestSubmit(); });
$('#tNote').addEventListener('input', () => { if (ui.editing) $('#tNoteToSteps').hidden = $('#tNote').value.split('\n').filter(x => x.trim()).length < 2; });
$('#tNoteToSteps').addEventListener('click', async () => {
  const t = ui.editing; if (!t) return;
  const lines = $('#tNote').value.split('\n').map(x => x.trim()).filter(Boolean);
  for (let line of lines) {
    let done = false;
    const m = line.match(/\s*(-+\s*>|→|–|-|:)\s*hotov[oáé]\s*\.?$/i);
    if (m) { done = true; line = line.slice(0, m.index); }
    line = line.replace(/^([-*•–]|\d+[.)]|\[[ xX]?\])\s*/, '').trim();
    if (line) (t.steps ||= []).push({ id: uid(), text: line, done, doneAt: done ? now() : null });
  }
  $('#tNote').value = ''; t.note = '';
  await saveTask(t); renderSteps(); render();
});
function openTask(t) {
  ui.editing = t;
  $('#tTitle').value = t.title; $('#tNote').value = t.note || ''; $('#tStatus').value = t.status;
  catOptions($('#tCat'), t.cat);
  $('#tDue').value = t.due || ''; $('#tEst').value = t.est || ''; $('#tPlanned').value = t.planned || '';
  const h = (t.history || []).slice(-6).map(x => `${STATUS[x.s]} ${fmt(x.at)}`).join(' · ');
  $('#tMeta').textContent = 'Pridaná ' + fmt(t.createdAt) + (h ? '. História: ' + h : '');
  $('#tStepNew').value = '';
  renderSteps();
  taskDlg.showModal();
}
$('#taskForm').addEventListener('submit', async e => {
  e.preventDefault();
  const t = ui.editing; if (!t) return;
  const title = $('#tTitle').value.trim(); if (!title) return;
  t.title = title; t.note = $('#tNote').value.trim(); t.cat = $('#tCat').value || null;
  t.due = $('#tDue').value || null; t.planned = $('#tPlanned').value || null;
  const est = parseFloat($('#tEst').value.replace(',', '.')); t.est = est > 0 ? est : null;
  setStatus(t, $('#tStatus').value);
  await saveTask(t); taskDlg.close(); render();
});
$('#tCancel').addEventListener('click', () => taskDlg.close());
$('#tDelete').addEventListener('click', async () => {
  const t = ui.editing; if (!t) return;
  t.deleted = true; await saveTask(t); taskDlg.close(); render();
  toast('Úloha zmazaná', async () => { t.deleted = false; await saveTask(t); render(); });
});

const catDlg = $('#catDlg');
function renderCats() {
  $('#catList').innerHTML = liveCats().map(c => `<li data-id="${esc(c.id)}">
    <input type="color" value="${esc(c.color)}" aria-label="Farba">
    <input type="text" value="${esc(c.name)}" maxlength="40" aria-label="Názov kategórie">
    <button type="button" class="danger" data-del aria-label="Zmazať kategóriu ${esc(c.name)}">Zmazať</button></li>`).join('') ||
    '<li class="meta">Zatiaľ žiadne kategórie.</li>';
}
$('#catBtn').addEventListener('click', () => { renderCats(); catDlg.showModal(); });
$('#catList').addEventListener('change', async e => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  const c = cats.find(x => x.id === li.dataset.id);
  const name = li.querySelector('input[type=text]').value.trim();
  if (name) c.name = name;
  c.color = li.querySelector('input[type=color]').value;
  await saveCat(c); render();
});
$('#catList').addEventListener('click', async e => {
  if (!e.target.closest('[data-del]')) return;
  const c = cats.find(x => x.id === e.target.closest('li').dataset.id);
  c.deleted = true; await saveCat(c); renderCats(); render();
  toast(`Kategória „${c.name}“ zmazaná`, async () => { c.deleted = false; await saveCat(c); renderCats(); render(); });
});
async function addCat() {
  const name = $('#newCat').value.trim(); if (!name) return;
  const c = { id: uid(), name, color: $('#newCatColor').value, createdAt: now() };
  cats.push(c); await saveCat(c);
  $('#newCat').value = ''; renderCats(); render();
}
$('#addCatBtn').addEventListener('click', addCat);
$('#newCat').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addCat(); } });
document.querySelector('.views').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  ui.view = b.dataset.v; saveUi(); render();
});
window.App = { stepInfo, reload, get tasks() { return liveTasks(); }, catOf, esc, saveTask, render, openTask: id => openTask(tasks.find(t => t.id === id)), toast, STATUS, ymd, parseYmd, today, fmtDay, dueBadge };
$('#toastUndo').addEventListener('click', () => { const f = ui.undo; $('#toast').hidden = true; ui.undo = null; f && f(); });

(async () => {
  try {
    [tasks, cats] = await Promise.all([DB.all('tasks'), DB.all('categories')]);
    if (!cats.length && !tasks.length && !localStorage.getItem('diar-seeded')) {
      for (const [name, color] of DEFAULT_CATS) { const c = { id: 'def-' + name.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase(), name, color, createdAt: 0 }; cats.push(c); await saveCat(c); }
      localStorage.setItem('diar-seeded', '1');
    }
    DB.persist();
    window.Sync && Sync.start();
  } catch (e) {
    $('#empty').hidden = false;
    $('#empty').textContent = 'Úložisko v tomto prehliadači nie je dostupné, úlohy sa neuložia.';
  }
  render();
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
