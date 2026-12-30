function escapeHTML(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
const API = '/api';
let adminToken = localStorage.getItem('af_admin_token');
let adminUser = JSON.parse(localStorage.getItem('af_admin_user') || 'null');
let allVegetables = [], allVendors = [], allOrders = [], charts = {};

document.addEventListener('DOMContentLoaded', () => {
  updateClock();
  setInterval(updateClock, 60000);
  updateLangBtn();
  applyTranslations();
  if (adminToken && adminUser) showApp();
  else location.replace('/?role=admin&farm='+encodeURIComponent(localStorage.getItem('af_admin_farm')||'AF001'));
});

function updateClock() {
  const el = document.getElementById('topbarTime');
  if (el) el.textContent = new Date().toLocaleString('en-IN', {weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
}

// ============ LANG TOGGLE ============
window.toggleLang = function() {
  currentLang = currentLang === 'en' ? 'mr' : 'en';
  localStorage.setItem('af_lang', currentLang);
  updateLangBtn();
  applyTranslations();
  refreshAllSections();
};

function refreshAllSections() {
  const active = document.querySelector('.nav-item.active');
  if (active) {
    const sec = active.dataset.section;
    updatePageTitle(sec);
    if (sec === 'vegetables' && allVegetables.length) renderVegetableTable(allVegetables);
    if (sec === 'vendors' && allVendors.length) renderVendorTable(allVendors);
    if (sec === 'orders' && allOrders.length) renderOrderTable(allOrders);
    if (sec === 'dashboard' && window._dashData) renderKPI(window._dashData.kpi);
  }
}

function updatePageTitle(name) {
  const titles = {
    dashboard: t('navDashboard'), vegetables: t('navVegetables'),
    vendors: t('navVendors'), orders: t('navOrders'),
    invoices: t('navInvoices'), payments: t('navPayments'),
    ledger: t('navLedger'), reports: t('navReports'),
    farmers: t('navFarmers')
  };
  document.getElementById('pageTitle').textContent = titles[name] || name;
}

// ============ API ============
async function api(endpoint, method = 'GET', body = null, isFormData = false) {
  const opts = { method, headers: {} };
  if (adminToken) opts.headers['Authorization'] = 'Bearer ' + adminToken;
  if (body && !isFormData) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  else if (body) opts.body = body;
  const res = await fetch(API + endpoint, opts);
  if (res.headers.get('content-type')?.includes('application/pdf')) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { if (res.status === 401 && adminToken) adminLogout(); throw { status: res.status, message: data.error || 'Request failed' }; }
  return data;
}

// ============ LOGIN/LOGOUT ============
async function adminLogin(e) {
  e.preventDefault();
  const btn = document.getElementById('loginSubmitBtn');
  const err = document.getElementById('loginError');
  err.style.display = 'none';
  btn.disabled = true; btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> ${currentLang === 'mr' ? 'लॉगिन होत आहे...' : 'Logging in...'}`;
  try {
    const data = await api('/auth/admin/login', 'POST', {
      email: document.getElementById('adminEmail').value,
      password: document.getElementById('adminPassword').value
    });
    adminToken = data.token;
    adminUser = { name: data.name, email: data.email };
    localStorage.setItem('af_admin_token', adminToken);
    localStorage.setItem('af_admin_user', JSON.stringify(adminUser));
    showApp();
  } catch (ex) {
    err.textContent = ex.message; err.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fas fa-sign-in-alt"></i> ${t('loginToDashboard')}`;
  }
}

function showApp() {
  document.getElementById('loginPage').style.display = 'none';
  document.getElementById('adminApp').style.display = 'flex';
  if (adminUser) document.getElementById('adminName').textContent = adminUser.name?.split(' ')[0] || 'Admin';
  const label=document.getElementById('admin-farm-label');if(label)label.textContent=(localStorage.getItem('af_admin_farm_name')||'Anna’s Farm')+' · '+(localStorage.getItem('af_admin_farm')||'AF001');
  loadDashboard();
  loadFarmerBadge();
  if (!window._farmerBadgeTimer) window._farmerBadgeTimer = setInterval(() => { if (adminToken) loadFarmerBadge(); }, 60000); // refresh badge every minute
}

function adminLogout() {
  adminToken = null; adminUser = null;
  localStorage.removeItem('af_admin_token');
  localStorage.removeItem('af_admin_user');
  document.getElementById('adminApp').style.display = 'none';
  location.replace('/?role=admin&farm='+encodeURIComponent(localStorage.getItem('af_admin_farm')||'AF001'));
}

// ============ NAVIGATION ============
function showSection(name) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.section === name));
  document.getElementById('section-' + name).classList.add('active');
  updatePageTitle(name);
  if (name === 'vegetables') loadVegetables();
  if (name === 'vendors') loadVendors();
  if (name === 'orders') loadOrders();
  if (name === 'invoices') loadInvoices();
  if (name === 'payments') loadPayments();
  if (name === 'ledger') loadLedgerVendors();
  if (name === 'reports') loadSalesReport();
  if (name === 'farmers') loadFarmers();
  if (window.innerWidth <= 768) document.getElementById('sidebar').classList.remove('mobile-show');
}

function toggleSidebar() {
  const sb = document.getElementById('sidebar');
  if (window.innerWidth <= 768) sb.classList.toggle('mobile-show');
  else sb.classList.toggle('hidden');
  document.getElementById('mainContent').style.marginLeft = sb.classList.contains('hidden') ? '0' : 'var(--sidebar-w)';
}

// ============ DASHBOARD ============
async function loadDashboard() {
  try {
    const data = await api('/reports/dashboard');
    window._dashData = data;
    renderKPI(data.kpi);
    renderDailyChart(data.dailySales);
    renderMonthlyChart(data.monthlySales);
    renderTopVegChart(data.topVegetables);
    renderRecentOrders(data.recentOrders);
    renderRecentVendors(data.recentVendors);
  } catch (e) { console.error(e); if (e.status === 401) adminLogout(); }
}

