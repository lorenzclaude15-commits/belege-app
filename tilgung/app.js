// Tilgungs-App: Oberfläche, Eingaben, Pflicht-Sondertilgung, Vorschlag, Excel-Export
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt0 = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const fmt2 = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const eur = (v, d) => (d ? fmt2 : fmt0).format(Math.round((+v || 0) * 100) / 100 || 0);
const plain = (v, d) => (+v || 0).toLocaleString('de-DE', { minimumFractionDigits: d ? 2 : 0, maximumFractionDigits: d ? 2 : 0 }); // Tabellen ohne €-Zeichen, damit sie aufs Handy passen
const up = v => eur(Math.ceil((+v || 0) - 0.01)); // Pflichtbeträge immer aufrunden, damit es sicher reicht
const pct = v => `${(+v || 0).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} %`;
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, '0');
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const nowM = () => Calc.ym(todayIso());
const dmy = s => { const [y, m, d] = s.split('-'); return `${d}.${m}.${y}`; };
const my = m => `${MONTHS[m % 12]} ${Math.floor(m / 12)}`;

// Zahlen wie "7.500", "7500,50" oder "7500.5" verstehen
function parseNum(s) {
  s = String(s ?? '').trim().replace(/\s|€|%/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}
const numStr = v => (v || v === 0 ? String(Math.round(v * 100) / 100).replace('.', ',') : '');

const S = { view: 'home', loan: null, mode: 'year' };
const D = () => Store.data;
const color = id => COLORS[Math.max(0, Calc.loans(D()).findIndex(l => l.id === id)) % COLORS.length];
const dot = l => `<span class="dot" style="background:${color(l.id)}"></span>`;
const follow = () => Calc.num(D().settings.follow ?? 4);
const rowsOf = l => Calc.schedule(l, Calc.extrasOf(D(), l.id), follow());

function defaults() {
  return { v: 1, settings: { follow: 4, reuse: true, updatedAt: 0 }, loans: [], extras: [], plans: {}, local: { pristine: true } };
}
async function persist() {
  if (D().local?.pristine) delete D().local.pristine;
  try { await Store.save(); } catch (e) { toast('Speichern fehlgeschlagen: ' + e.message); }
  refresh();
  scheduleSync();
}
const setSetting = patch => { Object.assign(D().settings, patch, { updatedAt: Date.now() }); return persist(); };
const planOf = y => D().plans[y] || {};
const setPlan = (y, patch) => { D().plans[y] = { ...planOf(y), ...patch, updatedAt: Date.now() }; return persist(); };

// ---------- Synchronisation ----------
const syncReady = () => !!(Store.unlocked && D().local?.sync?.token && D().local?.sync?.pass);
function scheduleSync() {
  clearTimeout(scheduleSync.t);
  if (syncReady()) scheduleSync.t = setTimeout(() => syncNow(false), 2500);
}
async function syncNow(loud) {
  if (!syncReady() || syncNow.busy) return;
  if (!navigator.onLine) { if (loud) toast('Offline, Abgleich später'); return; }
  syncNow.busy = true;
  try {
    const merged = await Sync.run(D());
    if (!Store.unlocked) return;
    // Was während des Abgleichs eingegeben wurde, bleibt erhalten
    Store.data = { ...Sync.merge(D(), merged), local: merged.local };
    await Store.save();
    if (!document.activeElement?.matches('input, textarea, select')) refresh();
    if (loud) toast('Abgeglichen');
  } catch (e) {
    if (loud) toast(e.message); else console.warn('Sync', e);
  } finally { syncNow.busy = false; }
}

function toast(text, ms = 3500) {
  $('#toastText').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { $('#toast').hidden = true; }, ms);
}

// ---------- Sperre ----------
function showLock(mode) {
  const el = $('#lock'), setup = mode === 'setup';
  el.hidden = false;
  el.innerHTML = `
    <img class="logo" src="icons/icon-192.png" alt="">
    <h2>${setup ? 'PIN festlegen' : 'Tilgung'}</h2>
    <p class="hint">${setup ? 'Mindestens 6 Ziffern. Damit werden deine Daten auf diesem Gerät verschlüsselt. Ohne PIN kommt niemand an die Zahlen, auch du nicht, also gut merken.' : 'PIN eingeben'}</p>
    <input id="pin1" type="password" inputmode="numeric" autocomplete="off" placeholder="••••••" aria-label="PIN">
    ${setup ? '<input id="pin2" type="password" inputmode="numeric" autocomplete="off" placeholder="wiederholen" aria-label="PIN wiederholen">' : ''}
    <div class="err" id="pinErr"></div>
    <button class="big primary" id="pinGo">${setup ? 'Loslegen' : 'Entsperren'}</button>`;
  const go = async () => {
    const p1 = $('#pin1').value.trim();
    $('#pinErr').textContent = '';
    if (setup) {
      if (!/^\d{6,}$/.test(p1)) { $('#pinErr').textContent = 'Bitte mindestens 6 Ziffern.'; return; }
      if (p1 !== $('#pin2').value.trim()) { $('#pinErr').textContent = 'Die beiden PINs sind verschieden.'; return; }
      $('#pinGo').disabled = true;
      await Store.create(p1, defaults());
    } else {
      $('#pinGo').disabled = true;
      try { await Store.unlock(p1); } catch (e) {
        $('#pinGo').disabled = false; $('#pin1').value = '';
        $('#pinErr').textContent = 'PIN falsch.'; return;
      }
    }
    el.hidden = true; el.innerHTML = '';
    await importFromLink(setup);
    show(S.view);
    syncNow(false);
  };
  $('#pinGo').onclick = go;
  el.querySelectorAll('input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }));
  setTimeout(() => $('#pin1')?.focus(), 50);
}
function lockNow() {
  Store.lock();
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  document.querySelectorAll('.view').forEach(v => { v.innerHTML = ''; });
  showLock('unlock');
}

// ---------- Navigation ----------
const VIEWS = {
  home: ['Start', renderHome], loans: ['Kredite', renderLoans], costs: ['Gesamtkosten', renderCosts], must: ['Pflicht-Sondertilgung', renderMust],
  advice: ['Vorschlag', renderAdvice], biz: ['Geschäftskredite', renderBiz], more: ['Mehr', renderMore],
};
function show(view) {
  S.view = view;
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'view-' + view; });
  document.querySelectorAll('.bottomnav [data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $('#title').textContent = VIEWS[view][0];
  refresh();
  window.scrollTo(0, 0);
}
function refresh() {
  if (!Store.unlocked) return;
  if (!['more', 'biz'].includes(S.view) && !Calc.loans(D()).length) return renderEmpty($('#view-' + S.view));
  VIEWS[S.view][1]();
}
function renderEmpty(el) {
  el.innerHTML = `<div class="card empty"><div class="big-emoji">🏡</div><h2>Noch keine Kredite</h2>
    <p>Öffne den Startwerte-Link, lade eine Startdatei oder trage die Kredite unter „Mehr“ ein. Ist die App schon auf einem anderen Gerät eingerichtet, reicht dort das Einschalten der Synchronisation.</p>
    <button class="big primary" data-a="load">📂 Startdatei laden</button><button class="big" data-a="more">⚙️ Zu „Mehr“</button></div>`;
  el.querySelector('[data-a=load]').onclick = () => $('#restoreInput').click();
  el.querySelector('[data-a=more]').onclick = () => show('more');
}

