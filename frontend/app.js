const state = {
  requests: [],
  quotes: [],
  orders: [],
};

const money = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
});

const $ = (selector) => document.querySelector(selector);

document.addEventListener('DOMContentLoaded', () => {
  const requiredDate = new Date();
  requiredDate.setDate(requiredDate.getDate() + 21);
  $('#request-form').requiredDate.value = requiredDate.toISOString().slice(0, 10);

  const validUntil = new Date();
  validUntil.setDate(validUntil.getDate() + 10);
  $('#quote-form').validUntil.value = validUntil.toISOString().slice(0, 10);

  document.querySelectorAll('.nav-item').forEach((button) => {
    button.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach((item) => item.classList.remove('active'));
      button.classList.add('active');
      document.getElementById(button.dataset.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  $('#refresh-btn').addEventListener('click', loadOverview);
  $('#request-form').addEventListener('submit', createRequest);
  $('#quote-form').addEventListener('submit', createQuote);
  loadOverview();
});

async function loadOverview() {
  const data = await api('/api/overview');
  applyState(data);
  toast('数据已刷新');
}

async function createRequest(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = {
    itemName: form.itemName.value.trim(),
    quantity: Number(form.quantity.value),
    unit: form.unit.value.trim(),
    budgetCents: toCents(form.budget.value),
    requiredDate: form.requiredDate.value,
    requester: form.requester.value.trim(),
    note: form.note.value.trim(),
  };
  const data = await api('/api/requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  applyState(data);
  form.reset();
  toast('询价单已创建');
}

async function createQuote(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const requestId = form.requestId.value;
  if (!requestId) {
    toast('请先选择询价单');
    return;
  }
  const payload = {
    supplierName: form.supplierName.value.trim(),
    unitPriceCents: toCents(form.unitPrice.value),
    freightCents: toCents(form.freight.value),
    leadDays: Number(form.leadDays.value),
    paymentTerms: form.paymentTerms.value.trim(),
    validUntil: form.validUntil.value,
    remark: form.remark.value.trim(),
  };
  const data = await api(`/api/requests/${requestId}/quotes`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  applyState(data);
  toast('报价已保存');
}

async function createOrder(requestId, quoteId) {
  try {
    const data = await api(`/api/requests/${requestId}/orders`, {
      method: 'POST',
      body: JSON.stringify({ quoteId }),
    });
    applyState(data);
    toast('采购订单已生成');
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'request failed');
  }
  return data;
}

function applyState(data) {
  state.requests = data.requests || [];
  state.quotes = data.quotes || [];
  state.orders = data.orders || [];
  renderMetrics();
  renderSelects();
  renderRequests();
}

function renderMetrics() {
  const openRequests = state.requests.filter((item) => item.status === 'quoting').length;
  const quoteCount = state.quotes.length;
  const orderCount = state.orders.length;
  const totalSpend = state.orders.reduce((sum, order) => sum + order.totalCents, 0);
  $('#metrics').innerHTML = [
    metric('待比价询价单', openRequests),
    metric('已收报价', quoteCount),
    metric('已生成订单', orderCount),
    metric('订单金额', formatCents(totalSpend)),
  ].join('');
}

function metric(label, value) {
  return `<div class="metric"><span>${escapeHTML(label)}</span><strong>${escapeHTML(String(value))}</strong></div>`;
}

function renderSelects() {
  const quoting = state.requests.filter((item) => item.status === 'quoting');
  $('#quote-request-select').innerHTML = quoting.length
    ? quoting.map((request) => `<option value="${request.id}">${escapeHTML(request.itemName)} · ${request.quantity}${escapeHTML(request.unit)}</option>`).join('')
    : '<option value="">暂无可报价询价单</option>';
}

function renderRequests() {
  if (!state.requests.length) {
    $('#request-list').innerHTML = '<div class="empty">暂无询价单。</div>';
    return;
  }
  $('#request-list').innerHTML = state.requests.map(renderRequestCard).join('');
  document.querySelectorAll('[data-order]').forEach((button) => {
    button.addEventListener('click', () => {
      createOrder(button.dataset.requestId, button.dataset.quoteId);
    });
  });
}

function renderRequestCard(request) {
  const quotes = state.quotes.filter((quote) => quote.requestId === request.id);
  const order = state.orders.find((item) => item.requestId === request.id);
  const statusBadge = order
    ? `<span class="badge done">已下单 ${escapeHTML(order.orderNo)}</span>`
    : '<span class="badge warn">报价中</span>';
  return `
    <article class="request-card">
      <div class="request-head">
        <div>
          <h3>${escapeHTML(request.itemName)}</h3>
          <div class="request-meta">
            <span class="badge">${request.quantity}${escapeHTML(request.unit)}</span>
            <span class="badge">预算 ${formatCents(request.budgetCents)}</span>
            <span class="badge">需求 ${escapeHTML(request.requiredDate)}</span>
            <span class="badge">申请 ${escapeHTML(request.requester)}</span>
            ${statusBadge}
          </div>
        </div>
        <div>${quotes.length} 家报价</div>
      </div>
      ${quotes.length ? renderQuoteTable(request, quotes, order) : '<div class="empty">尚未录入供应商报价。</div>'}
    </article>
  `;
}

function getQuoteValidity(validUntil) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const until = new Date(validUntil + 'T00:00:00');
  const diffMs = until.getTime() - today.getTime();
  const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { status: 'expired', days: diffDays };
  if (diffDays <= 7) return { status: 'expiring', days: diffDays };
  return { status: 'valid', days: diffDays };
}

function isQuoteValid(validUntil) {
  return getQuoteValidity(validUntil).status !== 'expired';
}

function renderQuoteTable(request, quotes, order) {
  const sortedQuotes = [...quotes].sort((a, b) => {
    const va = getQuoteValidity(a.validUntil);
    const vb = getQuoteValidity(b.validUntil);
    const orderMap = { expired: 2, expiring: 1, valid: 0 };
    if (orderMap[va.status] !== orderMap[vb.status]) {
      return orderMap[va.status] - orderMap[vb.status];
    }
    return a.totalCents - b.totalCents;
  });
  return `
    <table class="quote-table">
      <thead>
        <tr>
          <th>供应商</th>
          <th>单价</th>
          <th>运费</th>
          <th>总价</th>
          <th>交期</th>
          <th>付款</th>
          <th>有效期</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        ${sortedQuotes.map((quote) => {
          const v = getQuoteValidity(quote.validUntil);
          const rowClass = v.status === 'expired' ? 'quote-expired' : v.status === 'expiring' ? 'quote-expiring' : '';
          const validityBadge = v.status === 'expired'
            ? `<span class="badge danger">已过期${Math.abs(v.days)}天</span>`
            : v.status === 'expiring'
            ? `<span class="badge warn">${v.days === 0 ? '今日到期' : v.days + '天后到期'}</span>`
            : '';
          const validUntilDisplay = v.status === 'expired'
            ? `<span class="date-expired">${escapeHTML(quote.validUntil)}</span>`
            : escapeHTML(quote.validUntil);
          const showRecommended = v.status !== 'expired' && quote.isRecommended;
          const buttonDisabled = !!order;
          const buttonText = order
            ? '已下单'
            : v.status === 'expired'
            ? '尝试下单'
            : '生成订单';
          return `
          <tr class="${rowClass}">
            <td>
              <div class="supplier-cell">
                <span class="supplier-name">${escapeHTML(quote.supplierName)}</span>
                <div class="badge-row">
                  ${showRecommended ? '<span class="badge done">推荐</span>' : ''}
                  ${validityBadge}
                </div>
              </div>
            </td>
            <td>${formatCents(quote.unitPriceCents)}</td>
            <td>${formatCents(quote.freightCents)}</td>
            <td><strong>${formatCents(quote.totalCents)}</strong></td>
            <td>${quote.leadDays} 天</td>
            <td>${escapeHTML(quote.paymentTerms)}</td>
            <td>${validUntilDisplay}</td>
            <td>
              <button class="order-button${v.status === 'expired' ? ' expired' : ''}" data-order data-request-id="${request.id}" data-quote-id="${quote.id}" ${buttonDisabled ? 'disabled' : ''}>
                ${buttonText}
              </button>
            </td>
          </tr>
        `}).join('')}
      </tbody>
    </table>
  `;
}

function formatCents(cents) {
  return money.format((Number(cents) || 0) / 100);
}

function toCents(value) {
  return Math.round(Number(value || 0) * 100);
}

function toast(message, type) {
  const el = $('#toast');
  el.textContent = message;
  el.className = 'toast show' + (type === 'error' ? ' toast-error' : '');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    el.classList.remove('show');
  }, type === 'error' ? 4000 : 1800);
}

function escapeHTML(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