function renderKPI(kpi) {
  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card"><div class="kpi-icon g">💰</div><div class="kpi-data"><strong>₹${fmt(kpi.total_sales)}</strong><span>${t('totalSales')}</span></div></div>
    <div class="kpi-card"><div class="kpi-icon o">📅</div><div class="kpi-data"><strong>₹${fmt(kpi.today_sales)}</strong><span>${t('todaySales')}</span></div></div>
    <div class="kpi-card"><div class="kpi-icon b">📦</div><div class="kpi-data"><strong>${kpi.total_orders}</strong><span>${t('totalOrdersKpi')}</span></div></div>
    <div class="kpi-card"><div class="kpi-icon g">🛒</div><div class="kpi-data"><strong>${kpi.today_orders}</strong><span>${t('todayOrders')}</span></div></div>
    <div class="kpi-card"><div class="kpi-icon p">👥</div><div class="kpi-data"><strong>${kpi.total_vendors}</strong><span>${t('activeVendors')}</span></div></div>
    <div class="kpi-card"><div class="kpi-icon o">⏳</div><div class="kpi-data"><strong>${kpi.pending_orders}</strong><span>${t('pendingOrders')}</span></div></div>
    <div class="kpi-card"><div class="kpi-icon t">✅</div><div class="kpi-data"><strong>${kpi.completed_orders}</strong><span>${t('deliveredKpi')}</span></div></div>
    <div class="kpi-card"><div class="kpi-icon r">💸</div><div class="kpi-data"><strong>₹${fmt(kpi.outstanding_payments)}</strong><span>${t('outstandingPayments')}</span></div></div>`;
}

function renderDailyChart(data) {
  const ctx = document.getElementById('dailyChart')?.getContext('2d');
  if (!ctx || typeof Chart === 'undefined') return;
  if (charts.daily) charts.daily.destroy();
  charts.daily = new Chart(ctx, {
    type: 'bar',
    data: { labels: data.map(d => d.date), datasets: [{ label: t('totalSales'), data: data.map(d => d.total), backgroundColor: 'rgba(26,122,60,0.6)', borderColor: '#1a7a3c', borderWidth: 1, borderRadius: 4 }] },
    options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { callback: v => '₹' + v } } } }
  });
}

function renderMonthlyChart(data) {
  const ctx = document.getElementById('monthlyChart')?.getContext('2d');
  if (!ctx || typeof Chart === 'undefined') return;
  if (charts.monthly) charts.monthly.destroy();
  charts.monthly = new Chart(ctx, {
    type: 'line',
    data: { labels: data.map(d => d.month), datasets: [{ label: t('monthlySales'), data: data.map(d => d.total), borderColor: '#1a7a3c', backgroundColor: 'rgba(26,122,60,0.1)', fill: true, tension: 0.4, pointBackgroundColor: '#1a7a3c' }] },
    options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { callback: v => '₹' + v } } } }
  });
}

function renderTopVegChart(data) {
  const ctx = document.getElementById('vegChart')?.getContext('2d');
  if (!ctx || typeof Chart === 'undefined') return;
  if (charts.veg) charts.veg.destroy();
  const colors = ['#1a7a3c','#f4a823','#667eea','#e53e3e','#38b2ac','#9f7aea','#ed8936','#48bb78','#3182ce','#fc8181'];
  charts.veg = new Chart(ctx, {
    type: 'doughnut',
    data: { labels: data.slice(0,8).map(d => d.vegetable_name), datasets: [{ data: data.slice(0,8).map(d => d.total_amount), backgroundColor: colors }] },
    options: { responsive: true, plugins: { legend: { position: 'bottom', labels: { font: { size: 10 } } } } }
  });
}

function renderRecentOrders(orders) {
  const tbl = document.getElementById('recentOrdersTable');
  if (!tbl) return;
  tbl.innerHTML = `<thead><tr>
    <th>${t('thOrderNo')}</th><th>${t('thVendor')}</th><th>${t('thDate')}</th>
    <th>${t('thAmount')}</th><th>${t('thStatus')}</th><th>${t('thPayment')}</th><th>${t('thActions')}</th>
  </tr></thead>
  <tbody>${orders.map(o => `<tr>
    <td><strong>${o.order_number}</strong></td>
    <td>${escapeHTML(o.vendor_name)}<br><small style="color:var(--text-light)">${escapeHTML(o.shop_name)}</small></td>
    <td>${fmtDate(o.created_at)}</td>
    <td><strong>₹${fmt(o.total_amount)}</strong></td>
    <td><span class="badge ${statusBadge(o.order_status)}">${tStatus(o.order_status)}</span></td>
    <td><span class="badge ${payBadge(o.payment_status)}">${tPayStatus(o.payment_status)}</span></td>
    <td><button class="icon-btn view" onclick="openOrderModal(${o.id})"><i class="fas fa-eye"></i></button></td>
  </tr>`).join('')}</tbody>`;
}

function renderRecentVendors(vendors) {
  const el = document.getElementById('recentVendors');
  if (!el) return;
  el.innerHTML = vendors.map(v => `<div class="recent-vendor-row">
    <div class="rv-avatar">🏪</div>
    <div class="rv-info"><strong>${escapeHTML(v.name)}</strong><span>${escapeHTML(v.shop_name)}</span></div>
    <span class="badge ${v.status === 'approved' ? 'badge-success' : v.status === 'pending' ? 'badge-warning' : 'badge-danger'}">${tVendorStatus(v.status)}</span>
  </div>`).join('');
}

// ============ VEGETABLES ============
async function loadVegetables() {
  try {
    document.getElementById('vegetablesTable').innerHTML = `<tr><td colspan="9" class="loading"><div class="spinner"></div></td></tr>`;
    const [vegs, cats] = await Promise.all([api('/vegetables/admin/all'), api('/categories')]);
    allVegetables = vegs;
    const catSel = document.getElementById('vegCategory');
    catSel.innerHTML = `<option value="">${t('selectCategory')}</option>` + cats.map(c => `<option value="${c.id}">${escapeHTML(c.icon)} ${escapeHTML(c.name)}</option>`).join('');
    renderVegetableTable(vegs);
  } catch (e) { console.error(e); }
}

function filterVegetables() {
  const q = document.getElementById('vegSearch').value.toLowerCase();
  renderVegetableTable(allVegetables.filter(v => v.name.toLowerCase().includes(q) || (v.category_name||'').toLowerCase().includes(q)));
}

function renderVegetableTable(vegs) {
  const tbl = document.getElementById('vegetablesTable');
  tbl.innerHTML = `<thead><tr>
    <th>${t('thSrNo')}</th><th>${t('thPhoto')}</th><th>${t('thName')}</th><th>${t('thCategory')}</th>
    <th>${t('thPriceKg')}</th><th>${t('thStock')}</th><th>${t('thMinQty')}</th><th>${t('thStatus')}</th><th>${t('thActions')}</th>
  </tr></thead>
  <tbody>${vegs.map((v, i) => `<tr>
    <td>${i+1}</td>
    <td>${v.image ? `<img src="${escapeHTML(v.image)}" style="width:40px;height:40px;border-radius:8px;object-fit:cover">` : '<span style="font-size:1.5rem">🥦</span>'}</td>
    <td><strong>${escapeHTML(v.name)}</strong>${v.is_featured ? ` <span class="badge badge-warning" style="font-size:0.65rem">★ ${t('featured')}</span>` : ''}</td>
    <td>${escapeHTML(v.category_name || '-')}</td>
    <td><strong>₹${v.price_per_kg}</strong>${v.price_per_crate ? `<br><small style="color:var(--text-light)">₹${v.price_per_crate}/crate</small>` : ''}</td>
    <td><span class="${v.stock_kg < 10 ? 'badge badge-danger' : 'badge badge-success'}">${v.stock_kg} kg</span></td>
    <td>${v.min_order_qty} ${escapeHTML(v.unit)}</td>
    <td>
      <label class="toggle-label" style="cursor:pointer">
        <input type="checkbox" ${v.is_available ? 'checked' : ''} onchange="toggleVegStatus(${v.id}, this)">
        <span class="badge ${v.is_available ? 'badge-success' : 'badge-danger'}">${v.is_available ? t('available') : t('unavailable')}</span>
      </label>
    </td>
    <td><div class="action-btns">
      <button class="icon-btn edit" onclick="editVegetable(${v.id})"><i class="fas fa-edit"></i> ${t('edit')}</button>
      <button class="icon-btn del" onclick="deleteVegetable(${v.id})"><i class="fas fa-trash"></i> ${t('delete')}</button>
    </div></td>
  </tr>`).join('')}</tbody>`;
}

function openVegModal() {
  document.getElementById('vegForm').reset();
  document.getElementById('imagePreview').innerHTML = '';
  document.getElementById('vegId').value = '';
  document.getElementById('vegModalTitle').textContent = t('modalAddVeg');
  document.getElementById('vegAvailable').checked = true;
  document.getElementById('vegFeatured').checked = false;
  document.getElementById('vegSaveBtn').innerHTML = `<i class="fas fa-save"></i> ${t('btnSaveVeg')}`;
  document.getElementById('vegModal').classList.add('show');
}

async function editVegetable(id) {
  const v = allVegetables.find(x => x.id === id);
  if (!v) return;
  document.getElementById('vegModalTitle').textContent = t('modalEditVeg');
  document.getElementById('vegId').value = v.id;
  document.getElementById('vegName').value = v.name;
  document.getElementById('vegCategory').value = v.category_id || '';
  document.getElementById('vegDesc').value = v.description || '';
  document.getElementById('vegPrice').value = v.price_per_kg;
  document.getElementById('vegCratePrice').value = v.price_per_crate || '';
  document.getElementById('vegCrateWeight').value = v.crate_weight_kg || '';
  document.getElementById('vegStock').value = v.stock_kg;
  document.getElementById('vegMinQty').value = v.min_order_qty;
  document.getElementById('vegUnit').value = v.unit || 'kg';
  document.getElementById('vegAvailable').checked = !!v.is_available;
  document.getElementById('vegFeatured').checked = !!v.is_featured;
  if (v.image) document.getElementById('imagePreview').innerHTML = `<img src="${escapeHTML(v.image)}">`;
  document.getElementById('vegSaveBtn').innerHTML = `<i class="fas fa-save"></i> ${t('btnSaveVeg')}`;
  document.getElementById('vegModal').classList.add('show');
}

async function saveVegetable(e) {
  e.preventDefault();
  const btn = document.getElementById('vegSaveBtn');
  btn.disabled = true; btn.textContent = currentLang === 'mr' ? 'जतन होत आहे...' : 'Saving...';
  const id = document.getElementById('vegId').value;
  const formData = new FormData();
  formData.append('name', document.getElementById('vegName').value);
  formData.append('category_id', document.getElementById('vegCategory').value);
  formData.append('description', document.getElementById('vegDesc').value);
  formData.append('price_per_kg', document.getElementById('vegPrice').value);
  formData.append('price_per_crate', document.getElementById('vegCratePrice').value);
  formData.append('crate_weight_kg', document.getElementById('vegCrateWeight').value);
  formData.append('stock_kg', document.getElementById('vegStock').value);
  formData.append('min_order_qty', document.getElementById('vegMinQty').value || '1');
  formData.append('unit', document.getElementById('vegUnit').value);
  formData.append('is_available', document.getElementById('vegAvailable').checked ? '1' : '0');
  formData.append('is_featured', document.getElementById('vegFeatured').checked ? '1' : '0');
  const imgFile = document.getElementById('vegImage').files[0];
  if (imgFile) formData.append('image', imgFile);
  try {
    const headers = { Authorization: 'Bearer ' + adminToken };
    const res = await fetch(API + '/vegetables' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', headers, body: formData });
    if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Failed'); }
    showToast(id ? (currentLang === 'mr' ? 'भाजी अपडेट झाली!' : 'Vegetable updated!') : (currentLang === 'mr' ? 'भाजी जोडली!' : 'Vegetable added!'), 'success');
    closeModal('vegModal');
    loadVegetables();
  } catch (err) { showToast(err.message, 'error'); }
  finally { btn.disabled = false; btn.innerHTML = `<i class="fas fa-save"></i> ${t('btnSaveVeg')}`; }
}

async function toggleVegStatus(id, checkbox) {
  try {
    await api(`/vegetables/${id}/toggle`, 'PATCH');
    const newStatus = checkbox.checked;
    checkbox.nextElementSibling.className = `badge ${newStatus ? 'badge-success' : 'badge-danger'}`;
    checkbox.nextElementSibling.textContent = newStatus ? t('available') : t('unavailable');
    showToast(currentLang === 'mr' ? 'स्थिती अपडेट झाली' : 'Status updated', 'success');
    const v = allVegetables.find(x => x.id === id);
    if (v) v.is_available = newStatus ? 1 : 0;
  } catch (err) { showToast(err.message, 'error'); checkbox.checked = !checkbox.checked; }
}

async function deleteVegetable(id, name = allVegetables.find(v => v.id === id)?.name || "this product") {
  const msg = currentLang === 'mr' ? `"${name}" हटवायची? हे पूर्ववत होणार नाही.` : `Delete "${name}"? This cannot be undone.`;
  if (!confirm(msg)) return;
  try {
    await api(`/vegetables/${id}`, 'DELETE');
    showToast(currentLang === 'mr' ? 'भाजी हटवली' : 'Vegetable deleted', 'success');
    loadVegetables();
  } catch (err) { showToast(err.message, 'error'); }
}

function previewImage(input) {
  const preview = document.getElementById('imagePreview');
  if (input.files && input.files[0]) {
    const reader = new FileReader();
    reader.onload = e => { preview.innerHTML = `<img src="${e.target.result}">`; };
    reader.readAsDataURL(input.files[0]);
  }
}

// ============ VENDORS ============
async function loadVendors() {
  try {
    document.getElementById('vendorsTable').innerHTML = `<tr><td colspan="9" class="loading"><div class="spinner"></div></td></tr>`;
    const search = document.getElementById('vendorSearch')?.value || '';
    const status = document.getElementById('vendorStatusFilter')?.value || '';
    allVendors = await api(`/vendors?search=${search}&status=${status}`);
    renderVendorTable(allVendors);
  } catch (e) { console.error(e); }
}

function searchVendors() { loadVendors(); }

function renderVendorTable(vendors) {
  const tbl = document.getElementById('vendorsTable');
  tbl.innerHTML = `<thead><tr>
    <th>${t('thSrNo')}</th><th>${t('thName')}</th><th>${t('thShop')}</th><th>${t('thMobile')}</th>
    <th>${t('thTotalPurchases')}</th><th>${t('thPaid')}</th><th>${t('thOutstanding')}</th><th>${t('thStatus')}</th><th>${t('thActions')}</th>
  </tr></thead>
  <tbody>${vendors.map((v, i) => `<tr>
    <td>${i+1}</td>
    <td><strong>${escapeHTML(v.name)}</strong><br><small style="color:var(--text-light)">${new Date(v.created_at).toLocaleDateString('en-IN')}</small></td>
    <td>${escapeHTML(v.shop_name)}</td>
    <td>${escapeHTML(v.mobile)}</td>
    <td>₹${fmt(v.total_purchases)}</td>
    <td style="color:var(--primary)">₹${fmt(v.total_paid)}</td>
    <td style="color:${v.outstanding > 0 ? '#e53e3e' : 'var(--primary)'}"><strong>₹${fmt(v.outstanding)}</strong></td>
    <td><span class="badge ${v.status === 'approved' ? 'badge-success' : v.status === 'pending' ? 'badge-warning' : 'badge-danger'}">${tVendorStatus(v.status)}</span></td>
    <td><div class="action-btns">
      <button class="icon-btn view" onclick="openVendorDetail(${v.id})"><i class="fas fa-eye"></i></button>
      <button class="icon-btn edit" onclick="editVendor(${v.id})"><i class="fas fa-edit"></i></button>
      ${v.status === 'pending' ? `<button class="icon-btn" style="border-color:#38a169;color:#38a169" onclick="quickStatus(${v.id},'approved')"><i class="fas fa-check"></i> ${t('approve')}</button>` : ''}
      ${v.status !== 'blocked' ? `<button class="icon-btn del" onclick="quickStatus(${v.id},'blocked')"><i class="fas fa-ban"></i></button>` : `<button class="icon-btn" style="border-color:#38a169;color:#38a169" onclick="quickStatus(${v.id},'approved')"><i class="fas fa-unlock"></i></button>`}
    </div></td>
  </tr>`).join('')}</tbody>`;
}

function editVendor(id) {
  const v = allVendors.find(x => x.id === id);
  if (!v) return;
  document.getElementById('editVendorId').value = v.id;
  document.getElementById('editVendorName').value = v.name;
  document.getElementById('editVendorShop').value = v.shop_name;
  document.getElementById('editVendorMobile').value = v.mobile;
  document.getElementById('editVendorEmail').value = v.email || '';
  document.getElementById('editVendorAddress').value = v.address || '';
  document.getElementById('editVendorCity').value = v.city || '';
  document.getElementById('editVendorStatus').value = v.status;
  document.getElementById('editVendorBalance').value = v.opening_balance || 0;
  document.getElementById('vendorModal').classList.add('show');
}

async function saveVendor() {
  const id = document.getElementById('editVendorId').value;
  try {
    await api(`/vendors/${id}`, 'PUT', {
      name: document.getElementById('editVendorName').value,
      shop_name: document.getElementById('editVendorShop').value,
      mobile: document.getElementById('editVendorMobile').value,
      email: document.getElementById('editVendorEmail').value,
      address: document.getElementById('editVendorAddress').value,
      city: document.getElementById('editVendorCity').value,
      status: document.getElementById('editVendorStatus').value,
      opening_balance: document.getElementById('editVendorBalance').value
    });
    showToast(currentLang === 'mr' ? 'विक्रेता अपडेट झाला!' : 'Vendor updated!', 'success');
    closeModal('vendorModal');
    loadVendors();
  } catch (err) { showToast(err.message, 'error'); }
}

async function quickStatus(id, status) {
  try {
    await api(`/vendors/${id}/status`, 'PATCH', { status });
    const msg = { approved: currentLang === 'mr' ? 'विक्रेता मंजूर केला' : 'Vendor approved', blocked: currentLang === 'mr' ? 'विक्रेता ब्लॉक केला' : 'Vendor blocked' };
    showToast(msg[status] || status, 'success');
    loadVendors();
  } catch (err) { showToast(err.message, 'error'); }
}

async function openVendorDetail(id) {
  const v = allVendors.find(x => x.id === id);
  if (!v) return;
  document.getElementById('vendorDetailTitle').textContent = v.name + ' — ' + v.shop_name;
  document.getElementById('vendorDetailContent').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
  document.getElementById('vendorDetailModal').classList.add('show');
  try {
    const [detail, orderData, ledgerData] = await Promise.all([
      api(`/vendors/${id}`), api(`/vendors/${id}/orders`), api(`/vendors/${id}/ledger`)
    ]);
    document.getElementById('vendorDetailContent').innerHTML = `
      <div class="vendor-tabs">
        <button class="vtab active" onclick="switchVTab(this,'vt-info')">${t('tabInfo')}</button>
        <button class="vtab" onclick="switchVTab(this,'vt-orders')">${t('tabOrders')}</button>
        <button class="vtab" onclick="switchVTab(this,'vt-ledger')">${t('tabLedger')}</button>
      </div>
      <div id="vt-info" class="vendor-panel active">
        <div class="form-row-2" style="margin-bottom:16px">
          <div><strong>${t('fieldName')}:</strong> ${escapeHTML(detail.name)}</div><div><strong>${t('fieldShopName')}:</strong> ${escapeHTML(detail.shop_name)}</div>
          <div><strong>${t('fieldMobile')}:</strong> ${escapeHTML(detail.mobile)}</div><div><strong>${t('fieldEmail')}:</strong> ${escapeHTML(detail.email || '-')}</div>
          <div><strong>${t('fieldAddress')}:</strong> ${escapeHTML(detail.address || '-')}</div><div><strong>${t('fieldCity')}:</strong> ${escapeHTML(detail.city || '-')}</div>
          <div><strong>${t('fieldStatus')}:</strong> <span class="badge ${detail.status === 'approved' ? 'badge-success' : detail.status === 'pending' ? 'badge-warning' : 'badge-danger'}">${tVendorStatus(detail.status)}</span></div>
          <div><strong>${t('thDate')}:</strong> ${fmtDate(detail.created_at)}</div>
        </div>
        <div class="ledger-summary">
          <div class="ledger-kpi"><strong>₹${fmt(detail.total_purchases)}</strong><span>${t('kpiTotalPurchases')}</span></div>
          <div class="ledger-kpi credit"><strong>₹${fmt(detail.total_paid)}</strong><span>${t('kpiAmountReceived')}</span></div>
          <div class="ledger-kpi debit"><strong>₹${fmt(detail.opening_balance)}</strong><span>${t('kpiOpeningBal')}</span></div>
          <div class="ledger-kpi balance"><strong>₹${fmt(detail.outstanding)}</strong><span>${t('kpiOutstanding')}</span></div>
        </div>
      </div>
      <div id="vt-orders" class="vendor-panel">
        <div class="table-wrap"><table class="data-table"><thead><tr>
          <th>${t('thOrderNo')}</th><th>${t('thDate')}</th><th>${t('thAmount')}</th><th>${t('thStatus')}</th><th>${t('thPayment')}</th><th>${t('thDownload')}</th>
        </tr></thead>
        <tbody>${orderData.map(o => `<tr>
          <td><strong>${o.order_number}</strong></td>
          <td>${fmtDate(o.created_at)}</td>
          <td>₹${fmt(o.total_amount)}</td>
          <td><span class="badge ${statusBadge(o.order_status)}">${tStatus(o.order_status)}</span></td>
          <td><span class="badge ${payBadge(o.payment_status)}">${tPayStatus(o.payment_status)}</span></td>
          <td><button class="icon-btn pdf" onclick="downloadInvoice(${o.id},'${o.order_number}')"><i class="fas fa-file-pdf"></i></button></td>
        </tr>`).join('')}</tbody></table></div>
      </div>
      <div id="vt-ledger" class="vendor-panel">
        <div class="ledger-summary">
          <div class="ledger-kpi"><strong>₹${fmt(ledgerData.summary.opening_balance)}</strong><span>${t('kpiOpeningBal')}</span></div>
          <div class="ledger-kpi debit"><strong>₹${fmt(ledgerData.summary.total_purchases)}</strong><span>${t('kpiTotalPurchases')}</span></div>
          <div class="ledger-kpi credit"><strong>₹${fmt(ledgerData.summary.total_paid)}</strong><span>${t('kpiAmountReceived')}</span></div>
          <div class="ledger-kpi balance"><strong>₹${fmt(ledgerData.summary.outstanding)}</strong><span>${t('kpiOutstanding')}</span></div>
        </div>
        <div class="table-wrap"><table class="data-table"><thead><tr>
          <th>${t('thDate')}</th><th>${t('thDescription')}</th><th>${t('thDebit')}</th><th>${t('thCredit')}</th><th>${t('thBalance')}</th>
        </tr></thead>
        <tbody>${ledgerData.transactions.map(tx => `<tr>
          <td>${fmtDate(tx.transaction_date)}</td><td>${escapeHTML(tx.description)}</td>
          <td style="color:#e53e3e">${tx.debit > 0 ? '₹'+fmt(tx.debit) : '-'}</td>
          <td style="color:var(--primary)">${tx.credit > 0 ? '₹'+fmt(tx.credit) : '-'}</td>
          <td><strong>₹${fmt(tx.balance)}</strong></td>
        </tr>`).join('')}</tbody></table></div>
      </div>`;
  } catch (e) { document.getElementById('vendorDetailContent').innerHTML = '<p>Error loading details</p>'; }
}

function switchVTab(btn, panel) {
  document.querySelectorAll('.vtab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.vendor-panel').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById(panel).classList.add('active');
}

// ============ ORDERS ============
async function loadOrders() {
  try {
    document.getElementById('ordersTable').innerHTML = `<tr><td colspan="8" class="loading"><div class="spinner"></div></td></tr>`;
    const search = document.getElementById('orderSearch')?.value || '';
    const status = document.getElementById('orderStatusFilter')?.value || '';
    const from = document.getElementById('orderDateFrom')?.value || '';
    const to = document.getElementById('orderDateTo')?.value || '';
    allOrders = (await api(`/orders?search=${search}&status=${status}&date_from=${from}&date_to=${to}&limit=100`)).orders;
    renderOrderTable(allOrders);
  } catch (e) { console.error(e); }
}

function searchOrders() { loadOrders(); }

function renderOrderTable(orders) {
  const tbl = document.getElementById('ordersTable');
  tbl.innerHTML = `<thead><tr>
    <th>${t('thOrderNo')}</th><th>${t('thVendor')}</th><th>${t('thDate')}</th><th>${t('thItems')}</th>
    <th>${t('thAmount')}</th><th>${t('thPayment')}</th><th>${t('thStatus')}</th><th>${t('thActions')}</th>
  </tr></thead>
  <tbody>${orders.map(o => `<tr>
    <td><strong>${o.order_number}</strong></td>
    <td>${escapeHTML(o.vendor_name)}<br><small style="color:var(--text-light)">${escapeHTML(o.shop_name)}</small></td>
    <td>${fmtDate(o.created_at)}</td>
    <td>${o.items.length} ${currentLang === 'mr' ? 'वस्तू' : 'item(s)'}</td>
    <td><strong>₹${fmt(o.total_amount)}</strong></td>
    <td><span class="badge ${payBadge(o.payment_status)}">${tPayStatus(o.payment_status)}</span></td>
    <td>
      <select class="status-select" onchange="updateOrderStatus(${o.id}, this.value)" style="border-color:${statusColor(o.order_status)}">
        ${['pending','accepted','packed','dispatched','delivered','cancelled'].map(s => `<option value="${s}" ${o.order_status===s?'selected':''}>${tStatus(s)}</option>`).join('')}
      </select>
    </td>
    <td><div class="action-btns">
      <button class="icon-btn view" onclick="openOrderModal(${o.id})"><i class="fas fa-eye"></i></button>
      <button class="icon-btn pdf" onclick="downloadInvoice(${o.id},'${o.order_number}')"><i class="fas fa-file-pdf"></i></button>
    </div></td>
  </tr>`).join('')}</tbody>`;
}

async function updateOrderStatus(id, status) {
  try {
    await api(`/orders/${id}/status`, 'PATCH', { order_status: status });
    showToast(`${currentLang === 'mr' ? 'ऑर्डर' : 'Order'} ${tStatus(status)}`, 'success');
  } catch (err) { showToast(err.message, 'error'); loadOrders(); }
}

async function openOrderModal(id) {
  document.getElementById('orderModal').classList.add('show');
  document.getElementById('orderModalContent').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
  try {
    const o = await api(`/orders/${id}`);
    document.getElementById('orderModalContent').innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px">
        <div><strong>${t('thOrderNo')}:</strong> ${o.order_number}</div>
        <div><strong>${t('thDate')}:</strong> ${fmtDate(o.created_at)}</div>
        <div><strong>${t('orderDetailVendor')}:</strong> ${escapeHTML(o.vendor_name)}</div>
        <div><strong>${t('orderDetailShop')}:</strong> ${escapeHTML(o.shop_name)}</div>
        <div><strong>${t('orderDetailMobile')}:</strong> ${escapeHTML(o.mobile)}</div>
        <div><strong>${t('orderDetailDeliveryDate')}:</strong> ${o.delivery_date ? fmtDate(o.delivery_date) : '-'}</div>
      </div>
      ${o.delivery_address ? `<div style="margin-bottom:12px"><strong>${t('orderDetailDeliveryAddr')}:</strong> ${escapeHTML(o.delivery_address)}</div>` : ''}
      ${o.special_instructions ? `<div style="margin-bottom:12px"><strong>${t('orderDetailInstructions')}:</strong> ${escapeHTML(o.special_instructions)}</div>` : ''}
      <table class="order-item-table">
        <thead><tr>
          <th>${t('thSrNo')}</th>
          <th>${currentLang === 'mr' ? 'भाजी' : 'Vegetable'}</th>
          <th>${currentLang === 'mr' ? 'प्रमाण' : 'Qty'}</th>
          <th>${currentLang === 'mr' ? 'दर' : 'Rate'}</th>
          <th>${t('thAmount')}</th>
        </tr></thead>
        <tbody>${o.items.map((item,i) => `<tr><td>${i+1}</td><td>${escapeHTML(item.vegetable_name)}</td><td>${item.quantity} ${escapeHTML(item.unit)}</td><td>₹${item.rate}</td><td>₹${fmt(item.amount)}</td></tr>`).join('')}</tbody>
      </table>
      <div class="order-total-box">
        <div class="order-total-row"><span>${currentLang === 'mr' ? 'उपएकूण' : 'Subtotal'}</span><span>₹${fmt(o.subtotal)}</span></div>
        <div class="order-total-row"><span>${currentLang === 'mr' ? 'डिलिव्हरी' : 'Delivery'}</span><span>₹${fmt(o.delivery_charges)}</span></div>
        ${o.discount > 0 ? `<div class="order-total-row"><span>${currentLang === 'mr' ? 'सवलत' : 'Discount'}</span><span>-₹${fmt(o.discount)}</span></div>` : ''}
        <div class="order-total-row grand"><span>${currentLang === 'mr' ? 'एकूण रक्कम' : 'Grand Total'}</span><span>₹${fmt(o.total_amount)}</span></div>
      </div>
      <div style="margin-top:12px;display:flex;gap:12px;flex-wrap:wrap">
        <div><strong>${t('orderDetailOrderStatus')}:</strong>
          <select class="status-select" id="modalOrderStatus" style="margin-left:8px">
            ${['pending','accepted','packed','dispatched','delivered','cancelled'].map(s => `<option value="${s}" ${o.order_status===s?'selected':''}>${tStatus(s)}</option>`).join('')}
          </select>
        </div>
        <div><strong>${t('orderDetailPayStatus')}:</strong>
          <select disabled title="Automatically calculated from recorded payments" class="status-select" id="modalPayStatus" style="margin-left:8px">
            ${['unpaid','partial','paid'].map(s => `<option value="${s}" ${o.payment_status===s?'selected':''}>${tPayStatus(s)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div style="margin-top:12px"><strong>${t('orderDetailDiscount')}:</strong>
        <input type="number" id="modalDiscount" value="${o.discount}" style="width:100px;padding:6px;border:1.5px solid var(--border);border-radius:6px;margin-left:8px">
      </div>`;
    document.getElementById('orderModalFoot').innerHTML = `
      <button class="btn btn-outline" onclick="closeModal('orderModal')">${t('btnClose')}</button>
      <button class="btn btn-purple" onclick="downloadInvoice(${o.id},'${o.order_number}')"><i class="fas fa-file-pdf"></i> ${t('btnDownloadInvoice')}</button>
      <button class="btn btn-primary" onclick="saveOrderChanges(${o.id})"><i class="fas fa-save"></i> ${t('btnSaveChanges')}</button>`;
  } catch (e) { document.getElementById('orderModalContent').innerHTML = '<p>Error loading order</p>'; }
}

async function saveOrderChanges(id) {
  try {
    await api(`/orders/${id}/status`, 'PATCH', {
      order_status: document.getElementById('modalOrderStatus').value,
      discount: document.getElementById('modalDiscount').value
    });
    showToast(currentLang === 'mr' ? 'ऑर्डर अपडेट झाली!' : 'Order updated!', 'success');
    closeModal('orderModal');
    loadOrders();
  } catch (err) { showToast(err.message, 'error'); }
}

// ============ INVOICES ============
async function loadInvoices() {
  try {
    const search = document.getElementById('invoiceSearch')?.value || '';
    const invoices = await api(`/invoices?search=${search}`);
    const tbl = document.getElementById('invoicesTable');
    tbl.innerHTML = `<thead><tr>
      <th>${t('thSrNo')}</th><th>${t('thInvoiceNo')}</th><th>${t('thOrderNo')}</th><th>${t('thVendor')}</th>
      <th>${t('thAmount')}</th><th>${t('thPayment')}</th><th>${t('thDate')}</th><th>${t('thDownload')}</th>
    </tr></thead>
    <tbody>${invoices.map((inv, i) => `<tr>
      <td>${i+1}</td>
      <td><strong>${inv.invoice_number}</strong></td>
      <td>${inv.order_number}</td>
      <td>${escapeHTML(inv.vendor_name)}<br><small>${escapeHTML(inv.shop_name)}</small></td>
      <td>₹${fmt(inv.total_amount)}</td>
      <td><span class="badge ${payBadge(inv.payment_status)}">${tPayStatus(inv.payment_status)}</span></td>
      <td>${fmtDate(inv.generated_at)}</td>
      <td><button class="icon-btn pdf" onclick="downloadInvoice(${inv.order_id},'${inv.invoice_number}')"><i class="fas fa-download"></i> PDF</button></td>
    </tr>`).join('')}</tbody>`;
  } catch (e) { console.error(e); }
}

function searchInvoices() { loadInvoices(); }

async function downloadInvoice(orderId, label) {
  try {
    const res = await fetch(`${API}/invoices/order/${orderId}`, { headers: { Authorization: 'Bearer ' + adminToken } });
    if (!res.ok) throw new Error('Failed');
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Invoice-${label}.pdf`;
    a.click();
    showToast(currentLang === 'mr' ? 'बिल डाउनलोड झाले!' : 'Invoice downloaded!', 'success');
  } catch (err) { showToast(currentLang === 'mr' ? 'बिल तयार करण्यात अपयश' : 'Failed to generate invoice', 'error'); }
}

