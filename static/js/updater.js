// PROFIT · Actualizador OTA en vivo + Instalador iOS WebApp
window.ProfitUpdater = (function () {
  const VER_KEY = 'profit_app_version_v1';
  const DISMISS_KEY = 'profit_ota_dismissed_v1';
  let checkTimer = null;
  let deferredInstallPrompt = null;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  async function fetchRemoteVersion() {
    try {
      const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || !data.version) return null;
      return data;
    } catch (_) {
      return null;
    }
  }

  function removeExistingModal(id) {
    const old = document.getElementById(id);
    if (old) old.remove();
  }

  function hasNewerApk(remote) {
    if (!remote || !remote.apkVersion || !window.ProfitAndroid) return false;
    if (typeof window.ProfitAndroid.getAppVersion !== 'function') return true;
    try {
      const installed = String(window.ProfitAndroid.getAppVersion() || '0.0.0');
      const a = installed.split('.').map((n) => parseInt(n, 10) || 0);
      const b = String(remote.apkVersion).split('.').map((n) => parseInt(n, 10) || 0);
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if ((b[i] || 0) > (a[i] || 0)) return true;
        if ((b[i] || 0) < (a[i] || 0)) return false;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  async function installUpdateNow(info) {
    const version = typeof info === 'string' ? info : info.version;
    const apkNeedsUpdate = typeof info === 'object' && hasNewerApk(info);
    if (apkNeedsUpdate && window.ProfitAndroid && typeof window.ProfitAndroid.downloadAndInstallApk === 'function') {
      try {
        localStorage.setItem(VER_KEY, version);
        window.ProfitAndroid.downloadAndInstallApk(info.apkUrl || 'https://profit-pe.pages.dev/downloads/PROFIT.apk');
      } catch (_) {}
      return;
    }
    try {
      localStorage.setItem(VER_KEY, version);
      sessionStorage.removeItem(DISMISS_KEY);
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update()));
      }
    } catch (_) {}
    const url = new URL(window.location.href);
    url.searchParams.set('ota', String(Date.now()));
    window.location.replace(url.toString());
  }

  function showUpdateModal(info) {
    if (document.getElementById('profitOtaOverlay')) return;
    const apkUpgrade = hasNewerApk(info);
    const overlay = document.createElement('div');
    overlay.id = 'profitOtaOverlay';
    overlay.className = 'ota-overlay';
    const items = Array.isArray(info.highlights)
      ? info.highlights.map((h) => `<li>${String(h).replace(/</g, '&lt;')}</li>`).join('')
      : '';

    overlay.innerHTML = `
      <div class="ota-card" role="dialog" aria-modal="true" aria-labelledby="otaTitle">
        <div class="d-flex align-items-center justify-content-between gap-2 mb-3">
          <span class="ota-badge">
            <span class="status-dot dot-accent"></span>
            ${apkUpgrade ? `APK v${String(info.apkVersion).replace(/</g, '&lt;')}` : `v${String(info.version).replace(/</g, '&lt;')}`}
          </span>
          <span class="text-muted-c font-mono-num" style="font-size:11px;">${String(info.date || '').replace(/</g, '&lt;')}</span>
        </div>
        <h3 id="otaTitle" class="ota-title">${apkUpgrade ? 'Actualización de app lista' : 'Nueva actualización lista'}</h3>
        <p class="text-secondary-c mb-3" style="font-size:13.5px;">${String(info.title || 'Mejoras y novedades listas para instalar.').replace(/</g, '&lt;')}</p>
        ${items ? `<ul class="ota-log">${items}</ul>` : ''}
        <div class="d-flex align-items-center justify-content-end gap-2 mt-4">
          <button type="button" class="btn-glass-secondary px-3" id="otaLaterBtn">Más tarde</button>
          <button type="button" class="btn-glass-accent px-4" id="otaInstallBtn">${apkUpgrade ? 'Actualizar APK' : 'Instalar ahora'}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('is-open'));

    overlay.querySelector('#otaLaterBtn')?.addEventListener('click', () => {
      sessionStorage.setItem(DISMISS_KEY, info.version);
      overlay.classList.remove('is-open');
      setTimeout(() => overlay.remove(), 220);
    });
    overlay.querySelector('#otaInstallBtn')?.addEventListener('click', (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = apkUpgrade ? 'Descargando APK...' : 'Actualizando...';
      installUpdateNow(info);
    });
  }

  function showIosInstallModal() {
    removeExistingModal('profitIosOverlay');
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const overlay = document.createElement('div');
    overlay.id = 'profitIosOverlay';
    overlay.className = 'ota-overlay';
    overlay.innerHTML = `
      <div class="ota-card" role="dialog" aria-modal="true" aria-labelledby="iosInstallTitle">
        <div class="d-flex align-items-center justify-content-between gap-2 mb-3">
          <span class="ota-badge">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z"/></svg>
            iPhone / iPad
          </span>
          <button type="button" class="modal-close-btn" id="iosCloseX" aria-label="Cerrar">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <h3 id="iosInstallTitle" class="ota-title">Instalar PROFIT en iOS</h3>
        ${
          isStandalone
            ? '<p class="text-secondary-c mb-3" style="font-size:13.5px;">PROFIT ya está instalado en tu pantalla de inicio y se actualiza automáticamente.</p>'
            : `
          <p class="text-secondary-c mb-3" style="font-size:13.5px;">Úsalo a pantalla completa como app nativa en tu iPhone:</p>
          <ol class="ota-log ota-steps">
            <li>Abre <strong>profit-pe.pages.dev</strong> en <strong>Safari</strong>.</li>
            <li>Toca el botón <strong>Compartir</strong> (cuadrado con flecha hacia arriba).</li>
            <li>Elige <strong>Añadir a pantalla de inicio</strong> y pulsa <strong>Añadir</strong>.</li>
          </ol>
          <div class="text-muted-c mt-2" style="font-size:12px;">Cada mejora se reflejará automáticamente al abrir la app.</div>
        `
        }
        <div class="d-flex justify-content-end gap-2 mt-4">
          ${deferredInstallPrompt ? '<button type="button" class="btn-glass-accent px-3" id="iosPromptBtn">Instalar ahora</button>' : ''}
          <button type="button" class="btn-glass-secondary px-4" id="iosCloseBtn">Entendido</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('is-open'));

    const close = () => {
      overlay.classList.remove('is-open');
      setTimeout(() => overlay.remove(), 220);
    };
    overlay.querySelector('#iosCloseX')?.addEventListener('click', close);
    overlay.querySelector('#iosCloseBtn')?.addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('#iosPromptBtn')?.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      close();
    });
  }

  function isAndroidApk() {
    return Boolean(window.ProfitAndroid) || (navigator.userAgent && navigator.userAgent.includes('PROFIT-Android-APK/'));
  }

  async function silentWebRefresh(version) {
    try {
      localStorage.setItem(VER_KEY, version);
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update()));
      }
    } catch (_) {}
    const url = new URL(window.location.href);
    url.searchParams.set('ota', String(Date.now()));
    window.location.replace(url.toString());
  }

  async function checkForUpdate(forceShow = false) {
    const remote = await fetchRemoteVersion();
    if (!remote) return;
    const current = localStorage.getItem(VER_KEY);
    const apkNeeds = hasNewerApk(remote);
    if (!current && !forceShow && !apkNeeds) {
      localStorage.setItem(VER_KEY, remote.version);
      return;
    }
    // Web / Escritorio: actualización silenciosa automática SIN ventana modal
    if (!isAndroidApk() && !forceShow) {
      if (remote.version !== current) {
        await silentWebRefresh(remote.version);
      }
      return;
    }
    // Android APK: sí muestra ventana OTA con log de novedades
    if (forceShow || apkNeeds || (remote.version !== current && sessionStorage.getItem(DISMISS_KEY) !== remote.version)) {
      showUpdateModal(remote);
    }
  }

  function init() {
    // Safe-area handling for Android APK v1.0 (CSS fallback) and v2.0 (native WindowInsets, avoid double top padding)
    if (isAndroidApk()) {
      document.documentElement.classList.add('is-android-apk');
    }
    if (navigator.userAgent && navigator.userAgent.includes('PROFIT-Android-APK/1.0')) {
      document.documentElement.classList.add('is-apk-v1-insets');
    } else if (navigator.userAgent && navigator.userAgent.includes('PROFIT-Android-APK/')) {
      document.documentElement.classList.add('is-apk-v2-insets');
    }

    // Strip ?ota= query param cleanly after reload
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('ota')) {
        url.searchParams.delete('ota');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch (_) {}

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    setTimeout(() => checkForUpdate(false), 2600);
    if (checkTimer) clearInterval(checkTimer);
    checkTimer = setInterval(() => checkForUpdate(false), 60000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) checkForUpdate(false);
    });
  }

  return { init, checkForUpdate, showIosInstallModal, showUpdateModal };
})();
window.addEventListener('DOMContentLoaded', () => {
  if (window.ProfitUpdater) window.ProfitUpdater.init();
});
