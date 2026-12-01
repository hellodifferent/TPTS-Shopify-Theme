/* Christmas offer UI. Shopify automatic discounts remain the source of truth. */
(() => {
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const family = (product) => product.family || (product.handle.startsWith('mini-step') ? 'mini-step-slide' : product.handle.startsWith('step-slide') ? 'step-slide' : product.handle.startsWith('boucle') ? 'boucle' : product.handle.split('-')[0]);
  const available = (product) => product.variants.some((variant) => variant.available);
  class ChristmasSelector extends HTMLElement {
    static total(prices) {
      const subtotal = prices.reduce((sum, price) => sum + price, 0);
      const saving = prices.length === 2 ? Math.round(subtotal * 0.2) : 0;
      return { subtotal, saving, total: subtotal - saving };
    }
    static cartState(cart, config) {
      const eligible = new Set(config.sets.flatMap((product) => product.variants.map((variant) => variant.id)));
      const gifts = new Set(config.gifts.flatMap((product) => product.variants.map((variant) => variant.id)));
      const lines = cart.items || [];
      return {
        count: lines.reduce((count, line) => count + (eligible.has(line.variant_id) ? line.quantity : 0), 0),
        gift: lines.find((line) => line.properties?._tps_christmas_gift === '1' || (gifts.has(line.variant_id) && line.final_line_price === 0))
      };
    }
    static items(variants, gift, hasGift) {
      const quantities = new Map();
      variants.forEach((variant) => quantities.set(variant.id, (quantities.get(variant.id) || 0) + 1));
      const items = Array.from(quantities, ([id, quantity]) => ({ id, quantity }));
      if (!hasGift && gift) items.push({ id: gift.id, quantity: 1, properties: { _tps_christmas_gift: '1' } });
      return items;
    }
    static productItems(data, gift, hasGift) {
      const id = Number(data.get('id'));
      const quantity = Number(data.get('quantity') || 1);
      if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Invalid product');
      const item = { id, quantity };
      const properties = {};
      for (const [key, value] of data.entries()) {
        const match = key.match(/^properties\[(.+)\]$/);
        if (match) { if (typeof value !== 'string') throw new Error('Unsupported file property'); properties[match[1]] = value; }
      }
      if (Object.keys(properties).length) item.properties = properties;
      const plan = data.get('selling_plan');
      if (plan) { const planId = Number(plan); if (!Number.isSafeInteger(planId) || planId <= 0) throw new Error('Invalid selling plan'); item.selling_plan = planId; }
      const items = [item];
      if (!hasGift && gift?.available) items.push({ id: gift.id, quantity: 1, properties: { _tps_christmas_gift: '1' } });
      return items;
    }
    connectedCallback() {
      if (this.controller) return;
      this.config = JSON.parse(this.querySelector('[data-christmas-config]').textContent);
      this.ui = this.querySelector('[data-christmas-ui]');
      this.controller = new AbortController();
      const options = { signal: this.controller.signal };
      this.mode = this.dataset.mode;
      this.count = 1;
      this.activeSlot = 0;
      this.familyPreviews = new Map();
      this.cart = null;
      this.busy = false;
      this.giftId = '';
      this.selections = [];
      this.root = window.Shopify?.routes?.root || '/';
      this.sets = this.config.sets.filter(available);
      const parameters = new URLSearchParams(location.search);
      const requested = parameters.get('set');
      if (this.mode === 'builder' && parameters.get('sets') === '2') { this.count = 2; this.activeSlot = 1; }
      this.selections[0] = this.sets.find((product) => product.handle === requested) || this.sets.find((product) => product.handle === 'explorer') || this.sets[0];
      this.selections[1] = null;
      if (this.mode === 'product') {
        this.form = this.closest('form');
        this.paymentStates = new Map();
        this.form?.addEventListener('submit', (event) => this.handleProductSubmit(event), { ...options, capture: true });
      }
      this.addEventListener('change', (event) => this.change(event), options);
      this.addEventListener('click', (event) => {
        const button = event.target.closest('[data-action]');
        if (button?.dataset.action === 'add') this.add();
        if (button?.dataset.action === 'remove') this.removeGift();
        if (['clear-gift', 'colour', 'gift', 'slot', 'set', 'preview-colour', 'add-second', 'remove-second'].includes(button?.dataset.action)) this.choose(button);
      }, options);
      document.addEventListener('click', (event) => {
        const link = event.target.closest('[data-christmas-mode]');
        if (this.mode === 'builder' && link) { this.count = 2; this.activeSlot = this.selections[1] ? 0 : 1; this.render(); }
      }, options);
      document.addEventListener('on:cart:change', () => this.loadCart(), options);
      this.render();
      this.loadCart();
      if (this.mode === 'builder' && location.hash === '#ChristmasGift') {
        const scrollToGift = () => this.querySelector('#ChristmasGift')?.scrollIntoView({ block: 'start', behavior: 'auto' });
        if (document.readyState === 'complete') scrollToGift();
        else window.addEventListener('load', scrollToGift, { ...options, once: true });
      }
    }
    disconnectedCallback() {
      this.controller?.abort(); this.controller = null;
      this.paymentStates?.forEach((hidden, element) => { element.hidden = hidden; });
    }
    money(amount) { return new Intl.NumberFormat(document.documentElement.lang || 'en-AU', { style: 'currency', currency: this.config.currency || 'AUD', maximumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100); }
    async loadCart() {
      const request = (this.request || 0) + 1;
      this.request = request;
      try {
        const response = await fetch(`${this.root}cart.js`, { signal: this.controller.signal });
        if (!response.ok) throw new Error('Cart unavailable');
        const cart = await response.json();
        if (request !== this.request || !this.isConnected) return;
        this.cart = cart;
        this.render();
      } catch (error) {
        if (error.name !== 'AbortError') { this.cart = null; this.render(); }
      }
    }
    get state() { return ChristmasSelector.cartState(this.cart || { items: [] }, this.config); }
    get gift() { return this.config.gifts.flatMap((product) => product.variants).find((variant) => String(variant.id) === this.giftId && variant.available); }
    change(event) {
      const field = event.target.dataset.field;
      const index = Number(event.target.dataset.index || 0);
      if (field === 'count') { this.count = Number(event.target.value); this.activeSlot = 0; }
      if (field === 'family') {
        const colour = this.colourName(this.selections[index]);
        this.selections[index] = this.sets.find((product) => family(product) === event.target.value && this.colourName(product) === colour) || this.sets.find((product) => family(product) === event.target.value);
      }
      if (field === 'colour') this.selections[index] = this.sets.find((product) => product.handle === event.target.value);
      if (field === 'variant') this.selections[index] = { ...this.selections[index], selectedVariant: Number(event.target.value) };
      if (field === 'gift') this.giftId = event.target.value;
      this.message = '';
      this.render();
      this.ui.querySelector(`[data-field="${field}"][data-index="${index}"]${field === 'count' ? `[value="${this.count}"]` : ''}`)?.focus();
      if (field === 'gift') this.ui.querySelector('[data-field="gift"]')?.focus();
    }
    option(value, label, selected) { return `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`; }
    selectedVariant(product) { return product?.variants.find((variant) => variant.available && variant.id === product.selectedVariant) || product?.variants.find((variant) => variant.available); }
    familyTitle(product) { return product.title.split(' - ')[0].replace(/^(Explorer|Castle) Soft Play$/, '$1').replace(/^Boucle/, 'Bouclé'); }
    colourName(product) { return product.title.includes(' - ') ? product.title.split(' - ').pop() : product.title; }
    swatch(product) {
      const colour = this.colourName(product).toLowerCase();
      const tone = colour.includes('pastel') ? 'pastel' : colour.includes('blossom') ? 'blossom' : colour.includes('beige') ? 'beige' : colour.includes('blue') ? 'blue' : 'white';
      const style = product.swatchImage ? `background-image:url('${esc(product.swatchImage)}')` : product.swatchColour ? `background-color:${esc(product.swatchColour)}` : '';
      return `<span class="tps-christmas-swatch__dot tps-christmas-swatch__dot--${tone}" style="${style}" aria-hidden="true"></span>`;
    }
    choose(button) {
      if (this.busy) return;
      let nextFocus = button.dataset.focus;
      if (button.dataset.action === 'clear-gift') { this.giftId = ''; } else if (button.dataset.action === 'add-second') {
        this.count = 2;
        this.activeSlot = 1;
      } else if (button.dataset.action === 'remove-second') {
        this.count = 1;
        this.activeSlot = 0;
        this.selections[1] = null;
        nextFocus = 'slot-0';
      } else if (button.dataset.action === 'slot') {
        const slot = Number(button.value);
        if (slot >= 0 && slot < this.count) this.activeSlot = slot;
      } else if (button.dataset.action === 'set' || button.dataset.action === 'preview-colour') {
        const product = this.sets.find((item) => item.handle === button.value && available(item));
        if (product) {
          this.familyPreviews ||= new Map();
          this.familyPreviews.set(family(product), product);
          const index = this.activeSlot || 0;
          if (button.dataset.action === 'set' || (this.selections[index] && family(this.selections[index]) === family(product))) this.selections[index] = product;
        }
      } else if (button.dataset.action === 'colour') {
        const product = this.sets.find((item) => item.handle === button.value && available(item));
        if (product) this.selections[Number(button.dataset.index)] = product;
      } else if (button.dataset.action === 'gift') {
        const product = this.config.gifts.find((item) => item.variants.some((variant) => String(variant.id) === button.value && variant.available));
        if (product) this.giftId = button.value;
      }
      this.message = '';
      this.render();
      Array.from(this.ui.querySelectorAll('[data-focus]')).find((item) => item.dataset.focus === nextFocus)?.focus();
      if (this.mode === 'product' && button.dataset.action === 'clear-gift') this.closest('details')?.querySelector('summary')?.focus();
    }
    selectionSlots() {
      const s = this.config.strings;
      return `<div class="tps-christmas-slots" role="group" aria-label="${esc(s.grid_label)}">${[0, 1].map((index) => {
        const product = index === 0 || this.count === 2 ? this.selections[index] : null;
        const adding = index === 1 && this.count === 1;
        return `<button type="button" class="tps-christmas-slot${adding ? ' tps-christmas-slot--optional' : ''}" data-action="${adding ? 'add-second' : 'slot'}" data-focus="slot-${index}" value="${index}" aria-pressed="${!adding && (this.activeSlot || 0) === index}">${product?.image ? `<img src="${esc(product.image)}" alt="" width="48" height="56">` : '<span class="tps-christmas-slot__plus" aria-hidden="true">+</span>'}<span><small>${esc(adding ? s.second_add : index ? s.second_short : s.first_short)}</small><span>${esc(product ? this.familyTitle(product) : adding ? s.second_offer : s.second_choose)}</span>${product ? `<small>${esc(this.colourName(product))}</small>` : ''}</span></button>`;
      }).join('')}</div>${this.count === 2 ? `<button type="button" class="tps-christmas-text-button tps-christmas-remove-second" data-action="remove-second" data-focus="remove-second">${esc(s.second_remove)}</button>` : ''}`;
    }
    setGrid() {
      const s = this.config.strings;
      const active = this.activeSlot || 0;
      const selected = this.selections[active];
      const groups = [...new Map(this.config.sets.map((product) => [family(product), this.config.sets.filter((item) => family(item) === family(product))])).values()];
      const order = ['explorer', 'castle', 'step-slide', 'mini-step-slide', 'wave-climb', 'boucle'];
      groups.sort((a, b) => order.findIndex((prefix) => a[0].handle.startsWith(prefix)) - order.findIndex((prefix) => b[0].handle.startsWith(prefix)));
      return `<div class="tps-christmas-grid-heading"><p role="status">${esc(active ? s.choosing_second : s.choosing_first)}</p>${this.count === 2 ? `<small>${esc(s.grid_hint)}</small>` : ''}</div><div class="tps-christmas-set-grid" role="group" aria-label="${esc(s.grid_label)}">${groups.map((group) => {
        const choices = group.filter(available);
        const key = family(group[0]);
        const product = selected && family(selected) === key ? selected : this.familyPreviews?.get(key) || choices[0] || group[0];
        const isSelected = !!selected && family(selected) === key;
        const slots = this.selections.slice(0, this.count).map((choice, index) => choice?.handle === product.handle ? index : -1).filter((index) => index >= 0);
        const name = this.familyTitle(group[0]);
        const variant = this.selectedVariant(product);
        return `<article class="tps-christmas-family-card" aria-label="${esc(name)}" data-selected="${slots.length > 0}" data-active="${isSelected}"><button type="button" class="tps-christmas-family-choice" data-action="set" data-focus="set-${esc(key)}" value="${esc(product.handle)}" aria-pressed="${isSelected}" aria-label="${esc(name)}: ${esc(active ? s.choose_second : s.choose_first)}"${choices.length ? '' : ' disabled'}><span class="tps-christmas-family-card__photo">${product.image ? `<img src="${esc(product.image)}" alt="${esc(product.title)}" width="300" height="320" loading="lazy">` : ''}${slots.length ? `<span class="tps-christmas-family-card__badges">${slots.map((index) => `<span>${esc(index ? s.second_short : s.first_short)}</span>`).join('')}</span>` : ''}</span><span class="tps-christmas-family-card__name">${esc(name)}</span><span class="tps-christmas-family-card__price">${variant ? esc(this.money(variant.price)) : esc(s.sold_out)}</span><span class="tps-christmas-family-card__select">${esc(isSelected ? s.selected_set : active ? s.choose_second : s.choose_first)}</span></button>
        <p class="tps-christmas-family-card__colour">${esc(this.colourName(product))}</p><div class="tps-christmas-swatches" role="group" aria-label="${esc(s.colour)}">${choices.map((colour) => `<button type="button" class="tps-christmas-swatch" data-action="preview-colour" data-focus="preview-${esc(colour.handle)}" value="${esc(colour.handle)}" aria-label="${esc(this.colourName(colour))}" aria-pressed="${colour.handle === product.handle}">${this.swatch(colour)}</button>`).join('')}</div></article>`;
      }).join('')}</div>`;
    }
    giftPicker() {
      const s = this.config.strings;
      const choices = this.config.gifts.filter(available);
      if (!choices.length) return `<p>${esc(s.empty_gifts)}</p>`;
      const selected = choices.find((product) => product.variants.some((variant) => String(variant.id) === this.giftId));
      const groups = [choices.filter((product) => product.handle.startsWith('mini-play-blocks')), choices.filter((product) => !product.handle.startsWith('mini-play-blocks'))].filter((group) => group.length);
      return `<div class="tps-christmas-gift-choices" role="group" aria-label="${esc(s.gift_label)}">${groups.map((group) => {
        const active = selected && group.includes(selected);
        const product = active ? selected : group[0];
        const variant = active ? this.gift : product.variants.find((item) => item.available);
        const name = product.handle.startsWith('mini-play-blocks') ? s.gift_blocks : s.gift_mat;
        return `<button type="button" class="tps-christmas-gift-choice" data-action="gift" data-focus="gift-${esc(group[0].handle)}" value="${variant.id}" aria-pressed="${!!active}">${product.image ? `<img src="${esc(product.image)}" alt="" width="220" height="220">` : ''}<span>${esc(name)}</span><small>${esc(s.free)}</small></button>`;
      }).join('')}</div>${selected ? `<div class="tps-christmas-gift-colours"><p>${esc(s.colour)} <span>${esc(this.colourName(selected))}</span></p><div class="tps-christmas-swatches" role="group" aria-label="${esc(s.gift_colour)}">${groups.find((group) => group.includes(selected)).flatMap((groupProduct) => groupProduct.variants.filter((variant) => variant.available).map((variant) => `<button type="button" class="tps-christmas-swatch" data-action="gift" data-focus="gift-colour-${variant.id}" value="${variant.id}" aria-label="${esc(this.colourName(groupProduct))}${groupProduct.variants.length > 1 ? ` / ${esc(variant.title)}` : ''}" aria-pressed="${String(variant.id) === this.giftId}">${this.swatch(groupProduct)}</button>`)).join('')}</div></div>` : ''}`;
    }
    render() {
      const s = this.config.strings;
      const state = this.state;
      if (this.mode === 'product' && state.gift) this.giftId = '';
      const focus = document.activeElement;
      const focusedField = this.contains(focus) ? focus.dataset.field : null;
      const focusedIndex = focus?.dataset?.index;
      const focusedValue = focus?.value;
      const focusKey = this.contains(focus) ? focus?.dataset?.focus : null;
      if (this.config.currency !== 'AUD' || (!this.sets.length && this.mode === 'builder')) {
        this.ui.innerHTML = `<p>${esc(s.empty)}</p><a href="${esc((this.config.cartUrl || `${this.root}cart`).replace(/cart$/, 'collections/all'))}">${esc(s.browse)}</a>`;
        return;
      }
      if (this.mode === 'cart' && (!this.cart || (!state.count && !state.gift))) { this.ui.innerHTML = ''; return; }
      const ready = this.config.ready && this.cart && !this.busy;
      const giftSection = state.gift
        ? `<p class="tps-christmas-gift-note">${esc(!state.count && this.mode === 'cart' ? s.gift_ineligible : state.gift.final_line_price === 0 ? s.gift_present : s.gift_pending)}</p>${this.mode !== 'product' && state.gift.properties?._tps_christmas_gift === '1' ? `<button type="button" class="tps-christmas-text-button" data-action="remove"${this.busy ? ' disabled' : ''}>${esc(s.remove)}</button>` : ''}`
        : this.giftPicker();
      const chosenSets = this.selections.slice(0, this.count).filter(Boolean);
      const canAdd = ready && (state.gift || this.gift) && (this.mode === 'builder' ? chosenSets.length === this.count : state.count > 0);
      let html = '';
      if (this.mode === 'product') {
        html = `<p class="tps-christmas-inline-hint">${esc(s.inline_hint)}</p>${giftSection}${this.giftId ? `<p class="tps-christmas-inline-selected">${esc(this.config.ready ? s.inline_selected : s.inline_soon)}</p><button type="button" class="tps-christmas-text-button" data-action="clear-gift" data-focus="clear-gift">${esc(s.inline_clear)}</button>` : ''}`;
      } else if (this.mode === 'builder') {
        const amounts = ChristmasSelector.total(chosenSets.map((product) => this.selectedVariant(product).price));
        html = `<div class="tps-christmas-build-grid"><section class="tps-christmas-stage tps-christmas-stage--sets" aria-label="${esc(s.stage_sets)}">${this.selectionSlots()}${this.setGrid()}</section>
        <div class="tps-christmas-sidebar"><section id="ChristmasGift" class="tps-christmas-stage tps-christmas-stage--gift" aria-label="${esc(s.gift)}"><header class="tps-christmas-stage__header"><div><h3>${esc(s.builder_gift_title)}</h3><p>${esc(s.gift_copy)}</p></div></header>${giftSection}</section>
        <section class="tps-christmas-stage tps-christmas-summary" aria-label="${esc(s.stage_review)}"><header class="tps-christmas-stage__header"><h3>${esc(s.builder_summary_title)}</h3></header>
        ${this.count === 2 && chosenSets.length < 2 ? `<p class="tps-christmas-pending" role="status">${esc(s.second_pending)}</p>` : ''}
        <dl><div><dt>${esc(s.subtotal)}</dt><dd>${esc(this.money(amounts.subtotal))}</dd></div>${amounts.saving ? `<div><dt>${esc(s.saving)}</dt><dd>-${esc(this.money(amounts.saving))}</dd></div>` : ''}<div class="tps-christmas-total"><dt>${esc(s.total)}</dt><dd>${esc(this.money(amounts.total))}</dd></div></dl><small>${esc(s.estimate)}</small>
        <button type="button" class="tps-christmas-button" data-action="add"${canAdd ? '' : ' disabled'}>${esc(this.busy ? s.adding : this.config.ready ? s.add : s.soon)}</button></section></div></div>`;
      } else {
        html = `<h3>${esc(s.cart_heading)}</h3><p>${esc(!state.count ? s.gift_ineligible : state.count > 1 ? s.cart_ready : s.cart_copy)}</p>${giftSection}
        ${!state.gift && state.count ? `<button type="button" class="tps-christmas-button" data-action="add"${canAdd ? '' : ' disabled'}>${esc(this.busy ? s.adding : this.config.ready ? s.gift_add : s.soon)}</button>` : ''}
        ${state.count === 1 ? `<a class="tps-christmas-cart__more" href="${esc(this.getAttribute('data-gifting-url') || `${this.root}pages/christmas-gifting`)}#ChristmasBuilder">${esc(s.cart_two)}</a>` : ''}`;
      }
      this.ui.innerHTML = `${html}<p class="tps-christmas-status" role="status" aria-live="polite">${esc(this.message || '')}</p>`;
      if (this.mode === 'product') this.updateProductPayments();
      if (focusKey) Array.from(this.ui.querySelectorAll('[data-focus]')).find((item) => item.dataset.focus === focusKey)?.focus();
      if (focusedField) this.ui.querySelector(`[data-field="${focusedField}"]${focusedIndex == null ? '' : `[data-index="${focusedIndex}"]`}${focusedField === 'count' ? `[value="${focusedValue}"]` : ''}`)?.focus();
    }
    updateProductPayments() {
      if (!this.form) return;
      const selected = !!this.giftId || !!this.state.gift;
      this.form.querySelectorAll('.product-dynamic-payment-button').forEach((element) => {
        if (selected) { if (!this.paymentStates.has(element)) this.paymentStates.set(element, element.hidden); element.hidden = true; }
        else if (this.paymentStates.has(element)) { element.hidden = this.paymentStates.get(element); this.paymentStates.delete(element); }
      });
      const label = this.closest('details')?.querySelector('[data-product-gift-label]');
      const product = this.config.gifts.find((choice) => choice.variants.some((variant) => String(variant.id) === this.giftId));
      if (label) label.textContent = product?.title || `${this.config.strings.gift_blocks} ${this.config.strings.gift_or} ${this.config.strings.gift_mat}`;
    }
    handleProductSubmit(event) {
      if (!this.giftId) return;
      event.preventDefault(); event.stopImmediatePropagation();
      return this.addWithProduct();
    }
    async addWithProduct() {
      if (this.busy || ChristmasSelector.mutating || !this.form) return;
      if (!this.config.ready) { this.message = this.config.strings.inline_soon; this.render(); return; }
      if (!this.form.reportValidity()) return;
      const button = this.form.querySelector('[name="add"]');
      if (button?.disabled || button?.getAttribute('aria-disabled') === 'true') return;
      this.busy = true; ChristmasSelector.mutating = true;
      const previousDisabled = button?.getAttribute('aria-disabled');
      button?.setAttribute('aria-disabled', 'true'); button?.classList.add('is-loading');
      this.message = ''; this.render();
      let attempted = false;
      try {
        const response = await fetch(`${this.root}cart.js`);
        if (!response.ok) throw new Error();
        this.cart = await response.json();
        if (this.cart.currency !== 'AUD' || !this.gift) throw new Error();
        const items = ChristmasSelector.productItems(new FormData(this.form), this.gift, !!this.state.gift);
        if (!this.config.sets.some((choice) => choice.variants.some((variant) => variant.id === items[0].id))) throw new Error();
        attempted = true;
        const added = await fetch(`${this.root}cart/add.js`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ items }) });
        const result = await added.json();
        if (!added.ok) throw new Error(typeof result.description === 'string' ? result.description : this.config.strings.error);
        this.message = this.config.strings.added;
        document.dispatchEvent(new CustomEvent('on:cart:change', { bubbles: true }));
        this.dispatchEvent(new CustomEvent('on:cart:add', { bubbles: true, detail: { variantId: items[0].id } }));
        if (document.querySelector('cart-drawer')) document.dispatchEvent(new CustomEvent('dispatch:cart-drawer:open', { detail: { opener: button } }));
        else location.assign(this.config.cartUrl);
      } catch (error) {
        this.message = attempted ? error.message || this.config.strings.error : this.config.strings.error;
        if (attempted) document.dispatchEvent(new CustomEvent('on:cart:change', { bubbles: true }));
        this.dispatchEvent(new CustomEvent('on:cart:error', { bubbles: true, detail: { error: this.message } }));
        const details = this.closest('details'); if (details) details.open = true;
      } finally {
        this.busy = false; ChristmasSelector.mutating = false;
        button?.classList.remove('is-loading');
        if (previousDisabled === null) button?.removeAttribute('aria-disabled'); else if (button) button.setAttribute('aria-disabled', previousDisabled);
        if (this.isConnected) this.render();
      }
    }
    async add() {
      if (!this.config.ready || this.busy || ChristmasSelector.mutating || !this.cart) return;
      ChristmasSelector.mutating = true;
      this.busy = true;
      this.message = '';
      this.render();
      try {
        const response = await fetch(`${this.root}cart.js`);
        if (!response.ok) throw new Error();
        this.cart = await response.json();
        if (this.cart.currency !== 'AUD') throw new Error();
        const state = this.state;
        const variants = this.mode === 'builder' ? this.selections.slice(0, this.count).map((product) => this.selectedVariant(product)) : [];
        if ((this.mode === 'cart' && !state.count) || (this.mode === 'builder' && variants.length !== this.count) || variants.some((variant) => !variant?.available) || (!state.gift && !this.gift)) throw new Error();
        if (this.mode === 'cart' && state.gift) { this.message = this.config.strings.existing_gift; return; }
        const items = ChristmasSelector.items(variants, this.gift, !!state.gift);
        const added = await fetch(`${this.root}cart/add.js`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ items }) });
        if (!added.ok) throw new Error();
        this.message = this.config.strings.added;
        document.dispatchEvent(new CustomEvent('on:cart:change', { bubbles: true }));
        if (document.querySelector('cart-drawer')) document.dispatchEvent(new CustomEvent('dispatch:cart-drawer:open', { detail: { opener: this } }));
        else location.assign(this.config.cartUrl);
      } catch (_) { this.message = this.config.strings.error; }
      finally { ChristmasSelector.mutating = false; this.busy = false; if (this.isConnected) this.render(); }
    }
    async removeGift() {
      if (this.busy || ChristmasSelector.mutating || this.state.gift?.properties?._tps_christmas_gift !== '1') return;
      ChristmasSelector.mutating = true;
      this.busy = true;
      const key = this.state.gift.key;
      this.render();
      try {
        const response = await fetch(`${this.root}cart/change.js`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ id: key, quantity: 0 }) });
        if (!response.ok) throw new Error();
        this.cart = await response.json();
        document.dispatchEvent(new CustomEvent('on:cart:change', { bubbles: true }));
      } catch (_) { this.message = this.config.strings.error; }
      finally { ChristmasSelector.mutating = false; this.busy = false; if (this.isConnected) this.render(); }
    }
  }
  if (!customElements.get('tps-christmas-selector')) customElements.define('tps-christmas-selector', ChristmasSelector);
})();
