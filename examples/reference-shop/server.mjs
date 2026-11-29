#!/usr/bin/env node
// Reference app for fz: a small multi-route shop with no dependencies and no build step.
// Login -> products -> cart (quantities, coupon) -> review -> order confirmed.
// Server-rendered HTML plus a little inline JS, tenant-isolated test endpoints, and planted
// defects switched on with BUGS=name,name (see BUGS below) for the detection benchmark.
//
//   node examples/reference-shop/server.mjs            # clean, http://localhost:5180
//   BUGS=discount,overflow PORT=5181 node examples/reference-shop/server.mjs
import http from 'node:http';

const PORT = Number(process.env.PORT ?? 5180);
import { BUGS } from './bugs.mjs';
const bugs = new Set((process.env.BUGS ?? '').split(',').map((s) => s.trim()).filter(Boolean));
for (const b of bugs) if (!(b in BUGS)) { console.error(`unknown bug ${b}; one of ${Object.keys(BUGS).join(', ')}`); process.exit(1); }

const PRODUCTS = [
  { sku: 'widget', name: 'Widget', cents: 5000 },
  { sku: 'gadget', name: 'Gadget', cents: 3000 },
  { sku: 'gizmo', name: 'Gizmo', cents: 2000 },
];
const COUPONS = { SAVE20: 0.2 };

/** tenant -> state */
const db = new Map();
const state = (t) => { if (!db.has(t)) db.set(t, { cart: {}, coupon: null, gift: '', orders: [] }); return db.get(t); };

const money = (c) => `$${(c / 100).toFixed(2)}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function totals(s) {
  const subtotal = Object.entries(s.cart).reduce((a, [sku, q]) => a + PRODUCTS.find((p) => p.sku === sku).cents * q, 0);
  const rate = s.coupon ? COUPONS[s.coupon] : 0;
  const discount = Math.round(subtotal * rate);
  const total = bugs.has('discount') && s.coupon ? Math.max(0, subtotal - 1000) : subtotal - discount;
  return { subtotal, discount, total };
}

const page = (title, body, { tenant } = {}) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Shop</title>
<style>
  * { box-sizing: border-box; } body { font: 16px/1.4 system-ui, sans-serif; margin: 0; color: #111; background: #fff; }
  header { display: flex; gap: 12px; align-items: center; padding: 12px 16px; border-bottom: 1px solid #ddd; flex-wrap: wrap; }
  header a { color: #0645ad; } main { padding: 16px; max-width: 720px; }
  table { border-collapse: collapse; width: 100%; ${bugs.has('overflow') ? 'min-width: 700px;' : ''} }
  td, th { border-bottom: 1px solid #eee; padding: 6px; text-align: left; }
  input[type=number] { width: 4em; } button { font: inherit; padding: 4px 10px; }
  dl { display: grid; grid-template-columns: auto auto; gap: 4px 16px; justify-content: start; } dd { margin: 0; }
  p, li, dd { overflow-wrap: anywhere; } /* long unbroken input (gift message) must not widen the page; found by fz */
  .total { font-weight: 700; } [role=alert] { color: #a00; }
</style></head><body>
<header><strong>Shop</strong>${tenant ? '<a href="/products">Products</a> <a href="/cart">Cart</a> <form method="post" action="/logout" style="margin-left:auto"><button>Log out</button></form>' : ''}</header>
<main>${body}</main></body></html>`;

function summary(s, { live = false } = {}) {
  const t = totals(s);
  return `<dl aria-label="Order summary">
  <dt>Subtotal</dt><dd><output aria-label="Subtotal">${money(t.subtotal)}</output></dd>
  <dt>Discount</dt><dd><output aria-label="Discount">${money(t.discount)}</output></dd>
  <dt>Total</dt><dd class="total"><output aria-label="Total">${money(t.total)}</output></dd>
</dl>${s.coupon ? `<p role="status" aria-label="Coupon">${esc(s.coupon)} applied</p>` : ''}${live ? '<p role="status" aria-label="Save state" id="save"></p>' : ''}`;
}

