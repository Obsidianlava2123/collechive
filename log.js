'use strict';

/* ---------- Helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const KEY = {
  users: 'collechive:users',
  session: 'collechive:session',
  data: (email) => 'collechive:data:' + email,
};
const CATS = [
  { id: 'pokemon', name: 'Pokémon', type: 'card' },
  { id: 'yugioh', name: 'Yu-Gi-Oh!', type: 'card' },
  { id: 'riftbound', name: 'Riftbound', type: 'card' },
  { id: 'hotwheels', name: 'Hot Wheels', type: 'car' },
  { id: 'matchbox', name: 'Matchbox', type: 'car' },
  { id: 'tomica', name: 'Tomica', type: 'car' },
];
const CONDITIONS = ['Mint', 'Near mint', 'Excellent', 'Good', 'Played', 'Damaged'];
const CURRENCIES = ['USD', 'PHP', 'EUR', 'GBP', 'JPY'];
const VIEWS = ['home', 'profile', 'new', 'detail', 'dash'];

const blank = () => ({ profile: 'My collector profile', currency: 'USD', cols: [], history: [] });
const state = { user: null, data: blank(), cur: null, q: '', cat: 'all', sort: 'value' };
let flash = '';
let coverData = '';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
const pad = (n) => String(n).padStart(2, '0');
const money = (n) => {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: state.data.currency || 'USD' }).format(n);
  } catch {
    return String(n.toFixed(2));
  }
};
const dateStr = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const allItems = () => state.data.cols.flatMap((c) => c.items);
const curCol = () => state.data.cols.find((c) => c.id === state.cur);
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      toast('Could not save. Browser storage may be full or blocked.');
      return false;
    }
  },
};

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

/* ---------- Accounts (demo, stored in this browser only) ---------- */
async function hashPw(pw, salt) {
  if (window.crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + pw));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return null; // needs https or localhost
}

// Older saves kept one flat list of items. Move it into a first collection.
function normalize(saved) {
  const d = Object.assign(blank(), saved || {});
  if (!Array.isArray(d.cols)) d.cols = [];
  if (!Array.isArray(d.history)) d.history = [];
  let migrated = false;
  if (saved && Array.isArray(saved.items)) {
    if (saved.items.length) {
      d.cols.push({ id: uid(), name: 'My items', desc: 'Moved from your earlier list.', cover: '', items: saved.items });
    }
    migrated = true;
  }
  delete d.items;
  return { d, migrated };
}

function signIn(email, user) {
  state.user = { email, name: user.name };
  store.set(KEY.session, email);
  const { d, migrated } = normalize(store.get(KEY.data(email), null));
  state.data = d;
  if (migrated) persist();
}

function signOut() {
  state.user = null;
  state.data = blank();
  try { localStorage.removeItem(KEY.session); } catch {}
  go('#/');
}

function persist() {
  if (state.user) return store.set(KEY.data(state.user.email), state.data);
  return false;
}

function setAuthMode(mode) {
  const f = $('#authForm');
  const signup = mode === 'signup';
  f.dataset.mode = mode;
  $('#authTitle').textContent = signup ? 'Create your account' : 'Log in';
  $('#authSubmit').textContent = signup ? 'Create account' : 'Log in';
  $('#nameRow').hidden = !signup;
  f.elements['password'].autocomplete = signup ? 'new-password' : 'current-password';
  $('#authSwitchText').textContent = signup ? 'Already have an account?' : 'New here?';
  $('#authSwitch').textContent = signup ? 'Log in' : 'Create an account';
  $('#authErr').textContent = '';
}

function openAuth(mode) {
  setAuthMode(mode);
  const d = $('#authDialog');
  if (!d.open) d.showModal();
}

$('#authSwitch').addEventListener('click', () =>
  setAuthMode($('#authForm').dataset.mode === 'login' ? 'signup' : 'login')
);

