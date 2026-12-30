// Feedback for the website: saves messages, and sends a browser notification to whoever turned them on in the inbox.
// INBOX_KEY and VAPID (a private signing key) are secrets in the Cloudflare project. They are never in this file.
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const enc = new TextEncoder(), b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hash = async s => b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const allowed = async (req, env) => { const k = (req.headers.get('authorization') || '').replace(/^Bearer /, ''); return !!env.INBOX_KEY && await hash(k) === await hash(env.INBOX_KEY); };
const KINDS = ['bug', 'idea', 'other'];

async function push(env) {
  const { results } = await env.DB.prepare('SELECT endpoint FROM subs').all(); if (!results.length) return [];
  const jwk = JSON.parse(env.VAPID), key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']), pub = publicKey(jwk);
  return Promise.all(results.map(async ({ endpoint }) => {
    const head = b64(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), body = b64(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: 'https://inkbirb.pages.dev' }))), sign = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + body)));
    const r = await fetch(endpoint, { method: 'POST', headers: { authorization: `vapid t=${head}.${body}.${sign}, k=${pub}`, ttl: '259200', urgency: 'high', 'content-length': '0' } }).catch(() => null); if (r && (r.status === 404 || r.status === 410)) await env.DB.prepare('DELETE FROM subs WHERE endpoint = ?').bind(endpoint).run(); else if (!r || r.status >= 400) console.log('push', r?.status, r && await r.text()); return r ? r.status : 0;
  }));
}
function publicKey(jwk) { const un = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)), k = new Uint8Array(65); k[0] = 4; k.set(un(jwk.x), 1); k.set(un(jwk.y), 33); return b64(k); }

async function send(req, env, ctx) {
  const from = req.headers.get('origin'); if (from && from !== new URL(req.url).origin) return json({ error: 'Send this from the website.' }, 403); if (+(req.headers.get('content-length') || 0) > 20000) return json({ error: 'That message is too long.' }, 413);
  const b = await req.json().catch(() => null); if (!b) return json({ error: 'That message could not be read.' }, 400); if (b.site) return json({ ok: true }); // a hidden box only bots fill in
  const text = String(b.text || '').trim(), contact = String(b.contact || '').trim().slice(0, 200), kind = KINDS.includes(b.kind) ? b.kind : 'other'; if (!text) return json({ error: 'Write something first.' }, 400); if (text.length > 4000) return json({ error: 'Keep it under 4,000 characters.' }, 400);
  const now = Date.now(), who = await hash(env.INBOX_KEY + (req.headers.get('cf-connecting-ip') || '') + new Date().toISOString().slice(0, 10)); await env.DB.prepare('DELETE FROM hits WHERE at < ?').bind(now - 864e5).run(); // the address is only kept scrambled, for a day, to stop floods
  const mine = await env.DB.prepare('SELECT COUNT(*) n FROM hits WHERE who = ? AND at > ?').bind(who, now - 6e5).first('n'), all = await env.DB.prepare('SELECT COUNT(*) n FROM hits').first('n'); if (mine >= 5 || all >= 300) return json({ error: 'Too many messages right now. Try again in 10 minutes.' }, 429);
  await env.DB.batch([env.DB.prepare('INSERT INTO feedback (at, kind, text, contact) VALUES (?, ?, ?, ?)').bind(now, kind, text, contact), env.DB.prepare('INSERT INTO hits (who, at) VALUES (?, ?)').bind(who, now)]); ctx.waitUntil(push(env)); return json({ ok: true });
}
export default {
  async fetch(req, env, ctx) {
    const { pathname: p } = new URL(req.url), m = req.method; if (!p.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (p === '/api/feedback' && m === 'POST') return await send(req, env, ctx);
      if (!await allowed(req, env)) return json({ error: 'This inbox link is not right.' }, 401);
      if (p === '/api/inbox' && m === 'GET') return json({ key: publicKey(JSON.parse(env.VAPID)), items: (await env.DB.prepare('SELECT * FROM feedback ORDER BY id DESC LIMIT 200').all()).results });
      const b = await req.json().catch(() => ({}));
      if (p === '/api/seen' && m === 'POST') { await env.DB.prepare('UPDATE feedback SET seen = 1 WHERE id <= ?').bind(+b.upto || 0).run(); return json({ ok: true }); }
      if (p === '/api/delete' && m === 'POST') { await env.DB.prepare('DELETE FROM feedback WHERE id = ?').bind(+b.id || 0).run(); return json({ ok: true }); }
      if (p === '/api/subscribe' && m === 'POST') { if (!/^https:\/\//.test(b.endpoint || '')) return json({ error: 'No address to send to.' }, 400); await env.DB.prepare(b.off ? 'DELETE FROM subs WHERE endpoint = ?1' : 'INSERT OR REPLACE INTO subs (endpoint, at) VALUES (?1, ?2)').bind(...(b.off ? [b.endpoint] : [b.endpoint, Date.now()])).run(); return json({ ok: true }); }
      if (p === '/api/test' && m === 'POST') return json({ sent: await push(env) });
      return json({ error: 'Not found' }, 404);
    } catch (e) { console.log(e.stack); return json({ error: 'Something went wrong on the server. Try again in a minute.' }, 500); }
  }
};