// ============ PAYMENTS ============
async function loadPayments() {
  try {
    const from = document.getElementById('payDateFrom')?.value || '';
    const to = document.getElementById('payDateTo')?.value || '';
    const payments = await api(`/payments?date_from=${from}&date_to=${to}&limit=100`);
    const tbl = document.getElementById('paymentsTable');
    tbl.innerHTML = `<thead><tr>
      <th>${t('thSrNo')}</th><th>${t('thVendor')}</th><th>${t('thAmount')}</th>
      <th>${t('thMethod')}</th><th>${t('thDate')}</th><th>${t('thReference')}</th><th>${t('thNotes')}</th>
    </tr></thead>
    <tbody>${payments.map((p, i) => `<tr>
      <td>${i+1}</td>
      <td>${escapeHTML(p.vendor_name)}<br><small>${escapeHTML(p.shop_name)}</small></td>
      <td style="color:var(--primary)"><strong>₹${fmt(p.amount)}</strong></td>
      <td><span class="badge badge-info">${tMethod(p.payment_method)}</span></td>
      <td>${fmtDate(p.payment_date)}</td>
      <td>${escapeHTML(p.reference_number || '-')}</td>
      <td>${escapeHTML(p.notes || '-')}</td>
    </tr>`).join('')}</tbody>`;
  } catch (e) { console.error(e); }
}

