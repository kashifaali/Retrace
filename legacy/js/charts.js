/* Dashboard tiles and charts, built from plain HTML elements. */
globalThis.TL = globalThis.TL || {};

(function (TL) {
  'use strict';
  const U = TL.utils;
  const { el } = U;

  function tiles(container, s) {
    const tile = (label, value, note) => el('div', { class: 'tile' },
      el('dt', {}, label),
      el('dd', {}, el('span', { class: 'value' }, value), note && el('span', { class: 'note' }, note)));
    container.replaceChildren(
      tile('Visits', s.visitCount.toLocaleString()),
      tile('Different places', s.placeCount.toLocaleString()),
      tile('Journeys', s.journeyCount.toLocaleString()),
      tile('Distance', U.fmtDistance(s.distance)),
      tile('Time travelling', U.fmtDuration(s.travelTime)),
      tile('Days with data', s.dayCount.toLocaleString(), `of ${s.dayTotal.toLocaleString()}`));
  }

  /* A round axis maximum: 1, 2 or 5 times a power of ten. */
  function niceMax(value) {
    const power = 10 ** Math.floor(Math.log10(value));
    return [1, 2, 5, 10].map((n) => n * power).find((n) => n >= value);
  }

  function table(caption, headings, rows) {
    return el('details', { class: 'table-view' },
      el('summary', {}, 'View as table'),
      el('div', { class: 'table-scroll' }, el('table', {},
        el('caption', {}, caption),
        el('thead', {}, el('tr', {}, headings.map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, rows.map(([first, ...rest]) =>
          el('tr', {}, el('th', { scope: 'row' }, first), rest.map((c) => el('td', {}, c))))))));
  }

  function distanceChart(container, buckets, onPick) {
    const max = Math.max(...buckets.map((b) => b.distance));
    if (!(max > 0)) {
      container.replaceChildren(el('p', { class: 'empty-note' }, 'No distances in this period.'));
      return;
    }
    const top = niceMax(max);
    const daily = buckets[0].unit === 'day';
    const label = (b) => (daily ? U.fmtDay(b.key) : U.fmtMonth(b.key));
    const short = (b) => (daily ? U.fmtShortDay(b.key) : U.fmtShortMonth(b.key));
    const tip = el('div', { class: 'chart-tip', hidden: true });

    const bars = buckets.map((b) => {
      const slot = el('div', { class: 'bar-slot' }, el('div', { class: 'bar' }));
      slot.firstChild.style.height = (b.distance / top) * 100 + '%';
      if (b.distance > 0) slot.classList.add('has-data');
      slot.addEventListener('pointerenter', () => {
        tip.replaceChildren(el('strong', {}, U.fmtDistance(b.distance)), el('span', {}, label(b)));
        tip.hidden = false;
        const plot = slot.parentElement;
        const half = tip.offsetWidth / 2;
        const centre = slot.offsetLeft + slot.offsetWidth / 2;
        tip.style.left = Math.min(Math.max(centre, half), plot.offsetWidth - half) + 'px';
      });
      slot.addEventListener('pointerleave', () => { tip.hidden = true; });
      slot.addEventListener('click', () => { if (b.distance > 0) onPick(b); });
      return slot;
    });

    const middle = buckets[Math.floor((buckets.length - 1) / 2)];
    container.replaceChildren(
      // The table below is the accessible equivalent of the drawing.
      el('div', { class: 'bar-chart', 'aria-hidden': 'true' },
        el('div', { class: 'y-axis' }, [top, top / 2, 0].map((v) => el('span', {}, v ? U.fmtDistance(v) : '0'))),
        el('div', { class: 'plot' }, tip, bars),
        el('div', { class: 'x-axis' },
          el('span', {}, short(buckets[0])),
          buckets.length > 4 && el('span', {}, short(middle)),
          buckets.length > 1 && el('span', {}, short(buckets[buckets.length - 1])))),
      table('Distance travelled', [daily ? 'Day' : 'Month', 'Distance'],
        buckets.filter((b) => b.distance > 0).map((b) => [label(b), U.fmtDistance(b.distance)])));
  }

  /* rows: [{ name, value, text, note }] */
  function rankedBars(container, rows, emptyText) {
    if (!rows.length) {
      container.replaceChildren(el('p', { class: 'empty-note' }, emptyText));
      return;
    }
    const max = Math.max(...rows.map((r) => r.value)) || 1;
    container.replaceChildren(el('ol', { class: 'ranked' }, rows.map((r) => {
      const fill = el('span', { class: 'fill' });
      fill.style.width = Math.max(0.5, (r.value / max) * 100) + '%';
      return el('li', {},
        el('span', { class: 'rank-name' }, r.name), el('span', { class: 'rank-value' }, r.text),
        el('span', { class: 'track', 'aria-hidden': 'true' }, fill),
        el('span', { class: 'rank-note' }, r.note));
    })));
  }

  function modes(container, s) {
    const rows = s.modes.slice(0, 7);
    const rest = s.modes.slice(7);
    if (rest.length) {
      rows.push({
        mode: 'Other', count: rest.reduce((n, m) => n + m.count, 0),
        distance: rest.reduce((n, m) => n + m.distance, 0),
      });
    }
    rankedBars(container, rows.map((m) => ({
      name: m.mode, value: m.distance, text: U.fmtDistance(m.distance), note: U.plural(m.count, 'journey', 'journeys'),
    })), 'No journeys in this period.');
  }

  function places(container, s) {
    rankedBars(container, s.places.slice(0, 7).map((p) => ({
      name: p.name || (p.lat === null ? 'Unnamed place' : `Unnamed place at ${U.fmtCoords(p)}`),
      value: p.time, text: U.fmtDuration(p.time), note: U.plural(p.visits, 'visit'),
    })), 'No visits in this period.');
  }

  function highlights(container, s, { onDay, onItem }) {
    const card = (label, value, note, onclick) => el('li', {},
      el('button', { type: 'button', class: 'highlight', onclick },
        el('span', {}, label), el('strong', {}, value), el('span', {}, note)));
    const cards = [];
    if (s.furthestDay) {
      cards.push(card('Most distance in a day', U.fmtDistance(s.furthestDay.distance), U.fmtDay(s.furthestDay.day), () => onDay(s.furthestDay.day)));
    }
    if (s.longestJourney) {
      const j = s.longestJourney;
      cards.push(card('Longest journey', U.fmtDistance(j.distance), `${j.mode}, ${U.fmtDay(j.startDay)}`, () => onItem(j)));
    }
    if (s.longestStay) {
      const v = s.longestStay;
      cards.push(card('Longest stay', U.fmtDuration(v.end.ms - v.start.ms),
        `${TL.parser.placeName(v)}, ${U.fmtDay(v.startDay)}`, () => onItem(v)));
    }
    container.replaceChildren(...cards);
  }

  TL.charts = { tiles, distanceChart, modes, places, highlights, niceMax };
})(globalThis.TL);
