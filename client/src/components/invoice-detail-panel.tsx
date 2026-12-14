import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ExternalLink, ArrowLeft, Trash2, FileText, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ApiError, apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useWorkspace } from "@/lib/workspace";
import { formatCurrency, parseCurrency } from "@/lib/utils";
import type { InvoiceWithDetails, InvoiceStatus, LeadWithCompanies, FieldValue } from "@shared/schema";
import { GoogleDocsPicker, type PickedGoogleDoc } from "@/components/google-docs-picker";
import { withBuiltinAliases } from "@shared/builtin-template-tags";

const fmt = (n: number | string | null | undefined): string => formatCurrency(parseCurrency(n));

const STATUS_COLORS: Record<InvoiceStatus, string> = {
  Draft: "bg-secondary text-secondary-foreground",
  Sent: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
  Paid: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
};

const NEXT_STATUS: Partial<Record<InvoiceStatus, InvoiceStatus>> = {
  Draft: "Sent",
  Sent: "Paid",
};

function fmtDate(d: string | Date | null | undefined): string {
  if (!d) return "—";
  return new Date(d as string).toLocaleDateString();
}

interface ParsedTag {
  name: string;
  tagType: "field" | "content";
}

interface Props {
  invoiceId: string;
  leadId: number;
  lead: LeadWithCompanies;
  onBack: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  guardedDirty?: boolean;
  billingAllowed?: boolean;
}