async function openPaymentModal() {
  const vendors = await api('/vendors');
  const sel = document.getElementById('payVendor');
  sel.innerHTML = `<option value="">${t('selectVendor')}</option>` + vendors.map(v => `<option value="${v.id}">${escapeHTML(v.name)} — ${escapeHTML(v.shop_name)}</option>`).join('');
  document.getElementById('payOrder').innerHTML = `<option value="">${t('noOrder')}</option>`;
  document.getElementById('payDate').value = new Date().toISOString().slice(0, 16);
  document.getElementById('paymentModal').classList.add('show');
}

async function loadVendorOrders(vendorId) {
  if (!vendorId) return;
  try {
    const orders = await api(`/vendors/${vendorId}/orders`);
    const sel = document.getElementById('payOrder');
    sel.innerHTML = `<option value="">${t('noOrder')}</option>` +
      orders.filter(o => o.payment_status !== 'paid').map(o => `<option value="${o.id}">${o.order_number} — ₹${fmt(o.total_amount)} (${tPayStatus(o.payment_status)})</option>`).join('');
  } catch (e) {}
}

async function savePayment() {
  const vendor_id = document.getElementById('payVendor').value;
  const amount = document.getElementById('payAmount').value;
  if (!vendor_id || !amount) { showToast(currentLang === 'mr' ? 'विक्रेता आणि रक्कम आवश्यक आहे' : 'Vendor and amount required', 'error'); return; }
  try {
    await api('/payments', 'POST', {
      vendor_id, amount,
      payment_method: document.getElementById('payMethod').value,
      payment_date: document.getElementById('payDate').value,
      order_id: document.getElementById('payOrder').value || null,
      reference_number: document.getElementById('payRef').value,
      notes: document.getElementById('payNotes').value
    });
    showToast(currentLang === 'mr' ? 'पेमेंट नोंद झाले!' : 'Payment recorded!', 'success');
    closeModal('paymentModal');
    loadPayments();
  } catch (err) { showToast(err.message, 'error'); }
}

