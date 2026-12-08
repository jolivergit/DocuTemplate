import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, serial, numeric, uniqueIndex, index, boolean, jsonb, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { reimbursableEstimateSchema } from "./reimbursable-estimate";
import { projectStartDateSchema } from "./project-start-date";
import { projectSiteAddressShape } from "./project-site-address";
import { logoDataUrlSchema } from "./logo";
import type { PhaseScopeCopy } from "./proposal-narrative";

// Users table for Google OAuth authentication
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  googleId: text("google_id").notNull().unique(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  picture: text("picture"),
  emailVerified: boolean("email_verified").notNull().default(false),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;

export const workspaces = pgTable("workspaces", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  legacyOwnerId: varchar("legacy_owner_id").unique().references(() => users.id),
  createdById: varchar("created_by_id").references(() => users.id),
  creationRequestId: varchar("creation_request_id"),
  creationName: text("creation_name"),
  firm: jsonb("firm").$type<Record<string, string | null>>().notNull().default({}),
  revision: integer("revision").notNull().default(1),
}, t => ({ uniqueCreation: uniqueIndex("workspace_creation_request_unique").on(t.createdById, t.creationRequestId) }));

export const workspaceMembers = pgTable("workspace_members", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").$type<"Owner" | "Member">().notNull().default("Member"),
}, t => ({ uniqueMember: uniqueIndex("workspace_member_unique").on(t.workspaceId, t.userId) }));

export const workspaceInvitations = pgTable("workspace_invitations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  consumedAt: timestamp("consumed_at"),
});

// Content categories for organizing reusable snippets
export const categories = pgTable("categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  color: text("color").notNull().default("#3b82f6"),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertCategorySchema = createInsertSchema(categories).omit({
  id: true,
  userId: true,
  createdAt: true,
});

export type InsertCategory = z.infer<typeof insertCategorySchema>;
export type Category = typeof categories.$inferSelect;

