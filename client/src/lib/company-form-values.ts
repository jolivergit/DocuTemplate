import { z } from "zod";
import { insertCompanySchema, type CompanyWithContacts } from "@shared/schema";

export const companyFormSchema = insertCompanySchema.extend({
  name: z.string().trim().min(1, "Company name is required"),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address")]).nullish(),
});

export type CompanyFormValues = z.infer<typeof companyFormSchema>;

export function companyFormDefaults(company?: CompanyWithContacts | null): CompanyFormValues {
  return {
    name: company?.name || "",
    addressLine1: company?.addressLine1 || "",
    addressLine2: company?.addressLine2 || "",
    city: company?.city || "",
    state: company?.state || "",
    zip: company?.zip || "",
    phone: company?.phone || "",
    email: company?.email || "",
    website: company?.website || "",
    logoDataUrl: company?.logoDataUrl ?? null,
    notes: company?.notes || "",
  };
}

export function companyFormPayload(values: CompanyFormValues, contactIds: string[]) {
  return {
    name: values.name.trim(),
    addressLine1: values.addressLine1 || null,
    addressLine2: values.addressLine2 || null,
    city: values.city || null,
    state: values.state || null,
    zip: values.zip || null,
    phone: values.phone || null,
    email: values.email || null,
    website: values.website || null,
    logoDataUrl: values.logoDataUrl || null,
    notes: values.notes || null,
    contactIds: Array.from(new Set(contactIds)),
  };
}