// ============ LEDGER ============
async function loadLedgerVendors() {
  try {
    const vendors = await api('/vendors');
    const sel = document.getElementById('ledgerVendorSelect');
    sel.innerHTML = `<option value="">${t('selectVendor')}</option>` + vendors.map(v => `<option value="${v.id}">${escapeHTML(v.name)} — ${escapeHTML(v.shop_name)}</option>`).join('');
  } catch (e) {}
}

async function loadLedger() {
  const id = document.getElementById('ledgerVendorSelect').value;
  if (!id) {
    document.getElementById('ledgerContent').innerHTML = `<div class="empty-state"><i class="fas fa-book"></i><p>${t('ledgerSelectPrompt')}</p></div>`;
    return;
  }
  document.getElementById('ledgerContent').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
  try {
    const data = await api(`/payments/vendor/${id}/summary`);
    const { vendor, summary, payments, ledger } = data;
    document.getElementById('ledgerContent').innerHTML = `
      <div style="margin-bottom:16px"><h3 style="font-size:1.1rem">${escapeHTML(vendor.name)} — ${escapeHTML(vendor.shop_name)}</h3></div>
      <div class="ledger-summary">
        <div class="ledger-kpi"><strong>₹${fmt(summary.opening_balance)}</strong><span>${t('kpiOpeningBal')}</span></div>
        <div class="ledger-kpi debit"><strong>₹${fmt(summary.total_purchases)}</strong><span>${t('kpiTotalPurchases')}</span></div>
        <div class="ledger-kpi credit"><strong>₹${fmt(summary.total_paid)}</strong><span>${t('kpiAmountReceived')}</span></div>
        <div class="ledger-kpi balance"><strong>₹${fmt(summary.outstanding)}</strong><span>${t('kpiOutstanding')}</span></div>
      </div>
      <div class="card" style="margin-bottom:16px">
        <div class="card-header"><h3>${t('transactionHistory')}</h3></div>
        <div class="table-wrap"><table class="data-table"><thead><tr>
          <th>${t('thDate')}</th><th>${t('thDescription')}</th><th>${t('thDebit')}</th><th>${t('thCredit')}</th><th>${t('thBalance')}</th>
        </tr></thead>
        <tbody>
          <tr><td colspan="4" style="font-weight:600">${t('kpiOpeningBal')}</td><td><strong>₹${fmt(summary.opening_balance)}</strong></td></tr>
          ${ledger.map(tx => `<tr>
            <td>${fmtDate(tx.transaction_date)}</td><td>${escapeHTML(tx.description)}</td>
            <td style="color:#e53e3e">${tx.debit > 0 ? '₹'+fmt(tx.debit) : ''}</td>
            <td style="color:var(--primary)">${tx.credit > 0 ? '₹'+fmt(tx.credit) : ''}</td>
            <td><strong>₹${fmt(tx.balance)}</strong></td>
          </tr>`).join('')}
        </tbody></table></div>
      </div>
      <div class="card">
        <div class="card-header">
          <h3>${t('paymentRecords')}</h3>
          <button class="btn btn-primary btn-sm" onclick="openPaymentForVendor(${id})"><i class="fas fa-plus"></i> ${t('addPaymentBtn')}</button>
        </div>
        <div class="table-wrap"><table class="data-table"><thead><tr>
          <th>${t('thDate')}</th><th>${t('thAmount')}</th><th>${t('thMethod')}</th><th>${t('thReference')}</th><th>${t('thNotes')}</th>
        </tr></thead>
        <tbody>${payments.map(p => `<tr>
          <td>${fmtDate(p.payment_date)}</td>
          <td style="color:var(--primary)"><strong>₹${fmt(p.amount)}</strong></td>
          <td><span class="badge badge-info">${tMethod(p.payment_method)}</span></td>
          <td>${escapeHTML(p.reference_number || '-')}</td>
          <td>${escapeHTML(p.notes || '-')}</td>
        </tr>`).join('')}</tbody></table></div>
      </div>`;
  } catch (e) { document.getElementById('ledgerContent').innerHTML = '<p>Error loading ledger</p>'; }
}

