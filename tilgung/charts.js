// Diagramme als SVG, mit Anzeige der Werte beim Antippen oder Überfahren
(function (root) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = v => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(v);
  const nice = max => { const p = Math.pow(10, Math.floor(Math.log10(max || 1))); return [1, 2, 2.5, 5, 10].map(k => k * p).find(v => v * 4 >= max) || p * 10; };
  const short = v => (v >= 1000 ? `${(v / 1000).toLocaleString('de-DE')} T€` : `${v} €`);

  function frame(el, max, H) {
    const W = Math.max(300, el.clientWidth || 600), L = 48, R = 8, T = 10, B = 24, step = nice(max);
    let top = step; while (top < max) top += step;
    const y = v => T + (H - T - B) * (1 - v / top);
    let g = '';
    for (let v = 0; v <= top; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${esc(short(v))}</text>`;
    return { W, H, L, R, T, B, y, g };
  }
  // hits: [{x, html}], gemeinsamer Tooltip für beide Diagrammarten
  function tooltip(el, f, hits) {
    const svg = el.querySelector('svg'), tip = document.createElement('div'), line = svg.querySelector('.cross');
    tip.className = 'tip'; tip.hidden = true; el.appendChild(tip);
    const move = e => {
      const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) * f.W / r.width;
      const h = hits.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
      tip.innerHTML = h.html; tip.hidden = false;
      line.setAttribute('x1', h.x); line.setAttribute('x2', h.x); line.style.display = '';
      const px = h.x * r.width / f.W;
      tip.style.top = '4px';
      tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, px + (px > r.width / 2 ? -tip.offsetWidth - 10 : 10))) + 'px';
    };
    const off = () => { tip.hidden = true; line.style.display = 'none'; };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move); svg.addEventListener('pointerleave', off);
  }
  const cross = f => `<line class="cross" y1="${f.T}" y2="${f.H - f.B}" stroke="var(--muted)" style="display:none"/>`;
  const legend = series => `<div class="legend">${series.map(s => `<span><span class="dot" style="background:${s.color}"></span>${esc(s.name)}</span>`).join('')}</div>`;

  // Gestapelte Jahressäulen: series [{name,color,values}], labels [Jahr]
  function stacked(el, labels, series, alt, when = 'Ende ') {
    const sums = labels.map((_, i) => series.reduce((a, s) => a + s.values[i], 0));
    el.innerHTML = legend(series) + '<div class="chart"></div>';
    const box = el.querySelector('.chart'), f = frame(box, Math.max(...sums, 1), 220);
    const w = (f.W - f.L - f.R) / labels.length, bw = Math.min(26, w * 0.7), every = Math.ceil(labels.length / Math.floor((f.W - f.L) / 40));
    let g = f.g; const hits = [];
    labels.forEach((lb, i) => {
      const cx = f.L + w * (i + 0.5);
      let acc = 0;
      series.forEach(s => {
        const v = s.values[i]; if (v <= 0) return;
        const y1 = f.y(acc), y2 = f.y(acc + v), h = Math.max(0.5, y1 - y2 - (acc ? 2 : 0));
        g += `<rect x="${cx - bw / 2}" y="${y2}" width="${bw}" height="${h}" rx="${Math.min(3, h / 2)}" fill="${s.color}"/>`;
        acc += v;
      });
      if (i % every === 0) g += `<text x="${cx}" y="${f.H - 7}" text-anchor="middle">${esc(lb)}</text>`;
      hits.push({ x: cx, html: `<b>${when}${esc(lb)}: ${eur(sums[i])}</b>${series.filter(s => s.values[i] > 0).map(s => `<br>${esc(s.name)}: ${eur(s.values[i])}`).join('')}` });
    });
    box.innerHTML = `<svg viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="${esc(alt)}">${g}${cross(f)}</svg>`;
    tooltip(box, f, hits);
  }
  // Linien: series [{name,color,values,dash}]
  function lines(el, labels, series, alt) {
    el.innerHTML = legend(series) + '<div class="chart"></div>';
    const box = el.querySelector('.chart'), f = frame(box, Math.max(...series.flatMap(s => s.values), 1), 220);
    const x = i => f.L + 8 + (f.W - f.L - f.R - 16) * (labels.length > 1 ? i / (labels.length - 1) : 0.5), every = Math.ceil(labels.length / Math.floor((f.W - f.L) / 40));
    let g = f.g;
    labels.forEach((lb, i) => { if (i % every === 0) g += `<text x="${x(i)}" y="${f.H - 7}" text-anchor="middle">${esc(lb)}</text>`; });
    series.forEach(s => { g += `<path d="${s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${f.y(v).toFixed(1)}`).join('')}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dash ? 'stroke-dasharray="5 4"' : ''}/>`; });
    box.innerHTML = `<svg viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="${esc(alt)}">${g}${cross(f)}</svg>`;
    tooltip(box, f, labels.map((lb, i) => ({ x: x(i), html: `<b>Ende ${esc(lb)}</b>${series.map(s => `<br>${esc(s.name)}: ${eur(s.values[i])}`).join('')}` })));
  }
  root.Charts = { stacked, lines };
})(window);
