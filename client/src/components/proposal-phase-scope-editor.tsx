import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RichTextDisplay, RichTextEditor } from "@/components/ui/rich-text-editor";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { ProposalWithPhases } from "@shared/schema";

type ScopeCopy = { html: string; noNarrative: boolean; sourceTitle?: string; sourceSnippetId?: string; copiedAt?: string };
type ScopePhase = ProposalWithPhases["phases"][number] & { scopeCopy?: ScopeCopy | null; scopeVersion?: number };

export function ProposalPhaseScopeEditor({
  proposalId, leadId, phase, locked, disabled, onDirtyChange, onPendingChange,
}: {
  proposalId: string;
  leadId: number;
  phase: ProposalWithPhases["phases"][number];
  locked: boolean;
  disabled?: boolean;
  onDirtyChange?: (phaseId: string, dirty: boolean) => void;
  onPendingChange?: (phaseId: string, pending: boolean) => void;
}) {
  const scoped = phase as ScopePhase;
  const saved = scoped.scopeCopy ?? null;
  const [html, setHtml] = useState(saved?.html ?? "");
  const [noNarrative, setNoNarrative] = useState(saved?.noNarrative ?? false);
  const [scopeVersion, setScopeVersion] = useState(scoped.scopeVersion ?? 1);
  const [editorRevision, setEditorRevision] = useState(0);
  const [error, setError] = useState("");
  const [reloadError, setReloadError] = useState("");
  const [reloading, setReloading] = useState(false);
  const [hasConflict, setHasConflict] = useState(false);
  const [baseline, setBaseline] = useState(() => ({
    html: saved?.html ?? "",
    noNarrative: saved?.noNarrative ?? false,
    version: scoped.scopeVersion ?? 1,
    copy: saved,
  }));
  const dirty = html !== baseline.html || noNarrative !== baseline.noNarrative;
  const dirtyCallback = useRef(onDirtyChange);
  dirtyCallback.current = onDirtyChange;
  const pendingCallback = useRef(onPendingChange);
  pendingCallback.current = onPendingChange;
  useEffect(() => { dirtyCallback.current?.(phase.id, dirty); }, [dirty, phase.id]);
  useEffect(() => {
    const incomingVersion = scoped.scopeVersion ?? 1;
    if (incomingVersion <= baseline.version) return;
    if (dirty) {
      setHasConflict(true);
      return;
    }
    const next = { html: saved?.html ?? "", noNarrative: saved?.noNarrative ?? false, version: incomingVersion, copy: saved };
    setBaseline(next);
    setHtml(next.html);
    setNoNarrative(next.noNarrative);
    setScopeVersion(next.version);
    setEditorRevision(value => value + 1);
    setHasConflict(false);
    setError("");
  }, [phase.id, scoped.scopeVersion, dirty, baseline.version, saved?.html, saved?.noNarrative]);
  useEffect(() => () => {
    dirtyCallback.current?.(phase.id, false);
    pendingCallback.current?.(phase.id, false);
  }, [phase.id]);

  const mutation = useMutation({
    mutationKey: ["project-proposal-save", leadId],
    mutationFn: (input: { html?: string; noNarrative?: boolean; refreshFromProject?: boolean }) =>
      apiRequest<ProposalWithPhases>("PATCH", `/api/proposals/${proposalId}/phases/${phase.id}/scope`, {
        version: scopeVersion, ...input,
      }),
    onMutate: () => pendingCallback.current?.(phase.id, true),
    onSuccess: async updated => {
      queryClient.setQueryData(["/api/proposals", proposalId], updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/leads", leadId, "proposals"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/proposals", proposalId] }),
        queryClient.invalidateQueries({ queryKey: ["/api/proposals", proposalId, "history"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/proposals", proposalId, "template-fields"] }),
      ]);
      const next = updated.phases.find(item => item.id === phase.id) as ScopePhase | undefined;
      const updatedVersion = next?.scopeVersion ?? scopeVersion + 1;
      const nextBaseline = { html: next?.scopeCopy?.html ?? "", noNarrative: next?.scopeCopy?.noNarrative ?? false, version: updatedVersion, copy: next?.scopeCopy ?? null };
      setBaseline(nextBaseline);
      setHtml(nextBaseline.html);
      setNoNarrative(nextBaseline.noNarrative);
      setScopeVersion(updatedVersion);
      setEditorRevision(value => value + 1);
      setHasConflict(false);
      setError("");
      setReloadError("");
      dirtyCallback.current?.(phase.id, false);
    },
    onError: issue => {
      setError(issue instanceof Error ? `${issue.message} Your draft is preserved.` : "Could not save proposal wording. Your draft is preserved.");
      if ((issue as { status?: number } | null)?.status === 409) setHasConflict(true);
    },
    onSettled: () => pendingCallback.current?.(phase.id, false),
  });
  useEffect(() => { pendingCallback.current?.(phase.id, mutation.isPending); }, [phase.id, mutation.isPending]);
  const refresh = () => {
    if (dirty && !window.confirm("Replace this proposal section with the current project wording? Your unsaved or customized text will be replaced.")) return;
    if (!dirty && (saved?.html || saved?.noNarrative) && !window.confirm("Replace this proposal section with the current project wording?")) return;
    mutation.mutate({ refreshFromProject: true });
  };
  const cancel = () => {
    if (dirty && !window.confirm("Discard unsaved proposal wording?")) return;
    setHtml(baseline.html);
    setNoNarrative(baseline.noNarrative);
    setEditorRevision(value => value + 1);
    setError("");
  };
  const reloadSaved = async () => {
    if (mutation.isPending || reloading) return;
    if ((dirty || error || hasConflict) && !window.confirm("Discard this proposal wording draft and reload the latest saved copy?")) return;
    setReloading(true);
    setReloadError("");
    try {
      const latest = await apiRequest<ProposalWithPhases>("GET", `/api/proposals/${proposalId}`);
      queryClient.setQueryData(["/api/proposals", proposalId], latest);
      const current = latest.phases.find(item => item.id === phase.id) as ScopePhase | undefined;
      if (!current) throw new Error("This proposal phase is no longer available.");
      const version = current.scopeVersion ?? 1;
      const copy = current.scopeCopy ?? null;
      const next = { html: copy?.html ?? "", noNarrative: copy?.noNarrative ?? false, version, copy };
      setBaseline(next);
      setHtml(next.html);
      setNoNarrative(next.noNarrative);
      setScopeVersion(version);
      setEditorRevision(value => value + 1);
      setHasConflict(false);
      setError("");
      dirtyCallback.current?.(phase.id, false);
    } catch (issue) {
      setReloadError(issue instanceof Error ? `${issue.message} Your draft is preserved.` : "Could not reload saved wording. Your draft is preserved.");
    } finally {
      setReloading(false);
    }
  };
  const isDisabled = locked || disabled || mutation.isPending || reloading;
  const displayedCopy = dirty ? baseline.copy : saved;
  const previewHtml = dirty ? html : saved?.html ?? "";

  return <article className="border-t px-4 py-4" data-testid={`proposal-phase-scope-${phase.id}`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h4 className="text-sm font-semibold">{phase.name}</h4>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {displayedCopy?.sourceTitle ? <>Source: <span className="font-medium text-foreground">{displayedCopy.sourceTitle}</span></> :
            displayedCopy?.sourceSnippetId && !displayedCopy.sourceTitle ? "Saved copy · original library source unavailable" :
              noNarrative ? `${dirty ? "Draft marked intentionally no narrative" : "Intentionally no narrative"}` :
                previewHtml.trim() ? "Proposal-specific wording" : "Narrative missing"}
          {displayedCopy?.copiedAt ? ` · copied ${new Date(displayedCopy.copiedAt).toLocaleDateString()}` : ""}
        </p>
      </div>
      <Button size="sm" variant="outline" className="h-8" disabled={isDisabled || hasConflict || !scoped.projectPhaseId} onClick={refresh}>
        <RotateCw className="mr-1.5 h-3.5 w-3.5" />Refresh this section
      </Button>
    </div>
    {noNarrative ? <p className="mt-3 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
      {dirty ? "Draft marks this phase as having no narrative. This change is not saved yet." : "This phase is explicitly marked as having no narrative."}
    </p> : !previewHtml.trim() ? <p className="mt-3 rounded-md border border-amber-500/30 bg-amber-50/50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-100">
      {dirty ? "Draft narrative is empty. Add wording or explicitly mark this phase as having no narrative." : "Narrative missing. Add wording or explicitly mark this phase as having no narrative."}
    </p> : <div className="mt-3"><RichTextDisplay content={previewHtml} className="rounded-md border bg-muted/10 p-3" /></div>}
    <details className="mt-3">
      <summary className="w-fit cursor-pointer text-xs font-medium underline decoration-muted-foreground/40 underline-offset-2">Edit proposal wording</summary>
      <div className="mt-3 space-y-2">
        <RichTextEditor key={`${phase.id}-${scopeVersion}-${editorRevision}`} content={html} onChange={value => { setHtml(value); setNoNarrative(false); }} placeholder="Write the proposal-specific scope for this phase…" disabled={isDisabled} data-testid={`editor-proposal-scope-${phase.id}`} />
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={noNarrative} disabled={isDisabled} onChange={event => { setNoNarrative(event.target.checked); if (event.target.checked) { setHtml(""); setEditorRevision(value => value + 1); } }} className="accent-foreground" />
          This phase intentionally has no narrative
        </label>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={isDisabled || hasConflict || !dirty} onClick={() => mutation.mutate({ html, noNarrative })}><Check className="mr-1.5 h-3.5 w-3.5" />{mutation.isPending ? "Saving…" : "Save wording"}</Button>
          {dirty && <Button size="sm" variant="ghost" disabled={isDisabled} onClick={cancel}>Cancel</Button>}
        </div>
      </div>
    </details>
    {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
    {(hasConflict || error) && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      {hasConflict && <span role="status" className="text-amber-800 dark:text-amber-200">A newer saved copy exists. Your draft remains unchanged.</span>}
      <Button size="sm" variant="outline" className="h-7" disabled={isDisabled} onClick={() => void reloadSaved()}>{reloading ? "Loading saved…" : "Reload saved (discard draft)"}</Button>
    </div>}
    {reloadError && <p role="alert" className="mt-2 text-xs text-destructive">{reloadError}</p>}
    {locked && <p className="mt-2 text-xs text-muted-foreground">Proposal wording is read-only after issue.</p>}
  </article>;
}
