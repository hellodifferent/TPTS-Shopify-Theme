if (!customElements.get('tps-sale-deadline')) {
  customElements.define('tps-sale-deadline', class extends HTMLElement {
    connectedCallback() {
      this.stop();
      this.output = this.querySelector('[data-sale-countdown]');
      this.deadline = Date.parse(this.dataset.end);
      if (!this.output) return;
      this.tick();
      if (!this.output.hidden) this.interval = window.setInterval(() => this.tick(), 1000);
    }

    disconnectedCallback() {
      this.stop();
    }

    stop() {
      window.clearInterval(this.interval);
      this.interval = null;
    }

    tick() {
      const remaining = this.deadline - Date.now();
      if (!Number.isFinite(remaining) || remaining <= 0) {
        this.output.hidden = true;
        this.output.textContent = '';
        this.output.removeAttribute('aria-label');
        this.stop();
        return;
      }
      const seconds = Math.ceil(remaining / 1000);
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor(seconds % 3600 / 60);
      const display = [hours, minutes, seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
      this.output.textContent = display;
      this.output.setAttribute('aria-label', this.dataset.countdownLabel.replace('__TIME__', display));
      this.output.hidden = false;
    }
  });
}
