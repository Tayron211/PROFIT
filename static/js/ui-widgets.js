// Componentes propios Liquid Glass: Select (desplegable) y DatePicker (calendario)
// Reemplazan por completo los controles nativos de Windows.

window.ProfitUI = (function () {
  const MONTHS = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  const WEEKDAYS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function closeAllPopovers(except = null) {
    document.querySelectorAll('.lg-dropdown-wrap.open, .lg-datepicker-wrap.open').forEach((el) => {
      if (el !== except) {
        el.classList.remove('open');
        if (el._portalMenu) {
          el._portalMenu.classList.remove('is-portal-open');
          if (el._portalMenu.parentNode === document.body) {
            el.appendChild(el._portalMenu);
          }
          el._portalMenu.style.position = '';
          el._portalMenu.style.top = '';
          el._portalMenu.style.left = '';
          el._portalMenu.style.right = '';
          el._portalMenu.style.width = '';
        }
      }
    });
  }

  window.addEventListener('scroll', (e) => {
    if (e.target && e.target.closest && e.target.closest('.lg-select-menu, .lg-calendar-popover')) return;
    closeAllPopovers();
  }, { passive: true, capture: true });
  window.addEventListener('resize', () => closeAllPopovers(), { passive: true });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.lg-dropdown-wrap') && !e.target.closest('.lg-datepicker-wrap')) {
      closeAllPopovers();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllPopovers();
  });

  // ---- Menú desplegable Liquid Glass ----
  function renderSelect(container, { id, name, options = [], value = '', placeholder = 'Seleccionar' }) {
    if (!container) return;
    const selected = options.find((o) => String(o.value) === String(value)) || options[0] || { value: '', label: placeholder };

    container.innerHTML = `
      <div class="lg-dropdown-wrap" data-lg-select="${esc(id)}">
        <input type="hidden" id="${esc(id)}" name="${esc(name || id)}" value="${esc(selected.value)}" />
        <button type="button" class="lg-select-trigger" aria-haspopup="listbox">
          <span class="lg-select-label text-truncate">${esc(selected.label)}</span>
          <svg class="lg-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        <div class="lg-select-menu" role="listbox">
          ${options
            .map(
              (o) => `
            <button type="button" class="lg-select-option ${String(o.value) === String(selected.value) ? 'selected' : ''}" data-opt-value="${esc(o.value)}" data-opt-label="${esc(o.label)}">
              <div class="min-w-0 text-start">
                <div class="text-truncate">${esc(o.label)}</div>
                ${o.sub ? `<div class="lg-opt-sub text-truncate">${esc(o.sub)}</div>` : ''}
              </div>
              <span class="lg-opt-check">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
              </span>
            </button>
          `
            )
            .join('')}
        </div>
      </div>
    `;

    const wrap = container.querySelector('.lg-dropdown-wrap');
    const trigger = wrap.querySelector('.lg-select-trigger');
    const menu = wrap.querySelector('.lg-select-menu');
    const hidden = wrap.querySelector('input[type="hidden"]');
    const labelEl = wrap.querySelector('.lg-select-label');
    wrap._portalMenu = menu;

    const positionPortal = () => {
      const r = trigger.getBoundingClientRect();
      menu.style.position = 'fixed';
      menu.style.left = `${Math.round(r.left)}px`;
      menu.style.right = 'auto';
      menu.style.top = `${Math.round(r.bottom + 6)}px`;
      menu.style.width = `${Math.round(r.width)}px`;
      menu.style.zIndex = '2000';
      if (menu.parentNode !== document.body) document.body.appendChild(menu);
      // Force layout so transition animates cleanly
      void menu.offsetWidth;
      menu.classList.add('is-portal-open');
    };

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !wrap.classList.contains('open');
      closeAllPopovers(wrap);
      if (willOpen) {
        wrap.classList.add('open');
        positionPortal();
      } else {
        closeAllPopovers();
      }
    });

    menu.querySelectorAll('.lg-select-option').forEach((optBtn) => {
      optBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        hidden.value = optBtn.dataset.optValue;
        labelEl.textContent = optBtn.dataset.optLabel;
        menu.querySelectorAll('.lg-select-option').forEach((b) => b.classList.remove('selected'));
        optBtn.classList.add('selected');
        closeAllPopovers();
        hidden.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  }

  // ---- Calendario Liquid Glass ----
  function formatDisplayDate(iso) {
    if (!iso) return 'Elegir fecha';
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return iso;
    return `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;
  }

  function toISO(y, m, d) {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function renderDatePicker(container, { id, value = null }) {
    if (!container) return;
    const now = new Date();
    const initialISO = value || toISO(now.getFullYear(), now.getMonth(), now.getDate());
    let [selY, selM, selD] = initialISO.split('-').map(Number);
    let viewY = selY;
    let viewM = selM - 1;
    let currentValue = initialISO;

    container.innerHTML = `
      <div class="lg-datepicker-wrap" data-lg-date="${esc(id)}">
        <input type="hidden" id="${esc(id)}" value="${esc(currentValue)}" />
        <button type="button" class="lg-select-trigger">
          <span class="d-inline-flex align-items-center gap-2">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="color: var(--accent);"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
            <span class="lg-date-label font-mono-num">${esc(formatDisplayDate(currentValue))}</span>
          </span>
          <svg class="lg-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        <div class="lg-calendar-popover"></div>
      </div>
    `;

    const wrap = container.querySelector('.lg-datepicker-wrap');
    const trigger = wrap.querySelector('.lg-select-trigger');
    const hidden = wrap.querySelector('input[type="hidden"]');
    const labelEl = wrap.querySelector('.lg-date-label');
    const pop = wrap.querySelector('.lg-calendar-popover');
    wrap._portalMenu = pop;

    const positionCalendarPortal = () => {
      const r = trigger.getBoundingClientRect();
      pop.style.position = 'fixed';
      pop.style.zIndex = '2050';
      pop.style.right = 'auto';
      pop.style.width = `${Math.max(264, Math.min(312, Math.round(r.width)))}px`;
      if (pop.parentNode !== document.body) document.body.appendChild(pop);
      const popW = pop.offsetWidth || 280;
      const popH = pop.offsetHeight || 310;
      const left = Math.max(10, Math.min(window.innerWidth - popW - 10, Math.round(r.left)));
      const fitsBelow = r.bottom + 6 + popH <= window.innerHeight - 10;
      const top = fitsBelow
        ? Math.round(r.bottom + 6)
        : Math.max(10, Math.round(r.top - popH - 6));
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
      void pop.offsetWidth;
      pop.classList.add('is-portal-open');
    };

    function drawCalendar() {
      const firstDay = new Date(viewY, viewM, 1);
      const startWeekday = (firstDay.getDay() + 6) % 7; // lunes = 0
      const daysInMonth = new Date(viewY, viewM + 1, 0).getDate();
      const todayISO = toISO(now.getFullYear(), now.getMonth(), now.getDate());

      let cells = '';
      for (let i = 0; i < startWeekday; i++) {
        cells += '<span class="lg-cal-empty"></span>';
      }
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = toISO(viewY, viewM, d);
        const isToday = iso === todayISO;
        const isSelected = iso === currentValue;
        cells += `<button type="button" class="lg-cal-day ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}" data-cal-iso="${iso}">${d}</button>`;
      }

      pop.innerHTML = `
        <div class="lg-cal-header">
          <button type="button" class="lg-cal-nav" data-cal-nav="-1" aria-label="Mes anterior">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <span class="lg-cal-title">${MONTHS[viewM]} ${viewY}</span>
          <button type="button" class="lg-cal-nav" data-cal-nav="1" aria-label="Mes siguiente">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg>
          </button>
        </div>
        <div class="lg-cal-weekdays">
          ${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}
        </div>
        <div class="lg-cal-grid">${cells}</div>
        <div class="d-flex justify-content-between align-items-center mt-2 pt-2 border-top" style="border-color: var(--glass-border) !important;">
          <button type="button" class="lg-cal-today-btn" data-cal-today="1">Hoy</button>
          <span class="font-mono-num text-muted-c" style="font-size: 11px;">${currentValue}</span>
        </div>
      `;

      pop.querySelectorAll('[data-cal-nav]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          viewM += parseInt(btn.dataset.calNav, 10);
          if (viewM < 0) { viewM = 11; viewY -= 1; }
          if (viewM > 11) { viewM = 0; viewY += 1; }
          drawCalendar();
        });
      });

      pop.querySelectorAll('[data-cal-iso]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          currentValue = btn.dataset.calIso;
          hidden.value = currentValue;
          labelEl.textContent = formatDisplayDate(currentValue);
          closeAllPopovers();
          drawCalendar();
          hidden.dispatchEvent(new Event('change', { bubbles: true }));
        });
      });

      pop.querySelector('[data-cal-today]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        viewY = now.getFullYear();
        viewM = now.getMonth();
        currentValue = todayISO;
        hidden.value = currentValue;
        labelEl.textContent = formatDisplayDate(currentValue);
        drawCalendar();
        closeAllPopovers();
        hidden.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }

    drawCalendar();

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !wrap.classList.contains('open');
      closeAllPopovers(wrap);
      if (willOpen) {
        wrap.classList.add('open');
        positionCalendarPortal();
      } else {
        closeAllPopovers();
      }
    });
  }

  // ---- Tooltip Liquid Glass global (reemplaza el cuadro nativo de Windows en todo el proyecto) ----
  let tipEl = null;
  let activeTipTarget = null;

  function ensureTooltip() {
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'profit-tooltip';
      document.body.appendChild(tipEl);
    }
    return tipEl;
  }

  function hideTooltip() {
    if (tipEl) tipEl.classList.remove('is-visible');
    activeTipTarget = null;
  }

  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest('[title], [data-tip]');
    if (!el) return;
    if (el.hasAttribute('title')) {
      const val = el.getAttribute('title');
      if (val) el.setAttribute('data-tip', val);
      el.removeAttribute('title');
    }
    const text = el.getAttribute('data-tip');
    if (!text) return;
    activeTipTarget = el;
    const tip = ensureTooltip();
    tip.textContent = text;
    const rect = el.getBoundingClientRect();
    const x = Math.min(window.innerWidth - 16, Math.max(16, rect.left + rect.width / 2));
    const y = rect.top > 40 ? rect.top - 36 : rect.bottom + 8;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
    requestAnimationFrame(() => tip.classList.add('is-visible'));
  });

  document.addEventListener('mouseout', (e) => {
    if (activeTipTarget && !activeTipTarget.contains(e.relatedTarget)) {
      hideTooltip();
    }
  });

  document.addEventListener('scroll', hideTooltip, true);
  document.addEventListener('mousedown', hideTooltip);

  return { renderSelect, renderDatePicker, closeAllPopovers };
})();
