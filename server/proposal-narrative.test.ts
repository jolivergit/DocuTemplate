import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "./db";
import { users, workspaces, workspaceMembers, leads, contentSnippets } from "@shared/schema";
import { assembleProposalScope, scopeEditSchema } from "@shared/proposal-narrative";
import { sanitizeScopeHtml } from "./services/scope-content";
import { generateDocument } from "./services/doc-generation";
import { ensurePersonalWorkspace } from "./workspaces";
import { registerRoutes } from "./routes/index";
import { storage } from "./storage";

test("scope edits require one explicit operation and assembly uses only supplied phases in order", () => {
  assert.equal(scopeEditSchema.safeParse({ version: 1 }).success, false);
  assert.equal(scopeEditSchema.safeParse({ version: 1, html: "a", noNarrative: true }).success, false);
  assert.equal(scopeEditSchema.safeParse({ version: 1, html: "a", refreshFromProject: true }).success, false);
  assert.equal(scopeEditSchema.safeParse({ version: 1, noNarrative: true }).success, true);
  assert.equal(scopeEditSchema.safeParse({ version: 0, html: "a" }).success, false);
  assert.equal(scopeEditSchema.safeParse({ version: 1, html: "a", untrusted: true }).success, false);
  const result = assembleProposalScope([
    { id: "b", name: "Second", sortOrder: 2, scopeCopy: { html: "<h2>Second</h2>", noNarrative: false } },
    { id: "d", name: "Omitted", sortOrder: 3, scopeCopy: { html: "", noNarrative: true } },
    { id: "a", name: "First", sortOrder: 1, scopeCopy: { html: "<h2>First</h2>", noNarrative: false } },
    { id: "c", name: "Custom work", sortOrder: 0 },
  ]);
  assert.equal(result.html, "<h2>First</h2>\n<h2>Second</h2>");
  assert.deepEqual(result.missingPhases, ["Custom work"]);
  assert.deepEqual(assembleProposalScope([]), { html: "", missingPhases: [] });
});

test("scope sanitization keeps formatted fields and lists, removes executable markup and rejects empty content", () => {
  const safe = sanitizeScopeHtml('<h2 onclick="bad()">Design</h2><p style="color:#333;background-image:url(x)">Timeline: {{ph_sd_time}} &amp; review</p><ul><li><strong>Plan</strong></li></ul><script>alert(1)</script><img src=x onerror=bad()><a href="javascript:bad()">link</a>');
  assert(safe.includes("<h2>Design</h2>"));
  assert(safe.includes("{{ph_sd_time}} &amp; review"));
  assert(safe.includes("<ul><li><strong>Plan</strong></li></ul>"));
  assert(!/script|onclick|onerror|javascript|background-image|alert|<img/i.test(safe));
  assert.throws(() => sanitizeScopeHtml("<p>&nbsp;</p><script>x</script>"), /Enter scope wording/);
});

function googleDouble(tag = "proposal_scope") {
  const requests: any[] = [];
  let copies = 0;
  const docs = { documents: {
    batchUpdate: async ({ requestBody }: any) => { requests.push(...requestBody.requests); return { data: {} }; },
    get: async () => ({ data: { body: { content: [{ paragraph: { elements: [{
      startIndex: 1, textRun: { content: `<<${tag}>>` },
    }] } }] } } }),
  } } as any;
  const drive = { files: { copy: async () => { copies++; return { data: { id: "scope-copy" } }; } } } as any;
  return { docs, drive, requests, copies: () => copies };
}
const scopeRequest = (tagName = "proposal_scope") => ({
  templateId: "template", templateName: "Scope example", outputName: "Example", sectionOrder: [],
  tagMappings: [{ tagName, tagType: "content" as const, snippetId: null, customContent: null,
    fieldValueId: null, builtinContent: "proposal_scope" as const }],
});

