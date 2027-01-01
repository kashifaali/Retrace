/* Connects the modules: loading, filters, selection and playback. */
(function (TL) {
  'use strict';
  const U = TL.utils;
  const { el } = U;
  const $ = (id) => document.getElementById(id);

  // Pages opened from disk send no Referer, so OpenStreetMap answers every tile
  // with an "Access blocked" picture. Do not ask for tiles at all in that case.
  const OPENED_FROM_DISK = location.protocol === 'file:';

  const TILES_KEY = 'retrace.tiles'; // the only thing ever stored: a yes/no setting

  const state = {
    timeline: null,   // everything loaded, kept in memory only
    range: null,      // { first, last } days in the export
    month: '',        // 'YYYY-MM' or '' for all
    day: '',          // 'YYYY-MM-DD' or '' for none
    items: [],        // filtered visits + journeys, in time order
    current: null,    // id of the item under the playhead
  };
  let map = null;     // created after the first file loads

  const list = new TL.TimelineList($('timeline'), { onSelect: selectItem, onPlayDay: playDay });
  const player = new TL.Player({ onFrame: showFrame, onState: showPlayerState });

  /* ---------- Loading ---------- */

  async function openFiles(files) {
    if (!files.length) return;
    $('load-error').hidden = true;
    $('welcome').setAttribute('aria-busy', 'true');
    try {
      const timeline = await TL.loader.load([...files], (text) => { $('load-status').textContent = text; });
      startApp(timeline);
    } catch (error) {
      showLoadError(error);
    } finally {
      $('load-status').textContent = '';
      $('welcome').removeAttribute('aria-busy');
      $('file-input').value = ''; // lets the same file be chosen again
    }
  }

  function showLoadError(error) {
    const known = error instanceof TL.loader.LoadError;
    if (!known) console.error(error);
    const settings = error.settings;
    const facts = [];
    if (settings && settings.devicesWithData.length) {
      facts.push(`Devices listed as holding Timeline data: ${settings.devicesWithData.join(', ')}.`);
    }
    if (settings && settings.retentionDays) {
      facts.push(`Auto-delete is set to ${settings.retentionDays} days, so older history may already be gone. Export soon to keep what is left.`);
    }
    $('load-error').replaceChildren(
      el('strong', {}, known ? error.message : 'Something went wrong while reading that file'),
      el('p', {}, known ? error.detail : 'The file may use a layout this app does not expect, or be too large for the available memory.'),
      ...facts.map((f) => el('p', {}, f)));
    $('load-error').hidden = false;
    if (settings) $('export-help').open = true;
    showWelcome();
  }

  function showWelcome() {
    player.pause();
    $('app').hidden = true;
    $('welcome').hidden = false;
    $('go-back').hidden = !state.timeline;
  }

  function startApp(timeline) {
    state.timeline = timeline;
    state.range = TL.stats.indexDays(timeline);
    state.month = '';
    state.day = '';

    $('welcome').hidden = true;
    $('app').hidden = false;
    window.scrollTo(0, 0);
    if (!map) map = new TL.TimelineMap($('map'), { onTileError: explainTileError });
    setTiles($('tiles-consent').checked);

    const { first, last } = state.range;
    $('day').min = first;
    $('day').max = last;
    const used = new Set();
    for (const item of [...timeline.visits, ...timeline.journeys]) {
      for (const m of TL.stats.monthsBetween(item.startDay, item.endDay)) used.add(m);
    }
    $('month').replaceChildren(
      el('option', { value: '' }, 'All months'),
      ...TL.stats.monthsBetween(first, last).reverse().map((m) =>
        el('option', { value: m }, U.fmtMonth(m) + (used.has(m) ? '' : ' (no data)'))));

    $('sample-banner').hidden = !timeline.isSample;
    showFileInfo(timeline);
    refresh();
  }

  function showFileInfo({ files, skipped, problems, visits, journeys }) {
    const notes = [`Loaded ${files.length === 1 ? files[0].split('/').pop() : U.plural(files.length, 'file')}. It stays in this tab’s memory and is gone when you close or reload the page.`];
    if (skipped) notes.push(`${U.plural(skipped, 'incomplete record was', 'incomplete records were')} left out because a time or location was missing.`);
    if (problems.length) notes.push(`${U.plural(problems.length, 'file')} could not be used: ${problems.slice(0, 5).map((p) => p.split('/').pop()).join(', ')}${problems.length > 5 ? '…' : ''}.`);
    if (visits.some((v) => !v.nested) && !visits.some((v) => v.name)) {
      notes.push('This export format has no place names, only IDs and sometimes a Home or Work label, so other places show as unnamed.');
    }
    if ([...visits, ...journeys].some((i) => i.start.off === null)) {
      notes.push('Some times had no time zone, so they are shown in this computer’s time zone.');
    }
    $('file-info').replaceChildren(...notes.map((n) => el('p', {}, n)));
  }

  /* ---------- Filters ---------- */

  function currentRange() {
    const { first, last } = state.range;
    if (state.day) return [state.day, state.day];
    if (!state.month) return [first, last];
    const [year, month] = state.month.split('-').map(Number);
    const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    const monthStart = state.month + '-01';
    return [monthStart < first ? first : monthStart, monthEnd > last ? last : monthEnd];
  }

  function setDay(day) {
    state.day = day;
    if (day && state.month) state.month = day.slice(0, 7);
    refresh();
  }

  function refresh() {
    const [from, to] = currentRange();
    const selection = TL.stats.filter(state.timeline, from, to);
    const stats = TL.stats.compute(selection);
    state.items = [...selection.visits, ...selection.journeys]
      .sort((a, b) => a.start.ms - b.start.ms || a.end.ms - b.end.ms);
    state.current = null;
    const isEmpty = !state.items.length;

    $('month').value = state.month;
    $('day').value = state.day;
    $('clear-filters').hidden = !state.month && !state.day;
    $('prev-day').disabled = !nearestDay(-1);
    $('next-day').disabled = !nearestDay(1);

    const { first, last } = state.range;
    $('period').textContent = from === to ? U.fmtDay(from) : `${U.fmtDate(from)} to ${U.fmtDate(to)}`;
    $('available').textContent = `Export covers ${U.fmtDate(first)} to ${U.fmtDate(last)}`;

    TL.charts.tiles($('tiles'), stats);
    $('tiles').hidden = isEmpty;
    $('review').hidden = isEmpty;
    showEmptyState(isEmpty, from, to);

    for (const q of ['recorded', 'inferred', 'approx']) $('n-' + q).textContent = stats.quality[q].toLocaleString();
    $('inferred-key').hidden = !stats.quality.inferred;

    if (!isEmpty) {
      TL.charts.highlights($('highlights'), stats, { onDay: setDay, onItem: showItem });
      $('distance-note').textContent = stats.measuredCount
        ? `For ${U.plural(stats.measuredCount, 'journey', 'journeys')}, the export has no distance, so it is measured in straight lines between known points and may be too low.`
        : 'Distances are the figures stored in your export.';
      TL.charts.distanceChart($('distance-chart'), TL.stats.distanceBuckets(stats, from, to), pickBucket);
      TL.charts.places($('places-chart'), stats);
      TL.charts.modes($('modes-chart'), stats);
      list.show(state.items, from);
    } else {
      $('timeline').replaceChildren(el('p', { class: 'empty-note' }, 'Nothing recorded for this period.'));
    }

    buildScopes(from, to);
    setScope('all');
    map.show(selection.journeys, stats.places);
  }

  function pickBucket(bucket) {
    if (bucket.unit === 'day') setDay(bucket.key);
    else { state.month = bucket.key; state.day = ''; refresh(); }
  }

  /* The closest day with data before (-1) or after (+1) the current range. */
  function nearestDay(direction) {
    const [from, to] = currentRange();
    const all = [...state.timeline.visits, ...state.timeline.journeys];
    if (!state.day && !(state.month && !state.items.length)) {
      // No single day chosen yet: step into the range from its near end.
      const days = state.items.map((i) => i.startDay).filter((d) => d >= from && d <= to).sort();
      return direction < 0 ? days[days.length - 1] : days[0];
    }
    let best = null;
    for (const item of all) {
      if (direction < 0 && item.startDay < from) {
        const lastDay = item.kind === 'journey' ? item.startDay : item.endDay;
        const day = lastDay < from ? lastDay : U.addDays(from, -1);
        if (!best || day > best) best = day;
      }
      const ends = item.kind === 'journey' ? item.startDay : item.endDay;
      if (direction > 0 && ends > to) {
        const day = item.startDay > to ? item.startDay : U.addDays(to, 1);
        if (!best || day < best) best = day;
      }
    }
    return best;
  }

  function showEmptyState(isEmpty, from, to) {
    $('empty').hidden = !isEmpty;
    if (!isEmpty) return;
    $('empty-title').textContent = from === to
      ? `Nothing recorded on ${U.fmtDay(from)}` : `Nothing recorded in ${U.fmtMonth(from.slice(0, 7))}`;
    const jump = (day, text) => day && el('button', { type: 'button', class: 'button', onclick: () => {
      state.month = '';
      setDay(day);
    } }, `${text}: ${U.fmtDay(day)}`);
    $('empty-actions').replaceChildren(...[
      jump(nearestDay(-1), 'Previous'),
      jump(nearestDay(1), 'Next'),
    ].filter(Boolean));
  }

  /* ---------- Choosing what to play ---------- */

  function buildScopes(from, to) {
    const options = [el('option', { value: 'all' },
      from === to ? 'The whole day' : 'Everything in the selected period')];
    const days = [...new Set(state.items.map((i) => (i.startDay < from ? from : i.startDay)))].sort();
    if (from !== to && days.length) {
      options.push(el('optgroup', { label: 'One day' },
        days.map((d) => el('option', { value: 'day:' + d }, U.fmtDay(d)))));
    }
    const journeys = state.items.filter((i) => i.kind === 'journey' && i.quality !== 'none');
    if (journeys.length && journeys.length <= 200) {
      options.push(el('optgroup', { label: 'One journey' }, journeys.map(journeyOption)));
    }
    $('scope').replaceChildren(...options);
  }

  function journeyOption(j) {
    const day = state.day ? '' : U.fmtShortDay(j.startDay) + ', ';
    return el('option', { value: 'item:' + j.id },
      `${day}${U.fmtTime(j.start)} ${j.unclassified ? 'Unclassified movement' : j.mode}${j.distance ? ', ' + U.fmtDistance(j.distance) : ''}`);
  }

  function setScope(value) {
    const [type, key] = [value.split(':')[0], value.slice(value.indexOf(':') + 1)];
    const [from] = currentRange();
    let items = state.items;
    if (type === 'day') items = items.filter((i) => (i.startDay < from ? from : i.startDay) === key);
    if (type === 'item') items = items.filter((i) => i.id === key);

    // Long periods leave single journeys out of the menu; add one when picked.
    if (type === 'item' && ![...$('scope').options].some((o) => o.value === value)) {
      $('scope').append(journeyOption(items[0]));
    }
    $('scope').value = value;
    player.load(items);
  }

  /* A click in the timeline: show it on the map, and cue journeys to play. */
  function selectItem(item) {
    setScope(item.kind === 'journey' && item.quality !== 'none' ? 'item:' + item.id : 'all');
    list.setActive(item.id);
    list.setProgress(0);
    const shown = map.focus(item);
    mapMessage(shown ? '' : 'The export has no usable location for this entry, so it cannot be shown on the map.');
  }

  /* From a highlight card: bring the map into view as well. */
  function showItem(item) {
    selectItem(item);
    $('map').scrollIntoView({ block: 'center', behavior: U.reducedMotion() ? 'auto' : 'smooth' });
  }

  function playDay(day) {
    setScope(state.day ? 'all' : 'day:' + day);
    player.play();
  }

  /* ---------- Playback display ---------- */

  function showPlayerState(name) {
    const playing = name === 'playing';
    const canPlay = player.clips.length > 0;
    $('play').classList.toggle('is-playing', playing);
    $('play-label').textContent = playing ? 'Pause' : name === 'paused' ? 'Resume' : 'Play';
    $('play').disabled = !canPlay;
    $('restart').disabled = !canPlay || name === 'idle';
    $('progress').disabled = !canPlay;

    if (name === 'idle') {
      state.current = null;
      $('clock').hidden = true;
      $('progress').value = 0;
      $('progress').style.setProperty('--fill', '0%');
      $('progress').removeAttribute('aria-valuetext');
      list.setActive(null);
      if (map && map.isPlaying) { map.endPlayback(); map.isPlaying = false; }
    } else if (!map.isPlaying) {
      map.beginPlayback();
      map.isPlaying = true;
      mapMessage('');
    }
  }

  function showFrame({ clips, index, item, fraction, position, time, progress }) {
    map.drawPlayback(clips, index, position, $('follow').checked);
    if (state.current !== item.id) {
      state.current = item.id;
      list.setActive(item.id);
    }
    list.setProgress(fraction);

    // A tilde-like "about" sign marks times between two recorded moments.
    const clock = (position.exact ? '' : '≈ ') + U.fmtTime(time);
    const what = item.kind === 'visit' ? `At ${TL.parser.placeName(item)}`
      : (item.unclassified ? 'Unclassified movement' : item.mode) + (item.quality === 'approx' ? ', approximate line' : '');
    $('clock').hidden = false;
    $('clock-time').textContent = clock;
    $('clock-day').textContent = U.fmtDay(U.dayKey(time));
    $('clock-what').textContent = what;
    $('progress').value = Math.round(progress * 1000);
    $('progress').style.setProperty('--fill', progress * 100 + '%');
    $('progress').setAttribute('aria-valuetext', `${U.fmtDay(U.dayKey(time))}, ${clock}, ${what}`);
  }

  /* ---------- Map background ---------- */

  function setTiles(on) {
    if (OPENED_FROM_DISK) {
      mapMessage('No street map: this page was opened straight from disk. Run ./start.sh in the project folder to see streets.');
      return;
    }
    $('tiles-toggle').checked = on;
    $('tiles-consent').checked = on;
    try { localStorage.setItem(TILES_KEY, on ? 'on' : 'off'); } catch { /* storage may be blocked */ }
    mapMessage('');
    if (map) map.setTiles(on);
  }

  function explainTileError() {
    mapMessage('Some street map images could not be loaded. Check your connection. Your routes still work.');
  }

  function mapMessage(text) {
    $('map-message').textContent = text;
    $('map-message').hidden = !text;
  }

  /* ---------- Events ---------- */

  try {
    if (localStorage.getItem(TILES_KEY) === 'off') $('tiles-consent').checked = false;
  } catch { /* storage may be blocked */ }

  if (OPENED_FROM_DISK) {
    $('file-notice').hidden = false;
    for (const id of ['tiles-consent', 'tiles-toggle']) {
      $(id).checked = false;
      $(id).disabled = true;
    }
  }

  $('file-input').addEventListener('change', (e) => openFiles([...e.target.files]));
  $('open-another').addEventListener('click', () => { $('load-error').hidden = true; showWelcome(); });

  $('go-back').addEventListener('click', () => { $('welcome').hidden = true; $('app').hidden = false; });

  let dragDepth = 0;
  const dragging = (on) => $('dropzone').classList.toggle('over', on);
  addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; dragging(true); });
  addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dragging(false); } });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dragging(false);
    openFiles([...e.dataTransfer.files]);
  });

  $('month').addEventListener('change', (e) => { state.month = e.target.value; state.day = ''; refresh(); });
  $('day').addEventListener('change', (e) => setDay(e.target.value));
  $('prev-day').addEventListener('click', () => setDay(nearestDay(-1)));
  $('next-day').addEventListener('click', () => setDay(nearestDay(1)));
  $('clear-filters').addEventListener('click', () => { state.month = ''; state.day = ''; refresh(); });

  $('play').addEventListener('click', () => (player.state === 'playing' ? player.pause() : player.play()));
  $('restart').addEventListener('click', () => player.restart());
  $('progress').addEventListener('input', (e) => player.seek(e.target.value / 1000));
  $('speed').addEventListener('change', (e) => { player.speed = Number(e.target.value); });
  $('scope').addEventListener('change', (e) => {
    setScope(e.target.value);
    const only = player.clips.length === 1 && player.clips[0].item;
    if (only) map.focus(only);
    else map.fit();
  });
  $('tiles-toggle').addEventListener('change', (e) => setTiles(e.target.checked));
  $('tiles-consent').addEventListener('change', (e) => setTiles(e.target.checked));
})(globalThis.TL);
