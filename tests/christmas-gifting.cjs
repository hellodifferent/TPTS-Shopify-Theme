/* Run: node --test tests/christmas-gifting.cjs */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function harness() {
  let Selector;
  const events = [], requests = [];
  const context = {
    HTMLElement: class {}, customElements: { get: () => undefined, define: (_, constructor) => { Selector = constructor; } },
    Intl, URLSearchParams, location: { assign: () => {} },
    CustomEvent: class { constructor(type, detail) { this.type = type; this.detail = detail; } },
    document: { dispatchEvent: (event) => events.push(event.type), querySelector: () => ({}) },
    fetch: async (url, options) => {
      requests.push({ url, body: options?.body && JSON.parse(options.body) });
      return { ok: true, json: async () => ({ currency: 'AUD', items: [] }) };
    }
  };
  vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname, '../assets/tps-christmas.js'), 'utf8'), context);
  const variant = { id: 101, price: 46000, available: true };
  const gift = { id: 201, price: 12000, available: true };
  const config = { ready: true, currency: 'AUD', sets: [{ variants: [variant] }], gifts: [{ variants: [gift] }], strings: { error: 'error', added: 'added', existing_gift: 'existing' } };
  const element = new Selector();
  Object.assign(element, { root: '/', config, cart: { currency: 'AUD', items: [] }, mode: 'builder', count: 1, selections: [{ variants: [variant] }], giftId: '201', busy: false, render() {}, isConnected: false });
  return { Selector, context, element, config, variant, gift, events, requests };
}
const plain = (value) => JSON.parse(JSON.stringify(value));
test('one set pays full current price; two sets save exactly 20%, in cents', () => {
  const { Selector } = harness();
  assert.deepEqual(plain(Selector.total([46000])), { subtotal: 46000, saving: 0, total: 46000 });
  assert.deepEqual(plain(Selector.total([46000, 32000])), { subtotal: 78000, saving: 15600, total: 62400 });
  assert.equal(Selector.total([10001, 10002]).saving, 4001);
});
test('two identical sets aggregate, with exactly one separately marked gift', () => {
  const { Selector, variant, gift } = harness();
  assert.deepEqual(plain(Selector.items([variant, variant], gift, false)), [
    { id: 101, quantity: 2 }, { id: 201, quantity: 1, properties: { _tps_christmas_gift: '1' } }
  ]);
  assert.equal(Selector.items([variant], gift, true).length, 1);
});
test('cart counts qualifying quantities; excludes Play Corner and other products', () => {
  const { Selector, config } = harness();
  const state = Selector.cartState({ items: [{ variant_id: 101, quantity: 2 }, { variant_id: 53918767808693, quantity: 1 }] }, config);
  assert.equal(state.count, 2);
});
test('a paid Mini Blocks item does not consume the gift, a free one does', () => {
  const { Selector, config } = harness();
  assert.equal(Selector.cartState({ items: [{ variant_id: 201, final_line_price: 12000 }] }, config).gift, undefined);
  assert.ok(Selector.cartState({ items: [{ variant_id: 201, final_line_price: 0 }] }, config).gift);
});
test('marked gifts remain identifiable after qualifiers are removed', () => {
  const { Selector, config } = harness();
  const state = Selector.cartState({ items: [{ variant_id: 201, quantity: 1, final_line_price: 12000, properties: { _tps_christmas_gift: '1' } }] }, config);
  assert.equal(state.count, 0); assert.ok(state.gift);
});
test('checkout readiness prevents all add requests', async () => {
  const { element, requests } = harness();
  element.config.ready = false;
  await element.add(); assert.equal(requests.length, 0);
});
test('builder adds sets and gift together, then refreshes and opens cart', async () => {
  const { element, requests, events } = harness();
  await element.add();
  assert.equal(requests[1].url, '/cart/add.js');
  assert.equal(requests[1].body.items.length, 2);
  assert.equal(requests[1].body.items[1].properties._tps_christmas_gift, '1');
  assert.deepEqual(events, ['on:cart:change', 'dispatch:cart-drawer:open']);
  assert.equal(element.busy, false);
});
test('fresh cart state prevents adding a duplicate gift', async () => {
  const { element, context, requests } = harness();
  context.fetch = async (url, options) => {
    requests.push({ url, body: options?.body && JSON.parse(options.body) });
    return { ok: true, json: async () => ({ currency: 'AUD', items: [{ variant_id: 201, final_line_price: 0, properties: {} }] }) };
  };
  await element.add(); assert.equal(requests[1].body.items.length, 1);
});
test('cart cannot add a gift without a qualifying set', async () => {
  const { element, requests } = harness(); element.mode = 'cart';
  await element.add(); assert.equal(requests.length, 1); assert.equal(element.message, 'error');
});
test('unavailable gift and non-AUD cart cannot be submitted', async () => {
  const first = harness(); first.gift.available = false;
  await first.element.add(); assert.equal(first.requests.length, 1);
  const second = harness(); second.context.fetch = async () => ({ ok: true, json: async () => ({ currency: 'NZD', items: [] }) });
  await second.element.add(); assert.equal(second.element.message, 'error');
});
test('network errors restore controls and never claim success', async () => {
  const { element, context, Selector } = harness();
  context.fetch = async () => { throw new Error('offline'); };
  await element.add(); assert.equal(element.message, 'error'); assert.equal(element.busy, false); assert.equal(Selector.mutating, false);
});
test('shared mutation lock prevents simultaneous builder/cart additions', async () => {
  const { element, Selector, requests } = harness(); Selector.mutating = true;
  await element.add(); assert.equal(requests.length, 0);
});