$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const fd = new FormData(f);
  const mode = f.dataset.mode;
  const email = String(fd.get('email')).trim().toLowerCase();
  const pw = String(fd.get('password'));
  const name = String(fd.get('name') || '').trim();
  const fail = (m) => ($('#authErr').textContent = m);
  const users = store.get(KEY.users, {});
  try {
    if (mode === 'signup') {
      if (!name) return fail('Enter your name.');
      if (users[email]) return fail('That email already has an account. Log in instead.');
      if (pw.length < 6) return fail('Use at least 6 characters for the password.');
      const salt = uid();
      const hash = await hashPw(pw, salt);
      if (!hash) return fail('Accounts need a secure page (https or localhost).');
      users[email] = { name: name.slice(0, 40), salt, hash };
      if (!store.set(KEY.users, users)) return;
    } else {
      const u = users[email];
      const hash = u ? await hashPw(pw, u.salt) : '';
      if (u && !hash) return fail('Log in needs a secure page (https or localhost).');
      if (!u || u.hash !== hash) return fail('Email or password is not correct.');
    }
    signIn(email, users[email]);
    f.reset();
    $('#authDialog').close();
    go('#/profile');
    toast(mode === 'signup' ? 'Account created. Start your first collection.' : 'Welcome back, ' + state.user.name + '.');
  } catch {
    fail('Something went wrong. Please try again.');
  }
});

/* ---------- Totals & history ---------- */
function totals() {
  let worth = 0, paid = 0, count = 0;
  for (const i of allItems()) {
    worth += i.value * i.qty;
    paid += i.paid * i.qty;
    count += i.qty;
  }
  return { worth, paid, gain: worth - paid, count };
}

function snapshot() {
  const v = totals().worth;
  const h = state.data.history;
  if (h.length && h[h.length - 1].v === v) return;
  h.push({ t: Date.now(), v });
  if (h.length > 200) h.shift();
}

/* ---------- Rendering ---------- */
function renderHeader(view) {
  const cur = (v) => (view === v ? ' aria-current="page"' : '');
  $('#nav').innerHTML = state.user
    ? `<a href="#/"${cur('home')}>Home</a><a href="#/profile"${cur('profile')}>Collections</a><a href="#/dashboard"${cur('dash')}>Worth</a><span class="who">${esc(state.user.name)}</span><button class="navbtn solid" data-nav="logout" type="button">Log out</button>`
    : `<a href="#/"${cur('home')}>Home</a><button class="navbtn" data-nav="login" type="button">Log in</button>`;
  $('#ctaMain').textContent = state.user ? 'Open my collections' : 'Create free account';
  $('#ctaSecond').hidden = !!state.user;
}

function colCard(c) {
  const n = c.items.length;
  const worth = c.items.reduce((s, i) => s + i.value * i.qty, 0);
  const art = c.cover
    ? `<div class="art"><img src="${esc(c.cover)}" alt=""></div>`
    : `<div class="art"><strong>${esc(c.name)}</strong></div>`;
  return (
    `<a class="ccard" href="#/c/${esc(c.id)}">${art}<div class="cbody">` +
    `<div class="crow"><h3>${esc(c.name)}</h3><span class="count">${n} item${n === 1 ? '' : 's'}</span></div>` +
    `<p>${esc(c.desc || 'No description yet')}</p>${n ? `<p>Worth ${esc(money(worth))}</p>` : ''}</div></a>`
  );
}

function showProfile() {
  $('#pName').textContent = state.data.profile;
  $('#cCols').textContent = pad(state.data.cols.length);
  $('#cItems').textContent = pad(allItems().length);
  $('#pNote').textContent = flash || 'Organize your finds into collections.';
  flash = '';
  const empty = state.data.cols.length
    ? ''
    : '<div class="emptybox"><p>No collections yet. Start one, or load two sample collections to see how it works.</p>' +
      '<div class="row"><button class="ghost" data-act="sample" type="button">Load sample collections</button></div></div>';
  $('#cols').innerHTML =
    state.data.cols.map(colCard).join('') + empty +
    '<a class="ccard add" href="#/new"><b>+</b><strong>Start a new collection</strong><span>Give it a name, then add your items.</span></a>';
}

