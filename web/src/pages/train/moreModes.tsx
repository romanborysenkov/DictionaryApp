// Pairs, build a phrase, fill the gap.
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Settings } from '../../shared/settings/model';
import type { Rating } from '../../shared/practice/fsrs';
import { check, type Verdict } from '../../shared/practice/answer';
import { shuffle, type SessionItem } from '../../shared/practice/session';
import { buildOf, clozeOf, tokenKey } from '../../shared/practice/exercises';
import { canSpeak } from '../../shared/speech';
import { CheckIcon, CrossIcon, HintIcon } from '../../shared/ui/icons';
import { Badges, VerdictBox, ratingFor, say, useAutoplay, useKeys, type ModeProps } from './modes';

/** A shuffle that differs from the original order when it can. */
function mixed<T>(xs: T[]): T[] {
  for (let i = 0; i < 6; i++) {
    const s = shuffle(xs);
    if (xs.length < 2 || s.some((x, j) => x !== xs[j])) return s;
  }
  return [...xs].reverse();
}

// ——— Pairs: match English to Ukrainian ———
type Side = 'en' | 'uk';
export function Pairs({ items, settings, onAnswer }: { items: SessionItem[]; settings: Settings; onAnswer: (ratings: Rating[]) => void }) {
  const { t } = useTranslation();
  const label = (it: SessionItem, side: Side) => (side === 'en' ? it.entry.text_en : it.entry.translations[0]);
  const cols = useMemo(() => ({ en: mixed(items.map((_, i) => i)), uk: mixed(items.map((_, i) => i)) }), [items]);
  const [sel, setSel] = useState<{ side: Side; i: number } | null>(null);
  const [done, setDone] = useState<Record<Side, Set<number>>>({ en: new Set(), uk: new Set() });
  const [miss, setMiss] = useState<number[]>(() => items.map(() => 0));
  const [flash, setFlash] = useState<{ side: Side; i: number } | null>(null);
  const finished = done.en.size === items.length;
  const nextRef = useRef<HTMLButtonElement>(null);

  const tap = (side: Side, i: number) => {
    if (done[side].has(i) || finished) return;
    if (!sel || sel.side === side) { setSel(sel?.side === side && sel.i === i ? null : { side, i }); return; }
    // The pair is right when the labels agree (two entries may share a translation).
    const en = side === 'en' ? i : sel.i;
    const uk = side === 'uk' ? i : sel.i;
    if (en === uk || label(items[en], 'uk').toLowerCase() === label(items[uk], 'uk').toLowerCase()) {
      // keep each cell bound to one entry: a shared translation takes the matching English one's place
      const next = { en: new Set(done.en).add(en), uk: new Set(done.uk).add(uk) };
      setDone(next);
      if (settings.study.autoplay && canSpeak()) say(items[en].entry.text_en, settings);
      if (next.en.size === items.length) setTimeout(() => nextRef.current?.focus(), 0);
    } else {
      setMiss((m) => m.map((n, j) => (j === sel.i ? n + 1 : n))); // the one picked first is the one not known
      setFlash({ side, i });
      setTimeout(() => setFlash(null), 600);
    }
    setSel(null);
  };
  const ratings = (): Rating[] => miss.map((n) => (n === 0 ? 3 : n === 1 ? 2 : 1));
  useKeys((k) => { if (finished && k.key === 'Enter') onAnswer(ratings()); });

  const cell = (side: Side, i: number) => {
    const state = done[side].has(i) ? ' right' : flash?.side === side && flash.i === i ? ' wrong' : sel?.side === side && sel.i === i ? ' picked' : '';
    return (
      <button key={`${side}${i}`} type="button" className={`pair${state}`} lang={side === 'en' ? 'en' : undefined}
        aria-pressed={sel?.side === side && sel.i === i} disabled={done[side].has(i)} onClick={() => tap(side, i)}>
        {label(items[i], side)}
      </button>
    );
  };
  const mistakes = miss.reduce((a, b) => a + b, 0);

  return (
    <>
      <main className="t-main">
        <div className="muted center">{t('train.pairs_prompt')}</div>
        <div className="pairs">
          <div className="pair-col">{cols.en.map((i) => cell('en', i))}</div>
          <div className="pair-col">{cols.uk.map((i) => cell('uk', i))}</div>
        </div>
        {finished && (
          <p className={`t-result ${mistakes ? 'bad' : 'ok'}`} role="status">
            {mistakes ? t('train.pairs_mistakes', { count: mistakes }) : t('train.pairs_clean')}
          </p>
        )}
      </main>
      <div className="t-foot">
        <button ref={nextRef} type="button" className="btn primary wide big" disabled={!finished} onClick={() => onAnswer(ratings())}>{t('train.next')}</button>
      </div>
    </>
  );
}

