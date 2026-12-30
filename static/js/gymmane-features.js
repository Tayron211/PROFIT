// Módulos extraídos y adaptados de GymMane-x86_64.apk:
// 1. Nutrición y macros (561 alimentos en español + platos + diario)
// 2. Recuperación (6 protocolos con ilustraciones reales + temporizador con sonido rest_over.wav)
// 3. Logros / Medallas (16 insignias reales)

window.GymMane = (function () {
  const NUTRI_KEY = 'profit_gm_nutrition_v1';
  const GOALS = { k: 2200, p: 150, c: 230, f: 70 };
  const restAudio = new Audio('assets/audio/rest_over.wav');

  function playRestOverSound() {
    try {
      restAudio.currentTime = 0;
      restAudio.play().catch(() => {});
    } catch (_) {}
  }

  function todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  function getLog(userId) {
    try {
      const map = JSON.parse(localStorage.getItem(NUTRI_KEY) || '{}');
      const key = `${userId}:${todayISO()}`;
      if (Array.isArray(map[key])) return map[key];
    } catch (_) {}
    return [];
  }

  function saveLog(userId, list) {
    try {
      const map = JSON.parse(localStorage.getItem(NUTRI_KEY) || '{}');
      map[`${userId}:${todayISO()}`] = list;
      localStorage.setItem(NUTRI_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  function addFood(userId, food, grams = null) {
    const g = grams || food.g || 100;
    const factor = g / 100;
    const list = getLog(userId);
    list.unshift({
      uid: `fd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      id: food.id,
      name: food.name,
      g,
      k: Math.round(food.k * factor),
      p: Math.round(food.p * factor * 10) / 10,
      c: Math.round(food.c * factor * 10) / 10,
      f: Math.round(food.f * factor * 10) / 10,
      img: food.img || null
    });
    saveLog(userId, list);
    return list;
  }

  function removeFood(userId, uid) {
    const next = getLog(userId).filter((it) => it.uid !== uid);
    saveLog(userId, next);
    return next;
  }

  function totals(list) {
    return list.reduce(
      (acc, it) => ({
        k: acc.k + Number(it.k || 0),
        p: Math.round((acc.p + Number(it.p || 0)) * 10) / 10,
        c: Math.round((acc.c + Number(it.c || 0)) * 10) / 10,
        f: Math.round((acc.f + Number(it.f || 0)) * 10) / 10
      }),
      { k: 0, p: 0, c: 0, f: 0 }
    );
  }

  const RECOVERY_PROTOCOLS = [
    {
      id: 'cold',
      img: 'assets/recovery/recovery-cold.webp',
      title: 'Ducha fría / Crioterapia',
      duration_sec: 120,
      benefit: 'Reduce inflamación aguda, mejora recuperación muscular y eleva dopamina.'
    },
    {
      id: 'contrast',
      img: 'assets/recovery/recovery-contrast.webp',
      title: 'Terapia de contraste',
      duration_sec: 180,
      benefit: 'Alternar frío y calor activa la circulación y acelera el drenaje de fatiga.'
    },
    {
      id: 'heat',
      img: 'assets/recovery/recovery-heat.webp',
      title: 'Calor terapéutico local',
      duration_sec: 300,
      benefit: 'Relaja musculatura tensa y mejora elasticidad antes o después de entrenar.'
    },
    {
      id: 'lungs',
      img: 'assets/recovery/recovery-lungs.webp',
      title: 'Respiración diafragmática',
      duration_sec: 180,
      benefit: 'Baja la frecuencia cardíaca y activa el sistema nervioso parasimpático.'
    },
    {
      id: 'sauna',
      img: 'assets/recovery/recovery-sauna.webp',
      title: 'Sesión de sauna',
      duration_sec: 600,
      benefit: 'Favorece vasodilatación, relajación profunda y adaptación al calor.'
    },
    {
      id: 'towel',
      img: 'assets/recovery/recovery-towel.webp',
      title: 'Estiramiento con toalla',
      duration_sec: 240,
      benefit: 'Libera cadena posterior, hombros y mejora el rango articular sin máquinas.'
    }
  ];

  // ---- Sistema renovado de 28 logros PROFIT con emblemas SVG uniformes ----
  const BADGE_ICONS = {
    flame: '<path d="M12 3c.5 3.2 4 5 4 9a4 4 0 1 1-8 0c0-1.9.9-3.6 2-5-.1 1.4.6 2.3 1.5 2.3C12 7.5 11.4 5.2 12 3z"/>',
    zap: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3"/>',
    dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
    shield: '<path d="M12 3 5 6v6c0 4.5 3 8 7 9 4-1 7-4.5 7-9V6l-7-3z"/><path d="m9.5 12 1.8 1.8L15 10"/>',
    run: '<path d="M13 5a1.5 1.5 0 1 0 0-.01M7 20l3-5 3 2 2 3M8 12l3-3 4 2 2-2M6 15l4-3"/>',
    route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h6a4 4 0 0 0 0-8h-4a4 4 0 0 1 0-8h6"/>',
    drop: '<path d="M12 3c4 5 6 8 6 11a6 6 0 1 1-12 0c0-3 2-6 6-11z"/>',
    apple: '<path d="M12 7c2-2.5 5-2 6 1 1.3 4-.8 9.5-3.5 11-1 .5-1.8 0-2.5-.5-.7.5-1.5 1-2.5.5C6.8 17.5 4.7 12 6 8c1-3 4-3.5 6-1z"/><path d="M12 7c0-2 1-3.5 2.5-4"/>',
    wind: '<path d="M3 9h11a2.5 2.5 0 1 0-2.5-2.5M3 13h14a2.5 2.5 0 1 1-2.5 2.5M3 17h8"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
    crown: '<path d="M3 18h18l-2-10-4.5 4L12 6l-2.5 6L5 8l-2 10z"/>',
    star: '<path d="m12 3 2.6 5.5 6 .8-4.4 4.2 1.1 6L12 16.6 6.7 19.5l1.1-6-4.4-4.2 6-.8L12 3z"/>',
    heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
    medal: '<circle cx="12" cy="14" r="5"/><path d="M9 3h6l-1.5 6h-3L9 3z"/>',
    scale: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 9a3 3 0 0 1 6 0l-3 3-3-3z"/>'
  };

  function makeBadgeSvg(iconKey, tier = 'ember', unlocked = false) {
    const palettes = {
      ember: ['#ff9166', '#e86a3a', '#8c3114'],
      gold: ['#fde68a', '#f59e0b', '#92400e'],
      emerald: ['#6ee7b7', '#10b981', '#065f46'],
      sky: ['#7dd3fc', '#0ea5e9', '#075985'],
      violet: ['#c4b5fd', '#8b5cf6', '#4c1d95']
    };
    const [c1, c2, c3] = unlocked ? (palettes[tier] || palettes.ember) : ['#525866', '#2b2f38', '#17191f'];
    const uid = `bg-${iconKey}-${tier}-${unlocked ? '1' : '0'}`;
    const icon = BADGE_ICONS[iconKey] || BADGE_ICONS.star;
    return `
      <svg viewBox="0 0 80 80" class="profit-badge-svg ${unlocked ? 'is-unlocked' : 'is-locked'}" aria-hidden="true">
        <defs>
          <linearGradient id="${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${c1}" />
            <stop offset="55%" stop-color="${c2}" />
            <stop offset="100%" stop-color="${c3}" />
          </linearGradient>
        </defs>
        <path d="M40 5 69 20v24c0 16-12.5 26.5-29 31C23.5 70.5 11 60 11 44V20L40 5z"
              fill="rgba(16,18,24,0.88)" stroke="url(#${uid})" stroke-width="${unlocked ? '3.5' : '2'}" />
        <path d="M40 11 63 23v20c0 12.6-9.8 21.1-23 25-13.2-3.9-23-12.4-23-25V23l23-12z"
              fill="url(#${uid})" fill-opacity="${unlocked ? '0.2' : '0.08'}" />
        <g transform="translate(22, 21) scale(1.5)" fill="none" stroke="${unlocked ? c1 : '#7a8190'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          ${icon}
        </g>
      </svg>`;
  }

  const BADGE_DEFS = [
    // Constancia & Rachas (10)
    { id: 'first_session', cat: 'Constancia', tier: 'ember', icon: 'flame', label: 'Primera chispa', req: 'Completa tu primera rutina.', target: 1, metric: 'workouts' },
    { id: 'streak_2', cat: 'Constancia', tier: 'ember', icon: 'flame', label: 'Doble jornada', req: 'Entrena 2 días seguidos.', target: 2, metric: 'streak' },
    { id: 'streak_3', cat: 'Constancia', tier: 'ember', icon: 'flame', label: 'Racha 3 días', req: 'Entrena 3 días seguidos.', target: 3, metric: 'streak' },
    { id: 'streak_5', cat: 'Constancia', tier: 'ember', icon: 'zap', label: 'Cinco al hilo', req: 'Entrena 5 días consecutivos.', target: 5, metric: 'streak' },
    { id: 'streak_7', cat: 'Constancia', tier: 'gold', icon: 'zap', label: 'Semana imparable', req: 'Mantén una racha de 7 días.', target: 7, metric: 'streak' },
    { id: 'streak_10', cat: 'Constancia', tier: 'gold', icon: 'medal', label: 'Diez sin fallar', req: 'Entrena 10 días seguidos.', target: 10, metric: 'streak' },
    { id: 'streak_14', cat: 'Constancia', tier: 'gold', icon: 'medal', label: 'Quincena de fuego', req: 'Entrena 14 días consecutivos.', target: 14, metric: 'streak' },
    { id: 'streak_21', cat: 'Constancia', tier: 'violet', icon: 'shield', label: 'Hábito forjado', req: 'Alcanza 21 días seguidos.', target: 21, metric: 'streak' },
    { id: 'streak_30', cat: 'Constancia', tier: 'violet', icon: 'crown', label: 'Mes de hierro', req: 'Alcanza 30 días seguidos.', target: 30, metric: 'streak' },
    { id: 'streak_60', cat: 'Constancia', tier: 'violet', icon: 'star', label: 'Constancia épica', req: 'Alcanza 60 días de racha.', target: 60, metric: 'streak' },
    { id: 'streak_90', cat: 'Constancia', tier: 'gold', icon: 'crown', label: 'Trimestre titanio', req: 'Alcanza 90 días seguidos.', target: 90, metric: 'streak' },
    { id: 'streak_180', cat: 'Constancia', tier: 'violet', icon: 'trophy', label: 'Imparable', req: 'Alcanza 180 días de racha.', target: 180, metric: 'streak' },

    // Fuerza & Rutinas (12)
    { id: 'workouts_2', cat: 'Fuerza', tier: 'ember', icon: 'dumbbell', label: 'Calentando motores', req: 'Completa 2 rutinas.', target: 2, metric: 'workouts' },
    { id: 'workouts_3', cat: 'Fuerza', tier: 'ember', icon: 'dumbbell', label: 'En ritmo', req: 'Completa 3 rutinas.', target: 3, metric: 'workouts' },
    { id: 'workouts_5', cat: 'Fuerza', tier: 'ember', icon: 'dumbbell', label: '5 rutinas listas', req: 'Completa 5 rutinas.', target: 5, metric: 'workouts' },
    { id: 'workouts_8', cat: 'Fuerza', tier: 'ember', icon: 'shield', label: 'Base sólida', req: 'Completa 8 rutinas.', target: 8, metric: 'workouts' },
    { id: 'workouts_10', cat: 'Fuerza', tier: 'gold', icon: 'shield', label: 'Doble dígito', req: 'Completa 10 rutinas.', target: 10, metric: 'workouts' },
    { id: 'workouts_15', cat: 'Fuerza', tier: 'gold', icon: 'target', label: 'Fuerza constante', req: 'Completa 15 rutinas.', target: 15, metric: 'workouts' },
    { id: 'workouts_20', cat: 'Fuerza', tier: 'gold', icon: 'medal', label: 'Veinte de acero', req: 'Completa 20 rutinas.', target: 20, metric: 'workouts' },
    { id: 'workouts_25', cat: 'Fuerza', tier: 'gold', icon: 'trophy', label: 'Atleta constante', req: 'Completa 25 rutinas.', target: 25, metric: 'workouts' },
    { id: 'workouts_35', cat: 'Fuerza', tier: 'violet', icon: 'zap', label: 'Máquina activa', req: 'Completa 35 rutinas.', target: 35, metric: 'workouts' },
    { id: 'workouts_50', cat: 'Fuerza', tier: 'violet', icon: 'crown', label: 'Medio centenar', req: 'Completa 50 rutinas.', target: 50, metric: 'workouts' },
    { id: 'workouts_75', cat: 'Fuerza', tier: 'violet', icon: 'star', label: 'Veterano PROFIT', req: 'Completa 75 rutinas.', target: 75, metric: 'workouts' },
    { id: 'workouts_100', cat: 'Fuerza', tier: 'gold', icon: 'trophy', label: 'Club de los 100', req: 'Completa 100 rutinas.', target: 100, metric: 'workouts' },

    // Cardio & Resistencia (12)
    { id: 'cardio_1', cat: 'Cardio', tier: 'sky', icon: 'run', label: 'Primer cardio', req: 'Registra 1 sesión de cardio.', target: 1, metric: 'runs' },
    { id: 'cardio_2', cat: 'Cardio', tier: 'sky', icon: 'run', label: 'Paso firme', req: 'Registra 2 sesiones de cardio.', target: 2, metric: 'runs' },
    { id: 'cardio_3', cat: 'Cardio', tier: 'sky', icon: 'heart', label: 'Motor encendido', req: 'Registra 3 sesiones de cardio.', target: 3, metric: 'runs' },
    { id: 'cardio_5', cat: 'Cardio', tier: 'emerald', icon: 'heart', label: 'Ritmo aeróbico', req: 'Registra 5 sesiones de cardio.', target: 5, metric: 'runs' },
    { id: 'cardio_10', cat: 'Cardio', tier: 'violet', icon: 'zap', label: 'Pulmón de acero', req: 'Registra 10 sesiones de cardio.', target: 10, metric: 'runs' },
    { id: 'cardio_20', cat: 'Cardio', tier: 'violet', icon: 'crown', label: 'Corazón atleta', req: 'Registra 20 sesiones de cardio.', target: 20, metric: 'runs' },
    { id: 'km_1', cat: 'Cardio', tier: 'sky', icon: 'route', label: 'Primer kilómetro', req: 'Acumula 1 km en cardio.', target: 1, metric: 'km' },
    { id: 'km_3', cat: 'Cardio', tier: 'emerald', icon: 'route', label: '3 km en marcha', req: 'Acumula 3 km en cardio.', target: 3, metric: 'km' },
    { id: 'km_5', cat: 'Cardio', tier: 'emerald', icon: 'route', label: '5 km recorridos', req: 'Acumula 5 km en cardio.', target: 5, metric: 'km' },
    { id: 'km_10', cat: 'Cardio', tier: 'gold', icon: 'route', label: '10K superado', req: 'Acumula 10 km en cardio.', target: 10, metric: 'km' },
    { id: 'km_21', cat: 'Cardio', tier: 'gold', icon: 'medal', label: 'Media maratón', req: 'Acumula 21 km en cardio.', target: 21, metric: 'km' },
    { id: 'km_50', cat: 'Cardio', tier: 'violet', icon: 'trophy', label: '50K leyenda', req: 'Acumula 50 km en cardio.', target: 50, metric: 'km' },

    // Nutrición & Hidratación (10)
    { id: 'food_1', cat: 'Nutrición', tier: 'emerald', icon: 'apple', label: 'Primer registro', req: 'Registra 1 alimento hoy.', target: 1, metric: 'food' },
    { id: 'food_3', cat: 'Nutrición', tier: 'emerald', icon: 'apple', label: 'Día en orden', req: 'Registra 3 alimentos hoy.', target: 3, metric: 'food' },
    { id: 'food_5', cat: 'Nutrición', tier: 'emerald', icon: 'apple', label: 'Día planificado', req: 'Registra 5 alimentos hoy.', target: 5, metric: 'food' },
    { id: 'food_8', cat: 'Nutrición', tier: 'gold', icon: 'target', label: 'Control total', req: 'Registra 8 alimentos hoy.', target: 8, metric: 'food' },
    { id: 'food_10', cat: 'Nutrición', tier: 'gold', icon: 'star', label: 'Disciplina nutritiva', req: 'Registra 10 alimentos hoy.', target: 10, metric: 'food' },
    { id: 'water_1000', cat: 'Nutrición', tier: 'sky', icon: 'drop', label: 'Primer litro', req: 'Toma 1,000 ml de agua hoy.', target: 1000, metric: 'water' },
    { id: 'water_1500', cat: 'Nutrición', tier: 'sky', icon: 'drop', label: 'Bien hidratado', req: 'Toma 1,500 ml de agua hoy.', target: 1500, metric: 'water' },
    { id: 'water_2000', cat: 'Nutrición', tier: 'emerald', icon: 'drop', label: 'Dos litros hoy', req: 'Toma 2,000 ml de agua hoy.', target: 2000, metric: 'water' },
    { id: 'water_2500', cat: 'Nutrición', tier: 'gold', icon: 'drop', label: 'Hidratación top', req: 'Alcanza 2,500 ml de agua hoy.', target: 2500, metric: 'water' },
    { id: 'water_3000', cat: 'Nutrición', tier: 'violet', icon: 'drop', label: 'Nivel océano', req: 'Alcanza 3,000 ml de agua hoy.', target: 3000, metric: 'water' },

    // Recuperación & Control (6)
    { id: 'rec_1', cat: 'Recuperación', tier: 'sky', icon: 'wind', label: 'Respira y crece', req: 'Completa 1 sesión de recuperación.', target: 1, metric: 'recovery' },
    { id: 'rec_2', cat: 'Recuperación', tier: 'emerald', icon: 'wind', label: 'Meta cumplida', req: 'Completa 2 sesiones de recuperación hoy.', target: 2, metric: 'recovery' },
    { id: 'rec_3', cat: 'Recuperación', tier: 'gold', icon: 'wind', label: 'Maestro del descanso', req: 'Completa 3 sesiones de recuperación hoy.', target: 3, metric: 'recovery' },
    { id: 'bw_1', cat: 'Recuperación', tier: 'ember', icon: 'scale', label: 'Seguimiento real', req: 'Registra tu peso corporal.', target: 1, metric: 'bw' },
    { id: 'bw_3', cat: 'Recuperación', tier: 'emerald', icon: 'scale', label: 'Medición constante', req: 'Registra 3 mediciones de peso.', target: 3, metric: 'bw' },
    { id: 'bw_6', cat: 'Recuperación', tier: 'gold', icon: 'scale', label: 'Evolución trazada', req: 'Registra 6 mediciones de peso.', target: 6, metric: 'bw' },

    // Colección (4)
    { id: 'collector_5', cat: 'Colección', tier: 'ember', icon: 'medal', label: 'Primeras medallas', req: 'Desbloquea 5 logros.', target: 5, metric: 'unlocked' },
    { id: 'collector_15', cat: 'Colección', tier: 'gold', icon: 'medal', label: 'Coleccionista', req: 'Desbloquea 15 logros.', target: 15, metric: 'unlocked' },
    { id: 'collector_30', cat: 'Colección', tier: 'violet', icon: 'crown', label: 'Élite PROFIT', req: 'Desbloquea 30 logros.', target: 30, metric: 'unlocked' },
    { id: 'collector_45', cat: 'Colección', tier: 'gold', icon: 'trophy', label: 'Salón de la fama', req: 'Desbloquea 45 logros.', target: 45, metric: 'unlocked' }
  ];

  function getBadgesWithStatus(streakDays = 0, runsCount = 0, foodCount = 0, extra = {}) {
    const stats = {
      streak: Math.max(0, Number(streakDays) || 0),
      runs: Math.max(0, Number(runsCount) || 0),
      food: Math.max(0, Number(foodCount) || 0),
      workouts: Math.max(0, Number(extra.workoutsCount) || 0),
      km: Math.max(0, Number(extra.totalKm) || 0),
      water: Math.max(0, Number(extra.waterMl) || 0),
      recovery: Math.max(0, Number(extra.recoveryCount) || 0),
      bw: Math.max(0, Number(extra.bwCount) || 0)
    };
    const out = BADGE_DEFS.map((b) => {
      const val = b.metric === 'unlocked' ? 0 : (stats[b.metric] || 0);
      const unlocked = b.metric === 'unlocked' ? false : val >= b.target;
      return {
        ...b,
        value: val,
        pct: Math.min(100, Math.round((val / Math.max(1, b.target)) * 100)),
        svg: makeBadgeSvg(b.icon, b.tier, unlocked),
        unlocked
      };
    });
    const baseUnlocked = out.filter((x) => x.unlocked).length;
    out.forEach((b) => {
      if (b.metric === 'unlocked') {
        b.value = baseUnlocked;
        b.pct = Math.min(100, Math.round((baseUnlocked / Math.max(1, b.target)) * 100));
        b.unlocked = baseUnlocked >= b.target;
        b.svg = makeBadgeSvg(b.icon, b.tier, b.unlocked);
      }
    });
    return out;
  }

  const celebrateQueue = [];
  let celebrateActive = false;

  function renderNextCelebration() {
    if (celebrateActive || !celebrateQueue.length) return;
    const badge = celebrateQueue.shift();
    if (!badge) return renderNextCelebration();
    celebrateActive = true;
    const remaining = celebrateQueue.length;
    const colors = ['#e86a3a', '#f59e0b', '#10b981', '#38bdf8', '#ffffff'];
    const particles = Array.from({ length: 28 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.25;
      const dist = 110 + Math.random() * 140;
      const dx = Math.round(Math.cos(angle) * dist);
      const dy = Math.round(Math.sin(angle) * dist);
      const size = 5 + Math.round(Math.random() * 6);
      const color = colors[i % colors.length];
      return `<span class="bc-particle" style="--dx:${dx}px;--dy:${dy}px;--sz:${size}px;background:${color};"></span>`;
    }).join('');
    const el = document.createElement('div');
    el.className = 'badge-celebrate-overlay';
    el.innerHTML = `
      <div class="bc-card">
        <div class="bc-confetti">${particles}</div>
        <div class="bc-emblem-wrap">${makeBadgeSvg(badge.icon, badge.tier, true)}</div>
        <div class="bc-eyebrow">¡Logro desbloqueado!${remaining > 0 ? ` · +${remaining} más` : ''}</div>
        <div class="bc-title">${badge.label}</div>
        <div class="bc-req">${badge.req}</div>
        <button type="button" class="btn-glass-accent px-4 mt-3" id="bcCloseBtn">${remaining > 0 ? `Ver siguiente (${remaining})` : 'Seguir entrenando'}</button>
      </div>
    `;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-open'));
    playRestOverSound();
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      el.classList.remove('is-open');
      setTimeout(() => {
        el.remove();
        celebrateActive = false;
        renderNextCelebration();
      }, 240);
    };
    el.querySelector('#bcCloseBtn')?.addEventListener('click', close);
    el.addEventListener('click', (e) => {
      if (e.target === el) close();
    });
  }

  function celebrateBadge(badge) {
    if (!badge) return;
    celebrateQueue.push(badge);
    renderNextCelebration();
  }

  function celebrateBadges(badges) {
    if (!Array.isArray(badges) || !badges.length) return;
    badges.forEach((b) => { if (b) celebrateQueue.push(b); });
    renderNextCelebration();
  }

  return {
    GOALS,
    RECOVERY_PROTOCOLS,
    playRestOverSound,
    getLog,
    addFood,
    removeFood,
    totals,
    getBadgesWithStatus,
    makeBadgeSvg,
    celebrateBadge,
    celebrateBadges
  };
})();