function resetDrop() {
  $('#drop').innerHTML = '<b>+</b><span>Add a photo</span><small>Without one, a plain cover is used.</small>';
}
function showNew() {
  $('#newForm').reset();
  coverData = '';
  $('#formErr').textContent = '';
  resetDrop();
}

function showDetail(id) {
  const c = state.data.cols.find((x) => x.id === id);
  if (!c) { location.hash = '#/profile'; return false; }
  if (state.cur !== id) {
    state.q = ''; state.cat = 'all'; state.sort = 'value';
    $('#q').value = ''; $('#fCat').value = 'all'; $('#fSort').value = 'value';
  }
  state.cur = id;
  $('#dName').textContent = c.name;
  $('#dDesc').textContent = c.desc || '';
  const w = c.items.reduce((s, i) => s + i.value * i.qty, 0);
  $('#dCount').textContent = `${c.items.length} item${c.items.length === 1 ? '' : 's'}, worth ${money(w)}`;
  renderItems();
  return true;
}

function renderItems() {
  const el = $('#items');
  const col = curCol();
  if (!col) return;
  if (!col.items.length) {
    el.innerHTML =
      '<div class="emptybox"><p>No items yet. Add your first card or car to start tracking its worth.</p>' +
      '<div class="row"><button class="primary" data-act="add" type="button">Add your first item</button></div></div>';
    return;
  }
  const q = state.q.trim().toLowerCase();
  const gain = (i) => (i.value - i.paid) * i.qty;
  const sorters = {
    value: (a, b) => b.value * b.qty - a.value * a.qty,
    gain: (a, b) => gain(b) - gain(a),
    new: (a, b) => (b.added || 0) - (a.added || 0),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  const list = col.items
    .filter((i) => (state.cat === 'all' || i.cat === state.cat) && i.name.toLowerCase().includes(q))
    .sort(sorters[state.sort]);
  if (!list.length) {
    el.innerHTML = '<div class="emptybox">No items match your search.</div>';
    return;
  }
  el.innerHTML = list
    .map((i) => {
      const cat = CATS.find((c) => c.id === i.cat) || CATS[0];
      const g = gain(i);
      return (
        `<article class="item" data-id="${esc(i.id)}"><div><h3>${esc(i.name)}</h3>` +
        `<p class="meta"><span class="tag ${cat.type}">${esc(cat.name)}</span> ${esc(i.cond)} · Qty ${i.qty}</p>` +
        (i.notes ? `<p class="note">${esc(i.notes)}</p>` : '') +
        `</div><div class="num"><b>${esc(money(i.value * i.qty))}</b><span class="${g >= 0 ? 'pos' : 'neg'}">${g >= 0 ? '+' : ''}${esc(money(g))}</span></div>` +
        `<div class="acts"><button class="btn-sm" data-act="edit" type="button">Edit</button><button class="btn-sm danger" data-act="del" type="button">Delete</button></div></article>`
      );
    })
    .join('');
}

function renderChart() {
  const h = state.data.history;
  const el = $('#chart');
  if (h.length < 2) {
    el.innerHTML = '<p class="empty">Add or edit items and your collection’s worth over time will appear here.</p>';
    return;
  }
  const W = 600, H = 170, P = 10;
  const vs = h.map((p) => p.v);
  let min = Math.min(...vs), max = Math.max(...vs);
  if (min === max) { min -= 1; max += 1; }
  const x = (i) => P + (i * (W - 2 * P)) / (h.length - 1);
  const y = (v) => H - P - ((v - min) / (max - min)) * (H - 2 * P);
  const pts = h.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  el.innerHTML =
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Collection worth over time">` +
    `<polygon points="${P},${H - P} ${pts} ${W - P},${H - P}" fill="rgba(216,178,48,.15)"/>` +
    `<polyline points="${pts}" fill="none" stroke="#d8b230" stroke-width="3" stroke-linejoin="round"/></svg>` +
    `<div class="axis"><span>${esc(dateStr(h[0].t))}</span><span>Now: ${esc(money(vs[vs.length - 1]))}</span></div>`;
}

function renderBreakdown() {
  const el = $('#breakdown');
  const total = totals().worth;
  const items = allItems();
  const rows = CATS.map((c) => ({
    c,
    v: items.filter((i) => i.cat === c.id).reduce((s, i) => s + i.value * i.qty, 0),
  })).filter((r) => r.v > 0);
  if (!rows.length) {
    el.innerHTML = '<p class="empty">Your brands will show here once you add items.</p>';
    return;
  }
  el.innerHTML = rows
    .sort((a, b) => b.v - a.v)
    .map((r) => `<div class="bar"><div><span>${esc(r.c.name)}</span><span>${esc(money(r.v))}</span></div><i style="width:${((r.v / total) * 100).toFixed(1)}%"></i></div>`)
    .join('');
}

function showDash() {
  const t = totals();
  $('#sWorth').textContent = money(t.worth);
  $('#sPaid').textContent = money(t.paid);
  const g = $('#sGain');
  g.textContent = (t.gain >= 0 ? '+' : '') + money(t.gain);
  g.className = t.gain >= 0 ? 'pos' : 'neg';
  $('#sCount').textContent = t.count;
  $('#currency').value = state.data.currency;
  renderChart();
  renderBreakdown();
}

/* ---------- Routing ---------- */
function route() {
  const h = location.hash || '#/';
  let v = 'home', arg;
  if (h === '#/profile') v = 'profile';
  else if (h === '#/new') v = 'new';
  else if (h === '#/dashboard') v = 'dash';
  else if (h.startsWith('#/c/')) { v = 'detail'; arg = decodeURIComponent(h.slice(4)); }

  if (v !== 'home' && !state.user) {
    location.hash = '#/';
    openAuth('login');
    return;
  }
  if (v === 'profile') showProfile();
  if (v === 'new') showNew();
  if (v === 'dash') showDash();
  if (v === 'detail' && !showDetail(arg)) return;
  for (const x of VIEWS) $('#view-' + x).hidden = x !== v;
  renderHeader(v);
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

/* ---------- Collections ---------- */
$('#drop').addEventListener('click', () => $('#cover').click());
$('#cover').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  if (f.size > 1.5 * 1024 * 1024) {
    $('#formErr').textContent = 'Choose a photo under 1.5 MB.';
    e.target.value = '';
    return;
  }
  const r = new FileReader();
  r.onload = () => {
    coverData = r.result;
    $('#formErr').textContent = '';
    $('#drop').innerHTML = `<img src="${coverData}" alt="Cover preview"><small>Click to change the photo</small>`;
  };
  r.readAsDataURL(f);
});