async function openPaymentForVendor(id) {
  await openPaymentModal();
  document.getElementById('payVendor').value = id;
  loadVendorOrders(id);
}

// ============ REPORTS ============
function showReportTab(btn, tab) {
  document.querySelectorAll('.rtab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.report-panel').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('report-' + tab).classList.add('active');
  if (tab === 'outstanding') loadOutstandingReport();
  if (tab === 'payments') loadPaymentReport();
}

async function loadSalesReport() {
  const period = document.getElementById('reportPeriod')?.value || 'month';
  try {
    const data = await api(`/reports/sales?period=${period}`);
    renderReportKPI(data.salesSummary);
    renderReportDaily(data.dailyBreakdown);
    renderReportVeg(data.vegetableWise);
    renderReportVendor(data.vendorWise);
  } catch (e) { console.error(e); }
}

function loadSalesReportCustom() {
  const from = document.getElementById('reportFrom').value;
  const to = document.getElementById('reportTo').value;
  if (!from || !to) { showToast(currentLang === 'mr' ? 'तारखांची श्रेणी निवडा' : 'Select date range', 'warning'); return; }
  api(`/reports/sales?date_from=${from}&date_to=${to}`).then(data => {
    renderReportKPI(data.salesSummary);
    renderReportDaily(data.dailyBreakdown);
    renderReportVeg(data.vegetableWise);
    renderReportVendor(data.vendorWise);
  });
}

function renderReportKPI(s) {
  document.getElementById('reportKpi').innerHTML = `
    <div class="kpi-card"><div class="kpi-icon b">📦</div><div class="kpi-data"><strong>${s.total_orders}</strong><span>${t('totalOrdersKpi')}</span></div></div>
    <div class="kpi-card"><div class="kpi-icon g">💰</div><div class="kpi-data"><strong>₹${fmt(s.total_sales)}</strong><span>${t('totalSales')}</span></div></div>
    <div class="kpi-card"><div class="kpi-icon t">✅</div><div class="kpi-data"><strong>₹${fmt(s.delivered_sales)}</strong><span>${t('deliveredKpi')}</span></div></div>
    <div class="kpi-card"><div class="kpi-icon o">⏳</div><div class="kpi-data"><strong>₹${fmt(s.pending_sales)}</strong><span>${currentLang === 'mr' ? 'प्रलंबित विक्री' : 'Pending Sales'}</span></div></div>`;
}

