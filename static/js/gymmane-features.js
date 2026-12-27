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

  const BADGE_LABELS = [
    'Primera sesión', 'Racha 3 días', 'Racha 7 días', 'Racha 14 días',
    'Constancia mensual', 'Tren superior', 'Tren inferior', 'Sin máquinas',
    'Core de acero', 'Cardio inicial', '5 km completados', '10 km acumulados',
    'Nutrición al día', 'Recuperación activa', 'Progreso constante', 'Atleta PROFIT'
  ];

  const BADGE_REQS = [
    'Completa tu primera rutina o sesión en PROFIT.',
    'Entrena 3 días seguidos.',
    'Mantén una racha de 7 días consecutivos.',
    'Alcanza una racha de 14 días seguidos.',
    'Entrena al menos 20 días en un mismo mes.',
    'Completa 2 rutinas de tren superior.',
    'Completa 2 rutinas de tren inferior.',
    'Completa una rutina en casa sin máquinas.',
    'Completa 2 sesiones enfocadas en core.',
    'Registra tu primera sesión de cardio.',
    'Acumula 5 km en sesiones de cardio.',
    'Acumula 10 km en sesiones de cardio.',
    'Registra tu primer alimento en Alimentación diaria.',
    'Completa un protocolo de recuperación activa.',
    'Registra tu peso corporal 3 semanas seguidas.',
    'Desbloquea al menos 12 medallas en PROFIT.'
  ];

  function getBadgesWithStatus(streakDays = 0, runsCount = 0, foodCount = 0) {
    const files = (window.GYMMANE_DATA && window.GYMMANE_DATA.badges) || [];
    return files.map((file, i) => {
      let unlocked = false;
      if (i === 0) unlocked = true;
      else if (i === 1) unlocked = streakDays >= 3;
      else if (i === 2) unlocked = streakDays >= 7;
      else if (i === 3) unlocked = streakDays >= 14;
      else if (i === 5 || i === 7 || i === 8) unlocked = streakDays >= 2;
      else if (i === 9) unlocked = runsCount >= 1;
      else if (i === 12) unlocked = foodCount >= 1;
      else if (i === 13) unlocked = true;
      return {
        file: `assets/badges/${file}`,
        label: BADGE_LABELS[i] || `Logro ${i + 1}`,
        req: BADGE_REQS[i] || 'Sigue entrenando para desbloquearla.',
        unlocked
      };
    });
  }

  return {
    GOALS,
    RECOVERY_PROTOCOLS,
    playRestOverSound,
    getLog,
    addFood,
    removeFood,
    totals,
    getBadgesWithStatus
  };
})();
