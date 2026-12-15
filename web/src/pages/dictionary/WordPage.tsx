import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { fileUrl, useDeleteEntry, useEntry } from '../../shared/api/entries';
import { useSettings } from '../../app/settings';
import { useSyncState } from '../../shared/local/hooks';
import { confirmDialog } from '../../shared/ui/confirm';
import { canSpeak, speak } from '../../shared/speech';
import { shortDate } from '../../shared/dates';
import { LEARNED_STABILITY } from '../../shared/practice/fsrs';
import { relative } from '../../shared/practice/format';
import { errorText } from '../../shared/errorText';
import type { VoiceAccent } from '../../shared/settings/model';
import { BackIcon, EditIcon, SpeakerIcon, TrashIcon } from '../../shared/ui/icons';
import './dictionary.css';

export function WordPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const entry = useEntry(id);
  const del = useDeleteEntry();
  const e = entry.data;
  const problem = useSyncState().problems.get(id ?? '');
  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/dictionary'));

  if (entry.isError) {
    return (
      <div className="page narrow">
        <div className="bar"><button type="button" className="icon-btn" aria-label={t('word.back')} onClick={back}><BackIcon /></button></div>
        <div className="empty"><h2>{t('word.not_found')}</h2><Link to="/dictionary" className="btn">{t('dict.title')}</Link></div>
      </div>
    );
  }
  if (!e) return <div className="page narrow"><p className="muted">{t('common.loading')}</p></div>;

  const remove = async () => {
    if (!(await confirmDialog(t('word.delete_confirm', { text: e.text_en }), { ok: t('word.delete'), danger: true }))) return;
    del.mutate(e.id, { onSuccess: () => navigate('/dictionary', { replace: true }) });
  };
  const say = (accent: VoiceAccent) => speak(e.text_en, accent, settings.audio.rate);
  const accents: VoiceAccent[] = settings.audio.accent === 'en-GB' ? ['en-GB', 'en-US'] : ['en-US', 'en-GB'];

  return (
    <div className="page narrow word">
      <div className="bar">
        <button type="button" className="icon-btn" aria-label={t('word.back')} onClick={back}><BackIcon /></button>
        <span className="spacer" />
        <Link to={`/dictionary/${e.id}/edit`} className="icon-btn" aria-label={t('word.edit')} title={t('word.edit')}><EditIcon /></Link>
        <button type="button" className="icon-btn danger" aria-label={t('word.delete')} title={t('word.delete')} onClick={() => void remove()} disabled={del.isPending}><TrashIcon /></button>
      </div>
      {del.isError && <p className="error">{errorText(del.error, t, i18n.language)}</p>}
      {problem && <p className="problem-box" role="alert">{t('sync.problem', { message: problem })}</p>}

      <div className="word-badges">
        <span className="kind-badge">{t(`kinds.${e.kind}`)}</span>
        {e.part_of_speech && <span className="kind-badge">{t(`pos.${e.part_of_speech}`, { defaultValue: e.part_of_speech })}</span>}
        {e.level && <span className="meta-badge">{e.level}</span>}
      </div>
      <h1 className="word-title">{e.text_en}</h1>
      <div className="word-speak">
        {e.transcription && <span className="transcription">{e.transcription}</span>}
        {canSpeak() && accents.map((a) => (
          <button key={a} type="button" className="speak-btn" onClick={() => say(a)} aria-label={t('word.listen', { accent: a === 'en-GB' ? 'UK' : 'US' })}>
            <SpeakerIcon size={18} />{a === 'en-GB' ? 'UK' : 'US'}
          </button>
        ))}
      </div>

      <div className="pills">{e.translations.map((tr) => <span key={tr} className="pill">{tr}</span>)}</div>

      {e.image_id && <img className="word-image" src={fileUrl(e.image_id)} alt={t('word.picture')} />}

      {e.examples.length > 0 && (
        <section className="card">
          <h2 className="card-label">{t('word.examples')}</h2>
          {e.examples.map((x, i) => (
            <div key={i} className="example">
              <p className="ex-en">{x.en}</p>
              {x.uk && <p className="ex-uk">{x.uk}</p>}
            </div>
          ))}
        </section>
      )}

      <section className="card">
        <h2 className="card-label">{t('word.progress')}</h2>
        {(['en_uk', 'uk_en'] as const).map((dir) => {
          const pr = e.progress.find((x) => x.direction === dir);
          const part = pr ? Math.min(1, pr.stability / LEARNED_STABILITY) : 0;
          const learned = pr?.state === 'review' && pr.stability >= LEARNED_STABILITY;
          return (
            <div key={dir} className="progress-line">
              <span>{dir === 'en_uk' ? 'EN → UA' : 'UA → EN'}</span>
              <div className="bar-track"><div className={`bar-fill${learned ? ' done' : ''}`} style={{ width: `${Math.max(pr ? 4 : 0, part * 100)}%` }} /></div>
              <span className={`muted small${learned ? ' st-learned' : ''}`}>
                {!pr ? t('word.not_trained') : learned ? t('word.learned') : t('word.due', { when: relative(new Date(pr.due), i18n.language) })}
              </span>
            </div>
          );
        })}
      </section>

      {e.notes && <p className="note-box">{e.notes}</p>}

      <div className="word-foot">
        {e.tags.map((tg) => <Link key={tg} to={`/dictionary?tag=${encodeURIComponent(tg)}`} className="tag-pill">#{tg}</Link>)}
        <span className="muted small">{t('word.added', { date: shortDate(e.created_at, i18n.language) })}</span>
      </div>
    </div>
  );
}