function renderReportDaily(data) {
  const ctx = document.getElementById('reportDailyChart')?.getContext('2d');
  if (!ctx || typeof Chart === 'undefined') return;
  if (charts.rDaily) charts.rDaily.destroy();
  charts.rDaily = new Chart(ctx, {
    type: 'bar',
    data: { labels: data.map(d => d.date), datasets: [{ label: t('totalSales'), data: data.map(d => d.sales), backgroundColor: 'rgba(26,122,60,0.6)', borderColor: '#1a7a3c', borderWidth: 1, borderRadius: 4 }] },
    options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { callback: v => '₹'+v } } } }
  });
}

function renderReportVeg(data) {
  const ctx = document.getElementById('reportVegChart')?.getContext('2d');
  if (!ctx || !data.length) return;
  if (charts.rVeg) charts.rVeg.destroy();
  const colors = ['#1a7a3c','#f4a823','#667eea','#e53e3e','#38b2ac','#9f7aea','#ed8936','#48bb78','#3182ce','#fc8181'];
  charts.rVeg = new Chart(ctx, {
    type: 'doughnut',
    data: { labels: data.slice(0,8).map(d => d.vegetable_name), datasets: [{ data: data.slice(0,8).map(d => d.total_amount), backgroundColor: colors }] },
    options: { responsive: true, plugins: { legend: { position: 'bottom', labels: { font: { size: 10 } } } } }
  });
}

function renderReportVendor(data) {
  const tbl = document.getElementById('reportVendorTable');
  if (!tbl) return;
  tbl.innerHTML = `<thead><tr>
    <th>${t('thName')}</th><th>${t('thShop')}</th><th>${t('thMobile')}</th><th>${t('thOrders')}</th><th>${t('thTotalPurchases')}</th>
  </tr></thead>
  <tbody>${data.map(v => `<tr>
    <td>${escapeHTML(v.name)}</td><td>${escapeHTML(v.shop_name)}</td><td>${escapeHTML(v.mobile)}</td>
    <td>${v.total_orders}</td><td>₹${fmt(v.total_purchases)}</td>
  </tr>`).join('')}</tbody>`;
}

async function loadOutstandingReport() {
  try {
    const data = await api('/reports/outstanding');
    document.getElementById('outstandingReport').innerHTML = `
      <div class="table-wrap"><table class="data-table"><thead><tr>
        <th>${t('thSrNo')}</th><th>${t('thName')}</th><th>${t('thShop')}</th><th>${t('thMobile')}</th>
        <th>${t('thTotalPurchases')}</th><th>${t('thPaid')}</th><th>${t('thOutstanding')}</th><th>${t('thActions')}</th>
      </tr></thead>
      <tbody>${data.map((v, i) => `<tr>
        <td>${i+1}</td><td>${escapeHTML(v.name)}</td><td>${escapeHTML(v.shop_name)}</td><td>${escapeHTML(v.mobile)}</td>
        <td>₹${fmt(v.total_purchases)}</td>
        <td style="color:var(--primary)">₹${fmt(v.total_paid)}</td>
        <td style="color:#e53e3e"><strong>₹${fmt(v.outstanding)}</strong></td>
        <td><button class="icon-btn" onclick="openPaymentForVendor(${v.id})" style="border-color:var(--primary);color:var(--primary)">
          <i class="fas fa-rupee-sign"></i> ${t('btnRecordPayment')}
        </button></td>
      </tr>`).join('')}</tbody></table></div>`;
  } catch (e) { console.error(e); }
}

async function loadPaymentReport() {
  const from = document.getElementById('rptPayFrom')?.value || '';
  const to = document.getElementById('rptPayTo')?.value || '';
  try {
    const data = await api(`/reports/payments?date_from=${from}&date_to=${to}`);
    document.getElementById('paymentReport').innerHTML = `
      <div class="ledger-summary">
        ${data.summary.map(s => `<div class="ledger-kpi credit"><strong>₹${fmt(s.total)}</strong><span>${tMethod(s.payment_method)} (${s.count})</span></div>`).join('')}
        <div class="ledger-kpi"><strong>₹${fmt(data.total)}</strong><span>${currentLang === 'mr' ? 'एकूण जमा' : 'Total Collected'}</span></div>
      </div>
      <div class="table-wrap"><table class="data-table"><thead><tr>
        <th>${t('thVendor')}</th><th>${t('thAmount')}</th><th>${t('thMethod')}</th><th>${t('thDate')}</th><th>${t('thReference')}</th>
      </tr></thead>
      <tbody>${data.payments.map(p => `<tr>
        <td>${escapeHTML(p.vendor_name)}<br><small>${escapeHTML(p.shop_name)}</small></td>
        <td style="color:var(--primary)"><strong>₹${fmt(p.amount)}</strong></td>
        <td><span class="badge badge-info">${tMethod(p.payment_method)}</span></td>
        <td>${fmtDate(p.payment_date)}</td>
        <td>${escapeHTML(p.reference_number || '-')}</td>
      </tr>`).join('')}</tbody></table></div>`;
  } catch (e) {}
}

