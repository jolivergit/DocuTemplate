import { db } from "../db";
import { eq, and, inArray, sql } from "drizzle-orm";
import { verifyLeadOwnership } from "./leads";
import { projectPredicate, ownerOnly, context } from "../workspace-context";
import { refreshProposalScope, proposalScopeLocked } from "./proposal-project-scope";
import { lockProject, readPhases } from "./project-work";
import { appendProposalEvent } from "./project-documents";
import {
  proposals,
  proposalPhases,
  proposalFeeLines,
  proposalAdditionalLineItems,
  consultantContracts,
  invoices,
  invoiceFeeLineSnapshots,
  leads,
  type Proposal,
  type InsertProposal,
  type ProposalPhaseWithLines,
  type ProposalWithPhases,
  type ProposalAdditionalLineItem,
  type ProposalFeeLine,
  type ConsultantContract,
  type ProposalPhaseInput,
  type AdditionalLineItemInput,
} from "@shared/schema";

// ─── Internal helpers ─────────────────────────────────────────────────────────

async function buildProposalWithPhases(proposal: Proposal): Promise<ProposalWithPhases> {
  const phases = await db
    .select()
    .from(proposalPhases)
    .where(eq(proposalPhases.proposalId, proposal.id))
    .orderBy(proposalPhases.sortOrder);

  if (phases.length === 0) {
    const additionalLineItemsEmpty = await db
      .select()
      .from(proposalAdditionalLineItems)
      .where(eq(proposalAdditionalLineItems.proposalId, proposal.id))
      .orderBy(proposalAdditionalLineItems.sortOrder);
    return hydrateDraft({ ...proposal, phases: [], additionalLineItems: additionalLineItemsEmpty });
  }

  const phaseIds = phases.map(p => p.id);
  const allFeeLines = await db
    .select()
    .from(proposalFeeLines)
    .where(inArray(proposalFeeLines.phaseId, phaseIds))
    .orderBy(proposalFeeLines.sortOrder);

  const phasesWithLines: ProposalPhaseWithLines[] = phases.map(phase => ({
    ...phase,
    feeLines: allFeeLines.filter(fl => fl.phaseId === phase.id),
  }));

  const additionalLineItems: ProposalAdditionalLineItem[] = await db
    .select()
    .from(proposalAdditionalLineItems)
    .where(eq(proposalAdditionalLineItems.proposalId, proposal.id))
    .orderBy(proposalAdditionalLineItems.sortOrder);

  return hydrateDraft({ ...proposal, phases: phasesWithLines, additionalLineItems });
}

async function hydrateDraft(proposal: ProposalWithPhases): Promise<ProposalWithPhases> {
  const scopeLocked = await db.transaction(tx => proposalScopeLocked(tx, proposal));
  if (proposal.proposalType !== "Standard") return { ...proposal, scopeLocked };
  if (scopeLocked) return { ...proposal, scopeLocked };
  const { current, estimate } = await db.transaction(async tx => {
    const [project] = await tx.select({ estimate: leads.estimatedReimbursableExpenses }).from(leads).where(eq(leads.id, proposal.leadId));
    return { current: await readPhases(tx, proposal.leadId), estimate: project?.estimate ?? null };
  });
  return { ...proposal, scopeLocked, estimatedReimbursableExpenses: estimate, phases: proposal.phases.map(snapshot => {
    const shared = current.find(phase => phase.id === snapshot.projectPhaseId);
    if (!shared) return snapshot; // unresolved legacy data is kept, never guessed
    return {
      ...snapshot, name: shared.name, timeline: shared.timeline,
      feeLines: shared.feeLines.map(fee => ({
        ...fee,
        id: snapshot.feeLines.find(f => f.consultant === fee.consultant && f.feeType === fee.feeType)?.id || fee.id,
        phaseId: snapshot.id,
      })),
    };
  }) };
}

function toProposalDbValues(data: Partial<InsertProposal>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...data };
  if ('dateSent' in data) result.dateSent = data.dateSent ? new Date(data.dateSent as string) : null;
  if ('dateSigned' in data) result.dateSigned = data.dateSigned ? new Date(data.dateSigned as string) : null;
  return result;
}

// ─── Proposals ────────────────────────────────────────────────────────────────