test("explicit built-in scope resolves rich text fields, escapes data, and retains exact generated evidence", async () => {
  const g = googleDouble();
  const result = await generateDocument("user", scopeRequest(), g.docs, g.drive,
    { ph_sd_time: "2 weeks", proj_name: "A & B <site>", unrelated_private_value: "not used" },
    { html: "<h2>{{proj_name}}</h2><p>Timeline: {{ph_sd_time}}</p><ul><li>Plan</li></ul>", missingPhases: [] });
  assert.equal(g.copies(), 1);
  assert(g.requests.some(r => r.insertText?.text.includes("Timeline: 2 weeks")));
  assert(g.requests.some(r => r.insertText?.text.includes("A & B <site>")));
  assert(g.requests.some(r => r.updateParagraphStyle || r.createParagraphBullets));
  assert.deepEqual((result.inputs as any).fields, { ph_sd_time: "2 weeks", proj_name: "A & B <site>" });
  assert((result.inputs as any).resolvedContent.proposal_scope.includes("A &amp; B &lt;site&gt;"));
  assert(!(result.inputs as any).fields.unrelated_private_value);
});

test("missing narrative, unknown fields, conflicting mappings and missing Standard context fail before Google copy", async () => {
  for (const scope of [
    undefined,
    { html: "", missingPhases: ["Planning"] },
    { html: "<p>{{unknown_field}}</p>", missingPhases: [] },
    { html: "<p>{{ph_sd_time}}</p>", missingPhases: [] },
  ]) {
    const g = googleDouble();
    await assert.rejects(() => generateDocument("user", scopeRequest(), g.docs, g.drive,
      { ph_sd_time: "{{unmapped}}" }, scope), /scope|Scope/);
    assert.equal(g.copies(), 0);
  }
  const g = googleDouble();
  const request = scopeRequest();
  await assert.rejects(() => generateDocument("user", {
    ...request, tagMappings: [{ ...request.tagMappings[0], customContent: "override" }],
  }, g.docs, g.drive, {}, { html: "Saved", missingPhases: [] }), /not both/);
  assert.equal(g.copies(), 0);
});

test("an ordinary custom proposal_scope tag is unchanged, and explicitly empty built-in scope clears its marker", async () => {
  const custom = googleDouble();
  await generateDocument("user", { ...scopeRequest(), tagMappings: [{
    tagName: "proposal_scope", tagType: "content", customContent: "User's own passage", snippetId: null, fieldValueId: null,
  }] }, custom.docs, custom.drive, {}, { html: "", missingPhases: ["Missing phase"] });
  assert(custom.requests.some(r => r.replaceAllText?.replaceText === "User's own passage"));
  const empty = googleDouble("scope_here");
  await generateDocument("user", scopeRequest("scope_here"), empty.docs, empty.drive, {}, { html: "", missingPhases: [] });
  assert(empty.requests.some(r => r.replaceAllText?.containsText.text === "<<scope_here>>" && r.replaceAllText.replaceText === ""));
});

