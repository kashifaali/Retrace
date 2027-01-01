/* The chronological list of visits and journeys. */
globalThis.TL = globalThis.TL || {};

(function (TL) {
  'use strict';
  const U = TL.utils;
  const { el } = U;
  const DAYS_PER_BATCH = 30; // long histories are added to the page in batches

  const QUALITY_TEXT = {
    recorded: (j) => `Recorded, ${U.plural(j.pointCount, 'point')}`,
    inferred: () => 'Path inferred by Google',
    approx: () => 'Approximation: start and end only',
    none: () => 'No route location in export',
  };

  class TimelineList {
    constructor(container, { onSelect, onPlayDay }) {
      this.container = container;
      this.onSelect = onSelect;
      this.onPlayDay = onPlayDay;
      this.nodes = new Map();
      this.observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) this.renderMore();
      }, { root: container, rootMargin: '400px' });
    }

    show(items, from) {
      this.days = new Map();
      for (const item of items) {
        const day = item.startDay < from ? from : item.startDay;
        if (!this.days.has(day)) this.days.set(day, []);
        this.days.get(day).push(item);
      }
      this.dayOf = new Map([...this.days].flatMap(([day, list]) => list.map((i) => [i.id, day])));
      this.pending = [...this.days.keys()].sort();
      this.nodes.clear();
      this.activeNode = null;
      this.observer.disconnect();
      this.more = el('button', { class: 'text-button more', type: 'button', onclick: () => this.renderMore() }, 'Show more days');
      this.container.replaceChildren(this.more);
      this.container.scrollTop = 0;
      this.renderMore();
      this.observer.observe(this.more);
    }

    renderMore() {
      for (const day of this.pending.splice(0, DAYS_PER_BATCH)) this.more.before(this.renderDay(day));
      this.more.hidden = !this.pending.length;
    }

    renderDay(day) {
      return el('section', { class: 'day' },
        el('header', { class: 'day-head' },
          el('h3', {}, U.fmtDay(day)),
          el('button', {
            class: 'text-button', type: 'button', 'aria-label': `Play ${U.fmtDay(day)}`,
            onclick: () => this.onPlayDay(day),
          }, 'Play day')),
        el('ol', {}, this.days.get(day).map((item) => el('li', {}, this.renderItem(item)))));
    }

    renderItem(item) {
      const button = el('button', {
        type: 'button',
        class: `entry ${item.kind} ${item.kind === 'journey' ? 'q-' + item.quality : ''} ${item.nested ? 'nested' : ''}`,
        onclick: () => this.onSelect(item),
      },
      el('span', { class: 'entry-time' },
        el('time', {}, U.fmtTime(item.start)),
        el('time', {}, this.endTime(item))),
      el('span', { class: 'entry-rail', 'aria-hidden': 'true' }),
      item.kind === 'visit' ? this.visitBody(item) : this.journeyBody(item));
      this.nodes.set(item.id, button);
      return button;
    }

    endTime(item) {
      const days = U.daysBetween(item.startDay, U.dayKey(item.end));
      return U.fmtTime(item.end) + (days > 0 ? ` +${days}d` : '');
    }

    visitBody(v) {
      const where = v.address || (v.lat === null ? 'Location not recorded' : v.name || v.label ? null : U.fmtCoords(v));
      return el('span', { class: 'entry-body' },
        el('strong', {}, TL.parser.placeName(v)),
        where && el('span', {}, where),
        el('span', {}, U.fmtDuration(v.end.ms - v.start.ms) + (v.nested ? ', inside the previous place' : '')));
    }

    journeyBody(j) {
      const facts = [];
      if (j.distance !== null) {
        const straight = j.quality === 'approx' && j.distanceSource === 'measured';
        facts.push(U.fmtDistance(j.distance) + (straight ? ' in a straight line' : ''));
      }
      facts.push(U.fmtDuration(j.end.ms - j.start.ms));
      return el('span', { class: 'entry-body' },
        el('strong', {}, j.unclassified ? 'Unclassified movement' : j.mode),
        el('span', {}, facts.join(', ')),
        el('span', { class: 'quality' }, QUALITY_TEXT[j.quality](j)));
    }

    /* Marks the current item and scrolls only this list, never the page. */
    setActive(id) {
      if (this.activeNode) {
        this.activeNode.classList.remove('active');
        this.activeNode.removeAttribute('aria-current');
        this.activeNode = null;
      }
      if (!id || !this.dayOf.has(id)) return;
      while (!this.nodes.has(id) && this.pending.length) this.renderMore();
      const node = this.nodes.get(id);
      node.classList.add('active');
      node.setAttribute('aria-current', 'true');
      this.activeNode = node;

      const box = this.container.getBoundingClientRect();
      const rect = node.getBoundingClientRect();
      if (rect.top < box.top + 60 || rect.bottom > box.bottom - 40) {
        const distance = rect.top - box.top - box.height / 3;
        // Jump when far away or moving fast: restarted smooth scrolls never arrive.
        const hurry = Math.abs(distance) > box.height || performance.now() - (this.scrolledAt || 0) < 500;
        this.scrolledAt = performance.now();
        this.container.scrollBy({ top: distance, behavior: hurry || U.reducedMotion() ? 'auto' : 'smooth' });
      }
    }

    setProgress(fraction) {
      if (this.activeNode) this.activeNode.style.setProperty('--progress', fraction.toFixed(3));
    }
  }

  TL.TimelineList = TimelineList;
})(globalThis.TL);
