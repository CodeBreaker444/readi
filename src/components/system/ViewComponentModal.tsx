'use client';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import axios from 'axios';
import { Download } from 'lucide-react';
import { useState } from 'react';

function formatDateDDMMYYYY(dateStr: string): string {
  const date = new Date(dateStr);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

interface ViewComponentModalProps {
    open: boolean;
    component: any | null;
    systemCode?: string;
    onClose: () => void;
    dFlightEnabled?: boolean;
}

function InfoRow({ label, value }: { label: string; value?: string | number | null }) {
    return (
        <div>
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-0.5">{label}</p>
            <p className="text-sm font-medium text-slate-800">{value != null && value !== '' ? value : '—'}</p>
        </div>
    );
}

const statusColors: Record<string, string> = {
    OPERATIONAL: 'bg-green-100 text-green-800 border border-green-200 dark:bg-green-500/15 dark:text-green-300 dark:border-green-500/30',
    MAINTENANCE: 'bg-yellow-100 text-yellow-800 border border-yellow-200 dark:bg-yellow-500/15 dark:text-yellow-300 dark:border-yellow-500/30',
    NOT_OPERATIONAL: 'bg-red-100 text-red-800 border border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30',
    DECOMMISSIONED: 'bg-gray-100 text-gray-600 border border-gray-200 dark:bg-[#0f1320] dark:text-slate-300 dark:border-white/[0.08]',
};

export default function ViewComponentModal({ open, component, systemCode, onClose, dFlightEnabled = false }: ViewComponentModalProps) {
    if (!component) return null;

    const [loadingPdf, setLoadingPdf] = useState(false);

    const statusCls = statusColors[component.component_status] ?? 'bg-slate-100 text-slate-600';

    const handleViewPdf = async (declarationId: string) => {
        setLoadingPdf(true);
        try {
            const { data } = await axios.post('/api/dflight/declaration-pdf', { declarationId }, {
                responseType: 'blob',
            });
            const url = window.URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
            window.open(url, '_blank');
        } catch (error) {
            console.error('Failed to load PDF:', error);
        } finally {
            setLoadingPdf(false);
        }
    };

    const hasMaintCycle = !!(component.maintenance_cycle ||
        component.maintenance_cycle_hour ||
        component.maintenance_cycle_day ||
        component.maintenance_cycle_flight);

    return (
        <Dialog open={open} onOpenChange={onClose}>
            <DialogContent className="max-w-lg h-[580px] flex flex-col">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        Component Details
                        {component.component_code && (
                            <span className="text-sm font-normal text-slate-500">— {component.component_code}</span>
                        )}
                    </DialogTitle>
                </DialogHeader>

                <div className="space-y-5 pt-1 flex-1 overflow-y-auto">
                    {/* Status + System badge row */}
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${statusCls}`}>
                            {component.component_status ?? 'UNKNOWN'}
                        </span>
                        {systemCode && (
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-violet-100 text-violet-700 border border-violet-200">
                                {systemCode}
                            </span>
                        )}
                        {!component.fk_tool_id && (
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 border border-slate-200 dark:bg-[#0f1320] dark:text-slate-400 dark:border-white/[0.08]">
                                Not attached
                            </span>
                        )}
                    </div>

                    {/* Identity */}
                    <div>
                        <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-2">Identity</p>
                        <div className="grid grid-cols-2 gap-4">
                            <InfoRow label="Type" value={component.component_type} />
                            <InfoRow label="Code" value={component.component_code} />
                            <InfoRow label="Name" value={component.component_name} />
                            <InfoRow label="Serial No." value={component.component_sn} />
                            <InfoRow label="Vendor" value={component.component_vendor} />
                            <InfoRow label="Installation Date" value={component.component_activation_date} />
                            {component.drone_registration_code && (
                                <InfoRow label="DRC" value={component.drone_registration_code} />
                            )}
                        </div>
                    </div>

                    {(component.latitude != null && component.longitude != null) && (
                        <>
                            <div className="border-t border-slate-100 dark:border-white/[0.08]" />
                            <div>
                                <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-2">Location</p>
                                <div className="grid grid-cols-2 gap-4">
                                    <InfoRow label="Location Name" value={component.location_pseudo_name} />
                                    <InfoRow label="Latitude" value={component.latitude} />
                                    <InfoRow label="Longitude" value={component.longitude} />
                                </div>
                            </div>
                        </>
                    )}

                    {dFlightEnabled && component.qr_code_image && (
                        <>
                            <div className="border-t border-slate-100 dark:border-white/[0.08]" />
                            <div>
                                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">QR Code</p>
                                <img
                                    src={component.qr_code_image.startsWith('http') || component.qr_code_image.startsWith('data:')
                                        ? component.qr_code_image
                                        : `data:image/png;base64,${component.qr_code_image}`}
                                    alt="QR Code"
                                    className="w-28 h-28 object-contain rounded border border-slate-200 bg-white dark:border-white/[0.08]"
                                />
                            </div>
                        </>
                    )}

                    {component.certifications && (component.certifications.enac_authorizations || component.certifications.sts_declarations) && (
                        <>
                            <div className="border-t border-slate-100 dark:border-white/[0.08]" />
                            <div>
                                <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-2">Certifications</p>
                                <div className="space-y-3">
                                    {component.certifications.enac_authorizations && (
                                        <div>
                                            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">ENAC Authorizations</p>
                                            <p className="text-sm text-slate-600 whitespace-pre-line">{component.certifications.enac_authorizations}</p>
                                        </div>
                                    )}
                                    {component.certifications.sts_declarations && (
                                        <div>
                                            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">STS Declarations</p>
                                            {Array.isArray(component.sts_declarations) ? (
                                                <div className="space-y-2">
                                                    {component.sts_declarations.map((sts: any, idx: number) => (
                                                        <div key={idx} className="flex items-center justify-between p-2 bg-slate-50 rounded border border-slate-200 dark:bg-[#0f1320]/50 dark:border-white/[0.08]">
                                                            <div className="flex-1">
                                                                <p className="text-xs font-medium text-slate-700">{sts.stsType}</p>
                                                                <p className="text-[10px] text-slate-500">
                                                                    Start: {sts.startDate ? formatDateDDMMYYYY(sts.startDate) : 'N/A'}
                                                                </p>
                                                                <p className="text-[10px] text-slate-500">{sts.scenarios}</p>
                                                            </div>
                                                            {dFlightEnabled && sts.declarationId && (
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    onClick={() => handleViewPdf(sts.declarationId)}
                                                                    disabled={loadingPdf}
                                                                    className="h-7 px-2 text-xs"
                                                                >
                                                                    <Download className="h-3 w-3 mr-1" />
                                                                    View PDF
                                                                </Button>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p className="text-sm text-slate-600 whitespace-pre-line">{component.certifications.sts_declarations}</p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </>
                    )}

                    {hasMaintCycle && (
                        <>
                            <div className="border-t border-slate-100 dark:border-white/[0.08]" />
                            <div>
                                <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-2">Maintenance Cycle</p>
                                <div className="grid grid-cols-2 gap-4">
                                    <InfoRow label="Cycle Type" value={component.maintenance_cycle} />
                                    <InfoRow label="Cycle Hours" value={component.maintenance_cycle_hour} />
                                    <InfoRow label="Cycle Days" value={component.maintenance_cycle_day} />
                                    <InfoRow label="Cycle Flights" value={component.maintenance_cycle_flight} />
                                </div>
                            </div>
                        </>
                    )}

                    {!!(component.component_purchase_date || component.component_guarantee_day) && (
                        <>
                            <div className="border-t border-slate-100 dark:border-white/[0.08]" />
                            <div>
                                <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-2">Procurement</p>
                                <div className="grid grid-cols-2 gap-4">
                                    <InfoRow label="Purchase Date" value={component.component_purchase_date} />
                                    <InfoRow label="Guarantee (days)" value={component.component_guarantee_day} />
                                </div>
                            </div>
                        </>
                    )}

                    {component.component_desc && (
                        <>
                            <div className="border-t border-slate-100 dark:border-white/[0.08]" />
                            <div>
                                <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-1">Description</p>
                                <p className="text-sm text-slate-600 whitespace-pre-line">{component.component_desc}</p>
                            </div>
                        </>
                    )}
                </div>

                <div className="flex justify-end mt-4 pt-3 border-t border-slate-100 dark:border-white/[0.08]">
                    <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
