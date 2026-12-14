import { useCallback, useEffect, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ChevronDown, ExternalLink, FileText, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ProposalDetailPanel } from "@/components/proposal-detail-panel";
import { ProposalFormDialog } from "@/components/proposal-form-dialog";
import { AdditionalServicesFormDialog } from "@/components/additional-services-form-dialog";
import { loadProposalDocument } from "@/components/proposal-document-helper";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { formatCurrencyOrDash } from "@/lib/utils";
import { PROPOSAL_STATUSES, type ProposalWithPhases, type ProposalStatus } from "@shared/schema";

const STATUS_CLASS: Record<ProposalStatus, string> = {
  Draft: "bg-muted text-muted-foreground",
  Sent: "bg-muted text-foreground",
  Revision: "bg-muted text-foreground",
  Signed: "bg-foreground text-background",
  Declined: "bg-muted text-muted-foreground",
};

export function ProposalsTab({ leadId, projectName, onDirtyChange, guardedDirty = false }: {
  leadId: number; projectName: string; onDirtyChange?: (dirty: boolean) => void; guardedDirty?: boolean;
}) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const proposalSaving = useIsMutating({ mutationKey: ["project-proposal-save", leadId] }) > 0;
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const statusMutation = useMutation({
    mutationFn: async ({ proposal, nextStatus }: { proposal: ProposalWithPhases; nextStatus: ProposalStatus }) => {
      if (nextStatus === "Signed") {
        await apiRequest("POST", `/api/proposals/${proposal.id}/sign`);
      } else if (nextStatus === "Declined") {
        await apiRequest("POST", `/api/proposals/${proposal.id}/decline`);
      } else {
        const body: Record<string, unknown> = { status: nextStatus };
        if (nextStatus === "Sent" && !proposal.dateSent) body.dateSent = new Date().toISOString();
        await apiRequest("PATCH", `/api/proposals/${proposal.id}`, body);
      }
      return { proposal, nextStatus };
    },
    onMutate: ({ proposal }) => setUpdatingStatusId(String(proposal.id)),
    onSuccess: ({ proposal, nextStatus }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/leads", leadId, "proposals"] });
      queryClient.invalidateQueries({ queryKey: ["/api/leads", leadId] });
      queryClient.invalidateQueries({ queryKey: ["/api/leads"] });
      queryClient.invalidateQueries({ queryKey: ["/api/proposals", proposal.id, "events"] });
      toast({
        title: `Status updated to ${nextStatus}`,
        description: nextStatus === "Signed" && proposal.proposalType !== "Additional Services"
          ? "Project moved to Active Project."
          : undefined,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Could not update status", description: err.message, variant: "destructive" });
    },
    onSettled: () => setUpdatingStatusId(null),
  });
  const [showNew, setShowNew] = useState<"standard" | "additional" | null>(null);
  const newEditorRef = useRef(showNew);
  newEditorRef.current = showNew;
  const [newEditorDirty, setNewEditorDirty] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [preparationError, setPreparationError] = useState("");
  const [preparation, setPreparation] = useState<{ id: string; leadId: number; prepared: boolean } | null>(null);
  const { data, isLoading, isError, refetch } = useQuery<ProposalWithPhases[]>({
    queryKey: ["/api/leads", leadId, "proposals"],
  });
  const proposals = data ?? [];
  const prepareRef = useRef(preparation);
  prepareRef.current = preparation;
  const leadIdRef = useRef(leadId);
  leadIdRef.current = leadId;
  const projectNameRef = useRef(projectName);
  projectNameRef.current = projectName;
  const navigateRef = useRef(setLocation);
  navigateRef.current = setLocation;
  const dirtyCallbackRef = useRef(onDirtyChange);
  dirtyCallbackRef.current = onDirtyChange;
  const activeAttemptRef = useRef<{ key: string; cancelled: boolean } | null>(null);
  const startedPreparationRef = useRef<string | null>(null);

  const prepareAfterSave = useCallback((id: string) => {
    setPreparation({ id, leadId, prepared: false });
    setPreparationError("");
  }, [leadId]);

  useEffect(() => {
    if (preparation && preparation.leadId !== leadId) {
      setPreparation(null);
      return;
    }
    if (!preparation || proposalSaving) return;
    // The record is saved and the creation editor has closed. A final pending
    // notification from that editor must not leave a phantom dirty guard.
    dirtyCallbackRef.current?.(false);
    const key = `${preparation.leadId}:${preparation.id}`;
    if (preparation.prepared) {
      dirtyCallbackRef.current?.(false);
      setPreparation(null);
      navigateRef.current(`/doc-builder?returnTo=proposal&returnToId=${preparation.id}`);
      return;
    }
    if (startedPreparationRef.current === key) return;
    startedPreparationRef.current = key;
    const attempt = { key, cancelled: false };
    activeAttemptRef.current = attempt;
    void loadProposalDocument(preparation.id, projectNameRef.current).then(() => {
      if (attempt.cancelled || activeAttemptRef.current !== attempt || leadIdRef.current !== preparation.leadId || prepareRef.current?.id !== preparation.id) return;
      startedPreparationRef.current = null;
      activeAttemptRef.current = null;
      setPreparation(current => current && current.id === preparation.id ? { ...current, prepared: true } : current);
    }).catch(error => {
      if (attempt.cancelled || activeAttemptRef.current !== attempt || leadIdRef.current !== preparation.leadId || prepareRef.current?.id !== preparation.id) return;
      startedPreparationRef.current = null;
      activeAttemptRef.current = null;
      setPreparation(null);
      setPreparationError(`The document record is saved, but Doc Builder could not be prepared.${error instanceof Error ? ` ${error.message}` : ""} Retry from Review → Prepare document.`);
    });
  }, [preparation, proposalSaving, leadId]);

  useEffect(() => () => {
    if (activeAttemptRef.current) activeAttemptRef.current.cancelled = true;
    activeAttemptRef.current = null;
    startedPreparationRef.current = null;
  }, [leadId]);

  const selectNew = (type: "standard" | "additional") => {
    if (reviewBusy || preparation) return;
    if (proposalSaving) { setNotice("Wait for the document save to finish before switching."); return; }
    if (!showNew && guardedDirty) { setNotice("Finish or cancel the current project edit before creating a document."); return; }
    if (showNew && showNew !== type && newEditorDirty && !window.confirm("Discard this unsaved document draft and switch type?")) return;
    if (showNew && showNew !== type) { setNewEditorDirty(false); onDirtyChange?.(false); }
    if (expandedId) setExpandedId(null);
    newEditorRef.current = type;
    setNotice("");
    setShowNew(type);
  };

  const total = (proposal: ProposalWithPhases) => proposal.proposalType === "Additional Services"
    ? (proposal.additionalLineItems || []).reduce((sum, item) => sum + (item.amount ? Number(item.amount) || 0 : 0), 0)
    : proposal.phases.reduce((sum, phase) => sum + phase.feeLines.reduce((subtotal, line) => {
      const amount = line.feeType === "Fixed" && line.amount ? Number(line.amount) : 0;
      return subtotal + (Number.isNaN(amount) ? 0 : amount);
    }, 0), 0);

  return <div className="space-y-3">
    {(notice || preparationError) && <p role="status" className="rounded-md border bg-muted/50 px-3 py-2 text-xs">{preparationError || notice}</p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">{isLoading ? "Loading documents…" : `${proposals.length} document${proposals.length === 1 ? "" : "s"}`}</p>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="sm" variant="outline" disabled={proposalSaving || reviewBusy || !!preparation}><Plus className="mr-1.5 h-3.5 w-3.5" />Create document<ChevronDown className="ml-1 h-3 w-3" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={!!preparation} onClick={() => selectNew("standard")}>Proposal</DropdownMenuItem>
          <DropdownMenuItem disabled={!!preparation} onClick={() => selectNew("additional")}>Additional Services</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>

    {isLoading && <div className="space-y-2"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>}
    {isError && <div role="alert" className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm"><span>{data ? "Could not refresh documents. Showing saved records." : "Documents could not load."}</span><Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div>}
    {!isLoading && !isError && data && proposals.length === 0 && <div className="flex items-center gap-3 rounded-md border border-dashed px-4 py-5 text-sm text-muted-foreground"><FileText className="h-4 w-4 shrink-0" /><span>No documents yet.</span></div>}

    {data && <div className="divide-y rounded-md border">
      {proposals.map(proposal => {
        const amount = total(proposal);
        const isOpen = expandedId === String(proposal.id);
        return <div key={proposal.id} data-testid={`card-proposal-${proposal.id}`}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
            <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate text-sm font-medium">{proposal.name}</span>
              <Select
                value={proposal.status}
                onValueChange={(value) => {
                  const nextStatus = value as ProposalStatus;
                  if (nextStatus === proposal.status) return;
                  statusMutation.mutate({ proposal, nextStatus });
                }}
                disabled={proposalSaving || reviewBusy || !!preparation || updatingStatusId === String(proposal.id)}
              >
                <SelectTrigger
                  aria-label={`Status for ${proposal.name}`}
                  data-testid={`select-proposal-status-${proposal.id}`}
                  className={`h-6 w-auto shrink-0 gap-1 rounded-md border-0 px-2 py-0 text-[11px] font-medium shadow-none focus:ring-1 ${STATUS_CLASS[proposal.status as ProposalStatus] || ""}`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROPOSAL_STATUSES.map((status) => {
                    const isIssued = ["Sent", "Signed", "Declined"].includes(proposal.status);
                    const lockedBackToDraft = isIssued && (status === "Draft" || status === "Revision");
                    return (
                      <SelectItem key={status} value={status} disabled={lockedBackToDraft} className="text-xs">
                        {status}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            <span className="col-span-2 col-start-1 row-start-2 text-xs text-muted-foreground sm:col-span-1 sm:col-start-2 sm:row-start-1">{proposal.proposalType === "Additional Services" ? "Additional Services" : "Proposal"} · {new Date(proposal.dateSent || proposal.createdAt).toLocaleDateString()}</span>
            <span className="col-start-2 row-start-1 whitespace-nowrap text-right text-sm tabular-nums sm:col-start-3">{amount > 0 ? formatCurrencyOrDash(amount.toFixed(2)) : "—"}</span>
            <div className="col-span-2 col-start-1 row-start-3 flex flex-wrap justify-end gap-2 sm:col-span-1 sm:col-start-4 sm:row-start-1">
              {proposal.docUrl && <a href={proposal.docUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded px-2 text-xs underline underline-offset-2"><ExternalLink className="h-3 w-3" />View document</a>}
              {preparation?.id === String(proposal.id) && <span className="px-2 text-xs text-muted-foreground">{preparation.prepared ? "Opening…" : "Preparing…"}</span>}
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={proposalSaving || reviewBusy || !!preparation} aria-expanded={isOpen} onClick={() => {
                if (proposalSaving || reviewBusy || preparation) return;
                if (guardedDirty && isOpen && !window.confirm("Close this document review and discard its unsaved edits?")) return;
                if (guardedDirty && !isOpen && !showNew && !window.confirm("Open this document while project edits are unsaved?")) return;
                if (showNew && newEditorDirty && !window.confirm("Discard this unsaved document draft and review another record?")) return;
                if (showNew) { newEditorRef.current = null; setShowNew(null); setNewEditorDirty(false); onDirtyChange?.(false); }
                onDirtyChange?.(false);
                setExpandedId(isOpen ? null : String(proposal.id));
              }}>{isOpen ? "Close review" : "Review"}</Button>
            </div>
          </div>
          {isOpen && <div className="border-t border-l-2 border-l-foreground/60 bg-muted/20 px-4 py-4">
            <ProposalDetailPanel proposal={proposal} leadId={leadId} projectName={projectName} onBack={() => setExpandedId(null)} onDirtyChange={onDirtyChange} onBusyChange={setReviewBusy} guardedDirty={guardedDirty} />
          </div>}
        </div>;
      })}
    </div>}

    {showNew === "standard" && <ProposalFormDialog open onOpenChange={open => {
      if (!open) { newEditorRef.current = null; setNewEditorDirty(false); onDirtyChange?.(false); setShowNew(null); }
    }} inline leadId={leadId} projectName={projectName} onDirtyChange={dirty => { if (newEditorRef.current !== "standard") return; setNewEditorDirty(dirty); onDirtyChange?.(dirty); }} onPrepare={prepareAfterSave} />}
    {showNew === "additional" && <AdditionalServicesFormDialog open onOpenChange={open => {
      if (!open) { newEditorRef.current = null; setNewEditorDirty(false); onDirtyChange?.(false); setShowNew(null); }
    }} inline leadId={leadId} projectName={projectName} onDirtyChange={dirty => { if (newEditorRef.current !== "additional") return; setNewEditorDirty(dirty); onDirtyChange?.(dirty); }} onPrepare={prepareAfterSave} />}
  </div>;
}
