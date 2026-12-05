import { z } from "zod";

const optionalAddressText = (limit: number) => z.string().trim().max(limit)
  .transform(value => value || null).nullable().optional();

export const projectSiteAddressShape = {
  siteAddressLine1: optionalAddressText(500),
  siteAddressLine2: optionalAddressText(500),
  siteCity: optionalAddressText(200),
  siteState: optionalAddressText(100),
  siteZip: optionalAddressText(32),
};

export interface ProjectSiteAddress {
  siteAddressLine1?: string | null;
  siteAddressLine2?: string | null;
  siteCity?: string | null;
  siteState?: string | null;
  siteZip?: string | null;
}

/** Deliberately never substitutes a company's or contact's mailing address. */
export function formatProjectSiteAddress(project: ProjectSiteAddress): string {
  const region = [project.siteState, project.siteZip].map(value => value?.trim()).filter(Boolean).join(" ");
  const locality = [project.siteCity?.trim(), region].filter(Boolean).join(", ");
  return [project.siteAddressLine1?.trim(), project.siteAddressLine2?.trim(), locality].filter(Boolean).join(", ");
}
