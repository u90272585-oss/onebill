const STORAGE_KEY = 'onebill_state_v1';

const defaultState = {
  currentGroupId: 'almaty',
  groups: [
    {
      id: 'almaty',
      name: 'Поездка в Алматы',
      members: [
        { id: 'perizat', name: 'Перизат', avatarClass: 'a1' },
        { id: 'uldana', name: 'Улдана', avatarClass: 'a2' },
        { id: 'arina', name: 'Арина', avatarClass: 'a3' }
      ],
      expenses: [
        {
          id: 'e1',
          title: 'Отель на 3 ночи',
          amount: 45000,
          paidBy: 'perizat',
          date: '15 нояб',
          icon: '🏨',
          splitType: 'equal',
          participantIds: ['perizat', 'uldana', 'arina']
        },
        {
          id: 'e2',
          title: 'Такси из аэропорта',
          amount: 9000,
          paidBy: 'uldana',
          date: '15 нояб',
          icon: '🚕',
          splitType: 'equal',
          participantIds: ['perizat', 'uldana', 'arina']
        },
        {
          id: 'e3',
          title: 'Ужин в ресторане',
          amount: 21000,
          paidBy: 'arina',
          date: '16 нояб',
          icon: '🍽️',
          splitType: 'equal',
          participantIds: ['perizat', 'uldana', 'arina']
        },
        {
          id: 'e4',
          title: 'Билеты на Кок-Тобе',
          amount: 6000,
          paidBy: 'uldana',
          date: '16 нояб',
          icon: '🎡',
          splitType: 'equal',
          participantIds: ['perizat', 'uldana', 'arina']
        },
        {
          id: 'e5',
          title: 'Продукты',
          amount: 12000,
          paidBy: 'uldana',
          date: '17 нояб',
          icon: '🛒',
          splitType: 'equal',
          participantIds: ['perizat', 'uldana', 'arina']
        }
      ],
      settledKeys: ['uldana->perizat:4000']
    },
    {
      id: 'flat',
      name: 'Квартира',
      members: [
        { id: 'perizat', name: 'Перизат', avatarClass: 'a1' },
        { id: 'uldana', name: 'Улдана', avatarClass: 'a2' },
        { id: 'arina', name: 'Арина', avatarClass: 'a3' }
      ],
      expenses: [],
      settledKeys: []
    },
    {
      id: 'bday',
      name: 'День рождения Арины',
      members: [
        { id: 'perizat', name: 'Перизат', avatarClass: 'a1' },
        { id: 'uldana', name: 'Улдана', avatarClass: 'a2' },
        { id: 'arina', name: 'Арина', avatarClass: 'a3' }
      ],
      expenses: [],
      settledKeys: []
    }
  ]
};

