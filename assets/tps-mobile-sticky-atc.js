(() => {
  if (customElements.get('tps-mobile-sticky-atc')) return;
  class MobileStickyAtc extends HTMLElement {
    connectedCallback() {
      this.section = this.closest('.section-main-product');
      if (!this.section) return;
      this.button = this.querySelector('[data-sticky-add]');
      this.label = this.querySelector('[data-sticky-label]');
      this.price = this.querySelector('[data-sticky-price]');
      this.variants = JSON.parse(this.querySelector('[data-sticky-variants]').textContent);
      this.abort = new AbortController();
      const options = { signal: this.abort.signal };
      this.schedule = () => {
        if (this.frame) return;
        this.frame = requestAnimationFrame(() => { this.frame = null; this.sync(); });
      };
      window.addEventListener('scroll', this.schedule, { ...options, passive: true });
      window.addEventListener('resize', this.schedule, options);
      this.section.addEventListener('change', this.schedule, options);
      this.section.addEventListener('input', this.schedule, options);
      document.addEventListener('on:variant:change', this.schedule, options);
      this.button.addEventListener('click', () => {
        const main = this.mainButton();
        if (main && !main.disabled) main.click();
        this.schedule();
      }, options);
      this.querySelector('[data-sticky-delivery]')?.addEventListener('click', () => {
        const notice = this.section.querySelector('.tps-christmas-delivery--product');
        if (!notice) return;
        const details = notice.querySelector('details');
        if (details) details.open = true;
        notice.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
      }, options);
      this.observer = new MutationObserver(this.schedule);
      const productForm = this.section.querySelector('product-form');
      if (productForm) this.observer.observe(productForm, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'aria-busy'] });
      this.timer = setInterval(this.schedule, 60000);
      this.sync();
    }
    disconnectedCallback() {
      this.abort?.abort();
      this.observer?.disconnect();
      clearInterval(this.timer);
      if (this.frame) cancelAnimationFrame(this.frame);
      document.documentElement.style.removeProperty('--tps-mobile-sticky-height');
    }
    mainButton() { return this.section.querySelector('product-form form.js-product-form [name="add"]'); }
    static metroState(date = new Date()) {
      const parts = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
      const part = type => parts.find(item => item.type === type).value;
      const day = Number(`${part('year')}${part('month')}${part('day')}`);
      return day <= 20261214 ? 'metroEarly' : day <= 20261217 ? 'metroLater' : 'metroPassed';
    }
    sync() {
      const main = this.mainButton();
      if (!main) { this.hidden = true; return; }
      this.button.disabled = main.disabled;
      this.button.toggleAttribute('aria-busy', main.getAttribute('aria-busy') === 'true');
      this.label.textContent = main.textContent.trim();
      const form = main.form;
      const quantity = Math.max(1, Number(form.querySelector('[name="quantity"]')?.value || 1));
      let cents = this.variants[form.querySelector('[name="id"]')?.value];
      const pack = this.section.querySelector('playtime-pack-selector');
      if (pack?.requiresCustomAdd()) cents = Number(pack.querySelector('[data-pack-size]:checked')?.dataset.packPrice);
      this.price.textContent = !main.disabled && Number.isFinite(cents) ? new Intl.NumberFormat('en-AU', { style: 'currency', currency: this.dataset.currency, currencyDisplay: 'narrowSymbol' }).format(cents * quantity / 100) : '';
      const delivery = this.querySelector('[data-sticky-delivery]');
      if (delivery) {
        const state = MobileStickyAtc.metroState();
        delivery.querySelectorAll('[data-sticky-metro]').forEach(message => { message.hidden = message.dataset.stickyMetro !== state; });
      }
      const header = document.querySelector('.pageheader--sticky');
      const top = header ? header.getBoundingClientRect().bottom : 0;
      this.hidden = !matchMedia('(max-width: 767px)').matches || main.getBoundingClientRect().bottom > top;
      if (!this.hidden) document.documentElement.style.setProperty('--tps-mobile-sticky-height', `${this.getBoundingClientRect().height}px`);
    }
  }
  customElements.define('tps-mobile-sticky-atc', MobileStickyAtc);
})();