function cartPage(s, notice = '') {
  const rows = Object.entries(s.cart).map(([sku, q]) => {
    const p = PRODUCTS.find((x) => x.sku === sku);
    return `<tr><td>${p.name}</td><td>${money(p.cents)}</td>
      <td><input type="number" min="1" max="99" value="${q}" aria-label="Quantity for ${p.name}" data-sku="${sku}"></td>
      <td><button type="button" data-remove="${sku}">Remove ${p.name}</button></td></tr>`;
  }).join('');
  return `<h1>Cart</h1>${notice}
${rows ? `<table aria-label="Cart"><thead><tr><th>Item</th><th>Price</th><th>Qty</th><th></th></tr></thead><tbody>${rows}</tbody></table>
<form method="post" action="/cart/coupon"><label>Coupon code <input name="code" value="${esc(s.coupon ?? '')}"></label> <button>Apply</button></form>
${summary(s, { live: true })}
<p><a href="/checkout/review">Checkout</a></p>` : '<p>Your cart is empty.</p><p><a href="/products">Browse products</a></p>'}
<script>
  const save = document.getElementById('save');
  let timer;
  for (const el of document.querySelectorAll('input[data-sku]')) {
    el.dataset.saved = el.value;
    el.addEventListener('input', () => {
      clearTimeout(timer);
      if (save) save.textContent = 'Saving…';
      timer = setTimeout(async () => {
        const n = Number(el.value);
        // Invalid or out of range: snap back to what is saved, and say why.
        if (el.value === '' || !Number.isInteger(n) || n < 1 || n > 99) { el.value = el.dataset.saved; if (save) save.textContent = 'Quantity must be 1-99'; return; }
        const q = n;
        el.value = String(q); // show what is saved ("1e1" -> "10")
        el.dataset.saved = String(q);
        const r = await fetch('/api/cart/qty', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sku: el.dataset.sku, qty: q }) });
        const t = await r.json();
        for (const k of ['Subtotal', 'Discount', 'Total']) document.querySelector('output[aria-label="' + k + '"]').textContent = t[k.toLowerCase()];
        if (!t.coupon) document.querySelector('[aria-label="Coupon"]')?.remove();
        if (save) save.textContent = 'Saved';
      }, 200);
    });
  }
  for (const b of document.querySelectorAll('button[data-remove]')) {
    b.addEventListener('click', async () => {
      const rows = document.querySelectorAll('tbody tr');
      ${bugs.has('crash') ? "if (rows.length === 1) { const next = rows[0].nextElementSibling; next.querySelector('input').focus(); }" : ''}
      await fetch('/api/cart/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sku: b.dataset.remove }) });
      location.reload();
    });
  }
</script>`;
}

function body(req) {
  return new Promise((res) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => {
      if ((req.headers['content-type'] ?? '').includes('application/json')) { try { return res(JSON.parse(d || '{}')); } catch { return res({}); } }
      res(Object.fromEntries(new URLSearchParams(d)));
    });
  });
}

