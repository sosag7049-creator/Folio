// Folio reminders: keeps the open tasks with a date of whoever turns them on
// and sends a Web Push some days before each one, even with Folio closed.
// Only reachable through functions/avisos/[[path]].js

const DAY_MS = 86400000;
const DEFAULTS = { days: [3, 1, 0], hour: 9 };
const MAX_DEVICES = 10;
const MAX_TASKS = 1000;
const MAX_SENDS = 40; // the free plan allows 50 requests per run; the rest go in the next one
const PUSH_HOSTS = /^(fcm\.googleapis\.com|web\.push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;

const utf8 = new TextEncoder();

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return reply({ error: 'method' }, 405);
    const user = await getUser(request, env);
    if (!user) return reply({ error: 'session' }, 401);
    let data;
    try {
      data = await request.json();
    } catch {
      data = null;
    }
    if (!data || typeof data !== 'object') return reply({ error: 'data' }, 400);
    const route = routes[new URL(request.url).pathname.split('/').pop()];
    return route ? route(env, user, data) : reply({ error: 'path' }, 404);
  },

  async scheduled(event, env) {
    await sendDue(env, event.scheduledTime);
  }
};

const routes = {
  async state(env, user, { endpoint }) {
    const devices = await getDevices(env, user);
    return reply({
      key: publicKey(env),
      active: devices.length > 0,
      device: devices.some(d => d.endpoint === endpoint),
      ...await getSettings(env, user)
    });
  },

  // Turns reminders on in a browser and sends it a first one, so that the person sees it works
  async subscribe(env, user, { endpoint, p256dh, auth, zone }) {
    if (!validPush(endpoint, p256dh, auth) || !validZone(zone)) return reply({ error: 'data' }, 400);
    const devices = await getDevices(env, user);
    if (devices.length >= MAX_DEVICES && !devices.some(d => d.endpoint === endpoint)) return reply({ error: 'devices' }, 409);
    const { hour } = await getSettings(env, user);
    const now = localTime(zone, Date.now());
    await env.DB.prepare(
      `INSERT INTO devices (endpoint, user_id, p256dh, auth, zone, sent_day) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = ?2, p256dh = ?3, auth = ?4, zone = ?5`
    ).bind(endpoint, user, p256dh, auth, zone, now.hour >= hour ? now.day : now.day - 1).run();
    return reply({ ok: true });
  },

  async test(env, user, { endpoint }) {
    const device = (await getDevices(env, user)).find(d => d.endpoint === endpoint);
    if (!device) return reply({ error: 'device' }, 404);
    const status = await push(env, device, {
      title: 'Avisos activados',
      body: 'Así te llegarán los recordatorios de Folio.',
      tag: 'folio-test'
    }, 600);
    if (gone(status)) await removeDevices(env, [endpoint]);
    return reply({ ok: status >= 200 && status < 300, status });
  },

  async unsubscribe(env, user, { endpoint }) {
    await env.DB.prepare('DELETE FROM devices WHERE endpoint = ? AND user_id = ?').bind(String(endpoint), user).run();
    await forgetIdleUsers(env);
    return reply({ ok: true });
  },

  async settings(env, user, { days, hour }) {
    if (!Array.isArray(days) || days.length > 10 || !days.every(d => Number.isInteger(d) && d >= 0 && d <= 60)
      || !Number.isInteger(hour) || hour < 0 || hour > 23) return reply({ error: 'data' }, 400);
    await env.DB.prepare(
      'INSERT INTO settings (user_id, days, hour) VALUES (?1, ?2, ?3) ON CONFLICT (user_id) DO UPDATE SET days = ?2, hour = ?3'
    ).bind(user, JSON.stringify([...new Set(days)]), hour).run();
    return reply({ ok: true });
  },

  // notes: { noteId: [{ day, text }] }. Replaces the tasks of those notes, or of all of them
  async tasks(env, user, { notes, all }) {
    if (!notes || typeof notes !== 'object') return reply({ error: 'data' }, 400);
    if (!(await getDevices(env, user)).length) return reply({ active: false });
    const rows = [];
    for (const [note, list] of Object.entries(notes)) {
      if (!Array.isArray(list)) return reply({ error: 'data' }, 400);
      for (const task of list) {
        if (!Number.isInteger(task?.day)) return reply({ error: 'data' }, 400);
        rows.push({ note, day: task.day, text: String(task.text).slice(0, 200) });
      }
    }
    rows.sort((a, b) => a.day - b.day);
    const clear = all
      ? env.DB.prepare('DELETE FROM tasks WHERE user_id = ?').bind(user)
      : env.DB.prepare('DELETE FROM tasks WHERE user_id = ? AND note_id IN (SELECT value FROM json_each(?))').bind(user, JSON.stringify(Object.keys(notes)));
    await env.DB.batch([
      clear,
      env.DB.prepare(
        `INSERT INTO tasks (user_id, note_id, day, text)
         SELECT ?1, value ->> 'note', value ->> 'day', value ->> 'text' FROM json_each(?2)`
      ).bind(user, JSON.stringify(rows.slice(0, MAX_TASKS)))
    ]);
    return reply({ active: true });
  }
};

