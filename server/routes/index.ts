import type { Express } from "express";
import { createServer, type Server } from "http";
import { registerAuthRoutes } from "./auth";
import { registerFieldValueRoutes } from "./field-values";
import { registerDocBuilderRoutes } from "./doc-builder";
import { registerLeadRoutes } from "./leads";
import { registerProposalRoutes } from "./proposals";
import { registerInvoiceRoutes } from "./invoices";
import { registerCompanyRoutes } from "./companies";
import { registerWorkspaceRoutes } from "./workspaces";
import { registerProjectWorkRoutes } from "./project-work";
import { registerStandardPhaseRoutes } from "./standard-phases";

export async function registerRoutes(app: Express): Promise<Server> {
  registerAuthRoutes(app);
  registerWorkspaceRoutes(app);
  registerStandardPhaseRoutes(app);
  registerFieldValueRoutes(app);
  registerDocBuilderRoutes(app);
  registerLeadRoutes(app);
  registerProjectWorkRoutes(app);
  registerProposalRoutes(app);
  registerInvoiceRoutes(app);
  registerCompanyRoutes(app);

  const httpServer = createServer(app);
  return httpServer;
}