// ---------- Start ----------
function renderHome() {
  const el = $('#view-home'), data = D(), m = nowM(), year = Calc.yearOf(m), L = Calc.loans(data);
  const info = L.map(l => {
    const rows = rowsOf(l), running = Calc.started(l, m), last = rows[rows.length - 1];
    const ty = rows.filter(r => Calc.yearOf(r.m) === year && r.m <= m);
    return { l, rows, running, bal: running ? Calc.balanceAt(l, rows, m) : 0, end: last && last.bal <= 0 ? last.m : null,
      paid: ty.reduce((a, r) => a + r.principal + r.extra, 0), int: ty.reduce((a, r) => a + r.interest, 0) };
  });
  const sum = k => info.reduce((a, x) => a + x[k], 0), soon = info.filter(x => !x.running);
  const Y = Calc.planYear(data, m), mon = m % 12, remind = Y === year && mon >= 9 && !planOf(Y).done && L.some(l => Calc.isFixed(l) && Calc.capOf(l) > 0 && Calc.yearsLeft(l, Y)[0] === Y);
  const ends = info.map(x => x.end), debtFree = ends.every(e => e != null) ? Math.max(...ends) : null;

  el.innerHTML = `
    ${remind ? `<button class="banner" data-go="advice"><span style="font-size:26px">🔔</span><span><b>Sondertilgung ${Y} steht an</b><br><span class="small">Das Recht verfällt am 31.12.${Y}. Hier tippen für den Vorschlag.</span></span></button>` : ''}
    <div class="card hero">
      <div class="lbl">Restschuld heute</div>
      <div class="total">${eur(sum('bal'))}</div>
      ${soon.length ? `<div class="small muted">dazu ${eur(soon.reduce((a, x) => a + Calc.num(x.l.principal), 0))} ab Auszahlung (${esc([...new Set(soon.map(x => my(x.l.payout ? Calc.ym(x.l.payout) : Calc.ym(x.l.first))))].join(', '))})</div>` : ''}
    </div>
    <div class="kpis">
      <div class="kpi"><div class="l">Getilgt ${year}</div><div class="v">${eur(sum('paid'))}</div><div class="s">bis heute</div></div>
      <div class="kpi"><div class="l">Zinsen ${year}</div><div class="v">${eur(sum('int'))}</div><div class="s">bis heute</div></div>
      <div class="kpi"><div class="l">Raten pro Monat</div><div class="v">${eur(info.filter(x => x.running && x.bal > 0).reduce((a, x) => a + Calc.paymentAt(x.l, Math.max(m, Calc.ym(x.l.first))), 0))}</div><div class="s">derzeit</div></div>
      <div class="kpi"><div class="l">Schuldenfrei</div><div class="v">${debtFree ? my(debtFree) : 'offen'}</div><div class="s">ohne weitere Sondertilgung</div></div>
    </div>
    <div class="cols">
      ${info.map(x => { const p = Calc.num(x.l.principal), done = x.running && p ? 1 - x.bal / p : 0; return `<button class="card" style="text-align:left;border:0;width:100%" data-loan="${esc(x.l.id)}">
        <div class="loanhead"><h2>${dot(x.l)}${esc(x.l.name)}</h2><span class="muted small">${pct(x.l.rate)}</span></div>
        <div class="bignum">${x.running ? eur(x.bal) : eur(p)}</div>
        <div class="prog"><i style="width:${(done * 100).toFixed(1)}%;background:${color(x.l.id)}"></i></div>
        <div class="small muted">${x.running ? `${Math.round(done * 100)} % getilgt` : `Auszahlung ${my(Calc.ym(x.l.payout || x.l.first))}`} · ${x.end ? `bezahlt ${my(x.end)}` : 'Rate reicht nicht'}</div></button>`; }).join('')}
    </div>
    <div class="card"><h2>Restschuld am Jahresende</h2><div id="homeChart"></div>
      <p class="hint small">Mit den bisher eingetragenen Sondertilgungen. Nach der Zinsbindung gerechnet mit ${pct(follow())} Anschlusszins und gleicher Rate.</p></div>`;
  const last = Math.max(...info.map(x => (x.rows.length ? Calc.yearOf(x.rows[x.rows.length - 1].m) : year))), ys = [];
  for (let y = year; y <= last && ys.length < 60; y++) ys.push(y);
  Charts.stacked($('#homeChart'), ys, info.map(x => ({ name: x.l.name, color: color(x.l.id), values: ys.map(y => { const e = y * 12 + 11; return Calc.started(x.l, e) ? Calc.balanceAt(x.l, x.rows, e) : 0; }) })), 'Restschuld aller Kredite je Jahresende');
  el.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => show(b.dataset.go); });
  el.querySelectorAll('[data-loan]').forEach(b => { b.onclick = () => { S.loan = b.dataset.loan; show('loans'); }; });
}

