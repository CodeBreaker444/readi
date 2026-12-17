'use client';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import axios from 'axios';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface ReportComponent {
  component_id: number;
  component_type: string | null;
  component_code: string | null;
  component_name: string | null;
  serial_number: string | null;
  uas_serial_number: string | null;
  gcs_serial_number: string | null;
  selected: boolean;
}

interface Props {
  open: boolean;
  missionId: number | null;
  missionCode?: string;
  onClose: () => void;
  onConfirm: (selectedComponentIds: number[]) => void;
}

export default function ReportComponentsDialog({ open, missionId, missionCode, onClose, onConfirm }: Props) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [components, setComponents] = useState<ReportComponent[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!open || missionId == null) return;
    let cancelled = false;
    setLoading(true);
    axios
      .get(`/api/operation/board/post-flight?mission_id=${missionId}`)
      .then((res) => {
        if (cancelled) return;
        const comps: ReportComponent[] = res.data?.data?.components ?? [];
        setComponents(comps);
        setSelected(new Set(comps.filter((c) => c.selected).map((c) => c.component_id)));
      })
      .catch(() => {
        if (cancelled) return;
        setComponents([]);
        setSelected(new Set());
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, missionId]);

  const toggle = (id: number, checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t('operations.table.reportComponents.title', 'Download mission report')}
            {missionCode ? ` · ${missionCode}` : ''}
          </DialogTitle>
          <DialogDescription>
            {t(
              'operations.table.reportComponents.description',
              'Components with a maintenance update (and the primary drone, if no drone was updated) are pre-selected. Tick or untick any system component to include it in the report.',
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-80 space-y-1 overflow-y-auto py-1">
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : components.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              {t('operations.table.reportComponents.empty', 'No components found for this mission’s system.')}
            </p>
          ) : (
            components.map((c) => {
              const sn = c.serial_number || c.uas_serial_number || c.gcs_serial_number;
              const id = `report-comp-${c.component_id}`;
              return (
                <label
                  key={c.component_id}
                  htmlFor={id}
                  className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 hover:bg-muted/50"
                >
                  <Checkbox
                    id={id}
                    className="data-[state=checked]:border-violet-600 data-[state=checked]:bg-violet-600 dark:data-[state=checked]:bg-violet-600"
                    checked={selected.has(c.component_id)}
                    onCheckedChange={(v) => toggle(c.component_id, v === true)}
                  />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="font-medium">{c.component_code || c.component_name || `#${c.component_id}`}</span>
                    {c.component_name && c.component_code ? ` · ${c.component_name}` : ''}
                    <span className="block text-xs text-muted-foreground">
                      {c.component_type ?? '—'}
                      {sn ? ` · S/N ${sn}` : ''}
                    </span>
                  </span>
                </label>
              );
            })
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button className="bg-violet-600 text-white hover:bg-violet-700" disabled={loading} onClick={() => onConfirm([...selected])}>
            {t('operations.table.reportComponents.download', 'Download report')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