// ——— Build: put the words in order ———
export function Build({ item, settings, onAnswer }: ModeProps) {
  const { t } = useTranslation();
  const e = item.entry;
  const task = useMemo(() => buildOf(e)!, [e]);
  const bank = useMemo(() => mixed(task.tokens.map((w, i) => ({ w, i }))), [task]);
  const [placed, setPlaced] = useState<number[]>([]); // indexes into bank
  const [hinted, setHinted] = useState(false);
  const [result, setResult] = useState<'right' | 'wrong' | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const full = task.tokens.join(' ');
  useAutoplay(full, result !== null, settings);

  const keys = task.tokens.map(tokenKey);
  const place = (b: number) => { if (!result) setPlaced((p) => (p.includes(b) ? p : [...p, b])); };
  const unplace = (b: number) => { if (!result) setPlaced((p) => p.filter((x) => x !== b)); };
  // Keep the right start, then add the next word (any tile with the same text will do).
  const hint = () => {
    let ok = 0;
    while (ok < placed.length && tokenKey(bank[placed[ok]].w) === keys[ok]) ok++;
    const kept = placed.slice(0, ok);
    const nextTile = bank.findIndex((x, b) => !kept.includes(b) && tokenKey(x.w) === keys[ok]);
    if (nextTile >= 0) setPlaced([...kept, nextTile]);
    setHinted(true);
  };
  const submit = (giveUp = false) => {
    const right = !giveUp && placed.length === keys.length && placed.every((b, j) => tokenKey(bank[b].w) === keys[j]);
    setResult(right ? 'right' : 'wrong');
    setTimeout(() => nextRef.current?.focus(), 0);
  };
  const rating: Rating = result === 'right' ? (hinted ? 2 : 3) : 1;
  useKeys((k) => {
    if (result) { if (k.key === 'Enter') onAnswer(rating); return; }
    if (k.key === 'Backspace' && placed.length) setPlaced((p) => p.slice(0, -1));
    else if (k.key === 'Enter' && placed.length === bank.length) submit();
  });

  return (
    <>
      <main className="t-main">
        <section className="t-prompt">
          <div className="muted">{task.sentence ? t('train.build_sentence') : t('train.build_phrase')}</div>
          <h1 className="t-word t-sentence">{task.prompt}</h1>
          {task.sentence && <div className="t-answer-more">{t('train.build_with', { text: e.text_en })}</div>}
          {!task.sentence && <Badges e={e} />}
        </section>
        <div className={`build-line${result ? ` ${result}` : ''}`} aria-label={t('train.your_answer')} lang="en">
          {placed.length === 0 && <span className="build-empty">{t('train.build_tap')}</span>}
          {placed.map((b) => <button key={b} type="button" className="word-tile" onClick={() => unplace(b)} disabled={!!result}>{bank[b].w}</button>)}
        </div>
        {!result && (
          <div className="build-bank" lang="en">
            {bank.map((x, b) => (
              <button key={b} type="button" className={`word-tile${placed.includes(b) ? ' used' : ''}`} disabled={placed.includes(b)} onClick={() => place(b)}>{x.w}</button>
            ))}
          </div>
        )}
        {result && (
          <section className={`verdict ${result === 'right' ? 'correct' : 'wrong'}`} role="status">
            <div className="v-head">{result === 'right' ? <CheckIcon size={20} /> : <CrossIcon size={20} />}{t(result === 'right' ? 'train.correct' : 'train.wrong')}</div>
            <div className="v-answer" lang="en">{e.examples[0] && task.sentence ? e.examples[0].en : full}</div>
            <div className="v-more">{e.text_en} — {e.translations.join(', ')}</div>
          </section>
        )}
        {!result && <div className="t-hint">{hinted && `${t('train.hint_used')} · `}<button type="button" className="link-btn" onClick={() => submit(true)}>{t('train.dont_know')}</button></div>}
      </main>
      <div className="t-foot row2">
        {!result ? (
          <>
            <button type="button" className="btn big" onClick={hint} disabled={placed.length === keys.length && placed.every((b, j) => tokenKey(bank[b].w) === keys[j])}><HintIcon size={18} />{t('train.hint')}</button>
            <button type="button" className="btn primary big grow" disabled={placed.length < bank.length} onClick={() => submit()}>{t('train.check')}</button>
          </>
        ) : (
          <button ref={nextRef} type="button" className="btn primary big grow" onClick={() => onAnswer(rating)}>{t('train.next')}</button>
        )}
      </div>
    </>
  );
}

