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
  Object.assign(element, { root: '/', config, cart: { currency: 'AUD', items: [] }, mode: 'builder', offer: 'one', count: 1, selections: [{ variants: [variant] }], giftId: '201', busy: false, render() {}, isConnected: false });
  return { Selector, context, element, config, variant, gift, events, requests };
}
const plain = (value) => JSON.parse(JSON.stringify(value));
test('one set pays full current price; two sets save exactly 20%, in cents', () => {
  const { Selector } = harness();
  assert.deepEqual(plain(Selector.total([46000])), { subtotal: 46000, saving: 0, total: 46000 });
  assert.deepEqual(plain(Selector.total([46000, 32000])), { subtotal: 78000, saving: 15600, total: 62400 });
  assert.equal(Selector.total([10001, 10002]).saving, 4001);
});
test('two identical sets aggregate without a free gift', () => {
  const { Selector, variant, gift } = harness();
  assert.deepEqual(plain(Selector.items([variant, variant], gift, false)), [
    { id: 101, quantity: 2 }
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

test('visual gift choices replace the selection and never add a second gift', () => {
  const { element, config, gift } = harness();
  config.gifts.push({ handle: 'play-mat-white', variants: [{ id: 202, price: 12000, available: true }] });
  element.ui = { querySelector: () => null, querySelectorAll: () => [] };
  element.choose({ dataset: { action: 'gift', focus: 'mat' }, value: '202' });
  assert.equal(element.gift.id, 202);
  element.choose({ dataset: { action: 'gift', focus: 'blocks' }, value: String(gift.id) });
  assert.equal(element.gift.id, 201);
});
test('swatches select available set colours and ignore unavailable products', () => {
  const { element, config } = harness();
  const beige = { handle: 'explorer-beige', variants: [{ id: 102, available: true }] };
  const soldOut = { handle: 'explorer-white', variants: [{ id: 103, available: false }] };
  element.sets = [beige, soldOut];
  element.ui = { querySelector: () => null, querySelectorAll: () => [] };
  element.choose({ dataset: { action: 'colour', index: '0' }, value: beige.handle });
  assert.equal(element.selections[0], beige);
  element.choose({ dataset: { action: 'colour', index: '0' }, value: soldOut.handle });
  assert.equal(element.selections[0], beige);
});
test('changing play-set family preserves the chosen colour when available', () => {
  const { element } = harness();
  element.selections = [{ title: 'Explorer - Beige' }];
  const white = { family: 'castle', title: 'Castle - White' };
  const beige = { family: 'castle', title: 'Castle - Beige' };
  element.sets = [white, beige];
  element.ui = { querySelector: () => null };
  element.change({ target: { dataset: { field: 'family', index: '0' }, value: 'castle' } });
  assert.equal(element.selections[0], beige);
});

test('grid changes only the active slot and supports the same family twice', () => {
  const { element } = harness();
  const pastel = { handle: 'explorer', family: 'explorer', title: 'Explorer - Pastel', variants: [{ id: 101, price: 46000, available: true }] };
  const beige = { handle: 'explorer-beige', family: 'explorer', title: 'Explorer - Beige', variants: [{ id: 102, price: 46000, available: true }] };
  element.sets = [pastel, beige]; element.selections = [pastel, pastel]; element.count = 2;
  element.ui = { querySelector: () => null, querySelectorAll: () => [] };
  element.choose({ dataset: { action: 'slot' }, value: '1' });
  element.choose({ dataset: { action: 'set' }, value: beige.handle });
  assert.equal(element.selections[0], pastel);
  assert.equal(element.selections[1], beige);
  element.choose({ dataset: { action: 'slot' }, value: '0' });
  assert.equal(element.selections[1], beige);
});
test('previewing another family colour does not replace a chosen set', () => {
  const { element } = harness();
  const explorer = { handle: 'explorer', family: 'explorer', variants: [{ id: 101, available: true }] };
  const castle = { handle: 'castle-beige', family: 'castle', variants: [{ id: 102, available: true }] };
  element.sets = [explorer, castle]; element.selections = [explorer]; element.activeSlot = 0;
  element.ui = { querySelector: () => null, querySelectorAll: () => [] };
  element.choose({ dataset: { action: 'preview-colour' }, value: castle.handle });
  assert.equal(element.selections[0], explorer);
  assert.equal(element.familyPreviews.get('castle'), castle);
  element.choose({ dataset: { action: 'set' }, value: castle.handle });
  assert.equal(element.selections[0], castle);
});
test('changing an active card colour preserves the other slot', () => {
  const { element } = harness();
  const white = { handle: 'castle-white', family: 'castle', variants: [{ id: 101, available: true }] };
  const beige = { handle: 'castle-beige', family: 'castle', variants: [{ id: 102, available: true }] };
  element.sets = [white, beige]; element.selections = [white, white]; element.count = 2; element.activeSlot = 1;
  element.ui = { querySelector: () => null, querySelectorAll: () => [] };
  element.choose({ dataset: { action: 'preview-colour' }, value: beige.handle });
  assert.equal(element.selections[0], white); assert.equal(element.selections[1], beige);
});
test('grid renders every configured family once, including sold-out styles', () => {
  const { element, config } = harness();
  config.strings = { sold_out: 'Sold out' };
  config.sets = ['explorer', 'castle', 'step-slide', 'mini-step-slide', 'wave-climb', 'boucle'].flatMap((key, index) => [
    { handle: key, family: key, title: `${key} - White`, variants: [{ id: index + 1, price: 32000, available: index !== 5 }] },
    { handle: `${key}-beige`, family: key, title: `${key} - Beige`, variants: [{ id: index + 11, price: 32000, available: index !== 5 }] }
  ]);
  element.selections = [config.sets[0], config.sets[2]]; element.activeSlot = 0; element.count = 2;
  element.money = (price) => `$${price / 100}`;
  const html = element.setGrid();
  assert.equal((html.match(/class="tps-christmas-family-card"/g) || []).length, 6);
  assert.match(html, /Sold out/); assert.match(html, / disabled/);
  assert.doesNotMatch(html, /data-field="family"/);
});
test('adding an optional second set preserves the first set and clears the gift', () => {
  const { element } = harness();
  const first = element.selections[0];
  element.ui = { querySelector: () => null, querySelectorAll: () => [] };
  element.choose({ dataset: { action: 'add-second', focus: 'slot-1' } });
  assert.equal(element.count, 2); assert.equal(element.activeSlot, 1);
  assert.equal(element.selections[0], first); assert.equal(element.selections[1], undefined);
  assert.equal(element.giftId, '');
  element.choose({ dataset: { action: 'remove-second', focus: 'remove-second' } });
  assert.equal(element.count, 1); assert.equal(element.activeSlot, 0);
  assert.equal(element.selections[0], first); assert.equal(element.selections[1], null);
  assert.equal(element.giftId, '');
});
test('a pending second set cannot submit a one-set cart under the two-set option', async () => {
  const { element, requests } = harness(); element.count = 2; element.selections[1] = null;
  await element.add(); assert.equal(requests.length, 1); assert.equal(element.message, 'error');
});
test('an empty second slot accepts a colour preview without assigning it early', () => {
  const { element } = harness();
  const first = { family: 'explorer', handle: 'explorer', variants: [{ id: 101, available: true }] };
  const second = { family: 'castle', handle: 'castle-beige', variants: [{ id: 102, available: true }] };
  element.sets = [first, second]; element.selections = [first, null]; element.count = 2; element.activeSlot = 1;
  element.ui = { querySelector: () => null, querySelectorAll: () => [] };
  element.choose({ dataset: { action: 'preview-colour' }, value: second.handle });
  assert.equal(element.selections[1], null);
  element.choose({ dataset: { action: 'set' }, value: second.handle });
  assert.equal(element.selections[1], second); assert.equal(element.selections[0], first);
});
function productHarness() {
  const h = harness();
  const attributes = new Map();
  const button = { getAttribute: (key) => attributes.get(key) ?? null, setAttribute: (key,value) => attributes.set(key,value), removeAttribute: (key) => attributes.delete(key), classList: { add() {}, remove() {} } };
  h.context.FormData = class { constructor(form) { return form.data; } };
  Object.assign(h.element, { mode: 'product', form: { data: new Map([['id','101'],['quantity','1']]), reportValidity: () => true, querySelector: () => button }, closest: () => null, dispatchEvent: (event) => h.events.push(event.type) });
  return { ...h, attributes, button };
}
test('product payload preserves quantity and properties but excludes gifts for multiple sets', () => {
  const { Selector, gift } = harness();
  const items = Selector.productItems(new Map([['id','101'],['quantity','3'],['properties[Name]','Avery'],['selling_plan','123']]), gift, false);
  assert.deepEqual(plain(items), [{ id:101, quantity:3, properties:{Name:'Avery'}, selling_plan:123 }]);
  assert.equal(Selector.productItems(new Map([['id','101']]), gift, true).length, 1);
  assert.throws(() => Selector.productItems(new Map([['id','101'],['quantity','0']]), gift, false));
});
test('without a chosen gift, the normal product form is not intercepted', async () => {
  const { element, requests } = productHarness(); element.giftId='';
  let prevented=false; await element.handleProductSubmit({preventDefault(){prevented=true;}, stopImmediatePropagation(){prevented=true;}});
  assert.equal(prevented,false); assert.equal(requests.length,0);
});
test('inline selection adds two sets without the chosen gift', async () => {
  const { element, requests, events, attributes } = productHarness();
  element.form.data.set('quantity','2');
  let prevented=false; await element.handleProductSubmit({preventDefault(){prevented=true;},stopImmediatePropagation(){}});
  assert.equal(prevented,true); assert.equal(requests.length,2);
  assert.deepEqual(requests[1].body.items,[{id:101,quantity:2}]);
  assert.ok(events.includes('on:cart:add')); assert.equal(attributes.has('aria-disabled'),false);
});
test('inline submit reads the current variant, not the initially selected variant', async () => {
  const { element, config, requests } = productHarness(); config.sets[0].variants.push({id:102,price:46000,available:true}); element.form.data.set('id','102');
  await element.addWithProduct(); assert.equal(requests[1].body.items[0].id,102);
});
test('inline submit keeps an existing gift and does not add a second one', async () => {
  const { element, context, requests } = productHarness();
  context.fetch=async (url,options)=>{requests.push({url,body:options?.body&&JSON.parse(options.body)});return {ok:true,json:async()=>({currency:'AUD',items:[{variant_id:201,final_line_price:0,properties:{_tps_christmas_gift:'1'}}]})};};
  await element.addWithProduct(); assert.equal(requests[1].body.items.length,1);
});
test('inline offer readiness prevents adding an undiscounted gift', async () => {
  const { element, config, requests } = productHarness();config.ready=false;config.strings.inline_soon='Coming soon';
  await element.addWithProduct();assert.equal(requests.length,0);assert.equal(element.message,'Coming soon');
});
test('inline stock errors preserve gift selection and restore product controls', async () => {
  const { element, context, attributes, Selector } = productHarness();
  context.fetch=async(url)=>({ok:url.endsWith('cart.js'),json:async()=>url.endsWith('cart.js')?{currency:'AUD',items:[]}:{description:'This gift is sold out'}});
  await element.addWithProduct();assert.equal(element.giftId,'201');assert.equal(element.message,'This gift is sold out');assert.equal(element.busy,false);assert.equal(Selector.mutating,false);assert.equal(attributes.has('aria-disabled'),false);
});
test('express buttons hide for a selected gift and restore their previous visibility', () => {
  const { element } = productHarness();const first={hidden:false},second={hidden:true};element.paymentStates=new Map();element.form.querySelectorAll=()=>[first,second];
  element.updateProductPayments();assert.equal(first.hidden,true);assert.equal(second.hidden,true);
  element.giftId='';element.updateProductPayments();assert.equal(first.hidden,false);assert.equal(second.hidden,true);
});
test('double-clicking product Add to Cart makes one set-and-gift request', async () => {
  const { element, requests } = productHarness();
  await Promise.all([element.addWithProduct(),element.addWithProduct()]);
  assert.equal(requests.filter(request=>request.url.endsWith('/cart/add.js')).length,1);
});
test('an in-flight native product submission cannot be submitted again with a gift', async () => {
  const { element, requests, attributes } = productHarness();attributes.set('aria-disabled','true');
  await element.addWithProduct();assert.equal(requests.length,0);assert.equal(attributes.get('aria-disabled'),'true');
});

test('offer selection resets incompatible selections and fixes the set count', () => {
  const {element}=harness(); element.ui={querySelector:()=>null}; element.miniIds=['201','202'];element.selections[1]={};element.selectOffer('two');
  assert.equal(element.count,2);assert.equal(element.offer,'two');assert.equal(element.selections[1],null);assert.equal(element.giftId,'');
  element.selectOffer('one');assert.equal(element.count,1);assert.equal(element.activeSlot,0);
  element.selectOffer('unknown');assert.equal(element.offer,'one');
});
test('prices follow the store money format and keep its decimal precision',()=>{
  const {element}=harness();element.config.moneyFormat='${{amount}}';assert.equal(element.money(46000),'$460.00');assert.equal(element.money(123456),'$1,234.56');
  element.config.moneyFormat='${{ amount_no_decimals }}';assert.equal(element.money(18000),'$180');
  element.config.moneyFormat='{{ amount_with_comma_separator }} €';assert.equal(element.money(123456),'1.234,56 €');
});
test('paid bundle adds both selected colours without a readiness switch or free-gift properties',async()=>{
  const {element,config,requests}=harness();config.ready=false;config.gifts=[{handle:'mini-play-blocks-white',variants:[{id:201,available:true}]},{handle:'play-mat-soft-blue',variants:[{id:202,available:true}]}];
  element.offer='mini';element.miniIds=['201','202'];await element.add();assert.deepEqual(requests[1].body.items,[{id:201,quantity:1},{id:202,quantity:1}]);
});
test('paid bundle requires both colours and rejects a removed or unavailable colour',async()=>{
  const {element,config,requests}=harness();config.gifts=[{handle:'mini-play-blocks-white',variants:[{id:201,available:true}]},{handle:'play-mat-white',variants:[{id:202,available:false}]}];
  element.offer='mini';element.miniIds=['201','202'];await element.add();assert.equal(requests.length,0);
});
test('no offer selection and Play Corner cannot use the set-and-gift add action',async()=>{
  const {element,requests}=harness();element.offer='';await element.add();element.offer='corner';await element.add();assert.equal(requests.length,0);
});
test('paid bundle checks current market before adding and recovers from network failure',async()=>{
  const {element,config,context,requests,Selector}=harness();config.gifts=[{handle:'mini-play-blocks-white',variants:[{id:201,available:true}]},{handle:'play-mat-white',variants:[{id:202,available:true}]}];element.offer='mini';element.miniIds=['201','202'];
  context.fetch=async()=>({ok:true,json:async()=>({currency:'NZD'})});await element.add();assert.equal(requests.length,0);assert.equal(element.message,'error');assert.equal(element.busy,false);assert.equal(Selector.mutating,false);
  context.fetch=async()=>{throw new Error('offline')};await element.add();assert.equal(element.message,'error');assert.equal(element.busy,false);assert.equal(Selector.mutating,false);assert.deepEqual(element.miniIds,['201','202']);
});

test('fixed bundle savings use current product prices and selected colours',()=>{
  const {element,config}=harness();config.gifts=[{handle:'mini-play-blocks-white',variants:[{id:201,price:12000,available:true}]},{handle:'play-mat-white',variants:[{id:202,price:12000,available:true}]}];element.miniIds=['201','202'];config.strings.saving_prefix='Save';
  assert.deepEqual(plain(element.miniAmounts()),{subtotal:24000,saving:6000});assert.ok(element.fixedPrice('mini').includes('$240.00'));assert.ok(!element.fixedPrice('mini').includes('Save'));
  config.gifts[1].variants[0].price=13000;assert.equal(element.miniAmounts().saving,7000);
});
test('a selected offer keeps the full list visible',()=>{
  const {element,config}=harness();config.gifts[0].handle='mini-play-blocks-white';element.offer='one';
  assert.match(element.offerList(),/tps-christmas-offer-list/);assert.doesNotMatch(element.offerList(),/change-offer/);
});
test('adding one set collapses the catalogue and focuses the gift step',()=>{
  const {element}=harness();let focused=0;const selected=element.selections[0];selected.handle='explorer';element.sets=[selected];element.editingSet=true;element.ui={querySelector:()=>({focus(){focused++},scrollIntoView(){}}),querySelectorAll:()=>[]};
  element.choose({dataset:{action:'set'},value:'explorer'});assert.equal(element.editingSet,false);assert.equal(focused,1);
});
test('two-set offer advances from first to second, then opens the summary',()=>{
  const {element}=harness();const first={handle:'explorer',variants:[{id:101,available:true}]},second={handle:'castle',variants:[{id:102,available:true}]};element.sets=[first,second];element.selections=[null,null];element.count=2;element.activeSlot=0;element.editingSet=true;element.ui={querySelector:()=>null,querySelectorAll:()=>[]};
  element.choose({dataset:{action:'set'},value:'explorer'});assert.equal(element.activeSlot,1);assert.equal(element.editingSet,true);
  element.choose({dataset:{action:'set'},value:'castle'});assert.equal(element.editingSet,false);assert.deepEqual(element.selections,[first,second]);
});
test('gift cards show the actual variant value crossed out beside Free Gift',()=>{
  const {element,config}=harness();config.gifts=[{handle:'mini-play-blocks-white',title:'Mini Play Blocks - White',variants:[{id:201,price:12000,available:true}]}];config.strings.free='Free Gift';
  const html=element.giftPicker();assert.match(html,/<s>\$120\.00<\/s><span>Free Gift<\/span>/);
  config.gifts[0].variants[0].price=13000;assert.match(element.giftPicker(),/<s>\$130\.00<\/s>/);
});

test('original bundle total includes the free gift while payable total excludes it',()=>{
  const {element,config}=harness();const product={variants:[{id:101,price:48000,available:true}]};config.gifts[0].variants[0].price=12000;
  assert.deepEqual(plain(element.builderAmounts([product])),{subtotal:60000,saving:12000,total:48000});
  assert.deepEqual(plain(element.builderAmounts([product,product])),{subtotal:96000,saving:19200,total:76800});
  element.giftId='';assert.equal(element.builderAmounts([product]).subtotal,60000);
});
test('product gift colours stay within the selected card when switching gifts',()=>{
  const {element,config}=harness();element.mode='product';config.strings.gift_blocks='Mini Play Blocks';config.strings.gift_mat='Quilted Play Mat';config.gifts=[{handle:'mini-play-blocks-white',title:'Mini Play Blocks - White',variants:[{id:201,price:12000,available:true}]},{handle:'play-mat-blue',title:'Quilted Play Mat - Soft Blue',variants:[{id:202,price:12000,available:true}]}];
  element.giftId='201';let html=element.giftPicker();assert.equal((html.match(/tps-christmas-gift-colours/g)||[]).length,1);assert.match(html,/data-selected="true">[\s\S]*?Mini Play Blocks[\s\S]*?tps-christmas-gift-colours[\s\S]*?<\/div><div class="tps-christmas-product-gift" data-selected="false">/);
  element.giftId='202';html=element.giftPicker();assert.match(html,/data-selected="false">[\s\S]*?Mini Play Blocks[\s\S]*?data-selected="true">[\s\S]*?Quilted Play Mat[\s\S]*?tps-christmas-gift-colours/);
});

test('cart gift selection shares the contained product gift cards',()=>{
 const {element,config}=harness();element.mode='cart';config.strings.gift_blocks='Mini Play Blocks';config.strings.gift_mat='Quilted Play Mat';config.gifts=[{handle:'mini-play-blocks-white',title:'Mini Play Blocks - White',variants:[{id:201,price:12000,available:true}]},{handle:'play-mat-blue',title:'Quilted Play Mat - Soft Blue',variants:[{id:202,price:12000,available:true}]}];element.giftId='202';
 const cartHtml=element.giftPicker();element.mode='product';assert.equal(cartHtml,element.giftPicker());assert.equal((cartHtml.match(/tps-christmas-gift-colours/g)||[]).length,1);
});
test('drawer hides the gift chooser as soon as a gift is in the cart',()=>{
 const {element,Selector,context}=harness();element.render=Selector.prototype.render;element.mode='cart';element.dataset={drawer:'true'};element.ui={innerHTML:'old chooser'};element.contains=()=>false;context.document.activeElement=null;element.sets=element.config.sets;element.cart.items=[{variant_id:201,quantity:1,final_line_price:0,properties:{_tps_christmas_gift:'1'}}];
 element.render();assert.equal(element.hidden,true);assert.equal(element.ui.innerHTML,'');
});
function cornerFixture(element) {
  element.offer = 'corner';
  element.config.corners = [
    {handle:'corner', title:'Boucle Soft Play & Ball Pit Set', image:'/no-balls.jpg', variants:[{id:301,price:38000,compareAtPrice:51000,available:true}]},
    {handle:'cloud', title:'Boucle Soft Play & Ball Pit Set + 200 Balls - Cloud Mix', image:'/cloud.jpg', variants:[{id:302,price:42000,compareAtPrice:56000,available:true}]},
    {handle:'ocean', title:'Boucle Soft Play & Ball Pit Set + 200 Balls - Ocean Mix', image:'/ocean.jpg', variants:[{id:303,price:46000,compareAtPrice:56000,available:true}]},
    {handle:'pink', title:'Boucle Soft Play & Ball Pit Set + 200 Balls - Pink Blossom Mix', image:'/pink.jpg', variants:[{id:304,price:42000,compareAtPrice:56000,available:true}]}
  ];
  Object.assign(element.config.strings,{from:'From',corner_no_balls:'Set + ball pit, no balls',corner_with_balls:'Set + ball pit + 200 balls'});
}
test('Play Corner list uses live minimum price and its matching compare-at price', () => {
  const {element}=harness();cornerFixture(element);
  assert.match(element.fixedPrice('corner'),/From \$380\.00/);
  assert.match(element.fixedPrice('corner'),/\$510\.00/);
  element.config.corners[0].variants[0].available=false;
  assert.match(element.fixedPrice('corner'),/From \$420\.00/);
  assert.match(element.fixedPrice('corner'),/\$560\.00/);
});
test('each Play Corner setup displays its own price, image and selected state', () => {
  const {element}=harness();cornerFixture(element);element.cornerHandle='ocean';
  const html=element.cornerBundle();
  assert.match(html,/src="\/ocean.jpg"/);
  assert.match(html,/value="ocean" aria-pressed="true"/);
  assert.match(html,/\$460\.00/);assert.match(html,/\$560\.00/);
  assert.equal((html.match(/class="tps-pit-selector__mix/g)||[]).length>3,true);
});
test('Play Corner adds exactly the selected Shopify bundle, without a gift or component lines', async () => {
  const {element,requests}=harness();cornerFixture(element);element.cornerHandle='pink';
  await element.add();
  assert.deepEqual(plain(requests[1].body.items),[{id:304,quantity:1}]);
  assert.equal(element.message,'added');
});
test('sold out Play Corner selection cannot be added and remains visible', async () => {
  const {element,requests}=harness();cornerFixture(element);element.cornerHandle='ocean';element.config.corners[2].variants[0].available=false;
  assert.match(element.cornerBundle(),/data-action="add" disabled/);
  await element.add();assert.equal(requests.length,0);
});
test('Play Corner keeps the currency guard on its cart request', async () => {
  const {element,context,requests}=harness();cornerFixture(element);
  context.fetch=async(url)=>{requests.push({url});return {ok:true,json:async()=>({currency:'NZD'})};};
  await element.add();assert.equal(requests.length,1);assert.equal(element.message,'error');
});
test('two-set bundle submits without choosing or adding a gift', async () => {
  const {element,variant,requests}=harness();
  element.offer='two';element.count=2;element.selections=[{variants:[variant]},{variants:[variant]}];element.giftId='';
  await element.add();
  assert.deepEqual(plain(requests[1].body.items),[{id:101,quantity:2}]);
});
test('a stale selected gift is ignored by the two-set bundle', async () => {
  const {element,variant,requests}=harness();
  element.offer='two';element.count=2;element.selections=[{variants:[variant]},{variants:[variant]}];
  await element.add();
  assert.deepEqual(plain(requests[1].body.items),[{id:101,quantity:2}]);
});
test('cart cannot offer a gift after the qualifying quantity reaches two', async () => {
  const {element,context,requests}=harness();element.mode='cart';
  context.fetch=async(url)=>{requests.push({url});return {ok:true,json:async()=>({currency:'AUD',items:[{variant_id:101,quantity:2}]})};};
  await element.add();assert.equal(requests.length,1);assert.equal(element.message,'error');
});
test('adding a second eligible set from a product page excludes the selected gift', () => {
  const {Selector,gift}=harness();
  assert.deepEqual(plain(Selector.productItems(new Map([['id','101']]),gift,false,1)),[{id:101,quantity:1}]);
  assert.equal(Selector.productItems(new Map([['id','101']]),gift,false,0).length,2);
});
test('the two-set summary contains no gift selector and enables add to cart without a gift', () => {
  const {element,variant,context}=harness();
  element.render=element.constructor.prototype.render;element.contains=()=>false;context.document.activeElement=null;
  element.ui={innerHTML:'',querySelector:()=>null,querySelectorAll:()=>[]};
  element.offer='two';element.count=2;element.sets=element.config.sets;element.editingSet=false;element.selections=[{variants:[variant]},{variants:[variant]}];element.giftId='';
  element.selectedSets=()=>'<p>Two selected sets</p>';element.offerList=()=>'';element.giftPicker=()=>'<div id="forbidden-gift">Gift</div>';
  element.render();
  assert.doesNotMatch(element.ui.innerHTML,/id="ChristmasGift"|id="forbidden-gift"/);
  assert.match(element.ui.innerHTML,/data-action="add">/);
});
test('ineligible and loading carts hide the whole gift block, not only its contents',()=>{
 const {element,Selector,context}=harness();element.render=Selector.prototype.render;element.mode='cart';element.dataset={drawer:'true'};element.ui={innerHTML:'old chooser'};element.contains=()=>false;context.document.activeElement=null;element.sets=element.config.sets;
 for(const cart of [null,{items:[]},{items:[{variant_id:201,quantity:1,final_line_price:12000},{variant_id:202,quantity:1,final_line_price:6000}]},{items:[{variant_id:101,quantity:2}]}]){
  element.cart=cart;element.render();assert.equal(element.hidden,true);assert.equal(element.ui.innerHTML,'');
 }
});
test('a hidden cart gift block becomes visible again when one eligible set is added',()=>{
 const {element,Selector,context}=harness();element.render=Selector.prototype.render;element.mode='cart';element.dataset={drawer:'true'};element.ui={innerHTML:'',querySelector:()=>null,querySelectorAll:()=>[]};element.contains=()=>false;context.document.activeElement=null;element.sets=element.config.sets;element.giftPicker=()=>'<p>Gift choices</p>';
 element.cart={items:[]};element.render();assert.equal(element.hidden,true);
 element.cart={items:[{variant_id:101,quantity:1}]};element.render();assert.equal(element.hidden,false);assert.match(element.ui.innerHTML,/Gift choices/);
 element.cart={items:[{variant_id:101,quantity:2}]};element.render();assert.equal(element.hidden,true);assert.equal(element.ui.innerHTML,'');
});
test('ball pit colour swatches are unique and preserve the chosen ball mix where possible',()=>{
 const {element,config}=harness();config.strings.without_balls='Without balls';
 const pit=(handle,colour,setup)=>({handle,title:`Soft Play Ball Pit - ${colour}${setup?` + ${setup}`:''}`,family:'ball-pit',variants:[{id:handle,available:true}]});
 const group=[pit('white','White',''),pit('white-cloud','White','300 Balls - Cloud Mix'),pit('white-ocean','White','300 Balls - Ocean Mix'),pit('pink','Pink Blossom',''),pit('pink-cloud','Pink Blossom','300 Balls - Cloud Mix')];
 assert.deepEqual(plain(element.colourChoices(group,group[1])).map(p=>p.handle),['white-cloud','pink-cloud']);
 assert.equal(element.colourName(group[1]),'White');
 assert.equal(element.selectionLabel(group[1]),'White / 300 Balls - Cloud Mix');
 const html=element.ballSetupPicker(group,group[1]);
 assert.equal((html.match(/<option /g)||[]).length,3);assert.match(html,/value="white-cloud" selected/);assert.doesNotMatch(html,/value="pink/);
});
test('ball setup changes preserve the first set while editing the second set',()=>{
 const {element}=harness();const first={handle:'explorer',family:'explorer',variants:[{id:101,available:true}]};const base={handle:'pit',title:'Soft Play Ball Pit - White',family:'pit',variants:[{id:301,available:true}]};const cloud={handle:'pit-cloud',title:'Soft Play Ball Pit - White + 300 Balls - Cloud Mix',family:'pit',variants:[{id:302,available:true}]};
 element.sets=[first,base,cloud];element.selections=[first,base];element.count=2;element.activeSlot=1;element.ui={querySelector:()=>null,querySelectorAll:()=>[]};
 element.change({target:{dataset:{field:'ball-setup',focus:'ball-setup-pit'},value:'pit-cloud'}});
 assert.equal(element.selections[0],first);assert.equal(element.selections[1],cloud);
});
test('ball mix stays selected when one product title omits the Mix suffix',()=>{
 const {element,config}=harness();config.strings.without_balls='Without balls';const make=(handle,title)=>({handle,title,variants:[{available:true}]});
 const white=make('white-pink','Soft Play Ball Pit - White + 300 Balls - Pink Blossom Mix');
 const pastel=make('pastel','Soft Play Ball Pit - Pastel');
 const pastelPink=make('pastel-pink','Soft Play Ball Pit - Pastel + 300 Balls - Pink Blossom');
 assert.deepEqual(plain(element.colourChoices([white,pastel,pastelPink],white)).map(p=>p.handle),['white-pink','pastel-pink']);
});
test('separate collections distinguish saving-only ball pits from gift-only sets',()=>{
 const {Selector,config}=harness();config.sets.push({variants:[{id:301}]});config.giftQualifiers=[config.sets[0],{variants:[{id:401}]}];
 let state=Selector.cartState({items:[{variant_id:301,quantity:1}]},config);assert.equal(state.count,1);assert.equal(state.giftCount,0);assert.equal(state.giftEligible,false);
 state=Selector.cartState({items:[{variant_id:401,quantity:1}]},config);assert.equal(state.count,0);assert.equal(state.giftEligible,true);
 state=Selector.cartState({items:[{variant_id:101,quantity:1},{variant_id:301,quantity:1}]},config);assert.equal(state.count,2);assert.equal(state.giftCount,1);assert.equal(state.giftEligible,false);
});
test('offer switching loads its own eligible catalogue',()=>{
 const {element,config}=harness();const giftOnly={variants:[{id:401,available:true}]};config.giftQualifiers=[giftOnly];element.ui={querySelector:()=>null};
 element.selectOffer('one');assert.deepEqual(plain(element.eligibleSets()),plain([giftOnly]));assert.deepEqual(plain(element.sets),plain([giftOnly]));
 element.selectOffer('two');assert.deepEqual(plain(element.eligibleSets()),plain(config.sets));assert.deepEqual(plain(element.sets),plain(config.sets));
});
test('product gift interception rejects saving-only products before adding anything',async()=>{
 const {element,config,requests}=productHarness();config.giftQualifiers=[{variants:[{id:401}]}];
 await element.addWithProduct();assert.equal(requests.length,1);assert.equal(element.message,'error');
});
test('a gift-only product can add a gift without being a 20% qualifier',async()=>{
 const {element,config,requests}=productHarness();config.giftQualifiers=[{variants:[{id:401}]}];element.form.data.set('id','401');
 await element.addWithProduct();assert.deepEqual(plain(requests[1].body.items),[{id:401,quantity:1},{id:201,quantity:1,properties:{_tps_christmas_gift:'1'}}]);
});
function matBundleHarness(id=501) {
 const h=harness();const {element,config}=h;
 config.gifts=[{handle:'mini-play-blocks-white',title:'Mini Play Blocks - White',variants:[{id:201,price:12000,available:true}]},{handle:'mini-play-blocks-beige',title:'Mini Play Blocks - Beige',variants:[{id:203,price:12000,available:true}]}];
 Object.assign(config.strings,{mini_blocks:'Mini Play Blocks',colour:'Colour',mat_bundle_heading:'Make it a Little Play Set',mat_bundle_copy:'Pair your mat with blocks.',mat_bundle_shipping:'With free shipping',mat_bundle_add:'Add the bundle',sold_out:'Sold out'});
 Object.assign(element,{mode:'mat-bundle',giftId:'',miniIds:['203',''],matProduct:{handle:id===501?'play-mat-white':'play-mat-soft-blue',variants:[{id,price:12000,available:true}]},form:{querySelector:()=>({value:String(id)})}});
 return h;
}
test('mat bundle waits for an explicit Blocks colour before offering to add', async () => {
  for (const id of [501, 502]) {
    const {element, requests, config} = matBundleHarness(id);
    config.strings.choose_colour = 'Choose your colour';
    element.miniIds[0] = '';
    const html = element.matBundle();
    assert.match(html, /Choose your colour/);
    assert.match(html, /\$240\.00/);
    assert.doesNotMatch(html, /data-action="add"|aria-pressed="true"|Sold out/);
    await element.add();
    assert.equal(requests.length, 0);
    element.miniIds[0] = '201';
    assert.match(element.matBundle(), /data-action="add"/);
  }
});
test('mat upsell adds one of the current mat and chosen Blocks colour as paid items',async()=>{
 for(const id of [501,502]){
  const {element,requests}=matBundleHarness(id);await element.add();
  assert.deepEqual(plain(requests[1].body.items),[{id,quantity:1},{id:203,quantity:1}]);
  assert.equal(element.message,'added');
 }
});
test('mat bundle price includes both components and uses a separate non-submit button',()=>{
 const {element}=matBundleHarness();const html=element.matBundle();
 assert.match(html,/\$180\.00/);assert.match(html,/\$240\.00/);assert.match(html,/With free shipping/);assert.match(html,/type="button"[^>]*data-action="add"/);assert.doesNotMatch(html,/Free Gift|_tps_christmas_gift/);
});
test('mat upsell hides when the current mat is a gift and restores after it is removed',()=>{
 const {element,Selector,context}=matBundleHarness();element.render=Selector.prototype.render;element.contains=()=>false;context.document.activeElement=null;element.ui={innerHTML:'',querySelectorAll:()=>[]};
 element.cart={currency:'AUD',items:[{variant_id:501,final_line_price:0,properties:{_tps_christmas_gift:'1'}}]};element.render();assert.equal(element.hidden,true);assert.equal(element.ui.innerHTML,'');
 element.cart={currency:'AUD',items:[]};element.render();assert.equal(element.hidden,false);assert.match(element.ui.innerHTML,/Make it a Little Play Set/);
});
test('fresh cart prevents adding a paid bundle if the mat has just become a gift',async()=>{
 const {element,context,requests}=matBundleHarness();context.fetch=async(url)=>{requests.push({url});return {ok:true,json:async()=>({currency:'AUD',items:[{variant_id:501,final_line_price:0,properties:{_tps_christmas_gift:'1'}}]})};};
 await element.add();assert.equal(requests.length,1);assert.equal(element.message,'error');assert.equal(element.busy,false);
});
test('sold-out mat or Blocks colour disables the paid bundle',async()=>{
 const first=matBundleHarness();first.element.matProduct.variants[0].available=false;assert.match(first.element.matBundle(),/data-action="add" disabled/);await first.element.add();assert.equal(first.requests.length,0);
 const second=matBundleHarness();second.config.gifts[1].variants[0].available=false;await second.element.add();assert.equal(second.requests.length,0);
});
test('mat bundle reads the live form variant and prevents duplicate submissions',async()=>{
 const {element,requests}=matBundleHarness();element.matProduct.variants.push({id:503,price:12000,available:true});element.form.querySelector=()=>({value:'503'});
 await Promise.all([element.add(),element.add()]);assert.equal(requests.filter(r=>r.url.endsWith('/cart/add.js')).length,1);assert.equal(requests[1].body.items[0].id,503);
});

test('all configured Blocks colours including Pink Blossom are eligible free gift choices', () => {
  const { element, config } = harness();
  config.gifts = [
    { handle: 'mini-play-blocks-white', title: 'Mini Play Blocks - White', variants: [{ id: 201, price: 12000, available: true }] },
    { handle: 'mini-play-blocks-pink-blossom', title: 'Mini Play Blocks - Pink Blossom', variants: [{ id: 202, price: 12000, available: true }] },
    { handle: 'mini-play-blocks-special-print', title: 'Mini Play Blocks - Limited Edition', variants: [{ id: 203, price: 12000, available: true }] },
    { handle: 'play-mat-white', title: 'Quilted Play Mat - White', variants: [{ id: 204, price: 12000, available: true }] }
  ];
  assert.deepEqual(plain(element.freeGifts.map(p => p.handle)), config.gifts.map(p => p.handle));
  element.giftId = '202';
  assert.equal(element.gift.id, 202);
  assert.ok(element.miniChoices()[0].some(({ variant }) => variant.id === 202));
  assert.ok(element.matBlockChoices().some(({ variant }) => variant.id === 202));
});

test('Pink Blossom can be added with a qualifying set as a marked free gift', async () => {
  const { element, config, requests } = harness();
  config.gifts[0].handle = 'mini-play-blocks-pink-blossom';
  config.gifts[0].title = 'Mini Play Blocks - Pink Blossom';
  await element.add();
  const addition = requests.find(request => request.url.endsWith('cart/add.js'));
  assert.ok(addition);
  assert.equal(addition.body.items.find(item => item.id === 201).properties._tps_christmas_gift, '1');
});

test('Pink Blossom remains available in the paid Blocks and Mat bundle', async () => {
  const { element, config, requests } = harness();
  config.gifts = [
    { handle: 'mini-play-blocks-pink-blossom', variants: [{ id: 202, price: 12000, available: true }] },
    { handle: 'play-mat-white', variants: [{ id: 204, price: 12000, available: true }] }
  ];
  element.offer = 'mini'; element.miniIds = ['202', '204'];
  await element.add();
  assert.deepEqual(plain(requests.find(request => request.url.endsWith('cart/add.js')).body.items), [{ id: 202, quantity: 1 }, { id: 204, quantity: 1 }]);
});

test('drawer gift action has a sticky wrapper and colour focus does not scroll the cart', () => {
  const {element,Selector,context}=harness();
  let focusOptions;
  const focused={dataset:{focus:'gift-colour-201'}};
  element.render=Selector.prototype.render;
  element.mode='cart'; element.dataset={drawer:'true'};
  element.cart={currency:'AUD',items:[{variant_id:101,quantity:1}]};
  element.sets=element.config.sets;
  element.giftPicker=()=>'<div>Gift choices</div>';
  element.contains=value=>value===focused;
  context.document.activeElement=focused;
  element.ui={innerHTML:'',querySelector:()=>null,querySelectorAll:()=>[{dataset:{focus:'gift-colour-201'},focus:options=>{focusOptions=options;}}]};
  element.render();
  assert.match(element.ui.innerHTML,/<div class="tps-christmas-cart__actions"><button[^>]*data-action="add"/);
  assert.deepEqual(plain(focusOptions),{preventScroll:true});
});