// ============ HELPERS ============
function fmt(n) { return parseFloat(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
function fmtDate(d) { return d ? new Date(d).toLocaleDateString('en-IN', {day:'numeric',month:'short',year:'numeric'}) : '-'; }
function statusBadge(s) { return { pending:'badge-warning', accepted:'badge-info', packed:'badge-info', dispatched:'badge-purple', delivered:'badge-success', cancelled:'badge-danger' }[s] || 'badge-info'; }
function payBadge(s) { return { paid:'badge-success', partial:'badge-warning', unpaid:'badge-danger' }[s] || 'badge-warning'; }
function statusColor(s) { return { pending:'#d97706', accepted:'#3182ce', packed:'#805ad5', dispatched:'#9f7aea', delivered:'#38a169', cancelled:'#e53e3e' }[s] || '#ccc'; }

// Translate status labels
function tStatus(s) {
  if (currentLang === 'mr') {
    return { pending:'प्रलंबित', accepted:'स्वीकारले', packed:'पॅक केले', dispatched:'पाठवले', delivered:'पोहोचवले', cancelled:'रद्द' }[s] || s;
  }
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function tPayStatus(s) {
  if (currentLang === 'mr') {
    return { paid:'भरले', partial:'अंशतः भरले', unpaid:'भरले नाही' }[s] || s;
  }
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function tVendorStatus(s) {
  if (currentLang === 'mr') {
    return { approved:'मंजूर', pending:'प्रलंबित', blocked:'ब्लॉक' }[s] || s;
  }
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function tMethod(s) {
  if (currentLang === 'mr') {
    return { cash:'रोख', upi:'UPI', bank_transfer:'बँक हस्तांतरण', cheque:'चेक' }[s] || s;
  }
  return { cash:'Cash', upi:'UPI', bank_transfer:'Bank Transfer', cheque:'Cheque' }[s] || s;
}

function closeModal(id) { document.getElementById(id).classList.remove('show'); }

function showToast(msg, type = '') {
  const toast = document.getElementById('adminToast');
  toast.textContent = msg; toast.className = 'toast show ' + type;
  if (toast._timer) clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('show'), 3500);
}

function togglePwdField(id, icon) {
  const inp = document.getElementById(id);
  if (inp.type === 'password') { inp.type = 'text'; icon.classList.replace('fa-eye','fa-eye-slash'); }
  else { inp.type = 'password'; icon.classList.replace('fa-eye-slash','fa-eye'); }
}

// ============ FARMERS ============
async function loadFarmerListings() {
  const status = document.getElementById('farmerListingStatus')?.value || '';
  try {
    const listings = await api(`/farmers/listings${status ? '?status=' + status : ''}`);
    const grid = document.getElementById('farmerListingsGrid');
    if (!grid) return;
    if (listings.length === 0) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><i class="fas fa-seedling"></i><p>${currentLang === 'mr' ? 'कोणतेही माल सापडले नाही' : 'No farmer listings found'}</p></div>`;
      return;
    }
    grid.innerHTML = listings.map(l => `
      <div style="background:white;border:2px solid ${l.status === 'pending' ? '#f4a823' : l.status === 'approved' ? '#38a169' : l.status === 'rejected' ? '#e53e3e' : '#e2e8f0'};border-radius:14px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.07)">
        ${l.image ? `<img src="${escapeHTML(l.image)}" style="width:100%;height:180px;object-fit:cover">` : `<div style="width:100%;height:180px;background:var(--primary-light);display:flex;align-items:center;justify-content:center;font-size:4rem">🥦</div>`}
        <div style="padding:14px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
            <strong style="font-size:1rem">${escapeHTML(l.vegetable_name)}</strong>
            <span class="badge ${l.status === 'approved' ? 'badge-success' : l.status === 'rejected' ? 'badge-danger' : l.status === 'seen' ? 'badge-info' : 'badge-warning'}">${tFarmerStatus(l.status)}</span>
          </div>
          <div style="font-size:0.85rem;color:var(--text-light);margin-bottom:4px">👨‍🌾 ${escapeHTML(l.farmer_name)} &nbsp;|&nbsp; 📱 ${escapeHTML(l.farmer_mobile)}</div>
          <div style="font-size:0.85rem;color:var(--text-light);margin-bottom:4px">📍 ${escapeHTML(l.village || '-')}</div>
          <div style="font-size:0.9rem;margin-bottom:4px">📦 <strong>${l.quantity_kg} kg</strong>${l.expected_price ? ` &nbsp;|&nbsp; ₹${l.expected_price}/kg` : ''}</div>
          ${l.category_name ? `<div style="font-size:0.82rem;color:#805ad5;margin-bottom:4px">🏷️ ${escapeHTML(l.category_name)}</div>` : ''}
          ${l.description ? `<div style="font-size:0.82rem;color:#555;margin-bottom:8px">${escapeHTML(l.description)}</div>` : ''}
          ${l.harvest_date ? `<div style="font-size:0.8rem;color:var(--text-light);margin-bottom:8px">🗓️ ${new Date(l.harvest_date).toLocaleDateString('en-IN')}</div>` : ''}
          ${l.admin_notes ? `<div style="font-size:0.8rem;color:#805ad5;margin-bottom:8px"><strong>${currentLang === 'mr' ? 'प्रशासक टीप' : 'Admin Note'}:</strong> ${escapeHTML(l.admin_notes)}</div>` : ''}
          <div style="font-size:0.78rem;color:var(--text-light);margin-bottom:12px">🕐 ${fmtDate(l.created_at)}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button class="icon-btn" style="border-color:#3182ce;color:#3182ce;font-size:0.75rem" onclick="updateFarmerListing(${l.id},'seen')" title="${currentLang === 'mr' ? 'पाहिले' : 'Mark Seen'}"><i class="fas fa-eye"></i></button>
            <button class="icon-btn" style="border-color:#38a169;color:#38a169;font-size:0.75rem" onclick="updateFarmerListing(${l.id},'approved')"><i class="fas fa-check"></i> ${currentLang === 'mr' ? 'मंजूर' : 'Approve'}</button>
            <button class="icon-btn del" style="font-size:0.75rem" onclick="updateFarmerListing(${l.id},'rejected')"><i class="fas fa-times"></i> ${currentLang === 'mr' ? 'नाकार' : 'Reject'}</button>
            <button class="icon-btn" style="border-color:#805ad5;color:#805ad5;font-size:0.75rem" onclick="addNoteToListing(${l.id})"><i class="fas fa-comment"></i> ${currentLang === 'mr' ? 'टीप' : 'Note'}</button>
          </div>
        </div>
      </div>`).join('');
  } catch (e) { console.error(e); }
}

async function loadFarmers() {
  try {
    loadFarmerListings();
    const farmers = await api('/farmers');
    const tbl = document.getElementById('farmersTable');
    if (!tbl) return;
    tbl.innerHTML = `<thead><tr>
      <th>#</th>
      <th>${currentLang === 'mr' ? 'नाव' : 'Name'}</th>
      <th>${currentLang === 'mr' ? 'मोबाईल' : 'Mobile'}</th>
      <th>${currentLang === 'mr' ? 'गाव' : 'Village'}</th>
      <th>${currentLang === 'mr' ? 'जिल्हा' : 'District'}</th>
      <th>${currentLang === 'mr' ? 'एकूण माल' : 'Total Listings'}</th>
      <th>${currentLang === 'mr' ? 'नोंदणी तारीख' : 'Registered'}</th>
      <th>${currentLang === 'mr' ? 'स्थिती' : 'Status'}</th>
      <th>${currentLang === 'mr' ? 'कृती' : 'Actions'}</th>
    </tr></thead>
    <tbody>${farmers.map((f, i) => `<tr>
      <td>${i+1}</td>
      <td><strong>${escapeHTML(f.name)}</strong></td>
      <td>${escapeHTML(f.mobile)}</td>
      <td>${escapeHTML(f.village || '-')}</td>
      <td>${escapeHTML(f.district || '-')}</td>
      <td><strong>${f.total_listings}</strong></td>
      <td>${fmtDate(f.created_at)}</td>
      <td><span class="badge ${f.status === 'active' ? 'badge-success' : 'badge-danger'}">${f.status === 'active' ? (currentLang === 'mr' ? 'सक्रिय' : 'Active') : (currentLang === 'mr' ? 'ब्लॉक' : 'Blocked')}</span></td>
      <td><div class="action-btns">
        ${f.status === 'active'
          ? `<button class="icon-btn del" onclick="toggleFarmerStatus(${f.id},'blocked')"><i class="fas fa-ban"></i></button>`
          : `<button class="icon-btn" style="border-color:#38a169;color:#38a169" onclick="toggleFarmerStatus(${f.id},'active')"><i class="fas fa-unlock"></i></button>`}
      </div></td>
    </tr>`).join('')}</tbody>`;
  } catch (e) { console.error(e); }
}

function searchFarmers() { loadFarmers(); }

async function updateFarmerListing(id, status) {
  try {
    await api(`/farmers/listings/${id}`, 'PATCH', { status });
    showToast(currentLang === 'mr' ? 'माल अपडेट झाला!' : 'Listing updated!', 'success');
    loadFarmerListings();
    loadFarmerBadge();
  } catch (err) { showToast(err.message, 'error'); }
}

async function addNoteToListing(id) {
  const note = prompt(currentLang === 'mr' ? 'शेतकऱ्यासाठी टीप लिहा:' : 'Enter note for farmer:');
  if (note === null) return;
  try {
    await api(`/farmers/listings/${id}`, 'PATCH', { admin_notes: note });
    showToast(currentLang === 'mr' ? 'टीप जोडली!' : 'Note added!', 'success');
    loadFarmerListings();
  } catch (err) { showToast(err.message, 'error'); }
}

async function toggleFarmerStatus(id, status) {
  try {
    await api(`/farmers/${id}/status`, 'PATCH', { status });
    showToast(currentLang === 'mr' ? `शेतकरी ${status === 'active' ? 'सक्रिय' : 'ब्लॉक'} झाला` : `Farmer ${status}`, 'success');
    loadFarmers();
  } catch (err) { showToast(err.message, 'error'); }
}

function tFarmerStatus(s) {
  if (currentLang === 'mr') return { pending:'प्रलंबित', seen:'पाहिले', approved:'मंजूर', rejected:'नाकारले' }[s] || s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

async function loadFarmerBadge() {
  try {
    const data = await api('/farmers/listings/count');
    const badge = document.getElementById('farmerBadge');
    if (!badge) return;
    if (data.count > 0) {
      badge.textContent = data.count;
      badge.style.display = 'inline-flex';
    } else {
      badge.style.display = 'none';
    }
  } catch(e) {}
}

async function copyVendorInvite(){const link=location.origin+'/?role=vendor&farm='+encodeURIComponent(localStorage.getItem('af_admin_farm')||'AF001');try{await navigator.clipboard.writeText(link);alert('Vendor invite link copied.');}catch(e){prompt('Copy this invite link:',link);}}