// Field values - simple key/value pairs for field tags
export const fieldValues = pgTable("field_values", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  value: text("value").notNull(),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertFieldValueSchema = createInsertSchema(fieldValues).omit({
  id: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertFieldValue = z.infer<typeof insertFieldValueSchema>;
export type FieldValue = typeof fieldValues.$inferSelect;

// User profile — firm/studio info used in proposals and doc generation
export const profiles = pgTable("profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  contactName: text("contact_name"),
  contactTitle: text("contact_title"),
  addressLine1: text("address_line_1"),
  addressLine2: text("address_line_2"),
  city: text("city"),
  state: text("state"),
  zip: text("zip"),
  phone: text("phone"),
  email: text("email"),
  logoDataUrl: text("logo_data_url"),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertProfileSchema = createInsertSchema(profiles).omit({
  id: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  logoDataUrl: logoDataUrlSchema.optional(),
}).partial();

export type InsertProfile = z.infer<typeof insertProfileSchema>;
export type Profile = typeof profiles.$inferSelect;

// Content snippets - reusable text pieces
export const contentSnippets = pgTable("content_snippets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  content: text("content").notNull(),
  categoryId: varchar("category_id").references(() => categories.id, { onDelete: "set null" }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  usageCount: integer("usage_count").notNull().default(0),
  embeddedFields: text("embedded_fields").array().default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertContentSnippetSchema = createInsertSchema(contentSnippets).omit({
  id: true,
  userId: true,
  usageCount: true,
  embeddedFields: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertContentSnippet = z.infer<typeof insertContentSnippetSchema>;
export type ContentSnippet = typeof contentSnippets.$inferSelect;

// ─── Companies Address Book ────────────────────────────────────────────────────

export const companies = pgTable("companies", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  workspaceId: varchar("workspace_id").references(() => workspaces.id).notNull(),
  name: text("name").notNull(),
  addressLine1: text("address_line_1"),
  addressLine2: text("address_line_2"),
  city: text("city"),
  state: text("state"),
  zip: text("zip"),
  phone: text("phone"),
  email: text("email"),
  website: text("website"),
  logoDataUrl: text("logo_data_url"),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertCompanySchema = createInsertSchema(companies).omit({
  id: true,
  userId: true,
  workspaceId: true,
  createdAt: true,
}).extend({
  logoDataUrl: logoDataUrlSchema.optional(),
});

export type InsertCompany = z.infer<typeof insertCompanySchema>;
export type Company = typeof companies.$inferSelect;

export interface CompanyWithContacts extends Company {
  contacts: Contact[];
}

// ─── Contacts ────────────────────────────────────────────────────────────────

export const contacts = pgTable("contacts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  workspaceId: varchar("workspace_id").references(() => workspaces.id).notNull(),
  fullName: text("full_name").notNull(),
  firstName: text("first_name"),
  lastName: text("last_name"),
  title: text("title"),
  phone: text("phone"),
  mobilePhone: text("mobile_phone"),
  email: text("email"),
  companyName: text("company_name"),
  addressLine1: text("address_line_1"),
  addressLine2: text("address_line_2"),
  city: text("city"),
  state: text("state"),
  zip: text("zip"),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertContactSchema = createInsertSchema(contacts).omit({
  id: true,
  userId: true,
  workspaceId: true,
  createdAt: true,
}).extend({
  fullName: z.string().trim().min(1, "A contact name is required"),
  firstName: z.string().trim().max(160).nullable().optional(),
  lastName: z.string().trim().max(160).nullable().optional(),
  mobilePhone: z.string().trim().max(80).nullable().optional(),
});

export type InsertContact = z.infer<typeof insertContactSchema>;
export type Contact = typeof contacts.$inferSelect;

export interface ContactWithCompanies extends Contact {
  companies: Company[];
}

// Junction table: contact ↔ company (many-to-many)
export const contactCompanies = pgTable("contact_companies", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  contactId: varchar("contact_id").references(() => contacts.id, { onDelete: "cascade" }).notNull(),
  companyId: varchar("company_id").references(() => companies.id, { onDelete: "cascade" }).notNull(),
}, (t) => ({
  uniqueContactCompany: uniqueIndex("contact_companies_contact_company_idx").on(t.contactId, t.companyId),
}));

export type ContactCompany = typeof contactCompanies.$inferSelect;

// ─── Lead Pipeline ─────────────────────────────────────────────────────────────

export const LEAD_STATUSES = ["Lead", "Proposal", "Active Project", "Completed", "Lost"] as const;
export type LeadStatus = typeof LEAD_STATUSES[number];

export const LEAD_PROBABILITIES = ["LOW", "MEDIUM", "HIGH"] as const;
export type LeadProbability = typeof LEAD_PROBABILITIES[number];

// Suggested roles (used as quick-select options in UI, but role is free-form text)
export const COMPANY_ROLES = [
  "ContractHolder",
  "Client",
  "MEP",
  "Structural",
  "EquipmentVendor",
  "FurnitureVendor",
] as const;
export type CompanyRole = typeof COMPANY_ROLES[number];

export const COMPANY_ROLE_LABELS: Record<CompanyRole, string> = {
  ContractHolder: "Contract Holder",
  Client: "Client",
  MEP: "MEP Engineering",
  Structural: "Structural Engineering",
  EquipmentVendor: "Equipment Vendor",
  FurnitureVendor: "Furniture Vendor",
};

export const COMPANY_ROLE_SUGGESTIONS: string[] = [
  "Contract Holder",
  "Client",
  "Contractor",
  "MEP Engineering",
  "Structural Engineering",
  "Equipment Vendor",
  "Furniture Vendor",
];

export const leads = pgTable("leads", {
  id: serial("id").primaryKey(),
  projectName: text("project_name").notNull(),
  description: text("description"),
  squareFootage: numeric("square_footage", { precision: 10, scale: 0 }),
  probability: text("probability").notNull().default("LOW"),
  potentialFee: numeric("potential_fee", { precision: 12, scale: 2 }),
  estimatedReimbursableExpenses: numeric("estimated_reimbursable_expenses", { precision: 12, scale: 2 }),
  status: text("status").notNull().default("Lead"),
  generalTimeline: text("general_timeline"),
  anticipatedStartDate: date("anticipated_start_date", { mode: "string" }),
  siteAddressLine1: text("site_address_line_1"),
  siteAddressLine2: text("site_address_line_2"),
  siteCity: text("site_city"),
  siteState: text("site_state"),
  siteZip: text("site_zip"),
  setupComplete: boolean("setup_complete").notNull().default(false),
  setupVersion: integer("setup_version").notNull().default(1),
  teamVersion: integer("team_version").notNull().default(1),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  workspaceId: varchar("workspace_id").references(() => workspaces.id).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({
  userIdIdx: index("leads_user_id_idx").on(t.userId),
}));

export const insertLeadSchema = createInsertSchema(leads).omit({
  id: true,
  userId: true,
  workspaceId: true,
  createdAt: true,
  updatedAt: true,
  setupComplete: true,
  setupVersion: true,
  teamVersion: true,
}).extend({
  projectName: z.string().trim().min(1).max(240),
  probability: z.enum(LEAD_PROBABILITIES).default("LOW"),
  status: z.enum(LEAD_STATUSES).default("Lead"),
  generalTimeline: z.string().trim().max(500).nullable().optional(),
  anticipatedStartDate: projectStartDateSchema,
  ...projectSiteAddressShape,
  squareFootage: z.string().optional().nullable(),
  potentialFee: z.string().optional().nullable(),
  estimatedReimbursableExpenses: reimbursableEstimateSchema,
});

export type InsertLead = z.infer<typeof insertLeadSchema>;
export type Lead = typeof leads.$inferSelect;

export const projectAssignments = pgTable("project_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadId: integer("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  memberId: varchar("member_id").notNull().references(() => workspaceMembers.id, { onDelete: "cascade" }),
  roles: jsonb("roles").$type<Array<"Project Admin" | "Project Manager" | "Designer">>().notNull().default([]),
}, t => ({ uniqueAssignment: uniqueIndex("project_assignment_unique").on(t.leadId, t.memberId) }));

// lead_companies: free-form role, no unique constraint on role, optional FK to companies/contacts
export const leadCompanies = pgTable("lead_companies", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadId: integer("lead_id").references(() => leads.id, { onDelete: "cascade" }).notNull(),
  companyRole: text("company_role").notNull(),
  companyId: varchar("company_id").references(() => companies.id, { onDelete: "set null" }),
  contactId: varchar("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  companyName: text("company_name"),
  addressLine1: text("address_line_1"),
  addressLine2: text("address_line_2"),
  city: text("city"),
  state: text("state"),
  zip: text("zip"),
}, (t) => ({
  leadIdIdx: index("lead_companies_lead_id_idx").on(t.leadId),
}));

export const insertLeadCompanySchema = createInsertSchema(leadCompanies).omit({
  id: true,
}).extend({
  companyRole: z.string().min(1, "Role is required"),
  companyId: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
});

export const insertLeadCompanyInputSchema = insertLeadCompanySchema.omit({ leadId: true });

export type InsertLeadCompany = z.infer<typeof insertLeadCompanySchema>;
export type InsertLeadCompanyInput = z.infer<typeof insertLeadCompanyInputSchema>;
export type LeadCompany = typeof leadCompanies.$inferSelect;

export interface LeadCompanyWithLinked extends LeadCompany {
  linkedCompany?: Company | null;
  linkedContact?: Contact | null;
}

export interface LeadWithCompanies extends Lead {
  companies: LeadCompanyWithLinked[];
}

// ─── Proposals ──────────────────────────────────────────────────────────────────

export const PROPOSAL_STATUSES = ["Draft", "Sent", "Revision", "Signed", "Declined"] as const;
export type ProposalStatus = typeof PROPOSAL_STATUSES[number];

export const PROPOSAL_TYPES = ["Standard", "Additional Services"] as const;
export type ProposalType = typeof PROPOSAL_TYPES[number];

export const FEE_TYPES = ["Fixed", "Hourly"] as const;
export type FeeType = typeof FEE_TYPES[number];

export const PHASE_TYPES = [
  "Schematic Design",
  "Design Development",
  "Documentation",
  "Bid/Permit",
  "Construction Administration",
  "Furniture (FF&E)",
] as const;
export type PhaseType = typeof PHASE_TYPES[number];

export const CONSULTANTS = [
  "Interior Design",
  "Architecture",
  "MEP Engineering",
  "Structural Engineering",
  "Equipment Vendor",
  "Furniture Dealer",
] as const;
export type ConsultantType = typeof CONSULTANTS[number];

export const proposals = pgTable("proposals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadId: integer("lead_id").references(() => leads.id, { onDelete: "cascade" }).notNull(),
  name: text("name").notNull(),
  description: text("description"),
  status: text("status").notNull().default("Draft"),
  proposalType: text("proposal_type").notNull().default("Standard"),
  estimatedReimbursableExpenses: numeric("estimated_reimbursable_expenses", { precision: 12, scale: 2 }),
  docUrl: text("doc_url"),
  dateSent: timestamp("date_sent"),
  dateSigned: timestamp("date_signed"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({
  leadIdIdx: index("proposals_lead_id_idx").on(t.leadId),
}));

export const insertProposalSchema = createInsertSchema(proposals).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  estimatedReimbursableExpenses: true,
}).extend({
  status: z.enum(PROPOSAL_STATUSES).optional(),
  proposalType: z.enum(PROPOSAL_TYPES).optional(),
  dateSent: z.string().optional().nullable(),
  dateSigned: z.string().optional().nullable(),
});

export type InsertProposal = z.infer<typeof insertProposalSchema>;
export type Proposal = typeof proposals.$inferSelect;

export const proposalDocumentEvents = pgTable("proposal_document_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  proposalId: varchar("proposal_id").notNull().references(() => proposals.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"created" | "status_changed" | "scope_updated" | "updated" | "generated">().notNull(),
  actorName: text("actor_name").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  fromStatus: text("from_status"),
  toStatus: text("to_status"),
  documentId: text("document_id"),
  docUrl: text("doc_url"),
  outputName: text("output_name"),
  templateName: text("template_name"),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>(),
}, t => ({
  proposalIdx: index("proposal_document_events_proposal_idx").on(t.proposalId),
  generatedOnce: uniqueIndex("proposal_document_events_generated_unique").on(t.proposalId, t.documentId),
}));
export type ProposalDocumentEvent = typeof proposalDocumentEvents.$inferSelect;

export const proposalPhases = pgTable("proposal_phases", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  proposalId: varchar("proposal_id").references(() => proposals.id, { onDelete: "cascade" }).notNull(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  projectPhaseId: varchar("project_phase_id").references(() => projectPhases.id, { onDelete: "set null" }),
  timeline: text("timeline"),
  scopeCopy: jsonb("scope_copy").$type<PhaseScopeCopy>(),
  scopeVersion: integer("scope_version").notNull().default(1),
}, (t) => ({
  proposalIdIdx: index("proposal_phases_proposal_id_idx").on(t.proposalId),
}));

export type ProposalPhase = typeof proposalPhases.$inferSelect;

export const proposalFeeLines = pgTable("proposal_fee_lines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phaseId: varchar("phase_id").references(() => proposalPhases.id, { onDelete: "cascade" }).notNull(),
  consultant: text("consultant").notNull(),
  feeType: text("fee_type").notNull().default("Fixed"),
  amount: numeric("amount", { precision: 12, scale: 2 }),
  sortOrder: integer("sort_order").notNull().default(0),
}, (t) => ({
  phaseIdIdx: index("proposal_fee_lines_phase_id_idx").on(t.phaseId),
}));

export type ProposalFeeLine = typeof proposalFeeLines.$inferSelect;

export interface ProposalPhaseWithLines extends ProposalPhase {
  feeLines: ProposalFeeLine[];
}

// Additional Services line items (flat list, no phase hierarchy)
export const proposalAdditionalLineItems = pgTable("proposal_additional_line_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  proposalId: varchar("proposal_id").references(() => proposals.id, { onDelete: "cascade" }).notNull(),
  description: text("description").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }),
  sortOrder: integer("sort_order").notNull().default(0),
}, (t) => ({
  proposalIdIdx: index("proposal_additional_line_items_proposal_id_idx").on(t.proposalId),
}));

export type ProposalAdditionalLineItem = typeof proposalAdditionalLineItems.$inferSelect;

export const insertAdditionalLineItemSchema = createInsertSchema(proposalAdditionalLineItems).omit({
  id: true,
});

export interface ProposalWithPhases extends Proposal {
  phases: ProposalPhaseWithLines[];
  additionalLineItems: ProposalAdditionalLineItem[];
  scopeLocked?: boolean;
}

// ─── Invoices ───────────────────────────────────────────────────────────────────

export const INVOICE_STATUSES = ["Draft", "Sent", "Paid"] as const;
export type InvoiceStatus = typeof INVOICE_STATUSES[number];

export const invoices = pgTable("invoices", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadId: integer("lead_id").references(() => leads.id, { onDelete: "cascade" }).notNull(),
  proposalId: varchar("proposal_id").references(() => proposals.id, { onDelete: "set null" }),
  invoiceNumber: integer("invoice_number").notNull(),
  status: text("status").notNull().default("Draft"),
  docUrl: text("doc_url"),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({
  leadIdIdx: index("invoices_lead_id_idx").on(t.leadId),
}));

export type Invoice = typeof invoices.$inferSelect;

export const invoiceFeeLineSnapshots = pgTable("invoice_fee_line_snapshots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceId: varchar("invoice_id").references(() => invoices.id, { onDelete: "cascade" }).notNull(),
  proposalFeeLineId: varchar("proposal_fee_line_id").notNull(),
  consultant: text("consultant").notNull(),
  feeType: text("fee_type").notNull(),
  baseFee: numeric("base_fee", { precision: 12, scale: 2 }),
  percentComplete: numeric("percent_complete", { precision: 5, scale: 2 }),
  earned: numeric("earned", { precision: 12, scale: 2 }),
  previousBilling: numeric("previous_billing", { precision: 12, scale: 2 }),
  currentBilling: numeric("current_billing", { precision: 12, scale: 2 }),
  hoursWorked: numeric("hours_worked", { precision: 10, scale: 2 }),
  ratePerHour: numeric("rate_per_hour", { precision: 10, scale: 2 }),
  sortOrder: integer("sort_order").notNull().default(0),
}, (t) => ({
  invoiceIdIdx: index("invoice_fee_line_snapshots_invoice_id_idx").on(t.invoiceId),
}));

export type InvoiceFeeLineSnapshot = typeof invoiceFeeLineSnapshots.$inferSelect;

export const EXPENSE_TYPES = ["Mileage", "Parking", "Shipping", "Printing"] as const;
export type ExpenseType = typeof EXPENSE_TYPES[number];

export const hoursEntries = pgTable("hours_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceId: varchar("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
  leadId: integer("lead_id").references(() => leads.id, { onDelete: "cascade" }).notNull(),
  date: text("date").notNull(),
  description: text("description").notNull(),
  hours: numeric("hours", { precision: 10, scale: 2 }).notNull(),
  ratePerHour: numeric("rate_per_hour", { precision: 10, scale: 2 }).notNull(),
}, (t) => ({
  invoiceIdIdx: index("hours_entries_invoice_id_idx").on(t.invoiceId),
  leadIdIdx: index("hours_entries_lead_id_idx").on(t.leadId),
}));

export type HoursEntry = typeof hoursEntries.$inferSelect;
export type ProjectHoursEntry = HoursEntry;

export const expenseEntries = pgTable("expense_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceId: varchar("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
  leadId: integer("lead_id").references(() => leads.id, { onDelete: "cascade" }).notNull(),
  date: text("date").notNull(),
  expenseType: text("expense_type").notNull(),
  billedDate: text("billed_date"),
  milesTraveled: numeric("miles_traveled", { precision: 10, scale: 2 }),
  ratePerMile: numeric("rate_per_mile", { precision: 10, scale: 4 }),
  amount: numeric("amount", { precision: 12, scale: 2 }),
}, (t) => ({
  invoiceIdIdx: index("expense_entries_invoice_id_idx").on(t.invoiceId),
  leadIdIdx: index("expense_entries_lead_id_idx").on(t.leadId),
}));

