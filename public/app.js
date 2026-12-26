(() => {
  const $ = (s) => document.querySelector(s);
  const DEMO = true; // true: sample data, no server needed. Set to false to use the real API.
  const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  const when = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random());

  let token = localStorage.getItem('sp_token');
  let me = null;
  try { me = JSON.parse(localStorage.getItem('sp_user')); } catch (e) { me = null; }
  let last = null; // last transfer { key, body }, so it can be replayed

  /* ---- demo backend: mimics the real API, including idempotency ---- */
  const demo = { bal: 2500, keys: {}, txs: [{ id: 1, type: 'TOPUP', to: { id: 'me' }, amount: 2500, createdAt: new Date().toISOString() }] };
  function fake(path, o) {
    if (path.startsWith('/auth/')) return { token: 'demo', user: { id: 'me', email: o.body.email } };
    if (path === '/wallet') return { balance: demo.bal };
    if (path.startsWith('/wallet/transactions')) return { transactions: demo.txs };
    if (!o.key) throw new Error('Idempotency-Key header is required');
    if (demo.keys[o.key]) return { replayed: true, transaction: demo.keys[o.key] };
    const amount = o.body.amount;
    let t;
    if (path.endsWith('/topup')) { demo.bal += amount; t = { type: 'TOPUP', to: { id: 'me' } }; }
    else {
      if (amount > demo.bal) throw new Error('Insufficient balance');
      demo.bal -= amount;
      t = { type: 'TRANSFER', from: { id: 'me' }, to: { id: 'x', email: o.body.toEmail }, note: o.body.note };
    }
    t = Object.assign(t, { id: Date.now(), amount, createdAt: new Date().toISOString() });
    demo.txs.unshift(t); demo.keys[o.key] = t;
    return { replayed: false, transaction: t };
  }

  async function api(path, o = {}) {
    if (DEMO) { await new Promise((r) => setTimeout(r, 150)); return fake(path, o); }
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (o.key) headers['Idempotency-Key'] = o.key;
    let res;
    try { res = await fetch('/api' + path, { method: o.method || 'GET', headers, body: o.body ? JSON.stringify(o.body) : undefined }); }
    catch (e) { throw new Error('Cannot reach the server. Is it running?'); }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && token) { signOut(); throw new Error('Session expired. Log in again.'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong');
    return data;
  }

  /* ---- ui helpers ---- */
  let timer;
  function toast(msg, bad) {
    const el = $('#toast');
    el.textContent = msg; el.classList.toggle('error', !!bad); el.hidden = false;
    clearTimeout(timer); timer = setTimeout(() => { el.hidden = true; }, bad ? 6000 : 4000);
  }
  // Runs fn with the button disabled, so a double click cannot send twice.
  async function run(btn, fn) {
    btn.disabled = true;
    try { return await fn(); } catch (e) { toast(e.message, true); } finally { btn.disabled = false; }
  }
  const idOf = (x) => x && (x.id || x);

  function show(signedIn) {
    $('#auth-view').hidden = signedIn;
    $('#app-view').hidden = !signedIn;
    $('#logout').hidden = !signedIn;
    $('#demo-note').hidden = !DEMO;
    if (signedIn) refresh();
  }
  function signOut() {
    token = null; me = null; last = null;
    localStorage.removeItem('sp_token'); localStorage.removeItem('sp_user');
    $('#replay').hidden = true; show(false);
  }

  async function refresh() {
    try {
      const [w, h] = await Promise.all([api('/wallet'), api('/wallet/transactions?limit=30')]);
      $('#balance').textContent = inr.format(w.balance);
      const ul = $('#activity'); ul.replaceChildren();
      $('#empty').hidden = h.transactions.length > 0;
      for (const t of h.transactions) {
        const sent = t.type === 'TRANSFER' && me && String(idOf(t.from)) === String(me.id);
        const title = t.type === 'TOPUP' ? 'Added to wallet'
          : sent ? 'Sent to ' + ((t.to && t.to.email) || 'another user')
          : 'Received from ' + ((t.from && t.from.email) || 'another user');
        const li = document.createElement('li');
        const left = document.createElement('div');
        const a = document.createElement('div'); a.className = 'tx-title'; a.textContent = title;
        const b = document.createElement('div'); b.className = 'tx-meta'; b.textContent = when(t.createdAt) + (t.note ? ' \u00b7 ' + t.note : '');
        left.append(a, b);
        const amt = document.createElement('div');
        amt.className = 'tx-amt' + (sent ? '' : ' in');
        amt.textContent = (sent ? '-' : '+') + inr.format(t.amount);
        li.append(left, amt); ul.append(li);
      }
    } catch (e) { toast(e.message, true); }
  }

  /* ---- events ---- */
  async function auth(mode, btn) {
    const email = $('#email').value.trim(), password = $('#password').value;
    if (!email || password.length < 8) return toast('Enter your email and a password of at least 8 characters.', true);
    token = null;
    await run(btn, async () => {
      const body = mode === 'register' ? { name: email.split('@')[0], email, password } : { email, password };
      const d = await api('/auth/' + mode, { method: 'POST', body });
      token = d.token; me = d.user;
      localStorage.setItem('sp_token', token); localStorage.setItem('sp_user', JSON.stringify(me));
      $('#password').value = ''; show(true);
    });
  }
  $('#auth-form').addEventListener('submit', (e) => { e.preventDefault(); auth('login', e.submitter); });
  $('#register').addEventListener('click', (e) => auth('register', e.currentTarget));
  $('#logout').addEventListener('click', signOut);

  $('#topup-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const amount = Number($('#topup').value);
    if (!(amount > 0)) return toast('Enter an amount greater than zero.', true);
    run(e.submitter, async () => {
      await api('/wallet/topup', { method: 'POST', body: { amount }, key: newKey() });
      $('#topup').value = ''; toast('Added ' + inr.format(amount) + ' to your wallet.'); await refresh();
    });
  });

  async function send(key, body, btn) {
    const d = await api('/wallet/transfer', { method: 'POST', body, key });
    await refresh(); return d;
  }
  $('#send-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const toEmail = $('#to').value.trim(), amount = Number($('#amt').value), note = $('#note').value.trim();
    if (!toEmail || !(amount > 0)) return toast('Enter a recipient email and an amount greater than zero.', true);
    const body = { toEmail, amount }; if (note) body.note = note;
    const key = newKey();
    run(e.submitter, async () => {
      await send(key, body);
      last = { key, body }; $('#replay').hidden = false;
      $('#amt').value = ''; $('#note').value = '';
      toast('Sent ' + inr.format(amount) + ' to ' + toEmail + '.');
    });
  });
  $('#replay-btn').addEventListener('click', (e) => {
    if (!last) return;
    run(e.currentTarget, async () => {
      const d = await send(last.key, last.body);
      toast(d.replayed ? 'Duplicate blocked. The original payment was returned and no extra money moved.' : 'Payment sent.');
    });
  });

  show(!!(token && me));
})();
