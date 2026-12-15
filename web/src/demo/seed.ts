// Sample dictionary for the demo build: realistic entries spread over the last days, some already practised.
import type { Entry, Kind, Level } from '../shared/api/types';
import type { Card, Review } from '../shared/local/store';

type Row = [en: string, uk: string[], kind: Kind, pos: string, tr: string, level: Level | null, ex: [string, string] | null, tags: string[], daysAgo: number, stab?: [number, number?]];

const ROWS: Row[] = [
  ['reluctant', ['неохочий', 'який вагається'], 'word', 'adjective', '/rɪˈlʌktənt/', 'B2', ['He was reluctant to admit his mistake.', 'Він неохоче визнав свою помилку.'], ['робота'], 12, [25, 22]],
  ['outcome', ['результат', 'наслідок'], 'word', 'noun', '/ˈaʊtkʌm/', 'B1', ['The outcome of the meeting was positive.', 'Результат зустрічі був позитивним.'], ['робота'], 12, [30, 26]],
  ['thorough', ['ретельний', 'досконалий'], 'word', 'adjective', '/ˈθʌrə/', 'B2', ['We need a thorough check.', 'Нам потрібна ретельна перевірка.'], [], 11, [9, 4]],
  ['look forward to', ['з нетерпінням чекати'], 'phrasal_verb', 'verb', '', 'B1', ['I really look forward to our trip.', 'Я дуже чекаю на нашу подорож.'], ['подорожі'], 11, [6, 2]],
  ['schedule', ['розклад', 'графік'], 'word', 'noun', '/ˈʃedjuːl/', 'A2', ['My schedule is full this week.', 'Мій графік цього тижня заповнений.'], ['робота'], 10, [0.5]],
  ['break the ice', ['розрядити атмосферу'], 'idiom', '', '', 'B2', ['He told a joke to break the ice.', 'Він пожартував, щоб розрядити атмосферу.'], [], 9, [4]],
  ['reliable', ['надійний'], 'word', 'adjective', '/rɪˈlaɪəbl/', 'B1', ['She is a reliable friend.', 'Вона надійна подруга.'], [], 9, [3, 1]],
  ['give up', ['здаватися', 'кидати'], 'phrasal_verb', 'verb', '', 'A2', ["Don't give up!", 'Не здавайся!'], [], 8, [12, 5]],
  ['meanwhile', ['тим часом'], 'word', 'adverb', '/ˈmiːnwaɪl/', 'B1', ['Meanwhile, the rain stopped.', 'Тим часом дощ ущух.'], [], 7, [0.8]],
  ['to be honest', ['чесно кажучи'], 'phrase', '', '', 'A2', ["To be honest, I don't like it.", 'Чесно кажучи, мені це не подобається.'], ['розмова'], 6, [2]],
  ['ubiquitous', ['всюдисущий', 'повсюдний'], 'word', 'adjective', '/juːˈbɪkwɪtəs/', 'C1', ['Smartphones are ubiquitous now.', 'Смартфони тепер всюди.'], ['книги'], 6],
  ['run out of', ['закінчуватися'], 'phrasal_verb', 'verb', '', 'B1', ['We ran out of milk.', 'У нас закінчилося молоко.'], [], 5, [1.5]],
  ['figure out', ['зрозуміти', 'зʼясувати'], 'phrasal_verb', 'verb', '', 'B1', ["I can't figure out this puzzle.", 'Не можу розгадати цю головоломку.'], [], 4],
  ['commute', ['дорога на роботу', 'їздити на роботу'], 'word', 'noun', '/kəˈmjuːt/', 'B1', ['My commute takes an hour.', 'Дорога на роботу займає годину.'], ['робота'], 3],
  ['a piece of cake', ['дуже легко', 'простіше простого'], 'idiom', '', '', 'B1', ['The test was a piece of cake.', 'Тест був простіше простого.'], [], 3],
  ['eventually', ['зрештою', 'врешті-решт'], 'word', 'adverb', '/ɪˈventʃuəli/', 'B1', ['Eventually, we found the hotel.', 'Зрештою ми знайшли готель.'], ['подорожі'], 2],
  ['itinerary', ['маршрут', 'план подорожі'], 'word', 'noun', '/aɪˈtɪnərəri/', 'B2', ['Here is our itinerary for Rome.', 'Ось наш план подорожі Римом.'], ['подорожі'], 1],
  ['take for granted', ['сприймати як належне'], 'phrase', '', '', 'B2', ["Don't take your health for granted.", 'Не сприймай здоровʼя як належне.'], [], 1],
  ['nevertheless', ['проте', 'все ж таки'], 'word', 'adverb', '/ˌnevəðəˈles/', 'B2', null, [], 0],
  ['get along with', ['ладнати з кимось'], 'phrasal_verb', 'verb', '', 'B1', ['I get along with my neighbours.', 'Я ладнаю з сусідами.'], ['розмова'], 0],
  ['bargain', ['вигідна покупка', 'угода'], 'word', 'noun', '/ˈbɑːɡɪn/', 'B1', ['This jacket was a real bargain.', 'Ця куртка — справжня знахідка.'], [], 0],
];