$('#newForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const name = String(fd.get('name')).trim();
  if (!name) { $('#formErr').textContent = 'Enter a collection name.'; return; }
  if (state.data.cols.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
    $('#formErr').textContent = 'You already have a collection with that name.';
    return;
  }
  state.data.cols.push({ id: uid(), name, desc: String(fd.get('desc')).trim(), cover: coverData, items: [] });
  if (!persist()) { state.data.cols.pop(); return; }
  flash = `${name} was added.`;
  go('#/profile');
});

$('#editProfile').addEventListener('click', () => {
  const n = prompt('Profile name', state.data.profile);
  if (n && n.trim()) {
    state.data.profile = n.trim().slice(0, 40);
    persist();
    showProfile();
    toast('Profile updated.');
  }
});

$('#delCol').addEventListener('click', () => {
  const c = curCol();
  if (c && confirm('Delete "' + c.name + '" and its ' + c.items.length + ' items?')) {
    state.data.cols = state.data.cols.filter((x) => x !== c);
    state.cur = null;
    snapshot();
    persist();
    go('#/profile');
    toast('Collection deleted.');
  }
});

$('#cols').addEventListener('click', (e) => {
  if (e.target.closest('[data-act="sample"]')) loadSamples();
});

/* ---------- Items ---------- */
function openItem(id) {
  const f = $('#itemForm');
  f.reset();
  f.dataset.id = id || '';
  $('#itemTitle').textContent = id ? 'Edit item' : 'Add item';
  if (id) {
    const col = curCol();
    const it = col && col.items.find((i) => i.id === id);
    if (!it) return;
    for (const k of ['name', 'cat', 'cond', 'qty', 'paid', 'value', 'notes']) f.elements[k].value = it[k] ?? '';
  }
  $('#itemDialog').showModal();
}

