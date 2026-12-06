let state = {
  transactions: [],
  budgets: {},
  categories: [],
  category_parents: {},
  exclusion_rules: [],
};
const colors = [
  '#bef264',
  '#78c7a3',
  '#82aaff',
  '#f2bd6b',
  '#d28cff',
  '#ff897f',
  '#75d4de',
  '#dbdc8b',
  '#e6a3c6',
  '#a2a8ff',
];
const money = (n) =>
  new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: 'ZAR',
    maximumFractionDigits: 0,
  }).format(n);
const exact = (n) =>
  new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(n);
const monthKey = (d) => d.slice(0, 7);
const monthString = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
let selectedMonth = monthString(new Date()),
  trendWindow = 'month',
  weekIndex = 0,
  trendChart = null,
  analysisCategoryMode = 'grouped',
  analysisCharts = {
    trend: null,
    categories: null,
    categoryMix: null,
    merchants: null,
    weekday: null,
  },
  trendTooltipState = {
    element: null,
    chart: null,
    hovered: false,
    pinned: false,
    pinnedIndex: null,
    hideTimer: null,
  },
  expandedCategories = new Set(),
  categoryTransactionPages = new Map(),
  categoryTransactionCache = new Map(),
  pendingCategoryPages = new Set(),
  categoryDataGeneration = 0,
  txSort = { key: 'date', dir: 'desc' },
  txFilters = { query: '', from: '', to: '', category: '' };
