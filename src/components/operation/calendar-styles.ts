/** Shared FullCalendar theme (light = .fc-light, dark = .fc-dark wrapper) for the operations calendar and the Best Time to Fly tab. */
export const FC_CALENDAR_CSS = `
.fc-event {
  cursor: pointer;
  border-radius: 6px !important;
  font-size: 11.5px !important;
  font-weight: 600 !important;
  padding: 1px 5px !important;
  box-shadow: 0 1px 3px rgba(0,0,0,0.15) !important;
  transition: filter 0.15s, transform 0.15s !important;
}
.fc-event:hover { filter: brightness(1.12); transform: translateY(-1px); }
.fc-toolbar { flex-wrap: wrap; gap: 8px; margin-bottom: 1.25rem !important; }
.fc-button {
  border-radius: 8px !important;
  font-size: 12px !important;
  font-weight: 600 !important;
  padding: 5px 12px !important;
  text-transform: capitalize !important;
  transition: all 0.15s !important;
  letter-spacing: 0.02em !important;
}
.fc-toolbar-title {
  font-size: 1.1rem !important;
  font-weight: 700 !important;
  letter-spacing: -0.02em !important;
}
.fc-col-header-cell-cushion,
.fc-daygrid-day-number,
.fc-list-day-text,
.fc-list-day-side-text { text-decoration: none !important; }

/* ── Light ── */
.fc-light .fc-toolbar-title { color: #1e293b; }
.fc-light .fc-button { background: #f8fafc !important; border: 1px solid #e2e8f0 !important; color: #475569 !important; }
.fc-light .fc-button:hover { background: #f1f5f9 !important; border-color: #cbd5e1 !important; color: #1e293b !important; }
.fc-light .fc-button-active,
.fc-light .fc-button-primary:not(:disabled).fc-button-active { background: #0284c7 !important; border-color: #0284c7 !important; color: #fff !important; }
.fc-light .fc-today-button { background: #e0f2fe !important; border-color: #bae6fd !important; color: #0284c7 !important; }
.fc-light .fc-col-header-cell-cushion { color: #64748b; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; }
.fc-light .fc-daygrid-day-number { color: #64748b; font-size: 12px; font-weight: 600; }
.fc-light .fc-timegrid-slot-label { color: #94a3b8; font-size: 11px; }
.fc-light .fc-scrollgrid { border-color: #e2e8f0 !important; }
.fc-light .fc-scrollgrid-section > td { border-color: #e2e8f0 !important; }
.fc-light .fc-timegrid-slot { border-color: #f1f5f9 !important; }
.fc-light .fc-col-header-cell { border-color: #e2e8f0 !important; background: #f8fafc; }
.fc-light .fc-daygrid-day { border-color: #f1f5f9 !important; }
.fc-light .fc-day-today { background: #f0f9ff !important; }
.fc-light .fc-list-day-cushion { background: #f8fafc; }
.fc-light .fc-list-day-text,
.fc-light .fc-list-day-side-text { color: #475569; font-weight: 700; font-size: 12px; }
.fc-light .fc-list-event-title { color: #1e293b; }
.fc-light .fc-list-event-time { color: #94a3b8; font-size: 11px; }
.fc-light .fc-list-table td { border-color: #f1f5f9; }
.fc-light .fc-list-table tr:hover td { background: #fafafa; }
.fc-light .fc-list-empty { color: #94a3b8; }

/* ── Dark ── */
.fc-dark .fc-toolbar-title { color: #f1f5f9; }
.fc-dark .fc-button { background: #1e293b !important; border: 1px solid #334155 !important; color: #94a3b8 !important; }
.fc-dark .fc-button:hover { background: #334155 !important; border-color: #475569 !important; color: #f1f5f9 !important; }
.fc-dark .fc-button-active,
.fc-dark .fc-button-primary:not(:disabled).fc-button-active { background: #0284c7 !important; border-color: #0284c7 !important; color: #fff !important; }
.fc-dark .fc-today-button { background: #082f49 !important; border-color: #0c4a6e !important; color: #7dd3fc !important; }
.fc-dark .fc-col-header-cell-cushion { color: #64748b; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; }
.fc-dark .fc-daygrid-day-number { color: #64748b; font-size: 12px; font-weight: 600; }
.fc-dark .fc-timegrid-slot-label { color: #475569; font-size: 11px; }
.fc-dark .fc-scrollgrid { border-color: #1e293b !important; }
.fc-dark .fc-scrollgrid-section > td { border-color: #1e293b !important; }
.fc-dark .fc-timegrid-slot { border-color: #0c0f1a !important; }
.fc-dark .fc-col-header-cell { border-color: #1e293b !important; background: #0c0f1a; }
.fc-dark .fc-daygrid-day { border-color: #1e293b !important; }
.fc-dark .fc-day-today { background: #082f49 !important; }
.fc-dark .fc-list-day-cushion { background: #0c0f1a; }
.fc-dark .fc-list-day-text,
.fc-dark .fc-list-day-side-text { color: #64748b; font-weight: 700; font-size: 12px; }
.fc-dark .fc-list-event-title { color: #e2e8f0; }
.fc-dark .fc-list-event-time { color: #475569; font-size: 11px; }
.fc-dark .fc-list-table td { border-color: #1e293b; }
.fc-dark .fc-list-table tr:hover td { background: #0c0f1a; }
.fc-dark .fc-list-empty { color: #475569; }
.fc-dark .fc-theme-standard td,
.fc-dark .fc-theme-standard th { border-color: #1e293b; }
.fc-event-non-operational { opacity: 0.6 !important; }
.fc-event-non-operational .fc-event-title { text-decoration: line-through; }

/* ── Operations mission cards (.fc-ops only) ── */
.fc-ops .ops-ev-scheduled { --ops-color: #0284c7; }
.fc-ops .ops-ev-progress { --ops-color: #d97706; }
.fc-ops .ops-ev-completed { --ops-color: #16a34a; }
.fc-ops .ops-ev-cancelled { --ops-color: #dc2626; }
.fc-ops .fc-event { cursor: default; box-shadow: none !important; }
.fc-ops .fc-event:hover { filter: none; transform: none; }
.fc-ops .fc-h-event,
.fc-ops .fc-v-event {
  background: color-mix(in srgb, var(--ops-color) 11%, #fff) !important;
  border: 1px solid color-mix(in srgb, var(--ops-color) 28%, #fff) !important;
  border-left: 3px solid var(--ops-color) !important;
  padding: 0 !important;
  transition: box-shadow 0.15s !important;
}
.fc-ops .fc-h-event:hover,
.fc-ops .fc-v-event:hover { box-shadow: 0 4px 12px rgba(15,23,42,0.14) !important; }
.fc-ops.fc-dark .fc-h-event,
.fc-ops.fc-dark .fc-v-event {
  background: color-mix(in srgb, var(--ops-color) 22%, #0c0f1a) !important;
  border-color: color-mix(in srgb, var(--ops-color) 45%, #0c0f1a) !important;
  border-left-color: var(--ops-color) !important;
}
.fc-ops .fc-event-main { color: #0f172a !important; overflow: hidden; }
.fc-ops.fc-dark .fc-event-main { color: #f1f5f9 !important; }
.fc-ops .ops-card { display: flex; flex-direction: column; gap: 1px; min-width: 0; height: 100%; padding: 3px 6px; line-height: 1.35; overflow: hidden; }
.fc-ops .ops-card-row { display: flex; flex-direction: row; align-items: center; gap: 4px; min-width: 0; }
.fc-ops .ops-card > * { flex-shrink: 0; }
.fc-ops .ops-card-name { font-size: 11.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.fc-ops .ops-card-time { font-size: 10.5px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; opacity: 0.75; }
.fc-ops .ops-card-meta { display: flex; align-items: center; gap: 4px; font-size: 10.5px; font-weight: 500; white-space: nowrap; overflow: hidden; opacity: 0.7; }
.fc-ops .ops-card-meta svg,
.fc-ops .ops-card-warning { flex-shrink: 0; }
.fc-ops .ops-card-warning { color: #dc2626; }
.fc-ops .ops-card-list { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 4px 14px; padding: 0; }
.fc-ops .ops-card-list .ops-card-name { font-size: 12.5px; }
.fc-ops .fc-timegrid-slot { height: 2.1rem; }
.fc-ops .fc-timegrid-event-harness { margin-right: 2px; }
.fc-ops .fc-daygrid-event { margin-top: 2px; }
.fc-ops .fc-list-event-time { font-variant-numeric: tabular-nums; }
.fc-ops .fc-list-event-dot { border-color: var(--ops-color) !important; }
.fc-ops .fc-event-non-operational .ops-card-name { text-decoration: line-through; }
`