// ---------- Kredite ----------
function withRequired(l) {
  // Plan mit eingetragenen Zahlungen plus Pflicht-Sondertilgung (höchstens die Jahresgrenze)
  const data = D(), ex = Calc.extrasOf(data, l.id), Y = Calc.planYear(data, nowM()), r = Calc.required(data, l, Y, null);
  if (!r.done) r.years.forEach(y => { const v = Math.min(r.cap, y === Y ? r.now : r.later) - Calc.paidInYear(data, l.id, y); if (v > 0) ex.set(Calc.slot(y), (ex.get(Calc.slot(y)) || 0) + v); });
  return Calc.schedule(l, ex, follow());
}
function renderLoans() {
  const el = $('#view-loans'), L = Calc.loans(D()), l = L.find(x => x.id === S.loan) || L[0];
  S.loan = l.id;
  const rows = rowsOf(l), fixed = Calc.isFixed(l), m = nowM();
  const list = S.mode === 'year' ? Calc.byYear(rows).map(a => ({ k: a.year, hit: a.year === Calc.yearOf(m), ...a })) : rows.map(r => ({ k: my(r.m), hit: r.m === m, ...r }));
  const extras = Calc.live(D().extras).filter(e => e.loanId === l.id).sort((a, b) => b.date.localeCompare(a.date));
  el.innerHTML = `
    <div class="chips" style="margin-bottom:12px">${L.map(x => `<button class="chip ${x.id === l.id ? 'on' : ''}" data-pick="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>
    <div class="cols">
      <div class="card"><h2>${dot(l)}${esc(l.name)}</h2><div class="breakdown">
        <div class="ln"><span class="m">Darlehen</span><span>${eur(l.principal, 1)}</span></div>
        <div class="ln"><span class="m">Sollzins</span><span>${pct(l.rate)}</span></div>
        <div class="ln"><span class="m">Rate</span><span>${eur(Calc.paymentAt(l, Math.max(m, Calc.ym(l.first))), 1)}</span></div>
        ${fixed ? `<div class="ln"><span class="m">Zins fest bis</span><span>${my(Calc.ym(l.fixedUntil))}</span></div>
        <div class="ln"><span class="m">Sondertilgung pro Jahr</span><span>bis ${eur(Calc.capOf(l))}</span></div>
        <div class="ln"><span class="m">Restschuld dann</span><b>${eur(Calc.balanceAt(l, rows, Calc.ym(l.fixedUntil)), 1)}</b></div>` : ''}
        <div class="ln"><span class="m">Zinsen gesamt</span><span>${eur(rows.reduce((a, r) => a + r.interest, 0))}</span></div>
      </div></div>
      <div class="card"><h2>Verlauf</h2><div id="loanChart"></div></div>
    </div>
    <div class="card"><div class="loanhead"><h2>Geleistete Sondertilgungen</h2><button class="small-btn" id="exAdd">＋ Eintragen</button></div>
      ${extras.length ? `<div class="breakdown">${extras.map(e => `<button class="ln" style="width:100%;background:none;border-left:0;border-right:0;border-bottom:0" data-extra="${esc(e.id)}"><span class="m">${dmy(e.date)}</span><b>${eur(e.amount, 1)} ✏️</b></button>`).join('')}</div>` : '<p class="hint">Noch keine eingetragen.</p>'}</div>
    <div class="card"><h2>Tilgungsplan</h2>
      <div class="seg"><button data-mode="year" class="${S.mode === 'year' ? 'on' : ''}">Jahre</button><button data-mode="month" class="${S.mode === 'month' ? 'on' : ''}">Monate</button></div>
      <div class="scroll-x"><table class="tbl"><thead><tr><th>${S.mode === 'year' ? 'Jahr' : 'Monat'}</th><th>Rate</th><th>Zinsen</th><th>Tilgung</th><th>Sonder</th><th>Rest</th></tr></thead>
      <tbody>${list.map(r => `<tr class="${r.hit ? 'hit' : ''}"><td>${r.k}</td><td>${plain(r.pay)}</td><td>${plain(r.interest)}</td><td>${plain(r.principal)}</td><td>${r.extra ? plain(r.extra) : '–'}</td><td>${plain(r.bal)}</td></tr>`).join('')}</tbody></table></div>
      ${`<p class="hint small">Beträge in Euro, gerundet.${fixed ? ` Ab ${my(Calc.ym(l.fixedUntil) + 1)} mit ${pct(follow())} Anschlusszins gerechnet.` : ''}</p>`}</div>`;
  const ys = [...new Set(rows.map(r => Calc.yearOf(r.m)))], at = rs => ys.map(y => Calc.balanceAt(l, rs, y * 12 + 11));
  const series = [{ name: fixed ? 'Wie bisher eingetragen' : 'Restschuld', color: color(l.id), values: at(rows) }];
  if (fixed && Calc.capOf(l)) series.push({ name: 'Mit Pflicht-Sondertilgung', color: 'var(--text)', dash: true, values: at(withRequired(l)) });
  Charts.lines($('#loanChart'), ys, series, `Restschuld ${l.name}`);
  el.querySelectorAll('[data-pick]').forEach(b => { b.onclick = () => { S.loan = b.dataset.pick; renderLoans(); }; });
  el.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => { S.mode = b.dataset.mode; renderLoans(); }; });
  el.querySelectorAll('[data-extra]').forEach(b => { b.onclick = () => openExtra(b.dataset.extra); });
  $('#exAdd').onclick = () => openExtra(null, l.id);
}

// ---------- Gesamtkosten ----------
// Es zählen nur Sondertilgungen, die bis heute wirklich geleistet sind. Geplante oder nötige Beträge bleiben außen vor.
function costOf(l, rate) {
  const m = nowM(), today = todayIso(), data = { ...D(), extras: Calc.live(D().extras).filter(e => e.date <= today) };
  const ex = Calc.extrasOf(data, l.id), rows = Calc.schedule(l, ex, rate), plain0 = Calc.schedule(l, new Map(), rate);
  const sum = (rs, f) => rs.reduce((a, r) => a + f(r), 0), int = r => r.interest, all = r => r.pay + r.extra;
  const last = rows[rows.length - 1], ok = !!last && last.bal <= 0, ok0 = plain0.length > 0 && plain0[plain0.length - 1].bal <= 0;
  const past = rows.filter(r => r.m <= m), fixEnd = l.fixedUntil ? Calc.ym(l.fixedUntil) : Infinity;
  return { l, rows, ok, end: ok ? last.m : null, principal: Calc.num(l.principal), interest: sum(rows, int), total: sum(rows, all), paid: sum(past, all), paidInt: sum(past, int),
    after: sum(rows.filter(r => r.m > fixEnd), int), extra: sum(past, r => r.extra), saved: ok && ok0 ? sum(plain0, int) - sum(rows, int) : 0, sooner: ok && ok0 ? plain0.length - rows.length : 0 };
}
function renderCosts() {
  const el = $('#view-costs'), m = nowM(), all = Calc.loans(D()).map(l => costOf(l, follow())), run = all.filter(c => !(c.ok && c.end < m)), C = run.filter(c => c.ok), bad = run.filter(c => !c.ok);
  if (!run.length) { el.innerHTML = '<div class="card empty">Alle Kredite sind bezahlt. 🎉</div>'; return; }
  const sum = k => C.reduce((a, c) => a + c[k], 0), ln = (t, v, b) => `<div class="ln"><span class="m">${t}</span>${b ? `<b>${v}</b>` : `<span>${v}</span>`}</div>`;
  const later = C.some(c => c.after > 0.5);
  el.innerHTML = `
    <div class="card hero"><div class="lbl">Gesamtkosten aller laufenden Kredite</div><div class="total">${eur(sum('total'))}</div>
      <div class="small muted">${eur(sum('principal'))} Darlehen + <b>${eur(sum('interest'))} Zinsen</b></div></div>
    ${bad.length ? `<div class="note bad" style="margin-bottom:12px">Nicht mitgezählt: ${bad.map(c => esc(c.l.name)).join(', ')}. Die Rate deckt die Zinsen nicht.</div>` : ''}
    <div class="kpis">
      <div class="kpi"><div class="l">Bisher gezahlt</div><div class="v">${eur(sum('paid'))}</div><div class="s">davon ${eur(sum('paidInt'))} Zinsen</div></div>
      <div class="kpi"><div class="l">Noch zu zahlen</div><div class="v">${eur(sum('total') - sum('paid'))}</div><div class="s">davon ${eur(sum('interest') - sum('paidInt'))} Zinsen</div></div>
      <div class="kpi"><div class="l">Sondertilgungen</div><div class="v">${eur(sum('extra'))}</div><div class="s">bis heute geleistet</div></div>
      <div class="kpi"><div class="l">Dadurch gespart</div><div class="v">${eur(sum('saved'))}</div><div class="s">Zinsen über die Laufzeit</div></div>
    </div>
    <div class="cols">${C.map(c => `<div class="card"><div class="loanhead"><h2>${dot(c.l)}${esc(c.l.name)}</h2><span class="muted small">${pct(c.l.rate)}</span></div>
      <div class="bignum">${eur(c.total)}</div><div class="small muted">bezahlt ${my(c.end)}${Calc.started(c.l, m) ? '' : `, Auszahlung ${my(Calc.ym(c.l.payout || c.l.first))}`}</div>
      <div class="breakdown" style="margin-top:8px">${ln('Darlehen', eur(c.principal))}${ln('Zinsen gesamt', eur(c.interest), 1)}
        ${c.after > 0.5 ? ln(`davon bis ${my(Calc.ym(c.l.fixedUntil))} (fest)`, eur(c.interest - c.after)) + ln('davon danach (geschätzt)', eur(c.after)) : ''}
        ${ln('Zinsaufschlag auf das Darlehen', pct(Math.round(c.interest / (c.principal || 1) * 1000) / 10))}
        ${ln('Bisher gezahlt', eur(c.paid))}${ln('Noch zu zahlen', eur(c.total - c.paid))}
        ${c.extra ? ln('Sondertilgungen bis heute', eur(c.extra)) + ln('Dadurch gesparte Zinsen', eur(c.saved)) + (c.sooner ? ln('Früher bezahlt um', `${c.sooner} ${c.sooner === 1 ? 'Monat' : 'Monate'}`) : '') : ''}</div></div>`).join('')}</div>
    ${sum('interest') > 0.5 ? '<div class="card"><h2>Zinsen pro Jahr</h2><div id="costChart"></div></div>' : ''}
    ${later ? `<div class="card"><h2>Je nach Anschlusszins</h2><table class="tbl"><thead><tr><th>Zins nach der Bindung</th><th>Zinsen</th><th>Gesamtkosten</th></tr></thead><tbody>
      ${[...new Set([2, 3, 4, 5, 6, 7, 8, follow()])].sort((a, b) => a - b).map(z => { const q = C.map(c => costOf(c.l, z)), fine = q.every(x => x.ok); return `<tr class="${z === follow() ? 'hit' : ''}"><td>${pct(z)}</td><td>${fine ? eur(q.reduce((a, x) => a + x.interest, 0)) : '–'}</td><td>${fine ? eur(q.reduce((a, x) => a + x.total, 0)) : 'Rate zu klein'}</td></tr>`; }).join('')}</tbody></table>
      <p class="hint small">Bis zum Ende der Zinsbindung steht der Zinssatz fest. Danach ist mit ${pct(follow())} gerechnet, einstellbar unter „Vorschlag“.</p></div>` : ''}
    <p class="hint small">Eingerechnet sind nur Sondertilgungen, die bis heute eingetragen und geleistet sind. Künftige Sondertilgungen senken die Kosten weiter. Die Monatsraten laufen unverändert, bis alles bezahlt ist.</p>`;
  if ($('#costChart')) {
    const withInt = C.filter(c => c.interest > 0.5), a = Math.min(...withInt.map(c => Calc.yearOf(c.rows[0].m))), b = Math.max(...withInt.map(c => Calc.yearOf(c.end))), ys = [];
    for (let y = a; y <= b; y++) ys.push(y);
    Charts.stacked($('#costChart'), ys, withInt.map(c => { const by = new Map(Calc.byYear(c.rows).map(x => [x.year, x.interest])); return { name: c.l.name, color: color(c.l.id), values: ys.map(y => by.get(y) || 0) }; }), 'Zinsen je Jahr und Kredit', '');
  }
}

// ---------- Pflicht-Sondertilgung ----------
// Frei werdende Raten zinsfreier Kredite, je Jahr bis einschließlich November zusammengezählt (Dezember zählt zum Folgejahr)
function freed(y) {
  return Calc.loans(D()).filter(l => !Calc.num(l.rate)).reduce((a, l) => {
    const rows = rowsOf(l), end = rows.length ? rows[rows.length - 1].m : Infinity;
    let n = 0; for (let k = Calc.slot(y) - 11; k <= Calc.slot(y); k++) if (k > end) n++;
    return a + n * Calc.num(l.payment);
  }, 0);
}
function status(r) {
  if (!r.feasible) return ['bad', 'reicht nicht mehr'];
  return r.later > r.cap * 0.95 ? ['warn', 'sehr knapp'] : ['ok', 'machbar'];
}
function renderMust() {
  const el = $('#view-must'), data = D(), Y = Calc.planYear(data, nowM()), plan = planOf(Y), given = plan.now || {};
  const items = Calc.loans(data).filter(l => Calc.isFixed(l) && Calc.capOf(l) > 0).sort((a, b) => Calc.ym(a.fixedUntil) - Calc.ym(b.fixedUntil))
    .map(l => ({ l, r: Calc.required(data, l, Y, given[l.id] ?? null), base: Calc.required(data, l, Y, null) })).filter(x => !x.r.done);
  if (!items.length) { el.innerHTML = '<div class="card empty">Kein Kredit mit laufender Zinsbindung und Sondertilgungsrecht.</div>'; return; }
  const amount = (x, y) => (x.r.years.includes(y) ? (y === Y ? x.r.now : x.r.later) : 0);
  const years = []; for (let y = Y; y <= Math.max(...items.map(x => x.r.years[x.r.years.length - 1])); y++) years.push(y);

  el.innerHTML = `
    <div class="card hero"><div class="lbl">So viel muss jedes Jahr mindestens fließen</div>
      <div class="total">${up(items.reduce((a, x) => a + Math.ceil(x.base.even), 0))}</div>
      <div class="small muted">jeden November ab ${Y}, bis ${my(Calc.ym(items[0].l.fixedUntil))}. ${items.length > 1 ? 'Danach weniger. ' : ''}So ist jeder Kredit am Ende seiner Zinsbindung bezahlt.</div></div>
    <div class="cols">${items.map(({ l, r, base }) => {
      const st = status(r), last = r.years[r.years.length - 1], own = given[l.id] != null, thisActive = r.years[0] === Y;
      const steps = [0, 0.25, 0.5, 0.75, 1].map(k => Math.round(r.cap * k)).filter(v => v >= r.paid);
      return `<div class="card">
        <div class="loanhead"><h2>${dot(l)}${esc(l.name)}</h2><span class="pill ${st[0]}">${st[1]}</span></div>
        <div class="small muted">bezahlt bis ${my(Calc.ym(l.fixedUntil))} · noch ${r.years.length} ${r.years.length === 1 ? 'Termin' : 'Termine'} (${r.years[0]}–${last})</div>
        <div class="bignum" style="margin-top:8px">${up(base.even)}</div><div class="small muted">pro Jahr, wenn es jedes Jahr gleich viel ist</div>
        <div class="small muted">erlaubt sind ${eur(r.cap)} pro Jahr · ohne Sondertilgung bleiben ${eur(r.open)} offen</div>
        ${thisActive ? `<label class="field"><span>Was ist ${Y} möglich?${r.paid ? ` (${eur(r.paid)} schon eingetragen)` : ''}</span>
          <input inputmode="decimal" data-now="${esc(l.id)}" value="${own ? numStr(given[l.id]) : ''}" placeholder="noch offen"></label>` : ''}
        ${r.restYears ? (own || r.paid || !thisActive ? `<div class="note ${st[0] === 'bad' ? 'bad' : st[0] === 'ok' ? 'ok' : ''}">${r.feasible
          ? (r.later > 0 ? `Dann brauchst du ab ${thisActive ? Y + 1 : r.years[0]} <b>${up(r.later)} pro Jahr</b> (${r.restYears} Jahre).` : 'Dann ist keine weitere Sondertilgung mehr nötig.')
          : `Nötig wären danach ${up(r.later)} pro Jahr, erlaubt sind ${eur(r.cap)}. Selbst mit dem Höchstbetrag bleiben <b>${eur(r.openAtCap)}</b> offen.`}</div>` : '')
          : `<div class="note">Letzter Termin: Nötig sind noch ${up(base.even)}.</div>`}
        ${thisActive && r.restYears && r.minNow > r.paid ? `<p class="hint small">⚠️ Damit es noch aufgeht, müssen ${Y} mindestens <b>${eur(Math.ceil(r.minNow / 10) * 10)}</b> fließen.${r.minNow > r.cap ? ' Das liegt über der Jahresgrenze.' : ''}</p>` : ''}
        ${thisActive && r.restYears ? `<table class="tbl" style="margin-top:8px"><thead><tr><th>Wenn ${Y} …</th><th>dann ab ${Y + 1} pro Jahr</th></tr></thead><tbody>
          ${steps.map(v => { const q = Calc.required(data, l, Y, v); return `<tr><td>${eur(v)}</td><td class="${q.feasible ? '' : 'badtxt'}">${up(q.later)}${q.feasible ? '' : ' ⚠️ über der Grenze'}</td></tr>`; }).join('')}</tbody></table>` : ''}
      </div>`; }).join('')}</div>
    <div class="card"><h2>Jahr für Jahr</h2><div class="scroll-x"><table class="tbl"><thead><tr><th>Jahr</th>${items.map(x => `<th>${esc(x.l.name)}</th>`).join('')}<th>Summe</th><th>frei</th><th>noch nötig</th></tr></thead><tbody>
      ${years.map(y => { const v = items.map(x => amount(x, y)), t = v.reduce((a, b) => a + Math.ceil(b - 0.01), 0), f = freed(y); return `<tr class="${y === Y ? 'hit' : ''}"><td>${y}</td>${v.map((a, i) => `<td class="${a > items[i].r.cap + 0.5 ? 'badtxt' : ''}">${a > 0.01 ? plain(Math.ceil(a - 0.01)) : '–'}</td>`).join('')}<td><b>${plain(t)}</b></td><td>${f ? plain(f) : '–'}</td><td>${plain(Math.max(0, t - f))}</td></tr>`; }).join('')}
      </tbody></table></div><p class="hint small">Beträge in Euro. „Frei“ ist die Monatsrate zinsfreier Kredite, sobald diese bezahlt sind. Trag oben ein, was ${Y} möglich ist, dann passt sich die Tabelle an. Jede eingetragene Zahlung rechnet die Folgejahre neu.</p></div>`;
  el.querySelectorAll('[data-now]').forEach(i => { i.onchange = () => {
    const now = { ...given }, l = items.find(x => x.l.id === i.dataset.now).l;
    if (i.value.trim() === '') delete now[l.id];
    else { const v = Math.max(0, parseNum(i.value)); now[l.id] = Math.min(v, Calc.capOf(l)); if (v > Calc.capOf(l)) toast(`Erlaubt sind höchstens ${eur(Calc.capOf(l))} pro Jahr`); }
    setPlan(Y, { now });
  }; });
}

// ---------- Vorschlag ----------
function renderAdvice() {
  const el = $('#view-advice'), data = D(), Y = Calc.planYear(data, nowM()), plan = planOf(Y), s = data.settings;
  const L = Calc.loans(data).filter(l => Calc.capOf(l) > 0 && l.fixedUntil).sort((a, b) => Calc.ym(a.fixedUntil) - Calc.ym(b.fixedUntil));
  if (!L.length) { el.innerHTML = '<div class="card empty">Kein Kredit mit Sondertilgungsrecht.</div>'; return; }
  const has = plan.budget != null, budget = Calc.num(plan.budget), later = plan.later != null ? Calc.num(plan.later) : budget;
  const a = has ? Calc.advise(data, Y, budget, later, follow(), s.reuse !== false) : null;
  const first = L[0], long = L[L.length - 1], got = (r, l) => Calc.num(r.alloc[Y]?.[l.id]), paid = l => Calc.paidInYear(data, l.id, Y);
  const endAll = r => (r.finished ? my(r.end) : 'offen');
  let out = '';
  if (a) {
    const sum = L.reduce((x, l) => x + got(a.safe, l), 0), already = L.reduce((x, l) => x + paid(l), 0), left = Math.max(0, budget - already - sum);
    const same = Math.abs(a.cost) < 1, need = Calc.required(data, first, Y, null);
    out = `<div class="card"><h2>Mein Vorschlag für November ${Y}</h2>
        ${L.map(l => `<div class="due"><div class="d">${dot(l)}</div><div><div class="t">${esc(l.name)}</div><div class="s">${pct(l.rate)} · Grenze ${eur(Calc.capOf(l))}${paid(l) ? ` · ${eur(paid(l))} schon eingetragen` : ''}</div></div>
          <div class="a">${eur(got(a.safe, l))}${got(a.safe, l) >= 1 ? `<br><button class="small-btn" data-book="${esc(l.id)}" data-amt="${got(a.safe, l).toFixed(2)}">✓ überwiesen</button>` : ''}</div></div>`).join('')}
        ${left >= 1 ? `<div class="note">${eur(left)} bleiben übrig. Mehr ist wegen der Jahresgrenzen nicht möglich.</div>` : ''}
        <p class="hint small">${budget + 0.5 < need.even ? `Alles geht zuerst in „${esc(first.name)}“. Für „bezahlt bis ${my(Calc.ym(first.fixedUntil))}“ wären ${up(need.even)} pro Jahr nötig.` : `„${esc(first.name)}“ bekommt genau so viel, dass er bis ${my(Calc.ym(first.fixedUntil))} bezahlt ist. Der Rest geht in den teuersten Kredit.`}</p>
      </div>
      <div class="card"><h2>Was kostet die Absicherung?</h2>
        <div class="bignum">${same ? 'Nichts' : eur(Math.abs(a.cost))} <span class="small muted" style="font-weight:400">${same ? 'beide Wege sind gleich' : a.cost > 0 ? 'mehr Zinsen über die Gesamtlaufzeit' : 'weniger Zinsen, Absichern spart sogar Geld'}</span></div>
        <div class="scroll-x"><table class="tbl" style="margin-top:8px"><thead><tr><th></th><th>Absichern</th><th>${esc(long.name)} zuerst</th></tr></thead><tbody>
          ${L.map(l => `<tr><td>${Y}: ${esc(l.name)}</td><td>${eur(got(a.safe, l))}</td><td>${eur(got(a.fast, l))}</td></tr>`).join('')}
          ${L.map(l => `<tr><td>Offen ${my(Calc.ym(l.fixedUntil))}: ${esc(l.name)}</td><td>${eur(a.safe.at[l.id].atEnd)}</td><td>${eur(a.fast.at[l.id].atEnd)}</td></tr>`).join('')}
          <tr><td>Alles bezahlt</td><td>${endAll(a.safe)}</td><td>${endAll(a.fast)}</td></tr>
          <tr class="sum"><td>Zinsen gesamt</td><td>${eur(a.safe.interest)}</td><td>${eur(a.fast.interest)}</td></tr></tbody></table></div>
        <h3 style="margin-top:16px">Je nach Anschlusszins</h3>
        <table class="tbl"><thead><tr><th>Zins nach der Bindung</th><th>Absichern kostet (+) oder spart (−)</th></tr></thead><tbody>
          ${[2, 3, 4, 5, 6, 7, 8].map(z => { const c = Math.round(Calc.advise(data, Y, budget, later, z, s.reuse !== false).cost) || 0; return `<tr class="${z === follow() ? 'hit' : ''}"><td>${z} %</td><td>${c > 0 ? '+' : c < 0 ? '−' : ''}${eur(Math.abs(c))}</td></tr>`; }).join('')}</tbody></table>
        <p class="hint small">Beide Wege setzen gleich viel Geld ein: alle Raten laufen weiter, bis alles bezahlt ist. Kredite dürfen 10 Jahre nach Auszahlung mit 6 Monaten Frist frei getilgt werden (§ 489 BGB). Ungenutztes Geld bringt keine Zinsen. Planungshilfe, keine Finanzberatung.</p></div>`;
  }
  el.innerHTML = `
    <div class="card"><h2>Kapital für Sondertilgung</h2>
      <div class="two"><label class="field"><span>Im Jahr ${Y} verfügbar</span><input id="bud" inputmode="decimal" value="${has ? numStr(budget) : ''}" placeholder="z. B. 15.000"></label>
      <label class="field"><span>In den Folgejahren pro Jahr</span><input id="later" inputmode="decimal" value="${plan.later != null ? numStr(plan.later) : ''}" placeholder="${has ? numStr(budget) : 'gleich viel'}"></label></div>
      <label class="field"><span>Angenommener Zins nach der Zinsbindung: <b id="fLbl">${pct(follow())}</b></span><input id="fol" type="range" min="1" max="8" step="0.25" value="${follow()}"></label>
      <label class="switch"><input id="reuse" type="checkbox" ${s.reuse !== false ? 'checked' : ''}> Frei werdende Raten zinsfreier Kredite mitnutzen</label>
      ${has ? '' : `<div class="note">Trag ein, was ${Y} möglich ist. Dann rechne ich die beste Aufteilung aus.</div>`}</div>
    ${out ? `<div class="cols">${out}</div>` : ''}
    <div class="card"><label class="switch"><input id="done" type="checkbox" ${plan.done ? 'checked' : ''}> Sondertilgung ${Y} ist erledigt (Hinweis ausblenden)</label></div>`;
  $('#bud').onchange = e => setPlan(Y, { budget: e.target.value.trim() === '' ? null : Math.max(0, parseNum(e.target.value)) });
  $('#later').onchange = e => setPlan(Y, { later: e.target.value.trim() === '' ? null : Math.max(0, parseNum(e.target.value)) });
  $('#fol').oninput = e => { $('#fLbl').textContent = pct(e.target.value); };
  $('#fol').onchange = e => setSetting({ follow: +e.target.value });
  $('#reuse').onchange = e => setSetting({ reuse: e.target.checked });
  $('#done').onchange = e => setPlan(Y, { done: e.target.checked });
  el.querySelectorAll('[data-book]').forEach(b => { b.onclick = () => openExtra(null, b.dataset.book, +b.dataset.amt); });
}

// ---------- Geschäftskredite ----------
const KINDS = { tilgung: 'Gleiche Tilgung plus Zinsen', annuitaet: 'Gleiche Rate (Annuität)', end: 'Rückzahlung am Ende' };
const EVERY = { 1: 'monatlich', 3: 'vierteljährlich', 6: 'halbjährlich', 12: 'jährlich' };
const newBiz = name => ({ id: uid(), biz: true, name, principal: null, rate: null, kind: 'tilgung', every: 3, payout: '', first: '', payment: null, end: '', fixedUntil: '', updatedAt: Date.now() });
function renderBiz() {
  const el = $('#view-biz'), L = Calc.bizLoans(D()), m = nowM(), old = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.id));
  const X = L.map((l, i) => {
    const missing = Calc.bizMissing(l), rows = missing.length ? [] : Calc.bizSchedule(l, follow()), past = rows.filter(r => r.m <= m), sum = (rs, k) => rs.reduce((a, r) => a + r[k], 0);
    return { l, c: COLORS[i % COLORS.length], missing, rows, ok: rows.length > 0, running: !!l.payout && m >= Calc.ym(l.payout), bal: rows.length ? Calc.bizBalance(l, rows, m) : 0,
      next: rows.find(r => r.m > m), interest: sum(rows, 'interest'), paidInt: sum(past, 'interest'), rest: rows.length ? rows[rows.length - 1].bal : 0 };
  });
  const ok = X.filter(x => x.ok), run = ok.filter(x => x.running), opt = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}" ${String(v) === k ? 'selected' : ''}>${t}</option>`).join('');
  const f = (l, k, label, type) => `<label class="field"><span>${label}</span><input data-b="${esc(l.id)}" data-k="${k}" ${type ? `type="${type}"` : 'inputmode="decimal" placeholder="offen"'} value="${esc(type ? l[k] || '' : numStr(l[k]))}"></label>`;
  const ln = (t, v, b) => `<div class="ln"><span class="m">${t}</span>${b ? `<b>${v}</b>` : `<span>${v}</span>`}</div>`;
  el.innerHTML = `
    ${run.length ? `<div class="card hero"><div class="lbl">Restschuld Geschäftskredite heute</div><div class="total">${eur(run.reduce((a, x) => a + x.bal, 0))}</div><div class="small muted">getrennt von den Hauskrediten gerechnet</div></div>` : ''}
    <div class="cols">${X.map(x => { const { l } = x, year = Calc.yearOf(m), ty = x.rows.filter(r => Calc.yearOf(r.m) === year), last = x.rows[x.rows.length - 1], firstRepay = x.rows.find(r => r.principal > 0); return `<div class="card">
      <div class="loanhead"><h2><span class="dot" style="background:${x.c}"></span>${esc(l.name)}</h2><span class="pill ${x.missing.length ? 'warn' : 'ok'}">${x.missing.length ? 'offen' : x.running ? 'läuft' : 'geplant'}</span></div>
      <div class="bignum">${x.ok && x.running ? eur(x.bal) : l.principal ? eur(l.principal) : '–'}</div>
      <div class="small muted">${[x.ok && x.running ? `von ${eur(l.principal)}` : l.principal ? 'geplanter Betrag' : 'Betrag offen', l.rate != null && l.rate !== '' ? pct(l.rate) : 'Zinssatz offen', EVERY[l.every], 'keine Sondertilgung'].join(' · ')}</div>
      ${x.missing.length ? `<div class="note">Noch einzutragen: ${esc(x.missing.join(', '))}. Dann rechnet die App den Tilgungsplan.</div>`
        : !x.ok ? '<div class="note bad">Mit diesen Angaben ist kein Plan möglich. Die Rate deckt die Zinsen nicht.</div>'
        : `<div class="breakdown" style="margin-top:8px">
          ${x.next ? ln(`Nächste Zahlung Ende ${my(x.next.m)}`, eur(x.next.pay, 1), 1) + ln('davon Zinsen / Tilgung', `${eur(x.next.interest)} / ${eur(x.next.principal)}`) : ''}
          ${firstRepay && firstRepay.m > m ? ln('Erste Tilgung', my(firstRepay.m)) : ''}
          ${x.next && x.running ? ln('Im Schnitt pro Monat, nächste 12 Monate', eur(x.rows.filter(r => r.m > m && r.m <= m + 12).reduce((a, r) => a + r.pay, 0) / 12)) : ''}
          ${x.running ? ln(`Zinsen ${year}`, eur(ty.reduce((a, r) => a + r.interest, 0))) : ''}
          ${ln('Zinsen gesamt', eur(x.interest), 1)}${ln('Noch zu zahlende Zinsen', eur(x.interest - x.paidInt))}
          ${ln('Gesamtkosten mit Zinsen', eur(Calc.num(l.principal) + x.interest), 1)}
          ${x.rest > 0 ? ln(`Offen Ende ${my(last.m)}`, eur(x.rest), 1) : ln('Bezahlt', my(last.m))}</div>
          ${x.rest > 0 ? '<div class="note bad">Mit dieser Rate ist der Kredit am Laufzeitende nicht bezahlt.</div>' : ''}`}
      <details data-id="${esc(l.id)}" ${old.has(l.id) || (x.missing.length && !el.dataset.seen) ? 'open' : ''}><summary class="setrow"><b class="spacer">Konditionen</b><span class="muted">▾</span></summary><div class="setgrid">
        ${f(l, 'name', 'Name', 'text')}
        <div class="two">${f(l, 'principal', 'Kreditbetrag')}${f(l, 'rate', 'Sollzins in %')}</div>
        <label class="field"><span>Rückzahlung</span><select data-b="${esc(l.id)}" data-k="kind">${opt(KINDS, l.kind)}</select></label>
        <div class="two"><label class="field"><span>Zahlung</span><select data-b="${esc(l.id)}" data-k="every">${opt(EVERY, l.every)}</select></label>
        ${l.kind === 'end' ? '' : f(l, 'payment', l.kind === 'annuitaet' ? 'Rate je Termin' : 'Tilgung je Termin')}</div>
        <div class="two">${f(l, 'payout', 'Ausgezahlt Ende', 'month')}${l.kind === 'end' ? '' : f(l, 'first', 'Erste Tilgung Ende', 'month')}</div>
        <div class="two">${f(l, 'end', 'Laufzeitende', 'month')}${f(l, 'fixedUntil', 'Zins fest bis', 'month')}</div>
        <p class="hint small">${l.kind === 'end' ? 'Bis zum Laufzeitende fallen nur Zinsen an.' : 'Ist der Betrag je Termin noch offen, reicht das Laufzeitende. Vor der ersten Tilgung fallen nur Zinsen an.'}</p>
        <button class="text danger" data-bdel="${esc(l.id)}">Geschäftskredit entfernen</button></div></details></div>`; }).join('')}</div>
    ${L.length ? '' : '<div class="card empty"><h2>Noch keine Geschäftskredite</h2><p>Die Felder kannst du auch leer lassen, bis die Konditionen feststehen.</p></div>'}
    <button class="big" id="bizAdd">＋ Geschäftskredit anlegen</button>
    ${ok.length ? `<div class="card" style="margin-top:14px"><h2>Restschuld am Jahresende</h2><div id="bizChart"></div></div>
    ${ok.map(x => `<div class="card"><h2>Zahlungsplan ${esc(x.l.name)}</h2><div class="scroll-x"><table class="tbl"><thead><tr><th>Jahr</th><th>Zahlung</th><th>Zinsen</th><th>Tilgung</th><th>Rest</th></tr></thead><tbody>
      ${Calc.byYear(x.rows).map(a => `<tr class="${a.year === Calc.yearOf(m) ? 'hit' : ''}"><td>${a.year}</td><td>${plain(a.pay)}</td><td>${plain(a.interest)}</td><td>${plain(a.principal)}</td><td>${plain(a.bal)}</td></tr>`).join('')}</tbody></table></div><p class="hint small">Beträge in Euro, gerundet. Alle einzelnen Termine stehen im Excel-Export unter ⚙️.</p></div>`).join('')}` : ''}`;
  if (L.length) el.dataset.seen = 1;
  if (ok.length) {
    const ys = [], a = Math.min(...ok.map(x => Calc.yearOf(Calc.ym(x.l.payout)))), b = Math.max(...ok.map(x => Calc.yearOf(x.rows[x.rows.length - 1].m)));
    for (let y = a; y <= b; y++) ys.push(y);
    Charts.stacked($('#bizChart'), ys, ok.map(x => ({ name: x.l.name, color: x.c, values: ys.map(y => Calc.bizBalance(x.l, x.rows, y * 12 + 11)) })), 'Restschuld der Geschäftskredite je Jahresende');
  }
  el.querySelectorAll('[data-b]').forEach(i => { i.onchange = () => {
    const l = D().loans.find(q => q.id === i.dataset.b), k = i.dataset.k, v = i.value.trim();
    l[k] = ['principal', 'rate', 'payment'].includes(k) ? (v === '' ? null : Math.max(0, parseNum(v))) : k === 'every' ? +v : v;
    l.updatedAt = Date.now(); persist();
  }; });
  el.querySelectorAll('[data-bdel]').forEach(b => { b.onclick = () => { if (confirm('Geschäftskredit entfernen?')) { Object.assign(D().loans.find(q => q.id === b.dataset.bdel), { deleted: true, updatedAt: Date.now() }); persist(); } }; });
  $('#bizAdd').onclick = () => { const l = newBiz(`${L.length + 1}. Geschäftskredit`); D().loans.push(l); persist().then(() => { const d = [...el.querySelectorAll('details')].find(q => q.dataset.id === l.id); if (d) d.open = true; }); };
}

