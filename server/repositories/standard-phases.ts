import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { contentSnippets, PHASE_TYPES, workspaceStandardPhases, type WorkspaceStandardPhase } from "@shared/schema";
import type { PhaseScopeCopy } from "@shared/proposal-narrative";
import { AccessError, context } from "../workspace-context";
import { sanitizeScopeHtml } from "../services/scope-content";

const createStandardPhaseSchema = z.object({
  name: z.string().trim().min(1, "Phase name is required.").max(200),
  defaultTimeline: z.string().trim().max(200).nullable().optional(),
  scopeHtml: z.string().max(150000).optional(),
  noNarrative: z.boolean().optional(),
  snippetId: z.string().uuid().optional(),
}).strict();

const updateStandardPhaseSchema = z.object({
  name: z.string().trim().min(1, "Phase name is required.").max(200).optional(),
  defaultTimeline: z.string().trim().max(200).nullable().optional(),
  scopeHtml: z.string().max(150000).optional(),
  noNarrative: z.boolean().optional(),
  archived: z.boolean().optional(),
  snippetId: z.string().uuid().optional(),
}).strict();

function requireOwner() {
  if (context().role !== "Owner") {
    throw new AccessError("Only firm owners can manage standard phases.", 403);
  }
}

function sanitizeOptionalScopeHtml(html: string | undefined): string {
  if (!html || !html.trim()) return "";
  try {
    return sanitizeScopeHtml(html);
  } catch (err) {
    // sanitizeScopeHtml throws if HTML strips down to empty text; treat blank editor content as empty.
    if (err instanceof AccessError && err.status === 400) return "";
    throw err;
  }
}

export function scopeCopyFromStandardPhase(std: Pick<WorkspaceStandardPhase, "name" | "scopeHtml" | "noNarrative">): PhaseScopeCopy | null {
  const copiedAt = new Date().toISOString();
  if (std.noNarrative) {
    return { html: "", noNarrative: true, sourceTitle: std.name, copiedAt };
  }
  if (std.scopeHtml && std.scopeHtml.trim()) {
    return { html: std.scopeHtml, noNarrative: false, sourceTitle: std.name, copiedAt };
  }
  return null;
}

export async function listStandardPhases(): Promise<WorkspaceStandardPhase[]> {
  const { workspaceId } = context();
  const existing = await db
    .select()
    .from(workspaceStandardPhases)
    .where(eq(workspaceStandardPhases.workspaceId, workspaceId))
    .orderBy(workspaceStandardPhases.sortOrder, workspaceStandardPhases.id);

  if (existing.length > 0) return existing;

  // Seed default architectural phases on first access for this workspace.
  return db.transaction(async (tx) => {
    const check = await tx
      .select()
      .from(workspaceStandardPhases)
      .where(eq(workspaceStandardPhases.workspaceId, workspaceId))
      .orderBy(workspaceStandardPhases.sortOrder, workspaceStandardPhases.id);
    if (check.length > 0) return check;

    const seeded = await tx
      .insert(workspaceStandardPhases)
      .values(
        PHASE_TYPES.map((name, sortOrder) => ({
          workspaceId,
          name,
          defaultTimeline: null,
          scopeHtml: "",
          noNarrative: false,
          sortOrder,
          archived: false,
        })),
      )
      .returning();
    return seeded.sort((a, b) => a.sortOrder - b.sortOrder);
  });
}

export async function createStandardPhase(raw: unknown): Promise<WorkspaceStandardPhase> {
  requireOwner();
  const input = createStandardPhaseSchema.parse(raw);
  const { workspaceId, userId } = context();

  return db.transaction(async (tx) => {
    let scopeHtml = sanitizeOptionalScopeHtml(input.scopeHtml);
    let noNarrative = input.noNarrative ?? false;
    if (input.snippetId) {
      const [snippet] = await tx
        .select()
        .from(contentSnippets)
        .where(and(eq(contentSnippets.id, input.snippetId), eq(contentSnippets.userId, userId)));
      if (!snippet) throw new AccessError("Choose a snippet from your own Content Library.", 404);
      scopeHtml = sanitizeScopeHtml(snippet.content);
      noNarrative = false;
    }
    if (noNarrative) scopeHtml = "";

    const [last] = await tx
      .select({ next: sql<number>`coalesce(max(${workspaceStandardPhases.sortOrder}), -1) + 1` })
      .from(workspaceStandardPhases)
      .where(eq(workspaceStandardPhases.workspaceId, workspaceId));

    const [created] = await tx
      .insert(workspaceStandardPhases)
      .values({
        workspaceId,
        name: input.name,
        defaultTimeline: input.defaultTimeline?.trim() || null,
        scopeHtml,
        noNarrative,
        sortOrder: Number(last?.next ?? 0),
        archived: false,
      })
      .returning();
    return created;
  });
}

