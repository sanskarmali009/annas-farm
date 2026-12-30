function escapeHTML(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
const API = '/api';
const farmCode=localStorage.getItem('af_vendor_farm')||'AF001';
const cartKey='af_cart_'+farmCode;
let cart = JSON.parse(localStorage.getItem(cartKey) || '[]');
let token = localStorage.getItem('af_token');
let user = JSON.parse(localStorage.getItem('af_user') || 'null');
let allProducts = [];
let categories = [];
let currentOrderFilter = '';

// ============ INIT ============
document.addEventListener('DOMContentLoaded', () => {
  updateCartBadge();
  updateAuthUI();
  const switchLink=document.getElementById('switchSupplierLink');if(switchLink){switchLink.title='Current supplier: '+(localStorage.getItem('af_vendor_farm_name')||'Anna’s Farm')+' ('+farmCode+')';}
  loadCategories();
  loadFeaturedProducts();
  loadHeroVegs();
  setMinDeliveryDate();
  
  const hash = window.location.hash.replace('#', '') || 'home';
  showPage(hash);
});

function setMinDeliveryDate() {
  const dateInput = document.getElementById('deliveryDate');
  if (dateInput) {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    dateInput.min = tomorrow.toISOString().split('T')[0];
  }
}

// ============ API HELPER ============
async function apiCall(endpoint, method = 'GET', body = null, auth = false) {
  const opts = { method, headers: { 'Content-Type': 'application/json', 'X-Farm-Code':farmCode } };
  if (auth && token) opts.headers['Authorization'] = 'Bearer ' + token;
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(API + endpoint, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { if (auth && [401,403].includes(res.status)) logout(); throw { status: res.status, message: data.error || 'Request failed' }; }
  return data;
}

// ============ AUTH ============
function updateAuthUI() {
  if (user && token) {
    document.getElementById('userMenu').style.display = 'flex';
    document.getElementById('userName').textContent = user.name?.split(' ')[0] || 'User';
    document.getElementById('navDashboard').style.display = 'list-item';
  } else {
    document.getElementById('userMenu').style.display = 'none';
    document.getElementById('navDashboard').style.display = 'none';
  }
}

function toggleUserMenu() {
  document.getElementById('userDropdown').classList.toggle('show');
}
document.addEventListener('click', e => {
  if (!e.target.closest('.user-dropdown')) document.getElementById('userDropdown')?.classList.remove('show');
});

async function login(e) {
  e.preventDefault();
  const btn = document.getElementById('loginBtn');
  const errEl = document.getElementById('loginError');
  errEl.style.display = 'none';
  btn.disabled = true; btn.textContent = 'Logging in...';
  try {
    const data = await apiCall('/auth/vendor/login', 'POST', {
      mobile: document.getElementById('loginMobile').value.trim(),
      password: document.getElementById('loginPassword').value
    });
    token = data.token;
    user = { id: data.id, name: data.name, shop_name: data.shop_name, mobile: data.mobile, role: 'vendor' };
    localStorage.setItem('af_token', token);
    localStorage.setItem('af_user', JSON.stringify(user));
    updateAuthUI();
    showToast('Welcome back, ' + data.name + '!', 'success');
    showPage('dashboard');
    loadDashboard();
  } catch (err) {
    errEl.textContent = err.message; errEl.style.display = 'block';
  } finally { btn.disabled = false; btn.innerHTML = '<i class="fas fa-sign-in-alt"></i> Login'; }
}

async function register(e) {
  e.preventDefault();
  const btn = document.getElementById('regBtn');
  const errEl = document.getElementById('regError');
  const succEl = document.getElementById('regSuccess');
  errEl.style.display = 'none'; succEl.style.display = 'none';
  
  const pwd = document.getElementById('regPassword').value;
  const cpwd = document.getElementById('regConfirmPassword').value;
  if (pwd !== cpwd) { errEl.textContent = 'Passwords do not match'; errEl.style.display = 'block'; return; }
  if (pwd.length < 6) { errEl.textContent = 'Password must be at least 6 characters'; errEl.style.display = 'block'; return; }
  
  btn.disabled = true; btn.textContent = 'Registering...';
  try {
    await apiCall('/auth/vendor/register', 'POST', {
      name: document.getElementById('regName').value.trim(),
      shop_name: document.getElementById('regShop').value.trim(),
      mobile: document.getElementById('regMobile').value.trim(),
      email: document.getElementById('regEmail').value.trim() || undefined,
      address: document.getElementById('regAddress').value.trim(),
      city: document.getElementById('regCity').value.trim(),
      password: pwd
    });
    succEl.textContent = '✅ Registration successful! Your account is pending admin approval. We\'ll notify you once approved.';
    succEl.style.display = 'block';
    e.target.reset();
  } catch (err) {
    errEl.textContent = err.message; errEl.style.display = 'block';
  } finally { btn.disabled = false; btn.innerHTML = '<i class="fas fa-user-plus"></i> Register'; }
}

function logout() {
  token = null; user = null;
  localStorage.removeItem('af_token');
  localStorage.removeItem('af_user');
  updateAuthUI();
  location.assign('/?role=vendor&farm='+encodeURIComponent(farmCode));
}

// ============ PAGES ============
function showPage(page) {
  if (page === 'login' || page === 'register') { location.assign('/?role=vendor&farm='+encodeURIComponent(farmCode)+(page==='register'?'&mode=register':'')); return; }
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const target = document.getElementById('page-' + page);
  if (!target) { showPage('home'); return; }
  target.classList.add('active');
  
  document.querySelectorAll('.nav-link').forEach(l => l.classList.toggle('active', l.dataset.page === page));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  
  document.getElementById('navLinks').classList.remove('show');
  
  if (page === 'products') loadAllProducts();
  if (page === 'cart') renderCart();
  if (page === 'checkout') renderCheckout();
  if (page === 'dashboard') { requireAuth(); if (user) loadDashboard(); }
  if (page === 'orders') { requireAuth(); if (user) loadOrders(); }
  if (page === 'account') { requireAuth(); if (user) loadProfile(); }
}

function requireAuth() {
  if (!user || !token) { showPage('login'); return false; }
  return true;
}

function toggleMobileMenu() {
  document.getElementById('navLinks').classList.toggle('show');
}

// ============ CATEGORIES ============
async function loadCategories() {
  try {
    categories = await apiCall('/categories');
    renderCategories();
    renderCategoryFilters();
    renderFooterCategories();
  } catch (e) { console.error(e); }
}

function renderCategories() {
  const grid = document.getElementById('categoriesGrid');
  if (!grid) return;
  grid.innerHTML = categories.map(c => `
    <div class="category-card" onclick="filterByCategory(${c.id}, this)">
      <span class="cat-icon">${escapeHTML(c.icon)}</span>
      <div class="cat-name">${escapeHTML(c.name)}</div>
    </div>`).join('');
}

function renderCategoryFilters() {
  const el = document.getElementById('categoryFilters');
  if (!el) return;
  el.innerHTML = `<button class="cat-filter-btn active" onclick="setCategoryFilter(null, this)">🥦 All Categories</button>` +
    categories.map(c => `<button class="cat-filter-btn" onclick="setCategoryFilter(${c.id}, this)">${escapeHTML(c.icon)} ${escapeHTML(c.name)}</button>`).join('');
}

function renderFooterCategories() {
  const el = document.getElementById('footerCategories');
  if (!el) return;
  el.innerHTML = categories.map(c => `<li><a onclick="filterByCategory(${c.id}, null); showPage('products')">${escapeHTML(c.name)}</a></li>`).join('');
}

let currentCategory = null;
function setCategoryFilter(id, btn) {
  currentCategory = id;
  document.querySelectorAll('.cat-filter-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  filterProducts();
}

function filterByCategory(id, btn) {
  currentCategory = id;
  showPage('products');
  setTimeout(() => {
    document.querySelectorAll('.cat-filter-btn').forEach(b => { b.classList.toggle('active', parseInt(b.textContent) === id); });
    const target = document.querySelector(`.cat-filter-btn[onclick*="${id}"]`);
    if (target) { document.querySelectorAll('.cat-filter-btn').forEach(b => b.classList.remove('active')); target.classList.add('active'); }
    filterProducts();
  }, 50);
}

// ============ PRODUCTS ============
async function loadFeaturedProducts() {
  try {
    const products = await apiCall('/vegetables?featured=1');
    renderProductGrid(document.getElementById('featuredGrid'), products.slice(0, 8));
  } catch (e) { console.error(e); }
}

async function loadHeroVegs() {
  try {
    const products = await apiCall('/vegetables?featured=1');
    const grid = document.getElementById('heroVegGrid');
    if (!grid) return;
    const emojis = { 'Spinach':'🥬','Potato':'🥔','Tomato':'🍅','Carrot':'🥕','Onion':'🧅','Capsicum':'🫑','Cucumber':'🥒','Banana':'🍌','Lemon':'🍋','Brinjal':'🍆','Methi':'🌿','Coriander':'🌱','Bitter Gourd':'🥬','Bottle Gourd':'🥦','Leafy':'🥬','Root':'🥕' };
    const display = products.slice(0, 6);
    grid.innerHTML = display.map(p => {
      const emoji = emojis[p.name] || '🥦';
      return `<div class="hero-veg-item" onclick="showPage('products')">
        <span class="veg-emoji">${emoji}</span>
        <span class="veg-name">${escapeHTML(p.name)}</span>
        <span class="veg-price">₹${p.price_per_kg}/kg</span>
      </div>`;
    }).join('');
  } catch(e){}
}

async function loadAllProducts() {
  try {
    const grid = document.getElementById('allProductsGrid');
    if (!grid) return;
    grid.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    allProducts = await apiCall('/vegetables');
    const empty=document.getElementById('noProducts');
    empty.querySelector('h3').textContent='No vegetables found';
    empty.querySelector('p').textContent='Try a different search or category';
    filterProducts();
  } catch (e) {
    allProducts=[];
    document.getElementById('allProductsGrid').replaceChildren();
    const empty=document.getElementById('noProducts');
    empty.querySelector('h3').textContent=e.status===403?'Supplier currently unavailable':'Unable to load vegetables';
    empty.querySelector('p').textContent=e.status===403?'Please choose an active supplier or contact your supplier.':'Check your connection and try again.';
    empty.style.display='block';
    document.getElementById('productCount').textContent='Showing 0 products';
  }
}

function filterProducts() {
  const search = (document.getElementById('productSearch')?.value || '').toLowerCase();
  let filtered = allProducts.filter(p => {
    const matchSearch = !search || p.name.toLowerCase().includes(search) || (p.description || '').toLowerCase().includes(search);
    const matchCat = !currentCategory || p.category_id === currentCategory;
    return matchSearch && matchCat;
  });
  renderProductGrid(document.getElementById('allProductsGrid'), filtered);
  const countEl = document.getElementById('productCount');
  if (countEl) countEl.textContent = `Showing ${filtered.length} products`;
  document.getElementById('noProducts').style.display = filtered.length === 0 ? 'block' : 'none';
}

let sortOrder = 'name';
function sortProducts(val) {
  sortOrder = val;
  let arr = [...allProducts];
  if (val === 'price_asc') arr.sort((a,b) => a.price_per_kg - b.price_per_kg);
  else if (val === 'price_desc') arr.sort((a,b) => b.price_per_kg - a.price_per_kg);
  else arr.sort((a,b) => a.name.localeCompare(b.name));
  allProducts = arr;
  filterProducts();
}

function clearFilters() {
  currentCategory = null;
  document.getElementById('productSearch').value = '';
  document.querySelectorAll('.cat-filter-btn').forEach((b, i) => b.classList.toggle('active', i === 0));
  filterProducts();
}

function getProductEmoji(name) {
  const map = { 'Spinach':'🥬','Potato':'🥔','Tomato':'🍅','Carrot':'🥕','Onion':'🧅','Capsicum':'🫑','Cucumber':'🥒','Banana':'🍌','Lemon':'🍋','Brinjal':'🍆','Methi':'🌿','Coriander':'🌱','Bitter Gourd':'🥬','Bottle Gourd':'🥦' };
  return map[name] || '🥦';
}

function renderProductGrid(container, products) {
  if (!container) return;
  if (!products || products.length === 0) { container.innerHTML = ''; return; }
  container.innerHTML = products.map(p => {
    const inCart = cart.find(c => c.id === p.id);
    const qty = inCart ? inCart.qty : (p.min_order_qty || 1);
    const imgHtml = p.image ? `<img src="${escapeHTML(p.image)}" alt="${escapeHTML(p.name)}" onerror="this.parentElement.innerHTML='<div class=\\'product-img-emoji\\'>${getProductEmoji(p.name)}</div>'" style="width:100%;height:180px;object-fit:cover">` : `<div class="product-img-emoji">${getProductEmoji(p.name)}</div>`;
    return `<div class="product-card product-wrapper">
      ${p.is_featured ? '<span class="badge badge-featured badge-featured">⭐ Featured</span>' : ''}
      <div class="product-img">${imgHtml}</div>
      <div class="product-info">
        <div class="product-category">${escapeHTML(p.category_name || 'Vegetable')}</div>
        <div class="product-name">${escapeHTML(p.name)}</div>
        <div class="product-desc">${escapeHTML(p.description || 'Fresh quality vegetable')}</div>
        <div class="product-price"><span class="price-main">₹${p.price_per_kg}</span><span class="price-unit">/ ${escapeHTML(p.unit || 'kg')}</span></div>
        ${p.price_per_crate ? `<div class="product-crate-price">📦 ₹${p.price_per_crate}/crate (${p.crate_weight_kg}kg)</div>` : ''}
        <div class="product-stock ${p.stock_kg < 10 ? 'low' : ''}">
          <i class="fas fa-box"></i> Stock: ${p.stock_kg} kg${p.stock_kg < 10 ? ' • Low Stock' : ''}
        </div>
        <div class="product-min-qty">Min. Order: ${p.min_order_qty} ${escapeHTML(p.unit || 'kg')}</div>
        <div class="product-actions">
          <div class="qty-control">
            <button class="qty-btn" onclick="event.stopPropagation();changeQty('qty-${p.id}', -1, ${p.min_order_qty})">−</button>
            <input class="qty-input" id="qty-${p.id}" type="number" value="${qty}" min="${p.min_order_qty}" step="${p.min_order_qty || 1}">
            <button class="qty-btn" onclick="event.stopPropagation();changeQty('qty-${p.id}', 1, ${p.min_order_qty})">+</button>
          </div>
          <button class="btn btn-primary btn-add-cart btn-sm" onclick="event.stopPropagation();addToCart(${p.id})">
            <i class="fas fa-cart-plus"></i> Add
          </button>
        </div>
      </div>
    </div>`;
  }).join('');
}

function changeQty(inputId, dir, min) {
  const input = document.getElementById(inputId);
  const step = parseFloat(min) || 1;
  let val = parseFloat(input.value) + (dir * step);
  if (val < step) val = step;
  input.value = val;
}

function openProductModal(id) {
  const p = allProducts.find(v => v.id === id);
  if (!p) return;
  document.getElementById('productModalContent').innerHTML = `
    <div class="${p.image ? '' : 'product-modal-img'}" style="${p.image ? '' : 'background:var(--primary-light);display:flex;align-items:center;justify-content:center;font-size:5rem;border-radius:12px;height:220px;'}">
      ${p.image ? `<img src="${escapeHTML(p.image)}" class="product-modal-img" alt="${escapeHTML(p.name)}">` : getProductEmoji(p.name)}
    </div>
    <div class="product-category">${escapeHTML(p.category_name)}</div>
    <div class="product-modal-name">${escapeHTML(p.name)}</div>
    <div class="product-modal-desc">${escapeHTML(p.description || 'Fresh, high-quality vegetable available for wholesale ordering.')}</div>
    <div class="product-modal-price">₹${p.price_per_kg} <span style="font-size:1rem;color:var(--text-light);font-weight:400">per ${escapeHTML(p.unit || 'kg')}</span></div>
    <div class="product-modal-info">
      <span class="modal-info-item">📦 Stock: ${p.stock_kg}kg</span>
      <span class="modal-info-item">📏 Min Order: ${p.min_order_qty}kg</span>
      ${p.price_per_crate ? `<span class="modal-info-item">🧺 Crate: ₹${p.price_per_crate}</span>` : ''}
    </div>
    <div class="modal-add-to-cart">
      <div class="qty-control">
        <button class="qty-btn" onclick="changeQty('modal-qty-${p.id}', -1, ${p.min_order_qty})">−</button>
        <input class="qty-input" id="modal-qty-${p.id}" type="number" value="${p.min_order_qty}" min="${p.min_order_qty}">
        <button class="qty-btn" onclick="changeQty('modal-qty-${p.id}', 1, ${p.min_order_qty})">+</button>
      </div>
      <button class="btn btn-primary" onclick="addToCartFromModal(${p.id})"><i class="fas fa-cart-plus"></i> Add to Cart</button>
    </div>`;
  document.getElementById('productModal').classList.add('show');
}

function addToCartFromModal(id) {
  const qtyInput = document.getElementById('modal-qty-' + id);
  const qty = parseFloat(qtyInput.value);
  addToCart(id, qty);
  closeModal('productModal');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('show');
}

// ============ CART ============
function addToCart(id, overrideQty = null) {
  const p = allProducts.find(v => v.id === id);
  if (!p) return;
  
  const qtyInput = document.getElementById('qty-' + id);
  const qty = overrideQty !== null ? overrideQty : parseFloat(qtyInput?.value || p.min_order_qty);
  
  if (!Number.isFinite(qty) || qty < p.min_order_qty) { showToast(`Minimum order: ${p.min_order_qty} ${escapeHTML(p.unit || 'kg')}`, 'warning'); return; }
  if (qty > p.stock_kg) { showToast(`Only ${p.stock_kg}kg in stock`, 'error'); return; }
  
  const existing = cart.find(c => c.id === id);
  if (existing) {
    existing.qty = qty;
    existing.price = p.price_per_kg;
  } else {
    cart.push({ id: p.id, name: p.name, qty, price: p.price_per_kg, unit: p.unit || 'kg', image: p.image, min_qty: p.min_order_qty, stock: p.stock_kg });
  }
  saveCart();
  showToast(`${escapeHTML(p.name)} added to cart! 🛒`, 'success');
}

function saveCart() {
  localStorage.setItem(cartKey, JSON.stringify(cart));
  updateCartBadge();
}

function updateCartBadge() {
  const badge = document.getElementById('cartBadge');
  if (badge) badge.textContent = cart.reduce((s, i) => s + 1, 0);
}

function renderCart() {
  const list = document.getElementById('cartItemsList');
  const empty = document.getElementById('cartEmpty');
  const summary = document.getElementById('cartSummary');
  if (!list) return;
  
  if (cart.length === 0) { empty.style.display = 'block'; summary.style.display = 'none'; list.innerHTML = ''; return; }
  empty.style.display = 'none'; summary.style.display = 'block';
  
  list.innerHTML = cart.map(item => `
    <div class="cart-item">
      <div class="cart-item-img">${item.image ? `<img src="${escapeHTML(item.image)}" style="width:70px;height:70px;border-radius:8px;object-fit:cover">` : getProductEmoji(item.name)}</div>
      <div class="cart-item-info">
        <div class="cart-item-name">${escapeHTML(item.name)}</div>
        <div class="cart-item-price">₹${item.price}/${escapeHTML(item.unit)}</div>
      </div>
      <div class="cart-item-actions">
        <div class="qty-control">
          <button class="qty-btn" onclick="updateCartQty(${item.id}, -${item.min_qty || 1})">−</button>
          <input class="qty-input" value="${item.qty}" onchange="setCartQty(${item.id}, this.value)" style="width:50px">
          <button class="qty-btn" onclick="updateCartQty(${item.id}, ${item.min_qty || 1})">+</button>
        </div>
        <div class="cart-item-total">₹${(item.qty * item.price).toFixed(2)}</div>
        <button class="cart-remove" onclick="removeFromCart(${item.id})"><i class="fas fa-trash"></i></button>
      </div>
    </div>`).join('');
  
  updateCartSummary();
}

function updateCartQty(id, delta) {
  const item = cart.find(c => c.id === id);
  if (!item) return;
  const newQty = Math.max(item.min_qty || 1, item.qty + delta);
  if (newQty > item.stock) { showToast('Exceeds available stock', 'warning'); return; }
  item.qty = newQty;
  saveCart(); renderCart();
}

function setCartQty(id, val) {
  const item = cart.find(c => c.id === id);
  if (!item) return;
  const newQty = parseFloat(val) || item.min_qty;
  if (newQty > item.stock) { showToast('Exceeds available stock','warning'); renderCart(); return; }
  item.qty = Math.max(item.min_qty || 1, newQty);
  saveCart(); renderCart();
}

function removeFromCart(id) {
  cart = cart.filter(c => c.id !== id);
  saveCart(); renderCart();
  showToast('Item removed from cart');
}

function updateCartSummary() {
  const subtotal = cart.reduce((s, i) => s + i.qty * i.price, 0);
  const delivery = subtotal > 2000 ? 0 : 50;
  document.getElementById('summarySubtotal').textContent = '₹' + subtotal.toFixed(2);
  document.getElementById('summaryDelivery').textContent = delivery === 0 ? 'FREE' : '₹' + delivery;
  document.getElementById('summaryTotal').textContent = '₹' + (subtotal + delivery).toFixed(2);
}

function proceedToCheckout() {
  if (!requireAuth()) return;
  if (cart.length === 0) { showToast('Cart is empty', 'warning'); return; }
  showPage('checkout');
}

function renderCheckout() {
  const container = document.getElementById('checkoutItems');
  const summary = document.getElementById('checkoutSummary');
  if (!container || !summary) return;
  
  container.innerHTML = cart.map(item => `
    <div class="checkout-item">
      <span>${escapeHTML(item.name)} × ${item.qty} ${escapeHTML(item.unit)}</span>
      <span>₹${(item.qty * item.price).toFixed(2)}</span>
    </div>`).join('');
  
  const subtotal = cart.reduce((s, i) => s + i.qty * i.price, 0);
  const delivery = subtotal > 2000 ? 0 : 50;
  summary.innerHTML = `
    <div class="summary-row"><span>Subtotal (${cart.length} items)</span><span>₹${subtotal.toFixed(2)}</span></div>
    <div class="summary-row"><span>Delivery</span><span>${delivery === 0 ? '<span style="color:var(--primary)">FREE</span>' : '₹' + delivery}</span></div>
    <div class="summary-row total"><span>Grand Total</span><span>₹${(subtotal + delivery).toFixed(2)}</span></div>`;
  
  // Pre-fill address
  if (user) {
    const addr = document.getElementById('deliveryAddress');
    if (addr && !addr.value) {
      apiCall('/vendors/me/profile', 'GET', null, true).then(v => { if (v.address) addr.value = v.address; }).catch(()=>{});
    }
  }
}

async function placeOrder() {
  if (!requireAuth()) return;
  if (cart.length === 0) { showToast('Cart is empty', 'warning'); return; }
  
  const btn = document.getElementById('placeOrderBtn');
  btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Placing Order...';
  
  const subtotal = cart.reduce((s, i) => s + i.qty * i.price, 0);
  const delivery = subtotal > 2000 ? 0 : 50;
  
  try {
    const data = await apiCall('/orders', 'POST', {
      items: cart.map(i => ({ vegetable_id: i.id, quantity: i.qty })),
      delivery_address: document.getElementById('deliveryAddress').value,
      delivery_date: document.getElementById('deliveryDate').value,
      special_instructions: document.getElementById('specialInstructions').value,
      delivery_charges: delivery
    }, true);
    
    cart = [];
    saveCart();
    document.getElementById('successOrderNumber').textContent = `Order ID: ${data.order_number}`;
    showPage('order-success');
  } catch (err) {
    showToast(err.message || 'Failed to place order', 'error');
  } finally { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check-circle"></i> Confirm Order'; }
}

// ============ DASHBOARD ============
async function loadDashboard() {
  try {
    const data = await apiCall('/vendors/me/dashboard', 'GET', null, true);
    const { stats, recentOrders } = data;
    
    document.getElementById('dashboardStats').innerHTML = `
      <div class="stat-card"><div class="stat-icon green">📦</div><div class="stat-info"><strong>${stats.total_orders}</strong><span>Total Orders</span></div></div>
      <div class="stat-card"><div class="stat-icon orange">⏳</div><div class="stat-info"><strong>${stats.pending_orders}</strong><span>Pending</span></div></div>
      <div class="stat-card"><div class="stat-icon blue">✅</div><div class="stat-info"><strong>${stats.completed_orders}</strong><span>Delivered</span></div></div>
      <div class="stat-card"><div class="stat-icon red">❌</div><div class="stat-info"><strong>${stats.cancelled_orders}</strong><span>Cancelled</span></div></div>
      <div class="stat-card"><div class="stat-icon green">💰</div><div class="stat-info"><strong>₹${(stats.total_purchases||0).toFixed(0)}</strong><span>Total Purchases</span></div></div>
      <div class="stat-card"><div class="stat-icon orange">💸</div><div class="stat-info"><strong>₹${(stats.outstanding||0).toFixed(0)}</strong><span>Outstanding</span></div></div>`;
    
    const recentEl = document.getElementById('recentOrdersList');
    if (recentEl) {
      recentEl.innerHTML = recentOrders.length === 0 ? '<p style="text-align:center;color:var(--text-light);padding:20px">No orders yet</p>' :
        recentOrders.map(o => `
          <div class="order-row">
            <div><div class="order-num">${o.order_number}</div><div class="order-meta">${new Date(o.created_at).toLocaleDateString('en-IN')}</div></div>
            <div><span class="badge ${getStatusBadge(o.order_status)}">${o.order_status}</span></div>
            <div class="order-amount">₹${o.total_amount.toFixed(2)}</div>
          </div>`).join('');
    }
    
    const accEl = document.getElementById('accountSummary');
    if (accEl) {
      accEl.innerHTML = `
        <div class="account-info-row"><span>Total Purchases</span><span>₹${(stats.total_purchases||0).toFixed(2)}</span></div>
        <div class="account-info-row"><span>Amount Paid</span><span style="color:var(--primary)">₹${(stats.total_paid||0).toFixed(2)}</span></div>
        <div class="account-info-row highlight"><span>Balance Due</span><span>₹${(stats.outstanding||0).toFixed(2)}</span></div>
        <div style="margin-top:16px"><button class="btn btn-outline btn-block btn-sm" onclick="showPage('orders')">View All Orders</button></div>`;
    }
  } catch (err) { console.error(err); if (err.status === 401) logout(); }
}

// ============ ORDERS ============
async function loadOrders(status = '') {
  try {
    const list = document.getElementById('ordersList');
    if (!list) return;
    list.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    const data = await apiCall(`/orders/my${status ? '?status=' + status : ''}`, 'GET', null, true);
    
    if (data.orders.length === 0) {
      list.innerHTML = '<div style="text-align:center;padding:60px 20px;color:var(--text-light)"><i class="fas fa-box" style="font-size:3rem;display:block;margin-bottom:16px;opacity:0.3"></i><h3>No orders found</h3></div>';
      return;
    }
    
    list.innerHTML = data.orders.map(o => {
      const itemsPreview = o.items.map(i => `${escapeHTML(i.vegetable_name)} (${i.quantity}${escapeHTML(i.unit)})`).join(', ');
      return `<div class="order-card">
        <div class="order-card-header">
          <div><div class="order-id">#${o.order_number}</div><div class="order-date">${new Date(o.created_at).toLocaleDateString('en-IN', {day:'numeric',month:'short',year:'numeric'})}</div></div>
          <div style="display:flex;gap:8px;align-items:center">
            <span class="badge ${getStatusBadge(o.order_status)}">${o.order_status}</span>
            <span class="badge ${o.payment_status === 'paid' ? 'badge-success' : o.payment_status === 'partial' ? 'badge-warning' : 'badge-danger'}">${o.payment_status}</span>
          </div>
        </div>
        <div class="order-items-preview">${itemsPreview}</div>
        ${o.delivery_date ? `<div style="font-size:0.82rem;color:var(--text-light)"><i class="fas fa-truck"></i> Delivery: ${new Date(o.delivery_date).toLocaleDateString('en-IN')}</div>` : ''}
        <div class="order-card-footer">
          <div class="order-total-amount">₹${o.total_amount.toFixed(2)}</div>
          <div style="display:flex;gap:8px">
            <button onclick="toggleOrderDetail(${o.id})" class="btn btn-outline btn-sm"><i class="fas fa-eye"></i> Details</button>
            <a href="/api/invoices/my/${o.id}" target="_blank" class="btn-invoice"><i class="fas fa-file-pdf"></i> Invoice</a>
          </div>
        </div>
        <div id="order-detail-${o.id}" style="display:none;margin-top:12px;border-top:1px solid var(--border);padding-top:12px">
          <table class="order-items-table">
            <thead><tr><th>Vegetable</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead>
            <tbody>${o.items.map(i => `<tr><td>${escapeHTML(i.vegetable_name)}</td><td>${i.quantity} ${escapeHTML(i.unit)}</td><td>₹${i.rate}</td><td>₹${i.amount.toFixed(2)}</td></tr>`).join('')}</tbody>
          </table>
          ${o.special_instructions ? `<p style="font-size:0.85rem;color:var(--text-light);margin-top:8px"><strong>Note:</strong> ${escapeHTML(o.special_instructions)}</p>` : ''}
          ${o.delivery_address ? `<p style="font-size:0.85rem;color:var(--text-light)"><strong>Deliver to:</strong> ${escapeHTML(o.delivery_address)}</p>` : ''}
        </div>
      </div>`;
    }).join('');
  } catch (err) { console.error(err); if (err.status === 401) logout(); }
}

function toggleOrderDetail(id) {
  const el = document.getElementById('order-detail-' + id);
  if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

function filterOrders(btn, status) {
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  currentOrderFilter = status;
  loadOrders(status);
}

// ============ PROFILE ============
async function loadProfile() {
  try {
    const v = await apiCall('/vendors/me/profile', 'GET', null, true);
    document.getElementById('profileName').value = v.name;
    document.getElementById('profileShop').value = v.shop_name;
    document.getElementById('profileMobile').value = v.mobile;
    document.getElementById('profileEmail').value = v.email || '';
    document.getElementById('profileAddress').value = v.address || '';
    document.getElementById('profileCity').value = v.city || '';
  } catch (err) { console.error(err); }
}

async function updateProfile(e) {
  e.preventDefault();
  try {
    await apiCall('/vendors/me/profile', 'PUT', {
      name: document.getElementById('profileName').value,
      shop_name: document.getElementById('profileShop').value,
      email: document.getElementById('profileEmail').value,
      address: document.getElementById('profileAddress').value,
      city: document.getElementById('profileCity').value,
      password: document.getElementById('profilePassword').value
    }, true);
    showToast('Profile updated successfully!', 'success');
  } catch (err) { showToast(err.message, 'error'); }
}

// ============ HELPERS ============
function getStatusBadge(status) {
  const map = { pending: 'badge-warning', accepted: 'badge-info', packed: 'badge-info', dispatched: 'badge-purple', delivered: 'badge-success', cancelled: 'badge-danger' };
  return map[status] || 'badge-info';
}

function showToast(msg, type = '') {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className = 'toast show ' + type;
  if (toast._timer) clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('show'), 3500);
}

function handleHomeSearch(e) {
  if (e.key === 'Enter') searchProducts();
}

function searchProducts() {
  const query = document.getElementById('homeSearch').value;
  document.getElementById('productSearch').value = query;
  currentCategory = null;
  showPage('products');
  setTimeout(filterProducts, 100);
}

// Invoice download (vendor) requires auth header - open in new tab with token
document.addEventListener('click', e => {
  const link = e.target.closest('a[href^="/api/invoices/my/"]');
  if (link && token) {
    e.preventDefault();
    const url = link.href;
    fetch(url, { headers: { Authorization: 'Bearer ' + token } })
      .then(r => r.blob())
      .then(blob => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'Invoice.pdf';
        a.click();
      }).catch(() => showToast('Failed to download invoice', 'error'));
  }
});

// ============ VENDOR LANGUAGE TOGGLE ============
function toggleVendorLang() {
  currentLang = currentLang === 'en' ? 'mr' : 'en';
  localStorage.setItem('af_lang', currentLang);
  updateVendorLangBtn();
  applyVendorTranslations();
}

function updateVendorLangBtn() {
  const btn = document.getElementById('vendorLangBtn');
  if (btn) btn.innerHTML = currentLang === 'en' ? '🇮🇳 मराठी' : '🇬🇧 English';
}

function applyVendorTranslations() {
  // Nav links
  const navMap = {
    home: { en: 'Home', mr: 'मुख्यपान' },
    products: { en: 'Products', mr: 'उत्पादने' },
    contact: { en: 'Contact', mr: 'संपर्क' },
    dashboard: { en: 'My Account', mr: 'माझे खाते' }
  };
  document.querySelectorAll('.nav-link[data-page]').forEach(el => {
    const page = el.dataset.page;
    if (navMap[page]) el.textContent = navMap[page][currentLang] || navMap[page].en;
  });

  // Page headers
  const headers = {
    'page-products': { en: 'Our Fresh Vegetables', mr: 'आमचा ताजा भाजीपाला' },
    'page-cart': { en: 'Shopping Cart', mr: 'खरेदी कार्ट' },
    'page-dashboard': { en: 'My Dashboard', mr: 'माझा डॅशबोर्ड' },
    'page-orders': { en: 'My Orders', mr: 'माझ्या ऑर्डर' },
    'page-contact': { en: 'Contact Us', mr: 'संपर्क करा' },
    'page-account': { en: 'My Account', mr: 'माझे खाते' },
    'page-login': { en: 'Welcome Back', mr: 'पुन्हा स्वागत आहे' },
    'page-register': { en: 'Vendor Registration', mr: 'विक्रेता नोंदणी' }
  };
  Object.entries(headers).forEach(([id, texts]) => {
    const page = document.getElementById(id);
    if (!page) return;
    const h1 = page.querySelector('h1');
    if (h1) {
      const span = h1.querySelector('span');
      if (span) {
        h1.childNodes[0].textContent = '';
        span.textContent = texts[currentLang];
      } else h1.textContent = texts[currentLang];
    }
  });

  // Search placeholder
  const homeSearch = document.getElementById('homeSearch');
  if (homeSearch) homeSearch.placeholder = currentLang === 'mr' ? 'भाजी शोधा... (टोमॅटो, बटाटा, पालक)' : 'Search for vegetables... (tomato, potato, spinach)';
  const productSearch = document.getElementById('productSearch');
  if (productSearch) productSearch.placeholder = currentLang === 'mr' ? 'भाजी शोधा...' : 'Search vegetables...';

  // Buttons
  const homeSearchBtn = document.querySelector('.search-box-home button');
  if (homeSearchBtn) homeSearchBtn.textContent = currentLang === 'mr' ? 'शोधा' : 'Search';


  // Section headings
  document.querySelectorAll('.section-header h2').forEach(h2 => {
    const span = h2.querySelector('span');
    if (!span) return;
  });

  // Order filter buttons
  const filterBtns = document.querySelectorAll('.filter-btn');
  const orderFilters = {
    '': { en: 'All', mr: 'सर्व' },
    'pending': { en: 'Pending', mr: 'प्रलंबित' },
    'accepted': { en: 'Accepted', mr: 'स्वीकारले' },
    'delivered': { en: 'Delivered', mr: 'पोहोचवले' },
    'cancelled': { en: 'Cancelled', mr: 'रद्द' }
  };
  filterBtns.forEach(btn => {
    const onclick = btn.getAttribute('onclick') || '';
    const match = onclick.match(/'([^']*)'\)/);
    if (match) {
      const status = match[1];
      if (orderFilters[status]) btn.textContent = orderFilters[status][currentLang];
    }
  });

  // Reload current visible section to re-render with new lang
  const activePage = document.querySelector('.page.active');
  if (activePage) {
    const pageId = activePage.id.replace('page-', '');
    if (pageId === 'products') filterProducts();
    if (pageId === 'cart') renderCart();
    if (pageId === 'dashboard') loadDashboard();
    if (pageId === 'orders') loadOrders(currentOrderFilter);
  }
}

// Init vendor lang on load
document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    updateVendorLangBtn();
    applyVendorTranslations();
  }, 100);
}, { once: false });