// ---------- Sondertilgung eintragen ----------
function openExtra(id, loanId, amount) {
  const data = D(), L = Calc.loans(data).filter(l => Calc.num(l.rate) > 0 || l.id === loanId);
  if (!L.length) { toast('Bitte zuerst einen Kredit anlegen'); return; }
  const e = id ? data.extras.find(x => x.id === id) : { loanId: loanId || L[0].id, date: todayIso(), amount: amount || 0 };
  $('#entryBody').innerHTML = `<h2>${id ? 'Sondertilgung ändern' : 'Sondertilgung eintragen'}</h2>
    <label class="field"><span>Kredit</span><select id="xLoan">${L.map(l => `<option value="${esc(l.id)}" ${l.id === e.loanId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
    <div class="two"><label class="field"><span>Überwiesen am</span><input id="xDate" type="date" value="${esc(e.date)}"></label>
    <label class="field"><span>Betrag</span><input id="xAmt" inputmode="decimal" value="${e.amount ? numStr(e.amount) : ''}" placeholder="0"></label></div>
    <div id="xWarn"></div>
    <button class="big primary" id="xSave">Speichern</button>
    ${id ? '<button class="text danger" id="xDel">Löschen</button>' : ''}<button class="text" id="xCancel">Abbrechen</button>`;
  const dlg = $('#entryDlg');
  const check = () => {
    const l = L.find(x => x.id === $('#xLoan').value), date = $('#xDate').value, v = parseNum($('#xAmt').value);
    let msg = '', block = false;
    if (!date || !(v > 0)) block = true;
    else if (Calc.ym(date) < Calc.ym(l.first)) { msg = `Dieser Kredit startet erst ${my(Calc.ym(l.first))}.`; block = true; }
    else {
      const y = +date.slice(0, 4), other = Calc.paidInYear(data, l.id, y) - (id && e.loanId === l.id && +e.date.slice(0, 4) === y ? Calc.num(e.amount) : 0);
      if (Calc.capOf(l) && Calc.ym(date) < Calc.freeFrom(l) && other + v > Calc.capOf(l)) msg = `Damit wären es ${y} zusammen ${eur(other + v)}. Erlaubt sind ${eur(Calc.capOf(l))} pro Jahr.`;
    }
    $('#xWarn').innerHTML = msg ? `<div class="note bad">${esc(msg)}</div>` : '';
    $('#xSave').disabled = block;
    return !block;
  };
  $('#entryBody').querySelectorAll('input,select').forEach(i => { i.oninput = check; });
  $('#xSave').onclick = () => {
    if (!check()) return;
    const rec = { id: id || uid(), loanId: $('#xLoan').value, date: $('#xDate').value, amount: parseNum($('#xAmt').value), updatedAt: Date.now() };
    if (id) Object.assign(e, rec); else data.extras.push(rec);
    dlg.close(); persist(); toast('Gespeichert, alle Pläne sind neu gerechnet');
  };
  if (id) $('#xDel').onclick = () => { Object.assign(e, { deleted: true, updatedAt: Date.now() }); dlg.close(); persist(); };
  $('#xCancel').onclick = () => dlg.close();
  check(); dlg.showModal();
}

// ---------- Mehr ----------
const stepsText = l => (l.steps || []).map(s => `${s.from}: ${numStr(s.payment)}`).join('\n');
function renderMore() {
  const el = $('#view-more'), data = D(), L = Calc.loans(data), opened = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.id));
  const f = (l, k, label, val, type) => `<label class="field"><span>${label}</span><input data-l="${esc(l.id)}" data-k="${k}" ${type ? `type="${type}"` : 'inputmode="decimal"'} value="${esc(val)}"></label>`;
  el.innerHTML = `
    <div class="card"><h2>Kredite</h2>
      ${L.map(l => `<details data-id="${esc(l.id)}" ${opened.has(l.id) ? 'open' : ''}><summary class="setrow">${dot(l)}<b class="spacer">${esc(l.name)}</b><span class="muted">${eur(l.principal)} ▾</span></summary><div class="setgrid">
        ${f(l, 'name', 'Name', l.name, 'text')}
        <div class="two">${f(l, 'principal', 'Darlehen', numStr(l.principal))}${f(l, 'rate', 'Sollzins in %', numStr(l.rate))}</div>
        <div class="two">${f(l, 'payment', 'Monatsrate', numStr(l.payment))}${f(l, 'cap', 'Sondertilgung max. pro Jahr', numStr(l.cap))}</div>
        <div class="two">${f(l, 'payout', 'Auszahlung', l.payout || '', 'month')}${f(l, 'first', 'Erste Rate', l.first || '', 'month')}</div>
        ${f(l, 'fixedUntil', 'Zins fest bis (leer bei zinsfrei)', l.fixedUntil || '', 'month')}
        <label class="field"><span>Geänderte Raten, je Zeile „JJJJ-MM: Betrag“</span><textarea data-l="${esc(l.id)}" data-k="steps">${esc(stepsText(l))}</textarea></label>
        <button class="text danger" data-del="${esc(l.id)}">Kredit entfernen</button></div></details>`).join('') || '<p class="hint">Noch keine Kredite.</p>'}
      <button class="big" id="loanAdd">＋ Kredit anlegen</button></div>
    <div class="card"><h2>Export und Sicherung</h2>
      <button class="big" id="xls">📗 Excel mit allen Tilgungsplänen</button>
      <button class="big" id="ics">🗓️ Erinnerungen als Kalenderdatei</button>
      <button class="big" id="bak">💾 Sicherung speichern</button>
      <button class="big" id="res">📂 Sicherung oder Startdatei laden</button>
      <p class="hint small">Die Sicherung ist mit deiner PIN verschlüsselt. Die Kalenderdatei enthält keine Beträge.</p></div>
    <div class="card"><h2>Handy und PC synchronisieren</h2>
      ${data.local?.sync?.token ? `<p class="hint small">Eingerichtet. ${data.local.sync.last ? 'Zuletzt abgeglichen ' + new Date(data.local.sync.last).toLocaleString('de-DE') : 'Noch nicht abgeglichen'}.</p>
        <button class="big" id="syncGo">🔄 Jetzt abgleichen</button><button class="text danger" id="syncOff">Schlüssel ändern oder Synchronisation ausschalten</button>`
    : `<p class="hint small">Beide Geräte gleichen sich über ein geheimes GitHub-Gist ab. Dort liegt nur ein verschlüsselter Block, lesbar nur mit deinem Sync-Passwort. Du kannst denselben GitHub-Schlüssel wie in der Rücklagen-App nehmen. Auf beiden Geräten müssen Schlüssel und Passwort gleich sein.</p>
        <label class="field"><span>GitHub-Schlüssel (Token mit Recht „gist“)</span><input id="syncTok" autocomplete="off" placeholder="ghp_…"></label>
        <label class="field"><span>Sync-Passwort (mind. 10 Zeichen)</span><input id="syncPass" type="password" autocomplete="new-password"></label>
        <button class="big primary" id="syncSet">Synchronisation einschalten</button>`}</div>
    <div class="card"><h2>Sicherheit</h2><p class="hint small">Alle Daten liegen verschlüsselt (AES-256) auf diesem Gerät. Die App sperrt sich nach 3 Minuten im Hintergrund.</p>
      <button class="big" id="pinChg">🔑 PIN ändern</button><button class="text danger" id="wipe">Alle Daten auf diesem Gerät löschen</button></div>`;
  el.querySelectorAll('[data-l]').forEach(i => { i.onchange = () => {
    const l = data.loans.find(x => x.id === i.dataset.l), k = i.dataset.k, v = i.value.trim();
    if (k === 'steps') l.steps = v.split('\n').map(t => t.match(/^\s*(\d{4}-(?:0[1-9]|1[0-2]))\s*:\s*(.+)$/)).filter(Boolean).map(t => ({ from: t[1], payment: parseNum(t[2]) }));
    else if (k === 'first' && !v) { toast('Die erste Rate braucht ein Datum'); return renderMore(); }
    else l[k] = ['principal', 'rate', 'payment', 'cap'].includes(k) ? Math.max(0, parseNum(v)) : v;
    l.updatedAt = Date.now(); persist();
  }; });
  el.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => { if (confirm('Kredit entfernen?')) { Object.assign(data.loans.find(x => x.id === b.dataset.del), { deleted: true, updatedAt: Date.now() }); persist(); } }; });
  $('#loanAdd').onclick = () => { const t = todayIso().slice(0, 7); data.loans.push({ id: uid(), name: 'Neuer Kredit', principal: 0, rate: 0, payment: 0, cap: 0, payout: t, first: t, fixedUntil: '', updatedAt: Date.now() }); persist(); };
  $('#xls').onclick = exportExcel;
  $('#ics').onclick = exportIcs;
  $('#bak').onclick = async () => deliver(new Blob([await Store.backup()], { type: 'application/json' }), `Tilgung_Sicherung_${todayIso()}.json`, 'Verschlüsselt mit deiner PIN');
  $('#res').onclick = () => $('#restoreInput').click();
  $('#syncGo')?.addEventListener('click', () => syncNow(true).then(renderMore));
  $('#syncOff')?.addEventListener('click', async () => {
    if (!confirm('Synchronisation hier ausschalten? Die Daten auf diesem Gerät bleiben erhalten.')) return;
    delete D().local.sync; await Store.save(); renderMore();
  });
  $('#syncSet')?.addEventListener('click', async () => {
    const token = $('#syncTok').value.trim(), pass = $('#syncPass').value;
    if (!/^(ghp_|github_pat_|gho_)/.test(token)) { toast('Das sieht nicht nach einem GitHub-Schlüssel aus'); return; }
    if (pass.length < 10) { toast('Sync-Passwort braucht mindestens 10 Zeichen'); return; }
    const btn = $('#syncSet'); btn.disabled = true; btn.textContent = 'Prüfe …';
    try {
      Store.data = await Sync.run({ ...D(), local: { ...(D().local || {}), sync: { token, pass } } });
      await Store.save(); toast('Synchronisation eingeschaltet');
    } catch (e) {
      toast(e.message + '. Bitte Schlüssel und Passwort prüfen.', 6000);
      btn.disabled = false; btn.textContent = 'Synchronisation einschalten'; return;
    }
    renderMore();
  });
  $('#pinChg').onclick = async () => {
    const p = prompt('Neue PIN (mindestens 6 Ziffern)');
    if (p == null) return;
    if (!/^\d{6,}$/.test(p.trim())) { toast('PIN braucht mindestens 6 Ziffern'); return; }
    if (prompt('Neue PIN wiederholen') !== p) { toast('PINs stimmen nicht überein'); return; }
    await Store.changePin(p.trim()); toast('PIN geändert');
  };
  $('#wipe').onclick = () => {
    if (prompt('Wirklich alles löschen? Dann LÖSCHEN eintippen.') !== 'LÖSCHEN') return;
    Store.wipe(); location.reload();
  };
}

// ---------- Startdatei, Sicherung, Startwerte-Link ----------
const valid = o => !!(o && o.settings && Array.isArray(o.loans));
async function restore(file) {
  const text = await file.text();
  let obj;
  try {
    const box = JSON.parse(text), pin = box.format === 'tilgung-v1' ? prompt('PIN, mit der die Sicherung erstellt wurde') : '';
    if (pin == null) return;
    obj = await Store.readBackup(text, pin);
  } catch (e) { toast('Datei lässt sich nicht lesen (falsche PIN?)'); return; }
  if (!valid(obj)) { toast('Das ist keine Datei der Tilgungs-App'); return; }
  if (Calc.loans(D()).length && !confirm('Daten aus der Datei übernehmen? Die aktuellen Daten werden ersetzt.')) return;
  await applyData(obj);
}
async function applyData(obj) {
  const t = Date.now(), stamp = list => (list || []).map(x => ({ ...x, updatedAt: t }));
  const had = D(), noBiz = !obj.loans.some(l => l.biz); // ältere Dateien kennen keine Geschäftskredite, dann bleiben die vorhandenen
  const keepGone = (old, neu) => [...neu, ...(old || []).filter(o => !neu.some(n => n.id === o.id)).map(o => (o.biz && noBiz ? o : { ...o, deleted: true, updatedAt: t }))];
  // Neue Zeitstempel, damit die Übernahme auch beim Abgleich mit dem anderen Gerät gewinnt
  Store.data = { v: 1, settings: { ...defaults().settings, ...obj.settings, updatedAt: t }, loans: keepGone(had.loans, stamp(obj.loans)), extras: keepGone(had.extras, stamp(obj.extras)),
    plans: Object.fromEntries(Object.entries({ ...Object.fromEntries(Object.keys(had.plans || {}).map(k => [k, {}])), ...(obj.plans || {}) }).map(([k, v]) => [k, { ...v, updatedAt: t }])), local: had.local };
  await persist();
  toast('Daten übernommen');
}
// …/tilgung/#start=<komprimierte Daten>. Der Teil nach # wird nie an einen Server geschickt.
// #start= ersetzt alles, #add= ergänzt nur, was noch fehlt, und ändert nichts Vorhandenes.
const LINK = location.hash.match(/^#(start|add)=(.+)$/), LINK_DATA = LINK && LINK[2];
window.addEventListener('hashchange', () => { if (/^#(start|add)=/.test(location.hash)) location.reload(); });
async function addMissing(obj) {
  const have = Calc.loans(D()).length > 0, t = Date.now();
  const neu = obj.loans.filter(l => (l.biz || !have) && !D().loans.some(o => o.id === l.id && !o.deleted)).map(l => ({ ...l, updatedAt: t }));
  if (!neu.length) { toast('Schon alles vorhanden, nichts geändert'); return; }
  D().loans = [...D().loans.filter(o => !neu.some(n => n.id === o.id)), ...neu];
  if (neu.some(l => l.biz)) S.view = 'biz';
  await persist();
  toast('Kredite ergänzt');
}
async function importFromLink(fresh) {
  if (!LINK_DATA || importFromLink.done) return;
  importFromLink.done = true;
  history.replaceState(null, '', location.pathname + location.search);
  let obj;
  try {
    const b64 = LINK_DATA.replace(/-/g, '+').replace(/_/g, '/'), bytes = Uint8Array.from(atob(b64 + '==='.slice((b64.length + 3) % 4)), c => c.charCodeAt(0));
    obj = JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());
  } catch (e) { toast('Startwerte-Link ist beschädigt'); return; }
  if (!valid(obj)) return;
  if (LINK[1] === 'add') return addMissing(obj);
  if (!fresh && Calc.loans(D()).length && !confirm('Startwerte aus dem Link übernehmen? Die aktuellen Daten werden ersetzt.')) return;
  await applyData(obj);
}

// ---------- Excel und Kalender ----------
function loadScript(src) {
  if (window.ExcelJS) return Promise.resolve();
  return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s); });
}
async function exportExcel() {
  try { await loadScript('vendor/exceljs.min.js'); } catch (e) { toast('Excel-Modul fehlt, bitte einmal online öffnen'); return; }
  const data = D(), wb = new ExcelJS.Workbook(), money = '#,##0.00 "€"', Y = Calc.planYear(data, nowM());
  const sheet = (name, cols) => {
    const ws = wb.addWorksheet(name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
    ws.columns = cols.map((h, i) => ({ header: h, width: i ? 18 : 24 }));
    const h = ws.getRow(1); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F5FBF' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }]; return ws;
  };
  const o = sheet('Übersicht', ['Kredit', 'Darlehen', 'Sollzins %', 'Rate', 'Zins fest bis', 'Restschuld dann', 'Pflicht-Sondertilgung/Jahr', 'erlaubt/Jahr']);
  for (const l of Calc.loans(data)) {
    const fixed = Calc.isFixed(l), r = fixed ? Calc.required(data, l, Y, null) : null;
    o.addRow([l.name, l.principal, l.rate, Calc.paymentAt(l, Math.max(nowM(), Calc.ym(l.first))), l.fixedUntil || '', fixed ? Calc.balanceAt(l, rowsOf(l), Calc.ym(l.fixedUntil)) : null, r && !r.done ? Math.ceil(r.even) : null, Calc.capOf(l) || null]);
  }
  [2, 4, 6, 7, 8].forEach(c => { o.getColumn(c).numFmt = money; });
  Calc.loans(data).forEach((l, i) => {
    const ws = sheet(`${i + 1} ${l.name}`, ['Monat', 'Rate', 'Zinsen', 'Tilgung', 'Sondertilgung', 'Restschuld']);
    rowsOf(l).forEach(r => ws.addRow([new Date(Date.UTC(Calc.yearOf(r.m), r.m % 12, 1)), r.pay, r.interest, r.principal, r.extra, r.bal]));
    ws.getColumn(1).numFmt = 'mm.yyyy'; [2, 3, 4, 5, 6].forEach(c => { ws.getColumn(c).numFmt = money; });
  });
  Calc.bizLoans(data).filter(l => !Calc.bizMissing(l).length).forEach((l, i) => {
    const ws = sheet(`G${i + 1} ${l.name}`, ['Zahlung Ende', 'Zahlung', 'Zinsen', 'Tilgung', 'Restschuld']);
    Calc.bizSchedule(l, follow()).forEach(r => ws.addRow([new Date(Date.UTC(Calc.yearOf(r.m), r.m % 12, 1)), r.pay, r.interest, r.principal, r.bal]));
    ws.getColumn(1).numFmt = 'mm.yyyy'; [2, 3, 4, 5].forEach(c => { ws.getColumn(c).numFmt = money; });
  });
  const x = sheet('Sondertilgungen', ['Datum', 'Kredit', 'Betrag']);
  Calc.live(data.extras).sort((a, b) => a.date.localeCompare(b.date)).forEach(e => x.addRow([dmy(e.date), data.loans.find(l => l.id === e.loanId)?.name || '', e.amount]));
  x.getColumn(3).numFmt = money;
  deliver(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `Tilgung_${todayIso()}.xlsx`, 'Übersicht, alle Tilgungspläne und Sondertilgungen');
}
function exportIcs() {
  const Y = Calc.planYear(D(), nowM()), fixed = Calc.loans(D()).filter(Calc.isFixed), end = fixed.length ? Math.max(...fixed.map(l => Calc.yearOf(Calc.ym(l.fixedUntil)))) : Y + 10;
  const ev = [['1101', '1102', 'Sondertilgung planen', 'Verfügbares Kapital in der Tilgungs-App eintragen und Vorschlag ansehen.'], ['1115', '1116', 'Sondertilgung überweisen', 'Danach in der Tilgungs-App eintragen.'], ['1201', '1202', 'Letzte Erinnerung: Sondertilgung', 'Das Recht für dieses Jahr verfällt am 31.12.']];
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tilgungs-App//DE', ...ev.flatMap(([d, d2, t, txt]) => ['BEGIN:VEVENT', `UID:tilgung-${d}@tilgungs-app`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${Y}${d}`, `DTEND;VALUE=DATE:${Y}${d2}`,
    `RRULE:FREQ=YEARLY;UNTIL=${end}1231`, `SUMMARY:${t}`, `DESCRIPTION:${txt}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${t}`, 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT']), 'END:VCALENDAR', ''].join('\r\n');
  deliver(new Blob([ics], { type: 'text/calendar' }), 'Sondertilgung.ics', 'Drei Termine pro Jahr: 1. November, 15. November und 1. Dezember');
}
function deliver(blob, filename, info) {
  const file = new File([blob], filename, { type: blob.type });
  $('#deliverTitle').textContent = filename;
  $('#deliverInfo').textContent = info + '.';
  $('#deliverShare').hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
  $('#deliverShare').onclick = async () => { try { await navigator.share({ files: [file], title: filename }); $('#deliverDlg').close(); } catch (e) { /* abgebrochen */ } };
  $('#deliverSave').onclick = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    $('#deliverDlg').close();
  };
  $('#deliverDlg').showModal();
}

// ---------- Start der App ----------
function init() {
  document.querySelectorAll('.bottomnav [data-view]').forEach(b => { b.onclick = () => show(b.dataset.view); });
  $('#addBtn').onclick = () => Store.unlocked && openExtra(null);
  $('#lockBtn').onclick = lockNow;
  $('#moreBtn').onclick = () => show('more');
  document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
  $('#restoreInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) restore(f); };
  let hiddenAt = 0, w = innerWidth;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (Store.unlocked && hiddenAt && Date.now() - hiddenAt > 180000) lockNow();
    else if (Store.unlocked) syncNow(false);
  });
  window.addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; if (['home', 'loans', 'costs', 'biz'].includes(S.view)) refresh(); } });
  if (!window.crypto?.subtle) { document.body.innerHTML = '<p style="padding:24px">Diese App braucht eine sichere Verbindung (https).</p>'; return; }
  showLock(Store.exists() ? 'unlock' : 'setup');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('Service Worker', e));
}
init();