// ——— Cloze: type the missing word in the example ———
export function Cloze({ item, settings, onAnswer }: ModeProps) {
  const { t } = useTranslation();
  const e = item.entry;
  const gap = useMemo(() => clozeOf(e)!, [e]);
  const [text, setText] = useState('');
  const [hinted, setHinted] = useState(false);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  useAutoplay(gap.before + gap.answer + gap.after, !!verdict, settings);

  const submit = (given = text) => {
    setVerdict(check(given, [gap.answer], settings.study.strictness));
    setTimeout(() => nextRef.current?.focus(), 0);
  };
  const hint = () => {
    let ok = 0;
    while (ok < text.length && text[ok].toLowerCase() === gap.answer[ok]?.toLowerCase()) ok++;
    setHinted(true);
    setText(gap.answer.slice(0, ok + 1));
  };
  const blank = verdict ? <b className={`cloze-fill ${verdict.result}`}>{gap.answer}</b> : <span className="cloze-gap" aria-label={t('train.cloze_gap')}>{' '.repeat(Math.min(14, gap.answer.length + 2))}</span>;

  return (
    <>
      <main className="t-main">
        <section className="t-prompt">
          <div className="muted">{t('train.cloze_prompt')}</div>
          <p className="cloze-text" lang="en">{gap.before}{blank}{gap.after}</p>
          {gap.hint && <p className="muted cloze-uk">{gap.hint}</p>}
          <div className="t-answer-more">{t('train.cloze_meaning', { text: e.translations[0] })}</div>
        </section>
        <form onSubmit={(ev) => { ev.preventDefault(); if (!verdict && text.trim()) submit(); }}>
          <label className="field">
            <span>{t('train.your_answer')}</span>
            <input className={`t-input${verdict ? ` ${verdict.result}` : ''}`} value={text} autoFocus readOnly={!!verdict} lang="en"
              autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off"
              aria-describedby={verdict ? 'verdict' : undefined} onChange={(ev) => setText(ev.target.value)} />
          </label>
        </form>
        {verdict && (
          <VerdictBox verdict={verdict} typed={text} accepted={[gap.answer]}>
            <div className="v-more">{e.text_en}{e.transcription ? ` ${e.transcription}` : ''} — {e.translations.join(', ')}</div>
          </VerdictBox>
        )}
        {!verdict && (
          <div className="t-hint">
            {hinted ? t('train.hint_used') : t(`train.strictness_note.${settings.study.strictness}`)} · <button type="button" className="link-btn" onClick={() => submit('')}>{t('train.dont_know')}</button>
          </div>
        )}
      </main>
      <div className="t-foot row2">
        {!verdict ? (
          <>
            <button type="button" className="btn big" onClick={hint} disabled={text.length >= gap.answer.length}><HintIcon size={18} />{t('train.hint')}</button>
            <button type="button" className="btn primary big grow" disabled={!text.trim()} onClick={() => submit()}>{t('train.check')}</button>
          </>
        ) : (
          <>
            {verdict.result !== 'correct' && text.trim() && <button type="button" className="btn big" onClick={() => onAnswer(hinted ? 2 : 3)}>{t('train.override')}</button>}
            <button ref={nextRef} type="button" className="btn primary big grow" onClick={() => onAnswer(ratingFor(verdict, hinted))}>{t('train.next')}</button>
          </>
        )}
      </div>
    </>
  );
}