$('#itemForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const fd = new FormData(f);
  const name = String(fd.get('name')).trim();
  const col = curCol();
  if (!name || !col) return;
  const id = f.dataset.id;
  const old = col.items.find((i) => i.id === id);
  const item = {
    id: id || uid(),
    name: name.slice(0, 80),
    cat: CATS.some((c) => c.id === fd.get('cat')) ? fd.get('cat') : CATS[0].id,
    cond: CONDITIONS.includes(fd.get('cond')) ? fd.get('cond') : 'Near mint',
    qty: Math.min(9999, Math.max(1, parseInt(fd.get('qty'), 10) || 1)),
    paid: Math.max(0, parseFloat(fd.get('paid')) || 0),
    value: Math.max(0, parseFloat(fd.get('value')) || 0),
    notes: String(fd.get('notes')).trim().slice(0, 200),
    added: old ? old.added : Date.now(),
  };
  if (old) col.items[col.items.indexOf(old)] = item;
  else col.items.push(item);
  snapshot();
  persist();
  $('#itemDialog').close();
  showDetail(state.cur);
  toast(old ? 'Item updated.' : 'Item added.');
});

$('#items').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'add') return openItem();
  const row = b.closest('.item');
  const id = row ? row.dataset.id : null;
  if (b.dataset.act === 'edit') openItem(id);
  else if (b.dataset.act === 'del') {
    const col = curCol();
    const it = col && col.items.find((i) => i.id === id);
    if (it && confirm('Delete "' + it.name + '"?')) {
      col.items = col.items.filter((i) => i.id !== id);
      snapshot();
      persist();
      showDetail(state.cur);
      toast('Item deleted.');
    }
  }
});

/* ---------- Samples, export & import ---------- */
function loadSamples() {
  const mk = (name, cat, cond, paid, value) => ({
    id: uid(), name, cat, cond, qty: 1, paid, value, notes: 'Sample item. Edit or delete me.', added: Date.now(),
  });
  state.data.cols.push(
    {
      id: uid(), name: 'Trading cards', desc: 'Illustrated favorites from the binder.', cover: '',
      items: [
        mk('Dragapult ex 165/131', 'pokemon', 'Near mint', 6, 12),
        mk('Dark Magician LOCH-JP001', 'yugioh', 'Mint', 20, 35),
        mk('Stardust Sanctuary LOCH-JP007', 'yugioh', 'Mint', 40, 90),
      ],
    },
    {
      id: uid(), name: 'Die-cast cars', desc: 'Pocket-sized classics.', cover: '',
      items: [mk('Ferrari F40', 'hotwheels', 'Mint', 8, 25), mk('Toyota Supra', 'tomica', 'Excellent', 15, 24)],
    }
  );
  snapshot();
  persist();
  showProfile();
  toast('Sample collections added. Edit the values to match yours.');
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCsv() {
  const cell = (v) => {
    let s = String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s; // avoid spreadsheet formula injection
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const rows = [['Collection', 'Name', 'Brand', 'Condition', 'Quantity', 'Paid each', 'Worth each', 'Notes']];
  for (const c of state.data.cols) {
    for (const i of c.items) {
      const cat = CATS.find((x) => x.id === i.cat);
      rows.push([c.name, i.name, cat ? cat.name : i.cat, i.cond, i.qty, i.paid, i.value, i.notes]);
    }
  }
  download('collechive-collection.csv', rows.map((r) => r.map(cell).join(',')).join('\n'), 'text/csv');
}

function cleanItem(r) {
  if (!r || typeof r.name !== 'string' || !CATS.some((c) => c.id === r.cat)) return null;
  return {
    id: uid(),
    name: r.name.slice(0, 80),
    cat: r.cat,
    cond: CONDITIONS.includes(r.cond) ? r.cond : 'Near mint',
    qty: Math.min(9999, Math.max(1, parseInt(r.qty, 10) || 1)),
    paid: Math.max(0, Number(r.paid) || 0),
    value: Math.max(0, Number(r.value) || 0),
    notes: typeof r.notes === 'string' ? r.notes.slice(0, 200) : '',
    added: Date.now(),
  };
}

function importBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const p = JSON.parse(reader.result);
      let cols;
      if (p && Array.isArray(p.cols)) {
        cols = p.cols
          .slice(0, 200)
          .filter((c) => c && typeof c.name === 'string')
          .map((c) => ({
            id: uid(),
            name: c.name.slice(0, 40),
            desc: String(c.desc || '').slice(0, 140),
            cover: typeof c.cover === 'string' && c.cover.startsWith('data:image/') ? c.cover : '',
            items: (Array.isArray(c.items) ? c.items : []).slice(0, 5000).map(cleanItem).filter(Boolean),
          }));
      } else {
        // Older backups were a flat list of items.
        const arr = Array.isArray(p) ? p : p && p.items;
        if (!Array.isArray(arr)) throw new Error('bad');
        cols = [{ id: uid(), name: 'Imported items', desc: '', cover: '', items: arr.slice(0, 5000).map(cleanItem).filter(Boolean) }];
      }
      if (!confirm('Restoring replaces your current collections. Continue?')) return;
      state.data.cols = cols;
      if (p && CURRENCIES.includes(p.currency)) state.data.currency = p.currency;
      if (p && typeof p.profile === 'string' && p.profile.trim()) state.data.profile = p.profile.slice(0, 40);
      if (p && Array.isArray(p.history)) {
        state.data.history = p.history
          .filter((h) => h && Number.isFinite(h.t) && Number.isFinite(h.v))
          .slice(-200)
          .map((h) => ({ t: h.t, v: h.v }));
      }
      snapshot();
      persist();
      showDash();
      toast('Backup restored.');
    } catch {
      toast('That file is not a valid Collechive backup.');
    }
  };
  reader.readAsText(file);
}

