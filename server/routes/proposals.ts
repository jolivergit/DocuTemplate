import type { Express } from "express";
import { requireAuth } from "../auth";
import { storage } from "../storage";
import { getGoogleClient } from "../google-client";
import { sendGoogleError } from "../google-permissions";
import { generateConsultantDocument } from "../services/doc-generation";
import {
  proposalPhaseInputSchema,
  additionalLineItemInputSchema,
  insertProposalSchema,
  type User,
} from "@shared/schema";
import { z } from "zod";
import { explicitlyRefreshProposal } from "../repositories/proposal-project-scope";
import { getProposalHistory, recordGeneratedProposalDocument } from "../repositories/project-documents";
import { generatedProposalDocumentSchema } from "@shared/project-documents";
import { AccessError } from "../workspace-context";
import { getProposalTemplateFields } from "../services/proposal-template-fields";
import { reorderProposalPhases, saveProposalPhaseScope } from "../repositories/proposal-narrative";

export function registerProposalRoutes(app: Express): void {
  app.patch("/api/proposals/:id/phases/:phaseId/scope", requireAuth, async (req, res) => {
    try {
      z.string().uuid().parse(req.params.id);
      z.string().uuid().parse(req.params.phaseId);
      await saveProposalPhaseScope(req.params.id, req.params.phaseId, req.body);
      res.json(await storage.getProposalById((req.user as User).id, req.params.id));
    } catch (error) {
      res.status(error instanceof AccessError ? error.status : error instanceof z.ZodError ? 400 : 500)
        .json({ error: error instanceof AccessError ? error.message : error instanceof z.ZodError ? error.issues[0]?.message : "Scope wording could not be saved." });
    }
  });
  app.get("/api/proposals/:id/template-fields", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const proposal = await storage.getProposalById(userId, req.params.id);
      if (!proposal) return res.status(404).json({ error: "Document not found." });
      const templateFields = await getProposalTemplateFields(userId, proposal);
      const missingSet = new Set(templateFields.scope?.missingPhases ?? []);
      const scopePhases = proposal.proposalType === "Standard"
        ? [...proposal.phases]
            .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
            .map((phase) => ({
              id: phase.id,
              name: phase.name,
              scopeVersion: phase.scopeVersion,
              hasScope: !missingSet.has(phase.name),
            }))
        : undefined;
      const scopeReorderable =
        proposal.proposalType === "Standard" &&
        (proposal.status === "Draft" || proposal.status === "Revision");
      res.json({ ...templateFields, scopePhases, scopeReorderable });
    } catch (error) {
      res.status(error instanceof AccessError ? error.status : 500).json({ error: error instanceof AccessError ? error.message : "Project template fields could not load." });
    }
  });
  app.post("/api/proposals/:id/phases/reorder", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const proposal = await storage.getProposalById(userId, req.params.id);
      if (!proposal) return res.status(404).json({ error: "Document not found." });
      res.json(await reorderProposalPhases(req.params.id, req.body));
    } catch (error) {
      res.status(error instanceof AccessError ? error.status : 400).json({
        error: error instanceof Error ? error.message : "Could not reorder proposal phases.",
      });
    }
  });
  app.get("/api/proposals/:id/history", requireAuth, async (req, res) => {
    try {
      res.json(await getProposalHistory((req.user as User).id, req.params.id));
    } catch (error) {
      res.status(error instanceof AccessError ? error.status : 500).json({ error: error instanceof Error ? error.message : "History could not load." });
    }
  });
  app.post("/api/proposals/:id/generated-documents", requireAuth, async (req, res) => {
    try {
      const input = generatedProposalDocumentSchema.parse(req.body);
      res.json(await recordGeneratedProposalDocument((req.user as User).id, req.params.id, input));
    } catch (error) {
      res.status(error instanceof AccessError ? error.status : 400).json({ error: error instanceof Error ? error.message : "Document could not be recorded." });
    }
  });
  // Proposals
  app.get("/api/leads/:leadId/proposals", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const leadId = parseInt(req.params.leadId, 10);
      if (isNaN(leadId)) return res.status(400).json({ error: "Invalid lead ID" });
      const result = await storage.getProposals(userId, leadId);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  app.get("/api/proposals/:id", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const proposal = await storage.getProposalById(userId, req.params.id);
      if (!proposal) return res.status(404).json({ error: "Proposal not found" });
      res.json(proposal);
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  app.get("/api/proposals/:id/billing-summary", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const summary = await storage.getProposalBillingSummary(userId, req.params.id);
      res.json(summary);
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  app.post("/api/leads/:leadId/proposals", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const leadId = parseInt(req.params.leadId, 10);
      if (isNaN(leadId)) return res.status(400).json({ error: "Invalid lead ID" });
      const { phases, additionalLineItems, selectedPhaseIds, ...proposalRaw } = req.body;
      const parsedPhases = z.array(proposalPhaseInputSchema).parse(phases ?? []);
      const parsedAdditional = additionalLineItems != null
        ? z.array(additionalLineItemInputSchema).parse(additionalLineItems)
        : undefined;
      const proposal = await storage.createProposal(
        userId,
        insertProposalSchema.parse({ ...proposalRaw, leadId }),
        parsedPhases,
        parsedAdditional,
        selectedPhaseIds === undefined ? undefined : z.array(z.string().uuid()).max(200).parse(selectedPhaseIds)
      );
      res.json(proposal);
    } catch (error) {
      res.status(400).json({ error: (error as Error).message });
    }
  });

  app.patch("/api/proposals/:id", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const { phases, additionalLineItems, selectedPhaseIds } = req.body;
      const ALLOWED_FIELDS = ["name", "description", "status", "proposalType", "docUrl", "dateSent", "dateSigned"] as const;
      const updates: Partial<Record<typeof ALLOWED_FIELDS[number], unknown>> = {};
      for (const field of ALLOWED_FIELDS) {
        if (field in req.body) updates[field] = req.body[field];
      }
      const parsedPhases = phases != null
        ? z.array(proposalPhaseInputSchema).parse(phases)
        : undefined;
      const parsedAdditional = additionalLineItems != null
        ? z.array(additionalLineItemInputSchema).parse(additionalLineItems)
        : undefined;
      const proposal = await storage.updateProposal(
        userId,
        req.params.id,
        updates as Parameters<typeof storage.updateProposal>[2],
        parsedPhases,
        parsedAdditional,
        selectedPhaseIds === undefined ? undefined : z.array(z.string().uuid()).max(200).parse(selectedPhaseIds)
      );
      if (!proposal) return res.status(404).json({ error: "Proposal not found" });
      res.json(proposal);
    } catch (error) {
      res.status(400).json({ error: (error as Error).message });
    }
  });

  app.post("/api/proposals/:id/refresh-from-project", requireAuth, async (req, res) => {
    try {
      const parsed = z.object({ selectedPhaseIds: z.array(z.string().uuid()).max(200).optional() }).strict().parse(req.body);
      await explicitlyRefreshProposal(req.params.id, parsed.selectedPhaseIds);
      res.json(await storage.getProposalById((req.user as User).id, req.params.id));
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Could not refresh proposal." });
    }
  });
  app.post("/api/proposals/:id/sign", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const proposal = await storage.signProposal(userId, req.params.id);
      if (!proposal) return res.status(404).json({ error: "Proposal not found" });
      res.json(proposal);
    } catch (error) {
      res.status(400).json({ error: (error as Error).message });
    }
  });

  app.post("/api/proposals/:id/decline", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const proposal = await storage.updateProposal(userId, req.params.id, { status: "Declined" });
      if (!proposal) return res.status(404).json({ error: "Proposal not found" });
      res.json(proposal);
    } catch (error) {
      res.status(400).json({ error: (error as Error).message });
    }
  });

  app.delete("/api/proposals/:id", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const success = await storage.deleteProposal(userId, req.params.id);
      if (!success) return res.status(404).json({ error: "Proposal not found" });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Consultant Contracts
  app.get("/api/proposals/:id/consultant-contracts", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const proposal = await storage.getProposalById(userId, req.params.id);
      if (!proposal) return res.status(404).json({ error: "Proposal not found" });
      const contracts = await storage.getConsultantContracts(req.params.id);
      res.json(contracts);
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  app.post("/api/proposals/:id/consultant-contracts/generate", requireAuth, async (req, res) => {
    try {
      const userId = (req.user as User).id;
      const { consultant, templateId, outputName } = req.body;
      if (!consultant || !templateId || !outputName) {
        return res.status(400).json({ error: "consultant, templateId, and outputName are required" });
      }
      const proposal = await storage.getProposalById(userId, req.params.id);
      if (!proposal) return res.status(404).json({ error: "Proposal not found" });
      if (proposal.status !== "Signed") {
        return res.status(400).json({ error: "Proposal must be signed to generate consultant contracts" });
      }
      const profile = await storage.getMyProfile(userId);
      const { docs, drive } = await getGoogleClient(userId);
      const { documentUrl } = await generateConsultantDocument(
        proposal, consultant, templateId, outputName, profile, docs, drive
      );
      const contract = await storage.upsertConsultantContract(req.params.id, consultant, documentUrl);
      res.json({ docUrl: documentUrl, contract });
    } catch (error) {
      sendGoogleError(res, error);
    }
  });
}
