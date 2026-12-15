export type Me = {
  id: string;
  email: string;
  display_name: string;
  has_password: boolean;
  created_at: string;
  google: { linked: boolean; email: string | null };
};

export type AuthConfig = { signup_open: boolean; google_client_id: string | null };

export const KINDS = ['word', 'phrase', 'phrasal_verb', 'idiom'] as const;
export type Kind = (typeof KINDS)[number];
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type Level = (typeof LEVELS)[number];
export const PARTS_OF_SPEECH = ['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection', 'other'] as const;
export type Status = 'new' | 'learning' | 'learned';

export type Example = { en: string; uk: string };
export type Direction = 'en_uk' | 'uk_en';
export const DIRECTIONS: Direction[] = ['en_uk', 'uk_en'];
// Learning state of one direction of an entry (absent until first practised).
export type Progress = { direction: Direction; state: 'learning' | 'review' | 'relearning'; stability: number; reps: number; lapses: number; due: string };

export type Entry = {
  id: string;
  kind: Kind;
  text_en: string;
  translations: string[];
  transcription: string;
  part_of_speech: string;
  examples: Example[];
  notes: string;
  level: Level | null;
  image_id: string | null;
  tags: string[];
  status: Status;
  progress: Progress[];
  created_at: string;
  updated_at: string;
};

// What the client sends to create or replace an entry.
export type EntryInput = Omit<Entry, 'status' | 'progress' | 'created_at' | 'updated_at' | 'id'> & { id?: string };

export type EntryList = {
  items: Entry[];
  total: number;
  counts: Record<'all' | Kind, number>;
  statuses: Record<Status, number>;
  tags: string[];
};

export type BulkResult = { created: number; skipped: string[] };
