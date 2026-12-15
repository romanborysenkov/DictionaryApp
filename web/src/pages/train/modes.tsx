import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Entry } from '../../shared/api/types';
import type { Card } from '../../shared/api/practice';
import type { Settings } from '../../shared/settings/model';
import type { Rating } from '../../shared/practice/fsrs';
import { preview } from '../../shared/practice/fsrs';
import { check, diff, type Verdict } from '../../shared/practice/answer';
import { distractors, shuffle, type SessionItem } from '../../shared/practice/session';
import { formatIn } from '../../shared/practice/format';
import { canSpeak, speak } from '../../shared/speech';
import { CheckIcon, CrossIcon, HintIcon, SlowIcon, SpeakerIcon } from '../../shared/ui/icons';

export type ModeProps = {
  item: SessionItem;
  card: Card | undefined;
  entries: Entry[];
  settings: Settings;
  onAnswer: (rating: Rating) => void;
};

export const say = (text: string, s: Settings, slow = false) => speak(text, s.audio.accent, slow ? 'slow' : s.audio.rate);

// Speak the English text once when the card appears, if the user wants that.
export function useAutoplay(text: string, when: boolean, s: Settings) {
  useEffect(() => {
    if (when && s.study.autoplay && canSpeak()) say(text, s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, when]);
}

function SpeakButton({ text, s, big }: { text: string; s: Settings; big?: boolean }) {
  const { t } = useTranslation();
  if (!canSpeak()) return null;
  return (
    <button type="button" className={`speak-round${big ? ' big' : ''}`} aria-label={t('train.listen_again')} onClick={() => say(text, s)}>
      <SpeakerIcon size={big ? 40 : 20} />
    </button>
  );
}

export function Badges({ e }: { e: Entry }) {
  const { t } = useTranslation();
  const pos = e.part_of_speech ? t(`pos.${e.part_of_speech}`, { defaultValue: e.part_of_speech }) : '';
  const kind = e.kind !== 'word' ? t(`kinds.${e.kind}`) : '';
  if (!pos && !kind) return null;
  return <div className="t-badges">{kind && <span className="kind-badge">{kind}</span>}{pos && <span className="kind-badge">{pos}</span>}</div>;
}

// The English side: text, transcription, pronunciation.
function EnglishSide({ e, s }: { e: Entry; s: Settings }) {
  return (
    <>
      <Badges e={e} />
      <h1 className="t-word" lang="en">{e.text_en}</h1>
      {(e.transcription || canSpeak()) && <div className="t-sound">{e.transcription}<SpeakButton text={e.text_en} s={s} /></div>}
    </>
  );
}

function Example({ e, highlight = true }: { e: Entry; highlight?: boolean }) {
  const x = e.examples[0];
  if (!x) return null;
  const parts = highlight ? x.en.split(new RegExp(`(${e.text_en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'i')) : [x.en];
  return (
    <p className="t-example">
      <span lang="en">{parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p))}</span>
      {x.uk && <><br /><span className="muted">{x.uk}</span></>}
    </p>
  );
}

const RATING_CLASS = { 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' } as const;

export function useKeys(handler: (e: KeyboardEvent) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
      ref.current(e);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
}

// ——— Flashcard: recall, reveal, rate yourself ———
export function Flashcard({ item, card, settings, onAnswer }: ModeProps) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const e = item.entry;
  const enFirst = item.direction === 'en_uk';
  useAutoplay(e.text_en, enFirst || shown, settings);
  const opts = useMemo(() => { const now = new Date(); return preview(card, now).map((p) => ({ ...p, label: formatIn(p.due.getTime() - now.getTime(), t) })); }, [card, t]);
  useKeys((k) => {
    if (!shown && (k.key === ' ' || k.key === 'Enter')) { k.preventDefault(); setShown(true); }
    else if (shown && ['1', '2', '3', '4'].includes(k.key)) onAnswer(Number(k.key) as Rating);
  });

  return (
    <>
      <main className="t-main">
        <section className="t-card">
          {item.isNew && <span className="t-new">{t('train.new_badge')}</span>}
          {enFirst ? <EnglishSide e={e} s={settings} /> : <h1 className="t-word">{e.translations.join(', ')}</h1>}
          {shown && (
            <>
              <div className="t-divider" />
              {enFirst ? (
                <>
                  <div className="t-answer">{e.translations[0]}</div>
                  {e.translations.length > 1 && <div className="t-answer-more">{e.translations.slice(1).join(', ')}</div>}
                </>
              ) : <EnglishSide e={e} s={settings} />}
              <Example e={e} />
              {e.notes && <p className="note-box t-note">{e.notes}</p>}
            </>
          )}
        </section>
        {shown && <div className="t-hint">{t('train.how_easy')}</div>}
      </main>
      <div className="t-foot">
        {shown ? (
          <div className="t-grades" role="group" aria-label={t('train.rate_group')}>
            {opts.map((o) => (
              <button key={o.rating} type="button" className={`grade ${RATING_CLASS[o.rating]}`} onClick={() => onAnswer(o.rating)}>
                <span className="g-label">{t(`train.ratings.${o.rating}`)}</span>
                <span className="g-when">{o.label}</span>
              </button>
            ))}
          </div>
        ) : (
          <button type="button" className="btn primary wide big" autoFocus onClick={() => setShown(true)}>{t('train.show')}</button>
        )}
      </div>
    </>
  );
}

// Shown after a typed answer is checked.
export function VerdictBox({ verdict, typed, accepted, children }: { verdict: Verdict; typed: string; accepted: string[]; children?: ReactNode }) {
  const { t } = useTranslation();
  const others = accepted.filter((a) => a !== verdict.matched);
  return (
    <section className={`verdict ${verdict.result}`} id="verdict" role="status">
      <div className="v-head">
        {verdict.result === 'wrong' ? <CrossIcon size={20} /> : <CheckIcon size={20} />}
        {t(`train.${verdict.result}`)}
      </div>
      <div className="v-answer">
        {verdict.result === 'typo'
          ? diff(typed, verdict.matched).map((c, i) => (c.wrong ? <mark key={i}>{c.ch}</mark> : c.ch))
          : verdict.matched}
      </div>
      {others.length > 0 && <div className="v-more">{t('train.also', { list: others.join(', ') })}</div>}
      {children}
    </section>
  );
}

export function ratingFor(v: Verdict, hinted = false): Rating {
  const r: Rating = v.result === 'correct' ? 3 : v.result === 'typo' ? 2 : 1;
  return hinted && r > 2 ? 2 : r;
}

// ——— Type the answer ———
export function TypeAnswer({ item, settings, onAnswer }: ModeProps) {
  const { t, i18n } = useTranslation();
  const e = item.entry;
  const enFirst = item.direction === 'en_uk';
  const accepted = enFirst ? e.translations : [e.text_en];
  const [text, setText] = useState('');
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  useAutoplay(e.text_en, enFirst || !!verdict, settings);

  const submit = (given = text) => {
    const v = check(given, accepted, settings.study.strictness);
    setVerdict(v);
    if (!enFirst && canSpeak() && settings.study.autoplay) say(e.text_en, settings);
    setTimeout(() => nextRef.current?.focus(), 0);
  };

  return (
    <>
      <main className="t-main">
        <section className="t-prompt">
          <div className="muted">{enFirst ? t('train.ask_uk') : t('train.ask_en')}</div>
          {enFirst ? <EnglishSide e={e} s={settings} /> : (
            <>
              <h1 className="t-word">{e.translations[0]}</h1>
              {e.translations.length > 1 && <div className="t-answer-more">{e.translations.slice(1).join(', ')}</div>}
              <Badges e={e} />
            </>
          )}
        </section>
        <form onSubmit={(ev) => { ev.preventDefault(); if (!verdict && text.trim()) submit(); }}>
          <label className="field">
            <span>{t('train.your_answer')}</span>
            <input className={`t-input${verdict ? ` ${verdict.result}` : ''}`} value={text} autoFocus readOnly={!!verdict}
              autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" lang={enFirst ? i18n.language : 'en'}
              aria-describedby={verdict ? 'verdict' : undefined} onChange={(ev) => setText(ev.target.value)} />
          </label>
        </form>
        {verdict && (
          <VerdictBox verdict={verdict} typed={text} accepted={accepted}>
            {!enFirst && e.transcription && <div className="v-more">{e.transcription}</div>}
            <Example e={e} />
          </VerdictBox>
        )}
        {!verdict && <div className="t-hint">{t(`train.strictness_note.${settings.study.strictness}`)}</div>}
      </main>
      <div className="t-foot row2">
        {!verdict ? (
          <>
            <button type="button" className="btn big" onClick={() => submit('')}>{t('train.dont_know')}</button>
            <button type="button" className="btn primary big grow" disabled={!text.trim()} onClick={() => submit()}>{t('train.check')}</button>
          </>
        ) : (
          <>
            {verdict.result !== 'correct' && text.trim() && <button type="button" className="btn big" onClick={() => onAnswer(3)}>{t('train.override')}</button>}
            <button ref={nextRef} type="button" className="btn primary big grow" onClick={() => onAnswer(ratingFor(verdict))}>{t('train.next')}</button>
          </>
        )}
      </div>
    </>
  );
}

// ——— Multiple choice ———
export function Choice({ item, entries, settings, onAnswer }: ModeProps) {
  const { t } = useTranslation();
  const e = item.entry;
  const enFirst = item.direction === 'en_uk';
  const right = enFirst ? e.translations[0] : e.text_en;
  const options = useMemo(() => shuffle([right, ...distractors(e, entries, item.direction)]), [e, entries, item.direction, right]);
  const [picked, setPicked] = useState<number | null>(null);
  const correct = picked !== null && options[picked] === right;
  useAutoplay(e.text_en, enFirst || picked !== null, settings);
  const nextRef = useRef<HTMLButtonElement>(null);
  const pick = (i: number) => { if (picked === null) { setPicked(i); setTimeout(() => nextRef.current?.focus(), 0); } };
  useKeys((k) => {
    const n = Number(k.key);
    if (picked === null && n >= 1 && n <= options.length) pick(n - 1);
    else if (picked !== null && k.key === 'Enter') onAnswer(correct ? 3 : 1);
  });

  return (
    <>
      <main className="t-main">
        <section className="t-prompt">
          <div className="muted">{enFirst ? t('train.choose') : t('train.choose_en')}</div>
          {enFirst ? <EnglishSide e={e} s={settings} /> : <><h1 className="t-word">{e.translations.join(', ')}</h1><Badges e={e} /></>}
          {enFirst && <Example e={{ ...e, examples: e.examples.map((x) => ({ ...x, uk: '' })) }} />}
        </section>
        <div className="options">
          {options.map((o, i) => {
            const state = picked === null ? '' : o === right ? ' right' : i === picked ? ' wrong' : ' dim';
            return (
              <button key={o + i} type="button" className={`option${state}`} onClick={() => pick(i)} aria-pressed={picked === i} disabled={picked !== null && o !== right && i !== picked}>
                <span className="o-key">{i + 1}</span><span className="o-text" lang={enFirst ? undefined : 'en'}>{o}</span>
              </button>
            );
          })}
        </div>
        {picked !== null && <p className={`t-result ${correct ? 'ok' : 'bad'}`} role="status">{correct ? t('train.choice_right') : t('train.choice_wrong')}</p>}
      </main>
      <div className="t-foot">
        <button ref={nextRef} type="button" className="btn primary wide big" disabled={picked === null} onClick={() => onAnswer(correct ? 3 : 1)}>{t('train.next')}</button>
      </div>
    </>
  );
}

// ——— Listening: hear the English, type it ———
export function Listen({ item, settings, onAnswer }: ModeProps) {
  const { t } = useTranslation();
  const e = item.entry;
  const [text, setText] = useState('');
  const [hints, setHints] = useState(0);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (canSpeak()) { const id = setTimeout(() => say(e.text_en, settings), 250); return () => clearTimeout(id); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.id]);
  const letters = e.text_en.replace(/[^\p{L}]/gu, '').length;

  const hint = () => {
    const n = Math.min(e.text_en.length, hints + 1);
    setHints(n);
    setText(e.text_en.slice(0, n));
  };
  const submit = (given = text) => {
    setVerdict(check(given, [e.text_en], settings.study.strictness));
    setTimeout(() => nextRef.current?.focus(), 0);
  };

  return (
    <>
      <main className="t-main center">
        <div className="muted">{t('train.listen_prompt')}</div>
        <div className="listen-rings"><div><SpeakButton text={e.text_en} s={settings} big /></div></div>
        <div className="more-row center">
          <button type="button" className="more-btn" onClick={() => say(e.text_en, settings, true)}><SlowIcon size={18} />{t('train.slower')}</button>
          <button type="button" className="more-btn" onClick={hint} disabled={!!verdict || hints >= e.text_en.length}><HintIcon size={18} />{t('train.hint')}</button>
        </div>
        <form className="wide-form" onSubmit={(ev) => { ev.preventDefault(); if (!verdict && text.trim()) submit(); }}>
          <label className="field">
            <span className="sr-only">{t('train.your_answer')}</span>
            <input className={`t-input center${verdict ? ` ${verdict.result}` : ''}`} value={text} autoFocus readOnly={!!verdict} lang="en"
              autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" onChange={(ev) => setText(ev.target.value)} />
          </label>
        </form>
        <div className="muted small">{t('train.letters', { count: letters })} · {settings.audio.accent === 'en-GB' ? t('settings2.accent_gb') : t('settings2.accent_us')}</div>
        {verdict && (
          <VerdictBox verdict={verdict} typed={text} accepted={[e.text_en]}>
            <div className="v-more">{e.translations.join(', ')}{e.transcription ? ` · ${e.transcription}` : ''}</div>
          </VerdictBox>
        )}
      </main>
      <div className="t-foot row2">
        {!verdict ? (
          <>
            <button type="button" className="btn big" onClick={() => submit('')}>{t('train.dont_know')}</button>
            <button type="button" className="btn primary big grow" disabled={!text.trim()} onClick={() => submit()}>{t('train.check')}</button>
          </>
        ) : (
          <>
            {verdict.result !== 'correct' && text.trim() && <button type="button" className="btn big" onClick={() => onAnswer(hints > 0 ? 2 : 3)}>{t('train.override')}</button>}
            <button ref={nextRef} type="button" className="btn primary big grow" onClick={() => onAnswer(ratingFor(verdict, hints > 0))}>{t('train.next')}</button>
          </>
        )}
      </div>
    </>
  );
}