let state = loadState();
let currentSplitType = 'equal';

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    const parsed = JSON.parse(raw);
    if (!parsed.groups || !parsed.groups.length) return structuredClone(defaultState);
    return parsed;
  } catch {
    return structuredClone(defaultState);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getCurrentGroup() {
  return state.groups.find(g => g.id === state.currentGroupId) || state.groups[0];
}

function formatKzt(num) {
  const rounded = Math.round(num);
  return rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸';
}

function pickIcon(title) {
  const t = title.toLowerCase();
  if (t.includes('отел') || t.includes('гостин') || t.includes('жиль') || t.includes('кварт')) return '🏨';
  if (t.includes('такси') || t.includes('убер') || t.includes('билет') || t.includes('дорог') || t.includes('бенз')) return '🚕';
  if (t.includes('еда') || t.includes('ужин') || t.includes('обед') || t.includes('кафе') || t.includes('рестор') || t.includes('кофе')) return '🍽️';
  if (t.includes('продукт') || t.includes('магаз') || t.includes('супермарк')) return '🛒';
  return '💸';
}

function formatTodayShort() {
  const months = ['янв', 'февр', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сент', 'окт', 'нояб', 'дек'];
  const now = new Date();
  return `${now.getDate()} ${months[now.getMonth()]}`;
}

function calculateBalances(group) {
  const paidMap = {};
  const owedMap = {};
  group.members.forEach(m => {
    paidMap[m.id] = 0;
    owedMap[m.id] = 0;
  });

  group.expenses.forEach(exp => {
    if (paidMap[exp.paidBy] !== undefined) {
      paidMap[exp.paidBy] += exp.amount;
    }

    const targets = (exp.participantIds && exp.participantIds.length)
      ? exp.participantIds.filter(id => owedMap[id] !== undefined)
      : group.members.map(m => m.id);

    if (!targets.length) return;

    if (exp.splitType === 'shares' && exp.shares) {
      const totalShares = targets.reduce((sum, id) => sum + (Number(exp.shares[id]) || 0), 0);
      if (totalShares > 0) {
        targets.forEach(id => {
          const part = (exp.amount * (Number(exp.shares[id]) || 0)) / totalShares;
          owedMap[id] += part;
        });
        return;
      }
    }

    const share = exp.amount / targets.length;
    targets.forEach(id => {
      owedMap[id] += share;
    });
  });

  return group.members.map(m => {
    const paid = Math.round(paidMap[m.id] || 0);
    const owed = Math.round(owedMap[m.id] || 0);
    const net = paid - owed;
    return { ...m, paid, owed, net };
  });
}

function calculateTransfers(balances) {
  const debtors = balances
    .filter(b => b.net < 0)
    .map(b => ({ id: b.id, name: b.name, amount: Math.abs(b.net) }))
    .sort((a, b) => b.amount - a.amount);

  const creditors = balances
    .filter(b => b.net > 0)
    .map(b => ({ id: b.id, name: b.name, amount: b.net }))
    .sort((a, b) => b.amount - a.amount);

  const transfers = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i];
    const c = creditors[j];
    const sum = Math.min(d.amount, c.amount);
    if (sum > 0) {
      transfers.push({
        fromId: d.id,
        fromName: d.name,
        toId: c.id,
        toName: c.name,
        amount: sum,
        key: `${d.fromId || d.id}->${c.id}:${sum}`
      });
    }
    d.amount -= sum;
    c.amount -= sum;
    if (d.amount === 0) i++;
    if (c.amount === 0) j++;
  }

  return transfers;
}

function renderAll() {
  const group = getCurrentGroup();
  saveState();

  // Селект групп
  const groupSelect = document.getElementById('groupSelect');
  groupSelect.innerHTML = state.groups
    .map(g => `<option value="${g.id}" ${g.id === group.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`)
    .join('');

  // Заголовок группы и сводка
  const totalAmount = group.expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const headTitle = document.querySelector('.group-head h1');
  const headMuted = document.querySelector('.group-head .muted');
  headTitle.textContent = group.name;
  headMuted.textContent = `${group.members.length} участника · ${group.expenses.length} расходов · всего ${formatKzt(totalAmount)}`;

  const balances = calculateBalances(group);
  renderBalanceTab(balances);
  renderHistoryTab(group);
  renderMembersTab(group);
  renderSettleTab(group, balances);
  syncExpenseModalOptions(group);
}

function renderBalanceTab(balances) {
  const cardsEl = document.querySelector('#tab-balance .cards');
  cardsEl.innerHTML = balances.map(b => {
    let amountClass = '';
    let amountText = '0 ₸';
    if (b.net > 0) {
      amountClass = 'plus';
      amountText = `+ ${formatKzt(b.net)}`;
    } else if (b.net < 0) {
      amountClass = 'minus';
      amountText = `− ${formatKzt(Math.abs(b.net))}`;
    }
    return `
      <div class="card">
        <div class="avatar ${b.avatarClass}">${escapeHtml(b.name.charAt(0).toUpperCase())}</div>
        <div class="card-info">
          <strong>${escapeHtml(b.name)}</strong>
          <span class="muted">заплатил(а) ${formatKzt(b.paid)}</span>
        </div>
        <div class="amount ${amountClass}">${amountText}</div>
      </div>
    `;
  }).join('');
}

