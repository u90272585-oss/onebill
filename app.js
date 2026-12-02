'use strict';
const KEY = 'onebill_v2';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// деньги храним в тиынах (целые числа), чтобы не было ошибок округления
const toCents = v => { const x = parseFloat(String(v).replace(/\s/g, '').replace(',', '.')); return isFinite(x) ? Math.round(x * 100) : NaN; };
const fmt = c => (c / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₸';
const hue = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const av = n => `<span class="av" style="--h:${hue(n)}">${esc((n.trim()[0] || '?').toUpperCase())}</span>`;
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/* ---------- STATE ---------- */
let state = load();
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.groups)) return s; } catch (e) {}
  return { userName: '', groups: [], currentId: null };
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
const cur = () => state.groups.find(g => g.id === state.currentId) || state.groups[0];

/* ---------- ЛОГИКА ---------- */
function equalShares(amount, names) {
  const n = names.length, base = Math.floor(amount / n);
  let rem = amount - base * n;
  const r = {};
  names.forEach(x => { r[x] = base + (rem > 0 ? 1 : 0); if (rem > 0) rem--; });
  return r;
}
function balances(g) {
  const b = {};
  g.members.forEach(m => b[m] = 0);
  g.expenses.forEach(e => {
    b[e.payer] = (b[e.payer] || 0) + e.amount;
    Object.entries(e.shares).forEach(([n, s]) => b[n] = (b[n] || 0) - s);
  });
  return b;
}
// US-09: жадная минимизация числа переводов
function transfers(b) {
  const cr = [], db = [];
  Object.entries(b).forEach(([n, v]) => { if (v > 0) cr.push({ n, v }); else if (v < 0) db.push({ n, v: -v }); });
  cr.sort((a, b) => b.v - a.v); db.sort((a, b) => b.v - a.v);
  const out = []; let i = 0, j = 0;
  while (i < db.length && j < cr.length) {
    const x = Math.min(db[i].v, cr[j].v);
    out.push({ from: db[i].n, to: cr[j].n, amount: x });
    db[i].v -= x; cr[j].v -= x;
    if (!db[i].v) i++; if (!cr[j].v) j++;
  }
  return out;
}
const tKey = t => `${t.from}|${t.to}|${t.amount}`;

/* ---------- ЭКРАНЫ ---------- */
const TEMPLATES = [
  { e: '✈️', t: 'Поездка' }, { e: '🍽', t: 'Ужин' }, { e: '🏠', t: 'Квартира' },
  { e: '⛺', t: 'Поход' }, { e: '🎉', t: 'Вечеринка' }, { e: '🎬', t: 'Кино' }
];
function showOnboarding() {
  $('#app').classList.add('hidden');
  $('#onboarding').classList.remove('hidden');
  $('#ob-name').value = state.userName || '';
  $('#ob-error').textContent = '';
}
function showApp() {
  $('#onboarding').classList.add('hidden');
  $('#app').classList.remove('hidden');
  render();
}
$('#ob-templates').innerHTML = TEMPLATES.map(x => `<button type="button" class="chip" data-t="${esc(x.e + ' ' + x.t)}">${x.e} ${x.t}</button>`).join('');
$('#ob-templates').addEventListener('click', e => {
  const b = e.target.closest('[data-t]'); if (!b) return;
  $('#ob-title').value = b.dataset.t; $('#ob-title').focus();
});

$('#ob-form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#ob-name').value.trim(), title = $('#ob-title').value.trim();
  const err = t => $('#ob-error').textContent = t;
  if (!name) return err('Введите своё имя');
  if (!title) return err('Введите название события или выберите шаблон');
  const others = [];
  $('#ob-members').value.split(/[,;\n]/).map(s => s.trim()).filter(Boolean).forEach(n => {
    if (!sameName(n, name) && !others.some(o => sameName(o, n))) others.push(n);
  });
  if (!others.length) return err('Добавьте хотя бы одного участника через запятую');
  state = { userName: name, groups: [], currentId: null };
  const g = { id: uid(), name: title, members: [name, ...others], expenses: [], settled: {} };
  state.groups.push(g); state.currentId = g.id; save(); showApp();
});

// нейтральное демо
$('#ob-demo').addEventListener('click', () => {
  const me = $('#ob-name').value.trim() || 'Я';
  const m = [me, 'Участник А', 'Участник Б', 'Участник В'];
  const d = 864e5, now = Date.now();
  const mk = (desc, amount, payer, names, date) => ({ id: uid(), desc, amount, payer, mode: 'equal', shares: equalShares(amount, names), date });
  const g = {
    id: uid(), name: '🏕 Поездка на выходные', members: m, settled: {},
    expenses: [
      mk('Аренда домика', 6000000, m[1], m, now - 3 * d),
      mk('Продукты', 1850000, m[2], m, now - 2 * d),
      mk('Такси', 1200000, me, [me, m[1]], now - 2 * d),
      { id: uid(), desc: 'Ужин в кафе', amount: 2400000, payer: m[3], mode: 'amounts', date: now - d,
        shares: { [me]: 800000, [m[2]]: 1000000, [m[3]]: 600000 } }
    ]
  };
  state = { userName: me, groups: [g], currentId: g.id }; save(); showApp();
});

