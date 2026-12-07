import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { AccessError } from "../workspace-context";
import * as standardPhases from "../repositories/standard-phases";

const run = (handler: (req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    try {
      if (req.params.id) z.string().uuid().parse(req.params.id);
      await handler(req, res);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.issues[0]?.message || "Check your input." });
      }
      if (error instanceof AccessError) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error("Standard phases operation failed:", error instanceof Error ? error.name : "Unknown error");
      res.status(500).json({ error: "Could not load or save standard phases. Please retry." });
    }
  };

export function registerStandardPhaseRoutes(app: Express) {
  app.get("/api/standard-phases", requireAuth, run(async (_req, res) => {
    res.json(await standardPhases.listStandardPhases());
  }));

  app.post("/api/standard-phases", requireAuth, run(async (req, res) => {
    res.status(201).json(await standardPhases.createStandardPhase(req.body));
  }));

  app.patch("/api/standard-phases/:id", requireAuth, run(async (req, res) => {
    res.json(await standardPhases.updateStandardPhase(req.params.id, req.body));
  }));

  app.post("/api/standard-phases/reorder", requireAuth, run(async (req, res) => {
    const { ids } = z.object({ ids: z.array(z.string().uuid()).max(200) }).strict().parse(req.body);
    res.json(await standardPhases.reorderStandardPhases(ids));
  }));

  app.delete("/api/standard-phases/:id", requireAuth, run(async (req, res) => {
    await standardPhases.deleteStandardPhase(req.params.id);
    res.json({ success: true });
  }));
}
