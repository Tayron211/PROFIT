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

  const SPOTIFY_CURATED = [
    { name: 'Beast Mode', desc: 'Energía pura para pesas', url: 'https://open.spotify.com/playlist/37i9dQZF1DX76Wlfdnj7AP' },
    { name: 'Power Workout', desc: 'Fuerza y alta intensidad', url: 'https://open.spotify.com/playlist/37i9dQZF1DWUVpAXiEPK8P' },
    { name: 'Cardio', desc: 'Ritmo constante para correr', url: 'https://open.spotify.com/playlist/37i9dQZF1DXdxcBWuJkbcy' },
    { name: 'Workout Beats', desc: 'Electrónica y ritmo gym', url: 'https://open.spotify.com/playlist/37i9dQZF1DWUSyphfcc6aL' },
    { name: 'Rock Hard', desc: 'Rock pesado para entrenar', url: 'https://open.spotify.com/playlist/37i9dQZF1DX1rVvRgjX59F' },
    { name: 'Latin Cardio', desc: 'Urbano y reggaetón activo', url: 'https://open.spotify.com/playlist/37i9dQZF1DX1lVhptIYRda' },
    { name: 'Phonk', desc: 'Phonk y bass motivacional', url: 'https://open.spotify.com/playlist/37i9dQZF1DWWY64wDtewQt' },
    { name: 'Lo-Fi Beats', desc: 'Enfoque y recuperación', url: 'https://open.spotify.com/playlist/37i9dQZF1DWWQRwui0ExPn' }
  ];

  const audio = new Audio();
  audio.preload = 'metadata';

  const state = {
    source: localStorage.getItem(SOURCE_KEY) || 'local', // 'local' | 'spotify' | 'youtube'
    tracks: [], // { name, artist, url, duration }
    index: -1,
    playing: false,
    hasPlayedLocal: false,
    loop: false,
    loopMode: 'off', // 'off' | 'one' | 'all'
    shuffle: false,
    volume: 0.85,
    searchQuery: '',
    spotifyUrl: localStorage.getItem(SPOTIFY_KEY) || 'https://open.spotify.com/playlist/37i9dQZF1DX76Wlfdnj7AP',
    ytUrl: localStorage.getItem(YT_KEY) || 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
    spotifyUser: null,
    spotifyPlaylists: [],
    spotifySearchQuery: '',
    ytPlaylists: [],
    ytItems: [],
    ytActivePlaylist: '',
    ytSearchQuery: '',
    ytQueueTitle: 'Lista de reproducción',
    ytMsg: '',
    ytLoading: false,
    embed: {
      active: false,
      type: null, // 'spotify' | 'youtube' | null
      src: '',
      minimized: false,
      ytPlaying: false,
      userActivated: false
    }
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
      const [plRes, chRes] = await Promise.all([
        fetch('https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=25', {
          headers: { Authorization: `Bearer ${token}` }
        }),
        fetch('https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true', {
          headers: { Authorization: `Bearer ${token}` }
        })
      ]);
      if (plRes.status === 401 || chRes.status === 401) {
        localStorage.removeItem(GOOGLE_TOKEN_KEY);
        state.ytPlaylists = [];
        state.ytItems = [];
        notify();
        return;
      }
      const list = [];
      if (chRes.ok) {
        const chData = await chRes.json();
        const likesId = chData?.items?.[0]?.contentDetails?.relatedPlaylists?.likes;
        if (likesId) {
          list.push({ id: likesId, snippet: { title: 'Me gusta' } });
        }
      }
      if (plRes.ok) {
        const data = await plRes.json();
        (data.items || []).forEach((p) => {
          if (p && p.id && !list.some((x) => x.id === p.id)) list.push(p);
        });
      }
      state.ytPlaylists = list;
      notify();
    } catch (_) {}
  }

  async function loadYouTubePlaylistItems(playlistId) {
    const token = getGoogleYtToken();
    if (!token || !playlistId) return false;
    state.ytActivePlaylist = playlistId;
    state.ytMsg = '';
    try {
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${encodeURIComponent(playlistId)}&maxResults=50`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) {
        state.ytItems = [];
        state.ytMsg = 'No se pudo cargar esta playlist (puede ser privada o vacía).';
        notify();
        return false;
      }
      const data = await res.json();
      const items = (data.items || [])
        .filter((it) => it?.snippet?.resourceId?.videoId && it.snippet.title !== 'Private video' && it.snippet.title !== 'Deleted video')
        .map((it) => ({
          videoId: it.snippet.resourceId.videoId,
          title: it.snippet.title || 'Video',
          author: it.snippet.videoOwnerChannelTitle || it.snippet.channelTitle || '',
          thumb: it.snippet.thumbnails?.default?.url || ''
        }));
      state.ytItems = items;
      state.ytQueueTitle = (state.ytPlaylists.find((p) => p.id === playlistId)?.snippet?.title) || 'Playlist';
      if (!items.length) {
        state.ytMsg = 'Esta playlist está vacía o no tiene videos disponibles.';
        notify();
        return false;
      }
      const firstId = items[0].videoId;
      const restIds = items.slice(1, 25).map((x) => x.videoId).join(',');
      const origin = encodeURIComponent(window.location.origin);
      const url = `https://www.youtube.com/watch?v=${firstId}`;
      const embedUrl = `https://www.youtube.com/embed/${firstId}?${restIds ? `playlist=${restIds}&` : ''}enablejsapi=1&playsinline=1&origin=${origin}`;
      state.ytUrl = url;
      localStorage.setItem(YT_KEY, url);
      mountEmbedIframe('youtube', embedUrl);
      state.embed.userActivated = true;
      if (state.playing) pause();
      notify();
      return true;
    } catch (_) {
      state.ytMsg = 'Error al leer la playlist.';
      notify();
      return false;
    }
  }

  async function searchYouTubeMusic(query) {
    const q = String(query || '').trim();
    if (!q) return;
    // If user pasted a URL, load it directly as an embed
    if (/^https?:\/\//i.test(q) || /youtube\.com|youtu\.be/i.test(q)) {
      state.ytUrl = q;
      state.ytMsg = '';
      localStorage.setItem(YT_KEY, q);
      activateEmbed('youtube', q, true);
      notify();
      return;
    }
    const token = getGoogleYtToken();
    if (!token) {
      state.ytMsg = 'Conecta tu cuenta de Google arriba para buscar canciones, o pega un enlace directo de YouTube.';
      notify();
      return;
    }
    state.ytSearchQuery = q;
    state.ytActivePlaylist = '';
    state.ytLoading = true;
    state.ytMsg = '';
    notify();
    try {
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=15&q=${encodeURIComponent(q)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      state.ytLoading = false;
      if (res.status === 401) {
        localStorage.removeItem(GOOGLE_TOKEN_KEY);
        state.ytPlaylists = [];
        state.ytMsg = 'Tu sesión de Google expiró. Vuelve a iniciar sesión.';
        notify();
        return;
      }
      if (!res.ok) {
        state.ytMsg = 'No se pudo completar la búsqueda. Intenta de nuevo o pega un enlace.';
        notify();
        return;
      }
      const data = await res.json();
      const items = (data.items || [])
        .filter((it) => it?.id?.videoId)
        .map((it) => ({
          videoId: it.id.videoId,
          title: (it.snippet?.title || 'Canción').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
          author: it.snippet?.channelTitle || '',
          thumb: it.snippet?.thumbnails?.default?.url || ''
        }));
      state.ytItems = items;
      state.ytQueueTitle = `Resultados: "${q}"`;
      if (!items.length) state.ytMsg = 'No se encontraron canciones para esa búsqueda.';
      notify();
    } catch (_) {
      state.ytLoading = false;
      state.ytMsg = 'Error al buscar en YouTube.';
      notify();
    }
  }

  function loginGoogleYouTube() {
    if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
      state.ytMsg = 'Cargando acceso de Google, intenta de nuevo en un segundo.';
      notify();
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
        artist: t.artist || 'PROFIT',
        album: 'PROFIT',
        artwork: t.cover
          ? [{ src: t.cover, sizes: '512x512', type: 'image/jpeg' }]
          : [{ src: 'assets/profit-icon.svg', sizes: '192x192', type: 'image/svg+xml' }]
      });
      navigator.mediaSession.setActionHandler('play', () => play());
      navigator.mediaSession.setActionHandler('pause', () => pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => prev());
      navigator.mediaSession.setActionHandler('nexttrack', () => next());
    } catch (_) {}
  }

  function syncNativeMusicNotif() {
    if (!window.ProfitAndroid || typeof window.ProfitAndroid.updateMusicNotification !== 'function') return;
    try {
      const t = state.tracks[state.index];
      if (!t || !state.hasPlayedLocal) {
        if (window.ProfitAndroid.clearMusicNotification) window.ProfitAndroid.clearMusicNotification();
        return;
      }
      window.ProfitAndroid.updateMusicNotification(String(t.name || 'Pista'), String(t.artist || 'PROFIT'), Boolean(state.playing));
    } catch (_) {}
  }

  function notify() {
    updateMiniPill();
    syncNativeMusicNotif();
    syncHostLayout();
    if (window.__profitOnMusicTab && typeof uiCallback === 'function') uiCallback();
  }

  function updateQueueDomOnly() {
    if (!window.__profitOnMusicTab) return;
    const listEl = document.getElementById('musicQueueList');
    const countEl = document.getElementById('musicQueueCount');
    if (listEl) {
      const prevScroll = listEl.scrollTop;
      listEl.innerHTML = buildQueueItemsHtml();
      listEl.scrollTop = prevScroll;
      bindQueueItemClicks(listEl);
    }
    if (countEl) {
      const q = (state.searchQuery || '').trim().toLowerCase();
      const total = state.tracks.length;
      const shown = q
        ? state.tracks.filter((t) => `${t.name} ${t.artist || ''}`.toLowerCase().includes(q)).length
        : total;
      countEl.textContent = q ? `${shown} / ${total} ${total === 1 ? 'pista' : 'pistas'}` : `${total} ${total === 1 ? 'pista' : 'pistas'}`;
    }
    const artTile = document.getElementById('musicArtTile');
    const curTrack = state.tracks[state.index] || null;
    if (artTile && curTrack && curTrack.cover) {
      const existingImg = artTile.querySelector('img');
      if (!existingImg || existingImg.getAttribute('src') !== curTrack.cover) {
        artTile.innerHTML = `<img src="${curTrack.cover}" alt="${curTrack.name.replace(/"/g, '&quot;')}" style="width:100%;height:100%;object-fit:cover;display:block;" />`;
      }
    }
  }

  const PROFIT_LOGO_HERO_SVG = `<svg viewBox="28 50 136 96" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:68px;height:48px;"><path d="M32 132 L66 94 L83 94 L95 72 L106 86 L160 54 L144 76 L104 100 L95 90 L86 105 L69 105 L46 132 Z" fill="var(--accent)"/><path d="M52 136 L72 113 L89 113 L99 127 L116 99 L146 82 L134 99 L119 107 L113 117 L133 105 L122 120 L108 128 L98 143 L86 125 L75 125 L65 136 Z" fill="currentColor"/></svg>`;

  function setHeroArt(artTile, t) {
    if (!artTile) return;
    if (t && t.cover) {
      const curImg = artTile.querySelector('img');
      if (!curImg || curImg.getAttribute('src') !== t.cover) {
        artTile.innerHTML = `<img src="${t.cover}" alt="${(t.name || '').replace(/"/g, '&quot;')}" style="width:100%;height:100%;object-fit:cover;display:block;" onerror="this.parentElement.innerHTML=window.ProfitMusic._heroLogoHtml();" />`;
      }
    } else {
      artTile.innerHTML = PROFIT_LOGO_HERO_SVG;
    }
  }

  function updateNowPlayingInPlace() {
    updateMiniPill();
    syncNativeMusicNotif();
    if (!window.__profitOnMusicTab) return;
    const t = state.tracks[state.index] || null;
    const titleEl = document.getElementById('musicTrackTitle');
    const artistEl = document.getElementById('musicTrackArtist');
    const artTile = document.getElementById('musicArtTile');
    const toggleBtn = document.getElementById('musicToggleBtn');
    if (titleEl) titleEl.textContent = t ? t.name : 'Elige tu música';
    if (artistEl) artistEl.textContent = t ? (t.artist || '') : 'Añade canciones para empezar';
    if (artTile) {
      artTile.classList.toggle('is-playing', Boolean(state.playing));
      setHeroArt(artTile, t);
    }
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-label', state.playing ? 'Pausar' : 'Reproducir');
      toggleBtn.innerHTML = state.playing
        ? '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>'
        : '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="margin-left:2px;"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
    }
    updateQueueDomOnly();
  }

  audio.addEventListener('play', () => {
    state.playing = true;
    state.hasPlayedLocal = true;
    updateNowPlayingInPlace();
  });
  audio.addEventListener('pause', () => {
    state.playing = false;
    updateNowPlayingInPlace();
  });
  audio.addEventListener('ended', () => {
    if (state.loopMode === 'one') {
      audio.currentTime = 0;
      audio.play().catch(() => {});
    } else if (state.loopMode === 'all' || state.shuffle || state.index < state.tracks.length - 1) {
      next();
    } else {
      pause();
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

  const LAST_IDX_KEY = 'profit_music_last_idx_v1';
  const IDB_NAME = 'profit_local_music_v1';
  const IDB_STORE = 'tracks';
  let dbPromise = null;

  function openMusicDB() {
    if (!window.indexedDB) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function idbPutTrack(rec) {
    try {
      const db = await openMusicDB();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(rec);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (_) {}
  }

  async function idbClearTracks() {
    try {
      const db = await openMusicDB();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (_) {}
  }

  async function idbLoadAllTracks() {
    try {
      const db = await openMusicDB();
      if (!db) return [];
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          rows.sort((a, b) => (a.order || 0) - (b.order || 0));
          resolve(rows);
        };
        req.onerror = () => resolve([]);
      });
    } catch (_) {
      return [];
    }
  }

  async function clearLocalLibrary() {
    pause();
    nativeState.active = false;
    nativeState.pos = 0;
    nativeState.dur = 0;
    try { window.ProfitAndroid?.nativeAudioStop?.(); } catch (_) {}
    audio.removeAttribute('src');
    state.tracks.forEach((t) => {
      try { if (t.url && t.url.startsWith('blob:')) URL.revokeObjectURL(t.url); } catch (_) {}
      try { if (t.cover && t.cover.startsWith('blob:')) URL.revokeObjectURL(t.cover); } catch (_) {}
    });
    state.tracks = [];
    state.index = -1;
    state.hasPlayedLocal = false;
    state.searchQuery = '';
    try { localStorage.removeItem(LAST_IDX_KEY); } catch (_) {}
    try {
      if (window.ProfitAndroid && typeof window.ProfitAndroid.clearSavedFolder === 'function') {
        window.ProfitAndroid.clearSavedFolder();
      }
    } catch (_) {}
    await idbClearTracks();
    notify();
  }

  const hasNativeAudio = () => !!(window.ProfitAndroid && typeof window.ProfitAndroid.nativeAudioPlay === 'function');
  const nativeState = { active: false, pos: 0, dur: 0 };

  function loadTrack(idx, autoPlay = true) {
    if (!state.tracks.length) return;
    const safeIdx = ((idx % state.tracks.length) + state.tracks.length) % state.tracks.length;
    state.index = safeIdx;
    try { localStorage.setItem(LAST_IDX_KEY, String(safeIdx)); } catch (_) {}
    const t = state.tracks[safeIdx];
    if (state.embed.active && autoPlay) closeEmbed();
    if (t.native && hasNativeAudio()) {
      nativeState.active = true;
      nativeState.pos = 0;
      nativeState.dur = 0;
      try { audio.pause(); } catch (_) {}
      try { audio.removeAttribute('src'); } catch (_) {}
      updateMediaSession();
      if (autoPlay) {
        state.hasPlayedLocal = true;
        state.playing = true;
        window.ProfitAndroid.nativeAudioPlay(t.url, t.name || 'Pista', t.artist || 'Archivo local');
      }
      updateNowPlayingInPlace();
      return;
    }
    nativeState.active = false;
    try { window.ProfitAndroid?.nativeAudioStop?.(); } catch (_) {}
    audio.src = t.url;
    audio.load();
    updateMediaSession();
    if (autoPlay) {
      state.hasPlayedLocal = true;
      audio.play().catch(() => {});
    }
    updateNowPlayingInPlace();
  }

  function play() {
    if (state.embed.active) closeEmbed();
    if (state.index < 0 && state.tracks.length) {
      loadTrack(0, true);
      return;
    }
    const cur = state.tracks[state.index];
    if (cur && cur.native && hasNativeAudio()) {
      state.hasPlayedLocal = true;
      state.playing = true;
      if (nativeState.active) {
        window.ProfitAndroid.nativeAudioResume();
      } else {
        nativeState.active = true;
        window.ProfitAndroid.nativeAudioPlay(cur.url, cur.name || 'Pista', cur.artist || 'Archivo local');
      }
      updateNowPlayingInPlace();
      return;
    }
    audio.play().catch(() => {});
  }

  function pause() {
    if (nativeState.active && hasNativeAudio()) {
      state.playing = false;
      window.ProfitAndroid.nativeAudioPause();
      updateNowPlayingInPlace();
      return;
    }
    audio.pause();
  }

  function togglePlay() {
    if (state.playing) pause();
    else play();
  }

  function prev() {
    if (!state.tracks.length) return;
    const curPos = nativeState.active ? nativeState.pos : audio.currentTime;
    if (curPos > 3) {
      if (nativeState.active && hasNativeAudio()) {
        window.ProfitAndroid.nativeAudioSeek(0);
        nativeState.pos = 0;
      } else {
        audio.currentTime = 0;
      }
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

  function parseId3v2(arrayBuffer) {
    try {
      const view = new DataView(arrayBuffer);
      if (view.byteLength < 10) return {};
      // Check "ID3" header
      if (view.getUint8(0) !== 0x49 || view.getUint8(1) !== 0x44 || view.getUint8(2) !== 0x33) return {};
      const ver = view.getUint8(3); // 3 or 4
      const tagSize =
        ((view.getUint8(6) & 0x7f) << 21) |
        ((view.getUint8(7) & 0x7f) << 14) |
        ((view.getUint8(8) & 0x7f) << 7) |
        (view.getUint8(9) & 0x7f);
      const limit = Math.min(view.byteLength, 10 + tagSize);
      const tdUtf8 = new TextDecoder('utf-8');
      const tdLatin = new TextDecoder('iso-8859-1');
      const tdUtf16 = new TextDecoder('utf-16');

      let offset = 10;
      const meta = {};

      while (offset + 10 <= limit) {
        const id =
          String.fromCharCode(view.getUint8(offset)) +
          String.fromCharCode(view.getUint8(offset + 1)) +
          String.fromCharCode(view.getUint8(offset + 2)) +
          String.fromCharCode(view.getUint8(offset + 3));
        if (!/^[A-Z0-9]{4}$/.test(id)) break;

        let size;
        if (ver === 4) {
          size =
            ((view.getUint8(offset + 4) & 0x7f) << 21) |
            ((view.getUint8(offset + 5) & 0x7f) << 14) |
            ((view.getUint8(offset + 6) & 0x7f) << 7) |
            (view.getUint8(offset + 7) & 0x7f);
        } else {
          size = view.getUint32(offset + 4);
        }
        if (size <= 0 || offset + 10 + size > limit) break;

        const dataStart = offset + 10;
        const dataEnd = dataStart + size;

        if (id === 'TIT2' || id === 'TPE1') {
          const enc = view.getUint8(dataStart);
          const raw = new Uint8Array(arrayBuffer, dataStart + 1, size - 1);
          const txt = (enc === 1 || enc === 2 ? tdUtf16 : enc === 3 ? tdUtf8 : tdLatin).decode(raw).replace(/\0/g, '').trim();
          if (txt) {
            if (id === 'TIT2') meta.title = txt;
            if (id === 'TPE1') meta.artist = txt;
          }
        } else if (id === 'APIC' && !meta.cover) {
          const enc = view.getUint8(dataStart);
          let p = dataStart + 1;
          let mime = '';
          while (p < dataEnd && view.getUint8(p) !== 0) {
            mime += String.fromCharCode(view.getUint8(p));
            p++;
          }
          p += 2; // skip null + picture type byte
          // skip description
          if (enc === 1 || enc === 2) {
            while (p + 1 < dataEnd && !(view.getUint8(p) === 0 && view.getUint8(p + 1) === 0)) p += 2;
            p += 2;
          } else {
            while (p < dataEnd && view.getUint8(p) !== 0) p++;
            p += 1;
          }
          if (p < dataEnd) {
            const imgBytes = new Uint8Array(arrayBuffer, p, dataEnd - p);
            const blob = new Blob([imgBytes], { type: mime || 'image/jpeg' });
            meta.coverBlob = blob;
            meta.cover = URL.createObjectURL(blob);
          }
        }

        offset = dataEnd;
      }
      return meta;
    } catch (_) {
      return {};
    }
  }

  async function addLocalFiles(fileList) {
    const files = Array.from(fileList || [])
      .filter((f) => f && f.name && !f.name.startsWith('.') && f.size > 0 && (f.type.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|flac|aac|opus)$/i.test(f.name)))
      .sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, { numeric: true, sensitivity: 'base' }));
    if (!files.length) return 0;
    setImportStatus(true, `Subiendo ${files.length} ${files.length === 1 ? 'canción' : 'canciones'}...`, false);
    const wasEmpty = state.tracks.length === 0;
    const baseOrder = state.tracks.reduce((m, t) => Math.max(m, t.order || 0), 0);
    const added = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const cleanName = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const folderPart = f.webkitRelativePath ? f.webkitRelativePath.split('/')[0] : '';
      const id = `${Date.now()}_${baseOrder + i + 1}_${Math.random().toString(36).slice(2, 7)}`;
      const order = baseOrder + i + 1;
      const track = {
        id,
        order,
        name: cleanName,
        artist: folderPart || 'Archivo local',
        cover: '',
        url: URL.createObjectURL(f)
      };
      state.tracks.push(track);
      added.push({ f, track });
      // Save raw file immediately so music persists across reloads
      idbPutTrack({ id, order, name: track.name, artist: track.artist, blob: f, coverBlob: null });
    }
    if (wasEmpty) loadTrack(0, false);
    else notify();

    // Extract ID3v2 metadata & cover art in the background without blocking UI or flickering the whole page
    let updated = false;
    for (let i = 0; i < added.length; i++) {
      const { f, track } = added[i];
      try {
        const slice = await f.slice(0, 2 * 1024 * 1024).arrayBuffer();
        const meta = parseId3v2(slice);
        let changedThis = false;
        if (meta.title) { track.name = meta.title; updated = true; changedThis = true; }
        if (meta.artist) { track.artist = meta.artist; updated = true; changedThis = true; }
        if (meta.cover) { track.cover = meta.cover; updated = true; changedThis = true; }
        if (changedThis) {
          idbPutTrack({
            id: track.id,
            order: track.order,
            name: track.name,
            artist: track.artist,
            blob: f,
            coverBlob: meta.coverBlob || null
          });
        }
      } catch (_) {}
      if (updated && (i === 0 || (i + 1) % 8 === 0 || i === added.length - 1)) {
        if (i === 0) updateMediaSession();
        updateMiniPill();
        updateQueueDomOnly();
        updated = false;
      }
    }
    setImportStatus(false, `Listo · ${files.length} ${files.length === 1 ? 'canción cargada' : 'canciones cargadas'}`, true);
    scheduleMissingOnlineArt();
    return files.length;
  }

  function importNativeTracks(jsonStr, replace = false) {
    try {
      const arr = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      if (!Array.isArray(arr) || !arr.length) return 0;
      if (replace) {
        pause();
        state.tracks = [];
        state.index = -1;
      }
      const existing = new Set(state.tracks.map((t) => t.url));
      const wasEmpty = state.tracks.length === 0;
      arr.forEach((it, idx) => {
        if (!it || !it.url || existing.has(it.url)) return;
        state.tracks.push({
          id: it.id || `nat_${idx}`,
          order: idx + 1,
          name: it.name || 'Pista',
          artist: it.artist || 'Archivo local',
          cover: (typeof nativeCoverMap !== 'undefined' && nativeCoverMap[it.url]) || it.cover || '',
          url: it.url,
          native: true
        });
      });
      if (!state.tracks.length) return 0;
      let savedIdx = 0;
      try {
        const rawIdx = Number(localStorage.getItem(LAST_IDX_KEY));
        if (!replace && Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < state.tracks.length) savedIdx = rawIdx;
      } catch (_) {}
      if (wasEmpty || replace) {
        state.index = savedIdx;
        if (!hasNativeAudio()) {
          audio.src = state.tracks[savedIdx].url;
          audio.load();
        }
        updateMediaSession();
      }
      updateMiniPill();
      if (window.__profitOnMusicTab) notify();
      return arr.length;
    } catch (_) {
      return 0;
    }
  }

  async function restorePersistedTracks() {
    if (state.tracks.length > 0) return;
    // On Android APK, restore native SAF folder first
    if (window.ProfitAndroid && typeof window.ProfitAndroid.getSavedFolderTracks === 'function') {
      try {
        const raw = window.ProfitAndroid.getSavedFolderTracks();
        if (raw && raw !== '[]') {
          importNativeTracks(raw, false);
          if (state.tracks.length > 0) return;
        }
      } catch (_) {}
    }
    const rows = await idbLoadAllTracks();
    if (!rows.length || state.tracks.length > 0) return;
    for (const r of rows) {
      if (!r || !r.blob) continue;
      state.tracks.push({
        id: r.id,
        order: r.order || 0,
        name: r.name || 'Pista',
        artist: r.artist || 'Archivo local',
        cover: r.coverBlob ? URL.createObjectURL(r.coverBlob) : '',
        url: URL.createObjectURL(r.blob)
      });
    }
    if (!state.tracks.length) return;
    let savedIdx = 0;
    try {
      const rawIdx = Number(localStorage.getItem(LAST_IDX_KEY));
      if (Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < state.tracks.length) savedIdx = rawIdx;
    } catch (_) {}
    state.index = savedIdx;
    audio.src = state.tracks[savedIdx].url;
    audio.load();
    updateMediaSession();
    updateMiniPill();
    if (window.__profitOnMusicTab) notify();
  }

  setTimeout(restorePersistedTracks, 3000);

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
    const origin = encodeURIComponent(window.location.origin);
    const pl = u.match(/[?&]list=([a-zA-Z0-9_-]+)/i);
    if (pl) return `https://www.youtube-nocookie.com/embed/videoseries?list=${pl[1]}&enablejsapi=1&playsinline=1&origin=${origin}`;
    const vid = u.match(/(?:v=|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/i);
    if (vid) return `https://www.youtube-nocookie.com/embed/${vid[1]}?enablejsapi=1&playsinline=1&origin=${origin}`;
    return '';
  }

  let hostEl = null;
  let hostIframe = null;
  let hostBound = false;
  let slotObserver = null;
  let layoutRaf = 0;

  function sendYtCommand(func) {
    if (!hostIframe || state.embed.type !== 'youtube' || !hostIframe.contentWindow) return;
    try {
      hostIframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
      if (func === 'playVideo') state.embed.ytPlaying = true;
      else if (func === 'pauseVideo') state.embed.ytPlaying = false;
      updateHostHeaderState();
    } catch (_) {}
  }

  window.addEventListener('message', (e) => {
    if (!e.data || state.embed.type !== 'youtube') return;
    try {
      const msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      if (msg && msg.event === 'onStateChange' && typeof msg.info === 'number') {
        state.embed.ytPlaying = msg.info === 1 || msg.info === 3;
        if (msg.info === 1) state.embed.userActivated = true;
        updateHostHeaderState();
      } else if (msg && msg.event === 'infoDelivery' && msg.info && typeof msg.info.playerState === 'number') {
        state.embed.ytPlaying = msg.info.playerState === 1 || msg.info.playerState === 3;
        if (msg.info.playerState === 1) state.embed.userActivated = true;
        updateHostHeaderState();
      }
    } catch (_) {}
  });

  const MINI_POS_KEY = 'profit_mini_pos_v1';

  function loadMiniPos() {
    try {
      const raw = localStorage.getItem(MINI_POS_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (typeof p.left === 'number' && typeof p.top === 'number') return p;
    } catch (_) {}
    return null;
  }

  function applyClampedMiniPos(el) {
    const saved = loadMiniPos();
    if (!saved || !el) return;
    const rect = el.getBoundingClientRect();
    const w = rect.width || 318;
    const h = rect.height || 120;
    const maxLeft = Math.max(8, window.innerWidth - w - 8);
    const maxTop = Math.max(8, window.innerHeight - h - 8);
    const left = Math.min(Math.max(8, saved.left), maxLeft);
    const top = Math.min(Math.max(8, saved.top), maxTop);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.bottom = 'auto';
    el.style.right = 'auto';
  }

  function attachMiniDrag(el, handleEl, canDragFn) {
    if (!el || !handleEl || handleEl.dataset.dragBound) return;
    handleEl.dataset.dragBound = '1';
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (e.target.closest('[data-no-drag]')) return;
      if (typeof canDragFn === 'function' && !canDragFn()) return;
      const rect = el.getBoundingClientRect();
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      el.classList.add('is-dragging');
      handleEl.setPointerCapture?.(e.pointerId);
    });

    handleEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      if (!moved) return;
      const rect = el.getBoundingClientRect();
      const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
      const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
      const nextLeft = Math.min(Math.max(8, origLeft + dx), maxLeft);
      const nextTop = Math.min(Math.max(8, origTop + dy), maxTop);
      el.style.left = `${Math.round(nextLeft)}px`;
      el.style.top = `${Math.round(nextTop)}px`;
      el.style.bottom = 'auto';
      el.style.right = 'auto';
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('is-dragging');
      if (moved) {
        el.dataset.justDragged = '1';
        setTimeout(() => { delete el.dataset.justDragged; }, 120);
        const rect = el.getBoundingClientRect();
        try {
          localStorage.setItem(MINI_POS_KEY, JSON.stringify({ left: Math.round(rect.left), top: Math.round(rect.top) }));
        } catch (_) {}
      }
    };
    handleEl.addEventListener('pointerup', endDrag);
    handleEl.addEventListener('pointercancel', endDrag);
  }

  function ensureHost() {
    if (hostEl && document.body.contains(hostEl)) return hostEl;
    hostEl = document.createElement('div');
    hostEl.id = 'persistentMediaHost';
    hostEl.className = 'pmh-host is-hidden';
    hostEl.innerHTML = `
      <div class="pmh-header" id="pmhDragHandle">
        <div class="pmh-brand-wrap">
          <svg class="pmh-grip" viewBox="0 0 12 12" width="11" height="11" fill="currentColor" aria-hidden="true">
            <circle cx="3" cy="2.5" r="1.1"/><circle cx="8" cy="2.5" r="1.1"/>
            <circle cx="3" cy="6" r="1.1"/><circle cx="8" cy="6" r="1.1"/>
            <circle cx="3" cy="9.5" r="1.1"/><circle cx="8" cy="9.5" r="1.1"/>
          </svg>
          <span class="pmh-dot" id="pmhDot"></span>
          <span class="pmh-label text-truncate" id="pmhLabel">Música</span>
        </div>
        <div class="pmh-actions" data-no-drag>
          <div class="pmh-yt-ctrls" id="pmhYtCtrls" hidden>
            <button type="button" class="pmh-btn" id="pmhYtPrev" aria-label="Anterior">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/></svg>
            </button>
            <button type="button" class="pmh-btn is-play" id="pmhYtToggle" aria-label="Reproducir o pausar">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" id="pmhYtIcon"><polygon points="6 4 20 12 6 20 6 4"/></svg>
            </button>
            <button type="button" class="pmh-btn" id="pmhYtNext" aria-label="Siguiente">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>
            </button>
          </div>
          <button type="button" class="pmh-btn" id="pmhMinBtn" aria-label="Minimizar">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" id="pmhMinIcon"><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
          <button type="button" class="pmh-btn" id="pmhExpandBtn" aria-label="Abrir reproductor">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
          </button>
          <button type="button" class="pmh-btn" id="pmhCloseBtn" aria-label="Cerrar reproductor">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      </div>
      <div class="pmh-body" id="pmhBody"></div>
    `;
    document.body.appendChild(hostEl);
    attachMiniDrag(hostEl, hostEl.querySelector('#pmhDragHandle'), () => hostEl.classList.contains('is-mini'));

    hostEl.querySelector('#pmhOpenBtn')?.addEventListener('click', () => {
      if (state.embed.type) {
        state.source = state.embed.type;
        localStorage.setItem(SOURCE_KEY, state.embed.type);
      }
      state.embed.minimized = false;
      if (typeof onOpenMusicTab === 'function') onOpenMusicTab();
    });
    hostEl.querySelector('#pmhExpandBtn')?.addEventListener('click', () => {
      if (state.embed.type) {
        state.source = state.embed.type;
        localStorage.setItem(SOURCE_KEY, state.embed.type);
      }
      state.embed.minimized = false;
      if (typeof onOpenMusicTab === 'function') onOpenMusicTab();
    });
    hostEl.querySelector('#pmhMinBtn')?.addEventListener('click', () => {
      state.embed.minimized = !state.embed.minimized;
      syncHostLayout();
    });
    hostEl.querySelector('#pmhCloseBtn')?.addEventListener('click', closeEmbed);
    hostEl.querySelector('#pmhYtPrev')?.addEventListener('click', () => sendYtCommand('previousVideo'));
    hostEl.querySelector('#pmhYtNext')?.addEventListener('click', () => sendYtCommand('nextVideo'));
    hostEl.querySelector('#pmhYtToggle')?.addEventListener('click', () => {
      sendYtCommand(state.embed.ytPlaying ? 'pauseVideo' : 'playVideo');
    });

    if (!hostBound) {
      hostBound = true;
      window.addEventListener('scroll', scheduleHostSync, { passive: true });
      window.addEventListener('resize', scheduleHostSync, { passive: true });
    }
    return hostEl;
  }

  function updateHostHeaderState() {
    updateMiniPill();
    if (!hostEl) return;
    const isYt = state.embed.type === 'youtube';
    const dot = hostEl.querySelector('#pmhDot');
    const label = hostEl.querySelector('#pmhLabel');
    const ytCtrls = hostEl.querySelector('#pmhYtCtrls');
    const ytIcon = hostEl.querySelector('#pmhYtIcon');
    const minIcon = hostEl.querySelector('#pmhMinIcon');
    const minBtn = hostEl.querySelector('#pmhMinBtn');

    if (dot) dot.className = `pmh-dot ${isYt ? 'is-yt' : 'is-sp'}`;
    if (label) label.textContent = isYt ? 'YouTube' : 'Spotify';
    if (ytCtrls) ytCtrls.hidden = !isYt;
    if (ytIcon) {
      ytIcon.innerHTML = state.embed.ytPlaying
        ? '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>'
        : '<polygon points="6 4 20 12 6 20 6 4"/>';
    }
    if (minIcon) {
      minIcon.innerHTML = state.embed.minimized
        ? '<polyline points="18 15 12 9 6 15"/>'
        : '<line x1="5" y1="12" x2="19" y2="12"/>';
    }
    if (minBtn) minBtn.title = state.embed.minimized ? 'Mostrar reproductor' : 'Minimizar';
  }

  function mountEmbedIframe(type, src) {
    const el = ensureHost();
    const body = el.querySelector('#pmhBody');
    if (!body) return;
    if (state.embed.type === type && state.embed.src === src && hostIframe && body.contains(hostIframe)) {
      state.embed.active = true;
      updateHostHeaderState();
      return;
    }
    body.innerHTML = '';
    const ifr = document.createElement('iframe');
    ifr.src = src;
    ifr.width = '100%';
    ifr.height = '100%';
    ifr.style.border = '0';
    ifr.style.display = 'block';
    ifr.style.borderRadius = '12px';
    ifr.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture';
    ifr.allowFullscreen = true;
    if (type === 'youtube') {
      ifr.addEventListener('load', () => {
        try {
          ifr.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
        } catch (_) {}
      });
    }
    body.appendChild(ifr);
    hostIframe = ifr;
    state.embed.active = true;
    state.embed.type = type;
    state.embed.src = src;
    state.embed.ytPlaying = false;
    updateHostHeaderState();
  }

  function activateEmbed(type, rawUrl, pauseLocal = false) {
    const src = type === 'spotify' ? toSpotifyEmbed(rawUrl) : toYouTubeEmbed(rawUrl);
    if (!src) return;
    if (pauseLocal && state.playing) pause();
    state.embed.userActivated = true;
    mountEmbedIframe(type, src);
    syncHostLayout();
  }

  function closeEmbed() {
    state.embed.active = false;
    state.embed.type = null;
    state.embed.src = '';
    state.embed.minimized = false;
    state.embed.ytPlaying = false;
    state.embed.userActivated = false;
    if (hostEl) {
      const body = hostEl.querySelector('#pmhBody');
      if (body) body.innerHTML = '';
      hostIframe = null;
      hostEl.className = 'pmh-host is-hidden';
      hostEl.removeAttribute('style');
    }
  }

  function scheduleHostSync() {
    if (layoutRaf) return;
    layoutRaf = requestAnimationFrame(() => {
      layoutRaf = 0;
      syncHostLayout();
    });
  }

  function observeSlot(slot) {
    if (slotObserver) {
      slotObserver.disconnect();
      slotObserver = null;
    }
    if (slot && window.ResizeObserver) {
      slotObserver = new ResizeObserver(() => scheduleHostSync());
      slotObserver.observe(slot);
    }
  }

  function syncHostLayout() {
    const onMusicTab = Boolean(window.__profitOnMusicTab);
    const slot = onMusicTab ? document.getElementById('musicEmbedSlot') : null;

    // Auto-mount embed when user visits Spotify/YouTube tab with a valid URL
    if (onMusicTab && (state.source === 'spotify' || state.source === 'youtube') && slot) {
      const desiredUrl = state.source === 'spotify' ? state.spotifyUrl : state.ytUrl;
      const desiredSrc = state.source === 'spotify' ? toSpotifyEmbed(desiredUrl) : toYouTubeEmbed(desiredUrl);
      if (desiredSrc && (!state.embed.active || state.embed.type !== state.source || state.embed.src !== desiredSrc)) {
        // Don't interrupt an already-playing embed just by glancing at another source unless user clicks Cargar/playlist
        if (!state.embed.active) {
          mountEmbedIframe(state.source, desiredSrc);
        }
      }
    }

    if (!state.embed.active || !hostEl || !hostIframe) {
      if (hostEl) {
        hostEl.className = 'pmh-host is-hidden';
        hostEl.removeAttribute('style');
      }
      return;
    }

    updateHostHeaderState();

    const shouldDock = Boolean(onMusicTab && slot && state.source === state.embed.type);
    if (shouldDock) {
      const rect = slot.getBoundingClientRect();
      hostEl.className = 'pmh-host is-docked';
      hostEl.style.top = `${Math.round(rect.top)}px`;
      hostEl.style.left = `${Math.round(rect.left)}px`;
      hostEl.style.width = `${Math.round(rect.width)}px`;
      hostEl.style.height = `${Math.round(rect.height)}px`;
      observeSlot(slot);
    } else if (state.embed.userActivated) {
      observeSlot(null);
      const tbSlot = document.getElementById('topbarBrandSlot');
      if (state.embed.type === 'spotify' && tbSlot) {
        const tbRect = tbSlot.getBoundingClientRect();
        const isDesktop = window.innerWidth >= 992;
        const maxVisualW = isDesktop
          ? Math.max(200, Math.min(300, tbRect.width - 28))
          : Math.max(170, Math.min(250, tbRect.width - 28));
        const scale = Math.min(0.68, Math.max(0.54, (tbRect.height || 46) / 80));
        const visualH = 80 * scale;
        const rawW = Math.round(maxVisualW / scale);
        hostEl.className = 'pmh-host is-docked-topbar is-spotify';
        hostEl.style.top = `${Math.round(tbRect.top + (tbRect.height - visualH) / 2)}px`;
        hostEl.style.left = `${Math.round(tbRect.left)}px`;
        hostEl.style.width = `${rawW}px`;
        hostEl.style.height = '80px';
        hostEl.style.transform = `scale(${scale.toFixed(3)})`;
        hostEl.style.transformOrigin = 'top left';
        hostEl.style.right = 'auto';
        hostEl.style.bottom = 'auto';
      } else {
        hostEl.removeAttribute('style');
        hostEl.className = `pmh-host is-mini is-${state.embed.type}${state.embed.minimized ? ' is-minimized' : ''}`;
        applyClampedMiniPos(hostEl);
      }
    } else {
      observeSlot(null);
      hostEl.className = 'pmh-host is-hidden';
      hostEl.removeAttribute('style');
    }
  }

  function setSource(src) {
    state.source = src;
    state._skipViewAnim = true;
    localStorage.setItem(SOURCE_KEY, src);
    notify();
  }

  function updateMiniPill() {
    // Remove legacy floating pill — mini player now morphs cleanly inside the topbar brand slot
    const oldPill = document.getElementById('miniMusicPill');
    if (oldPill) oldPill.remove();

    const slot = document.getElementById('topbarBrandSlot');
    const inlineEl = document.getElementById('topbarInlinePlayer');
    if (!slot || !inlineEl) return;

    const localActive = state.tracks.length > 0 && state.hasPlayedLocal && state.index >= 0;
    const embedActive = state.embed.active && state.embed.userActivated;
    const showLocal = localActive && !(embedActive && !state.playing);
    const shouldShow = showLocal || embedActive;

    if (!shouldShow) {
      slot.classList.remove('has-music-playing');
      return;
    }

    if (showLocal) {
      const t = state.tracks[state.index] || { name: 'Pista' };
      const thumbHtml = t.cover
        ? `<span class="topbar-mp-thumb"><img src="${t.cover}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" onerror="this.parentElement.innerHTML=window.ProfitMusic._thumbLogoHtml();" /></span>`
        : `<span class="topbar-mp-thumb">${PROFIT_LOGO_THUMB_SVG}</span>`;
      inlineEl.innerHTML = `
        <button type="button" class="topbar-mp-open" id="tbMpOpenBtn">
          ${thumbHtml}
          <span class="topbar-mp-title">${(t.name || 'Pista').replace(/</g, '&lt;')}</span>
        </button>
        <div class="topbar-mp-controls">
          <button type="button" class="topbar-mp-ctrl" id="tbMpPrevBtn" aria-label="Anterior">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/></svg>
          </button>
          <button type="button" class="topbar-mp-ctrl is-play" id="tbMpToggleBtn" aria-label="${state.playing ? 'Pausar' : 'Reproducir'}">
            ${state.playing
              ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>'
              : '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" style="margin-left:1.5px;"><polygon points="6 4 20 12 6 20 6 4"/></svg>'}
          </button>
          <button type="button" class="topbar-mp-ctrl" id="tbMpNextBtn" aria-label="Siguiente">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>
          </button>
        </div>
        <button type="button" class="topbar-mp-ctrl is-close" id="tbMpCloseBtn" aria-label="Detener">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      `;
      inlineEl.querySelector('#tbMpOpenBtn')?.addEventListener('click', () => {
        state.source = 'local';
        localStorage.setItem(SOURCE_KEY, 'local');
        if (typeof onOpenMusicTab === 'function') onOpenMusicTab();
      });
      inlineEl.querySelector('#tbMpPrevBtn')?.addEventListener('click', (e) => { e.stopPropagation(); prev(); });
      inlineEl.querySelector('#tbMpToggleBtn')?.addEventListener('click', (e) => { e.stopPropagation(); togglePlay(); });
      inlineEl.querySelector('#tbMpNextBtn')?.addEventListener('click', (e) => { e.stopPropagation(); next(); });
      inlineEl.querySelector('#tbMpCloseBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        pause();
        state.hasPlayedLocal = false;
        state.index = -1;
        updateMiniPill();
      });
    } else {
      const label = state.embed.type === 'spotify' ? 'Spotify' : 'YouTube Music';
      const isYt = state.embed.type === 'youtube';
      const isSp = state.embed.type === 'spotify';
      const onMusicTab = Boolean(window.__profitOnMusicTab && state.source === state.embed.type);
      if (isSp && !onMusicTab) {
        // When Spotify iframe is docked inside the topbar, keep only the close button visible
        inlineEl.innerHTML = `
          <div style="flex:1 1 auto;"></div>
          <button type="button" class="topbar-mp-ctrl is-close" id="tbMpCloseBtn" aria-label="Detener Spotify">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        `;
        inlineEl.querySelector('#tbMpCloseBtn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          closeEmbed();
          updateMiniPill();
        });
        if (inlineEl.dataset.swipeBound !== '1') {
      inlineEl.dataset.swipeBound = '1';
      let sx = 0, sy = 0, dx = 0, t0 = 0, dragging = false, horiz = false, swiped = false;
      const onStart = (ev) => {
        if (!slot.classList.contains('has-music-playing')) return;
        const pt = ev.touches ? ev.touches[0] : ev;
        if (!pt) return;
        sx = pt.clientX;
        sy = pt.clientY;
        dx = 0;
        t0 = Date.now();
        dragging = true;
        horiz = false;
        swiped = false;
      };
      const onMove = (ev) => {
        if (!dragging) return;
        const pt = ev.touches ? ev.touches[0] : ev;
        if (!pt) return;
        const curDx = pt.clientX - sx;
        const curDy = pt.clientY - sy;
        if (!horiz) {
          if (Math.abs(curDx) < 10 && Math.abs(curDy) < 10) return;
          if (Math.abs(curDy) > Math.abs(curDx)) { dragging = false; return; }
          horiz = true;
        }
        if (curDx < 0) {
          dx = curDx;
          const op = Math.max(0.15, 1 + dx / 180);
          inlineEl.style.transition = 'none';
          inlineEl.style.transform = `translate3d(${dx}px, 0, 0)`;
          inlineEl.style.opacity = String(op);
          if (ev.cancelable) ev.preventDefault();
        }
      };
      const onEnd = () => {
        if (!dragging) return;
        dragging = false;
        const elapsed = Date.now() - t0;
        const shouldDismiss = dx < -38 || (dx < -22 && elapsed < 280);
        if (shouldDismiss) {
          swiped = true;
          inlineEl.style.transition = 'transform 170ms cubic-bezier(0.4, 0, 1, 1), opacity 150ms ease';
          inlineEl.style.transform = 'translate3d(-115%, 0, 0) scale(0.96)';
          inlineEl.style.opacity = '0';
          setTimeout(() => {
            try {
              if (state.hasPlayedLocal || state.playing) {
                pause();
                state.hasPlayedLocal = false;
                state.index = -1;
              }
              if (state.embed && state.embed.active) {
                closeEmbed();
              }
            } catch (_) {}
            swiped = false;
            updateMiniPill();
            inlineEl.style.transition = '';
            inlineEl.style.transform = '';
            inlineEl.style.opacity = '';
          }, 175);
        } else if (dx !== 0) {
          inlineEl.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease';
          inlineEl.style.transform = '';
          inlineEl.style.opacity = '';
          setTimeout(() => { inlineEl.style.transition = ''; }, 210);
        }
        dx = 0;
      };
      inlineEl.addEventListener('touchstart', onStart, { passive: true });
      inlineEl.addEventListener('touchmove', onMove, { passive: false });
      inlineEl.addEventListener('touchend', onEnd, { passive: true });
      inlineEl.addEventListener('touchcancel', onEnd, { passive: true });
      inlineEl.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') onStart(e); });
      window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') onMove(e); });
      window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') onEnd(); });
      inlineEl.addEventListener('click', (e) => {
        if (swiped) { e.preventDefault(); e.stopPropagation(); swiped = false; }
      }, true);
    }

    slot.classList.add('has-music-playing');
        return;
      }
      inlineEl.innerHTML = `
        <button type="button" class="topbar-mp-open" id="tbMpOpenBtn">
          <span class="topbar-mp-thumb"><span class="status-dot ${isYt && !state.embed.ytPlaying ? '' : 'dot-accent'}" style="${isYt && !state.embed.ytPlaying ? 'background:var(--text-muted);' : ''}"></span></span>
          <span class="topbar-mp-title">${label}</span>
        </button>
        <div class="topbar-mp-controls">
          ${isYt ? `
            <button type="button" class="topbar-mp-ctrl is-play" id="tbMpYtToggleBtn" aria-label="${state.embed.ytPlaying ? 'Pausar' : 'Reproducir'}">
              ${state.embed.ytPlaying
                ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>'
                : '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" style="margin-left:1.5px;"><polygon points="6 4 20 12 6 20 6 4"/></svg>'}
            </button>
          ` : ''}
        </div>
        <button type="button" class="topbar-mp-ctrl is-close" id="tbMpCloseBtn" aria-label="Detener">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      `;
      inlineEl.querySelector('#tbMpOpenBtn')?.addEventListener('click', () => {
        state.source = state.embed.type || 'spotify';
        localStorage.setItem(SOURCE_KEY, state.source);
        if (typeof onOpenMusicTab === 'function') onOpenMusicTab();
      });
      inlineEl.querySelector('#tbMpYtToggleBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        sendYtCommand(state.embed.ytPlaying ? 'pauseVideo' : 'playVideo');
        updateMiniPill();
      });
      inlineEl.querySelector('#tbMpCloseBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeEmbed();
        updateMiniPill();
      });
    }

    if (inlineEl.dataset.swipeBound !== '1') {
      inlineEl.dataset.swipeBound = '1';
      let sx = 0, sy = 0, dx = 0, t0 = 0, dragging = false, horiz = false, swiped = false;
      const onStart = (ev) => {
        if (!slot.classList.contains('has-music-playing')) return;
        const pt = ev.touches ? ev.touches[0] : ev;
        if (!pt) return;
        sx = pt.clientX;
        sy = pt.clientY;
        dx = 0;
        t0 = Date.now();
        dragging = true;
        horiz = false;
        swiped = false;
      };
      const onMove = (ev) => {
        if (!dragging) return;
        const pt = ev.touches ? ev.touches[0] : ev;
        if (!pt) return;
        const curDx = pt.clientX - sx;
        const curDy = pt.clientY - sy;
        if (!horiz) {
          if (Math.abs(curDx) < 10 && Math.abs(curDy) < 10) return;
          if (Math.abs(curDy) > Math.abs(curDx)) { dragging = false; return; }
          horiz = true;
        }
        if (curDx < 0) {
          dx = curDx;
          const op = Math.max(0.15, 1 + dx / 180);
          inlineEl.style.transition = 'none';
          inlineEl.style.transform = `translate3d(${dx}px, 0, 0)`;
          inlineEl.style.opacity = String(op);
          if (ev.cancelable) ev.preventDefault();
        }
      };
      const onEnd = () => {
        if (!dragging) return;
        dragging = false;
        const elapsed = Date.now() - t0;
        const shouldDismiss = dx < -38 || (dx < -22 && elapsed < 280);
        if (shouldDismiss) {
          swiped = true;
          inlineEl.style.transition = 'transform 170ms cubic-bezier(0.4, 0, 1, 1), opacity 150ms ease';
          inlineEl.style.transform = 'translate3d(-115%, 0, 0) scale(0.96)';
          inlineEl.style.opacity = '0';
          setTimeout(() => {
            try {
              if (state.hasPlayedLocal || state.playing) {
                pause();
                state.hasPlayedLocal = false;
                state.index = -1;
              }
              if (state.embed && state.embed.active) {
                closeEmbed();
              }
            } catch (_) {}
            swiped = false;
            updateMiniPill();
            inlineEl.style.transition = '';
            inlineEl.style.transform = '';
            inlineEl.style.opacity = '';
          }, 175);
        } else if (dx !== 0) {
          inlineEl.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease';
          inlineEl.style.transform = '';
          inlineEl.style.opacity = '';
          setTimeout(() => { inlineEl.style.transition = ''; }, 210);
        }
        dx = 0;
      };
      inlineEl.addEventListener('touchstart', onStart, { passive: true });
      inlineEl.addEventListener('touchmove', onMove, { passive: false });
      inlineEl.addEventListener('touchend', onEnd, { passive: true });
      inlineEl.addEventListener('touchcancel', onEnd, { passive: true });
      inlineEl.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') onStart(e); });
      window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') onMove(e); });
      window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') onEnd(); });
      inlineEl.addEventListener('click', (e) => {
        if (swiped) { e.preventDefault(); e.stopPropagation(); swiped = false; }
      }, true);
    }

    slot.classList.add('has-music-playing');
  }

  function _unusedLegacyMiniPill() {
    let pill = document.getElementById('miniMusicPill');
    const shouldShow =
      state.tracks.length > 0 &&
      state.hasPlayedLocal &&
      !window.__profitOnMusicTab &&
      !(state.embed.active && state.embed.userActivated && !state.playing);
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
      <span class="pmh-grip" aria-hidden="true" style="cursor:grab;margin-right:-2px;">
        <svg viewBox="0 0 12 12" width="11" height="11" fill="currentColor">
          <circle cx="3" cy="2.5" r="1.1"/><circle cx="8" cy="2.5" r="1.1"/>
          <circle cx="3" cy="6" r="1.1"/><circle cx="8" cy="6" r="1.1"/>
          <circle cx="3" cy="9.5" r="1.1"/><circle cx="8" cy="9.5" r="1.1"/>
        </svg>
      </span>
      <button type="button" class="mini-music-open" id="miniMusicOpenBtn">
        ${
          t.cover
            ? `<img src="${t.cover}" alt="" style="width:26px;height:26px;border-radius:7px;object-fit:cover;flex-shrink:0;" />`
            : `<span class="status-dot ${state.playing ? 'dot-accent' : ''}" style="${state.playing ? '' : 'background:var(--text-muted);'}"></span>`
        }
        <span class="text-truncate fw-medium" style="max-width:130px;font-size:12.5px;">${t.name.replace(/</g, '&lt;')}</span>
      </button>
      <div class="d-flex align-items-center gap-1 flex-shrink-0" data-no-drag>
        <button type="button" class="mini-music-ctrl" id="miniMusicPrevBtn" aria-label="Anterior">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/></svg>
        </button>
        <button type="button" class="mini-music-ctrl is-play" id="miniMusicToggleBtn" aria-label="${state.playing ? 'Pausar' : 'Reproducir'}">
          ${state.playing
            ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>'
            : '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>'}
        </button>
        <button type="button" class="mini-music-ctrl" id="miniMusicNextBtn" aria-label="Siguiente">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>
        </button>
        <button type="button" class="mini-music-ctrl" id="miniMusicCloseBtn" aria-label="Cerrar">
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    `;
    pill.querySelector('#miniMusicOpenBtn')?.addEventListener('click', (e) => {
      if (pill.dataset.justDragged === '1') { e.preventDefault(); return; }
      state.source = 'local';
      localStorage.setItem(SOURCE_KEY, 'local');
      if (typeof onOpenMusicTab === 'function') onOpenMusicTab();
    });
    pill.querySelector('#miniMusicPrevBtn')?.addEventListener('click', (e) => { e.stopPropagation(); prev(); });
    pill.querySelector('#miniMusicToggleBtn')?.addEventListener('click', (e) => { e.stopPropagation(); togglePlay(); });
    pill.querySelector('#miniMusicNextBtn')?.addEventListener('click', (e) => { e.stopPropagation(); next(); });
    pill.querySelector('#miniMusicCloseBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      pause();
      state.hasPlayedLocal = false;
      state.index = -1;
      updateMiniPill();
    });
    attachMiniDrag(pill, pill, () => true);
    applyClampedMiniPos(pill);
  }

  const PROFIT_LOGO_THUMB_SVG = `<svg viewBox="28 50 136 96" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:22px;height:16px;"><path d="M32 132 L66 94 L83 94 L95 72 L106 86 L160 54 L144 76 L104 100 L95 90 L86 105 L69 105 L46 132 Z" fill="var(--accent)"/><path d="M52 136 L72 113 L89 113 L99 127 L116 99 L146 82 L134 99 L119 107 L113 117 L133 105 L122 120 L108 128 L98 143 L86 125 L75 125 L65 136 Z" fill="currentColor"/></svg>`;

  const importStatus = { active: false, label: '', done: false, timer: 0 };

  function renderImportBarHtml() {
    if (!importStatus.active && !importStatus.done) return '';
    return `<div class="music-import-bar ${importStatus.done ? 'is-done' : ''}" id="musicImportBar">
      ${importStatus.done ? `<i data-lucide="check-circle-2" style="width:15px;height:15px;color:#22c55e;flex-shrink:0;"></i>` : `<span class="music-spin" aria-hidden="true"></span>`}
      <span>${importStatus.label.replace(/</g, '&lt;')}</span>
    </div>`;
  }

  function updateImportBarDom() {
    const slot = document.getElementById('musicImportSlot');
    if (!slot) return;
    slot.innerHTML = renderImportBarHtml();
    if (window.lucide && importStatus.done) window.lucide.createIcons();
  }

  function setImportStatus(active, label, done = false) {
    if (importStatus.timer) { clearTimeout(importStatus.timer); importStatus.timer = 0; }
    importStatus.active = !!active;
    importStatus.label = label || '';
    importStatus.done = !!done;
    updateImportBarDom();
    if (done) {
      importStatus.timer = setTimeout(() => {
        importStatus.done = false;
        importStatus.active = false;
        importStatus.label = '';
        updateImportBarDom();
      }, 3200);
    }
  }

  const ART_CACHE_KEY = 'profit_art_cache_v1';
  let artLookupQueue = [];
  let artLookupBusy = false;

  function loadArtCache() {
    try { return JSON.parse(localStorage.getItem(ART_CACHE_KEY) || '{}') || {}; } catch (_) { return {}; }
  }
  function saveArtCache(cache) {
    try { localStorage.setItem(ART_CACHE_KEY, JSON.stringify(cache)); } catch (_) {}
  }
  function hasRealCover(url) {
    return !!(url && (url.startsWith('data:image/') || url.startsWith('blob:') || url.startsWith('https://is') || url.includes('mzstatic.com')));
  }
  function applyTrackCoverDom(idx, coverUrl) {
    if (!coverUrl) return;
    if (idx === state.index) updateNowPlayingInPlace();
    const row = document.querySelector(`[data-music-idx="${idx}"]`);
    if (row) {
      const img = row.querySelector('img');
      if (img) {
        img.src = coverUrl;
        img.style.display = 'block';
        if (img.nextElementSibling) img.nextElementSibling.style.display = 'none';
      }
    }
  }
  function scheduleMissingOnlineArt() {
    const cache = loadArtCache();
    let queued = false;
    state.tracks.forEach((t, idx) => {
      if (hasRealCover(t.cover)) return;
      const artist = (t.artist && t.artist !== 'Archivo local' && t.artist !== 'Carpeta local') ? t.artist : '';
      const key = `${artist}|${t.name}`.toLowerCase().trim();
      if (!key || key === '|') return;
      if (Object.prototype.hasOwnProperty.call(cache, key)) {
        if (cache[key]) {
          t.cover = cache[key];
          nativeCoverMap[t.url] = cache[key];
          applyTrackCoverDom(idx, cache[key]);
        }
        return;
      }
      if (!artLookupQueue.includes(idx)) {
        artLookupQueue.push(idx);
        queued = true;
      }
    });
    if (queued && !artLookupBusy) pumpOnlineArtQueue();
  }
  async function pumpOnlineArtQueue() {
    if (artLookupBusy || !artLookupQueue.length) return;
    artLookupBusy = true;
    const cache = loadArtCache();
    while (artLookupQueue.length) {
      const idx = artLookupQueue.shift();
      const t = state.tracks[idx];
      if (!t || hasRealCover(t.cover)) continue;
      const artist = (t.artist && t.artist !== 'Archivo local' && t.artist !== 'Carpeta local') ? t.artist : '';
      const term = `${artist} ${t.name}`.trim();
      const key = `${artist}|${t.name}`.toLowerCase().trim();
      if (!term || Object.prototype.hasOwnProperty.call(cache, key)) continue;
      try {
        const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=1`);
        if (res.ok) {
          const data = await res.json();
          const hit = data?.results?.[0]?.artworkUrl100;
          if (hit) {
            const hi = hit.replace('100x100bb', '300x300bb');
            cache[key] = hi;
            saveArtCache(cache);
            if (state.tracks[idx] && state.tracks[idx].url === t.url && !hasRealCover(state.tracks[idx].cover)) {
              state.tracks[idx].cover = hi;
              nativeCoverMap[t.url] = hi;
              applyTrackCoverDom(idx, hi);
            }
          } else {
            cache[key] = '';
            saveArtCache(cache);
          }
        }
      } catch (_) {
        // Offline or blocked — leave PROFIT logo fallback gracefully
      }
      await new Promise((r) => setTimeout(r, 260));
    }
    artLookupBusy = false;
  }

  function buildQueueItemsHtml() {
    if (!state.tracks.length) {
      return '<div class="text-muted-c text-center py-5">Pulsa <strong>Música</strong> para cargar tu carpeta de canciones.</div>';
    }
    const q = (state.searchQuery || '').trim().toLowerCase();
    const matches = state.tracks
      .map((t, idx) => ({ t, idx }))
      .filter(({ t }) => !q || `${t.name} ${t.artist || ''}`.toLowerCase().includes(q));
    if (!matches.length) {
      return '<div class="text-muted-c text-center py-5">No se encontraron canciones para esa búsqueda.</div>';
    }
    return matches
      .map(
        ({ t, idx }) => `
      <button type="button" class="glass-subcard music-queue-item p-2 px-3 border-0 w-100 text-start d-flex align-items-center justify-content-between gap-2" style="cursor:pointer;color:var(--text-primary);flex-shrink:0;${idx === state.index ? 'background:var(--accent-soft);border:1px solid var(--accent-border)!important;' : ''}" data-music-idx="${idx}">
        <div class="d-flex align-items-center gap-2 min-w-0">
          ${
            t.cover
              ? `<img src="${t.cover}" alt="" loading="lazy" style="width:36px;height:36px;border-radius:8px;object-fit:cover;flex-shrink:0;" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';" /><span class="align-items-center justify-content-center" style="display:none;width:36px;height:36px;border-radius:8px;background:var(--glass-raised);flex-shrink:0;">${PROFIT_LOGO_THUMB_SVG}</span>`
              : `<span class="d-inline-flex align-items-center justify-content-center" style="width:36px;height:36px;border-radius:8px;background:var(--glass-raised);flex-shrink:0;">${PROFIT_LOGO_THUMB_SVG}</span>`
          }
          <div class="min-w-0">
            <div class="fw-medium text-truncate" style="font-size:13.5px;">${t.name.replace(/</g, '&lt;')}</div>
            <div class="text-muted-c text-truncate" style="font-size:11.5px;">${(t.artist || '').replace(/</g, '&lt;')}</div>
          </div>
        </div>
        <span class="quiet-chip flex-shrink-0 ${idx === state.index ? 'quiet-chip-accent' : ''}" style="font-size:11px;">${idx === state.index && state.playing ? 'Sonando' : 'Reproducir'}</span>
      </button>
    `
      )
      .join('');
  }

  function bindQueueItemClicks(root) {
    (root || document).querySelectorAll('[data-music-idx]').forEach((btn) => {
      btn.addEventListener('click', () => loadTrack(Number(btn.dataset.musicIdx), true));
    });
  }

  function renderView() {
    const curTrack = state.tracks[state.index] || null;
    const spEmbed = toSpotifyEmbed(state.spotifyUrl);
    const ytEmbed = toYouTubeEmbed(state.ytUrl);
    const skipAnim = Boolean(state._skipViewAnim);
    state._skipViewAnim = false;

    return `
      <div class="${skipAnim ? '' : 'view-enter music-view-enter'}">
        <div class="hero-glass-banner hb-music mb-4">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <h1 class="page-title">Música</h1>
              <p class="page-subtitle mb-0">Tu música para entrenar sin interrupciones</p>
            </div>
            <div class="ios-segmented ios-segmented-3" id="musicSourceSeg" data-pos="${state.source === 'spotify' ? '1' : state.source === 'youtube' ? '2' : '0'}" style="min-width:270px;height:38px;">
              <span class="ios-seg-thumb"></span>
              <button type="button" class="ios-seg-btn ${state.source === 'local' ? 'active' : ''}" data-music-src="local">Local</button>
              <button type="button" class="ios-seg-btn ${state.source === 'spotify' ? 'active' : ''}" data-music-src="spotify">Spotify</button>
              <button type="button" class="ios-seg-btn ${state.source === 'youtube' ? 'active' : ''}" data-music-src="youtube">YouTube</button>
            </div>
          </div>
        </div>

        <div class="${skipAnim ? 'music-pane-in' : ''}">
        ${
          state.source === 'local'
            ? `
          <div class="row g-3">
            <div class="col-lg-5">
              <div class="glass-card p-4 h-100 d-flex flex-column align-items-center text-center justify-content-between gap-3">
                <div class="music-art-tile ${state.playing ? 'is-playing' : ''}" id="musicArtTile" style="overflow:hidden;">
                  ${
                    curTrack && curTrack.cover
                      ? `<img src="${curTrack.cover}" alt="${curTrack.name.replace(/"/g, '&quot;')}" style="width:100%;height:100%;object-fit:cover;display:block;" onerror="this.parentElement.innerHTML=window.ProfitMusic._heroLogoHtml();" />`
                      : PROFIT_LOGO_HERO_SVG
                  }
                </div>

                <div class="w-100 min-w-0">
                  <div class="fw-medium text-truncate" id="musicTrackTitle" style="font-size:18px;">${curTrack ? curTrack.name.replace(/</g, '&lt;') : 'Elige tu música'}</div>
                  <div class="text-muted-c text-truncate" id="musicTrackArtist" style="font-size:12.5px;">${curTrack ? curTrack.artist.replace(/</g, '&lt;') : 'Añade canciones para empezar'}</div>
                </div>

                <div class="w-100">
                  <input type="range" id="musicSeekBar" min="0" max="100" step="0.1" value="0" class="w-100 music-range mb-1" />
                  <div class="d-flex justify-content-between font-mono-num text-muted-c" style="font-size:11px;">
                    <span id="musicCurTime">${fmtTime(audio.currentTime)}</span>
                    <span id="musicDurTime">${fmtTime(audio.duration)}</span>
                  </div>
                </div>

                <div class="d-flex align-items-center justify-content-center gap-3">
                  <button type="button" class="music-icon-btn ${state.shuffle ? 'is-active' : ''}" id="musicShuffleBtn" aria-label="Aleatorio">
                    <i data-lucide="shuffle" style="width:18px;height:18px;"></i>
                  </button>
                  <button type="button" class="music-icon-btn" id="musicPrevBtn" aria-label="Anterior">
                    <i data-lucide="skip-back" style="width:20px;height:20px;"></i>
                  </button>
                  <button type="button" class="music-play-btn" id="musicToggleBtn" aria-label="${state.playing ? 'Pausar' : 'Reproducir'}">
                    <i data-lucide="${state.playing ? 'pause' : 'play'}" style="width:22px;height:22px;${state.playing ? '' : 'margin-left:2px;'}"></i>
                  </button>
                  <button type="button" class="music-icon-btn" id="musicNextBtn" aria-label="Siguiente">
                    <i data-lucide="skip-forward" style="width:20px;height:20px;"></i>
                  </button>
                  <button type="button" class="music-icon-btn ${state.loopMode !== 'off' ? 'is-active' : ''}" id="musicLoopBtn" aria-label="${state.loopMode === 'one' ? 'Repetir 1 canción' : state.loopMode === 'all' ? 'Repetir toda la lista' : 'Repetir'}">
                    ${state.loopMode === 'one'
                      ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/></svg>'
                      : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>'}
                  </button>
                </div>

                <div class="d-flex align-items-center gap-2 w-100 pt-2 border-top" style="border-color:var(--glass-border)!important;">
                  <i data-lucide="volume-2" style="width:16px;height:16px;color:var(--text-muted);flex-shrink:0;"></i>
                  <input type="range" id="musicVolBar" min="0" max="1" step="0.05" value="${state.volume}" class="flex-grow-1 music-range" />
                  <button type="button" id="musicPickBtn" class="btn-glass-secondary px-3 flex-shrink-0" style="height:32px;font-size:12px;cursor:pointer;">
                    <i data-lucide="folder-plus" style="width:14px;height:14px;"></i>Música
                  </button>
                  <input type="file" id="musicFolderInput" webkitdirectory directory multiple class="d-none" />
                </div>
              </div>
            </div>

            <div class="col-lg-7">
              <div class="glass-card p-3 p-md-4 h-100 d-flex flex-column">
                <div class="d-flex align-items-center justify-content-between mb-2">
                  <h2 class="fs-6 fw-medium m-0">Cola de reproducción</h2>
                  <div class="d-flex align-items-center gap-2">
                    <span class="font-mono-num text-muted-c" id="musicQueueCount" style="font-size:12px;">${state.tracks.length} ${state.tracks.length === 1 ? 'pista' : 'pistas'}</span>
                    ${state.tracks.length ? `<button type="button" class="btn border-0 p-1 text-muted-c" id="musicClearBtn" aria-label="Vaciar lista" style="background:transparent;line-height:0;"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>` : ''}
                  </div>
                </div>
                <div class="position-relative mb-3">
                  <i data-lucide="search" style="width:14px;height:14px;position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--text-muted);pointer-events:none;"></i>
                  <input type="search" id="musicSearchInput" class="form-control form-control-glass" style="padding-left:34px;padding-right:34px;height:36px;font-size:13px;" placeholder="Buscar canción o artista..." value="${(state.searchQuery || '').replace(/"/g, '&quot;')}" autocomplete="off" />
                  <button type="button" id="musicSearchClear" class="btn border-0 p-0 ${state.searchQuery ? '' : 'd-none'}" aria-label="Limpiar búsqueda" style="position:absolute;right:10px;top:50%;transform:translateY(-50%);color:var(--text-muted);background:transparent;">
                    <i data-lucide="x" style="width:14px;height:14px;"></i>
                  </button>
                </div>
                <div id="musicImportSlot">${renderImportBarHtml()}</div>
                <div class="music-queue-list" id="musicQueueList">
                  ${buildQueueItemsHtml()}
                </div>
              </div>
            </div>
          </div>
        `
            : state.source === 'spotify'
              ? `
          <div class="row g-3">
            <div class="col-lg-7">
              <div class="glass-card p-3 p-md-4 h-100 d-flex flex-column gap-3">
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-2 border-bottom" style="border-color:var(--glass-border)!important;">
                  ${
                    getSpotifyToken()
                      ? `
                    <div class="d-flex align-items-center gap-2">
                      <span class="status-dot dot-positive"></span>
                      <span class="fw-medium" style="font-size:13px;">Conectado${state.spotifyUser?.display_name ? ` · ${state.spotifyUser.display_name.replace(/</g, '&lt;')}` : ''}</span>
                    </div>
                    <button type="button" class="btn-glass-secondary px-3" style="height:30px;font-size:12px;" id="spotifyLogoutBtn">Desconectar</button>
                  `
                      : `
                    <div class="text-secondary-c" style="font-size:13px;">Conecta tu cuenta o elige una playlist de entrenamiento</div>
                    <button type="button" class="btn-glass-accent px-3" style="height:32px;font-size:12px;" id="spotifyLoginBtn">Iniciar sesión con Spotify</button>
                  `
                  }
                </div>

                <form id="spotifySearchForm" class="d-flex align-items-center gap-2 m-0">
                  <div class="position-relative flex-grow-1">
                    <i data-lucide="search" style="width:15px;height:15px;position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--text-muted);pointer-events:none;"></i>
                    <input type="text" id="spotifyUrlInput" class="form-control form-control-glass" style="padding-left:36px;height:38px;font-size:13.5px;" placeholder="Buscar playlist o pegar enlace de Spotify..." value="${(state.spotifySearchQuery || '').replace(/"/g, '&quot;')}" autocomplete="off" />
                  </div>
                  <button type="submit" class="btn-glass-accent px-3 flex-shrink-0" style="height:38px;" id="spotifyLoadBtn">Cargar</button>
                </form>

                <div class="d-flex flex-wrap align-items-center gap-2">
                  ${SPOTIFY_CURATED.slice(0, 6)
                    .map((pl) => `<button type="button" class="quiet-chip border-0 ${state.spotifyUrl === pl.url ? 'quiet-chip-accent' : ''}" style="cursor:pointer;font-size:11.5px;" data-sp-pl="${pl.url}">${pl.name}</button>`)
                    .join('')}
                </div>

                ${
                  spEmbed
                    ? `<div id="musicEmbedSlot" class="music-embed-slot" style="height:352px;"></div>`
                    : '<div class="text-muted-c text-center py-5">Elige una playlist o pega un enlace válido de open.spotify.com</div>'
                }
              </div>
            </div>

            <div class="col-lg-5">
              <div class="glass-card p-3 p-md-4 h-100 d-flex flex-column">
                <div class="d-flex align-items-center justify-content-between gap-2 mb-3">
                  <h2 class="fs-6 fw-medium m-0">Playlists</h2>
                  <span class="font-mono-num text-muted-c flex-shrink-0" style="font-size:12px;">${state.spotifyPlaylists.length + SPOTIFY_CURATED.length} listas</span>
                </div>
                <div class="music-queue-list" style="max-height:430px;">
                  ${(() => {
                    const q = (state.spotifySearchQuery || '').trim().toLowerCase();
                    const personal = (state.spotifyPlaylists || []).map((pl) => ({
                      name: pl.name || 'Playlist',
                      desc: 'Tu biblioteca',
                      url: pl.external_urls?.spotify || ''
                    })).filter((p) => p.url);
                    const all = [...personal, ...SPOTIFY_CURATED].filter((p) => !q || `${p.name} ${p.desc}`.toLowerCase().includes(q));
                    if (!all.length) return '<div class="text-muted-c text-center py-5">Sin resultados. Pega un enlace directo de Spotify arriba.</div>';
                    return all
                      .map((pl) => {
                        const active = state.spotifyUrl === pl.url;
                        return `
                        <button type="button" class="glass-subcard music-queue-item p-2 px-3 border-0 w-100 text-start d-flex align-items-center justify-content-between gap-2" style="cursor:pointer;color:var(--text-primary);${active ? 'background:var(--accent-soft);border:1px solid var(--accent-border)!important;' : ''}" data-sp-pl="${pl.url}">
                          <div class="min-w-0">
                            <div class="fw-medium text-truncate" style="font-size:13.5px;">${pl.name.replace(/</g, '&lt;')}</div>
                            <div class="text-muted-c text-truncate" style="font-size:11.5px;">${pl.desc.replace(/</g, '&lt;')}</div>
                          </div>
                          <span class="quiet-chip flex-shrink-0 ${active ? 'quiet-chip-accent' : ''}" style="font-size:11px;">${active ? 'Activa' : 'Play'}</span>
                        </button>`;
                      })
                      .join('');
                  })()}
                </div>
              </div>
            </div>
          </div>
        `
              : `
          <div class="row g-3">
            <div class="col-lg-7">
              <div class="glass-card p-3 p-md-4 h-100 d-flex flex-column gap-3">
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-2 border-bottom" style="border-color:var(--glass-border)!important;">
                  ${
                    getGoogleYtToken()
                      ? `
                    <div class="d-flex align-items-center gap-2">
                      <span class="status-dot dot-positive"></span>
                      <span class="fw-medium" style="font-size:13px;">Conectado · ${state.ytPlaylists.length} ${state.ytPlaylists.length === 1 ? 'lista' : 'listas'}</span>
                    </div>
                    <button type="button" class="btn-glass-secondary px-3" style="height:30px;font-size:12px;" id="ytLogoutBtn">Desconectar</button>
                  `
                      : `
                    <div class="text-secondary-c" style="font-size:13px;">Conecta Google para buscar canciones y cargar tus listas</div>
                    <button type="button" class="btn-glass-accent px-3" style="height:32px;font-size:12px;" id="ytLoginBtn">Iniciar sesión con Google</button>
                  `
                  }
                </div>

                <form id="ytSearchForm" class="d-flex align-items-center gap-2 m-0">
                  <div class="position-relative flex-grow-1">
                    <i data-lucide="search" style="width:15px;height:15px;position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--text-muted);pointer-events:none;"></i>
                    <input type="text" id="ytUrlInput" class="form-control form-control-glass" style="padding-left:36px;height:38px;font-size:13.5px;" placeholder="Buscar canción, artista o pegar enlace..." value="${(state.ytSearchQuery || '').replace(/"/g, '&quot;')}" autocomplete="off" />
                  </div>
                  <button type="submit" class="btn-glass-accent px-3 flex-shrink-0" style="height:38px;" id="ytLoadBtn">${state.ytLoading ? 'Buscando...' : 'Buscar'}</button>
                </form>

                <div class="d-flex flex-wrap align-items-center gap-2">
                  ${state.ytPlaylists
                    .slice(0, 8)
                    .map((pl) => `<button type="button" class="quiet-chip border-0 ${state.ytActivePlaylist === pl.id ? 'quiet-chip-accent' : ''}" style="cursor:pointer;font-size:11.5px;" data-yt-pl="${pl.id}">${((pl.snippet && pl.snippet.title) || 'Playlist').replace(/</g, '&lt;')}</button>`)
                    .join('')}
                  ${['Gym Phonk', 'Workout Rock', 'Reggaetón Gym', 'Hip Hop Training', 'Lo-fi']
                    .map((mood) => `<button type="button" class="quiet-chip border-0" style="cursor:pointer;font-size:11.5px;opacity:0.85;" data-yt-mood="${mood}">${mood}</button>`)
                    .join('')}
                </div>

                ${state.ytMsg ? `<div class="text-muted-c" style="font-size:12.5px;">${state.ytMsg.replace(/</g, '&lt;')}</div>` : ''}

                ${
                  ytEmbed
                    ? `<div id="musicEmbedSlot" class="music-embed-slot" style="height:320px;"></div>`
                    : '<div class="text-muted-c text-center py-5">Busca una canción o pega un enlace de YouTube</div>'
                }
              </div>
            </div>

            <div class="col-lg-5">
              <div class="glass-card p-3 p-md-4 h-100 d-flex flex-column">
                <div class="d-flex align-items-center justify-content-between gap-2 mb-3">
                  <h2 class="fs-6 fw-medium m-0 text-truncate">${(state.ytQueueTitle || 'Lista de reproducción').replace(/</g, '&lt;')}</h2>
                  <span class="font-mono-num text-muted-c flex-shrink-0" style="font-size:12px;">${state.ytItems.length} ${state.ytItems.length === 1 ? 'pista' : 'pistas'}</span>
                </div>
                <div class="music-queue-list" style="max-height:420px;">
                  ${
                    state.ytLoading
                      ? '<div class="text-muted-c text-center py-5">Buscando canciones...</div>'
                      : state.ytItems.length
                        ? state.ytItems
                            .map((it) => {
                              const isCurrent = state.ytUrl.includes(it.videoId);
                              return `
                            <button type="button" class="glass-subcard music-queue-item p-2 px-2 border-0 w-100 text-start d-flex align-items-center justify-content-between gap-2" style="cursor:pointer;color:var(--text-primary);${isCurrent ? 'background:var(--accent-soft);border:1px solid var(--accent-border)!important;' : ''}" data-yt-vid="${it.videoId}">
                              <div class="d-flex align-items-center gap-2 min-w-0">
                                ${it.thumb ? `<img src="${it.thumb}" alt="" style="width:44px;height:33px;border-radius:7px;object-fit:cover;flex-shrink:0;" />` : ''}
                                <div class="min-w-0">
                                  <div class="fw-medium text-truncate" style="font-size:13px;">${it.title.replace(/</g, '&lt;')}</div>
                                  <div class="text-muted-c text-truncate" style="font-size:11px;">${it.author.replace(/</g, '&lt;')}</div>
                                </div>
                              </div>
                              <span class="quiet-chip flex-shrink-0 ${isCurrent ? 'quiet-chip-accent' : ''}" style="font-size:11px;">${isCurrent ? 'Activa' : 'Play'}</span>
                            </button>
                          `;
                            })
                            .join('')
                        : '<div class="text-muted-c text-center py-5">Escribe un artista o canción en el buscador, o elige una de tus listas para ver tus pistas aquí.</div>'
                  }
                </div>
              </div>
            </div>
          </div>
        `
        }
        </div>
        <footer class="profit-signature" aria-label="Créditos">Desarrollado por <span class="profit-signature-name">Tayron Salinas</span></footer>
      </div>
    `;
  }

  function bindView(refreshFn) {
    uiCallback = refreshFn;

    let srcSwitchTimer = 0;
    document.querySelectorAll('[data-music-src]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextSrc = btn.dataset.musicSrc;
        if (!nextSrc || nextSrc === state.source) return;
        const seg = document.getElementById('musicSourceSeg');
        if (seg) {
          seg.dataset.pos = nextSrc === 'spotify' ? '1' : nextSrc === 'youtube' ? '2' : '0';
          seg.querySelectorAll('.ios-seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        }
        clearTimeout(srcSwitchTimer);
        srcSwitchTimer = setTimeout(() => setSource(nextSrc), 180);
      });
    });

    document.getElementById('musicToggleBtn')?.addEventListener('click', togglePlay);
    document.getElementById('musicPrevBtn')?.addEventListener('click', prev);
    document.getElementById('musicNextBtn')?.addEventListener('click', next);
    document.getElementById('musicShuffleBtn')?.addEventListener('click', (e) => {
      state.shuffle = !state.shuffle;
      const btn = e.currentTarget;
      btn.classList.toggle('is-active', state.shuffle);
      btn.setAttribute('aria-label', state.shuffle ? 'Aleatorio activado' : 'Aleatorio');
    });
    document.getElementById('musicLoopBtn')?.addEventListener('click', (e) => {
      // Cycle: off -> one (repeat 1 song) -> all (repeat full list) -> off (in-place, zero flicker!)
      state.loopMode = state.loopMode === 'off' ? 'one' : state.loopMode === 'one' ? 'all' : 'off';
      state.loop = state.loopMode !== 'off';
      const btn = e.currentTarget;
      btn.classList.toggle('is-active', state.loopMode !== 'off');
      const label = state.loopMode === 'one' ? 'Repetir 1 canción' : state.loopMode === 'all' ? 'Repetir toda la lista' : 'Repetir';
      btn.setAttribute('aria-label', label);
      btn.innerHTML = state.loopMode === 'one'
        ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/></svg>'
        : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';
    });

    document.getElementById('musicSeekBar')?.addEventListener('input', (e) => {
      if (nativeState.active && hasNativeAudio() && nativeState.dur > 0) {
        const target = (Number(e.target.value) / 100) * nativeState.dur;
        nativeState.pos = target;
        window.ProfitAndroid.nativeAudioSeek(target);
        return;
      }
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = (Number(e.target.value) / 100) * audio.duration;
      }
    });
    document.getElementById('musicVolBar')?.addEventListener('input', (e) => {
      state.volume = Number(e.target.value);
      audio.volume = state.volume;
      try { window.ProfitAndroid?.nativeAudioVolume?.(state.volume); } catch (_) {}
    });
    const pickBtn = document.getElementById('musicPickBtn');
    const folderInp = document.getElementById('musicFolderInput');
    if (pickBtn) {
      pickBtn.addEventListener('click', () => {
        if (window.ProfitAndroid && typeof window.ProfitAndroid.pickMusicFolder === 'function') {
          window.ProfitAndroid.pickMusicFolder();
          return;
        }
        const ua = navigator.userAgent || '';
        if (ua.includes('PROFIT-Android-APK/1.0') || ua.includes('PROFIT-Android-APK/2.0')) {
          if (window.ProfitUpdater?.checkForUpdate) {
            window.ProfitUpdater.checkForUpdate(true);
          } else {
            window.location.href = '/downloads/PROFIT.apk';
          }
          return;
        }
        folderInp?.click();
      });
    }
    folderInp?.addEventListener('change', (e) => {
      addLocalFiles(e.target.files);
      e.target.value = '';
    });
    document.getElementById('musicClearBtn')?.addEventListener('click', () => {
      const old = document.getElementById('musicClearOverlay');
      if (old) old.remove();
      const overlay = document.createElement('div');
      overlay.id = 'musicClearOverlay';
      overlay.className = 'ota-overlay';
      overlay.innerHTML = `
        <div class="ota-card" role="dialog" aria-modal="true" style="max-width:360px;">
          <h3 class="ota-title" style="font-size:18px;">Vaciar lista guardada</h3>
          <p class="text-secondary-c mb-4" style="font-size:13.5px;">Se quitarán las canciones locales de la cola actual. Tus archivos en el dispositivo no se borrarán.</p>
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="btn-glass-secondary px-3" id="mcCancelBtn">Cancelar</button>
            <button type="button" class="btn-glass-accent px-4" id="mcConfirmBtn">Vaciar lista</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);
      requestAnimationFrame(() => overlay.classList.add('is-open'));
      const close = () => {
        overlay.classList.remove('is-open');
        setTimeout(() => overlay.remove(), 220);
      };
      overlay.querySelector('#mcCancelBtn')?.addEventListener('click', close);
      overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
      overlay.querySelector('#mcConfirmBtn')?.addEventListener('click', async () => {
        close();
        await clearLocalLibrary();
      });
    });
    bindQueueItemClicks(document.getElementById('musicQueueList'));
    const searchInp = document.getElementById('musicSearchInput');
    const searchClr = document.getElementById('musicSearchClear');
    if (searchInp) {
      searchInp.addEventListener('input', (e) => {
        state.searchQuery = e.target.value || '';
        if (searchClr) searchClr.classList.toggle('d-none', !state.searchQuery);
        updateQueueDomOnly();
      });
    }
    if (searchClr) {
      searchClr.addEventListener('click', () => {
        state.searchQuery = '';
        if (searchInp) { searchInp.value = ''; searchInp.focus(); }
        searchClr.classList.add('d-none');
        updateQueueDomOnly();
      });
    }
    document.getElementById('spotifyLoginBtn')?.addEventListener('click', loginSpotify);
    document.getElementById('spotifyLogoutBtn')?.addEventListener('click', logoutSpotify);
    document.querySelectorAll('[data-sp-pl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.spPl || '';
        if (!val) return;
        state.spotifyUrl = val;
        localStorage.setItem(SPOTIFY_KEY, val);
        activateEmbed('spotify', val, true);
        notify();
      });
    });
    document.getElementById('spotifySearchForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('spotifyUrlInput')?.value?.trim() || '';
      if (/open\.spotify\.com/i.test(val)) {
        state.spotifyUrl = val;
        state.spotifySearchQuery = '';
        localStorage.setItem(SPOTIFY_KEY, val);
        activateEmbed('spotify', val, true);
        notify();
      } else {
        state.spotifySearchQuery = val;
        notify();
      }
    });
    document.getElementById('ytLoginBtn')?.addEventListener('click', loginGoogleYouTube);
    document.getElementById('ytLogoutBtn')?.addEventListener('click', logoutGoogleYouTube);
    document.querySelectorAll('[data-yt-pl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.ytPl || '';
        if (!id) return;
        loadYouTubePlaylistItems(id);
      });
    });
    document.querySelectorAll('[data-yt-vid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vid = btn.dataset.ytVid || '';
        if (!vid) return;
        const origin = encodeURIComponent(window.location.origin);
        const url = `https://www.youtube.com/watch?v=${vid}`;
        state.ytUrl = url;
        localStorage.setItem(YT_KEY, url);
        if (state.playing) pause();
        mountEmbedIframe('youtube', `https://www.youtube.com/embed/${vid}?enablejsapi=1&playsinline=1&origin=${origin}`);
        state.embed.userActivated = true;
        notify();
      });
    });
    document.querySelectorAll('[data-yt-mood]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mood = btn.dataset.ytMood || '';
        if (!mood) return;
        searchYouTubeMusic(mood);
      });
    });
    document.getElementById('ytSearchForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('ytUrlInput')?.value?.trim() || '';
      searchYouTubeMusic(val);
    });

    // Ensure persistent media host aligns cleanly after render
    scheduleHostSync();
  }

  function _onNativeProgress(pos, dur, isPlaying) {
    nativeState.active = true;
    nativeState.pos = Number(pos) || 0;
    nativeState.dur = Number(dur) || 0;
    const prevPlay = state.playing;
    state.playing = !!isPlaying;
    if (state.playing) state.hasPlayedLocal = true;
    const cur = document.getElementById('musicCurTime');
    const durEl = document.getElementById('musicDurTime');
    const bar = document.getElementById('musicSeekBar');
    if (cur) cur.textContent = fmtTime(nativeState.pos);
    if (durEl) durEl.textContent = fmtTime(nativeState.dur);
    if (bar && nativeState.dur > 0) bar.value = String((nativeState.pos / nativeState.dur) * 100);
    if (prevPlay !== state.playing) updateNowPlayingInPlace();
  }

  function _onNativeEnded() {
    if (state.loopMode === 'one') {
      loadTrack(state.index, true);
    } else if (state.loopMode === 'all' || state.shuffle || state.index < state.tracks.length - 1) {
      next();
    } else {
      pause();
    }
  }

  function _onNativeError(msg) {
    state.playing = false;
    updateNowPlayingInPlace();
    try { console.warn('[PROFIT native audio]', msg); } catch (_) {}
  }

  const nativeCoverMap = {};

  function _onNativeCoversBatch(jsonStr) {
    try {
      if (window.__profitSplashActive) {
        setTimeout(() => _onNativeCoversBatch(jsonStr), 600);
        return;
      }
      const map = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      if (!map || typeof map !== 'object') return;
      Object.assign(nativeCoverMap, map);
      let heroUpdated = false;
      state.tracks.forEach((t, idx) => {
        const dataUrl = map[t.url];
        if (!dataUrl) return;
        // Don't downgrade the crisp cover already loaded for the active playing song
        if (idx === state.index && t.cover && t.cover.startsWith('data:') && t.cover.length > dataUrl.length) return;
        t.cover = dataUrl;
        if (idx === state.index) heroUpdated = true;
        const row = document.querySelector(`[data-music-idx="${idx}"]`);
        if (row) {
          const img = row.querySelector('img');
          if (img) {
            img.src = dataUrl;
            img.style.display = 'block';
            if (img.nextElementSibling) img.nextElementSibling.style.display = 'none';
          }
        }
      });
      if (heroUpdated) updateNowPlayingInPlace();
    } catch (_) {}
  }

  function _onNativeCover(dataUrl) {
    if (!dataUrl || state.index < 0 || !state.tracks[state.index]) return;
    const t = state.tracks[state.index];
    nativeCoverMap[t.url] = dataUrl;
    t.cover = dataUrl;
    updateNowPlayingInPlace();
    const row = document.querySelector(`[data-music-idx="${state.index}"]`);
    if (row) {
      const img = row.querySelector('img');
      if (img) {
        img.src = dataUrl;
        img.style.display = 'block';
        if (img.nextElementSibling) img.nextElementSibling.style.display = 'none';
      }
    }
  }

  function _onNativeImportStart() {
    setImportStatus(true, 'Cargando canciones de tu carpeta...', false);
  }

  function _onNativeImportDone(count) {
    const n = Number(count) || state.tracks.length || 0;
    setImportStatus(false, `Listo · ${n} ${n === 1 ? 'canción cargada' : 'canciones cargadas'}`, true);
  }

  function _onNativeCoversFinished() {
    setTimeout(scheduleMissingOnlineArt, 400);
  }

  function setOpenTabHandler(fn) {
    onOpenMusicTab = fn;
  }

  const OWNER_KEY = 'profit_music_owner_v1';

  async function syncOwner(userId) {
    const next = userId ? String(userId) : '';
    let prev = '';
    try { prev = localStorage.getItem(OWNER_KEY) || ''; } catch (_) {}
    if (!next) {
      await clearLocalLibrary();
      try { localStorage.removeItem(OWNER_KEY); } catch (_) {}
      return;
    }
    if (prev && prev !== next) {
      await clearLocalLibrary();
    }
    try { localStorage.setItem(OWNER_KEY, next); } catch (_) {}
  }

  function _heroLogoHtml() { return PROFIT_LOGO_HERO_SVG; }
  function _thumbLogoHtml() { return PROFIT_LOGO_THUMB_SVG; }

  return { renderView, bindView, updateMiniPill, syncHostLayout, setOpenTabHandler, handleOAuthCallback, importNativeTracks, clearLocalLibrary, syncOwner, play, pause, togglePlay, prev, next, _onNativeProgress, _onNativeEnded, _onNativeError, _onNativeCover, _onNativeCoversBatch, _onNativeImportStart, _onNativeImportDone, _onNativeCoversFinished, _heroLogoHtml, _thumbLogoHtml };
})();
