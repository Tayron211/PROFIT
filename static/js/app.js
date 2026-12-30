// PROFIT · Aplicación autenticada con control estricto de privilegios (Coach Admin vs Alumno)

(function () {
  const ROUTES = {
    coach: { panel: '#/panel', clients: '#/alumnos', routines: '#/rutinas', anatomy: '#/mapa', nutrition: '#/nutricion', recovery: '#/recuperacion', badges: '#/logros', cardio: '#/cardio', tools: '#/herramientas', alerts: '#/alertas', messages: '#/mensajes', music: '#/musica' },
    student: { today: '#/mi-rutina', library: '#/ejercicios', anatomy: '#/cuerpo', nutrition: '#/nutricion', recovery: '#/recuperacion', badges: '#/logros', cardio: '#/cardio', tools: '#/herramientas', messages: '#/mensajes', music: '#/musica' }
  };

  function isAdminRole(u = state.user) {
    return !!u && u.role === 'coach';
  }

  function isCoachLike(u = state.user) {
    return !!u && (u.role === 'coach' || u.role === 'assistant');
  }

  function coachesList() {
    return (state.db.users || []).filter((u) => u.role === 'coach' || u.role === 'assistant');
  }

  function coachDisplayName(uOrName) {
    const raw = typeof uOrName === 'string' ? uOrName : (uOrName?.name || '');
    const first = String(raw || '').trim().replace(/^coach\s+/i, '').split(/\s+/)[0];
    return first ? `Coach ${first}` : 'Coach';
  }

  function resolveTabFromHash() {
    const h = window.location.hash || '';
    if (!state.user) return 'login';
    if (isCoachLike()) {
      const entry = Object.entries(ROUTES.coach).find(([, path]) => path === h);
      return entry ? entry[0] : 'panel';
    }
    // Guardia RBAC en rutas: si un alumno escribe una ruta de Coach, redirige a su rutina
    const sharedPaths = ['#/mapa', '#/herramientas', '#/cardio', '#/nutricion', '#/recuperacion', '#/logros', '#/mensajes'];
    const coachHit = Object.values(ROUTES.coach).some((p) => p === h && !sharedPaths.includes(p));
    if (coachHit) {
      showToast('Acceso denegado', 'Esa página es exclusiva del Coach', true);
      window.location.hash = '#/mi-rutina';
      return 'today';
    }
    const entry = Object.entries(ROUTES.student).find(([, path]) => path === h);
    return entry ? entry[0] : 'today';
  }

  function navigateTo(tab) {
    if (!state.user) return;
    if (!isCoachLike() && ['panel', 'clients', 'routines', 'alerts'].includes(tab)) {
      showToast('Acceso denegado', 'Solo el entrenador tiene privilegios', true);
      return;
    }
    const roleRoutes = isCoachLike() ? ROUTES.coach : ROUTES.student;
    const targetHash = roleRoutes[tab] || (isCoachLike() ? '#/panel' : '#/mi-rutina');
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    } else if (state.tab !== tab) {
      state.tab = tab;
      renderAppShell();
    }
  }

  const state = {
    user: null,
    tab: 'panel',
    selectedMuscle: 'chest',
    exerciseFilter: 'Todos',
    envFilter: 'Todos', // 'Todos' | 'Sin máquinas' | 'Gimnasio'
    routinesMode: 'rutinas', // 'rutinas' | 'ejercicios'
    panelFilter: 'all', // 'all' | 'today' | 'pending' | 'completed'
    panelSearch: '',
    panelPage: 1,
    alertsFilter: 'all', // 'all' | 'unread'
    subFilter: 'all', // 'all' | 'active' | 'expiring' | 'expired' | 'none'
    subPage: 1,
    clientsTab: 'students', // 'students' | 'team'
    clientsSearch: '',
    coachChatOpen: false,
    chatListSearch: '',
    anatomyTab: 'map', // 'map' | 'recovery'
    selectedExerciseId: null,
    workoutDraft: {},
    restTimer: { seconds: 0, interval: null },
    db: { users: [], exercises: [], routines: [], assignments: [], subscriptions: [], nutrition_today: [], notifications: [] }
  };

  let assignModal, clientModal, exerciseModal, profileModal, subscriptionModal, accessModal, coachStudentsModal;
  let pendingPhotoDataUrl = null;

  function normalizePeruPhoneDigits(phone) {
    const raw = String(phone || '').trim();
    const digits = raw.replace(/\D+/g, '');
    if (!digits) return '';
    if (digits.length === 9) return `51${digits}`;
    if (digits.length === 11 && digits.startsWith('51')) return digits;
    return digits;
  }

  function waUrl(phone, text) {
    const digits = normalizePeruPhoneDigits(phone);
    if (!digits) return '';
    return text ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : `https://wa.me/${digits}`;
  }

  function userAvatarSrc(u) {
    return u && u.photo_url ? u.photo_url : 'assets/gymmane/img/profile_default.jpg';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function students() {
    return state.db.users.filter((u) => u.role === 'student');
  }

  function unreadCount() {
    return state.db.notifications.filter((n) => !n.read).length;
  }

  function showToast(title, body, isError = false) {
    const isErr = isError === true;
    const isPos = isError === 'positive';
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast-glass';
    if (isErr) el.style.borderColor = 'rgba(248, 113, 113, 0.5)';
    else if (isPos) el.style.borderColor = 'rgba(74, 222, 128, 0.42)';
    el.innerHTML = `
      <span class="status-dot ${isErr ? '' : isPos ? 'dot-positive' : 'dot-accent'}" style="${isErr ? 'background: var(--danger);' : ''}"></span>
      <span class="fw-medium">${escapeHtml(title)}</span>
      ${body ? `<span class="text-secondary-c" style="font-size:13px;">· ${escapeHtml(body)}</span>` : ''}
    `;
    container.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-visible'));
    setTimeout(() => {
      el.classList.remove('is-visible');
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 260);
    }, 6200);
  }

  // ---- Escena persistente única: Welcome <-> Login sin reconstruir el DOM (transición limpia a 120fps) ----
  function renderAuthScene(startAtLogin = false) {
    window.ProfitSequence.stopAll();
    const mount = document.getElementById('rootMount');
    mount.innerHTML = `
      <div class="auth-scene ${startAtLogin ? 'is-login' : ''}" id="authScene">
        <div class="welcome-bg" id="welcomeBg"></div>
        <div class="welcome-vignette"></div>

        <div class="welcome-stage">
          <header class="welcome-topbar">
            <div class="d-flex align-items-center gap-2">
              <span class="brand-mark" style="width:34px;height:28px;" aria-hidden="true">
                <svg viewBox="28 50 136 96" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M32 132 L66 94 L83 94 L95 72 L106 86 L160 54 L144 76 L104 100 L95 90 L86 105 L69 105 L46 132 Z" fill="var(--accent)"/>
                  <path d="M52 136 L72 113 L89 113 L99 127 L116 99 L146 82 L134 99 L119 107 L113 117 L133 105 L122 120 L108 128 L98 143 L86 125 L75 125 L65 136 Z" fill="#f4f5f7"/>
                </svg>
              </span>
              <span class="brand-wordmark" style="color:#f5f5f2;">PROFI<span style="color:var(--accent);">T</span></span>
            </div>
          </header>

          <div class="welcome-hero-content">
            <h1 class="welcome-headline">Entrena con<br>precisión</h1>
            <p class="welcome-sub">Rutinas diarias, nutrición, cardio y seguimiento directo con tu entrenador en un solo lugar.</p>
            <button type="button" class="btn-glass-accent px-4" style="height:48px;font-size:15px;border-radius:12px;" id="startBtn">
              Empezar
              <i data-lucide="arrow-right" style="width:17px;height:17px;"></i>
            </button>
          </div>
        </div>

        <div class="login-shell">
          <div class="login-card-flat-glass">
            <div class="d-flex align-items-center justify-content-between mb-4">
              <button type="button" class="welcome-back-btn" id="backToWelcomeBtn">
                <i data-lucide="arrow-left" style="width:15px;height:15px;"></i>Volver
              </button>
              <div class="d-flex align-items-center gap-2">
                <span class="brand-mark" style="width:30px;height:24px;" aria-hidden="true">
                  <svg viewBox="28 50 136 96" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M32 132 L66 94 L83 94 L95 72 L106 86 L160 54 L144 76 L104 100 L95 90 L86 105 L69 105 L46 132 Z" fill="var(--accent)"/>
                    <path d="M52 136 L72 113 L89 113 L99 127 L116 99 L146 82 L134 99 L119 107 L113 117 L133 105 L122 120 L108 128 L98 143 L86 125 L75 125 L65 136 Z" fill="currentColor"/>
                  </svg>
                </span>
                <span class="brand-wordmark" style="font-size:14px;">PROFI<span style="color:var(--accent);">T</span></span>
              </div>
            </div>

            <h2 class="fs-4 fw-medium mb-1" id="authCardTitle">Iniciar sesión</h2>
            <p class="text-muted-c mb-3" id="authCardSub" style="font-size: 13px;">Accede a tu cuenta</p>

            <div class="ios-segmented mb-3 w-100" id="authModeSeg" data-pos="0">
              <span class="ios-seg-thumb"></span>
              <button type="button" class="ios-seg-btn active" data-auth-mode="login">Entrar</button>
              <button type="button" class="ios-seg-btn" data-auth-mode="register">Crear cuenta</button>
            </div>

            <form id="loginForm" class="d-flex flex-column gap-3">
              <div class="hp-field" aria-hidden="true">
                <label for="loginWebsite">No completar</label>
                <input type="text" id="loginWebsite" name="website" tabindex="-1" autocomplete="off" />
              </div>
              <div>
                <label for="loginEmail" class="section-label">Usuario o correo</label>
                <input type="text" id="loginEmail" class="form-control form-control-glass w-100" placeholder="Usuario o correo" maxlength="120" autocomplete="username" required />
              </div>
              <div>
                <label for="loginPassword" class="section-label">Contraseña</label>
                <div class="position-relative">
                  <input type="password" id="loginPassword" class="form-control form-control-glass w-100 pe-5" placeholder="••••••••" maxlength="128" autocomplete="current-password" required />
                  <button type="button" class="pw-toggle-btn" data-toggle-pw="loginPassword" aria-label="Mostrar contraseña"><i data-lucide="eye" style="width:16px;height:16px;"></i></button>
                </div>
              </div>
              <div id="loginTurnstile" class="d-flex justify-content-center my-1"></div>
              <div id="loginError" class="d-none p-2 px-3 rounded auth-error-box"></div>
              <button type="submit" id="loginSubmitBtn" class="btn-glass-accent w-100 mt-1" style="height: 44px; border-radius: 12px;">Entrar</button>
            </form>

            <form id="registerForm" class="d-none flex-column gap-2">
              <div class="hp-field" aria-hidden="true">
                <label for="regWebsite">No completar</label>
                <input type="text" id="regWebsite" name="website" tabindex="-1" autocomplete="off" />
              </div>
              <div>
                <label for="regName" class="section-label">Nombre completo</label>
                <input type="text" id="regName" class="form-control form-control-glass w-100" placeholder="Ej. María Gómez" maxlength="100" autocomplete="name" required />
              </div>
              <div>
                <label for="regEmail" class="section-label">Correo</label>
                <input type="email" id="regEmail" class="form-control form-control-glass w-100" placeholder="maria@correo.com" maxlength="120" autocomplete="email" required />
              </div>
              <div>
                <label for="regPhone" class="section-label">Celular (WhatsApp)</label>
                <div class="input-group">
                  <span class="input-group-text form-control-glass font-mono-num" style="border-right:0;">+51</span>
                  <input type="tel" id="regPhone" class="form-control form-control-glass font-mono-num" placeholder="999 999 999" maxlength="20" autocomplete="tel-national" required />
                </div>
              </div>
              <div>
                <div class="d-flex justify-content-between align-items-center">
                  <label for="regPassword" class="section-label mb-1">Contraseña</label>
                  <span id="regPwLabel" class="pw-strength-label"></span>
                </div>
                <div class="position-relative">
                  <input type="password" id="regPassword" class="form-control form-control-glass w-100 pe-5" placeholder="Mín. 8 caracteres (letras y números)" minlength="8" maxlength="128" autocomplete="new-password" required />
                  <button type="button" class="pw-toggle-btn" data-toggle-pw="regPassword" aria-label="Mostrar contraseña"><i data-lucide="eye" style="width:16px;height:16px;"></i></button>
                </div>
                <div class="pw-strength-track mt-1"><div id="regPwFill" class="pw-strength-fill"></div></div>
              </div>
              <div id="regTurnstile" class="d-flex justify-content-center my-1"></div>
              <div id="regError" class="d-none p-2 px-3 rounded auth-error-box"></div>
              <button type="submit" class="btn-glass-accent w-100 mt-2" style="height: 44px; border-radius: 12px;">Crear mi cuenta</button>
            </form>
          </div>
        </div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();
    const scene = document.getElementById('authScene');

    document.getElementById('startBtn')?.addEventListener('click', () => {
      scene?.classList.add('is-login');
      history.replaceState(null, '', '#/login');
      setTimeout(() => document.getElementById('loginEmail')?.focus(), 380);
    });

    document.getElementById('backToWelcomeBtn')?.addEventListener('click', () => {
      scene?.classList.remove('is-login');
      history.replaceState(null, '', '#/inicio');
    });

    // Visibilidad de contraseña gestionada por el listener global delegado

    const authSeg = document.getElementById('authModeSeg');
    authSeg?.querySelectorAll('[data-auth-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.authMode;
        const isReg = mode === 'register';
        const card = authSeg.closest('.login-card');
        const loginF = document.getElementById('loginForm');
        const regF = document.getElementById('registerForm');
        const startH = card ? card.getBoundingClientRect().height : 0;

        authSeg.dataset.pos = isReg ? '1' : '0';
        authSeg.querySelectorAll('.ios-seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        loginF?.classList.toggle('d-none', isReg);
        loginF?.classList.toggle('d-flex', !isReg);
        regF?.classList.toggle('d-none', !isReg);
        regF?.classList.toggle('d-flex', isReg);
        document.getElementById('authCardTitle').textContent = isReg ? 'Crear cuenta' : 'Iniciar sesión';
        document.getElementById('authCardSub').textContent = isReg ? 'Regístrate para guardar tu progreso' : 'Accede a tu cuenta';

        const activeForm = isReg ? regF : loginF;
        if (activeForm) {
          activeForm.classList.remove('auth-form-fade');
          void activeForm.offsetWidth;
          activeForm.classList.add('auth-form-fade');
        }
        if (card && startH > 0) {
          card.style.height = `${startH}px`;
          card.style.overflow = 'hidden';
          card.style.transition = 'height 320ms cubic-bezier(0.22, 1, 0.36, 1)';
          requestAnimationFrame(() => {
            const endH = card.scrollHeight;
            card.style.height = `${endH}px`;
            clearTimeout(card._hTimer);
            card._hTimer = setTimeout(() => {
              card.style.height = '';
              card.style.overflow = '';
              card.style.transition = '';
            }, 340);
          });
        }
      });
    });

    const regPwInput = document.getElementById('regPassword');
    const regPwFill = document.getElementById('regPwFill');
    const regPwLabel = document.getElementById('regPwLabel');
    const updatePwStrength = () => {
      if (!regPwInput || !regPwFill || !regPwLabel) return;
      const v = regPwInput.value || '';
      if (!v) {
        regPwFill.style.width = '0%';
        regPwFill.className = 'pw-strength-fill';
        regPwLabel.textContent = '';
        regPwLabel.className = 'pw-strength-label';
        return;
      }
      let score = 0;
      if (v.length >= 8) score++;
      if (v.length >= 12) score++;
      if (/[a-z]/.test(v) && /[A-Z]/.test(v)) score++;
      if (/[0-9]/.test(v)) score++;
      if (/[^a-zA-Z0-9]/.test(v)) score++;
      const levels = [
        { pct: '25%', cls: 'is-weak', txt: 'Débil' },
        { pct: '50%', cls: 'is-fair', txt: 'Media' },
        { pct: '75%', cls: 'is-good', txt: 'Fuerte' },
        { pct: '100%', cls: 'is-strong', txt: 'Muy fuerte' }
      ];
      const idx = Math.max(0, Math.min(3, score - 1));
      const lv = levels[idx];
      regPwFill.style.width = lv.pct;
      regPwFill.className = `pw-strength-fill ${lv.cls}`;
      regPwLabel.textContent = lv.txt;
      regPwLabel.className = `pw-strength-label ${lv.cls}`;
    };
    regPwInput?.addEventListener('input', updatePwStrength);

    const TURNSTILE_SITEKEY = '0x4AAAAAAHJtvCHvThQu26EX';
    let loginTurnstileToken = '';
    let regTurnstileToken = '';
    let loginWidgetId = null;
    let regWidgetId = null;
    const renderTurnstileWidgets = () => {
      if (!window.turnstile || typeof window.turnstile.render !== 'function') return false;
      const curTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
      const lEl = document.getElementById('loginTurnstile');
      const rEl = document.getElementById('regTurnstile');
      if (lEl && loginWidgetId === null) {
        try {
          loginWidgetId = window.turnstile.render(lEl, {
            sitekey: TURNSTILE_SITEKEY,
            action: 'login',
            theme: curTheme,
            size: 'flexible',
            callback: (tok) => { loginTurnstileToken = tok; },
            'expired-callback': () => { loginTurnstileToken = ''; },
            'error-callback': () => { loginTurnstileToken = ''; }
          });
        } catch (_) { }
      }
      if (rEl && regWidgetId === null) {
        try {
          regWidgetId = window.turnstile.render(rEl, {
            sitekey: TURNSTILE_SITEKEY,
            action: 'register',
            theme: curTheme,
            size: 'flexible',
            callback: (tok) => { regTurnstileToken = tok; },
            'expired-callback': () => { regTurnstileToken = ''; },
            'error-callback': () => { regTurnstileToken = ''; }
          });
        } catch (_) { }
      }
      return true;
    };
    if (!renderTurnstileWidgets()) {
      let tsTries = 0;
      const tsPoll = setInterval(() => {
        tsTries++;
        if (renderTurnstileWidgets() || tsTries > 40) clearInterval(tsPoll);
      }, 200);
    }

    document.getElementById('registerForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('regError');
      errBox.classList.add('d-none');
      try {
        const rawRegPhone = String(document.getElementById('regPhone').value || '').trim();
        const regPhoneDigits = normalizePeruPhoneDigits(rawRegPhone);
        const user = await window.ProfitAPI.register({
          name: document.getElementById('regName').value,
          email: document.getElementById('regEmail').value,
          phone: regPhoneDigits ? `+${regPhoneDigits}` : rawRegPhone,
          password: document.getElementById('regPassword').value,
          website: document.getElementById('regWebsite')?.value || '',
          turnstile_token: regTurnstileToken || ''
        });
        state.user = user;
        state.onboardingPrompted = false;
        state.tab = 'today';
        window.location.hash = '#/mi-rutina';
        await loadSessionData();
        renderAppShell();
        showToast('Cuenta creada', user.username ? `Tu usuario es: ${user.username}` : 'Configura tu plan inicial', 'positive');
        if (window.ProfitOnboarding && !window.ProfitOnboarding.isDone(user.id)) {
          state.onboardingPrompted = true;
          window.ProfitOnboarding.open(state.user, (res) => {
            if (res && res.plan && window.__profitApplyPlan) window.__profitApplyPlan(res);
            renderView();
          }, state.db.exercises, { mode: 'onboarding', immediate: true });
        }
      } catch (err) {
        regTurnstileToken = '';
        if (window.turnstile && regWidgetId !== null) {
          try { window.turnstile.reset(regWidgetId); } catch (_) { }
        }
        errBox.textContent = err.message || 'No se pudo crear la cuenta';
        errBox.classList.remove('d-none');
      }
    });

    let loginLockTimer = null;
    const startLoginLockCountdown = (seconds, errBox, btn) => {
      if (loginLockTimer) clearInterval(loginLockTimer);
      let left = Math.max(1, Math.round(seconds));
      const tick = () => {
        if (!btn || !errBox) { clearInterval(loginLockTimer); return; }
        if (left <= 0) {
          clearInterval(loginLockTimer);
          loginLockTimer = null;
          btn.disabled = false;
          btn.textContent = 'Entrar';
          errBox.classList.add('d-none');
          return;
        }
        const m = Math.floor(left / 60);
        const s = String(left % 60).padStart(2, '0');
        btn.disabled = true;
        btn.textContent = `Espera ${m}:${s}`;
        errBox.textContent = `Demasiados intentos fallidos. Por seguridad, espera ${m}:${s} para volver a intentar.`;
        errBox.classList.remove('d-none');
        left -= 1;
      };
      tick();
      loginLockTimer = setInterval(tick, 1000);
    };

    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('loginError');
      const submitBtn = document.getElementById('loginSubmitBtn');
      errBox.classList.add('d-none');
      if (submitBtn) submitBtn.disabled = true;
      try {
        const user = await window.ProfitAPI.login(
          document.getElementById('loginEmail').value,
          document.getElementById('loginPassword').value,
          { website: document.getElementById('loginWebsite')?.value || '', turnstile_token: loginTurnstileToken || '' }
        );
        state.user = user;
        state.onboardingPrompted = false;
        state.tab = isCoachLike(user) ? 'panel' : 'today';
        window.location.hash = isCoachLike(user) ? '#/panel' : '#/mi-rutina';
        await loadSessionData();
        renderAppShell();
      } catch (err) {
        loginTurnstileToken = '';
        if (window.turnstile && loginWidgetId !== null) {
          try { window.turnstile.reset(loginWidgetId); } catch (_) { }
        }
        if (err.status === 429 && err.retryAfter > 0) {
          startLoginLockCountdown(err.retryAfter, errBox, submitBtn);
          return;
        }
        if (submitBtn) submitBtn.disabled = false;
        errBox.textContent = err.message || 'No se pudo iniciar sesión';
        errBox.classList.remove('d-none');
      }
    });
  }

  function renderWelcome() { renderAuthScene(false); }
  function renderLogin() { renderAuthScene(true); }

  let liveSyncTimer = null;

  function firePushNotice(title, body, opts = null) {
    try {
      if (opts && opts.peerId && window.ProfitAndroid && typeof window.ProfitAndroid.showChatNotification === 'function') {
        window.ProfitAndroid.showChatNotification(String(opts.peerId), String(title || 'Mensaje nuevo'), String(body || ''));
      } else if (window.ProfitAndroid && typeof window.ProfitAndroid.showNotification === 'function') {
        window.ProfitAndroid.showNotification(String(title || 'PROFIT'), String(body || ''));
      } else if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body, icon: 'assets/profit-192.png', tag: `profit-${Date.now()}` });
      }
    } catch (_) { }
    try {
      const a = new Audio('assets/audio/rest_over.wav');
      a.volume = 0.45;
      a.play().catch(() => { });
    } catch (_) { }
  }

  function requestPushOnce() {
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => { });
      }
    } catch (_) { }
  }

  function stopLiveSync() {
    if (liveSyncTimer) {
      clearInterval(liveSyncTimer);
      liveSyncTimer = null;
    }
  }

  function startLiveSync() {
    stopLiveSync();
    if (!window.ProfitAPI || !window.ProfitAPI.isRustConnected() || !state.user) return;
    liveSyncTimer = setInterval(async () => {
      if (!state.user) {
        stopLiveSync();
        return;
      }
      try {
        const fresh = await window.ProfitAPI.bootstrap();
        if (!fresh || !fresh.user) return;
        const prevAsgIds = new Set((state.db.assignments || []).map((a) => a.id));
        const prevNotifIds = new Set((state.db.notifications || []).map((n) => n.id));
        const newMsgs = window.ProfitChat && fresh.messages
          ? window.ProfitChat.syncFromServer(fresh.messages, fresh.user.id)
          : [];

        const newAsgs = (fresh.assignments || []).filter((a) => !prevAsgIds.has(a.id));
        const newNotifs = (fresh.notifications || []).filter((n) => !prevNotifIds.has(n.id) && !n.read);

        const prevSub = fresh.user.role === 'student'
          ? (state.db.subscriptions || []).find((s) => s.student_id === fresh.user.id)
          : null;
        const wasSuspended = !!(prevSub && getSubInfo(prevSub).status === 'expired');

        state.db.users = fresh.users || state.db.users;
        state.db.routines = fresh.routines || state.db.routines;
        state.db.assignments = fresh.assignments || state.db.assignments;
        state.db.subscriptions = fresh.subscriptions || state.db.subscriptions;
        state.db.nutrition_today = fresh.nutrition_today || state.db.nutrition_today;
        state.db.notifications = fresh.notifications || state.db.notifications;

        const nowSub = fresh.user.role === 'student'
          ? (state.db.subscriptions || []).find((s) => s.student_id === fresh.user.id)
          : null;
        const nowSuspended = !!(nowSub && getSubInfo(nowSub).status === 'expired');
        if (fresh.user.role === 'student' && wasSuspended !== nowSuspended) {
          shouldRerender = true;
          if (!nowSuspended) {
            showToast('Cuenta reactivada', 'Tu pago fue confirmado. ¡Ya puedes entrenar!');
            firePushNotice('PROFIT · Cuenta reactivada', 'Tu suscripción fue renovada. Ya tienes acceso completo.');
          } else {
            showToast('Cuenta suspendida', 'Tu matrícula venció. Renueva por Yape para continuar.', true);
          }
        }

        const cleanNotifText = (t) => String(t || '')
          .replace(/\[\[routine:[^|\]]+\|([^\]]+)\]\]/g, '')
          .replace(/\[\[ex:[^|\]]+\|([^\]]+)\]\]/g, '@$1')
          .replace(/\s{2,}/g, ' ')
          .trim();

        let shouldRerender = false;
        let notifiedRoutineAssign = false;
        if (fresh.user.role === 'student' && newAsgs.length > 0) {
          shouldRerender = true;
          notifiedRoutineAssign = true;
          newAsgs.forEach((a) => window.ProfitAndroid?.markSeenId?.('asg', String(a.id)));
          const newRt = (state.db.routines || []).find((r) => r.id === newAsgs[0].routine_id);
          const rawTitle = (newRt && newRt.title) || newAsgs[0].routine_title || '';
          const rtName = rawTitle && !/^rt-/i.test(rawTitle) ? rawTitle : 'Nuevo plan de entrenamiento';
          const msg = cleanNotifText(newAsgs[0].coach_note || 'Ya está listo en Mi rutina.');
          showToast(`Nueva rutina: ${rtName}`, msg, 'positive');
          firePushNotice(`Nueva rutina: ${rtName}`, msg);
        }
        if (isCoachLike(fresh.user) && newNotifs.length > 0) {
          shouldRerender = true;
          newNotifs.forEach((nn) => window.ProfitAndroid?.markSeenId?.('notif', String(nn.id)));
          const n = newNotifs[0];
          const nBody = cleanNotifText(n.body || '');
          showToast(n.title || 'Progreso actualizado', nBody, 'positive');
          firePushNotice(`PROFIT · ${n.title || 'Alerta'}`, nBody);
        }
        const subNotifs = newNotifs.filter((n) => n.type === 'subscription_expiring');
        if (fresh.user.role === 'student' && subNotifs.length > 0) {
          shouldRerender = true;
          subNotifs.forEach((nn) => window.ProfitAndroid?.markSeenId?.('notif', String(nn.id)));
          const sn = subNotifs[0];
          showToast(sn.title || 'Recordatorio de suscripción', sn.body || '');
          firePushNotice(`PROFIT · ${sn.title || 'Suscripción'}`, sn.body || '');
        }
        if (newMsgs.length > 0) {
          shouldRerender = true;
          newMsgs.forEach((mm) => window.ProfitAndroid?.markSeenId?.('msg', String(mm.id)));
          // Strictly skip auto-generated routine assignment chat messages so assignments only fire 1 non-interactive alert
          const realMsgs = newMsgs.filter((mm) => !/^Nueva rutina asignada:/i.test(mm.text || ''));
          if (realMsgs.length > 0) {
            const m = realMsgs[realMsgs.length - 1];
            const sender = (fresh.users || []).find((u) => u.id === m.from_id);
            const sName = sender ? sender.name : 'Mensaje nuevo';
            const cleanBody = cleanNotifText(m.text);
            showToast(sName, cleanBody, 'accent');
            firePushNotice(`PROFIT · ${sName}`, cleanBody, { peerId: m.from_id });
          }
        }
        if (shouldRerender) {
          if (state.tab === 'messages' || state.tab === 'today' || state.tab === 'alerts' || state.tab === 'panel') {
            renderView();
          }
          syncUnreadBadgesInPlace();
        }
      } catch (_) { }
    }, 3000);
  }

  async function loadSessionData() {
    const data = await window.ProfitAPI.bootstrap();
    if (!data) {
      stopLiveSync();
      state.user = null;
      return;
    }
    state.user = data.user;
    if (state.user && state.user.must_change_password && !sessionStorage.getItem(`profit_pw_sug_${state.user.id}`)) {
      sessionStorage.setItem(`profit_pw_sug_${state.user.id}`, '1');
      setTimeout(() => {
        if (!state.user || !state.user.must_change_password) return;
        openConfirmModal({
          title: 'Te sugerimos cambiar tu contraseña',
          message: 'Coach Humberto restableció tu contraseña recientemente. Por tu seguridad, te recomendamos elegir una nueva clave personal.',
          confirmText: 'Cambiar ahora',
          danger: false,
          onConfirm: () => {
            openProfileModal(state.user.id);
            setTimeout(() => document.getElementById('pwCurrent')?.focus(), 260);
          }
        });
      }, 700);
    }
    try {
      if (window.ProfitAndroid && typeof window.ProfitAndroid.setAuthToken === 'function') {
        const tok = localStorage.getItem('profit_session_token_v6') || '';
        window.ProfitAndroid.setAuthToken(tok);
      }
    } catch (_) { }
    try {
      if (window.ProfitMusic && typeof window.ProfitMusic.syncOwner === 'function') {
        window.ProfitMusic.syncOwner(data.user.id);
      }
    } catch (_) { }
    state.db = {
      users: data.users || [],
      exercises: data.exercises || [],
      routines: data.routines || [],
      assignments: data.assignments || [],
      subscriptions: data.subscriptions || [],
      nutrition_today: data.nutrition_today || [],
      notifications: data.notifications || []
    };
    if (data.user.role === 'student' && Array.isArray(data.nutrition_today) && data.nutrition_today[0] && window.GymMane?.GOALS) {
      const myN = data.nutrition_today[0];
      if (Number(myN.goal_kcal) > 0) window.GymMane.GOALS.k = Number(myN.goal_kcal);
      if (Number(myN.goal_protein_g) > 0) window.GymMane.GOALS.p = Number(myN.goal_protein_g);
    }
    if (window.ProfitChat && Array.isArray(data.messages)) {
      window.ProfitChat.syncFromServer(data.messages, data.user.id);
    }
    requestPushOnce();
    startLiveSync();
    checkAndCelebrateNewBadges(false);
    // Precargar banners para evitar parpadeo o aparición brusca al cambiar de apartado
    if (!window.__profitBannersPreloaded) {
      window.__profitBannersPreloaded = true;
      [
        'assets/banners/banner_alerts.svg',
        'assets/banners/banner_body.jpg',
        'assets/banners/banner_cardio.svg',
        'assets/banners/banner_chat.svg',
        'assets/banners/banner_clients.svg',
        'assets/banners/banner_music.svg',
        'assets/banners/banner_nutrition.jpg',
        'assets/banners/banner_progress.svg',
        'assets/gymmane/img/banner_default.jpg'
      ].forEach((src) => {
        const img = new Image();
        img.decoding = 'async';
        img.src = src;
        if (typeof img.decode === 'function') img.decode().catch(() => {});
      });
    }
  }

  // Sidebar escritorio & Navbar inferior: SOLO entrenamiento y ejercicios (cero mezcla con administración)
  function workoutNavItems() {
    if (state.user.role === 'coach') {
      return [
        { id: 'routines', label: 'Rutinas', icon: 'dumbbell' },
        { id: 'anatomy', label: 'Cuerpo', icon: 'person-standing' },
        { id: 'cardio', label: 'Cardio', icon: 'heart-pulse' },
        { id: 'nutrition', label: 'Nutrición', icon: 'utensils' },
        { id: 'music', label: 'Música', icon: 'music' }
      ];
    }
    return [
      { id: 'today', label: 'Mi rutina', icon: 'flame' },
      { id: 'library', label: 'Ejercicios', icon: 'dumbbell' },
      { id: 'anatomy', label: 'Cuerpo', icon: 'person-standing' },
      { id: 'cardio', label: 'Cardio', icon: 'heart-pulse' },
      { id: 'nutrition', label: 'Nutrición', icon: 'utensils' },
      { id: 'music', label: 'Música', icon: 'music' }
    ];
  }

  function navItems() {
    return workoutNavItems();
  }

  const THEME_KEY = 'profit_theme_v1';

  function getSystemTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }

  function applyTheme(theme, persist = true) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    if (persist) localStorage.setItem(THEME_KEY, t);
    state.theme = t;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#f4f5f8' : '#090a0d');
    try {
      if (window.ProfitAndroid && typeof window.ProfitAndroid.setSystemBarTheme === 'function') {
        window.ProfitAndroid.setSystemBarTheme(t);
      }
    } catch (_) { }
  }

  function primaryMobileItems() {
    if (isCoachLike()) {
      return [
        { id: 'routines', label: 'Rutinas', icon: 'dumbbell' },
        { id: 'anatomy', label: 'Cuerpo', icon: 'person-standing' },
        { id: 'cardio', label: 'Cardio', icon: 'heart-pulse' },
        { id: 'nutrition', label: 'Nutrición', icon: 'utensils' },
        { id: 'music', label: 'Música', icon: 'music' }
      ];
    }
    return [
      { id: 'today', label: 'Hoy', icon: 'flame' },
      { id: 'library', label: 'Ejercicios', icon: 'dumbbell' },
      { id: 'anatomy', label: 'Cuerpo', icon: 'person-standing' },
      { id: 'cardio', label: 'Cardio', icon: 'heart-pulse' },
      { id: 'nutrition', label: 'Nutrición', icon: 'utensils' },
      { id: 'music', label: 'Música', icon: 'music' }
    ];
  }

  function unreadChatCount() {
    if (!state.user || !window.ProfitChat) return 0;
    if (isCoachLike()) {
      const peerIds = students().map((s) => s.id);
      return window.ProfitChat.unreadForUser(state.user.id, peerIds);
    }
    const coachUser =
      (state.db.users || []).find((u) => u.id === state.user.coach_id) ||
      (state.db.users || []).find((u) => u.role === 'coach');
    return window.ProfitChat.unreadForUser(state.user.id, coachUser ? [coachUser.id] : []);
  }

  function totalTopDot() {
    if (!state.user) return false;
    return isCoachLike()
      ? unreadCount() + unreadChatCount() > 0
      : unreadChatCount() > 0;
  }

  function syncUnreadBadgesInPlace() {
    const hasTopDot = totalTopDot();
    const btn = document.getElementById('mobileProfileBtn');
    if (btn) {
      let dot = btn.querySelector('.status-dot.dot-accent');
      if (hasTopDot && !dot) {
        dot = document.createElement('span');
        dot.className = 'status-dot dot-accent';
        dot.style.cssText = 'position:absolute;top:2px;right:4px;';
        btn.prepend(dot);
      } else if (!hasTopDot && dot) {
        dot.remove();
      }
    }
    const setNavBadge = (selector, count) => {
      document.querySelectorAll(selector).forEach((item) => {
        let pill = item.querySelector('.count-pill');
        if (count > 0) {
          if (!pill) {
            pill = document.createElement('span');
            pill.className = 'count-pill';
            item.appendChild(pill);
          }
          pill.textContent = String(count);
        } else if (pill) {
          pill.remove();
        }
      });
    };
    setNavBadge('#profilePopover [data-tab="messages"]', unreadChatCount());
    setNavBadge('#profilePopover [data-tab="alerts"]', unreadCount());
    setNavBadge('#desktopNav [data-tab="messages"], nav [data-tab="messages"]', unreadChatCount());
    setNavBadge('#desktopNav [data-tab="alerts"], nav [data-tab="alerts"]', unreadCount());
  }

  function profileMenuItems() {
    const chatBadge = unreadChatCount();
    if (isCoachLike()) {
      return [
        { id: 'panel', label: 'Panel', icon: 'layout-dashboard' },
        { id: 'clients', label: isAdminRole() ? 'Alumnos y equipo' : 'Mis alumnos', icon: 'users' },
        { id: 'messages', label: 'Mensajes', icon: 'message-square', badge: chatBadge },
        { id: 'alerts', label: 'Alertas', icon: 'bell', badge: unreadCount() },
        { id: 'tools', label: 'Progreso', icon: 'trending-up' }
      ];
    }
    return [
      { id: 'messages', label: 'Mensajes', icon: 'message-square', badge: chatBadge },
      { id: 'tools', label: 'Progreso', icon: 'trending-up' }
    ];
  }

  function renderAppShell() {
    if (!state.user) {
      renderLogin();
      return;
    }

    const mount = document.getElementById('rootMount');
    const mobileItems = primaryMobileItems();
    const extraItems = profileMenuItems();
    const isCoach = isCoachLike();
    const isLight = (state.theme || 'dark') === 'light';

    if (mount) {
      mount.classList.remove('is-shell-exiting', 'is-shell-entering');
      void mount.offsetWidth;
      mount.classList.add('is-shell-entering');
      setTimeout(() => mount.classList.remove('is-shell-entering'), 360);
    }

    mount.innerHTML = `
      <!-- Barra superior unificada Liquid Glass (marca a la izquierda + único menú desplegable a la derecha) -->
      <header class="mobile-topbar d-flex align-items-center justify-content-between gap-2">
        <div class="topbar-brand-slot flex-grow-1 min-w-0" id="topbarBrandSlot">
          <div class="topbar-brand-logo d-flex align-items-center gap-2">
            <span class="brand-mark" style="width:30px;height:24px;flex-shrink:0;" aria-hidden="true">
              <svg viewBox="28 50 136 96" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M32 132 L66 94 L83 94 L95 72 L106 86 L160 54 L144 76 L104 100 L95 90 L86 105 L69 105 L46 132 Z" fill="var(--accent)"/>
                <path d="M52 136 L72 113 L89 113 L99 127 L116 99 L146 82 L134 99 L119 107 L113 117 L133 105 L122 120 L108 128 L98 143 L86 125 L75 125 L65 136 Z" fill="currentColor"/>
              </svg>
            </span>
            <span class="brand-wordmark" style="font-size:15px;">PROFI<span style="color:var(--accent);">T</span></span>
          </div>
          <div class="topbar-brand-player" id="topbarInlinePlayer" aria-live="polite"></div>
        </div>

        <div class="profile-menu-wrap" id="mobileProfileMenu">
          <button type="button" class="profile-trigger-btn position-relative" id="mobileProfileBtn">
            ${totalTopDot() ? '<span class="status-dot dot-accent" style="position:absolute;top:2px;right:4px;"></span>' : ''}
            <img src="${userAvatarSrc(state.user)}" alt="${escapeHtml(state.user.name)}" style="width:26px;height:26px;border-radius:50%;object-fit:cover;" />
            <span style="max-width:120px;" class="text-truncate">${escapeHtml(state.user.name.split(' ')[0])}</span>
            <i data-lucide="chevron-down" style="width:14px;height:14px;color:var(--text-muted);"></i>
          </button>
        </div>
      </header>

      <!-- Menú desplegable Liquid Glass fuera de .mobile-topbar para que backdrop-filter difumine el contenido real -->
      <div class="profile-popover" id="profilePopover">
        <div class="px-2 py-1 mb-1 border-bottom" style="border-color:var(--glass-border)!important;">
          <div class="fw-medium text-truncate" style="font-size:13px;">${escapeHtml(state.user.name)}</div>
          <div class="text-muted-c font-mono-num" style="font-size:10px;">${isCoach ? 'ENTRENADOR' : 'ALUMNO'}</div>
        </div>
        <button type="button" class="profile-pop-item" data-open-self-profile="1">
          <i data-lucide="user-pen"></i>
          <span>Mi perfil</span>
        </button>
        ${extraItems
        .map(
          (it) => `
          <button type="button" class="profile-pop-item ${state.tab === it.id ? 'active' : ''}" data-tab="${it.id}">
            <i data-lucide="${it.icon}"></i>
            <span>${it.label}</span>
            ${it.badge ? `<span class="count-pill">${it.badge}</span>` : ''}
          </button>
        `
        )
        .join('')}
        <div class="border-top mt-1 pt-1" style="border-color:var(--glass-border)!important;">
          ${(typeof window.ProfitAndroid !== 'undefined' || /PROFIT-Android-APK/i.test(navigator.userAgent || ''))
        ? ''
        : `<div class="d-grid gap-1 mb-1 apk-hide-install" style="grid-template-columns:1fr 1fr;">
            <a href="https://profit-pe.pages.dev/downloads/PROFIT.apk" download="PROFIT.apk" class="profile-pop-item justify-content-center text-decoration-none m-0 px-2" style="font-size:12.5px;height:34px;background:var(--glass-raised);" id="downloadApkBtn">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" style="flex-shrink:0;color:#3ddc84;" aria-hidden="true"><path d="M17.523 15.341a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm-11.046 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm11.405-6.02 1.997-3.46a.416.416 0 0 0-.152-.567.416.416 0 0 0-.568.152L17.138 8.95C15.616 8.257 13.868 7.87 12 7.87s-3.616.387-5.138 1.08L4.841 5.446a.416.416 0 0 0-.568-.152.416.416 0 0 0-.152.567l1.997 3.46C2.688 11.186.343 14.658 0 18.761h24c-.343-4.103-2.688-7.575-6.118-9.44z"/></svg>
              <span>Android</span>
            </a>
            <button type="button" class="profile-pop-item justify-content-center m-0 px-2" style="font-size:12.5px;height:34px;background:var(--glass-raised);" id="installIosBtn">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" style="flex-shrink:0;" aria-hidden="true"><path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z"/></svg>
              <span>iOS</span>
            </button>
          </div>`
      }
          <div class="profile-pop-item justify-content-between" style="cursor:default;">
            <span class="d-inline-flex align-items-center gap-2">
              <i data-lucide="${isLight ? 'sun' : 'moon'}"></i>
              <span>Modo oscuro</span>
            </span>
            <button type="button" class="ios-switch ${isLight ? '' : 'on'}" data-toggle-theme aria-label="Alternar modo oscuro">
              <span class="ios-switch-thumb"></span>
            </button>
          </div>
          <button type="button" class="profile-pop-item" style="color:var(--danger);" id="mobileLogoutBtn">
            <i data-lucide="log-out"></i>
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>

      <div class="app-shell">
        <main class="app-main">
          <div id="appView"></div>
        </main>
      </div>

      <!-- Barra inferior flotante Liquid Glass (solo entrenamiento y ejercicios) -->
      <nav id="mobileBottomNav" class="mobile-bottom-nav" aria-label="Navegación principal">
        <span class="nav-pill-slider" id="navPillSlider"></span>
        ${mobileItems
        .map(
          (it) => `
          <button type="button" class="mobile-nav-btn ${state.tab === it.id ? 'active' : ''}" data-tab="${it.id}">
            ${it.badge ? '<span class="mobile-dot-badge"></span>' : ''}
            <i data-lucide="${it.icon}"></i>
            <span>${it.label}</span>
          </button>
        `
        )
        .join('')}
      </nav>
    `;

    function positionNavPill(animateStretch = false) {
      const nav = document.getElementById('mobileBottomNav');
      const slider = document.getElementById('navPillSlider');
      if (!nav || !slider) return;
      const activeBtn = nav.querySelector('.mobile-nav-btn.active');
      if (!activeBtn) {
        slider.style.opacity = '0';
        return;
      }
      const padLeft = parseFloat(getComputedStyle(nav).paddingLeft) || 6;
      const x = activeBtn.offsetLeft - padLeft;
      slider.style.opacity = '1';
      slider.style.width = `${activeBtn.offsetWidth}px`;
      slider.style.transform = `translateX(${x}px)`;
      if (animateStretch) {
        slider.classList.remove('is-stretching');
        void slider.offsetWidth;
        slider.classList.add('is-stretching');
      }
    }

    renderView();
    requestAnimationFrame(() => positionNavPill(false));
    window.addEventListener('resize', () => positionNavPill(false));

    document.getElementById('mobileLogoutBtn')?.addEventListener('click', handleLogout);

    document.querySelectorAll('[data-toggle-theme]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextTheme = (state.theme || 'dark') === 'dark' ? 'light' : 'dark';
        applyTheme(nextTheme);
        document.querySelectorAll('.ios-switch[data-toggle-theme]').forEach((sw) => {
          sw.classList.toggle('on', nextTheme === 'dark');
        });
      });
    });

    const profPopover = document.getElementById('profilePopover');
    document.getElementById('mobileProfileBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      syncUnreadBadgesInPlace();
      profPopover?.classList.toggle('open');
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#mobileProfileMenu') && !e.target.closest('#profilePopover')) {
        profPopover?.classList.remove('open');
      }
    });

    document.querySelectorAll('[data-open-self-profile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        profPopover?.classList.remove('open');
        openProfileModal(state.user.id);
      });
    });

    document.getElementById('downloadApkBtn')?.addEventListener('click', (e) => {
      profPopover?.classList.remove('open');
      const apkUrl = 'https://profit-pe.pages.dev/downloads/PROFIT.apk';
      if (window.ProfitAndroid && typeof window.ProfitAndroid.downloadAndInstallApk === 'function') {
        e.preventDefault();
        showToast('Descargando PROFIT.apk', 'Se iniciará la instalación automáticamente.');
        window.ProfitAndroid.downloadAndInstallApk(apkUrl);
        return;
      }
      e.preventDefault();
      showToast('Descargando PROFIT.apk', 'Instálalo y recibirás actualizaciones automáticas.');
      const a = document.createElement('a');
      a.href = apkUrl;
      a.download = 'PROFIT.apk';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 400);
    });

    document.getElementById('installIosBtn')?.addEventListener('click', () => {
      profPopover?.classList.remove('open');
      if (window.ProfitUpdater) window.ProfitUpdater.showIosInstallModal();
    });

    document.querySelectorAll('[data-open-onboarding]').forEach((btn) => {
      btn.addEventListener('click', () => {
        profPopover?.classList.remove('open');
        if (!window.ProfitOnboarding) return;
        window.ProfitOnboarding.open(state.user, (res) => {
          if (res && res.plan) applyPersonalPlan(res);
          renderView();
        }, state.db.exercises, { mode: 'planner' });
      });
    });

    document.querySelectorAll('#mobileBottomNav [data-tab], #profilePopover [data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        profPopover?.classList.remove('open');
        const nextTab = btn.dataset.tab;
        if (!isCoachLike() && ['panel', 'clients', 'routines', 'alerts'].includes(nextTab)) {
          showToast('Acceso denegado', 'Solo el Coach tiene privilegios de administrador', true);
          return;
        }
        if (state.tab === nextTab) return;

        // Actualizar el estado activo y deslizar la píldora elástica SIN destruir la barra
        document.querySelectorAll('#mobileBottomNav .mobile-nav-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.tab === nextTab);
        });
        document.querySelectorAll('#profilePopover .profile-pop-item[data-tab]').forEach((b) => {
          b.classList.toggle('active', b.dataset.tab === nextTab);
        });
        positionNavPill(true);

        state.tab = nextTab;
        const roleRoutes = isCoachLike() ? ROUTES.coach : ROUTES.student;
        const targetHash = roleRoutes[nextTab] || (isCoachLike() ? '#/panel' : '#/mi-rutina');
        if (window.location.hash !== targetHash) {
          history.replaceState(null, '', targetHash);
        }
        renderView();
      });
    });
  }

  async function handleLogout() {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    window.scrollTo(0, 0);
    stopLiveSync();
    window.ProfitSequence.stopAll();
    try {
      if (window.ProfitAndroid && typeof window.ProfitAndroid.setAuthToken === 'function') {
        window.ProfitAndroid.setAuthToken('');
      }
    } catch (_) { }
    try {
      if (window.ProfitMusic && typeof window.ProfitMusic.clearLocalLibrary === 'function') {
        await window.ProfitMusic.clearLocalLibrary();
      }
      localStorage.removeItem('profit_music_owner_v1');
      if (window.ProfitChat && typeof window.ProfitChat.clearAll === 'function') {
        window.ProfitChat.clearAll();
      }
    } catch (_) { }
    await window.ProfitAPI.logout();
    const mount = document.getElementById('rootMount');
    if (mount) {
      mount.classList.remove('is-shell-entering');
      mount.classList.add('is-shell-exiting');
      await new Promise((resolve) => setTimeout(resolve, 185));
    }
    state.user = null;
    state.db = { users: [], exercises: [], routines: [], assignments: [], subscriptions: [], nutrition_today: [], notifications: [] };
    state.chatPeerId = null;
    state.coachChatOpen = false;
    state.expandedAlertStudentId = null;
    state.progressSubTab = 'summary';
    state.badgesFilter = 'all';
    state.badgesCat = 'Todos';
    state.foodQuery = '';
    state.foodCat = 'all';
    state.cardioRunning = false;
    state.cardioStartEpoch = null;
    state.cardioAccumulatedMs = 0;
    state.cardioMode = 'Exterior';
    state.onboardingPrompted = false;
    lastRenderedTab = null;
    window.location.hash = '#/inicio';
    renderWelcome();
    if (mount) {
      mount.classList.remove('is-shell-exiting');
      void mount.offsetWidth;
      mount.classList.add('is-shell-entering');
      setTimeout(() => mount.classList.remove('is-shell-entering'), 360);
    }
  }

  let lastRenderedTab = null;

  const CARDIO_STATE_KEY = 'profit_cardio_state_v1';

  function cardioStateKey() {
    return `${CARDIO_STATE_KEY}_${state.user?.id || 'guest'}`;
  }

  function saveCardioState() {
    if (!state.user?.id) return;
    localStorage.setItem(
      cardioStateKey(),
      JSON.stringify({
        running: Boolean(state.cardioRunning),
        startEpoch: state.cardioStartEpoch || null,
        accumulatedMs: state.cardioAccumulatedMs || 0,
        mode: state.cardioMode || 'Exterior'
      })
    );
  }

  function loadCardioState() {
    state.cardioRunning = false;
    state.cardioStartEpoch = null;
    state.cardioAccumulatedMs = 0;
    state.cardioMode = 'Exterior';
    if (!state.user?.id) return;
    try {
      const saved = JSON.parse(localStorage.getItem(cardioStateKey()) || 'null');
      if (saved) {
        state.cardioRunning = Boolean(saved.running);
        state.cardioStartEpoch = saved.startEpoch || null;
        state.cardioAccumulatedMs = Number(saved.accumulatedMs || 0);
        state.cardioMode = saved.mode || 'Exterior';
      }
    } catch (_) { }
  }

  function getCardioElapsedMs() {
    const base = state.cardioAccumulatedMs || 0;
    if (state.cardioRunning && state.cardioStartEpoch) {
      return base + Math.max(0, Date.now() - state.cardioStartEpoch);
    }
    return base;
  }

  function pushCardioNotification() {
    if (!state.cardioRunning || !('Notification' in window) || Notification.permission !== 'granted') return;
    const ms = getCardioElapsedMs();
    const sec = Math.floor(ms / 1000);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    try {
      new Notification('PROFIT · Cardio en curso', {
        body: `${state.cardioMode || 'Exterior'} · ${mm}:${ss} activo`,
        tag: 'profit-cardio-active',
        silent: true
      });
    } catch (_) { }
  }

  function syncMiniCardioPill() {
    const elapsed = getCardioElapsedMs();
    const shouldShow = state.user && state.tab !== 'cardio' && (state.cardioRunning || elapsed > 0);
    let pill = document.getElementById('miniCardioPill');

    if (!shouldShow) {
      if (pill && !pill.classList.contains('is-leaving')) {
        pill.classList.add('is-leaving');
        setTimeout(() => pill.remove(), 240);
      }
      return;
    }

    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'miniCardioPill';
      pill.className = 'mini-cardio-pill';
      pill.innerHTML = `
        <span class="status-dot ${state.cardioRunning ? 'dot-accent' : 'dot-warning'}" id="miniCardioDot"></span>
        <span class="font-mono-num fw-medium" id="miniCardioTime" style="font-size:13px;">00:00.00</span>
        <button type="button" class="mw-pill-btn" id="miniCardioToggle" style="min-width:26px;height:26px;padding:0;" aria-label="Pausar o reanudar">${state.cardioRunning ? '❚❚' : '▶'}</button>
      `;
      document.body.appendChild(pill);
      pill.addEventListener('click', (e) => {
        if (e.target.closest('#miniCardioToggle')) return;
        navigateTo('cardio');
      });
      pill.querySelector('#miniCardioToggle').addEventListener('click', (e) => {
        e.stopPropagation();
        toggleCardioRunning();
      });
    }
    const dot = document.getElementById('miniCardioDot');
    const tgl = document.getElementById('miniCardioToggle');
    if (dot) dot.className = `status-dot ${state.cardioRunning ? 'dot-accent' : 'dot-warning'}`;
    if (tgl) tgl.textContent = state.cardioRunning ? '❚❚' : '▶';
    const clk = document.getElementById('miniCardioTime');
    if (clk) {
      const totalSec = Math.floor(elapsed / 1000);
      const centi = Math.floor((elapsed % 1000) / 10);
      clk.textContent = `${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}.${String(centi).padStart(2, '0')}`;
    }
  }

  function ensureCardioLoop() {
    if (state.cardioRaf) return;
    const tick = () => {
      const ms = getCardioElapsedMs();
      const bigClk = document.getElementById('cardioClock');
      if (bigClk) bigClk.innerHTML = formatCardioClockHtml(ms);
      syncMiniCardioPill();
      if (state.cardioRunning) {
        state.cardioRaf = requestAnimationFrame(tick);
      } else {
        state.cardioRaf = null;
      }
    };
    state.cardioRaf = requestAnimationFrame(tick);
  }

  function toggleCardioRunning() {
    if (state.cardioRunning) {
      state.cardioAccumulatedMs = getCardioElapsedMs();
      state.cardioStartEpoch = null;
      state.cardioRunning = false;
      if (state.cardioRaf) {
        cancelAnimationFrame(state.cardioRaf);
        state.cardioRaf = null;
      }
    } else {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => { });
      }
      state.cardioStartEpoch = Date.now();
      state.cardioRunning = true;
      ensureCardioLoop();
    }
    saveCardioState();
    syncMiniCardioPill();
  }

  function applyPersonalPlan(res) {
    if (!res || !res.plan) return;
    if (res.envFilter) state.envFilter = res.envFilter;
    const rtId = `rt-personal-${state.user.id}`;
    const newRt = {
      id: rtId,
      title: res.plan.title,
      focus: res.plan.focus,
      home: !!res.plan.home,
      duration_min: res.plan.duration_min,
      difficulty: res.plan.difficulty,
      description: res.plan.description,
      target_muscles: res.plan.target_muscles || [],
      benefits: res.plan.benefits || [],
      exercises: res.plan.exercises || [],
      created_by: state.user.id
    };
    const existingIdx = state.db.routines.findIndex((r) => r.id === rtId);
    if (existingIdx >= 0) state.db.routines[existingIdx] = newRt;
    else state.db.routines.unshift(newRt);

    // Si es alumno, dejar su nueva rutina personalizada como activa para hoy
    if (state.user.role === 'student') {
      const asgId = `asg-personal-${state.user.id}`;
      const today = getTodayKey();
      const newAsg = {
        id: asgId,
        student_id: state.user.id,
        student_name: state.user.name,
        routine_id: rtId,
        routine_title: newRt.title,
        assigned_date: today,
        coach_note: newRt.description,
        status: 'pending',
        progress_pct: 0,
        completed_at: null
      };
      const aIdx = state.db.assignments.findIndex((a) => a.id === asgId);
      if (aIdx >= 0) state.db.assignments[aIdx] = newAsg;
      else state.db.assignments.unshift(newAsg);
    }

    try {
      const raw = localStorage.getItem('profit_gym_rbac_v7');
      if (raw) {
        const parsed = JSON.parse(raw);
        parsed.routines = state.db.routines;
        parsed.assignments = state.db.assignments;
        localStorage.setItem('profit_gym_rbac_v7', JSON.stringify(parsed));
      }
    } catch (_) { }

    showToast('Plan creado', `${newRt.title} · ${newRt.exercises.length} ejercicios`);
  }
  window.__profitApplyPlan = applyPersonalPlan;

  // Aplicar metas y filtro guardados del cuestionario inicial; abrirlo si es la primera vez
  if (window.ProfitOnboarding && state.user) {
    const ob = window.ProfitOnboarding.load(state.user.id);
    if (ob && ob.macros && window.GymMane && window.GymMane.GOALS) {
      Object.assign(window.GymMane.GOALS, ob.macros);
    }
    if (!window.ProfitOnboarding.isDone(state.user.id) && !state.onboardingPrompted) {
      state.onboardingPrompted = true;
      window.ProfitOnboarding.open(state.user, (res) => {
        if (res && res.plan) applyPersonalPlan(res);
        renderView();
      }, state.db.exercises, { mode: 'onboarding', immediate: true });
    }
  }

  function renderView() {
    const container = document.getElementById('appView');
    if (!container) return;
    const isRouteChange = lastRenderedTab !== state.tab;
    lastRenderedTab = state.tab;
    container.classList.remove('view-exit');
    container.classList.remove('is-navigating');
    if (isRouteChange) window.scrollTo(0, 0);
    window.ProfitSequence.stopAll();

    if (isCoachLike()) {
      if (state.tab === 'panel') container.innerHTML = renderCoachPanel();
      else if (state.tab === 'clients') container.innerHTML = renderClients();
      else if (state.tab === 'routines') container.innerHTML = renderRoutines();
      else if (state.tab === 'anatomy') container.innerHTML = renderAnatomyView();
      else if (state.tab === 'nutrition') container.innerHTML = renderNutritionView();
      else if (state.tab === 'recovery') { state.anatomyTab = 'recovery'; container.innerHTML = renderAnatomyView(); }
      else if (state.tab === 'badges') container.innerHTML = renderBadgesView();
      else if (state.tab === 'cardio') container.innerHTML = renderCardioView();
      else if (state.tab === 'tools') container.innerHTML = renderToolsView();
      else if (state.tab === 'messages') container.innerHTML = renderMessagesView();
      else if (state.tab === 'music' && window.ProfitMusic) container.innerHTML = window.ProfitMusic.renderView();
      else if (state.tab === 'alerts') container.innerHTML = renderAlerts();
    } else {
      const mySub = (state.db.subscriptions || []).find((s) => s.student_id === state.user.id) || null;
      const isSuspended = !!(mySub && getSubInfo(mySub).status === 'expired');
      if (isSuspended && state.tab !== 'messages') {
        container.innerHTML = renderSuspendedScreen(mySub);
      } else if (state.tab === 'today') container.innerHTML = renderStudentToday();
      else if (state.tab === 'library') {
        const libMode = state.studentLibMode === 'gifs' ? 'gifs' : '3d';
        container.innerHTML = `
          <div class="view-enter">
            <div class="hero-glass-banner hb-library mb-4">
              <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
                <div>
                  <h1 class="page-title">Ejercicios</h1>
                  <p class="page-subtitle mb-0">Ejercicios guiados y catálogo completo en movimiento</p>
                </div>
                <div class="ios-segmented banner-seg" id="studentLibSeg" data-pos="${libMode === 'gifs' ? '1' : '0'}" style="min-width:256px;height:38px;">
                  <span class="ios-seg-thumb"></span>
                  <button type="button" class="ios-seg-btn ${libMode === '3d' ? 'active' : ''}" data-slib-mode="3d">Guiados (${state.db.exercises.length})</button>
                  <button type="button" class="ios-seg-btn ${libMode === 'gifs' ? 'active' : ''}" data-slib-mode="gifs">Catálogo (1323)</button>
                </div>
              </div>
            </div>
            <div id="studentLibContent" class="routines-animate">${libMode === '3d' ? renderExerciseGrid() : ''}</div>
          </div>
        `;
        if (libMode === 'gifs' && window.ProfitRepDB) {
          window.ProfitRepDB.mount(document.getElementById('studentLibContent'), state.user.id, exerciseModal);
        }
      } else if (state.tab === 'anatomy') container.innerHTML = renderAnatomyView();
      else if (state.tab === 'nutrition') container.innerHTML = renderNutritionView();
      else if (state.tab === 'recovery') { state.anatomyTab = 'recovery'; container.innerHTML = renderAnatomyView(); }
      else if (state.tab === 'badges') container.innerHTML = renderBadgesView();
      else if (state.tab === 'cardio') container.innerHTML = renderCardioView();
      else if (state.tab === 'messages') container.innerHTML = renderMessagesView();
      else if (state.tab === 'music' && window.ProfitMusic) container.innerHTML = window.ProfitMusic.renderView();
      else if (state.tab === 'tools') container.innerHTML = renderToolsView();
    }

    window.__profitOnMusicTab = state.tab === 'music';
    if (window.ProfitMusic) {
      window.ProfitMusic.setOpenTabHandler(() => {
        state.tab = 'music';
        history.replaceState(null, '', '#/musica');
        renderAppShell();
      });
      if (state.tab === 'music') window.ProfitMusic.bindView(() => renderView());
      window.ProfitMusic.updateMiniPill();
      if (window.ProfitMusic.syncHostLayout) window.ProfitMusic.syncHostLayout();
    }

    if (window.lucide) window.lucide.createIcons();
    window.ProfitSequence.startAll(1350);
    bindViewEvents();
    syncMiniCardioPill();
    if (state.cardioRunning) ensureCardioLoop();
  }

  // ---- COACH: Panel ----
  function localTodayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function getFilteredPanelAssignments() {
    const today = localTodayIso();
    const q = String(state.panelSearch || '').trim().toLowerCase();
    return state.db.assignments
      .filter((a) => {
        if (state.panelFilter === 'today') return a.assigned_date === today;
        if (state.panelFilter === 'pending') return a.status !== 'completed';
        if (state.panelFilter === 'completed') return a.status === 'completed';
        return true;
      })
      .filter((a) => {
        if (!q) return true;
        const stName = String(a.student_name || state.db.users.find((u) => u.id === a.student_id)?.name || '').toLowerCase();
        const rtTitle = String(a.routine_title || state.db.routines.find((r) => r.id === a.routine_id)?.title || '').toLowerCase();
        return stName.includes(q) || rtTitle.includes(q);
      });
  }

  const PANEL_PAGE_SIZE = 5;

  function renderPagerHtml(id, page, total) {
    const totalPages = Math.max(1, Math.ceil(total / PANEL_PAGE_SIZE));
    const safePage = Math.min(Math.max(1, page), totalPages);
    if (total <= PANEL_PAGE_SIZE) return '';
    const start = (safePage - 1) * PANEL_PAGE_SIZE + 1;
    const end = Math.min(total, safePage * PANEL_PAGE_SIZE);
    return `
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-3 pt-2 border-top" id="${id}" style="border-color:var(--glass-border)!important;">
        <span class="text-muted-c font-mono-num" style="font-size:11.5px;">Mostrando ${start}–${end} de ${total}</span>
        <div class="d-inline-flex gap-1">
          <button type="button" class="panel-filter-pill" data-pager-target="${id}" data-pager-dir="-1" ${safePage <= 1 ? 'disabled style="opacity:0.4;pointer-events:none;"' : ''}>Anterior</button>
          <span class="quiet-chip font-mono-num">${safePage}/${totalPages}</span>
          <button type="button" class="panel-filter-pill" data-pager-target="${id}" data-pager-dir="1" ${safePage >= totalPages ? 'disabled style="opacity:0.4;pointer-events:none;"' : ''}>Siguiente</button>
        </div>
      </div>`;
  }

  function renderPanelAssignmentRows(list) {
    if (!list.length) {
      return `
        <tr>
          <td colspan="5" class="text-center py-4">
            <div class="text-muted-c mb-2" style="font-size:13px;">No hay rutinas que coincidan con este filtro.</div>
            <button type="button" class="btn-glass-secondary btn-sm" id="panelEmptyAssignBtn">
              <i data-lucide="send" style="width:14px;height:14px;"></i>Asignar rutina
            </button>
          </td>
        </tr>
      `;
    }
    const totalPages = Math.max(1, Math.ceil(list.length / PANEL_PAGE_SIZE));
    state.panelPage = Math.min(Math.max(1, state.panelPage || 1), totalPages);
    const startIdx = (state.panelPage - 1) * PANEL_PAGE_SIZE;
    return list
      .slice(startIdx, startIdx + PANEL_PAGE_SIZE)
      .map((a) => {
        const studentObj = state.db.users.find((u) => u.id === a.student_id);
        const studentName = a.student_name || studentObj?.name || 'Alumno';
        const routineTitle = a.routine_title || state.db.routines.find((r) => r.id === a.routine_id)?.title || 'Rutina';
        const pct = Number(a.progress_pct) || (a.status === 'completed' ? 100 : 0);
        return `
          <tr class="panel-row">
            <td class="panel-cell-head">
              <button type="button" class="btn p-0 border-0 bg-transparent text-start d-flex align-items-center gap-2 min-w-0" style="color:var(--text-primary);cursor:pointer;" data-open-360="${escapeHtml(studentObj?.id || a.student_id)}" data-s360-tab="rutinas">
                <img src="${userAvatarSrc(studentObj)}" alt="" class="panel-row-avatar" />
                <span class="fw-medium text-truncate">${escapeHtml(studentName)}</span>
              </button>
            </td>
            <td data-label="Rutina" class="text-secondary-c text-truncate" style="max-width:200px;">${escapeHtml(routineTitle)}</td>
            <td data-label="Progreso">
              <div class="d-flex align-items-center justify-content-end gap-2">
                <div class="glass-progress flex-grow-1" style="max-width: 84px;">
                  <div class="glass-progress-bar ${a.status === 'completed' ? 'done' : ''}" style="width:${pct}%;"></div>
                </div>
                <span class="font-mono-num text-muted-c" style="font-size:12px;width:32px;text-align:right;">${pct}%</span>
              </div>
            </td>
            <td data-label="Estado" class="text-end text-nowrap">
              ${a.status === 'completed'
            ? `<span class="quiet-chip quiet-chip-positive"><span class="status-dot dot-positive"></span>Lista${a.completed_at ? ` · ${escapeHtml(formatShortDateTime(a.completed_at))}` : ''}</span>`
            : `<span class="quiet-chip quiet-chip-warning"><span class="status-dot dot-warning"></span>Pendiente</span>`
          }
            </td>
            <td class="panel-cell-actions text-end text-nowrap">
              <div class="d-inline-flex align-items-center gap-1">
                ${a.student_id
            ? `<button type="button" class="panel-row-action" data-panel-chat="${escapeHtml(a.student_id)}" aria-label="Abrir chat con ${escapeHtml(studentName)}">
                        <i data-lucide="message-square" style="width:14px;height:14px;"></i>
                      </button>
                      <button type="button" class="panel-row-action" data-quick-assign="${escapeHtml(a.student_id)}" aria-label="Asignar nueva rutina a ${escapeHtml(studentName)}">
                        <i data-lucide="send" style="width:14px;height:14px;"></i>
                      </button>`
            : ''
          }
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  // ---- Suscripciones / Matrículas helpers ----
  function addDaysToIso(isoDate, days) {
    const d = new Date(`${String(isoDate).slice(0, 10)}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) return localTodayIso();
    d.setUTCDate(d.getUTCDate() + Number(days || 0));
    return d.toISOString().slice(0, 10);
  }

  function diffDaysFromToday(isoDate) {
    if (!isoDate) return null;
    const a = new Date(`${localTodayIso()}T00:00:00Z`).getTime();
    const b = new Date(`${String(isoDate).slice(0, 10)}T00:00:00Z`).getTime();
    if (Number.isNaN(a) || Number.isNaN(b)) return null;
    return Math.round((b - a) / 86400000);
  }

  function formatShortDateOnly(isoDate) {
    if (!isoDate) return '—';
    const d = new Date(`${String(isoDate).slice(0, 10)}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) return String(isoDate);
    return d.toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('.', '');
  }

  function getSubInfo(sub) {
    if (!sub || !sub.end_date) {
      return { status: 'none', label: 'Sin matrícula', chipClass: '', dotClass: '', daysLeft: null, text: 'Sin fecha' };
    }
    const days = diffDaysFromToday(sub.end_date);
    if (days === null) {
      return { status: 'none', label: 'Sin matrícula', chipClass: '', dotClass: '', daysLeft: null, text: '—' };
    }
    if (days < 0) {
      const abs = Math.abs(days);
      return {
        status: 'expired',
        label: 'Suspendida',
        chipClass: 'quiet-chip-danger',
        dotClass: 'dot-danger',
        daysLeft: days,
        text: `Venció hace ${abs} ${abs === 1 ? 'día' : 'días'}`
      };
    }
    if (days <= 10) {
      return {
        status: 'expiring',
        label: days === 0 ? 'Vence hoy' : 'Por vencer',
        chipClass: 'quiet-chip-warning',
        dotClass: 'dot-warning',
        daysLeft: days,
        text: days === 0 ? 'Vence hoy' : `En ${days} ${days === 1 ? 'día' : 'días'}`
      };
    }
    return {
      status: 'active',
      label: 'Activa',
      chipClass: 'quiet-chip-positive',
      dotClass: 'dot-positive',
      daysLeft: days,
      text: `En ${days} días`
    };
  }

  function buildStudentSubRows(filterKey) {
    const st = students();
    const subMap = new Map((state.db.subscriptions || []).map((s) => [s.student_id, s]));
    const rows = st
      .map((u) => {
        const sub = subMap.get(u.id) || null;
        return { student: u, sub, info: getSubInfo(sub) };
      })
      .filter((item) => filterKey === 'all' || item.info.status === filterKey)
      .sort((a, b) => {
        const order = { expired: 0, expiring: 1, active: 2, none: 3 };
        if (order[a.info.status] !== order[b.info.status]) return order[a.info.status] - order[b.info.status];
        return String(a.sub?.end_date || '9999').localeCompare(String(b.sub?.end_date || '9999'));
      });

    if (!rows.length) {
      return `
        <tr>
          <td colspan="6" class="text-center py-4 text-muted-c" style="font-size:13px;">
            No hay alumnos en este estado de matrícula.
          </td>
        </tr>`;
    }

    const totalSubPages = Math.max(1, Math.ceil(rows.length / PANEL_PAGE_SIZE));
    state.subPage = Math.min(Math.max(1, state.subPage || 1), totalSubPages);
    const subStart = (state.subPage - 1) * PANEL_PAGE_SIZE;

    return rows
      .slice(subStart, subStart + PANEL_PAGE_SIZE)
      .map(({ student, sub, info }) => {
        const sent10 = sub && sub.end_date && sub.notified_10d_for === sub.end_date;
        const sent3 = sub && sub.end_date && sub.notified_3d_for === sub.end_date;
        const amtText = sub && Number(sub.amount) > 0 ? ` · S/ ${Number(sub.amount).toFixed(2)}` : '';
        const coachObj = state.db.users.find((u) => u.role === 'coach') || state.user;
        const yapeNum = String(coachObj?.phone || '').trim();
        const stuDigits = String(student.phone || '').replace(/\D+/g, '');
        let waRemindUrl = '';
        if (sub && stuDigits) {
          const firstName = String(student.name || 'Alumno').split(/\s+/)[0];
          const planLbl = sub.plan_name || 'Mensual';
          const amtLine = Number(sub.amount) > 0 ? ` (S/ ${Number(sub.amount).toFixed(2)})` : '';
          const endLbl = formatShortDateOnly(sub.end_date);
          const yapeLine = yapeNum ? ` Puedes renovar por Yape al ${yapeNum} y enviarme la captura.` : ' Puedes renovar por Yape y enviarme la captura.';
          const msg =
            info.status === 'expired'
              ? `Hola ${firstName}, tu matrícula de PROFIT (${planLbl}${amtLine}) venció el ${endLbl} y tu cuenta se encuentra suspendida temporalmente.${yapeLine}`
              : `Hola ${firstName}, te recuerdo que tu matrícula de PROFIT (${planLbl}${amtLine}) vence el ${endLbl} (${info.text}).${yapeLine}`;
          waRemindUrl = waUrl(student.phone, msg);
        }
        return `
          <tr class="panel-row">
            <td class="panel-cell-head">
              <button type="button" class="btn p-0 border-0 bg-transparent text-start d-flex align-items-center gap-2 min-w-0" style="color:var(--text-primary);cursor:pointer;" data-open-360="${escapeHtml(student.id)}" data-s360-tab="resumen">
                <img src="${userAvatarSrc(student)}" alt="" class="panel-row-avatar" />
                <span class="fw-medium text-truncate">${escapeHtml(student.name)}</span>
              </button>
            </td>
            <td data-label="Plan" class="text-secondary-c text-nowrap" style="font-size:12.5px;">
              ${sub ? `${escapeHtml(sub.plan_name || 'Mensual')}<span class="text-muted-c font-mono-num">${escapeHtml(amtText)}</span>` : '<span class="text-muted-c">—</span>'}
            </td>
            <td data-label="Pago" class="text-secondary-c text-nowrap font-mono-num" style="font-size:12px;">
              ${sub ? `${escapeHtml(formatShortDateOnly(sub.paid_date || sub.start_date))}` : '<span class="text-muted-c">—</span>'}
            </td>
            <td data-label="Vencimiento" class="text-nowrap">
              ${sub
            ? `<div class="font-mono-num" style="font-size:12.5px;">${escapeHtml(formatShortDateOnly(sub.end_date))}</div>
                     <div class="text-muted-c" style="font-size:11px;">${escapeHtml(info.text)}</div>`
            : '<span class="text-muted-c">—</span>'
          }
            </td>
            <td data-label="Estado" class="text-nowrap">
              <div class="d-flex flex-column align-items-start gap-1">
                <span class="quiet-chip ${info.chipClass}">
                  ${info.dotClass ? `<span class="status-dot ${info.dotClass}"></span>` : ''}${escapeHtml(info.label)}
                </span>
                ${sub
            ? `<div class="d-inline-flex gap-1">
                         <span class="sub-remind-chip ${sent10 ? 'is-sent' : ''}">10d ${sent10 ? '✓' : '·'}</span>
                         <span class="sub-remind-chip ${sent3 ? 'is-sent' : ''}">3d ${sent3 ? '✓' : '·'}</span>
                       </div>`
            : ''
          }
              </div>
            </td>
            <td class="panel-cell-actions text-end text-nowrap">
              <div class="d-inline-flex align-items-center gap-1">
                ${sub
            ? `<button type="button" class="sub-row-btn" data-sub-renew="${escapeHtml(student.id)}">
                         <i data-lucide="refresh-cw" style="width:12px;height:12px;"></i>Renovar
                       </button>
                       ${waRemindUrl
              ? `<a href="${waRemindUrl}" target="_blank" rel="noopener" class="panel-row-action sub-wa-btn" aria-label="Recordar por WhatsApp a ${escapeHtml(student.name)}">
                                <i data-lucide="message-circle" style="width:14px;height:14px;"></i>
                              </a>`
              : `<button type="button" class="panel-row-action sub-wa-btn" data-sub-wa-missing="${escapeHtml(student.name)}" aria-label="Recordar por WhatsApp a ${escapeHtml(student.name)}">
                                <i data-lucide="message-circle" style="width:14px;height:14px;"></i>
                              </button>`
            }`
            : ''
          }
                <button type="button" class="panel-row-action" data-sub-edit="${escapeHtml(student.id)}" aria-label="${sub ? 'Editar' : 'Matricular'} a ${escapeHtml(student.name)}">
                  <i data-lucide="${sub ? 'pencil' : 'calendar-plus'}" style="width:14px;height:14px;"></i>
                </button>
              </div>
            </td>
          </tr>`;
      })
      .join('');
  }

  function renderSuspendedScreen(sub) {
    const info = getSubInfo(sub);
    const coach = state.db.users.find((u) => u.role === 'coach') || null;
    const rawPhone = String(coach?.phone || '').trim();
    const yapeDisplay = rawPhone || 'Solicita el número a tu coach';
    const waLink = waUrl(rawPhone);
    const amtText = sub && Number(sub.amount) > 0 ? `S/ ${Number(sub.amount).toFixed(2)}` : 'Según tu plan';
    const planText = sub?.plan_name || 'Mensual';

    return `
      <div class="view-enter d-flex align-items-center justify-content-center py-4">
        <div class="glass-card suspended-card p-4 p-md-5 text-center w-100" style="max-width:480px;">
          <div class="suspended-icon-wrap mx-auto mb-3">
            <i data-lucide="lock" style="width:24px;height:24px;"></i>
          </div>
          <span class="quiet-chip quiet-chip-danger mb-2">
            <span class="status-dot dot-danger"></span>Cuenta suspendida
          </span>
          <h1 class="fs-4 fw-semibold mt-2 mb-1">Tu suscripción venció</h1>
          <p class="text-secondary-c mb-4" style="font-size:13.5px;">
            Tu matrícula <strong>${escapeHtml(planText)}</strong> venció el <strong>${escapeHtml(formatShortDateOnly(sub.end_date))}</strong> (${escapeHtml(info.text)}).
            Renueva tu pago por <strong>Yape</strong> para reactivar tu acceso al instante.
          </p>

          <div class="glass-subcard p-3 text-start mb-4">
            <div class="d-flex align-items-center justify-content-between gap-2 mb-2">
              <span class="yape-badge">YAPE</span>
              <span class="font-mono-num fw-semibold" style="font-size:15px;">${escapeHtml(amtText)}</span>
            </div>
            <div class="text-muted-c" style="font-size:11.5px;">Titular: ${escapeHtml(coach?.name || 'Tu entrenador')}</div>
            <div class="d-flex align-items-center justify-content-between gap-2 mt-2">
              <span class="font-mono-num fw-semibold" style="font-size:17px;" id="yapeNumberDisplay">${escapeHtml(yapeDisplay)}</span>
              ${rawPhone
        ? `<button type="button" class="sub-row-btn" id="copyYapeBtn" data-yape-num="${escapeHtml(rawPhone)}">
                       <i data-lucide="copy" style="width:13px;height:13px;"></i>Copiar
                     </button>`
        : ''
      }
            </div>
          </div>

          <div class="d-grid gap-2">
            <button type="button" class="btn-glass-accent justify-content-center py-2" id="notifyYapePaidBtn" data-yape-plan="${escapeHtml(planText)}" data-yape-amount="${escapeHtml(amtText)}">
              <i data-lucide="check-circle-2" style="width:16px;height:16px;"></i>Ya pagué por Yape
            </button>
            <div class="d-flex gap-2">
              <button type="button" class="btn-glass-secondary flex-grow-1 justify-content-center" data-inline-tab="messages">
                <i data-lucide="message-square" style="width:15px;height:15px;"></i>Enviar comprobante
              </button>
              ${waLink
        ? `<a href="${waLink}" target="_blank" rel="noopener" class="btn-glass-secondary flex-grow-1 justify-content-center text-decoration-none">
                       <i data-lucide="external-link" style="width:15px;height:15px;"></i>WhatsApp
                     </a>`
        : ''
      }
            </div>
          </div>
          <div class="text-muted-c mt-3" style="font-size:11.5px;">
            Cuando tu coach confirme el pago, tu cuenta se desbloqueará automáticamente.
          </div>
        </div>
      </div>
    `;
  }

  function renderSubscriptionsCard() {
    const st = students();
    const subMap = new Map((state.db.subscriptions || []).map((s) => [s.student_id, s]));
    const counts = { all: st.length, active: 0, expiring: 0, expired: 0, none: 0 };
    st.forEach((u) => {
      const info = getSubInfo(subMap.get(u.id) || null);
      counts[info.status] = (counts[info.status] || 0) + 1;
    });
    const filters = [
      { key: 'all', label: 'Todos', count: counts.all },
      { key: 'active', label: 'Activas', count: counts.active },
      { key: 'expiring', label: 'Por vencer', count: counts.expiring },
      { key: 'expired', label: 'Suspendidas', count: counts.expired },
      { key: 'none', label: 'Sin matrícula', count: counts.none }
    ];
    return `
      <div class="glass-card p-3 p-md-4 mt-3" id="panelSubscriptionsSection">
        <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
          <div>
            <h2 class="fs-6 fw-medium m-0">Suscripciones y matrículas</h2>
            <div class="text-muted-c" style="font-size:12px;">Avisos automáticos al alumno 10 días y 3 días antes del vencimiento</div>
          </div>
          <button type="button" class="btn-glass-accent btn-sm px-3" id="openSubModalBtn">
            <i data-lucide="calendar-plus" style="width:14px;height:14px;"></i>Matricular alumno
          </button>
        </div>
        <div class="d-flex flex-wrap gap-1 mb-3">
          ${filters
        .map(
          (f) => `
            <button type="button" class="panel-filter-pill ${state.subFilter === f.key ? 'is-active' : ''}" data-sub-filter="${f.key}">
              <span>${f.label}</span>
              <span class="panel-filter-count font-mono-num">${f.count}</span>
            </button>`
        )
        .join('')}
        </div>
        <div class="table-responsive">
          <table class="glass-table align-middle panel-responsive-table">
            <thead>
              <tr>
                <th>Alumno</th>
                <th>Plan</th>
                <th>Pago</th>
                <th>Vencimiento</th>
                <th>Estado / Avisos</th>
                <th class="text-end" style="width:128px;">Acción</th>
              </tr>
            </thead>
            <tbody id="panelSubsTbody">
              ${buildStudentSubRows(state.subFilter)}
            </tbody>
          </table>
        </div>
        <div id="panelSubsPagerWrap">${renderPagerHtml('panelSubsPager', state.subPage, students().filter((u) => state.subFilter === 'all' || getSubInfo((state.db.subscriptions || []).find((s) => s.student_id === u.id) || null).status === state.subFilter).length)}</div>
      </div>`;
  }

  const SUB_PLAN_OPTIONS = [
    { value: 'Mensual|30', label: 'Mensual (30 días)' },
    { value: 'Trimestral|90', label: 'Trimestral (90 días)' },
    { value: 'Semestral|180', label: 'Semestral (180 días)' },
    { value: 'Anual|365', label: 'Anual (365 días)' },
    { value: 'Personalizado|0', label: 'Personalizado' }
  ];

  function openSubscriptionModal(studentId = null) {
    const st = students();
    const targetId = studentId || st[0]?.id || '';
    if (window.ProfitUI) {
      window.ProfitUI.renderSelect(document.getElementById('subStudentMount'), {
        id: 'subStudentSelect',
        value: targetId,
        options: st.map((u) => ({ value: u.id, label: u.name, sub: u.email }))
      });
    }
    populateSubModalFields(targetId);
    subscriptionModal?.show();
    if (window.lucide) window.lucide.createIcons();
  }

  function populateSubModalFields(studentId) {
    const sub = (state.db.subscriptions || []).find((s) => s.student_id === studentId) || null;
    const today = localTodayIso();
    const amtEl = document.getElementById('subAmount');
    const notesEl = document.getElementById('subNotes');
    const delBtn = document.getElementById('subDeleteBtn');
    const titleEl = document.getElementById('subModalTitle');

    let planVal = 'Mensual|30';
    let paidVal = today;
    let startVal = today;
    let endVal = addDaysToIso(today, 30);

    if (sub) {
      if (titleEl) titleEl.textContent = 'Editar matrícula';
      const match = SUB_PLAN_OPTIONS.find((o) => o.value.startsWith(`${sub.plan_name}|`));
      planVal = match ? match.value : 'Personalizado|0';
      amtEl.value = sub.amount ? String(sub.amount) : '';
      paidVal = sub.paid_date || sub.start_date || today;
      startVal = sub.start_date || today;
      endVal = sub.end_date || addDaysToIso(startVal, 30);
      notesEl.value = sub.notes || '';
      if (delBtn) delBtn.style.display = '';
    } else {
      if (titleEl) titleEl.textContent = 'Nueva matrícula';
      amtEl.value = '';
      notesEl.value = '';
      if (delBtn) delBtn.style.display = 'none';
    }

    if (window.ProfitUI) {
      window.ProfitUI.renderSelect(document.getElementById('subPlanMount'), {
        id: 'subPlanSelect',
        value: planVal,
        options: SUB_PLAN_OPTIONS
      });
      window.ProfitUI.renderDatePicker(document.getElementById('subPaidDateMount'), {
        id: 'subPaidDate',
        value: paidVal
      });
      window.ProfitUI.renderDatePicker(document.getElementById('subStartDateMount'), {
        id: 'subStartDate',
        value: startVal
      });
      window.ProfitUI.renderDatePicker(document.getElementById('subEndDateMount'), {
        id: 'subEndDate',
        value: endVal
      });
    }
  }

  function syncMyNutritionToCoach() {
    if (!state.user || state.user.role !== 'student' || !window.ProfitAPI?.syncNutritionToday || !window.GymMane) return;
    const log = window.GymMane.getLog(state.user.id);
    const t = window.GymMane.totals(log);
    const waterMl = getTodayWaterMl(state.user.id);
    const meals = (log || []).slice(0, 40).map((it) => ({
      name: String(it.name || 'Comida').slice(0, 80),
      k: Math.round(Number(it.k || 0)),
      p: Math.round(Number(it.p || 0)),
      c: Math.round(Number(it.c || 0)),
      f: Math.round(Number(it.f || 0)),
      time: it.ts ? new Date(it.ts).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) : ''
    }));
    window.ProfitAPI.syncNutritionToday({
      kcal: t.k || 0,
      protein_g: t.p || 0,
      carbs_g: t.c || 0,
      fat_g: t.f || 0,
      water_ml: waterMl || 0,
      foods_count: log.length || 0,
      meals
    }).catch(() => { });
  }

  let s360ModalEl = null;
  let s360ModalInst = null;
  let s360State = { data: null, tab: 'resumen' };

  function ensureS360Modal() {
    if (s360ModalEl) return s360ModalEl;
    const el = document.createElement('div');
    el.className = 'modal fade modal-glass';
    el.id = 'student360Modal';
    el.tabIndex = -1;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `
      <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header border-bottom" style="border-color:var(--glass-border)!important;">
            <div class="d-flex align-items-center gap-2 min-w-0">
              <img id="s360Avatar" src="" alt="" style="width:38px;height:38px;border-radius:11px;object-fit:cover;border:1px solid var(--glass-border-strong);flex-shrink:0;" />
              <div class="min-w-0">
                <h5 class="modal-title fw-semibold text-truncate m-0" id="s360Title" style="font-size:15.5px;">Seguimiento 360°</h5>
                <div class="text-muted-c text-truncate" id="s360Subtitle" style="font-size:11.5px;"></div>
              </div>
            </div>
            <button type="button" class="modal-close-btn flex-shrink-0" data-bs-dismiss="modal" aria-label="Cerrar">
              <i data-lucide="x" style="width:16px;height:16px;"></i>
            </button>
          </div>
          <div class="modal-body p-3 p-md-4" id="s360Body">
            <div class="text-center py-4 text-muted-c">Cargando seguimiento...</div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(el);
    s360ModalEl = el;
    if (s360ModalEl && window.lucide) window.lucide.createIcons({ nodes: [s360ModalEl] });
    if (window.bootstrap?.Modal) s360ModalInst = new window.bootstrap.Modal(el);
    return el;
  }

  function renderS360TabContent() {
    const body = document.getElementById('s360Body');
    const data = s360State.data;
    if (!body || !data) return;
    const { student, summary, assignments, nutrition_7d, recovery_logs } = data;
    const tab = s360State.tab || 'resumen';
    const routineMap = new Map((state.db.routines || []).map((r) => [r.id, r]));
    const exMap = new Map((state.db.exercises || []).map((e) => [e.id, e]));
    const todayNut = (nutrition_7d || []).find((n) => n.date === summary.today) || null;
    const kPct = Math.min(100, Math.round((summary.kcal_today / Math.max(1, summary.goal_kcal)) * 100));
    const pPct = Math.min(100, Math.round((summary.protein_today / Math.max(1, summary.goal_protein_g)) * 100));
    const wL = (Number(summary.water_today || 0) / 1000).toFixed(1);

    const tabsHtml = `
      <div class="s360-tabs mb-3">
        ${[
        { id: 'resumen', lbl: 'Resumen' },
        { id: 'rutinas', lbl: `Rutinas (${assignments.length})` },
        { id: 'ejercicios', lbl: 'Ejercicios' },
        { id: 'nutricion', lbl: 'Nutrición' },
        { id: 'recuperacion', lbl: `Recuperación (${recovery_logs.length})` }
      ].map((t) => `<button type="button" class="s360-tab-btn ${tab === t.id ? 'active' : ''}" data-s360-tab="${t.id}">${t.lbl}</button>`).join('')}
      </div>`;

    let panelHtml = '';
    if (tab === 'resumen') {
      panelHtml = `
        <div class="row g-2 mb-3">
          <div class="col-6 col-md-3">
            <div class="glass-subcard p-3 h-100">
              <div class="text-muted-c" style="font-size:11px;">Cumplimiento</div>
              <div class="font-mono-num fw-semibold mt-1" style="font-size:20px;color:var(--accent);">${summary.completion_pct}%</div>
              <div class="text-muted-c font-mono-num" style="font-size:10.5px;">${summary.completed_count}/${summary.total_assigned} listas</div>
            </div>
          </div>
          <div class="col-6 col-md-3">
            <div class="glass-subcard p-3 h-100">
              <div class="text-muted-c" style="font-size:11px;">Kcal hoy</div>
              <div class="font-mono-num fw-semibold mt-1" style="font-size:20px;">${summary.kcal_today}</div>
              <div class="text-muted-c font-mono-num" style="font-size:10.5px;">Meta ${summary.goal_kcal}</div>
            </div>
          </div>
          <div class="col-6 col-md-3">
            <div class="glass-subcard p-3 h-100">
              <div class="text-muted-c" style="font-size:11px;">Proteína hoy</div>
              <div class="font-mono-num fw-semibold mt-1" style="font-size:20px;color:var(--positive);">${summary.protein_today}g</div>
              <div class="text-muted-c font-mono-num" style="font-size:10.5px;">Meta ${summary.goal_protein_g}g</div>
            </div>
          </div>
          <div class="col-6 col-md-3">
            <div class="glass-subcard p-3 h-100">
              <div class="text-muted-c" style="font-size:11px;">Recuperación 7d</div>
              <div class="font-mono-num fw-semibold mt-1" style="font-size:20px;">${summary.recovery_7d}</div>
              <div class="text-muted-c font-mono-num" style="font-size:10.5px;">Hoy: ${summary.recovery_today} · Agua ${wL}L</div>
            </div>
          </div>
        </div>
        <div class="glass-subcard p-3 mb-3">
          <div class="d-flex justify-content-between align-items-center mb-2">
            <span class="fw-medium" style="font-size:13px;">Estado nutricional de hoy</span>
            <span class="text-muted-c font-mono-num" style="font-size:11px;">Prom. 7d: ${summary.avg_kcal_7d} kcal · ${summary.avg_protein_7d}g P</span>
          </div>
          <div class="d-flex justify-content-between font-mono-num" style="font-size:11px;"><span>Calorías</span><span>${summary.kcal_today} / ${summary.goal_kcal} kcal</span></div>
          <div class="glass-progress mt-1 mb-2" style="height:6px;"><div class="glass-progress-bar ${kPct >= 100 ? 'done' : ''}" style="width:${kPct}%;"></div></div>
          <div class="d-flex justify-content-between font-mono-num" style="font-size:11px;"><span>Proteína</span><span>${summary.protein_today} / ${summary.goal_protein_g} g</span></div>
          <div class="glass-progress mt-1" style="height:6px;"><div class="glass-progress-bar ${pPct >= 100 ? 'done' : ''}" style="width:${pPct}%;background:var(--positive);"></div></div>
        </div>
        <div class="d-flex flex-wrap gap-2">
          <button type="button" class="btn-glass-accent px-3" style="height:36px;font-size:12.5px;" data-s360-action="assign">Asignar rutina</button>
          <button type="button" class="btn-glass-secondary px-3" style="height:36px;font-size:12.5px;" data-s360-action="chat">Abrir chat</button>
          <button type="button" class="btn-glass-secondary px-3" style="height:36px;font-size:12.5px;" data-s360-action="goals">Editar metas</button>
          ${student.phone ? `<a href="${waUrl(student.phone)}" target="_blank" rel="noopener" class="btn-glass-secondary px-3 d-inline-flex align-items-center text-decoration-none" style="height:36px;font-size:12.5px;">WhatsApp</a>` : ''}
        </div>`;
    } else if (tab === 'rutinas') {
      panelHtml = assignments.length
        ? `<div class="d-flex flex-column gap-2">${assignments.map((a) => {
          const rt = routineMap.get(a.routine_id);
          const rName = rt?.name || a.routine_id || 'Rutina';
          const done = a.status === 'completed';
          const pct = done ? 100 : Math.min(99, Math.round(Number(a.progress?.percent || 0)));
          return `
              <div class="glass-subcard p-3">
                <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                  <span class="fw-medium" style="font-size:13.5px;">${escapeHtml(rName)}</span>
                  <span class="quiet-chip ${done ? 'quiet-chip-positive' : ''}" style="font-size:10.5px;">${done ? 'Lista' : 'Pendiente'}</span>
                </div>
                <div class="text-muted-c font-mono-num mb-2" style="font-size:11px;">
                  Asignada: ${escapeHtml(String(a.date || '').slice(0, 10))}${a.completed_at ? ` · Cerrada: ${escapeHtml(formatShortDateTime(a.completed_at))}` : ''}
                </div>
                <div class="glass-progress" style="height:5px;"><div class="glass-progress-bar ${done ? 'done' : ''}" style="width:${pct}%;"></div></div>
                ${a.coach_note ? `<div class="text-muted-c mt-2" style="font-size:11.5px;">Nota: ${escapeHtml(a.coach_note)}</div>` : ''}
              </div>`;
        }).join('')}</div>`
        : `<div class="text-center py-4 text-muted-c" style="font-size:13px;">Aún no tiene rutinas asignadas.</div>`;
    } else if (tab === 'ejercicios') {
      const blocks = [];
      assignments.slice(0, 12).forEach((a) => {
        const rt = routineMap.get(a.routine_id);
        const prog = a.progress || {};
        const doneMap = prog.completedSets || prog.sets || prog.done || {};
        const exList = (rt?.items || []).map((it) => {
          const ex = exMap.get(it.exercise_id);
          const doneInfo = doneMap[it.exercise_id];
          const doneCount = Array.isArray(doneInfo) ? doneInfo.filter(Boolean).length : (typeof doneInfo === 'number' ? doneInfo : (a.status === 'completed' ? (it.sets || 3) : 0));
          const weightTxt = prog.weights?.[it.exercise_id] ? `${prog.weights[it.exercise_id]} kg` : '';
          return { name: ex?.name || it.exercise_id || 'Ejercicio', sets: it.sets || 3, reps: it.reps || '10-12', doneCount, weightTxt };
        });
        if (exList.length) {
          blocks.push({ title: rt?.name || 'Rutina', date: String(a.date || '').slice(0, 10), status: a.status, exList });
        }
      });
      panelHtml = blocks.length
        ? `<div class="d-flex flex-column gap-2">${blocks.map((b) => `
            <div class="glass-subcard p-3">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <span class="fw-medium" style="font-size:13px;">${escapeHtml(b.title)}</span>
                <span class="text-muted-c font-mono-num" style="font-size:11px;">${escapeHtml(b.date)}</span>
              </div>
              <div class="d-flex flex-column gap-1">
                ${b.exList.map((ex) => `
                  <div class="d-flex justify-content-between align-items-center py-1 border-top" style="border-color:var(--glass-border)!important;font-size:12px;">
                    <span class="text-truncate pe-2">${escapeHtml(ex.name)}</span>
                    <span class="font-mono-num flex-shrink-0 ${ex.doneCount >= ex.sets ? 'text-positive' : 'text-muted-c'}">
                      ${ex.doneCount}/${ex.sets} × ${escapeHtml(String(ex.reps))}${ex.weightTxt ? ` · ${escapeHtml(ex.weightTxt)}` : ''}
                    </span>
                  </div>`).join('')}
              </div>
            </div>`).join('')}</div>`
        : `<div class="text-center py-4 text-muted-c" style="font-size:13px;">Aún no hay detalle de ejercicios registrado.</div>`;
    } else if (tab === 'nutricion') {
      const meals = todayNut?.meals || [];
      const maxK = Math.max(summary.goal_kcal || 2200, ...nutrition_7d.map((n) => n.kcal || 0), 1);
      const histOrdered = [...nutrition_7d].sort((a, b) => a.date.localeCompare(b.date));
      panelHtml = `
        <div class="glass-subcard p-3 mb-3">
          <div class="d-flex justify-content-between align-items-center mb-2">
            <span class="fw-medium" style="font-size:13px;">Hoy (${escapeHtml(summary.today)})</span>
            <button type="button" class="sub-row-btn" data-s360-action="goals">Editar metas</button>
          </div>
          <div class="d-flex flex-wrap gap-3 font-mono-num mb-2" style="font-size:12px;">
            <span><strong>${summary.kcal_today}</strong> / ${summary.goal_kcal} kcal</span>
            <span style="color:var(--positive);">P ${summary.protein_today} / ${summary.goal_protein_g}g</span>
            <span>Agua ${wL} L</span>
          </div>
          ${meals.length
          ? `<div class="d-flex flex-column gap-1 mt-2 pt-2 border-top" style="border-color:var(--glass-border)!important;">
                ${meals.map((m) => `
                  <div class="d-flex justify-content-between align-items-center gap-2" style="font-size:12px;">
                    <span class="text-truncate">${escapeHtml(m.name)}${m.time ? ` <span class="text-muted-c font-mono-num" style="font-size:10.5px;">· ${escapeHtml(m.time)}</span>` : ''}</span>
                    <span class="font-mono-num text-muted-c flex-shrink-0">${m.k} kcal · P ${m.p}g</span>
                  </div>`).join('')}
              </div>`
          : `<div class="text-muted-c mt-2" style="font-size:12px;">Sin comidas detalladas registradas hoy.</div>`}
        </div>
        <div class="glass-subcard p-3">
          <div class="fw-medium mb-2" style="font-size:13px;">Adherencia últimos 7 días</div>
          ${histOrdered.length
          ? `<div class="s360-bars">
                ${histOrdered.map((n) => {
            const h = Math.max(6, Math.round((n.kcal / maxK) * 100));
            const lbl = String(n.date || '').slice(5);
            return `<div class="s360-bar-col">
                    <div class="s360-bar-val font-mono-num">${n.kcal}</div>
                    <div class="s360-bar-track"><div class="s360-bar-fill" style="height:${h}%;"></div></div>
                    <div class="s360-bar-lbl font-mono-num">${escapeHtml(lbl)}</div>
                  </div>`;
          }).join('')}
              </div>`
          : `<div class="text-muted-c" style="font-size:12px;">Aún no hay historial de nutrición sincronizado.</div>`}
        </div>`;
    } else if (tab === 'recuperacion') {
      panelHtml = recovery_logs.length
        ? `<div class="d-flex flex-column gap-2">${recovery_logs.map((r) => `
            <div class="glass-subcard p-3 d-flex justify-content-between align-items-center gap-2">
              <div class="min-w-0">
                <div class="fw-medium text-truncate" style="font-size:13px;">${escapeHtml(r.title)}</div>
                <div class="text-muted-c font-mono-num" style="font-size:11px;">${escapeHtml(formatShortDateTime(r.completed_at))}</div>
              </div>
              <span class="quiet-chip quiet-chip-positive font-mono-num flex-shrink-0">${Math.max(1, Math.round((Number(r.duration_sec) || 60) / 60))} min</span>
            </div>`).join('')}</div>`
        : `<div class="text-center py-4 text-muted-c" style="font-size:13px;">Sin sesiones de recuperación activa registradas aún.</div>`;
    }

    body.innerHTML = tabsHtml + `<div class="s360-panel">${panelHtml}</div>`;
    body.querySelectorAll('[data-s360-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        s360State.tab = b.dataset.s360Tab;
        renderS360TabContent();
      });
    });
    body.querySelectorAll('[data-s360-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        const act = b.dataset.s360Action;
        if (act === 'assign') {
          s360ModalInst?.hide();
          openAssignModal(student.id);
        } else if (act === 'chat') {
          s360ModalInst?.hide();
          state.chatPeerId = student.id;
          state.tab = 'chat';
          window.location.hash = '#/chat';
          renderAppShell();
        } else if (act === 'goals') {
          openNutritionGoalModal(student.id, student.name, summary.goal_kcal || 2200, summary.goal_protein_g || 140, () => {
            openStudent360Modal(student.id, 'nutricion');
            if (state.tab === 'panel') renderView();
          });
        }
      });
    });
  }

  let confirmModalEl = null;
  let confirmModalInst = null;
  let confirmCallback = null;

  function openConfirmModal({ title = 'Confirmar acción', message = '¿Deseas continuar?', confirmText = 'Confirmar', danger = false, onConfirm = null } = {}) {
    confirmCallback = onConfirm;
    if (!confirmModalEl) {
      const el = document.createElement('div');
      el.className = 'modal fade modal-glass';
      el.id = 'profitConfirmModal';
      el.tabIndex = -1;
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `
        <div class="modal-dialog modal-dialog-centered" style="max-width:400px;">
          <div class="modal-content">
            <div class="modal-header border-bottom" style="border-color:var(--glass-border)!important;">
              <h5 class="modal-title fw-semibold m-0" id="pcModalTitle" style="font-size:15.5px;">Confirmar</h5>
              <button type="button" class="modal-close-btn flex-shrink-0" data-bs-dismiss="modal" aria-label="Cerrar">
                <i data-lucide="x" style="width:16px;height:16px;"></i>
              </button>
            </div>
            <div class="modal-body p-3 p-md-4 text-secondary-c" id="pcModalMsg" style="font-size:13.5px;"></div>
            <div class="modal-footer border-top" style="border-color:var(--glass-border)!important;">
              <button type="button" class="btn-glass-secondary" data-bs-dismiss="modal">Cancelar</button>
              <button type="button" class="btn-glass-accent px-3" id="pcModalOkBtn">Confirmar</button>
            </div>
          </div>
        </div>`;
      document.body.appendChild(el);
      confirmModalEl = el;
      if (window.lucide) window.lucide.createIcons({ nodes: [el] });
      if (window.bootstrap?.Modal) confirmModalInst = new window.bootstrap.Modal(el);
      el.querySelector('#pcModalOkBtn')?.addEventListener('click', async () => {
        const fn = confirmCallback;
        confirmCallback = null;
        confirmModalInst?.hide();
        if (typeof fn === 'function') await fn();
      });
    }
    const ti = document.getElementById('pcModalTitle');
    const ms = document.getElementById('pcModalMsg');
    const ok = document.getElementById('pcModalOkBtn');
    if (ti) ti.textContent = title;
    if (ms) ms.textContent = message;
    if (ok) {
      ok.textContent = confirmText;
      ok.style.background = danger ? '#dc2626' : '';
      ok.style.borderColor = danger ? '#dc2626' : '';
    }
    confirmModalInst?.show();
  }

  let nutGoalModalEl = null;
  let nutGoalModalInst = null;
  let nutGoalCallback = null;
  let nutGoalStudentId = '';
  let nutGoalStudentName = '';

  function openNutritionGoalModal(studentId, name, curK, curP, onSaved = null) {
    nutGoalStudentId = studentId;
    nutGoalStudentName = name || 'Alumno';
    nutGoalCallback = onSaved;
    if (!nutGoalModalEl) {
      const el = document.createElement('div');
      el.className = 'modal fade modal-glass';
      el.id = 'nutGoalModal';
      el.tabIndex = -1;
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `
        <div class="modal-dialog modal-dialog-centered" style="max-width:420px;">
          <form class="modal-content" id="nutGoalForm">
            <div class="modal-header border-bottom" style="border-color:var(--glass-border)!important;">
              <div class="min-w-0">
                <h5 class="modal-title fw-semibold m-0" style="font-size:15.5px;">Metas nutricionales</h5>
                <div class="text-muted-c text-truncate" id="nutGoalSub" style="font-size:12px;"></div>
              </div>
              <button type="button" class="modal-close-btn flex-shrink-0" data-bs-dismiss="modal" aria-label="Cerrar">
                <i data-lucide="x" style="width:16px;height:16px;"></i>
              </button>
            </div>
            <div class="modal-body p-3 p-md-4 d-flex flex-column gap-3">
              <div class="d-flex flex-wrap gap-1">
                <button type="button" class="quiet-chip border-0" style="cursor:pointer;font-size:11px;" data-nut-preset="1800|140">Déficit · 1800</button>
                <button type="button" class="quiet-chip border-0" style="cursor:pointer;font-size:11px;" data-nut-preset="2200|150">Mantenimiento · 2200</button>
                <button type="button" class="quiet-chip border-0" style="cursor:pointer;font-size:11px;" data-nut-preset="2800|170">Volumen · 2800</button>
              </div>
              <div class="row g-2">
                <div class="col-6">
                  <label class="section-label mb-1" for="nutGoalKcalInput">Calorías / día (kcal)</label>
                  <input type="number" id="nutGoalKcalInput" class="form-control form-control-glass font-mono-num" min="800" max="8000" step="50" required />
                </div>
                <div class="col-6">
                  <label class="section-label mb-1" for="nutGoalProtInput">Proteína / día (g)</label>
                  <input type="number" id="nutGoalProtInput" class="form-control form-control-glass font-mono-num" min="30" max="400" step="5" required />
                </div>
              </div>
            </div>
            <div class="modal-footer border-top" style="border-color:var(--glass-border)!important;">
              <button type="button" class="btn-glass-secondary" data-bs-dismiss="modal">Cancelar</button>
              <button type="submit" class="btn-glass-accent px-3">Guardar metas</button>
            </div>
          </form>
        </div>`;
      document.body.appendChild(el);
      nutGoalModalEl = el;
      if (window.lucide) window.lucide.createIcons({ nodes: [el] });
      if (window.bootstrap?.Modal) nutGoalModalInst = new window.bootstrap.Modal(el);
      el.querySelectorAll('[data-nut-preset]').forEach((pb) => {
        pb.addEventListener('click', () => {
          const [k, p] = pb.dataset.nutPreset.split('|');
          const ki = document.getElementById('nutGoalKcalInput');
          const pi = document.getElementById('nutGoalProtInput');
          if (ki) ki.value = k;
          if (pi) pi.value = p;
        });
      });
      el.querySelector('#nutGoalForm')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const goal_kcal = Math.max(800, Math.min(8000, Math.round(Number(document.getElementById('nutGoalKcalInput')?.value) || 2200)));
        const goal_protein_g = Math.max(30, Math.min(400, Math.round(Number(document.getElementById('nutGoalProtInput')?.value) || 140)));
        try {
          const saved = await window.ProfitAPI.setStudentNutritionGoals(nutGoalStudentId, { goal_kcal, goal_protein_g });
          const idx = (state.db.nutrition_today || []).findIndex((x) => x.user_id === nutGoalStudentId);
          if (idx >= 0) state.db.nutrition_today[idx] = { ...state.db.nutrition_today[idx], ...saved };
          else state.db.nutrition_today.push(saved);
          showToast('Metas actualizadas', `${nutGoalStudentName} · ${goal_kcal} kcal · ${goal_protein_g} g prot`, 'positive');
          nutGoalModalInst?.hide();
          if (typeof nutGoalCallback === 'function') nutGoalCallback(saved);
          else renderView();
        } catch (err) {
          showToast('Error', err.message || 'No se pudo actualizar la meta', 'warning');
        }
      });
    }
    const sub = document.getElementById('nutGoalSub');
    const ki = document.getElementById('nutGoalKcalInput');
    const pi = document.getElementById('nutGoalProtInput');
    if (sub) sub.textContent = nutGoalStudentName;
    if (ki) ki.value = String(Math.round(Number(curK) || 2200));
    if (pi) pi.value = String(Math.round(Number(curP) || 140));
    nutGoalModalInst?.show();
    setTimeout(() => ki?.focus(), 200);
  }

  async function openStudent360Modal(studentId, initialTab = 'resumen') {
    if (!studentId || !window.ProfitAPI?.getStudentTracking) return;
    ensureS360Modal();
    const u = (state.db.users || []).find((x) => x.id === studentId);
    const av = document.getElementById('s360Avatar');
    const ti = document.getElementById('s360Title');
    const sub = document.getElementById('s360Subtitle');
    const body = document.getElementById('s360Body');
    if (u && av) av.src = userAvatarSrc(u);
    if (ti) ti.textContent = u ? `Seguimiento 360° · ${u.name}` : 'Seguimiento 360°';
    if (sub) sub.textContent = u ? `${u.goal || 'Fitness'} · ${u.level || 'Intermedio'} · Racha ${u.streak_days || 0} días` : '';
    if (body) body.innerHTML = '<div class="text-center py-4 text-muted-c">Cargando actividad completa...</div>';
    s360State.tab = initialTab;
    s360ModalInst?.show();
    try {
      const data = await window.ProfitAPI.getStudentTracking(studentId);
      s360State.data = data;
      renderS360TabContent();
    } catch (err) {
      if (body) body.innerHTML = `<div class="text-center py-4 text-danger">${escapeHtml(err.message || 'No se pudo cargar el seguimiento')}</div>`;
    }
  }

  function renderCoachNutritionCard() {
    const st = students();
    if (!st.length) return '';
    const map = new Map((state.db.nutrition_today || []).map((n) => [n.user_id, n]));
    return `
      <div class="glass-card p-3 p-md-4 mt-3" id="panelNutritionSection">
        <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
          <div>
            <h2 class="fs-6 fw-medium m-0">Nutrición de alumnos hoy</h2>
            <div class="text-muted-c" style="font-size:12px;">Seguimiento en vivo de calorías, proteína y agua registrada</div>
          </div>
          <span class="quiet-chip">${escapeHtml(localTodayIso())}</span>
        </div>
        <div class="row g-2">
          ${st.map((u) => {
      const n = map.get(u.id) || { kcal: 0, protein_g: 0, water_ml: 0, goal_kcal: 2200, goal_protein_g: 140, foods_count: 0 };
      const kPct = Math.min(100, Math.round((Number(n.kcal || 0) / Math.max(1, Number(n.goal_kcal || 2200))) * 100));
      const pPct = Math.min(100, Math.round((Number(n.protein_g || 0) / Math.max(1, Number(n.goal_protein_g || 140))) * 100));
      const wL = (Number(n.water_ml || 0) / 1000).toFixed(1);
      return `
            <div class="col-md-6 col-xl-4">
              <div class="glass-subcard p-3 h-100 d-flex flex-column gap-2">
                <div class="d-flex align-items-center justify-content-between gap-2">
                  <button type="button" class="btn p-0 border-0 bg-transparent text-start d-flex align-items-center gap-2 min-w-0" style="color:var(--text-primary);cursor:pointer;" data-open-360="${escapeHtml(u.id)}" data-360-tab="nutricion">
                    <img src="${userAvatarSrc(u)}" alt="" class="panel-row-avatar" />
                    <span class="fw-medium text-truncate" style="font-size:13.5px;">${escapeHtml(u.name)}</span>
                  </button>
                  <button type="button" class="sub-row-btn flex-shrink-0" data-edit-nut-goal="${escapeHtml(u.id)}" data-nut-k="${Number(n.goal_kcal || 2200)}" data-nut-p="${Number(n.goal_protein_g || 140)}" data-nut-name="${escapeHtml(u.name)}">Meta</button>
                </div>
                <div>
                  <div class="d-flex justify-content-between font-mono-num" style="font-size:11px;">
                    <span class="text-muted-c">Calorías</span>
                    <span>${n.kcal || 0} / ${n.goal_kcal || 2200} kcal</span>
                  </div>
                  <div class="glass-progress mt-1" style="height:5px;"><div class="glass-progress-bar ${kPct >= 100 ? 'done' : ''}" style="width:${kPct}%;"></div></div>
                </div>
                <div>
                  <div class="d-flex justify-content-between font-mono-num" style="font-size:11px;">
                    <span class="text-muted-c">Proteína</span>
                    <span>${n.protein_g || 0} / ${n.goal_protein_g || 140} g</span>
                  </div>
                  <div class="glass-progress mt-1" style="height:5px;"><div class="glass-progress-bar ${pPct >= 100 ? 'done' : ''}" style="width:${pPct}%;background:var(--positive);"></div></div>
                </div>
                <div class="d-flex justify-content-between text-muted-c font-mono-num" style="font-size:11px;">
                  <span>Agua: ${wL} L</span>
                  <span>${n.foods_count || 0} comidas</span>
                </div>
              </div>
            </div>`;
    }).join('')}
        </div>
      </div>`;
  }

  function renderCoachPanel() {
    const st = students();
    const today = localTodayIso();
    const todayLabel = new Date().toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');
    const allAsg = state.db.assignments;
    const todayAsg = allAsg.filter((a) => a.assigned_date === today);
    const pendingCount = allAsg.filter((a) => a.status !== 'completed').length;
    const doneCount = allAsg.filter((a) => a.status === 'completed').length;
    const completedToday = todayAsg.filter((a) => a.status === 'completed').length;
    const adherence = todayAsg.length ? Math.round((completedToday / todayAsg.length) * 100) : 0;
    const filtered = getFilteredPanelAssignments();
    const unread = unreadCount();

    const filterBtns = [
      { key: 'all', label: 'Todas', count: allAsg.length },
      { key: 'today', label: 'Hoy', count: todayAsg.length },
      { key: 'pending', label: 'Pendientes', count: pendingCount },
      { key: 'completed', label: 'Listas', count: doneCount }
    ];

    return `
      <div class="view-enter">
        <div class="hero-glass-banner mb-4">
          <div class="d-flex flex-wrap align-items-end justify-content-between gap-3">
            <div>
              <h1 class="page-title">${isAdminRole() ? 'Panel del entrenador' : 'Panel de asistente'}</h1>
              <p class="page-subtitle">${isAdminRole() ? 'Administra alumnos, rutinas, privilegios y cobranza en tiempo real' : 'Asigna rutinas y sigue el progreso de tus alumnos asignados'}</p>
            </div>
            <div class="d-flex gap-2">
              ${isAdminRole()
        ? `<button type="button" class="btn-glass-secondary" id="openClientModalBtn">
                       <i data-lucide="user-plus" style="width:15px;height:15px;"></i>Nuevo alumno
                     </button>`
        : ''
      }
              <button type="button" class="btn-glass-accent" id="openAssignModalBtn">
                <i data-lucide="send" style="width:15px;height:15px;"></i>Asignar rutina
              </button>
            </div>
          </div>
        </div>

        <div class="row g-3 mb-4">
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive panel-kpi-btn p-3 p-md-4 h-100 w-100 text-start" data-inline-tab="clients">
              <div class="d-flex align-items-center justify-content-between mb-1">
                <span class="section-label m-0">Alumnos</span>
                <i data-lucide="users" style="width:14px;height:14px;color:var(--text-muted);"></i>
              </div>
              <div class="stat-value">${st.length}</div>
              <div class="text-muted-c mt-2" style="font-size:12px;">Ver cuentas activas</div>
            </button>
          </div>
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive panel-kpi-btn p-3 p-md-4 h-100 w-100 text-start" data-panel-kpi-filter="today">
              <div class="d-flex align-items-center justify-content-between mb-1">
                <span class="section-label m-0">Rutinas hoy</span>
                <i data-lucide="calendar-check" style="width:14px;height:14px;color:var(--text-muted);"></i>
              </div>
              <div class="stat-value">${todayAsg.length}</div>
              <div class="text-muted-c mt-2" style="font-size:12px;">${completedToday} listas hoy</div>
            </button>
          </div>
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive panel-kpi-btn p-3 p-md-4 h-100 w-100 text-start" data-panel-kpi-filter="completed">
              <div class="d-flex align-items-center justify-content-between mb-1">
                <span class="section-label m-0">Cumplimiento</span>
                <i data-lucide="trending-up" style="width:14px;height:14px;color:var(--text-muted);"></i>
              </div>
              <div class="stat-value">${adherence}%</div>
              <div class="glass-progress mt-2" style="height:5px;">
                <div class="glass-progress-bar ${adherence >= 100 ? 'done' : ''}" style="width:${adherence}%;"></div>
              </div>
            </button>
          </div>
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive panel-kpi-btn p-3 p-md-4 h-100 w-100 text-start" data-inline-tab="alerts">
              <div class="d-flex align-items-center justify-content-between mb-1">
                <span class="section-label m-0">Alertas nuevas</span>
                <i data-lucide="bell" style="width:14px;height:14px;color:${unread ? 'var(--accent-text)' : 'var(--text-muted)'};"></i>
              </div>
              <div class="stat-value" style="color:${unread ? 'var(--accent-text)' : 'var(--text-primary)'};">${unread}</div>
              <div class="text-muted-c mt-2" style="font-size:12px;">${unread ? 'Ir a revisar' : 'Todo al día'}</div>
            </button>
          </div>
        </div>

        <div class="row g-3" id="panelAssignmentsSection">
          <div class="col-lg-8">
            <div class="glass-card p-3 p-md-4 h-100">
              <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <h2 class="fs-6 fw-medium m-0">Rutinas asignadas</h2>
                <span class="quiet-chip">${escapeHtml(todayLabel)}</span>
              </div>
              <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <div class="d-flex flex-wrap gap-1" role="tablist" aria-label="Filtrar rutinas">
                  ${filterBtns
        .map(
          (f) => `
                    <button type="button" class="panel-filter-pill ${state.panelFilter === f.key ? 'is-active' : ''}" data-panel-filter="${f.key}">
                      <span>${f.label}</span>
                      <span class="panel-filter-count font-mono-num">${f.count}</span>
                    </button>
                  `
        )
        .join('')}
                </div>
                <div class="position-relative panel-search-wrap">
                  <i data-lucide="search" class="panel-search-icon"></i>
                  <input type="search" id="panelSearchInput" class="form-control-glass panel-search-input w-100" placeholder="Buscar alumno o rutina…" value="${escapeHtml(state.panelSearch)}" autocomplete="off" />
                </div>
              </div>
              <div class="table-responsive">
                <table class="glass-table align-middle panel-responsive-table">
                  <thead>
                    <tr>
                      <th>Alumno</th>
                      <th>Rutina</th>
                      <th class="text-end">Progreso</th>
                      <th class="text-end">Estado</th>
                      <th class="text-end" style="width:72px;">Acción</th>
                    </tr>
                  </thead>
                  <tbody id="panelAssignmentsTbody">
                    ${renderPanelAssignmentRows(filtered)}
                  </tbody>
                </table>
              </div>
              <div id="panelAssignmentsPagerWrap">${renderPagerHtml('panelAssignmentsPager', state.panelPage, filtered.length)}</div>
            </div>
          </div>

          <div class="col-lg-4">
            <div class="glass-card p-3 p-md-4 h-100 d-flex flex-column">
              <div class="d-flex align-items-center justify-content-between gap-2 mb-3">
                <h2 class="fs-6 fw-medium m-0">Alertas recientes</h2>
                <div class="d-flex align-items-center gap-2">
                  ${unread
        ? `<button type="button" class="btn btn-link p-0 text-decoration-none text-muted-c" style="font-size:12px;" id="panelMarkAllReadBtn">Marcar todas</button>`
        : ''
      }
                  <button type="button" class="btn btn-link p-0 text-decoration-none" style="font-size:12px;color:var(--accent-text);" id="panelViewAllAlertsBtn">Ver todas</button>
                </div>
              </div>
              <div class="d-flex flex-column gap-2">
                ${state.db.notifications
        .slice(0, 5)
        .map((n) => {
          const cleanNote = String(n.body || '').trim();
          const showNote = cleanNote && !/^sesi[óo]n finalizada correctamente\.?$/i.test(cleanNote);
          return `
                    <button type="button" class="glass-subcard panel-alert-btn p-3 w-100 text-start ${!n.read ? 'is-unread' : ''}" data-panel-alert-id="${escapeHtml(n.id)}">
                      <div class="d-flex align-items-center justify-content-between gap-2">
                        <span class="fw-medium d-inline-flex align-items-center gap-2 text-truncate" style="font-size:13px;">
                          ${!n.read ? '<span class="status-dot dot-accent"></span>' : ''}${escapeHtml(n.student_name || n.title || 'Alumno')}
                        </span>
                        <span class="text-muted-c font-mono-num text-nowrap" style="font-size:11px;">${escapeHtml(formatShortDateTime(n.created_at))}</span>
                      </div>
                      ${showNote ? `<div class="text-secondary-c mt-1 text-truncate" style="font-size:12px;">${escapeHtml(cleanNote)}</div>` : ''}
                      ${n.summary ? `<div class="text-muted-c font-mono-num mt-1" style="font-size:11px;">${escapeHtml(n.summary)}</div>` : ''}
                    </button>`;
        })
        .join('') || '<div class="text-muted-c text-center py-4">Sin alertas recientes</div>'
      }
              </div>
            </div>
          </div>
        </div>

        ${isAdminRole() ? renderSubscriptionsCard() : ''}
        ${renderCoachNutritionCard()}
      </div>
    `;
  }

  function openAccessModal(userId) {
    if (!isAdminRole()) return;
    const u = state.db.users.find((x) => x.id === userId);
    if (!u || u.role === 'coach') return;
    document.getElementById('accessUserId').value = u.id;
    document.getElementById('accessUserName').textContent = u.name;
    document.getElementById('accessUserEmail').textContent = u.email;
    const coachOptions = coachesList().map((c) => ({
      value: c.id,
      label: c.role === 'coach' ? `${coachDisplayName(c)} (Admin)` : `${coachDisplayName(c)} (Asistente)`
    }));
    if (window.ProfitUI) {
      window.ProfitUI.renderSelect(document.getElementById('accessRoleMount'), {
        id: 'accessRoleSelect',
        value: u.role === 'assistant' ? 'assistant' : 'student',
        options: [
          { value: 'student', label: 'Alumno', sub: 'Acceso a su propia rutina y progreso' },
          { value: 'assistant', label: 'Entrenador asistente', sub: 'Solo asigna rutinas a sus alumnos asignados' }
        ]
      });
      window.ProfitUI.renderSelect(document.getElementById('accessCoachMount'), {
        id: 'accessCoachSelect',
        value: u.coach_id || 'u-hsalinas',
        options: coachOptions
      });
    }
    const coachWrap = document.getElementById('accessCoachWrap');
    if (coachWrap) coachWrap.style.display = u.role === 'assistant' ? 'none' : '';
    accessModal?.show();
  }

  function openCoachStudentsModal(coachId) {
    if (!isAdminRole()) return;
    const coach = coachesList().find((c) => c.id === coachId);
    if (!coach) return;
    document.getElementById('coachStudentsCoachId').value = coach.id;
    document.getElementById('coachStudentsCoachName').textContent = coachDisplayName(coach);
    const titleEl = document.getElementById('coachStudentsTitle');
    if (titleEl) titleEl.textContent = `Alumnos de ${coachDisplayName(coach)}`;
    const listEl = document.getElementById('coachStudentsList');
    const st = students();
    const coachMap = new Map(coachesList().map((c) => [c.id, c]));
    if (!st.length) {
      listEl.innerHTML = '<div class="text-muted-c text-center py-3" style="font-size:13px;">No hay alumnos registrados todavía.</div>';
    } else {
      listEl.innerHTML = st
        .map((s) => {
          const isMine = s.coach_id === coach.id;
          const curCoach = coachMap.get(s.coach_id || 'u-hsalinas');
          const subLabel = isMine
            ? 'Asignado a este entrenador'
            : curCoach
              ? `Actualmente con ${coachDisplayName(curCoach)}`
              : 'Sin entrenador';
          return `
            <label class="glass-subcard p-2 px-3 d-flex align-items-center justify-content-between gap-2 m-0" style="cursor:pointer;">
              <div class="d-flex align-items-center gap-2 min-w-0">
                <input type="checkbox" class="form-check-input m-0 flex-shrink-0" name="coachStudentChk" value="${escapeHtml(s.id)}" ${isMine ? 'checked' : ''} style="accent-color:var(--accent);" />
                <img src="${userAvatarSrc(s)}" alt="" class="panel-row-avatar" />
                <div class="min-w-0">
                  <div class="fw-medium text-truncate" style="font-size:13.5px;">${escapeHtml(s.name)}</div>
                  <div class="text-muted-c text-truncate" style="font-size:11.5px;">${escapeHtml(subLabel)}</div>
                </div>
              </div>
              <span class="quiet-chip flex-shrink-0" style="font-size:11px;">${escapeHtml(s.level || 'Alumno')}</span>
            </label>`;
        })
        .join('');
    }
    coachStudentsModal?.show();
  }

  function renderClientsInner(activeTab) {
    const admin = isAdminRole();
    const team = admin ? coachesList().sort((a, b) => (a.role === 'coach' ? -1 : b.role === 'coach' ? 1 : a.name.localeCompare(b.name))) : [];
    const stList = students();
    const coachMap = new Map(coachesList().map((c) => [c.id, c]));

    if (activeTab === 'team' && admin) {
      if (!team.length) {
        return '<div class="col-12"><div class="glass-card p-4 text-center text-muted-c">No hay entrenadores registrados.</div></div>';
      }
      return team
        .map((c) => {
          const isHead = c.role === 'coach';
          const assigned = stList.filter((s) => (s.coach_id || 'u-hsalinas') === c.id);
          return `
          <div class="col-md-6 col-xl-4">
            <div class="glass-card glass-card-interactive p-3 p-md-4 h-100 d-flex flex-column">
              <div class="d-flex align-items-center gap-3 mb-3">
                <img src="${userAvatarSrc(c)}" alt="${escapeHtml(c.name)}" style="width:44px;height:44px;border-radius:12px;object-fit:cover;border:1px solid var(--glass-border-strong);flex-shrink:0;" />
                <div class="min-w-0 flex-grow-1">
                  <div class="fw-medium text-truncate">${escapeHtml(coachDisplayName(c))}</div>
                  <div class="text-muted-c text-truncate" style="font-size:12px;">${c.username ? `<span class="fw-medium" style="color:var(--text-primary);">Usuario: ${escapeHtml(c.username)}</span> · ` : ''}${escapeHtml(c.email)}</div>
                </div>
                <span class="quiet-chip ${isHead ? 'quiet-chip-accent' : ''}">${isHead ? 'Admin' : 'Asistente'}</span>
              </div>
              ${c.phone
              ? `<a href="${waUrl(c.phone)}" target="_blank" rel="noopener" class="quiet-chip quiet-chip-positive text-decoration-none mb-2 align-self-start">
                      <i data-lucide="message-circle" style="width:13px;height:13px;"></i>
                      <span class="font-mono-num">${escapeHtml(c.phone)}</span>
                    </a>`
              : ''
            }
              <div class="text-muted-c mb-2" style="font-size:12px;">
                ${assigned.length} ${assigned.length === 1 ? 'alumno asignado' : 'alumnos asignados'}
              </div>
              <div class="d-flex flex-wrap gap-1 mb-3">
                ${assigned.length
              ? assigned.map((s) => `<span class="quiet-chip" style="font-size:11px;">${escapeHtml(s.name)}</span>`).join('')
              : '<span class="text-muted-c" style="font-size:12px;">Sin alumnos asignados</span>'
            }
              </div>
              <div class="d-flex align-items-center justify-content-between gap-2 mt-auto pt-2 border-top" style="border-color: var(--glass-border) !important;">
                <span class="text-muted-c" style="font-size:11.5px;">${isHead ? 'Acceso total y cobranza' : 'Solo rutinas asignadas'}</span>
                <div class="d-flex gap-1">
                  ${!isHead
              ? `<button type="button" class="btn-glass-secondary px-2" style="height:32px;font-size:12px;" data-open-access="${escapeHtml(c.id)}" aria-label="Privilegios de ${escapeHtml(c.name)}">
                           <i data-lucide="shield" style="width:14px;height:14px;"></i>
                         </button>`
              : ''
            }
                  <button type="button" class="btn-glass-secondary px-2" style="height:32px;font-size:12px;" data-edit-user="${escapeHtml(c.id)}" aria-label="Editar ${escapeHtml(c.name)}">
                    <i data-lucide="pencil" style="width:14px;height:14px;"></i>
                  </button>
                  <button type="button" class="btn-glass-accent px-3" style="height:32px;font-size:12px;" data-coach-students="${escapeHtml(c.id)}">
                    <i data-lucide="users" style="width:13px;height:13px;"></i>Alumnos
                  </button>
                </div>
              </div>
            </div>
          </div>`;
        })
        .join('');
    }

    if (!stList.length) {
      return `<div class="col-12">
                <div class="glass-card p-4 p-md-5 text-center">
                  <div class="mx-auto mb-3 d-flex align-items-center justify-content-center" style="width:48px;height:48px;border-radius:14px;background:var(--glass-subtle);border:1px solid var(--glass-border);color:var(--text-muted);">
                    <i data-lucide="users" style="width:22px;height:22px;"></i>
                  </div>
                  <div class="fw-medium mb-1" style="font-size:15px;">Aún no tienes alumnos asignados</div>
                  <div class="text-muted-c" style="font-size:13px;max-width:420px;margin:0 auto;">
                    Cuando <strong>Coach Humberto</strong> te asigne alumnos desde <strong>Equipo</strong>, aparecerán aquí para que puedas crear y asignar sus rutinas.
                  </div>
                </div>
              </div>`;
    }

    return stList
      .map((s) => {
        const assignedCoach = coachMap.get(s.coach_id || 'u-hsalinas');
        const sinceIso = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
        const realDone = (state.db.assignments || []).filter((a) => a.student_id === s.id && a.status === 'completed' && String(a.date || '').slice(0, 10) >= sinceIso).length;
        const wkDone = Number.isFinite(Number(s.weekly_completed)) ? Number(s.weekly_completed) : realDone;
        const wkTarget = Number.isFinite(Number(s.weekly_target)) && Number(s.weekly_target) > 0 ? Number(s.weekly_target) : 4;
        const wkPct = Math.min(100, Math.round((wkDone / wkTarget) * 100));
        return `
        <div class="col-md-6 col-xl-4">
          <div class="glass-card glass-card-interactive p-3 p-md-4 h-100 d-flex flex-column">
            <div class="d-flex align-items-center gap-3 mb-3">
              <img src="${userAvatarSrc(s)}" alt="${escapeHtml(s.name)}" style="width:44px;height:44px;border-radius:12px;object-fit:cover;border:1px solid var(--glass-border-strong);flex-shrink:0;" />
              <div class="min-w-0 flex-grow-1">
                <div class="fw-medium text-truncate">${escapeHtml(s.name)}</div>
                <div class="text-muted-c text-truncate" style="font-size:12px;">${s.username ? `<span class="fw-medium" style="color:var(--text-primary);">Usuario: ${escapeHtml(s.username)}</span> · ` : ''}${escapeHtml(s.email)}</div>
              </div>
              <span class="quiet-chip">${escapeHtml(s.level)}</span>
            </div>
            <div class="text-secondary-c mb-2" style="font-size:13px;">${escapeHtml(s.goal)}</div>
            ${admin && assignedCoach
            ? `<div class="text-muted-c mb-2 d-flex align-items-center gap-1" style="font-size:11.5px;"><i data-lucide="user-check" style="width:12px;height:12px;color:var(--accent-text);"></i><span>${escapeHtml(coachDisplayName(assignedCoach))}</span></div>`
            : ''
          }
            ${s.phone
            ? `<a href="${waUrl(s.phone)}" target="_blank" rel="noopener" class="quiet-chip quiet-chip-positive text-decoration-none mb-2 align-self-start">
                    <i data-lucide="message-circle" style="width:13px;height:13px;"></i>
                    <span class="font-mono-num">${escapeHtml(s.phone)}</span>
                  </a>`
            : `<div class="text-muted-c mb-2" style="font-size:12px;">Sin número registrado</div>`
          }
            ${s.address
            ? `<div class="text-muted-c mb-3 d-flex align-items-center gap-1" style="font-size:12px;"><i data-lucide="map-pin" style="width:12px;height:12px;flex-shrink:0;"></i><span class="text-truncate">${escapeHtml(s.address)}</span></div>`
            : ''
          }
            <div class="d-flex align-items-center justify-content-between mb-1" style="font-size:12px;">
              <span class="text-muted-c">Meta semanal</span>
              <span class="font-mono-num">${wkDone}/${wkTarget} sesiones</span>
            </div>
            <div class="glass-progress mb-3">
              <div class="glass-progress-bar" style="width:${wkPct}%;"></div>
            </div>
            <div class="d-flex align-items-center justify-content-between gap-2 mt-auto pt-2 border-top" style="border-color: var(--glass-border) !important;">
              <span class="font-mono-num text-muted-c" style="font-size:12px;">Racha ${Number(s.streak_days) || 0} días</span>
              <div class="d-flex gap-1">
                ${admin
            ? `<button type="button" class="btn-glass-secondary px-2" style="height:32px;font-size:12px;" data-open-access="${s.id}" aria-label="Privilegios y entrenador">
                         <i data-lucide="shield" style="width:14px;height:14px;"></i>
                       </button>
                       <button type="button" class="btn-glass-secondary px-2" style="height:32px;font-size:12px;" data-edit-user="${s.id}" aria-label="Editar perfil">
                         <i data-lucide="pencil" style="width:14px;height:14px;"></i>
                       </button>
                       <button type="button" class="btn-glass-secondary px-2" style="height:32px;font-size:12px;color:var(--danger);border-color:rgba(248,113,113,0.28);" data-del-client="${s.id}" data-del-name="${escapeHtml(s.name)}" aria-label="Eliminar alumno">
                         <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
                       </button>`
            : ''
          }
                <button type="button" class="btn-glass-secondary px-2" style="height:32px;font-size:12px;" data-open-360="${s.id}">360°</button>
                <button type="button" class="btn-glass-secondary px-3" style="height:32px;font-size:12px;" data-quick-assign="${s.id}">Asignar</button>
              </div>
            </div>
          </div>
        </div>`;
      })
      .join('');
  }

  function renderClients() {
    const admin = isAdminRole();
    const team = admin ? coachesList() : [];
    const stList = students();
    const activeTab = admin && state.clientsTab === 'team' ? 'team' : 'students';
    return `
      <div class="view-enter">
        <div class="hero-glass-banner hb-clients mb-4">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <h1 class="page-title">${admin ? 'Alumnos y equipo' : 'Mis alumnos'}</h1>
              <p class="page-subtitle mb-0">${admin ? 'Gestiona alumnos, entrenadores asistentes y sus privilegios' : 'Alumnos asignados a tu cargo'}</p>
            </div>
            ${admin
        ? `<div class="banner-actions-row">
                 <div class="ios-segmented banner-seg" id="clientsSeg" data-pos="${activeTab === 'team' ? '1' : '0'}">
                   <span class="ios-seg-thumb"></span>
                   <button type="button" class="ios-seg-btn ${activeTab === 'students' ? 'active' : ''}" data-clients-tab="students">Alumnos (${stList.length})</button>
                   <button type="button" class="ios-seg-btn ${activeTab === 'team' ? 'active' : ''}" data-clients-tab="team">Equipo (${team.length})</button>
                 </div>
                 <button type="button" class="btn-glass-accent banner-cta flex-shrink-0" id="openClientModalBtn">
                   <i data-lucide="user-plus" style="width:15px;height:15px;"></i>Nuevo alumno
                 </button>
               </div>`
        : ''
      }
          </div>
        </div>
        <div class="row g-3 routines-animate" id="clientsGridContent">
          ${renderClientsInner(activeTab)}
        </div>
      </div>
    `;
  }

  function thumbSrc(ex) {
    if (ex && ex.model3d && ex.model3d.startsWith('machine:')) {
      const mId = ex.model3d.slice(8);
      const cached = window.ProfitMachineThumbs ? window.ProfitMachineThumbs.get(mId) : '';
      return cached || 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    }
    if (ex && ex.model3d && window.ProfitGlbThumbs && window.ProfitGlbThumbs.needsCleanThumb(ex.model3d)) {
      const cached = window.ProfitGlbThumbs.get(ex.model3d);
      return cached || 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    }
    const src = ex?.frames?.[0] || '';
    if (src && src.startsWith('assets/3d/') && !src.includes('?')) return `${src}?v=2`;
    return src;
  }

  function thumbAttr(ex) {
    if (ex && ex.model3d && ex.model3d.startsWith('machine:')) return `data-machine-thumb="${ex.model3d.slice(8)}"`;
    if (ex && ex.model3d && window.ProfitGlbThumbs && window.ProfitGlbThumbs.needsCleanThumb(ex.model3d)) return `data-glb-thumb="${ex.model3d}"`;
    return '';
  }

  function renderRoutineCard(r) {
    const exObjs = r.exercises.map((id) => state.db.exercises.find((e) => e.id === id)).filter(Boolean);
    const coverImgs = exObjs.slice(0, 3);
    const c0 = coverImgs[0];
    const c1 = coverImgs[1] || c0;
    const c2 = coverImgs[2] || c1;

    return `
      <div class="col-md-6 col-xl-4">
        <div class="glass-card glass-card-interactive p-3 h-100 d-flex flex-column">
          <div class="routine-cover-grid mb-3">
            <img src="${thumbSrc(c0)}" ${thumbAttr(c0)} alt="${escapeHtml(c0?.name || r.title)}" style="cursor:pointer;background:#bfc5cb;" data-open-ex="${c0?.id || ''}" data-open-rt="${r.id}" loading="lazy" />
            <img src="${thumbSrc(c1)}" ${thumbAttr(c1)} alt="${escapeHtml(c1?.name || r.title)}" style="cursor:pointer;background:#bfc5cb;" data-open-ex="${c1?.id || ''}" data-open-rt="${r.id}" loading="lazy" />
            <img src="${thumbSrc(c2)}" ${thumbAttr(c2)} alt="${escapeHtml(c2?.name || r.title)}" style="cursor:pointer;background:#bfc5cb;" data-open-ex="${c2?.id || ''}" data-open-rt="${r.id}" loading="lazy" />
            <div class="routine-cover-overlay" style="pointer-events:none;">
              <span class="quiet-chip ${r.home ? 'quiet-chip-positive' : ''}" style="padding:2px 8px;font-size:11px;">
                ${r.home ? 'Sin máquinas' : 'Gimnasio'}
              </span>
              <span class="font-mono-num" style="font-size:11px;color:var(--text-primary);">${r.duration_min} min · ${exObjs.length} ej.</span>
            </div>
          </div>

          <div class="d-flex align-items-center justify-content-between gap-2 mb-1">
            <span class="text-muted-c" style="font-size:12px;">${escapeHtml(r.focus)}</span>
            <span class="quiet-chip quiet-chip-accent" style="padding:1px 7px;font-size:11px;">${escapeHtml(r.difficulty)}</span>
          </div>
          <h3 class="fs-6 fw-medium mb-2">${escapeHtml(r.title)}</h3>
          <div class="routine-thumb-strip mt-auto pt-2 border-top" style="border-color: var(--glass-border) !important;">
            ${exObjs
        .map(
          (ex) => `
              <button type="button" class="routine-thumb-btn" data-open-ex="${ex.id}" data-open-rt="${r.id}" title="${escapeHtml(ex.name)} · ${ex.sets}×${escapeHtml(ex.reps)}">
                <img src="${thumbSrc(ex)}" ${thumbAttr(ex)} alt="${escapeHtml(ex.name)}" style="background:#bfc5cb;" loading="lazy" />
              </button>
            `
        )
        .join('')}
          </div>
        </div>
      </div>
    `;
  }

  function renderRoutinesInner() {
    const homeRoutines = state.db.routines.filter((r) => r.home);
    const gymRoutines = state.db.routines.filter((r) => !r.home);
    if (state.routinesMode === 'ejercicios') {
      return renderExerciseGrid();
    }
    return `
      <div class="mb-4">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div class="d-flex align-items-center gap-2">
            <span class="status-dot dot-positive"></span>
            <h2 class="fs-5 fw-medium m-0">En casa · Sin máquinas</h2>
          </div>
          <span class="font-mono-num text-muted-c" style="font-size:12px;">${homeRoutines.length} rutinas</span>
        </div>
        <div class="row g-3">
          ${homeRoutines.map(renderRoutineCard).join('')}
        </div>
      </div>

      <div class="pt-2">
        <div class="d-flex align-items-center justify-content-between mb-3">
          <div class="d-flex align-items-center gap-2">
            <span class="status-dot dot-accent"></span>
            <h2 class="fs-5 fw-medium m-0">Gimnasio · Con equipo</h2>
          </div>
          <span class="font-mono-num text-muted-c" style="font-size:12px;">${gymRoutines.length} rutinas</span>
        </div>
        <div class="row g-3">
          ${gymRoutines.map(renderRoutineCard).join('')}
        </div>
      </div>
    `;
  }

  function renderRoutines() {
    return `
      <div class="view-enter">
        <div class="hero-glass-banner hb-library mb-4">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <h1 class="page-title">Rutinas y ejercicios</h1>
              <p class="page-subtitle mb-0">Planes listos, ejercicios guiados y catálogo completo</p>
            </div>
            <div class="banner-actions-row">
              <div class="ios-segmented ios-seg-3 banner-seg" id="routinesSeg" data-pos="${state.routinesMode === 'biblioteca' ? '2' : state.routinesMode === 'ejercicios' ? '1' : '0'}">
                <span class="ios-seg-thumb"></span>
                <button type="button" class="ios-seg-btn ${state.routinesMode === 'rutinas' ? 'active' : ''}" data-rt-mode="rutinas">Rutinas (${state.db.routines.length})</button>
                <button type="button" class="ios-seg-btn ${state.routinesMode === 'ejercicios' ? 'active' : ''}" data-rt-mode="ejercicios">Guiados (${state.db.exercises.length})</button>
                <button type="button" class="ios-seg-btn ${state.routinesMode === 'biblioteca' ? 'active' : ''}" data-rt-mode="biblioteca">Catálogo</button>
              </div>
              <button type="button" class="btn-glass-accent banner-cta flex-shrink-0" id="openAssignModalBtn">
                <i data-lucide="send" style="width:15px;height:15px;"></i>Asignar rutina
              </button>
            </div>
          </div>
        </div>

        <div id="routinesContent" class="routines-animate">${renderRoutinesInner()}</div>
      </div>
    `;
  }

  function getFilteredExercises() {
    return state.db.exercises.filter((e) => {
      const envOk =
        state.envFilter === 'Todos' ||
        (state.envFilter === 'Sin máquinas' && e.home) ||
        (state.envFilter === 'Máquinas' && e.machine) ||
        (state.envFilter === 'Gimnasio' && !e.home);
      const catOk = state.exerciseFilter === 'Todos' || e.category === state.exerciseFilter;
      return envOk && catOk;
    });
  }

  function renderExerciseCardsHtml(list) {
    if (!list.length) {
      return `
        <div class="col-12">
          <div class="glass-subcard p-4 text-center text-secondary-c" style="font-size:13px;">
            No hay ejercicios para esta combinación de filtros.
          </div>
        </div>
      `;
    }
    return list
      .map(
        (ex) => `
      <div class="col-md-6 col-xl-4">
        <div class="glass-card glass-card-interactive p-3 h-100 d-flex flex-column" style="cursor:pointer;" data-open-ex="${ex.id}">
          <div class="mb-3">${window.ProfitSequence.renderCard(ex)}</div>
          <div class="d-flex align-items-center justify-content-between gap-2 mb-1">
            <span class="text-muted-c" style="font-size:12px;">${escapeHtml(ex.category)}</span>
            <span class="font-mono-num text-secondary-c" style="font-size:12px;">${ex.sets} × ${escapeHtml(ex.reps)}</span>
          </div>
          <div class="fw-medium mb-1" style="font-size:15px;">${escapeHtml(ex.name)}</div>
          <div class="text-secondary-c flex-grow-1" style="font-size:13px;">${escapeHtml(ex.benefit)}</div>
          <div class="d-flex flex-wrap gap-1 mt-3">
            ${ex.primary_muscles
            .map((m) => `<span class="quiet-chip quiet-chip-accent">${escapeHtml(window.PROFIT_MUSCLES[m]?.name || m)}</span>`)
            .join('')}
          </div>
        </div>
      </div>
    `
      )
      .join('');
  }

  function updateExerciseGridInPlace() {
    const grid = document.getElementById('exerciseResultsGrid');
    if (!grid) {
      renderView();
      return;
    }
    const filtered = getFilteredExercises();
    const countEl = document.getElementById('exerciseCountLabel');
    if (countEl) countEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'ejercicio' : 'ejercicios'}`;
    grid.classList.remove('exercise-grid-animate');
    void grid.offsetWidth;
    grid.innerHTML = renderExerciseCardsHtml(filtered);
    grid.classList.add('exercise-grid-animate');
    window.ProfitSequence.startAll(1350);
    grid.querySelectorAll('[data-open-ex]').forEach((el) => {
      el.addEventListener('click', () => openExerciseModal(el.dataset.openEx));
    });
  }

  function renderExerciseGrid() {
    const envs = ['Todos', 'Sin máquinas', 'Gimnasio', 'Máquinas'];
    const categories = ['Todos', ...new Set(state.db.exercises.map((e) => e.category))];
    const filtered = getFilteredExercises();

    return `
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div class="d-flex flex-wrap gap-2">
          ${envs
        .map(
          (ev) => `
            <button type="button" class="quiet-chip border-0 ${state.envFilter === ev ? 'quiet-chip-positive' : ''}" style="cursor:pointer;" data-filter-env="${escapeHtml(ev)}">
              ${escapeHtml(ev)}
            </button>
          `
        )
        .join('')}
        </div>
        <span id="exerciseCountLabel" class="font-mono-num text-muted-c" style="font-size: 12px;">${filtered.length} ${filtered.length === 1 ? 'ejercicio' : 'ejercicios'}</span>
      </div>

      <div class="d-flex flex-wrap gap-2 mb-3">
        ${categories
        .map(
          (cat) => `
          <button type="button" class="quiet-chip border-0 ${state.exerciseFilter === cat ? 'quiet-chip-accent' : ''}" style="cursor:pointer;" data-filter-cat="${escapeHtml(cat)}">
            ${escapeHtml(cat)}
          </button>
        `
        )
        .join('')}
      </div>

      <div id="exerciseResultsGrid" class="row g-3 exercise-grid-animate">
        ${renderExerciseCardsHtml(filtered)}
      </div>
    `;
  }

  function renderAnatomyDetailInner(activeMuscle) {
    const related = state.db.exercises.filter(
      (ex) => ex.primary_muscles.includes(activeMuscle.id) || ex.secondary_muscles.includes(activeMuscle.id)
    );
    return `
              <span class="quiet-chip quiet-chip-accent align-self-start mb-2">Zona seleccionada</span>
              <h2 class="fs-3 fw-medium mb-2">${escapeHtml(activeMuscle.name)}</h2>
              <p class="text-secondary-c mb-3" style="font-size:14px;">${escapeHtml(activeMuscle.benefit)}</p>
              <div class="glass-subcard p-3 mb-4">
                <div class="section-label mb-1">Cómo proteger la articulación</div>
                <div style="font-size:13px;">${escapeHtml(activeMuscle.tip)}</div>
              </div>
              <div class="section-label">Ejercicios recomendados (${related.length})</div>
              <div class="d-flex flex-column gap-2 pe-1" style="max-height: 460px; overflow-y: auto; overflow-x: hidden;">
                ${related
        .map(
          (ex) => `
                    <button type="button" class="glass-subcard p-2 px-3 text-start border-0 w-100 d-flex align-items-center justify-content-between gap-2 flex-shrink-0" style="color:var(--text-primary);cursor:pointer;min-width:0;" data-open-ex="${ex.id}">
                      <div class="d-flex align-items-center gap-3 flex-grow-1" style="min-width:0;">
                        <img src="${thumbSrc(ex)}" ${thumbAttr(ex)} alt="${escapeHtml(ex.name)}" class="ex-thumb-mini" style="background:#bfc5cb;" />
                        <div style="min-width:0;">
                          <div class="fw-medium text-truncate" style="font-size:14px;">${escapeHtml(ex.name)}</div>
                          <div class="text-muted-c font-mono-num" style="font-size:12px;">${ex.sets} × ${escapeHtml(ex.reps)} · Descanso ${ex.rest_seconds}s</div>
                        </div>
                      </div>
                      <span class="quiet-chip flex-shrink-0 ${ex.primary_muscles.includes(activeMuscle.id) ? 'quiet-chip-accent' : ''}">
                        ${ex.primary_muscles.includes(activeMuscle.id) ? 'Principal' : 'Secundario'}
                      </span>
                    </button>
                  `
        )
        .join('') || '<div class="text-muted-c">Sin ejercicios asociados</div>'
      }
              </div>`;
  }

  function renderAnatomyView() {
    const activeTab = state.anatomyTab === 'recovery' ? 'recovery' : 'map';
    const activeMuscle = window.PROFIT_MUSCLES[state.selectedMuscle] || window.PROFIT_MUSCLES.chest;

    return `
      <div class="view-enter">
        <div class="hero-glass-banner hb-body mb-3">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <h1 class="page-title">${activeTab === 'recovery' ? 'Recuperación activa' : 'Cuerpo y recuperación'}</h1>
              <p class="page-subtitle mb-0">${activeTab === 'recovery' ? 'Protocolos guiados conectados a la carga de tus rutinas' : '14 grupos musculares interactivos y protocolos de recuperación activa'}</p>
            </div>
            <div class="ios-segmented" id="anatomySeg" data-pos="${activeTab === 'recovery' ? '1' : '0'}" style="min-width:260px;height:38px;">
              <span class="ios-seg-thumb"></span>
              <button type="button" class="ios-seg-btn ${activeTab === 'map' ? 'active' : ''}" data-anatomy-tab="map">Mapa corporal</button>
              <button type="button" class="ios-seg-btn ${activeTab === 'recovery' ? 'active' : ''}" data-anatomy-tab="recovery">Recuperación</button>
            </div>
          </div>
        </div>

        <div id="anatomyTabContent">
          ${activeTab === 'recovery' ? renderRecoveryView(true) : `
        <div class="row g-3">
          <div class="col-xl-7">
            <div class="glass-card p-3 p-md-4 h-100" id="anatomyBodyMount">
              ${window.ProfitAnatomy.render({ primary: [activeMuscle.id], selected: activeMuscle.id, large: true, side: state.anatomySide || 'front' })}
            </div>
          </div>

          <div class="col-xl-5">
            <div class="glass-card p-3 p-md-4 h-100 d-flex flex-column" id="anatomyDetailMount">
              ${renderAnatomyDetailInner(activeMuscle)}
            </div>
          </div>
        </div>

        <div class="glass-card p-3 p-md-4 mt-3">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <div>
              <h2 class="fs-6 fw-medium m-0">Medidas corporales</h2>
              <div class="text-muted-c" style="font-size:12px;">Registro personal estilo Body Atlas (se guarda automáticamente)</div>
            </div>
            <span class="quiet-chip font-mono-num">cm</span>
          </div>
          ${window.MyWorkouts.renderMeasurementsGrid(state.user.id)}
        </div>
        `}
        </div>
      </div>
    `;
  }

  // ---- Rastreador de Carrera / Cardio con cronómetro de precisión (ms / 120fps rAF) ----
  function formatCardioClockHtml(ms = 0) {
    const totalMs = Math.max(0, Math.floor(ms));
    const totalSec = Math.floor(totalMs / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    const centi = Math.floor((totalMs % 1000) / 10);
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}<span style="font-size:26px;opacity:0.75;">.${String(centi).padStart(2, '0')}</span>`;
  }

  function renderCardioView() {
    const runs = window.MyWorkouts.getRuns(state.user.id);
    const totalKm = runs.reduce((a, r) => a + Number(r.distance_km || 0), 0);
    const elapsedMs = getCardioElapsedMs();
    const running = Boolean(state.cardioRunning);

    return `
      <div class="view-enter">
        <div class="hero-glass-banner hb-cardio mb-4">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <h1 class="page-title">Carrera y cardio</h1>
              <p class="page-subtitle mb-0">Cronómetro de precisión con milisegundos, ritmo y calorías</p>
            </div>
            <div class="d-flex flex-wrap align-items-center gap-2">
              <button type="button" class="quiet-chip quiet-chip-positive font-mono-num border-0" style="cursor:pointer;" data-jump-tab="nutrition">−${getTodayBurnedKcal(state.user.id)} kcal activas · Nutrición</button>
              <button type="button" class="quiet-chip quiet-chip-accent font-mono-num border-0" style="cursor:pointer;" data-jump-tab="tools">${totalKm.toFixed(1)} km · Progreso</button>
            </div>
          </div>
        </div>

        <div class="row g-3">
          <div class="col-lg-5">
            <div class="glass-card p-4 h-100 text-center d-flex flex-column justify-content-center">
              <div class="section-label mb-1">Cronómetro activo</div>
              <div class="font-mono-num mb-3" id="cardioClock" style="font-size:44px;font-weight:500;line-height:1;color:var(--accent-text);">${formatCardioClockHtml(elapsedMs)}</div>
              <div class="row g-2 mb-3 text-start">
                <div class="col-6">
                  <label class="section-label">Distancia (km)</label>
                  <input type="number" step="0.1" min="0.1" value="${state.cardioDist || 3.0}" id="cardioDistInput" class="form-control form-control-glass font-mono-num" />
                </div>
                <div class="col-6">
                  <label class="section-label">Modalidad</label>
                  <div class="ios-segmented" id="cardioSeg" data-pos="${state.cardioMode === 'Cinta' ? '1' : '0'}">
                    <span class="ios-seg-thumb"></span>
                    <button type="button" class="ios-seg-btn ${(state.cardioMode || 'Exterior') === 'Exterior' ? 'active' : ''}" data-cardio-mode="Exterior">Exterior</button>
                    <button type="button" class="ios-seg-btn ${state.cardioMode === 'Cinta' ? 'active' : ''}" data-cardio-mode="Cinta">Cinta</button>
                  </div>
                </div>
              </div>
              <div class="d-flex gap-2">
                <button type="button" class="${running ? 'btn-glass-secondary' : 'btn-glass-accent'} flex-grow-1" style="height:42px;" id="cardioToggleBtn">
                  <i data-lucide="${running ? 'pause' : 'play'}" style="width:15px;height:15px;"></i>${running ? 'Pausar' : 'Iniciar'}
                </button>
                <button type="button" class="btn-glass-secondary px-3" style="height:42px;" id="cardioResetBtn" aria-label="Reiniciar">
                  <i data-lucide="rotate-ccw" style="width:15px;height:15px;"></i>
                </button>
                <button type="button" class="btn-glass-primary flex-grow-1" style="height:42px;" id="cardioSaveBtn">Guardar sesión</button>
              </div>
            </div>
          </div>

          <div class="col-lg-7">
            <div class="glass-card p-3 p-md-4 h-100">
              <div class="d-flex align-items-center justify-content-between mb-3">
                <h2 class="fs-6 fw-medium m-0">Historial de sesiones</h2>
                <span class="font-mono-num text-muted-c" style="font-size:12px;">${runs.length} registros</span>
              </div>
              <div class="table-responsive">
                <table class="glass-table">
                  <thead>
                    <tr><th>Fecha</th><th>Modalidad</th><th class="text-end">Distancia</th><th class="text-end">Tiempo</th><th class="text-end">Ritmo</th></tr>
                  </thead>
                  <tbody>
                    ${runs
        .map(
          (r) => `
                      <tr>
                        <td class="font-mono-num text-secondary-c">${escapeHtml(r.date)}</td>
                        <td><span class="quiet-chip">${escapeHtml(r.mode)}</span></td>
                        <td class="text-end font-mono-num fw-medium">${Number(r.distance_km).toFixed(1)} km</td>
                        <td class="text-end font-mono-num">${window.MyWorkouts.formatDuration(r.duration_sec)}</td>
                        <td class="text-end font-mono-num" style="color:var(--accent-text);">${window.MyWorkouts.formatPace(r.distance_km, r.duration_sec)} /km</td>
                      </tr>
                    `
        )
        .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ---- GymMane: Nutrición y Macros (561 alimentos en español) ----
  function getTodayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  function getTodayWaterMl(userId) {
    const key = `profit_water_v1_${userId}_${getTodayKey()}`;
    return Math.max(0, Number(localStorage.getItem(key) ?? 1000));
  }

  function getTodayRecoveryCount(userId) {
    const key = `profit_recovery_v1_${userId}_${getTodayKey()}`;
    return Math.max(0, Number(localStorage.getItem(key) || 0));
  }

  function getTodayRecoveryLog(userId) {
    try {
      const key = `profit_recovery_log_v1_${userId}_${getTodayKey()}`;
      const raw = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (_) {
      return [];
    }
  }

  function recordRecoverySession(userId, title, durationSec) {
    const countKey = `profit_recovery_v1_${userId}_${getTodayKey()}`;
    const logKey = `profit_recovery_log_v1_${userId}_${getTodayKey()}`;
    const nextCount = getTodayRecoveryCount(userId) + 1;
    localStorage.setItem(countKey, String(nextCount));
    const log = getTodayRecoveryLog(userId);
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    log.unshift({ title, duration_sec: Number(durationSec) || 60, at: hhmm });
    localStorage.setItem(logKey, JSON.stringify(log.slice(0, 20)));
    return nextCount;
  }

  const activeRecovery = {
    interval: null,
    title: '',
    totalSec: 0,
    leftSec: 0,
    paused: false
  };

  function recoveryCue(title, elapsedSec) {
    if (/respir|breathing|medit|box|descanso|sueñ/i.test(title)) {
      const phase = elapsedSec % 12;
      if (phase < 4) return 'Inhala profundo por la nariz…';
      if (phase < 8) return 'Mantén el aire con calma…';
      return 'Exhala lento por la boca…';
    }
    const cycle = Math.floor(elapsedSec / 30) % 2;
    return cycle === 0 ? 'Mantén la postura y relaja los hombros' : 'Cambia de lado o ajusta la tensión suavemente';
  }

  function removeFloatingRecoveryPill() {
    const pill = document.getElementById('recFloatingPill');
    if (!pill) return;
    pill.classList.add('is-leaving');
    setTimeout(() => pill.remove(), 200);
  }

  function ensureFloatingRecoveryPill() {
    if (!activeRecovery.interval && !activeRecovery.leftSec) {
      removeFloatingRecoveryPill();
      return;
    }
    let pill = document.getElementById('recFloatingPill');
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'recFloatingPill';
      pill.className = 'mw-rest-pill rec-float-pill';
      pill.innerHTML = `
        <button type="button" class="rec-fp-jump" id="recFpJump" aria-label="Ir a recuperación">
          <span class="status-dot dot-accent" id="recFpDot"></span>
          <span class="rec-fp-title" id="recFpTitle"></span>
          <span class="font-mono-num fw-semibold rec-fp-clock" id="recFpClock">00:00</span>
        </button>
        <div class="d-flex align-items-center gap-1 flex-shrink-0">
          <button type="button" class="mw-pill-btn" id="recFpPause" aria-label="Pausar o reanudar">❚❚</button>
          <button type="button" class="mw-pill-btn rec-fp-done" id="recFpDone" aria-label="Completar ahora">✓</button>
          <button type="button" class="mw-pill-btn" id="recFpClose" aria-label="Cancelar sesión">×</button>
        </div>`;
      document.body.appendChild(pill);
      pill.querySelector('#recFpJump')?.addEventListener('click', () => {
        state.tab = 'anatomy';
        state.anatomyTab = 'recovery';
        history.replaceState(null, '', '#/cuerpo');
        renderAppShell();
      });
      pill.querySelector('#recFpPause')?.addEventListener('click', (e) => {
        e.stopPropagation();
        activeRecovery.paused = !activeRecovery.paused;
        updateActiveRecoveryDom();
      });
      pill.querySelector('#recFpDone')?.addEventListener('click', (e) => {
        e.stopPropagation();
        completeActiveRecovery();
      });
      pill.querySelector('#recFpClose')?.addEventListener('click', (e) => {
        e.stopPropagation();
        stopRecoveryTimer();
        if (state.tab === 'recovery' || (state.tab === 'anatomy' && state.anatomyTab === 'recovery')) renderView();
      });
    }
    const titleEl = document.getElementById('recFpTitle');
    const clockEl = document.getElementById('recFpClock');
    const pauseEl = document.getElementById('recFpPause');
    const dotEl = document.getElementById('recFpDot');
    if (titleEl) titleEl.textContent = activeRecovery.title || 'Recuperación';
    if (clockEl) clockEl.textContent = formatClock(activeRecovery.leftSec);
    if (pauseEl) pauseEl.textContent = activeRecovery.paused ? '▶' : '❚❚';
    if (dotEl) dotEl.style.opacity = activeRecovery.paused ? '0.4' : '1';
  }

  function stopRecoveryTimer() {
    if (activeRecovery.interval) {
      clearInterval(activeRecovery.interval);
      activeRecovery.interval = null;
    }
    activeRecovery.title = '';
    activeRecovery.totalSec = 0;
    activeRecovery.leftSec = 0;
    activeRecovery.paused = false;
    removeFloatingRecoveryPill();
  }

  function completeActiveRecovery() {
    const title = activeRecovery.title || 'Recuperación activa';
    const dur = activeRecovery.totalSec || 60;
    stopRecoveryTimer();
    recordRecoverySession(state.user.id, title, dur);
    if (window.ProfitAPI?.syncRecoverySession) {
      window.ProfitAPI.syncRecoverySession({ title, duration_sec: dur }).catch(() => { });
    }
    if (window.MyWorkouts?.burst) window.MyWorkouts.burst();
    showToast('Recuperación completada', `${title} registrada en tu progreso de hoy`);
    checkAndCelebrateNewBadges(true);
    if (state.tab === 'recovery' || (state.tab === 'anatomy' && state.anatomyTab === 'recovery')) renderView();
  }

  function updateActiveRecoveryDom() {
    const clock = document.getElementById('recActiveClock');
    const bar = document.getElementById('recActiveBar');
    const cue = document.getElementById('recActiveCue');
    const pauseBtn = document.getElementById('recPauseBtn');
    if (clock) clock.textContent = formatClock(activeRecovery.leftSec);
    const pct = activeRecovery.totalSec
      ? Math.min(100, Math.round(((activeRecovery.totalSec - activeRecovery.leftSec) / activeRecovery.totalSec) * 100))
      : 0;
    if (bar) bar.style.width = `${pct}%`;
    if (cue) {
      const elapsed = Math.max(0, activeRecovery.totalSec - activeRecovery.leftSec);
      cue.textContent = activeRecovery.paused ? 'Sesión en pausa' : recoveryCue(activeRecovery.title, elapsed);
    }
    if (pauseBtn) pauseBtn.textContent = activeRecovery.paused ? 'Reanudar' : 'Pausar';
    ensureFloatingRecoveryPill();
  }

  function startRecoverySession(title, sec) {
    stopRecoveryTimer();
    activeRecovery.title = title;
    activeRecovery.totalSec = Math.max(10, Number(sec) || 60);
    activeRecovery.leftSec = activeRecovery.totalSec;
    activeRecovery.paused = false;
    activeRecovery.interval = setInterval(() => {
      if (activeRecovery.paused) return;
      activeRecovery.leftSec = Math.max(0, activeRecovery.leftSec - 1);
      if (activeRecovery.leftSec <= 0) {
        completeActiveRecovery();
        return;
      }
      updateActiveRecoveryDom();
    }, 1000);
    ensureFloatingRecoveryPill();
    showToast('Sesión iniciada', `${title} · ${Math.round(activeRecovery.totalSec / 60)} min`);
    if (state.tab === 'recovery' || (state.tab === 'anatomy' && state.anatomyTab === 'recovery')) renderView();
  }

  function getTodayBurnedKcal(userId) {
    const today = getTodayKey();
    let kcal = 0;
    // Calorías de sesiones de Cardio registradas hoy
    try {
      const runs = window.MyWorkouts ? window.MyWorkouts.getRuns(userId) : [];
      runs.forEach((r) => {
        if (!r.date || r.date.startsWith(today)) {
          kcal += Number(r.kcal || r.calories || 0);
        }
      });
    } catch (_) { }
    // Calorías estimadas de rutinas completadas hoy
    try {
      const completed = (state.db.assignments || []).filter(
        (a) => a.student_id === userId && a.status === 'completed'
      );
      completed.forEach((a) => {
        const rt = (state.db.routines || []).find((r) => r.id === a.routine_id);
        if (!rt) return;
        rt.exercises.forEach((exId) => {
          const ex = (state.db.exercises || []).find((e) => e.id === exId);
          if (ex) kcal += Number(ex.calories_est || 0);
        });
      });
    } catch (_) { }
    return Math.round(kcal);
  }

  function renderNutritionView() {
    const query = (state.foodQuery || '').trim().toLowerCase();
    const catFilter = state.foodCat || 'all';
    const allFoods = (window.GYMMANE_DATA && window.GYMMANE_DATA.foods) || [];
    const FOOD_CATS = [
      { id: 'all', label: 'Todos', match: () => true },
      { id: 'fruit', label: 'Frutas', match: (f) => f.cat === 'fruit' },
      { id: 'veg', label: 'Verduras', match: (f) => f.cat === 'veg' },
      { id: 'protein', label: 'Proteínas', match: (f) => ['meat', 'fish', 'egg', 'legume'].includes(f.cat) },
      { id: 'dairy', label: 'Lácteos', match: (f) => f.cat === 'dairy' },
      { id: 'grain', label: 'Granos', match: (f) => ['grain', 'nut'].includes(f.cat) }
    ];
    const activeCatObj = FOOD_CATS.find((c) => c.id === catFilter) || FOOD_CATS[0];
    const filteredFoods = allFoods.filter((f) => activeCatObj.match(f) && (!query || f.name.toLowerCase().includes(query)));
    const results = filteredFoods.slice(0, 24);
    const log = window.GymMane.getLog(state.user.id);
    const t = window.GymMane.totals(log);
    const g = window.GymMane.GOALS;

    const macroBar = (label, val, goal, unit, color) => {
      const pct = Math.min(100, Math.round((val / Math.max(1, goal)) * 100));
      return `
        <div class="glass-subcard p-3">
          <div class="d-flex justify-content-between mb-1" style="font-size:12px;">
            <span class="text-muted-c">${label}</span>
            <span class="font-mono-num">${val} / ${goal} ${unit}</span>
          </div>
          <div class="glass-progress">
            <div class="glass-progress-bar" style="width:${pct}%;background:${color};"></div>
          </div>
        </div>
      `;
    };

    const waterMl = getTodayWaterMl(state.user.id);
    const waterGoalMl = 2500;
    const waterPct = Math.min(100, Math.round((waterMl / waterGoalMl) * 100));
    const burnedToday = getTodayBurnedKcal(state.user.id);
    const remainingKcal = Math.max(0, g.k + burnedToday - t.k);

    return `
      <div class="view-enter">
        <div class="hero-glass-banner hb-nutrition mb-4">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <h1 class="page-title">Alimentación diaria</h1>
              <p class="page-subtitle mb-0">Conectada con tu gasto de rutinas y cardio de hoy</p>
            </div>
            <div class="d-flex flex-wrap align-items-center gap-2">
              ${burnedToday > 0 ? `<span class="quiet-chip quiet-chip-positive font-mono-num">−${burnedToday} kcal activas</span>` : ''}
              <span class="quiet-chip font-mono-num">Restan ${remainingKcal} kcal</span>
              <span class="quiet-chip quiet-chip-accent font-mono-num">${t.k} kcal hoy</span>
            </div>
          </div>
        </div>

        <div class="row g-2 mb-4">
          <div class="col-6 col-md-3">${macroBar('Calorías', t.k, g.k, 'kcal', 'var(--accent)')}</div>
          <div class="col-6 col-md-3">${macroBar('Proteína', t.p, g.p, 'g', 'var(--positive)')}</div>
          <div class="col-6 col-md-3">${macroBar('Carbohidratos', t.c, g.c, 'g', 'var(--warning)')}</div>
          <div class="col-6 col-md-3">${macroBar('Grasas', t.f, g.f, 'g', 'var(--info)')}</div>
        </div>

        <div class="row g-3 mb-3">
          <div class="col-md-6">
            <div class="glass-card p-3 d-flex align-items-center gap-3">
              <img src="assets/gymmane/img/vessel-water.webp" alt="Agua" class="gm-vessel-img" />
              <div class="flex-grow-1 min-w-0">
                <div class="section-label mb-0">Hidratación diaria</div>
                <div class="stat-value" id="nutritionWaterStat" style="font-size:24px;">${(waterMl / 1000).toFixed(2).replace(/0$/, '')} <span class="text-muted-c" style="font-size:13px;font-family:var(--font-mono);">/ 2.5 L · ${waterPct}%</span></div>
              </div>
              <div class="d-flex align-items-center gap-1 flex-shrink-0">
                <button type="button" class="quiet-chip border-0" style="cursor:pointer;padding:4px 10px;" data-water-delta="-250" aria-label="Restar 250 ml">−</button>
                <button type="button" class="quiet-chip quiet-chip-accent border-0" style="cursor:pointer;padding:4px 10px;" data-water-delta="250" aria-label="Sumar 250 ml">+ 250ml</button>
              </div>
            </div>
          </div>
          <div class="col-md-6">
            <div class="glass-card p-3 d-flex align-items-center gap-3">
              <img src="assets/gymmane/img/vessel-shake.webp" alt="Batido de proteína" class="gm-vessel-img" />
              <div class="flex-grow-1 min-w-0">
                <div class="section-label mb-0">Batido post-entreno</div>
                <div class="stat-value" style="font-size:24px;">32g <span class="text-muted-c" style="font-size:13px;font-family:var(--font-mono);">proteína · 130 kcal</span></div>
              </div>
              <button type="button" class="quiet-chip quiet-chip-positive border-0 flex-shrink-0" style="cursor:pointer;padding:4px 10px;" id="addProteinShakeBtn">+ Registrar</button>
            </div>
          </div>
        </div>

        <div class="glass-card p-3 p-md-4 mb-3" style="overflow:visible;position:relative;z-index:20;">
          <div class="section-label mb-2">Comidas rápidas</div>
          <div class="row g-2">
            ${[
        {
          id: 'pe-pollo', name: 'Arroz con pollo', k: 560, p: 34, c: 68, f: 16,
          svg: `<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true">
                  <rect width="48" height="48" rx="11" fill="rgba(22,163,74,0.12)"/>
                  <ellipse cx="24" cy="31" rx="17" ry="6.5" fill="rgba(0,0,0,0.22)"/>
                  <path d="M6.5 25.5c0 8.5 7.2 13 17.5 13s17.5-4.5 17.5-13H6.5z" fill="#e2e8f0"/>
                  <path d="M6.5 25.5c0 8.5 7.2 13 17.5 13s17.5-4.5 17.5-13H6.5z" fill="none" stroke="#94a3b8" stroke-width="1"/>
                  <ellipse cx="24" cy="25" rx="17.5" ry="6" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.9"/>
                  <ellipse cx="24" cy="24.6" rx="14.6" ry="4.5" fill="#4d7c0f"/>
                  <path d="M11 24.4c2-6.5 9-9.5 15.5-8.5 5 .8 9.2 4.2 10.5 8.5-4.5 3.6-21.5 3.6-26 0z" fill="#65a30d"/>
                  <path d="M12.5 24c2.8-5 8.5-7 13.5-6.2 4.3.7 7.6 2.8 9.2 6.2" fill="#84cc16" opacity="0.72"/>
                  <rect x="16" y="21.5" width="2.5" height="2" rx="0.5" fill="#f97316"/>
                  <rect x="27" y="22.8" width="2.6" height="1.9" rx="0.5" fill="#ea580c"/>
                  <rect x="21" y="24" width="2.4" height="1.7" rx="0.4" fill="#ef4444"/>
                  <circle cx="19" cy="20.4" r="1.2" fill="#22c55e"/>
                  <circle cx="24.5" cy="22.5" r="1.1" fill="#16a34a"/>
                  <circle cx="31" cy="22" r="1" fill="#4ade80"/>
                  <path d="M23 15.5c2.2-2.6 7.4-2.8 10.2-.4 2.1 1.8 1.5 4.9-1.1 5.8-2.4.8-5.5.1-7.8-1.4l-3.8 1.5c-1 .4-1.8-.8-1-1.6l3.5-3.9z" fill="#b45309"/>
                  <path d="M24.2 15.8c1.9-1.9 5.9-2 8.1-.1 1.2 1 1 2.7-.2 3.4-2 .9-4.7.2-6.7-1.1z" fill="#d97706"/>
                  <ellipse cx="29.2" cy="16.4" rx="2.1" ry="0.8" transform="rotate(-10 29.2 16.4)" fill="#fde68a" opacity="0.55"/>
                  <circle cx="18.9" cy="20.6" r="1.2" fill="#fef3c7"/>
                  <path d="M10.5 23c1.6-2.1 4.2-2.1 5.2-.5-1.1 1.5-3.5 1.8-5.2.5z" fill="#a3e635" stroke="#4d7c0f" stroke-width="0.6"/>
                </svg>`
        },
        {
          id: 'pe-plancha', name: 'Pollo a la plancha + papa', k: 420, p: 42, c: 38, f: 9,
          svg: `<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true">
                  <rect width="48" height="48" rx="11" fill="rgba(232,106,58,0.12)"/>
                  <ellipse cx="24" cy="28.5" rx="18" ry="12.5" fill="rgba(0,0,0,0.22)"/>
                  <ellipse cx="24" cy="25.5" rx="18.2" ry="12.2" fill="#e2e8f0" stroke="#94a3b8" stroke-width="0.9"/>
                  <ellipse cx="24" cy="25.2" rx="15" ry="9.4" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.8"/>
                  <path d="M13 21.5c1-3.4 4.2-4.8 6.8-3 1.4 1 1.2 3-.6 4.4-2.2 1.8-6.8 1.6-6.2-1.4z" fill="#4ade80"/>
                  <path d="M15.5 20.5c1.5-2.6 4.2-3 5.7-1.2" stroke="#16a34a" stroke-width="0.9" fill="none" stroke-linecap="round"/>
                  <ellipse cx="16.5" cy="25.6" rx="4.2" ry="2.8" fill="#ef4444"/>
                  <ellipse cx="16.5" cy="25.6" rx="2.9" ry="1.8" fill="#f87171"/>
                  <path d="M13.8 25c2.2-5 11.4-6.4 14.3-2 2.4 3.6.2 8.2-5.4 8.6-5.2.4-10.3-2.1-8.9-6.6z" fill="#c2632b"/>
                  <path d="M15 24.4c1.9-3.9 9.7-5 12-1.4 1.6 2.5-.2 6.2-4.6 6.5-4.3.3-8.6-1.7-7.4-5.1z" fill="#e08c4d"/>
                  <path d="M17.2 21.8l4.8 5.8M20.6 20.8l4.6 5.6M24 20.8l3.5 4.3" stroke="#7c2d12" stroke-width="1.3" stroke-linecap="round" opacity="0.72"/>
                  <ellipse cx="32.2" cy="27.2" rx="5.2" ry="3.8" fill="#eab308"/>
                  <ellipse cx="32" cy="26.6" rx="4.5" ry="3.1" fill="#facc15"/>
                  <ellipse cx="30" cy="23.2" rx="4.4" ry="3" fill="#fde047" stroke="#ca8a04" stroke-width="0.6"/>
                  <circle cx="29.4" cy="22.8" r="0.7" fill="#16a34a"/>
                  <circle cx="31.5" cy="23.8" r="0.6" fill="#16a34a"/>
                  <circle cx="32.8" cy="26.4" r="0.6" fill="#15803d"/>
                </svg>`
        },
        {
          id: 'pe-huevos', name: '3 huevos revueltos', k: 220, p: 18, c: 2, f: 15,
          svg: `<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true">
                  <rect width="48" height="48" rx="11" fill="rgba(245,158,11,0.13)"/>
                  <ellipse cx="24" cy="28.5" rx="17.5" ry="12" fill="rgba(0,0,0,0.22)"/>
                  <ellipse cx="24" cy="25.5" rx="18" ry="12" fill="#e2e8f0" stroke="#94a3b8" stroke-width="0.9"/>
                  <ellipse cx="24" cy="25.2" rx="14.8" ry="9.2" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.8"/>
                  <path d="M27.5 18.2l8.5 3.6c1 .4 1.3 1.5.7 2.4l-2.8 4.4c-.5.8-1.5 1-2.4.7l-7.2-3.2 3.2-7.9z" fill="#b45309"/>
                  <path d="M27.2 18.6l7.6 3.2c.6.3.8 1 .4 1.6l-2.5 3.9c-.4.6-1.1.8-1.7.5l-6.4-2.8 2.6-6.4z" fill="#d97706"/>
                  <path d="M11 26.5c-.6-3.6 2.8-7.4 7.6-7.6 2-.1 3.7-2.2 6.8-1.4 3.4.9 5.6 4.2 5.2 7.2-.4 3.4-4 5.8-8.8 5.9-5 .2-10.2-1.1-10.8-4.1z" fill="#f59e0b"/>
                  <path d="M12.6 24.4c0-2.6 2.8-4.8 5.8-4.5 1.9.2 3 2.5 1.8 4.2-1.3 1.9-4.5 2.4-6.4 1.5-.8-.3-1.2-.7-1.2-1.2z" fill="#fde047"/>
                  <path d="M19.2 21.8c1.1-2.4 4.8-3.6 7.4-2.1 2.2 1.2 2.4 4 .5 5.4-2.1 1.6-6.4 1.3-7.6-.8-.5-.8-.6-1.7-.3-2.5z" fill="#fef08a"/>
                  <path d="M16.6 26.8c2.2-1.8 6.4-2.1 8.5-.2 1.5 1.3 1.2 3.1-.7 3.8-2.4.9-6.6.7-8-1.1-.6-.8-.5-1.9.2-2.5z" fill="#fbbf24"/>
                  <circle cx="16.5" cy="23.2" r="0.8" fill="#15803d"/>
                  <circle cx="22.8" cy="21.5" r="0.8" fill="#15803d"/>
                  <circle cx="25.2" cy="25.6" r="0.7" fill="#15803d"/>
                  <circle cx="19.8" cy="27.8" r="0.7" fill="#16a34a"/>
                </svg>`
        },
        {
          id: 'pe-avena', name: 'Avena con plátano', k: 310, p: 10, c: 56, f: 5,
          svg: `<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true">
                  <rect width="48" height="48" rx="11" fill="rgba(250,204,21,0.12)"/>
                  <ellipse cx="24" cy="33.5" rx="13" ry="4.5" fill="rgba(0,0,0,0.22)"/>
                  <path d="M31.5 18.8l8.8-8.2c.8-.7 2-.3 2.1.8 0 .5-.2 1-.6 1.4l-8.2 8.2" fill="none" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round"/>
                  <path d="M9.5 22c0 8.5 5.8 14 14.5 14S38.5 30.5 38.5 22H9.5z" fill="#cbd5e1"/>
                  <path d="M10.5 25c1.2 6.8 6.4 10.6 13.5 10.6S36.3 31.8 37.5 25H10.5z" fill="#94a3b8" opacity="0.45"/>
                  <ellipse cx="24" cy="22" rx="14.5" ry="5.5" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.8"/>
                  <ellipse cx="24" cy="22" rx="12.6" ry="4.3" fill="#e7cfa8"/>
                  <path d="M14.5 22.3c3.5-1.6 8.5-2.1 13.5-1.2" stroke="#d4b07e" stroke-width="1.3" fill="none" stroke-linecap="round"/>
                  <ellipse cx="17.8" cy="21.4" rx="3.4" ry="2.2" transform="rotate(-14 17.8 21.4)" fill="#fef08a" stroke="#eab308" stroke-width="0.7"/>
                  <ellipse cx="22.8" cy="20.4" rx="3.6" ry="2.3" transform="rotate(-4 22.8 20.4)" fill="#fef9c3" stroke="#eab308" stroke-width="0.7"/>
                  <ellipse cx="28" cy="21.1" rx="3.5" ry="2.2" transform="rotate(10 28 21.1)" fill="#fef08a" stroke="#eab308" stroke-width="0.7"/>
                  <ellipse cx="24" cy="23.5" rx="3.2" ry="2" fill="#fde047" stroke="#ca8a04" stroke-width="0.6"/>
                  <circle cx="17.6" cy="21.4" r="0.45" fill="#a16207"/>
                  <circle cx="22.9" cy="20.5" r="0.45" fill="#a16207"/>
                  <circle cx="28.1" cy="21.2" r="0.45" fill="#a16207"/>
                  <circle cx="24" cy="23.5" r="0.45" fill="#a16207"/>
                  <circle cx="14.5" cy="23.2" r="0.55" fill="#92400e"/>
                  <circle cx="32.2" cy="22.6" r="0.55" fill="#92400e"/>
                  <circle cx="20.4" cy="23.8" r="0.5" fill="#92400e"/>
                </svg>`
        },
        {
          id: 'pe-atun', name: 'Atún con galletas', k: 280, p: 26, c: 24, f: 8,
          svg: `<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true">
                  <rect width="48" height="48" rx="11" fill="rgba(56,189,248,0.12)"/>
                  <ellipse cx="18.5" cy="35" rx="10.5" ry="3.2" fill="rgba(0,0,0,0.24)"/>
                  <rect x="7.5" y="19.5" width="22" height="14" rx="2.8" fill="#0284c7"/>
                  <rect x="7.5" y="24" width="22" height="5.2" fill="#0369a1" opacity="0.55"/>
                  <rect x="11" y="25.2" width="10" height="2.4" rx="1" fill="#e0f2fe" opacity="0.88"/>
                  <ellipse cx="18.5" cy="33.5" rx="11" ry="2.8" fill="#38bdf8"/>
                  <ellipse cx="18.5" cy="19.5" rx="11" ry="3.6" fill="#e2e8f0" stroke="#94a3b8" stroke-width="0.9"/>
                  <ellipse cx="18.5" cy="19.5" rx="9.2" ry="2.5" fill="#fda4af"/>
                  <path d="M12 19.3c2-.9 4.5-.8 6.5.2 2.2-.9 4.4-.6 6.2.3" stroke="#e11d48" stroke-width="0.9" fill="none" stroke-linecap="round" opacity="0.5"/>
                  <path d="M14.5 18.4c1.3-.4 3-.4 4.2.2M19.8 20.4c1.5-.3 3-.2 4.1.2" stroke="#ffe4e6" stroke-width="0.8" stroke-linecap="round"/>
                  <path d="M19 16.5c2.2-5 6.8-7.2 10.6-5.2 1.2.6 1.2 2-.1 2.7l-9 3.6" fill="#cbd5e1" stroke="#64748b" stroke-width="0.8"/>
                  <rect x="27" y="23.5" width="12.5" height="11" rx="2" transform="rotate(8 33.2 29)" fill="#d97706"/>
                  <rect x="29.5" y="21.5" width="12.5" height="11" rx="2" transform="rotate(-5 35.7 27)" fill="#f59e0b" stroke="#fde68a" stroke-width="0.7"/>
                  <circle cx="33" cy="24.8" r="0.65" fill="#92400e"/>
                  <circle cx="36" cy="24.5" r="0.65" fill="#92400e"/>
                  <circle cx="39" cy="24.2" r="0.65" fill="#92400e"/>
                  <circle cx="33.3" cy="27.5" r="0.65" fill="#92400e"/>
                  <circle cx="36.3" cy="27.2" r="0.65" fill="#92400e"/>
                  <circle cx="39.3" cy="26.9" r="0.65" fill="#92400e"/>
                  <circle cx="33.6" cy="30.2" r="0.65" fill="#92400e"/>
                  <circle cx="36.6" cy="29.9" r="0.65" fill="#92400e"/>
                </svg>`
        },
        {
          id: 'pe-ceviche', name: 'Ceviche clásico', k: 340, p: 36, c: 32, f: 6,
          svg: `<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true">
                  <rect width="48" height="48" rx="11" fill="rgba(14,165,233,0.12)"/>
                  <ellipse cx="24" cy="33" rx="15" ry="5" fill="rgba(0,0,0,0.22)"/>
                  <path d="M6.5 23c0 9 7 14 17.5 14S41.5 32 41.5 23H6.5z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="0.9"/>
                  <ellipse cx="24" cy="23" rx="17.5" ry="6.2" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.9"/>
                  <ellipse cx="24" cy="23.2" rx="15" ry="4.8" fill="#fefce8"/>
                  <ellipse cx="24" cy="23.4" rx="13.8" ry="4.1" fill="#ecfccb" opacity="0.72"/>
                  <path d="M30.5 22.8c2.2-1.8 6.4-1.5 7.2 1.2-1.2 2-5.6 2.3-7.2-1.2z" fill="#f97316"/>
                  <path d="M29.8 20.4c2.1-1.5 5.4-1.3 6.2.8-1 1.6-4.7 1.8-6.2-.8z" fill="#fb923c"/>
                  <rect x="16" y="19.5" width="5.5" height="4.4" rx="1.4" transform="rotate(-8 18.7 21.7)" fill="#ffffff" stroke="#e2e8f0" stroke-width="0.7"/>
                  <rect x="21.8" y="21.2" width="5.8" height="4.5" rx="1.4" transform="rotate(6 24.7 23.4)" fill="#f8fafc" stroke="#e2e8f0" stroke-width="0.7"/>
                  <rect x="19" y="22.8" width="5" height="3.8" rx="1.3" fill="#ffffff" stroke="#e2e8f0" stroke-width="0.7"/>
                  <circle cx="13.2" cy="22.2" r="1.6" fill="#fde047"/>
                  <circle cx="15.2" cy="24.2" r="1.6" fill="#facc15"/>
                  <circle cx="12.2" cy="24.4" r="1.4" fill="#fef08a"/>
                  <circle cx="17.2" cy="25.6" r="1.3" fill="#fef9c3"/>
                  <circle cx="28.2" cy="25.4" r="1.2" fill="#fde68a"/>
                  <path d="M18.2 18.8c3.2-2.2 7.8-2.2 10.6.4" stroke="#a21caf" stroke-width="1.3" fill="none" stroke-linecap="round"/>
                  <path d="M20 20.4c2.6-1.6 6.2-1.5 8.4.4" stroke="#c026d3" stroke-width="1.1" fill="none" stroke-linecap="round"/>
                  <path d="M26 18.5c1.8-2.2 4.6-2 5.4.4-1.5 1.3-4.1 1.4-5.4-.4z" fill="#22c55e"/>
                </svg>`
        }
      ].map((q) => {
        const payload = JSON.stringify({ id: q.id, name: q.name, k: q.k, p: q.p, c: q.c, f: q.f });
        return `
              <div class="col-6 col-md-4 col-xl-2">
                <button type="button" class="glass-subcard quick-food-card p-2 w-100 h-100 border-0 text-start d-flex align-items-center gap-2" style="cursor:pointer;color:var(--text-primary);" data-quick-food='${payload}'>
                  <span class="flex-shrink-0">${q.svg}</span>
                  <span class="min-w-0">
                    <span class="d-block fw-medium text-truncate" style="font-size:12px;">${escapeHtml(q.name)}</span>
                    <span class="d-block font-mono-num text-muted-c" style="font-size:10.5px;">${q.k} kcal · P ${q.p}g</span>
                  </span>
                </button>
              </div>`;
      }).join('')}
          </div>
          <form id="customFoodForm" class="row g-2 align-items-end pt-3 mt-3 border-top" style="border-color:var(--glass-border)!important;" autocomplete="off">
            <div class="col-12 col-sm-4 cf-suggest-wrap">
              <div class="d-flex justify-content-between align-items-center mb-1">
                <label class="section-label mb-0" style="font-size:10.5px;">Comida personalizada</label>
                <span id="cfAutoHint" class="text-accent" style="font-size:10px;display:none;">Auto-completado</span>
              </div>
              <input type="text" id="cfName" class="form-control form-control-glass w-100" placeholder="Busca un plato" required autocomplete="off" />
              <div id="cfSuggest" class="cf-suggest-list d-none" role="listbox" aria-label="Sugerencias de comidas peruanas"></div>
            </div>
            <div class="col-4 col-sm-2">
              <label class="section-label mb-1" style="font-size:10.5px;">kcal</label>
              <input type="number" id="cfKcal" class="form-control form-control-glass w-100 font-mono-num" min="0" placeholder="450" required />
            </div>
            <div class="col-4 col-sm-2">
              <label class="section-label mb-1" style="font-size:10.5px;">Prot (g)</label>
              <input type="number" id="cfProt" class="form-control form-control-glass w-100 font-mono-num" min="0" placeholder="30" />
            </div>
            <div class="col-4 col-sm-2">
              <label class="section-label mb-1" style="font-size:10.5px;">Carbs (g)</label>
              <input type="number" id="cfCarb" class="form-control form-control-glass w-100 font-mono-num" min="0" placeholder="50" />
            </div>
            <div class="col-12 col-sm-2 d-grid">
              <button type="submit" class="btn-glass-accent justify-content-center" style="height:38px;font-size:12.5px;">Agregar</button>
            </div>
          </form>
        </div>

        <div class="row g-3">
          <div class="col-lg-7">
            <div class="glass-card p-3 p-md-4 h-100">
              <div class="d-flex flex-wrap gap-1 mb-3">
                ${FOOD_CATS.map(
        (c) => `
                  <button type="button" class="quiet-chip border-0 ${catFilter === c.id ? 'quiet-chip-accent' : ''}" style="cursor:pointer;" data-food-cat="${c.id}">
                    ${c.label}
                  </button>
                `
      ).join('')}
                <span id="foodCountLabel" class="ms-auto font-mono-num text-muted-c align-self-center" style="font-size:11px;">${filteredFoods.length} alimentos</span>
              </div>
              <div class="mb-3">
                <input type="text" id="foodSearchInput" class="form-control form-control-glass w-100" placeholder="Buscar alimento (pollo, brócoli, plátano, salmón...)" value="${escapeHtml(state.foodQuery || '')}" />
              </div>
              <div class="row g-2 food-grid-animate" id="foodResultsGrid">
                ${results
        .map(
          (f) => `
                  <div class="col-sm-6">
                    <div class="glass-subcard p-2 px-3 d-flex align-items-center justify-content-between gap-2 h-100">
                      <div class="d-flex align-items-center gap-2" style="min-width:0;">
                        ${f.img
              ? `<img src="${f.img}" alt="${escapeHtml(f.name)}" style="width:38px;height:38px;object-fit:contain;border-radius:8px;background:rgba(255,255,255,0.04);flex-shrink:0;" />`
              : `<div style="width:38px;height:38px;border-radius:8px;background:var(--glass-subtle);border:1px solid var(--glass-border);flex-shrink:0;"></div>`
            }
                        <div style="min-width:0;">
                          <div class="fw-medium text-truncate" style="font-size:13px;">${escapeHtml(f.name)}</div>
                          <div class="font-mono-num text-muted-c" style="font-size:11px;">${f.k} kcal · P ${f.p}g</div>
                        </div>
                      </div>
                      <button type="button" class="quiet-chip quiet-chip-accent border-0 flex-shrink-0" style="cursor:pointer;padding:3px 9px;" data-add-food="${escapeHtml(f.id)}">+</button>
                    </div>
                  </div>
                `
        )
        .join('')}
              </div>
            </div>
          </div>

          <div class="col-lg-5">
            <div class="glass-card p-3 p-md-4 h-100">
              <div class="d-flex align-items-center justify-content-between mb-3">
                <h2 class="fs-6 fw-medium m-0">Diario de hoy</h2>
                <span class="font-mono-num text-muted-c" style="font-size:12px;">${log.length} ${log.length === 1 ? 'alimento' : 'alimentos'}</span>
              </div>
              <div class="d-flex flex-column gap-2" style="max-height:420px;overflow-y:auto;">
                ${log
        .map(
          (it) => `
                    <div class="glass-subcard p-2 px-3 d-flex align-items-center justify-content-between gap-2 flex-shrink-0 food-log-row ${state.lastAddedFoodUid === it.uid ? 'is-new' : ''}" data-food-row="${it.uid}">
                      <div style="min-width:0;">
                        <div class="fw-medium text-truncate" style="font-size:13px;">${escapeHtml(it.name)}</div>
                        <div class="font-mono-num text-muted-c" style="font-size:11px;">${it.g}g · ${it.k} kcal · P ${it.p}g C ${it.c}g G ${it.f}g</div>
                      </div>
                      <button type="button" class="btn-glass-secondary px-2 flex-shrink-0" style="width:28px;height:28px;padding:0;font-size:14px;border-radius:50%;" data-del-food="${it.uid}" aria-label="Quitar">×</button>
                    </div>
                  `
        )
        .join('') || '<div class="text-muted-c text-center py-4">Agrega alimentos desde el buscador</div>'
      }
              </div>
            </div>
          </div>
        </div>

        ${(() => {
          const obW = window.ProfitOnboarding?.load?.(state.user.id)?.weightKg;
          const bwList = window.OpenGymTools?.loadBodyWeight?.(state.user.id) || [];
          const weightKg = Number(obW) || Number(bwList[bwList.length - 1]?.kg) || 72;
          const burnedToday = typeof getTodayBurnedKcal === 'function' ? Number(getTodayBurnedKcal(state.user.id) || 0) : 0;
          const netKcal = Math.max(0, Math.round(t.k - burnedToday));
          const surplus = Math.round(t.k - burnedToday - g.k);
          const isOver = surplus > 0;
          const targetKcal = isOver ? surplus : netKcal;
          const activities = [
            { name: 'Saltar soga / HIIT', met: 10.5, icon: 'zap', tab: 'cardio', hint: 'Alta intensidad' },
            { name: 'Trote continuo', met: 8.8, icon: 'footprints', tab: 'cardio', hint: 'Ritmo constante' },
            { name: 'Ciclismo / Bici', met: 7.5, icon: 'bike', tab: 'cardio', hint: 'Bajo impacto' },
            { name: 'Pesas / Fuerza', met: 5.5, icon: 'dumbbell', tab: state.user.role === 'coach' ? 'routines' : 'today', hint: 'Masa muscular' },
            { name: 'Caminata rápida', met: 4.3, icon: 'compass', tab: 'cardio', hint: 'Quema sostenible' }
          ];
          return `
            <div class="glass-card p-3 p-md-4 mt-3">
              <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <div>
                  <h2 class="fs-6 fw-medium m-0 d-flex align-items-center gap-2">
                    <i data-lucide="flame" style="width:16px;height:16px;color:var(--accent);"></i>
                    Sugerencia inteligente para quemar calorías
                  </h2>
                  <div class="text-muted-c" style="font-size:12px;">
                    ${t.k <= 0
                      ? 'Registra tus comidas de hoy para calcular el ejercicio exacto según tu peso.'
                      : isOver
                        ? `Tienes un excedente de ${surplus} kcal sobre tu meta. Cualquiera de estas opciones lo equilibra (base ${Math.round(weightKg)} kg):`
                        : `Llevas ${netKcal} kcal netas hoy${burnedToday > 0 ? ` (${Math.round(burnedToday)} kcal quemadas)` : ''}. Equivalente estimado según tu peso (${Math.round(weightKg)} kg):`}
                  </div>
                </div>
                <span class="quiet-chip font-mono-num ${isOver ? 'quiet-chip-accent' : t.k > 0 ? 'quiet-chip-positive' : ''}">
                  ${t.k <= 0 ? 'Sin registros' : isOver ? `+${surplus} kcal extra` : `${netKcal} kcal netas`}
                </span>
              </div>
              ${targetKcal > 0
                ? `<div class="row g-2">
                    ${activities.map((a) => {
                      const kcalPerMin = (a.met * 3.5 * weightKg) / 200;
                      const mins = Math.max(5, Math.round(targetKcal / Math.max(1, kcalPerMin)));
                      return `
                        <div class="col-6 col-md-4 col-lg">
                          <button type="button" class="glass-subcard p-3 w-100 h-100 text-start border-0 d-flex flex-column gap-1" style="cursor:pointer;color:var(--text-primary);" data-jump-tab="${a.tab}">
                            <div class="d-flex align-items-center justify-content-between gap-1">
                              <i data-lucide="${a.icon}" style="width:15px;height:15px;color:var(--accent-text);"></i>
                              <span class="font-mono-num fw-semibold" style="font-size:15px;color:var(--accent-text);">${mins} min</span>
                            </div>
                            <div class="fw-medium" style="font-size:13px;line-height:1.25;">${a.name}</div>
                            <div class="text-muted-c" style="font-size:11px;">${a.hint} · ~${Math.round(kcalPerMin)} kcal/min</div>
                          </button>
                        </div>
                      `;
                    }).join('')}
                  </div>`
                : `<div class="glass-subcard p-3 text-center text-muted-c" style="font-size:13px;">Añade tu desayuno, almuerzo o cena arriba y aquí aparecerán los minutos exactos de ejercicio recomendados.</div>`}
            </div>
          `;
        })()}
      </div>
    `;
  }

  // ---- GymMane: Recuperación activa (integrada en Cuerpo + sesiones guiadas reales) ----
  function renderRecoveryView(embedded = false) {
    const recToday = getTodayRecoveryCount(state.user.id);
    const recLog = getTodayRecoveryLog(state.user.id);
    const totalMinToday = Math.round(recLog.reduce((s, r) => s + (Number(r.duration_sec) || 0), 0) / 60);
    const goalSessions = 2;
    const goalPct = Math.min(100, Math.round((recToday / goalSessions) * 100));
    const doneTitles = new Set(recLog.map((r) => r.title));
    const readiness = window.ProfitGymWP
      ? window.ProfitGymWP.computeMuscleReadiness(state.user.id, state.db.assignments, state.db.routines)
      : [];
    const fatigued = readiness.filter((r) => r.pct < 85);
    const isRunning = !!activeRecovery.title && activeRecovery.totalSec > 0;
    const activePct = isRunning
      ? Math.min(100, Math.round(((activeRecovery.totalSec - activeRecovery.leftSec) / activeRecovery.totalSec) * 100))
      : 0;
    const activeElapsed = isRunning ? Math.max(0, activeRecovery.totalSec - activeRecovery.leftSec) : 0;

    return `
      <div class="${embedded ? '' : 'view-enter'}">
        ${embedded ? `
        <div class="d-flex flex-wrap align-items-center justify-content-end gap-2 mb-3">
          <span class="quiet-chip quiet-chip-positive font-mono-num">${recToday} ${recToday === 1 ? 'sesión' : 'sesiones'} · ${totalMinToday} min hoy</span>
        </div>
        ` : `
        <div class="d-flex flex-wrap align-items-end justify-content-between gap-3 mb-4">
          <div>
            <h1 class="page-title">Recuperación activa</h1>
            <p class="page-subtitle">Protocolos guiados conectados a la carga de tus rutinas</p>
          </div>
          <div class="d-flex flex-wrap align-items-center gap-2">
            <span class="quiet-chip quiet-chip-positive font-mono-num">${recToday} ${recToday === 1 ? 'sesión' : 'sesiones'} · ${totalMinToday} min hoy</span>
            <button type="button" class="quiet-chip border-0" style="cursor:pointer;" data-anatomy-tab="map">Ver mapa corporal</button>
          </div>
        </div>
        `}

        ${isRunning ? `
        <div class="glass-card p-3 p-md-4 mb-3" id="activeRecoveryCard" style="border-color:var(--accent-border)!important;">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
            <div class="min-w-0">
              <div class="section-label m-0" style="color:var(--accent-text);">Sesión guiada en curso</div>
              <div class="fw-medium fs-5 text-truncate">${escapeHtml(activeRecovery.title)}</div>
              <div class="text-secondary-c" id="recActiveCue" style="font-size:13px;">${activeRecovery.paused ? 'Sesión en pausa' : escapeHtml(recoveryCue(activeRecovery.title, activeElapsed))}</div>
            </div>
            <div class="font-mono-num fw-semibold" id="recActiveClock" style="font-size:32px;color:var(--accent-text);">${formatClock(activeRecovery.leftSec)}</div>
          </div>
          <div class="glass-progress mb-3" style="height:8px;">
            <div class="glass-progress-bar" id="recActiveBar" style="width:${activePct}%;"></div>
          </div>
          <div class="d-flex flex-wrap gap-2">
            <button type="button" class="btn-glass-secondary px-3" id="recPauseBtn">${activeRecovery.paused ? 'Reanudar' : 'Pausar'}</button>
            <button type="button" class="btn-glass-accent px-3" id="recCompleteNowBtn">Completar ahora</button>
            <button type="button" class="btn-glass-secondary px-3 ms-auto" id="recCancelBtn">Cancelar</button>
          </div>
        </div>
        ` : `
        <div class="glass-card p-3 p-md-4 mb-3">
          <div class="d-flex align-items-center justify-content-between gap-2 mb-2">
            <span class="section-label m-0">Meta diaria de recuperación</span>
            <span class="font-mono-num text-muted-c" style="font-size:12px;">${recToday}/${goalSessions} sesiones · ${totalMinToday} min</span>
          </div>
          <div class="glass-progress" style="height:7px;">
            <div class="glass-progress-bar ${goalPct >= 100 ? 'done' : ''}" style="width:${goalPct}%;"></div>
          </div>
        </div>
        `}

        ${readiness.length ? `
        <div class="glass-card p-3 p-md-4 mb-3">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <div>
              <div class="section-label mb-0">Estado muscular según tus rutinas</div>
              <div class="text-secondary-c" style="font-size:12.5px;">${fatigued.length ? `Prioriza movilidad en: ${fatigued.map((f) => f.label).join(', ')}` : 'Todos tus grupos musculares están listos para entrenar'}</div>
            </div>
            ${(() => {
          const recPick = window.GymMane?.RECOVERY_PROTOCOLS?.[fatigued.length ? 0 : 1];
          return recPick
            ? `<button type="button" class="btn-glass-accent px-3" style="height:32px;font-size:12px;" data-rec-timer="${recPick.duration_sec}" data-rec-title="${escapeHtml(recPick.title)}">
                     <i data-lucide="play" style="width:13px;height:13px;"></i>Recomendado: ${escapeHtml(recPick.title)}
                   </button>`
            : '';
        })()}
          </div>
          <div class="row g-2">
            ${readiness.map((m) => `
              <div class="col-6 col-md-4 col-xl-2">
                <div class="glass-subcard p-2 px-3 h-100">
                  <div class="d-flex align-items-center justify-content-between mb-1">
                    <span class="fw-medium" style="font-size:12px;">${m.label}</span>
                    <span class="font-mono-num" style="font-size:11px;color:${m.color};">${m.pct}%</span>
                  </div>
                  <div class="glass-progress" style="height:5px;">
                    <div class="glass-progress-bar" style="width:${m.pct}%;background:${m.color};"></div>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
        ` : ''}

        <div class="row g-3">
          ${window.GymMane.RECOVERY_PROTOCOLS.map((p) => {
          const doneToday = doneTitles.has(p.title);
          const isThisActive = isRunning && activeRecovery.title === p.title;
          return `
            <div class="col-md-6 col-xl-4">
              <div class="glass-card glass-card-interactive p-3 h-100 d-flex flex-column" style="${isThisActive ? 'border-color:var(--accent-border)!important;' : ''}">
                <div class="exercise-seq-frame mb-3" style="background:var(--glass-subtle);">
                  <img src="${p.img}" alt="${escapeHtml(p.title)}" class="seq-img active" style="object-fit:contain;padding:12px;filter:none;" />
                </div>
                <div class="d-flex align-items-center justify-content-between gap-2 mb-1">
                  <h2 class="fs-6 fw-medium m-0">${escapeHtml(p.title)}</h2>
                  <span class="quiet-chip ${doneToday ? 'quiet-chip-positive' : ''} font-mono-num">${doneToday ? 'Lista ✓' : `${Math.round(p.duration_sec / 60)} min`}</span>
                </div>
                <p class="text-secondary-c flex-grow-1 mb-3" style="font-size:13px;">${escapeHtml(p.benefit)}</p>
                <button type="button" class="${isThisActive ? 'btn-glass-secondary' : 'btn-glass-accent'} w-100" data-rec-timer="${p.duration_sec}" data-rec-title="${escapeHtml(p.title)}">
                  ${isThisActive ? 'En curso…' : doneToday ? 'Repetir sesión' : 'Iniciar sesión'}
                </button>
              </div>
            </div>`;
        }).join('')}
        </div>

        ${recLog.length ? `
        <div class="glass-card p-3 p-md-4 mt-3">
          <div class="section-label mb-2">Completadas hoy</div>
          <div class="d-flex flex-column gap-2">
            ${recLog.slice(0, 6).map((r) => `
              <div class="glass-subcard p-2 px-3 d-flex align-items-center justify-content-between gap-2" style="font-size:12.5px;">
                <span class="fw-medium text-truncate">${escapeHtml(r.title)}</span>
                <span class="font-mono-num text-muted-c text-nowrap">${Math.max(1, Math.round((Number(r.duration_sec) || 60) / 60))} min · ${escapeHtml(r.at || '')}</span>
              </div>
            `).join('')}
          </div>
        </div>
        ` : ''}
      </div>
    `;
  }

  // ---- GymMane: Logros y Medallas ----
  function renderBadgesView() {
    return renderToolsView('badges');
  }

  function computeCurrentBadges() {
    if (!state.user || !window.GymMane) return [];
    const uid = state.user.id;
    const runs = window.MyWorkouts ? window.MyWorkouts.getRuns(uid) : [];
    const foodLog = window.GymMane.getLog ? window.GymMane.getLog(uid) : [];
    const bwEntries = window.OpenGymTools ? window.OpenGymTools.loadBodyWeight(uid) : [];
    const totalKm = runs.reduce((acc, r) => acc + Number(r.distance_km || 0), 0);
    const workoutsCount = (state.db.assignments || []).filter(
      (a) => a.status === 'completed' && (state.user.role === 'student' ? a.student_id === uid : true)
    ).length;
    return window.GymMane.getBadgesWithStatus(state.user.streak_days || 0, runs.length, foodLog.length, {
      workoutsCount,
      totalKm,
      waterMl: getTodayWaterMl(uid),
      recoveryCount: getTodayRecoveryCount(uid),
      bwCount: bwEntries.length
    });
  }

  function checkAndCelebrateNewBadges(allowCelebrate = true) {
    if (!state.user || !window.GymMane?.celebrateBadge) return;
    const badges = computeCurrentBadges();
    const seenKey = `profit_badges_seen_v2_${state.user.id}`;
    let seenRaw = null;
    try { seenRaw = localStorage.getItem(seenKey); } catch (_) { }
    if (!seenRaw) {
      const initial = badges.filter((b) => b.unlocked).map((b) => b.id);
      try { localStorage.setItem(seenKey, JSON.stringify(initial)); } catch (_) { }
      return;
    }
    let seen = new Set();
    try { seen = new Set(JSON.parse(seenRaw)); } catch (_) { }
    const newlyUnlocked = badges.filter((b) => b.unlocked && !seen.has(b.id));
    if (newlyUnlocked.length) {
      newlyUnlocked.forEach((b) => seen.add(b.id));
      try { localStorage.setItem(seenKey, JSON.stringify([...seen])); } catch (_) { }
      if (allowCelebrate) {
        if (window.GymMane.celebrateBadges) {
          window.GymMane.celebrateBadges(newlyUnlocked);
        } else {
          window.GymMane.celebrateBadge(newlyUnlocked[0]);
        }
      }
      if (state.user.role === 'student' && window.ProfitAPI?.notifyAchievementUnlocked) {
        newlyUnlocked.forEach((b) => window.ProfitAPI.notifyAchievementUnlocked(b));
      }
    }
  }

  // ---- Progreso (Resumen + 28 Logros y medallas renovados) ----
  function renderToolsView(forceSubTab) {
    const subTab = forceSubTab || state.progressSubTab || 'summary';
    const bwEntries = window.OpenGymTools.loadBodyWeight(state.user.id);
    const lastKg = bwEntries[bwEntries.length - 1]?.kg ?? 72.5;
    const runsCount = window.MyWorkouts.getRuns(state.user.id).length;
    const foodCount = window.GymMane.getLog(state.user.id).length;
    const badges = computeCurrentBadges();
    const unlockedCount = badges.filter((b) => b.unlocked).length;
    const badgesFilter = state.badgesFilter || 'all';
    const badgesCat = state.badgesCat || 'Todas';
    const badgeCats = ['Todas', ...new Set(badges.map((b) => b.cat))];
    const shownBadges = badges
      .filter((b) => (badgesCat === 'Todas' ? true : b.cat === badgesCat))
      .filter((b) => (badgesFilter === 'unlocked' ? b.unlocked : badgesFilter === 'locked' ? !b.unlocked : true));

    const headerHtml = `
      <div class="hero-glass-banner hb-progress mb-4">
        <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div>
            <h1 class="page-title">Progreso</h1>
            <p class="page-subtitle mb-0">Resumen conectado de entrenamiento, cardio, alimentación y logros</p>
          </div>
          <div class="ios-segmented" id="progressSeg" data-pos="${subTab === 'badges' ? '1' : '0'}" role="tablist" aria-label="Secciones de progreso" style="min-width:220px;height:38px;">
            <span class="ios-seg-thumb"></span>
            <button type="button" class="ios-seg-btn ${subTab === 'summary' ? 'active' : ''}" data-progress-sub="summary">Resumen</button>
            <button type="button" class="ios-seg-btn ${subTab === 'badges' ? 'active' : ''}" data-progress-sub="badges">Logros (${unlockedCount}/${badges.length})</button>
          </div>
        </div>
      </div>
    `;

    if (subTab === 'badges') {
      return `
      <div class="view-enter">
        ${headerHtml}
        <div class="progress-content-in">
        <div class="row g-2 mb-3">
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive p-3 text-start w-100 border-0" style="color:var(--text-primary);cursor:pointer;" data-jump-tab="${state.user.role === 'coach' ? 'routines' : 'today'}">
              <div class="section-label mb-1">Racha actual</div>
              <div class="font-mono-num fw-medium" style="font-size:18px;">${state.user.streak_days || 0} <span class="text-muted-c" style="font-size:11px;">días</span></div>
            </button>
          </div>
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive p-3 text-start w-100 border-0" style="color:var(--text-primary);cursor:pointer;" data-jump-tab="cardio">
              <div class="section-label mb-1">Cardio</div>
              <div class="font-mono-num fw-medium" style="font-size:18px;">${runsCount} <span class="text-muted-c" style="font-size:11px;">sesiones</span></div>
            </button>
          </div>
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive p-3 text-start w-100 border-0" style="color:var(--text-primary);cursor:pointer;" data-jump-tab="nutrition">
              <div class="section-label mb-1">Nutrición hoy</div>
              <div class="font-mono-num fw-medium" style="font-size:18px;">${foodCount} <span class="text-muted-c" style="font-size:11px;">alimentos</span></div>
            </button>
          </div>
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive p-3 text-start w-100 border-0" style="color:var(--text-primary);cursor:pointer;" data-jump-tab="recovery">
              <div class="section-label mb-1">Recuperación</div>
              <div class="font-mono-num fw-medium" style="font-size:18px;">${getTodayRecoveryCount(state.user.id)} <span class="text-muted-c" style="font-size:11px;">hoy</span></div>
            </button>
          </div>
        </div>
        <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
          <div class="d-inline-flex gap-1">
            <button type="button" class="panel-filter-pill ${badgesFilter === 'all' ? 'is-active' : ''}" data-badges-filter="all">Todos <span class="panel-filter-count font-mono-num">${badges.length}</span></button>
            <button type="button" class="panel-filter-pill ${badgesFilter === 'unlocked' ? 'is-active' : ''}" data-badges-filter="unlocked">Obtenidos <span class="panel-filter-count font-mono-num">${unlockedCount}</span></button>
            <button type="button" class="panel-filter-pill ${badgesFilter === 'locked' ? 'is-active' : ''}" data-badges-filter="locked">Por lograr <span class="panel-filter-count font-mono-num">${badges.length - unlockedCount}</span></button>
          </div>
          <div class="glass-progress flex-grow-1" style="max-width:220px;height:6px;">
            <div class="glass-progress-bar ${unlockedCount >= badges.length ? 'done' : ''}" style="width:${Math.round((unlockedCount / Math.max(1, badges.length)) * 100)}%;"></div>
          </div>
        </div>
        <div class="d-flex flex-wrap gap-1 mb-3">
          ${badgeCats
          .map(
            (c) => `<button type="button" class="panel-filter-pill ${badgesCat === c ? 'is-active' : ''}" data-badges-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`
          )
          .join('')}
        </div>
        <div class="row g-3">
          ${shownBadges
          .map(
            (b) => `
            <div class="col-6 col-md-4 col-lg-3">
              <div class="glass-card glass-card-interactive badge-item-card p-3 text-center h-100 d-flex flex-column" style="${b.unlocked ? 'border-color:var(--accent-border)!important;' : ''}">
                ${b.svg}
                <div class="fw-medium" style="font-size:13.5px;">${escapeHtml(b.label)}</div>
                <div class="text-muted-c mt-1" style="font-size:11px;">${escapeHtml(b.cat)}</div>
                <div class="text-secondary-c mt-1 mb-2 flex-grow-1" style="font-size:11.5px;line-height:1.3;">${escapeHtml(b.req)}</div>
                <div class="glass-progress mb-2" style="height:5px;">
                  <div class="glass-progress-bar ${b.unlocked ? 'done' : ''}" style="width:${b.pct}%;"></div>
                </div>
                <div class="d-flex align-items-center justify-content-between gap-1">
                  <span class="font-mono-num text-muted-c" style="font-size:10.5px;">${b.metric === 'km' ? b.value.toFixed(1) : Math.round(b.value)}/${b.target}</span>
                  <span class="quiet-chip ${b.unlocked ? 'quiet-chip-positive' : ''}" style="padding:1px 7px;font-size:10.5px;">
                    ${b.unlocked ? 'Obtenido' : 'Bloqueado'}
                  </span>
                </div>
              </div>
            </div>
          `
          )
          .join('') || '<div class="col-12"><div class="glass-card p-4 text-center text-muted-c">Sin logros en este filtro.</div></div>'}
        </div>
        </div>
      </div>
      `;
    }

    return `
      <div class="view-enter">
        ${headerHtml}
        <div class="progress-content-in">

        <div class="row g-2 mb-3">
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive p-3 text-start w-100 border-0" style="color:var(--text-primary);cursor:pointer;" data-jump-tab="${state.user.role === 'coach' ? 'routines' : 'today'}">
              <div class="section-label mb-1">Rutinas</div>
              <div class="font-mono-num fw-medium" style="font-size:18px;">${state.db.assignments.filter((a) => a.status === 'completed').length} <span class="text-muted-c" style="font-size:11px;">listas</span></div>
            </button>
          </div>
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive p-3 text-start w-100 border-0" style="color:var(--text-primary);cursor:pointer;" data-jump-tab="cardio">
              <div class="section-label mb-1">Cardio</div>
              <div class="font-mono-num fw-medium" style="font-size:18px;">${window.MyWorkouts.getRuns(state.user.id).length} <span class="text-muted-c" style="font-size:11px;">sesiones</span></div>
            </button>
          </div>
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive p-3 text-start w-100 border-0" style="color:var(--text-primary);cursor:pointer;" data-jump-tab="nutrition">
              <div class="section-label mb-1">Alimentación</div>
              <div class="font-mono-num fw-medium" style="font-size:18px;">${(getTodayWaterMl(state.user.id) / 1000).toFixed(1)} L <span class="text-muted-c" style="font-size:11px;">agua</span></div>
            </button>
          </div>
          <div class="col-6 col-md-3">
            <button type="button" class="glass-card glass-card-interactive p-3 text-start w-100 border-0" style="color:var(--text-primary);cursor:pointer;" data-jump-tab="recovery">
              <div class="section-label mb-1">Recuperación</div>
              <div class="font-mono-num fw-medium" style="font-size:18px;">${getTodayRecoveryCount(state.user.id)} <span class="text-muted-c" style="font-size:11px;">hoy</span></div>
            </button>
          </div>
        </div>

        <div class="glass-card p-3 p-md-4 mb-3">
          <div class="d-flex align-items-center justify-content-between mb-3">
            <h2 class="fs-6 fw-medium m-0">Planificador semanal</h2>
            <span class="quiet-chip font-mono-num">Racha ${state.user.streak_days || 12} días</span>
          </div>
          ${window.OpenGymTools.renderWeekStrip(state.db.assignments)}
        </div>

        <div class="row g-3">
          <div class="col-lg-7">
            <div class="glass-card p-3 p-md-4 h-100">
              <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <div>
                  <h2 class="fs-6 fw-medium m-0">Peso corporal</h2>
                  <div class="text-muted-c" style="font-size:12px;">Último registro: <span class="font-mono-num text-secondary-c">${lastKg} kg</span></div>
                </div>
                <form id="bwLogForm" class="d-flex gap-2">
                  <input type="number" id="bwInput" step="0.1" min="30" max="250" value="${lastKg}" class="form-control form-control-glass font-mono-num" style="width:92px;padding:6px 10px;" />
                  <button type="submit" class="btn-glass-accent" style="height:34px;padding:0 12px;">Registrar</button>
                </form>
              </div>
              <div id="bwChartMount">${window.OpenGymTools.renderWeightChart(bwEntries, 72)}</div>
            </div>
          </div>

          <div class="col-lg-5">
            <div class="glass-card p-3 p-md-4 h-100">
              <div class="d-flex align-items-center justify-content-between mb-3">
                <div>
                  <h2 class="fs-6 fw-medium m-0">Constancia (12 semanas)</h2>
                  <div class="text-muted-c" style="font-size:12px;">Días entrenados</div>
                </div>
                <span class="quiet-chip quiet-chip-positive font-mono-num">Activo</span>
              </div>
              ${window.OpenGymTools.renderHeatmap(state.user.streak_days || 12)}
            </div>
          </div>
        </div>

        ${window.ProfitGymWP ? window.ProfitGymWP.renderMuscleFatigueCard(state.user.id, state.db.assignments, state.db.routines) : ''}
        ${window.ProfitGymWP ? window.ProfitGymWP.renderTechniquesCard() : ''}
        </div>
      </div>
    `;
  }

  // ---- Mensajería bidireccional Coach ↔ Alumno (#/mensajes) ----
  function formatChatText(raw) {
    let safe = escapeHtml(raw || '');
    let hasRoutineChip = false;
    safe = safe.replace(/\[\[ex:([^|\]]+)\|([^\]]+)\]\]/g, (_, id, name) => {
      return `<button type="button" class="chat-ex-tag" data-open-ex="${id}">@${name}</button>`;
    });
    safe = safe.replace(/\[\[routine:([^|\]]+)\|([^\]]+)\]\]/g, (_, _id, title) => {
      hasRoutineChip = true;
      return `<button type="button" class="chat-routine-link mt-2 d-flex align-items-center justify-content-between gap-2 w-100" data-jump-routine="1"><span>Ir a mi rutina · ${title}</span><span>→</span></button>`;
    });
    if (!hasRoutineChip && /^Nueva rutina asignada:/i.test(raw || '')) {
      safe += `<button type="button" class="chat-routine-link mt-2 d-flex align-items-center justify-content-between gap-2 w-100" data-jump-routine="1"><span>Ir a Mi rutina</span><span>→</span></button>`;
    }
    // Resalta el título de la rutina en color Coral Ember
    safe = safe.replace(/(Nueva rutina asignada:\s*)([^.—<\[]+)/i, '$1<span class="chat-rt-title">$2</span>');
    return safe;
  }

  function renderMessagesView() {
    const isCoach = isCoachLike();
    const coachUser =
      (state.db.users || []).find((u) => u.id === state.user.coach_id) ||
      (state.db.users || []).find((u) => u.role === 'coach');
    const peers = isCoach
      ? students()
      : [coachUser || { id: 'u-hsalinas', name: 'Coach Humberto', email: 'Entrenador', photo_url: '' }];
    if (!state.chatPeerId || !peers.some((p) => p.id === state.chatPeerId)) {
      state.chatPeerId = peers[0]?.id || null;
    }
    const activePeer = peers.find((p) => p.id === state.chatPeerId);
    const showMobileThread = isCoach && state.coachChatOpen && !!activePeer;
    if (activePeer && (!isCoach || window.innerWidth >= 768 || state.coachChatOpen)) {
      window.ProfitChat.markThreadRead(state.user.id, activePeer.id);
    }
    const thread = activePeer ? window.ProfitChat.getThread(state.user.id, activePeer.id) : [];

    const cleanChatPreview = (raw) =>
      String(raw || '')
        .replace(/\[\[routine:[^|\]]+\|([^\]]+)\]\]/g, '')
        .replace(/\[\[ex:[^|\]]+\|([^\]]+)\]\]/g, '@$1')
        .replace(/\s{2,}/g, ' ')
        .trim();

    const coachPeerRows = isCoach
      ? peers
        .map((p) => {
          const pThread = window.ProfitChat.getThread(state.user.id, p.id);
          const lastMsg = pThread.length ? pThread[pThread.length - 1] : null;
          const sortKey = lastMsg ? String(lastMsg.created_iso || lastMsg.created_at || '') : '';
          return { p, lastMsg, sortKey, cnt: window.ProfitChat.unreadFrom(state.user.id, p.id) };
        })
        .sort((a, b) => {
          if ((b.cnt > 0) !== (a.cnt > 0)) return b.cnt > 0 ? 1 : -1;
          return b.sortKey.localeCompare(a.sortKey);
        })
        .filter(({ p, lastMsg }) => {
          const q = String(state.chatListSearch || '').trim().toLowerCase();
          if (!q) return true;
          return String(p.name || '').toLowerCase().includes(q) || cleanChatPreview(lastMsg?.text).toLowerCase().includes(q);
        })
      : [];

    return `
      <div class="view-enter chat-shell">
        <div class="hero-glass-banner hb-chat is-compact mb-3 ${showMobileThread ? 'd-none d-md-block' : ''}">
          <h1 class="page-title">Mensajes</h1>
          <p class="page-subtitle mb-0">${isCoach ? 'Toca una conversación para abrir el chat completo' : 'Chat directo con tu entrenador'}</p>
        </div>

        <div class="${isCoach ? `coach-chat-split ${showMobileThread ? 'is-thread-open' : ''}` : 'row g-3 chat-shell-student'}">
          ${isCoach
        ? `
            <aside class="coach-chat-sidebar glass-card p-3">
              <div class="position-relative mb-2">
                <i data-lucide="search" class="panel-search-icon"></i>
                <input type="search" id="chatListSearchInput" class="form-control-glass panel-search-input w-100" placeholder="Buscar conversación…" value="${escapeHtml(state.chatListSearch || '')}" autocomplete="off" />
              </div>
              <div class="coach-chat-peers" id="coachChatPeersList">
                ${coachPeerRows.length
          ? coachPeerRows
            .map(({ p, lastMsg, cnt }) => {
              const previewTxt = lastMsg
                ? `${lastMsg.from_id === state.user.id ? 'Tú: ' : ''}${cleanChatPreview(lastMsg.text)}`
                : 'Sin mensajes todavía';
              const lastTime = lastMsg ? String(lastMsg.created_at || '') : '';
              return `
                          <button type="button" class="coach-peer-btn ${p.id === state.chatPeerId ? 'is-active' : ''}" data-chat-peer="${p.id}">
                            <span class="coach-peer-avatar-wrap">
                              <img src="${userAvatarSrc(p)}" alt="${escapeHtml(p.name)}" class="coach-peer-avatar" />
                            </span>
                            <div class="coach-peer-body min-w-0 flex-grow-1">
                              <div class="d-flex align-items-center justify-content-between gap-2">
                                <span class="coach-peer-name-full text-truncate">${escapeHtml(p.name)}</span>
                                <span class="coach-peer-time font-mono-num flex-shrink-0 ${cnt ? 'is-unread' : ''}">${escapeHtml(lastTime)}</span>
                              </div>
                              <div class="d-flex align-items-center justify-content-between gap-2 mt-1">
                                <span class="coach-peer-preview text-truncate">${escapeHtml(previewTxt)}</span>
                                ${cnt ? `<span class="coach-peer-badge-inline flex-shrink-0">${cnt > 9 ? '9+' : cnt}</span>` : ''}
                              </div>
                            </div>
                          </button>`;
            })
            .join('')
          : '<div class="text-muted-c text-center py-4" style="font-size:13px;">No se encontraron conversaciones.</div>'
        }
              </div>
            </aside>
          `
        : `
            <div class="col-md-4 d-none d-md-block">
              <div class="glass-card p-3 h-100 d-flex flex-column gap-3">
                <div>
                  <div class="section-label mb-2">Tu entrenador</div>
                  <div class="glass-subcard p-2 px-3 d-flex align-items-center gap-2">
                    <img src="${userAvatarSrc(activePeer)}" alt="${escapeHtml(activePeer?.name || 'Entrenador')}" style="width:36px;height:36px;border-radius:10px;object-fit:cover;flex-shrink:0;" />
                    <div class="min-w-0">
                      <div class="fw-medium text-truncate" style="font-size:13.5px;">${escapeHtml(activePeer?.name || 'Entrenador')}</div>
                      <div class="text-muted-c" style="font-size:11px;">Seguimiento directo</div>
                    </div>
                  </div>
                </div>
                <div>
                  <div class="section-label mb-2">Accesos rápidos</div>
                  <div class="d-flex flex-column gap-2">
                    <button type="button" class="btn-glass-secondary w-100 justify-content-start" data-jump-tab="today">
                      <i data-lucide="flame" style="width:15px;height:15px;"></i>Ir a mi rutina
                    </button>
                    <button type="button" class="btn-glass-secondary w-100 justify-content-start" data-jump-tab="library">
                      <i data-lucide="dumbbell" style="width:15px;height:15px;"></i>Ver ejercicios
                    </button>
                    <button type="button" class="btn-glass-secondary w-100 justify-content-start" data-jump-tab="tools">
                      <i data-lucide="trending-up" style="width:15px;height:15px;"></i>Mi progreso
                    </button>
                  </div>
                </div>
              </div>
            </div>
          `
      }

          <div class="${isCoach ? 'coach-chat-main' : 'col-md-8'}">
            <div class="glass-card p-3 p-md-4 d-flex flex-column h-100" style="min-height:0;">
              ${activePeer
        ? `
                <div class="d-flex align-items-center justify-content-between pb-3 mb-3 border-bottom" style="border-color:var(--glass-border)!important;">
                  <div class="d-flex align-items-center gap-2 min-w-0">
                    ${isCoach
          ? `<button type="button" class="panel-row-action d-md-none flex-shrink-0" id="coachChatBackBtn" aria-label="Volver a la lista de chats">
                             <i data-lucide="arrow-left" style="width:16px;height:16px;"></i>
                           </button>`
          : ''
        }
                    <img src="${userAvatarSrc(activePeer)}" alt="${escapeHtml(activePeer.name)}" style="width:36px;height:36px;border-radius:10px;object-fit:cover;border:1px solid var(--glass-border);flex-shrink:0;" />
                    <div class="min-w-0">
                      <div class="fw-medium text-truncate" style="font-size:14px;">${escapeHtml(activePeer.name)}</div>
                      <div class="text-muted-c" style="font-size:11px;">${isCoach ? 'Alumno' : 'Entrenador'}</div>
                    </div>
                  </div>
                </div>

                <div class="chat-thread flex-grow-1 mb-3" id="chatThreadBox">
                  ${thread
          .map(
            (m) => `
                      <div class="chat-bubble ${m.from_id === state.user.id ? 'mine' : ''}">
                        <div>${formatChatText(m.text)}</div>
                        <div class="chat-meta text-end">${escapeHtml(m.created_at)}</div>
                      </div>
                    `
          )
          .join('') || '<div class="text-muted-c text-center py-5">Inicia la conversación</div>'
        }
                </div>

                <div class="position-relative">
                  <div class="chat-popover d-none" id="chatEmojiPop">
                    <div class="d-flex flex-wrap gap-1">
                      ${['💪', '🔥', '👏', '✅', '🏋️', '🏃', '⏱️', '💧', '🥗', '🙌', '⚡', '❤️', '😄', '👍', '🎯', '🚀']
          .map((em) => `<button type="button" class="chat-emoji-btn" data-insert-emoji="${em}">${em}</button>`)
          .join('')}
                    </div>
                  </div>
                  <div class="chat-popover d-none" id="chatTagPop" style="width:280px;max-height:240px;overflow-y:auto;">
                    <div class="section-label mb-2">Etiquetar ejercicio</div>
                    <input type="text" id="chatTagSearch" class="form-control form-control-glass mb-2" style="padding:5px 10px;font-size:12px;" placeholder="Buscar ejercicio..." />
                    <div class="d-flex flex-column gap-1" id="chatTagList">
                      ${state.db.exercises
          .slice(0, 34)
          .map((ex) => `<button type="button" class="chat-tag-item" data-insert-ex="${ex.id}" data-ex-name="${escapeHtml(ex.name)}">${escapeHtml(ex.name)}</button>`)
          .join('')}
                    </div>
                  </div>
                  <div class="d-flex flex-wrap gap-1 mb-2 ${(state.chatPendingTags || []).length ? '' : 'd-none'}" id="chatPendingTagsBar">
                    ${(state.chatPendingTags || [])
          .map((t, i) => `<span class="quiet-chip quiet-chip-accent d-inline-flex align-items-center gap-1" style="padding:2px 8px;font-size:12px;">@${escapeHtml(t.name)} <button type="button" class="border-0 bg-transparent p-0 ms-1" style="color:inherit;font-weight:700;cursor:pointer;line-height:1;" data-remove-chat-tag="${i}" aria-label="Quitar">×</button></span>`)
          .join('')}
                  </div>
                  <form id="chatSendForm" class="d-flex align-items-center gap-2">
                    <button type="button" class="btn-glass-secondary px-2 flex-shrink-0" style="height:40px;width:40px;padding:0;font-size:16px;" id="chatEmojiBtn" aria-label="Emoticones">😊</button>
                    <button type="button" class="btn-glass-secondary px-2 flex-shrink-0 fw-bold" style="height:40px;width:40px;padding:0;font-size:14px;" id="chatTagExBtn" aria-label="Etiquetar ejercicio">@</button>
                    <input type="text" id="chatTextInput" class="form-control form-control-glass flex-grow-1" placeholder="Escribe un mensaje..." autocomplete="off" />
                    <button type="submit" class="btn-glass-accent px-3 flex-shrink-0" style="height:40px;">Enviar</button>
                  </form>
                </div>
              `
        : '<div class="text-muted-c text-center py-5">Selecciona un alumno</div>'
      }
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function resolveAlertGroupInfo(n) {
    const isCoachRouted = ['attendance', 'achievement', 'recovery_completed', 'workout_completed'].includes(n?.type);
    const inferredName = String(n?.title || '')
      .replace(/\s*(marc[óo]\s+asistencia|desbloque[óo]\s+un\s+logro|complet[óo]\s+recuperaci[óo]n|complet[óo]\s*:).*$/i, '')
      .trim();
    const matchedByName = inferredName && inferredName !== String(n?.title || '').trim()
      ? (state.db.users || []).find((u) => String(u.name || '').trim().toLowerCase() === inferredName.toLowerCase())
      : null;
    const directStudent = (state.db.users || []).find((u) => u.id === (n?.student_id || n?.user_id) && u.role === 'student');
    const sid = matchedByName?.id || directStudent?.id || (isCoachRouted && inferredName ? `stu-${inferredName}` : `misc-${n?.id}`);
    const student = matchedByName || directStudent || null;
    const name = n?.student_name || student?.name || inferredName || n?.title || 'Alumno';
    return { sid, student, name };
  }

  function renderAlerts() {
    const groups = [];
    const byId = new Map();
    const totalUnread = unreadCount();
    const sourceNotifs = (state.db.notifications || []).filter((n) =>
      state.alertsFilter === 'unread' ? !n.read : true
    );
    sourceNotifs.forEach((n) => {
      const { sid, student, name } = resolveAlertGroupInfo(n);
      if (!byId.has(sid)) {
        const g = { sid, student, name, items: [], unread: 0, latestTime: '' };
        byId.set(sid, g);
        groups.push(g);
      }
      const g = byId.get(sid);
      g.items.push(n);
      if (!n.read) g.unread++;
      const ts = String(n.created_at || '');
      if (ts > g.latestTime) g.latestTime = ts;
    });
    // Primero alumnos con alertas sin leer, luego más recientes
    groups.sort((a, b) => {
      if ((b.unread > 0) !== (a.unread > 0)) return b.unread > 0 ? 1 : -1;
      return String(b.latestTime).localeCompare(String(a.latestTime));
    });

    const activeGroup = state.expandedAlertStudentId && byId.has(state.expandedAlertStudentId)
      ? byId.get(state.expandedAlertStudentId)
      : null;

    return `
      <div class="view-enter">
        <div class="hero-glass-banner hb-alerts mb-3">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <h1 class="page-title">Alertas de progreso</h1>
              <p class="page-subtitle mb-0">Al abrir un alumno sus alertas se marcan como vistas automáticamente</p>
            </div>
            <div class="d-flex flex-wrap align-items-center gap-2">
              <div class="d-inline-flex gap-1">
                <button type="button" class="panel-filter-pill ${state.alertsFilter === 'all' ? 'is-active' : ''}" data-alerts-filter="all">Todas</button>
                <button type="button" class="panel-filter-pill ${state.alertsFilter === 'unread' ? 'is-active' : ''}" data-alerts-filter="unread">
                  Sin leer <span class="panel-filter-count font-mono-num">${totalUnread}</span>
                </button>
              </div>
              ${totalUnread ? `<button type="button" class="btn-glass-secondary" id="markAllReadBtn">Limpiar alertas</button>` : ''}
            </div>
          </div>
        </div>

        ${groups.length
        ? `
          <div class="d-flex flex-column gap-3">
            ${groups
          .map((g) => {
            const isOpen = activeGroup && activeGroup.sid === g.sid;
            const cleanTitle = (n) => {
              const raw = String(n?.routine_title || n?.title || 'Sesión finalizada').trim();
              return raw.replace(/^.*?\bcomplet[óo]\s*:\s*/i, '').trim() || raw;
            };
            const cleanNote = (n) => {
              const raw = String(n?.student_note || n?.body || '').trim();
              if (!raw || /^sesi[óo]n finalizada correctamente\.?$/i.test(raw)) return '';
              return raw;
            };
            const latest = g.items[0];
            const typeMeta = (t) => {
              if (t === 'attendance') return { label: 'Asistencia', chip: 'Asistencia', title: 'Marcó asistencia hoy', dot: 'dot-positive' };
              if (t === 'achievement') return { label: 'Logro', chip: 'Logro', title: 'Desbloqueó un logro', dot: 'dot-accent' };
              if (t === 'recovery_completed') return { label: 'Recuperación', chip: 'Recuperación', title: 'Completó recuperación activa', dot: 'dot-positive' };
              return { label: 'Última rutina', chip: 'Rutina', title: null, dot: 'dot-positive' };
            };
            const lm = typeMeta(latest?.type);
            const onlyWorkouts = g.items.every((item) => item.type === 'workout_completed');
            const previewLabel = lm.label;
            const preview = latest?.type === 'workout_completed'
              ? (latest ? cleanTitle(latest) : 'Sesión finalizada')
              : String(latest?.body || lm.title || 'Actividad registrada').trim();
            const countLabel = onlyWorkouts
              ? `${g.items.length} ${g.items.length === 1 ? 'sesión' : 'sesiones'}`
              : `${g.items.length} ${g.items.length === 1 ? 'alerta' : 'alertas'}`;
            return `
                <div class="glass-card overflow-hidden alert-group-card" data-alert-card="${escapeHtml(g.sid)}" style="${g.unread || isOpen ? 'border:1px solid var(--accent-border)!important;' : ''}">
                  <button type="button" class="alert-user-card w-100 text-start p-3 p-md-4 border-0 bg-transparent ${isOpen ? 'is-open' : ''}" data-toggle-alert-user="${escapeHtml(g.sid)}">
                    <div class="d-flex align-items-center justify-content-between gap-2">
                      <div class="d-flex align-items-center gap-3 min-w-0">
                        <span class="position-relative flex-shrink-0">
                          <img src="${userAvatarSrc(g.student)}" alt="${escapeHtml(g.name)}" style="width:44px;height:44px;border-radius:12px;object-fit:cover;border:1px solid var(--glass-border-strong);display:block;" />
                          <span class="status-dot ${g.unread ? 'dot-accent' : 'dot-positive'}" style="position:absolute;bottom:-2px;right:-2px;border:2px solid var(--surface-solid, #111315);"></span>
                        </span>
                        <div class="min-w-0">
                          <div class="d-flex align-items-center gap-2 flex-wrap">
                            <span class="fw-medium text-truncate" style="font-size:15.5px;">${escapeHtml(g.name)}</span>
                            ${g.unread ? `<span class="count-pill flex-shrink-0">${g.unread}</span>` : ''}
                          </div>
                          <div class="text-secondary-c text-truncate" style="font-size:12.5px;">${previewLabel}: <strong>${escapeHtml(preview)}</strong></div>
                          <div class="text-muted-c font-mono-num" style="font-size:11px;">${countLabel}${g.latestTime ? ` · ${escapeHtml(formatShortDateTime(g.latestTime))}` : ''}</div>
                        </div>
                      </div>
                      <span class="d-inline-flex align-items-center gap-1 flex-shrink-0" style="font-size:12px;color:var(--accent-text);font-weight:500;">
                        <span class="d-none d-sm-inline alert-toggle-label">${isOpen ? 'Ocultar' : 'Ver detalle'}</span>
                        <i data-lucide="chevron-down" class="alert-chevron" style="width:16px;height:16px;"></i>
                      </span>
                    </div>
                  </button>
                  <div class="alert-accordion ${isOpen ? 'is-open' : ''}" data-alert-panel="${escapeHtml(g.sid)}">
                    <div class="alert-accordion-inner">
                    <div class="px-3 px-md-4 pb-3 pb-md-4 pt-2 border-top alert-expand-panel" style="border-color:var(--glass-border)!important;">
                      ${(() => {
                const counts = { all: g.items.length, attendance: 0, workout_completed: 0, achievement: 0, recovery_completed: 0 };
                g.items.forEach((it) => { if (counts[it.type] !== undefined) counts[it.type]++; });
                const presentTypes = ['attendance', 'workout_completed', 'achievement', 'recovery_completed'].filter((t) => counts[t] > 0);
                if (presentTypes.length < 2) return '';
                const labels = { all: 'Todo', attendance: 'Asistencia', workout_completed: 'Rutinas', achievement: 'Logros', recovery_completed: 'Recuperación' };
                return `<div class="mb-2"><div class="alert-seg-bar" data-alert-type-bar="${escapeHtml(g.sid)}" role="tablist">
                          <span class="alert-seg-thumb" aria-hidden="true"></span>
                          ${['all', ...presentTypes].map((t) => `<button type="button" class="alert-seg-btn ${t === 'all' ? 'is-active' : ''}" data-alert-subfilter="${t}" data-alert-subsid="${escapeHtml(g.sid)}">${labels[t]} <span class="panel-filter-count font-mono-num">${counts[t]}</span></button>`).join('')}
                        </div></div>`;
              })()}
                      <div class="d-flex flex-column gap-2 mb-3 alert-items-scroll" data-alert-items="${escapeHtml(g.sid)}">
                        ${g.items
                .map((n, itemIdx) => {
                  const tm = typeMeta(n.type);
                  const isWorkout = n.type === 'workout_completed';
                  const dispTitle = tm.title || cleanTitle(n);
                  const dispTime = formatShortDateTime(n.created_at);
                  let noteTxt = isWorkout ? cleanNote(n) : String(n.body || '').trim();
                  const hasStats = isWorkout && Number.isFinite(Number(n.duration_min)) && Number.isFinite(Number(n.perceived_effort));
                  let achThumbHtml = '';
                  if (n.type === 'achievement' && window.GymMane?.getBadgesWithStatus && window.GymMane?.makeBadgeSvg) {
                    const catalog = window.GymMane.getBadgesWithStatus(0, 0, 0, {});
                    const parts = String(n.body || '').split('·').map((s) => s.trim());
                    const badgeName = (parts[0] || '').toLowerCase();
                    const badgeReq = (parts.slice(1).join('·') || '').toLowerCase();
                    const match =
                      catalog.find((b) => String(b.label || '').trim().toLowerCase() === badgeName) ||
                      (badgeReq ? catalog.find((b) => String(b.req || '').trim().toLowerCase() === badgeReq) : null);
                    if (match && /^nuevo logro/i.test(noteTxt)) {
                      noteTxt = `${match.label} · ${match.req}`;
                    }
                    const icon = match ? match.icon : 'trophy';
                    const tier = match ? match.tier : 'gold';
                    achThumbHtml = `<div class="alert-ach-thumb flex-shrink-0 d-flex align-items-center justify-content-center" style="width:50px;height:50px;border-radius:14px;background:rgba(232,106,58,0.10);border:1px solid var(--accent-border);padding:3px;">${window.GymMane.makeBadgeSvg(icon, tier, true)}</div>`;
                  }
                  const overCap = itemIdx >= 6;
                  let rtExObjs = [];
                  let rtMeta = {};
                  if (isWorkout) {
                    const rawTitleLower = String(dispTitle || '').trim().toLowerCase();
                    const matchedRt = (state.db.routines || []).find(
                      (r) => String(r.title || '').trim().toLowerCase() === rawTitleLower
                    );
                    if (matchedRt && Array.isArray(matchedRt.exercises)) {
                      rtMeta = matchedRt.exercise_meta || {};
                      rtExObjs = matchedRt.exercises
                        .map((exId) => (state.db.exercises || []).find((e) => e.id === exId))
                        .filter(Boolean);
                    }
                  }
                  const hasRtExercises = rtExObjs.length > 0;
                  const rtThumbStrip = hasRtExercises
                    ? `<div class="d-flex align-items-center gap-1 flex-wrap mt-1 alert-rt-thumb-strip">
                         ${rtExObjs.slice(0, 4).map((ex) => customExThumbHtml(ex)).join('')}
                         ${rtExObjs.length > 4 ? `<span class="quiet-chip font-mono-num" style="font-size:11px;padding:2px 7px;">+${rtExObjs.length - 4}</span>` : ''}
                         <span class="ms-1 fw-medium" style="font-size:12px;color:var(--accent-text);">Ver ${rtExObjs.length} ${rtExObjs.length === 1 ? 'ejercicio' : 'ejercicios'} ▾</span>
                       </div>`
                    : '';
                  const rtDetailAccordion = hasRtExercises
                    ? `<div class="alert-rt-detail" data-alert-rt-detail="${escapeHtml(n.id)}">
                         <div class="alert-rt-detail-inner">
                           <div class="d-flex flex-column gap-2 pt-2 mt-2 border-top" style="border-color:var(--glass-border)!important;">
                             ${rtExObjs.map((ex, eIdx) => {
                               const m = rtMeta[ex.id] || {};
                               const setsLbl = `${m.sets || ex.sets || 3} × ${m.reps || ex.reps || '10-12'}`;
                               return `<button type="button" class="d-flex align-items-center gap-2 p-2 rounded-3 border-0 text-start w-100" style="background:rgba(255,255,255,0.04);color:var(--text-primary);cursor:pointer;" data-open-ex="${escapeHtml(ex.id)}">
                                 ${customExThumbHtml(ex)}
                                 <div class="min-w-0 flex-grow-1">
                                   <div class="fw-medium text-truncate" style="font-size:13px;">${eIdx + 1}. ${escapeHtml(ex.name)}</div>
                                   <div class="text-muted-c font-mono-num" style="font-size:11px;">${escapeHtml(ex.category || 'Fuerza')} · ${escapeHtml(setsLbl)}${m.rest ? ` · ${escapeHtml(m.rest)}` : ''}</div>
                                 </div>
                                 <i data-lucide="chevron-right" style="width:14px;height:14px;opacity:0.6;flex-shrink:0;"></i>
                               </button>`;
                             }).join('')}
                           </div>
                         </div>
                       </div>`
                    : '';
                  return `
                            <div class="glass-subcard p-3 d-flex align-items-start gap-3 alert-item-row ${hasRtExercises ? 'alert-rt-toggle' : ''} ${overCap ? 'is-hidden-cap' : ''}" data-alert-type="${escapeHtml(n.type || 'other')}" data-alert-idx="${itemIdx}" ${hasRtExercises ? `data-toggle-alert-rt="${escapeHtml(n.id)}"` : ''}>
                              ${achThumbHtml}
                              <div class="flex-grow-1 min-w-0 d-flex flex-column gap-1">
                                <div class="d-flex align-items-center justify-content-between gap-2">
                                  <div class="d-flex align-items-center gap-2 min-w-0">
                                    <span class="status-dot ${tm.dot} flex-shrink-0"></span>
                                    <span class="alert-row-title text-truncate">${escapeHtml(dispTitle)}</span>
                                    <span class="quiet-chip flex-shrink-0 ${n.type === 'achievement' ? 'quiet-chip-accent' : ''}" style="font-size:11px;font-weight:600;padding:2px 8px;">${tm.chip}</span>
                                  </div>
                                  <span class="font-mono-num alert-row-time text-nowrap flex-shrink-0">${escapeHtml(dispTime)}</span>
                                </div>
                                ${hasStats
                      ? `<div class="d-flex flex-wrap gap-1 font-mono-num" style="font-size:11.5px;">
                                         <span class="quiet-chip">${Number(n.duration_min)} min</span>
                                         <span class="quiet-chip">${Math.round(Number(n.total_volume_kg) || 0).toLocaleString('es-ES')} kg</span>
                                         <span class="quiet-chip">RPE ${Number(n.perceived_effort)}/10</span>
                                       </div>`
                      : ''
                    }
                                ${noteTxt ? `<div class="alert-row-note">${escapeHtml(noteTxt)}</div>` : ''}
                                ${rtThumbStrip}
                                ${rtDetailAccordion}
                              </div>
                            </div>`;
                })
                .join('')}
                      </div>
                      ${g.items.length > 6 ? `<div class="text-center mb-2"><button type="button" class="btn-glass-secondary px-3" style="height:32px;font-size:12px;" data-alert-show-more="${escapeHtml(g.sid)}" data-alert-total="${g.items.length}">Ver más (+${g.items.length - 6})</button></div>` : ''}
                      <div class="d-flex flex-wrap justify-content-end gap-2">
                        <button type="button" class="btn-glass-secondary px-3" style="height:34px;font-size:12.5px;" data-toggle-alert-user="${escapeHtml(g.sid)}">Cerrar</button>
                        ${g.student ? `<button type="button" class="btn-glass-secondary px-3" style="height:34px;font-size:12.5px;" data-open-360="${escapeHtml(g.student.id)}"><i data-lucide="history" style="width:14px;height:14px;"></i>Historial 360°</button>` : ''}
                        <button type="button" class="btn-glass-accent px-3" style="height:34px;font-size:12.5px;" data-reply-student="${escapeHtml(g.sid)}">
                          <i data-lucide="message-square" style="width:14px;height:14px;"></i>Responder al chat
                        </button>
                      </div>
                    </div>
                    </div>
                  </div>
                </div>`;
          })
          .join('')}
          </div>
        `
        : '<div class="glass-card p-5 text-center text-muted-c">No tienes alertas en esta vista</div>'
      }
      </div>
    `;
  }

  function getOrInitDraft(assignment, routine) {
    if (!state.workoutDraft[assignment.id]) {
      const entry = {};
      routine.exercises.forEach((exId) => {
        const ex = state.db.exercises.find((e) => e.id === exId);
        entry[exId] = {
          done: assignment.status === 'completed',
          weight: ex && ex.id === 'ex-squat' ? 60 : ex && ex.id === 'ex-deadlift' ? 50 : 20
        };
      });
      state.workoutDraft[assignment.id] = entry;
    }
    return state.workoutDraft[assignment.id];
  }

  function pickSuggestedFreeRoutine() {
    const all = (state.db.routines || []).filter((r) => r && Array.isArray(r.exercises) && r.exercises.length > 0);
    if (!all.length) return { routine: null, reason: '' };

    const history = (state.db.assignments || [])
      .filter((a) => a && a.routine_id)
      .slice()
      .sort((a, b) => String(b.completed_at || b.assigned_date || '').localeCompare(String(a.completed_at || a.assigned_date || '')));

    const lastAsg = history[0] || null;
    const recentIds = new Set(history.slice(0, 3).map((a) => a.routine_id));
    const lastRt = lastAsg ? all.find((r) => r.id === lastAsg.routine_id) : null;
    const fatiguedMuscles = new Set((lastRt && Array.isArray(lastRt.target_muscles)) ? lastRt.target_muscles : []);

    // Prefer routines not recently assigned by the coach & targeting complementary muscle groups
    let candidates = all.filter((r) => !recentIds.has(r.id));
    let reason = 'Sugerencia aleatoria de hoy';
    if (lastRt && candidates.length) {
      const fresh = candidates.filter((r) => {
        const tm = Array.isArray(r.target_muscles) ? r.target_muscles : [];
        return !tm.some((m) => fatiguedMuscles.has(m));
      });
      if (fresh.length) {
        candidates = fresh;
        reason = `Complementa tu última rutina (${lastRt.title})`;
      } else {
        reason = `Rotación distinta a ${lastRt.title}`;
      }
    } else if (!candidates.length) {
      candidates = all.filter((r) => !lastAsg || r.id !== lastAsg.routine_id);
      if (!candidates.length) candidates = all;
      reason = lastRt ? `Alternativa a ${lastRt.title}` : 'Sugerencia aleatoria de hoy';
    }

    const seedStr = `${getTodayKey()}|${state.user?.id || ''}|${state.freePlanRoll || 0}`;
    let hash = 0;
    for (let i = 0; i < seedStr.length; i++) hash = ((hash << 5) - hash + seedStr.charCodeAt(i)) | 0;
    const pick = candidates[Math.abs(hash) % candidates.length];
    return { routine: pick, reason };
  }

  function renderStudentToday() {
    // Prioridad 1: rutina pendiente asignada por el Coach (las completadas ya no aparecen)
    const coachAssignment = state.db.assignments.find((a) => a.status !== 'completed') || null;
    const mySub = (state.db.subscriptions || []).find((s) => s.student_id === state.user.id) || null;
    const mySubInfo = getSubInfo(mySub);
    const subBannerHtml =
      mySub && (mySubInfo.status === 'expiring' || mySubInfo.status === 'expired')
        ? `<div class="glass-card sub-banner-student ${mySubInfo.status === 'expired' ? 'is-expired' : ''} p-3 mb-3 d-flex align-items-center justify-content-between gap-2 flex-wrap">
             <div class="d-flex align-items-center gap-2">
               <i data-lucide="calendar-clock" style="width:18px;height:18px;color:${mySubInfo.status === 'expired' ? '#ef4444' : '#f59e0b'};flex-shrink:0;"></i>
               <div style="font-size:13px;">
                 <strong>${mySubInfo.status === 'expired' ? 'Tu suscripción venció' : 'Tu suscripción está por vencer'}</strong>
                 <span class="text-secondary-c"> · ${escapeHtml(mySub.plan_name || 'Mensual')} · ${escapeHtml(formatShortDateOnly(mySub.end_date))} (${escapeHtml(mySubInfo.text)})</span>
               </div>
             </div>
             <button type="button" class="sub-row-btn" data-inline-tab="messages">Renovar con tu coach</button>
           </div>`
        : '';

    // Prioridad 2: si el Coach aún no asigna nada, sugerir rutina aleatoria o complementaria según el historial del Coach
    if (!coachAssignment) {
      const obData = window.ProfitOnboarding ? window.ProfitOnboarding.load(state.user.id) : null;
      const suggested = pickSuggestedFreeRoutine();
      const personalRt = suggested.routine;
      const planBanner = window.ProfitGymWP
        ? window.ProfitGymWP.renderPlanOverview(state.user, obData, getTodayBurnedKcal(state.user.id), getTodayWaterMl(state.user.id))
        : '';

      return `
        <div class="view-enter">
          ${subBannerHtml}
          <div class="hero-glass-banner hero-glass-banner-student mb-3">
            <div class="d-flex flex-wrap align-items-end justify-content-between gap-3">
              <div>
                <div class="quiet-chip mb-2">${escapeHtml(state.user.name)} · Plan libre</div>
                <h1 class="page-title">${escapeHtml(personalRt ? personalRt.title : 'Entrenamiento libre')}</h1>
                <p class="page-subtitle">El coach aún no asigna rutina hoy · Cuando lo haga, su rutina tomará prioridad automáticamente</p>
              </div>
              <div class="d-flex flex-wrap gap-2">
                <button type="button" class="btn-glass-accent px-3" data-open-onboarding="1">${obData && obData.goal ? 'Editar mi plan' : 'Crear mi plan'}</button>
                <button type="button" class="btn-glass-secondary px-3" data-jump-tab="library">Ver ejercicios</button>
              </div>
            </div>
          </div>

          ${planBanner}

          <div class="mb-3">${window.MyWorkouts.renderAttendanceCard(state.user.id)}</div>

          ${personalRt
          ? `
          <div class="glass-card p-3 p-md-4">
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
              <div>
                <div class="section-label mb-0">Sugerencia para entrenar hoy (Plan libre)</div>
                <div class="text-secondary-c" style="font-size:12.5px;">${escapeHtml(personalRt.focus)} · ${personalRt.duration_min} min · ${escapeHtml(personalRt.difficulty)}${suggested.reason ? ` · ${escapeHtml(suggested.reason)}` : ''}</div>
              </div>
              <div class="d-flex align-items-center gap-2">
                <button type="button" class="quiet-chip border-0" style="cursor:pointer;" id="shuffleFreePlanBtn">Otra sugerencia</button>
                <button type="button" class="quiet-chip quiet-chip-accent border-0" style="cursor:pointer;" id="startFreestyleFromEmptyBtn">+ Entrenamiento libre</button>
              </div>
            </div>
            <div class="d-flex flex-column gap-2">
              ${personalRt.exercises
            .map((id) => state.db.exercises.find((e) => e.id === id))
            .filter(Boolean)
            .map(
              (ex) => `
                <div class="ex-check-row" style="min-width:0;overflow:hidden;">
                  <img src="${thumbSrc(ex)}" ${thumbAttr(ex)} alt="${escapeHtml(ex.name)}" class="ex-thumb-mini d-none d-sm-block flex-shrink-0" style="background:#bfc5cb;" />
                  <div class="flex-grow-1" style="min-width:0;">
                    <div class="fw-medium text-truncate" style="font-size:14px;">${escapeHtml(ex.name)}</div>
                    <div class="text-muted-c font-mono-num" style="font-size:12px;">${ex.sets} × ${escapeHtml(ex.reps)} · Descanso ${ex.rest_seconds}s</div>
                  </div>
                  <button type="button" class="quiet-chip border-0 py-1 px-2 flex-shrink-0" style="font-size:11.5px;cursor:pointer;" data-open-ex="${ex.id}">Ver técnica</button>
                </div>
              `
            )
            .join('')}
            </div>
          </div>
          `
          : ''
        }
        </div>
      `;
    }

    const assignment = coachAssignment;
    const routine = state.db.routines.find((r) => r.id === assignment.routine_id) || state.db.routines[0];
    const draft = getOrInitDraft(assignment, routine);
    const exObjs = routine.exercises.map((id) => state.db.exercises.find((e) => e.id === id)).filter(Boolean);
    const doneCount = exObjs.filter((ex) => draft[ex.id]?.done).length;
    const pct = Math.round((doneCount / Math.max(1, exObjs.length)) * 100);
    const isCompleted = assignment.status === 'completed';

    const obData = window.ProfitOnboarding ? window.ProfitOnboarding.load(state.user.id) : null;
    const planBanner = window.ProfitGymWP
      ? window.ProfitGymWP.renderPlanOverview(state.user, obData, getTodayBurnedKcal(state.user.id), getTodayWaterMl(state.user.id))
      : '';

    return `
      <div class="view-enter">
        ${subBannerHtml}
        <div class="hero-glass-banner hero-glass-banner-student mb-3">
          <div class="d-flex flex-wrap align-items-end justify-content-between gap-3">
            <div>
              <div class="quiet-chip mb-2">${escapeHtml(state.user.name)} · Racha ${state.user.streak_days} días</div>
              <h1 class="page-title">${escapeHtml(routine.title)}</h1>
              <p class="page-subtitle">${escapeHtml(routine.focus)} · ${routine.duration_min} min · ${escapeHtml(routine.difficulty)}</p>
            </div>
            ${isCompleted
        ? `<span class="quiet-chip quiet-chip-positive py-2 px-3"><span class="status-dot dot-positive"></span>Completada · Coach notificado</span>`
        : `<span class="quiet-chip quiet-chip-accent py-2 px-3 font-mono-num">${doneCount}/${exObjs.length} ejercicios</span>`
      }
          </div>
        </div>
        ${planBanner}

        <div class="row g-3">
          <div class="col-lg-8 d-flex flex-column gap-3">
            ${assignment.coach_note
        ? `<div class="glass-card p-3"><div class="section-label mb-1">Indicación del Coach</div><div class="text-secondary-c" style="font-size:13px;">${escapeHtml(assignment.coach_note)}</div></div>`
        : ''
      }
            ${window.MyWorkouts.renderAttendanceCard(state.user.id)}
            <div class="glass-card p-3 p-md-4">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="section-label m-0">Progreso de hoy</span>
                <span class="font-mono-num fw-medium" style="font-size:13px;">${pct}%</span>
              </div>
              <div class="glass-progress mb-4">
                <div class="glass-progress-bar ${isCompleted ? 'done' : ''}" style="width:${pct}%;"></div>
              </div>

              <div class="d-flex flex-column gap-2">
                ${exObjs
        .map((ex) => {
          const row = draft[ex.id];
          return `
                    <div class="ex-check-row flex-column align-items-stretch ${row.done ? 'done' : ''}" style="min-width:0;overflow:hidden;gap:0;">
                      <div class="d-flex align-items-center gap-2 gap-sm-3 w-100" style="min-width:0;">
                        <button type="button" class="ex-check-btn flex-shrink-0 ${row.done ? 'checked' : ''}" data-toggle-ex="${ex.id}" data-asg="${assignment.id}" aria-label="Marcar ${escapeHtml(ex.name)}">
                          <i data-lucide="check" style="width:14px;height:14px;"></i>
                        </button>
                        <img src="${thumbSrc(ex)}" ${thumbAttr(ex)} alt="${escapeHtml(ex.name)}" class="ex-thumb-mini d-none d-sm-block flex-shrink-0" style="background:#bfc5cb;" />
                        <div class="flex-grow-1" style="min-width:0;overflow:hidden;cursor:pointer;" data-toggle-preview="${ex.id}">
                          <div class="d-flex align-items-center gap-2" style="min-width:0;">
                            <span class="fw-medium text-truncate" style="font-size:14px;min-width:0;">${escapeHtml(ex.name)}</span>
                            <button type="button" class="quiet-chip border-0 py-0 px-2 flex-shrink-0" style="font-size:11px;cursor:pointer;white-space:nowrap;" data-open-ex="${ex.id}">Ver técnica</button>
                          </div>
                          <div class="text-muted-c font-mono-num text-truncate" style="font-size:12px;">${ex.sets} × ${escapeHtml(ex.reps)} · Descanso ${ex.rest_seconds}s</div>
                        </div>
                        <div class="d-flex align-items-center gap-1 flex-shrink-0">
                          <input type="number" min="0" step="2.5" class="form-control form-control-glass font-mono-num text-center" style="width:60px;padding:5px 6px;" value="${row.weight}" data-weight-ex="${ex.id}" data-asg="${assignment.id}" />
                          <span class="text-muted-c" style="font-size:12px;">kg</span>
                        </div>
                      </div>
                      <div class="ex-mobile-preview d-sm-none" id="exPrev-${ex.id}">
                        <div class="d-flex align-items-center gap-3 pt-2">
                          <img src="${thumbSrc(ex)}" ${thumbAttr(ex)} alt="${escapeHtml(ex.name)}" style="width:84px;height:84px;border-radius:10px;object-fit:contain;background:#b6bcc2;flex-shrink:0;" />
                          <div class="min-w-0 flex-grow-1">
                            <div class="text-secondary-c mb-2" style="font-size:12px;line-height:1.4;">${escapeHtml(ex.benefit)}</div>
                            <button type="button" class="quiet-chip quiet-chip-accent border-0" style="cursor:pointer;padding:4px 12px;font-size:11.5px;" data-open-ex="${ex.id}">Ver ejercicio</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  `;
        })
        .join('')}
              </div>

              ${!isCompleted
        ? `
                <div class="mt-4 pt-3 border-top" style="border-color: var(--glass-border) !important;">
                  <div class="row g-2 mb-3">
                    <div class="col-md-4">
                      <label for="finishRpe" class="section-label">Esfuerzo (1-10)</label>
                      <input type="number" id="finishRpe" min="1" max="10" value="8" class="form-control form-control-glass font-mono-num" />
                    </div>
                    <div class="col-md-8">
                      <label for="finishNote" class="section-label">Nota para el Coach</label>
                      <input type="text" id="finishNote" class="form-control form-control-glass" placeholder="Sensaciones o cargas logradas hoy" />
                    </div>
                  </div>
                  <button type="button" class="btn-glass-accent w-100" style="height:44px;" id="finishWorkoutBtn" data-asg="${assignment.id}">
                    Finalizar rutina y notificar al Coach
                  </button>
                </div>
              `
        : ''
      }
            </div>
          </div>

          <div class="col-lg-4 d-flex flex-column gap-3">
            <div class="glass-card p-3 p-md-4">
              <div class="section-label mb-2">Músculos trabajados hoy</div>
              ${(() => {
        const counts = {};
        const secSet = new Set();
        exObjs.forEach((ex) => {
          (ex.primary_muscles || []).forEach((m) => { counts[m] = (counts[m] || 0) + 1; });
          (ex.secondary_muscles || []).forEach((m) => secSet.add(m));
        });
        let primaryList = Object.entries(counts)
          .sort((a, b) => b[1] - a[1])
          .map(([m]) => m);
        let secondaryList = [...secSet].filter((m) => !counts[m]);
        if (!primaryList.length && Array.isArray(routine.target_muscles)) {
          primaryList = routine.target_muscles.slice(0, 3);
          secondaryList = routine.target_muscles.slice(3);
        }
        const primaryShown = primaryList.slice(0, 4);
        const secondaryShown = [...primaryList.slice(4), ...secondaryList];
        const chipsHtml = primaryShown.map((m) => {
          const lbl = window.PROFIT_MUSCLES?.[m]?.name || m;
          return `<span class="quiet-chip quiet-chip-accent">${escapeHtml(lbl)}</span>`;
        }).join('') + secondaryShown.slice(0, 6).map((m) => {
          const lbl = window.PROFIT_MUSCLES?.[m]?.name || m;
          return `<span class="quiet-chip quiet-chip-secondary">${escapeHtml(lbl)}</span>`;
        }).join('');
        return `${window.ProfitAnatomy.render({ primary: primaryShown, secondary: secondaryShown })}${chipsHtml ? `<div class="d-flex flex-wrap justify-content-center gap-1 mt-2">${chipsHtml}</div>` : ''}`;
      })()}
              <div class="section-label mt-3 mb-2">Beneficios</div>
              <ul class="ps-3 text-secondary-c m-0" style="font-size:12px;">
                ${routine.benefits.map((b) => `<li class="mb-1">${escapeHtml(b)}</li>`).join('')}
              </ul>
            </div>

            <div class="glass-card p-3">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="section-label m-0">Descanso</span>
                <span class="font-mono-num fs-5" id="restClock">${formatClock(state.restTimer.seconds)}</span>
              </div>
              <div class="d-flex gap-2">
                <button type="button" class="btn-glass-secondary flex-grow-1" style="height:32px;" data-timer="60">60s</button>
                <button type="button" class="btn-glass-secondary flex-grow-1" style="height:32px;" data-timer="90">90s</button>
                <button type="button" class="btn-glass-secondary flex-grow-1" style="height:32px;" data-timer="120">120s</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function formatShortDateTime(raw) {
    if (!raw) return '';
    const s = String(raw).trim();
    if (/^\d{1,2}:\d{2}$/.test(s)) return s;
    const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? s.replace(' ', 'T') : s;
    const d = new Date(normalized);
    if (Number.isNaN(d.getTime())) return s.slice(0, 16).replace('T', ' ');
    const time = d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false });
    const now = new Date();
    const isToday =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (isToday) return `Hoy · ${time}`;
    const day = d.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' }).replace('.', '');
    return `${day} · ${time}`;
  }

  function formatClock(sec) {
    return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }

  function startRestTimer(seconds) {
    if (state.restTimer.interval) clearInterval(state.restTimer.interval);
    state.restTimer.seconds = seconds;
    const el = document.getElementById('restClock');
    if (el) el.textContent = formatClock(seconds);
    window.MyWorkouts.startRestPill(seconds, () => {
      showToast('Descanso terminado', 'Listo para la siguiente serie');
    });
    state.restTimer.interval = setInterval(() => {
      state.restTimer.seconds = Math.max(0, state.restTimer.seconds - 1);
      const clock = document.getElementById('restClock');
      if (clock) clock.textContent = formatClock(state.restTimer.seconds);
      if (state.restTimer.seconds === 0) {
        clearInterval(state.restTimer.interval);
      }
    }, 1000);
  }

  function openExerciseModal(exId, routineId = null) {
    const ex = state.db.exercises.find((e) => e.id === exId);
    if (!ex) return;
    state.selectedExerciseId = ex.id;
    state.selectedRoutineId = routineId || null;
    renderExerciseModalContent();
    exerciseModal.show();
  }

  function renderExerciseModalContent() {
    const ex = state.db.exercises.find((e) => e.id === state.selectedExerciseId);
    if (!ex) return;
    if (window.Profit3D) window.Profit3D.unmount();

    const rt = state.selectedRoutineId
      ? state.db.routines.find((r) => r.id === state.selectedRoutineId)
      : null;
    const rtExercises = rt
      ? rt.exercises.map((id) => state.db.exercises.find((e) => e.id === id)).filter(Boolean)
      : [];

    const routineSwitcher =
      rtExercises.length > 1
        ? `
        <div class="mb-3">
          <div class="section-label mb-2">${escapeHtml(rt.title)} · ${rtExercises.length} ejercicios</div>
          <div class="d-flex flex-wrap gap-2">
            ${rtExercises
          .map(
            (item, idx) => `
              <button type="button" class="quiet-chip border-0 d-inline-flex align-items-center gap-2 ${item.id === ex.id ? 'quiet-chip-accent' : ''}" style="cursor:pointer;padding:3px 10px 3px 3px;" data-switch-ex="${item.id}">
                <img src="${thumbSrc(item)}" ${thumbAttr(item)} alt="${escapeHtml(item.name)}" style="width:24px;height:24px;border-radius:6px;object-fit:cover;background:#bfc5cb;" />
                <span>${idx + 1}. ${escapeHtml(item.name)}</span>
              </button>
            `
          )
          .join('')}
          </div>
        </div>
      `
        : '';

    document.getElementById('exModalTitle').textContent = ex.name;
    document.getElementById('exModalMeta').textContent = `${ex.category} · ${ex.home ? 'Sin máquinas' : 'Gimnasio'} · ${ex.sets} × ${ex.reps} · Descanso ${ex.rest_seconds}s`;

    document.getElementById('exModalBody').innerHTML = `
      ${routineSwitcher}
      <div class="row g-3">
        <div class="col-md-7">
          <div class="viewer3d-wrap mb-3">
            <div class="viewer3d-stage" id="ex3dStage">
              <div class="viewer3d-status" id="ex3dStatus">Cargando animación 3D…</div>
            </div>
            <div class="viewer3d-controls">
              <button type="button" class="viewer3d-btn" id="ex3dPlayBtn" aria-label="Pausar o reproducir">⏸</button>
              <input type="range" class="viewer3d-scrub" id="ex3dScrub" min="0" max="1000" value="0" />
              <button type="button" class="viewer3d-btn font-mono-num" id="ex3dSpeedBtn" data-speed="1">1×</button>
              <button type="button" class="viewer3d-btn" id="ex3dResetBtn" aria-label="Centrar cámara">⟲</button>
            </div>
          </div>
          <div class="d-flex align-items-center justify-content-between mb-2">
            <span class="section-label m-0">Beneficio principal</span>
            <span class="font-mono-num text-muted-c" style="font-size:12px;">~${ex.calories_est} kcal / sesión</span>
          </div>
          <p class="text-secondary-c mb-3" style="font-size:13px;">${escapeHtml(ex.benefit)}</p>
          <div class="section-label">Claves de técnica</div>
          <ul class="ps-3 text-secondary-c m-0" style="font-size:13px;">
            ${ex.cues.map((c) => `<li class="mb-1">${escapeHtml(c)}</li>`).join('')}
          </ul>
        </div>
        <div class="col-md-5">
          <div class="glass-subcard p-3 h-100">
            <div class="section-label mb-2 text-center">Zonas beneficiadas</div>
            ${window.ProfitAnatomy.render({ primary: ex.primary_muscles, secondary: ex.secondary_muscles })}
            <div class="d-flex flex-wrap justify-content-center gap-1 mt-3">
              ${ex.primary_muscles
        .map((m) => `<span class="quiet-chip quiet-chip-accent">${escapeHtml(window.PROFIT_MUSCLES[m]?.name || m)}</span>`)
        .join('')}
              ${ex.secondary_muscles
        .map((m) => `<span class="quiet-chip">${escapeHtml(window.PROFIT_MUSCLES[m]?.name || m)}</span>`)
        .join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    const stage = document.getElementById('ex3dStage');
    const statusEl = document.getElementById('ex3dStatus');
    const playBtn = document.getElementById('ex3dPlayBtn');
    const scrub = document.getElementById('ex3dScrub');
    const speedBtn = document.getElementById('ex3dSpeedBtn');
    const resetBtn = document.getElementById('ex3dResetBtn');
    const speeds = [0.5, 1, 1.5, 2];

    if (stage && window.Profit3D) {
      setTimeout(() => {
        window.Profit3D.mount(stage, ex.model3d, {
          onProgress: (ratio) => {
            if (scrub) scrub.value = Math.round(ratio * 1000);
          },
          onStatus: (status, msg) => {
            if (!statusEl) return;
            if (status === 'loading') {
              statusEl.textContent = 'Cargando animación 3D…';
              statusEl.style.display = 'flex';
            } else if (status === 'error') {
              statusEl.textContent = msg || 'Error al cargar el modelo 3D';
              statusEl.style.display = 'flex';
            } else {
              statusEl.style.display = 'none';
            }
          }
        });
      }, 60);
    }

    playBtn?.addEventListener('click', () => {
      if (!window.Profit3D) return;
      const isPlaying = window.Profit3D.togglePlay();
      playBtn.textContent = isPlaying ? '⏸' : '▶';
    });
    scrub?.addEventListener('input', () => {
      if (!window.Profit3D) return;
      window.Profit3D.seek(Number(scrub.value) / 1000);
      if (playBtn) playBtn.textContent = '▶';
    });
    speedBtn?.addEventListener('click', () => {
      if (!window.Profit3D) return;
      const cur = Number(speedBtn.dataset.speed) || 1;
      const next = speeds[(speeds.indexOf(cur) + 1) % speeds.length];
      speedBtn.dataset.speed = String(next);
      speedBtn.textContent = `${next}×`;
      window.Profit3D.setSpeed(next);
    });
    resetBtn?.addEventListener('click', () => {
      window.Profit3D?.resetCamera();
    });

    document.querySelectorAll('[data-switch-ex]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextId = btn.dataset.switchEx;
        if (nextId === state.selectedExerciseId) return;
        state.selectedExerciseId = nextId;
        renderExerciseModalContent();
      });
    });
  }

  const customAssignState = {
    mode: 'custom', // 'custom' | 'template'
    items: [] // { id, name, muscle, sets, reps, rest }
  };

  function customExThumbHtml(ex) {
    if (!ex) return '';
    const mId = ex.model3d && ex.model3d.startsWith('machine:') ? ex.model3d.slice(8) : '';
    const useGlb = ex.model3d && window.ProfitGlbThumbs && window.ProfitGlbThumbs.needsCleanThumb(ex.model3d);
    const cached = mId && window.ProfitMachineThumbs
      ? window.ProfitMachineThumbs.get(mId)
      : useGlb
        ? window.ProfitGlbThumbs.get(ex.model3d)
        : '';
    const rawThumb = ex.frames?.[0] || '';
    const cleanThumb = rawThumb && rawThumb.startsWith('assets/3d/') && !rawThumb.includes('?') ? `${rawThumb}?v=2` : rawThumb;
    const src = cached || ((mId || useGlb) ? 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' : cleanThumb);
    const attrs = mId ? `data-machine-thumb="${mId}"` : useGlb ? `data-glb-thumb="${ex.model3d}"` : '';
    return `<img src="${src}" ${attrs} alt="" style="width:42px;height:42px;border-radius:10px;object-fit:cover;background:#bfc5cb;flex-shrink:0;" loading="lazy" />`;
  }

  function renderCustomAssignCatalog(query = '') {
    const el = document.getElementById('customRtCatalog');
    if (!el) return;
    const q = String(query || '').trim().toLowerCase();
    const selectedIds = new Set(customAssignState.items.map((x) => x.id));
    const list = (state.db.exercises || [])
      .filter((ex) => {
        if (!q) return true;
        return `${ex.name || ''} ${ex.primary_muscle || ''} ${ex.equipment || ''}`.toLowerCase().includes(q);
      })
      .slice(0, 40);
    if (!list.length) {
      el.innerHTML = '<div class="text-muted-c text-center py-4" style="font-size:12.5px;">No se encontraron ejercicios.</div>';
      return;
    }
    el.innerHTML = list
      .map((ex) => {
        const added = selectedIds.has(ex.id);
        return `
        <button type="button" class="glass-subcard music-queue-item p-2 px-2 border-0 w-100 text-start d-flex align-items-center justify-content-between gap-2" style="cursor:${added ? 'default' : 'pointer'};color:var(--text-primary);${added ? 'background:rgba(22,163,74,0.06);border:1px solid rgba(22,163,74,0.22)!important;' : ''}" data-add-custom-ex="${ex.id}" ${added ? 'disabled' : ''}>
          <div class="d-flex align-items-center gap-2 min-w-0" style="${added ? 'opacity:0.78;' : ''}">
            ${customExThumbHtml(ex)}
            <div class="min-w-0">
              <div class="fw-medium text-truncate" style="font-size:12.5px;">${escapeHtml(ex.name)}</div>
              <div class="text-muted-c text-truncate" style="font-size:11px;">${escapeHtml(ex.equipment || '')}</div>
            </div>
          </div>
          <span class="quiet-chip flex-shrink-0 ${added ? 'quiet-chip-positive' : ''}" style="font-size:11px;font-weight:700;${added ? 'opacity:1;' : ''}">${added ? '✓ Listo' : '+'}</span>
        </button>`;
      })
      .join('');
    if (window.ProfitMachineThumbs) window.ProfitMachineThumbs.hydrate();
    if (window.ProfitGlbThumbs) window.ProfitGlbThumbs.hydrate();
    el.querySelectorAll('[data-add-custom-ex]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ex = (state.db.exercises || []).find((e) => e.id === btn.dataset.addCustomEx);
        if (!ex || customAssignState.items.some((x) => x.id === ex.id)) return;
        customAssignState.items.push({
          id: ex.id,
          name: ex.name,
          sets: ex.default_sets || 3,
          reps: String(ex.default_reps || '10-12'),
          rest: String(ex.rest_sec ? `${ex.rest_sec}s` : '60s')
        });
        renderCustomAssignCatalog(document.getElementById('customRtSearch')?.value || '');
        renderCustomAssignSelected();
      });
    });
  }

  function renderCustomAssignSelected() {
    const el = document.getElementById('customRtSelected');
    const countEl = document.getElementById('customRtCount');
    if (countEl) {
      const n = customAssignState.items.length;
      countEl.textContent = `${n} ${n === 1 ? 'ejercicio' : 'ejercicios'}`;
    }
    if (!el) return;
    if (!customAssignState.items.length) {
      el.innerHTML = '<div class="text-muted-c text-center py-4" style="font-size:12.5px;">Toca <strong>+</strong> en los ejercicios de la izquierda para armar el paquete.</div>';
      return;
    }
    el.innerHTML = customAssignState.items
      .map((it, idx) => {
        const exObj = (state.db.exercises || []).find((e) => e.id === it.id);
        return `
      <div class="glass-subcard music-queue-item p-2 px-2 d-flex flex-column gap-2">
        <div class="d-flex align-items-center justify-content-between gap-2">
          <div class="d-flex align-items-center gap-2 min-w-0">
            ${customExThumbHtml(exObj)}
            <div class="fw-medium text-truncate" style="font-size:12.5px;">${idx + 1}. ${escapeHtml(it.name)}</div>
          </div>
          <button type="button" class="btn border-0 p-0 text-muted-c" style="background:transparent;font-size:15px;line-height:1;" data-rm-custom-ex="${idx}" aria-label="Quitar">×</button>
        </div>
        <div class="d-flex align-items-center gap-1">
          <input type="number" min="1" max="20" value="${it.sets}" class="form-control form-control-glass text-center px-1" style="height:28px;font-size:11.5px;width:54px;" data-cr-field="sets" data-cr-idx="${idx}" title="Series" placeholder="Series" />
          <span class="text-muted-c" style="font-size:11px;">×</span>
          <input type="text" value="${escapeHtml(it.reps)}" class="form-control form-control-glass text-center px-1" style="height:28px;font-size:11.5px;width:72px;" data-cr-field="reps" data-cr-idx="${idx}" title="Repeticiones" placeholder="10-12" />
          <input type="text" value="${escapeHtml(it.rest)}" class="form-control form-control-glass text-center px-1 ms-auto" style="height:28px;font-size:11.5px;width:58px;" data-cr-field="rest" data-cr-idx="${idx}" title="Descanso" placeholder="60s" />
        </div>
      </div>`;
      })
      .join('');
    if (window.ProfitMachineThumbs) window.ProfitMachineThumbs.hydrate();
    if (window.ProfitGlbThumbs) window.ProfitGlbThumbs.hydrate();
    el.querySelectorAll('[data-rm-custom-ex]').forEach((btn) => {
      btn.addEventListener('click', () => {
        customAssignState.items.splice(Number(btn.dataset.rmCustomEx), 1);
        renderCustomAssignCatalog(document.getElementById('customRtSearch')?.value || '');
        renderCustomAssignSelected();
      });
    });
    el.querySelectorAll('[data-cr-field]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const i = Number(inp.dataset.crIdx);
        const f = inp.dataset.crField;
        if (!customAssignState.items[i]) return;
        customAssignState.items[i][f] = f === 'sets' ? (Number(inp.value) || 3) : inp.value;
      });
    });
  }

  function applyAssignMode(mode) {
    customAssignState.mode = mode;
    const seg = document.getElementById('assignModeSeg');
    if (seg) {
      seg.dataset.pos = mode === 'template' ? '1' : '0';
      seg.querySelectorAll('[data-assign-mode]').forEach((b) => b.classList.toggle('active', b.dataset.assignMode === mode));
    }
    document.getElementById('assignCustomPane')?.classList.toggle('d-none', mode !== 'custom');
    document.getElementById('assignTemplatePane')?.classList.toggle('d-none', mode !== 'template');
  }

  function openAssignModal(preselect = null) {
    if (!isCoachLike()) return;
    customAssignState.items = [];
    const titleInp = document.getElementById('customRtTitle');
    if (titleInp) titleInp.value = '';
    const searchInp = document.getElementById('customRtSearch');
    if (searchInp) searchInp.value = '';
    applyAssignMode('custom');

    window.ProfitUI.renderSelect(document.getElementById('assignStudentMount'), {
      id: 'assignStudent',
      value: preselect || (students()[0]?.id ?? ''),
      options: students().map((s) => ({ value: s.id, label: s.name, sub: s.goal }))
    });
    window.ProfitUI.renderSelect(document.getElementById('assignRoutineMount'), {
      id: 'assignRoutine',
      value: state.db.routines[0]?.id ?? '',
      options: state.db.routines.map((r) => ({
        value: r.id,
        label: r.title,
        sub: `${r.home ? 'Sin máquinas' : 'Gimnasio'} · ${r.duration_min} min`
      }))
    });
    window.ProfitUI.renderSelect(document.getElementById('customRtLevelMount'), {
      id: 'customRtLevel',
      value: 'Intermedio',
      options: [
        { value: 'Principiante', label: 'Principiante' },
        { value: 'Intermedio', label: 'Intermedio' },
        { value: 'Avanzado', label: 'Avanzado' }
      ]
    });
    window.ProfitUI.renderDatePicker(document.getElementById('assignDateMount'), {
      id: 'assignDate',
      value: new Date().toISOString().slice(0, 10)
    });
    renderCustomAssignCatalog('');
    renderCustomAssignSelected();
    assignModal.show();
  }

  const PERU_LOCATIONS = {
    'Lima': [
      'Miraflores', 'San Isidro', 'Santiago de Surco', 'San Borja', 'La Molina', 'Barranco', 'Jesús María', 'Lince',
      'Magdalena del Mar', 'Pueblo Libre', 'San Miguel', 'Surquillo', 'Chorrillos', 'Cercado de Lima', 'Breña',
      'La Victoria', 'Rímac', 'Los Olivos', 'San Martín de Porres', 'Independencia', 'Comas', 'San Juan de Lurigancho',
      'San Juan de Miraflores', 'Villa María del Triunfo', 'Villa El Salvador', 'Ate', 'Santa Anita', 'El Agustino',
      'Chaclacayo', 'Lurigancho-Chosica', 'Lurín', 'Pachacámac', 'Punta Hermosa', 'Carabayllo', 'Puente Piedra'
    ],
    'Callao': ['Callao', 'Bellavista', 'La Perla', 'La Punta', 'Carmen de la Legua', 'Ventanilla', 'Mi Perú'],
    'Arequipa': ['Arequipa', 'Yanahuara', 'Cayma', 'Cerro Colorado', 'José Luis Bustamante y Rivero', 'Miraflores', 'Paucarpata', 'Sachaca', 'Socabaya'],
    'Trujillo': ['Trujillo', 'Víctor Larco Herrera', 'La Esperanza', 'El Porvenir', 'Florencia de Mora', 'Moche', 'Huanchaco', 'Laredo'],
    'Cusco': ['Cusco', 'Wanchaq', 'San Sebastián', 'San Jerónimo', 'Santiago', 'Saylla', 'Poroy'],
    'Chiclayo': ['Chiclayo', 'José Leonardo Ortiz', 'La Victoria', 'Pimentel', 'Lambayeque', 'Monsefú', 'Reque'],
    'Piura': ['Piura', 'Castilla', 'Veintiséis de Octubre', 'Catacaos', 'Sullana', 'Talara', 'Paita'],
    'Huancayo': ['Huancayo', 'El Tambo', 'Chilca', 'Pilcomayo', 'San Agustín de Cajas'],
    'Iquitos': ['Iquitos', 'Punchana', 'Belén', 'San Juan Bautista'],
    'Tacna': ['Tacna', 'Alto de la Alianza', 'Ciudad Nueva', 'Coronel Gregorio Albarracín', 'Pocollay'],
    'Ica': ['Ica', 'Parcona', 'La Tinguiña', 'Subtanjalla', 'Pisco', 'Chincha Alta', 'Nazca'],
    'Puno': ['Puno', 'Juliaca', 'San Miguel', 'Ilave'],
    'Santa (Chimbote)': ['Chimbote', 'Nuevo Chimbote', 'Coishco', 'Santa'],
    'Cajamarca': ['Cajamarca', 'Los Baños del Inca', 'Llacanora'],
    'Huánuco': ['Huánuco', 'Amarilis', 'Pillco Marca'],
    'Coronel Portillo': ['Callería (Pucallpa)', 'Yarinacocha', 'Manantay'],
    'Huamanga': ['Ayacucho', 'San Juan Bautista', 'Carmen Alto', 'Jesús Nazareno'],
    'San Martín': ['Tarapoto', 'Morales', 'La Banda de Shilcayo'],
    'Huaraz': ['Huaraz', 'Independencia'],
    'Tumbes': ['Tumbes', 'Corrales', 'Zorritos'],
    'Mariscal Nieto': ['Moquegua', 'Samegua', 'Ilo']
  };

  function openProfileModal(userId) {
    const target = userId === state.user.id ? state.user : state.db.users.find((u) => u.id === userId);
    if (!target) return;
    pendingPhotoDataUrl = null;
    document.getElementById('profileModalTitle').textContent =
      target.id === state.user.id ? 'Mi perfil' : `Editar perfil · ${target.name}`;
    document.getElementById('editUserId').value = target.id;
    document.getElementById('editName').value = target.name || '';
    document.getElementById('editEmail').value = target.email || '';
    document.getElementById('editPhone').value = target.phone || '';
    document.getElementById('editAddress').value = target.address || '';

    // Parse "Distrito, Provincia" if saved previously
    const parts = String(target.address || '').split(',').map((s) => s.trim());
    const initProv = PERU_LOCATIONS[parts[1]] ? parts[1] : (PERU_LOCATIONS[parts[0]] ? parts[0] : 'Lima');
    const provList = Object.keys(PERU_LOCATIONS);
    const initDist = PERU_LOCATIONS[initProv].includes(parts[0]) ? parts[0] : PERU_LOCATIONS[initProv][0];

    const syncHiddenAddress = () => {
      const p = document.getElementById('editProv')?.value || initProv;
      const d = document.getElementById('editDist')?.value || '';
      document.getElementById('editAddress').value = d ? `${d}, ${p}` : p;
    };

    const renderDistrictSelect = (prov, selectedDist) => {
      const dists = PERU_LOCATIONS[prov] || [];
      window.ProfitUI.renderSelect(document.getElementById('editDistMount'), {
        id: 'editDist',
        value: dists.includes(selectedDist) ? selectedDist : dists[0] || '',
        options: dists.map((d) => ({ value: d, label: d }))
      });
      document.getElementById('editDist')?.addEventListener('change', syncHiddenAddress);
      syncHiddenAddress();
    };

    window.ProfitUI.renderSelect(document.getElementById('editProvMount'), {
      id: 'editProv',
      value: initProv,
      options: provList.map((p) => ({ value: p, label: p }))
    });
    renderDistrictSelect(initProv, initDist);
    document.getElementById('editProv')?.addEventListener('change', (e) => {
      renderDistrictSelect(e.target.value, '');
    });

    document.getElementById('editGoal').value = target.goal || '';
    document.getElementById('editPhotoPreview').src = userAvatarSrc(target);
    document.getElementById('editCoachFields').classList.toggle('d-none', state.user.role !== 'coach' || target.role !== 'student');
    const isSelf = target.id === state.user.id;
    const isAdminOther = isAdminRole() && !isSelf;
    const pwSec = document.getElementById('changePasswordSection');
    const pwLbl = document.getElementById('pwSectionLabel');
    const pwCurWrap = document.getElementById('pwCurrentWrap');
    const pwNewWrap = document.getElementById('pwNewWrap');
    const pwGenBtn = document.getElementById('pwGenBtn');
    const pwBtn = document.getElementById('changePasswordBtn');
    const pwFb = document.getElementById('pwFeedback');
    const pwCur = document.getElementById('pwCurrent');
    const pwNew = document.getElementById('pwNew');
    if (pwCur) pwCur.value = '';
    if (pwNew) { pwNew.value = ''; pwNew.type = 'password'; }
    if (pwFb) { pwFb.classList.add('d-none'); pwFb.textContent = ''; }
    if (pwSec) pwSec.classList.toggle('d-none', !isSelf && !isAdminOther);
    if (pwCurWrap) pwCurWrap.classList.toggle('d-none', isAdminOther);
    if (pwNewWrap) pwNewWrap.className = isAdminOther ? 'col-12' : 'col-6';
    if (pwGenBtn) pwGenBtn.classList.toggle('d-none', !isAdminOther);
    if (pwLbl) pwLbl.textContent = isAdminOther ? `Restablecer contraseña de ${target.name} (Admin)` : 'Cambiar contraseña';
    if (pwBtn) {
      pwBtn.textContent = isAdminOther ? 'Restablecer clave' : 'Actualizar contraseña';
      pwBtn.dataset.adminTargetId = isAdminOther ? target.id : '';
      pwBtn.dataset.adminTargetName = isAdminOther ? target.name : '';
      pwBtn.dataset.adminTargetPhone = isAdminOther ? (target.phone || '') : '';
      pwBtn.dataset.adminTargetUser = isAdminOther ? (target.username || target.email || '') : '';
    }
    window.ProfitUI.renderSelect(document.getElementById('editLevelMount'), {
      id: 'editLevel',
      value: target.level || 'Intermedio',
      options: [
        { value: 'Principiante', label: 'Principiante' },
        { value: 'Intermedio', label: 'Intermedio' },
        { value: 'Avanzado', label: 'Avanzado' }
      ]
    });
    profileModal.show();
  }

  function openClientModal() {
    if (state.user.role !== 'coach') return;
    window.ProfitUI.renderSelect(document.getElementById('clientLevelMount'), {
      id: 'clientLevel',
      value: 'Intermedio',
      options: [
        { value: 'Principiante', label: 'Principiante' },
        { value: 'Intermedio', label: 'Intermedio' },
        { value: 'Avanzado', label: 'Avanzado' }
      ]
    });
    clientModal.show();
  }

  function bindViewEvents() {
    document.getElementById('openAssignModalBtn')?.addEventListener('click', () => openAssignModal());
    document.getElementById('openClientModalBtn')?.addEventListener('click', () => openClientModal());

    document.querySelectorAll('[data-jump-routine]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigateTo(isCoachLike() ? 'routines' : 'today');
      });
    });

    document.querySelectorAll('[data-inline-tab]').forEach((btn) => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.inlineTab));
    });

    // Interactividad del Panel del entrenador (delegación única sin listeners duplicados)
    const panelTbody = document.getElementById('panelAssignmentsTbody');
    const panelPagerWrap = document.getElementById('panelAssignmentsPagerWrap');
    const refreshPanelTable = () => {
      if (!panelTbody) return;
      const list = getFilteredPanelAssignments();
      panelTbody.innerHTML = renderPanelAssignmentRows(list);
      if (panelPagerWrap) panelPagerWrap.innerHTML = renderPagerHtml('panelAssignmentsPager', state.panelPage, list.length);
      if (window.lucide) window.lucide.createIcons();
    };

    panelPagerWrap?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pager-dir]');
      if (!btn || btn.disabled) return;
      state.panelPage = Math.max(1, (state.panelPage || 1) + Number(btn.dataset.pagerDir || 0));
      refreshPanelTable();
    });

    panelTbody?.addEventListener('click', (e) => {
      const emptyBtn = e.target.closest('#panelEmptyAssignBtn');
      if (emptyBtn) {
        openAssignModal();
        return;
      }
      const chatBtn = e.target.closest('[data-panel-chat]');
      if (chatBtn) {
        state.chatPeerId = chatBtn.dataset.panelChat;
        state.coachChatOpen = true;
        navigateTo('messages');
        return;
      }
      const assignBtn = e.target.closest('[data-quick-assign]');
      if (assignBtn) {
        openAssignModal(assignBtn.dataset.quickAssign);
      }
    });

    const setPanelFilter = (filterKey, scrollToTable = false) => {
      state.panelFilter = filterKey;
      state.panelPage = 1;
      document.querySelectorAll('[data-panel-filter]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.panelFilter === state.panelFilter);
      });
      refreshPanelTable();
      if (scrollToTable) {
        document.getElementById('panelAssignmentsSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };

    document.querySelectorAll('[data-panel-filter]').forEach((btn) => {
      btn.addEventListener('click', () => setPanelFilter(btn.dataset.panelFilter));
    });

    document.querySelectorAll('[data-panel-kpi-filter]').forEach((btn) => {
      btn.addEventListener('click', () => setPanelFilter(btn.dataset.panelKpiFilter, true));
    });

    document.getElementById('panelSearchInput')?.addEventListener('input', (e) => {
      state.panelSearch = e.target.value || '';
      state.panelPage = 1;
      refreshPanelTable();
    });

    document.getElementById('panelMarkAllReadBtn')?.addEventListener('click', async () => {
      try {
        await window.ProfitAPI.markAllRead();
        state.db.notifications.forEach((n) => { n.read = true; });
        showToast('Alertas actualizadas', 'Todas las alertas fueron marcadas como leídas');
        renderAppShell();
      } catch (err) {
        showToast('Error', err.message, true);
      }
    });

    document.getElementById('panelViewAllAlertsBtn')?.addEventListener('click', () => {
      state.expandedAlertStudentId = null;
      navigateTo('alerts');
    });

    document.querySelectorAll('[data-panel-alert-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.panelAlertId;
        const notif = state.db.notifications.find((n) => String(n.id) === String(id));
        const sid = notif ? resolveAlertGroupInfo(notif).sid : null;
        if (notif && !notif.read) {
          notif.read = true;
          try { await window.ProfitAPI.markRead(id); } catch (_) { }
        }
        state.expandedAlertStudentId = sid;
        navigateTo('alerts');
      });
    });

    // Botones de pantalla de cuenta suspendida (Yape)
    document.getElementById('copyYapeBtn')?.addEventListener('click', async (e) => {
      const num = e.currentTarget.dataset.yapeNum || '';
      try {
        await navigator.clipboard.writeText(num.replace(/\s+/g, ''));
        showToast('Número copiado', `Yape: ${num}`);
      } catch (_) {
        showToast('Yape', num);
      }
    });

    document.getElementById('notifyYapePaidBtn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const coach = state.db.users.find((u) => u.role === 'coach');
      if (!coach) {
        navigateTo('messages');
        return;
      }
      btn.disabled = true;
      const plan = btn.dataset.yapePlan || 'Mensual';
      const amt = btn.dataset.yapeAmount || '';
      const msgText = `Hola coach, ya realicé el pago por Yape para renovar mi suscripción (${plan}${amt && amt !== 'Según tu plan' ? ` · ${amt}` : ''}). Por favor confírmame para reactivar mi cuenta.`;
      try {
        if (window.ProfitChat) {
          await window.ProfitChat.sendMessage({
            from_id: state.user.id,
            to_id: coach.id,
            text: msgText
          });
        }
        state.chatPeerId = coach.id;
        showToast('Aviso enviado', 'Tu coach recibió la notificación de tu pago por Yape');
        navigateTo('messages');
      } catch (err) {
        showToast('Error', err.message || 'No se pudo enviar el aviso', true);
        btn.disabled = false;
      }
    });

    // Interactividad de Suscripciones / Matrículas (delegación única)
    document.getElementById('openSubModalBtn')?.addEventListener('click', () => openSubscriptionModal());

    const subsTbody = document.getElementById('panelSubsTbody');
    const subsPagerWrap = document.getElementById('panelSubsPagerWrap');
    const refreshSubsTable = () => {
      if (!subsTbody) return;
      subsTbody.innerHTML = buildStudentSubRows(state.subFilter);
      const count = students().filter((u) => state.subFilter === 'all' || getSubInfo((state.db.subscriptions || []).find((s) => s.student_id === u.id) || null).status === state.subFilter).length;
      if (subsPagerWrap) subsPagerWrap.innerHTML = renderPagerHtml('panelSubsPager', state.subPage, count);
      if (window.lucide) window.lucide.createIcons();
    };

    subsPagerWrap?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pager-dir]');
      if (!btn || btn.disabled) return;
      state.subPage = Math.max(1, (state.subPage || 1) + Number(btn.dataset.pagerDir || 0));
      refreshSubsTable();
    });

    document.querySelectorAll('[data-sub-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.subFilter = btn.dataset.subFilter;
        state.subPage = 1;
        document.querySelectorAll('[data-sub-filter]').forEach((b) => {
          b.classList.toggle('is-active', b.dataset.subFilter === state.subFilter);
        });
        refreshSubsTable();
      });
    });

    subsTbody?.addEventListener('click', async (e) => {
      const waMissing = e.target.closest('[data-sub-wa-missing]');
      if (waMissing) {
        showToast('Sin teléfono', `Agrega el número de WhatsApp de ${waMissing.dataset.subWaMissing} en Alumnos`, true);
        return;
      }
      const editBtn = e.target.closest('[data-sub-edit]');
      if (editBtn) {
        openSubscriptionModal(editBtn.dataset.subEdit);
        return;
      }
      const renewBtn = e.target.closest('[data-sub-renew]');
      if (renewBtn) {
        const sid = renewBtn.dataset.subRenew;
        const stObj = state.db.users.find((u) => u.id === sid);
        renewBtn.disabled = true;
        try {
          const updated = await window.ProfitAPI.renewSubscription(sid);
          const idx = (state.db.subscriptions || []).findIndex((s) => s.student_id === sid);
          if (idx >= 0) state.db.subscriptions[idx] = updated;
          else state.db.subscriptions.push(updated);
          showToast('Matrícula renovada', `${stObj?.name || 'Alumno'} · Vence el ${formatShortDateOnly(updated.end_date)}`);
          renderView();
        } catch (err) {
          showToast('Error', err.message, true);
          renewBtn.disabled = false;
        }
      }
    });

    document.querySelectorAll('[data-quick-assign]').forEach((btn) => {
      if (panelTbody && panelTbody.contains(btn)) return;
      btn.addEventListener('click', () => openAssignModal(btn.dataset.quickAssign));
    });

    document.querySelectorAll('[data-clients-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.clientsTab === 'team' ? 'team' : 'students';
        if (state.clientsTab === tab) return;
        state.clientsTab = tab;
        const seg = document.getElementById('clientsSeg');
        if (seg) seg.dataset.pos = tab === 'team' ? '1' : '0';
        document.querySelectorAll('[data-clients-tab]').forEach((b) => {
          b.classList.toggle('active', b.dataset.clientsTab === tab);
        });
        const grid = document.getElementById('clientsGridContent');
        if (grid) {
          grid.classList.remove('routines-animate');
          void grid.offsetWidth;
          grid.innerHTML = renderClientsInner(tab);
          grid.classList.add('routines-animate');
          if (window.lucide) window.lucide.createIcons();
          grid.querySelectorAll('[data-coach-students]').forEach((b) => {
            b.addEventListener('click', () => openCoachStudentsModal(b.dataset.coachStudents));
          });
          grid.querySelectorAll('[data-open-access]').forEach((b) => {
            b.addEventListener('click', () => openAccessModal(b.dataset.openAccess));
          });
          grid.querySelectorAll('[data-edit-user]').forEach((b) => {
            b.addEventListener('click', () => openProfileModal(b.dataset.editUser));
          });
          grid.querySelectorAll('[data-quick-assign]').forEach((b) => {
            b.addEventListener('click', () => openAssignModal(b.dataset.quickAssign));
          });
        } else {
          renderView();
        }
      });
    });

    document.querySelectorAll('[data-coach-students]').forEach((btn) => {
      btn.addEventListener('click', () => openCoachStudentsModal(btn.dataset.coachStudents));
    });

    document.querySelectorAll('[data-open-access]').forEach((btn) => {
      btn.addEventListener('click', () => openAccessModal(btn.dataset.openAccess));
    });

    document.querySelectorAll('[data-edit-user]').forEach((btn) => {
      btn.addEventListener('click', () => openProfileModal(btn.dataset.editUser));
    });

    if (!window.__profitDelClientDelegated) {
      window.__profitDelClientDelegated = true;
      document.addEventListener('click', (ev) => {
        const btn = ev.target && ev.target.closest ? ev.target.closest('[data-del-client]') : null;
        if (!btn) return;
        const cid = btn.getAttribute('data-del-client');
        const name = btn.getAttribute('data-del-name') || 'este alumno';
        openConfirmModal({
          title: 'Eliminar alumno',
          message: `¿Eliminar la cuenta de ${name} y sus rutinas asignadas? Esta acción no se puede deshacer.`,
          confirmText: 'Eliminar',
          danger: true,
          onConfirm: async () => {
            try {
              await window.ProfitAPI.deleteClient(cid);
              await loadSessionData();
              showToast('Alumno eliminado', `La cuenta de ${name} fue eliminada`);
              renderAppShell();
            } catch (err) {
              showToast('Error', err.message, true);
            }
          }
        });
      });
    }

    document.querySelectorAll('[data-slib-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.slibMode;
        if (state.studentLibMode === mode) return;
        state.studentLibMode = mode;
        const seg = document.getElementById('studentLibSeg');
        if (seg) seg.dataset.pos = mode === 'gifs' ? '1' : '0';
        document.querySelectorAll('[data-slib-mode]').forEach((b) => {
          b.classList.toggle('active', b.dataset.slibMode === mode);
        });
        const content = document.getElementById('studentLibContent');
        if (content) {
          content.classList.remove('routines-animate');
          void content.offsetWidth;
          if (mode === 'gifs' && window.ProfitRepDB) {
            content.classList.add('routines-animate');
            window.ProfitRepDB.mount(content, state.user.id, exerciseModal);
          } else {
            content.innerHTML = renderExerciseGrid();
            content.classList.add('routines-animate');
            window.ProfitSequence.startAll(1350);
            bindViewEvents();
          }
        }
      });
    });

    document.querySelectorAll('[data-rt-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.rtMode;
        if (state.routinesMode === mode) return;
        state.routinesMode = mode;
        const seg = document.getElementById('routinesSeg');
        if (seg) seg.dataset.pos = mode === 'biblioteca' ? '2' : mode === 'ejercicios' ? '1' : '0';
        document.querySelectorAll('[data-rt-mode]').forEach((b) => {
          b.classList.toggle('active', b.dataset.rtMode === mode);
        });
        const content = document.getElementById('routinesContent');
        if (content) {
          content.classList.remove('routines-animate');
          void content.offsetWidth;
          if (mode === 'biblioteca' && window.ProfitRepDB) {
            content.classList.add('routines-animate');
            window.ProfitRepDB.mount(content, state.user.id, exerciseModal);
          } else {
            content.innerHTML = renderRoutinesInner();
            content.classList.add('routines-animate');
            if (window.lucide) window.lucide.createIcons();
            window.ProfitSequence.startAll(1350);
            bindViewEvents();
          }
        } else {
          renderView();
        }
      });
    });

    document.querySelectorAll('[data-filter-env]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextEnv = btn.dataset.filterEnv;
        if (state.envFilter === nextEnv) return;
        state.envFilter = nextEnv;
        document.querySelectorAll('[data-filter-env]').forEach((b) => {
          b.classList.toggle('quiet-chip-positive', b.dataset.filterEnv === nextEnv);
        });
        updateExerciseGridInPlace();
      });
    });

    document.querySelectorAll('[data-filter-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextCat = btn.dataset.filterCat;
        if (state.exerciseFilter === nextCat) return;
        state.exerciseFilter = nextCat;
        document.querySelectorAll('[data-filter-cat]').forEach((b) => {
          b.classList.toggle('quiet-chip-accent', b.dataset.filterCat === nextCat);
        });
        updateExerciseGridInPlace();
      });
    });

    document.querySelectorAll('[data-toggle-preview]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-ex]')) return;
        const target = document.getElementById(`exPrev-${el.dataset.togglePreview}`);
        if (!target) return;
        const willOpen = !target.classList.contains('is-open');
        document.querySelectorAll('.ex-mobile-preview.is-open').forEach((p) => p.classList.remove('is-open'));
        if (willOpen) {
          target.classList.add('is-open');
          if (window.ProfitMachineThumbs) window.ProfitMachineThumbs.hydrate();
          if (window.ProfitGlbThumbs) window.ProfitGlbThumbs.hydrate();
        }
      });
    });

    document.querySelectorAll('[data-open-ex]').forEach((el) => {
      el.addEventListener('click', () => openExerciseModal(el.dataset.openEx, el.dataset.openRt || null));
    });

    const updateMuscleInPlace = (muscleId) => {
      const activeMuscle = window.PROFIT_MUSCLES[muscleId];
      if (!activeMuscle) return;
      state.selectedMuscle = muscleId;
      const bodyMount = document.getElementById('anatomyBodyMount');
      if (bodyMount) {
        const anatIds = new Set(activeMuscle.anatomical || []);
        bodyMount.querySelectorAll('.bm-path').forEach((p) => {
          const hit = anatIds.has(p.dataset.bmId);
          p.classList.toggle('bm-selected', hit);
          p.classList.toggle('bm-primary', false);
          p.classList.toggle('bm-secondary', false);
        });
        bodyMount.querySelectorAll('.bm-callout').forEach((g) => {
          const hit = g.dataset.muscle === muscleId;
          g.classList.toggle('is-active', hit);
          g.classList.toggle('is-selected', hit);
        });
      }
      const detailMount = document.getElementById('anatomyDetailMount');
      if (detailMount) {
        detailMount.innerHTML = renderAnatomyDetailInner(activeMuscle);
        detailMount.querySelectorAll('[data-open-ex]').forEach((b) => {
          b.addEventListener('click', () => {
            state.selectedExerciseId = b.dataset.openEx;
            state.exModalMediaMode = null;
            renderExerciseModalContent();
            exerciseModal?.show();
          });
        });
      }
    };

    const bodyMountEl = document.getElementById('anatomyBodyMount');
    if (bodyMountEl && bodyMountEl.dataset.bound !== '1') {
      bodyMountEl.dataset.bound = '1';
      bodyMountEl.addEventListener('click', (e) => {
        const flipBtn = e.target.closest('[data-flip-anatomy]');
        if (flipBtn) {
          state.anatomySide = (state.anatomySide || 'front') === 'front' ? 'back' : 'front';
          const activeMuscle = window.PROFIT_MUSCLES[state.selectedMuscle] || window.PROFIT_MUSCLES.chest;
          bodyMountEl.innerHTML = window.ProfitAnatomy.render({ primary: [activeMuscle.id], selected: activeMuscle.id, large: true, side: state.anatomySide });
          if (window.lucide) window.lucide.createIcons();
          return;
        }
        const muscleEl = e.target.closest('[data-muscle]');
        if (muscleEl) {
          const id = muscleEl.dataset.muscle;
          if (id && window.PROFIT_MUSCLES[id]) updateMuscleInPlace(id);
        }
      });
    }

    document.querySelectorAll('[data-muscle-pick]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.musclePick;
        if (id && window.PROFIT_MUSCLES[id]) updateMuscleInPlace(id);
      });
    });

    document.querySelectorAll('[data-mark-read]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await window.ProfitAPI.markRead(btn.dataset.markRead);
        await loadSessionData();
        renderAppShell();
      });
    });

    document.getElementById('markAllReadBtn')?.addEventListener('click', async () => {
      await window.ProfitAPI.markAllRead();
      await loadSessionData();
      renderAppShell();
    });

    document.querySelectorAll('[data-toggle-ex]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const row = state.workoutDraft[btn.dataset.asg]?.[btn.dataset.toggleEx];
        if (row) {
          row.done = !row.done;
          renderView();
        }
      });
    });

    document.querySelectorAll('[data-weight-ex]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const row = state.workoutDraft[inp.dataset.asg]?.[inp.dataset.weightEx];
        if (row) row.weight = parseFloat(inp.value) || 0;
      });
    });

    document.querySelectorAll('[data-timer]').forEach((btn) => {
      btn.addEventListener('click', () => startRestTimer(parseInt(btn.dataset.timer, 10)));
    });

    // Chat / Messages events
    const threadBox = document.getElementById('chatThreadBox');
    if (threadBox) threadBox.scrollTop = threadBox.scrollHeight;

    const kbInput = document.getElementById('chatTextInput');
    if (kbInput) {
      const chatCard = kbInput.closest('.glass-card');
      const getVh = () => (window.visualViewport ? window.visualViewport.height : window.innerHeight);
      if (!window.__profitBaseVh || getVh() > window.__profitBaseVh) {
        window.__profitBaseVh = getVh();
      }
      const restoreAfterKeyboard = () => {
        document.body.classList.remove('is-kb-open');
        if (chatCard) chatCard.style.height = '';
      };
      const fitToKeyboard = () => {
        const vh = getVh();
        if (vh >= (window.__profitBaseVh || vh) - 80) {
          // Keyboard closed (even if Android didn't fire blur!) -> restore bottom navbar immediately
          restoreAfterKeyboard();
          return;
        }
        document.body.classList.add('is-kb-open');
        if (chatCard) {
          const top = chatCard.getBoundingClientRect().top;
          chatCard.style.height = `${Math.max(190, Math.round(vh - top - 10))}px`;
        }
        const tb = document.getElementById('chatThreadBox');
        if (tb) tb.scrollTop = tb.scrollHeight;
      };
      kbInput.addEventListener('focus', () => {
        document.body.classList.add('is-kb-open');
        setTimeout(fitToKeyboard, 120);
        setTimeout(fitToKeyboard, 320);
      });
      kbInput.addEventListener('blur', () => {
        setTimeout(() => {
          if (document.activeElement?.id !== 'chatTextInput') restoreAfterKeyboard();
        }, 100);
      });
      if (window.__profitKbResizeHandler) {
        window.visualViewport?.removeEventListener('resize', window.__profitKbResizeHandler);
        window.removeEventListener('resize', window.__profitKbResizeHandler);
      }
      window.__profitKbResizeHandler = fitToKeyboard;
      window.visualViewport?.addEventListener('resize', fitToKeyboard);
      window.addEventListener('resize', fitToKeyboard);
    } else {
      document.body.classList.remove('is-kb-open');
    }

    document.querySelectorAll('[data-chat-peer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.chatPeerId = btn.dataset.chatPeer;
        state.coachChatOpen = true;
        renderView();
        syncUnreadBadgesInPlace();
      });
    });

    document.getElementById('coachChatBackBtn')?.addEventListener('click', () => {
      state.coachChatOpen = false;
      renderView();
    });

    document.getElementById('chatListSearchInput')?.addEventListener('input', (e) => {
      state.chatListSearch = e.target.value || '';
      const pos = e.target.selectionStart || state.chatListSearch.length;
      renderView();
      const nextInp = document.getElementById('chatListSearchInput');
      if (nextInp) {
        nextInp.focus();
        try { nextInp.setSelectionRange(pos, pos); } catch (_) { }
      }
    });

    document.querySelectorAll('[data-alerts-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.alertsFilter = btn.dataset.alertsFilter === 'unread' ? 'unread' : 'all';
        renderView();
      });
    });

    const positionAlertSegThumb = (bar) => {
      if (!bar) return;
      const active = bar.querySelector('.alert-seg-btn.is-active');
      const thumb = bar.querySelector('.alert-seg-thumb');
      if (!active || !thumb) return;
      thumb.style.width = `${active.offsetWidth}px`;
      thumb.style.transform = `translateX(${active.offsetLeft}px)`;
    };
    document.querySelectorAll('.alert-seg-bar').forEach((bar) => {
      requestAnimationFrame(() => positionAlertSegThumb(bar));
    });

    document.querySelectorAll('[data-toggle-alert-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.toggleAlertUser;
        const prevSid = state.expandedAlertStudentId;
        const willOpen = prevSid !== sid;
        state.expandedAlertStudentId = willOpen ? sid : null;

        // Animar acordeón en el lugar (plegar el anterior y desplegar/plegar el actual sin parpadeo)
        document.querySelectorAll('.alert-group-card').forEach((card) => {
          const cid = card.getAttribute('data-alert-card');
          const open = willOpen && cid === sid;
          const panel = card.querySelector('.alert-accordion');
          const headerBtn = card.querySelector('.alert-user-card');
          const lbl = card.querySelector('.alert-toggle-label');
          if (panel) panel.classList.toggle('is-open', open);
          if (headerBtn) headerBtn.classList.toggle('is-open', open);
          if (lbl) lbl.textContent = open ? 'Ocultar' : 'Ver detalle';
          if (open) {
            const bar = card.querySelector('.alert-seg-bar');
            requestAnimationFrame(() => positionAlertSegThumb(bar));
          }
        });

        // Auto-marcar como leídas al abrir las alertas de ese alumno
        if (willOpen) {
          const unreadForStudent = (state.db.notifications || []).filter(
            (n) => !n.read && resolveAlertGroupInfo(n).sid === sid
          );
          if (unreadForStudent.length) {
            unreadForStudent.forEach((n) => { n.read = true; });
            const activeCard = document.querySelector(`.alert-group-card[data-alert-card="${CSS.escape(sid)}"]`);
            activeCard?.querySelector('.count-pill')?.remove();
            const dot = activeCard?.querySelector('.status-dot.dot-accent');
            if (dot) { dot.classList.remove('dot-accent'); dot.classList.add('dot-positive'); }
            syncUnreadBadgesInPlace();
            // Persistir en D1 en segundo plano
            Promise.allSettled(unreadForStudent.map((n) => window.ProfitAPI.markRead(n.id))).catch(() => { });
          }
        }
      });
    });

    document.querySelectorAll('[data-alert-subfilter]').forEach((pill) => {
      pill.addEventListener('click', () => {
        const sid = pill.getAttribute('data-alert-subsid');
        const filterType = pill.getAttribute('data-alert-subfilter') || 'all';
        const card = document.querySelector(`.alert-group-card[data-alert-card="${CSS.escape(sid)}"]`);
        if (!card) return;
        const bar = card.querySelector('.alert-seg-bar');
        card.querySelectorAll('[data-alert-subfilter]').forEach((p) => p.classList.toggle('is-active', p === pill));
        positionAlertSegThumb(bar);
        let shown = 0;
        const listEl = card.querySelector('.alert-items-scroll');
        card.querySelectorAll('.alert-item-row').forEach((row) => {
          const match = filterType === 'all' || row.getAttribute('data-alert-type') === filterType;
          row.classList.toggle('is-hidden-cap', !match || (filterType === 'all' && shown >= 6 && !card.dataset.alertExpandedAll));
          if (match) shown++;
        });
        if (listEl) {
          listEl.classList.remove('is-switching');
          void listEl.offsetWidth;
          listEl.classList.add('is-switching');
        }
        const moreBtn = card.querySelector('[data-alert-show-more]');
        if (moreBtn) {
          moreBtn.style.display = filterType === 'all' && !card.dataset.alertExpandedAll && shown > 6 ? '' : 'none';
        }
      });
    });

    document.querySelectorAll('[data-alert-show-more]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-alert-show-more');
        const card = document.querySelector(`.alert-group-card[data-alert-card="${CSS.escape(sid)}"]`);
        if (!card) return;
        card.dataset.alertExpandedAll = '1';
        card.querySelectorAll('.alert-item-row').forEach((row) => row.classList.remove('is-hidden-cap'));
        btn.remove();
      });
    });

    document.querySelectorAll('[data-toggle-alert-rt]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-ex]')) return;
        const id = row.getAttribute('data-toggle-alert-rt');
        const detail = row.querySelector(`[data-alert-rt-detail="${CSS.escape(id)}"]`);
        if (detail) {
          detail.classList.toggle('is-open');
          if (detail.classList.contains('is-open') && window.ProfitMachineThumbs?.hydrate) {
            window.ProfitMachineThumbs.hydrate(detail);
          }
        }
      });
    });

    document.querySelectorAll('[data-reply-student]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.chatPeerId = btn.dataset.replyStudent;
        state.coachChatOpen = true;
        navigateTo('messages');
      });
    });

    const emojiPop = document.getElementById('chatEmojiPop');
    const tagPop = document.getElementById('chatTagPop');
    const chatInp = document.getElementById('chatTextInput');

    document.getElementById('chatEmojiBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      tagPop?.classList.add('d-none');
      emojiPop?.classList.toggle('d-none');
    });

    document.getElementById('chatTagExBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      emojiPop?.classList.add('d-none');
      tagPop?.classList.toggle('d-none');
      if (!tagPop?.classList.contains('d-none')) {
        setTimeout(() => document.getElementById('chatTagSearch')?.focus(), 40);
      }
    });

    document.querySelectorAll('[data-insert-emoji]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!chatInp) return;
        chatInp.value += btn.dataset.insertEmoji;
        chatInp.focus();
        emojiPop?.classList.add('d-none');
      });
    });

    document.querySelectorAll('[data-insert-ex]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.chatPendingTags = state.chatPendingTags || [];
        const exId = btn.dataset.insertEx;
        const exName = btn.dataset.exName;
        if (!state.chatPendingTags.some((t) => t.id === exId)) {
          state.chatPendingTags.push({ id: exId, name: exName });
        }
        tagPop?.classList.add('d-none');
        const bar = document.getElementById('chatPendingTagsBar');
        if (bar) {
          bar.classList.remove('d-none');
          bar.innerHTML = state.chatPendingTags
            .map((t, i) => `<span class="quiet-chip quiet-chip-accent d-inline-flex align-items-center gap-1" style="padding:2px 8px;font-size:12px;">@${escapeHtml(t.name)} <button type="button" class="border-0 bg-transparent p-0 ms-1" style="color:inherit;font-weight:700;cursor:pointer;line-height:1;" data-remove-chat-tag="${i}" aria-label="Quitar">×</button></span>`)
            .join('');
          bar.querySelectorAll('[data-remove-chat-tag]').forEach((rb) => {
            rb.addEventListener('click', () => {
              state.chatPendingTags.splice(Number(rb.dataset.removeChatTag), 1);
              renderView();
            });
          });
        }
        chatInp?.focus();
      });
    });

    document.querySelectorAll('[data-remove-chat-tag]').forEach((rb) => {
      rb.addEventListener('click', () => {
        state.chatPendingTags = state.chatPendingTags || [];
        state.chatPendingTags.splice(Number(rb.dataset.removeChatTag), 1);
        renderView();
      });
    });

    document.getElementById('chatTagSearch')?.addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      document.querySelectorAll('#chatTagList .chat-tag-item').forEach((item) => {
        item.classList.toggle('d-none', Boolean(q) && !item.textContent.toLowerCase().includes(q));
      });
    });

    document.getElementById('chatSendForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = document.getElementById('chatTextInput');
      const rawText = inp?.value?.trim() || '';
      const tags = (state.chatPendingTags || []).map((t) => `[[ex:${t.id}|${t.name}]]`).join(' ');
      const text = [rawText, tags].filter(Boolean).join(' ').trim();
      if (!text || !state.chatPeerId) return;
      state.chatPendingTags = [];
      window.ProfitChat.sendMessage({
        from_id: state.user.id,
        from_name: state.user.name,
        to_id: state.chatPeerId,
        text
      });
      renderView();
    });

    // GymMane events: Nutrition category/search/add/delete & Recovery timer with audio
    document.querySelectorAll('[data-food-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextCat = btn.dataset.foodCat;
        if (state.foodCat === nextCat) return;
        state.foodCat = nextCat;
        document.querySelectorAll('[data-food-cat]').forEach((b) => {
          b.classList.toggle('quiet-chip-accent', b.dataset.foodCat === nextCat);
        });
        const grid = document.getElementById('foodResultsGrid');
        if (grid) {
          const allFoods = (window.GYMMANE_DATA && window.GYMMANE_DATA.foods) || [];
          const q = (state.foodQuery || '').trim().toLowerCase();
          const matchFn = {
            all: () => true,
            fruit: (f) => f.cat === 'fruit',
            veg: (f) => f.cat === 'veg',
            protein: (f) => ['meat', 'fish', 'egg', 'legume'].includes(f.cat),
            dairy: (f) => f.cat === 'dairy',
            grain: (f) => ['grain', 'nut'].includes(f.cat)
          }[nextCat] || (() => true);
          const filtered = allFoods.filter((f) => matchFn(f) && (!q || f.name.toLowerCase().includes(q)));
          const countEl = document.getElementById('foodCountLabel');
          if (countEl) countEl.textContent = `${filtered.length} alimentos`;
          grid.classList.remove('food-grid-animate');
          void grid.offsetWidth;
          grid.innerHTML = filtered
            .slice(0, 24)
            .map(
              (f) => `
            <div class="col-sm-6">
              <div class="glass-subcard p-2 px-3 d-flex align-items-center justify-content-between gap-2 h-100">
                <div class="d-flex align-items-center gap-2" style="min-width:0;">
                  ${f.img ? `<img src="${f.img}" alt="${escapeHtml(f.name)}" style="width:38px;height:38px;object-fit:contain;border-radius:8px;background:rgba(255,255,255,0.04);flex-shrink:0;" />` : ''}
                  <div style="min-width:0;">
                    <div class="fw-medium text-truncate" style="font-size:13px;">${escapeHtml(f.name)}</div>
                    <div class="font-mono-num text-muted-c" style="font-size:11px;">${f.k} kcal · P ${f.p}g</div>
                  </div>
                </div>
                <button type="button" class="quiet-chip quiet-chip-accent border-0 flex-shrink-0" style="cursor:pointer;padding:3px 9px;" data-add-food="${escapeHtml(f.id)}">+</button>
              </div>
            </div>
          `
            )
            .join('');
          grid.classList.add('food-grid-animate');
          grid.querySelectorAll('[data-add-food]').forEach((ab) => {
            ab.addEventListener('click', () => {
              const food = allFoods.find((f) => f.id === ab.dataset.addFood);
              if (!food) return;
              const updated = window.GymMane.addFood(state.user.id, food);
              state.lastAddedFoodUid = updated[0]?.uid || null;
              showToast('Alimento registrado', `${food.name} añadido a tu diario`);
              syncMyNutritionToCoach();
              checkAndCelebrateNewBadges(true);
              renderView();
              state.lastAddedFoodUid = null;
            });
          });
        } else {
          renderView();
        }
      });
    });

    document.getElementById('foodSearchInput')?.addEventListener('input', (e) => {
      state.foodQuery = e.target.value;
      const pos = e.target.selectionStart;
      renderView();
      const inp = document.getElementById('foodSearchInput');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(pos, pos);
      }
    });

    ['startFreestyleBtn', 'startFreestyleFromEmptyBtn'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => {
        state.tab = isCoachLike() ? 'routines' : 'library';
        const roleRoutes = isCoachLike() ? ROUTES.coach : ROUTES.student;
        history.replaceState(null, '', roleRoutes[state.tab] || '#/ejercicios');
        renderAppShell();
      });
    });

    document.querySelectorAll('#appView [data-open-onboarding]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!window.ProfitOnboarding) return;
        window.ProfitOnboarding.open(state.user, (res) => {
          if (res && res.plan && window.__profitApplyPlan) window.__profitApplyPlan(res);
          renderView();
        }, state.db.exercises, { mode: 'planner' });
      });
    });

    document.querySelectorAll('[data-badges-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.badgesFilter = btn.dataset.badgesFilter;
        renderView();
      });
    });

    document.querySelectorAll('[data-badges-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.badgesCat = btn.dataset.badgesCat;
        renderView();
      });
    });

    document.querySelectorAll('[data-progress-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.progressSub || 'summary';
        if ((state.progressSubTab || 'summary') === next) return;
        const seg = document.getElementById('progressSeg');
        if (seg) {
          seg.dataset.pos = next === 'badges' ? '1' : '0';
          seg.querySelectorAll('.ios-seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        }
        state.progressSubTab = next;
        setTimeout(() => renderView(), 210);
      });
    });

    document.querySelectorAll('#profileModal [data-open-onboarding]').forEach((btn) => {
      if (btn.dataset.bound === '1') return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        if (!window.ProfitOnboarding) return;
        setTimeout(() => {
          window.ProfitOnboarding.open(state.user, (res) => {
            if (res && res.plan && window.__profitApplyPlan) window.__profitApplyPlan(res);
            renderView();
          }, state.db.exercises, { mode: 'planner' });
        }, 180);
      });
    });

    document.querySelectorAll('[data-jump-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.jumpTab;
        if (!nextTab || state.tab === nextTab) return;
        state.tab = nextTab;
        const roleRoutes = isCoachLike() ? ROUTES.coach : ROUTES.student;
        const targetHash = roleRoutes[nextTab] || (isCoachLike() ? '#/panel' : '#/mi-rutina');
        history.replaceState(null, '', targetHash);
        renderAppShell();
      });
    });

    document.querySelectorAll('[data-water-delta]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = `profit_water_v1_${state.user.id}_${new Date().toISOString().slice(0, 10)}`;
        const cur = Math.max(0, Number(localStorage.getItem(key) ?? 1000));
        const next = Math.max(0, Math.min(6000, cur + Number(btn.dataset.waterDelta || 0)));
        localStorage.setItem(key, String(next));
        const statEl = document.getElementById('nutritionWaterStat');
        if (statEl) {
          const pct = Math.min(100, Math.round((next / 2500) * 100));
          statEl.innerHTML = `${(next / 1000).toFixed(2).replace(/0$/, '')} <span class="text-muted-c" style="font-size:13px;font-family:var(--font-mono);">/ 2.5 L · ${pct}%</span>`;
        }
        syncMyNutritionToCoach();
      });
    });

    document.getElementById('addProteinShakeBtn')?.addEventListener('click', () => {
      const shake = { id: 'custom-protein-shake', name: 'Batido post-entreno', k: 130, p: 32, c: 3, f: 1.5, g: 100 };
      const updated = window.GymMane.addFood(state.user.id, shake);
      state.lastAddedFoodUid = updated[0]?.uid || null;
      showToast('Batido registrado', '32g de proteína añadidos a tu diario');
      syncMyNutritionToCoach();
      renderView();
      state.lastAddedFoodUid = null;
    });

    document.querySelectorAll('[data-add-food]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const food = (window.GYMMANE_DATA?.foods || []).find((f) => f.id === btn.dataset.addFood);
        if (!food) return;
        const updated = window.GymMane.addFood(state.user.id, food);
        state.lastAddedFoodUid = updated[0]?.uid || null;
        showToast('Alimento registrado', `${food.name} añadido a tu diario`);
        syncMyNutritionToCoach();
        renderView();
        state.lastAddedFoodUid = null;
      });
    });

    document.querySelectorAll('[data-del-food]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.delFood;
        const row = btn.closest('.food-log-row');
        if (row) {
          row.classList.add('is-leaving');
          setTimeout(() => {
            window.GymMane.removeFood(state.user.id, uid);
            syncMyNutritionToCoach();
            renderView();
          }, 220);
        } else {
          window.GymMane.removeFood(state.user.id, uid);
          syncMyNutritionToCoach();
          renderView();
        }
      });
    });

    document.querySelectorAll('[data-anatomy-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.anatomyTab === 'recovery' ? 'recovery' : 'map';
        if (state.anatomyTab === next && state.tab === 'anatomy') return;
        state.anatomyTab = next;
        const seg = document.getElementById('anatomySeg');
        if (seg) seg.dataset.pos = next === 'recovery' ? '1' : '0';
        document.querySelectorAll('[data-anatomy-tab]').forEach((b) => {
          b.classList.toggle('active', b.dataset.anatomyTab === next);
        });
        if (state.tab !== 'anatomy') {
          navigateTo('anatomy');
        } else {
          renderView();
        }
      });
    });

    if (!window.__profit360Delegated) {
      window.__profit360Delegated = true;
      document.addEventListener('click', (ev) => {
        const btn = ev.target && ev.target.closest ? ev.target.closest('[data-open-360]') : null;
        if (!btn) return;
        ev.preventDefault();
        const sid = btn.getAttribute('data-open-360');
        const tab = btn.getAttribute('data-s360-tab') || btn.getAttribute('data-360-tab') || 'resumen';
        if (sid) openStudent360Modal(sid, tab);
      });
    }
    if (!window.__profitScrollLockBound) {
      window.__profitScrollLockBound = true;
      let startY = 0;
      document.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches[0]) startY = e.touches[0].clientY;
      }, { passive: true });
      document.addEventListener('touchmove', (e) => {
        const hasOverlay = document.body.classList.contains('modal-open') || Boolean(document.querySelector('.ob-overlay, .bc-overlay'));
        if (!hasOverlay) return;
        const scroller = e.target && e.target.closest
          ? e.target.closest('.modal-body, .ob-card, .bc-card, .lg-select-menu, .cf-suggest-list, .s360-tabs')
          : null;
        if (!scroller) {
          if (e.cancelable) e.preventDefault();
          return;
        }
        if (scroller.classList.contains('s360-tabs')) return;
        const canScroll = scroller.scrollHeight > scroller.clientHeight + 1;
        if (!canScroll) {
          if (e.cancelable) e.preventDefault();
          return;
        }
        const curY = e.touches && e.touches[0] ? e.touches[0].clientY : startY;
        const goingUp = curY > startY;
        const goingDown = curY < startY;
        const atTop = scroller.scrollTop <= 0;
        const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
        if ((goingUp && atTop) || (goingDown && atBottom)) {
          if (e.cancelable) e.preventDefault();
        }
      }, { passive: false });
      document.addEventListener('show.bs.modal', () => {
        document.documentElement.classList.add('profit-scroll-lock');
      });
      document.addEventListener('hidden.bs.modal', () => {
        setTimeout(() => {
          if (!document.querySelector('.modal.show, .ob-overlay, .bc-overlay')) {
            document.documentElement.classList.remove('profit-scroll-lock');
          }
        }, 50);
      });
    }

    document.querySelectorAll('[data-edit-nut-goal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openNutritionGoalModal(
          btn.dataset.editNutGoal,
          btn.dataset.nutName || 'Alumno',
          btn.dataset.nutK || 2200,
          btn.dataset.nutP || 140
        );
      });
    });

    document.querySelectorAll('[data-quick-food]').forEach((btn) => {
      btn.addEventListener('click', () => {
        try {
          const food = JSON.parse(btn.dataset.quickFood);
          const updated = window.GymMane.addFood(state.user.id, food);
          state.lastAddedFoodUid = updated[0]?.uid || null;
          showToast('Comida registrada', `${food.name} · ${food.k} kcal`);
          syncMyNutritionToCoach();
          checkAndCelebrateNewBadges(true);
          renderView();
          state.lastAddedFoodUid = null;
        } catch (_) { }
      });
    });

    const PERUVIAN_FOOD_DB = [
      { n: 'Lomo saltado', por: '1 plato (arroz + papa)', k: 640, p: 36, c: 62, f: 24, t: 'carne res arroz papa' },
      { n: 'Arroz con pollo', por: '1 plato', k: 560, p: 34, c: 68, f: 16, t: 'culantro presa verde' },
      { n: 'Ají de gallina', por: '1 plato con arroz y papa', k: 590, p: 30, c: 58, f: 25, t: 'aji pollo crema' },
      { n: 'Pollo a la brasa (1/4 pecho)', por: 'sin piel + ensalada', k: 430, p: 46, c: 12, f: 20, t: 'brasa pechuga pollo' },
      { n: 'Pollo a la brasa (1/4 pierna + papas)', por: 'con papas fritas', k: 780, p: 38, c: 56, f: 42, t: 'brasa pierna fritas' },
      { n: 'Arroz chaufa de pollo', por: '1 plato', k: 580, p: 28, c: 74, f: 18, t: 'chifa arroz sillao' },
      { n: 'Arroz chaufa de carne', por: '1 plato', k: 620, p: 32, c: 72, f: 22, t: 'chifa res' },
      { n: 'Arroz chaufa de mariscos', por: '1 plato', k: 540, p: 30, c: 68, f: 15, t: 'chifa pescado' },
      { n: 'Tallarín verde con bistec', por: '1 plato', k: 680, p: 38, c: 70, f: 26, t: 'pasta albahaca espinaca' },
      { n: 'Tallarín saltado de pollo', por: '1 plato', k: 520, p: 30, c: 64, f: 14, t: 'fideos chifa' },
      { n: 'Tallarín saltado de carne', por: '1 plato', k: 560, p: 34, c: 62, f: 18, t: 'fideos res' },
      { n: 'Seco de res con frejoles y arroz', por: '1 plato', k: 690, p: 38, c: 78, f: 22, t: 'guiso frijol menestra' },
      { n: 'Seco de pollo con arroz', por: '1 plato', k: 540, p: 34, c: 64, f: 15, t: 'guiso culantro' },
      { n: 'Ceviche clásico', por: '1 plato + camote + choclo', k: 340, p: 36, c: 32, f: 6, t: 'pescado limon' },
      { n: 'Ceviche mixto', por: '1 plato', k: 390, p: 38, c: 34, f: 9, t: 'mariscos pescado' },
      { n: 'Tiradito de pescado', por: '1 porción', k: 270, p: 32, c: 16, f: 7, t: 'pescado limon' },
      { n: 'Sudado de pescado', por: '1 plato + yuca o arroz', k: 410, p: 36, c: 34, f: 12, t: 'pescado caldo' },
      { n: 'Pescado a la plancha + ensalada', por: 'filete 200g', k: 290, p: 40, c: 10, f: 9, t: 'filete fit' },
      { n: 'Jalea mixta', por: '1 porción', k: 650, p: 32, c: 54, f: 34, t: 'frito mariscos yuca' },
      { n: 'Pollo a la plancha + papa', por: '1 plato', k: 420, p: 42, c: 38, f: 9, t: 'pechuga sancochada fit' },
      { n: 'Pollo a la plancha + arroz', por: '1 plato', k: 460, p: 42, c: 48, f: 9, t: 'pechuga fit' },
      { n: 'Arroz tapado', por: '1 plato', k: 570, p: 28, c: 64, f: 21, t: 'carne molida huevo' },
      { n: 'Lentejas con arroz y huevo', por: '1 plato', k: 510, p: 24, c: 76, f: 11, t: 'menestra legumbre' },
      { n: 'Frejoles con arroz y pollo', por: '1 plato', k: 580, p: 36, c: 76, f: 13, t: 'menestra frijol' },
      { n: 'Garbanzos con pescado', por: '1 plato', k: 490, p: 34, c: 60, f: 11, t: 'menestra legumbre' },
      { n: 'Quinua guisada con pollo', por: '1 plato', k: 440, p: 34, c: 46, f: 12, t: 'quinoa fit' },
      { n: 'Causa rellena de pollo', por: '1 porción', k: 380, p: 20, c: 40, f: 15, t: 'papa amarilla palta' },
      { n: 'Causa rellena de atún', por: '1 porción', k: 340, p: 22, c: 38, f: 11, t: 'papa atun' },
      { n: 'Papa a la huancaína', por: '1 entrada', k: 320, p: 9, c: 34, f: 16, t: 'entrada aji queso' },
      { n: 'Papa rellena', por: '1 unidad mediana', k: 410, p: 15, c: 44, f: 19, t: 'carne frito' },
      { n: 'Anticuchos de corazón', por: '2 palitos + papa + choclo', k: 430, p: 36, c: 30, f: 18, t: 'parrilla res' },
      { n: 'Caldo de gallina', por: '1 tazón + huevo + presa', k: 460, p: 32, c: 42, f: 16, t: 'sopa fideos' },
      { n: 'Aguadito de pollo', por: '1 plato hondo', k: 380, p: 26, c: 44, f: 10, t: 'sopa arroz culantro' },
      { n: 'Sopa criolla', por: '1 tazón', k: 420, p: 22, c: 40, f: 18, t: 'sopa carne leche' },
      { n: 'Dieta de pollo', por: '1 plato hondo', k: 260, p: 26, c: 28, f: 4, t: 'sopa fit' },
      { n: 'Tacu tacu con bistec', por: '1 plato', k: 720, p: 38, c: 76, f: 28, t: 'frejol arroz' },
      { n: 'Rocoto relleno con pastel de papa', por: '1 porción', k: 560, p: 26, c: 42, f: 30, t: 'arequipa carne' },
      { n: 'Olluco con charqui', por: '1 plato con arroz', k: 470, p: 28, c: 60, f: 12, t: 'guiso criollo' },
      { n: 'Carapulcra con sopa seca', por: '1 plato', k: 740, p: 30, c: 88, f: 28, t: 'chincha papa seca' },
      { n: '3 huevos revueltos', por: '1 porción', k: 220, p: 18, c: 2, f: 15, t: 'desayuno proteina' },
      { n: 'Avena con plátano', por: '1 tazón', k: 310, p: 10, c: 56, f: 5, t: 'desayuno fruta' },
      { n: 'Pan con palta', por: '1 pan francés + 1/2 palta', k: 260, p: 6, c: 29, f: 13, t: 'desayuno' },
      { n: 'Pan con huevo', por: '1 pan francés', k: 245, p: 11, c: 29, f: 9, t: 'desayuno' },
      { n: 'Pan con chicharrón', por: '1 sanguche + camote', k: 540, p: 24, c: 46, f: 29, t: 'desayuno cerdo' },
      { n: 'Tamal criollo', por: '1 unidad', k: 390, p: 12, c: 42, f: 19, t: 'desayuno maiz' },
      { n: 'Humita dulce', por: '1 unidad', k: 240, p: 5, c: 38, f: 8, t: 'desayuno choclo' },
      { n: 'Quinua con manzana y leche', por: '1 vaso grande', k: 210, p: 7, c: 36, f: 4, t: 'desayuno bebida' },
      { n: 'Atún con galletas soda', por: '1 lata + 1 paq', k: 280, p: 26, c: 24, f: 8, t: 'snack proteina' },
      { n: 'Yogur griego con plátano', por: '1 vaso', k: 230, p: 18, c: 28, f: 4, t: 'snack desayuno' },
      { n: 'Batido de proteína con plátano', por: '1 scoop + 1 plátano', k: 235, p: 26, c: 29, f: 2, t: 'whey post entreno' },
      { n: 'Menú casero ejecutivo', por: 'sopa + segundo', k: 680, p: 32, c: 82, f: 22, t: 'almuerzo menu' }
    ];
    const normFoodTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const searchPeruvianFoods = (q) => {
      const nq = normFoodTxt(q);
      if (!nq) return [];
      const tokens = nq.split(/\s+/).filter(Boolean);
      const scored = [];
      for (const item of PERUVIAN_FOOD_DB) {
        const hay = normFoodTxt(`${item.n} ${item.t} ${item.por}`);
        if (!tokens.every((tok) => hay.includes(tok))) continue;
        const nameNorm = normFoodTxt(item.n);
        let score = 0;
        if (nameNorm === nq) score += 100;
        else if (nameNorm.startsWith(nq)) score += 60;
        else if (nameNorm.includes(nq)) score += 35;
        else score += 15;
        scored.push({ item, score });
      }
      scored.sort((a, b) => b.score - a.score || a.item.n.length - b.item.n.length);
      return scored.slice(0, 6).map((x) => x.item);
    };

    const cfForm = document.getElementById('customFoodForm');
    if (cfForm) {
      const cfName = document.getElementById('cfName');
      const cfKcal = document.getElementById('cfKcal');
      const cfProt = document.getElementById('cfProt');
      const cfCarb = document.getElementById('cfCarb');
      const cfSuggest = document.getElementById('cfSuggest');
      const cfAutoHint = document.getElementById('cfAutoHint');
      let cfMatches = [];
      let cfActiveIdx = -1;

      const closeCfSuggest = () => {
        if (cfSuggest) cfSuggest.classList.add('d-none');
        cfActiveIdx = -1;
      };
      const flashField = (el) => {
        if (!el) return;
        el.classList.remove('cf-field-autofilled');
        void el.offsetWidth;
        el.classList.add('cf-field-autofilled');
      };
      const applyCfSuggestion = (item) => {
        if (!item) return;
        if (cfName) cfName.value = item.n;
        if (cfKcal) { cfKcal.value = item.k; flashField(cfKcal); }
        if (cfProt) { cfProt.value = item.p; flashField(cfProt); }
        if (cfCarb) { cfCarb.value = item.c; flashField(cfCarb); }
        cfForm.dataset.fat = String(item.f || 0);
        if (cfAutoHint) cfAutoHint.style.display = 'inline';
        closeCfSuggest();
      };
      const renderCfSuggest = (items) => {
        if (!cfSuggest) return;
        if (!items.length) { closeCfSuggest(); return; }
        cfSuggest.innerHTML = items.map((it, i) => `
          <button type="button" class="cf-suggest-item ${i === cfActiveIdx ? 'is-active' : ''}" data-cf-idx="${i}" role="option">
            <span class="min-w-0">
              <span class="cf-suggest-name d-block text-truncate">${escapeHtml(it.n)}</span>
              <span class="cf-suggest-portion d-block text-truncate">${escapeHtml(it.por)}</span>
            </span>
            <span class="text-end flex-shrink-0">
              <span class="cf-suggest-kcal font-mono-num d-block">${it.k} kcal</span>
              <span class="cf-suggest-macros font-mono-num d-block">P ${it.p}g · C ${it.c}g · G ${it.f}g</span>
            </span>
          </button>`).join('');
        cfSuggest.classList.remove('d-none');
        cfSuggest.querySelectorAll('[data-cf-idx]').forEach((b) => {
          b.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            applyCfSuggestion(cfMatches[Number(b.dataset.cfIdx)]);
          });
        });
      };

      cfName?.addEventListener('input', () => {
        if (cfAutoHint) cfAutoHint.style.display = 'none';
        cfForm.dataset.fat = '0';
        const q = cfName.value.trim();
        if (q.length < 2) { closeCfSuggest(); return; }
        cfMatches = searchPeruvianFoods(q);
        cfActiveIdx = cfMatches.length ? 0 : -1;
        renderCfSuggest(cfMatches);
      });
      cfName?.addEventListener('keydown', (e) => {
        if (!cfSuggest || cfSuggest.classList.contains('d-none') || !cfMatches.length) return;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          cfActiveIdx = (cfActiveIdx + 1) % cfMatches.length;
          renderCfSuggest(cfMatches);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          cfActiveIdx = (cfActiveIdx - 1 + cfMatches.length) % cfMatches.length;
          renderCfSuggest(cfMatches);
        } else if (e.key === 'Enter' && cfActiveIdx >= 0 && !cfKcal?.value) {
          e.preventDefault();
          applyCfSuggestion(cfMatches[cfActiveIdx]);
        } else if (e.key === 'Escape') {
          closeCfSuggest();
        }
      });
      cfName?.addEventListener('blur', () => { setTimeout(closeCfSuggest, 140); });

      cfForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = String(cfName?.value || '').trim();
        if (!name) return;
        let k = Math.max(0, Number(cfKcal?.value || 0));
        let p = Math.max(0, Number(cfProt?.value || 0));
        let c = Math.max(0, Number(cfCarb?.value || 0));
        let f = Math.max(0, Number(cfForm.dataset.fat || 0));
        if (k === 0) {
          const best = searchPeruvianFoods(name)[0];
          if (best) { k = best.k; p = best.p; c = best.c; f = best.f || 0; }
        }
        const food = { id: `custom-${Date.now()}`, name, k, p, c, f, cat: 'custom' };
        const updated = window.GymMane.addFood(state.user.id, food);
        state.lastAddedFoodUid = updated[0]?.uid || null;
        showToast('Comida agregada', `${name} · ${k} kcal`);
        syncMyNutritionToCoach();
        checkAndCelebrateNewBadges(true);
        renderView();
        state.lastAddedFoodUid = null;
      });
    }

    document.querySelectorAll('[data-rec-timer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sec = parseInt(btn.dataset.recTimer, 10);
        const title = btn.dataset.recTitle;
        startRecoverySession(title, sec);
      });
    });

    document.getElementById('recPauseBtn')?.addEventListener('click', () => {
      activeRecovery.paused = !activeRecovery.paused;
      updateActiveRecoveryDom();
    });

    document.getElementById('recCompleteNowBtn')?.addEventListener('click', () => {
      completeActiveRecovery();
    });

    document.getElementById('recCancelBtn')?.addEventListener('click', () => {
      stopRecoveryTimer();
      showToast('Sesión cancelada', 'Puedes iniciar otro protocolo cuando gustes');
      renderView();
    });

    // openGym Tools events
    document.getElementById('plateRangeInput')?.addEventListener('input', (e) => {
      state.plateTarget = parseFloat(e.target.value) || 20;
      const lbl = document.getElementById('plateTotalLabel');
      const mount = document.getElementById('barbellMount');
      if (lbl) lbl.textContent = `${state.plateTarget} kg`;
      if (mount) mount.innerHTML = window.OpenGymTools.renderBarbellVisual(state.plateTarget);
    });

    const update1RM = () => {
      state.rmWeight = parseFloat(document.getElementById('rmWeightInput')?.value || '60');
      state.rmReps = parseInt(document.getElementById('rmRepsInput')?.value || '8', 10);
      const val = window.OpenGymTools.calc1RM(state.rmWeight, state.rmReps);
      const res = document.getElementById('oneRmResult');
      const tbl = document.getElementById('oneRmTableMount');
      if (res) res.textContent = `${val} kg 1RM`;
      if (tbl) tbl.innerHTML = window.OpenGymTools.render1RMTable(val);
    };
    document.getElementById('rmWeightInput')?.addEventListener('input', update1RM);
    document.getElementById('rmRepsInput')?.addEventListener('input', update1RM);

    document.getElementById('bwLogForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = parseFloat(document.getElementById('bwInput')?.value || '0');
      if (!val) return;
      const list = window.OpenGymTools.loadBodyWeight(state.user.id);
      list.push({ date: new Date().toISOString().slice(0, 10), kg: Math.round(val * 10) / 10 });
      window.OpenGymTools.saveBodyWeight(state.user.id, list);
      showToast('Peso registrado', `${val} kg guardados en tu historial`);
      renderView();
    });

    // My-Workouts events: Attendance, Body Measurements & Cardio tracker
    document.getElementById('mwAttendanceBtn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (btn?.disabled) return;
      if (btn) btn.disabled = true;
      const res = window.MyWorkouts.toggleAttendance(state.user.id);
      if (res.alreadyChecked) {
        showToast('Asistencia ya registrada', 'Solo puedes marcar asistencia una vez al día');
        renderView();
        return;
      }
      try {
        if (window.ProfitAPI?.checkInAttendance) {
          const out = await window.ProfitAPI.checkInAttendance();
          if (out && typeof out.streak_days === 'number') {
            state.user.streak_days = out.streak_days;
          }
          if (out && out.already_checked) {
            showToast('Asistencia ya registrada', 'Tu asistencia de hoy ya está guardada');
          } else {
            window.MyWorkouts.burst();
            showToast('Asistencia registrada', 'Tu entrenador fue notificado. ¡Buen entrenamiento!', 'positive');
          }
        } else {
          window.MyWorkouts.burst();
          showToast('Asistencia registrada', 'Buen trabajo hoy', 'positive');
        }
      } catch (err) {
        showToast('Asistencia guardada localmente', err.message || 'Se sincronizará luego');
      }
      renderView();
    });

    document.querySelectorAll('[data-meas-key]').forEach((inp) => {
      inp.addEventListener('change', () => {
        window.MyWorkouts.saveMeasurement(state.user.id, inp.dataset.measKey, inp.value);
        showToast('Medida guardada', `${inp.value} cm actualizados`);
      });
    });

    document.querySelectorAll('[data-cardio-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.cardioMode;
        state.cardioMode = mode;
        const seg = document.getElementById('cardioSeg');
        if (seg) seg.dataset.pos = mode === 'Cinta' ? '1' : '0';
        document.querySelectorAll('[data-cardio-mode]').forEach((b) => {
          b.classList.toggle('active', b.dataset.cardioMode === mode);
        });
      });
    });

    document.getElementById('cardioToggleBtn')?.addEventListener('click', () => {
      toggleCardioRunning();
      renderView();
    });

    document.getElementById('cardioResetBtn')?.addEventListener('click', () => {
      if (state.cardioRaf) {
        cancelAnimationFrame(state.cardioRaf);
        state.cardioRaf = null;
      }
      state.cardioRunning = false;
      state.cardioStartEpoch = null;
      state.cardioAccumulatedMs = 0;
      saveCardioState();
      syncMiniCardioPill();
      renderView();
    });

    document.getElementById('cardioSaveBtn')?.addEventListener('click', () => {
      const dist = parseFloat(document.getElementById('cardioDistInput')?.value || '3');
      const totalMs = getCardioElapsedMs();
      if (state.cardioRaf) {
        cancelAnimationFrame(state.cardioRaf);
        state.cardioRaf = null;
      }
      state.cardioRunning = false;
      state.cardioStartEpoch = null;
      state.cardioAccumulatedMs = 0;
      saveCardioState();
      const dur = Math.max(1, Math.round(totalMs / 1000) || 900);
      window.MyWorkouts.addRun(state.user.id, {
        distance_km: dist,
        duration_sec: dur,
        mode: state.cardioMode || 'Exterior',
        kcal: Math.round(dist * 65)
      });
      syncMiniCardioPill();
      window.MyWorkouts.burst();
      showToast('Sesión guardada', `${dist.toFixed(1)} km registrados`);
      checkAndCelebrateNewBadges(true);
      renderView();
    });

    document.getElementById('exportJsonBtn')?.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ user: state.user, assignments: state.db.assignments, routines: state.db.routines }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `profit-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Respaldo descargado', 'Archivo JSON generado correctamente');
    });

    document.getElementById('shuffleFreePlanBtn')?.addEventListener('click', () => {
      state.freePlanRoll = (state.freePlanRoll || 0) + 1;
      renderView();
    });

    document.getElementById('finishWorkoutBtn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const asgId = btn.dataset.asg;
      const asg = state.db.assignments.find((a) => a.id === asgId);
      if (!asg) {
        showToast('Error', 'No se encontró la rutina asignada', true);
        return;
      }
      const routine =
        state.db.routines.find((r) => r.id === asg.routine_id) ||
        { id: asg.routine_id, title: asg.routine_title || 'Rutina', duration_min: 45, exercises: [] };
      const draft = state.workoutDraft[asgId] || {};
      const exIds = Array.isArray(routine.exercises) ? routine.exercises : [];
      const logs = exIds.map((exId) => {
        const ex = state.db.exercises.find((item) => item.id === exId);
        const d = draft[exId] || { done: true, weight: 20 };
        return {
          exercise_id: exId,
          exercise_name: ex ? ex.name : exId,
          sets_done: d.done ? (ex ? ex.sets : 3) : 0,
          sets_total: ex ? ex.sets : 3,
          weight_kg: Number(d.weight) || 0,
          completed: Boolean(d.done)
        };
      });
      const totalVolume = logs.reduce((acc, l) => acc + (Number(l.sets_done) || 0) * (Number(l.weight_kg) || 0) * 10, 0);
      const rpe = parseInt(document.getElementById('finishRpe')?.value || '8', 10);
      const note = document.getElementById('finishNote')?.value?.trim() || '';

      btn.disabled = true;
      const prevHtml = btn.innerHTML;
      btn.textContent = 'Enviando al Coach...';

      try {
        await window.ProfitAPI.completeWorkout({
          assignment_id: asgId,
          routine_title: routine.title || asg.routine_title || 'Rutina',
          duration_min: Number(routine.duration_min) || 45,
          total_volume_kg: Math.round(totalVolume),
          perceived_effort: Math.min(10, Math.max(1, rpe)),
          student_note: note,
          logs
        });
        asg.status = 'completed';
        await loadSessionData();
        window.MyWorkouts?.burst?.();
        showToast('Rutina finalizada', 'El Coach ha recibido la notificación');
        renderAppShell();
        checkAndCelebrateNewBadges(true);
      } catch (err) {
        btn.disabled = false;
        btn.innerHTML = prevHtml;
        showToast('Error', err?.message || 'No se pudo enviar al Coach', true);
      }
    });
  }

  async function init() {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    window.scrollTo(0, 0);
    loadCardioState();
    const savedTheme = localStorage.getItem(THEME_KEY);
    applyTheme(savedTheme || getSystemTheme(), Boolean(savedTheme));

    // Dismiss cinematic opening splash screen smoothly (~1.55s, 100% GPU composited)
    const splashEl = document.getElementById('profitSplash');
    if (splashEl) {
      window.__profitSplashActive = true;
      document.documentElement.classList.add('is-splash-active');
      let dismissed = false;
      const dismissSplash = () => {
        if (dismissed) return;
        dismissed = true;
        document.documentElement.classList.remove('is-splash-active');
        splashEl.classList.add('is-exiting');
        setTimeout(() => {
          window.__profitSplashActive = false;
          splashEl.remove();
        }, 380);
      };
      splashEl.addEventListener('click', dismissSplash);
      setTimeout(dismissSplash, 2250);
    }
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', (e) => {
        if (!localStorage.getItem(THEME_KEY)) {
          applyTheme(e.matches ? 'light' : 'dark', false);
          document.querySelectorAll('.ios-switch[data-toggle-theme]').forEach((sw) => {
            sw.classList.toggle('on', !e.matches);
          });
        }
      });
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state.cardioRunning) {
        pushCardioNotification();
      } else if (!document.hidden && state.cardioRunning) {
        ensureCardioLoop();
        syncMiniCardioPill();
      }
    });
    const modalOpts = { backdrop: 'static', keyboard: false };
    assignModal = new bootstrap.Modal('#assignModal', modalOpts);
    clientModal = new bootstrap.Modal('#clientModal', modalOpts);
    exerciseModal = new bootstrap.Modal('#exerciseModal', modalOpts);
    document.getElementById('exerciseModal')?.addEventListener('hidden.bs.modal', () => {
      window.Profit3D?.unmount();
      state.exModalMediaMode = null;
    });
    profileModal = new bootstrap.Modal('#profileModal', modalOpts);
    subscriptionModal = new bootstrap.Modal('#subscriptionModal', modalOpts);
    accessModal = new bootstrap.Modal('#accessModal', modalOpts);
    coachStudentsModal = new bootstrap.Modal('#coachStudentsModal', modalOpts);

    // Guardar alumnos asignados a un entrenador o asistente
    document.getElementById('coachStudentsForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const coachId = document.getElementById('coachStudentsCoachId')?.value;
      if (!coachId) return;
      const checkedIds = new Set(
        Array.from(document.querySelectorAll('#coachStudentsList input[name="coachStudentChk"]:checked')).map((el) => el.value)
      );
      const stList = students();
      const updates = [];
      stList.forEach((s) => {
        const wasMine = s.coach_id === coachId;
        const shouldBeMine = checkedIds.has(s.id);
        if (!wasMine && shouldBeMine) {
          updates.push({ id: s.id, nextCoach: coachId });
        } else if (wasMine && !shouldBeMine) {
          // Si se desmarca de un asistente, regresa por defecto al admin Humberto Salinas
          if (coachId !== 'u-hsalinas') {
            updates.push({ id: s.id, nextCoach: 'u-hsalinas' });
          }
        }
      });
      try {
        for (const u of updates) {
          const updated = await window.ProfitAPI.updateUserAccess(u.id, { role: 'student', coach_id: u.nextCoach });
          const idx = state.db.users.findIndex((x) => x.id === u.id);
          if (idx >= 0) state.db.users[idx] = { ...state.db.users[idx], ...updated };
        }
        coachStudentsModal?.hide();
        showToast('Asignación guardada', `${checkedIds.size} ${checkedIds.size === 1 ? 'alumno asignado' : 'alumnos asignados'}`);
        renderView();
      } catch (err) {
        showToast('Error', err.message, true);
      }
    });

    // Eventos del modal de privilegios y entrenador (exclusivo Administrador: Humberto Salinas)
    document.getElementById('accessForm')?.addEventListener('change', (e) => {
      if (e.target?.id === 'accessRoleSelect') {
        const wrap = document.getElementById('accessCoachWrap');
        if (wrap) wrap.style.display = e.target.value === 'assistant' ? 'none' : '';
      }
    });
    document.getElementById('accessForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const userId = document.getElementById('accessUserId')?.value;
      const role = document.getElementById('accessRoleSelect')?.value || 'student';
      const coachId = document.getElementById('accessCoachSelect')?.value || 'u-hsalinas';
      try {
        const updated = await window.ProfitAPI.updateUserAccess(userId, { role, coach_id: coachId });
        const idx = state.db.users.findIndex((u) => u.id === userId);
        if (idx >= 0) state.db.users[idx] = { ...state.db.users[idx], ...updated };
        accessModal?.hide();
        showToast('Privilegios actualizados', `${updated.name} · ${updated.role === 'assistant' ? 'Entrenador asistente' : 'Alumno'}`);
        renderView();
      } catch (err) {
        showToast('Error', err.message, true);
      }
    });

    // Eventos del modal de suscripciones / matrículas (delegación única para widgets Liquid Glass)
    const syncSubEndDate = () => {
      const planVal = document.getElementById('subPlanSelect')?.value || 'Mensual|30';
      const days = Number(planVal.split('|')[1]) || 0;
      const startVal = document.getElementById('subStartDate')?.value;
      if (days > 0 && startVal && window.ProfitUI) {
        window.ProfitUI.renderDatePicker(document.getElementById('subEndDateMount'), {
          id: 'subEndDate',
          value: addDaysToIso(startVal, days)
        });
      }
    };
    document.getElementById('subscriptionForm')?.addEventListener('change', (e) => {
      const id = e.target?.id;
      if (id === 'subStudentSelect') {
        populateSubModalFields(e.target.value);
      } else if (id === 'subPlanSelect' || id === 'subStartDate') {
        syncSubEndDate();
      }
    });
    document.getElementById('subDeleteBtn')?.addEventListener('click', () => {
      const sid = document.getElementById('subStudentSelect')?.value;
      if (!sid) return;
      openConfirmModal({
        title: 'Quitar matrícula',
        message: '¿Quitar la matrícula registrada de este alumno?',
        confirmText: 'Quitar',
        danger: true,
        onConfirm: async () => {
          try {
            await window.ProfitAPI.deleteSubscription(sid);
            state.db.subscriptions = (state.db.subscriptions || []).filter((s) => s.student_id !== sid);
            subscriptionModal?.hide();
            showToast('Matrícula eliminada', 'Se quitó el registro de suscripción');
            renderView();
          } catch (err) {
            showToast('Error', err.message, true);
          }
        }
      });
    });
    document.getElementById('subscriptionForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const studentId = document.getElementById('subStudentSelect')?.value;
      const planVal = document.getElementById('subPlanSelect')?.value || 'Mensual|30';
      const [planName, daysStr] = planVal.split('|');
      const startDate = document.getElementById('subStartDate')?.value;
      const endDate = document.getElementById('subEndDate')?.value;
      const paidDate = document.getElementById('subPaidDate')?.value;
      const amount = Number(document.getElementById('subAmount')?.value || 0);
      const notes = document.getElementById('subNotes')?.value || '';
      const computedDays = Math.max(1, Math.round((new Date(`${endDate}T00:00:00Z`) - new Date(`${startDate}T00:00:00Z`)) / 86400000) || Number(daysStr) || 30);
      try {
        const saved = await window.ProfitAPI.saveSubscription({
          student_id: studentId,
          plan_name: planName,
          duration_days: Number(daysStr) > 0 ? Number(daysStr) : computedDays,
          amount,
          paid_date: paidDate,
          start_date: startDate,
          end_date: endDate,
          notes
        });
        const idx = (state.db.subscriptions || []).findIndex((s) => s.student_id === studentId);
        if (idx >= 0) state.db.subscriptions[idx] = saved;
        else state.db.subscriptions.push(saved);
        subscriptionModal?.hide();
        showToast('Matrícula guardada', `Vence el ${formatShortDateOnly(saved.end_date)} · Avisos automáticos 10d y 3d activos`);
        renderView();
      } catch (err) {
        showToast('Error', err.message, true);
      }
    });

    document.getElementById('editPhotoInput')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        pendingPhotoDataUrl = String(reader.result || '');
        document.getElementById('editPhotoPreview').src = pendingPhotoDataUrl;
      };
      reader.readAsDataURL(file);
    });

    const pwGenBtn = document.getElementById('pwGenBtn');
    if (pwGenBtn && pwGenBtn.dataset.bound !== '1') {
      pwGenBtn.dataset.bound = '1';
      pwGenBtn.addEventListener('click', () => {
        const newEl = document.getElementById('pwNew');
        if (!newEl) return;
        const arr = new Uint16Array(1);
        window.crypto.getRandomValues(arr);
        const num = String(1000 + (arr[0] % 9000));
        newEl.value = `Profit${num}`;
        newEl.type = 'text';
        newEl.focus();
        newEl.select();
      });
    }

    const pwBtn = document.getElementById('changePasswordBtn');
    if (pwBtn && pwBtn.dataset.bound !== '1') {
      pwBtn.dataset.bound = '1';
      pwBtn.addEventListener('click', async () => {
        const curEl = document.getElementById('pwCurrent');
        const newEl = document.getElementById('pwNew');
        const msgEl = document.getElementById('pwFeedback');
        if (!newEl || !msgEl) return;
        const newPw = String(newEl.value || '');
        const adminTargetId = pwBtn.dataset.adminTargetId || '';
        msgEl.classList.remove('d-none');
        if (adminTargetId) {
          if (newPw.length < 4 || newPw.length > 128) {
            msgEl.style.color = 'var(--danger)';
            msgEl.textContent = 'La contraseña debe tener entre 4 y 128 caracteres.';
            return;
          }
        } else if (newPw.length < 8 || !/[a-zA-Z]/.test(newPw) || !/[0-9]/.test(newPw)) {
          msgEl.style.color = 'var(--danger)';
          msgEl.textContent = 'Usa mínimo 8 caracteres con al menos una letra y un número.';
          return;
        }
        try {
          if (adminTargetId) {
            await window.ProfitAPI.adminResetPassword(adminTargetId, newPw);
            const tName = pwBtn.dataset.adminTargetName || 'usuario';
            const tUser = pwBtn.dataset.adminTargetUser || '';
            const tPhone = normalizePeruPhoneDigits(pwBtn.dataset.adminTargetPhone || '');
            const waText = `Hola ${tName}, tu nueva contraseña de PROFIT es: ${newPw}${tUser ? ` (usuario: ${tUser})` : ''}`;
            const waHref = tPhone.length >= 9 ? waUrl(tPhone, waText) : '';
            msgEl.style.color = 'var(--positive)';
            msgEl.innerHTML = waHref
              ? `Clave restablecida. <a href="${waHref}" target="_blank" rel="noopener" style="color:var(--positive);text-decoration:underline;">Enviar por WhatsApp</a>`
              : `Clave restablecida: <strong>${escapeHtml(newPw)}</strong>`;
            showToast('Contraseña restablecida', `Ya puede ingresar con su nueva clave`, 'positive');
          } else {
            await window.ProfitAPI.changePassword(curEl?.value || '', newPw);
            state.user.must_change_password = false;
            if (curEl) curEl.value = '';
            newEl.value = '';
            msgEl.style.color = 'var(--positive)';
            msgEl.textContent = 'Contraseña actualizada con seguridad.';
            showToast('Contraseña actualizada', 'Ya puedes ingresar con tu nueva clave', 'positive');
          }
        } catch (err) {
          msgEl.style.color = 'var(--danger)';
          msgEl.textContent = err.message || 'No se pudo cambiar la contraseña.';
        }
      });
    }

    document.getElementById('profileForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('editUserId').value;
      const payload = {
        name: document.getElementById('editName').value.trim(),
        email: document.getElementById('editEmail').value.trim(),
        phone: document.getElementById('editPhone').value.trim(),
        address: document.getElementById('editAddress').value.trim(),
        goal: document.getElementById('editGoal').value.trim(),
        level: document.getElementById('editLevel')?.value
      };
      if (pendingPhotoDataUrl) payload.photo_url = pendingPhotoDataUrl;
      try {
        await window.ProfitAPI.updateUser(id, payload);
        await loadSessionData();
        profileModal.hide();
        showToast('Perfil actualizado', 'Cambios guardados correctamente');
        renderAppShell();
      } catch (err) {
        showToast('Error', err.message, true);
      }
    });

    await window.ProfitAPI.init();
    if (window.ProfitMusic && window.ProfitMusic.handleOAuthCallback) {
      await window.ProfitMusic.handleOAuthCallback();
    }
    await loadSessionData();

    window.ProfitAPI.onWorkoutCompleted(async (notif) => {
      if (state.user && isCoachLike()) {
        await loadSessionData();
        showToast(`Rutina completada · ${notif.student_name}`, notif.summary);
        renderAppShell();
      }
    });

    window.ProfitChat.onMessage((msg) => {
      if (!state.user || msg.to_id !== state.user.id) return;
      if (state.tab === 'messages' && state.chatPeerId === msg.from_id) {
        window.ProfitChat.markThreadRead(state.user.id, msg.from_id);
        renderView();
      } else {
        showToast(`Mensaje de ${msg.from_name}`, msg.text.slice(0, 48));
        if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
          try { new Notification(`PROFIT · ${msg.from_name}`, { body: msg.text }); } catch (_) { }
        }
        renderAppShell();
      }
    });

    document.addEventListener('click', (e) => {
      const mediaBtn = e.target.closest('[data-media-mode]');
      if (mediaBtn) {
        state.mediaMode = mediaBtn.dataset.mediaMode;
        renderExerciseModalContent();
      }
    });

    document.querySelectorAll('[data-assign-mode]').forEach((btn) => {
      btn.addEventListener('click', () => applyAssignMode(btn.dataset.assignMode));
    });
    document.getElementById('customRtSearch')?.addEventListener('input', (e) => {
      renderCustomAssignCatalog(e.target.value || '');
    });

    document.getElementById('assignForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const studentId = document.getElementById('assignStudent').value;
        const assignedDate = document.getElementById('assignDate').value;
        const coachNote = document.getElementById('assignNote').value.trim();

        if (customAssignState.mode === 'custom') {
          const customTitle = (document.getElementById('customRtTitle')?.value || '').trim().toUpperCase();
          if (customTitle.length < 2) {
            showToast('Falta el título', 'Escribe un título para el plan personalizado', true);
            return;
          }
          if (!customAssignState.items.length) {
            showToast('Sin ejercicios', 'Agrega al menos un ejercicio al paquete', true);
            return;
          }
          await window.ProfitAPI.assignRoutine({
            student_id: studentId,
            assigned_date: assignedDate,
            coach_note: coachNote,
            routine_title: customTitle,
            custom_routine: {
              title: customTitle,
              level: document.getElementById('customRtLevel')?.value || 'Intermedio',
              duration_min: Number(document.getElementById('customRtDuration')?.value) || 45,
              focus: 'Plan personalizado por tu coach',
              items: customAssignState.items.map((it) => ({
                id: it.id,
                sets: Number(it.sets) || 3,
                reps: String(it.reps || '10-12').trim(),
                rest: String(it.rest || '60s').trim()
              }))
            }
          });
        } else {
          const rtId = document.getElementById('assignRoutine').value;
          const rtObj = state.db.routines.find((r) => r.id === rtId);
          await window.ProfitAPI.assignRoutine({
            student_id: studentId,
            routine_id: rtId,
            routine_title: rtObj ? rtObj.title : 'Rutina diaria',
            assigned_date: assignedDate,
            coach_note: coachNote
          });
        }
        await loadSessionData();
        assignModal.hide();
        e.target.reset();
        customAssignState.items = [];
        showToast('Plan enviado', 'El alumno ya puede verlo en Mi rutina');
        renderAppShell();
      } catch (err) {
        showToast('Error al enviar', err.message, true);
      }
    });

    document.getElementById('clientForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.ProfitAPI.createClient({
          name: document.getElementById('clientName').value.trim(),
          email: document.getElementById('clientEmail').value.trim(),
          password: document.getElementById('clientPassword').value,
          goal: document.getElementById('clientGoal').value.trim(),
          level: document.getElementById('clientLevel').value
        });
        await loadSessionData();
        clientModal.hide();
        e.target.reset();
        showToast('Alumno creado', 'Cuenta lista para iniciar sesión');
        renderAppShell();
      } catch (err) {
        showToast('Acceso denegado', err.message, true);
      }
    });

    window.addEventListener('hashchange', () => {
      if (!state.user) return;
      const next = resolveTabFromHash();
      if (next !== state.tab) {
        state.tab = next;
        renderAppShell();
      }
    });

    if (state.user) {
      state.tab = resolveTabFromHash();
      renderAppShell();
    } else if (window.location.hash === '#/login') {
      renderLogin();
    } else {
      window.location.hash = '#/inicio';
      renderWelcome();
    }
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-toggle-pw]');
    if (!btn) return;
    const inp = document.getElementById(btn.dataset.togglePw);
    if (!inp) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    btn.innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}" style="width:16px;height:16px;"></i>`;
    if (window.lucide) window.lucide.createIcons();
  });
  document.addEventListener('DOMContentLoaded', init);
})();