export type ExpenseEntry = typeof expenseEntries.$inferSelect;
export type ProjectExpenseEntry = ExpenseEntry;

export const projectComments = pgTable("project_comments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadId: integer("lead_id").references(() => leads.id, { onDelete: "cascade" }).notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type ProjectComment = typeof projectComments.$inferSelect;

export const workspaceStandardPhases = pgTable("workspace_standard_phases", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  defaultTimeline: text("default_timeline"),
  scopeHtml: text("scope_html").notNull().default(""),
  noNarrative: boolean("no_narrative").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  archived: boolean("archived").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, t => ({ workspaceIdx: index("workspace_standard_phases_workspace_idx").on(t.workspaceId) }));

export type WorkspaceStandardPhase = typeof workspaceStandardPhases.$inferSelect;

// Project-owned work is independent of a proposal document's issued snapshot.
export const projectWorkSetup = pgTable("project_work_setup", {
  leadId: integer("lead_id").primaryKey().references(() => leads.id, { onDelete: "cascade" }),
  sourceProposalId: varchar("source_proposal_id"),
  initializedAt: timestamp("initialized_at").notNull().defaultNow(),
});
export const projectPhases = pgTable("project_phases", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadId: integer("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  standardPhaseId: varchar("standard_phase_id").references(() => workspaceStandardPhases.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  timeline: text("timeline"),
  scopeCopy: jsonb("scope_copy").$type<PhaseScopeCopy>(),
  sortOrder: integer("sort_order").notNull().default(0),
  archived: boolean("archived").notNull().default(false),
  version: integer("version").notNull().default(1),
}, t => ({ leadIdx: index("project_phases_lead_idx").on(t.leadId) }));
export const projectPhaseFees = pgTable("project_phase_fees", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phaseId: varchar("phase_id").notNull().references(() => projectPhases.id, { onDelete: "cascade" }),
  consultant: text("consultant").notNull(),
  feeType: text("fee_type").notNull().default("Fixed"),
  amount: numeric("amount", { precision: 12, scale: 2 }),
  sortOrder: integer("sort_order").notNull().default(0),
}, t => ({ phaseIdx: index("project_phase_fees_phase_idx").on(t.phaseId) }));
export const projectTasks = pgTable("project_tasks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadId: integer("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  phaseId: varchar("phase_id").references(() => projectPhases.id),
  assigneeId: varchar("assignee_id").references(() => users.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  priority: text("priority").default("Normal"),
  status: text("status").default("To do"),
  entryType: text("entry_type").$type<"Task" | "Reminder" | "Meeting" | "Note">().notNull().default("Task"),
  meetingDate: text("meeting_date"),
  meetingTime: text("meeting_time"),
  authorId: varchar("author_id").references(() => users.id, { onDelete: "set null" }),
  authorName: text("author_name"),
  creationRequestId: varchar("creation_request_id"),
  creationFingerprint: text("creation_fingerprint"),
  dueDate: text("due_date"),
  archived: boolean("archived").notNull().default(false),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, t => ({
  leadIdx: index("project_tasks_lead_idx").on(t.leadId),
  uniqueCreation: uniqueIndex("project_entry_creation_unique").on(t.leadId, t.creationRequestId),
}));
export const projectTaskNotes = pgTable("project_task_notes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  taskId: varchar("task_id").notNull().references(() => projectTasks.id, { onDelete: "cascade" }),
  authorId: varchar("author_id").references(() => users.id, { onDelete: "set null" }),
  authorName: text("author_name").notNull(),
  content: text("content").notNull(),
  requestId: varchar("request_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => ({
  taskIdx: index("project_task_notes_task_idx").on(t.taskId),
  requestUnique: uniqueIndex("project_task_note_request_unique").on(t.taskId, t.requestId),
}));
export const appDataMigrations = pgTable("app_data_migrations", {
  name: text("name").primaryKey(),
  appliedAt: timestamp("applied_at").notNull().defaultNow(),
});