export async function getProposals(userId: string, leadId: number): Promise<ProposalWithPhases[]> {
  const owned = await verifyLeadOwnership(userId, leadId);
  if (!owned) return [];
  const rows = await db
    .select()
    .from(proposals)
    .where(eq(proposals.leadId, leadId))
    .orderBy(proposals.createdAt);
  if (rows.length === 0) return [];

  const proposalIds = rows.map(p => p.id);

  // Batch: one query for all phases across all proposals
  const allPhases = await db
    .select()
    .from(proposalPhases)
    .where(inArray(proposalPhases.proposalId, proposalIds))
    .orderBy(proposalPhases.sortOrder);

  // Batch: one query for all fee lines across all phases
  const phaseIds = allPhases.map(p => p.id);
  const allFeeLines = phaseIds.length > 0
    ? await db
        .select()
        .from(proposalFeeLines)
        .where(inArray(proposalFeeLines.phaseId, phaseIds))
        .orderBy(proposalFeeLines.sortOrder)
    : [];

  // Batch: one query for all additional line items across all proposals
  const allAdditionalLineItems = await db
    .select()
    .from(proposalAdditionalLineItems)
    .where(inArray(proposalAdditionalLineItems.proposalId, proposalIds))
    .orderBy(proposalAdditionalLineItems.sortOrder);

  // Assemble in memory — no further DB round-trips
  return Promise.all(rows.map(async proposal => {
    const proposalPhasesList = allPhases.filter(ph => ph.proposalId === proposal.id);
    const phasesWithLines: ProposalPhaseWithLines[] = proposalPhasesList.map(phase => ({
      ...phase,
      feeLines: allFeeLines.filter(fl => fl.phaseId === phase.id),
    }));
    const additionalLineItems = allAdditionalLineItems.filter(ali => ali.proposalId === proposal.id);
    return hydrateDraft({ ...proposal, phases: phasesWithLines, additionalLineItems });
  }));
}

export async function getProposalById(userId: string, proposalId: string): Promise<ProposalWithPhases | undefined> {
  const [proposal] = await db.select().from(proposals).where(eq(proposals.id, proposalId));
  if (!proposal) return undefined;
  const owned = await verifyLeadOwnership(userId, proposal.leadId);
  if (!owned) return undefined;
  return buildProposalWithPhases(proposal);
}

export async function createProposal(
  userId: string,
  proposalData: InsertProposal,
  phases: ProposalPhaseInput[],
  additionalLineItemsInput?: AdditionalLineItemInput[]
  , selectedPhaseIds?: string[]
): Promise<ProposalWithPhases> {
  const owned = await verifyLeadOwnership(userId, proposalData.leadId);
  if (!owned) throw new Error('Lead not found or access denied');

  const created = await db.transaction(async (tx) => {
    await lockProject(tx, proposalData.leadId);
    const standard = !proposalData.proposalType || proposalData.proposalType === "Standard";
    const targetStatus = proposalData.status || "Draft";
    if (standard && phases.length) throw new Error("Manage shared phases and fees on the project, then select them for the proposal.");
    const [proposal] = await tx
      .insert(proposals)
      .values(toProposalDbValues({ ...proposalData, status: standard ? "Draft" : targetStatus }) as typeof proposals.$inferInsert)
      .returning();

    const phasesWithLines: ProposalPhaseWithLines[] = [];
    for (const phaseData of phases) {
      const [phase] = await tx
        .insert(proposalPhases)
        .values({ proposalId: proposal.id, name: phaseData.name, sortOrder: phaseData.sortOrder })
        .returning();
      const feeLineRows = phaseData.feeLines.filter(fl => fl.amount || fl.feeType === 'Hourly');
      let savedLines: ProposalFeeLine[] = [];
      if (feeLineRows.length > 0) {
        savedLines = await tx
          .insert(proposalFeeLines)
          .values(feeLineRows.map(fl => ({
            phaseId: phase.id,
            consultant: fl.consultant,
            feeType: fl.feeType,
            amount: fl.amount || null,
            sortOrder: fl.sortOrder,
          })))
          .returning();
      }
      phasesWithLines.push({ ...phase, feeLines: savedLines });
    }

    let savedAdditionalItems: ProposalAdditionalLineItem[] = [];
    if (additionalLineItemsInput && additionalLineItemsInput.length > 0) {
      savedAdditionalItems = await tx
        .insert(proposalAdditionalLineItems)
        .values(additionalLineItemsInput.map(item => ({
          proposalId: proposal.id,
          description: item.description,
          amount: item.amount || null,
          sortOrder: item.sortOrder,
        })))
        .returning();
    }

    if (standard) {
      await refreshProposalScope(tx, proposal.id, selectedPhaseIds);
      if (targetStatus !== "Draft") await tx.update(proposals).set({ status: targetStatus }).where(eq(proposals.id, proposal.id));
    }
    await appendProposalEvent(tx, proposal.id, "created", null, targetStatus);
    const [saved] = await tx.select().from(proposals).where(eq(proposals.id, proposal.id));
    return { ...saved, status: targetStatus, phases: phasesWithLines, additionalLineItems: savedAdditionalItems };
  });
  return buildProposalWithPhases(created);
}

