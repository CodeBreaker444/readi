'use client';
import { FileText, Plus, X } from 'lucide-react';
import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';

export interface PendingFile {
  key: number;
  file: File | null;
  description: string;
  version: string;
}

interface FileUploadProps {
  items: PendingFile[];
  onChange: (items: PendingFile[]) => void;
  isDark?: boolean;
  disabled?: boolean;
}

/**
 * Collects files locally. Nothing is uploaded here — the parent uploads them
 * when the evaluation form is submitted.
 */
const FileUpload: React.FC<FileUploadProps> = ({ items, onChange, isDark = false, disabled = false }) => {
  const { t } = useTranslation();
  const nextKey = useRef(1);

  const addRow = () => {
    onChange([...items, { key: nextKey.current++, file: null, description: '', version: '1.0' }]);
  };

  const updateRow = (key: number, patch: Partial<PendingFile>) => {
    onChange(items.map(item => (item.key === key ? { ...item, ...patch } : item)));
  };

  const removeRow = (key: number) => {
    onChange(items.filter(item => item.key !== key));
  };

  const inputClass = `w-full px-3 py-2 rounded-lg border text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
    isDark
      ? 'bg-slate-950 border-slate-700 text-gray-100 placeholder:text-slate-400'
      : 'bg-white border-gray-300 text-gray-900 placeholder:text-gray-400'
  } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`;

  const labelClass = `block text-xs font-semibold uppercase tracking-wider mb-1.5 ${
    isDark ? 'text-gray-400' : 'text-gray-500'
  }`;

  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <div
          key={item.key}
          className={`rounded-lg border p-3 ${isDark ? 'border-slate-800 bg-slate-950/50' : 'border-gray-200 bg-gray-50'}`}
        >
          <div className="grid grid-cols-1 md:grid-cols-[1fr_6rem_1fr_auto] gap-3 items-end">
            <div>
              <label htmlFor={`file-description-${item.key}`} className={labelClass}>
                {t('planning.files.description')}
              </label>
              <input
                type="text"
                id={`file-description-${item.key}`}
                value={item.description}
                onChange={e => updateRow(item.key, { description: e.target.value })}
                onKeyDown={e => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
                className={`${inputClass} cursor-text`}
                placeholder={t('planning.files.enterDesc')}
                disabled={disabled}
              />
            </div>

            <div>
              <label htmlFor={`file-version-${item.key}`} className={labelClass}>
                {t('planning.files.version')}
              </label>
              <input
                type="text"
                id={`file-version-${item.key}`}
                value={item.version}
                onChange={e => updateRow(item.key, { version: e.target.value })}
                onKeyDown={e => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
                className={`${inputClass} cursor-text`}
                placeholder="1.0"
                disabled={disabled}
              />
            </div>

            <div>
              <label htmlFor={`file-input-${item.key}`} className={labelClass}>
                {t('planning.files.file')}
              </label>
              <input
                type="file"
                id={`file-input-${item.key}`}
                onChange={e => updateRow(item.key, { file: e.target.files?.[0] ?? null })}
                className={`${inputClass} cursor-pointer file:mr-3 file:py-1.5 file:px-2 file:rounded-md file:border-0 file:text-xs file:font-medium ${
                  isDark
                    ? 'file:bg-gray-700 file:text-gray-300 hover:file:bg-gray-600'
                    : 'file:bg-gray-100 file:text-gray-700 hover:file:bg-gray-200'
                }`}
                disabled={disabled}
              />
            </div>

            <button
              type="button"
              onClick={() => removeRow(item.key)}
              disabled={disabled}
              className={`cursor-pointer h-[38px] w-[38px] flex items-center justify-center rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                isDark ? 'text-gray-500 hover:text-red-400 hover:bg-red-500/15' : 'text-gray-400 hover:text-red-600 hover:bg-red-50'
              }`}
              title={t('planning.files.removeFile')}
              aria-label={`${t('planning.files.removeFile')} ${index + 1}`}
            >
              <X size={16} />
            </button>
          </div>

          {item.file && (
            <p className={`mt-2 text-xs flex items-center gap-1.5 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
              <FileText size={12} />
              {item.file.name} <span className="opacity-60">({(item.file.size / 1024).toFixed(2)} KB)</span>
            </p>
          )}
        </div>
      ))}

      <button
        type="button"
        onClick={addRow}
        disabled={disabled}
        className={`cursor-pointer inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
          isDark
            ? 'border-slate-700 text-violet-400 hover:bg-violet-500/10'
            : 'border-gray-300 text-violet-600 hover:bg-violet-50'
        }`}
      >
        <Plus size={15} />
        {t('planning.files.addFile')}
      </button>
    </div>
  );
};

export default FileUpload;
