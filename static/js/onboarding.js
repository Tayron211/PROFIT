// Cuestionario inicial guiado de 5 pasos (estilo step-goal) con paleta PROFIT Obsidian / Volt Lime
// Conecta automáticamente con Progreso (peso corporal), filtros de Ejercicios y metas de Alimentación.

window.ProfitOnboarding = (function () {
  const PREFIX = 'profit_onboarding_v1_';

  const GOALS = [
    { id: 'hypertrophy', title: 'Ganar músculo', desc: 'Hipertrofia y volumen progresivo', kcalDelta: 250, pFactor: 2.0 },
    { id: 'strength', title: 'Ganar fuerza', desc: 'Cargas altas y base sólida', kcalDelta: 150, pFactor: 1.9 },
    { id: 'fatloss', title: 'Perder grasa', desc: 'Déficit controlado y definición', kcalDelta: -400, pFactor: 2.1 },
    { id: 'tone', title: 'Tonificar y salud', desc: 'Firmeza, postura y energía diaria', kcalDelta: 0, pFactor: 1.7 },
    { id: 'cardio', title: 'Resistencia y cardio', desc: 'Aguante, ritmo y capacidad aeróbica', kcalDelta: 100, pFactor: 1.6 }
  ];

  const MUSCLES = [
    { id: 'chest', label: 'Pecho' },
    { id: 'back', label: 'Espalda' },
    { id: 'shoulders', label: 'Hombros' },
    { id: 'arms', label: 'Brazos' },
    { id: 'legs', label: 'Piernas' },
    { id: 'glutes', label: 'Glúteos' },
    { id: 'core', label: 'Abdomen' }
  ];

  const EQUIPMENTS = [
    { id: 'full_gym', title: 'Gimnasio completo', desc: 'Máquinas, poleas y pesas libres', filter: 'Todos' },
    { id: 'machines', title: 'Máquinas y poleas', desc: 'Trayectoria guiada y tensión constante', filter: 'Máquinas' },
    { id: 'home', title: 'En casa · Sin máquinas', desc: 'Solo peso corporal y espacio libre', filter: 'Sin máquinas' }
  ];

  const LEVELS = [
    { id: 'Principiante', title: 'Principiante', desc: 'Menos de 6 meses entrenando' },
    { id: 'Intermedio', title: 'Intermedio', desc: 'Entre 6 meses y 2 años' },
    { id: 'Avanzado', title: 'Avanzado', desc: 'Más de 2 años de experiencia' }
  ];

  function key(userId) {
    return PREFIX + (userId || 'guest');
  }

  function load(userId) {
    try {
      const raw = localStorage.getItem(key(userId));
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function save(userId, data) {
    localStorage.setItem(key(userId), JSON.stringify({ ...data, done: true, updatedAt: new Date().toISOString() }));
  }

  function isDone(userId) {
    const d = load(userId);
    return !!(d && d.done);
  }

  function computeMacros(weightKg, goalId, days, heightCm) {
    const g = GOALS.find((x) => x.id === goalId) || GOALS[0];
    const w = Math.max(30, Math.min(250, Number(weightKg) || 72));
    const h = Math.max(100, Math.min(230, Number(heightCm) || 170));
    const bmr = 10 * w + 6.25 * h - 145;
    const factor = 1.2 + Math.max(1, Math.min(6, Number(days) || 4)) * 0.085;
    const base = Math.round(bmr * factor);
    const kcal = Math.max(1400, base + g.kcalDelta);
    const p = Math.round(w * g.pFactor);
    const f = Math.round(w * 0.85);
    const c = Math.max(80, Math.round((kcal - p * 4 - f * 9) / 4));
    return { k: kcal, p, c, f };
  }

  function computeBmi(weightKg, heightCm) {
    const w = Number(weightKg) || 0;
    const hM = (Number(heightCm) || 0) / 100;
    if (w <= 0 || hM <= 0) return null;
    const bmi = w / (hM * hM);
    const label = bmi < 18.5 ? 'Bajo peso' : bmi < 25 ? 'Normal' : bmi < 30 ? 'Sobrepeso' : 'Alto';
    return { value: bmi.toFixed(1), label };
  }

  const MUSCLE_MAP = {
    chest: ['chest'],
    back: ['lats', 'upper_back', 'lower_back'],
    shoulders: ['shoulders'],
    arms: ['biceps', 'triceps', 'forearms'],
    legs: ['quads', 'hamstrings', 'calves'],
    glutes: ['glutes'],
    core: ['core', 'obliques']
  };

  function buildPlan(draft, allExercises) {
    const goalObj = GOALS.find((x) => x.id === draft.goal) || GOALS[0];
    const eqObj = EQUIPMENTS.find((x) => x.id === draft.equipment) || EQUIPMENTS[0];
    const pool = (allExercises || []).filter((e) => {
      if (draft.equipment === 'home') return !!e.home;
      if (draft.equipment === 'machines') return !!e.machine;
      return true;
    });
    const wanted = new Set();
    (draft.muscles || []).forEach((m) => (MUSCLE_MAP[m] || []).forEach((x) => wanted.add(x)));

    const scored = pool.map((e) => {
      let score = 0;
      (e.primary_muscles || []).forEach((m) => { if (wanted.has(m)) score += 3; });
      (e.secondary_muscles || []).forEach((m) => { if (wanted.has(m)) score += 1; });
      if (draft.goal === 'cardio' && e.category === 'Cardio') score += 4;
      if (draft.goal === 'fatloss' && (e.category === 'Cardio' || e.category === 'Core')) score += 2;
      if (draft.goal === 'strength' && !e.home && !e.machine) score += 2;
      if (draft.goal === 'hypertrophy' && e.machine) score += 1;
      return { e, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const chosen = scored.slice(0, Math.min(6, Math.max(4, draft.days + 1))).map((s) => s.e);
    const estMin = Math.round(chosen.length * 7 + (draft.goal === 'strength' ? 8 : 4));
    const focusNames = (draft.muscles || []).slice(0, 3).map((id) => MUSCLES.find((m) => m.id === id)?.label || id).join(', ');
    const reps = draft.goal === 'strength' ? '5-6' : draft.goal === 'cardio' || draft.goal === 'fatloss' ? '12-15' : '8-12';
    const sets = draft.level === 'Avanzado' ? 4 : draft.level === 'Intermedio' ? 3 : 3;

    return {
      title: `Mi plan · ${goalObj.title}`,
      focus: focusNames || eqObj.title,
      home: draft.equipment === 'home',
      duration_min: estMin,
      difficulty: draft.level,
      description: `Rutina personalizada de ${draft.days} días/semana (${eqObj.title.toLowerCase()}) adaptada a tu objetivo de ${goalObj.title.toLowerCase()}.`,
      target_muscles: Array.from(wanted).slice(0, 6),
      benefits: [
        `Enfocada en: ${focusNames || 'cuerpo completo'}.`,
        `Volumen sugerido: ${sets} series × ${reps} reps.`,
        `Meta nutricional conectada: ${computeMacros(draft.weightKg, draft.goal, draft.days, draft.heightCm).k} kcal/día.`
      ],
      defaultSets: sets,
      defaultReps: reps,
      exercises: chosen.map((c) => c.id),
      exerciseObjs: chosen
    };
  }

  function open(user, onComplete, allExercises = [], options = {}) {
    if (!user || document.querySelector('.ob-overlay')) return;
    const existing = load(user.id) || {};
    const immediate = !!(options && options.immediate);
    const mode = options && options.mode === 'planner' ? 'planner' : 'onboarding';
    const isPlanner = mode === 'planner';
    let step = 0;
    let builtPlan = null;
    const draft = {
      goal: existing.goal || 'hypertrophy',
      muscles: Array.isArray(existing.muscles) && existing.muscles.length ? [...existing.muscles] : ['chest', 'back', 'legs'],
      equipment: existing.equipment || 'full_gym',
      level: existing.level || user.level || 'Intermedio',
      days: existing.days || 4,
      weightKg: existing.weightKg || 72,
      heightCm: existing.heightCm || 170
    };

    const overlay = document.createElement('div');
    overlay.className = immediate ? 'ob-overlay is-visible is-immediate' : 'ob-overlay';
    document.body.appendChild(overlay);
    document.body.classList.add('modal-open');

    const close = (result) => {
      overlay.classList.remove('is-immediate');
      overlay.classList.add('is-leaving');
      setTimeout(() => {
        document.querySelectorAll('.ob-overlay').forEach((el) => el.remove());
        document.body.classList.remove('modal-open');
        if (onComplete) onComplete(result);
      }, 240);
    };

    const totalSteps = isPlanner ? 4 : 5;

    const render = () => {
      const pct = Math.min(100, Math.round(((step + 1) / totalSteps) * 100));
      let body = '';
      const isSummary = isPlanner && step === totalSteps && builtPlan;

      if (isSummary) {
        const macros = computeMacros(draft.weightKg, draft.goal, draft.days, draft.heightCm);
        const dayNames = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
        const activeDays =
          draft.days === 2 ? [0, 3] :
          draft.days === 3 ? [0, 2, 4] :
          draft.days === 4 ? [0, 1, 3, 4] :
          draft.days === 5 ? [0, 1, 2, 4, 5] : [0, 1, 2, 3, 4, 5];

        body = `
          <h2 class="ob-title">${builtPlan.title}</h2>
          <p class="ob-sub">${builtPlan.description}</p>
          <div class="d-flex justify-content-center flex-wrap gap-1 mb-3">
            ${dayNames.map((dn, idx) => `<span class="quiet-chip font-mono-num ${activeDays.includes(idx) ? 'quiet-chip-accent' : ''}" style="font-size:11px;padding:3px 8px;">${dn}</span>`).join('')}
          </div>
          <div class="glass-subcard p-2 px-3 text-center mb-3">
            <span class="font-mono-num" style="font-size:12px;">${macros.k} kcal · P ${macros.p}g · C ${macros.c}g · G ${macros.f}g · ~${builtPlan.duration_min} min</span>
          </div>
          <div class="section-label mb-2">Ejercicios sugeridos (${builtPlan.exerciseObjs.length})</div>
          <div class="d-flex flex-column gap-2 ob-exercise-list">
            ${builtPlan.exerciseObjs
              .map(
                (ex, i) => `
              <div class="glass-subcard p-2 px-3 d-flex align-items-start justify-content-between gap-2 flex-shrink-0">
                <div class="flex-grow-1" style="min-width:0;">
                  <div class="fw-medium" style="font-size:13.5px;line-height:1.3;word-break:break-word;">${i + 1}. ${ex.name}</div>
                  <div class="text-muted-c font-mono-num mt-1" style="font-size:11px;line-height:1.25;">${ex.category || 'Fuerza'} · ${ex.sets || builtPlan.defaultSets || 3} × ${ex.reps || builtPlan.defaultReps || '8-12'}</div>
                </div>
                <span class="quiet-chip flex-shrink-0 mt-1 ${ex.machine ? 'quiet-chip-accent' : ex.home ? 'quiet-chip-positive' : ''}" style="font-size:10.5px;padding:2px 8px;">${ex.machine ? 'Máquina' : ex.home ? 'Casa' : 'Gym'}</span>
              </div>
            `
              )
              .join('')}
          </div>
        `;
      } else if (step === 0) {
        body = `
          <h2 class="ob-title">${isPlanner ? '¿Qué quieres lograr con este plan?' : '¿Cuál es tu objetivo principal?'}</h2>
          <p class="ob-sub">${isPlanner ? 'Elegimos los ejercicios, series y repeticiones ideales para tu nueva rutina.' : 'Personalizamos tus calorías, recomendaciones y seguimiento desde el primer día.'}</p>
          <div class="ob-list">
            ${GOALS.map(
              (g) => `
              <button type="button" class="ob-choice ${draft.goal === g.id ? 'active' : ''}" data-ob-goal="${g.id}">
                <div>
                  <div class="ob-choice-title">${g.title}</div>
                  <div class="ob-choice-desc">${g.desc}</div>
                </div>
                <span class="ob-radio"></span>
              </button>
            `
            ).join('')}
          </div>
        `;
      } else if (step === 1) {
        body = `
          <h2 class="ob-title">¿Qué zonas quieres priorizar?</h2>
          <p class="ob-sub">Puedes elegir una o varias para enfocar tus recomendaciones.</p>
          <div class="d-flex flex-wrap gap-2 justify-content-center py-2">
            ${MUSCLES.map(
              (m) => `
              <button type="button" class="quiet-chip border-0 ob-muscle-chip ${draft.muscles.includes(m.id) ? 'quiet-chip-accent' : ''}" data-ob-muscle="${m.id}">
                ${m.label}
              </button>
            `
            ).join('')}
          </div>
        `;
      } else if (step === 2) {
        body = `
          <h2 class="ob-title">¿Dónde entrenas normalmente?</h2>
          <p class="ob-sub">Filtraremos los ejercicios 3D y máquinas según tu equipo disponible.</p>
          <div class="ob-list">
            ${EQUIPMENTS.map(
              (e) => `
              <button type="button" class="ob-choice ${draft.equipment === e.id ? 'active' : ''}" data-ob-eq="${e.id}">
                <div>
                  <div class="ob-choice-title">${e.title}</div>
                  <div class="ob-choice-desc">${e.desc}</div>
                </div>
                <span class="ob-radio"></span>
              </button>
            `
            ).join('')}
          </div>
        `;
      } else if (step === 3) {
        body = `
          <h2 class="ob-title">${isPlanner ? 'Nivel y días de entrenamiento' : '¿Cuál es tu nivel actual?'}</h2>
          <p class="ob-sub">${isPlanner ? 'Ajustamos volumen y frecuencia para armar tu nueva rutina.' : 'Calibramos el volumen y la intensidad de partida.'}</p>
          <div class="ob-list">
            ${LEVELS.map(
              (l) => `
              <button type="button" class="ob-choice ${draft.level === l.id ? 'active' : ''}" data-ob-level="${l.id}">
                <div>
                  <div class="ob-choice-title">${l.title}</div>
                  <div class="ob-choice-desc">${l.desc}</div>
                </div>
                <span class="ob-radio"></span>
              </button>
            `
            ).join('')}
          </div>
          ${isPlanner ? `
          <div class="mt-3">
            <div class="section-label text-center mb-2">Días por semana</div>
            <div class="d-flex justify-content-center gap-2">
              ${[2, 3, 4, 5, 6]
                .map((d) => `<button type="button" class="ob-day-btn ${draft.days === d ? 'active' : ''}" data-ob-day="${d}">${d}</button>`)
                .join('')}
            </div>
            <div class="text-center text-muted-c font-mono-num mt-2" style="font-size:11px;">Perfil actual: ${draft.weightKg} kg · ${draft.heightCm} cm</div>
          </div>` : ''}
        `;
      } else if (step === 4) {
        const preview = computeMacros(draft.weightKg, draft.goal, draft.days, draft.heightCm);
        const bmi = computeBmi(draft.weightKg, draft.heightCm);
        body = `
          <h2 class="ob-title">Tu punto de partida</h2>
          <p class="ob-sub">Con tu peso, estatura y frecuencia calculamos tus metas diarias.</p>
          <div class="mb-3">
            <div class="section-label text-center mb-2">Días por semana</div>
            <div class="d-flex justify-content-center gap-2">
              ${[2, 3, 4, 5, 6]
                .map(
                  (d) => `<button type="button" class="ob-day-btn ${draft.days === d ? 'active' : ''}" data-ob-day="${d}">${d}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="row g-2 mb-3">
            <div class="col-6">
              <label class="section-label d-block text-center mb-1" for="obWeightInput">Peso actual (kg)</label>
              <input type="number" id="obWeightInput" class="form-control form-control-glass font-mono-num text-center" style="font-size:17px;" min="30" max="250" step="0.5" value="${draft.weightKg}" />
            </div>
            <div class="col-6">
              <label class="section-label d-block text-center mb-1" for="obHeightInput">Estatura (cm)</label>
              <input type="number" id="obHeightInput" class="form-control form-control-glass font-mono-num text-center" style="font-size:17px;" min="100" max="230" step="1" value="${draft.heightCm}" />
            </div>
          </div>
          <div class="glass-subcard p-3 text-center">
            <div class="section-label mb-1">Meta diaria sugerida</div>
            <div class="font-mono-num fw-medium" id="obMacroPreview" style="font-size:15px;">
              ${preview.k} kcal · P ${preview.p}g · C ${preview.c}g · G ${preview.f}g
            </div>
            <div class="text-muted-c font-mono-num mt-1" id="obBmiPreview" style="font-size:11.5px;">
              ${bmi ? `IMC estimado: ${bmi.value} · ${bmi.label}` : ''}
            </div>
          </div>
        `;
      }

      overlay.innerHTML = `
        <div class="ob-card">
          <div class="d-flex align-items-center justify-content-between mb-3">
            <span class="font-mono-num text-muted-c" style="font-size:11px;">${isSummary ? 'Plan listo para aplicar' : isPlanner ? `Creador de plan · Paso ${step + 1} de ${totalSteps}` : `Bienvenido a PROFIT · Paso ${step + 1} de ${totalSteps}`}</span>
            ${isSummary ? '' : `<button type="button" class="ob-skip-btn" id="obSkipBtn">${isPlanner ? 'Cerrar' : 'Omitir'}</button>`}
          </div>
          <div class="ob-progress mb-4"><span style="width:${pct}%;"></span></div>
          <div class="ob-step-body">${body}</div>
          <div class="d-flex align-items-center justify-content-between gap-2 mt-4">
            <button type="button" class="btn-glass-secondary" id="obBackBtn" ${step === 0 ? 'disabled style="opacity:0.4;"' : ''}>Atrás</button>
            <button type="button" class="btn-glass-accent" id="obNextBtn">${isSummary ? 'Aplicar este plan' : step === totalSteps - 1 ? (isPlanner ? 'Generar mi rutina' : 'Guardar y empezar') : 'Continuar'}</button>
          </div>
        </div>
      `;

      overlay.querySelector('#obSkipBtn')?.addEventListener('click', () => {
        if (!isPlanner) {
          save(user.id, { skipped: true });
        }
        close(null);
      });

      overlay.querySelector('#obBackBtn')?.addEventListener('click', () => {
        if (step > 0) {
          step -= 1;
          render();
        }
      });

      overlay.querySelector('#obNextBtn')?.addEventListener('click', () => {
        if (step < totalSteps - 1) {
          step += 1;
          render();
          return;
        }
        if (isPlanner && step === totalSteps - 1) {
          builtPlan = buildPlan(draft, allExercises);
          step = totalSteps;
          render();
          return;
        }
        const macros = computeMacros(draft.weightKg, draft.goal, draft.days, draft.heightCm);
        const eqObj = EQUIPMENTS.find((e) => e.id === draft.equipment) || EQUIPMENTS[0];
        const finalData = isPlanner
          ? { ...draft, macros, envFilter: eqObj.filter, plan: builtPlan }
          : { ...draft, macros, envFilter: eqObj.filter, plan: existing.plan || null };
        save(user.id, finalData);

        // Conectar directamente con Progreso (peso corporal)
        if (window.OpenGymTools && draft.weightKg) {
          const list = window.OpenGymTools.loadBodyWeight(user.id) || [];
          const today = new Date().toISOString().slice(0, 10);
          if (!list.length || list[list.length - 1].date !== today) {
            list.push({ date: today, kg: Number(draft.weightKg) });
            window.OpenGymTools.saveBodyWeight(user.id, list);
          }
        }

        // Conectar directamente con metas de Alimentación diaria
        if (window.GymMane && window.GymMane.GOALS) {
          window.GymMane.GOALS.k = macros.k;
          window.GymMane.GOALS.p = macros.p;
          window.GymMane.GOALS.c = macros.c;
          window.GymMane.GOALS.f = macros.f;
        }

        close(finalData);
      });

      overlay.querySelectorAll('[data-ob-goal]').forEach((b) => {
        b.addEventListener('click', () => {
          draft.goal = b.dataset.obGoal;
          render();
        });
      });
      overlay.querySelectorAll('[data-ob-muscle]').forEach((b) => {
        b.addEventListener('click', () => {
          const m = b.dataset.obMuscle;
          if (draft.muscles.includes(m)) {
            if (draft.muscles.length > 1) draft.muscles = draft.muscles.filter((x) => x !== m);
          } else {
            draft.muscles.push(m);
          }
          b.classList.toggle('quiet-chip-accent', draft.muscles.includes(m));
        });
      });
      overlay.querySelectorAll('[data-ob-eq]').forEach((b) => {
        b.addEventListener('click', () => {
          draft.equipment = b.dataset.obEq;
          render();
        });
      });
      overlay.querySelectorAll('[data-ob-level]').forEach((b) => {
        b.addEventListener('click', () => {
          draft.level = b.dataset.obLevel;
          render();
        });
      });
      overlay.querySelectorAll('[data-ob-day]').forEach((b) => {
        b.addEventListener('click', () => {
          draft.days = Number(b.dataset.obDay) || 4;
          render();
        });
      });
      const updateBodyPreviews = () => {
        const p = computeMacros(draft.weightKg, draft.goal, draft.days, draft.heightCm);
        const el = overlay.querySelector('#obMacroPreview');
        if (el) el.textContent = `${p.k} kcal · P ${p.p}g · C ${p.c}g · G ${p.f}g`;
        const bmiEl = overlay.querySelector('#obBmiPreview');
        const bmi = computeBmi(draft.weightKg, draft.heightCm);
        if (bmiEl) bmiEl.textContent = bmi ? `IMC estimado: ${bmi.value} · ${bmi.label}` : '';
      };
      overlay.querySelector('#obWeightInput')?.addEventListener('input', (e) => {
        draft.weightKg = Math.max(30, Math.min(250, Number(e.target.value) || 72));
        updateBodyPreviews();
      });
      overlay.querySelector('#obHeightInput')?.addEventListener('input', (e) => {
        draft.heightCm = Math.max(100, Math.min(230, Number(e.target.value) || 170));
        updateBodyPreviews();
      });
    };

    render();
    if (!immediate) {
      requestAnimationFrame(() => overlay.classList.add('is-visible'));
    }
  }

  return { isDone, load, save, open, computeMacros };
})();
