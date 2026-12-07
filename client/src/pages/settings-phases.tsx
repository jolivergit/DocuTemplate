import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Archive, ArchiveRestore, CheckCircle2, FileText, Plus, Trash2 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useWorkspace } from "@/lib/workspace";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { RichTextDisplay, RichTextEditor } from "@/components/ui/rich-text-editor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ContentSnippet, WorkspaceStandardPhase } from "@shared/schema";

interface PhaseDraft {
  name: string;
  defaultTimeline: string;
  scopeHtml: string;
  noNarrative: boolean;
}

const emptyDraft: PhaseDraft = {
  name: "",
  defaultTimeline: "",
  scopeHtml: "",
  noNarrative: false,
};

function statusLabel(phase: WorkspaceStandardPhase): { label: string; ready: boolean } {
  if (phase.noNarrative) return { label: "No narrative", ready: true };
  if (phase.scopeHtml && phase.scopeHtml.trim()) return { label: "Scope ready", ready: true };
  return { label: "No wording yet", ready: false };
}

export default function StandardPhasesSettingsPage() {
  const workspace = useWorkspace();
  const qc = useQueryClient();
  const { toast } = useToast();
  const canEdit = workspace.isOwner;

  const [adding, setAdding] = useState(false);
  const [newDraft, setNewDraft] = useState<PhaseDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<PhaseDraft>(emptyDraft);

  const { data: phases = [], isLoading, isError, refetch } = useQuery<WorkspaceStandardPhase[]>({
    queryKey: ["/api/standard-phases", workspace.active.id],
    queryFn: () => apiRequest<WorkspaceStandardPhase[]>("GET", "/api/standard-phases"),
    staleTime: 0,
  });

  const { data: snippets = [] } = useQuery<ContentSnippet[]>({
    queryKey: ["/api/content-snippets"],
    enabled: canEdit,
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/standard-phases"] });

  const createPhase = useMutation({
    mutationFn: (draft: PhaseDraft) =>
      apiRequest<WorkspaceStandardPhase>("POST", "/api/standard-phases", {
        name: draft.name.trim(),
        defaultTimeline: draft.defaultTimeline.trim() || null,
        scopeHtml: draft.noNarrative ? "" : draft.scopeHtml,
        noNarrative: draft.noNarrative,
      }),
    onSuccess: async () => {
      await refresh();
      setAdding(false);
      setNewDraft(emptyDraft);
      toast({ title: "Standard phase added" });
    },
    onError: (e: Error) => toast({ title: "Could not add standard phase", description: e.message, variant: "destructive" }),
  });

  const updatePhase = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      apiRequest<WorkspaceStandardPhase>("PATCH", `/api/standard-phases/${id}`, body),
    onSuccess: async () => {
      await refresh();
      setEditingId(null);
      toast({ title: "Standard phase saved" });
    },
    onError: (e: Error) => toast({ title: "Could not save standard phase", description: e.message, variant: "destructive" }),
  });

  const reorder = useMutation({
    mutationFn: (ids: string[]) =>
      apiRequest<WorkspaceStandardPhase[]>("POST", "/api/standard-phases/reorder", { ids }),
    onSuccess: refresh,
    onError: (e: Error) => toast({ title: "Could not reorder phases", description: e.message, variant: "destructive" }),
  });

  const removePhase = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/standard-phases/${id}`),
    onSuccess: async () => {
      await refresh();
      toast({ title: "Standard phase deleted" });
    },
    onError: (e: Error) => toast({ title: "Could not delete standard phase", description: e.message, variant: "destructive" }),
  });

  const sorted = [...phases].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const pending = createPhase.isPending || updatePhase.isPending || reorder.isPending || removePhase.isPending;

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= sorted.length || pending) return;
    const next = [...sorted];
    [next[index], next[target]] = [next[target], next[index]];
    reorder.mutate(next.map((p) => p.id));
  };

  const applySnippetToDraft = (
    snippetId: string,
    setter: (updater: (current: PhaseDraft) => PhaseDraft) => void,
  ) => {
    const snippet = snippets.find((s) => s.id === snippetId);
    if (!snippet) return;
    setter((current) => ({
      ...current,
      scopeHtml: snippet.content,
      noNarrative: false,
    }));
  };

  const renderDraftForm = (
    draft: PhaseDraft,
    setDraft: (updater: (current: PhaseDraft) => PhaseDraft) => void,
    onSave: () => void,
    onCancel: () => void,
    saveLabel: string,
    testPrefix: string,
  ) => (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5 text-xs font-medium">
          Phase name
          <Input
            value={draft.name}
            onChange={(e) => setDraft((c) => ({ ...c, name: e.target.value }))}
            placeholder="e.g. Schematic Design"
            maxLength={200}
            data-testid={`input-${testPrefix}-name`}
          />
        </label>
        <label className="grid gap-1.5 text-xs font-medium">
          Default timeline <span className="font-normal text-muted-foreground">(optional)</span>
          <Input
            value={draft.defaultTimeline}
            onChange={(e) => setDraft((c) => ({ ...c, defaultTimeline: e.target.value }))}
            placeholder="e.g. 4 weeks or 6–8 weeks"
            maxLength={200}
            data-testid={`input-${testPrefix}-timeline`}
          />
        </label>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium">Default scope wording</span>
          {snippets.length > 0 && (
            <Select
              value=""
              onValueChange={(snippetId) => applySnippetToDraft(snippetId, setDraft)}
            >
              <SelectTrigger className="h-8 w-64 text-xs" data-testid={`select-${testPrefix}-snippet`}>
                <SelectValue placeholder="Copy from Content Library…" />
              </SelectTrigger>
              <SelectContent>
                {snippets.map((snippet) => (
                  <SelectItem key={snippet.id} value={snippet.id} className="text-xs">
                    {snippet.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
          <input
            type="checkbox"
            checked={draft.noNarrative}
            onChange={(e) => setDraft((c) => ({ ...c, noNarrative: e.target.checked }))}
            className="h-3.5 w-3.5 rounded border-input"
          />
          This phase intentionally has no scope narrative
        </label>

        {!draft.noNarrative && (
          <RichTextEditor
            content={draft.scopeHtml}
            onChange={(html) => setDraft((c) => ({ ...c, scopeHtml: html }))}
            placeholder="Write the standard scope of services for this phase, or copy an existing snippet from your Content Library above…"
          />
        )}
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={onSave}
          disabled={pending || !draft.name.trim()}
          data-testid={`button-${testPrefix}-save`}
        >
          {pending ? "Saving…" : saveLabel}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg font-semibold">Standard Phases</h1>
            <p className="text-sm text-muted-foreground">
              Define your firm’s reusable phases and default scope wording once. When someone adds a standard phase to a project, its scope wording loads automatically into the project and new proposals. Updating a standard phase never rewrites existing projects or sent proposals.
            </p>
          </div>
          {canEdit && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditingId(null);
                setAdding(true);
              }}
              disabled={adding || pending}
              data-testid="button-add-standard-phase"
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Add phase
            </Button>
          )}
        </div>

        {!canEdit && (
          <p className="rounded-md border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
            Only firm owners can edit standard phases. You can use any active standard phase when setting up projects.
          </p>
        )}

        {adding && canEdit && (
          <section className="rounded-lg border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">New standard phase</h2>
            {renderDraftForm(
              newDraft,
              setNewDraft,
              () => createPhase.mutate(newDraft),
              () => {
                setAdding(false);
                setNewDraft(emptyDraft);
              },
              "Create phase",
              "new-standard-phase",
            )}
          </section>
        )}

        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-20 w-full rounded-lg" />
            <Skeleton className="h-20 w-full rounded-lg" />
            <Skeleton className="h-20 w-full rounded-lg" />
          </div>
        ) : isError ? (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 space-y-2">
            <p className="text-sm font-medium">Could not load standard phases.</p>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : sorted.length === 0 ? (
          <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No standard phases configured yet.
          </div>
        ) : (
          <div className="space-y-3">
            {sorted.map((phase, index) => {
              const status = statusLabel(phase);
              const isEditing = editingId === phase.id;
              return (
                <article
                  key={phase.id}
                  className={`rounded-lg border bg-card p-4 ${phase.archived ? "opacity-65" : ""}`}
                  data-testid={`card-standard-phase-${phase.id}`}
                >
                  {isEditing ? (
                    renderDraftForm(
                      editDraft,
                      setEditDraft,
                      () =>
                        updatePhase.mutate({
                          id: phase.id,
                          body: {
                            name: editDraft.name.trim(),
                            defaultTimeline: editDraft.defaultTimeline.trim() || null,
                            scopeHtml: editDraft.noNarrative ? "" : editDraft.scopeHtml,
                            noNarrative: editDraft.noNarrative,
                          },
                        }),
                      () => setEditingId(null),
                      "Save changes",
                      "edit-standard-phase",
                    )
                  ) : (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <h2 className="text-sm font-semibold">{phase.name}</h2>
                          {phase.defaultTimeline && (
                            <span className="text-xs text-muted-foreground">{phase.defaultTimeline}</span>
                          )}
                          <Badge variant={status.ready ? "secondary" : "outline"} className="text-xs gap-1">
                            {status.ready ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <FileText className="h-3 w-3" />
                            )}
                            {status.label}
                          </Badge>
                          {phase.archived && <Badge variant="secondary">Archived</Badge>}
                        </div>
                        {canEdit && (
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={`Move ${phase.name} up`}
                              disabled={pending || index === 0}
                              onClick={() => move(index, -1)}
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={`Move ${phase.name} down`}
                              disabled={pending || index === sorted.length - 1}
                              onClick={() => move(index, 1)}
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              disabled={pending}
                              onClick={() => {
                                setAdding(false);
                                setEditingId(phase.id);
                                setEditDraft({
                                  name: phase.name,
                                  defaultTimeline: phase.defaultTimeline ?? "",
                                  scopeHtml: phase.scopeHtml ?? "",
                                  noNarrative: phase.noNarrative,
                                });
                              }}
                              data-testid={`button-edit-standard-phase-${phase.id}`}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={phase.archived ? `Restore ${phase.name}` : `Archive ${phase.name}`}
                              disabled={pending}
                              onClick={() =>
                                updatePhase.mutate({ id: phase.id, body: { archived: !phase.archived } })
                              }
                            >
                              {phase.archived ? (
                                <ArchiveRestore className="h-3.5 w-3.5" />
                              ) : (
                                <Archive className="h-3.5 w-3.5" />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              aria-label={`Delete ${phase.name}`}
                              disabled={pending}
                              onClick={() => {
                                if (window.confirm(`Delete "${phase.name}" from Standard Phases? Existing projects and proposals will not be affected.`)) {
                                  removePhase.mutate(phase.id);
                                }
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        )}
                      </div>
                      {!phase.noNarrative && phase.scopeHtml && phase.scopeHtml.trim() && (
                        <div className="rounded-md border bg-muted/20 p-2.5 text-xs text-muted-foreground max-h-36 overflow-y-auto">
                          <RichTextDisplay content={phase.scopeHtml} />
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
