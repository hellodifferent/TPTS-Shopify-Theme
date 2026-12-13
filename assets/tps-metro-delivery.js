(() => {
  if (customElements.get('tps-metro-delivery')) return;
  class MetroDelivery extends HTMLElement {
    connectedCallback() {
      this.abort = new AbortController();
      this.querySelector('button')?.addEventListener('click', () => {
        const notice = this.closest('.section-main-product')?.querySelector('.tps-christmas-delivery--product');
        if (!notice) return;
        const details = notice.querySelector('details');
        if (details) details.open = true;
        notice.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
      }, { signal: this.abort.signal });
      this.update();
      this.timer = setInterval(() => this.update(), 60000);
    }
    disconnectedCallback() { this.abort?.abort(); clearInterval(this.timer); }
    static state(date = new Date()) {
      const parts = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
      const part = type => parts.find(item => item.type === type).value;
      const day = Number(`${part('year')}${part('month')}${part('day')}`);
      return day < 20261214 ? 'early' : day === 20261214 ? 'today' : day <= 20261217 ? 'later' : 'passed';
    }
    update() {
      const state = MetroDelivery.state();
      this.querySelectorAll('[data-metro-state]').forEach(message => { message.hidden = message.dataset.metroState !== state; });
    }
  }
  customElements.define('tps-metro-delivery', MetroDelivery);
})();
