import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { fileUrl, uploadImage, useEntry, useSaveEntry } from '../../shared/api/entries';
import { KINDS, LEVELS, PARTS_OF_SPEECH, type Entry, type EntryInput, type Example, type Kind, type Level } from '../../shared/api/types';
import { guessKind } from '../../shared/importText';
import { errorText } from '../../shared/errorText';
import { Segmented } from '../../shared/ui/Segmented';
import { CloseIcon, ImageIcon, LevelIcon, NoteIcon, PlusIcon, TagIcon } from '../../shared/ui/icons';
import './dictionary.css';

type Draft = EntryInput & { tagText: string };

const empty = (): Draft => ({
  kind: 'word', text_en: '', translations: [], transcription: '', part_of_speech: '', examples: [{ en: '', uk: '' }],
  notes: '', level: null, image_id: null, tags: [], tagText: '',
});

const fromEntry = (e: Entry): Draft => ({
  kind: e.kind, text_en: e.text_en, translations: e.translations, transcription: e.transcription, part_of_speech: e.part_of_speech,
  examples: e.examples.length ? e.examples : [{ en: '', uk: '' }], notes: e.notes, level: e.level, image_id: e.image_id,
  tags: e.tags, tagText: e.tags.join(', '),
});

// Translations as removable chips; Enter, comma or leaving the field adds what was typed.
function TranslationsInput({ value, onChange, pending, setPending }: {
  value: string[]; onChange: (v: string[]) => void; pending: string; setPending: (s: string) => void;
}) {
  const { t } = useTranslation();
  const commit = () => {
    const parts = pending.split(/[,;]/).map((s) => s.trim()).filter((s) => s && !value.includes(s));
    if (parts.length) onChange([...value, ...parts]);
    setPending('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); }
    else if (e.key === 'Backspace' && !pending && value.length) onChange(value.slice(0, -1));
  };
  return (
    <div className="chip-input">
      {value.map((v) => (
        <span key={v} className="value-chip">{v}
          <button type="button" aria-label={t('form.remove', { text: v })} onClick={() => onChange(value.filter((x) => x !== v))}><CloseIcon size={14} /></button>
        </span>
      ))}
      <input id="translations" value={pending} onChange={(e) => setPending(e.target.value)} onKeyDown={onKey} onBlur={commit}
        placeholder={value.length ? t('form.more_translation') : t('form.translation_placeholder')} enterKeyHint="enter" />
    </div>
  );
}

export function EntryFormPage() {
  const { id } = useParams();
  const editing = !!id;
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const existing = useEntry(id);
  const save = useSaveEntry();
  const [d, setD] = useState<Draft>(empty);
  const [kindTouched, setKindTouched] = useState(editing);
  const [pending, setPending] = useState('');
  const [open, setOpen] = useState({ tags: false, picture: false, level: false, notes: false });
  const [savedMsg, setSavedMsg] = useState('');
  const [localError, setLocalError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const enRef = useRef<HTMLInputElement>(null);
  const loaded = useRef(false);

  useEffect(() => {
    if (existing.data && !loaded.current) {
      loaded.current = true;
      const draft = fromEntry(existing.data);
      setD(draft);
      setOpen({ tags: draft.tags.length > 0, picture: !!draft.image_id, level: !!draft.level, notes: !!draft.notes });
    }
  }, [existing.data]);

  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const setExample = (i: number, patch: Partial<Example>) => set({ examples: d.examples.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  const submit = (more: boolean) => (ev?: FormEvent) => {
    ev?.preventDefault();
    setLocalError('');
    const extra = pending.split(/[,;]/).map((s) => s.trim()).filter((s) => s && !d.translations.includes(s));
    const translations = [...d.translations, ...extra];
    setPending('');
    if (!d.text_en.trim()) { enRef.current?.focus(); return; }
    if (!translations.length) { setLocalError(t('form.need_translation')); document.getElementById('translations')?.focus(); return; }
    const { tagText, ...rest } = d;
    const input: EntryInput = {
      ...rest, text_en: d.text_en.trim(), translations,
      examples: d.examples.map((x) => ({ en: x.en.trim(), uk: x.uk.trim() })).filter((x) => x.en),
      tags: tagText.split(',').map((s) => s.trim()).filter(Boolean),
    };
    save.mutate({ id, input }, {
      onSuccess: (e) => {
        if (more) {
          setD({ ...empty(), kind: d.kind, tags: input.tags, tagText });
          setKindTouched(false);
          setSavedMsg(t('form.saved_more', { text: e.text_en }));
          enRef.current?.focus();
        } else navigate(`/dictionary/${e.id}`, { replace: true });
      },
    });
  };

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true); setUploadError('');
    try { set({ image_id: (await uploadImage(file)).id }); }
    catch (e) { setUploadError(errorText(e, t, i18n.language)); }
    finally { setUploading(false); }
  };

  if (editing && existing.isError) return <div className="page narrow"><p className="error">{t('word.not_found')}</p></div>;
  if (editing && !loaded.current && !existing.data) return <div className="page narrow"><p className="muted">{t('common.loading')}</p></div>;

  return (
    <div className="page narrow entry-form">
      <div className="bar">
        <button type="button" className="icon-btn" aria-label={t('form.close')} onClick={() => navigate(-1)}><CloseIcon /></button>
        <h1>{editing ? t('form.edit_title') : t('form.new_title')}</h1>
      </div>

      <form onSubmit={submit(false)} noValidate>
        <div className="card">
          <div className="field">
            <span>{t('form.type')}</span>
            <Segmented full label={t('form.type')} value={d.kind} onChange={(kind: Kind) => { set({ kind }); setKindTouched(true); }}
              options={KINDS.map((k) => ({ value: k, label: t(`kinds_short.${k}`) }))} />
          </div>
          <label className="field big">
            <span>{t('form.english')}</span>
            <input ref={enRef} value={d.text_en} required maxLength={200} autoFocus={!editing} autoCapitalize="none" autoCorrect="off" spellCheck={false} lang="en"
              onChange={(e) => set({ text_en: e.target.value, ...(kindTouched ? {} : { kind: guessKind(e.target.value) }) })} />
          </label>
          <div className="field">
            <label htmlFor="translations">{t('form.translations')} <span className="hint">· {t('form.translations_hint')}</span></label>
            <TranslationsInput value={d.translations} onChange={(translations) => { set({ translations }); setLocalError(''); }} pending={pending} setPending={setPending} />
          </div>
          <div className="grid-2">
            <label className="field">
              <span>{t('form.transcription')}</span>
              <input value={d.transcription} maxLength={100} placeholder="/ˈaʊtkʌm/" onChange={(e) => set({ transcription: e.target.value })} />
            </label>
            <label className="field">
              <span>{t('form.pos')}</span>
              <select value={d.part_of_speech} onChange={(e) => set({ part_of_speech: e.target.value })}>
                <option value="">{t('form.pos_none')}</option>
                {PARTS_OF_SPEECH.map((p) => <option key={p} value={p}>{t(`pos.${p}`)}</option>)}
              </select>
            </label>
          </div>

          {d.examples.map((x, i) => (
            <div key={i} className="example-edit">
              <div className="example-head">{t('form.example')}{d.examples.length > 1 ? ` ${i + 1}` : ''}</div>
              {d.examples.length > 1 && (
                <button type="button" className="icon-btn remove" aria-label={t('form.remove', { text: t('form.example') })}
                  onClick={() => set({ examples: d.examples.filter((_, j) => j !== i) })}><CloseIcon size={16} /></button>
              )}
              <label className="field"><span className="sr-only">{t('form.example_en')}</span>
                <input value={x.en} lang="en" placeholder={t('form.example_en')} maxLength={500} onChange={(e) => setExample(i, { en: e.target.value })} /></label>
              <label className="field"><span className="sr-only">{t('form.example_uk')}</span>
                <input value={x.uk} placeholder={t('form.example_uk')} maxLength={500} onChange={(e) => setExample(i, { uk: e.target.value })} /></label>
            </div>
          ))}

          <div className="more-row">
            {d.examples.length < 10 && <button type="button" className="more-btn" onClick={() => set({ examples: [...d.examples, { en: '', uk: '' }] })}><PlusIcon size={16} />{t('form.add_example')}</button>}
            {!open.tags && <button type="button" className="more-btn" onClick={() => setOpen({ ...open, tags: true })}><TagIcon size={16} />{t('form.tags')}</button>}
            {!open.picture && <button type="button" className="more-btn" onClick={() => setOpen({ ...open, picture: true })}><ImageIcon size={16} />{t('form.picture')}</button>}
            {!open.level && <button type="button" className="more-btn" onClick={() => setOpen({ ...open, level: true })}><LevelIcon size={16} />{t('form.level')}</button>}
            {!open.notes && <button type="button" className="more-btn" onClick={() => setOpen({ ...open, notes: true })}><NoteIcon size={16} />{t('form.notes')}</button>}
          </div>

          {open.tags && (
            <label className="field">
              <span>{t('form.tags')} <span className="hint">· {t('form.tags_hint')}</span></span>
              <input value={d.tagText} placeholder="work, travel" onChange={(e) => set({ tagText: e.target.value })} />
            </label>
          )}
          {open.picture && (
            <div className="field">
              <span>{t('form.picture')}</span>
              <div className="picture-edit">
                {d.image_id && <img src={fileUrl(d.image_id)} alt="" />}
                {!navigator.onLine && <span className="muted small">{t('sync.picture_offline')}</span>}
                <label className="btn file-btn" aria-disabled={!navigator.onLine}>
                  <ImageIcon size={18} />{uploading ? t('form.uploading') : t('form.picture_choose')}
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={!navigator.onLine} onChange={(e) => void pickImage(e.target.files?.[0])} />
                </label>
                {d.image_id && <button type="button" className="btn" onClick={() => set({ image_id: null })}>{t('form.picture_remove')}</button>}
              </div>
              {uploadError && <p className="error small">{uploadError}</p>}
            </div>
          )}
          {open.level && (
            <label className="field">
              <span>{t('form.level')}</span>
              <select value={d.level ?? ''} onChange={(e) => set({ level: (e.target.value || null) as Level | null })}>
                <option value="">{t('form.level_none')}</option>
                {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
          )}
          {open.notes && (
            <label className="field">
              <span>{t('form.notes')}</span>
              <textarea rows={3} maxLength={2000} value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
            </label>
          )}
        </div>

        {savedMsg && !save.isPending && <p className="ok" role="status">{savedMsg}</p>}
        {localError && <p className="error" role="alert">{localError}</p>}
        {save.isError && <p className="error" role="alert">{errorText(save.error, t, i18n.language)}</p>}

        <div className="form-footer sticky">
          {!editing && <button type="button" className="btn" disabled={save.isPending || uploading} onClick={() => submit(true)()}>{t('form.save_more')}</button>}
          <button type="submit" className="btn primary" disabled={save.isPending || uploading}>{t('form.save')}</button>
        </div>
      </form>
    </div>
  );
}
