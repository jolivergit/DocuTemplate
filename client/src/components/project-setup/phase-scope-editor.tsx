import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BookOpen, Check, RotateCw } from "lucide-react";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { WorkspaceStandardPhase } from "@shared/schema";
import type { WorkPhase } from "@shared/project-work";

type ScopeCopy = { html: string; noNarrative: boolean; sourceTitle?: string; sourceSnippetId?: string; copiedAt?: string };
type ScopedPhase = WorkPhase & { scopeCopy?: ScopeCopy | null };

export function PhaseScopeEditor({
  leadId, phase, disabled = false, onDirtyChange, onPendingChange,
}: {
  leadId: number;
  phase: WorkPhase;
  disabled?: boolean;
  onDirtyChange?: (phaseId: string, dirty: boolean) => void;
  onPendingChange?: (phaseId: string, pending: boolean) => void;
}) {
  const scoped = phase as ScopedPhase;
  const saved = scoped.scopeCopy ?? null;
  const [html, setHtml] = useState(saved?.html ?? "");
  const [noNarrative, setNoNarrative] = useState(saved?.noNarrative ?? false);
  const [standardPhaseId, setStandardPhaseId] = useState("");
  const [editorRevision, setEditorRevision] = useState(0);
  const [error, setError] = useState("");
  const [reloadError, setReloadError] = useState("");
  const [reloading, setReloading] = useState(false);
  const [conflictVersion, setConflictVersion] = useState<number | null>(null);
  const [baseline, setBaseline] = useState(() => ({
    html: saved?.html ?? "",
    noNarrative: saved?.noNarrative ?? false,
    version: phase.version,
    copy: saved,
  }));
  const { data: standardPhases = [], isLoading, isError, refetch } = useQuery<WorkspaceStandardPhase[]>({
    queryKey: ["/api/standard-phases"],
    queryFn: () => apiRequest<WorkspaceStandardPhase[]>("GET", "/api/standard-phases"),
  });
  const readyStandardPhases = standardPhases.filter(
    (item) => !item.archived && (item.noNarrative || Boolean(item.scopeHtml?.trim())),
  );
  const dirty = html !== baseline.html || noNarrative !== baseline.noNarrative;
  const dirtyRef = useRef(onDirtyChange);
  dirtyRef.current = onDirtyChange;
  const pendingRef = useRef(onPendingChange);
  pendingRef.current = onPendingChange;
  useEffect(() => { dirtyRef.current?.(phase.id, dirty); }, [dirty, phase.id]);
  useEffect(() => {
    if (phase.version <= baseline.version) return;
    if (dirty) {
      setConflictVersion(phase.version);
      return;
    }
    const next = { html: saved?.html ?? "", noNarrative: saved?.noNarrative ?? false, version: phase.version, copy: saved };
    setBaseline(next);
    setHtml(next.html);
    setNoNarrative(next.noNarrative);
    setConflictVersion(null);
    setError("");
  }, [phase.id, phase.version, dirty, baseline.version, saved?.html, saved?.noNarrative]);
  useEffect(() => () => {
    dirtyRef.current?.(phase.id, false);
    pendingRef.current?.(phase.id, false);
  }, [phase.id]);

  const mutation = useMutation({
    mutationKey: ["project-phase-scope-save", leadId],
    mutationFn: (body: { version: number; html?: string; noNarrative?: boolean; standardPhaseId?: string }) =>
      apiRequest<ScopedPhase>("PATCH", `/api/leads/${leadId}/work/phases/${phase.id}/scope`, body),
    onMutate: () => pendingRef.current?.(phase.id, true),
    onSuccess: async updated => {
      queryClient.setQueryData(["/api/leads", leadId, "work"], (current: { phases: ScopedPhase[] } | undefined) =>
        current ? { ...current, phases: current.phases.map(item => item.id === updated.id ? updated : item) } : current);
      await queryClient.invalidateQueries({ queryKey: ["/api/leads", leadId, "work"] });
      const copy = updated.scopeCopy ?? null;
      const next = { html: copy?.html ?? "", noNarrative: copy?.noNarrative ?? false, version: updated.version, copy };
      setBaseline(next);
      setHtml(next.html);
      setNoNarrative(next.noNarrative);
      setConflictVersion(null);
      setStandardPhaseId("");
      setError("");
      setReloadError("");
      setEditorRevision(value => value + 1);
      dirtyRef.current?.(phase.id, false);
    },
    onError: issue => {
      setError(issue instanceof Error ? `${issue.message} Your draft is preserved.` : "Could not save phase wording. Your draft is preserved.");
      if ((issue as { status?: number } | null)?.status === 409) setConflictVersion(phase.version);
    },
    onSettled: () => pendingRef.current?.(phase.id, false),
  });
  useEffect(() => { pendingRef.current?.(phase.id, mutation.isPending); }, [mutation.isPending, phase.id]);
  const replaceFromStandardPhase = (value: string) => {
    if (!value || value === "__none__") return;
    const selected = readyStandardPhases.find(item => item.id === value);
    if (!selected) return;
    if ((dirty || html.trim() || noNarrative || baseline.html.trim() || baseline.noNarrative) &&
      !window.confirm(`Replace this phase's wording${dirty ? ", including your unsaved draft" : ""} with “${selected.name}”?`)) {
      setStandardPhaseId("");
      return;
    }
    mutation.mutate({ version: baseline.version, standardPhaseId: selected.id });
  };
  const saveDraft = () => mutation.mutate({ version: baseline.version, html, noNarrative });
  const cancelDraft = () => {
    if (dirty && !window.confirm("Discard unsaved phase wording?")) return;
    setHtml(baseline.html);
    setNoNarrative(baseline.noNarrative);
    setEditorRevision(value => value + 1);
    setError("");
  };
  const reloadSaved = async () => {
    if (mutation.isPending || reloading) return;
    if ((dirty || error) && !window.confirm("Discard this phase wording draft and reload the latest saved copy?")) return;
    setReloading(true);
    setReloadError("");
    try {
      const latest = await queryClient.fetchQuery<{ phases: ScopedPhase[] }>({
        queryKey: ["/api/leads", leadId, "work"], staleTime: 0,
      });
      const current = latest.phases.find(item => item.id === phase.id);
      if (!current) throw new Error("This phase is no longer available.");
      queryClient.setQueryData(["/api/leads", leadId, "work"], latest);
      const copy = current.scopeCopy ?? null;
      const next = { html: copy?.html ?? "", noNarrative: copy?.noNarrative ?? false, version: current.version, copy };
      setBaseline(next);
      setHtml(next.html);
      setNoNarrative(next.noNarrative);
      setConflictVersion(null);
      setEditorRevision(value => value + 1);
      setError("");
      dirtyRef.current?.(phase.id, false);
    } catch (issue) {
      setReloadError(issue instanceof Error ? `${issue.message} Your draft is preserved.` : "Could not reload saved wording. Your draft is preserved.");
    } finally {
      setReloading(false);
    }
  };
  const editorDisabled = disabled || mutation.isPending || reloading;
  const hasConflict = conflictVersion !== null;
  const displayedCopy = dirty ? baseline.copy : saved;

  return <div className="mt-3 border-t pt-3" data-testid={`phase-scope-${phase.id}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-xs font-semibold"><BookOpen className="h-3.5 w-3.5 text-muted-foreground" />Scope wording</div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={standardPhaseId} onValueChange={replaceFromStandardPhase} disabled={editorDisabled || hasConflict || isLoading || isError || readyStandardPhases.length === 0}>
          <SelectTrigger className="h-8 w-[min(18rem,70vw)] text-xs" aria-label="Load wording from Standard Phases"><SelectValue placeholder={isLoading ? "Loading standard phases…" : "Load from Standard Phases"} /></SelectTrigger>
          <SelectContent>
            {readyStandardPhases.map(item => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
          </SelectContent>
        </Select>
        {isError && <Button variant="ghost" size="sm" className="h-8" disabled={editorDisabled} onClick={() => void refetch()}><RotateCw className="mr-1 h-3.5 w-3.5" />Retry</Button>}
      </div>
    </div>
    {displayedCopy?.sourceTitle && <p className="mt-2 text-xs text-muted-foreground">Loaded from <span className="font-medium text-foreground">{displayedCopy.sourceTitle}</span>{displayedCopy.copiedAt ? ` · ${new Date(displayedCopy.copiedAt).toLocaleDateString()}` : ""}</p>}
    {isError && <p role="alert" className="mt-2 text-xs text-destructive">Standard phases could not load. Retry before selecting wording.</p>}
    {!isLoading && !isError && readyStandardPhases.length === 0 && <p className="mt-2 text-xs text-muted-foreground">No default scope wording saved in Settings → Firm → Standard Phases yet.</p>}
    <div className="mt-2">
      <RichTextEditor key={`${phase.id}-${baseline.version}-${editorRevision}`} content={html} onChange={value => {
        setHtml(value);
        setNoNarrative(false);
      }} placeholder="Add the scope for this phase…" disabled={editorDisabled} data-testid={`editor-phase-scope-${phase.id}`} />
    </div>
    <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
      <input type="checkbox" checked={noNarrative} disabled={editorDisabled} onChange={event => { setNoNarrative(event.target.checked); if (event.target.checked) { setHtml(""); setEditorRevision(value => value + 1); } }} className="accent-foreground" />
      This phase intentionally has no narrative
    </label>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <div className="flex gap-2">
        <Button size="sm" className="h-8" disabled={editorDisabled || hasConflict || !dirty} onClick={saveDraft}><Check className="mr-1 h-3.5 w-3.5" />{mutation.isPending ? "Saving…" : "Save wording"}</Button>
        {dirty && <Button size="sm" variant="ghost" className="h-8" disabled={editorDisabled} onClick={cancelDraft}>Cancel</Button>}
      </div>
      {noNarrative && <span className="text-xs text-muted-foreground">{dirty ? "Draft marked intentionally no narrative" : "Intentionally no narrative"}</span>}
      {!saved && !dirty && <span className="text-xs text-muted-foreground">No scope wording saved</span>}
    </div>
    {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
    {(hasConflict || error) && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      {hasConflict && <span role="status" className="text-amber-800 dark:text-amber-200">A newer saved copy exists. Your draft remains unchanged.</span>}
      <Button size="sm" variant="outline" className="h-7" disabled={editorDisabled} onClick={() => void reloadSaved()}>{reloading ? "Loading saved…" : "Reload saved (discard draft)"}</Button>
    </div>}
    {reloadError && <p role="alert" className="mt-2 text-xs text-destructive">{reloadError}</p>}
  </div>;
}
