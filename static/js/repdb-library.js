// Biblioteca animada de 1,323 ejercicios con GIFs reales en español (ExerciseGymGifsDB via jsDelivr CDN)
// Reemplaza las ilustraciones estáticas anteriores manteniendo separados los 34 ejercicios 3D.

window.ProfitRepDB = (function () {
  let cache = null;
  let loading = null;

  const state = {
    query: '',
    eq: 'all',
    part: 'all',
    cat: 'all',
    limit: 24
  };

  const EQ_LABELS = {
    bodyweight: 'Peso corporal',
    dumbbell: 'Mancuernas',
    barbell: 'Barra',
    cable: 'Polea',
    lever: 'Máquina',
    machine: 'Máquina',
    smith: 'Smith',
    kettlebell: 'Kettlebell',
    band: 'Banda',
    'ez-bar': 'Barra Z',
    sled: 'Trineo',
    other: 'Otro'
  };

  const PART_LABELS = {
    chest: 'Pecho',
    back: 'Espalda',
    shoulders: 'Hombros',
    arms: 'Brazos',
    legs: 'Piernas',
    core: 'Abdomen',
    cardio: 'Cardio'
  };

  const CAT_LABELS = {
    strength: 'Fuerza',
    cardio: 'Cardio',
    stretching: 'Estiramiento',
    plyometrics: 'Pliometría'
  };

  function escapeHtml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  async function ensureLoaded() {
    if (cache) return cache;
    if (!loading) {
      loading = fetch('data/gifs-es.json')
        .then((r) => r.json())
        .then((arr) => {
          cache = Array.isArray(arr) ? arr : [];
          return cache;
        })
        .catch(() => {
          cache = [];
          return cache;
        });
    }
    return loading;
  }

  function filterItems(items) {
    const q = state.query.trim().toLowerCase();
    return items.filter((e) => {
      if (state.eq === 'machine') {
        if (!['lever', 'machine', 'smith'].includes(e.eq)) return false;
      } else if (state.eq !== 'all' && e.eq !== state.eq) {
        return false;
      }
      if (state.part !== 'all' && e.part !== state.part) return false;
      if (state.cat !== 'all' && e.cat !== state.cat) return false;
      if (q) {
        const hay = `${e.name} ${e.muscle} ${e.part} ${e.eq} ${(e.secondary || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderCardsHtml(filtered) {
    if (!filtered.length) {
      return `<div class="col-12"><div class="glass-subcard p-4 text-center text-secondary-c" style="font-size:13px;">Sin resultados para esta combinación de filtros.</div></div>`;
    }
    return filtered
      .slice(0, state.limit)
      .map((e) => {
        const eqLabel = EQ_LABELS[e.eq] || e.eq || 'Equipo';
        const isBw = e.eq === 'bodyweight';
        const isMach = ['lever', 'machine', 'smith'].includes(e.eq);
        return `
          <div class="col-md-6 col-xl-4">
            <div class="glass-card glass-card-interactive p-3 h-100 d-flex flex-column" style="cursor:pointer;" data-repdb-open="${escapeHtml(e.id)}">
              <div class="d-flex align-items-center justify-content-center mb-3" style="aspect-ratio:16/10;border-radius:12px;background:#ffffff;overflow:hidden;">
                <img src="${e.gif}" alt="${escapeHtml(e.name)}" loading="lazy" style="width:100%;height:100%;object-fit:contain;" />
              </div>
              <div class="d-flex align-items-center justify-content-between gap-2 mb-1">
                <span class="quiet-chip ${isBw ? 'quiet-chip-positive' : isMach ? 'quiet-chip-accent' : ''}" style="font-size:10px;padding:1px 7px;">${escapeHtml(eqLabel)}</span>
                <span class="text-muted-c" style="font-size:11px;">${escapeHtml(PART_LABELS[e.part] || e.part)}</span>
              </div>
              <div class="fw-medium mb-1" style="font-size:14px;">${escapeHtml(e.name)}</div>
              <div class="d-flex flex-wrap gap-1 mt-auto pt-2">
                ${e.cat ? `<span class="quiet-chip" style="font-size:10px;padding:1px 7px;">${escapeHtml(CAT_LABELS[e.cat] || e.cat)}</span>` : ''}
                ${e.muscle ? `<span class="quiet-chip quiet-chip-accent" style="font-size:10px;padding:1px 7px;">${escapeHtml(e.muscle)}</span>` : ''}
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function openDetail(item, modalObj) {
    if (!item || !modalObj) return;
    if (window.Profit3D) window.Profit3D.unmount();

    const eqLabel = EQ_LABELS[item.eq] || item.eq || 'Equipo';
    document.getElementById('exModalTitle').textContent = item.name;
    document.getElementById('exModalMeta').textContent = `${eqLabel} · ${PART_LABELS[item.part] || item.part} · ${CAT_LABELS[item.cat] || item.cat}`;

    document.getElementById('exModalBody').innerHTML = `
      <div class="row g-3">
        <div class="col-md-6">
          <div class="d-flex align-items-center justify-content-center mb-3" style="height:300px;border-radius:14px;background:#ffffff;overflow:hidden;">
            <img src="${item.gif}" alt="${escapeHtml(item.name)}" style="max-width:100%;max-height:100%;object-fit:contain;" />
          </div>
          <div class="d-flex flex-wrap gap-1">
            <span class="quiet-chip quiet-chip-accent">${escapeHtml(item.muscle || item.part)}</span>
            ${(item.secondary || []).map((m) => `<span class="quiet-chip">${escapeHtml(m)}</span>`).join('')}
          </div>
        </div>
        <div class="col-md-6">
          <div class="section-label">Instrucciones paso a paso</div>
          <ol class="ps-3 text-secondary-c m-0" style="font-size:13px;">
            ${(item.steps || []).map((s) => `<li class="mb-2">${escapeHtml(s)}</li>`).join('')}
          </ol>
        </div>
      </div>
    `;
    modalObj.show();
  }

  async function mount(container, _userId, modalObj) {
    if (!container) return;
    container.innerHTML = `<div class="glass-subcard p-4 text-center text-muted-c" style="font-size:13px;">Cargando biblioteca animada…</div>`;
    const items = await ensureLoaded();

    const chipRow = (key, opts) =>
      opts
        .map(
          (o) => `<button type="button" class="quiet-chip border-0 ${state[key] === o.id ? 'quiet-chip-accent' : ''}" style="cursor:pointer;" data-rdb-filter="${key}" data-rdb-val="${o.id}">${o.label}</button>`
        )
        .join('');

    const EQ_OPTS = [
      { value: 'all', label: 'Equipo: Todos' },
      { value: 'bodyweight', label: 'Sin máquinas' },
      { value: 'machine', label: 'Máquinas' },
      { value: 'cable', label: 'Polea' },
      { value: 'dumbbell', label: 'Mancuernas' },
      { value: 'barbell', label: 'Barra' },
      { value: 'kettlebell', label: 'Kettlebell' },
      { value: 'band', label: 'Bandas' }
    ];
    const PART_OPTS = [
      { value: 'all', label: 'Zona: Todas' },
      { value: 'chest', label: 'Pecho' },
      { value: 'back', label: 'Espalda' },
      { value: 'shoulders', label: 'Hombros' },
      { value: 'arms', label: 'Brazos' },
      { value: 'legs', label: 'Piernas' },
      { value: 'core', label: 'Abdomen' }
    ];
    const CAT_OPTS = [
      { value: 'all', label: 'Tipo: Todos' },
      { value: 'strength', label: 'Fuerza' },
      { value: 'cardio', label: 'Cardio' },
      { value: 'stretching', label: 'Estiramiento' },
      { value: 'plyometrics', label: 'Pliometría' }
    ];

    const draw = () => {
      const filtered = filterItems(items);
      const hasFilter = state.eq !== 'all' || state.part !== 'all' || state.cat !== 'all' || Boolean(state.query.trim());

      container.innerHTML = `
        <div class="row g-2 align-items-center mb-3" style="position:relative;z-index:40;">
          <div class="col-12 col-lg-4">
            <input type="text" id="rdbSearchInput" class="form-control form-control-glass w-100" placeholder="Buscar ejercicio (sentadilla, press, polea...)" value="${escapeHtml(state.query)}" />
          </div>
          <div class="col-6 col-sm-4 col-lg-2" id="rdbEqMount"></div>
          <div class="col-6 col-sm-4 col-lg-2" id="rdbPartMount"></div>
          <div class="col-6 col-sm-4 col-lg-2" id="rdbCatMount"></div>
          <div class="col-6 col-sm-12 col-lg-2 d-flex align-items-center justify-content-end gap-2">
            ${hasFilter ? '<button type="button" class="quiet-chip border-0" style="cursor:pointer;" id="rdbClearBtn">Limpiar</button>' : ''}
            <span class="font-mono-num text-muted-c text-nowrap" id="rdbCountLabel" style="font-size:12px;">${filtered.length} ej.</span>
          </div>
        </div>
        <div class="row g-3 exercise-grid-animate" id="rdbGrid">${renderCardsHtml(filtered)}</div>
        ${
          filtered.length > state.limit
            ? `<div class="text-center mt-3"><button type="button" class="btn-glass-secondary" id="rdbLoadMoreBtn">Cargar más (${filtered.length - state.limit} restantes)</button></div>`
            : ''
        }
      `;

      const bindCards = () => {
        container.querySelectorAll('[data-repdb-open]').forEach((card) => {
          card.addEventListener('click', () => {
            const it = items.find((x) => x.id === card.dataset.repdbOpen);
            openDetail(it, modalObj);
          });
        });
      };

      if (window.ProfitUI && window.ProfitUI.renderSelect) {
        window.ProfitUI.renderSelect(container.querySelector('#rdbEqMount'), { id: 'rdbEqSelect', options: EQ_OPTS, value: state.eq });
        window.ProfitUI.renderSelect(container.querySelector('#rdbPartMount'), { id: 'rdbPartSelect', options: PART_OPTS, value: state.part });
        window.ProfitUI.renderSelect(container.querySelector('#rdbCatMount'), { id: 'rdbCatSelect', options: CAT_OPTS, value: state.cat });

        container.querySelector('#rdbEqSelect')?.addEventListener('change', (e) => {
          state.eq = e.target.value;
          state.limit = 24;
          draw();
        });
        container.querySelector('#rdbPartSelect')?.addEventListener('change', (e) => {
          state.part = e.target.value;
          state.limit = 24;
          draw();
        });
        container.querySelector('#rdbCatSelect')?.addEventListener('change', (e) => {
          state.cat = e.target.value;
          state.limit = 24;
          draw();
        });
      }

      container.querySelector('#rdbClearBtn')?.addEventListener('click', () => {
        state.eq = 'all';
        state.part = 'all';
        state.cat = 'all';
        state.query = '';
        state.limit = 24;
        draw();
      });

      container.querySelector('#rdbLoadMoreBtn')?.addEventListener('click', () => {
        state.limit += 24;
        draw();
      });

      const input = container.querySelector('#rdbSearchInput');
      let deb = null;
      input?.addEventListener('input', () => {
        clearTimeout(deb);
        deb = setTimeout(() => {
          state.query = input.value;
          state.limit = 24;
          const f2 = filterItems(items);
          const lbl = container.querySelector('#rdbCountLabel');
          if (lbl) lbl.textContent = `${f2.length} ej.`;
          const grid = container.querySelector('#rdbGrid');
          if (grid) {
            grid.innerHTML = renderCardsHtml(f2);
            bindCards();
          }
        }, 120);
      });

      bindCards();
    };

    draw();
  }

  return { mount, ensureLoaded };
})();
