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
      const giftQualifiers = new Set((config.giftQualifiers || config.sets).flatMap((product) => product.variants.map((variant) => variant.id)));
      const gifts = new Set(config.gifts.flatMap((product) => product.variants.map((variant) => variant.id)));
      const lines = cart.items || [];
      const count = lines.reduce((count, line) => count + (eligible.has(line.variant_id) ? line.quantity : 0), 0);
      const giftCount = lines.reduce((count, line) => count + (giftQualifiers.has(line.variant_id) ? line.quantity : 0), 0);
      return {
        count, giftCount, giftEligible: giftCount > 0 && count < 2,
        gift: lines.find((line) => line.properties?._tps_christmas_gift === '1' || (gifts.has(line.variant_id) && line.final_line_price === 0))
      };
    }
    static items(variants, gift, hasGift) {
      const quantities = new Map();
      variants.forEach((variant) => quantities.set(variant.id, (quantities.get(variant.id) || 0) + 1));
      const items = Array.from(quantities, ([id, quantity]) => ({ id, quantity }));
      if (!hasGift && gift && variants.length <= 1) items.push({ id: gift.id, quantity: 1, properties: { _tps_christmas_gift: '1' } });
      return items;
    }
    static productItems(data, gift, hasGift, cartSetCount = 0, countsForSaving = true) {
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
      if (!hasGift && gift?.available && (countsForSaving ? quantity : 0) + cartSetCount < 2) items.push({ id: gift.id, quantity: 1, properties: { _tps_christmas_gift: '1' } });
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
      this.offer = '';
      this.editingSet = true;
      this.miniIds = ['', ''];
      this.cornerHandle = '';
      this.activeSlot = 0;
      this.familyPreviews = new Map();
      this.cart = null;
      this.busy = false;
      this.giftId = '';
      this.selections = [];
      this.root = window.Shopify?.routes?.root || '/';
      this.sets = this.eligibleSets().filter(available);
      const parameters = new URLSearchParams(location.search);
      const requested = parameters.get('set');
      if (this.mode === 'builder' && (requested || parameters.get('sets') === '2')) this.offer = parameters.get('sets') === '2' ? 'two' : 'one';
      if (this.mode === 'builder' && parameters.get('sets') === '2') { this.offer = 'two'; this.count = 2; this.activeSlot = 1; }
      this.sets = this.eligibleSets().filter(available);
      this.selections[0] = this.sets.find((product) => product.handle === requested) || this.sets.find((product) => product.handle === 'explorer') || this.sets[0];
      if (this.dataset.layout === 'v2' && this.mode === 'builder' && !requested) this.selections[0] = null;
      this.selections[1] = null;
      if (this.mode === 'product') {
        this.form = this.closest('form');
        this.paymentStates = new Map();
        this.form?.addEventListener('submit', (event) => this.handleProductSubmit(event), { ...options, capture: true });
      }
      if (this.mode === 'mat-bundle') {
        this.form = this.closest('form');
        this.matProduct = JSON.parse(this.querySelector('[data-mat-bundle-product]').textContent);
        const choices = this.matBlockChoices();
        const initial = choices.find(({ product }) => this.colourName(product) === this.colourName(this.matProduct)) || (this.matProduct.handle === 'play-mat-soft-blue' && choices.find(({ product }) => product.handle === 'mini-play-blocks-pastel')) || choices[0];
        this.miniIds[0] = initial ? String(initial.variant.id) : '';
        document.addEventListener('on:variant:change', (event) => { if (event.detail?.form === this.form) this.render(); }, options);
      }
      this.addEventListener('change', (event) => this.change(event), options);
      this.addEventListener('click', (event) => {
        const button = event.target.closest('[data-action]');
        if (button?.dataset.action === 'offer') this.selectOffer(button.value);
        if (button?.dataset.action === 'change-set' && !this.busy) { this.editingSet = true; this.activeSlot = Number(button.dataset.index); this.render(); this.ui.querySelector('.tps-christmas-stage--sets')?.focus(); }
        if (button?.dataset.action === 'mini-colour' && !this.busy) { this.miniIds[Number(button.dataset.index)] = button.value; this.message = ''; this.render(); }
        if (button?.dataset.action === 'corner' && !this.busy) { this.cornerHandle = button.value; this.message = ''; this.render(); }
        if (button?.dataset.action === 'mat-block-colour' && !this.busy) { this.miniIds[0] = button.value; this.message = ''; this.render(); }
        if (button?.dataset.action === 'add') this.add();
        if (button?.dataset.action === 'remove') this.removeGift();
        if (['clear-gift', 'colour', 'gift', 'slot', 'set', 'preview-colour', 'add-second', 'remove-second'].includes(button?.dataset.action)) this.choose(button);
      }, options);
      document.addEventListener('click', (event) => {
        const link = event.target.closest('[data-christmas-mode]');
        if (this.mode === 'builder' && link) { this.offer = 'two'; this.sets = this.eligibleSets().filter(available); this.giftId = ''; this.count = 2; this.activeSlot = this.selections[1] ? 0 : 1; this.render(); }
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
    money(amount) {
      const format = this.config.moneyFormat || '${{amount}}';
      return format.replace(/{{\s*(amount(?:_no_decimals)?(?:_with_(?:comma|space|period)_separator)?)\s*}}/g, (_, token) => {
        const decimals = token.includes('no_decimals') ? 0 : 2;
        const comma = token.includes('comma_separator');
        const value = (amount / 100).toFixed(decimals).split('.');
        value[0] = value[0].replace(/\B(?=(\d{3})+(?!\d))/g, token.includes('space_separator') ? ' ' : comma || token.includes('period_separator') ? '.' : ',');
        return value.join(comma ? ',' : '.');
      });
    }
    selectOffer(offer) {
      if (this.busy || !['one', 'two', 'corner', 'mini'].includes(offer)) return;
      this.offerInteracted = true;
      const changed = this.offer !== offer;
      this.offer = offer; this.sets = this.eligibleSets().filter(available); this.count = offer === 'two' ? 2 : 1; this.activeSlot = 0;
      if (changed) { this.editingSet = true; this.giftId = ''; this.selections[0] = null; this.selections[1] = null; this.miniIds = ['', '']; }
      this.message = ''; this.render();
      this.ui.querySelector('[data-offer-panel]')?.focus({ preventScroll: true });
      this.ui.querySelector('[data-offer-panel]')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    eligibleSets() { return this.offer === 'one' ? this.config.giftQualifiers || this.config.sets : this.config.sets; }
    cornerChoices() {
      return this.config.corners || [];
    }
    cornerSelection() {
      const choices = this.cornerChoices();
      const product = choices.find((choice) => choice.handle === this.cornerHandle) || choices.find(available) || choices[0];
      const variant = product && (product.variants.find((choice) => choice.available) || product.variants[0]);
      return { product, variant };
    }
    fixedPrice(offer) {
      const variants = this.cornerChoices().flatMap((product) => product.variants);
      const availableVariants = variants.filter((variant) => variant.available);
      const lowest = (availableVariants.length ? availableVariants : variants).reduce((lowest, variant) => !lowest || variant.price < lowest.price ? variant : lowest, null);
      if (offer === 'corner' && !lowest) return '';
      const original = offer === 'corner' ? lowest.compareAtPrice : this.miniAmounts().subtotal;
      const price = offer === 'corner' ? lowest.price : 18000;
      return `<span class="tps-christmas-list-price price"><span class="price__current">${offer === 'corner' && new Set(variants.map((variant) => variant.price)).size > 1 ? `${esc(this.config.strings.from)} ` : ''}${esc(this.money(price))}</span>${original > price ? `<s class="tps-christmas-original">${esc(this.money(original))}</s>` : ''}</span>`;
    }
    cornerBundle() {
      const s = this.config.strings;
      const { product, variant } = this.cornerSelection();
      if (!product || !variant) return `<p>${esc(s.sold_out)}</p>`;
      const choices = this.cornerChoices();
      const base = choices.find((choice) => !choice.title.includes(' Balls - '));
      const mixes = choices.filter((choice) => choice.title.includes(' Balls - '));
      const withBalls = product.title.includes(' Balls - ');
      const chosenMix = withBalls ? product : mixes.find(available) || mixes[0];
      const price = (choice) => {
        const current = choice.variants.find((variant) => variant.available) || choice.variants[0];
        return `<span class="tps-pit-selector__price"><span>${esc(current.formattedPrice || this.money(current.price))}</span>${current.compareAtPrice > current.price ? `<s>${esc(this.money(current.compareAtPrice))}</s>` : ''}</span>`;
      };
      const option = (choice, label, selected) => choice ? `<button type="button" class="tps-pit-selector__option${selected ? ' is-selected' : ''}" data-action="corner" data-focus="corner-setup-${esc(choice.handle)}" value="${esc(choice.handle)}" aria-pressed="${selected}"><span>${esc(label)}</span>${price(choice)}</button>` : '';
      return `<div class="tps-christmas-corner-grid"><img class="tps-christmas-corner-image" src="${esc(product.image)}" alt="${esc(product.title)}" width="640" height="640"><div><p>${esc(s.corner_copy)}</p><div class="tps-pit-selector"><h3 class="tps-pit-selector__heading">${esc(s.setup_label)}</h3><div class="tps-pit-selector__setups" role="group" aria-label="${esc(s.setup_label)}">${option(base, s.corner_no_balls, !withBalls)}${option(chosenMix, s.corner_with_balls, withBalls)}</div>${mixes.length ? `<h3 class="tps-pit-selector__mix-heading">${esc(s.corner_balls_prompt)}</h3><div class="tps-pit-selector__mixes" role="group" aria-label="${esc(s.corner_balls_prompt)}">${mixes.map((choice) => {
        const mix = choice.title.split(' Balls - ').pop().replace(' Mix', '');
        const key = mix === 'Cloud' ? 'cloud' : mix === 'Ocean' ? 'ocean' : 'pink_blossom';
        const colours = key === 'cloud' ? ['white', 'transparent'] : ['white', key === 'ocean' ? 'blue' : 'pink'];
        return `<button type="button" class="tps-pit-selector__mix${choice.handle === product.handle ? ' is-selected' : ''}" data-action="corner" data-focus="corner-mix-${esc(choice.handle)}" value="${esc(choice.handle)}" aria-pressed="${choice.handle === product.handle}"><span class="tps-pit-selector__mix-header"><span class="tps-pit-selector__mix-name">${esc(s[key] || mix)}</span><span class="tps-pit-selector__ball-swatches" aria-hidden="true">${colours.map((colour) => `<span class="tps-pit-selector__ball-swatch tps-pit-selector__ball-swatch--${colour}"></span>`).join('')}</span></span>${price(choice)}<span class="tps-pit-selector__mix-description">${esc(s[key === 'pink_blossom' ? 'pink_description' : `${key}_description`])}</span>${!available(choice) ? `<span class="tps-pit-selector__availability">${esc(s.sold_out)}</span>` : ''}</button>`;
      }).join('')}</div>` : ''}</div><button type="button" class="btn btn--primary tps-christmas-button" data-action="add"${this.cart && this.config.ready && !this.busy && variant.available ? '' : ' disabled'}>${esc(this.busy ? s.adding : variant.available ? s.add : s.sold_out)}</button><small>${esc(s.corner_terms)}</small></div></div>`;
    }
    offerList() {
      const s = this.config.strings;
      if (this.dataset?.layout === 'v2') {
        const listStyle = this.dataset.offerStyle === 'list';
        const offers = [
          ['one', 'Free gift worth $120', 'Mini Play Blocks or a Quilted Play Mat with one eligible set. *Excludes Pink Blossom Blocks.', 'Choose a set & gift'],
          ['two', '20% off two play sets', 'Mix and match styles and colours.', 'Choose two sets'],
          ['corner', s.corner, 'Soft play set + ball pit', 'Shop now'],
          ['mini', 'The Little Play Set', 'Mini Play Blocks + Quilted Play Mat', 'Choose your colours']
        ];
        return `<section class="tps-christmas-list${listStyle ? ' tps-christmas-v2-list-view' : ''}" data-offer-list tabindex="-1" aria-label="${esc(s.offer_list)}">
          ${listStyle ? `<h2>${esc(s.offer_list)}</h2><p>A little extra for Christmas morning.</p>` : ''}
          <div class="tps-christmas-offer-list" role="group" aria-label="${esc(s.offer_selection)}">
            ${offers.map(([key, title, copy, action]) => `
              <button type="button" data-action="offer" data-focus="offer-${key}" value="${key}" aria-pressed="${!!this.offerInteracted && this.offer === key}">
                ${listStyle ? '<span class="tps-christmas-list-check" aria-hidden="true"></span>' : ''}
                <span${listStyle ? '' : ' class="tps-christmas-v2-card"'}><strong>${esc(listStyle ? s[`offer_${key}`] || title : title)}</strong><span class="tps-christmas-list-description">${esc(listStyle ? s[`offer_${key}_copy`] || copy : copy)}</span>
                ${['corner', 'mini'].includes(key) ? this.fixedPrice(key) : ''}${listStyle ? '' : `<span class="tps-christmas-v2-action">${esc(action)}</span>`}</span>
              </button>`).join('')}
          </div>
          ${listStyle ? '' : '<p class="tps-christmas-v2-note">Free gift and 20% off are separate offers.</p>'}
        </section>`;
      }
      return `<section class="tps-christmas-list" data-offer-list tabindex="-1" aria-label="${esc(s.offer_list)}"><h2>${esc(s.offer_list)}</h2><p>${esc(s.offer_prompt)}</p><div class="tps-christmas-offer-list" role="group" aria-label="${esc(s.offer_selection)}">${['one','two','corner','mini'].map((offer) => `<button type="button" data-action="offer" data-focus="offer-${offer}" value="${offer}" aria-pressed="${this.offer === offer}"><span class="tps-christmas-list-check" aria-hidden="true">${this.offer === offer ? '✓' : ''}</span><span><strong>${esc(s[`offer_${offer}`])}</strong>${['corner','mini'].includes(offer) ? this.fixedPrice(offer) : ''}<span class="tps-christmas-list-description">${esc(s[`offer_${offer}_copy`])}</span></span></button>`).join('')}</div></section>`;
    }
    selectedSets() {
      const s = this.config.strings;
      return `<div class="tps-christmas-selected-sets">${this.selections.slice(0, this.count).map((product, index) => `<div class="tps-christmas-selected-set">${product.image ? `<img src="${esc(product.image)}" alt="" width="56" height="64">` : ''}<div><strong>${esc(this.familyTitle(product))}</strong><span>${esc(this.selectionLabel(product))}</span><span>${esc(this.money(this.selectedVariant(product).price))}</span></div><button type="button" class="tps-christmas-text-button" data-action="change-set" data-index="${index}">${esc(s.change_set)}</button></div>`).join('')}</div>`;
    }
    builderAmounts(products) {
      const amounts = ChristmasSelector.total(products.map((product) => this.selectedVariant(product).price));
      if (this.count === 2 || products.length > 1) return amounts;
      const variants = this.freeGifts.flatMap((product) => product.variants).filter((variant) => variant.available);
      const gift = this.gift || variants.find((variant) => variant.id === this.state.gift?.variant_id);
      const giftValue = gift?.price ?? (variants.length ? Math.min(...variants.map((variant) => variant.price)) : 0);
      return { subtotal: amounts.subtotal + giftValue, saving: amounts.saving + giftValue, total: amounts.total };
    }
    miniChoices() {
      return [true, false].map((blocks, index) => this.config.gifts.filter((product) => product.handle.startsWith('mini-play-blocks') === blocks).flatMap((product) => product.variants.filter((variant) => variant.available).map((variant) => ({ product, variant }))));
    }
    miniAmounts() {
      const choices = this.miniChoices().map((group, index) => group.find(({ variant }) => String(variant.id) === this.miniIds?.[index]) || group.reduce((lowest, choice) => !lowest || choice.variant.price < lowest.variant.price ? choice : lowest, null));
      const subtotal = choices.reduce((sum, choice) => sum + (choice?.variant.price || 0), 0);
      return { subtotal, saving: choices.every(Boolean) ? Math.max(0, subtotal - 18000) : 0 };
    }
    miniBundle() {
      const s = this.config.strings;
      const groups = this.miniChoices();
      const chosen = groups.map((choices, index) => choices.find(({ variant }) => String(variant.id) === this.miniIds[index]));
      const canAdd = this.cart && !this.busy && chosen.every(Boolean);
      return `<div class="tps-christmas-set-grid tps-christmas-mini-grid">${groups.map((choices, index) => {
        const current = chosen[index] || choices[0];
        return `<article class="tps-christmas-family-card" data-selected="${!!chosen[index]}"><div class="tps-christmas-family-choice"><span class="tps-christmas-family-card__photo">${current?.product.image ? `<img src="${esc(current.product.image)}" width="300" height="320" alt="${esc(current.product.title)}">` : ''}</span><h3 class="tps-christmas-family-card__name">${esc(index ? s.mini_mat : s.mini_blocks)}</h3><span class="tps-christmas-family-card__price price"><span class="price__current">${current ? esc(current.variant.formattedPrice || this.money(current.variant.price)) : esc(s.sold_out)}</span></span></div><p class="tps-christmas-family-card__colour">${esc(chosen[index] ? this.colourName(current.product) : s.availability)}</p><div class="tps-christmas-swatches" role="group" aria-label="${esc(index ? s.mini_mat : s.mini_blocks)}">${choices.map(({ product, variant }) => `<button type="button" class="tps-christmas-swatch" data-action="mini-colour" data-index="${index}" data-focus="mini-${variant.id}" value="${variant.id}" aria-label="${esc(this.colourName(product))}" aria-pressed="${String(variant.id) === this.miniIds[index]}">${this.swatch(product)}</button>`).join('')}</div></article>`;
      }).join('')}<section class="tps-christmas-stage tps-christmas-summary tps-christmas-mini-summary"><header class="tps-christmas-stage__header"><h3>${esc(s.builder_summary_title)}</h3></header><p>${esc(s.mini_total)}</p><div class="product-price--block"><div class="price"><div class="price__default"><span class="price__current">${esc(this.money(18000))}</span>${this.miniAmounts().subtotal > 18000 ? `<s class="tps-christmas-original">${esc(this.money(this.miniAmounts().subtotal))}</s>` : ''}</div></div></div><button type="button" class="btn btn--primary tps-christmas-button" data-action="add"${canAdd ? '' : ' disabled'}>${esc(this.busy ? s.adding : s.add)}</button></section></div>`;
    }
    matBlockChoices() {
      return this.config.gifts.filter((product) => product.handle.startsWith('mini-play-blocks')).flatMap((product) => product.variants.filter((variant) => variant.available).map((variant) => ({ product, variant })));
    }
    currentMatVariant() {
      const id = Number(this.form?.querySelector('input[name="id"]')?.value);
      return this.matProduct?.variants.find((variant) => variant.id === id);
    }
    matGiftInCart(cart) {
      const ids = new Set(this.matProduct?.variants.map((variant) => variant.id) || []);
      return (cart?.items || []).some((line) => ids.has(line.variant_id) && (line.properties?._tps_christmas_gift === '1' || line.final_line_price === 0));
    }
    matBundle() {
      const s = this.config.strings;
      const choices = this.matBlockChoices();
      const selected = choices.find(({ variant }) => String(variant.id) === this.miniIds[0]);
      const mat = this.currentMatVariant();
      const original = (mat?.price || 0) + (selected?.variant.price || 0);
      const canAdd = !!this.cart && !this.busy && !!mat?.available && !!selected;
      return `<h3 class="tps-christmas-pdp__heading">${esc(s.mat_bundle_heading)}</h3><p class="tps-christmas-pdp__intro">${esc(s.mat_bundle_copy)}</p><div class="tps-mat-bundle-price"><div class="price"><div class="price__default"><span class="price__current">${esc(this.money(18000))}</span>${original > 18000 ? `<s class="tps-christmas-original">${esc(this.money(original))}</s>` : ''}</div></div><span>${esc(s.mat_bundle_shipping)}</span></div><div class="tps-christmas-product-gift" data-selected="true"><div class="tps-mat-bundle-product">${selected?.product.image ? `<img src="${esc(selected.product.image)}" alt="" width="44" height="48">` : ''}<span>${esc(s.mini_blocks)}</span></div><div class="tps-christmas-gift-colours"><p>${esc(s.colour)} <span>${esc(selected ? this.colourName(selected.product) : s.sold_out)}</span></p><div class="tps-christmas-swatches" role="group" aria-label="${esc(s.mini_blocks)}: ${esc(s.colour)}">${choices.map(({ product, variant }) => `<button type="button" class="tps-christmas-swatch" data-action="mat-block-colour" data-focus="mat-block-${variant.id}" value="${variant.id}" aria-label="${esc(this.colourName(product))}" aria-pressed="${variant.id === selected?.variant.id}">${this.swatch(product)}</button>`).join('')}</div></div></div><button type="button" class="btn btn--primary tps-christmas-button" data-action="add"${canAdd ? '' : ' disabled'}>${esc(this.busy ? s.adding : !mat?.available || !selected ? s.sold_out : s.mat_bundle_add)}</button>`;
    }
    async addMatBundle() {
      const selected = this.matBlockChoices().find(({ variant }) => String(variant.id) === this.miniIds[0]);
      const mat = this.currentMatVariant();
      if (!mat?.available || !selected || this.matGiftInCart(this.cart)) return;
      return this.addPaidItems([{ id: mat.id, quantity: 1 }, { id: selected.variant.id, quantity: 1 }], (cart) => !this.matGiftInCart(cart));
    }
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
    get freeGifts() {
      return this.config.gifts.filter((product) => {
        const name = `${product.handle || ''} ${product.title || ''}`.toLowerCase();
        const blocks = name.includes('mini-play-blocks') || name.includes('mini play blocks');
        return !(blocks && /pink[ -]blossom|limited[ -]edition/.test(name));
      });
    }
    get gift() { return this.freeGifts.flatMap((product) => product.variants).find((variant) => String(variant.id) === this.giftId && variant.available); }
    change(event) {
      const field = event.target.dataset.field;
      if (field === 'ball-setup') { this.choose({ dataset: { action: 'preview-colour', focus: event.target.dataset.focus }, value: event.target.value }); return; }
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
    familyTitle(product) { return product.title.split(' - ')[0].replace(/^(Explorer|Castle) Soft Play$/, '$1').replace(/^(?:Foam )?Boucle/, 'Bouclé'); }
    colourName(product) {
      const title = /ball pit/i.test(product.title) ? product.title.split(' + ')[0] : product.title;
      return title.includes(' - ') ? title.split(' - ').pop() : title;
    }
    ballSetupName(product) { return product.title.includes(' + ') ? product.title.split(' + ').slice(1).join(' + ') : this.config.strings.without_balls; }
    selectionLabel(product) { return /ball pit/i.test(product.title) ? `${this.colourName(product)} / ${this.ballSetupName(product)}` : this.colourName(product); }
    colourChoices(group, current) {
      const choices = group.filter(available);
      if (!/ball pit/i.test(current.title)) return choices;
      return [...new Set(choices.map((product) => this.colourName(product)))].map((colour) => choices.find((product) => this.colourName(product) === colour && this.ballSetupName(product).replace(/ mix$/i, '') === this.ballSetupName(current).replace(/ mix$/i, '')) || choices.find((product) => this.colourName(product) === colour));
    }
    ballSetupPicker(group, current) {
      if (!/ball pit/i.test(current.title)) return '';
      const choices = group.filter((product) => available(product) && this.colourName(product) === this.colourName(current));
      const key = family(current);
      return `<label class="tps-christmas-ball-setup"><span>${esc(this.config.strings.ball_setup)}</span><span class="tps-christmas-ball-setup__field"><select data-field="ball-setup" data-focus="ball-setup-${esc(key)}" aria-label="${esc(this.familyTitle(current))}: ${esc(this.config.strings.ball_setup)}">${choices.map((product) => this.option(product.handle, this.ballSetupName(product), product.handle === current.handle)).join('')}</select></span></label>`;
    }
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
        this.giftId = '';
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
        const product = this.freeGifts.find((item) => item.variants.some((variant) => String(variant.id) === button.value && variant.available));
        if (product) this.giftId = button.value;
      }
      const addedSet = button.dataset.action === 'set' && this.mode === 'builder';
      if (addedSet) {
        if (this.count === 2 && !this.selections[1]) { this.activeSlot = 1; nextFocus = 'slot-1'; }
        else this.editingSet = false;
      }
      this.message = '';
      this.render();
      if (addedSet && !this.editingSet) {
        const giftStep = this.ui.querySelector(this.count === 2 ? '.tps-christmas-summary' : '#ChristmasGift');
        giftStep?.focus({ preventScroll: true });
        giftStep?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      Array.from(this.ui.querySelectorAll('[data-focus]')).find((item) => item.dataset.focus === nextFocus)?.focus();
      if (this.mode === 'product' && button.dataset.action === 'clear-gift') this.ui.querySelector('[data-action="gift"]')?.focus();
    }
    selectionSlots() {
      const s = this.config.strings;
      if (this.count === 1) return '';
      return `<div class="tps-christmas-slots" role="group" aria-label="${esc(s.grid_label)}">${[0, 1].map((index) => {
        const product = index === 0 || this.count === 2 ? this.selections[index] : null;
        const adding = index === 1 && this.count === 1;
        return `<button type="button" class="tps-christmas-slot${adding ? ' tps-christmas-slot--optional' : ''}" data-action="${adding ? 'add-second' : 'slot'}" data-focus="slot-${index}" value="${index}" aria-pressed="${!adding && (this.activeSlot || 0) === index}">${product?.image ? `<img src="${esc(product.image)}" alt="" width="48" height="56">` : '<span class="tps-christmas-slot__plus" aria-hidden="true">+</span>'}<span><small>${esc(adding ? s.second_add : index ? s.second_short : s.first_short)}</small><span>${esc(product ? this.familyTitle(product) : adding ? s.second_offer : s.second_choose)}</span>${product ? `<small>${esc(this.selectionLabel(product))}</small>` : ''}</span></button>`;
      }).join('')}</div>`;
    }
    setGrid() {
      const s = this.config.strings;
      const active = this.activeSlot || 0;
      const selected = this.selections[active];
      const groups = [...new Map(this.eligibleSets().map((product) => [family(product), this.eligibleSets().filter((item) => family(item) === family(product))])).values()];
      const order = ['explorer', 'castle', 'step-slide', 'mini-step-slide', 'wave-climb', 'boucle', 'soft-play-ball-pit', 'foam-boucle-ball-pit'];
      groups.sort((a, b) => order.findIndex((prefix) => a[0].handle.startsWith(prefix)) - order.findIndex((prefix) => b[0].handle.startsWith(prefix)));
      return `<div class="tps-christmas-grid-heading"><p role="status">${esc(active ? s.choosing_second : s.choosing_first)}</p>${this.count === 2 ? `<small>${esc(s.grid_hint)}</small>` : ''}</div><div class="tps-christmas-set-grid" role="group" aria-label="${esc(s.grid_label)}">${groups.map((group) => {
        const choices = group.filter(available);
        const key = family(group[0]);
        const product = selected && family(selected) === key ? selected : this.familyPreviews?.get(key) || choices[0] || group[0];
        const isSelected = !!selected && family(selected) === key;
        const slots = this.selections.slice(0, this.count).map((choice, index) => choice?.handle === product.handle ? index : -1).filter((index) => index >= 0);
        const name = this.familyTitle(group[0]);
        const variant = this.selectedVariant(product);
        const colourChoices = this.colourChoices(group, product);
        const needsColour = this.dataset?.layout === 'v2' && choices.length > 0
          && !isSelected && !this.familyPreviews?.has(key);
        const addLabel = needsColour ? 'Select a colour' : s.add_set;
        return `<article class="tps-christmas-family-card" aria-label="${esc(name)}" data-selected="${slots.length > 0}" data-active="${isSelected}"><div class="tps-christmas-family-choice"><span class="tps-christmas-family-card__photo">${product.image ? `<img src="${esc(product.image)}" alt="${esc(product.title)}" width="300" height="320" loading="lazy">` : ''}${slots.length ? `<span class="tps-christmas-family-card__badges">${slots.map((index) => `<span>${esc(index ? s.second_short : s.first_short)}</span>`).join('')}</span>` : ''}</span><span class="tps-christmas-family-card__name">${esc(name)}</span><span class="tps-christmas-family-card__price price"><span class="price__current">${variant ? esc(variant.formattedPrice || this.money(variant.price)) : esc(s.sold_out)}</span></span></div>
        <p class="tps-christmas-family-card__colour">${esc(this.colourName(product))}</p><div class="tps-christmas-swatches" role="group" aria-label="${esc(s.colour)}">${colourChoices.map((colour) => `<button type="button" class="tps-christmas-swatch" data-action="preview-colour" data-focus="preview-${esc(colour.handle)}" value="${esc(colour.handle)}" aria-label="${esc(this.colourName(colour))}" aria-pressed="${colour.handle === product.handle && (this.dataset?.layout !== 'v2' || isSelected || this.familyPreviews?.has(key))}">${this.swatch(colour)}</button>`).join('')}</div>${this.ballSetupPicker(group, product)}<button type="button" class="tps-christmas-family-card__select tps-christmas-text-button" data-action="set" data-focus="set-${esc(key)}" value="${esc(product.handle)}" aria-label="${esc(name)}: ${esc(addLabel)}"${choices.length && !needsColour ? '' : ' disabled'}>${esc(addLabel)}</button></article>`;
      }).join('')}</div>`;
    }
    productGiftPicker(groups, selected) {
      const s = this.config.strings;
      return `<div class="tps-christmas-gift-choices" role="group" aria-label="${esc(s.gift_label)}">${groups.map((group) => {
        const active = selected && group.includes(selected);
        const product = active ? selected : group[0];
        const variant = active ? this.gift : product.variants.find((item) => item.available);
        const name = product.handle.startsWith('mini-play-blocks') ? s.gift_blocks : s.gift_mat;
        const colours = active ? `<div class="tps-christmas-gift-colours"><p>${esc(s.colour)} <span>${esc(this.colourName(selected))}</span></p><div class="tps-christmas-swatches" role="group" aria-label="${esc(s.gift_colour)}">${group.flatMap((choice) => choice.variants.filter((item) => item.available).map((item) => `<button type="button" class="tps-christmas-swatch" data-action="gift" data-focus="gift-colour-${item.id}" value="${item.id}" aria-label="${esc(this.colourName(choice))}${choice.variants.length > 1 ? ` / ${esc(item.title)}` : ''}" aria-pressed="${String(item.id) === this.giftId}">${this.swatch(choice)}</button>`)).join('')}</div></div>` : '';
        return `<div class="tps-christmas-product-gift" data-selected="${!!active}"><button type="button" class="tps-christmas-gift-choice" data-action="gift" data-focus="gift-${esc(group[0].handle)}" value="${variant.id}" aria-pressed="${!!active}">${product.image ? `<img src="${esc(product.image)}" alt="" width="44" height="48">` : ''}<span>${esc(name)}</span><small class="tps-christmas-gift-value"><s>${esc(variant.formattedPrice || this.money(variant.price))}</s><span>${esc(s.free)}</span></small></button>${colours}</div>`;
      }).join('')}</div>`;
    }
    giftPicker() {
      const s = this.config.strings;
      const choices = this.freeGifts.filter(available);
      if (!choices.length) return `<p>${esc(s.empty_gifts)}</p>`;
      const selected = choices.find((product) => product.variants.some((variant) => String(variant.id) === this.giftId));
      const groups = [choices.filter((product) => product.handle.startsWith('mini-play-blocks')), choices.filter((product) => !product.handle.startsWith('mini-play-blocks'))].filter((group) => group.length);
      if (['product', 'cart'].includes(this.mode)) return this.productGiftPicker(groups, selected);
      return `<div class="tps-christmas-gift-choices" role="group" aria-label="${esc(s.gift_label)}">${groups.map((group) => {
        const active = selected && group.includes(selected);
        const product = active ? selected : group[0];
        const variant = active ? this.gift : product.variants.find((item) => item.available);
        const name = product.handle.startsWith('mini-play-blocks') ? s.gift_blocks : s.gift_mat;
        return `<button type="button" class="tps-christmas-gift-choice" data-action="gift" data-focus="gift-${esc(group[0].handle)}" value="${variant.id}" aria-pressed="${!!active}">${product.image ? `<img src="${esc(product.image)}" alt="" width="220" height="220">` : ''}<span>${esc(name)}</span><small class="tps-christmas-gift-value"><s>${esc(variant.formattedPrice || this.money(variant.price))}</s><span>${esc(s.free)}</span></small></button>`;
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
      if (this.mode === 'mat-bundle') {
        this.hidden = !this.cart || this.cart.currency !== 'AUD' || this.config.currency !== 'AUD' || this.matGiftInCart(this.cart);
        if (this.hidden) { this.ui.innerHTML = ''; return; }
        this.ui.innerHTML = `${this.matBundle()}<p class="tps-christmas-status" role="status" aria-live="polite">${esc(this.message || '')}</p>`;
        if (focusKey) Array.from(this.ui.querySelectorAll('[data-focus]')).find((item) => item.dataset.focus === focusKey)?.focus();
        return;
      }
      if (this.config.currency !== 'AUD' || (!this.sets.length && this.mode === 'builder' && ['one', 'two'].includes(this.offer))) {
        this.ui.innerHTML = `<p>${esc(s.empty)}</p><a href="${esc((this.config.cartUrl || `${this.root}cart`).replace(/cart$/, 'collections/all'))}">${esc(s.browse)}</a>`;
        return;
      }
      if (this.mode === 'cart') {
        this.hidden = !this.cart || (!state.giftEligible && !state.gift) || (this.dataset?.drawer === 'true' && !!state.gift);
        if (this.hidden) { this.ui.innerHTML = ''; return; }
      }
      const ready = this.config.ready && this.cart && !this.busy;
      const giftSection = state.gift
        ? `<p class="tps-christmas-gift-note">${esc(!state.giftEligible && this.mode === 'cart' ? s.gift_ineligible : state.gift.final_line_price === 0 ? s.gift_present : s.gift_pending)}</p>${this.mode === 'builder' && state.gift.properties?._tps_christmas_gift === '1' ? `<button type="button" class="tps-christmas-text-button" data-action="remove"${this.busy ? ' disabled' : ''}>${esc(s.remove)}</button>` : ''}`
        : this.giftPicker();
      const chosenSets = this.selections.slice(0, this.count).filter(Boolean);
      const canAdd = ready && (this.mode === 'builder' && this.count === 2 || state.gift || this.gift) && (this.mode === 'builder' ? chosenSets.length === this.count : state.giftEligible);
      let html = '';
      if (this.mode === 'product') {
        html = state.count >= 2 ? `<p>${esc(s.gift_ineligible)}</p>` : `${giftSection}${this.giftId ? `${!this.config.ready ? `<p class="tps-christmas-inline-selected">${esc(s.inline_soon)}</p>` : ''}<button type="button" class="tps-christmas-text-button" data-action="clear-gift" data-focus="clear-gift">${esc(s.inline_clear)}</button>` : ''}`;
      } else if (this.mode === 'builder') {
        const amounts = this.builderAmounts(chosenSets);
        const setsComplete = chosenSets.length === this.count;
        const showSummary = setsComplete && !this.editingSet;
        const heading = this.offer === 'one' ? s.one_step : this.offer === 'two' ? s.two_step : this.offer === 'mini' ? s.offer_mini : s.corner;
        const intro = this.offer === 'one' ? s.one_step_copy : this.offer === 'two' ? s.two_step_copy : '';
        const stageHeader = showSummary && ['one', 'two'].includes(this.offer) ? '' : `<header><h2>${esc(heading)}</h2>${intro ? `<p>${esc(intro)}</p>` : ''}</header>`;
        const opening = `${this.offerList()}${this.offer ? `<section class="tps-christmas-offer-panel" data-offer-panel tabindex="-1" aria-label="${esc(heading)}">${stageHeader}` : ''}`;
        html = !this.offer ? opening : this.offer === 'corner' ? `${opening}${this.cornerBundle()}</section>` : this.offer === 'mini' ? `${opening}${this.miniBundle()}</section>` : `${opening}<div class="tps-christmas-build-grid"><section class="tps-christmas-stage tps-christmas-stage--sets" tabindex="-1" aria-label="${esc(s.stage_sets)}">${showSummary ? this.selectedSets() : this.selectionSlots() + this.setGrid()}</section>${showSummary ? `
        <div class="tps-christmas-sidebar${this.count === 2 ? ' tps-christmas-sidebar--sets-only' : ''}">${this.count === 1 ? `<section id="ChristmasGift" tabindex="-1" class="tps-christmas-stage tps-christmas-stage--gift" aria-label="${esc(s.gift)}"><header class="tps-christmas-stage__header"><div><h3>${esc(s.builder_gift_title)}</h3><p>${esc(s.gift_copy)}</p></div></header>${giftSection}</section>` : ''}
        <section class="tps-christmas-stage tps-christmas-summary" tabindex="-1" aria-label="${esc(s.stage_review)}"><header class="tps-christmas-stage__header"><h3>${esc(s.builder_summary_title)}</h3></header>
        ${this.count === 2 && chosenSets.length < 2 ? `<p class="tps-christmas-pending" role="status">${esc(s.second_pending)}</p>` : ''}
        <dl><div><dt>${esc(s.bundle_subtotal || s.subtotal)}</dt><dd>${esc(this.money(amounts.subtotal))}</dd></div>${amounts.saving ? `<div class="tps-christmas-summary__savings"><dt>${esc(s.bundle_saving || s.saving)}</dt><dd>-${esc(this.money(amounts.saving))}</dd></div>` : ''}<div class="tps-christmas-total"><dt>${esc(s.bundle_price || s.total)}</dt><dd>${esc(this.money(amounts.total))}</dd></div></dl>
        <button type="button" class="btn btn--primary tps-christmas-button" data-action="add"${canAdd ? '' : ' disabled'}>${esc(this.busy ? s.adding : this.config.ready ? s.add : s.soon)}</button></section></div>` : ''}</div></section>`;
      } else {
        html = `${state.gift ? '' : `<h3>${esc(s.cart_heading)}</h3><p class="tps-christmas-cart-intro">${esc(s.cart_copy)}</p>`}${giftSection}
        ${!state.gift && state.count ? `<button type="button" class="btn tps-christmas-button" data-action="add"${canAdd ? '' : ' disabled'}>${esc(this.busy ? s.adding : this.config.ready ? s.gift_add : s.soon)}</button>` : ''}`;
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
        const data = new FormData(this.form);
        const countsForSaving = this.config.sets.some((choice) => choice.variants.some((variant) => variant.id === Number(data.get('id'))));
        const items = ChristmasSelector.productItems(data, this.gift, !!this.state.gift, this.state.count, countsForSaving);
        if (!(this.config.giftQualifiers || this.config.sets).some((choice) => choice.variants.some((variant) => variant.id === items[0].id))) throw new Error();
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
      if (this.mode === 'mat-bundle') return this.addMatBundle();
      if (this.mode === 'builder' && this.offer === 'mini') return this.addMiniBundle();
      if (this.mode === 'builder' && this.offer === 'corner') {
        const { variant } = this.cornerSelection();
        if (this.config.ready && variant?.available) return this.addPaidItems([{ id: variant.id, quantity: 1 }]);
        return;
      }
      if (this.mode === 'builder' && !this.offer) return;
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
        if ((this.mode === 'cart' && !state.giftEligible) || (this.mode === 'builder' && variants.length !== this.count) || variants.some((variant) => !variant?.available) || (this.count !== 2 && !state.gift && !this.gift)) throw new Error();
        if (this.mode === 'cart' && state.gift) { this.message = this.config.strings.existing_gift; return; }
        const savingIds = new Set(this.config.sets.flatMap((product) => product.variants.map((variant) => variant.id)));
        const savingCount = state.count + variants.filter((variant) => savingIds.has(variant.id)).length;
        const items = ChristmasSelector.items(variants, this.count === 2 || savingCount >= 2 ? null : this.gift, !!state.gift);
        const added = await fetch(`${this.root}cart/add.js`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ items }) });
        if (!added.ok) throw new Error();
        this.message = this.config.strings.added;
        document.dispatchEvent(new CustomEvent('on:cart:change', { bubbles: true }));
        if (document.querySelector('cart-drawer')) document.dispatchEvent(new CustomEvent('dispatch:cart-drawer:open', { detail: { opener: this } }));
        else location.assign(this.config.cartUrl);
      } catch (_) { this.message = this.config.strings.error; }
      finally { ChristmasSelector.mutating = false; this.busy = false; if (this.isConnected) this.render(); }
    }
    async addMiniBundle() {
      if (this.busy || ChristmasSelector.mutating || !this.cart) return;
      const selected = this.miniChoices().map((choices, index) => choices.find(({ variant }) => String(variant.id) === this.miniIds[index]));
      if (!selected.every(Boolean)) return;
      return this.addPaidItems(selected.map(({ variant }) => ({ id: variant.id, quantity: 1 })));
    }
    async addPaidItems(items, validateCart) {
      if (this.busy || ChristmasSelector.mutating || !this.cart) return;
      this.busy = true; ChristmasSelector.mutating = true; this.message = ''; this.render();
      try {
        const response = await fetch(`${this.root}cart.js`);
        if (!response.ok) throw new Error();
        this.cart = await response.json();
        if (this.cart.currency !== 'AUD' || (validateCart && !validateCart(this.cart))) throw new Error();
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
