'use client';

import { localizeText } from '@/lib/api-error-message';
import axios from 'axios';
import { Filter, Loader2, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useTheme } from '@/components/useTheme';
import { EvaluationTask } from '@/config/types/evaluation';
import { cn } from '@/lib/utils';

interface OrgUser {
    user_id: number;
    first_name: string;
    last_name: string;
    email: string;
    user_role?: string;
}

interface Props {
    open: boolean;
    task: EvaluationTask;
    evaluationId: number;
    ownerId: number;
    onClose: () => void;
    onSent: () => void;
}

export function AssignmentActionModal({
    open,
    task,
    evaluationId,
    ownerId,
    onClose,
    onSent,
}: Props) {
    const { t } = useTranslation();
    const { isDark } = useTheme();
    const fieldCls = isDark ? 'bg-slate-950 border-slate-600 text-slate-100 placeholder:text-slate-400 data-[placeholder]:text-slate-400 hover:bg-slate-900 focus-visible:border-violet-500 focus-visible:ring-violet-500/40 [&_svg]:text-slate-400' : '';
    const contentCls = isDark ? 'bg-[#0c0f1a] border-slate-500 text-slate-100' : '';
    const itemCls = isDark ? 'text-slate-200 focus:bg-slate-800 focus:text-white' : '';
    const labelCls = cn('text-xs font-medium', isDark ? 'text-slate-200' : 'text-slate-600');
    const [users, setUsers] = useState<OrgUser[]>([]);
    const [toUserId, setToUserId] = useState('');
    const [message, setMessage] = useState('');
    const [roleFilter, setRoleFilter] = useState<string>('all');

    const [isSending, setIsSending] = useState(false);
    const [loadingUsers, setLoadingUsers] = useState(false);

    useEffect(() => {
        if (!open) return;
        setToUserId('');
        setRoleFilter('all');
        setMessage(defaultMessage(task));
        loadUsers();
    }, [open, task.task_id]);

    function defaultMessage(t: EvaluationTask) {
        return `Assignment: ${t.task_name}\nEvaluation #${evaluationId}\n\nPlease review and complete this assignment.`;
    }

    async function loadUsers() {
        setLoadingUsers(true);
        try {
            const res = await axios.post('/api/evaluation/mission/users', { owner_id: ownerId });
            setUsers(res.data.data ?? []);
        } catch {
            toast.error(t('planning.assignment.loadError'));
        } finally {
            setLoadingUsers(false);
        }
    }

    const uniqueRoles = useMemo(() => {
        const roles = new Set<string>();
        users.forEach(u => {
            if (u.user_role) roles.add(u.user_role);
        });
        return Array.from(roles).sort();
    }, [users]);

    const filteredUsers = useMemo(() => {
        if (roleFilter === 'all') return users;
        return users.filter(u => u.user_role === roleFilter);
    }, [users, roleFilter]);



    async function handleAssign() {
        if (!toUserId) {
            toast.error(localizeText('Please select a recipient'));
            return;
        }
        if (!message.trim()) {
            toast.error(localizeText('Message cannot be empty'));
            return;
        }

        try {
            setIsSending(true);
            await axios.post(`/api/evaluation/${evaluationId}/assignment`, {
                task_id: task.task_id,
                task_code: task.task_code,
                task_name: task.task_name,
                to_user_id: Number(toUserId),
                message: message.trim(),
            });
            toast.success(localizeText('Assignment sent successfully'));
            onSent();
        } catch (err: any) {
            toast.error(err?.response?.data?.message ?? localizeText('Failed to send assignment'));
        } finally {
            setIsSending(false);
        }
    }

    return (
        <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className={cn("w-[95vw] sm:w-full sm:max-w-3xl md:max-w-4xl lg:max-w-5xl xl:max-w-6xl max-h-[95vh] sm:max-h-[90vh] flex flex-col overflow-hidden p-0 gap-0", isDark && "bg-[#0c0f1a] border-slate-600 text-slate-100")}>
                <DialogHeader className="px-4 sm:px-6 pt-5 sm:pt-6 pb-4 shrink-0">
                    <div className="flex items-center gap-2">
                        <div>
                            <DialogTitle className={cn("text-sm font-semibold", isDark ? "text-slate-100" : "text-slate-800")}>
                                Assignment Action
                            </DialogTitle>
                            <p className={cn("text-xs mt-0.5 font-mono", isDark ? "text-slate-400" : "text-slate-400")}>{task.task_code}</p>
                        </div>
                    </div>
                </DialogHeader>

                <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 space-y-4 py-1">
                    <div className={cn("flex items-center gap-2 rounded-lg border px-3.5 py-2", isDark ? "border-slate-600 bg-slate-950" : "border-slate-200 bg-slate-50")}>
                        <p className={cn("text-xs font-semibold whitespace-nowrap", isDark ? "text-slate-400" : "text-slate-500")}>
                            Title :
                        </p>
                        <p className={cn("text-sm font-medium truncate", isDark ? "text-slate-100" : "text-slate-800")}>
                            {task.task_name}
                        </p>
                    </div>

                    <div className="space-y-1.5">
                        <Label className={labelCls}>
                            To
                            {users.length > 0 && (
                                <span className={cn("ml-1.5 inline-flex items-center justify-center rounded-full px-1.5 py-px text-[10px] font-semibold", isDark ? "bg-slate-800 text-slate-300" : "bg-slate-100 text-slate-500")}>
                                    {users.length}
                                </span>
                            )}
                        </Label>
                        {loadingUsers ? (
                            <div className="flex items-center gap-2 h-8 text-xs text-slate-400">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Loading users…
                            </div>
                        ) : (
                            <>
                                {uniqueRoles.length > 0 && (
                                    <div className="flex items-center gap-2 mb-2">
                                        <Filter className="h-3.5 w-3.5 text-slate-400" />
                                        <Select value={roleFilter} onValueChange={setRoleFilter}>
                                            <SelectTrigger className={cn("h-7 text-xs w-40", fieldCls)}>
                                                <SelectValue placeholder="Filter by role" />
                                            </SelectTrigger>
                                            <SelectContent className={contentCls}>
                                                <SelectItem value="all" className={cn("text-xs", itemCls)}>All Roles</SelectItem>
                                                {uniqueRoles.map(role => (
                                                    <SelectItem key={role} value={role} className={cn("text-xs", itemCls)}>
                                                        {role}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                )}
                                <Select value={toUserId} onValueChange={setToUserId}>
                                    <SelectTrigger className={cn("h-8 text-xs", fieldCls)}>
                                        <SelectValue placeholder="Select recipient" />
                                    </SelectTrigger>
                                    <SelectContent className={contentCls}>
                                        {filteredUsers.map((u) => (
                                            <SelectItem
                                                key={u.user_id}
                                                value={String(u.user_id)}
                                                className={cn("text-xs", itemCls)}
                                            >
                                                {u.first_name} {u.last_name}
                                                {u.user_role ? ` — ${u.user_role}` : ''}
                                                <span className={cn("ml-1", isDark ? "text-slate-400" : "text-slate-400")}>({u.email})</span>
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </>
                        )}
                    </div>

                    <div className="space-y-1.5">
                        <Label className={labelCls}>Message</Label>
                        <Textarea
                            rows={6}
                            className={cn("text-xs resize-none", fieldCls)}
                            placeholder="Write your assignment message…"
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                        />
                    </div>
                </div>

                <DialogFooter className={cn("shrink-0 px-4 sm:px-6 py-4 border-t gap-2 flex-col-reverse sm:flex-row", isDark && "border-slate-600")}>
                    <Button variant="outline" size="sm" onClick={onClose} disabled={isSending} className={cn("w-full sm:w-auto", isDark && "bg-slate-800 border-slate-500 text-slate-100 hover:bg-slate-600 hover:text-white")}>
                        Cancel
                    </Button>
                    <Button
                        size="sm"
                        onClick={handleAssign}
                        disabled={isSending || !toUserId}
                        className="gap-1.5 bg-violet-600 hover:bg-violet-700 text-white w-full sm:w-auto"
                    >
                        {isSending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Send className="h-3.5 w-3.5" />
                        )}
                        {isSending ? 'Sending…' : 'Assign'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}