function reply(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function getUser(request, env) {
  const authorization = request.headers.get('Authorization');
  if (!authorization) return null;
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: authorization, apikey: env.SUPABASE_KEY } });
  return res.ok ? (await res.json()).id || null : null;
}

async function getDevices(env, user) {
  return (await env.DB.prepare('SELECT * FROM devices WHERE user_id = ?').bind(user).all()).results;
}

async function getSettings(env, user) {
  const row = await env.DB.prepare('SELECT days, hour FROM settings WHERE user_id = ?').bind(user).first();
  return row ? { days: JSON.parse(row.days), hour: row.hour } : DEFAULTS;
}

async function removeDevices(env, endpoints) {
  await env.DB.prepare('DELETE FROM devices WHERE endpoint IN (SELECT value FROM json_each(?))').bind(JSON.stringify(endpoints)).run();
  await forgetIdleUsers(env);
}

// Without devices there is nobody to remind, so the copy of the tasks goes away
async function forgetIdleUsers(env) {
  await env.DB.prepare('DELETE FROM tasks WHERE user_id NOT IN (SELECT user_id FROM devices)').run();
}

function validZone(zone) {
  try {
    return typeof zone === 'string' && Boolean(new Intl.DateTimeFormat('es', { timeZone: zone }));
  } catch {
    return false;
  }
}

function validPush(endpoint, p256dh, auth) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && PUSH_HOSTS.test(url.hostname)
      && fromBase64(p256dh).length === 65 && fromBase64(auth).length === 16;
  } catch {
    return false;
  }
}

// Day (since 1970) and hour on the clock of a time zone
function localTime(zone, time) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'
  }).formatToParts(time).map(p => [p.type, Number(p.value)]));
  return {
    day: Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS,
    hour: parts.hour,
    minute: parts.minute
  };
}

/* ---------- Daily reminder ---------- */

