import { apiRequest, getActiveWorkspaceId, queryClient } from "@/lib/queryClient";
import type { ProposalWithPhases } from "@shared/schema";

function phaseTotal(phase: ProposalWithPhases["phases"][number]): number {
  return phase.feeLines.reduce((sum, line) => {
    if (line.feeType !== "Fixed" || !line.amount) return sum;
    const amount = Number(line.amount);
    return Number.isNaN(amount) ? sum : sum + amount;
  }, 0);
}

/** Populate Doc Builder's existing field-value workspace from a saved proposal. */
export async function loadProposalDocument(proposalId: string, projectName: string): Promise<void> {
  const workspaceId = getActiveWorkspaceId();
  const assertSameWorkspace = () => {
    if (getActiveWorkspaceId() !== workspaceId) {
      throw new Error("The active firm changed while preparing this document. No document fields were written.");
    }
  };
  const proposal = await apiRequest<ProposalWithPhases>("GET", `/api/proposals/${proposalId}`);
  assertSameWorkspace();
  await apiRequest("DELETE", "/api/field-values/by-prefix", {
    prefixes: ["proposal_", "project_name", "_proposal_phases", "_additional_services"],
  });

  let profile: Record<string, string> | null = null;
  try {
    profile = await apiRequest("GET", "/api/profile");
  } catch {
    assertSameWorkspace();
    profile = null;
  }
  assertSameWorkspace();

  const total = proposal.proposalType === "Additional Services"
    ? (proposal.additionalLineItems || []).reduce((sum, item) => sum + (item.amount ? Number(item.amount) || 0 : 0), 0)
    : proposal.phases.reduce((sum, phase) => sum + phaseTotal(phase), 0);
  const totalText = total > 0 ? `$${total.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}` : "";
  const mappings: { name: string; value: string }[] = [
    { name: "project_name", value: projectName || "" },
    { name: "proposal_name", value: proposal.name },
    { name: "proposal_total", value: totalText },
    { name: "proposal_date", value: proposal.dateSent ? new Date(proposal.dateSent).toLocaleDateString() : new Date().toLocaleDateString() },
    ...(profile ? [
      { name: "firm_name", value: profile.name || "" },
      { name: "firm_contact_name", value: profile.contactName || "" },
      { name: "firm_contact_title", value: profile.contactTitle || "" },
      { name: "firm_address", value: [profile.addressLine1, profile.addressLine2].filter(Boolean).join(", ") },
      { name: "firm_city", value: profile.city || "" },
      { name: "firm_state", value: profile.state || "" },
      { name: "firm_zip", value: profile.zip || "" },
      { name: "firm_phone", value: profile.phone || "" },
      { name: "firm_email", value: profile.email || "" },
    ] : []),
  ];
  const writes = mappings.filter(item => item.value).map(item => apiRequest("POST", "/api/field-values/upsert-by-name", item));

  if (proposal.proposalType === "Additional Services") {
    const rows = (proposal.additionalLineItems || []).map(item => ({ description: item.description, amount: item.amount }));
    if (rows.length) writes.push(apiRequest("POST", "/api/field-values/upsert-by-name", { name: "_additional_services_json", value: JSON.stringify(rows) }));
  } else {
    const rows = proposal.phases.flatMap(phase => {
      const timeline = (phase as typeof phase & { timeline?: string | null }).timeline ?? null;
      return phase.feeLines.length
        ? phase.feeLines.map(line => ({ phase: phase.name, timeline, consultant: line.consultant, feeType: line.feeType, amount: line.amount }))
        : [{ phase: phase.name, timeline, consultant: "", feeType: "", amount: null }];
    });
    if (rows.length) writes.push(apiRequest("POST", "/api/field-values/upsert-by-name", { name: "_proposal_phases_json", value: JSON.stringify(rows) }));
  }
  assertSameWorkspace();
  await Promise.all(writes);
  void queryClient.invalidateQueries({ queryKey: ["/api/field-values"] });
}