document.querySelector('#today').textContent = new Intl.DateTimeFormat('en-ZA', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
}).format(new Date());
renderMonthLabel();
async function api(url, data, method) {
  const r = await fetch(url, {
    method: method || (data ? 'POST' : 'GET'),
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  const text = await r.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw Error(
      `The local app returned an unexpected response (HTTP ${r.status}). Restart it with “npm start” and reload this page.`,
    );
  }
  if (!r.ok) throw Error(j.error || `Request failed (HTTP ${r.status})`);
  return j;
}
function toast(s) {
  const t = document.querySelector('#toast');
  t.textContent = s;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2800);
}
function monthTx() {
  return state.transactions.filter((t) => monthKey(t.date) === selectedMonth);
}
function selectedMonthDate() {
  return new Date(`${selectedMonth}-01T12:00:00`);
}
function shiftMonth(delta) {
  const d = selectedMonthDate();
  d.setMonth(d.getMonth() + delta);
  const targetMonth = monthString(d),
    currentMonth = monthString(new Date());
  if (targetMonth > currentMonth) return;
  selectedMonth = targetMonth;
  weekIndex = 0;
  renderMonthLabel();
  render();
}
function renderMonthLabel() {
  const label = new Intl.DateTimeFormat('en-ZA', { month: 'long', year: 'numeric' }).format(
      selectedMonthDate(),
    ),
    now = new Date(),
    currentMonth = monthString(now),
    today = new Date(now);
  today.setHours(12, 0, 0, 0);
  const currentWeekIndex =
    selectedMonth === currentMonth
      ? monthWeeks().findIndex((week) => today >= week.start && today <= week.end)
      : -1;
  document.querySelector('#period').textContent = label;
  document.querySelector('#breakdown-month').textContent = label;
  document.querySelector('#next-month').disabled = selectedMonth >= currentMonth;
  document.querySelector('#current-month').hidden =
    selectedMonth === currentMonth && (trendWindow !== 'week' || weekIndex === currentWeekIndex);
}
function expenses(list) {
  return list.filter((t) => t.amount < 0);
}
function render() {
  renderMonthLabel();
  let mt = monthTx(),
    tx = mt,
    budgetMt = mt.filter((t) => !t.excluded_from_budget),
    out = expenses(budgetMt).reduce((s, t) => s - t.amount, 0),
    totalBud = Object.values(state.budgets).reduce((a, b) => a + Number(b), 0),
    spentAll = expenses(budgetMt).reduce((a, t) => a - t.amount, 0);
  document.querySelector('#summary').innerHTML = [
    ['Expenses · selected month', mt.length, 'Recorded expenses', false],
    ['Spent · selected month', out, 'Across all categories', false],
    [
      'Budget remaining',
      Math.max(totalBud - spentAll, 0),
      totalBud ? `${money(spentAll)} of ${money(totalBud)} used` : 'Set category budgets to track',
      false,
    ],
  ]
    .map(
      (x, i) =>
        `<div class="card"><div class="card-label">${x[0]} <span>${['⇄', '↙', '↗', '◷'][i]}</span></div><div class="card-value">${i === 0 ? new Intl.NumberFormat('en-ZA').format(x[1]) : money(x[1])}</div><div class="card-note ${x[3] ? 'positive' : ''}">${x[2]}</div></div>`,
    )
    .join('');
  renderTrend(state.transactions);
  renderBreakdown(budgetMt);
  renderTransactionsCategoryFilter();
  renderTransactionsTable();
  renderBudgets(budgetMt);
  renderCategoryManager();
  renderExclusionRules();
  renderMerchantRules();
  if (document.querySelector('#analysis').classList.contains('active')) renderAnalysis();
}
function categoryLabel(name) {
  let path = [name],
    parent = state.category_parents[name],
    visited = new Set([name]);
  while (parent && !visited.has(parent)) {
    path.unshift(parent);
    visited.add(parent);
    parent = state.category_parents[parent];
  }
  return path.join(' › ');
}
function isCategoryDescendant(candidate, ancestor) {
  let parent = state.category_parents[candidate],
    visited = new Set();
  while (parent && !visited.has(parent)) {
    if (parent === ancestor) return true;
    visited.add(parent);
    parent = state.category_parents[parent];
  }
  return false;
}
function monthRangeCount() {
  const months = state.transactions.map((transaction) => monthKey(transaction.date)).sort();
  if (!months.length) return 0;
  const [firstYear, firstMonth] = months[0].split('-').map(Number),
    [lastYear, lastMonth] = months.at(-1).split('-').map(Number);
  return (lastYear - firstYear) * 12 + lastMonth - firstMonth + 1;
}
function averageMonthlySpend(category, months) {
  if (!months) return null;
  const total = state.transactions.reduce((sum, transaction) => {
    if (transaction.amount >= 0 || transaction.excluded_from_budget) return sum;
    if (transaction.category !== category && !isCategoryDescendant(transaction.category, category))
      return sum;
    return sum + Math.abs(transaction.amount);
  }, 0);
  return total / months;
}
function categoryPageKey(category, page) {
  return `${category}\u0000${page}`;
}
function categoryTransactionPanel(category) {
  const page = categoryTransactionPages.get(category) || 0,
    data = categoryTransactionCache.get(categoryPageKey(category, page));
  if (!data) return '<div class="category-transactions loading">Loading transactions…</div>';
  if (!data.total)
    return '<div class="category-transactions"><span class="subtle">No expenses in this category.</span></div>';
  const rows = data.transactions
      .map(
        (transaction) =>
          `<div class="category-transaction"><span class="date">${esc(transaction.date)}</span><span class="category-transaction-description"><strong>${esc(transaction.description)}</strong><small>${esc(categoryLabel(transaction.category))}${transaction.excluded_from_budget ? ' · Excluded' : ''}</small></span>${categorySelect(transaction, `Category for ${transaction.description}`)}<span class="amount negative">${exact(transaction.amount)}</span></div>`,
      )
      .join(''),
    first = page * data.page_size + 1,
    last = Math.min((page + 1) * data.page_size, data.total);
  return `<div class="category-transactions">${rows}<div class="category-transaction-pagination"><span>${first}–${last} of ${data.total}</span><div><button class="week-arrow" aria-label="Previous transaction page" ${page === 0 ? 'disabled' : ''} onclick="changeCategoryTransactionPage(decodeURIComponent('${encodeURIComponent(category).replace(/'/g, '%27')}'),${page - 1})">‹</button><button class="week-arrow" aria-label="Next transaction page" ${last >= data.total ? 'disabled' : ''} onclick="changeCategoryTransactionPage(decodeURIComponent('${encodeURIComponent(category).replace(/'/g, '%27')}'),${page + 1})">›</button></div></div></div>`;
}
async function loadCategoryTransactions(category, page) {
  const key = categoryPageKey(category, page),
    generation = categoryDataGeneration,
    requestKey = `${generation}:${key}`;
  if (categoryTransactionCache.has(key) || pendingCategoryPages.has(requestKey)) return;
  pendingCategoryPages.add(requestKey);
  try {
    const result = await api(
      `/api/category-transactions?category=${encodeURIComponent(category)}&page=${page}`,
    );
    if (generation === categoryDataGeneration) {
      if (result.total > 0 && result.transactions.length === 0 && page > 0) {
        const lastPage = Math.max(0, Math.ceil(result.total / result.page_size) - 1);
        categoryTransactionPages.set(category, lastPage);
        loadCategoryTransactions(category, lastPage);
        return;
      }
      categoryTransactionCache.set(key, result);
      if (expandedCategories.has(category)) renderCategoryManager();
    }
  } catch (error) {
    toast(error.message);
  } finally {
    pendingCategoryPages.delete(requestKey);
  }
}
function toggleCategoryTransactions(category) {
  if (expandedCategories.has(category)) expandedCategories.delete(category);
  else {
    expandedCategories.add(category);
    loadCategoryTransactions(category, categoryTransactionPages.get(category) || 0);
  }
  renderCategoryManager();
}
function changeCategoryTransactionPage(category, page) {
  if (page < 0) return;
  categoryTransactionPages.set(category, page);
  loadCategoryTransactions(category, page);
  renderCategoryManager();
}
function renderCategoryManager() {
  const categories = [...state.categories],
    children = new Map(categories.map((category) => [category, []])),
    roots = [];
  categories.forEach((category) => {
    const parent = state.category_parents[category];
    if (parent && children.has(parent)) children.get(parent).push(category);
    else roots.push(category);
  });
  const ordered = [],
    visited = new Set();
  function visit(category, depth) {
    if (visited.has(category)) return;
    visited.add(category);
    ordered.push({ category, depth });
    children
      .get(category)
      .sort((a, b) => a.localeCompare(b))
      .forEach((child) => visit(child, depth + 1));
  }
  roots.sort((a, b) => a.localeCompare(b)).forEach((root) => visit(root, 0));
  categories.forEach((category) => visit(category, 0));
  const addParent = document.querySelector('#new-category-parent'),
    previous = addParent.value,
    parentOptions = [...categories].sort((a, b) =>
      categoryLabel(a).localeCompare(categoryLabel(b)),
    ),
    months = monthRangeCount();
  addParent.innerHTML =
    '<option value="">No parent</option>' +
    parentOptions
      .map(
        (category) => `<option value="${esc(category)}">${esc(categoryLabel(category))}</option>`,
      )
      .join('');
  if (categories.includes(previous)) addParent.value = previous;
  document.querySelector('#category-list').innerHTML = ordered
    .map(({ category, depth }) => {
      const currentParent = state.category_parents[category] || '',
        encoded = encodeURIComponent(category).replace(/'/g, '%27'),
        average = averageMonthlySpend(category, months),
        deleteButton =
          category === 'Uncategorised'
            ? '<button class="category-delete" disabled title="Required fallback category" aria-label="Uncategorised cannot be deleted"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/></svg></button>'
            : `<button class="category-delete" title="Delete category" aria-label="Delete ${esc(category)}" onclick="deleteCategory(decodeURIComponent('${encoded}'))"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/></svg></button>`,
        options = [
          '<option value="">No parent</option>',
          ...categories
            .filter(
              (candidate) => candidate !== category && !isCategoryDescendant(candidate, category),
            )
            .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)))
            .map(
              (candidate) =>
                `<option value="${esc(candidate)}" ${candidate === currentParent ? 'selected' : ''}>${esc(categoryLabel(candidate))}</option>`,
            ),
        ];
      const expanded = expandedCategories.has(category),
        arrow = `<button class="category-expand ${expanded ? 'expanded' : ''}" aria-label="${expanded ? 'Collapse' : 'Expand'} ${esc(category)} transactions" aria-expanded="${expanded}" onclick="toggleCategoryTransactions(decodeURIComponent('${encoded}'))">›</button>`;
      return `<div class="category-item"><div class="category-row"><div class="category-name" style="padding-left:${depth * 22}px"><div class="category-label">${arrow}<strong>${esc(category)}</strong>${deleteButton}</div><small>${currentParent ? `Under ${esc(categoryLabel(currentParent))}` : 'Top-level category'}</small></div><select class="cat-select" aria-label="Parent category for ${esc(category)}" onchange="updateCategoryParent(decodeURIComponent('${encoded}'),this.value)">${options.join('')}</select><div class="category-avg">${average === null ? 'No history' : exact(average)}</div></div>${expanded ? categoryTransactionPanel(category) : ''}</div>`;
    })
    .join('');
  expandedCategories.forEach((category) =>
    loadCategoryTransactions(category, categoryTransactionPages.get(category) || 0),
  );
}
function categorySelect(transaction, ariaLabel) {
  const options = state.categories
    .slice()
    .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)))
    .map(
      (c) =>
        `<option value="${esc(c)}" ${c === transaction.category ? 'selected' : ''}>${esc(categoryLabel(c))}</option>`,
    )
    .join('');
  const labelAttr = ariaLabel ? ` aria-label="${esc(ariaLabel)}"` : '';
  return `<select class="cat-select" data-current="${esc(transaction.category)}"${labelAttr} onchange="categoryChanged(${transaction.id},this)">${options}<option value="__add_category__">＋ Add new category…</option></select>`;
}
function emptyRow(hasBaseTransactions) {
  const message = hasBaseTransactions
    ? 'No transactions match the current filters.'
    : 'No transactions yet. Import a CSV to get started.';
  return `<tr><td colspan="5"><div class="empty">${message}</div></td></tr>`;
}
function row(t) {
  return `<tr><td class="date">${t.date}</td><td class="merchant">${esc(t.description)}</td><td>${categorySelect(t)}</td><td><input class="exclude-toggle" type="checkbox" ${t.excluded_from_budget ? 'checked' : ''} aria-label="Exclude from budget" title="Exclude from budget" onchange="setExcluded(${t.id},this.checked)"></td><td class="amount ${t.amount > 0 ? 'positive' : 'negative'}">${exact(t.amount)}</td></tr>`;
}
function renderTransactionsCategoryFilter() {
  const select = document.querySelector('#tx-category-filter');
  if (!select) return;
  const categories = state.categories
    .slice()
    .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)));
  if (txFilters.category && !categories.includes(txFilters.category)) txFilters.category = '';
  select.innerHTML =
    '<option value="">All categories</option>' +
    categories
      .map(
        (category) =>
          `<option value="${esc(category)}" ${category === txFilters.category ? 'selected' : ''}>${esc(categoryLabel(category))}</option>`,
      )
      .join('');
}
function filteredAndSortedTransactions() {
  const usingDateRange = Boolean(txFilters.from || txFilters.to),
    base = usingDateRange ? state.transactions : monthTx(),
    query = txFilters.query;
  const filtered = base.filter((t) => {
    if (txFilters.from && t.date < txFilters.from) return false;
    if (txFilters.to && t.date > txFilters.to) return false;
    if (
      txFilters.category &&
      t.category !== txFilters.category &&
      !isCategoryDescendant(t.category, txFilters.category)
    ) {
      return false;
    }
    if (query) {
      const haystack =
        `${t.date} ${t.description} ${categoryLabel(t.category)} ${exact(t.amount)}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
  const dir = txSort.dir === 'asc' ? 1 : -1;
  const items = filtered.slice().sort((a, b) => {
    if (txSort.key === 'date') {
      return (a.date.localeCompare(b.date) || a.id - b.id) * dir;
    }
    if (txSort.key === 'category') {
      const cmp = categoryLabel(a.category).localeCompare(categoryLabel(b.category));
      return cmp ? cmp * dir : b.date.localeCompare(a.date) || b.id - a.id;
    }
    if (txSort.key === 'amount') {
      const cmp = a.amount - b.amount;
      return cmp ? cmp * dir : b.date.localeCompare(a.date) || b.id - a.id;
    }
    return 0;
  });
  return { baseCount: base.length, items };
}
function renderTransactionsTable() {
  const { baseCount, items } = filteredAndSortedTransactions(),
    hasFilters = Boolean(txFilters.query || txFilters.from || txFilters.to || txFilters.category);
  document.querySelector('#all-transactions').innerHTML =
    items.map(row).join('') || emptyRow(baseCount > 0);
  document.querySelector('#tx-count').textContent = hasFilters
    ? `· ${items.length} of ${baseCount}`
    : `· ${items.length}`;
  const clearBtn = document.querySelector('#tx-clear-filters');
  if (clearBtn) clearBtn.hidden = !hasFilters;
  document.querySelectorAll('#transactions th .sort-btn').forEach((button) => {
    const active = button.dataset.sort === txSort.key,
      th = button.closest('th'),
      indicator = button.querySelector('.sort-indicator');
    if (th) {
      th.setAttribute(
        'aria-sort',
        active ? (txSort.dir === 'asc' ? 'ascending' : 'descending') : 'none',
      );
    }
    if (indicator) {
      indicator.textContent = active ? (txSort.dir === 'asc' ? '↑' : '↓') : '';
    }
  });
}
function toggleTransactionSort(key) {
  if (txSort.key === key) {
    txSort.dir = txSort.dir === 'asc' ? 'desc' : 'asc';
  } else {
    txSort.key = key;
    txSort.dir = key === 'category' ? 'asc' : 'desc';
  }
  renderTransactionsTable();
}
function clearTransactionFilters() {
  txFilters = { query: '', from: '', to: '', category: '' };
  document.querySelector('#search').value = '';
  document.querySelector('#tx-date-from').value = '';
  document.querySelector('#tx-date-to').value = '';
  document.querySelector('#tx-category-filter').value = '';
  renderTransactionsTable();
}
function esc(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
function monthWeeks() {
  const date = selectedMonthDate(),
    year = date.getFullYear(),
    month = date.getMonth(),
    first = new Date(year, month, 1, 12),
    last = new Date(year, month + 1, 0, 12),
    start = new Date(first);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const weeks = [];
  for (
    let weekStart = new Date(start);
    weekStart <= last;
    weekStart.setDate(weekStart.getDate() + 7)
  ) {
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    weeks.push({ start: new Date(weekStart), end: weekEnd });
  }
  return weeks;
}
function setTrendWindow(window) {
  trendWindow = window;
  if (window === 'week') weekIndex = 0;
  render();
}
function shiftWeek(delta) {
  const weeks = monthWeeks();
  weekIndex = Math.max(0, Math.min(weeks.length - 1, weekIndex + delta));
  render();
}
function goToCurrentMonth() {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  selectedMonth = monthString(today);
  weekIndex = monthWeeks().findIndex((week) => today >= week.start && today <= week.end);
  if (weekIndex < 0) weekIndex = 0;
  renderMonthLabel();
  render();
}
function renderTrend(transactions) {
  const date = selectedMonthDate(),
    year = date.getFullYear(),
    month = date.getMonth(),
    monthDays = new Date(year, month + 1, 0).getDate(),
    weeks = monthWeeks(),
    activeWeek = weeks[weekIndex] || weeks[0],
    days =
      trendWindow === 'week'
        ? Array.from({ length: 7 }, (_, index) => {
            const day = new Date(activeWeek.start);
            day.setDate(day.getDate() + index);
            return day;
          })
        : Array.from({ length: monthDays }, (_, index) => new Date(year, month, index + 1, 12));
  const dayData = days.map((day) => {
    const dateKey = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`,
      dayTransactions = transactions.filter((transaction) => transaction.date === dateKey),
      spending = dayTransactions.reduce(
        (total, transaction) =>
          total +
          (transaction.amount < 0 && !transaction.excluded_from_budget
            ? Math.abs(transaction.amount)
            : 0),
        0,
      );
    const label =
      trendWindow === 'week'
        ? new Intl.DateTimeFormat('en-ZA', { weekday: 'short' }).format(day)
        : String(day.getDate());
    return { date: dateKey, label, spending, transactions: dayTransactions };
  });
  document.querySelector('#trend-caption').textContent =
    trendWindow === 'month' ? 'Daily outflow this month' : 'Daily outflow this week';
  document.querySelector('#trend-month-button').classList.toggle('active', trendWindow === 'month');
  document.querySelector('#trend-week-button').classList.toggle('active', trendWindow === 'week');
  document.querySelector('#week-nav').hidden = trendWindow !== 'week';
  document.querySelector('#week-prev').disabled = weekIndex === 0;
  document.querySelector('#week-next').disabled =
    weekIndex >= weeks.length - 1 || weeks[weekIndex + 1]?.start > new Date();
  document.querySelector('#week-label').textContent =
    `Week ${weekIndex + 1} of ${weeks.length} · ${activeWeek.start.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })}–${activeWeek.end.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })}`;
  const canvas = document.querySelector('#trend-chart'),
    labels = dayData.map((day) => day.label),
    values = dayData.map((day) => day.spending),
    maxTicks = trendWindow === 'month' ? 8 : 7;
  hideTransactionTooltip(true);
  if (trendChart) {
    trendChart.data.labels = labels;
    trendChart.data.datasets[0].data = values;
    trendChart.options.scales.x.ticks.maxTicksLimit = maxTicks;
    trendChart.$dayData = dayData;
    trendChart.update();
  } else {
    trendChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Daily expenses',
            data: values,
            borderColor: '#bef264',
            backgroundColor: 'rgba(190,242,100,.72)',
            borderWidth: 1,
            borderRadius: 4,
            maxBarThickness: trendWindow === 'week' ? 38 : 22,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 180 },
        interaction: { mode: 'index', intersect: false, axis: 'x' },
        scales: {
          x: {
            grid: { color: '#292d29' },
            ticks: { color: '#788077', maxTicksLimit: maxTicks, maxRotation: 0 },
            border: { display: false },
          },
          y: {
            beginAtZero: true,
            grid: { color: '#292d29' },
            ticks: { color: '#788077', callback: (value) => money(value) },
            border: { display: false },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false, external: renderTransactionTooltip },
        },
      },
    });
    trendChart.$dayData = dayData;
    canvas.addEventListener('click', (event) => {
      if (!trendChart) return;
      const points = trendChart.getElementsAtEventForMode(
        event,
        'index',
        { intersect: false, axis: 'x' },
        true,
      );
      if (!points.length) {
        hideTransactionTooltip(true);
        return;
      }
      const point = points[0];
      if (trendTooltipState.pinned && trendTooltipState.pinnedIndex === point.index) {
        hideTransactionTooltip(true);
        return;
      }
      trendTooltipState.pinned = true;
      trendTooltipState.pinnedIndex = point.index;
      const element = ensureTransactionTooltipElement(trendChart),
        pos = point.element.tooltipPosition();
      populateTransactionTooltip(trendChart, element, point.index, pos.x, pos.y);
    });
  }
}
const weekdayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function rootCategory(name) {
  let current = name;
  const visited = new Set([name]);
  while (state.category_parents[current] && !visited.has(state.category_parents[current])) {
    current = state.category_parents[current];
    visited.add(current);
  }
  return current;
}
function merchantLabel(description) {
  let text = String(description || '')
    .toUpperCase()
    .trim();
  for (const prefix of ['PURCH ', 'CARD ', 'POS ']) {
    if (text.startsWith(prefix)) {
      text = text.slice(prefix.length);
      break;
    }
  }
  text = text.replace(/\s+\d{4,}[*\d-]*.*$/, '');
  return text.replace(/\s+/g, ' ').trim().slice(0, 40) || 'UNKNOWN';
}
function setAnalysisCategoryMode(mode) {
  analysisCategoryMode = mode === 'detailed' ? 'detailed' : 'grouped';
  document
    .querySelector('#analysis-cat-grouped')
    .classList.toggle('active', analysisCategoryMode === 'grouped');
  document
    .querySelector('#analysis-cat-detailed')
    .classList.toggle('active', analysisCategoryMode === 'detailed');
  renderAnalysis();
}
function analysisRange() {
  const selected = document.querySelector('#analysis-period').value,
    anchor = selectedMonthDate(),
    year = anchor.getFullYear(),
    month = anchor.getMonth();
  if (selected === 'all') {
    const dates = state.transactions.map((transaction) => transaction.date).sort();
    return dates.length
      ? [new Date(`${dates[0]}T12:00:00`), new Date(`${dates.at(-1)}T12:00:00`)]
      : null;
  }
  if (selected === 'month') return [new Date(year, month, 1, 12), new Date(year, month + 1, 0, 12)];
  if (selected === 'year') return [new Date(year, 0, 1, 12), new Date(year, 11, 31, 12)];
  const months = Number(selected);
  return [new Date(year, month - months + 1, 1, 12), new Date(year, month + 1, 0, 12)];
}
function analysisTooltipConfig(callbacks) {
  return {
    backgroundColor: '#1b1e1b',
    borderColor: '#3a4038',
    borderWidth: 1,
    titleColor: '#edf0e9',
    bodyColor: '#c2c7c0',
    padding: 10,
    cornerRadius: 8,
    displayColors: true,
    boxPadding: 4,
    callbacks,
  };
}
function analysisAxisStyle(isCurrency = false) {
  return {
    grid: { color: '#292d29' },
    border: { display: false },
    ticks: {
      color: '#788077',
      callback: isCurrency ? (value) => money(value) : undefined,
    },
  };
}
function upsertAnalysisChart(key, canvasId, emptyId, hasData, buildConfig) {
  if (analysisCharts[key]) {
    analysisCharts[key].destroy();
    analysisCharts[key] = null;
  }
  const canvas = document.querySelector(canvasId),
    emptyEl = document.querySelector(emptyId);
  if (!hasData) {
    emptyEl.hidden = false;
    return;
  }
  emptyEl.hidden = true;
  analysisCharts[key] = new Chart(canvas, buildConfig());
}
function monthBuckets(start, end) {
  const buckets = [],
    cursor = new Date(start.getFullYear(), start.getMonth(), 1, 12),
    limit = new Date(end.getFullYear(), end.getMonth(), 1, 12),
    formatter = new Intl.DateTimeFormat('en-ZA', { month: 'short', year: '2-digit' });
  while (cursor <= limit) {
    buckets.push({
      key: monthString(cursor),
      label: formatter.format(cursor),
    });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return buckets;
}
function renderAnalysisSummary(txs, totalSpent, range, selected, categoryTotals) {
  const topEntry = categoryTotals[0],
    dayCount = range ? Math.max(1, Math.round((range[1] - range[0]) / 86400000) + 1) : 0,
    months = range ? monthBuckets(range[0], range[1]).length : 0,
    isMonth = selected === 'month',
    paceValue = totalSpent
      ? isMonth
        ? totalSpent / dayCount
        : totalSpent / Math.max(1, months)
      : 0,
    cards = [
      [
        'Total spent',
        money(totalSpent),
        `${txs.length} ${txs.length === 1 ? 'expense' : 'expenses'} in period`,
      ],
      [
        isMonth ? 'Daily average' : 'Monthly average',
        money(paceValue),
        isMonth
          ? `Across ${dayCount} days`
          : `Across ${months} ${months === 1 ? 'month' : 'months'}`,
      ],
      [
        'Top category',
        topEntry ? topEntry[0] : 'None',
        topEntry
          ? `${money(topEntry[1])} (${Math.round((topEntry[1] / (totalSpent || 1)) * 100)}% of spend)`
          : 'No spending recorded',
      ],
    ];
  document.querySelector('#analysis-summary').innerHTML = cards
    .map(
      ([label, value, note], index) =>
        `<div class="card"><div class="card-label">${label} <span>${['↙', '◷', '◇'][index]}</span></div><div class="card-value">${esc(value)}</div><div class="card-note">${esc(note)}</div></div>`,
    )
    .join('');
}
function renderAnalysisTrend(txs, start, end, selected) {
  const isMonth = selected === 'month',
    hasData = txs.length > 0;
  document.querySelector('#analysis-trend-subtitle').textContent = isMonth
    ? 'Daily spending with 7-day rolling average'
    : 'Monthly spending compared to period average';
  document.querySelector('#analysis-avg-label').textContent = isMonth ? '7-day avg' : 'Period avg';
  upsertAnalysisChart('trend', '#analysis-trend-chart', '#analysis-trend-empty', hasData, () => {
    let labels = [],
      values = [],
      counts = [],
      avgValues = [];
    if (isMonth) {
      const dailyTotals = new Map(),
        dailyCounts = new Map();
      txs.forEach((t) => {
        dailyTotals.set(t.date, (dailyTotals.get(t.date) || 0) + Math.abs(t.amount));
        dailyCounts.set(t.date, (dailyCounts.get(t.date) || 0) + 1);
      });
      for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const key = dateKey(d);
        labels.push(String(d.getDate()));
        values.push(dailyTotals.get(key) || 0);
        counts.push(dailyCounts.get(key) || 0);
      }
      avgValues = values.map((_, idx) => {
        const windowStart = Math.max(0, idx - 6),
          slice = values.slice(windowStart, idx + 1);
        return slice.reduce((a, b) => a + b, 0) / slice.length;
      });
    } else {
      const buckets = monthBuckets(start, end),
        monthlyTotals = new Map(),
        monthlyCounts = new Map();
      txs.forEach((t) => {
        const mk = monthKey(t.date);
        monthlyTotals.set(mk, (monthlyTotals.get(mk) || 0) + Math.abs(t.amount));
        monthlyCounts.set(mk, (monthlyCounts.get(mk) || 0) + 1);
      });
      labels = buckets.map((b) => b.label);
      values = buckets.map((b) => monthlyTotals.get(b.key) || 0);
      counts = buckets.map((b) => monthlyCounts.get(b.key) || 0);
      const mean = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
      avgValues = values.map(() => mean);
    }
    return {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Spending',
            data: values,
            backgroundColor: 'rgba(190,242,100,0.72)',
            borderColor: '#bef264',
            borderWidth: 1,
            borderRadius: 4,
            maxBarThickness: isMonth ? 20 : 38,
            order: 2,
          },
          {
            type: 'line',
            label: isMonth ? '7-day avg' : 'Period avg',
            data: avgValues,
            borderColor: '#78c7a3',
            backgroundColor: '#78c7a3',
            borderWidth: 2,
            borderDash: [5, 4],
            pointRadius: 0,
            pointHoverRadius: 4,
            tension: 0.25,
            order: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 180 },
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: {
            ...analysisAxisStyle(false),
            ticks: { color: '#788077', maxTicksLimit: isMonth ? 10 : 12, maxRotation: 0 },
          },
          y: { beginAtZero: true, ...analysisAxisStyle(true) },
        },
        plugins: {
          legend: { display: false },
          tooltip: analysisTooltipConfig({
            label: (ctx) => `${ctx.dataset.label}: ${exact(ctx.parsed.y)}`,
            afterBody: (items) => {
              const idx = items[0]?.dataIndex;
              if (idx === undefined) return '';
              const n = counts[idx];
              return `${n} ${n === 1 ? 'expense' : 'expenses'}`;
            },
          }),
        },
      },
    };
  });
}
function renderAnalysisCategories(categoryEntries, categoryCounts, totalSpent) {
  document.querySelector('#analysis-category-subtitle').textContent =
    analysisCategoryMode === 'grouped'
      ? 'Top parent categories by total spend'
      : 'Top subcategories by total spend';
  upsertAnalysisChart(
    'categories',
    '#analysis-category-chart',
    '#analysis-category-empty',
    categoryEntries.length > 0,
    () => {
      const top = categoryEntries.slice(0, 8),
        rest = categoryEntries.slice(8),
        rows = [...top];
      if (rest.length) {
        const restTotal = rest.reduce((sum, [, val]) => sum + val, 0),
          restLabel = rows.some(([name]) => name === 'Other') ? 'Other categories' : 'Other';
        rows.push([restLabel, restTotal]);
      }
      const labels = rows.map(([name]) => name),
        values = rows.map(([, val]) => val),
        barColors = rows.map((_, i) => colors[i % colors.length]);
      return {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'Spent',
              data: values,
              backgroundColor: barColors.map((c) => `${c}cc`),
              borderColor: barColors,
              borderWidth: 1,
              borderRadius: 4,
              maxBarThickness: 22,
            },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 180 },
          scales: {
            x: { beginAtZero: true, ...analysisAxisStyle(true) },
            y: {
              ...analysisAxisStyle(false),
              grid: { display: false },
              ticks: { color: '#c2c7c0' },
            },
          },
          plugins: {
            legend: { display: false },
            tooltip: analysisTooltipConfig({
              label: (ctx) => {
                const name = labels[ctx.dataIndex],
                  val = ctx.parsed.x,
                  pct = Math.round((val / (totalSpent || 1)) * 100),
                  count = categoryCounts.get(name);
                return count
                  ? `${exact(val)} (${pct}% · ${count} ${count === 1 ? 'expense' : 'expenses'})`
                  : `${exact(val)} (${pct}%)`;
              },
            }),
          },
        },
      };
    },
  );
}
function renderAnalysisMix(txs, start, end, selected, categoryEntries, categoryFn) {
  const isMonth = selected === 'month';
  document.querySelector('#analysis-mix-subtitle').textContent = isMonth
    ? 'Top 5 categories by week of month'
    : 'Top 5 categories by month';
  upsertAnalysisChart(
    'categoryMix',
    '#analysis-mix-chart',
    '#analysis-mix-empty',
    txs.length > 0,
    () => {
      const topNames = categoryEntries.slice(0, 5).map(([name]) => name),
        topSet = new Set(topNames),
        hasOther = categoryEntries.length > 5,
        otherLabel = topSet.has('Other') ? 'Other categories' : 'Other',
        seriesNames = hasOther ? [...topNames, otherLabel] : topNames;

      let buckets = [];
      if (isMonth) {
        const daysInMonth = end.getDate();
        for (let d = 1; d <= daysInMonth; d += 7) {
          const wEnd = Math.min(daysInMonth, d + 6);
          buckets.push({
            key: `${d}-${wEnd}`,
            label: `${d}-${wEnd}`,
            match: (txDate) => {
              const day = Number(txDate.slice(8, 10));
              return day >= d && day <= wEnd;
            },
          });
        }
      } else {
        buckets = monthBuckets(start, end).map((b) => ({
          key: b.key,
          label: b.label,
          match: (txDate) => monthKey(txDate) === b.key,
        }));
      }

      const datasets = seriesNames.map((name, idx) => {
        const color = idx < topNames.length ? colors[idx % colors.length] : '#5c635c';
        return {
          label: name,
          data: buckets.map((bucket) =>
            txs.reduce((sum, t) => {
              if (!bucket.match(t.date)) return sum;
              const cat = categoryFn(t),
                target = topSet.has(cat) ? cat : otherLabel;
              return target === name ? sum + Math.abs(t.amount) : sum;
            }, 0),
          ),
          backgroundColor: `${color}cc`,
          borderColor: color,
          borderWidth: 1,
          borderRadius: 2,
        };
      });

      return {
        type: 'bar',
        data: {
          labels: buckets.map((b) => b.label),
          datasets,
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 180 },
          interaction: { mode: 'index', intersect: false },
          scales: {
            x: {
              stacked: true,
              ...analysisAxisStyle(false),
              ticks: { color: '#788077', maxRotation: 0 },
            },
            y: { stacked: true, beginAtZero: true, ...analysisAxisStyle(true) },
          },
          plugins: {
            legend: {
              display: true,
              position: 'bottom',
              labels: {
                color: '#9aa196',
                boxWidth: 10,
                boxHeight: 10,
                padding: 12,
                font: { size: 11 },
              },
            },
            tooltip: analysisTooltipConfig({
              label: (ctx) => `${ctx.dataset.label}: ${exact(ctx.parsed.y)}`,
            }),
          },
        },
      };
    },
  );
}
function renderAnalysisMerchants(txs) {
  document.querySelector('#analysis-merchant-subtitle').textContent =
    'Highest total spend by merchant';
  upsertAnalysisChart(
    'merchants',
    '#analysis-merchant-chart',
    '#analysis-merchant-empty',
    txs.length > 0,
    () => {
      const totals = new Map(),
        counts = new Map();
      txs.forEach((t) => {
        const name = merchantLabel(t.description);
        totals.set(name, (totals.get(name) || 0) + Math.abs(t.amount));
        counts.set(name, (counts.get(name) || 0) + 1);
      });
      const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
        labels = top.map(([name]) => name),
        values = top.map(([, val]) => val);
      return {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'Total spent',
              data: values,
              backgroundColor: 'rgba(130,170,255,0.72)',
              borderColor: '#82aaff',
              borderWidth: 1,
              borderRadius: 4,
              maxBarThickness: 22,
            },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 180 },
          scales: {
            x: { beginAtZero: true, ...analysisAxisStyle(true) },
            y: {
              ...analysisAxisStyle(false),
              grid: { display: false },
              ticks: { color: '#c2c7c0' },
            },
          },
          plugins: {
            legend: { display: false },
            tooltip: analysisTooltipConfig({
              label: (ctx) => {
                const name = labels[ctx.dataIndex],
                  total = ctx.parsed.x,
                  count = counts.get(name) || 1;
                return `${exact(total)} (${count} ${count === 1 ? 'expense' : 'expenses'} · avg ${exact(total / count)})`;
              },
            }),
          },
        },
      };
    },
  );
}
function renderAnalysisWeekday(txs, start, end) {
  document.querySelector('#analysis-weekday-subtitle').textContent =
    'Average spend per calendar day of week';
  upsertAnalysisChart(
    'weekday',
    '#analysis-weekday-chart',
    '#analysis-weekday-empty',
    txs.length > 0,
    () => {
      const dailyTotals = new Map(),
        dailyCounts = new Map();
      txs.forEach((t) => {
        dailyTotals.set(t.date, (dailyTotals.get(t.date) || 0) + Math.abs(t.amount));
        dailyCounts.set(t.date, (dailyCounts.get(t.date) || 0) + 1);
      });
      const totals = Array(7).fill(0),
        daySlots = Array(7).fill(0),
        activeDays = Array(7).fill(0),
        txCounts = Array(7).fill(0);
      for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const idx = (d.getDay() + 6) % 7,
          key = dateKey(d),
          spent = dailyTotals.get(key) || 0;
        daySlots[idx] += 1;
        totals[idx] += spent;
        txCounts[idx] += dailyCounts.get(key) || 0;
        if (spent > 0) activeDays[idx] += 1;
      }
      const averages = totals.map((total, idx) => (daySlots[idx] ? total / daySlots[idx] : 0));
      return {
        type: 'bar',
        data: {
          labels: weekdayNames,
          datasets: [
            {
              label: 'Average spend',
              data: averages,
              backgroundColor: 'rgba(120,199,163,0.72)',
              borderColor: '#78c7a3',
              borderWidth: 1,
              borderRadius: 4,
              maxBarThickness: 36,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 180 },
          scales: {
            x: { ...analysisAxisStyle(false), grid: { display: false } },
            y: { beginAtZero: true, ...analysisAxisStyle(true) },
          },
          plugins: {
            legend: { display: false },
            tooltip: analysisTooltipConfig({
              label: (ctx) => `Average: ${exact(ctx.parsed.y)}`,
              afterBody: (items) => {
                const idx = items[0]?.dataIndex;
                if (idx === undefined) return '';
                return [
                  `Total: ${exact(totals[idx])}`,
                  `${txCounts[idx]} expenses across ${activeDays[idx]}/${daySlots[idx]} days`,
                ];
              },
            }),
          },
        },
      };
    },
  );
}
function renderAnalysis() {
  const select = document.querySelector('#analysis-period'),
    selected = select.value,
    periodLabel = select.selectedOptions[0].textContent,
    range = analysisRange();
  if (!range) {
    document.querySelector('#analysis-caption').textContent =
      'No expense history yet. Import a CSV to explore spending trends.';
    renderAnalysisSummary([], 0, null, selected, []);
    upsertAnalysisChart('trend', '#analysis-trend-chart', '#analysis-trend-empty', false);
    upsertAnalysisChart(
      'categories',
      '#analysis-category-chart',
      '#analysis-category-empty',
      false,
    );
    upsertAnalysisChart('categoryMix', '#analysis-mix-chart', '#analysis-mix-empty', false);
    upsertAnalysisChart('merchants', '#analysis-merchant-chart', '#analysis-merchant-empty', false);
    upsertAnalysisChart('weekday', '#analysis-weekday-chart', '#analysis-weekday-empty', false);
    return;
  }
  const [start, end] = range,
    startKey = dateKey(start),
    endKey = dateKey(end),
    txs = state.transactions.filter(
      (t) => !t.excluded_from_budget && t.amount < 0 && t.date >= startKey && t.date <= endKey,
    ),
    totalSpent = txs.reduce((sum, t) => sum + Math.abs(t.amount), 0),
    categoryFn = (t) =>
      analysisCategoryMode === 'grouped' ? rootCategory(t.category) : t.category,
    categoryTotals = new Map(),
    categoryCounts = new Map();
  txs.forEach((t) => {
    const cat = categoryFn(t);
    categoryTotals.set(cat, (categoryTotals.get(cat) || 0) + Math.abs(t.amount));
    categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
  });
  const categoryEntries = [...categoryTotals.entries()].sort((a, b) => b[1] - a[1]);
  document.querySelector('#analysis-caption').textContent =
    `${periodLabel} · ${start.toLocaleDateString('en-ZA')} to ${end.toLocaleDateString('en-ZA')} · Excluded expenses omitted`;
  renderAnalysisSummary(txs, totalSpent, range, selected, categoryEntries);
  renderAnalysisTrend(txs, start, end, selected);
  renderAnalysisCategories(categoryEntries, categoryCounts, totalSpent);
  renderAnalysisMix(txs, start, end, selected, categoryEntries, categoryFn);
  renderAnalysisMerchants(txs);
  renderAnalysisWeekday(txs, start, end);
}
function hideTransactionTooltip(force = false) {
  clearTimeout(trendTooltipState.hideTimer);
  trendTooltipState.hideTimer = null;
  if (!force && (trendTooltipState.hovered || trendTooltipState.pinned)) return;
  if (force) {
    trendTooltipState.hovered = false;
    trendTooltipState.pinned = false;
    trendTooltipState.pinnedIndex = null;
  }
  const element = trendTooltipState.element;
  if (!element) return;
  element.classList.remove('visible', 'pinned');
}
function ensureTransactionTooltipElement(chart) {
  const parent = chart.canvas.parentNode;
  let element = parent.querySelector('.chart-tooltip');
  if (!element) {
    element = document.createElement('div');
    element.className = 'chart-tooltip';
    element.addEventListener('mouseenter', () => {
      trendTooltipState.hovered = true;
      clearTimeout(trendTooltipState.hideTimer);
      trendTooltipState.hideTimer = null;
    });
    element.addEventListener('mouseleave', () => {
      trendTooltipState.hovered = false;
      if (!trendTooltipState.pinned) {
        clearTimeout(trendTooltipState.hideTimer);
        trendTooltipState.hideTimer = setTimeout(() => hideTransactionTooltip(), 150);
      }
    });
    parent.appendChild(element);
  }
  trendTooltipState.element = element;
  trendTooltipState.chart = chart;
  return element;
}
function populateTransactionTooltip(chart, element, dataIndex, caretX, caretY) {
  const day = chart.$dayData?.[dataIndex];
  if (!day) return;
  const parent = chart.canvas.parentNode;
  element.replaceChildren();
  const title = document.createElement('div');
  title.className = 'chart-tooltip-title';
  title.textContent = new Intl.DateTimeFormat('en-ZA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${day.date}T12:00:00`));
  element.appendChild(title);
  const total = document.createElement('div');
  total.className = 'chart-tooltip-total';
  total.textContent = `Included spending · ${exact(day.spending)}`;
  element.appendChild(total);
  if (day.transactions.length) {
    const list = document.createElement('div');
    list.className = 'chart-tooltip-list';
    day.transactions.forEach((transaction) => {
      const row = document.createElement('div');
      row.className = 'chart-tooltip-row';
      const details = document.createElement('div'),
        description = document.createElement('span'),
        category = document.createElement('small'),
        amount = document.createElement('span');
      description.className = 'chart-tooltip-description';
      description.textContent = transaction.description;
      category.className = 'chart-tooltip-category';
      category.textContent = `${transaction.category}${transaction.excluded_from_budget ? ' · excluded' : ''}`;
      amount.className = `chart-tooltip-amount ${transaction.amount >= 0 ? 'positive' : 'negative'}`;
      amount.textContent = exact(transaction.amount);
      details.append(description, category);
      row.append(details, amount);
      list.appendChild(row);
    });
    element.appendChild(list);
  } else {
    const empty = document.createElement('div');
    empty.className = 'chart-tooltip-empty';
    empty.textContent = 'No transactions on this day.';
    element.appendChild(empty);
  }
  element.classList.add('visible');
  element.classList.toggle('pinned', trendTooltipState.pinned);
  const maxLeft = parent.clientWidth - element.offsetWidth - 8,
    maxTop = parent.clientHeight - element.offsetHeight - 8;
  let left = chart.canvas.offsetLeft + caretX + 12,
    top = chart.canvas.offsetTop + caretY + 12;
  if (left > maxLeft) left = chart.canvas.offsetLeft + caretX - element.offsetWidth - 12;
  if (top > maxTop) top = chart.canvas.offsetTop + caretY - element.offsetHeight - 12;
  element.style.left = `${Math.max(8, left)}px`;
  element.style.top = `${Math.max(8, top)}px`;
}
function renderTransactionTooltip(context) {
  const { chart, tooltip } = context,
    element = ensureTransactionTooltipElement(chart);
  if (!tooltip || tooltip.opacity === 0) {
    if (trendTooltipState.hovered || trendTooltipState.pinned) return;
    clearTimeout(trendTooltipState.hideTimer);
    trendTooltipState.hideTimer = setTimeout(() => hideTransactionTooltip(), 180);
    return;
  }
  clearTimeout(trendTooltipState.hideTimer);
  trendTooltipState.hideTimer = null;
  if (trendTooltipState.hovered || trendTooltipState.pinned) return;
  const point = tooltip.dataPoints?.[0];
  if (!point) return;
  populateTransactionTooltip(chart, element, point.dataIndex, tooltip.caretX, tooltip.caretY);
}
function renderBreakdown(mt) {
  let totals = {};
  expenses(mt).forEach(
    (t) => (totals[t.category] = (totals[t.category] || 0) + Math.abs(t.amount)),
  );
  let entries = Object.entries(totals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5),
    sum = entries.reduce((a, x) => a + x[1], 0),
    r = 52,
    c = 2 * Math.PI * r,
    offset = 0;
  let circles = entries
    .map((e, i) => {
      let len = sum ? (e[1] / sum) * c : 0,
        el = `<circle class="donut-segment" data-index="${i}" cx="72" cy="72" r="${r}" fill="none" stroke="${colors[i]}" stroke-width="14" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-offset}"/>`;
      offset += len;
      return el;
    })
    .join('');
  const container = document.querySelector('#breakdown');
  container.innerHTML = `<div class="donut"><svg viewBox="0 0 144 144"><circle cx="72" cy="72" r="52" fill="none" stroke="#2a2e2a" stroke-width="14"/>${circles}</svg><div class="donut-center"><b>${money(sum)}</b><small>spent</small></div></div><div class="key">${entries.map((e, i) => `<div class="key-row" data-index="${i}"><i class="swatch" style="background:${colors[i]}"></i><span>${esc(e[0])}</span><b>${Math.round((e[1] / (sum || 1)) * 100)}%</b></div>`).join('') || '<span class="subtle">No spending recorded yet</span>'}</div><div class="donut-tooltip"><div class="donut-tooltip-title"></div><div class="donut-tooltip-amount"></div></div>`;
  if (!entries.length) return;
  const segments = container.querySelectorAll('.donut-segment'),
    keyRows = container.querySelectorAll('.key-row'),
    centerValue = container.querySelector('.donut-center b'),
    centerLabel = container.querySelector('.donut-center small'),
    tooltip = container.querySelector('.donut-tooltip'),
    tooltipTitle = tooltip.querySelector('.donut-tooltip-title'),
    tooltipAmount = tooltip.querySelector('.donut-tooltip-amount');
  const positionTooltip = (event) => {
    const rect = container.getBoundingClientRect(),
      maxLeft = Math.max(8, container.clientWidth - tooltip.offsetWidth - 8),
      maxTop = Math.max(8, container.clientHeight - tooltip.offsetHeight - 8);
    let left = event.clientX - rect.left + 12,
      top = event.clientY - rect.top + 12;
    if (left > maxLeft) left = event.clientX - rect.left - tooltip.offsetWidth - 12;
    if (top > maxTop) top = event.clientY - rect.top - tooltip.offsetHeight - 12;
    tooltip.style.left = `${Math.max(8, left)}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  };
  const activate = (index, event) => {
    const [category, amount] = entries[index],
      pct = Math.round((amount / (sum || 1)) * 100);
    segments.forEach((seg, idx) => {
      seg.classList.toggle('active', idx === index);
      seg.classList.toggle('dimmed', idx !== index);
    });
    keyRows.forEach((row, idx) => {
      row.classList.toggle('active', idx === index);
      row.classList.toggle('dimmed', idx !== index);
    });
    centerValue.textContent = money(amount);
    centerLabel.textContent = category;
    tooltipTitle.textContent = category;
    tooltipAmount.textContent = `${exact(amount)} · ${pct}%`;
    tooltip.classList.add('visible');
    if (event) positionTooltip(event);
  };
  const reset = () => {
    segments.forEach((seg) => seg.classList.remove('active', 'dimmed'));
    keyRows.forEach((row) => row.classList.remove('active', 'dimmed'));
    centerValue.textContent = money(sum);
    centerLabel.textContent = 'spent';
    tooltip.classList.remove('visible');
  };
  [...segments, ...keyRows].forEach((node) => {
    const index = Number(node.dataset.index);
    node.addEventListener('mouseenter', (event) => activate(index, event));
    node.addEventListener('mousemove', positionTooltip);
    node.addEventListener('mouseleave', reset);
  });
}
function renderBudgets(monthTransactions) {
  let spent = {};
  expenses(monthTransactions).forEach(
    (t) => (spent[t.category] = (spent[t.category] || 0) + Math.abs(t.amount)),
  );
  let categories = [...new Set([...state.categories, ...Object.keys(state.budgets)])];
  function budgetRow(category, index) {
    let hasBudget = Object.prototype.hasOwnProperty.call(state.budgets, category),
      limit = Number(state.budgets[category] || 0),
      amount = spent[category] || 0,
      pct = hasBudget && limit ? Math.min((amount / limit) * 100, 100) : 0,
      encoded = encodeURIComponent(category).replace(/'/g, '%27'),
      budgetAction = hasBudget
        ? `<button class="budget-edit" title="Edit budget" onclick="editBudget(decodeURIComponent('${encoded}'),${limit})">✎</button> <button class="budget-edit" title="Remove budget category" onclick="removeBudget(decodeURIComponent('${encoded}'))">×</button>`
        : `<button class="budget-edit" onclick="editBudget(decodeURIComponent('${encoded}'),null)">Set budget</button>`;
    return `<div><div class="budget-item-head"><span><i class="dot" style="background:${colors[index % colors.length]}"></i>${esc(categoryLabel(category))}</span><span><b>${money(amount)}</b> <span class="subtle">/ ${hasBudget ? money(limit) : 'Not set'}</span> ${budgetAction}</span></div><div class="budget-track"><div class="budget-fill ${hasBudget && limit && amount > limit ? 'over' : ''}" style="width:${pct}%"></div></div></div>`;
  }
  let budgeted = categories.filter((category) =>
    Object.prototype.hasOwnProperty.call(state.budgets, category),
  );
  document.querySelector('#budget-preview').innerHTML =
    budgeted.map((category, index) => budgetRow(category, index)).join('') ||
    '<div class="empty">No budgets yet. Set one in the Budgets tab.</div>';
  document.querySelector('#all-budgets').innerHTML =
    categories.map((category, index) => budgetRow(category, index)).join('') +
    `<button class="btn secondary" style="align-self:start;margin-top:4px" onclick="addBudget()">+ Add category budget</button>`;
}
async function deleteCategory(name) {
  const fallback = state.category_parents[name] || 'Uncategorised',
    transactionCount = state.transactions.filter(
      (transaction) => transaction.category === name,
    ).length;
  if (
    !(await askConfirm({
      title: `Delete ${name}?`,
      message: `Its ${transactionCount} transaction(s) and matching merchant rules will be reassigned to ${fallback}; child categories move to its parent and its budget is removed.`,
      confirmLabel: 'Delete',
      danger: true,
    }))
  )
    return;
  try {
    await api('/api/category', { name }, 'DELETE');
    await refresh();
    toast(`${name} deleted. Transactions were reassigned to ${fallback}.`);
  } catch (error) {
    toast(error.message);
  }
}
async function updateCategoryParent(name, parent) {
  await api('/api/category', { name, parent: parent || null });
  await refresh();
  toast('Category grouping saved.');
}
async function addManagedCategory() {
  const input = document.querySelector('#new-category-name'),
    name = input.value.trim(),
    parent = document.querySelector('#new-category-parent').value || null;
  if (!name) return toast('Enter a category name.');
  if (state.categories.some((category) => category.toLowerCase() === name.toLowerCase()))
    return toast('That category already exists. Set its parent in the list below.');
  try {
    await api('/api/category', { name, parent });
    input.value = '';
    await refresh();
    toast('Category added.');
  } catch (error) {
    toast(error.message);
  }
}
async function resetAppData() {
  const confirmed = await askConfirm({
    title: 'Reset all app data?',
    message:
      'This permanently clears imported expenses, budgets, categories, and saved rules. Only Uncategorised will remain.',
    confirmLabel: 'Reset all data',
    danger: true,
  });
  if (!confirmed) return;
  await api('/api/reset', {}, 'DELETE');
  categoryDataGeneration += 1;
  expandedCategories.clear();
  categoryTransactionPages.clear();
  categoryTransactionCache.clear();
  pendingCategoryPages.clear();
  await refresh();
  toast('App data reset.');
}
async function refresh() {
  state = await api('/api');
  categoryDataGeneration += 1;
  categoryTransactionCache.clear();
  pendingCategoryPages.clear();
  render();
}
function renderExclusionRules() {
  const rules = state.exclusion_rules || [];
  document.querySelector('#exclusion-rules').innerHTML = rules.length
    ? rules
        .map(
          (rule) =>
            `<div class="exclusion-rule"><span>Contains <strong>${esc(rule.pattern)}</strong></span><button class="category-delete" title="Remove rule" aria-label="Remove exclusion rule ${esc(rule.pattern)}" onclick="deleteExclusionRule(${rule.id})">×</button></div>`,
        )
        .join('')
    : '<span class="subtle">No automatic exclusion rules yet.</span>';
}
function renderMerchantRules() {
  const rules = state.merchant_rules || [],
    addCategory = document.querySelector('#merchant-rule-category'),
    previous = addCategory.value,
    categories = state.categories
      .slice()
      .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)));
  addCategory.innerHTML = categories
    .map((category) => `<option value="${esc(category)}">${esc(categoryLabel(category))}</option>`)
    .join('');
  if (categories.includes(previous)) addCategory.value = previous;
  document.querySelector('#merchant-rules').innerHTML = rules.length
    ? rules
        .map((rule) => {
          const merchant = encodeURIComponent(rule.merchant).replace(/'/g, '%27');
          return `<div class="merchant-rule-row"><strong>${esc(rule.merchant)}</strong><select class="cat-select" aria-label="Category for ${esc(rule.merchant)}" onchange="updateMerchantRule(decodeURIComponent('${merchant}'),this.value)">${state.categories
            .slice()
            .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)))
            .map(
              (category) =>
                `<option value="${esc(category)}" ${category === rule.category ? 'selected' : ''}>${esc(categoryLabel(category))}</option>`,
            )
            .join(
              '',
            )}</select><button class="category-delete" title="Remove rule" aria-label="Remove categorization rule for ${esc(rule.merchant)}" onclick="deleteMerchantRule(decodeURIComponent('${merchant}'))">×</button></div>`;
        })
        .join('')
    : '<span class="subtle">No learned categorization rules yet. Assign a category to a transaction to create one.</span>';
}
async function updateMerchantRule(merchant, category) {
  const result = await api('/api/merchant-rule', { merchant, category });
  await refresh();
  toast(`Rule updated · ${result.affected} matching expense(s) recategorized.`);
}
async function addMerchantRule() {
  const input = document.querySelector('#merchant-rule-merchant'),
    merchant = input.value.trim(),
    category = document.querySelector('#merchant-rule-category').value;
  if (!merchant) return toast('Enter a merchant or statement description.');
  try {
    const result = await api('/api/merchant-rule', { merchant, category });
    input.value = '';
    await refresh();
    toast(`Rule saved · ${result.affected} matching expense(s) categorized.`);
  } catch (error) {
    toast(error.message);
  }
}
async function deleteMerchantRule(merchant) {
  await api('/api/merchant-rule', { merchant }, 'DELETE');
  await refresh();
  toast('Automatic categorization rule removed.');
}
async function addExclusionRule() {
  const input = document.querySelector('#exclusion-pattern'),
    pattern = input.value.trim();
  if (!pattern) return toast('Enter a description to match.');
  try {
    const result = await api('/api/exclusion-rule', { pattern });
    input.value = '';
    await refresh();
    toast(`Rule saved · ${result.affected} existing transaction(s) excluded.`);
  } catch (error) {
    toast(error.message);
  }
}
async function deleteExclusionRule(id) {
  await api('/api/exclusion-rule', { id }, 'DELETE');
  await refresh();
  toast('Automatic exclusion rule removed.');
}
async function setCategory(id, category) {
  await api('/api/transaction/category', { id, category });
  await refresh();
  toast('Category saved. Future imports will learn this merchant.');
}
async function categoryChanged(id, select) {
  let category = select.value;
  if (category === '__add_category__') {
    const previous = select.dataset.current;
    const entered = await askInput({
      title: 'Add a category',
      message: 'Create a category and use it for this transaction.',
      label: 'Category name',
      placeholder: 'e.g. Home supplies',
      confirmLabel: 'Add category',
    });
    if (entered === null) {
      select.value = previous;
      return;
    }
    category = entered.trim();
    if (!category || category === '__add_category__') {
      select.value = previous;
      toast('Enter a valid category name.');
      return;
    }
    const existing = state.categories.find((item) => item.toLowerCase() === category.toLowerCase());
    if (existing) category = existing;
  }
  await setCategory(id, category);
}
async function setExcluded(id, excluded) {
  await api('/api/transaction/exclusion', { id, excluded });
  await refresh();
  toast(excluded ? 'Transaction excluded from budget.' : 'Transaction included in budget.');
}
async function editBudget(category, amount) {
  let value = await askInput({
    title: `Budget for ${category}`,
    message: 'Set a monthly spending goal in ZAR.',
    label: 'Monthly amount · ZAR',
    value: amount ?? '',
    placeholder: '0.00',
    inputMode: 'decimal',
    confirmLabel: 'Save budget',
  });
  if (value === null) return;
  value = value.trim();
  if (!value) return toast('Enter a monthly amount.');
  if (!Number.isFinite(Number(value)) || Number(value) < 0) return toast('Enter a valid amount.');
  await api('/api/budget', { category, amount: Number(value) });
  await refresh();
  toast('Budget updated.');
}
async function addBudget() {
  let category = await askInput({
    title: 'Choose a category',
    message: 'Add a monthly goal to an existing category.',
    label: 'Category name',
    placeholder: 'e.g. Dining',
    confirmLabel: 'Continue',
  });
  if (!category) return;
  category = category.trim();
  if (!category) return;
  if (!state.categories.includes(category)) {
    state.categories.push(category);
    state.categories.sort();
  }
  let amount = Object.prototype.hasOwnProperty.call(state.budgets, category)
    ? state.budgets[category]
    : null;
  await editBudget(category, amount);
}
async function removeBudget(category) {
  if (
    !(await askConfirm({
      title: 'Remove monthly budget?',
      message: `Remove the monthly budget for ${category}? Categorized transactions will stay unchanged.`,
      confirmLabel: 'Remove',
    }))
  )
    return;
  await api('/api/budget', { category }, 'DELETE');
  await refresh();
  toast('Budget category removed.');
}
document.querySelector('#file').addEventListener('change', async (e) => {
  let f = e.target.files[0];
  if (!f) return;
  try {
    let result = await api('/api/import', { csv: await f.text() });
    await refresh();
    toast(`${result.inserted} imported · ${result.duplicates} duplicates skipped`);
  } catch (err) {
    toast(err.message);
  }
  e.target.value = '';
});
document.querySelector('#search').addEventListener('input', (e) => {
  txFilters.query = e.target.value.trim().toLowerCase();
  renderTransactionsTable();
});
document.querySelector('#tx-date-from').addEventListener('change', (e) => {
  txFilters.from = e.target.value;
  renderTransactionsTable();
});
document.querySelector('#tx-date-to').addEventListener('change', (e) => {
  txFilters.to = e.target.value;
  renderTransactionsTable();
});
document.querySelector('#tx-category-filter').addEventListener('change', (e) => {
  txFilters.category = e.target.value;
  renderTransactionsTable();
});
function showView(view) {
  hideTransactionTooltip(true);
  document.querySelectorAll('.section').forEach((s) => s.classList.toggle('active', s.id === view));
  document.querySelector('#period-controls').hidden = ['rules', 'categories'].includes(view);
  document
    .querySelectorAll('.nav button')
    .forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  document.querySelector('#page-title').textContent = {
    overview: 'Your money, in focus.',
    transactions: 'Every transaction.',
    budgets: 'Plan with intention.',
    analysis: 'Understand your spending.',
    rules: 'Manage your rules.',
    categories: 'Organize your categories.',
  }[view];
  if (view === 'transactions') document.querySelector('#search').focus();
  if (view === 'analysis') renderAnalysis();
}
document
  .querySelectorAll('.nav button')
  .forEach((b) => (b.onclick = () => showView(b.dataset.view)));
document.querySelector('#analysis-period').addEventListener('change', renderAnalysis);
document.addEventListener('click', (event) => {
  if (!trendTooltipState.pinned) return;
  const target = event.target;
  if (
    trendTooltipState.chart?.canvas.contains(target) ||
    trendTooltipState.element?.contains(target)
  ) {
    return;
  }
  hideTransactionTooltip(true);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && trendTooltipState.pinned) hideTransactionTooltip(true);
});
refresh().catch((e) => toast(e.message));
