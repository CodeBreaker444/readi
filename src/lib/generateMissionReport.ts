'use client';

import { Operation } from '@/app/operations/table/page';
import { formatDateTimeInTz } from '@/lib/utils';

interface PostFlightData {
  flight_duration: number | null;
  actual_end: string | null;
  distance_flown: number | null;
  battery_charge_start: number | null;
  battery_charge_end: number | null;
  incident_flag: boolean | null;
  rth_unplanned: boolean | null;
  link_loss: boolean | null;
  deviation_flag: boolean | null;
  weather_temperature: number | null;
  notes: string | null;
  fk_mission_result_type_id: number | null;
}

interface MissionResultOption {
  mission_result_id: number;
  mission_result_code: string;
  mission_result_desc: string;
}

interface LucData {
  luc_procedure_progress: Record<string, Record<string, string>> | null;
  luc_completed_at: string | null;
  procedure: {
    procedure_id: number;
    procedure_name: string;
    procedure_code: string;
    procedure_steps: {
      tasks: {
        checklist: { checklist_id: number; checklist_code: string; checklist_name: string }[];
        communication: { communication_id: number; communication_code: string; communication_name: string }[];
        assignment: { assignment_id: number; assignment_code: string; assignment_name: string }[];
      };
    } | null;
  } | null;
}

function triggerDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function fetchLogoBase64(): Promise<string | null> {
  try {
    const res = await fetch('/logo-sm.png');
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

interface MissionComponent {
  component_id: number;
  component_type: string | null;
  component_code: string | null;
  component_name: string | null;
  serial_number: string | null;
  uas_serial_number: string | null;
  gcs_serial_number: string | null;
  selected: boolean;
}

async function fetchPostFlightData(missionId: number): Promise<{ flight: PostFlightData; result_options: MissionResultOption[]; components?: MissionComponent[] } | null> {
  try {
    const res = await fetch(`/api/operation/board/post-flight?mission_id=${missionId}`);
    if (!res.ok) return null;
    const json = await res.json();
    return json.data ?? null;
  } catch {
    return null;
  }
}

async function fetchLucData(missionId: number): Promise<LucData | null> {
  try {
    const res = await fetch(`/api/operation/missions/${missionId}/luc`);
    if (!res.ok) return null;
    const data = await res.json();

    const steps = data?.procedure?.procedure_steps;
    if (steps) {
      const raw = steps.tasks;
      const groups: any[] = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
      steps.tasks = {
        checklist: groups.flatMap((t: any) => t.checklist ?? []),
        assignment: groups.flatMap((t: any) => t.assignment ?? []),
        communication: groups.flatMap((t: any) => t.communication ?? []),
      };
    }
    return data;
  } catch {
    return null;
  }
}
async function fetchChecklistJson(missionId: number, code: string): Promise<Record<string, any> | null> {
  try {
    const res = await fetch(`/api/operation/missions/${missionId}/checklist?code=${encodeURIComponent(code)}`);
    if (!res.ok) return null;
    const body = await res.json();
    const json = body.checklist_json;
    if (!json) return null;
    return typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    return null;
  }
}

function surveyText(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const pick = o.default ?? o.en ?? Object.values(o).find((x) => typeof x === 'string');
    return typeof pick === 'string' ? pick : '';
  }
  return '';
}

function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

const QUESTION_TYPE_LABEL: Record<string, string> = {
  text: 'Text',
  comment: 'Long text',
  boolean: 'Yes / No',
  radiogroup: 'Single choice',
  dropdown: 'Single choice',
  checkbox: 'Multiple choice',
  tagbox: 'Multiple choice',
  rating: 'Rating',
  ranking: 'Ranking',
  matrix: 'Matrix',
  matrixdropdown: 'Matrix',
  multipletext: 'Multiple text',
  file: 'File upload',
  signaturepad: 'Signature',
  html: 'Note',
  image: 'Image',
  imagepicker: 'Image choice',
};

interface ChecklistDetailRow {
  section: string;
  title: string;
  type: string;
  required: boolean;
  options: string;
  name: string;
  elType: string;
  choices: { value: string; text: string }[];
  boolLabels: { yes: string; no: string };
}

function choiceList(list: unknown): { value: string; text: string }[] {
  if (!Array.isArray(list)) return [];
  return list.map((c) => {
    if (c && typeof c === 'object') {
      const value = String((c as any).value ?? '');
      return { value, text: surveyText((c as any).text) || value };
    }
    return { value: String(c), text: String(c) };
  });
}

// Turns a stored SurveyJS answer into readable text for the PDF.
function formatChecklistAnswer(row: ChecklistDetailRow, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  const labelFor = (v: unknown) => row.choices.find((c) => c.value === String(v))?.text ?? String(v);

  switch (row.elType) {
    case 'boolean':
      return value === true || value === 'true' ? row.boolLabels.yes : row.boolLabels.no;
    case 'signaturepad':
      return '[signature captured]';
    case 'file':
      return Array.isArray(value)
        ? value.map((f: any) => f?.name ?? 'file').join(', ') || '—'
        : '[file]';
    case 'html':
    case 'image':
      return '';
  }
  if (Array.isArray(value)) {
    return value.map((v) => (v && typeof v === 'object' ? JSON.stringify(v) : labelFor(v))).join(', ') || '—';
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : labelFor(v)}`)
      .join('; ');
  }
  const text = labelFor(value);
  // Guard against huge base64 payloads from unexpected question types.
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
}

function describeChoices(list: unknown): string {
  if (!Array.isArray(list)) return '';
  return list
    .map((c) => (c && typeof c === 'object' ? surveyText((c as any).text) || String((c as any).value ?? '') : String(c)))
    .filter(Boolean)
    .join(', ');
}

function flattenChecklistDefinition(json: Record<string, any>): { title: string; description: string; rows: ChecklistDetailRow[] } {
  const rows: ChecklistDetailRow[] = [];

  const walk = (elements: any[] | undefined, section: string) => {
    for (const el of elements ?? []) {
      if (!el || typeof el !== 'object') continue;
      if (Array.isArray(el.elements)) {
        walk(el.elements, surveyText(el.title) || surveyText(el.name) || section);
        continue;
      }
      if (el.type === 'expression') continue;

      let options = describeChoices(el.choices);
      if (el.type === 'boolean') {
        options = `${surveyText(el.labelTrue) || 'Yes'} / ${surveyText(el.labelFalse) || 'No'}`;
      } else if (el.type === 'rating') {
        options = Array.isArray(el.rateValues) && el.rateValues.length
          ? describeChoices(el.rateValues)
          : `${el.rateMin ?? 1} – ${el.rateMax ?? 5}`;
      } else if (el.type === 'matrix' || el.type === 'matrixdropdown') {
        const r = describeChoices(el.rows);
        const c = describeChoices(el.columns);
        options = [r && `Rows: ${r}`, c && `Columns: ${c}`].filter(Boolean).join(' | ');
      }

      const isHtml = el.type === 'html';
      const title = isHtml
        ? stripHtml(surveyText(el.html))
        : surveyText(el.title) || String(el.name ?? '');
      if (!title) continue;

      rows.push({
        section,
        title,
        type: QUESTION_TYPE_LABEL[el.type] ?? String(el.type ?? ''),
        required: !!el.isRequired,
        options,
        name: String(el.name ?? ''),
        elType: String(el.type ?? ''),
        choices: choiceList(el.choices),
        boolLabels: { yes: surveyText(el.labelTrue) || 'Yes', no: surveyText(el.labelFalse) || 'No' },
      });
    }
  };

  for (const page of json.pages ?? []) {
    walk(page?.elements, surveyText(page?.title) || '');
  }
  walk(json.elements, '');

  return {
    title: surveyText(json.title),
    description: stripHtml(surveyText(json.description)),
    rows,
  };
}

// this component is used to generate report with luc proecedure details and things linked to mission
export async function generateMissionReport(
  op: Operation,
  timezone: string,
  selectedComponentIds?: number[],
): Promise<void> {
  const [{ default: jsPDF }, { default: autoTable }, logoBase64, lucData, postFlightRes] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    fetchLogoBase64(),
    op.fk_luc_procedure_id ? fetchLucData(op.pilot_mission_id) : Promise.resolve(null),
    fetchPostFlightData(op.pilot_mission_id),
  ]);
  const pf = postFlightRes?.flight ?? null;
  const resultOptions = postFlightRes?.result_options ?? [];
  const allComponents = postFlightRes?.components ?? [];
  const components = selectedComponentIds
    ? allComponents.filter((c) => selectedComponentIds.includes(c.component_id))
    : allComponents.filter((c) => c.selected);
  const drone = components.find((c) => c.component_type === 'DRONE') ?? null;
  const droneSerial = drone?.serial_number || drone?.uas_serial_number || null;
  const voNames = (op.visual_observer_ids ?? []).map((o) => o.name).filter(Boolean).join(', ');

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', compress: true });
  const pageW = doc.internal.pageSize.width;
  const pageH = doc.internal.pageSize.height;
  const marginL = 14;
  const marginR = 14;
  const contentW = pageW - marginL - marginR;

  const purple: [number, number, number] = [109, 40, 217];
  const slate800: [number, number, number] = [30, 41, 59];
  const slate500: [number, number, number] = [100, 116, 139];
  const slate300: [number, number, number] = [203, 213, 225];
  const emerald600: [number, number, number] = [5, 150, 105];
  const amber600: [number, number, number] = [217, 119, 6];
  const white: [number, number, number] = [255, 255, 255];
  const bgLight: [number, number, number] = [248, 250, 252];

  let y = 14;

  // ── Header bar ────────────────────────────────────────────────────────────
  doc.setFillColor(...purple);
  doc.rect(0, 0, pageW, 28, 'F');

  if (logoBase64) {
    doc.addImage(logoBase64, 'PNG', pageW - 26, 4, 12, 12);
  }

  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...white);
  doc.text('Mission Report', marginL, 11);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(200, 190, 255);
  doc.text(
    `Generated ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} · Readi Platform`,
    marginL,
    17,
  );

  y = 36;

  // ── Mission identity block ────────────────────────────────────────────────
  doc.setFillColor(...bgLight);
  doc.setDrawColor(...slate300);
  doc.setLineWidth(0.2);
  doc.roundedRect(marginL, y, contentW, 20, 2, 2, 'FD');

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...slate800);
  doc.text(op.mission_name, marginL + 4, y + 7);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...slate500);
  doc.text(`Code: ${op.mission_code}  ·  Status: ${op.status_name ?? '—'}`, marginL + 4, y + 13);

  if (op.mission_description) {
    doc.setFontSize(7.5);
    const descLines = doc.splitTextToSize(op.mission_description, contentW - 8);
    doc.text(descLines, marginL + 4, y + 18);
    y += descLines.length * 4;
  }

  y += 26;

  // ── Section helper ────────────────────────────────────────────────────────
  function sectionHeader(title: string) {
    if (y > pageH - 30) {
      doc.addPage();
      y = 16;
    }
    doc.setFillColor(...purple);
    doc.rect(marginL, y, 3, 5, 'F');
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...purple);
    doc.text(title.toUpperCase(), marginL + 6, y + 4);
    doc.setDrawColor(...slate300);
    doc.setLineWidth(0.15);
    doc.line(marginL + 6 + doc.getTextWidth(title.toUpperCase()) + 2, y + 2.5, pageW - marginR, y + 2.5);
    y += 9;
  }

  function infoRow(label: string, value: string, col: 0 | 1 = 0) {
    const colW = (contentW - 6) / 2;
    const x = col === 0 ? marginL : marginL + colW + 6;
    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...slate500);
    doc.text(label, x, y);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...slate800);
    const lines = doc.splitTextToSize(value || '—', colW - 2);
    doc.text(lines, x, y + 4);
    return lines.length * 4 + 6;
  }

function twoColRow(
  label1: string, val1: string,
  label2: string, val2: string,
) {
  if (!label1 && !label2) return;

  let h1 = 0;
  let h2 = 0;

  if (label1) {
    h1 = infoRow(label1, val1, 0);
  }

  if (label2) {
    h2 = infoRow(label2, val2, 1);
  }

  if (h1 > 0 || h2 > 0) {
    y += Math.max(h1, h2);
  }
}

  // ── Timeline ──────────────────────────────────────────────────────────────
  sectionHeader('Timeline');
  twoColRow(
    'Scheduled Start', formatDateTimeInTz(op.scheduled_start, timezone),
    'Actual Start', formatDateTimeInTz(op.actual_start, timezone),
  );
  twoColRow(
    'Actual End', formatDateTimeInTz(op.actual_end, timezone),
    'Flight Duration', op.flight_duration != null ? `${op.flight_duration} min` : '—',
  );
  y += 4;

  // ── Personnel & Equipment ─────────────────────────────────────────────────
  sectionHeader('Personnel & Equipment');
  twoColRow(
    'Pilot in Command', op.pilot_name || '—',
    'Drone System', op.tool_code || '—',
  );
  twoColRow(
    'Visual Observer(s)', voNames || '—',
    'Drone Serial Number', droneSerial || '—',
  );
  const hasCoords = op.location_latitude != null && op.location_longitude != null;
  twoColRow(
    'Location', op.location
      ? (op.location_pseudo_name ? `${op.location} (${op.location_pseudo_name})` : op.location)
      : (op.location_pseudo_name || '—'),
    'Coordinates (Lat, Long)', hasCoords
      ? `${Number(op.location_latitude).toFixed(6)}, ${Number(op.location_longitude).toFixed(6)}`
      : '—',
  );

  // All components used in the mission
  if (components.length > 0) {
    if (y > pageH - 30) { doc.addPage(); y = 16; }
    autoTable(doc, {
      startY: y,
      margin: { left: marginL, right: marginR },
      head: [['Type', 'Code', 'Name', 'Serial Number']],
      body: components.map((c) => [
        c.component_type || '—',
        c.component_code || '—',
        c.component_name || '—',
        c.serial_number || c.uas_serial_number || c.gcs_serial_number || '—',
      ]),
      styles: { fontSize: 8, cellPadding: 1.5, textColor: slate800 },
      headStyles: { fillColor: purple, textColor: white, fontSize: 8 },
      theme: 'grid',
    });
    y = ((doc as any).lastAutoTable?.finalY ?? y) + 2;
  }
  y += 4;

  // ── Mission Details ───────────────────────────────────────────────────────
  sectionHeader('Mission Details');
  twoColRow(
    'Client', op.client_name || '—',
    'Mission Plan', op.planning_name || '—',
  );
  twoColRow(
    'Category', op.category_name || '—',
    'Type', op.type_name || '—',
  );
  y += 4;

  if (op.is_recurrent) {
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const days = (op.recurrent_days_of_week ?? []).slice().sort((a, b) => a - b).map((d) => dayNames[d]).filter(Boolean).join(', ');
    twoColRow(
      'Recurrence', days ? `Recurrent mission (${days})` : 'Recurrent mission',
      'Recurrence End Date', op.recurrent_end_date || '—',
    );
    y += 4;
  }

  // ── Flight Results ────────────────────────────────────────────────────────
  sectionHeader('Flight Results');

  const resultName = pf?.fk_mission_result_type_id
    ? (resultOptions.find(r => r.mission_result_id === pf.fk_mission_result_type_id)?.mission_result_desc ?? '—')
    : '—';

  const distFlown = (pf?.distance_flown ?? op.distance_flown) != null
    ? `${(pf?.distance_flown ?? op.distance_flown)!.toLocaleString()} m`
    : '—';
  const flightDur = (pf?.flight_duration ?? op.flight_duration) != null
    ? `${pf?.flight_duration ?? op.flight_duration} min`
    : '—';

  twoColRow('Distance Flown', distFlown, 'Flight Duration', flightDur);
  twoColRow( 'Mission Result', resultName, '', '');
  twoColRow(
    'Battery Start', pf?.battery_charge_start != null ? `${pf.battery_charge_start}%` : '—',
    'Battery End', pf?.battery_charge_end != null ? `${pf.battery_charge_end}%` : '—',
  );
  twoColRow(
    'Weather Temp', pf?.weather_temperature != null ? `${pf.weather_temperature}°C` : '—',
    '', '',
  );

  // Boolean safety flags row
  if (pf) {
    const flags = [
      { label: 'Incident', val: pf.incident_flag },
      { label: 'RTH Unplanned', val: pf.rth_unplanned },
      { label: 'Link Loss', val: pf.link_loss },
      { label: 'Deviation', val: pf.deviation_flag },
    ];
    if (y > pageH - 30) { doc.addPage(); y = 16; }
    const colW = contentW / flags.length;
    flags.forEach(({ label, val }, i) => {
      const x = marginL + i * colW;
      doc.setFontSize(7);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...slate500);
      doc.text(label, x, y);
      const isYes = val === true;
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(isYes ? amber600[0] : emerald600[0], isYes ? amber600[1] : emerald600[1], isYes ? amber600[2] : emerald600[2]);
      doc.text(val === null ? '—' : isYes ? 'Yes' : 'No', x, y + 4);
    });
    y += 12;
  }

  // Post-flight notes (separate from pilot notes)
  if (pf?.notes) {
    if (y > pageH - 30) { doc.addPage(); y = 16; }
    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...slate500);
    doc.text('Post-Flight Notes', marginL, y);
    y += 4;
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...slate800);
    const pfNoteLines = doc.splitTextToSize(pf.notes, contentW);
    doc.text(pfNoteLines, marginL, y);
    y += pfNoteLines.length * 4 + 4;
  }

  y += 4;

  // ── Pilot Notes ───────────────────────────────────────────────────────────
  if (op.notes) {
    sectionHeader('Pilot Notes');
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...slate800);
    const noteLines = doc.splitTextToSize(op.notes, contentW);
    doc.text(noteLines, marginL, y);
    y += noteLines.length * 4 + 6;
  }

  // ── LUC Procedure ─────────────────────────────────────────────────────────
  if (lucData?.procedure) {
    const proc = lucData.procedure;
    const progress = lucData.luc_procedure_progress ?? {};
    const tasks = proc.procedure_steps?.tasks;

    sectionHeader(`LUC Procedure — ${proc.procedure_name} (${proc.procedure_code})`);

    const lucStatus = lucData.luc_completed_at ? 'COMPLETED' : 'PENDING';
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(lucStatus === 'COMPLETED' ? emerald600[0] : amber600[0], lucStatus === 'COMPLETED' ? emerald600[1] : amber600[1], lucStatus === 'COMPLETED' ? emerald600[2] : amber600[2]);
    doc.text(`Overall Status: ${lucStatus}`, marginL, y);
    if (lucData.luc_completed_at) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...slate500);
      doc.text(`Completed at: ${formatDateTimeInTz(lucData.luc_completed_at, timezone)}`, marginL + 60, y);
    }
    y += 8;

    // Checklist items table
    if (tasks?.checklist?.length) {
      const checklistRows = tasks.checklist.map((item) => [
        item.checklist_name,
        item.checklist_code,
        progress.checklist?.[item.checklist_code] === 'Y' ? 'Done' : 'Pending',
      ]);

      if (y > pageH - 40) { doc.addPage(); y = 16; }

      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...slate800);
      doc.text('Checklist Items', marginL, y);
      y += 4;

      autoTable(doc, {
        startY: y,
        head: [['Item', 'Code', 'Status']],
        body: checklistRows,
        styles: { fontSize: 7.5, cellPadding: { top: 2.5, right: 4, bottom: 2.5, left: 4 }, overflow: 'linebreak' },
        headStyles: { fillColor: purple, textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: contentW * 0.6 },
          1: { cellWidth: contentW * 0.2 },
          2: { cellWidth: contentW * 0.2 },
        },
        bodyStyles: { textColor: slate800 },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 2) {
            const val = data.cell.raw as string;
            data.cell.styles.textColor = val === 'Done' ? emerald600 : amber600;
            data.cell.styles.fontStyle = 'bold';
          }
        },
        alternateRowStyles: { fillColor: bgLight },
        margin: { left: marginL, right: marginR, bottom: 16 },
        tableLineColor: slate300,
        tableLineWidth: 0.1,
      });
      y = (doc as any).lastAutoTable.finalY + 6;

      const checklistDefs = await Promise.all(
        tasks.checklist.map((item) => fetchChecklistJson(op.pilot_mission_id, item.checklist_code)),
      );

      tasks.checklist.forEach((item, idx) => {
        const def = checklistDefs[idx] ? flattenChecklistDefinition(checklistDefs[idx]!) : null;
        if (!def || !def.rows.length) return;

        const done = progress.checklist?.[item.checklist_code] === 'Y';

        if (y > pageH - 50) { doc.addPage(); y = 16; }

        doc.setFontSize(8);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...slate800);
        doc.text(`Checklist Details — ${item.checklist_name} (${item.checklist_code})`, marginL, y);
        doc.setFontSize(7);
        doc.setTextColor(done ? emerald600[0] : amber600[0], done ? emerald600[1] : amber600[1], done ? emerald600[2] : amber600[2]);
        doc.text(done ? 'Done' : 'Pending', pageW - marginR, y, { align: 'right' });
        y += 4;

        if (def.description) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7);
          doc.setTextColor(...slate500);
          const descLines = doc.splitTextToSize(def.description, contentW);
          doc.text(descLines, marginL, y);
          y += descLines.length * 3.5 + 2;
        }

        const saved = (progress as any).checklist_responses?.[item.checklist_code] as
          | { data?: Record<string, unknown>; completed_at?: string }
          | undefined;
        const answers = saved?.data ?? null;

        if (answers && saved?.completed_at) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7);
          doc.setTextColor(...slate500);
          doc.text(`Completed at: ${formatDateTimeInTz(saved.completed_at, timezone)}`, marginL, y);
          y += 4;
        } else if (done) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(7);
          doc.setTextColor(...slate500);
          doc.text('No answers on file for this checklist (it was completed before answers were saved, or marked complete without filling it in).', marginL, y);
          y += 4;
        }

        const cols = 4;
        const body: any[][] = [];
        let lastSection = '';
        let n = 0;
        for (const r of def.rows) {
          if (r.section && r.section !== lastSection) {
            body.push([{ content: r.section, colSpan: cols, styles: { fontStyle: 'bold', fillColor: bgLight, textColor: slate800 } }]);
            lastSection = r.section;
          }
          const question = `${r.title}${r.required ? ' *' : ''}`;
          const isNote = r.elType === 'html';
          const answerText = isNote ? '' : answers ? formatChecklistAnswer(r, answers[r.name]) : '—';
          const optionsText = isNote ? '' : r.options ? `${r.type} — ${r.options}` : r.type;
          body.push([
            isNote ? '' : String(++n),
            question,
            { content: answerText, styles: answers && answerText !== '—' ? { fontStyle: 'bold' } : { textColor: slate500 } },
            { content: optionsText, styles: { textColor: slate500, fontSize: 6.5 } },
          ]);
        }

        autoTable(doc, {
          startY: y,
          head: [['#', 'Question', 'Answer', 'Answer type / available options']],
          body,
          styles: { fontSize: 7, cellPadding: { top: 2, right: 3, bottom: 2, left: 3 }, overflow: 'linebreak' },
          headStyles: { fillColor: purple, textColor: 255, fontStyle: 'bold', fontSize: 7 },
          columnStyles: {
            0: { cellWidth: 8 },
            1: { cellWidth: contentW * 0.38 },
            2: { cellWidth: contentW * 0.27 },
            3: { cellWidth: 'auto' },
          },
          bodyStyles: { textColor: slate800 },
          margin: { left: marginL, right: marginR, bottom: 16 },
          tableLineColor: slate300,
          tableLineWidth: 0.1,
        });
        y = (doc as any).lastAutoTable.finalY + 6;
      });
    }

    // Assignment items table
    if (tasks?.assignment?.length) {
      const assignRows = tasks.assignment.map((item) => [
        item.assignment_name,
        item.assignment_code,
        progress.assignment?.[item.assignment_code] === 'Y' ? 'Done' : 'Pending',
      ]);

      if (y > pageH - 40) { doc.addPage(); y = 16; }

      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...slate800);
      doc.text('Assignment Items', marginL, y);
      y += 4;

      autoTable(doc, {
        startY: y,
        head: [['Item', 'Code', 'Status']],
        body: assignRows,
        styles: { fontSize: 7.5, cellPadding: { top: 2.5, right: 4, bottom: 2.5, left: 4 }, overflow: 'linebreak' },
        headStyles: { fillColor: purple, textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: contentW * 0.6 },
          1: { cellWidth: contentW * 0.2 },
          2: { cellWidth: contentW * 0.2 },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 2) {
            const val = data.cell.raw as string;
            data.cell.styles.textColor = val === 'Done' ? emerald600 : amber600;
            data.cell.styles.fontStyle = 'bold';
          }
        },
        alternateRowStyles: { fillColor: bgLight },
        margin: { left: marginL, right: marginR, bottom: 16 },
        tableLineColor: slate300,
        tableLineWidth: 0.1,
      });
      y = (doc as any).lastAutoTable.finalY + 6;
    }

    // Communication items table
    if (tasks?.communication?.length) {
      const commRows = tasks.communication.map((item) => [
        item.communication_name,
        item.communication_code,
        progress.communication?.[item.communication_code] === 'Y' ? 'Done' : 'Pending',
      ]);

      if (y > pageH - 40) { doc.addPage(); y = 16; }

      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...slate800);
      doc.text('Communication Items', marginL, y);
      y += 4;

      autoTable(doc, {
        startY: y,
        head: [['Item', 'Code', 'Status']],
        body: commRows,
        styles: { fontSize: 7.5, cellPadding: { top: 2.5, right: 4, bottom: 2.5, left: 4 }, overflow: 'linebreak' },
        headStyles: { fillColor: purple, textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
        columnStyles: {
          0: { cellWidth: contentW * 0.6 },
          1: { cellWidth: contentW * 0.2 },
          2: { cellWidth: contentW * 0.2 },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 2) {
            const val = data.cell.raw as string;
            data.cell.styles.textColor = val === 'Done' ? emerald600 : amber600;
            data.cell.styles.fontStyle = 'bold';
          }
        },
        alternateRowStyles: { fillColor: bgLight },
        margin: { left: marginL, right: marginR, bottom: 16 },
        tableLineColor: slate300,
        tableLineWidth: 0.1,
      });
    }
  }

  // ── Footer on every page ───────────────────────────────────────────────────
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...slate300);
    doc.setLineWidth(0.3);
    doc.line(marginL, pageH - 12, pageW - marginR, pageH - 12);
    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...slate500);
    doc.text('Generated by Readi Platform', marginL, pageH - 7);
    doc.text(`Page ${i} of ${totalPages}`, pageW - marginR, pageH - 7, { align: 'right' });
  }

  const blob = doc.output('blob');
  triggerDownload(blob, `Mission_Report_${op.mission_code}.pdf`);
}
