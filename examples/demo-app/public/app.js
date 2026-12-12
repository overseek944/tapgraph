// Tiny Shop client. All state lives in memory, so a fresh tab is a clean session.
// Two flow bugs are planted on purpose; they are marked PLANTED BUG below.
const saved = localStorage.getItem('tinyshop.user'); // the login survives a reload; everything else is in memory
const state = { products: [], cart: { lines: [], coupon: null }, user: saved ? { email: saved } : null, orders: [], next: null };
const view = document.getElementById('view');
const h = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

function chrome() {
  const n = state.cart.lines.reduce((a, l) => a + l.qty, 0);
  document.getElementById('cart-link').textContent = `Cart (${n})`;
  document.getElementById('auth').textContent = state.user ? 'Sign out' : 'Sign in';
}
function add(id) {
  const p = state.products.find((x) => x.id === id);
  const line = state.cart.lines.find((l) => l.id === id);
  if (line) line.qty++; else state.cart.lines.push({ id, name: p.name, price: p.price, qty: 1 });
  chrome();
}
function removeLine(id) {
  state.cart.lines = state.cart.lines.filter((l) => l.id !== id);
  // PLANTED BUG 1: the coupon should be cleared with its line; instead it is left pointing at nothing.
  if (state.cart.coupon && state.cart.coupon.lineId === id) state.cart.coupon.lineId = null;
}

const routes = {
  '': () => {
    view.innerHTML = `<h1>Products</h1><ul class="products">${state.products.map((p) => `<li class="card"><a class="name" href="#/product/${p.id}">${h(p.name)}</a><span>$${p.price}</span><button data-add="${p.id}">Add to cart</button></li>`).join('')}</ul>`;
  },
  product: (id) => {
    const p = state.products.find((x) => x.id === Number(id));
    view.innerHTML = p ? `<h1>${h(p.name)}</h1><p>$${p.price}</p><button data-add="${p.id}">Add to cart</button> <a href="#/">Back to products</a>` : '<h1>Not found</h1><a href="#/">Back to products</a>';
  },
  cart: () => {
    const { lines, coupon } = state.cart;
    if (!lines.length) { view.innerHTML = '<h1>Cart</h1><p>Your cart is empty.</p><a href="#/">Continue shopping</a>'; return; }
    let total = lines.reduce((a, l) => a + l.price * l.qty, 0);
    let couponRow = '<form id="coupon"><label>Coupon code <input name="coupon" placeholder="Coupon code"></label><button>Apply coupon</button></form>';
    if (coupon) {
      const line = lines.find((l) => l.id === coupon.lineId);
      const discount = line.price * line.qty * 0.1; // throws when the coupon points at nothing
      total -= discount;
      couponRow = `<p class="note">Coupon ${h(coupon.code)} applied: −$${discount.toFixed(2)}</p><button id="uncoupon">Remove coupon</button>`;
    }
    view.innerHTML = `<h1>Cart</h1><table>${lines.map((l) => `<tr><td>${h(l.name)}</td><td>× ${l.qty}</td><td>$${l.price * l.qty}</td><td><button data-more="${l.id}">Add one</button> <button data-remove="${l.id}">Remove</button></td></tr>`).join('')}</table>
      ${couponRow}<p class="total">Total: $${total.toFixed(2)}</p><button id="checkout">Checkout</button>`;
  },
  checkout: () => {
    if (!state.user) { state.next = '#/checkout'; return go('#/signin'); }
    // PLANTED BUG 2: nothing checks that the cart still has items, so coming Back here after
    // ordering shows a live "Place order" button for an empty cart.
    view.innerHTML = `<h1>Checkout</h1><form id="order"><label>Full name <input name="name" required></label><label>Address <input name="address" required></label><label>Delivery <select name="delivery"><option>Standard</option><option>Express</option><option>Pickup</option></select></label><label><input type="checkbox" name="gift"> Gift wrap</label><button>Place order</button></form>`;
  },
  signin: () => {
    view.innerHTML = '<h1>Sign in</h1><form id="signin"><label>Email <input name="email" type="email" required></label><label>Password <input name="password" type="password" required></label><button>Sign in</button></form>';
  },
  confirmation: () => { view.innerHTML = '<h1>Thank you</h1><p>Your order is placed.</p><a href="#/orders">View orders</a>'; },
  orders: () => {
    view.innerHTML = `<h1>Orders</h1>${state.orders.length ? `<table>${state.orders.map((o) => `<tr><td>Order ${o.id}</td><td>${o.items} items</td></tr>`).join('')}</table>` : '<p>No orders yet.</p>'}<a href="#/">Continue shopping</a>`;
  },
};

function render() {
  chrome();
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  (routes[name] || routes[''])(arg);
}

document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.dataset.add) add(Number(t.dataset.add));
  else if (t.dataset.more) { add(Number(t.dataset.more)); render(); }
  else if (t.dataset.remove) { removeLine(Number(t.dataset.remove)); render(); }
  else if (t.id === 'uncoupon') { state.cart.coupon = null; render(); }
  else if (t.id === 'checkout') go('#/checkout');
  else if (t.id === 'auth') { if (state.user) { state.user = null; localStorage.removeItem('tinyshop.user'); go('#/'); } else go('#/signin'); }
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  if (e.target.id === 'coupon') {
    if (String(f.get('coupon')).toUpperCase() === 'SAVE10') state.cart.coupon = { code: 'SAVE10', lineId: state.cart.lines[0].id };
    render();
  } else if (e.target.id === 'signin') {
    state.user = { email: f.get('email') };
    localStorage.setItem('tinyshop.user', state.user.email);
    const next = state.next || '#/'; state.next = null;
    go(next);
  } else if (e.target.id === 'order') {
    const items = state.cart.lines.reduce((a, l) => a + l.qty, 0);
    const res = await fetch('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: f.get('name'), items: state.cart.lines, delivery: f.get('delivery'), gift: !!f.get('gift') }) });
    if (!res.ok) return; // failure is swallowed: the user sees nothing
    state.orders.push({ id: (await res.json()).id, items });
    state.cart = { lines: [], coupon: null };
    go('#/confirmation');
  }
});
window.addEventListener('hashchange', render);
fetch('/api/products').then((r) => r.json()).then((p) => { state.products = p; render(); });
