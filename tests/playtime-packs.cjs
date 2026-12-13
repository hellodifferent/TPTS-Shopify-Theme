const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function harness(count = 1) {
  const registered = new Map(), requests = [], listeners = {};
  const size = { value: String(count) }, button = { disabled: false };
  const payments = [{ hidden: false }], status = { setAttribute() {} };
  const choices = [1,2,3].map(i => ({ value: String(1000+i), disabled: false }));
  const groups = [1,2,3].map(i => ({ dataset: { packColour: String(i) }, hidden: true, querySelectorAll: () => [] }));
  const form = {
    querySelector: selector => selector === '[name="add"]' ? button : selector === '[name="id"]' ? { value: '900' } : { value: '2' },
    querySelectorAll: () => payments,
    addEventListener: (name, callback) => { listeners[name] = callback; }
  };
  const document = {
    getElementById: () => ({ textContent: JSON.stringify({ adding:'Adding',added:'Added',error:'Error' }) }),
    querySelectorAll: () => [], querySelector: () => ({}), dispatchEvent() {}
  };
  const context = {
    HTMLElement: class {}, AbortController, Map, Number, JSON, Array,
    customElements: { get: name => registered.get(name), define: (name, value) => registered.set(name,value) },
    document, window: { Shopify: { routes: { root: '/' } } },
    CustomEvent: class {},
    fetch: async (url, options) => { requests.push({url,body:options?.body && JSON.parse(options.body)}); return {ok:true,json:async()=>({item_count:2})}; }
  };
  vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../assets/playtime-offers.js'),'utf8'),context);
  const element = new (registered.get('playtime-pack-selector'))();
  Object.assign(element, {
    dataset: { kind:'balls', ready:'true', previewLabel:'Preview only' },
    closest: selector => selector === 'form' ? form : {},
    addEventListener() {}, setAttribute() {}, removeAttribute() {},
    querySelector: selector => selector === '[data-pack-size]:checked' ? size : selector.includes('[data-pack-status]') ? status : choices[Number(selector.match(/data-pack-choice="(\d)"/)?.[1])-1],
    querySelectorAll: selector => selector === '[data-pack-colour]' ? groups : []
  });
  element.initialize();
  return { element, size, button, payments, groups, choices, requests, listeners };
}
test('100 balls uses the native product variant and hides all bag choices', () => {
  const h=harness(1); assert.equal(h.element.requiresCustomAdd(),false); assert(h.groups.every(g=>g.hidden)); assert.equal(h.payments[0].hidden,false);
  let prevented=false;h.listeners.submit({preventDefault(){prevented=true;},stopImmediatePropagation(){}});assert.equal(prevented,false);assert.equal(h.requests.length,0);
});
test('200 and 300 balls expose exactly the selected number of bag colours', () => {
  for(const count of [2,3]){const h=harness(count);assert.equal(h.element.requiresCustomAdd(),true);assert.equal(h.groups.filter(g=>!g.hidden).length,count);assert.equal(h.payments[0].hidden,true);}
});
test('mixed bag colours add the chosen variants and respect product quantity', async () => {
  const h=harness(2);let prevented=false;h.listeners.submit({preventDefault(){prevented=true;},stopImmediatePropagation(){}});await new Promise(setImmediate);assert.equal(prevented,true);
  assert.deepEqual(h.requests.find(r=>r.url==='/cart/add.js').body.items,[{id:1001,quantity:2},{id:1002,quantity:2}]);
});
test('returning from 300 to 100 balls restores the native purchase state', () => {
  const h=harness(3);h.size.value='1';h.element.updateSelection();assert(h.groups.every(g=>g.hidden));assert.equal(h.element.requiresCustomAdd(),false);assert.equal(h.payments[0].hidden,false);assert.equal(h.button.disabled,false);
});
test('unavailable bag colours block a multi-bag purchase', () => {
  const h=harness(2);h.choices[1].disabled=true;h.element.updateSelection();assert.equal(h.button.disabled,true);
});