// ─── Consultant Contracts ──────────────────────────────────────────────────────

export const consultantContracts = pgTable("consultant_contracts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  proposalId: varchar("proposal_id").references(() => proposals.id, { onDelete: "cascade" }).notNull(),
  consultant: text("consultant").notNull(),
  docUrl: text("doc_url").notNull(),
  generatedAt: timestamp("generated_at").notNull().defaultNow(),
}, (t) => ({
  proposalIdIdx: index("consultant_contracts_proposal_id_idx").on(t.proposalId),
}));

export type ConsultantContract = typeof consultantContracts.$inferSelect;

// Billing snapshots for Additional Services line items on invoices
export const invoiceAdditionalLineItemSnapshots = pgTable("invoice_additional_line_item_snapshots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceId: varchar("invoice_id").references(() => invoices.id, { onDelete: "cascade" }).notNull(),
  additionalLineItemId: varchar("additional_line_item_id").notNull(),
  description: text("description").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }),
  percentComplete: numeric("percent_complete", { precision: 5, scale: 2 }),
  previousBilling: numeric("previous_billing", { precision: 12, scale: 2 }),
  currentBilling: numeric("current_billing", { precision: 12, scale: 2 }),
  sortOrder: integer("sort_order").notNull().default(0),
}, (t) => ({
  invoiceIdIdx: index("invoice_additional_line_item_snapshots_invoice_id_idx").on(t.invoiceId),
}));

