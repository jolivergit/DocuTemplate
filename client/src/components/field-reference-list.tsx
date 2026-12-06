import { useMemo, useState } from "react";
import { Loader2, Clipboard, Edit2, Variable } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import type { FieldValue } from "@shared/schema";
import { filterFieldReference, type FieldReferenceFilter, type FieldReferenceRow } from "@/lib/field-reference";

interface FieldReferenceListProps {
  rows: FieldReferenceRow[];
  searchQuery: string;
  selectedTag: string | null;
  selectedTagType: string | null;
  onFieldValueSelect: (fieldValue: FieldValue) => void;
  onFieldValueEdit: (fieldValue: FieldValue) => void;
}

export function FieldReferenceList({
  rows, searchQuery, selectedTag, selectedTagType, onFieldValueSelect, onFieldValueEdit,
}: FieldReferenceListProps) {
  const { toast } = useToast();
  const [kind, setKind] = useState<FieldReferenceFilter>("all");
  const [copying, setCopying] = useState<string | null>(null);
  const filteredRows = useMemo(() => filterFieldReference(rows, searchQuery, kind), [rows, searchQuery, kind]);
  const canSelect = Boolean(selectedTag && selectedTagType === "field");

  const copyToken = async (row: FieldReferenceRow) => {
    setCopying(row.key);
    try {
      await navigator.clipboard.writeText(row.token);
      toast({ title: "Tag copied", description: `${row.token} is ready to paste.` });
    } catch {
      toast({
        title: "Could not copy tag",
        description: "Clipboard access was unavailable. Select and copy the tag manually.",
        variant: "destructive",
      });
    } finally {
      setCopying(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b px-3 py-2">
        <Tabs value={kind} onValueChange={(value) => setKind(value as FieldReferenceFilter)}>
          <TabsList className="grid h-9 w-full grid-cols-3" aria-label="Filter fields">
            <TabsTrigger value="all" data-testid="filter-fields-all">All</TabsTrigger>
            <TabsTrigger value="automatic" data-testid="filter-fields-automatic">Automatic</TabsTrigger>
            <TabsTrigger value="custom" data-testid="filter-fields-custom">Custom</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="flex-1 overflow-y-auto">
        {filteredRows.length === 0 ? (
          <div className="flex min-h-56 flex-col items-center justify-center px-6 py-12 text-center">
            <Variable className="mb-3 h-10 w-10 text-muted-foreground" aria-hidden="true" />
            <p className="mb-1 text-sm font-medium" data-testid="text-no-fields-title">No matching fields</p>
            <p className="max-w-xs text-xs text-muted-foreground" data-testid="text-no-fields-description">
              {searchQuery ? "Try another search or filter." : "Add a custom field, or prepare a proposal to load automatic values."}
            </p>
          </div>
        ) : (
          <div className="space-y-2 p-2">
            {filteredRows.map((row) => {
              const selectable = canSelect && Boolean(row.fieldValue);
              return (
                <article
                  key={row.key}
                  className={`rounded-lg border bg-card p-3 transition-colors ${selectable ? "hover:bg-muted/50" : ""}`}
                  data-testid={`card-field-reference-${row.key}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`min-w-0 flex-1 ${selectable ? "cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" : ""}`}
                      onClick={() => selectable && row.fieldValue && onFieldValueSelect(row.fieldValue)}
                      onKeyDown={(event) => {
                        if (selectable && (event.key === "Enter" || event.key === " ")) {
                          event.preventDefault();
                          row.fieldValue && onFieldValueSelect(row.fieldValue);
                        }
                      }}
                      role={selectable ? "button" : undefined}
                      tabIndex={selectable ? 0 : undefined}
                      aria-label={selectable ? `Select ${row.label} to map to the selected tag` : undefined}
                    >
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-semibold leading-snug" data-testid={`text-field-label-${row.key}`}>{row.label}</h3>
                        <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-normal" data-testid={`badge-field-source-${row.key}`}>
                          {row.source}
                        </Badge>
                        {row.status !== "loaded" && (
                          <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal">
                            {row.status === "blank" ? "Not set" : "Reference"}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed text-muted-foreground" data-testid={`text-field-description-${row.key}`}>
                        {row.description}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <code className="break-all rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]" data-testid={`text-field-token-${row.key}`}>
                          {row.token}
                        </code>
                        {row.aliases.map(alias => (
                          <code key={alias} className="break-all font-mono text-[10px] text-muted-foreground" data-testid={`text-field-alias-${row.key}`}>
                            alias: {"{{"}{alias}{"}}"}
                          </code>
                        ))}
                      </div>
                      {row.status === "loaded" && row.fieldValue && (
                        <p className="mt-2 break-words text-sm text-foreground" data-testid={`text-field-current-value-${row.key}`}>
                          <span className="mr-1 text-[10px] uppercase tracking-wide text-muted-foreground">{row.source === "Generated table" ? "Output" : "Current value"}</span>
                          {row.source === "Generated table" ? "Generated when you create the document." : row.fieldValue.value}
                        </p>
                      )}
                      {row.status === "reference" && (
                        <p className="mt-2 text-xs text-muted-foreground" data-testid={`text-field-hint-${row.key}`}>{row.hint}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={`Copy ${row.token}`}
                        title="Copy tag"
                        data-testid={`button-copy-field-tag-${row.key}`}
                        disabled={copying === row.key}
                        onClick={(event) => {
                          event.stopPropagation();
                          void copyToken(row);
                        }}
                      >
                        {copying === row.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clipboard className="h-4 w-4" />}
                      </Button>
                      {row.kind === "custom" && row.fieldValue && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          aria-label={`Edit ${row.label}`}
                          title="Edit field"
                          data-testid={`button-edit-field-value-${row.fieldValue.id}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            onFieldValueEdit(row.fieldValue!);
                          }}
                        >
                          <Edit2 className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
      <div className="flex-shrink-0 border-t p-3">
        <p className="text-xs text-muted-foreground" data-testid="text-total-fields">
          {filteredRows.length} of {rows.length} fields
        </p>
      </div>
    </div>
  );
}
