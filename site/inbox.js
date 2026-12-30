// The private inbox. The key comes from the part of the link after #, which browsers never send to a server.
(async function () {
  var $ = function (id) { return document.getElementById(id); }, say = $('say'), key = location.hash.slice(1);
  try { if (key) { localStorage.setItem('inbox', key); history.replaceState(null, '', '/inbox'); } else key = localStorage.getItem('inbox') || ''; } catch (e) { }
  if (!key) { say.textContent = 'Open this page with your private inbox link.'; return; }
  async function api(p, body) { var r = await fetch('/api/' + p, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), d = await r.json(); if (!r.ok) throw new Error(d.error); return d; }
  var NAMES = { bug: 'Something’s broken', idea: 'Idea', other: 'Message' }, el = function (t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; }, pub;
  async function load() {
    var d = await api('inbox'); pub = d.key; $('list').replaceChildren.apply($('list'), d.items.map(function (m) { var a = el('article', 'msg' + (m.seen ? '' : ' new')), h = el('div'), del = el('button', '', 'Delete'); h.append(el('b', '', NAMES[m.kind]), ', ' + new Date(m.at).toLocaleString()); del.type = 'button'; del.onclick = async function () { if (confirm('Delete this message?')) { await api('delete', { id: m.id }); a.remove(); } }; h.append(del); a.append(h, el('p', '', m.text)); if (m.contact) { var c = el('a', '', m.contact); c.href = 'mailto:' + m.contact; a.append(c); } return a; }));
    say.textContent = d.items.length ? '' : 'Nothing yet.'; if (d.items.length && !d.items[0].seen) api('seen', { upto: d.items[0].id });
  }
  try { await load(); } catch (e) { say.textContent = e.message; return; }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { say.textContent = 'This browser can’t show notifications. Try Chrome, Edge or Firefox on your PC.'; return; }
  var reg = await navigator.serviceWorker.register('/sw.js'), sub = await reg.pushManager.getSubscription();
  function show() { $('on').hidden = !!sub; $('off').hidden = $('test').hidden = !sub; if (sub) say.textContent = 'Notifications are on in this browser.'; }
  $('on').onclick = async function () {
    try {
      if (await Notification.requestPermission() !== 'granted') { say.textContent = 'Notifications are blocked for this site. Allow them with the icon next to the address, then try again.'; return; }
      await (await caches.open('inbox')).put('/key', new Response(key)); await navigator.serviceWorker.ready; sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pub }); await api('subscribe', { endpoint: sub.endpoint }); show();
    } catch (e) { say.textContent = 'Could not turn on notifications: ' + e.message; }
  };
  $('off').onclick = async function () { await api('subscribe', { endpoint: sub.endpoint, off: true }); await sub.unsubscribe(); sub = null; say.textContent = ''; show(); };
  $('test').onclick = async function () { say.textContent = 'Sending...'; var d = await api('test', {}), bad = d.sent.filter(function (n) { return n < 200 || n > 299; }); say.textContent = d.sent.length && bad.length < d.sent.length ? 'Sent. It should pop up in a few seconds.' : 'The notification service refused it (' + bad.join(', ') + '). Turn notifications off and on again.'; };
  if (sub) await api('subscribe', { endpoint: sub.endpoint }); show(); setInterval(function () { if (!document.hidden) load().then(show).catch(function () { }); }, 60000);
})();