/* ---------- РЕНДЕР ---------- */
function render() {
  const g = cur(); if (!g) return showOnboarding();
  state.currentId = g.id;
  $('#user-label').textContent = state.userName;
  $('#group-select').innerHTML = state.groups.map(x => `<option value="${x.id}" ${x.id === g.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');

  const total = g.expenses.reduce((s, e) => s + e.amount, 0);
  $('#summary').innerHTML = `
    <div class="stat"><small>Всего потрачено</small><b>${fmt(total)}</b></div>
    <div class="stat"><small>Расходов</small><b>${g.expenses.length}</b></div>
    <div class="stat"><small>Участников</small><b>${g.members.length}</b></div>`;
  $('#members').innerHTML = g.members.map(n => `<span class="chip member">${av(n)}${esc(n)}</span>`).join('');

  renderExpenses(g); renderBalances(g); renderTransfers(g);
}
function renderExpenses(g) {
  const list = [...g.expenses].sort((a, b) => b.date - a.date);
  $('#expenses').innerHTML = list.length ? list.map(e => {
    const modeTxt = { equal: 'поровну', amounts: 'по суммам', parts: 'по долям' }[e.mode] || 'поровну';
    const who = Object.keys(e.shares).length;
    return `<article class="item">
      ${av(e.payer)}
      <div class="body">
        <div class="t">${esc(e.desc)}<span class="badge">${modeTxt}</span></div>
        <div class="s">Платил(а) ${esc(e.payer)} · ${new Date(e.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} · делим на ${who}</div>
        <div class="acts"><button class="mini" data-edit="${e.id}">✏️ Изменить</button><button class="mini del" data-del="${e.id}">🗑 Удалить</button></div>
      </div>
      <div class="amt">${fmt(e.amount)}</div>
    </article>`;
  }).join('') : `<div class="empty"><b>🧾</b>Пока нет расходов.<br>Нажмите «+ Расход», чтобы добавить первый.</div>`;
}
function renderBalances(g) {
  const b = balances(g);
  $('#balances').innerHTML = g.members.map(n => {
    const v = b[n] || 0;
    const [cls, txt] = v > 0 ? ['pos', `получит ${fmt(v)}`] : v < 0 ? ['neg', `должен(на) ${fmt(-v)}`] : ['zero', 'всё ровно · 0 ₸'];
    return `<div class="item">${av(n)}<div class="body"><div class="t">${esc(n)}</div></div><div class="amt ${cls}">${txt}</div></div>`;
  }).join('');
}
function renderTransfers(g) {
  const list = transfers(balances(g));
  const done = list.filter(t => g.settled[tKey(t)]).length;
  if (!list.length) {
    $('#transfers').innerHTML = `<div class="empty"><b>🎉</b>Долгов нет — никто никому ничего не должен.</div>`; return;
  }
  const pct = Math.round(done / list.length * 100);
  $('#transfers').innerHTML = `
    <div class="s muted" style="margin-bottom:6px;font-weight:600">Погашено ${done} из ${list.length}</div>
    <div class="progress"><i style="width:${pct}%"></i></div>` +
    list.map(t => {
      const ok = !!g.settled[tKey(t)];
      return `<div class="item tr ${ok ? 'done' : ''}">
        ${av(t.from)}
        <div class="flow">${esc(t.from)} → ${esc(t.to)}<small>минимум переводов</small></div>
        <div class="amt">${fmt(t.amount)}</div>
        <button class="btn sm ${ok ? 'paid' : 'soft'}" data-settle="${esc(tKey(t))}">${ok ? '✓ Погашено' : 'Отметить'}</button>
      </div>`;
    }).join('') + (done === list.length ? `<div class="empty"><b>🎉</b>Все долги закрыты!</div>` : '');
}

/* ---------- СОБЫТИЯ ---------- */
$('#group-select').addEventListener('change', e => { state.currentId = e.target.value; save(); render(); });
$$('.tab').forEach(t => t.addEventListener('click', () => {
  $$('.tab').forEach(x => x.classList.toggle('active', x === t));
  ['expenses', 'balances', 'transfers'].forEach(n => $('#panel-' + n).classList.toggle('hidden', n !== t.dataset.tab));
}));
$('#expenses').addEventListener('click', e => {
  const ed = e.target.closest('[data-edit]'), de = e.target.closest('[data-del]');
  if (ed) openExpense(ed.dataset.edit);
  if (de && confirm('Удалить этот расход? Балансы пересчитаются.')) {
    const g = cur(); g.expenses = g.expenses.filter(x => x.id !== de.dataset.del);
    save(); render(); toast('Расход удалён');
  }
});
$('#transfers').addEventListener('click', e => {
  const b = e.target.closest('[data-settle]'); if (!b) return;
  const g = cur(), k = b.dataset.settle;
  if (g.settled[k]) delete g.settled[k]; else g.settled[k] = true;
  save(); renderTransfers(g);
});

/* ---------- МОДАЛКИ ---------- */
const openModal = id => $('#' + id).classList.add('open');
const closeModals = () => $$('.modal').forEach(m => m.classList.remove('open'));
$$('[data-close]').forEach(b => b.addEventListener('click', closeModals));
$$('.modal').forEach(m => m.addEventListener('mousedown', e => { if (e.target === m) closeModals(); }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModals(); });
let toastT;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2200); }

// US-01 группа
$('#btn-add-group').addEventListener('click', () => { $('#g-name').value = ''; $('#g-error').textContent = ''; openModal('m-group'); setTimeout(() => $('#g-name').focus(), 50); });
$('#f-group').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#g-name').value.trim();
  if (!name) return $('#g-error').textContent = 'Введите название группы';
  if (state.groups.some(g => sameName(g.name, name))) return $('#g-error').textContent = 'Группа с таким названием уже есть';
  const g = { id: uid(), name, members: [state.userName], expenses: [], settled: {} };
  state.groups.push(g); state.currentId = g.id; save(); closeModals(); render(); toast('Группа создана');
});

// US-02 участник
$('#btn-add-member').addEventListener('click', () => { $('#m-name').value = ''; $('#m-error').textContent = ''; openModal('m-member'); setTimeout(() => $('#m-name').focus(), 50); });
$('#f-member').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#m-name').value.trim(), g = cur();
  if (!name) return $('#m-error').textContent = 'Введите имя участника';
  if (g.members.some(m => sameName(m, name))) return $('#m-error').textContent = 'Такой участник уже есть в группе';
  g.members.push(name); save(); closeModals(); render(); toast('Участник добавлен');
});

// меню
$('#btn-menu').addEventListener('click', () => openModal('m-menu'));
$('#mn-delgroup').addEventListener('click', () => {
  const g = cur(); if (!confirm(`Удалить группу «${g.name}» вместе с расходами?`)) return;
  state.groups = state.groups.filter(x => x.id !== g.id); state.currentId = state.groups[0]?.id || null;
  save(); closeModals(); state.groups.length ? render() : showOnboarding();
});
$('#mn-reset').addEventListener('click', () => {
  if (!confirm('Удалить ВСЕ данные и начать заново?')) return;
  localStorage.removeItem(KEY); state = load(); closeModals(); showOnboarding();
});

/* ---------- РАСХОД (US-03, 04, 07, 08) ---------- */
let mode = 'equal', editId = null;

function openExpense(id) {
  const g = cur(); editId = id || null;
  const e = id ? g.expenses.find(x => x.id === id) : null;
  $('#e-title').textContent = e ? 'Редактирование расхода' : 'Новый расход';
  $('#e-desc').value = e ? e.desc : '';
  $('#e-amount').value = e ? e.amount / 100 : '';
  $('#e-payer').innerHTML = g.members.map(m => `<option ${((e ? e.payer : state.userName) === m) ? 'selected' : ''}>${esc(m)}</option>`).join('');
  $('#e-error').textContent = '';
  mode = e ? (e.mode || 'equal') : 'equal';
  buildRows(g, e);
  setMode(mode, true);
  openModal('m-expense');
  if (!e) setTimeout(() => $('#e-desc').focus(), 50);
}
function buildRows(g, e) {
  $('#e-parts').innerHTML = g.members.map(n => {
    const on = e ? n in e.shares : true;
    let val = '';
    if (e && on) val = e.mode === 'amounts' ? e.shares[n] / 100 : e.mode === 'parts' ? (e.weights?.[n] ?? 1) : '';
    return `<div class="part-row ${on ? 'on' : ''}" data-n="${esc(n)}">
      <label><input type="checkbox" ${on ? 'checked' : ''}>${av(n)}<span>${esc(n)}</span></label>
      <span class="share"></span>
      <input class="pv" type="text" inputmode="decimal" placeholder="0" value="${val}">
    </div>`;
  }).join('');
}
function setMode(m, keep) {
  mode = m;
  $$('#e-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  $('#e-parts').className = 'parts mode-' + m;
  if (!keep) {
    const amount = toCents($('#e-amount').value);
    const rows = $$('#e-parts .part-row.on');
    const eq = amount > 0 && rows.length ? equalShares(amount, rows.map(r => r.dataset.n)) : {};
    $$('#e-parts .part-row').forEach(r => {
      r.querySelector('.pv').value = m === 'parts' ? '1' : m === 'amounts' ? (eq[r.dataset.n] ? eq[r.dataset.n] / 100 : '') : '';
    });
  }
  updateHint();
}
function selectedRows() {
  return $$('#e-parts .part-row').filter(r => r.querySelector('input[type=checkbox]').checked)
    .map(r => ({ n: r.dataset.n, v: r.querySelector('.pv').value }));
}
// возвращает {shares, weights} либо {error}
function collectSplit(amount) {
  const sel = selectedRows();
  if (!sel.length) return { error: 'Выберите хотя бы одного участника расхода' };
  if (mode === 'equal') return { shares: equalShares(amount, sel.map(s => s.n)) };
  if (mode === 'amounts') {
    const shares = {}; let sum = 0;
    for (const s of sel) {
      const c = toCents(s.v);
      if (!(c > 0)) return { error: `Укажите сумму для «${s.n}»` };
      shares[s.n] = c; sum += c;
    }
    if (sum !== amount) return { error: `Сумма долей ${fmt(sum)} не равна сумме расхода ${fmt(amount)}` };
    return { shares };
  }
  const weights = {}; let total = 0;
  for (const s of sel) {
    const w = parseFloat(String(s.v).replace(',', '.'));
    if (!(w > 0)) return { error: `Укажите долю для «${s.n}»` };
    weights[s.n] = w; total += w;
  }
  const shares = {}; let used = 0;
  sel.forEach(s => { shares[s.n] = Math.floor(amount * weights[s.n] / total); used += shares[s.n]; });
  let rem = amount - used;
  for (const s of sel) { if (rem <= 0) break; shares[s.n]++; rem--; }
  return { shares, weights };
}
function updateHint() {
  const h = $('#e-hint'), amount = toCents($('#e-amount').value), sel = selectedRows();
  h.className = 'hint';
  $$('#e-parts .part-row').forEach(r => r.classList.toggle('on', r.querySelector('input[type=checkbox]').checked));
  $$('#e-parts .share').forEach(s => s.textContent = '');
  if (!(amount > 0)) { h.textContent = 'Введите сумму, чтобы увидеть расчёт'; return; }
  if (!sel.length) { h.textContent = 'Никто не выбран'; return; }
  if (mode === 'equal') {
    const sh = equalShares(amount, sel.map(s => s.n));
    $$('#e-parts .part-row').forEach(r => { if (sh[r.dataset.n] != null) r.querySelector('.share').textContent = fmt(sh[r.dataset.n]); });
    h.textContent = `Каждый платит ≈ ${fmt(Math.round(amount / sel.length))}`;
  } else if (mode === 'amounts') {
    const sum = sel.reduce((s, x) => s + (toCents(x.v) || 0), 0), diff = amount - sum;
    h.textContent = diff === 0 ? `✓ Сходится: ${fmt(sum)}` : `Распределено ${fmt(sum)} из ${fmt(amount)} · осталось ${fmt(diff)}`;
    h.classList.add(diff === 0 ? 'ok' : 'bad');
  } else {
    const r = collectSplit(amount);
    if (r.shares) { h.textContent = 'Доли пересчитаны в суммы автоматически'; }
    else h.textContent = '';
  }
}
$('#e-mode').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });
$('#e-parts').addEventListener('input', updateHint);
$('#e-parts').addEventListener('change', updateHint);
$('#e-amount').addEventListener('input', updateHint);
$('#btn-add-expense').addEventListener('click', () => openExpense(null));

$('#f-expense').addEventListener('submit', ev => {
  ev.preventDefault();
  const g = cur(), err = t => $('#e-error').textContent = t;
  const desc = $('#e-desc').value.trim(), amount = toCents($('#e-amount').value), payer = $('#e-payer').value;
  if (!desc) return err('Введите описание расхода');
  if (!(amount > 0)) return err('Сумма должна быть числом больше 0');
  if (!payer) return err('Выберите плательщика');
  const r = collectSplit(amount);
  if (r.error) return err(r.error);
  const data = { desc, amount, payer, mode, shares: r.shares, weights: r.weights };
  if (editId) {
    const i = g.expenses.findIndex(x => x.id === editId);
    g.expenses[i] = { ...g.expenses[i], ...data };
    g.settled = {}; // балансы изменились — статусы переводов сбрасываем
  } else {
    g.expenses.push({ id: uid(), date: Date.now(), ...data });
    g.settled = {};
  }
  save(); closeModals(); render(); toast(editId ? 'Расход обновлён' : 'Расход добавлен');
});

/* ---------- СТАРТ ---------- */
if (state.groups.length > 0 && state.userName) showApp(); else showOnboarding();