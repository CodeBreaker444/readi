"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useTheme } from "@/components/useTheme";
import { cn } from "@/lib/utils";
import axios from "axios";
import { Send, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

interface User {
  user_id: number;
  first_name: string;
  email: string;
}

interface CommunicationSectionProps {
  clientId: number;
  planningId: number;
  evaluationId: number;
  onSent?: () => void;
}

export default function CommunicationSection({
  clientId,
  planningId,
  evaluationId,
  onSent,
}: CommunicationSectionProps) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const fieldCls = isDark ? "bg-slate-900 border-slate-600 text-slate-100 placeholder:text-slate-400 data-[placeholder]:text-slate-400 hover:bg-slate-900 file:text-slate-200 focus-visible:border-violet-500 focus-visible:ring-violet-500/40 [&_svg]:text-slate-400" : "";
  const itemCls = isDark ? "text-slate-200 focus:bg-slate-700 focus:text-white" : "";
  const labelCls = isDark ? "text-slate-200" : "";
  const [sendDialogOpen, setSendDialogOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const [availableUsers, setAvailableUsers] = useState<User[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<User[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [sendForm, setSendForm] = useState({
    message: "",
    communication_level: "info",
  });

  const loadUsers = useCallback(async () => {
    try {
      const res = await axios.post("/api/evaluation/mission/users");
      setAvailableUsers(res.data.data ?? []);
    } catch (err) {
      toast.error(t("planning.communication.loadUsersError"));
    }
  }, [t]);

  useEffect(() => {
    if (sendDialogOpen) loadUsers();
  }, [sendDialogOpen, loadUsers]);

  const addUser = (user: User) => {
    setSelectedUsers((prev) => [...prev, user]);
    setUserSearch("");
    setDropdownOpen(false);
  };

  const removeUser = (userId: number) => {
    setSelectedUsers((prev) => prev.filter((u) => u.user_id !== userId));
  };

  const handleSend = async () => {
    if (selectedUsers.length === 0) {
      toast.error(t("planning.communication.recipientRequired"));
      return;
    }
    if (!sendForm.message.trim()) {
      toast.error(t("planning.communication.messageRequired"));
      return;
    }

    setSending(true);
    try {
      const formData = new FormData();
      formData.append("message", sendForm.message);
      formData.append("communication_level", sendForm.communication_level);
      formData.append("fk_client_id", String(clientId));
      formData.append("fk_planning_id", String(planningId));
      formData.append("fk_evaluation_id", String(evaluationId));
      selectedUsers.forEach((u) => formData.append("communication_to[]", String(u.user_id)));

      if (fileInputRef.current?.files?.[0]) {
        formData.append("communication_file", fileInputRef.current.files[0]);
      }

      await axios.post("/api/evaluation/mission/communication/add", formData);
      toast.success(t("planning.communication.sendSuccess"));
      setSendDialogOpen(false);
      setSendForm({ message: "", communication_level: "info" });
      setSelectedUsers([]);
      onSent?.();
    } catch (err) {
      toast.error(t("planning.communication.sendFailed"));
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Button
        size="sm"
        onClick={() => setSendDialogOpen(true)}
        className="bg-violet-600 hover:bg-violet-700 text-white gap-1.5 h-8"
      >
        <Send className="h-4 w-4" />
        {t("planning.communication.newCommunication")}
      </Button>

      <Dialog open={sendDialogOpen} onOpenChange={setSendDialogOpen}>
        <DialogContent className={cn("w-[95vw] sm:w-full sm:max-w-2xl md:max-w-3xl lg:max-w-4xl max-h-[95vh] sm:max-h-[90vh] flex flex-col overflow-hidden p-0 gap-0", isDark && "bg-[#0c0f1a] border-slate-800 text-slate-100")}>
          <DialogHeader className="px-4 sm:px-6 pt-5 sm:pt-6 pb-4 shrink-0">
            <DialogTitle className={isDark ? "text-slate-100" : ""}>{t("planning.communication.title")}</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 space-y-4">
            <div className="space-y-2">
              <Label className={labelCls}>
                {t("planning.communication.to")}{" "}
                <Badge variant="secondary" className={cn("ml-1", isDark && "bg-slate-700 text-slate-100")}>
                  {selectedUsers.length} {t("planning.communication.selected")}
                </Badge>
              </Label>

              <div className="flex flex-wrap gap-1.5 mb-2">
                {selectedUsers.map((user) => (
                  <Badge key={user.user_id} variant="secondary" className={cn("flex items-center gap-1", isDark && "bg-slate-700 text-slate-100")}>
                    <span className="text-xs">{user.first_name}</span>
                    <X className="h-3 w-3 cursor-pointer" onClick={() => removeUser(user.user_id)} />
                  </Badge>
                ))}
              </div>

              <div className="relative" ref={dropdownRef}>
                <Input className={fieldCls}
                  placeholder={t("planning.communication.searchUsers")}
                  value={userSearch}
                  onChange={(e) => { setUserSearch(e.target.value); setDropdownOpen(true); }}
                  onFocus={() => setDropdownOpen(true)}
                  onBlur={() => setTimeout(() => setDropdownOpen(false), 200)}
                />
                {dropdownOpen && (
                  <div className={cn("absolute z-50 mt-1 w-full border rounded-md shadow-md max-h-60 overflow-y-auto", isDark ? "bg-[#0c0f1a] border-slate-800 text-slate-100" : "bg-popover")}>
                    {availableUsers
                      .filter(u => 
                        userSearch === '' || 
                        u.first_name.toLowerCase().includes(userSearch.toLowerCase()) ||
                        u.email.toLowerCase().includes(userSearch.toLowerCase())
                      )
                      .map(user => (
                      <button 
                        key={user.user_id} 
                        className={cn("cursor-pointer w-full text-left px-3 py-2 text-sm transition-colors", isDark ? "text-slate-200 hover:bg-slate-700 hover:text-white" : "hover:bg-accent")}
                        onClick={() => addUser(user)}
                      >
                        {user.first_name} ({user.email})
                      </button>
                    ))}
                    {availableUsers.filter(u => 
                      userSearch === '' || 
                      u.first_name.toLowerCase().includes(userSearch.toLowerCase()) ||
                      u.email.toLowerCase().includes(userSearch.toLowerCase())
                    ).length === 0 && (
                      <div className={cn("px-3 py-2 text-sm", isDark ? "text-slate-400" : "text-slate-500")}>
                        {t("planning.communication.noUsersFound")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label className={labelCls}>{t("planning.communication.message")}</Label>
              <Textarea className={fieldCls}
                rows={4}
                value={sendForm.message}
                onChange={(e) => setSendForm(p => ({ ...p, message: e.target.value }))}
                placeholder={t("planning.communication.typeMessage")}
              />
            </div>

            <div className="space-y-2">
              <Label className={labelCls}>{t("planning.communication.level")}</Label>
              <Select value={sendForm.communication_level} onValueChange={(val) => setSendForm(p => ({ ...p, communication_level: val }))}>
                <SelectTrigger className={fieldCls}><SelectValue /></SelectTrigger>
                <SelectContent className={isDark ? "bg-[#0c0f1a] border-slate-800 text-slate-100" : ""}>
                  <SelectItem value="info" className={itemCls}>{t("planning.communication.info")}</SelectItem>
                  <SelectItem value="warning" className={itemCls}>{t("planning.communication.warning")}</SelectItem>
                  <SelectItem value="danger" className={itemCls}>{t("planning.communication.issue")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 pb-4">
              <Label className={labelCls}>{t("planning.communication.uploadFile")}</Label>
              <Input type="file" ref={fileInputRef} className={fieldCls} />
            </div>
          </div>

          <DialogFooter className={cn("shrink-0 px-4 sm:px-6 py-4 border-t gap-2 flex-col-reverse sm:flex-row", isDark && "border-slate-600")}>
            <Button variant="outline" onClick={() => setSendDialogOpen(false)} className={cn("w-full sm:w-auto", isDark && "bg-slate-700 border-slate-500 text-slate-100 hover:bg-slate-600 hover:text-white")}>{t("planning.form.no")}</Button>
            <Button onClick={handleSend} disabled={sending} className="bg-violet-500 hover:bg-violet-600 w-full sm:w-auto">
              {sending ? t("planning.communication.sending") : t("planning.communication.send")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}