async function sendDue(env, time) {
  const { results } = await env.DB.prepare(
    'SELECT d.*, s.days, s.hour FROM devices d LEFT JOIN settings s ON s.user_id = d.user_id ORDER BY d.sent_day'
  ).all();
  const due = results
    .map(d => ({ ...d, days: d.days ? JSON.parse(d.days) : DEFAULTS.days, hour: d.hour ?? DEFAULTS.hour, now: localTime(d.zone, time) }))
    .filter(d => d.sent_day < d.now.day && d.now.hour >= d.hour);
  if (!due.length) return;

  const users = JSON.stringify([...new Set(due.map(d => d.user_id))]);
  const tasks = (await env.DB.prepare(
    'SELECT user_id, day, text FROM tasks WHERE user_id IN (SELECT value FROM json_each(?)) ORDER BY day'
  ).bind(users).all()).results;

  const done = [];
  const lost = [];
  const sends = [];
  for (const device of due) {
    const list = tasks.filter(t => t.user_id === device.user_id && device.days.includes(t.day - device.now.day));
    if (!list.length) done.push(device);
    else if (sends.length < MAX_SENDS) sends.push({ device, message: compose(list, device.now.day) });
  }
  await Promise.all(sends.map(async ({ device, message }) => {
    // "Mañana" is only true today: undelivered reminders expire at midnight
    const ttl = (24 * 60 - device.now.hour * 60 - device.now.minute) * 60;
    const status = await push(env, device, message, ttl);
    if (gone(status)) lost.push(device.endpoint);
    else if (status >= 200 && status < 300) done.push(device);
    else console.error('push failed', status, new URL(device.endpoint).hostname); // tried again in the next run
  }));

  if (done.length) {
    await env.DB.prepare(
      `UPDATE devices SET sent_day = (SELECT value ->> 'day' FROM json_each(?1) WHERE value ->> 'endpoint' = devices.endpoint)
       WHERE endpoint IN (SELECT value ->> 'endpoint' FROM json_each(?1))`
    ).bind(JSON.stringify(done.map(d => ({ endpoint: d.endpoint, day: d.now.day })))).run();
  }
  if (lost.length) await removeDevices(env, lost);
}

function compose(tasks, today) {
  const date = (day, style) => new Date(day * DAY_MS)
    .toLocaleDateString('es', { weekday: style, day: 'numeric', month: style, timeZone: 'UTC' });
  const left = day => ['Hoy', 'Mañana'][day - today] || `En ${day - today} días`;
  const tag = `folio-${today}`;
  if (tasks.length === 1) {
    const { day, text } = tasks[0];
    return { title: text, body: day === today ? 'Hoy' : `${left(day)}, ${date(day, 'long')}`, tag };
  }
  const lines = tasks.slice(0, 5).map(({ day, text }) =>
    `${left(day)}${day - today > 1 ? ` (${date(day, 'short').replace(',', '')})` : ''}: ${text}`);
  if (tasks.length > 5) lines.push(`Y ${tasks.length - 5} más`);
  return { title: `${tasks.length} recordatorios`, body: lines.join('\n'), tag };
}

/* ---------- Web Push (RFC 8030, 8291 and 8292) ---------- */

function gone(status) {
  return status === 404 || status === 410;
}

async function push(env, device, message, ttl) {
  try {
    const res = await fetch(device.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapid(env, new URL(device.endpoint).origin),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(ttl),
        Urgency: 'high'
      },
      body: await encrypt(device, utf8.encode(JSON.stringify(message)))
    });
    return res.status;
  } catch (error) {
    console.error(error);
    return 0;
  }
}

function publicKey(env) {
  const { x, y } = JSON.parse(env.VAPID_JWK);
  return toBase64(join([4], fromBase64(x), fromBase64(y)));
}

async function vapid(env, audience) {
  const key = await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_JWK), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = data => toBase64(utf8.encode(JSON.stringify(data)));
  const claims = { aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.SITE_URL };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8.encode(unsigned));
  return `vapid t=${unsigned}.${toBase64(new Uint8Array(signature))}, k=${publicKey(env)}`;
}

async function encrypt(device, plain) {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const theirs = fromBase64(device.p256dh);
  const pair = await crypto.subtle.generateKey(curve, true, ['deriveBits']);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, curve, false, []) }, pair.privateKey, 256
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const secret = await hkdf(fromBase64(device.auth), shared, join(utf8.encode('WebPush: info\0'), theirs, ours), 32);
  const key = await hkdf(salt, secret, utf8.encode('Content-Encoding: aes128gcm\0'), 16);
  const iv = await hkdf(salt, secret, utf8.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, join(plain, [2])); // 2 marks the last record
  return join(salt, [0, 0, 16, 0], [ours.length], ours, new Uint8Array(sealed));
}

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

function join(...parts) {
  return Uint8Array.from(parts.flatMap(p => [...p]));
}

function toBase64(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64(text) {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}