/* ---------- Wiring ---------- */
function fillSelect(sel, options, withAll) {
  sel.innerHTML =
    (withAll ? '<option value="all">All brands</option>' : '') +
    options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
}

function init() {
  fillSelect($('#fCat'), CATS.map((c) => [c.id, c.name]), true);
  fillSelect($('#itemCat'), CATS.map((c) => [c.id, c.name]));
  fillSelect($('#itemCond'), CONDITIONS.map((c) => [c, c]));
  $('#itemCond').value = 'Near mint';
  fillSelect($('#currency'), CURRENCIES.map((c) => [c, c]));

  $('#nav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-nav]');
    if (!b) return;
    if (b.dataset.nav === 'logout') signOut();
    else openAuth('login');
  });
  $('#ctaMain').addEventListener('click', () => {
    if (state.user) go('#/profile');
    else openAuth('signup');
  });
  $('#ctaSecond').addEventListener('click', () => openAuth('login'));
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-close]');
    if (c) c.closest('dialog').close();
  });

  $('#addBtn').addEventListener('click', () => openItem());
  $('#q').addEventListener('input', (e) => { state.q = e.target.value; renderItems(); });
  $('#fCat').addEventListener('change', (e) => { state.cat = e.target.value; renderItems(); });
  $('#fSort').addEventListener('change', (e) => { state.sort = e.target.value; renderItems(); });
  $('#currency').addEventListener('change', (e) => {
    state.data.currency = e.target.value;
    persist();
    showDash();
  });

  $('#expCsv').addEventListener('click', exportCsv);
  $('#expJson').addEventListener('click', () =>
    download(
      'collechive-backup.json',
      JSON.stringify({ profile: state.data.profile, currency: state.data.currency, cols: state.data.cols, history: state.data.history }, null, 2),
      'application/json'
    )
  );
  $('#impBtn').addEventListener('click', () => $('#impFile').click());
  $('#impFile').addEventListener('change', (e) => {
    if (e.target.files[0]) importBackup(e.target.files[0]);
    e.target.value = '';
  });

  // Restore a saved session
  const email = store.get(KEY.session, null);
  const users = store.get(KEY.users, {});
  if (email && users[email]) signIn(email, users[email]);
  route();
}

init();