export type InvoiceAdditionalLineItemSnapshot = typeof invoiceAdditionalLineItemSnapshots.$inferSelect;

export interface InvoiceWithDetails extends Invoice {
  feeLineSnapshots: InvoiceFeeLineSnapshot[];
  additionalLineItemSnapshots: InvoiceAdditionalLineItemSnapshot[];
  hoursEntries: HoursEntry[];
  expenseEntries: ExpenseEntry[];
}

// ─── Proposal input types (shared between storage interface and repositories) ──

export const proposalFeeLineInputSchema = z.object({
  consultant: z.string(),
  feeType: z.string(),
  amount: z.string().nullable(),
  sortOrder: z.number().int(),
});
export type ProposalFeeLineInput = z.infer<typeof proposalFeeLineInputSchema>;

export const proposalPhaseInputSchema = z.object({
  name: z.string(),
  sortOrder: z.number().int(),
  feeLines: z.array(proposalFeeLineInputSchema),
});
export type ProposalPhaseInput = z.infer<typeof proposalPhaseInputSchema>;

export const additionalLineItemInputSchema = z.object({
  description: z.string(),
  amount: z.string().nullable(),
  sortOrder: z.number().int(),
});
export type AdditionalLineItemInput = z.infer<typeof additionalLineItemInputSchema>;

