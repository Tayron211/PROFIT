// PROFIT · Reproductor de Música (Música local + Spotify + YouTube Music + Mini-reproductor flotante en segundo plano)

window.ProfitMusic = (function () {
  const SOURCE_KEY = 'profit_music_source_v1';
  const SPOTIFY_KEY = 'profit_music_spotify_url_v1';
  const YT_KEY = 'profit_music_yt_url_v1';
  const SPOTIFY_CLIENT_ID = '7facb7be706f4e65a874b8ecd2eaddc8';
  const SPOTIFY_REDIRECT_URI = `${window.location.origin}/`;
  const SPOTIFY_TOKEN_KEY = 'profit_spotify_token_v1';
  const SPOTIFY_VERIFIER_KEY = 'profit_spotify_pkce_v1';
  const SPOTIFY_SCOPES = 'user-read-private playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state user-read-currently-playing';
  const GOOGLE_CLIENT_ID = '1014428999060-fm37fvl37tq80ltf264afs9l5r34k5eb.apps.googleusercontent.com';
  const GOOGLE_YT_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
  const GOOGLE_TOKEN_KEY = 'profit_google_yt_token_v1';

  const audio = new Audio();
  audio.preload = 'metadata';

  const state = {
    source: localStorage.getItem(SOURCE_KEY) || 'local', // 'local' | 'spotify' | 'youtube'
    tracks: [], // { name, artist, url, duration }
    index: -1,
    playing: false,
    loop: false,
    shuffle: false,
    volume: 0.85,
    spotifyUrl: localStorage.getItem(SPOTIFY_KEY) || 'https://open.spotify.com/playlist/37i9dQZF1DX76Wlfdnj7AP',
    ytUrl: localStorage.getItem(YT_KEY) || 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
    spotifyUser: null,
    spotifyPlaylists: [],
    ytPlaylists: []
  };

  function getGoogleYtToken() {
    try {
      const raw = localStorage.getItem(GOOGLE_TOKEN_KEY);
      if (!raw) return '';
      const parsed = JSON.parse(raw);
      if (!parsed.access_token || Date.now() > (parsed.expires_at || 0)) {
        localStorage.removeItem(GOOGLE_TOKEN_KEY);
        return '';
      }
      return parsed.access_token;
    } catch (_) {
      return '';
    }
  }

  async function loadYouTubePlaylists() {
    const token = getGoogleYtToken();
    if (!token) return;
    try {
      const res = await fetch('https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=20', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        localStorage.removeItem(GOOGLE_TOKEN_KEY);
        state.ytPlaylists = [];
        notify();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        state.ytPlaylists = data.items || [];
        notify();
      }
    } catch (_) {}
  }

  function loginGoogleYouTube() {
    if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
      alert('Cargando acceso de Google, intenta de nuevo en un segundo.');
      return;
    }
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: GOOGLE_YT_SCOPE,
      callback: (resp) => {
        if (resp && resp.access_token) {
          localStorage.setItem(
            GOOGLE_TOKEN_KEY,
            JSON.stringify({
              access_token: resp.access_token,
              expires_at: Date.now() + ((Number(resp.expires_in) || 3500) * 1000) - 30000
            })
          );
          loadYouTubePlaylists();
        }
      }
    });
    client.requestAccessToken();
  }

  function logoutGoogleYouTube() {
    localStorage.removeItem(GOOGLE_TOKEN_KEY);
    state.ytPlaylists = [];
    notify();
  }

  function getSpotifyToken() {
    try {
      const raw = localStorage.getItem(SPOTIFY_TOKEN_KEY);
      if (!raw) return '';
      const parsed = JSON.parse(raw);
      if (!parsed.access_token || Date.now() > (parsed.expires_at || 0)) {
        localStorage.removeItem(SPOTIFY_TOKEN_KEY);
        return '';
      }
      return parsed.access_token;
    } catch (_) {
      return '';
    }
  }

  function base64Url(bytes) {
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function loginSpotify() {
    const arr = new Uint8Array(48);
    crypto.getRandomValues(arr);
    const verifier = base64Url(arr);
    sessionStorage.setItem(SPOTIFY_VERIFIER_KEY, verifier);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const challenge = base64Url(new Uint8Array(digest));

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: SPOTIFY_CLIENT_ID,
      scope: SPOTIFY_SCOPES,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      redirect_uri: SPOTIFY_REDIRECT_URI
    });
    window.location.href = `https://accounts.spotify.com/authorize?${params.toString()}`;
  }

  function logoutSpotify() {
    localStorage.removeItem(SPOTIFY_TOKEN_KEY);
    state.spotifyUser = null;
    state.spotifyPlaylists = [];
    notify();
  }

  async function loadSpotifyLibrary() {
    const token = getSpotifyToken();
    if (!token) return;
    try {
      const [meRes, plRes] = await Promise.all([
        fetch('https://api.spotify.com/v1/me', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('https://api.spotify.com/v1/me/playlists?limit=20', { headers: { Authorization: `Bearer ${token}` } })
      ]);
      if (meRes.ok) state.spotifyUser = await meRes.json();
      if (plRes.ok) {
        const plData = await plRes.json();
        state.spotifyPlaylists = (plData.items || []).filter(Boolean);
      }
      if (meRes.status === 401) {
        localStorage.removeItem(SPOTIFY_TOKEN_KEY);
        state.spotifyUser = null;
      }
      notify();
    } catch (_) {}
  }

  async function handleOAuthCallback() {
    if (getGoogleYtToken()) loadYouTubePlaylists();
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    if (!code) {
      if (getSpotifyToken()) loadSpotifyLibrary();
      return false;
    }
    const verifier = sessionStorage.getItem(SPOTIFY_VERIFIER_KEY) || '';
    if (!verifier) return false;

    try {
      const body = new URLSearchParams({
        client_id: SPOTIFY_CLIENT_ID,
        grant_type: 'authorization_code',
        code,
        redirect_uri: SPOTIFY_REDIRECT_URI,
        code_verifier: verifier
      });
      const res = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
      });
      const data = await res.json();
      if (res.ok && data.access_token) {
        localStorage.setItem(
          SPOTIFY_TOKEN_KEY,
          JSON.stringify({
            access_token: data.access_token,
            expires_at: Date.now() + (data.expires_in || 3600) * 1000 - 30000
          })
        );
        sessionStorage.removeItem(SPOTIFY_VERIFIER_KEY);
        url.searchParams.delete('code');
        url.searchParams.delete('state');
        window.history.replaceState({}, '', `${url.pathname}${url.search}#/musica`);
        state.source = 'spotify';
        localStorage.setItem(SOURCE_KEY, 'spotify');
        await loadSpotifyLibrary();
        return true;
      }
    } catch (_) {}
    return false;
  }

  audio.volume = state.volume;

  let uiCallback = null;
  let onOpenMusicTab = null;

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const t = state.tracks[state.index];
    if (!t) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.name,
        artist: t.artist || 'PROFIT · Música local',
        album: 'Sesión de entrenamiento',
        artwork: [{ src: 'assets/profit-icon.svg', sizes: '192x192', type: 'image/svg+xml' }]
      });
      navigator.mediaSession.setActionHandler('play', () => play());
      navigator.mediaSession.setActionHandler('pause', () => pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => prev());
      navigator.mediaSession.setActionHandler('nexttrack', () => next());
    } catch (_) {}
  }

  function notify() {
    updateMiniPill();
    if (typeof uiCallback === 'function') uiCallback();
  }

  audio.addEventListener('play', () => {
    state.playing = true;
    notify();
  });
  audio.addEventListener('pause', () => {
    state.playing = false;
    notify();
  });
  audio.addEventListener('ended', () => {
    if (state.loop) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
    } else {
      next();
    }
  });
  audio.addEventListener('timeupdate', () => {
    const cur = document.getElementById('musicCurTime');
    const dur = document.getElementById('musicDurTime');
    const bar = document.getElementById('musicSeekBar');
    if (cur) cur.textContent = fmtTime(audio.currentTime);
    if (dur) dur.textContent = fmtTime(audio.duration);
    if (bar && Number.isFinite(audio.duration) && audio.duration > 0) {
      bar.value = String((audio.currentTime / audio.duration) * 100);
    }
  });

  function loadTrack(idx, autoPlay = true) {
    if (!state.tracks.length) return;
    const safeIdx = ((idx % state.tracks.length) + state.tracks.length) % state.tracks.length;
    state.index = safeIdx;
    const t = state.tracks[safeIdx];
    audio.src = t.url;
    audio.load();
    updateMediaSession();
    if (autoPlay) audio.play().catch(() => {});
    notify();
  }

  function play() {
    if (state.index < 0 && state.tracks.length) {
      loadTrack(0, true);
      return;
    }
    audio.play().catch(() => {});
  }

  function pause() {
    audio.pause();
  }

  function togglePlay() {
    if (state.playing) pause();
    else play();
  }

  function prev() {
    if (!state.tracks.length) return;
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    loadTrack(state.index - 1, true);
  }

  function next() {
    if (!state.tracks.length) return;
    if (state.shuffle && state.tracks.length > 1) {
      let r = state.index;
      while (r === state.index) r = Math.floor(Math.random() * state.tracks.length);
      loadTrack(r, true);
      return;
    }
    loadTrack(state.index + 1, true);
  }

  function addLocalFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(f.name));
    if (!files.length) return 0;
    const wasEmpty = state.tracks.length === 0;
    files.forEach((f) => {
      const cleanName = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      state.tracks.push({
        name: cleanName,
        artist: 'Archivo local',
        url: URL.createObjectURL(f)
      });
    });
    if (wasEmpty) loadTrack(0, false);
    notify();
    return files.length;
  }

  function toSpotifyEmbed(rawUrl) {
    const u = String(rawUrl || '').trim();
    if (!u) return '';
    const m = u.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|album|playlist|episode|show)\/([a-zA-Z0-9]+)/i);
    if (m) return `https://open.spotify.com/embed/${m[1]}/${m[2]}?utm_source=generator&theme=0`;
    return '';
  }

  function toYouTubeEmbed(rawUrl) {
    const u = String(rawUrl || '').trim();
    if (!u) return '';
    const pl = u.match(/[?&]list=([a-zA-Z0-9_-]+)/i);
    if (pl) return `https://www.youtube-nocookie.com/embed/videoseries?list=${pl[1]}`;
    const vid = u.match(/(?:v=|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/i);
    if (vid) return `https://www.youtube-nocookie.com/embed/${vid[1]}`;
    return '';
  }

  function setSource(src) {
    state.source = src;
    localStorage.setItem(SOURCE_KEY, src);
    notify();
  }

  function updateMiniPill() {
    let pill = document.getElementById('miniMusicPill');
    const shouldShow = state.tracks.length > 0 && (state.playing || state.index >= 0) && !window.__profitOnMusicTab;
    if (!shouldShow) {
      if (pill) pill.remove();
      return;
    }
    const t = state.tracks[state.index] || { name: 'Sin pista' };
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'miniMusicPill';
      pill.className = 'mini-music-pill';
      document.body.appendChild(pill);
    }
    pill.innerHTML = `
      <button type="button" class="mini-music-open" id="miniMusicOpenBtn" title="Abrir reproductor">
        <span class="status-dot ${state.playing ? 'dot-accent' : ''}" style="${state.playing ? '' : 'background:var(--text-muted);'}"></span>
        <span class="text-truncate fw-medium" style="max-width:130px;font-size:12.5px;">${t.name.replace(/</g, '&lt;')}</span>
      </button>
      <div class="d-flex align-items-center gap-1 flex-shrink-0">
        <button type="button" class="mini-music-ctrl" id="miniMusicPrevBtn" aria-label="Anterior">‹</button>
        <button type="button" class="mini-music-ctrl is-play" id="miniMusicToggleBtn" aria-label="${state.playing ? 'Pausar' : 'Reproducir'}">${state.playing ? '❚❚' : '▶'}</button>
        <button type="button" class="mini-music-ctrl" id="miniMusicNextBtn" aria-label="Siguiente">›</button>
      </div>
    `;
    pill.querySelector('#miniMusicOpenBtn')?.addEventListener('click', () => {
      if (typeof onOpenMusicTab === 'function') onOpenMusicTab();
    });
    pill.querySelector('#miniMusicPrevBtn')?.addEventListener('click', (e) => { e.stopPropagation(); prev(); });
    pill.querySelector('#miniMusicToggleBtn')?.addEventListener('click', (e) => { e.stopPropagation(); togglePlay(); });
    pill.querySelector('#miniMusicNextBtn')?.addEventListener('click', (e) => { e.stopPropagation(); next(); });
  }

  function renderView() {
    const curTrack = state.tracks[state.index] || null;
    const spEmbed = toSpotifyEmbed(state.spotifyUrl);
    const ytEmbed = toYouTubeEmbed(state.ytUrl);

    return `
      <div class="view-enter">
        <div class="d-flex flex-wrap align-items-end justify-content-between gap-3 mb-4">
          <div>
            <h1 class="page-title">Música</h1>
            <p class="page-subtitle">Reproduce música local en segundo plano o conecta playlists de Spotify y YouTube Music</p>
          </div>
          <div class="ios-segmented" id="musicSourceSeg" data-pos="${state.source === 'spotify' ? '1' : state.source === 'youtube' ? '2' : '0'}" style="min-width:290px;">
            <span class="ios-seg-thumb" style="width:calc((100% - 8px)/3);"></span>
            <button type="button" class="ios-seg-btn ${state.source === 'local' ? 'active' : ''}" data-music-src="local">Local</button>
            <button type="button" class="ios-seg-btn ${state.source === 'spotify' ? 'active' : ''}" data-music-src="spotify">Spotify</button>
            <button type="button" class="ios-seg-btn ${state.source === 'youtube' ? 'active' : ''}" data-music-src="youtube">YouTube</button>
          </div>
        </div>

        ${
          state.source === 'local'
            ? `
          <div class="row g-3">
            <div class="col-lg-5">
              <div class="glass-card p-4 h-100 d-flex flex-column justify-content-between gap-3">
                <div>
                  <div class="section-label mb-1">Reproducción local · Segundo plano</div>
                  <div class="fw-medium text-truncate" style="font-size:19px;">${curTrack ? curTrack.name.replace(/</g, '&lt;') : 'Sin pista cargada'}</div>
                  <div class="text-muted-c" style="font-size:12.5px;">${curTrack ? curTrack.artist : 'Agrega tus MP3, M4A, WAV u OGG'}</div>
                </div>

                <div>
                  <input type="range" id="musicSeekBar" min="0" max="100" step="0.1" value="0" class="w-100 music-range mb-1" />
                  <div class="d-flex justify-content-between font-mono-num text-muted-c" style="font-size:11px;">
                    <span id="musicCurTime">${fmtTime(audio.currentTime)}</span>
                    <span id="musicDurTime">${fmtTime(audio.duration)}</span>
                  </div>
                </div>

                <div class="d-flex align-items-center justify-content-center gap-2">
                  <button type="button" class="btn-glass-secondary px-2" style="width:38px;height:38px;padding:0;${state.shuffle ? 'border-color:var(--accent);color:var(--accent);' : ''}" id="musicShuffleBtn" title="Aleatorio">⇄</button>
                  <button type="button" class="btn-glass-secondary px-3" style="height:40px;" id="musicPrevBtn">Anterior</button>
                  <button type="button" class="btn-glass-accent px-4" style="height:44px;min-width:96px;" id="musicToggleBtn">${state.playing ? 'Pausar' : 'Reproducir'}</button>
                  <button type="button" class="btn-glass-secondary px-3" style="height:40px;" id="musicNextBtn">Siguiente</button>
                  <button type="button" class="btn-glass-secondary px-2" style="width:38px;height:38px;padding:0;${state.loop ? 'border-color:var(--accent);color:var(--accent);' : ''}" id="musicLoopBtn" title="Repetir">↻</button>
                </div>

                <div class="d-flex align-items-center gap-2 pt-2 border-top" style="border-color:var(--glass-border)!important;">
                  <span class="text-muted-c" style="font-size:12px;">Vol.</span>
                  <input type="range" id="musicVolBar" min="0" max="1" step="0.05" value="${state.volume}" class="flex-grow-1 music-range" />
                  <label for="musicFileInput" class="btn-glass-secondary px-3 flex-shrink-0" style="height:32px;font-size:12px;cursor:pointer;">+ Agregar audio</label>
                  <input type="file" id="musicFileInput" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" multiple class="d-none" />
                </div>
              </div>
            </div>

            <div class="col-lg-7">
              <div class="glass-card p-3 p-md-4 h-100">
                <div class="d-flex align-items-center justify-content-between mb-3">
                  <h2 class="fs-6 fw-medium m-0">Cola de reproducción</h2>
                  <span class="font-mono-num text-muted-c" style="font-size:12px;">${state.tracks.length} ${state.tracks.length === 1 ? 'pista' : 'pistas'}</span>
                </div>
                <div class="d-flex flex-column gap-2" style="max-height:310px;overflow-y:auto;">
                  ${
                    state.tracks
                      .map(
                        (t, idx) => `
                      <button type="button" class="glass-subcard p-2 px-3 border-0 w-100 text-start d-flex align-items-center justify-content-between gap-2" style="cursor:pointer;color:var(--text-primary);${idx === state.index ? 'background:var(--accent-soft);border:1px solid var(--accent-border)!important;' : ''}" data-music-idx="${idx}">
                        <div class="d-flex align-items-center gap-2 min-w-0">
                          <span class="font-mono-num text-muted-c" style="font-size:11px;width:20px;">${idx + 1}</span>
                          <span class="fw-medium text-truncate" style="font-size:13.5px;">${t.name.replace(/</g, '&lt;')}</span>
                        </div>
                        <span class="quiet-chip ${idx === state.index ? 'quiet-chip-accent' : ''}" style="font-size:11px;">${idx === state.index && state.playing ? 'Sonando' : 'Reproducir'}</span>
                      </button>
                    `
                      )
                      .join('') || '<div class="text-muted-c text-center py-5">Pulsa <strong>+ Agregar audio</strong> para cargar canciones de tu dispositivo y escucharlas en segundo plano mientras entrenas.</div>'
                  }
                </div>
              </div>
            </div>
          </div>
        `
            : state.source === 'spotify'
              ? `
          <div class="glass-card p-3 p-md-4">
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-3 border-bottom" style="border-color:var(--glass-border)!important;">
              ${
                getSpotifyToken()
                  ? `
                <div class="d-flex align-items-center gap-2">
                  <span class="status-dot dot-positive"></span>
                  <span class="fw-medium" style="font-size:13.5px;">Conectado${state.spotifyUser?.display_name ? ` · ${state.spotifyUser.display_name.replace(/</g, '&lt;')}` : ''}</span>
                </div>
                <button type="button" class="btn-glass-secondary px-3" style="height:32px;font-size:12px;" id="spotifyLogoutBtn">Desconectar</button>
              `
                  : `
                <div class="text-secondary-c" style="font-size:13px;">Conecta tu cuenta de Spotify para ver y cargar tus playlists</div>
                <button type="button" class="btn-glass-accent px-3" style="height:34px;font-size:12.5px;" id="spotifyLoginBtn">Iniciar sesión con Spotify</button>
              `
              }
            </div>
            ${
              state.spotifyPlaylists.length
                ? `
              <div class="d-flex flex-wrap gap-2 mb-3">
                ${state.spotifyPlaylists
                  .slice(0, 8)
                  .map((pl) => `<button type="button" class="quiet-chip border-0" style="cursor:pointer;" data-sp-pl="${pl.external_urls?.spotify || ''}">${(pl.name || 'Playlist').replace(/</g, '&lt;')}</button>`)
                  .join('')}
              </div>
            `
                : ''
            }
            <div class="d-flex flex-wrap gap-2 mb-3">
              <input type="url" id="spotifyUrlInput" class="form-control form-control-glass flex-grow-1" placeholder="Pega un enlace de playlist, álbum o canción de Spotify..." value="${state.spotifyUrl.replace(/"/g, '&quot;')}" />
              <button type="button" class="btn-glass-accent px-3" id="spotifyLoadBtn">Cargar</button>
            </div>
            ${
              spEmbed
                ? `<iframe src="${spEmbed}" width="100%" height="380" style="border-radius:14px;border:0;" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>`
                : '<div class="text-muted-c text-center py-5">Pega un enlace válido de open.spotify.com</div>'
            }
            <div class="text-muted-c mt-3" style="font-size:12px;">El reproductor integrado funciona gratis con cualquier playlist. Nota de Spotify: el acceso completo a Web API requiere cuenta <strong>Spotify Premium</strong>.</div>
          </div>
        `
              : `
          <div class="glass-card p-3 p-md-4">
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-3 border-bottom" style="border-color:var(--glass-border)!important;">
              ${
                getGoogleYtToken()
                  ? `
                <div class="d-flex align-items-center gap-2">
                  <span class="status-dot dot-positive"></span>
                  <span class="fw-medium" style="font-size:13.5px;">Conectado con Google · ${state.ytPlaylists.length} playlists</span>
                </div>
                <button type="button" class="btn-glass-secondary px-3" style="height:32px;font-size:12px;" id="ytLogoutBtn">Desconectar</button>
              `
                  : `
                <div class="text-secondary-c" style="font-size:13px;">Conecta tu cuenta de Google para ver y cargar tus playlists de YouTube</div>
                <button type="button" class="btn-glass-accent px-3" style="height:34px;font-size:12.5px;" id="ytLoginBtn">Iniciar sesión con Google</button>
              `
              }
            </div>
            ${
              state.ytPlaylists.length
                ? `
              <div class="d-flex flex-wrap gap-2 mb-3">
                ${state.ytPlaylists
                  .slice(0, 10)
                  .map((pl) => `<button type="button" class="quiet-chip border-0" style="cursor:pointer;" data-yt-pl="${pl.id}">${((pl.snippet && pl.snippet.title) || 'Playlist').replace(/</g, '&lt;')}</button>`)
                  .join('')}
              </div>
            `
                : ''
            }
            <div class="d-flex flex-wrap gap-2 mb-3">
              <input type="url" id="ytUrlInput" class="form-control form-control-glass flex-grow-1" placeholder="Pega un enlace de YouTube o YouTube Music (video o playlist)..." value="${state.ytUrl.replace(/"/g, '&quot;')}" />
              <button type="button" class="btn-glass-accent px-3" id="ytLoadBtn">Cargar</button>
            </div>
            ${
              ytEmbed
                ? `<iframe src="${ytEmbed}" width="100%" height="380" style="border-radius:14px;border:0;" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe>`
                : '<div class="text-muted-c text-center py-5">Pega un enlace válido de YouTube o music.youtube.com</div>'
            }
            <div class="text-muted-c mt-3" style="font-size:12px;">Tus playlists de YouTube se cargan con permiso de solo lectura y se reproducen en el player oficial integrado sin costo.</div>
          </div>
        `
        }
      </div>
    `;
  }

  function bindView(refreshFn) {
    uiCallback = refreshFn;

    document.querySelectorAll('[data-music-src]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setSource(btn.dataset.musicSrc);
      });
    });

    document.getElementById('musicToggleBtn')?.addEventListener('click', togglePlay);
    document.getElementById('musicPrevBtn')?.addEventListener('click', prev);
    document.getElementById('musicNextBtn')?.addEventListener('click', next);
    document.getElementById('musicShuffleBtn')?.addEventListener('click', () => { state.shuffle = !state.shuffle; notify(); });
    document.getElementById('musicLoopBtn')?.addEventListener('click', () => { state.loop = !state.loop; notify(); });

    document.getElementById('musicSeekBar')?.addEventListener('input', (e) => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = (Number(e.target.value) / 100) * audio.duration;
      }
    });
    document.getElementById('musicVolBar')?.addEventListener('input', (e) => {
      state.volume = Number(e.target.value);
      audio.volume = state.volume;
    });
    document.getElementById('musicFileInput')?.addEventListener('change', (e) => {
      addLocalFiles(e.target.files);
      e.target.value = '';
    });
    document.querySelectorAll('[data-music-idx]').forEach((btn) => {
      btn.addEventListener('click', () => loadTrack(Number(btn.dataset.musicIdx), true));
    });
    document.getElementById('spotifyLoginBtn')?.addEventListener('click', loginSpotify);
    document.getElementById('spotifyLogoutBtn')?.addEventListener('click', logoutSpotify);
    document.querySelectorAll('[data-sp-pl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.spPl || '';
        if (!val) return;
        state.spotifyUrl = val;
        localStorage.setItem(SPOTIFY_KEY, val);
        notify();
      });
    });
    document.getElementById('spotifyLoadBtn')?.addEventListener('click', () => {
      const val = document.getElementById('spotifyUrlInput')?.value?.trim() || '';
      state.spotifyUrl = val;
      localStorage.setItem(SPOTIFY_KEY, val);
      notify();
    });
    document.getElementById('ytLoginBtn')?.addEventListener('click', loginGoogleYouTube);
    document.getElementById('ytLogoutBtn')?.addEventListener('click', logoutGoogleYouTube);
    document.querySelectorAll('[data-yt-pl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.ytPl || '';
        if (!id) return;
        const val = `https://www.youtube.com/playlist?list=${id}`;
        state.ytUrl = val;
        localStorage.setItem(YT_KEY, val);
        notify();
      });
    });
    document.getElementById('ytLoadBtn')?.addEventListener('click', () => {
      const val = document.getElementById('ytUrlInput')?.value?.trim() || '';
      state.ytUrl = val;
      localStorage.setItem(YT_KEY, val);
      notify();
    });
  }

  function setOpenTabHandler(fn) {
    onOpenMusicTab = fn;
  }

  return { renderView, bindView, updateMiniPill, setOpenTabHandler, handleOAuthCallback, play, pause, togglePlay };
})();
