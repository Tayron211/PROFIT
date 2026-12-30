// Funcionalidades inspiradas en chathushkaimasara/My-Workouts v2.6.0:
// 1. Asistencia al gimnasio en 1 toque ("Hoy en el gym") + heatmap anual interactivo
// 2. Medidas corporales (Pecho, Cintura, Brazos, Muslos, Pantorrillas, Hombros en cm)
// 3. Rastreador de Carrera / Cardio (cronómetro, distancia, ritmo min/km, kcal)
// 4. Píldora flotante de descanso activo (Active Rest Pill)
// 5. Efecto sutil de partículas al completar hitos

window.MyWorkouts = (function () {
  const ATT_KEY = 'profit_mw_attendance_v1';
  const MEAS_KEY = 'profit_mw_measurements_v1';
  const RUN_KEY = 'profit_mw_runs_v1';

  function todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  // ---- 1. Asistencia al gym ----
  function getAttendance(userId) {
    try {
      const map = JSON.parse(localStorage.getItem(ATT_KEY) || '{}');
      if (Array.isArray(map[userId])) return map[userId];
    } catch (_) {}
    // Seed reciente realista
    const d = new Date();
    const out = [];
    [1, 2, 4, 6, 8, 9, 11, 13, 15, 17, 19, 22].forEach((offset) => {
      const copy = new Date(d);
      copy.setDate(d.getDate() - offset);
      out.push(copy.toISOString().slice(0, 10));
    });
    return out;
  }

  function toggleAttendance(userId, iso = todayISO()) {
    try {
      const map = JSON.parse(localStorage.getItem(ATT_KEY) || '{}');
      const list = new Set(Array.isArray(map[userId]) ? map[userId] : getAttendance(userId));
      // La asistencia solo se marca 1 vez al día y no se puede quitar
      if (list.has(iso)) {
        return { added: false, alreadyChecked: true, days: Array.from(list).sort() };
      }
      list.add(iso);
      map[userId] = Array.from(list).sort();
      localStorage.setItem(ATT_KEY, JSON.stringify(map));
      return { added: true, alreadyChecked: false, days: map[userId] };
    } catch (_) {
      return { added: false, alreadyChecked: false, days: [] };
    }
  }

  function isTodayChecked(userId) {
    return getAttendance(userId).includes(todayISO());
  }

  function renderAttendanceCard(userId) {
    const days = getAttendance(userId);
    const checked = days.includes(todayISO());
    return `
      <div class="glass-card py-2 px-3 d-flex align-items-center justify-content-between gap-2" style="border-radius:14px;">
        <div class="d-flex flex-wrap align-items-center gap-2 min-w-0">
          <span class="fw-medium text-truncate" style="font-size:13.5px;">
            ${checked ? 'Asistencia registrada hoy' : 'Marca tu entrada al entrenar'}
          </span>
          <span class="text-muted-c font-mono-num text-nowrap" style="font-size:11.5px;">· ${days.length} días</span>
        </div>
        <button type="button" class="${checked ? 'btn-glass-secondary' : 'btn-glass-accent'} flex-shrink-0" style="height:30px;padding:0 12px;font-size:12px;${checked ? 'opacity:0.8;cursor:default;' : ''}" id="mwAttendanceBtn" ${checked ? 'disabled aria-disabled="true"' : ''}>
          <i data-lucide="${checked ? 'check-circle-2' : 'calendar-check'}" style="width:14px;height:14px;"></i>
          ${checked ? 'Asistencia marcada' : 'Marcar asistencia'}
        </button>
      </div>
    `;
  }

  // ---- 2. Medidas corporales (Body Atlas logger) ----
  const DEFAULT_MEAS = {
    chest: 98,
    shoulders: 114,
    arms: 35,
    waist: 79,
    thighs: 57,
    calves: 37
  };

  function getMeasurements(userId) {
    try {
      const map = JSON.parse(localStorage.getItem(MEAS_KEY) || '{}');
      if (map[userId]) return { ...DEFAULT_MEAS, ...map[userId] };
    } catch (_) {}
    return { ...DEFAULT_MEAS };
  }

  function saveMeasurement(userId, key, val) {
    try {
      const map = JSON.parse(localStorage.getItem(MEAS_KEY) || '{}');
      const cur = getMeasurements(userId);
      cur[key] = Math.round(Number(val) * 10) / 10;
      map[userId] = cur;
      localStorage.setItem(MEAS_KEY, JSON.stringify(map));
      return cur;
    } catch (_) {
      return DEFAULT_MEAS;
    }
  }

  function renderMeasurementsGrid(userId) {
    const m = getMeasurements(userId);
    const items = [
      { key: 'chest', label: 'Pecho' },
      { key: 'shoulders', label: 'Hombros' },
      { key: 'arms', label: 'Brazos' },
      { key: 'waist', label: 'Cintura' },
      { key: 'thighs', label: 'Muslos' },
      { key: 'calves', label: 'Pantorrillas' }
    ];
    return `
      <div class="row g-2">
        ${items
          .map(
            (it) => `
          <div class="col-6 col-sm-4">
            <div class="glass-subcard p-2 px-3">
              <div class="text-muted-c" style="font-size:11px;">${it.label}</div>
              <div class="d-flex align-items-center gap-1 mt-1">
                <input type="number" step="0.5" min="15" max="200" value="${m[it.key]}" class="form-control form-control-glass font-mono-num p-1 px-2" style="width:68px;font-size:13px;" data-meas-key="${it.key}" />
                <span class="text-muted-c" style="font-size:11px;">cm</span>
              </div>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  // ---- 3. Historial de Carrera / Cardio ----
  function getRuns(userId) {
    try {
      const map = JSON.parse(localStorage.getItem(RUN_KEY) || '{}');
      if (Array.isArray(map[userId])) return map[userId];
    } catch (_) {}
    return [
      { id: 'r1', date: '2026-12-24', distance_km: 5.2, duration_sec: 1690, mode: 'Exterior', kcal: 342 },
      { id: 'r2', date: '2026-12-21', distance_km: 3.4, duration_sec: 1080, mode: 'Cinta', kcal: 228 }
    ];
  }

  function addRun(userId, entry) {
    try {
      const map = JSON.parse(localStorage.getItem(RUN_KEY) || '{}');
      const list = getRuns(userId);
      list.unshift({ id: `run-${Date.now()}`, date: todayISO(), ...entry });
      map[userId] = list.slice(0, 20);
      localStorage.setItem(RUN_KEY, JSON.stringify(map));
      return map[userId];
    } catch (_) {
      return [];
    }
  }

  function formatDuration(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatPace(distanceKm, sec) {
    if (!distanceKm || distanceKm <= 0) return '--:--';
    const paceSec = Math.round(sec / distanceKm);
    return `${Math.floor(paceSec / 60)}:${String(paceSec % 60).padStart(2, '0')}`;
  }

  // ---- 4. Celebración de partículas minimalista ----
  function burst() {
    const layer = document.createElement('div');
    layer.className = 'mw-burst-layer';
    const colors = ['#e86a3a', '#34b87a', '#5b9cf6', '#f4f5f7'];
    for (let i = 0; i < 18; i++) {
      const p = document.createElement('span');
      p.className = 'mw-particle';
      const angle = (Math.PI * 2 * i) / 18;
      const dist = 56 + Math.random() * 58;
      p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      p.style.setProperty('--dy', `${Math.sin(angle) * dist - 20}px`);
      p.style.background = colors[i % colors.length];
      layer.appendChild(p);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 820);
  }

  // ---- 5. Píldora flotante de descanso activo (con notificación push + sonido + vibración + Date.now) ----
  let pillTimer = null;
  let pillSeconds = 0;
  let pillEndTime = 0;
  let audioCtx = null;

  function unlockAudio() {
    try {
      if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
        const AC = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AC();
      }
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    } catch (_) {}
  }

  function playChimeFallback() {
    try {
      if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
        const AC = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AC();
      }
      if (!audioCtx) return;
      const now = audioCtx.currentTime;
      [660, 880].forEach((freq, i) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, now + i * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.16 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.24);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + i * 0.16);
        osc.stop(now + i * 0.16 + 0.26);
      });
    } catch (_) {}
  }

  function requestPushPermission() {
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    } catch (_) {}
  }

  function notifyRestComplete() {
    let played = false;
    try {
      if (window.GymMane && window.GymMane.playRestOverSound) {
        window.GymMane.playRestOverSound();
        played = true;
      }
    } catch (_) {}
    if (!played) playChimeFallback();

    try {
      if (navigator.vibrate) navigator.vibrate([220, 100, 220]);
    } catch (_) {}

    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Descanso terminado · PROFIT', {
          body: 'Listo para la siguiente serie',
          icon: 'assets/gymmane/img/app_icon.png',
          tag: 'profit-rest-done',
          renotify: true
        });
      }
    } catch (_) {}
  }

  function hidePillSmoothly() {
    const pill = document.getElementById('mwRestPill');
    if (!pill) return;
    pill.classList.add('is-leaving');
    setTimeout(() => pill.remove(), 260);
  }

  function updatePillDOM() {
    let pill = document.getElementById('mwRestPill');
    if (pillSeconds <= 0) {
      hidePillSmoothly();
      return;
    }
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'mwRestPill';
      pill.className = 'mw-rest-pill';
      pill.innerHTML = `
        <span class="status-dot dot-accent"></span>
        <span class="font-mono-num fw-medium" id="mwRestPillTime">${formatDuration(pillSeconds)}</span>
        <span class="mw-rest-label" style="font-size:12px;">Descanso</span>
        <button type="button" class="mw-pill-btn" data-pill-add="15">+15s</button>
        <button type="button" class="mw-pill-btn" data-pill-close="1" aria-label="Cerrar">×</button>
      `;
      document.body.appendChild(pill);
      pill.querySelector('[data-pill-add]').addEventListener('click', () => {
        pillEndTime += 15000;
        pillSeconds = Math.max(0, Math.ceil((pillEndTime - Date.now()) / 1000));
        updatePillDOM();
      });
      pill.querySelector('[data-pill-close]').addEventListener('click', () => {
        clearInterval(pillTimer);
        pillSeconds = 0;
        pillEndTime = 0;
        hidePillSmoothly();
      });
    } else {
      const t = document.getElementById('mwRestPillTime');
      if (t) t.textContent = formatDuration(pillSeconds);
    }
  }

  function startRestPill(seconds, onDone) {
    if (pillTimer) clearInterval(pillTimer);
    unlockAudio();
    requestPushPermission();
    pillSeconds = seconds;
    pillEndTime = Date.now() + seconds * 1000;
    updatePillDOM();
    pillTimer = setInterval(() => {
      pillSeconds = Math.max(0, Math.ceil((pillEndTime - Date.now()) / 1000));
      updatePillDOM();
      if (pillSeconds === 0) {
        clearInterval(pillTimer);
        pillEndTime = 0;
        notifyRestComplete();
        if (typeof onDone === 'function') onDone();
      }
    }, 250);
  }

  return {
    getAttendance,
    toggleAttendance,
    isTodayChecked,
    renderAttendanceCard,
    getMeasurements,
    saveMeasurement,
    renderMeasurementsGrid,
    getRuns,
    addRun,
    formatDuration,
    formatPace,
    burst,
    startRestPill
  };
})();