export async function updateProposal(
  userId: string,
  proposalId: string,
  updates: Partial<InsertProposal>,
  phases?: ProposalPhaseInput[],
  additionalLineItemsInput?: AdditionalLineItemInput[]
  , selectedPhaseIds?: string[]
): Promise<ProposalWithPhases | undefined> {
  const existing = await getProposalById(userId, proposalId);
  if (!existing) return undefined;

  const { leadId: _leadId, id: _id, userId: _userId, estimatedReimbursableExpenses: _estimate, ...safeUpdates } = updates as Record<string, unknown>;
  void _leadId; void _id; void _userId;

  const updated = await db.transaction(async (tx) => {
    await lockProject(tx, existing.leadId);
    const [current] = await tx.select().from(proposals).where(eq(proposals.id, proposalId)).for("update");
    if (safeUpdates.proposalType && safeUpdates.proposalType !== current.proposalType) throw new Error("A proposal document's type cannot be changed.");
    if (current.proposalType === "Standard") {
      if (phases !== undefined) throw new Error("Edit phases and fees on the project, not on a proposal document.");
      const issued = await proposalScopeLocked(tx, current);
      if (issued && ((safeUpdates.status && safeUpdates.status !== current.status && ["Draft", "Revision"].includes(safeUpdates.status as string)) || selectedPhaseIds !== undefined)) {
        throw new Error("Create a new draft to change an issued proposal's scope.");
      }
      if (!issued && (selectedPhaseIds !== undefined || (safeUpdates.status && safeUpdates.status !== current.status))) {
        await refreshProposalScope(tx, proposalId, selectedPhaseIds);
      }
    }
    if (current.proposalType === "Additional Services" && await proposalScopeLocked(tx, current) &&
      (additionalLineItemsInput !== undefined || safeUpdates.status && safeUpdates.status !== current.status && ["Draft", "Revision"].includes(safeUpdates.status as string))) {
      throw new Error("Issued or billed Additional Services scope is preserved. Create a new Additional Services document for changed scope.");
    }
    const [updatedProposal] = await tx
      .update(proposals)
      .set({ ...toProposalDbValues(safeUpdates as Partial<InsertProposal>), updatedAt: sql`CURRENT_TIMESTAMP` } as Parameters<ReturnType<typeof tx.update>["set"]>[0])
      .where(eq(proposals.id, proposalId))
      .returning();

    if (phases !== undefined) {
      const existingPhaseIds = existing.phases.map(p => p.id);
      if (existingPhaseIds.length > 0) {
        await tx.delete(proposalFeeLines).where(inArray(proposalFeeLines.phaseId, existingPhaseIds));
      }
      await tx.delete(proposalPhases).where(eq(proposalPhases.proposalId, proposalId));
      for (const phaseData of phases) {
        const [phase] = await tx
          .insert(proposalPhases)
          .values({ proposalId, name: phaseData.name, sortOrder: phaseData.sortOrder })
          .returning();
        const feeLineRows = phaseData.feeLines.filter(fl => fl.amount || fl.feeType === 'Hourly');
        if (feeLineRows.length > 0) {
          await tx.insert(proposalFeeLines).values(
            feeLineRows.map(fl => ({
              phaseId: phase.id,
              consultant: fl.consultant,
              feeType: fl.feeType,
              amount: fl.amount || null,
              sortOrder: fl.sortOrder,
            }))
          );
        }
      }
    }

    if (additionalLineItemsInput !== undefined) {
      await tx.delete(proposalAdditionalLineItems).where(eq(proposalAdditionalLineItems.proposalId, proposalId));
      if (additionalLineItemsInput.length > 0) {
        await tx.insert(proposalAdditionalLineItems).values(
          additionalLineItemsInput.map(item => ({
            proposalId,
            description: item.description,
            amount: item.amount || null,
            sortOrder: item.sortOrder,
          }))
        );
      }
    }

    const statusChanged = updatedProposal.status !== current.status;
    const scopeChanged = selectedPhaseIds !== undefined || additionalLineItemsInput !== undefined;
    if (statusChanged || scopeChanged || Object.keys(safeUpdates).some(key => safeUpdates[key] !== (current as unknown as Record<string, unknown>)[key])) {
      await appendProposalEvent(tx, proposalId, statusChanged ? "status_changed" : scopeChanged ? "scope_updated" : "updated", current.status, updatedProposal.status);
    }
    return updatedProposal;
  });

  return buildProposalWithPhases(updated);
}

