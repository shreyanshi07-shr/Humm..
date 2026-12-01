// humm.. notify: sends a phone notification to the other person.
// The app calls this after something happens (a note, a song, a heart, a chat message…).
// It checks who is calling with their own sign-in, finds their person's phones through the database's own rules
// (no secret server key needed), and pings each phone that turned notifications on.
const webpush = require('web-push');

const SB = 'https://aulqurtjtkuswaisakei.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF1bHF1cnRqdGt1c3dhaXNha2VpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI4MzAxODMsImV4cCI6MjEwODQwNjE4M30.YTalxWDmh1saDyOz5zr42IWQTcuh1RUDWM4--Zzuuow';   // the public key that's already in the app
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cap = n => String(n || '').trim().replace(/\b\w/g, c => c.toUpperCase());
const short = (t, n = 120) => { t = String(t || ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

module.exports = async (req, res) => {
  const send = (status, body) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
  if (req.method !== 'POST') return send(405, { error: 'POST only' });
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return send(503, { error: 'notifications are not set up on the server' });
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://humm-amber.vercel.app', pub, priv);

  const jwt = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return send(401, { error: 'not signed in' });
  const H = { apikey: ANON, authorization: 'Bearer ' + jwt, 'content-type': 'application/json' };
  const get = async path => { try { const r = await fetch(SB + '/rest/v1/' + path, { headers: H }); return r.ok ? r.json() : null; } catch (e) { return null; } };
  const rpc = async (fn, args) => { try { const r = await fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: H, body: JSON.stringify(args || {}) }); return r.ok ? r.json() : null; } catch (e) { return null; } };

  try {
    const u = await fetch(SB + '/auth/v1/user', { headers: H });
    if (!u.ok) return send(401, { error: 'not signed in' });
    const me = (await u.json()).id;
    if (!UUID.test(me || '')) return send(401, { error: 'not signed in' });

    let body = req.body || {};
    if (typeof body === 'string') { try { body = JSON.parse(body || '{}'); } catch (e) { body = {}; } }

    const couples = await get(`couples?select=*&or=(a.eq.${me},b.eq.${me})&limit=1`);
    const c = couples && couples[0];
    if (!c) return send(200, { sent: 0 });
    const them = c.a === me ? c.b : c.a;
    if (!them) return send(200, { sent: 0 });

    // the name THEY saved you under (falls back to your own name)
    const prof = await get(`profiles?select=name&id=eq.${me}`);
    const saved = them === c.a ? (c.nick_a || c.invite_name) : c.nick_b;
    const name = cap(saved || (prof && prof[0] && prof[0].name) || 'Your person');
    const songOf = async id => { if (!UUID.test(id || '')) return null; const r = await get(`songs?select=title,artist&id=eq.${id}&couple_id=eq.${c.id}`); return r && r[0]; };
    const line = s => s ? s.title + (s.artist ? ' · ' + s.artist : '') : '';
    const t = x => short(String(x || '').trim(), 80);

    let msg = null;
    switch (body.type) {
      case 'note': {
        if (!UUID.test(body.id || '')) break;
        const r = await get(`notes?select=body,song_id&id=eq.${body.id}&author=eq.${me}`);
        const n = r && r[0]; if (!n) break;
        const s = await songOf(n.song_id);
        msg = { title: s ? `${name} wrote on ${s.title}` : `A little note from ${name}`, body: short(n.body), tag: 'note-' + body.id, open: 'notes' };
        break;
      }
      case 'chat': {
        if (!UUID.test(body.id || '')) break;
        const r = await get(`chat?select=body&id=eq.${body.id}&author=eq.${me}`);
        const n = r && r[0]; if (!n) break;
        msg = { title: `${name} · listening online`, body: short(n.body), tag: 'chat', open: 'online' };
        break;
      }
      case 'song': {
        const ids = Array.isArray(body.ids) ? body.ids.slice(0, 50) : [];
        if (!ids.length) break;
        if (ids.length === 1) { const s = await songOf(ids[0]); if (s) msg = { title: `${name} added a song`, body: line(s), tag: 'song', open: 'songs' }; }
        else msg = { title: `${name} added ${ids.length} songs`, body: 'Open humm.. to play them', tag: 'song', open: 'songs' };
        break;
      }
      case 'listening': {
        const s = await songOf(body.song_id);
        msg = { title: `${name} started listening`, body: s ? line(s) + '. Tap to listen together' : 'Tap to listen together', tag: 'listening' };
        break;
      }
      case 'online':
        msg = { title: `${name} is playing a song online`, body: body.title ? t(body.title) + ' · tap to join' : 'Tap to join', tag: 'listening', open: 'online' };
        break;
      case 'together': {
        const s = await songOf(body.song_id);
        msg = { title: `${name} wants to listen together`, body: s ? s.title : 'Open humm.. to join', tag: 'together' };
        break;
      }
      case 'fav': {
        const s = String(body.ref || '').startsWith('song:') ? await songOf(String(body.ref).slice(5)) : null;
        const title = s ? s.title : t(body.title);
        if (title) msg = { title: `${name} loved a song`, body: title + ' ♡', tag: 'fav', open: s ? 'songs' : 'online' };
        break;
      }
      case 'react': {
        const k = { heart: 'a heart ♡', fire: 'fire 🔥', star: 'a star ✦' }[body.kind];
        if (k) msg = { title: `${name} sent you ${k}`, body: body.title ? 'While listening to ' + t(body.title) : 'Open humm..', tag: 'react' };
        break;
      }
      case 'joined':
        msg = { title: `${name} joined you on humm..`, body: 'You two are connected. Say hi with a little note', tag: 'joined' };
        break;
      case 'game':
        msg = { title: `${name} wants to play Draw & guess`, body: body.cat ? t(body.cat) + ' · tap to play' : 'Tap to play', tag: 'game' };
        break;
      case 'thinking':
        msg = { title: `${name} is thinking of you`, body: '♡', tag: 'thinking' };
        break;
    }
    if (!msg) return send(200, { sent: 0 });
    msg.type = body.type;

    const subs = (await rpc('get_partner_push')) || [];
    let sent = 0;
    const urgentShort = ['listening', 'together', 'online', 'react', 'game'].includes(body.type);
    await Promise.all(subs.map(async r => {
      try { await webpush.sendNotification(r.sub, JSON.stringify(msg), { TTL: urgentShort ? 600 : 86400, urgency: 'high' }); sent++; }
      catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) await rpc('drop_partner_push', { p_endpoint: r.endpoint }); }   // that phone turned them off
    }));
    return send(200, { sent });
  } catch (e) {
    return send(500, { error: String((e && e.message) || e) });
  }
};
