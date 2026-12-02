const STORAGE_KEY = 'onebill_app_v2';

let state = loadState();
let currentSplitType = 'equal';
let editingExpenseId = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { userName: '', currentGroupId: null, groups: [] };
    const parsed = JSON.parse(raw);
    return {
      userName: parsed.userName || '',
      currentGroupId: parsed.currentGroupId || null,
      groups: Array.isArray(parsed.groups) ? parsed.groups : []
    };
  } catch {
    return { userName: '', currentGroupId: null, groups: [] };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getCurrentGroup() {
  return state.groups.find(g => g.id === state.currentGroupId) || state.groups[0] || null;
}

function formatKzt(num) {
  const rounded = Math.round(num);
  return rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸';
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function pickIcon(title) {
  const t = title.toLowerCase();
  if (t.includes('отел') || t.includes('гостин') || t.includes('жиль') || t.includes('кварт') || t.includes('домик')) return '🏨';
  if (t.includes('такси') || t.includes('убер') || t.includes('билет') || t.includes('дорог') || t.includes('бенз') || t.includes('машин')) return '🚕';
  if (t.includes('еда') || t.includes('ужин') || t.includes('обед') || t.includes('кафе') || t.includes('рестор') || t.includes('кофе') || t.includes('пицц')) return '🍽️';
  if (t.includes('продукт') || t.includes('магаз') || t.includes('супермарк')) return '🛒';
  if (t.includes('подар') || t.includes('торт') || t.includes('цвет')) return '🎁';
  return '💸';
}

function formatTodayShort() {
  const months = ['янв', 'февр', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сент', 'окт', 'нояб', 'дек'];
  const now = new Date();
  return `${now.getDate()} ${months[now.getMonth()]}`;
}

function buildMembersList(ownerName, rawOthers) {
  const avatars = ['a1', 'a2', 'a3', 'a4', 'a5'];
  const names = [ownerName.trim()];
  if (rawOthers) {
    rawOthers
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .forEach(n => {
        if (!names.some(existing => existing.toLowerCase() === n.toLowerCase())) {
          names.push(n);
        }
      });
  }
  return names.map((name, idx) => ({
    id: 'm_' + idx + '_' + Math.random().toString(36).slice(2, 6),
    name,
    isOwner: idx === 0,
    avatarClass: avatars[idx % avatars.length]
  }));
}

// РАСЧЁТ БАЛАНСОВ (US-04, US-05, US-08)
function calculateBalances(group) {
  const paidMap = {};
  const owedMap = {};
  group.members.forEach(m => {
    paidMap[m.id] = 0;
    owedMap[m.id] = 0;
  });

  group.expenses.forEach(exp => {
    if (paidMap[exp.paidBy] !== undefined) {
      paidMap[exp.paidBy] += Number(exp.amount) || 0;
    }

    if (exp.splitType === 'custom' && exp.customAmounts) {
      Object.entries(exp.customAmounts).forEach(([memberId, val]) => {
        if (owedMap[memberId] !== undefined) {
          owedMap[memberId] += Number(val) || 0;
        }
      });
      return;
    }

    const targets = (exp.participantIds && exp.participantIds.length)
      ? exp.participantIds.filter(id => owedMap[id] !== undefined)
      : group.members.map(m => m.id);

    if (!targets.length) return;
    const share = (Number(exp.amount) || 0) / targets.length;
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

// ОПТИМИЗАЦИЯ ПЕРЕВОДОВ (US-09)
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
        key: `${d.id}->${c.id}:${sum}`
      });
    }
    d.amount -= sum;
    c.amount -= sum;
    if (d.amount === 0) i++;
    if (c.amount === 0) j++;
  }

  return transfers;
}

// ПЕРЕКЛЮЧЕНИЕ МЕЖДУ ОНБОРДИНГОМ И ПРИЛОЖЕНИЕМ
function showOnboarding() {
  document.getElementById('onboardingView').style.display = 'block';
  document.getElementById('appView').style.display = 'none';
  document.getElementById('topbarControls').style.display = 'none';
  if (state.userName) {
    document.getElementById('setupUserName').value = state.userName;
  }
}

function showApp() {
  const group = getCurrentGroup();
  if (!group) {
    showOnboarding();
    return;
  }

  document.getElementById('onboardingView').style.display = 'none';
  document.getElementById('appView').style.display = 'block';
  document.getElementById('topbarControls').style.display = 'flex';
  renderAll();
}

function renderAll() {
  const group = getCurrentGroup();
  if (!group) return;
  saveState();

  // Шапка
  document.getElementById('currentUserBadge').textContent = `👤 ${state.userName || group.members[0]?.name || 'Участник'}`;

  const groupSelect = document.getElementById('groupSelect');
  groupSelect.innerHTML = state.groups
    .map(g => `<option value="${g.id}" ${g.id === group.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`)
    .join('');

  // Баннер группы и KPI
  const totalAmount = group.expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const perPerson = group.members.length ? Math.round(totalAmount / group.members.length) : 0;
  const balances = calculateBalances(group);
  const ownerBalance = balances.find(b => b.isOwner) || balances[0];

  document.getElementById('groupTitle').textContent = group.name;
  document.getElementById('groupSubtitle').textContent =
    `${group.members.length} участн. · ${group.expenses.length} расх.`;

  document.getElementById('kpiTotal').textContent = formatKzt(totalAmount);
  document.getElementById('kpiPerPerson').textContent = formatKzt(perPerson);

  const myBalEl = document.getElementById('kpiMyBalance');
  if (!ownerBalance || ownerBalance.net === 0) {
    myBalEl.textContent = '0 ₸';
    myBalEl.className = 'kpi-val';
  } else if (ownerBalance.net > 0) {
    myBalEl.textContent = `+ ${formatKzt(ownerBalance.net)}`;
    myBalEl.className = 'kpi-val plus';
  } else {
    myBalEl.textContent = `− ${formatKzt(Math.abs(ownerBalance.net))}`;
    myBalEl.className = 'kpi-val minus';
  }

  renderBalanceTab(balances);
  renderHistoryTab(group);
  renderSettleTab(group, balances);
  renderMembersTab(group);
}

function renderBalanceTab(balances) {
  const cardsEl = document.getElementById('balanceCards');
  cardsEl.innerHTML = balances.map(b => {
    let amountClass = '';
    let amountText = '0 ₸ (в расчёте)';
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
          <div class="card-title-row">
            <strong>${escapeHtml(b.name)}</strong>
            ${b.isOwner ? '<span class="me-tag">Вы</span>' : ''}
          </div>
          <span class="muted">Оплатил(а): ${formatKzt(b.paid)} · Доля: ${formatKzt(b.owed)}</span>
        </div>
        <div class="amount ${amountClass}">${amountText}</div>
      </div>
    `;
  }).join('');
}

function renderHistoryTab(group) {
  const listEl = document.getElementById('historyList');
  if (!group.expenses.length) {
    listEl.innerHTML = `
      <li class="row">
        <div class="icon">🧾</div>
        <div class="row-info">
          <strong>Расходов пока нет</strong>
          <span class="muted">Нажмите «+ Добавить расход» сверху, чтобы внести первую трату</span>
        </div>
      </li>`;
    return;
  }

  const memberMap = Object.fromEntries(group.members.map(m => [m.id, m.name]));

  listEl.innerHTML = [...group.expenses].reverse().map(exp => {
    const payerName = memberMap[exp.paidBy] || 'Участник';
    const count = (exp.participantIds && exp.participantIds.length) ? exp.participantIds.length : group.members.length;
    const splitLabel = exp.splitType === 'custom' ? 'индивидуальные суммы' : `поровну на ${count}`;

    return `
      <li class="row">
        <div class="icon">${exp.icon || '💸'}</div>
        <div class="row-info">
          <strong>${escapeHtml(exp.title)}</strong>
          <span class="muted">Платил(а): ${escapeHtml(payerName)} · ${escapeHtml(exp.date || '')} · ${splitLabel}</span>
        </div>
        <div class="row-sum">${formatKzt(exp.amount)}</div>
        <div class="row-actions">
          <button class="icon-btn edit-exp-btn" data-id="${exp.id}" title="Редактировать расход">✏️</button>
          <button class="icon-btn danger del-exp-btn" data-id="${exp.id}" title="Удалить расход">🗑️</button>
        </div>
      </li>
    `;
  }).join('');

  listEl.querySelectorAll('.edit-exp-btn').forEach(btn => {
    btn.addEventListener('click', () => openExpenseModalForEdit(btn.dataset.id));
  });

  listEl.querySelectorAll('.del-exp-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!confirm('Удалить этот расход?')) return;
      group.expenses = group.expenses.filter(e => e.id !== btn.dataset.id);
      renderAll();
    });
  });
}

function renderSettleTab(group, balances) {
  const listEl = document.getElementById('settleList');
  const transfers = calculateTransfers(balances);
  const settledSet = new Set(group.settledKeys || []);

  if (!transfers.length) {
    listEl.innerHTML = `
      <li class="row done">
        <div class="icon">✅</div>
        <div class="row-info">
          <strong>Все расчёты сбалансированы</strong>
          <span class="muted">Никто никому ничего не должен</span>
        </div>
        <div class="row-sum">0 ₸</div>
      </li>`;
    return;
  }

  listEl.innerHTML = transfers.map(tr => {
    const isDone = settledSet.has(tr.key);
    return `
      <li class="row ${isDone ? 'done' : ''}">
        <div class="icon">${isDone ? '✅' : '➡️'}</div>
        <div class="row-info">
          <strong>${escapeHtml(tr.fromName)} → ${escapeHtml(tr.toName)}</strong>
          <span class="muted">${isDone ? 'Статус: Погашено' : 'Нужно перевести'}</span>
        </div>
        <div class="row-sum">${formatKzt(tr.amount)}</div>
        <button class="btn ${isDone ? 'btn-ghost' : 'btn-light'} small settle-btn" data-key="${escapeHtml(tr.key)}">
          ${isDone ? 'Отменить' : 'Отметить погашенным'}
        </button>
      </li>
    `;
  }).join('');

  listEl.querySelectorAll('.settle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.key;
      const next = new Set(group.settledKeys || []);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      group.settledKeys = [...next];
      renderAll();
    });
  });
}

function renderMembersTab(group) {
  const listEl = document.getElementById('membersList');
  listEl.innerHTML = group.members.map(m => `
    <li class="row">
      <div class="avatar ${m.avatarClass}">${escapeHtml(m.name.charAt(0).toUpperCase())}</div>
      <div class="row-info">
        <strong>${escapeHtml(m.name)} ${m.isOwner ? '(Вы)' : ''}</strong>
        <span class="muted">${m.isOwner ? 'Организатор группы' : 'Участник группы'}</span>
      </div>
    </li>
  `).join('');
}

// ОБРАБОТЧИКИ ОНБОРДИНГА
document.querySelectorAll('.preset-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    document.getElementById('setupGroupName').value = chip.dataset.preset;
  });
});

document.getElementById('startAppBtn').addEventListener('click', () => {
  const userName = document.getElementById('setupUserName').value.trim();
  const groupName = document.getElementById('setupGroupName').value.trim();
  const othersRaw = document.getElementById('setupMembersInput').value.trim();
  const errEl = document.getElementById('setupError');

  if (!userName) {
    errEl.textContent = 'Пожалуйста, укажите ваше имя.';
    errEl.style.display = 'block';
    return;
  }
  if (!groupName) {
    errEl.textContent = 'Укажите название поездки или мероприятия.';
    errEl.style.display = 'block';
    return;
  }

  errEl.style.display = 'none';
  const members = buildMembersList(userName, othersRaw);
  const newGroup = {
    id: 'grp_' + Date.now(),
    name: groupName,
    members,
    expenses: [],
    settledKeys: []
  };

  state.userName = userName;
  state.groups.push(newGroup);
  state.currentGroupId = newGroup.id;
  saveState();
  showApp();
});

document.getElementById('loadDemoBtn').addEventListener('click', () => {
  const typedName = document.getElementById('setupUserName').value.trim() || 'Алия';
  const members = buildMembersList(typedName, 'Тимур, Мадина, Санжар');
  const [m0, m1, m2, m3] = members;

  const demoGroup = {
    id: 'demo_' + Date.now(),
    name: 'Выходные на Кольсае',
    members,
    expenses: [
      {
        id: 'd1',
        title: 'Аренда гостевого дома',
        amount: 60000,
        paidBy: m0.id,
        date: 'Сегодня',
        icon: '🏨',
        splitType: 'equal',
        participantIds: [m0.id, m1.id, m2.id, m3.id]
      },
      {
        id: 'd2',
        title: 'Трансфер и бензин',
        amount: 24000,
        paidBy: m1.id,
        date: 'Сегодня',
        icon: '🚕',
        splitType: 'equal',
        participantIds: [m0.id, m1.id, m2.id, m3.id]
      },
      {
        id: 'd3',
        title: 'Ужин у озера',
        amount: 18000,
        paidBy: m2.id,
        date: 'Сегодня',
        icon: '🍽️',
        splitType: 'equal',
        participantIds: [m0.id, m1.id, m2.id, m3.id]
      }
    ],
    settledKeys: []
  };

  state.userName = typedName;
  state.groups.push(demoGroup);
  state.currentGroupId = demoGroup.id;
  saveState();
  showApp();
});

document.getElementById('resetStartBtn').addEventListener('click', () => {
  showOnboarding();
});

document.getElementById('goHomeBtn').addEventListener('click', () => {
  showOnboarding();
});

// ВКЛАДКИ
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
  });
});

// СМЕНА ГРУППЫ
document.getElementById('groupSelect').addEventListener('change', e => {
  state.currentGroupId = e.target.value;
  renderAll();
});

// МОДАЛКА НОВОЙ ГРУППЫ (US-01)
document.getElementById('newGroupBtn').addEventListener('click', () => {
  document.getElementById('newGroupNameInput').value = '';
  document.getElementById('newGroupMembersInput').value = '';
  document.getElementById('groupError').style.display = 'none';
  document.getElementById('groupModal').classList.add('open');
});

document.getElementById('createGroupBtn').addEventListener('click', () => {
  const name = document.getElementById('newGroupNameInput').value.trim();
  const othersRaw = document.getElementById('newGroupMembersInput').value.trim();
  const errEl = document.getElementById('groupError');

  if (!name) {
    errEl.textContent = 'Введите название новой группы.';
    errEl.style.display = 'block';
    return;
  }

  errEl.style.display = 'none';
  const current = getCurrentGroup();
  const members = othersRaw
    ? buildMembersList(state.userName || 'Вы', othersRaw)
    : current.members.map(m => ({ ...m }));

  const newGroup = {
    id: 'grp_' + Date.now(),
    name,
    members,
    expenses: [],
    settledKeys: []
  };

  state.groups.push(newGroup);
  state.currentGroupId = newGroup.id;
  closeModals();
  renderAll();
});

// ДОБАВЛЕНИЕ УЧАСТНИКА (US-02)
document.getElementById('addMemberBtn').addEventListener('click', () => {
  const input = document.getElementById('newMemberInput');
  const errEl = document.getElementById('memberError');
  const name = input.value.trim();

  if (!name) {
    errEl.textContent = 'Имя участника не может быть пустым.';
    errEl.style.display = 'block';
    return;
  }

  const group = getCurrentGroup();
  if (group.members.some(m => m.name.toLowerCase() === name.toLowerCase())) {
    errEl.textContent = 'Участник с таким именем уже есть в группе.';
    errEl.style.display = 'block';
    return;
  }

  errEl.style.display = 'none';
  const avatars = ['a1', 'a2', 'a3', 'a4', 'a5'];
  group.members.push({
    id: 'm_' + Date.now(),
    name,
    isOwner: false,
    avatarClass: avatars[group.members.length % avatars.length]
  });

  input.value = '';
  renderAll();
});

// МОДАЛКА РАСХОДА (ДОБАВЛЕНИЕ И РЕДАКТИРОВАНИЕ)
function populateExpenseModal(group, expense = null) {
  editingExpenseId = expense ? expense.id : null;
  document.getElementById('expenseModalTitle').textContent = expense ? 'Редактировать расход' : 'Новый расход';
  document.getElementById('expTitleInput').value = expense ? expense.title : '';
  document.getElementById('expAmountInput').value = expense ? expense.amount : '';
  document.getElementById('expenseError').style.display = 'none';

  const payerSelect = document.getElementById('expPayerSelect');
  payerSelect.innerHTML = group.members
    .map(m => `<option value="${m.id}">${escapeHtml(m.name)}</option>`)
    .join('');
  if (expense && expense.paidBy) payerSelect.value = expense.paidBy;

  const selectedIds = new Set(
    expense && expense.participantIds ? expense.participantIds : group.members.map(m => m.id)
  );

  const checksEl = document.getElementById('expChecks');
  checksEl.innerHTML = group.members.map(m => `
    <label class="check">
      <input type="checkbox" value="${m.id}" ${selectedIds.has(m.id) ? 'checked' : ''}>
      <span>${escapeHtml(m.name)}</span>
    </label>
  `).join('');

  const customListEl = document.getElementById('customSharesList');
  customListEl.innerHTML = group.members.map(m => {
    const presetVal = (expense && expense.customAmounts && expense.customAmounts[m.id] !== undefined)
      ? expense.customAmounts[m.id]
      : '';
    return `
      <div class="share-row">
        <span>${escapeHtml(m.name)}</span>
        <input type="number" min="0" step="any" data-member-id="${m.id}" value="${presetVal}" placeholder="0">
      </div>
    `;
  }).join('');

  setSplitMode(expense && expense.splitType === 'custom' ? 'custom' : 'equal');
  updateSplitPreviews();

  checksEl.querySelectorAll('input').forEach(cb => cb.addEventListener('change', updateSplitPreviews));
  customListEl.querySelectorAll('input').forEach(inp => inp.addEventListener('input', updateSplitPreviews));
}

function setSplitMode(mode) {
  currentSplitType = mode;
  document.querySelectorAll('#expenseModal .split-type .chip').forEach(chip => {
    chip.classList.toggle('active', chip.dataset.split === mode);
  });
  document.getElementById('equalSplitBlock').style.display = mode === 'equal' ? 'block' : 'none';
  document.getElementById('customSplitBlock').style.display = mode === 'custom' ? 'block' : 'none';
  updateSplitPreviews();
}

function updateSplitPreviews() {
  const total = Number(document.getElementById('expAmountInput').value) || 0;

  if (currentSplitType === 'equal') {
    const checkedCount = document.querySelectorAll('#expChecks input:checked').length;
    const each = checkedCount > 0 ? Math.round(total / checkedCount) : 0;
    document.getElementById('equalPreview').textContent =
      checkedCount > 0 ? `По ${formatKzt(each)} с человека (${checkedCount} чел.)` : 'Выберите хотя бы одного участника';
  } else {
    const inputs = [...document.querySelectorAll('#customSharesList input')];
    const sum = inputs.reduce((acc, inp) => acc + (Number(inp.value) || 0), 0);
    const diff = total - sum;
    const preview = document.getElementById('customPreview');
    if (total > 0 && Math.abs(diff) < 0.01) {
      preview.textContent = `Идеально! Распределено ${formatKzt(sum)} из ${formatKzt(total)}`;
      preview.classList.remove('bad');
    } else {
      preview.textContent = `Распределено ${formatKzt(sum)} из ${formatKzt(total)} (остаток: ${formatKzt(diff)})`;
      preview.classList.add('bad');
    }
  }
}

document.getElementById('expAmountInput').addEventListener('input', updateSplitPreviews);

document.querySelectorAll('#expenseModal .split-type .chip').forEach(chip => {
  chip.addEventListener('click', () => setSplitMode(chip.dataset.split));
});

document.getElementById('addExpenseBtn').addEventListener('click', () => {
  populateExpenseModal(getCurrentGroup(), null);
  document.getElementById('expenseModal').classList.add('open');
});

function openExpenseModalForEdit(expenseId) {
  const group = getCurrentGroup();
  const exp = group.expenses.find(e => e.id === expenseId);
  if (!exp) return;
  populateExpenseModal(group, exp);
  document.getElementById('expenseModal').classList.add('open');
}

document.getElementById('saveExpenseBtn').addEventListener('click', () => {
  const title = document.getElementById('expTitleInput').value.trim();
  const amount = Number(document.getElementById('expAmountInput').value);
  const paidBy = document.getElementById('expPayerSelect').value;
  const errEl = document.getElementById('expenseError');

  if (!title) {
    errEl.textContent = 'Укажите описание расхода.';
    errEl.style.display = 'block';
    return;
  }
  if (!amount || amount <= 0) {
    errEl.textContent = 'Сумма расхода должна быть больше нуля.';
    errEl.style.display = 'block';
    return;
  }

  let participantIds = [];
  let customAmounts = null;

  if (currentSplitType === 'equal') {
    participantIds = [...document.querySelectorAll('#expChecks input:checked')].map(cb => cb.value);
    if (!participantIds.length) {
      errEl.textContent = 'Выберите хотя бы одного участника для разделения.';
      errEl.style.display = 'block';
      return;
    }
  } else {
    customAmounts = {};
    let sum = 0;
    document.querySelectorAll('#customSharesList input').forEach(inp => {
      const val = Number(inp.value) || 0;
      if (val < 0) sum = -999999;
      customAmounts[inp.dataset.memberId] = val;
      if (val > 0) participantIds.push(inp.dataset.memberId);
      sum += val;
    });
    if (Math.abs(sum - amount) > 0.5) {
      errEl.textContent = `Сумма индивидуальных долей (${formatKzt(sum)}) должна совпадать с общей суммой (${formatKzt(amount)}).`;
      errEl.style.display = 'block';
      return;
    }
  }

  errEl.style.display = 'none';
  const group = getCurrentGroup();

  if (editingExpenseId) {
    const idx = group.expenses.findIndex(e => e.id === editingExpenseId);
    if (idx !== -1) {
      group.expenses[idx] = {
        ...group.expenses[idx],
        title,
        amount,
        paidBy,
        icon: pickIcon(title),
        splitType: currentSplitType,
        participantIds,
        customAmounts
      };
    }
  } else {
    group.expenses.push({
      id: 'exp_' + Date.now(),
      title,
      amount,
      paidBy,
      date: formatTodayShort(),
      icon: pickIcon(title),
      splitType: currentSplitType,
      participantIds,
      customAmounts
    });
  }

  closeModals();
  renderAll();
});

// ЗАКРЫТИЕ МОДАЛОК
function closeModals() {
  document.querySelectorAll('.modal').forEach(m => m.classList.remove('open'));
}
document.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', closeModals));
document.querySelectorAll('.modal').forEach(modal => {
  modal.addEventListener('click', e => {
    if (e.target === modal) closeModals();
  });
});

// ИНИЦИАЛИЗАЦИЯ ПРИ ЗАГРУЗКЕ
if (state.groups.length > 0 && state.userName) {
  showApp();
} else {
  showOnboarding();
}