// Rechenkern: Tilgungspläne, nötige Sondertilgung bis zum Ende der Zinsbindung, Vergleich der Tilgungswege.
// Reine Funktionen ohne DOM. Monate sind durchgezählt (Jahr * 12 + Monat 0-11), Zinsen werden je Monat auf Cent gerundet.
(function (root) {
  const EXTRA_MONTH = 10; // November
  const MAX_MONTHS = 960;
  const cent = v => Math.round((v + Number.EPSILON) * 100) / 100;
  const num = v => (Number.isFinite(+v) ? +v : 0);
  const ym = s => { const [y, m] = String(s).split('-').map(Number); return y * 12 + m - 1; };
  const ymStr = i => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
  const yearOf = i => Math.floor(i / 12);
  const live = list => (list || []).filter(x => !x.deleted);

  // Geschäftskredite (biz) laufen getrennt: eigener Reiter, eigener Plan, nie im Sondertilgungs-Vorschlag
  const loans = data => live(data.loans).filter(l => !l.biz);
  const bizLoans = data => live(data.loans).filter(l => l.biz);
  const isFixed = l => !!l.fixedUntil && num(l.rate) > 0;       // Kredit mit Zinsbindung, also mit Ziel "bis dahin bezahlt"
  const capOf = l => (num(l.rate) > 0 ? num(l.cap) : 0);        // zinsfreie Kredite bekommen keine Sondertilgung
  // Ab hier darf ohne Entschädigung voll getilgt werden: nach der Zinsbindung oder nach § 489 BGB (10 Jahre + 6 Monate Frist)
  const freeFrom = l => {
    const end = l.fixedUntil ? ym(l.fixedUntil) + 1 : 0;
    const law = l.payout ? ym(l.payout) + 127 : Infinity;
    return Math.min(end, law);
  };
  const rateAt = (l, m, follow) => (l.fixedUntil && num(l.rate) > 0 && m > ym(l.fixedUntil) ? num(follow) : num(l.rate));
  function paymentAt(l, m) {
    let p = num(l.payment);
    for (const s of [...(l.steps || [])].sort((a, b) => ym(a.from) - ym(b.from))) if (m >= ym(s.from)) p = num(s.payment);
    return p;
  }

  // Geleistete Sondertilgungen je Monat
  function extrasOf(data, loanId) {
    const map = new Map();
    for (const e of live(data.extras)) if (e.loanId === loanId) map.set(ym(e.date), cent((map.get(ym(e.date)) || 0) + num(e.amount)));
    return map;
  }
  const paidInYear = (data, loanId, year) => cent(live(data.extras)
    .filter(e => e.loanId === loanId && +e.date.slice(0, 4) === year).reduce((a, e) => a + num(e.amount), 0));

  // Vollständiger Tilgungsplan. extras: Map Monat -> Betrag. Endet bei null oder wenn die Rate die Zinsen nicht deckt.
  function schedule(l, extras, follow) {
    const rows = [];
    let bal = num(l.principal);
    for (let m = ym(l.first), n = 0; bal > 0 && n < MAX_MONTHS; m++, n++) {
      const interest = cent(bal * rateAt(l, m, follow) / 1200);
      const pay = Math.min(paymentAt(l, m), cent(bal + interest));
      let next = cent(bal + interest - pay);
      const extra = Math.min(num(extras && extras.get(m)), next);
      next = cent(next - extra);
      rows.push({ m, interest, pay, principal: cent(pay - interest), extra, bal: next });
      if (next >= bal && !extra && interest >= pay) break;
      bal = next;
    }
    return rows;
  }
  function balanceAt(l, rows, m) {
    if (m < ym(l.first)) return num(l.principal);
    const i = m - ym(l.first);
    return i < rows.length ? rows[i].bal : (rows.length ? rows[rows.length - 1].bal : 0);
  }
  const started = (l, m) => m >= (l.payout ? ym(l.payout) : ym(l.first) - 1);

  // November-Termine eines Jahres liegen nur dann im Plan, wenn der Kredit läuft und die Zinsbindung noch gilt
  const slot = year => year * 12 + EXTRA_MONTH;
  function yearsLeft(l, fromYear) {
    const out = [];
    for (let y = fromYear; slot(y) <= ym(l.fixedUntil); y++) if (slot(y) >= ym(l.first)) out.push(y);
    return out;
  }
  // Das Jahr, für das als Nächstes eine Sondertilgung ansteht
  function planYear(data, nowM) {
    const firsts = loans(data).filter(l => capOf(l) > 0).map(l => { const y = yearOf(ym(l.first)); return slot(y) >= ym(l.first) ? y : y + 1; });
    return Math.max(yearOf(nowM), firsts.length ? Math.min(...firsts) : 0);
  }

  // Rest am Ende der Zinsbindung, wenn nach den bereits geleisteten Zahlungen nichts mehr dazukommt (ohne Untergrenze null).
  function openAtEnd(l, extras) {
    let bal = num(l.principal);
    for (let m = ym(l.first); m <= ym(l.fixedUntil); m++) bal = bal * (1 + num(l.rate) / 1200) - paymentAt(l, m) - num(extras.get(m));
    return bal;
  }
  // Was 1 € Sondertilgung im November des Jahres bis zum Ende der Zinsbindung wert ist
  const factor = (l, year) => Math.pow(1 + num(l.rate) / 1200, ym(l.fixedUntil) - slot(year));

  // Pflicht-Sondertilgung: gleichbleibender Betrag pro Jahr, damit der Kredit am Ende der Zinsbindung auf null steht.
  // thisYear: angenommene Summe im Planjahr (null = gleicher Betrag wie in allen Folgejahren).
  function required(data, l, year, thisYear) {
    const extras = extrasOf(data, l.id), paid = paidInYear(data, l.id, year), cap = capOf(l);
    const all = yearsLeft(l, year);
    if (!all.length) return { done: true, years: [], paid, cap, open: Math.max(0, openAtEnd(l, extras)) };
    const F = all.map(y => factor(l, y)), sum = a => a.reduce((x, y) => x + y, 0);
    const base = openAtEnd(l, extras);                         // enthält "paid" bereits
    const f0 = all[0] === year ? F[0] : 0;
    const rest = all[0] === year ? F.slice(1) : F;
    const baseWithoutThis = base + paid * f0;
    const even = Math.max(0, baseWithoutThis / sum(F));        // jedes Jahr gleich viel, dieses Jahr eingeschlossen
    const now = thisYear == null ? Math.max(paid, even) : Math.max(paid, num(thisYear));
    const after = baseWithoutThis - now * f0;
    const later = rest.length ? Math.max(0, after / sum(rest)) : 0;
    const minNow = f0 ? Math.max(0, (baseWithoutThis - cap * sum(rest)) / f0) : 0; // mindestens jetzt, damit später die Jahresgrenze reicht
    const openAtCap = Math.max(0, after - cap * sum(rest));    // bleibt offen, selbst wenn später immer das Maximum fließt
    return {
      done: false, years: all, restYears: all.length - (f0 ? 1 : 0), paid, cap, even, now, later, minNow, openAtCap,
      open: Math.max(0, base), feasible: later <= cap + 0.5 && openAtCap < 1,
    };
  }

  // Aufteilung des Kapitals im November. need: Betrag je Kredit für den sicheren Weg.
  // safe: zuerst die Pflichtbeträge (früheste Zinsbindung zuerst), dann der teuerste Kredit. fast: der am längsten gebundene Kredit zuerst.
  function allocate(list, budget, way) {
    const got = Object.fromEntries(list.map(x => [x.id, 0]));
    let left = budget;
    const give = (x, max) => { const v = Math.max(0, Math.min(left, max - got[x.id], x.cap - got[x.id], x.bal - got[x.id])); got[x.id] += v; left -= v; };
    const byEnd = [...list].sort((a, b) => a.end - b.end);
    if (way === 'safe') {
      if (byEnd[0]) give(byEnd[0], byEnd[0].need);
      [...list].sort((a, b) => b.rate - a.rate).forEach(x => give(x, Infinity));
    } else [...byEnd].reverse().forEach(x => give(x, Infinity));
    return { got, left };
  }

  // Vergleichsrechnung über die Gesamtlaufzeit: gleicher Geldeinsatz, zwei Reihenfolgen.
  // budget: Kapital je Jahr (Funktion). reuse: frei werdende Raten zinsfreier Kredite fließen mit ein.
  function simulate(data, year, budget, way, follow, reuse) {
    const L = loans(data).filter(l => num(l.rate) > 0).map(l => ({
      l, id: l.id, bal: num(l.principal), a: ym(l.first), end: l.fixedUntil ? ym(l.fixedUntil) : Infinity, free: freeFrom(l), extras: extrasOf(data, l.id), done: null, atEnd: null,
    }));
    if (!L.length) return null;
    const zero = reuse ? loans(data).filter(l => !num(l.rate)).map(l => { const r = schedule(l, extrasOf(data, l.id), 0); return { l, last: r.length ? r[r.length - 1].m : -1, end: r.length ? r[r.length - 1] : null }; }) : [];
    const start = Math.min(...L.map(x => x.a)), alloc = {};
    let pot = 0, interest = 0, m = start;
    for (; m < start + MAX_MONTHS; m++) {
      for (const x of L) {
        if (m < x.a) continue;
        const pay = paymentAt(x.l, m);
        pot += pay;
        if (x.bal > 0) {
          const i = x.bal * rateAt(x.l, m, follow) / 1200;
          interest += i;
          const p = Math.min(x.bal + i, pay);
          x.bal += i - p; pot -= p;
          const e = Math.min(num(x.extras.get(m)), x.bal);
          x.bal -= e;
        }
      }
      // Eine zinsfreie Rate wird frei, sobald dieser Kredit bezahlt ist
      for (const z of zero) if (m >= start && m > z.last && z.last >= 0) pot += num(z.l.payment);
      const y = yearOf(m);
      if (m === slot(y) && y >= year) {
        const paidNow = L.reduce((a, x) => a + paidInYear(data, x.id, y), 0);
        pot += Math.max(0, budget(y) - paidNow);
      }
      // Kredite, die frei getilgt werden dürfen: teuerster zuerst, sofort
      const open = L.filter(x => m >= x.a && x.bal > 0.005);
      const freeL = open.filter(x => m >= x.free).sort((a, b) => rateAt(b.l, m, follow) - rateAt(a.l, m, follow));
      const bound = open.filter(x => m < x.free);
      const payFree = () => { for (const x of freeL) { const v = Math.min(pot, x.bal); x.bal -= v; pot -= v; } };
      const payBound = () => {
        if (m !== slot(y) || y < year || !bound.length) return;
        const list = bound.filter(x => capOf(x.l) > 0).map(x => ({
          id: x.id, cap: Math.max(0, capOf(x.l) - paidInYear(data, x.id, y)), bal: x.bal, rate: num(x.l.rate), end: x.end,
          need: needFrom(x, y, m),
        }));
        const r = allocate(list, pot, way);
        for (const x of bound) { const v = r.got[x.id] || 0; x.bal -= v; pot -= v; (alloc[y] = alloc[y] || {})[x.id] = v; }
      };
      if (freeL.length && bound.length && rateAt(freeL[0].l, m, follow) < num(bound[0].l.rate)) { payBound(); payFree(); } else { payFree(); payBound(); }
      for (const x of L) {
        if (m === x.end) x.atEnd = Math.max(0, x.bal);
        if (x.done == null && m >= x.a && x.bal <= 0.005) { x.bal = 0; x.done = m; }
      }
      if (L.every(x => x.done != null)) break;
    }
    const at = {}; for (const x of L) at[x.id] = { atEnd: x.atEnd == null ? 0 : x.atEnd, done: x.done };
    return { interest, end: m, at, alloc, finished: L.every(x => x.done != null) };
  }
  // gleichbleibender Bedarf ab diesem November bei aktuellem Saldo
  function needFrom(x, y) {
    if (!isFixed(x.l)) return 0;
    const N = ym(x.l.fixedUntil), i = num(x.l.rate) / 1200;
    let b = x.bal;
    for (let k = slot(y) + 1; k <= N; k++) b = b * (1 + i) - paymentAt(x.l, k);
    const s = yearsLeft(x.l, y).reduce((a, yy) => a + factor(x.l, yy), 0);
    return s ? Math.max(0, b / s) : 0;
  }

  // ---- Geschäftskredite ----
  // kind: tilgung (gleiche Tilgung plus Zinsen), annuitaet (gleiche Rate), end (Rückzahlung am Laufzeitende).
  // every: Monate zwischen zwei Zahlungen. Zwischen Auszahlung und erster Tilgung fallen nur Zinsen an.
  const has = v => v !== null && v !== undefined && v !== '';
  function bizMissing(l) {
    const out = [];
    if (!num(l.principal)) out.push('Betrag');
    if (!has(l.rate)) out.push('Zinssatz');
    if (!l.payout) out.push('Auszahlung');
    if (l.kind === 'end') { if (!l.end) out.push('Laufzeitende'); } else {
      if (!l.first) out.push('erste Tilgung');
      if (!num(l.payment) && !l.end) out.push(l.kind === 'annuitaet' ? 'Rate oder Laufzeitende' : 'Tilgungsrate oder Laufzeitende');
    }
    if (!out.length) {
      if (l.kind !== 'end' && ym(l.first) <= ym(l.payout)) out.push('erste Tilgung nach der Auszahlung');
      else if (l.end && ym(l.end) < ym(l.kind === 'end' ? l.payout : l.first)) out.push('Laufzeitende nach der ersten Zahlung');
    }
    return out;
  }
  function bizSchedule(l, follow) {
    const rows = [], every = num(l.every) || 1, start = ym(l.payout), end = l.end ? ym(l.end) : Infinity, first = l.kind === 'end' ? end : ym(l.first);
    const n = end < Infinity ? Math.floor((end - first) / every) + 1 : 0, i = num(l.rate) * every / 1200;
    let bal = num(l.principal), rate = num(l.payment), acc = 0;
    if (!rate && l.kind !== 'end') rate = l.kind === 'annuitaet' && i ? cent(bal * i / (1 - Math.pow(1 + i, -n))) : cent(bal / n);
    for (let m = start + 1, k = 0; bal > 0 && k < MAX_MONTHS && m <= end; m++, k++) {
      acc += bal * rateAt(l, m, follow) / 1200;
      if ((((m - first) % every) + every) % every !== 0 && m !== end) continue;
      const interest = cent(acc); acc = 0;
      let principal = 0;
      if (l.kind === 'end') principal = m === end ? bal : 0;
      else if (m >= first) principal = l.kind === 'annuitaet' ? cent(rate - interest) : rate;
      if (m >= first && l.kind === 'annuitaet' && principal <= 0) break; // Rate deckt die Zinsen nicht
      // Ohne eigene Rate gleicht die letzte Zahlung die Rundung aus
      if (!num(l.payment) && l.kind !== 'end' && m + every > end) principal = bal;
      principal = Math.min(principal, bal);
      bal = cent(bal - principal);
      rows.push({ m, interest, principal, extra: 0, pay: cent(interest + principal), bal });
    }
    return rows;
  }
  function bizBalance(l, rows, m) {
    let bal = m >= ym(l.payout) ? num(l.principal) : 0;
    for (const r of rows) { if (r.m > m) break; bal = r.bal; }
    return bal;
  }

  // Empfehlung für das Planjahr
  function advise(data, year, budget, later, follow, reuse) {
    const b = y => (y === year ? budget : later);
    const safe = simulate(data, year, b, 'safe', follow, reuse), fast = simulate(data, year, b, 'fast', follow, reuse);
    return safe && fast ? { safe, fast, cost: safe.interest - fast.interest } : null;
  }

  // Jahreswerte eines Plans
  function byYear(rows) {
    const map = new Map();
    for (const r of rows) {
      const y = yearOf(r.m), a = map.get(y) || { year: y, pay: 0, interest: 0, principal: 0, extra: 0, bal: 0 };
      a.pay += r.pay; a.interest += r.interest; a.principal += r.principal; a.extra += r.extra; a.bal = r.bal;
      map.set(y, a);
    }
    return [...map.values()];
  }

  root.Calc = { ym, ymStr, yearOf, slot, live, loans, bizLoans, bizMissing, bizSchedule, bizBalance, num, cent, isFixed, capOf, freeFrom, paymentAt, extrasOf, paidInYear, schedule, balanceAt, started, yearsLeft, planYear, required, allocate, simulate, advise, byYear, EXTRA_MONTH };
  if (typeof module !== 'undefined') module.exports = root.Calc;
})(typeof window !== 'undefined' ? window : globalThis);