// ─── Invoice input types (shared between storage interface and repositories) ───

export const invoiceFeeLineSnapshotInputSchema = z.object({
  proposalFeeLineId: z.string(),
  percentComplete: z.string().optional(),
  hoursWorked: z.string().optional(),
  ratePerHour: z.string().optional(),
});
export type InvoiceFeeLineSnapshotInput = z.infer<typeof invoiceFeeLineSnapshotInputSchema>;

export const invoiceHoursInputSchema = z.object({
  date: z.string(),
  description: z.string(),
  hours: z.string(),
  ratePerHour: z.string(),
});
export type InvoiceHoursInput = z.infer<typeof invoiceHoursInputSchema>;

export const invoiceExpenseInputSchema = z.object({
  date: z.string(),
  expenseType: z.string(),
  billedDate: z.string().optional(),
  milesTraveled: z.string().optional(),
  ratePerMile: z.string().optional(),
  amount: z.string().optional(),
});
export type InvoiceExpenseInput = z.infer<typeof invoiceExpenseInputSchema>;

export const invoiceAdditionalLineItemInputSchema = z.object({
  additionalLineItemId: z.string(),
  description: z.string(),
  amount: z.string().nullable(),
  percentComplete: z.string(),
});
export type InvoiceAdditionalLineItemInput = z.infer<typeof invoiceAdditionalLineItemInputSchema>;