export async function updateStandardPhase(id: string, raw: unknown): Promise<WorkspaceStandardPhase> {
  requireOwner();
  const input = updateStandardPhaseSchema.parse(raw);
  const { workspaceId, userId } = context();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(workspaceStandardPhases)
      .where(and(eq(workspaceStandardPhases.id, id), eq(workspaceStandardPhases.workspaceId, workspaceId)))
      .for("update");
    if (!existing) throw new AccessError("Standard phase not found.", 404);

    const updates: Partial<typeof workspaceStandardPhases.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.name !== undefined) updates.name = input.name;
    if (input.defaultTimeline !== undefined) updates.defaultTimeline = input.defaultTimeline?.trim() || null;
    if (input.archived !== undefined) updates.archived = input.archived;

    if (input.snippetId) {
      const [snippet] = await tx
        .select()
        .from(contentSnippets)
        .where(and(eq(contentSnippets.id, input.snippetId), eq(contentSnippets.userId, userId)));
      if (!snippet) throw new AccessError("Choose a snippet from your own Content Library.", 404);
      updates.scopeHtml = sanitizeScopeHtml(snippet.content);
      updates.noNarrative = false;
    } else {
      if (input.noNarrative !== undefined) {
        updates.noNarrative = input.noNarrative;
        if (input.noNarrative) updates.scopeHtml = "";
      }
      if (input.scopeHtml !== undefined && !updates.noNarrative) {
        updates.scopeHtml = sanitizeOptionalScopeHtml(input.scopeHtml);
        if (updates.scopeHtml) updates.noNarrative = false;
      }
    }

    const [updated] = await tx
      .update(workspaceStandardPhases)
      .set(updates)
      .where(and(eq(workspaceStandardPhases.id, id), eq(workspaceStandardPhases.workspaceId, workspaceId)))
      .returning();
    return updated;
  });
}

export async function reorderStandardPhases(orderedIds: string[]): Promise<WorkspaceStandardPhase[]> {
  requireOwner();
  const { workspaceId } = context();
  return db.transaction(async (tx) => {
    const current = await tx
      .select()
      .from(workspaceStandardPhases)
      .where(eq(workspaceStandardPhases.workspaceId, workspaceId));
    if (
      orderedIds.length !== current.length ||
      new Set(orderedIds).size !== current.length ||
      orderedIds.some((id) => !current.some((row) => row.id === id))
    ) {
      throw new AccessError("The standard phases list changed. Reload before reordering.", 409);
    }
    for (let sortOrder = 0; sortOrder < orderedIds.length; sortOrder++) {
      await tx
        .update(workspaceStandardPhases)
        .set({ sortOrder, updatedAt: new Date() })
        .where(and(eq(workspaceStandardPhases.id, orderedIds[sortOrder]), eq(workspaceStandardPhases.workspaceId, workspaceId)));
    }
    return tx
      .select()
      .from(workspaceStandardPhases)
      .where(eq(workspaceStandardPhases.workspaceId, workspaceId))
      .orderBy(workspaceStandardPhases.sortOrder, workspaceStandardPhases.id);
  });
}

export async function deleteStandardPhase(id: string): Promise<void> {
  requireOwner();
  const { workspaceId } = context();
  const deleted = await db
    .delete(workspaceStandardPhases)
    .where(and(eq(workspaceStandardPhases.id, id), eq(workspaceStandardPhases.workspaceId, workspaceId)))
    .returning({ id: workspaceStandardPhases.id });
  if (deleted.length === 0) throw new AccessError("Standard phase not found.", 404);
}
