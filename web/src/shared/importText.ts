import type { Entry, EntryInput, Kind } from './api/types';
import { KINDS, LEVELS } from './api/types';

// Quick add: one entry per line, "english — переклад, ще переклад".
// Separators between the two sides: em/en dash, " - ", tab, "=" or ":". Translations split on "," or ";".
const SIDE = /\s+[—–-]\s+|\t|\s*=\s*|\s+:\s+/;

export type ParsedLine = { line: number; text_en: string; translations: string[]; kind: Kind } | { line: number; error: 'no_separator' | 'empty_side'; raw: string };

export function guessKind(text: string): Kind {
  return /\s/.test(text.trim()) ? 'phrase' : 'word';
}

export function parseQuickAdd(text: string): ParsedLine[] {
  const out: ParsedLine[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const m = line.split(SIDE);
    if (m.length < 2) { out.push({ line: i + 1, error: 'no_separator', raw: line }); return; }
    const en = m[0].trim();
    const translations = m.slice(1).join(' ').split(/[,;]/).map((t) => t.trim()).filter(Boolean);
    if (!en || translations.length === 0) { out.push({ line: i + 1, error: 'empty_side', raw: line }); return; }
    out.push({ line: i + 1, text_en: en, translations, kind: guessKind(en) });
  });
  return out;
}

// CSV (RFC 4180: quotes, doubled quotes, newlines inside quotes). Accepts "," or ";" as the delimiter.
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export const CSV_COLUMNS = ['text_en', 'translations', 'kind', 'transcription', 'part_of_speech', 'level', 'tags', 'notes', 'example_en', 'example_uk'] as const;

const splitList = (v: string | undefined) => (v ?? '').split(/[;|]/).map((s) => s.trim()).filter(Boolean);

// With a header row the columns go by name (any order, unknown ones ignored); without one: english, translations.
export function csvToEntries(rows: string[][]): { items: Partial<EntryInput>[]; errors: number[] } {
  if (rows.length === 0) return { items: [], errors: [] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const named = header.includes('text_en');
  const col = (name: string) => (named ? header.indexOf(name) : name === 'text_en' ? 0 : name === 'translations' ? 1 : -1);
  const items: Partial<EntryInput>[] = [];
  const errors: number[] = [];
  rows.slice(named ? 1 : 0).forEach((r, i) => {
    const get = (name: string) => { const k = col(name); return k >= 0 ? (r[k] ?? '').trim() : ''; };
    const en = get('text_en');
    const translations = splitList(get('translations')).length ? splitList(get('translations')) : get('translations').split(',').map((s) => s.trim()).filter(Boolean);
    if (!en || translations.length === 0) { errors.push(i + (named ? 2 : 1)); return; }
    const kind = (KINDS as readonly string[]).includes(get('kind')) ? (get('kind') as Kind) : guessKind(en);
    const level = (LEVELS as readonly string[]).includes(get('level').toUpperCase()) ? (get('level').toUpperCase() as EntryInput['level']) : null;
    const exEn = get('example_en');
    items.push({
      text_en: en, translations, kind, level,
      transcription: get('transcription'), part_of_speech: get('part_of_speech'), notes: get('notes'),
      tags: splitList(get('tags')),
      examples: exEn ? [{ en: exEn, uk: get('example_uk') }] : [],
    });
  });
  return { items, errors };
}

const csvCell = (v: string) => (/[",\n\r;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function entriesToCsv(entries: Entry[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const e of entries) {
    lines.push([
      e.text_en, e.translations.join('; '), e.kind, e.transcription, e.part_of_speech, e.level ?? '', e.tags.join('; '), e.notes,
      e.examples[0]?.en ?? '', e.examples[0]?.uk ?? '',
    ].map(csvCell).join(','));
  }
  return '﻿' + lines.join('\r\n') + '\r\n'; // BOM so Excel reads UTF-8
}
