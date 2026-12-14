'use client';

import axios from 'axios';
import { Loader2, MessageSquarePlus, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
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

interface User {
  user_id: number;
  first_name: string;
  last_name?: string;
  email: string;
}

interface Props {
  evaluationId: number;
  open: boolean;
  task?: EvaluationTask | null;
  onClose: () => void;
  onSent: () => void;
}

export function EvaluationCommunicationModal({
  evaluationId,
  open,
  task,
  onClose,
  onSent,
}: Props) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const fieldCls = isDark ? 'bg-slate-950 border-slate-600 text-slate-100 placeholder:text-slate-400 focus-visible:border-violet-500 focus-visible:ring-violet-500/40' : '';
  const labelCls = cn('text-xs font-medium', isDark ? 'text-slate-200' : 'text-slate-600');
  const [users, setUsers] = useState<User[]>([]);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedUser(null);
    setMessage('');
    setUserSearch('');
    setDropdownOpen(false);
    setSubject(
      task
        ? `[${task.task_name}] Evaluation #${evaluationId}`
        : `Evaluation #${evaluationId} — ${t('planning.communication.newCommunication')}`,
    );
    loadUsers();
  }, [open, task?.task_id ?? 'none', t, evaluationId]);

  async function loadUsers() {
    setLoadingUsers(true);
    try {
      const res = await axios.post('/api/evaluation/mission/users');
      setUsers(res.data.data ?? []);
    } catch {
      toast.error(t('planning.communication.loadError'));
    } finally {
      setLoadingUsers(false);
    }
  }

  const filteredUsers = users.filter(u => 
    u.first_name.toLowerCase().includes(userSearch.toLowerCase()) ||
    (u.last_name && u.last_name.toLowerCase().includes(userSearch.toLowerCase())) ||
    u.email.toLowerCase().includes(userSearch.toLowerCase())
  );

  const handleSelectUser = (user: User) => {
    setSelectedUser(user);
    setUserSearch('');
    setDropdownOpen(false);
  };

  const handleRemoveUser = () => {
    setSelectedUser(null);
  };

  async function handleSend() {
    if (!selectedUser) { toast.error(t('planning.communication.recipientSingle')); return; }
    if (!message.trim()) { toast.error(t('planning.communication.messageSingle')); return; }

    try {
      setIsSending(true);
      await axios.post(`/api/evaluation/${evaluationId}/communication`, {
        to_user_id: selectedUser.user_id,
        subject:    subject.trim(),
        message:    message.trim(),
      });
      toast.success(t('planning.communication.sentSuccess'));
      onSent();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? t('planning.communication.sendError'));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn("w-[95vw] sm:w-full sm:max-w-3xl md:max-w-4xl lg:max-w-5xl xl:max-w-6xl max-h-[95vh] sm:max-h-[90vh] flex flex-col overflow-hidden p-0 gap-0", isDark && "bg-[#0c0f1a] border-slate-600 text-slate-100")}>
        <DialogHeader className="px-4 sm:px-6 pt-5 sm:pt-6 pb-4 shrink-0">
          <div className="flex items-center gap-2">
            <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border", isDark ? "bg-violet-500/20 border-violet-400/30" : "bg-violet-50 border-violet-100")}>
              <MessageSquarePlus className={cn("h-4 w-4", isDark ? "text-violet-300" : "text-violet-600")} />
            </div>
            <div>
              <DialogTitle className={cn("text-sm font-semibold", isDark ? "text-slate-100" : "text-slate-800")}>
                {task ? t('planning.communication.title') : t('planning.communication.newCommunication')}
              </DialogTitle>
              <p className={cn("text-xs mt-0.5", isDark ? "text-slate-400" : "text-slate-400")}>
                Evaluation #{evaluationId}
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 space-y-4 py-1">
          {task && (
            <div className={cn("rounded-lg border px-3.5 py-2.5", isDark ? "bg-amber-500/10 border-amber-400/30" : "bg-amber-50 border-amber-100")}>
              <p className={cn("text-xs font-semibold uppercase tracking-wide mb-0.5", isDark ? "text-amber-300" : "text-amber-600")}>
                {t('planning.communication.linkedTask')}
              </p>
              <p className={cn("text-sm font-medium", isDark ? "text-slate-100" : "text-slate-800")}>{task.task_name}</p>
              <p className="font-mono text-xs text-slate-400 mt-0.5">{task.task_code}</p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className={labelCls}>{t('planning.communication.to')}</Label>
            {loadingUsers ? (
              <div className="flex items-center gap-2 h-8 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading users…
              </div>
            ) : (
              <>
                {selectedUser && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    <Badge variant="secondary" className={cn("flex items-center gap-1", isDark && "bg-slate-800 text-slate-100")}>
                      <span className="text-xs">{selectedUser.first_name} {selectedUser.last_name ?? ''}</span>
                      <X className="h-3 w-3 cursor-pointer" onClick={handleRemoveUser} />
                    </Badge>
                  </div>
                )}
                <div className="relative" ref={dropdownRef}>
                  <Input
                    className={cn("h-8 text-xs", fieldCls)}
                    placeholder={t('planning.communication.searchUsers')}
                    value={userSearch}
                    onChange={(e) => { setUserSearch(e.target.value); setDropdownOpen(true); }}
                    onFocus={() => setDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setDropdownOpen(false), 200)}
                  />
                  {dropdownOpen && (
                    <div className={cn("absolute z-50 mt-1 w-full border rounded-md shadow-md max-h-60 overflow-y-auto", isDark ? "bg-[#0c0f1a] border-slate-500 text-slate-100" : "bg-popover")}>
                      {filteredUsers.length > 0 ? (
                        filteredUsers.map(user => (
                          <button 
                            key={user.user_id} 
                            className={cn("cursor-pointer w-full text-left px-3 py-2 text-sm transition-colors", isDark ? "text-slate-200 hover:bg-slate-800 hover:text-white" : "hover:bg-accent")} 
                            onClick={() => handleSelectUser(user)}
                          >
                            {user.first_name} {user.last_name ?? ''} ({user.email})
                          </button>
                        ))
                      ) : (
                        <div className={cn("px-3 py-2 text-sm", isDark ? "text-slate-400" : "text-slate-500")}>
                          {t('planning.communication.noUsersFound')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className={labelCls}>{t('planning.communication.subject')}</Label>
            <Input
              className={cn("h-8 text-xs", fieldCls)}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label className={labelCls}>{t('planning.communication.message')}</Label>
            <Textarea
              rows={5}
              className={cn("text-xs resize-none", fieldCls)}
              placeholder={t('planning.communication.writeMessage')}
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
            onClick={handleSend}
            disabled={isSending || !selectedUser}
            className="gap-1.5 bg-violet-600 hover:bg-violet-700 text-white w-full sm:w-auto"
          >
            {isSending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            {isSending ? 'Sending…' : t('planning.communication.send')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}