import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBulkAdd } from '../shared/api/entries';
import { parseQuickAdd } from '../shared/importText';
import { errorText } from '../shared/errorText';

// "word — translation" per line; shows what will be added before sending.
export function QuickAdd({ className = '' }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const [text, setText] = useState('');
  const add = useBulkAdd();
  const parsed = parseQuickAdd(text);
  const ok = parsed.flatMap((p) => ('error' in p ? [] : [p]));
  const bad = parsed.flatMap((p) => ('error' in p ? [p.line] : []));

  const submit = () => add.mutate(ok.map(({ text_en, translations, kind }) => ({ text_en, translations, kind })), {
    onSuccess: () => setText(''),
  });

  return (
    <section className={`card quick-add ${className}`}>
      <h2>{t('bulk.quick')}</h2>
      <label className="field">
        <span className="hint">{t('bulk.quick_hint')}</span>
        <textarea rows={4} value={text} placeholder={t('bulk.placeholder')} onChange={(e) => { setText(e.target.value); add.reset(); }} />
      </label>
      {ok.length > 0 && <p className="muted small">{t('bulk.ready', { count: ok.length })}</p>}
      {bad.length > 0 && <p className="warn small">{t('bulk.bad_lines', { lines: bad.join(', ') })}</p>}
      {add.isSuccess && add.data && (
        <p className="ok small">
          {t('bulk.done', { created: add.data.created })}
          {add.data.skipped.length > 0 && <><br />{t('bulk.skipped', { list: add.data.skipped.join(', ') })}</>}
        </p>
      )}
      {add.isError && <p className="error small">{errorText(add.error, t, i18n.language)}</p>}
      <button type="button" className="btn primary" disabled={ok.length === 0 || add.isPending} onClick={submit}>
        {t('bulk.add', { count: ok.length })}
      </button>
    </section>
  );
}