test("deleted or foreign personal field/snippet scope mappings and nested dependencies block Google copy", async () => {
  const readField = storage.getFieldValueById, readSnippet = storage.getContentSnippetById;
  storage.getFieldValueById = async () => undefined;
  storage.getContentSnippetById = async () => undefined;
  try {
    for (const reference of [{ fieldValueId: "unavailable-field", snippetId: null },
      { fieldValueId: null, snippetId: "unavailable-snippet" }]) {
      for (const nested of [false, true]) {
        const g = googleDouble(), request = scopeRequest();
        await assert.rejects(() => generateDocument("user", {
          ...request, tagMappings: [...request.tagMappings, {
            tagName: "meeting_count", tagType: "field", customContent: null, ...reference,
          }],
        }, g.docs, g.drive, nested ? { review_text: "{{meeting_count}} reviews" } : {},
        { html: `<p>{{${nested ? "review_text" : "meeting_count"}}}</p>`, missingPhases: [] }), /needs a valid mapping/);
        assert.equal(g.copies(), 0);
      }
    }
    const blank = googleDouble();
    await generateDocument("user", scopeRequest(), blank.docs, blank.drive,
      { ph_sd_time: "" }, { html: "<p>Timeline: {{ph_sd_time}}</p>", missingPhases: [] });
    assert.equal(blank.copies(), 1);
    // An existing, owned custom field is also allowed to be intentionally blank.
    storage.getFieldValueById = async () => ({ value: "" } as any);
    const owned = googleDouble(), request = scopeRequest();
    await generateDocument("user", { ...request, tagMappings: [...request.tagMappings, {
      tagName: "meeting_count", tagType: "field", customContent: null, snippetId: null, fieldValueId: "owned-blank",
    }] }, owned.docs, owned.drive, {}, { html: "<p>{{meeting_count}}</p>", missingPhases: [] });
    assert.equal(owned.copies(), 1);
  } finally {
    storage.getFieldValueById = readField; storage.getContentSnippetById = readSnippet;
  }
});

