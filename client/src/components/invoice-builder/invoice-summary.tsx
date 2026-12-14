import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { fmt } from "./types";

interface Props {
  feeSubtotal: number;
  asSubtotal: number;
  hoursSubtotal: number;
  expenseSubtotal: number;
  attachedHoursSubtotal: number;
  attachedExpensesSubtotal: number;
  grandTotal: number;
  notes: string;
  onNotesChange: (value: string) => void;
  onCancel?: () => void;
  onSubmit: () => void;
  isPending: boolean;
  isBlocked?: boolean;
}

export function InvoiceSummary({
  feeSubtotal,
  asSubtotal,
  hoursSubtotal,
  expenseSubtotal,
  attachedHoursSubtotal,
  attachedExpensesSubtotal,
  grandTotal,
  notes,
  onNotesChange,
  onCancel,
  onSubmit,
  isPending,
  isBlocked = false,
}: Props) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
      <div className="rounded-md border bg-card">
        <div className="px-4 py-3 border-b">
          <Label htmlFor="invoice-notes-input" className="text-sm font-semibold">Notes (optional)</Label>
        </div>
        <div className="p-4">
          <Textarea
            id="invoice-notes-input"
            value={notes}
            onChange={(e) => onNotesChange(e.target.value)}
            placeholder="Internal notes for this invoice…"
            rows={4}
            data-testid="input-invoice-notes"
          />
        </div>
      </div>

      <div className="rounded-md border bg-card">
        <div className="px-4 py-3 border-b flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Invoice Summary</h3>
          <div className="flex items-center gap-2">
            {onCancel && (
              <Button
                size="sm"
                variant="outline"
                onClick={onCancel}
                disabled={isPending}
                data-testid="button-cancel-invoice"
              >
                Cancel
              </Button>
            )}
            <Button
              size="sm"
              onClick={onSubmit}
              disabled={isPending || isBlocked}
              data-testid="button-create-invoice"
            >
              {isPending ? "Saving…" : "Save Draft"}
            </Button>
          </div>
        </div>
        <div className="p-4 space-y-3">
          <div className="space-y-1.5">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Fee Services</span>
              <span className="tabular-nums">{fmt(feeSubtotal)}</span>
            </div>
            {asSubtotal > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Additional Services</span>
                <span className="tabular-nums">{fmt(asSubtotal)}</span>
              </div>
            )}
            {hoursSubtotal > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Additional Hours</span>
                <span className="tabular-nums">{fmt(hoursSubtotal)}</span>
              </div>
            )}
            {attachedHoursSubtotal > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Attached Hours</span>
                <span className="tabular-nums">{fmt(attachedHoursSubtotal)}</span>
              </div>
            )}
            {expenseSubtotal > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Expenses</span>
                <span className="tabular-nums">{fmt(expenseSubtotal)}</span>
              </div>
            )}
            {attachedExpensesSubtotal > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Attached Expenses</span>
                <span className="tabular-nums">{fmt(attachedExpensesSubtotal)}</span>
              </div>
            )}
          </div>
          <div className="flex justify-between items-center pt-2 border-t font-semibold">
            <span>Invoice Total</span>
            <span className="tabular-nums" data-testid="text-invoice-summary-total">{fmt(grandTotal)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
