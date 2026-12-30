// Mensajería bidireccional Coach ↔ Alumno en tiempo real (Cloudflare D1 + localStorage fallback + BroadcastChannel)

window.ProfitChat = (function () {
  const MSG_KEY = 'profit_chat_messages_v1';
  const OWNER_KEY = 'profit_chat_owner_v1';
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('profit_chat_live') : null;
  let listeners = [];
  let memoryList = null;

  function loadAll() {
    if (memoryList !== null) return memoryList;
    try {
      const raw = localStorage.getItem(MSG_KEY);
      if (raw) {
        memoryList = JSON.parse(raw);
        return memoryList;
      }
    } catch (_) {}
    memoryList = [];
    return memoryList;
  }

  function saveAll(list) {
    memoryList = list;
    try {
      localStorage.setItem(MSG_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function onMessage(fn) {
    listeners.push(fn);
  }

  if (channel) {
    channel.onmessage = (e) => {
      if (e.data && e.data.type === 'new_message') {
        listeners.forEach((fn) => fn(e.data.payload));
      }
    };
  }

  function clearAll() {
    memoryList = [];
    try {
      localStorage.removeItem(MSG_KEY);
      localStorage.removeItem(OWNER_KEY);
    } catch (_) {}
  }

  function isStaleMsg(m, maxAgeMs) {
    const iso = m && m.created_iso ? String(m.created_iso) : '';
    if (!iso) return false;
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts > maxAgeMs;
  }

  function syncFromServer(serverMsgs, currentUserId) {
    if (!Array.isArray(serverMsgs)) return [];
    const curOwner = currentUserId ? String(currentUserId) : '';
    let prevOwner = '';
    try { prevOwner = localStorage.getItem(OWNER_KEY) || ''; } catch (_) {}
    if (!prevOwner || prevOwner !== curOwner) {
      // Primera sincronización o cambio de cuenta: guardar base sin disparar alertas viejas
      saveAll(serverMsgs);
      try { if (curOwner) localStorage.setItem(OWNER_KEY, curOwner); } catch (_) {}
      return [];
    }
    const prev = loadAll();
    const prevIds = new Set(prev.map((m) => m.id));
    const newlyReceived = serverMsgs.filter(
      (m) =>
        !prevIds.has(m.id) &&
        m.to_id === curOwner &&
        !m.read &&
        !/^Nueva rutina asignada:/i.test(String(m.text || '')) &&
        !isStaleMsg(m, 10 * 60 * 1000)
    );
    saveAll(serverMsgs);
    return newlyReceived;
  }

  function getThread(userA, userB) {
    return loadAll().filter(
      (m) => (m.from_id === userA && m.to_id === userB) || (m.from_id === userB && m.to_id === userA)
    );
  }

  function unreadForUser(userId, allowedPeerIds = null) {
    const allowed = Array.isArray(allowedPeerIds) ? new Set(allowedPeerIds.filter(Boolean)) : null;
    return loadAll().filter((m) => {
      if (m.to_id !== userId || m.read) return false;
      if (/^Nueva rutina asignada:/i.test(String(m.text || ''))) return false;
      if (allowed && !allowed.has(m.from_id)) return false;
      return true;
    }).length;
  }

  function unreadFrom(userId, peerId) {
    return loadAll().filter(
      (m) => m.to_id === userId && m.from_id === peerId && !m.read && !/^Nueva rutina asignada:/i.test(String(m.text || ''))
    ).length;
  }

  function markThreadRead(userId, peerId) {
    const list = loadAll();
    let changed = false;
    list.forEach((m) => {
      if (m.to_id === userId && m.from_id === peerId && !m.read) {
        m.read = true;
        changed = true;
      }
    });
    if (changed) {
      saveAll(list);
      const token = localStorage.getItem('profit_session_token_v6');
      if (window.ProfitAPI && window.ProfitAPI.isRustConnected() && token) {
        fetch('/api/messages/read', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ peer_id: peerId })
        }).catch(() => {});
      }
    }
  }

  let lastSentFp = '';
  let lastSentAt = 0;

  function sendMessage({ from_id, from_name, to_id, text }) {
    const clean = String(text || '').trim();
    if (!clean || !to_id) return null;
    const fp = `${from_id}|${to_id}|${clean}`;
    const nowMs = Date.now();
    // Guard against accidental double submit / double tap within 2.5 seconds
    if (fp === lastSentFp && nowMs - lastSentAt < 2500) return null;
    lastSentFp = fp;
    lastSentAt = nowMs;

    const msg = {
      id: `msg-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
      from_id,
      from_name,
      to_id,
      text: clean,
      created_at: new Date().toTimeString().slice(0, 5),
      read: false
    };
    const list = loadAll();
    list.push(msg);
    saveAll(list);

    const token = localStorage.getItem('profit_session_token_v6');
    if (window.ProfitAPI && window.ProfitAPI.isRustConnected() && token) {
      fetch('/api/messages', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ to_id, text: clean })
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((saved) => {
          if (saved && saved.id) {
            const idx = list.findIndex((x) => x.id === msg.id);
            if (idx >= 0) {
              list[idx] = { ...saved, from_name };
              saveAll(list);
            }
          }
        })
        .catch(() => {});
    }

    if (channel) {
      channel.postMessage({ type: 'new_message', payload: msg });
    }
    listeners.forEach((fn) => fn(msg));
    return msg;
  }

  return { onMessage, syncFromServer, clearAll, getThread, unreadForUser, unreadFrom, markThreadRead, sendMessage };
})();
