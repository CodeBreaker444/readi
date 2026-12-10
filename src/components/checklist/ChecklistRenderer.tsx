'use client';

import { useEffect, useRef, useState } from 'react';
import { Model } from 'survey-core';
import 'survey-core/survey-core.min.css';
import { DefaultDark, DefaultLight } from 'survey-core/themes';
import { Survey } from 'survey-react-ui';

interface ChecklistRendererProps {
  checklistJson: string | object;
  userFullname?: string;
  userEmail?: string;
  onComplete?: (survey: Model) => void;
  isDark?: boolean;
  initialData?: Record<string, unknown>;
  readOnly?: boolean;
}

export function ChecklistRenderer({
  checklistJson,
  userFullname = '',
  userEmail = '',
  onComplete,
  isDark = false,
  initialData = {},
  readOnly = false,
}: ChecklistRendererProps) {
  const [surveyModel, setSurveyModel] = useState<Model | null>(null);

  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; }, [onComplete]);

  const initialDataKey = Object.keys(initialData).length > 0 ? JSON.stringify(initialData) : '';

  useEffect(() => {
    try {
      const jsonSchema = typeof checklistJson === 'string'
        ? JSON.parse(checklistJson)
        : checklistJson;

      const survey = new Model(jsonSchema);

      survey.applyTheme(isDark ? DefaultDark : DefaultLight);

      // Prevent auto-scrolling on focus
      survey.focusFirstQuestionAutomatic = false;
      survey.scrollToTopOnChangingPage = false;

      if (userFullname) survey.setValue('user_fullname', userFullname);
      if (userEmail) survey.setValue('email', userEmail);

      if (initialDataKey) {
        survey.data = JSON.parse(initialDataKey);
      }

      if (readOnly) {
        survey.mode = 'display';
      }

      survey.onComplete.add((sender) => onCompleteRef.current?.(sender));

      setSurveyModel(survey);
    } catch (error) {
      console.error('Error rendering checklist:', error);
    }
  }, [checklistJson, userFullname, userEmail, isDark, initialDataKey, readOnly]);

  if (!surveyModel) {
    const strong = isDark ? 'bg-slate-700/70' : 'bg-gray-200';
    const soft = isDark ? 'bg-slate-800' : 'bg-gray-100';
    return (
      <div className="w-full p-2 sm:p-6 space-y-6 animate-pulse">
        <div className="space-y-3">
          <div className={`h-8 rounded-md w-3/4 ${strong}`}></div>
          <div className={`h-4 rounded-md w-1/2 ${soft}`}></div>
        </div>

        {[1, 2, 3].map((i) => (
          <div key={i} className={`p-4 sm:p-6 border rounded-lg space-y-4 ${isDark ? 'border-slate-700' : 'border-gray-100'}`}>
            <div className={`h-5 rounded w-1/3 ${strong}`}></div>
            <div className="space-y-2">
              <div className={`h-10 rounded w-full ${soft}`}></div>
            </div>
          </div>
        ))}

        <div className="flex justify-end">
          <div className={`h-10 rounded-md w-24 ${strong}`}></div>
        </div>
      </div>
    );
  }

  return (
    <div className={`w-full checklist-container overflow-x-auto ${isDark ? 'survey-dark' : ''}`}>
      <Survey model={surveyModel} />
    </div>
  );
}