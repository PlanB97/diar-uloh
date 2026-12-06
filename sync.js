// Synchronizácia: zlúči lokálne dáta so súborom data.json v súkromnom GitHub repozitári.
// Pri každom zázname vyhráva novšia zmena (updatedAt). Zmazané úlohy ostávajú ako značka "deleted".
window.Sync = (() => {
  const $ = s => document.querySelector(s);
  const KEY = 'diar-sync', FILE = 'data.json';
  let cfg = {}, timer = null, busy = false, again = false, state = { ok: null, at: null, msg: '' };
  try { cfg = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
  const saveCfg = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };
  const on = () => !!(cfg.repo && cfg.token);
  const b64e = s => btoa(unescape(encodeURIComponent(s)));
  const b64d = s => decodeURIComponent(escape(atob(s.replace(/\s/g, ''))));

  async function snapshot() {
    const [tasks, categories] = await Promise.all([DB.all('tasks'), DB.all('categories')]);
    return { app: 'diar-uloh', version: 1, exportedAt: Date.now(), tasks, categories };
  }

  // Zlúči cudzie dáta do lokálnej databázy. Vráti počet zmenených záznamov.
  async function merge(data) {
    if (!data || !Array.isArray(data.tasks)) throw new Error('Neplatná záloha');
    let n = 0;
    for (const store of ['tasks', 'categories']) {
      const local = new Map((await DB.all(store)).map(x => [x.id, x]));
      for (const r of data[store] || []) {
        if (!r || !r.id) continue;
        const l = local.get(r.id);
        if (!l || (r.updatedAt || 0) > (l.updatedAt || 0)) { await DB.put(store, r); n++; }
      }
    }
    // Rovnako pomenované kategórie z rôznych zariadení spojí do jednej.
    const cats = (await DB.all('categories')).filter(c => !c.deleted).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id.localeCompare(b.id));
    const keep = new Map(), remap = {};
    for (const c of cats) {
      const k = c.name.trim().toLowerCase();
      if (keep.has(k)) { remap[c.id] = keep.get(k); c.deleted = true; c.updatedAt = Date.now(); await DB.put('categories', c); n++; }
      else keep.set(k, c.id);
    }
    if (Object.keys(remap).length) {
      for (const t of await DB.all('tasks')) if (remap[t.cat]) { t.cat = remap[t.cat]; t.updatedAt = Date.now(); await DB.put('tasks', t); n++; }
    }
    if (n) await App.reload();
    return n;
  }

  async function gh(method, body) {
    const r = await fetch(`https://api.github.com/repos/${cfg.repo}/contents/${FILE}`, {
      method, cache: 'no-store',
      headers: { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: body ? JSON.stringify(body) : undefined
    });
    return r;
  }

  async function run() {
    if (!on()) return;
    if (!navigator.onLine) { setState(null, 'Offline, zmeny sa odošlú po pripojení.'); return; }
    if (busy) { again = true; return; }
    busy = true;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        let sha;
        const g = await gh('GET');
        if (g.status === 200) { const j = await g.json(); sha = j.sha; await merge(JSON.parse(b64d(j.content))); }
        else if (g.status !== 404) throw new Error(g.status === 401 ? 'Neplatný kľúč (token).' : g.status === 403 ? 'Kľúč nemá prístup k repozitáru.' : 'GitHub odpovedal chybou ' + g.status);
        const snap = await snapshot();
        const body = JSON.stringify({ ...snap, exportedAt: undefined }, null, 1);
        if (g.status === 200 && cfg.lastBody === body) break; // nič nové
        const p = await gh('PUT', { message: 'sync ' + new Date().toISOString(), content: b64e(body), sha });
        if (p.status === 200 || p.status === 201) { cfg.lastBody = body; saveCfg(); break; }
        if (p.status === 409 || p.status === 422) continue; // medzitým zmena z iného zariadenia
        if (g.status === 404 && p.status === 404) throw new Error('Repozitár neexistuje alebo k nemu kľúč nemá prístup.');
        throw new Error('Zápis zlyhal (' + p.status + ').');
      }
      setState(true);
    } catch (e) {
      setState(false, e.message || 'Synchronizácia zlyhala.');
    } finally {
      busy = false;
      if (again) { again = false; schedule(500); }
    }
  }

  function setState(ok, msg) {
    state = { ok, at: ok ? Date.now() : state.at, msg: msg || '' };
    const dot = $('#syncDot');
    dot.className = 'sdot' + (!on() ? '' : ok === true ? ' ok' : ok === false ? ' err' : ' wait');
    renderState();
  }
  function renderState() {
    const t = state.at ? new Date(state.at).toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' }) : null;
    $('#syncState').textContent = !on() ? 'Automatická synchronizácia je vypnutá.' :
      state.ok === false ? 'Chyba: ' + state.msg : state.msg || (t ? 'Synchronizované o ' + t + '.' : 'Synchronizujem…');
  }

  function schedule(ms = 2500) { if (!on()) return; clearTimeout(timer); timer = setTimeout(run, ms); }

  function start() {
    setState(null);
    run();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(300); });
    addEventListener('online', () => schedule(300));
  }

  // UI
  const dlg = $('#syncDlg');
  $('#syncBtn').addEventListener('click', () => {
    $('#sToken').type = 'password'; $('#sRepo').value = cfg.repo || ''; $('#sToken').value = cfg.token || ''; renderState(); dlg.showModal();
  });
  $('#sSave').addEventListener('click', async () => {
    let repo = $('#sRepo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
    const token = $('#sToken').value.trim();
    if (!repo || !token) { setState(false, 'Vyplň repozitár aj kľúč.'); return; }
    if (!repo.includes('/')) {
      // Doplní meno účtu podľa kľúča.
      try {
        const r = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' } });
        if (!r.ok) throw new Error(r.status === 401 ? 'Neplatný kľúč (token).' : 'Nepodarilo sa zistiť meno účtu.');
        repo = (await r.json()).login + '/' + repo;
        $('#sRepo').value = repo;
      } catch (e) { setState(false, navigator.onLine ? e.message : 'Si offline, skús to po pripojení.'); return; }
    }
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { setState(false, 'Repozitár zadaj v tvare meno/repozitar.'); return; }
    if (repo !== cfg.repo) delete cfg.lastBody;
    cfg.repo = repo; cfg.token = token; saveCfg(); setState(null, 'Synchronizujem…'); run();
  });
  $('#sOff').addEventListener('click', () => { cfg = {}; saveCfg(); $('#sRepo').value = ''; $('#sToken').value = ''; setState(null); });
  $('#sCopyKey').addEventListener('click', async () => {
    const k = $('#sToken').value.trim();
    if (!k) { note('Kľúč tu ešte nie je uložený.'); return; }
    try { await navigator.clipboard.writeText(k); note('Kľúč skopírovaný. Vlož ho na druhom zariadení a potom ho zo správy, cez ktorú si ho poslal, zmaž.'); }
    catch (e) { $('#sToken').type = 'text'; $('#sToken').select(); note('Kopírovanie nevyšlo, kľúč je teraz viditeľný v poli vyššie, skopíruj ho ručne.'); }
  });
  $('#sCopy').addEventListener('click', async () => {
    const txt = JSON.stringify(await snapshot());
    try { await navigator.clipboard.writeText(txt); note('Záloha skopírovaná, vlož ju na druhom zariadení.'); }
    catch (e) { $('#sPaste').value = txt; $('#sPaste').select(); note('Kopírovanie nevyšlo, záloha je v poli nižšie, skopíruj ju ručne.'); }
  });
  $('#sFileBtn').addEventListener('click', async () => {
    const blob = new Blob([JSON.stringify(await snapshot(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'diar-zaloha-' + App.today() + '.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  const note = m => { App.toast(m); $('#syncState').textContent = m; };
  async function importText(txt) {
    try { const n = await merge(JSON.parse(txt)); note(n ? `Načítané, zmenených záznamov: ${n}` : 'Nič nové, všetko už máš.'); $('#sPaste').value = ''; schedule(500); }
    catch (e) { note('Tomuto textu nerozumiem, skontroluj, či je to celá záloha.'); }
  }
  $('#sImport').addEventListener('click', () => { const v = $('#sPaste').value.trim(); if (!v) { note('Najprv vlož do poľa skopírovanú zálohu.'); return; } importText(v); });
  $('#sFile').addEventListener('change', async e => { const f = e.target.files[0]; if (f) importText(await f.text()); e.target.value = ''; });

  return { start, schedule, run };
})();