function renderHistoryTab(group) {
  const listEl = document.querySelector('#tab-history .list');
  if (!group.expenses.length) {
    listEl.innerHTML = `<li class="row"><div class="row-info"><strong>Расходов пока нет</strong><span class="muted">Нажмите «+ Добавить расход», чтобы внести первую трату</span></div></li>`;
    return;
  }

  const memberMap = Object.fromEntries(group.members.map(m => [m.id, m.name]));

  listEl.innerHTML = [...group.expenses].reverse().map(exp => {
    const payerName = memberMap[exp.paidBy] || 'Участник';
    const count = (exp.participantIds && exp.participantIds.length) ? exp.participantIds.length : group.members.length;
    const splitLabel = exp.splitType === 'shares' ? 'по долям' : `делится на ${count}`;
    return `
      <li class="row">
        <div class="icon">${exp.icon || '💸'}</div>
        <div class="row-info">
          <strong>${escapeHtml(exp.title)}</strong>
          <span class="muted">Заплатил(а) ${escapeHtml(payerName)} · ${escapeHtml(exp.date || '')} · ${splitLabel}</span>
        </div>
        <div class="row-sum">${formatKzt(exp.amount)}</div>
      </li>
    `;
  }).join('');
}

function renderMembersTab(group) {
  const listEl = document.querySelector('#tab-members .list');
  listEl.innerHTML = group.members.map(m => `
    <li class="row">
      <div class="avatar ${m.avatarClass}">${escapeHtml(m.name.charAt(0).toUpperCase())}</div>
      <div class="row-info"><strong>${escapeHtml(m.name)}</strong></div>
    </li>
  `).join('');
}

function renderSettleTab(group, balances) {
  const listEl = document.querySelector('#tab-settle .list');
  const transfers = calculateTransfers(balances);
  const settledSet = new Set(group.settledKeys || []);

  if (!transfers.length) {
    listEl.innerHTML = `<li class="row done"><div class="icon">✅</div><div class="row-info"><strong>Все расчёты сбалансированы</strong><span class="muted">Открытых переводов нет</span></div><div class="row-sum">0 ₸</div></li>`;
    return;
  }

  listEl.innerHTML = transfers.map(tr => {
    const isDone = settledSet.has(tr.key);
    return `
      <li class="row ${isDone ? 'done' : ''}">
        <div class="icon">${isDone ? '✅' : '➡️'}</div>
        <div class="row-info">
          <strong>${escapeHtml(tr.fromName)} → ${escapeHtml(tr.toName)}</strong>
          <span class="muted">${isDone ? 'Погашено' : 'Нужно перевести'}</span>
        </div>
        <div class="row-sum">${formatKzt(tr.amount)}</div>
        ${isDone ? '' : `<button class="btn btn-light small settle-btn" data-key="${escapeHtml(tr.key)}">Отметить погашенным</button>`}
      </li>
    `;
  }).join('');

  listEl.querySelectorAll('.settle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.key;
      const nextSettled = new Set(group.settledKeys || []);
      nextSettled.add(key);
      group.settledKeys = [...nextSettled];
      renderAll();
    });
  });
}

function syncExpenseModalOptions(group) {
  const modal = document.getElementById('expenseModal');
  const payerSelect = modal.querySelector('select');
  const checksContainer = modal.querySelector('.checks');

  payerSelect.innerHTML = group.members
    .map(m => `<option value="${m.id}">${escapeHtml(m.name)}</option>`)
    .join('');

  checksContainer.innerHTML = group.members
    .map(m => `<label class="check"><input type="checkbox" value="${m.id}" checked> ${escapeHtml(m.name)}</label>`)
    .join('');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Переключение вкладок
const tabs = document.querySelectorAll('.tab');
const panels = document.querySelectorAll('.panel');

tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    tabs.forEach(t => t.classList.remove('active'));
    panels.forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
  });
});

// Открытие и закрытие модальных окон
function openModal(id) {
  if (id === 'expenseModal') {
    syncExpenseModalOptions(getCurrentGroup());
    currentSplitType = 'equal';
    document.querySelectorAll('#expenseModal .split-type .chip').forEach((c, idx) => {
      c.classList.toggle('active', idx === 0);
    });
  }
  document.getElementById(id).classList.add('open');
}

function closeModals() {
  document.querySelectorAll('.modal').forEach(m => m.classList.remove('open'));
}

document.getElementById('addExpenseBtn').addEventListener('click', () => openModal('expenseModal'));
document.getElementById('newGroupBtn').addEventListener('click', () => openModal('groupModal'));

