// Adaptador API con autenticación real (Bearer token + RBAC estricto).
// Con Rust activo usa /api/auth/* y SSE autenticado; sin Rust emula RBAC con localStorage + BroadcastChannel.

window.ProfitAPI = (function () {
  const STORAGE_KEY = 'profit_gym_rbac_v7';
  const TOKEN_KEY = 'profit_session_token_v6';
  const LOCAL_SESSIONS_KEY = 'profit_local_sessions_v6';
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('profit_live_v2') : null;

  let useRustBackend = false;
  let listeners = [];

  function notifyListeners(event) {
    listeners.forEach((fn) => fn(event));
  }

  if (channel) {
    channel.onmessage = (e) => {
      if (e.data && e.data.type === 'workout_completed') {
        notifyListeners(e.data.payload);
      }
    };
  }

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  function authHeaders() {
    const t = getToken();
    return t ? { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' };
  }

  function loadLocal() {
    const freshSeed = window.PROFIT_SEED();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const hasOldPhotos = (parsed.exercises || []).some(
          (e) => !e.model3d || (e.frames && e.frames[0] && e.frames[0].includes('assets/exercises/'))
        );
        const missingMachines = !(parsed.exercises || []).some((e) => e.machine);
        const hasOldCopy = (parsed.routines || []).some((r) => (r.benefits || []).some((b) => b.includes('3D')));
        if (hasOldPhotos || missingMachines || hasOldCopy) {
          parsed.exercises = freshSeed.exercises;
          parsed.routines = freshSeed.routines;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
        }
        return parsed;
      }
      // Si existía v6 (usuarios/notas), conservar usuarios pero reemplazar catálogo por el 3D unificado
      const prevRaw = localStorage.getItem('profit_gym_rbac_v6');
      if (prevRaw) {
        const prev = JSON.parse(prevRaw);
        const merged = {
          ...freshSeed,
          users: prev.users && prev.users.length ? prev.users : freshSeed.users,
          notifications: prev.notifications || freshSeed.notifications,
          exercises: freshSeed.exercises,
          routines: freshSeed.routines
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        return merged;
      }
    } catch (_) {}
    localStorage.setItem(STORAGE_KEY, JSON.stringify(freshSeed));
    return freshSeed;
  }

  function saveLocal(db) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  }

  function getLocalSession() {
    const token = getToken();
    if (!token) return null;
    try {
      const map = JSON.parse(localStorage.getItem(LOCAL_SESSIONS_KEY) || '{}');
      return map[token] || null;
    } catch (_) {
      return null;
    }
  }

  function setLocalSession(session) {
    try {
      const map = JSON.parse(localStorage.getItem(LOCAL_SESSIONS_KEY) || '{}');
      map[session.token] = session;
      localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  function removeLocalSession(token) {
    try {
      const map = JSON.parse(localStorage.getItem(LOCAL_SESSIONS_KEY) || '{}');
      delete map[token];
      localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  function uid(prefix) {
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const arr = new Uint8Array(6);
      window.crypto.getRandomValues(arr);
      const hex = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${prefix}-${hex}`;
    }
    return `${prefix}-${Date.now().toString(36)}`;
  }

  async function init() {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const ct = res.headers.get('content-type') || '';
      useRustBackend = res.ok && ct.includes('application/json');
    } catch (_) {
      useRustBackend = false;
    }
    return useRustBackend;
  }

  function isRustConnected() {
    return useRustBackend;
  }

  function onWorkoutCompleted(fn) {
    listeners.push(fn);
  }

  async function login(email, password, extra = {}) {
    const normalized = String(email || '').trim().toLowerCase();
    if (useRustBackend) {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalized,
          password,
          website: extra.website || '',
          turnstile_token: extra.turnstile_token || ''
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || 'Credenciales inválidas');
        err.status = res.status;
        err.retryAfter = Number(res.headers.get('Retry-After') || data.retry_after || 0);
        throw err;
      }
      setToken(data.token);
      return data.user;
    }

    const db = loadLocal();
    const expected = db.local_credentials?.[normalized];
    const user = db.users.find(
      (u) => u.email.toLowerCase() === normalized || (u.username && u.username.toLowerCase() === normalized)
    );
    if (!user || !expected || expected !== password) {
      throw new Error('Usuario o contraseña incorrectos');
    }
    const token = uid('tok');
    setLocalSession({ token, user_id: user.id, role: user.role });
    setToken(token);
    return user;
  }

  async function logout() {
    const token = getToken();
    if (useRustBackend && token) {
      await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders() }).catch(() => {});
    } else if (token) {
      removeLocalSession(token);
    }
    setToken('');
  }

  async function bootstrap() {
    if (!getToken()) return null;
    if (useRustBackend) {
      const res = await fetch('/api/bootstrap', { headers: authHeaders() });
      if (res.status === 401) {
        setToken('');
        return null;
      }
      const data = await res.json();
      const seed = window.PROFIT_SEED ? window.PROFIT_SEED() : {};
      const customRoutines = Array.isArray(data.custom_routines) ? data.custom_routines : [];
      const baseRoutines = data.routines && data.routines.length ? data.routines : (seed.routines || []);
      return {
        ...data,
        subscriptions: Array.isArray(data.subscriptions) ? data.subscriptions : [],
        nutrition_today: Array.isArray(data.nutrition_today) ? data.nutrition_today : [],
        exercises: data.exercises && data.exercises.length ? data.exercises : (seed.exercises || []),
        routines: [...customRoutines, ...baseRoutines]
      };
    }

    const session = getLocalSession();
    if (!session) {
      setToken('');
      return null;
    }

    const db = loadLocal();
    const currentUser = db.users.find((u) => u.id === session.user_id);
    if (!currentUser) {
      setToken('');
      return null;
    }

    // RBAC estricto en cliente local: el alumno SOLO recibe su propio perfil y sus propias rutinas
    if (currentUser.role === 'coach') {
      return {
        user: currentUser,
        users: db.users,
        exercises: db.exercises,
        routines: db.routines,
        assignments: db.assignments,
        subscriptions: Array.isArray(db.subscriptions) ? db.subscriptions : [],
        notifications: db.notifications
      };
    }

    return {
      user: currentUser,
      users: [currentUser],
      exercises: db.exercises,
      routines: db.routines,
      assignments: db.assignments.filter((a) => a.student_id === currentUser.id),
      subscriptions: (db.subscriptions || []).filter((s) => s.student_id === currentUser.id),
      notifications: []
    };
  }

  function assertCoachLocal() {
    const s = getLocalSession();
    if (!s || s.role !== 'coach') {
      throw new Error('Acceso denegado: solo el Coach (administrador) tiene privilegios.');
    }
    return s;
  }

  async function createClient(payload) {
    if (useRustBackend) {
      const res = await fetch('/api/clients', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No autorizado');
      return data;
    }
    assertCoachLocal();
    const db = loadLocal();
    const email = payload.email.trim().toLowerCase();
    const initials =
      payload.name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0] || '')
        .join('')
        .toUpperCase() || 'AL';
    const user = {
      id: uid('stu'),
      name: payload.name,
      email,
      role: 'student',
      goal: payload.goal,
      level: payload.level,
      streak_days: 0,
      weekly_completed: 0,
      weekly_target: 4,
      avatar_initials: initials,
      status: 'active'
    };
    db.users.push(user);
    db.local_credentials[email] = payload.password || 'Alumno2026!';
    if (user.username) db.local_credentials[user.username] = payload.password || 'Alumno2026!';
    saveLocal(db);
    return user;
  }

  async function deleteClient(id) {
    if (useRustBackend) {
      const res = await fetch(`/api/clients/${id}`, {
        method: 'DELETE',
        headers: authHeaders()
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No autorizado');
      return data;
    }
    assertCoachLocal();
    const db = loadLocal();
    const target = db.users.find((u) => u.id === id && u.role === 'student');
    if (!target) throw new Error('Alumno no encontrado');
    db.users = db.users.filter((u) => u.id !== id);
    db.assignments = db.assignments.filter((a) => a.student_id !== id);
    delete db.local_credentials[target.email.toLowerCase()];
    if (target.username) delete db.local_credentials[target.username.toLowerCase()];
    saveLocal(db);
    return { ok: true };
  }

  async function assignRoutine(payload) {
    if (useRustBackend) {
      const res = await fetch('/api/assign', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No autorizado');
      return data;
    }
    assertCoachLocal();
    const db = loadLocal();
    const student = db.users.find((u) => u.id === payload.student_id);
    const routine = db.routines.find((r) => r.id === payload.routine_id);
    const assignment = {
      id: uid('asg'),
      student_id: student.id,
      student_name: student.name,
      routine_id: routine.id,
      routine_title: routine.title,
      assigned_date: payload.assigned_date,
      coach_note: payload.coach_note,
      status: 'pending',
      progress_pct: 0,
      completed_at: null
    };
    db.assignments.unshift(assignment);
    saveLocal(db);
    return assignment;
  }

  async function completeWorkout(payload) {
    if (useRustBackend) {
      const res = await fetch('/api/complete', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No autorizado');
      return data;
    }
    const session = getLocalSession();
    if (!session) throw new Error('Sesión requerida');
    const db = loadLocal();
    const asg = db.assignments.find((a) => a.id === payload.assignment_id);
    if (!asg) throw new Error('Asignación no encontrada');
    if (session.role === 'student' && asg.student_id !== session.user_id) {
      throw new Error('No tienes permiso para finalizar la rutina de otro alumno');
    }
    const hhmm = new Date().toTimeString().slice(0, 5);
    asg.status = 'completed';
    asg.progress_pct = 100;
    asg.completed_at = hhmm;

    const student = db.users.find((u) => u.id === asg.student_id);
    if (student) {
      student.streak_days += 1;
      student.weekly_completed += 1;
    }

    const setsCompleted = payload.logs.reduce((acc, l) => acc + l.sets_done, 0);
    const setsTotal = payload.logs.reduce((acc, l) => acc + l.sets_total, 0);
    const totalVolume = payload.logs.reduce((acc, l) => acc + l.weight_kg * l.sets_done * 10, 0);

    const notif = {
      id: uid('ntf'),
      assignment_id: payload.assignment_id,
      student_id: asg.student_id,
      student_name: asg.student_name,
      routine_title: asg.routine_title,
      summary: `Completó ${setsCompleted}/${setsTotal} series · ${payload.duration_min} min · ${Math.round(totalVolume).toLocaleString('es-ES')} kg movilizados`,
      duration_min: payload.duration_min,
      total_volume_kg: Math.round(totalVolume),
      sets_completed: setsCompleted,
      perceived_effort: payload.perceived_effort,
      student_note: payload.student_note,
      created_at: `Hoy, ${hhmm}`,
      read: false
    };
    db.notifications.unshift(notif);
    saveLocal(db);
    if (channel) {
      channel.postMessage({ type: 'workout_completed', payload: notif });
    }
    notifyListeners(notif);
    return notif;
  }

  async function markRead(id) {
    if (useRustBackend) {
      await fetch(`/api/notifications/${id}/read`, { method: 'POST', headers: authHeaders() });
      return;
    }
    assertCoachLocal();
    const db = loadLocal();
    const n = db.notifications.find((item) => item.id === id);
    if (n) n.read = true;
    saveLocal(db);
  }

  async function markAllRead() {
    if (useRustBackend) {
      await fetch('/api/notifications/read-all', { method: 'POST', headers: authHeaders() });
      return;
    }
    assertCoachLocal();
    const db = loadLocal();
    db.notifications.forEach((n) => (n.read = true));
    saveLocal(db);
  }

  async function updateUser(id, payload) {
    if (useRustBackend) {
      const res = await fetch(`/api/users/${id}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No autorizado');
      return data;
    }
    const session = getLocalSession();
    if (!session) throw new Error('Sesión requerida');
    if (session.role !== 'coach' && session.user_id !== id) {
      throw new Error('No tienes permiso para editar este perfil');
    }
    const db = loadLocal();
    const u = db.users.find((item) => item.id === id);
    if (!u) throw new Error('Usuario no encontrado');
    if (payload.name && payload.name.trim()) u.name = payload.name.trim();
    if (payload.email && payload.email.trim()) {
      const oldEmail = u.email.toLowerCase();
      const newEmail = payload.email.trim().toLowerCase();
      if (newEmail !== oldEmail && db.local_credentials[oldEmail]) {
        db.local_credentials[newEmail] = db.local_credentials[oldEmail];
        delete db.local_credentials[oldEmail];
      }
      u.email = newEmail;
    }
    if (payload.phone !== undefined) u.phone = String(payload.phone).trim();
    if (payload.address !== undefined) u.address = String(payload.address).trim();
    if (payload.photo_url !== undefined) u.photo_url = payload.photo_url;
    if (payload.goal !== undefined && payload.goal.trim()) u.goal = payload.goal.trim();
    if (payload.level !== undefined && payload.level.trim()) u.level = payload.level.trim();
    // Actualizar nombre en asignaciones si cambió
    db.assignments.forEach((a) => {
      if (a.student_id === u.id) a.student_name = u.name;
    });
    saveLocal(db);
    return u;
  }

  async function register({ name, email, phone, username, password, goal, level, website, turnstile_token }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phone || '').trim();
    const cleanUser = String(username || cleanEmail.split('@')[0] || '').trim().toLowerCase();
    if (cleanPhone.replace(/\D+/g, '').length < 9) {
      throw new Error('Ingresa un número de celular válido');
    }
    if (useRustBackend) {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email: cleanEmail,
          phone: cleanPhone,
          username: cleanUser,
          password,
          goal,
          level,
          website: website || '',
          turnstile_token: turnstile_token || ''
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || 'No se pudo crear la cuenta');
        err.status = res.status;
        err.retryAfter = Number(res.headers.get('Retry-After') || data.retry_after || 0);
        throw err;
      }
      setToken(data.token);
      return data.user;
    }

    const db = loadLocal();
    if (db.users.some((u) => u.email.toLowerCase() === cleanEmail || (u.username && u.username.toLowerCase() === cleanUser))) {
      throw new Error('Ese correo o usuario ya está registrado');
    }
    const user = {
      id: uid('u'),
      username: cleanUser,
      email: cleanEmail,
      name: String(name || '').trim(),
      role: 'student',
      coach_id: 'u-coach',
      phone: cleanPhone,
      address: '',
      goal: goal || 'Tonificar y salud',
      level: level || 'Principiante',
      streak_days: 0,
      photo_url: ''
    };
    db.users.push(user);
    db.local_credentials = db.local_credentials || {};
    db.local_credentials[cleanEmail] = password;
    db.local_credentials[cleanUser] = password;
    saveLocal(db);
    const token = uid('tok');
    setLocalSession({ token, user_id: user.id, role: 'student' });
    setToken(token);
    return user;
  }

  async function changePassword(currentPassword, newPassword) {
    if (useRustBackend) {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo cambiar la contraseña');
      return data;
    }
    const session = getLocalSession();
    if (!session) throw new Error('Sesión requerida');
    const db = loadLocal();
    const u = db.users.find((x) => x.id === session.user_id);
    if (!u) throw new Error('Usuario no encontrado');
    const emailKey = u.email.toLowerCase();
    const userKey = (u.username || '').toLowerCase();
    const currentStored = db.local_credentials?.[emailKey] || db.local_credentials?.[userKey];
    if (currentStored && currentStored !== currentPassword) {
      throw new Error('La contraseña actual no es correcta');
    }
    db.local_credentials = db.local_credentials || {};
    db.local_credentials[emailKey] = newPassword;
    if (userKey) db.local_credentials[userKey] = newPassword;
    saveLocal(db);
    return { ok: true };
  }

  async function saveSubscription(payload) {
    if (useRustBackend) {
      const res = await fetch('/api/subscriptions', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar la suscripción');
      return data;
    }
    assertCoachLocal();
    const db = loadLocal();
    db.subscriptions = Array.isArray(db.subscriptions) ? db.subscriptions : [];
    const idx = db.subscriptions.findIndex((s) => s.student_id === payload.student_id);
    const rec = {
      id: idx >= 0 ? db.subscriptions[idx].id : uid('sub'),
      student_id: payload.student_id,
      plan_name: payload.plan_name || 'Mensual',
      duration_days: Number(payload.duration_days) || 30,
      amount: Number(payload.amount) || 0,
      paid_date: payload.paid_date || payload.start_date,
      start_date: payload.start_date,
      end_date: payload.end_date,
      notes: payload.notes || '',
      notified_10d_for: idx >= 0 && db.subscriptions[idx].end_date === payload.end_date ? db.subscriptions[idx].notified_10d_for : '',
      notified_3d_for: idx >= 0 && db.subscriptions[idx].end_date === payload.end_date ? db.subscriptions[idx].notified_3d_for : '',
      updated_at: new Date().toISOString()
    };
    if (idx >= 0) db.subscriptions[idx] = rec;
    else db.subscriptions.push(rec);
    saveLocal(db);
    return rec;
  }

  async function renewSubscription(studentId, payload = {}) {
    if (useRustBackend) {
      const res = await fetch(`/api/subscriptions/${encodeURIComponent(studentId)}/renew`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo renovar la suscripción');
      return data;
    }
    assertCoachLocal();
    const db = loadLocal();
    db.subscriptions = Array.isArray(db.subscriptions) ? db.subscriptions : [];
    const today = new Date().toISOString().slice(0, 10);
    const existing = db.subscriptions.find((s) => s.student_id === studentId);
    const days = Number(payload.duration_days || existing?.duration_days) || 30;
    const baseStart = existing && existing.end_date >= today ? existing.end_date : today;
    const endD = new Date(`${baseStart}T12:00:00Z`);
    endD.setUTCDate(endD.getUTCDate() + days);
    return saveSubscription({
      student_id: studentId,
      plan_name: payload.plan_name || existing?.plan_name || 'Mensual',
      duration_days: days,
      amount: payload.amount !== undefined ? payload.amount : (existing?.amount || 0),
      paid_date: today,
      start_date: baseStart,
      end_date: endD.toISOString().slice(0, 10),
      notes: existing?.notes || ''
    });
  }

  async function deleteSubscription(studentId) {
    if (useRustBackend) {
      const res = await fetch(`/api/subscriptions/${encodeURIComponent(studentId)}`, {
        method: 'DELETE',
        headers: authHeaders()
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo eliminar la suscripción');
      return data;
    }
    assertCoachLocal();
    const db = loadLocal();
    db.subscriptions = (db.subscriptions || []).filter((s) => s.student_id !== studentId);
    saveLocal(db);
    return { ok: true };
  }

  async function updateUserAccess(userId, payload) {
    if (useRustBackend) {
      const res = await fetch(`/api/users/${encodeURIComponent(userId)}/access`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar los privilegios');
      return data;
    }
    assertCoachLocal();
    const db = loadLocal();
    const u = db.users.find((x) => x.id === userId);
    if (!u) throw new Error('Usuario no encontrado');
    if (payload.role === 'assistant' || payload.role === 'student') u.role = payload.role;
    if (payload.coach_id !== undefined) u.coach_id = u.role === 'assistant' ? '' : (payload.coach_id || 'u-coach');
    saveLocal(db);
    return u;
  }

  async function syncNutritionToday(payload) {
    if (!useRustBackend) return null;
    try {
      const res = await fetch('/api/nutrition/sync', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (_) {
      return null;
    }
  }

  async function setStudentNutritionGoals(studentId, payload) {
    if (!useRustBackend) return payload;
    const res = await fetch(`/api/nutrition/${encodeURIComponent(studentId)}/goals`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo actualizar la meta nutricional');
    return data;
  }

  async function syncRecoverySession(payload) {
    if (!useRustBackend) return null;
    const res = await fetch('/api/recovery/sync', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload)
    });
    if (!res.ok) return null;
    return res.json();
  }

  async function getStudentTracking(studentId) {
    if (!useRustBackend) return null;
    const res = await fetch(`/api/students/${encodeURIComponent(studentId)}/tracking`, {
      headers: authHeaders()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo cargar el seguimiento');
    return data;
  }

  async function checkInAttendance() {
    if (!useRustBackend) return { ok: true, already_checked: false };
    const res = await fetch('/api/attendance/checkin', {
      method: 'POST',
      headers: authHeaders()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo registrar asistencia');
    return data;
  }

  async function adminResetPassword(userId, newPassword) {
    if (!useRustBackend) return { ok: true };
    const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/reset-password`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ new_password: newPassword })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo restablecer la contraseña');
    return data;
  }

  async function notifyAchievementUnlocked(badge) {
    if (!useRustBackend || !badge) return;
    try {
      await fetch('/api/achievements/unlock', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          title: badge.label || badge.title || badge.name || 'Nuevo logro',
          description: badge.req || badge.desc || ''
        })
      });
    } catch (_) {}
  }

  return {
    init,
    isRustConnected,
    onWorkoutCompleted,
    login,
    register,
    changePassword,
    adminResetPassword,
    logout,
    bootstrap,
    createClient,
    updateUser,
    updateUserAccess,
    deleteClient,
    assignRoutine,
    completeWorkout,
    markRead,
    markAllRead,
    saveSubscription,
    renewSubscription,
    deleteSubscription,
    syncNutritionToday,
    setStudentNutritionGoals,
    syncRecoverySession,
    getStudentTracking,
    checkInAttendance,
    notifyAchievementUnlocked
  };
})();
