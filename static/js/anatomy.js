// Mapa anatómico real (89 regiones musculares) con vista frontal/trasera giratoria y líneas indicadoras

window.ProfitAnatomy = (function () {
  const inverseMap = {};
  Object.values(window.PROFIT_MUSCLES || {}).forEach((group) => {
    (group.anatomical || []).forEach((aid) => {
      inverseMap[aid] = group.id;
    });
  });

  function expandIds(groupIds = []) {
    const out = new Set();
    groupIds.forEach((gid) => {
      const m = window.PROFIT_MUSCLES[gid];
      if (m && m.anatomical) {
        m.anatomical.forEach((aid) => out.add(aid));
      }
    });
    return out;
  }

  // Callout leader-line indicators (SVG coordinates matching BodyMuscles)
  // Front body center X ≈ 15.75, Back body center X ≈ 52.25
  const FRONT_CALLOUTS = [
    { id: 'shoulders', label: 'Hombros', side: 'left', ax: 10.2, ay: 19.5, tx: -1.5, ty: 18 },
    { id: 'biceps', label: 'Bíceps', side: 'left', ax: 8.6, ay: 28.5, tx: -1.5, ty: 28.5 },
    { id: 'core', label: 'Abdomen', side: 'left', ax: 14.3, ay: 37.5, tx: -1.5, ty: 39 },
    { id: 'quads', label: 'Cuádriceps', side: 'left', ax: 12.6, ay: 58.5, tx: -1.5, ty: 58.5 },
    { id: 'chest', label: 'Pecho', side: 'right', ax: 19.2, ay: 24.0, tx: 33.0, ty: 22.5 },
    { id: 'forearms', label: 'Antebrazos', side: 'right', ax: 24.2, ay: 36.5, tx: 33.0, ty: 35.5 },
    { id: 'obliques', label: 'Oblicuos', side: 'right', ax: 18.8, ay: 42.5, tx: 33.0, ty: 45.0 },
    { id: 'calves', label: 'Gemelos', side: 'right', ax: 19.8, ay: 74.0, tx: 33.0, ty: 73.5 }
  ];

  const BACK_CALLOUTS = [
    { id: 'upper_back', label: 'Espalda alta', side: 'left', ax: 48.5, ay: 22.0, tx: 34.5, ty: 20.5 },
    { id: 'triceps', label: 'Tríceps', side: 'left', ax: 44.6, ay: 29.5, tx: 34.5, ty: 30.5 },
    { id: 'lower_back', label: 'Lumbar', side: 'left', ax: 50.8, ay: 40.5, tx: 34.5, ty: 41.5 },
    { id: 'hamstrings', label: 'Isquios', side: 'left', ax: 48.4, ay: 60.5, tx: 34.5, ty: 60.5 },
    { id: 'shoulders', label: 'Hombros', side: 'right', ax: 58.2, ay: 19.5, tx: 70.0, ty: 18.5 },
    { id: 'lats', label: 'Dorsales', side: 'right', ax: 56.8, ay: 31.0, tx: 70.0, ty: 31.5 },
    { id: 'glutes', label: 'Glúteos', side: 'right', ax: 55.2, ay: 47.5, tx: 70.0, ty: 48.0 },
    { id: 'calves', label: 'Gemelos', side: 'right', ax: 56.2, ay: 74.0, tx: 70.0, ty: 73.5 }
  ];

  function renderCallouts(callouts, selectedId, primarySet) {
    return callouts
      .filter((c) => window.PROFIT_MUSCLES && window.PROFIT_MUSCLES[c.id])
      .map((c) => {
        const isSel = selectedId === c.id;
        const hasPrimary = (window.PROFIT_MUSCLES[c.id]?.anatomical || []).some((aid) => primarySet.has(aid));
        const active = isSel || hasPrimary;
        const anchor = c.side === 'left' ? 'end' : 'start';
        const lx = c.side === 'left' ? c.tx - 1.2 : c.tx + 1.2;
        const midX = c.side === 'left' ? c.tx + 4.0 : c.tx - 4.0;
        const cls = `bm-callout ${active ? 'is-active' : ''} ${isSel ? 'is-selected' : ''}`;
        return `
          <g class="${cls}" data-muscle="${c.id}" style="cursor:pointer;">
            <polyline points="${c.ax},${c.ay} ${midX},${c.ty} ${c.tx},${c.ty}" class="bm-callout-line" fill="none" />
            <circle cx="${c.ax}" cy="${c.ay}" r="1.05" class="bm-callout-dot" />
            <text x="${lx}" y="${c.ty + 1.05}" text-anchor="${anchor}" class="bm-callout-text">${c.label}</text>
          </g>
        `;
      })
      .join('');
  }

  function renderPaths(muscles, primarySet, secondarySet, selectedSet) {
    return (muscles || [])
      .map((part) => {
        const profitGroup = inverseMap[part.id] || '';
        let cls = 'bm-path';
        if (selectedSet.has(part.id)) cls += ' bm-selected';
        else if (primarySet.has(part.id)) cls += ' bm-primary';
        else if (secondarySet.has(part.id)) cls += ' bm-secondary';
        const label = profitGroup ? window.PROFIT_MUSCLES[profitGroup]?.name || '' : '';
        return `<path d="${part.path}" class="${cls}" data-bm-id="${part.id}" ${
          profitGroup ? `data-muscle="${profitGroup}"` : ''
        }><title>${label}</title></path>`;
      })
      .join('');
  }

  function renderSide(muscles, title, viewBox, primarySet, secondarySet, selectedSet) {
    return `
      <div class="anatomy-col">
        <div class="anatomy-side-label">${title}</div>
        <svg viewBox="${viewBox}" class="anatomy-svg-real" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${title}">
          ${renderPaths(muscles, primarySet, secondarySet, selectedSet)}
        </svg>
      </div>
    `;
  }

  function render({ primary = [], secondary = [], selected = null, large = false, side = 'front' } = {}) {
    const primarySet = expandIds(primary);
    const secondarySet = expandIds(secondary);
    const selectedSet = selected ? expandIds([selected]) : new Set();
    const BM = window.BodyMuscles;
    if (!BM || !BM.FRONT_MUSCLES || !BM.BACK_MUSCLES) {
      return '<div class="text-muted-c text-center py-4">Mapa anatómico no disponible</div>';
    }

    // Single-side interactive annotated view with flip button for the main Cuerpo screen
    if (large) {
      const isBack = side === 'back';
      const title = isBack ? 'Vista trasera' : 'Vista frontal';
      const viewBox = isBack ? '12.5 -2 79.5 98' : '-24 -2 79.5 98';
      const muscles = isBack ? BM.BACK_MUSCLES : BM.FRONT_MUSCLES;
      const callouts = isBack ? BACK_CALLOUTS : FRONT_CALLOUTS;

      return `
        <div class="anatomy-single-stage">
          <div class="anatomy-side-label mb-2">${title}</div>
          <div class="anatomy-flip-wrap ${isBack ? 'is-back' : ''}">
            <svg viewBox="${viewBox}" class="anatomy-svg-annotated" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${title}">
              ${renderPaths(muscles, primarySet, secondarySet, selectedSet)}
              ${renderCallouts(callouts, selected, primarySet)}
            </svg>
          </div>
          <div class="d-flex justify-content-center mt-3">
            <button type="button" class="btn-glass-secondary px-4" style="height:38px;" data-flip-anatomy="1">
              <i data-lucide="rotate-cw" style="width:15px;height:15px;"></i>
              ${isBack ? 'Girar a vista frontal' : 'Girar a vista trasera'}
            </button>
          </div>
        </div>
        <div class="d-flex flex-wrap justify-content-center gap-3 mt-3" style="font-size: 12px; color: var(--text-muted);">
          <span class="d-inline-flex align-items-center gap-1">
            <span class="status-dot" style="background: var(--accent);"></span>Principal
          </span>
          <span class="d-inline-flex align-items-center gap-1">
            <span class="status-dot" style="background: rgba(232, 106, 58, 0.46);"></span>Secundario
          </span>
          <span class="d-inline-flex align-items-center gap-1">
            <span class="status-dot dot-inactive"></span>Sin trabajar
          </span>
        </div>
      `;
    }

    // Compact dual preview inside exercise detail modal & today's routine card
    return `
      <div class="anatomy-stage">
        ${renderSide(BM.FRONT_MUSCLES, 'Vista frontal', '-1.5 -1 34.5 96', primarySet, secondarySet, selectedSet)}
        ${renderSide(BM.BACK_MUSCLES, 'Vista posterior', '35 -1 34.5 96', primarySet, secondarySet, selectedSet)}
      </div>
      <div class="d-flex flex-wrap justify-content-center gap-3 mt-2" style="font-size: 12px; color: var(--text-muted);">
        <span class="d-inline-flex align-items-center gap-1">
          <span class="status-dot" style="background: var(--accent);"></span>Principal
        </span>
        <span class="d-inline-flex align-items-center gap-1">
          <span class="status-dot" style="background: rgba(232, 106, 58, 0.46);"></span>Secundario
        </span>
        <span class="d-inline-flex align-items-center gap-1">
          <span class="status-dot dot-inactive"></span>Sin trabajar
        </span>
      </div>
    `;
  }

  return { render };
})();
