import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useBulkAdd } from '../../shared/api/entries';
import type { EntryInput } from '../../shared/api/types';
import { allEntries, derive } from '../../shared/local/store';
import { csvToEntries, entriesToCsv, parseCsv } from '../../shared/importText';
import { errorText } from '../../shared/errorText';
import { BackIcon, DownloadIcon, UploadIcon } from '../../shared/ui/icons';
import { QuickAdd } from '../QuickAdd';
import './dictionary.css';

const CHUNK = 2000; // the server takes at most this many per request

function CsvSection() {
  const { t, i18n } = useTranslation();
  const add = useBulkAdd();
  const [file, setFile] = useState<{ name: string; items: Partial<EntryInput>[]; errors: number[] } | null>(null);
  const [result, setResult] = useState<{ created: number; skipped: string[] } | null>(null);
  const [exportError, setExportError] = useState('');

  const read = async (f: File | undefined) => {
    if (!f) return;
    setResult(null); add.reset();
    const parsed = csvToEntries(parseCsv((await f.text()).replace(/^﻿/, '')));
    setFile({ name: f.name, ...parsed });
  };

  const importAll = async () => {
    if (!file) return;
    const total = { created: 0, skipped: [] as string[] };
    for (let i = 0; i < file.items.length; i += CHUNK) {
      try {
        const r = await add.mutateAsync(file.items.slice(i, i + CHUNK));
        total.created += r.created; total.skipped.push(...r.skipped);
      } catch { break; }
    }
    setResult(total);
    setFile(null);
  };

  const exportAll = async () => {
    setExportError('');
    try {
      const items = [...allEntries().values()].map(derive).sort((a, b) => a.created_at.localeCompare(b.created_at));
      const blob = new Blob([entriesToCsv(items)], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `dictionary-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) { setExportError(errorText(e, t, i18n.language)); }
  };

  return (
    <section className="card">
      <h2>{t('bulk.csv')}</h2>
      <p className="muted small">{t('bulk.csv_hint')}</p>
      <div className="more-row">
        <label className="btn file-btn"><UploadIcon size={18} />{t('bulk.csv_choose')}
          <input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <button type="button" className="btn" onClick={() => void exportAll()}><DownloadIcon size={18} />{t('bulk.export')}</button>
      </div>
      {file && (
        <>
          <p className="small"><b>{file.name}</b> · {t('bulk.csv_found', { count: file.items.length })}</p>
          {file.errors.length > 0 && <p className="warn small">{t('bulk.csv_errors', { lines: file.errors.slice(0, 20).join(', ') + (file.errors.length > 20 ? '…' : '') })}</p>}
          {file.items.length > 0 && (
            <>
              <div className="list preview">
                {file.items.slice(0, 50).map((it, i) => (
                  <div key={i} className="row"><div className="main"><div className="title">{it.text_en}</div><div className="sub">{it.translations?.join(', ')}</div></div></div>
                ))}
              </div>
              <div><button type="button" className="btn primary" disabled={add.isPending} onClick={() => void importAll()}>{t('bulk.add', { count: file.items.length })}</button></div>
            </>
          )}
        </>
      )}
      {result && (
        <p className="ok small">{t('bulk.done', { created: result.created })}
          {result.skipped.length > 0 && <><br />{t('bulk.skipped', { list: result.skipped.slice(0, 30).join(', ') + (result.skipped.length > 30 ? '…' : '') })}</>}
        </p>
      )}
      {add.isError && <p className="error small">{errorText(add.error, t, i18n.language)}</p>}
      {exportError && <p className="error small">{exportError}</p>}
    </section>
  );
}

export function BulkPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="page narrow bulk">
      <div className="bar">
        <button type="button" className="icon-btn" aria-label={t('word.back')} onClick={() => navigate(-1)}><BackIcon /></button>
        <h1>{t('bulk.title')}</h1>
      </div>
      <QuickAdd />
      <CsvSection />
    </div>
  );
}
