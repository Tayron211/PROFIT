// Herramientas inspiradas en openGym (DuarteSantos8/openGym):
// Calculadora de discos, 1RM (Epley), Peso corporal con gráfico SVG, Heatmap 12 semanas, Plan semanal y Backup JSON.

window.OpenGymTools = (function () {
  const BW_KEY = 'profit_bodyweight_v1';
  const BAR_WEIGHT = 20;
  const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
  const PLATE_COLORS = {
    25: '#dc2626',
    20: '#2563eb',
    15: '#eab308',
    10: '#16a34a',
    5: '#e2e8f0',
    2.5: '#64748b',
    1.25: '#475569'
  };

  function loadBodyWeight(userId) {
    try {
      const all = JSON.parse(localStorage.getItem(BW_KEY) || '{}');
      if (all[userId] && all[userId].length) return all[userId];
    } catch (_) {}
    const seed = [
      { date: '2026-11-28', kg: 74.6 },
      { date: '2026-12-03', kg: 74.1 },
      { date: '2026-12-09', kg: 73.8 },
      { date: '2026-12-15', kg: 73.5 },
      { date: '2026-12-21', kg: 73.2 },
      { date: '2026-12-26', kg: 72.9 }
    ];
    return seed;
  }

  function saveBodyWeight(userId, entries) {
    try {
      const all = JSON.parse(localStorage.getItem(BW_KEY) || '{}');
      all[userId] = entries;
      localStorage.setItem(BW_KEY, JSON.stringify(all));
    } catch (_) {}
  }

  function calcPlatesPerSide(totalKg, barKg = BAR_WEIGHT) {
    let rem = Math.max(0, (totalKg - barKg) / 2);
    const used = [];
    for (const p of PLATES) {
      while (rem + 0.001 >= p) {
        used.push(p);
        rem -= p;
      }
    }
    return { used, leftover: Math.max(0, Math.round(rem * 200) / 100) };
  }

  function renderBarbellVisual(totalKg, barKg = BAR_WEIGHT) {
    const { used, leftover } = calcPlatesPerSide(totalKg, barKg);
    const plateEls = used
      .map((p) => {
        const h = Math.max(24, Math.min(72, 22 + p * 2.1));
        const w = p >= 15 ? 12 : p >= 5 ? 9 : 7;
        return `<div class="og-plate" style="height:${h}px;width:${w}px;background:${PLATE_COLORS[p] || '#999'};" title="${p} kg"></div>`;
      })
      .join('');

    const summary = used.length
      ? used.reduce((acc, p) => {
          acc[p] = (acc[p] || 0) + 1;
          return acc;
        }, {})
      : null;

    const pills = summary
      ? Object.entries(summary)
          .map(([kg, qty]) => `<span class="quiet-chip font-mono-num">${qty}× ${kg} kg</span>`)
          .join('')
      : '<span class="text-muted-c" style="font-size:12px;">Solo barra olímpica (20 kg)</span>';

    return `
      <div class="og-barbell-stage">
        <div class="og-side og-side-left">${used.slice().reverse().map((p) => {
          const h = Math.max(24, Math.min(72, 22 + p * 2.1));
          const w = p >= 15 ? 12 : p >= 5 ? 9 : 7;
          return `<div class="og-plate" style="height:${h}px;width:${w}px;background:${PLATE_COLORS[p] || '#999'};" title="${p} kg"></div>`;
        }).join('')}</div>
        <div class="og-bar-shaft"></div>
        <div class="og-side og-side-right">${plateEls}</div>
      </div>
      <div class="d-flex flex-wrap justify-content-center gap-2 mt-2">${pills}</div>
      ${leftover > 0.05 ? `<div class="text-center text-muted-c mt-1" style="font-size:11px;">Restante sin disco exacto: ${leftover} kg</div>` : ''}
    `;
  }

  function calc1RM(weight, reps) {
    if (reps <= 1) return Math.round(weight);
    return Math.round(weight * (1 + reps / 30));
  }

  function render1RMTable(oneRM) {
    const pcts = [100, 95, 90, 85, 80, 75, 70, 65, 60];
    const repsEst = [1, 2, 4, 6, 8, 10, 12, 15, 20];
    return `
      <div class="og-1rm-grid mt-3">
        ${pcts
          .map(
            (pct, idx) => `
          <div class="og-1rm-cell">
            <span class="text-muted-c font-mono-num" style="font-size:11px;">${pct}% · ~${repsEst[idx]}r</span>
            <span class="font-mono-num fw-medium" style="font-size:14px;">${Math.round((oneRM * pct) / 100)} kg</span>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  function renderWeightChart(entries, goalKg = 72) {
    if (!entries.length) return '<div class="text-muted-c text-center py-4">Sin registros todavía</div>';
    const w = 460;
    const h = 176;
    const padL = 38;
    const padR = 22;
    const padT = 22;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const vals = entries.map((e) => e.kg).concat([goalKg]);
    const min = Math.floor(Math.min(...vals) - 0.8);
    const max = Math.ceil(Math.max(...vals) + 0.8);
    const range = Math.max(1, max - min);

    const pts = entries.map((e, i) => {
      const x = padL + (entries.length === 1 ? plotW / 2 : (i / (entries.length - 1)) * plotW);
      const y = padT + plotH - ((e.kg - min) / range) * plotH;
      return { x, y, ...e };
    });

    // Smooth cubic Bezier path (Catmull-Rom style tangents)
    let lineD = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;
      lineD += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }

    const baseY = padT + plotH;
    const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`;
    const goalY = padT + plotH - ((goalKg - min) / range) * plotH;

    // 4 horizontal gridlines with kg ticks
    const gridSteps = 3;
    const gridSvg = Array.from({ length: gridSteps + 1 }, (_, i) => {
      const v = min + (range * i) / gridSteps;
      const gy = padT + plotH - ((v - min) / range) * plotH;
      return `
        <line class="og-chart-grid" x1="${padL}" y1="${gy.toFixed(1)}" x2="${w - padR}" y2="${gy.toFixed(1)}"/>
        <text x="${padL - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" font-size="10">${v.toFixed(1)}</text>
      `;
    }).join('');

    // Short Spanish month formatter for X-axis
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const fmtDate = (iso) => {
      const parts = String(iso || '').split('-');
      if (parts.length !== 3) return iso;
      return `${parseInt(parts[2], 10)} ${months[parseInt(parts[1], 10) - 1] || ''}`;
    };

    const xLabelsSvg = pts
      .filter((_, i) => pts.length <= 6 || i === 0 || i === pts.length - 1 || i % Math.ceil(pts.length / 5) === 0)
      .map((p) => `<text x="${p.x.toFixed(1)}" y="${(h - 6).toFixed(1)}" text-anchor="middle" font-size="9.5">${fmtDate(p.date)}</text>`)
      .join('');

    const last = pts[pts.length - 1];

    return `
      <svg viewBox="0 0 ${w} ${h}" class="w-100 og-chart-svg" style="height:180px;overflow:visible;" role="img" aria-label="Tendencia de peso corporal">
        <defs>
          <linearGradient id="ogArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style="stop-color:var(--accent);stop-opacity:0.26"/>
            <stop offset="100%" style="stop-color:var(--accent);stop-opacity:0.0"/>
          </linearGradient>
        </defs>
        ${gridSvg}
        <line class="og-chart-goal-line" x1="${padL}" y1="${goalY.toFixed(1)}" x2="${w - padR}" y2="${goalY.toFixed(1)}"/>
        <text class="og-chart-goal-label" x="${padL + 6}" y="${Math.max(12, goalY - 5).toFixed(1)}" font-size="9.5">Meta ${goalKg} kg</text>
        <path d="${areaD}" fill="url(#ogArea)"/>
        <path d="${lineD}" fill="none" style="stroke:var(--accent);" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        ${pts
          .map((p, i) => {
            const isLast = i === pts.length - 1;
            return isLast
              ? `<circle class="og-chart-dot-halo" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="8.5"/><circle class="og-chart-dot-bg" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4"><title>${p.date}: ${p.kg} kg</title></circle>`
              : `<circle class="og-chart-dot-bg" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3"><title>${p.date}: ${p.kg} kg</title></circle>`;
          })
          .join('')}
        <text class="og-chart-last-label" x="${last.x.toFixed(1)}" y="${Math.max(12, last.y - 12).toFixed(1)}" text-anchor="end" font-size="11">${last.kg} kg</text>
        ${xLabelsSvg}
      </svg>
    `;
  }

  function renderHeatmap(streakDays = 8) {
    const weeks = 12;
    const rows = 7;
    let cells = '';
    for (let i = 0; i < weeks * rows; i++) {
      // Deterministic athletic consistency pattern seeded with user's streak
      const seed = (i * 37 + streakDays * 13) % 11;
      let lvl = 0;
      if (i >= weeks * rows - streakDays) lvl = 3;
      else if (seed > 8) lvl = 3;
      else if (seed > 6) lvl = 2;
      else if (seed > 4) lvl = 1;
      cells += `<span class="og-hm-cell lvl-${lvl}" title="Día ${i + 1}"></span>`;
    }
    return `
      <div class="og-heatmap-grid">${cells}</div>
      <div class="d-flex align-items-center justify-content-end gap-2 mt-2" style="font-size:11px;color:var(--text-muted);">
        <span>Menos</span>
        <span class="og-hm-cell lvl-0"></span>
        <span class="og-hm-cell lvl-1"></span>
        <span class="og-hm-cell lvl-2"></span>
        <span class="og-hm-cell lvl-3"></span>
        <span>Más</span>
      </div>
    `;
  }

  function renderWeekStrip(assignments = []) {
    const days = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
    const todayIdx = (new Date().getDay() + 6) % 7;
    return `
      <div class="og-week-strip">
        ${days
          .map((d, i) => {
            const isToday = i === todayIdx;
            const isRest = i === 3 || i === 6;
            const done = !isRest && i < todayIdx;
            const label = isRest ? 'Descanso' : isToday ? 'Hoy' : done ? 'Lista' : 'Fuerza';
            return `
            <div class="og-day-card ${isToday ? 'today' : ''} ${done ? 'done' : ''}">
              <span class="og-day-name">${d}</span>
              <span class="status-dot ${done ? 'dot-positive' : isToday ? 'dot-accent' : ''}" style="${!done && !isToday ? 'background:rgba(255,255,255,0.18);' : ''}"></span>
              <span class="og-day-meta">${label}</span>
            </div>
          `;
          })
          .join('')}
      </div>
    `;
  }

  return {
    loadBodyWeight,
    saveBodyWeight,
    renderBarbellVisual,
    calc1RM,
    render1RMTable,
    renderWeightChart,
    renderHeatmap,
    renderWeekStrip
  };
})();
