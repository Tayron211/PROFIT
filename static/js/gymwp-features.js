// Funciones integradas de planificación personalizada, fatiga muscular, entrenamiento libre y técnicas avanzadas
// Estilo plano Obsidian / Volt Lime en armonía con el resto de PROFIT (sin cruces con módulos existentes).

window.ProfitGymWP = (function () {
  const MUSCLE_GROUPS = [
    { id: 'chest', label: 'Pecho', keys: ['chest'] },
    { id: 'back', label: 'Espalda', keys: ['lats', 'upper_back', 'lower_back'] },
    { id: 'shoulders', label: 'Hombros', keys: ['shoulders'] },
    { id: 'arms', label: 'Brazos', keys: ['biceps', 'triceps', 'forearms'] },
    { id: 'legs', label: 'Piernas', keys: ['quads', 'hamstrings', 'calves'] },
    { id: 'glutes', label: 'Glúteos', keys: ['glutes'] },
    { id: 'core', label: 'Abdomen', keys: ['core', 'obliques'] }
  ];

  const TECHNIQUES = [
    { id: 'superset', name: 'Superserie', desc: 'Dos ejercicios seguidos sin descanso entre ambos.' },
    { id: 'pyramid', name: 'Pirámide', desc: 'Sube peso y baja repeticiones en cada serie.' },
    { id: 'dropset', name: 'Drop-set', desc: 'Al llegar al fallo, baja el peso 20–30% y sigue.' },
    { id: 'restpause', name: 'Rest-pause', desc: 'Descansa 10–15 s tras una serie y añade 2–4 reps.' }
  ];

  const GOAL_NAMES = {
    hypertrophy: 'Ganar músculo',
    strength: 'Ganar fuerza',
    fatloss: 'Perder grasa',
    tone: 'Tonificar y salud',
    cardio: 'Resistencia y cardio'
  };

  function computeMuscleReadiness(userId, assignments, routines) {
    const completed = (assignments || []).filter(
      (a) => (!userId || a.student_id === userId) && a.status === 'completed'
    );
    const loadMap = {};
    MUSCLE_GROUPS.forEach((g) => (loadMap[g.id] = 0));

    completed.forEach((a) => {
      const rt = (routines || []).find((r) => r.id === a.routine_id);
      if (!rt) return;
      (rt.target_muscles || []).forEach((m) => {
        const grp = MUSCLE_GROUPS.find((g) => g.keys.includes(m));
        if (grp) loadMap[grp.id] += 1;
      });
    });

    return MUSCLE_GROUPS.map((g) => {
      const hits = loadMap[g.id] || 0;
      const pct = Math.max(35, 100 - hits * 28);
      const status = pct >= 85 ? 'Listo' : pct >= 60 ? 'Recuperando' : 'Fatigado';
      const color = pct >= 85 ? 'var(--positive)' : pct >= 60 ? 'var(--warning)' : 'var(--danger)';
      return { ...g, pct, status, color, hits };
    });
  }

  function renderPlanOverview(user, obData, burnedToday, waterMl) {
    const goalLabel = obData && obData.goal ? GOAL_NAMES[obData.goal] || 'Base atlética' : 'Base atlética';
    const levelLabel = (obData && obData.level) || user.level || 'Intermedio';
    const days = (obData && obData.days) || 4;
    const kcalGoal = (obData && obData.macros && obData.macros.k) || (window.GymMane?.GOALS?.k ?? 2200);
    const dayNames = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
    const todayIdx = (new Date().getDay() + 6) % 7; // Lun = 0 .. Dom = 6
    const activeIdx =
      days === 2 ? [0, 3] :
      days === 3 ? [0, 2, 4] :
      days === 4 ? [0, 1, 3, 4] :
      days === 5 ? [0, 1, 2, 4, 5] : [0, 1, 2, 3, 4, 5];

    return `
      <div class="glass-card p-3 p-md-4 mb-3">
        <div class="row g-3 align-items-center">
          <!-- Izquierda: Objetivo + semana -->
          <div class="col-lg-5">
            <div class="d-flex align-items-center gap-2 mb-1">
              <span class="section-label m-0">Tu plan activo</span>
              <span class="text-muted-c" style="font-size:11px;">· ${levelLabel} · ${days} días/sem</span>
            </div>
            <div class="fw-medium mb-2" style="font-size:19px;letter-spacing:-0.01em;">${goalLabel}</div>
            <div class="d-flex align-items-center gap-1">
              ${dayNames
                .map((dn, i) => {
                  const isActive = activeIdx.includes(i);
                  const isToday = i === todayIdx;
                  const bg = isToday
                    ? 'var(--accent)'
                    : isActive
                      ? 'var(--accent-soft)'
                      : 'var(--glass-raised)';
                  const border = isToday
                    ? 'var(--accent)'
                    : isActive
                      ? 'var(--accent-border)'
                      : 'var(--glass-border)';
                  const col = isToday
                    ? 'var(--accent-ink)'
                    : isActive
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)';
                  return `<span class="d-inline-flex align-items-center justify-content-center" style="width:28px;height:28px;border-radius:8px;font-size:12px;font-weight:${isToday ? '600' : '500'};line-height:1;border:1px solid ${border};background:${bg};color:${col};">${dn}</span>`;
                })
                .join('')}
            </div>
          </div>

          <!-- Centro: 3 métricas compactas alineadas (sin espacio muerto) -->
          <div class="col-lg-5">
            <div class="row g-2">
              <div class="col-4">
                <div class="glass-subcard p-2 px-3 h-100">
                  <div class="text-muted-c" style="font-size:11px;">Meta diaria</div>
                  <div class="font-mono-num fw-medium" style="font-size:15px;">${kcalGoal.toLocaleString('es-ES')} <span class="text-muted-c" style="font-size:10px;">kcal</span></div>
                </div>
              </div>
              <div class="col-4">
                <div class="glass-subcard p-2 px-3 h-100">
                  <div class="text-muted-c" style="font-size:11px;">Activas hoy</div>
                  <div class="font-mono-num fw-medium" style="font-size:15px;color:${burnedToday > 0 ? 'var(--positive)' : 'var(--text-primary)'};">${burnedToday} <span class="text-muted-c" style="font-size:10px;">kcal</span></div>
                </div>
              </div>
              <div class="col-4">
                <div class="glass-subcard p-2 px-3 h-100">
                  <div class="text-muted-c" style="font-size:11px;">Agua</div>
                  <div class="font-mono-num fw-medium" style="font-size:15px;">${(waterMl / 1000).toFixed(1)} <span class="text-muted-c" style="font-size:10px;">/ 2.5 L</span></div>
                </div>
              </div>
            </div>
          </div>

          <!-- Derecha: Acciones directas -->
          <div class="col-lg-2 d-flex flex-lg-column gap-2 justify-content-lg-end">
            <button type="button" class="btn-glass-accent w-100 justify-content-center" style="height:34px;font-size:12px;padding:0 12px;" id="startFreestyleBtn">+ Libre</button>
            <button type="button" class="btn-glass-secondary w-100 justify-content-center" style="height:34px;font-size:12px;padding:0 12px;" data-open-onboarding="1">${obData && obData.goal ? 'Editar plan' : 'Crear mi plan'}</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderMuscleFatigueCard(userId, assignments, routines) {
    const list = computeMuscleReadiness(userId, assignments, routines);
    return `
      <div class="glass-card p-3 p-md-4 mt-3">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h2 class="fs-6 fw-medium m-0">Estado y fatiga muscular</h2>
            <div class="text-muted-c" style="font-size:12px;">Recuperación estimada según tus rutinas completadas</div>
          </div>
          <span class="quiet-chip quiet-chip-positive font-mono-num">${list.filter((x) => x.pct >= 85).length}/${list.length} listos</span>
        </div>
        <div class="row g-2">
          ${list
            .map(
              (m) => `
            <div class="col-6 col-md-4 col-xl-3">
              <div class="glass-subcard p-2 px-3">
                <div class="d-flex align-items-center justify-content-between mb-1">
                  <span class="fw-medium" style="font-size:13px;">${m.label}</span>
                  <span class="font-mono-num" style="font-size:11px;color:${m.color};">${m.pct}%</span>
                </div>
                <div style="height:4px;border-radius:999px;background:var(--glass-border-strong);overflow:hidden;">
                  <div style="width:${m.pct}%;height:100%;border-radius:999px;background:${m.color};"></div>
                </div>
                <div class="text-muted-c mt-1" style="font-size:11px;">${m.status}</div>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function renderTechniquesCard() {
    return `
      <div class="glass-card p-3 p-md-4 mt-3">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div>
            <h2 class="fs-6 fw-medium m-0">Técnicas avanzadas</h2>
            <div class="text-muted-c" style="font-size:12px;">Aplícalas en tus series para superar estancamientos</div>
          </div>
        </div>
        <div class="row g-2">
          ${TECHNIQUES.map(
            (t) => `
            <div class="col-6 col-lg-3">
              <div class="glass-subcard p-3 h-100">
                <div class="fw-medium mb-1" style="font-size:13px;">${t.name}</div>
                <div class="text-secondary-c" style="font-size:12px;">${t.desc}</div>
              </div>
            </div>
          `
          ).join('')}
        </div>
      </div>
    `;
  }

  return {
    computeMuscleReadiness,
    renderPlanOverview,
    renderMuscleFatigueCard,
    renderTechniquesCard
  };
})();