// ─── Template / Doc Builder types (not stored in DB) ──────────────────────────

export type TagType = 'field' | 'content';

export interface TemplateTag {
  type: string;
  name: string;
  tagType: TagType;
  startIndex: number;
  endIndex: number;
}

export interface TemplateSection {
  id: string;
  title: string;
  tags: TemplateTag[];
  startIndex: number;
  endIndex: number;
  children: TemplateSection[];
}

export interface ParsedTemplate {
  documentId: string;
  documentName: string;
  sections: TemplateSection[];
  allTags: TemplateTag[];
}

export interface TagMapping {
  tagName: string;
  tagType: TagType;
  snippetId: string | null;
  customContent: string | null;
  fieldValueId: string | null;
  sectionHeader?: string | null;
  sectionHeaderLevel?: string | null;
  builtinContent?: "proposal_scope";
}

export interface GenerateDocumentRequest {
  templateId: string;
  templateName: string;
  outputName: string;
  tagMappings: TagMapping[];
  sectionOrder: string[];
}

export const generateDocumentRequestSchema = z.object({
  proposalId: z.string().uuid().optional(),
  templateId: z.string(),
  templateName: z.string(),
  outputName: z.string(),
  tagMappings: z.array(z.object({
    tagName: z.string(),
    tagType: z.enum(['field', 'content']),
    snippetId: z.string().nullable(),
    customContent: z.string().nullable(),
    fieldValueId: z.string().nullable(),
    sectionHeader: z.string().nullable().optional(),
    sectionHeaderLevel: z.string().nullable().optional(),
    builtinContent: z.literal("proposal_scope").optional(),
  })),
  sectionOrder: z.array(z.string()),
});

export type GenerateDocumentRequestType = z.infer<typeof generateDocumentRequestSchema>;