const DAY = 86_400_000;
const id = (i: number) => `d0000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;

// A small deterministic random generator: the demo looks the same on every visit.
function rng(seedValue: number) {
  let x = seedValue;
  return () => { x = (x * 1_103_515_245 + 12_345) % 2_147_483_648; return x / 2_147_483_648; };
}

// Days (ago) with no practice at all, so the streak and calendar look lived-in.
const RESTED = new Set([5, 9, 10]);
// Entries that keep going wrong (for "hardest words").
const TRICKY = new Set(['thorough', 'look forward to', 'meanwhile', 'reliable']);

export function seed(now = Date.now()): { entries: Entry[]; cards: Card[]; reviews: Review[] } {
  const entries: Entry[] = [];
  const cards: Card[] = [];
  const reviews: Review[] = [];
  const rand = rng(7);
  let n = 0;
  ROWS.forEach(([en, uk, kind, pos, tr, level, ex, tags, daysAgo, stab], i) => {
    const created = new Date(now - daysAgo * DAY - (ROWS.length - i) * 600_000).toISOString();
    entries.push({
      id: id(i), kind, text_en: en, translations: uk, transcription: tr, part_of_speech: pos, level,
      examples: ex ? [{ en: ex[0], uk: ex[1] }] : [], notes: i === 3 ? 'Після to — дієслово з -ing: look forward to seeing you.' : '',
      image_id: null, tags, status: 'new', progress: [], created_at: created, updated_at: created,
    });
    stab?.forEach((s, k) => {
      if (s === undefined) return;
      const last = now - Math.min(daysAgo, Math.max(1, Math.round(s))) * DAY;
      // half of them are due now, the rest later
      const due = i % 2 === 0 ? now - 3_600_000 : last + Math.max(1, Math.round(s)) * DAY;
      cards.push({
        entry_id: id(i), direction: k === 0 ? 'en_uk' : 'uk_en', state: 'review', stability: s, difficulty: 5 + (i % 4),
        due: new Date(due).toISOString(), last_review: new Date(last).toISOString(), reps: 2 + (i % 5), lapses: i % 3 === 0 ? 1 : 0,
        created_at: new Date(now - daysAgo * DAY).toISOString(),
      });
    });
  });
  // an answer log consistent with the cards: practice on most days since each entry was added
  ROWS.forEach(([en, , , , , , , , daysAgo, stab], i) => {
    if (!stab) return;
    for (let ago = daysAgo; ago >= 0; ago--) {
      if (RESTED.has(ago) || (ago > 0 && rand() < 0.35)) continue;
      stab.forEach((s, k) => {
        if (s === undefined || (k === 1 && ago === daysAgo)) return;
        const times = 1 + Math.floor(rand() * 2);
        for (let t = 0; t < times; t++) {
          const r = rand();
          const rating = (TRICKY.has(en) ? (r < 0.4 ? 1 : r < 0.6 ? 2 : 3) : (r < 0.1 ? 1 : r < 0.25 ? 2 : r < 0.9 ? 3 : 4)) as Review['rating'];
          const at = now - ago * DAY - (8 + Math.floor(rand() * 10)) * 3_600_000 * (ago === 0 ? 0.05 : 1);
          reviews.push({
            id: `e0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, entry_id: id(i), direction: k === 0 ? 'en_uk' : 'uk_en',
            rating, mode: (['flashcard', 'type', 'choice', 'listen', 'pairs', 'build', 'cloze'] as const)[Math.floor(rand() * 7)],
            reviewed_at: new Date(at).toISOString(), duration_ms: 3000 + Math.floor(rand() * 12_000),
          });
        }
      });
    }
  });
  return { entries, cards, reviews };
}