document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', closeModals);
});

document.querySelectorAll('.modal').forEach(modal => {
  modal.addEventListener('click', e => {
    if (e.target === modal) closeModals();
  });
});

// Переключение «Поровну / По долям»
document.querySelectorAll('#expenseModal .split-type .chip').forEach(chip => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('#expenseModal .split-type .chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    currentSplitType = chip.textContent.includes('долям') ? 'shares' : 'equal';
  });
});

// Смена группы
document.getElementById('groupSelect').addEventListener('change', e => {
  state.currentGroupId = e.target.value;
  renderAll();
});

// Создание новой группы (US-01)
const groupModal = document.getElementById('groupModal');
const groupNameInput = groupModal.querySelector('input[type="text"]');
const createGroupBtn = groupModal.querySelector('.modal-actions .btn-primary');

createGroupBtn.addEventListener('click', () => {
  const name = groupNameInput.value.trim();
  if (!name) {
    alert('Введите название группы');
    return;
  }
  const current = getCurrentGroup();
  const newId = 'group_' + Date.now();
  state.groups.push({
    id: newId,
    name,
    members: current.members.map(m => ({ ...m })),
    expenses: [],
    settledKeys: []
  });
  state.currentGroupId = newId;
  groupNameInput.value = '';
  closeModals();
  renderAll();
});

// Добавление участника (US-02)
const addMemberInput = document.querySelector('.add-member input');
const addMemberBtn = document.querySelector('.add-member button');

addMemberBtn.addEventListener('click', () => {
  const name = addMemberInput.value.trim();
  if (!name) {
    alert('Введите имя участника');
    return;
  }
  const group = getCurrentGroup();
  const avatarClasses = ['a1', 'a2', 'a3', 'a4'];
  const avatarClass = avatarClasses[group.members.length % avatarClasses.length];
  const id = name.toLowerCase().replace(/[^a-zа-яё0-9]/gi, '_') + '_' + Date.now();

  group.members.push({ id, name, avatarClass });
  addMemberInput.value = '';
  renderAll();
});

// Сохранение нового расхода (US-03, US-04, US-08)
const expenseModal = document.getElementById('expenseModal');
const titleInput = expenseModal.querySelector('input[type="text"]');
const amountInput = expenseModal.querySelector('input[type="number"]');
const payerSelect = expenseModal.querySelector('select');
const saveExpenseBtn = expenseModal.querySelector('.modal-actions .btn-primary');

saveExpenseBtn.addEventListener('click', () => {
  const title = titleInput.value.trim();
  const amount = Number(amountInput.value);
  const paidBy = payerSelect.value;
  const checkedIds = [...expenseModal.querySelectorAll('.checks input[type="checkbox"]:checked')].map(cb => cb.value);

  if (!title) {
    alert('Введите описание расхода');
    return;
  }
  if (!amount || amount <= 0) {
    alert('Сумма расхода должна быть больше нуля');
    return;
  }
  if (!checkedIds.length) {
    alert('Выберите хотя бы одного участника для разделения расхода');
    return;
  }

  let shares = null;
  if (currentSplitType === 'shares') {
    const rawShares = prompt(`Укажите доли через запятую для ${checkedIds.length} выбранных участников (например: 2, 1, 1):`);
    if (rawShares === null) return;
    const parts = rawShares.split(',').map(s => Number(s.trim()));
    if (parts.length !== checkedIds.length || parts.some(n => isNaN(n) || n < 0) || parts.reduce((a, b) => a + b, 0) <= 0) {
      alert('Некорректные доли. Введите положительные числа по количеству выбранных участников.');
      return;
    }
    shares = {};
    checkedIds.forEach((id, idx) => {
      shares[id] = parts[idx];
    });
  }

  const group = getCurrentGroup();
  group.expenses.push({
    id: 'exp_' + Date.now(),
    title,
    amount,
    paidBy,
    date: formatTodayShort(),
    icon: pickIcon(title),
    splitType: currentSplitType,
    participantIds: checkedIds,
    shares
  });

  titleInput.value = '';
  amountInput.value = '';
  closeModals();
  renderAll();
});

// Первый рендер
renderAll();