test("scope copies remain private at source, versioned, proposal-specific and immutable after issue", async t => {
  const tag = randomUUID(), actors = new Map<string, typeof users.$inferSelect>();
  const userIds: string[] = [], firmIds: string[] = [];
  for (const key of ["owner", "member", "unassigned", "foreign"]) {
    const [user] = await db.insert(users).values({
      googleId: `scope-${tag}-${key}`, email: `${key}-${tag}@example.invalid`, name: `Scope ${key}`, accessToken: "", emailVerified: true,
    }).returning();
    actors.set(key, user); userIds.push(user.id);
    firmIds.push((await ensurePersonalWorkspace(user)).id);
  }
  const firm = firmIds[0];
  for (const key of ["member", "unassigned"])
    await db.insert(workspaceMembers).values({ workspaceId: firm, userId: actors.get(key)!.id, role: "Member" });
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => {
    req.user = actors.get(req.get("X-Test-Actor") || "");
    req.isAuthenticated = (() => !!req.user) as typeof req.isAuthenticated; next();
  });
  const server = await registerRoutes(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const api = async (actor: string, method: string, path: string, body?: unknown, workspace = firm) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, {
      method, headers: { "X-Test-Actor": actor, "X-Workspace-Id": workspace, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() as any };
  };
  try {
    const base = `/api/leads/${(await api("owner", "POST", "/api/leads", { projectName: "Scope test" })).body.id}`;
    const leadId = Number(base.split("/").pop());
    let team = (await api("owner", "GET", `${base}/team`)).body;
    assert.equal((await api("owner", "PUT", `${base}/team`, { version: team.version, members: [
      { userId: actors.get("owner")!.id, assigned: true, roles: ["Project Admin"] },
      { userId: actors.get("member")!.id, assigned: true, roles: ["Designer"] },
    ] })).status, 200);
    const snippet = (await api("owner", "POST", "/api/content-snippets", {
      title: "Schematic scope", content: "<h2>Schematic Design</h2><p>Timeline: {{ph_sd_time}}</p><ul><li>One review</li></ul>",
    })).body;
    const foreignSnippet = (await api("foreign", "POST", "/api/content-snippets", {
      title: "Private scope", content: "<p>Private</p>",
    }, firmIds[3])).body;
    let phase = (await api("owner", "POST", `${base}/work/phases`, { name: "Schematic Design", timeline: "2 weeks" })).body;
    const other = (await api("owner", "POST", `${base}/work/phases`, { name: "Custom planning" })).body;
    const phaseScope = `${base}/work/phases/${phase.id}/scope`;
    await t.test("library copies require personal ownership and project assignment", async () => {
      assert.equal((await api("owner", "PATCH", phaseScope, { version: phase.version, snippetId: foreignSnippet.id })).status, 404);
      assert.equal((await api("member", "PATCH", phaseScope, { version: phase.version, snippetId: snippet.id })).status, 404);
      assert([403, 404].includes((await api("unassigned", "PATCH", phaseScope, { version: phase.version, html: "<p>No access</p>" })).status));
      const copied = await api("owner", "PATCH", phaseScope, { version: phase.version, snippetId: snippet.id });
      assert.equal(copied.status, 200); phase = copied.body;
      assert.equal(phase.scopeCopy.sourceTitle, snippet.title);
      assert.equal((await api("owner", "PATCH", phaseScope, { version: 1, html: "<p>stale</p>" })).status, 409);
      const memberWork = (await api("member", "GET", `${base}/work`)).body;
      assert.equal(memberWork.phases.find((p: any) => p.id === phase.id).scopeCopy.html, snippet.content);
      assert.equal((await api("member", "GET", "/api/content-snippets")).body.some((s: any) => s.id === snippet.id), false);
    });
    let proposal: any;
    await t.test("new proposal copies selected phases, while library changes and deletion do not rewrite saved copies", async () => {
      const created = await api("member", "POST", `${base}/proposals`, { name: "Selected scope", selectedPhaseIds: [phase.id] });
      assert.equal(created.status, 200); proposal = created.body;
      assert.equal(proposal.phases.length, 1);
      assert.equal(proposal.phases[0].scopeCopy.html, snippet.content);
      await api("owner", "PATCH", `/api/content-snippets/${snippet.id}`, { content: "<p>New library default</p>" });
      assert.equal((await api("member", "GET", `/api/proposals/${proposal.id}`)).body.phases[0].scopeCopy.html, snippet.content);
      await api("owner", "DELETE", `/api/content-snippets/${snippet.id}`);
      assert.equal((await api("member", "GET", `/api/proposals/${proposal.id}`)).body.phases[0].scopeCopy.html, snippet.content);
    });
    const proposalScope = `/api/proposals/${proposal.id}/phases/${proposal.phases[0].id}/scope`;
    await t.test("draft reimbursable estimates follow project defaults without changing fixed fees", async () => {
      const before = (await api("owner", "GET", `/api/proposals/${proposal.id}/template-fields`)).body.fields;
      let project = (await api("owner", "GET", base)).body;
      assert.equal((await api("owner", "PATCH", `${base}/setup`, {
        version: project.setupVersion, estimatedReimbursableExpenses: "500",
      })).status, 200);
      assert.equal((await api("member", "GET", `/api/proposals/${proposal.id}`)).body.estimatedReimbursableExpenses, "500.00");
      assert.equal((await api("owner", "POST", `/api/proposals/${proposal.id}/refresh-from-project`, {})).status, 200);
      const history = (await api("owner", "GET", `/api/proposals/${proposal.id}/history`)).body;
      assert(history.some((event: any) => event.snapshot.estimatedReimbursableExpenses === "500.00"));
      project = (await api("owner", "GET", base)).body;
      await api("owner", "PATCH", `${base}/setup`, { version: project.setupVersion, estimatedReimbursableExpenses: "750" });
      const fields = (await api("owner", "GET", `/api/proposals/${proposal.id}/template-fields`)).body.fields;
      assert.equal(fields.prop_reimb, "$750"); assert.equal(fields.proj_reimb, "$750");
      assert.equal(fields.prop_total, before.prop_total);
      assert.equal((await api("owner", "PATCH", `/api/proposals/${proposal.id}`, { estimatedReimbursableExpenses: "999" })).body.estimatedReimbursableExpenses, "750.00");
    });
    await t.test("proposal edits preserve defaults and require a current narrative version", async () => {
      const edited = await api("member", "PATCH", proposalScope, { version: 1, html: "<h2>Schematic Design</h2><p>Two reviews</p>" });
      assert.equal(edited.status, 200); proposal = edited.body;
      assert.equal((await api("owner", "PATCH", proposalScope, { version: 1, html: "<p>stale</p>" })).status, 409);
      assert.equal((await api("unassigned", "PATCH", proposalScope, { version: 2, html: "<p>unauthorized</p>" })).status, 404);
      assert.equal((await api("owner", "GET", `${base}/work`)).body.phases.find((p: any) => p.id === phase.id).scopeCopy.html, snippet.content);
      phase = (await api("owner", "PATCH", phaseScope, { version: phase.version, html: "<h2>Schematic Design</h2><p>Changed project default</p>" })).body;
      await api("owner", "POST", `/api/proposals/${proposal.id}/refresh-from-project`, { selectedPhaseIds: [other.id, phase.id] });
      proposal = (await api("owner", "GET", `/api/proposals/${proposal.id}`)).body;
      assert.equal(proposal.phases.find((p: any) => p.projectPhaseId === phase.id).scopeCopy.html.includes("Two reviews"), true);
      const fields = (await api("member", "GET", `/api/proposals/${proposal.id}/template-fields`)).body;
      assert.deepEqual(fields.scope.missingPhases, ["Custom planning"]);
      assert.equal(fields.scope.html.includes("Changed project default"), false);
      const refreshed = await api("owner", "PATCH", proposalScope, { version: 2, refreshFromProject: true });
      assert.equal(refreshed.status, 200);
      assert(refreshed.body.phases.find((p: any) => p.projectPhaseId === phase.id).scopeCopy.html.includes("Changed project default"));
    });
    await t.test("explicit no-narrative is distinct from missing content and issuance freezes scope", async () => {
      proposal = (await api("owner", "GET", `/api/proposals/${proposal.id}`)).body;
      const custom = proposal.phases.find((p: any) => p.projectPhaseId === other.id);
      assert.equal((await api("owner", "PATCH", `/api/proposals/${proposal.id}/phases/${custom.id}/scope`, {
        version: custom.scopeVersion, noNarrative: true,
      })).status, 200);
      assert.deepEqual((await api("owner", "GET", `/api/proposals/${proposal.id}/template-fields`)).body.scope.missingPhases, []);
      assert.equal((await api("owner", "PATCH", `/api/proposals/${proposal.id}`, { status: "Sent" })).status, 200);
      assert.equal((await api("owner", "PATCH", proposalScope, { version: 3, html: "<p>change issued</p>" })).status, 409);
      assert.equal((await api("owner", "PATCH", `/api/proposals/${proposal.id}`, { status: "Draft" })).status, 400);
      const issued = (await api("owner", "GET", `/api/proposals/${proposal.id}`)).body;
      assert.equal(issued.estimatedReimbursableExpenses, "750.00");
      const latestProject = (await api("owner", "GET", base)).body;
      await api("owner", "PATCH", `${base}/setup`, { version: latestProject.setupVersion, estimatedReimbursableExpenses: "900" });
      const issuedFields = (await api("owner", "GET", `/api/proposals/${proposal.id}/template-fields`)).body.fields;
      assert.equal(issuedFields.prop_reimb, "$750"); assert.equal(issuedFields.proj_reimb, "$900");
      assert.equal((await api("owner", "GET", `/api/proposals/${proposal.id}`)).body.estimatedReimbursableExpenses, "750.00");
      phase = (await api("owner", "PATCH", phaseScope, { version: phase.version, html: "<p>Future project default</p>" })).body;
      assert.deepEqual((await api("owner", "GET", `/api/proposals/${proposal.id}`)).body.phases, issued.phases);
      const history = (await api("owner", "GET", `/api/proposals/${proposal.id}/history`)).body;
      assert(history.some((event: any) => event.snapshot.phases.some((p: any) => p.scopeCopy?.html.includes("Two reviews"))));
      const version = { documentId: "scope-version", docUrl: "https://docs.google.com/document/d/scope-version/edit",
        outputName: "Issued scope", templateId: "scope-template", templateName: "Scope template",
        snapshot: { inputs: { resolvedContent: { proposal_scope: "<p>Exact issued wording</p>" } } } };
      const first = await api("owner", "POST", `/api/proposals/${proposal.id}/generated-documents`, version);
      const retry = await api("owner", "POST", `/api/proposals/${proposal.id}/generated-documents`, version);
      assert.equal(first.status, 200); assert.equal(retry.body.id, first.body.id);
      assert.deepEqual(retry.body.snapshot.inputs, version.snapshot.inputs);
    });
    await t.test("firm standard phases auto-seed, copy default scope onto new project phases, and stay isolated after edits", async () => {
      const seeded = await api("member", "GET", "/api/standard-phases");
      assert.equal(seeded.status, 200);
      assert.equal(seeded.body.length, 6);
      const sd = seeded.body.find((p: any) => p.name === "Schematic Design");
      assert(sd);
      // Members cannot edit firm standard phases; Owners can.
      assert.equal((await api("member", "PATCH", `/api/standard-phases/${sd.id}`, { scopeHtml: "<p>Blocked</p>" })).status, 403);
      const updated = await api("owner", "PATCH", `/api/standard-phases/${sd.id}`, {
        defaultTimeline: "4 weeks",
        scopeHtml: "<h2>Schematic Design</h2><p>Firm standard deliverable</p>",
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.body.defaultTimeline, "4 weeks");
      // Creating a project phase linked by standardPhaseId copies the wording automatically, even if renamed.
      const createdPhase = await api("member", "POST", `${base}/work/phases`, {
        name: "SD — Site Study",
        timeline: "4 weeks",
        standardPhaseId: sd.id,
        feeLines: [],
      });
      assert.equal(createdPhase.status, 201);
      assert.equal(createdPhase.body.standardPhaseId, sd.id);
      assert.equal(createdPhase.body.scopeCopy.html, "<h2>Schematic Design</h2><p>Firm standard deliverable</p>");
      // Updating the standard phase later does not rewrite the already-created project phase.
      await api("owner", "PATCH", `/api/standard-phases/${sd.id}`, {
        scopeHtml: "<h2>Schematic Design</h2><p>Updated firm standard</p>",
      });
      const latestWork = (await api("member", "GET", `${base}/work`)).body;
      assert.equal(
        latestWork.phases.find((p: any) => p.id === createdPhase.body.id).scopeCopy.html,
        "<h2>Schematic Design</h2><p>Firm standard deliverable</p>",
      );
      // Draft proposals can also load wording inline from a standard phase by ID.
      const adHoc = await api("owner", "POST", `${base}/work/phases`, { name: "Ad-hoc phase", timeline: null, feeLines: [] });
      const draft = (await api("owner", "POST", `${base}/proposals`, { name: "Inline std test", selectedPhaseIds: [adHoc.body.id] })).body;
      const beforeFields = (await api("owner", "GET", `/api/proposals/${draft.id}/template-fields`)).body;
      assert.deepEqual(beforeFields.scope.missingPhases, ["Ad-hoc phase"]);
      assert.equal(beforeFields.scopePhases.length, 1);
      assert.equal(beforeFields.scopePhases[0].hasScope, false);
      const applied = await api("owner", "PATCH", `/api/proposals/${draft.id}/phases/${draft.phases[0].id}/scope`, {
        version: draft.phases[0].scopeVersion,
        standardPhaseId: sd.id,
      });
      assert.equal(applied.status, 200);
      const afterFields = (await api("owner", "GET", `/api/proposals/${draft.id}/template-fields`)).body;
      assert.deepEqual(afterFields.scope.missingPhases, []);
      assert(afterFields.scope.html.includes("Updated firm standard"));
      // Older unlinked project phase matching an active Standard Phase by name auto-resolves on draft proposals without interaction.
      const legacySd = await api("owner", "POST", `${base}/work/phases`, { name: "Schematic Design", timeline: null, feeLines: [] });
      assert.equal(legacySd.body.standardPhaseId, null);
      const legacyDraft = (await api("owner", "POST", `${base}/proposals`, { name: "Legacy unlinked draft", selectedPhaseIds: [legacySd.body.id] })).body;
      const autoFields = (await api("owner", "GET", `/api/proposals/${legacyDraft.id}/template-fields`)).body;
      assert.deepEqual(autoFields.scope.missingPhases, []);
      assert(autoFields.scope.html.includes("Updated firm standard"));
      assert.equal(autoFields.scopePhases[0].hasScope, true);
      // Reordering proposal phases updates both scopePhases and assembled scope HTML order, and locks once issued.
      const ddStd = seeded.body.find((p: any) => p.name === "Design Development");
      await api("owner", "PATCH", `/api/standard-phases/${ddStd.id}`, {
        scopeHtml: "<h2>Design Development</h2><p>DD standard deliverable</p>",
      });
      const ddPhase = (await api("owner", "POST", `${base}/work/phases`, { name: "Design Development", timeline: null, standardPhaseId: ddStd.id, feeLines: [] })).body;
      const twoPhaseDraft = (await api("owner", "POST", `${base}/proposals`, {
        name: "Reorder scope test",
        selectedPhaseIds: [legacySd.body.id, ddPhase.id],
      })).body;
      const beforeReorder = (await api("owner", "GET", `/api/proposals/${twoPhaseDraft.id}/template-fields`)).body;
      assert.equal(beforeReorder.scopeReorderable, true);
      assert.deepEqual(beforeReorder.scopePhases.map((p: any) => p.name), ["Schematic Design", "Design Development"]);
      assert(beforeReorder.scope.html.indexOf("Updated firm standard") < beforeReorder.scope.html.indexOf("DD standard deliverable"));
      // Reject incomplete phase ID list
      assert.equal((await api("owner", "POST", `/api/proposals/${twoPhaseDraft.id}/phases/reorder`, { phaseIds: [beforeReorder.scopePhases[0].id] })).status, 400);
      // Reorder to [Design Development, Schematic Design]
      const reordered = await api("owner", "POST", `/api/proposals/${twoPhaseDraft.id}/phases/reorder`, {
        phaseIds: [beforeReorder.scopePhases[1].id, beforeReorder.scopePhases[0].id],
      });
      assert.equal(reordered.status, 200);
      const afterReorder = (await api("owner", "GET", `/api/proposals/${twoPhaseDraft.id}/template-fields`)).body;
      assert.deepEqual(afterReorder.scopePhases.map((p: any) => p.name), ["Design Development", "Schematic Design"]);
      assert(afterReorder.scope.html.indexOf("DD standard deliverable") < afterReorder.scope.html.indexOf("Updated firm standard"));
      // Issuing the proposal locks reordering
      assert.equal((await api("owner", "PATCH", `/api/proposals/${twoPhaseDraft.id}`, { status: "Sent" })).status, 200);
      const sentFields = (await api("owner", "GET", `/api/proposals/${twoPhaseDraft.id}/template-fields`)).body;
      assert.equal(sentFields.scopeReorderable, false);
      assert.equal((await api("owner", "POST", `/api/proposals/${twoPhaseDraft.id}/phases/reorder`, {
        phaseIds: [beforeReorder.scopePhases[0].id, beforeReorder.scopePhases[1].id],
      })).status, 409);
    });
    assert.equal((await api("owner", "GET", base)).body.id, leadId);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await db.delete(leads).where(inArray(leads.workspaceId, firmIds));
    await db.delete(contentSnippets).where(inArray(contentSnippets.userId, userIds));
    await db.delete(workspaces).where(inArray(workspaces.id, firmIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});
test.after(async () => { await pool.end(); });
