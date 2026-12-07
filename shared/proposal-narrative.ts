import { z } from "zod";

/** A copy, not a live pointer into someone's private content library. */
export interface PhaseScopeCopy {
  html: string;
  noNarrative: boolean;
  sourceTitle?: string;
  sourceSnippetId?: string;
  copiedAt?: string;
}

export const scopeEditSchema = z.object({
  version: z.number().int().positive(),
  html: z.string().max(150000).optional(),
  noNarrative: z.boolean().optional(),
  snippetId: z.string().uuid().optional(),
  standardPhaseId: z.string().uuid().optional(),
  refreshFromProject: z.boolean().optional(),
}).strict().superRefine((v, ctx) => {
  const modes = Number(v.html !== undefined || v.noNarrative !== undefined) +
    Number(v.snippetId !== undefined) +
    Number(v.standardPhaseId !== undefined) +
    Number(v.refreshFromProject === true);
  if (modes !== 1) ctx.addIssue({ code: "custom", message: "Choose one scope content change." });
  if (v.noNarrative && v.html?.trim()) ctx.addIssue({ code: "custom", message: "Omitted narrative cannot contain wording." });
});

export function assembleProposalScope(phases: readonly {
  id: string; name: string; sortOrder: number; scopeCopy?: PhaseScopeCopy | null;
}[]) {
  const missingPhases: string[] = [];
  const html = [...phases].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)).map(phase => {
    if (phase.scopeCopy?.noNarrative) return "";
    if (!phase.scopeCopy?.html?.trim()) { missingPhases.push(phase.name); return ""; }
    // The passage owns its heading; do not create a duplicate here.
    return phase.scopeCopy.html;
  }).filter(Boolean).join("\n");
  return { html, missingPhases };
}
