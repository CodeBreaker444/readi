'use client';

import { FeatureGate } from '@/components/permissions/FeatureGate';
import { usePermissions } from '@/components/permissions/PermissionsProvider';
import { DownloadModal } from '@/components/system/DownloadModal';
import {
  AssignTicketModal,
  CloseTicketModal,
  EventsModal,
  NewTicketModal,
  ReportModal,
  UploadModal,
} from '@/components/system/ModalModals';
import { TicketFilters } from '@/components/system/TicketFilters';
import { TicketTable } from '@/components/system/TicketTable';
import { TicketStats } from '@/components/system/TicketUi';
import { useMaintenanceLogbook } from '@/components/system/useMaintenance';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/components/useTheme';
import { Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface Props {
  canIntervene?: boolean;
  canCloseByRole?: boolean;
}

export default function MaintenanceLogbookClient({ canIntervene = false, canCloseByRole = false }: Props) {
  const { isDark } = useTheme();
  const { t } = useTranslation();
  const { canEdit } = usePermissions();
  const canManage = canEdit('systems_maintenance_tickets');
  const canClose = canManage && canCloseByRole;
  const canAssign = canManage;
  const canDownload = canManage;

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [downloadTicketId, setDownloadTicketId] = useState<number | null>(null);
  const [downloadOpen, setDownloadOpen] = useState(false);

  const {
    tickets, ticketsLoading,
    drones, components, users, events, activeTicketId,
    modalLoading,

    modals, closeModal,

    newTicket, setNewTicket,
    closeNote, setCloseNote,
    assignTo, setAssignTo,
    report, setReport,
    uploadDesc, setUploadDesc,

    loadTickets,
    openNewTicketModal,
    handleDroneChange,
    handleTicketTypeChange,
    openCloseModal,
    openAssignModal,
    openReportModal,
    openUploadModal,
    openEventsModal,
    handleCreateTicket,
    handleCloseTicket,
    handleAssignTicket,
    handleAddReport,
    handleUploadFile,
    handleIntervention,
  } = useMaintenanceLogbook();

  useEffect(() => { loadTickets(); }, [loadTickets]);

  const filtered = tickets.filter((t) => {
    const matchStatus = statusFilter === 'ALL' || t.ticket_status === statusFilter;
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      t.drone_code?.toLowerCase().includes(q) ||
      t.drone_serial?.toLowerCase().includes(q) ||
      t.assigner_name?.toLowerCase().includes(q) ||
      t.component_sn?.toLowerCase().includes(q) ||
      t.system_components?.some((c) => c.component_sn?.toLowerCase().includes(q)) ||
      String(t.ticket_id).includes(q);
    return matchStatus && matchSearch;
  });

  const ticketExportData = useMemo(
    () =>
      filtered.map((ticket) => ({
        ticket_id:   `#${ticket.ticket_id}`,
        type:        ticket.ticket_type,
        status:      ticket.ticket_status,
        priority:    ticket.ticket_priority,
        system:      ticket.drone_code ?? '',
        serial:      ticket.drone_serial ?? '',
        entity:      ticket.entity_name ?? '',
        assigned_to: ticket.assigner_name ?? t('systems.maintenanceLogbook.table.unassigned'),
        opened:      ticket.opened_at  ? new Date(ticket.opened_at).toLocaleDateString('en-GB')  : '—',
        closed:      ticket.closed_at  ? new Date(ticket.closed_at).toLocaleDateString('en-GB')  : '—',
        note:        ticket.note ?? '',
      })),
    [filtered]
  );

  const openDownloadModal = (ticketId: number) => {
    setDownloadTicketId(ticketId);
    setDownloadOpen(true);
  };

  return (
    <div className={`${isDark ? 'bg-[#0a0e1a] text-slate-100' : 'bg-[#f4f6f9] text-gray-900'} font-sans`}>
      <style>{`
        @keyframes slide-up {
          from { opacity: 0; transform: translateY(16px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .animate-slide-up { animation: slide-up 0.3s ease; }
      `}</style>

      <div
        className={`sticky top-0 z-30 backdrop-blur-md transition-colors ${
          isDark
            ? "bg-[#0a0e1a]/80 border-b border-white/[0.06] text-slate-100"
            : "bg-white/80 border-b border-slate-200 text-slate-900 shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
        } px-6 py-4`}
      >
        <div className="mx-auto max-w-[1800px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-1 h-6 rounded-full bg-violet-600" />
            <div>
              <h1
                className={`font-semibold text-base tracking-tight ${
                  isDark ? "text-slate-100" : "text-slate-900"
                }`}
              >
                {t('systems.maintenanceLogbook.title')}
              </h1>
              <p className={`text-xs ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                {t('systems.maintenanceLogbook.subtitle')}
              </p>
            </div>
          </div>

          <FeatureGate feature="systems_maintenance_tickets" require="edit">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={openNewTicketModal}
                className={`h-8 cursor-pointer gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-all ${
                  isDark
                    ? "bg-violet-600 hover:bg-violet-500 text-white"
                    : "bg-violet-600 hover:bg-violet-700 text-white"
                }`}
              >
                <Plus size={14} />
                <span>{t('systems.maintenanceLogbook.newTicket')}</span>
              </Button>
            </div>
          </FeatureGate>
        </div>
      </div>

      <div
        className={`px-6 py-6 space-y-6 flex flex-col min-h-[calc(100vh-64px)] ${
          isDark ? "bg-[#0f1320]" : "bg-white"
        }`}
      >
        <TicketStats tickets={tickets} isDark={isDark} />

        <TicketFilters
          search={search}
          statusFilter={statusFilter}
          onSearch={setSearch}
          onStatusChange={setStatusFilter}
          isDark={isDark}
        />

        <div>
          <TicketTable
            tickets={filtered}
            loading={ticketsLoading}
            filterKey={`${statusFilter}|${search}`}
            onEvents={openEventsModal}
            onAssign={openAssignModal}
            onReport={openReportModal}
            onUpload={openUploadModal}
            onClose={openCloseModal}
            onDownload={openDownloadModal}
            canClose={canClose}
            canAssign={canAssign}
            canDownload={canDownload}
            canIntervene={canIntervene}
            onIntervention={handleIntervention}
            isDark={isDark}
          />

        </div>
      </div>

      <NewTicketModal
        open={modals.newTicket}
        onClose={() => closeModal('newTicket')}
        drones={drones}
        components={components}
        users={users}
        form={newTicket}
        onFormChange={(u) => setNewTicket((p) => ({ ...p, ...u }))}
        onDroneChange={(toolId) => handleDroneChange(toolId, newTicket.type)}
        onTicketTypeChange={handleTicketTypeChange}
        onSubmit={handleCreateTicket}
        isDark={isDark}
        loading={modalLoading}
      />

      <CloseTicketModal
        ticketId={activeTicketId}
        open={modals.close}
        onClose={() => closeModal('close')}
        note={closeNote}
        onNoteChange={setCloseNote}
        onSubmit={handleCloseTicket}
        isDark={isDark}
        loading={modalLoading}
        isInProgress={tickets.find((t) => t.ticket_id === activeTicketId)?.ticket_status === 'IN_PROGRESS'}
      />

      <AssignTicketModal
        open={modals.assign}
        onClose={() => closeModal('assign')}
        users={users}
        assignTo={assignTo}
        onAssignChange={setAssignTo}
        onSubmit={handleAssignTicket}
        isDark={isDark}
        loading={modalLoading}
      />

      <ReportModal
        open={modals.report}
        onClose={() => closeModal('report')}
        form={report}
        onFormChange={(u) => setReport((p) => ({ ...p, ...u }))}
        onSubmit={(file) => handleAddReport(file)}
        isDark={isDark}
        loading={modalLoading}
        canClose={canClose}
      />

      <UploadModal
        open={modals.upload}
        onClose={() => closeModal('upload')}
        desc={uploadDesc}
        onDescChange={setUploadDesc}
        onSubmit={handleUploadFile}
        isDark={isDark}
        loading={modalLoading}
      />

      <EventsModal
        open={modals.events}
        onClose={() => closeModal('events')}
        ticketId={activeTicketId}
        events={events}
        isDark={isDark}
        loading={modalLoading}
      />

      <DownloadModal
        open={downloadOpen}
        onClose={() => setDownloadOpen(false)}
        ticketId={downloadTicketId}
        isDark={isDark}
      />
    </div>
  );
}
