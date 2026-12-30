// Runs in the person's normal browser, on a page the app serves to this computer only.
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, inMemoryPersistence, setPersistence } from 'firebase/auth';
const $ = id => document.getElementById(id), cfg = JSON.parse($('cfg').textContent), auth = getAuth(initializeApp(cfg)); setPersistence(auth, inMemoryPersistence);
$('go').onclick = async () => {
  $('msg').textContent = 'Waiting for Google...'; const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { const r = await signInWithPopup(auth, p), c = GoogleAuthProvider.credentialFromResult(r), q = await fetch('done', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: c.idToken, accessToken: c.accessToken }) }); if (!q.ok) throw new Error('Inkbirb did not accept the sign-in. Close this page and try again.'); $('go').remove(); $('msg').textContent = 'You are signed in. You can close this page and go back to Inkbirb.'; }
  catch (e) { $('msg').textContent = e.code === 'auth/popup-closed-by-user' ? 'The Google window was closed. Click the button to try again.' : e.code === 'auth/popup-blocked' ? 'Your browser blocked the Google window. Allow pop-ups for this page, then click the button again.' : e.message; }
};
