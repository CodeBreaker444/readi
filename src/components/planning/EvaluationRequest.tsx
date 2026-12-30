'use client';
import axios from 'axios';
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useTheme } from '../useTheme';
import AreaTable from './AreaTable';
import EvaluationForm from './EvaluationForm';
import FileUpload, { PendingFile } from './FileUpload';
import MapDrawing, { MapDrawingHandle } from './MapDrawing';

interface DrawnArea {
  id: string;
  type: 'polygon' | 'circle' | 'rectangle';
  area: number;
  center: { lat: number; lng: number };
  geoJSON: any;
}

interface EvaluationFormData {
  client_id: number;
  fk_luc_procedure_id: number;
  evaluation_status: string;
  evaluation_request_date: string;
  evaluation_year: number;
  evaluation_description: string;
  evaluation_offer: string;
  evaluation_sale_manager: string;
}

function extractValidationMessage(details: unknown): string | null {
  if (!details || typeof details !== 'object') return null;
  for (const [key, value] of Object.entries(details as Record<string, any>)) {
    if (key === '_errors') continue;
    if (Array.isArray(value?._errors) && value._errors.length > 0) {
      return value._errors[0];
    }
    const nested = extractValidationMessage(value);
    if (nested) return nested;
  }
  return null;
}

const EvaluationRequest: React.FC = () => {
  const { isDark } = useTheme();
  const { t } = useTranslation();
  const [drawnAreas, setDrawnAreas] = useState<DrawnArea[]>([]);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  // Set once the evaluation exists but some files failed to upload, so a retry
  // uploads the remaining files instead of creating a duplicate evaluation.
  const [createdEvaluation, setCreatedEvaluation] = useState<{ id: number; clientId: number } | null>(null);
  const [formKey, setFormKey] = useState(0);

  const mapDrawingRef = useRef<MapDrawingHandle>(null);

  const handleAreasChange = (areas: DrawnArea[]) => setDrawnAreas(areas);

  const resetAll = () => {
    drawnAreas.forEach(area => mapDrawingRef.current?.removeArea(area.id));
    setPendingFiles([]);
    setCreatedEvaluation(null);
    setFormKey(k => k + 1);
  };

  const uploadFile = async (item: PendingFile, evaluationId: number, clientId: number) => {
    const body = new FormData();
    body.append('file', item.file as File);
    body.append('description', item.description.trim());
    body.append('version', item.version.trim());
    body.append('evaluation_id', String(evaluationId));
    body.append('client_id', String(clientId));
    const response = await axios.post('/api/evaluation/new-req/files/upload', body, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    if (!response.data?.success) throw new Error(t('planning.files.uploadFailed'));
  };

  const handleFormSubmit = async (formData: EvaluationFormData) => {
    const filesValid = pendingFiles.every(
      f => f.file && f.description.trim() && f.version.trim() !== '' && Number.isFinite(Number(f.version)),
    );
    if (!filesValid) {
      toast.error(t('planning.evaluationRequest.filesIncomplete'));
      return;
    }

    let evaluation = createdEvaluation;

    if (!evaluation) {
      if (drawnAreas.length === 0) {
        toast.error(t('planning.evaluationRequest.drawAreaError'));
        return;
      }

      try {
        const areasData = drawnAreas.map(area => ({
          type: area.type,
          area_sqm: area.area,
          center_lat: area.center.lat,
          center_lng: area.center.lng,
          geojson: area.geoJSON,
        }));

        const response = await axios.post('/api/evaluation/new-req/create', {
          data: { ...formData, areas: areasData },
        });

        const evaluationId = response.data?.evaluation_id;
        if (!evaluationId) {
          toast.error(response.data?.message || t('planning.evaluationRequest.createFailed'));
          return;
        }
        evaluation = { id: evaluationId, clientId: formData.client_id };
      } catch (error) {
        console.error('Error creating evaluation:', error);
        const serverMessage = axios.isAxiosError(error)
          ? extractValidationMessage(error.response?.data?.details) ?? error.response?.data?.error
          : undefined;
        toast.error(serverMessage ?? t('planning.evaluationRequest.createError'));
        return;
      }
    }

    const failed: PendingFile[] = [];
    for (const item of pendingFiles) {
      try {
        await uploadFile(item, evaluation.id, evaluation.clientId);
      } catch (error) {
        console.error('Error uploading file:', error);
        failed.push(item);
      }
    }

    if (failed.length > 0) {
      setCreatedEvaluation(evaluation);
      setPendingFiles(failed);
      toast.error(t('planning.evaluationRequest.uploadPartial', { count: failed.length }));
      return;
    }

    toast.success(t('planning.evaluationRequest.createSuccess'));
    resetAll();
  };

  const handleEditArea = (id: string) => mapDrawingRef.current?.editArea(id);
  const handleDeleteArea = (id: string) => mapDrawingRef.current?.removeArea(id);

  const bg = isDark ? 'bg-slate-950' : 'bg-gray-50';
  const cardBg = isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200';
  const headingColor = isDark ? 'text-gray-100' : 'text-gray-900';
  const subColor = isDark ? 'text-gray-400' : 'text-gray-500';
  const dividerColor = isDark ? 'border-slate-800' : 'border-gray-200';

  return (
    <div className={`min-h-screen ${bg} transition-colors duration-200`}>
      <div
        className={`sticky top-0 z-30 backdrop-blur-md transition-colors ${
          isDark
            ? 'bg-[#0c0f1a] border-b border-slate-800 text-slate-100'
            : 'bg-white/80 border-b border-slate-200 text-slate-900 shadow-[0_1px_3px_rgba(0,0,0,0.06)]'
        } px-6 py-4 mb-8`}
      >
        <div className="mx-auto max-w-[1800px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-1 h-6 rounded-full bg-violet-600" />
            <div>
              <h1 className={`font-semibold text-base ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
                {t('planning.evaluationRequest.pageTitle')}
              </h1>
              <p className={`text-[11px] ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                {t('planning.evaluationRequest.pageSubtitle')}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6 mx-2">
        <div className={`rounded-xl shadow-sm border ${cardBg} overflow-hidden`}>
          <div className={`px-5 py-4 border-b ${dividerColor} flex items-center gap-3`}>
            <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-blue-500/10 text-blue-500">
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 20l-5.447-2.724A2 2 0 013 15.382V5.618a2 2 0 012.553-1.894L9 5m0 15l6-3m-6 3V5m6 15l4.447 2.224A2 2 0 0021 18.382V8.618a2 2 0 00-2.553-1.894L15 8m0 12V8m0 0L9 5" />
              </svg>
            </span>
            <div>
              <h2 className={`text-base font-semibold ${headingColor}`}>{t('planning.evaluationRequest.operationalScenario')}</h2>
              <p className={`text-xs ${subColor}`}>{t('planning.evaluationRequest.drawArea')}</p>
            </div>
          </div>
          <div className="p-4">
            <MapDrawing ref={mapDrawingRef} onAreasChange={handleAreasChange} isDark={isDark} />
            <AreaTable areas={drawnAreas} onEdit={handleEditArea} onDelete={handleDeleteArea} isDark={isDark} />
          </div>
        </div>

        <div className={`rounded-xl shadow-sm border ${cardBg} overflow-hidden`}>
          <div className={`px-5 py-4 border-b ${dividerColor} flex items-center gap-3`}>
            <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-500">
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
            </span>
            <div>
              <h2 className={`text-base font-semibold ${headingColor}`}>{t('planning.evaluationRequest.formTitle')}</h2>
              <p className={`text-xs ${subColor}`}>{t('planning.evaluationRequest.formSubtitle')}</p>
            </div>
          </div>
          <div className="p-5">
            <EvaluationForm
              key={formKey}
              onSubmit={handleFormSubmit}
              isDark={isDark}
              locked={!!createdEvaluation}
              submitLabel={createdEvaluation ? t('planning.evaluationRequest.retryUpload') : undefined}
            >
              <div className={`rounded-xl border ${dividerColor} p-4`}>
                <div className="flex items-center gap-3 mb-4">
                  <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-violet-500/10 text-violet-500">
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                    </svg>
                  </span>
                  <div>
                    <h2 className={`text-base font-semibold ${headingColor}`}>{t('planning.evaluationRequest.filesTitle')}</h2>
                    <p className={`text-xs ${subColor}`}>{t('planning.evaluationRequest.filesSubtitle')}</p>
                  </div>
                </div>
                {createdEvaluation && (
                  <p className={`mb-3 rounded-lg px-3 py-2 text-xs ${isDark ? 'bg-amber-500/10 text-amber-300' : 'bg-amber-50 text-amber-700'}`}>
                    {t('planning.evaluationRequest.retryNotice')}
                  </p>
                )}
                <FileUpload items={pendingFiles} onChange={setPendingFiles} isDark={isDark} />
              </div>
            </EvaluationForm>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EvaluationRequest;