/* Reads the files the user picks (JSON or ZIP), entirely in the browser. */
globalThis.TL = globalThis.TL || {};

(function (TL) {
  'use strict';

  const MAX_TEXT_BYTES = 500 * 1024 * 1024; // browsers cannot hold larger strings

  /* An error whose message is written for the user. */
  class LoadError extends Error {
    constructor(title, detail, settings) {
      super(title);
      this.detail = detail;
      this.settings = settings || null;
    }
  }

  const baseName = (path) => path.split('/').pop();

  async function startsWithZipMagic(file) {
    const b = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    return b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5);
  }

  /* Expands the selection into { name, read() } sources. */
  async function listSources(files) {
    const sources = [];
    const ignored = [];
    for (const file of files) {
      if (await startsWithZipMagic(file)) {
        let zip;
        try {
          zip = await JSZip.loadAsync(await file.arrayBuffer());
        } catch (error) {
          throw new LoadError(`Could not open ${file.name}`,
            /encrypt/i.test(error.message)
              ? 'The ZIP is password-protected. Extract it first, then choose the JSON file inside.'
              : 'The ZIP looks damaged or incomplete. Try downloading or copying it again.');
        }
        const entries = Object.values(zip.files)
          .filter((e) => !e.dir && !e.name.startsWith('__MACOSX/') && !baseName(e.name).startsWith('.'));
        if (!entries.length) ignored.push(`${file.name} (empty ZIP)`);
        for (const entry of entries) {
          if (/\.json$/i.test(entry.name)) sources.push({ name: entry.name, read: () => entry.async('string') });
          else ignored.push(entry.name);
        }
      } else if (/\.json$/i.test(file.name) || file.type === 'application/json') {
        if (file.size > MAX_TEXT_BYTES) {
          throw new LoadError(`${file.name} is too large for the browser`,
            'Files over 500 MB cannot be read in one piece. Export a shorter period, or use the monthly files.');
        }
        sources.push({ name: file.name, read: () => file.text() });
      } else {
        ignored.push(file.name);
      }
    }
    return { sources, ignored };
  }

  /* Loads all files into one timeline. Throws LoadError when nothing is usable. */
  async function load(files, onProgress) {
    const { sources, ignored } = await listSources(files);
    if (!sources.length) {
      throw new LoadError('No JSON file found',
        `Choose a Timeline export ending in .json, or a ZIP containing one. Found: ${summarise(ignored)}.`);
    }

    const collector = new TL.parser.Collector();
    const used = [];
    const invalid = [];
    const unsupported = [...ignored];
    let settings = null;
    let isSample = false;

    for (let i = 0; i < sources.length; i++) {
      const { name, read } = sources[i];
      onProgress(`Reading ${baseName(name)} (${i + 1} of ${sources.length})…`);
      await new Promise((resolve) => setTimeout(resolve)); // let the message paint

      let json;
      try {
        json = JSON.parse((await read()).replace(/^\uFEFF/, ''));
      } catch {
        invalid.push(name);
        continue;
      }
      const format = collector.add(json);
      if (format === 'settings') settings = TL.parser.readSettings(json);
      else if (format === 'unknown') unsupported.push(name);
      else {
        used.push(name);
        if (json.fictionalSample === true) isSample = true;
      }
    }

    onProgress('Building your timeline…');
    await new Promise((resolve) => setTimeout(resolve));
    const timeline = collector.finish();

    if (!timeline.visits.length && !timeline.journeys.length) {
      throw explainNothingFound({ used, invalid, unsupported, settings });
    }
    return { ...timeline, files: used, problems: [...invalid, ...unsupported], isSample };
  }

  function summarise(names) {
    if (!names.length) return 'nothing readable';
    const shown = names.slice(0, 3).map(baseName).join(', ');
    return names.length > 3 ? `${shown} and ${names.length - 3} more` : shown;
  }

  function explainNothingFound({ used, invalid, unsupported, settings }) {
    if (used.length) {
      return new LoadError('This Timeline export is empty',
        `${summarise(used)} has the right format but no visits, journeys or usable location points.`);
    }
    if (invalid.length) {
      return new LoadError('That file is not valid JSON',
        `${summarise(invalid)} could not be read. It may be cut off; try exporting or copying it again.`);
    }
    if (settings) {
      return new LoadError('This export has settings, but no locations',
        'Settings.json only lists your Timeline preferences. Google now keeps visits and routes on your phone, ' +
        'so Takeout leaves them out. Export the data from the phone itself using the steps below.', settings);
    }
    return new LoadError('Unrecognised file',
      `${summarise(unsupported)} is JSON, but not a Google Timeline format this app knows.`);
  }

  TL.loader = { load, LoadError };
})(globalThis.TL);
