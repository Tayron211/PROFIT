// Mensajería bidireccional Coach ↔ Alumno en tiempo real (localStorage + BroadcastChannel + Notificaciones)

window.ProfitChat = (function () {
  const MSG_KEY = 'profit_chat_messages_v1';
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('profit_chat_live') : null;
  let listeners = [];

  function seedMessages() {
    return [
      {
        id: 'msg-1',
        from_id: 'coach-tsalinas',
        from_name: 'Tayron Salinas',
        to_id: 'stu-jperez',
        text: 'Hola Juan, hoy te asigné tren superior. Cuida la bajada en 2 segundos.',
        created_at: '09:15',
        read: false
      },
      {
        id: 'msg-2',
        from_id: 'stu-jperez',
        from_name: 'Juan Pérez',
        to_id: 'coach-tsalinas',
        text: 'Perfecto coach, arranco en 20 minutos.',
        created_at: '09:20',
        read: false
      }
    ];
  }

  function loadAll() {
    try {
      const raw = localStorage.getItem(MSG_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    const seeded = seedMessages();
    localStorage.setItem(MSG_KEY, JSON.stringify(seeded));
    return seeded;
  }

  function saveAll(list) {
    localStorage.setItem(MSG_KEY, JSON.stringify(list));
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

  function getThread(userA, userB) {
    return loadAll().filter(
      (m) => (m.from_id === userA && m.to_id === userB) || (m.from_id === userB && m.to_id === userA)
    );
  }

  function unreadForUser(userId) {
    return loadAll().filter((m) => m.to_id === userId && !m.read).length;
  }

  function unreadFrom(userId, peerId) {
    return loadAll().filter((m) => m.to_id === userId && m.from_id === peerId && !m.read).length;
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
    if (changed) saveAll(list);
  }

  function sendMessage({ from_id, from_name, to_id, text }) {
    const clean = String(text || '').trim();
    if (!clean) return null;
    const msg = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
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
    if (channel) {
      channel.postMessage({ type: 'new_message', payload: msg });
    }
    listeners.forEach((fn) => fn(msg));
    return msg;
  }

  return { onMessage, getThread, unreadForUser, unreadFrom, markThreadRead, sendMessage };
})();
