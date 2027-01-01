/* Reads the files the user picks (JSON or ZIP), entirely in the browser. */
import { Collector, readSettings } from './parser.ts';
import type { SettingsInfo, Timeline } from './types.ts';
import { baseName } from './utils.ts';

const MAX_TEXT_BYTES = 500 * 1024 * 1024; // browsers cannot hold larger strings

/** An error whose message is written for the user. */
export class LoadError extends Error {
  detail: string;
  settings: SettingsInfo | null;
  constructor(title: string, detail: string, settings: SettingsInfo | null = null) {
    super(title);
    this.detail = detail;
    this.settings = settings;
  }
}

type Source = { name: string; read: () => Promise<string> };

async function isZip(file: File): Promise<boolean> {
  const b = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5);
}

async function openZip(file: File) {
  const { default: JSZip } = await import('jszip'); // only downloaded when needed
  try {
    return await JSZip.loadAsync(await file.arrayBuffer());
  } catch (error) {
    throw new LoadError(`Could not open ${file.name}`,
      /encrypt/i.test(String(error))
        ? 'The ZIP is password-protected. Extract it first, then choose the JSON file inside.'
        : 'The ZIP looks damaged or incomplete. Try downloading or copying it again.');
  }
}

/* Expands the selection into readable JSON sources. */
async function listSources(files: File[]) {
  const sources: Source[] = [];
  const ignored: string[] = [];
  for (const file of files) {
    if (await isZip(file)) {
      const entries = Object.values((await openZip(file)).files)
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

const letThePagePaint = () => new Promise((resolve) => setTimeout(resolve));

/** Loads all files into one timeline. Throws LoadError when nothing is usable. */
export async function loadTimeline(files: File[], onProgress: (message: string) => void): Promise<Timeline> {
  const { sources, ignored } = await listSources(files);
  if (!sources.length) {
    throw new LoadError('No JSON file found',
      `Choose a Timeline export ending in .json, or a ZIP containing one. Found: ${summarise(ignored)}.`);
  }

  const collector = new Collector();
  const used: string[] = [];
  const invalid: string[] = [];
  const unsupported = [...ignored];
  let settings: SettingsInfo | null = null;
  let isSample = false;

  for (const [i, { name, read }] of sources.entries()) {
    onProgress(`Reading ${baseName(name)} (${i + 1} of ${sources.length})…`);
    await letThePagePaint();

    let json: unknown;
    try {
      json = JSON.parse((await read()).replace(/^\uFEFF/, ''));
    } catch {
      invalid.push(name);
      continue;
    }
    const format = collector.add(json);
    if (format === 'settings') settings = readSettings(json);
    else if (format === 'unknown') unsupported.push(name);
    else {
      used.push(name);
      if ((json as { fictionalSample?: unknown }).fictionalSample === true) isSample = true;
    }
  }

  onProgress('Building your timeline…');
  await letThePagePaint();
  const parsed = collector.finish();
  const items = [...parsed.visits, ...parsed.journeys];
  if (!items.length) throw explainNothingFound(used, invalid, unsupported, settings);

  return {
    ...parsed,
    firstDay: items.reduce((min, i) => (i.startDay < min ? i.startDay : min), items[0].startDay),
    lastDay: items.reduce((max, i) => (i.endDay > max ? i.endDay : max), items[0].endDay),
    files: used,
    problems: [...invalid, ...unsupported],
    isSample,
  };
}

function summarise(names: string[]): string {
  if (!names.length) return 'nothing readable';
  const shown = names.slice(0, 3).map(baseName).join(', ');
  return names.length > 3 ? `${shown} and ${names.length - 3} more` : shown;
}

function explainNothingFound(used: string[], invalid: string[], unsupported: string[], settings: SettingsInfo | null) {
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