export function InvoiceDetailPanel({ invoiceId, leadId, lead, onBack, onDirtyChange, guardedDirty = false, billingAllowed = true }: Props) {
  const { isOwner } = useWorkspace();
  const { toast } = useToast();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showGeneratePanel, setShowGeneratePanel] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<PickedGoogleDoc | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [documentError, setDocumentError] = useState("");
  const [editorNotice, setEditorNotice] = useState("");
  const dirtyCallback = useRef(onDirtyChange);
  dirtyCallback.current = onDirtyChange;

  const { data: invoice, isLoading, isError, refetch } = useQuery<InvoiceWithDetails>({
    queryKey: ["/api/invoices", invoiceId],
  });

  const statusMutation = useMutation({
    mutationFn: (status: string) => apiRequest("PATCH", `/api/invoices/${invoiceId}/status`, { status }),
    onMutate: () => dirtyCallback.current?.(true),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/invoices", invoiceId] }),
        queryClient.invalidateQueries({ queryKey: ["/api/leads", leadId, "invoices"] }),
      ]);
      toast({ title: "Invoice status updated" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to update status", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => apiRequest("DELETE", `/api/invoices/${invoiceId}`),
    onMutate: () => dirtyCallback.current?.(true),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/leads", leadId, "invoices"] });
      toast({ title: "Invoice deleted" });
      dirtyCallback.current?.(false);
      onBack();
    },
    onError: (err: Error) => {
      toast({ title: "Failed to delete invoice", description: err.message, variant: "destructive" });
    },
  });
  const dirty = !!selectedTemplate || isGenerating || statusMutation.isPending || deleteMutation.isPending;
  useEffect(() => { dirtyCallback.current?.(dirty); }, [dirty]);

  const buildInvoiceFieldMappings = (inv: InvoiceWithDetails): { name: string; value: string }[] => {
    const clientCompany = lead.companies.find((c) => c.companyRole === "Client" || c.companyRole === "ContractHolder" || c.companyRole === "Contract Holder");
    const feeTotal = inv.feeLineSnapshots.reduce((sum, s) => sum + parseFloat(s.currentBilling || "0"), 0);
    const additionalServicesTotal = (inv.additionalLineItemSnapshots || []).reduce((sum, s) => sum + (parseFloat(s.currentBilling || "0") || 0), 0);
    const hoursTotal = inv.hoursEntries.reduce((sum, h) => sum + parseFloat(h.hours) * parseFloat(h.ratePerHour), 0);
    const expenseTotal = inv.expenseEntries.reduce((sum, e) => {
      if (e.expenseType === "Mileage") return sum + parseFloat(e.milesTraveled || "0") * parseFloat(e.ratePerMile || "0");
      return sum + parseFloat(e.amount || "0");
    }, 0);
    const grandTotal = feeTotal + additionalServicesTotal + hoursTotal + expenseTotal;

    const fields: { name: string; value: string }[] = [
      { name: "invoice_number", value: String(inv.invoiceNumber) },
      { name: "invoice_date", value: fmtDate(inv.createdAt) },
      { name: "invoice_status", value: inv.status },
      { name: "project_name", value: lead.projectName },
      { name: "client_company", value: clientCompany?.companyName || "" },
      { name: "client_contact", value: clientCompany?.linkedContact?.fullName || "" },
      { name: "client_address", value: [clientCompany?.addressLine1, clientCompany?.city, clientCompany?.state].filter(Boolean).join(", ") },
      { name: "invoice_fee_total", value: fmt(feeTotal) },
      { name: "invoice_additional_services_total", value: fmt(additionalServicesTotal) },
      { name: "invoice_hours_total", value: fmt(hoursTotal) },
      { name: "invoice_expense_total", value: fmt(expenseTotal) },
      { name: "invoice_grand_total", value: fmt(grandTotal) },
    ];

    inv.feeLineSnapshots.forEach((s, i) => {
      const prefix = `fee_line_${i + 1}`;
      fields.push(
        { name: `${prefix}_consultant`, value: s.consultant },
        { name: `${prefix}_type`, value: s.feeType },
        { name: `${prefix}_base_fee`, value: s.feeType === "Fixed" ? fmt(s.baseFee) : "" },
        { name: `${prefix}_pct_complete`, value: s.feeType === "Fixed" ? `${parseFloat(s.percentComplete || "0").toFixed(0)}%` : "" },
        { name: `${prefix}_hours`, value: s.feeType === "Hourly" ? (s.hoursWorked || "0") : "" },
        { name: `${prefix}_rate`, value: s.feeType === "Hourly" ? fmt(s.ratePerHour) : "" },
        { name: `${prefix}_earned`, value: fmt(s.earned) },
        { name: `${prefix}_prev_billed`, value: fmt(s.previousBilling) },
        { name: `${prefix}_current`, value: fmt(s.currentBilling) },
      );
    });

    inv.hoursEntries.forEach((h, i) => {
      const prefix = `hours_entry_${i + 1}`;
      const amt = parseFloat(h.hours) * parseFloat(h.ratePerHour);
      fields.push(
        { name: `${prefix}_date`, value: h.date },
        { name: `${prefix}_description`, value: h.description },
        { name: `${prefix}_hours`, value: h.hours },
        { name: `${prefix}_rate`, value: fmt(h.ratePerHour) },
        { name: `${prefix}_amount`, value: fmt(amt) },
      );
    });

    inv.expenseEntries.forEach((e, i) => {
      const prefix = `expense_entry_${i + 1}`;
      const amt = e.expenseType === "Mileage"
        ? parseFloat(e.milesTraveled || "0") * parseFloat(e.ratePerMile || "0")
        : parseFloat(e.amount || "0");
      fields.push(
        { name: `${prefix}_date`, value: e.date },
        { name: `${prefix}_type`, value: e.expenseType },
        { name: `${prefix}_detail`, value: e.expenseType === "Mileage" ? `${e.milesTraveled} mi @ $${e.ratePerMile}/mi` : "" },
        { name: `${prefix}_amount`, value: fmt(amt) },
      );
    });

    return fields;
  };

  const handleGenerate = async () => {
    if (!invoice || !selectedTemplate) return;

    setIsGenerating(true);
    setDocumentError("");
    try {
      // Load firm data from the active workspace at generation time; stored field values may be stale or personal.
      type WorkspaceInvoiceProfile = {
        name?: string | null; phone?: string | null; email?: string | null;
        addressLine1?: string | null; addressLine2?: string | null; city?: string | null;
        state?: string | null; zip?: string | null; contactName?: string | null; contactTitle?: string | null;
      };
      const profile = await apiRequest<WorkspaceInvoiceProfile>("GET", "/api/profile").catch((error): WorkspaceInvoiceProfile => {
        if (error instanceof ApiError && error.status === 404) return {};
        throw error;
      });
      const firmMappings = [
        { name: "firm_name", value: profile.name || "" },
        { name: "firm_address", value: [profile.addressLine1, profile.addressLine2].filter(Boolean).join(", ") },
        { name: "firm_city", value: profile.city || "" },
        { name: "firm_state", value: profile.state || "" },
        { name: "firm_zip", value: profile.zip || "" },
        { name: "firm_phone", value: profile.phone || "" },
        { name: "firm_email", value: profile.email || "" },
        { name: "firm_contact_name", value: profile.contactName || "" },
        { name: "firm_contact_title", value: profile.contactTitle || "" },
      ];
      const fieldMappings = buildInvoiceFieldMappings(invoice);
      // Invoice and firm values are a per-generation projection. Never write these into
      // the user's personal field bank, where names may already contain saved content.
      const personalFields = await apiRequest<FieldValue[]>("GET", "/api/field-values");
      const fvByName = new Map(personalFields.map((fv) => [fv.name, fv]));
      const currentBuiltinFields = withBuiltinAliases(
        Object.fromEntries([...fieldMappings, ...firmMappings].map(({ name, value }) => [name, value])),
        personalFields.map((field) => field.name),
      );

      // Step 4: Parse template to discover its tags
      const parsed = await apiRequest<{ tags?: ParsedTag[]; allTags?: ParsedTag[] }>("POST", "/api/templates/parse", {
        fileId: selectedTemplate.id,
      });
      const parsedTags = parsed.tags ?? parsed.allTags ?? [];

      // Exact current invoice/firm values take precedence; otherwise preserve saved field mappings.
      const tagMappings = parsedTags.map((tag: ParsedTag) => {
        if (tag.tagType === "field") {
          if (Object.hasOwn(currentBuiltinFields, tag.name)) {
            return {
              tagName: tag.name,
              tagType: "field" as const,
              snippetId: null,
              customContent: currentBuiltinFields[tag.name],
              fieldValueId: null,
            };
          }
          const fv = fvByName.get(tag.name);
          return {
            tagName: tag.name,
            tagType: "field" as const,
            snippetId: null,
            customContent: fv ? null : "",
            fieldValueId: fv?.id ?? null,
          };
        }
        return {
          tagName: tag.name,
          tagType: "content" as const,
          snippetId: null,
          customContent: "",
          fieldValueId: null,
        };
      });

      // Step 5: Generate the document
      const outputName = `Invoice_${invoice.invoiceNumber}_${lead.projectName.replace(/\s+/g, "_")}`;
      const { documentUrl } = await apiRequest<{ documentUrl: string }>("POST", "/api/documents/generate", {
        templateId: selectedTemplate.id,
        templateName: selectedTemplate.name,
        outputName,
        tagMappings,
        sectionOrder: [],
      });

      // Step 6: Auto-save the document URL to this invoice
      await apiRequest("PATCH", `/api/invoices/${invoiceId}/doc-url`, { docUrl: documentUrl });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/invoices", invoiceId] }),
        queryClient.invalidateQueries({ queryKey: ["/api/leads", leadId, "invoices"] }),
      ]);
      setShowGeneratePanel(false);
      setSelectedTemplate(null);
      toast({ title: "Invoice document generated", description: "The document has been linked to this invoice." });
    } catch {
      setDocumentError("The document service could not complete the request. Confirm Google Docs access and try again.");
      toast({ title: "Document generation failed", description: "Check Google Docs access and retry.", variant: "destructive" });
    } finally {
      setIsGenerating(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (isError) {
    return <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm"><p>Invoice details could not load.</p><Button className="mt-3" size="sm" variant="outline" onClick={() => void refetch()}>Retry invoice</Button></div>;
  }
  if (!invoice) {
    return <p className="text-muted-foreground text-sm">Invoice not found.</p>;
  }

  const status = invoice.status as InvoiceStatus;
  const nextStatus = NEXT_STATUS[status];

  const feeCurrentTotal = invoice.feeLineSnapshots.reduce((sum, s) => sum + parseFloat(s.currentBilling || "0"), 0);
  const feePrevTotal = invoice.feeLineSnapshots.reduce((sum, s) => sum + parseFloat(s.previousBilling || "0"), 0);
  const asCurrentTotal = invoice.additionalLineItemSnapshots.reduce((sum, s) => sum + (parseFloat(s.currentBilling || "0") || 0), 0);
  const hoursTotal = invoice.hoursEntries.reduce((sum, h) => sum + parseFloat(h.hours) * parseFloat(h.ratePerHour), 0);
  const expenseTotal = invoice.expenseEntries.reduce((sum, e) => {
    if (e.expenseType === "Mileage") return sum + parseFloat(e.milesTraveled || "0") * parseFloat(e.ratePerMile || "0");
    return sum + parseFloat(e.amount || "0");
  }, 0);
  const grandTotal = feeCurrentTotal + asCurrentTotal + hoursTotal + expenseTotal;
  const hasPriorBilling = feePrevTotal > 0;

  return (
    <div className="rounded-lg border border-l-2 border-l-foreground/60 bg-muted/20 p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="sticky top-0 z-10 -mx-4 -mt-4 px-4 py-3 sm:-mx-5 sm:-mt-5 sm:px-5 rounded-t-lg border-b bg-card/95 backdrop-blur flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={isGenerating || statusMutation.isPending || deleteMutation.isPending} onClick={() => { if (dirty && !window.confirm("Leave invoice details? Unsaved document setup will be discarded.")) return; dirtyCallback.current?.(false); onBack(); }} data-testid="button-back-from-invoice">
            <ArrowLeft className="w-3.5 h-3.5" />
            Invoices
          </Button>
          <span className="text-muted-foreground text-xs">/</span>
          <span className="text-sm font-semibold truncate">{invoice.invoiceNumber}</span>
        </div>
        <div className="flex items-center gap-2">
          {invoice.docUrl ? (
            <a href={invoice.docUrl} target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm" data-testid="button-view-invoice-doc">
                <ExternalLink className="w-4 h-4" />
                View Doc
              </Button>
            </a>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={(!billingAllowed && !showGeneratePanel) || isGenerating || statusMutation.isPending || deleteMutation.isPending}
            onClick={() => {
              if (showGeneratePanel) {
                if (dirty && !window.confirm("Close document setup and discard the selected template?")) return;
                setSelectedTemplate(null);
                setShowGeneratePanel(false);
              } else {
                if (guardedDirty) { setEditorNotice("Finish or cancel the open project edit before starting document setup."); return; }
                setEditorNotice("");
                setShowGeneratePanel(true);
              }
            }}
            data-testid="button-generate-invoice-doc"
          >
            <FileText className="w-4 h-4" />
            {invoice.docUrl ? "Regenerate Doc" : "Generate Doc"}
            <ChevronDown className="w-3 h-3 ml-1" />
          </Button>
          {isOwner && <Button variant="outline" size="sm" disabled={!billingAllowed} onClick={() => setShowDeleteConfirm(true)} data-testid="button-delete-invoice">
            <Trash2 className="w-4 h-4 text-destructive" />
          </Button>}
        </div>
      </div>
      {!billingAllowed && <p role="status" className="rounded-md border border-amber-500/30 bg-amber-50/60 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-100">The project is no longer Active or Completed. Invoice details remain available, but billing changes and document generation are paused until the stage is restored.</p>}
      {editorNotice && <p role="status" className="rounded-md border border-amber-500/30 bg-amber-50/60 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-100">{editorNotice}</p>}

      {/* Integrated doc generation panel */}
      {showGeneratePanel && (
        <div className="rounded-md border bg-card p-4 space-y-3">
          <p className="text-sm font-medium">Generate Invoice Document</p>
          <p className="text-xs text-muted-foreground">
            Select a Google Docs template. Invoice data will be automatically mapped to template tags
            (e.g. <code className="font-mono">{"{{invoice_number}}"}</code> / <code className="font-mono">{"{{inv_number}}"}</code>, <code className="font-mono">{"{{invoice_grand_total}}"}</code> / <code className="font-mono">{"{{inv_total}}"}</code>).
            The generated document URL will be saved to this invoice.
          </p>
          <div className="flex gap-2 items-end flex-wrap">
            <div className="flex-1 min-w-48 space-y-1">
              <p className="text-xs text-muted-foreground">Template</p>
              <GoogleDocsPicker selected={selectedTemplate} onSelect={setSelectedTemplate} />
            </div>
            <Button
              size="sm"
              onClick={handleGenerate}
              disabled={!billingAllowed || !selectedTemplate || isGenerating}
              data-testid="button-confirm-generate-doc"
            >
              {isGenerating ? "Generating…" : "Generate & Save"}
            </Button>
            <Button variant="ghost" size="sm" disabled={isGenerating} onClick={() => { if (dirty && !window.confirm("Discard the selected invoice document template?")) return; setSelectedTemplate(null); setShowGeneratePanel(false); }} data-testid="button-cancel-generate">
              Cancel
            </Button>
          </div>
          {documentError && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">Document was not generated. {documentError} Your invoice remains unchanged. Check the template or permissions and retry.</p>}
        </div>
      )}

      {/* Invoice header card */}
      <div className="rounded-md border bg-card p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Badge variant="secondary" className={STATUS_COLORS[status]} data-testid="badge-invoice-status">
                {status}
              </Badge>
            </div>
            <h2 className="text-lg font-semibold" data-testid="text-invoice-number">Invoice #{invoice.invoiceNumber}</h2>
            <p className="text-sm text-muted-foreground">{lead.projectName}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">This Invoice</p>
            <p className="text-xl font-semibold" data-testid="text-invoice-grand-total">{fmt(grandTotal)}</p>
            {hasPriorBilling && (
              <p className="text-xs text-muted-foreground">Prior Billed: {fmt(feePrevTotal)}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 pt-3 border-t text-sm">
          <div>
            <p className="text-xs text-muted-foreground mb-0.5">Date Created</p>
            <p>{fmtDate(invoice.createdAt)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-0.5">Status</p>
            <p>{status}</p>
          </div>
          {invoice.notes && (
            <div className="col-span-2">
              <p className="text-xs text-muted-foreground mb-0.5">Notes</p>
              <p className="text-sm text-muted-foreground">{invoice.notes}</p>
            </div>
          )}
        </div>

        {nextStatus && (
          <div className="pt-3 border-t">
            <Button
              size="sm"
              onClick={() => statusMutation.mutate(nextStatus)}
              disabled={!billingAllowed || statusMutation.isPending}
              data-testid={`button-advance-status-${nextStatus.toLowerCase()}`}
            >
              Mark as {nextStatus}
            </Button>
          </div>
        )}
      </div>

      {/* Fee breakdown snapshot */}
      {invoice.feeLineSnapshots.length > 0 && (
        <div className="rounded-md border bg-card">
          <div className="px-4 py-3 border-b">
            <h3 className="text-sm font-semibold">Fee Breakdown</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/30">
                  <th className="text-left px-4 py-2 font-medium text-muted-foreground text-xs">Consultant</th>
                  <th className="text-right px-4 py-2 font-medium text-muted-foreground text-xs">Base Fee</th>
                  <th className="text-right px-4 py-2 font-medium text-muted-foreground text-xs">% / Hrs</th>
                  <th className="text-right px-4 py-2 font-medium text-muted-foreground text-xs">Earned</th>
                  {hasPriorBilling && (
                    <th className="text-right px-4 py-2 font-medium text-muted-foreground text-xs">Prev Billed</th>
                  )}
                  <th className="text-right px-4 py-2 font-medium text-muted-foreground text-xs">This Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {invoice.feeLineSnapshots.map((s) => (
                  <tr key={s.id} data-testid={`row-snapshot-${s.id}`}>
                    <td className="px-4 py-2.5">{s.consultant}</td>
                    <td className="px-4 py-2.5 text-right text-muted-foreground">
                      {s.feeType === "Hourly" ? <span className="italic text-xs">Hourly</span> : fmt(s.baseFee)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {s.feeType === "Fixed"
                        ? `${parseFloat(s.percentComplete || "0").toFixed(0)}%`
                        : `${parseFloat(s.hoursWorked || "0")}h @ ${fmt(s.ratePerHour)}`
                      }
                    </td>
                    <td className="px-4 py-2.5 text-right">{fmt(s.earned)}</td>
                    {hasPriorBilling && (
                      <td className="px-4 py-2.5 text-right text-muted-foreground">{fmt(s.previousBilling)}</td>
                    )}
                    <td className="px-4 py-2.5 text-right font-medium">{fmt(s.currentBilling)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/10">
                  <td colSpan={hasPriorBilling ? 6 : 5} className="px-4 py-2.5 text-sm font-medium text-right">Fee Subtotal</td>
                  <td className="px-4 py-2.5 text-right font-semibold">{fmt(feeCurrentTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {invoice.additionalLineItemSnapshots.length > 0 && (
        <div className="rounded-md border bg-card">
          <div className="px-4 py-3 border-b flex items-center justify-between gap-3">
            <div><h3 className="text-sm font-semibold">Additional Services</h3><p className="text-xs text-muted-foreground">Proposal line-item billing snapshot</p></div>
            <span className="text-sm font-semibold">{fmt(asCurrentTotal)}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b bg-muted/30">
                <th className="px-4 py-2 text-left text-xs font-medium text-muted-foreground">Scope of Services</th>
                <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">Fee</th>
                <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">Previously billed</th>
                <th className="px-4 py-2 text-right text-xs font-medium text-muted-foreground">This invoice</th>
              </tr></thead>
              <tbody className="divide-y">{invoice.additionalLineItemSnapshots.map(snapshot => (
                <tr key={snapshot.id}>
                  <td className="px-4 py-3">{snapshot.description}</td>
                  <td className="px-3 py-3 text-right text-muted-foreground">{snapshot.amount ? fmt(snapshot.amount) : "—"}</td>
                  <td className="px-3 py-3 text-right text-muted-foreground">{snapshot.previousBilling ? fmt(snapshot.previousBilling) : "—"}</td>
                  <td className="px-4 py-3 text-right font-medium">{fmt(snapshot.currentBilling)}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr className="border-t bg-muted/10"><td colSpan={3} className="px-4 py-2.5 text-right text-sm font-medium">Additional Services Subtotal</td><td className="px-4 py-2.5 text-right font-semibold">{fmt(asCurrentTotal)}</td></tr></tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Hours entries */}
      {invoice.hoursEntries.length > 0 && (
        <div className="rounded-md border bg-card">
          <div className="px-4 py-3 border-b">
            <h3 className="text-sm font-semibold">Hours Entries</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/30">
                  <th className="text-left px-4 py-2 font-medium text-muted-foreground text-xs">Date</th>
                  <th className="text-left px-4 py-2 font-medium text-muted-foreground text-xs">Description</th>
                  <th className="text-right px-4 py-2 font-medium text-muted-foreground text-xs">Hours</th>
                  <th className="text-right px-4 py-2 font-medium text-muted-foreground text-xs">Rate</th>
                  <th className="text-right px-4 py-2 font-medium text-muted-foreground text-xs">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {invoice.hoursEntries.map((h) => {
                  const amt = parseFloat(h.hours) * parseFloat(h.ratePerHour);
                  return (
                    <tr key={h.id} data-testid={`row-hours-${h.id}`}>
                      <td className="px-4 py-2.5 text-muted-foreground">{h.date}</td>
                      <td className="px-4 py-2.5">{h.description}</td>
                      <td className="px-4 py-2.5 text-right">{h.hours}</td>
                      <td className="px-4 py-2.5 text-right text-muted-foreground">{fmt(h.ratePerHour)}/hr</td>
                      <td className="px-4 py-2.5 text-right font-medium">{fmt(amt)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/10">
                  <td colSpan={4} className="px-4 py-2.5 text-sm font-medium text-right">Hours Subtotal</td>
                  <td className="px-4 py-2.5 text-right font-semibold">{fmt(hoursTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Expense entries */}
      {invoice.expenseEntries.length > 0 && (
        <div className="rounded-md border bg-card">
          <div className="px-4 py-3 border-b">
            <h3 className="text-sm font-semibold">Expense Entries</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/30">
                  <th className="text-left px-4 py-2 font-medium text-muted-foreground text-xs">Date</th>
                  <th className="text-left px-4 py-2 font-medium text-muted-foreground text-xs">Type</th>
                  <th className="text-right px-4 py-2 font-medium text-muted-foreground text-xs">Detail</th>
                  <th className="text-right px-4 py-2 font-medium text-muted-foreground text-xs">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {invoice.expenseEntries.map((e) => {
                  const amt = e.expenseType === "Mileage"
                    ? parseFloat(e.milesTraveled || "0") * parseFloat(e.ratePerMile || "0")
                    : parseFloat(e.amount || "0");
                  return (
                    <tr key={e.id} data-testid={`row-expense-${e.id}`}>
                      <td className="px-4 py-2.5 text-muted-foreground">{e.date}</td>
                      <td className="px-4 py-2.5">{e.expenseType}</td>
                      <td className="px-4 py-2.5 text-right text-muted-foreground text-xs">
                        {e.expenseType === "Mileage" ? `${e.milesTraveled} mi @ $${e.ratePerMile}/mi` : ""}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium">{fmt(amt)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/10">
                  <td colSpan={3} className="px-4 py-2.5 text-sm font-medium text-right">Expense Subtotal</td>
                  <td className="px-4 py-2.5 text-right font-semibold">{fmt(expenseTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Grand total */}
      <div className="rounded-md border bg-card p-4">
        <div className="flex justify-between items-center text-base font-semibold">
          <span>Invoice Total</span>
          <span data-testid="text-invoice-final-total">{fmt(grandTotal)}</span>
        </div>
      </div>

      {/* Delete confirm */}
      {isOwner && <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Invoice</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete Invoice #{invoice.invoiceNumber}? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              disabled={!billingAllowed || deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground"
              data-testid="button-confirm-delete-invoice"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
    </div>
  );
}