export async function deleteProposal(userId: string, proposalId: string): Promise<boolean> {
  ownerOnly();
  const existing = await getProposalById(userId, proposalId);
  if (!existing) return false;
  const result = await db.delete(proposals).where(eq(proposals.id, proposalId));
  return result.rowCount ? result.rowCount > 0 : false;
}

export async function signProposal(userId: string, proposalId: string): Promise<ProposalWithPhases | undefined> {
  const existing = await getProposalById(userId, proposalId);
  if (!existing) return undefined;

  const updated = await db.transaction(async (tx) => {
    await lockProject(tx, existing.leadId);
    const [current] = await tx.select().from(proposals).where(eq(proposals.id, proposalId)).for("update");
    if (current.status === "Signed") return current;
    if (current.proposalType === "Standard" && ["Draft", "Revision"].includes(current.status) && !await proposalScopeLocked(tx, current)) {
      await refreshProposalScope(tx, proposalId);
    }
    const [updatedProposal] = await tx
      .update(proposals)
      .set({ status: 'Signed', dateSigned: sql`NOW()`, updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(eq(proposals.id, proposalId))
      .returning();

    if (existing.proposalType !== 'Additional Services') {
      await tx
        .update(leads)
        .set({ status: 'Active Project', updatedAt: sql`CURRENT_TIMESTAMP`, setupVersion: sql`${leads.setupVersion}+1` })
        .where(and(eq(leads.id, existing.leadId), projectPredicate(userId)));
    }

    await appendProposalEvent(tx, proposalId, "status_changed", current.status, "Signed");
    return updatedProposal;
  });

  return buildProposalWithPhases(updated);
}

// ─── Billing summary ──────────────────────────────────────────────────────────

export async function getProposalBillingSummary(userId: string, proposalId: string): Promise<Record<string, number>> {
  const [proposal] = await db.select({ leadId: proposals.leadId }).from(proposals).where(eq(proposals.id, proposalId));
  if (!proposal) return {};
  const owned = await verifyLeadOwnership(userId, proposal.leadId);
  if (!owned) return {};

  const allInvoices = await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.proposalId, proposalId));
  if (allInvoices.length === 0) return {};

  const allInvoiceIds = allInvoices.map(i => i.id);
  const snapshots = await db
    .select({ proposalFeeLineId: invoiceFeeLineSnapshots.proposalFeeLineId, currentBilling: invoiceFeeLineSnapshots.currentBilling })
    .from(invoiceFeeLineSnapshots)
    .where(inArray(invoiceFeeLineSnapshots.invoiceId, allInvoiceIds));

  const summary: Record<string, number> = {};
  for (const snap of snapshots) {
    const billed = parseFloat(snap.currentBilling || '0');
    summary[snap.proposalFeeLineId] = (summary[snap.proposalFeeLineId] || 0) + billed;
  }
  return summary;
}

// ─── Consultant Contracts ─────────────────────────────────────────────────────

export async function getConsultantContracts(proposalId: string): Promise<ConsultantContract[]> {
  if (!await getProposalById(context().userId, proposalId)) return [];
  return db.select().from(consultantContracts).where(eq(consultantContracts.proposalId, proposalId));
}

export async function upsertConsultantContract(proposalId: string, consultant: string, docUrl: string): Promise<ConsultantContract> {
  if (!await getProposalById(context().userId, proposalId)) throw new Error("Access denied");
  const existing = await db
    .select()
    .from(consultantContracts)
    .where(and(eq(consultantContracts.proposalId, proposalId), eq(consultantContracts.consultant, consultant)));

  if (existing.length > 0) {
    const [updated] = await db
      .update(consultantContracts)
      .set({ docUrl, generatedAt: sql`CURRENT_TIMESTAMP` })
      .where(eq(consultantContracts.id, existing[0].id))
      .returning();
    return updated;
  }
  const [created] = await db.insert(consultantContracts).values({ proposalId, consultant, docUrl }).returning();
  return created;
}