const tenantOf = (req) => /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? null;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, html, headers = {}) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', ...headers }); res.end(html); };
  const json = (code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
  const redirect = (to, headers = {}) => { res.writeHead(303, { location: to, ...headers }); res.end(); };
  const tenant = tenantOf(req);
  const p = url.pathname;
  const m = req.method;

  // Test-only endpoints (a real app gates these behind its test/dev mode).
  if (m === 'POST' && p === '/api/test/login') {
    const b = await body(req);
    const t = String(b.tenant ?? 'default').replace(/[^\w-]/g, '') || 'default';
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': `sid=${t}; Path=/; HttpOnly; SameSite=Lax` });
    return res.end('{"ok":true}');
  }
  if (m === 'POST' && p === '/api/test/reset') { const b = await body(req); db.delete(String(b.tenant ?? 'default')); return json(200, { ok: true }); }
  if (m === 'GET' && p === '/api/test/bugs') return json(200, [...bugs]);

  if (p === '/' ) return redirect(tenant ? '/products' : '/login');
  if (m === 'GET' && p === '/login') return send(200, page('Sign in', `<h1>Sign in</h1><form method="post" action="/login"><p><label>Email <input name="email" type="email" required></label></p><p><label>Password <input name="password" type="password" required></label></p><button>Sign in</button></form>`));
  if (m === 'POST' && p === '/login') { const b = await body(req); const t = `u-${String(b.email ?? 'x').replace(/[^\w]/g, '').slice(0, 32) || 'x'}`; return redirect('/products', { 'set-cookie': `sid=${t}; Path=/; HttpOnly; SameSite=Lax` }); }
  if (m === 'POST' && p === '/logout') return redirect('/login', { 'set-cookie': 'sid=; Path=/; Max-Age=0' });
  if (!tenant) return p.startsWith('/api/') ? json(401, { error: 'login' }) : redirect('/login');
  const s = state(tenant);

  if (m === 'GET' && p === '/products') {
    const items = PRODUCTS.map((x) => `<li><span>${x.name} ${money(x.cents)}</span> <form method="post" action="/cart/add" style="display:inline"><input type="hidden" name="sku" value="${x.sku}"><button>Add ${x.name} to cart</button></form></li>`).join('');
    const n = Object.values(s.cart).reduce((a, b) => a + b, 0);
    return send(200, page('Products', `<h1>Products</h1><ul aria-label="Products">${items}</ul><p><a href="/cart">Cart (${n})</a></p><p>Past orders: <output aria-label="Past orders">${s.orders.length}</output></p>`, { tenant }));
  }
  if (m === 'POST' && p === '/cart/add') { const b = await body(req); if (PRODUCTS.some((x) => x.sku === b.sku)) s.cart[b.sku] = Math.min(99, (s.cart[b.sku] ?? 0) + 1); return redirect('/cart'); }
  if (m === 'GET' && p === '/cart') {
    const notice = url.searchParams.get('coupon') === 'unknown' ? '<p role="alert">Unknown coupon</p>' : '';
    return send(200, page('Cart', cartPage(s, notice), { tenant }));
  }
  if (m === 'POST' && p === '/cart/coupon') {
    const b = await body(req);
    const code = String(b.code ?? '').trim().toUpperCase();
    if (!code) { s.coupon = null; return redirect('/cart'); }
    if (!(code in COUPONS)) return redirect('/cart?coupon=unknown');
    s.coupon = code;
    return redirect('/cart');
  }
  if (m === 'PUT' && p === '/api/cart/qty') {
    const b = await body(req);
    const q = Math.round(Number(b.qty));
    if (!s.cart[b.sku] || !Number.isFinite(q) || q < 1 || q > 99) return json(200, { ...fmt(totals(s)), coupon: s.coupon });
    if (!bugs.has('persist')) s.cart[b.sku] = q;
    if (bugs.has('multistep')) s.coupon = null;
    // The persist bug answers as if it saved: the page shows the new totals until a reload.
    const shown = bugs.has('persist') ? totals({ ...s, cart: { ...s.cart, [b.sku]: q } }) : totals(s);
    return json(200, { ...fmt(shown), coupon: bugs.has('multistep') ? 'SAVE20' : s.coupon });
  }
  if (m === 'POST' && p === '/api/cart/remove') { const b = await body(req); delete s.cart[b.sku]; if (!Object.keys(s.cart).length) s.coupon = null; return json(200, { ok: true }); }
  if (m === 'GET' && p === '/checkout/review') {
    if (!Object.keys(s.cart).length) return redirect('/cart');
    const lines = Object.entries(s.cart).map(([sku, q]) => { const x = PRODUCTS.find((y) => y.sku === sku); return `<li>${q} × ${x.name}</li>`; }).join('');
    const gift = bugs.has('escape') ? s.gift : esc(s.gift);
    return send(200, page('Review order', `<h1>Review order</h1><ul aria-label="Items">${lines}</ul>${summary(s)}
<form method="post" action="/checkout/gift"><label>Gift message <input name="gift" value="${esc(s.gift)}" maxlength="200"></label> <button>Save message</button></form>
${s.gift ? `<p aria-label="Gift message preview">${gift}</p>` : ''}
<form method="post" action="/checkout/place"><button>Place order</button></form><p><a href="/cart">Back to cart</a></p>`, { tenant }));
  }
  if (m === 'POST' && p === '/checkout/gift') { const b = await body(req); s.gift = String(b.gift ?? '').slice(0, 200); return redirect('/checkout/review'); }
  if (m === 'POST' && p === '/checkout/place') {
    if (!Object.keys(s.cart).length) return redirect('/cart');
    const id = `o${(s.orders.length + 1).toString(16).padStart(4, '0')}${Date.now().toString(16).slice(-4)}`;
    s.orders.push({ id, ...totals(s) });
    s.cart = {}; s.coupon = null; s.gift = '';
    return redirect(`/orders/${id}`);
  }
  const om = /^\/orders\/([\w]+)$/.exec(p);
  if (m === 'GET' && om) {
    const o = s.orders.find((x) => x.id === om[1]);
    if (!o) return send(404, page('Not found', '<h1>Order not found</h1>', { tenant }));
    return send(200, page('Order confirmed', `<h1>Order confirmed</h1><p>Order ${esc(o.id)}: <output aria-label="Charged">${money(o.total)}</output></p><p><a href="/products">Keep shopping</a></p>`, { tenant }));
  }
  if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
  send(404, page('Not found', '<h1>Not found</h1>', { tenant }));
});

const fmt = (t) => ({ subtotal: money(t.subtotal), discount: money(t.discount), total: money(t.total) });

server.listen(PORT, '127.0.0.1', () => console.log(`reference shop on http://localhost:${PORT}${bugs.size ? ` (bugs: ${[...bugs].join(', ')})` : ''}`));
