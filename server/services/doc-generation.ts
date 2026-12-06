import type { docs_v1, drive_v3 } from "googleapis";
import { storage } from "../storage";
import { htmlToPlainText } from "../html-to-text";
import { htmlToGoogleDocsRequests, hasRichFormatting } from "../html-to-google-docs";
import { insertPhaseTable, insertAdditionalServicesTable } from "./google-docs";
import type { AdditionalServiceRow, PhaseRow } from "./google-docs";
import { PROPOSAL_SOURCE_FIELD_PREFIX } from "@shared/proposal-template-fields";
import { BUILTIN_ALIAS_FIELD_PREFIX, canonicalTableTag, isPersonalBuiltinAliasSource, withBuiltinAliases } from "@shared/builtin-template-tags";
import { AccessError } from "../workspace-context";
import type {
  GenerateDocumentRequest,
  ParsedTemplate,
  TemplateSection,
  TemplateTag,
} from "@shared/schema";

type StorageProposal = NonNullable<Awaited<ReturnType<typeof storage.getProposalById>>>;
type StorageProfile = Awaited<ReturnType<typeof storage.getMyProfile>>;

export interface GenerateDocumentResult {
  documentId: string;
  documentUrl: string;
  inputs?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// parseTemplate
// ---------------------------------------------------------------------------

export async function parseTemplate(
  fileId: string,
  docs: docs_v1.Docs
): Promise<ParsedTemplate> {
  const doc = await docs.documents.get({ documentId: fileId });

  if (!doc.data || !doc.data.body) {
    throw new Error("Invalid document");
  }

  const documentName = doc.data.title || "Untitled";
  const content = doc.data.body.content || [];

  let fullText = "";
  const fieldTagRegex = /\{\{([^}]+)\}\}/g;
  const contentTagRegex = /<<([^>]+)>>/g;
  const allTags: TemplateTag[] = [];

  for (const element of content) {
    if (element.paragraph?.elements) {
      for (const textElement of element.paragraph.elements) {
        const text = textElement.textRun?.content || "";
        fullText += text;
      }
    }
  }

  let match;
  while ((match = fieldTagRegex.exec(fullText)) !== null) {
    const tagName = match[1].trim();
    allTags.push({
      type: "tag",
      name: tagName,
      tagType: "field",
      startIndex: match.index,
      endIndex: match.index + match[0].length,
    });
  }

  while ((match = contentTagRegex.exec(fullText)) !== null) {
    const tagName = match[1].trim();
    allTags.push({
      type: "tag",
      name: tagName,
      tagType: "content",
      startIndex: match.index,
      endIndex: match.index + match[0].length,
    });
  }

  allTags.sort((a, b) => a.startIndex - b.startIndex);

  const sections: TemplateSection[] = [];
  const sectionStack: { section: TemplateSection; level: number }[] = [];
  let textOffset = 0;
  let sectionCounter = 0;
  let currentSection: TemplateSection | null = null;

  const getHeadingLevel = (style: string | undefined): number | null => {
    if (!style) return null;
    const m = style.match(/HEADING_(\d+)/);
    return m ? parseInt(m[1]) : null;
  };

  for (const element of content) {
    if (element.paragraph) {
      const paragraphStyle = element.paragraph.paragraphStyle?.namedStyleType || undefined;
      const headingLevel = getHeadingLevel(paragraphStyle);

      let paragraphText = "";
      for (const textElement of element.paragraph.elements || []) {
        paragraphText += textElement.textRun?.content || "";
      }

      if (headingLevel && paragraphText.trim()) {
        const newSection: TemplateSection = {
          id: `section-${sectionCounter++}`,
          title: paragraphText.trim(),
          tags: [],
          startIndex: textOffset,
          endIndex: textOffset + paragraphText.length,
          children: [],
        };

        while (
          sectionStack.length > 0 &&
          sectionStack[sectionStack.length - 1].level >= headingLevel
        ) {
          sectionStack.pop();
        }

        if (sectionStack.length === 0) {
          sections.push(newSection);
        } else {
          const parent = sectionStack[sectionStack.length - 1].section;
          parent.children.push(newSection);
        }

        sectionStack.push({ section: newSection, level: headingLevel });
        currentSection = newSection;
      }

      const paragraphTags = allTags.filter(
        (tag) =>
          tag.startIndex >= textOffset &&
          tag.endIndex <= textOffset + paragraphText.length
      );

      if (currentSection && paragraphTags.length > 0) {
        currentSection.tags.push(...paragraphTags);
      } else if (!currentSection && paragraphTags.length > 0) {
        const defaultSection: TemplateSection = {
          id: `section-${sectionCounter++}`,
          title: "Content",
          tags: paragraphTags,
          startIndex: textOffset,
          endIndex: textOffset + paragraphText.length,
          children: [],
        };
        sections.push(defaultSection);
        currentSection = defaultSection;
      }

      textOffset += paragraphText.length;
    }
  }

  if (sections.length === 0 && allTags.length > 0) {
    sections.push({
      id: "section-0",
      title: "Document Content",
      tags: allTags,
      startIndex: 0,
      endIndex: fullText.length,
      children: [],
    });
  }

  return { documentId: fileId, documentName, sections, allTags };
}

// ---------------------------------------------------------------------------
// generateDocument
// ---------------------------------------------------------------------------

export async function generateDocument(
  userId: string,
  request: GenerateDocumentRequest,
  docs: docs_v1.Docs,
  drive: drive_v3.Drive,
  sourceFields?: Readonly<Record<string, string>>,
  proposalScope?: { html: string; missingPhases: string[] },
): Promise<GenerateDocumentResult> {
  const { templateId, outputName, tagMappings } = request;

  const fieldValueLookup = new Map<string, string>(Object.entries(sourceFields || {})
    .filter(([name]) => !name.startsWith("_") && !canonicalTableTag(name)));
  const contentValueLookup = new Map<string, string>();
  const requestedFields = new Set(tagMappings.filter(mapping => mapping.tagType === "field").map(mapping => mapping.tagName));
  const usedFields = new Set(requestedFields);
  const tableBindings = new Map<string, string>();
  const scopeBindings = new Set<string>();
  const resolvedContent: Record<string, string> = {};
  // Missing owned records are not the same as an authorized blank value.
  const invalidFieldMappings = new Set<string>();

  for (const mapping of tagMappings) {
    if (mapping.builtinContent && (mapping.tagType !== "content" || mapping.snippetId || mapping.customContent != null || mapping.fieldValueId))
      throw new AccessError("Choose either proposal scope or a library/custom mapping, not both.", 400);
    if (mapping.tagType === "field") {
      let value = sourceFields?.[mapping.tagName] ?? "";
      if (mapping.fieldValueId?.startsWith(PROPOSAL_SOURCE_FIELD_PREFIX)) {
        const sourceName = mapping.fieldValueId.slice(PROPOSAL_SOURCE_FIELD_PREFIX.length);
        if (!sourceFields || !Object.hasOwn(sourceFields, sourceName) || sourceName.startsWith("_")) {
          throw new AccessError(`Project field "${sourceName}" is no longer available. Prepare the document again and review its mappings.`, 400);
        }
        value = sourceFields[sourceName];
        const table = canonicalTableTag(sourceName);
        if (table) tableBindings.set(mapping.tagName, table);
      } else if (mapping.fieldValueId) {
        const computedAlias = mapping.fieldValueId.startsWith(BUILTIN_ALIAS_FIELD_PREFIX);
        const id = computedAlias ? mapping.fieldValueId.slice(BUILTIN_ALIAS_FIELD_PREFIX.length) : mapping.fieldValueId;
        const fieldValue = await storage.getFieldValueById(userId, id);
        if (!fieldValue) invalidFieldMappings.add(mapping.tagName);
        if (computedAlias && (!fieldValue || !isPersonalBuiltinAliasSource(fieldValue.name))) {
          throw new AccessError("This built-in field is no longer available. Reload the document fields.", 400);
        }
        value = fieldValue?.value || "";
        if (fieldValue && ["proposal_phases_table", "additional_services_table"].includes(fieldValue.name)) {
          tableBindings.set(mapping.tagName, fieldValue.name);
        }
      } else if (mapping.customContent != null) {
        value = htmlToPlainText(mapping.customContent);
      } else if (mapping.snippetId) {
        const snippet = await storage.getContentSnippetById(userId, mapping.snippetId);
        if (!snippet) invalidFieldMappings.add(mapping.tagName);
        if (snippet) value = htmlToPlainText(snippet.content);
      } else if (sourceFields && Object.hasOwn(sourceFields, mapping.tagName)) {
        const table = canonicalTableTag(mapping.tagName);
        if (table) tableBindings.set(mapping.tagName, table);
      } else {
        invalidFieldMappings.add(mapping.tagName);
      }
      fieldValueLookup.set(mapping.tagName, value);
    } else if (mapping.tagType === "content") {
      let htmlContent = "";
      if (mapping.builtinContent === "proposal_scope") {
        if (!proposalScope) throw new AccessError("Proposal scope requires a prepared Standard proposal.", 400);
        if (proposalScope.missingPhases.length) throw new AccessError(`Add scope wording or choose no narrative for: ${proposalScope.missingPhases.join(", ")}.`, 400);
        htmlContent = proposalScope.html;
        scopeBindings.add(mapping.tagName);
      } else if (mapping.customContent) {
        htmlContent = mapping.customContent;
      } else if (mapping.snippetId) {
        const snippet = await storage.getContentSnippetById(userId, mapping.snippetId);
        if (snippet) {
          htmlContent = snippet.content;
          await storage.incrementSnippetUsage(userId, mapping.snippetId);
        }
      }
      contentValueLookup.set(mapping.tagName, htmlContent);
    }
  }

  // Preserve validity through nested field references before text resolution
  // replaces an unavailable dependency with its legacy empty-string fallback.
  const dependencies = Array.from(fieldValueLookup, ([name, value]) => ({
    name, names: Array.from(value.matchAll(/\{\{([^}]+)\}\}/g), match => match[1].trim()),
  }));
  let validityChanged = true;
  while (validityChanged) {
    validityChanged = false;
    for (const field of dependencies) {
      if (!invalidFieldMappings.has(field.name) && field.names.some(name =>
        !fieldValueLookup.has(name) || invalidFieldMappings.has(name))) {
        invalidFieldMappings.add(field.name);
        validityChanged = true;
      }
    }
  }

  const resolveNestedFieldsPlainText = (content: string, track = true): string =>
    content.replace(/\{\{([^}]+)\}\}/g, (match, fieldName) => {
      const trimmedName = fieldName.trim();
      if (track && fieldValueLookup.has(trimmedName)) usedFields.add(trimmedName);
      return fieldValueLookup.get(trimmedName) ?? match;
    });

  let hasChanges = true;
  let iterations = 0;
  while (hasChanges && iterations < 10) {
    hasChanges = false;
    for (const [key, value] of Array.from(fieldValueLookup.entries())) {
      const resolvedValue = resolveNestedFieldsPlainText(value, false);
      if (resolvedValue !== value) {
        fieldValueLookup.set(key, resolvedValue);
        hasChanges = true;
      }
    }
    iterations++;
  }

  // A scope commitment must never be generated with an unresolved/ambiguous
  // field. Validate after explicit mappings and nested values, before Google copy.
  for (const name of Array.from(scopeBindings)) {
    const html = contentValueLookup.get(name)!;
    for (const match of Array.from(html.matchAll(/\{\{([^}]+)\}\}/g))) {
      const field = match[1].trim();
      if (!fieldValueLookup.has(field) || invalidFieldMappings.has(field) || /\{\{[^}]+\}\}/.test(fieldValueLookup.get(field)!))
        throw new AccessError(`Scope field "${field}" needs a valid mapping. Review the document fields before generating.`, 400);
    }
  }

  // Legacy reserved spellings retain their historical behavior. Compact table
  // names are special only when actually bound to a built-in, not a user field.
  for (const legacy of ["proposal_phases_table", "additional_services_table"]) {
    if (fieldValueLookup.has(legacy)) tableBindings.set(legacy, legacy);
  }
  const phaseTableTags = Array.from(tableBindings).filter(([, kind]) => kind === "proposal_phases_table").map(([tag]) => tag);
  const scheduleTableTags = Array.from(tableBindings).filter(([, kind]) => kind === "proposal_schedule_table").map(([tag]) => tag);
  if (scheduleTableTags.length && !sourceFields?._proposal_phases_json)
    throw new AccessError("The schedule table requires a prepared Standard proposal. Prepare the proposal again.", 400);
  const asTableTags = Array.from(tableBindings).filter(([, kind]) => kind === "additional_services_table").map(([tag]) => tag);
  const hasPhaseTable = phaseTableTags.length > 0 || scheduleTableTags.length > 0;
  let phasesData: PhaseRow[] = [];
  if (hasPhaseTable) {
    [...phaseTableTags, ...scheduleTableTags].forEach(tag => fieldValueLookup.delete(tag));
    const phasesJson = sourceFields ? sourceFields._proposal_phases_json : (await storage.getFieldValueByName(userId, "_proposal_phases_json"))?.value;
    if (phasesJson) {
      try {
        phasesData = JSON.parse(phasesJson);
      } catch (e) {
        if (scheduleTableTags.length) throw new AccessError("The proposal schedule could not be read. Prepare the proposal again.", 400);
        console.error("Failed to parse _proposal_phases_json:", e);
      }
    }
  }

  const hasAsTable = asTableTags.length > 0;
  let additionalServicesData: AdditionalServiceRow[] = [];
  if (hasAsTable) {
    asTableTags.forEach(tag => fieldValueLookup.delete(tag));
    const additionalJson = sourceFields ? sourceFields._additional_services_json : (await storage.getFieldValueByName(userId, "_additional_services_json"))?.value;
    if (additionalJson) {
      try {
        additionalServicesData = JSON.parse(additionalJson);
      } catch (e) {
        console.error("Failed to parse _additional_services_json:", e);
      }
    }
  }

  // Validate mappings and read authorized inputs before creating a Google copy.
  const copiedFile = await drive.files.copy({ fileId: templateId, requestBody: { name: `${outputName}_${Date.now()}` } });
  const newDocId = copiedFile.data.id;
  if (!newDocId) throw new Error("Failed to copy template document");

  const fieldRequests: Array<{
    replaceAllText: {
      containsText: { text: string; matchCase: boolean };
      replaceText: string;
    };
  }> = [];
  for (const [tagName, value] of Array.from(fieldValueLookup.entries())) {
    if (!requestedFields.has(tagName)) continue;
    fieldRequests.push({
      replaceAllText: {
        containsText: { text: `{{${tagName}}}`, matchCase: true },
        replaceText: value,
      },
    });
  }

  // An intentionally empty selected scope must not retain a table placeholder
  // or fall back to data left over from a different personal document.
  for (const tagName of [
    ...(hasPhaseTable && sourceFields?._proposal_phases_json && phasesData.length === 0 ? [...phaseTableTags, ...scheduleTableTags] : []),
    ...(hasAsTable && sourceFields?._additional_services_json && additionalServicesData.length === 0 ? asTableTags : []),
  ]) {
    fieldRequests.push({ replaceAllText: { containsText: { text: `{{${tagName}}}`, matchCase: true }, replaceText: "" } });
  }
  if (fieldRequests.length > 0) {
    await docs.documents.batchUpdate({
      documentId: newDocId,
      requestBody: { requests: fieldRequests },
    });
  }

  if (hasPhaseTable && phasesData.length > 0) {
    for (const tag of phaseTableTags) await insertPhaseTable(docs, newDocId, `{{${tag}}}`, phasesData);
    const timelineName = ["project_general_timeline", "project_timeline", "proj_time"].find(name => fieldValueLookup.has(name));
    if (scheduleTableTags.length && timelineName) usedFields.add(timelineName);
    for (const tag of scheduleTableTags) await insertPhaseTable(docs, newDocId, `{{${tag}}}`, phasesData, "schedule",
      timelineName ? fieldValueLookup.get(timelineName) : undefined);
  }

  if (hasAsTable && additionalServicesData.length > 0) {
    for (const tag of asTableTags) await insertAdditionalServicesTable(
      docs,
      newDocId,
      `{{${tag}}}`,
      additionalServicesData
    );
  }

  for (const [tagName, htmlContent] of Array.from(contentValueLookup.entries())) {
    if (!htmlContent) {
      if (scopeBindings.has(tagName)) {
        resolvedContent[tagName] = "";
        await docs.documents.batchUpdate({ documentId: newDocId, requestBody: { requests: [{
          replaceAllText: { containsText: { text: `<<${tagName}>>`, matchCase: true }, replaceText: "" },
        }] } });
      }
      continue;
    }

    const tagSyntax = `<<${tagName}>>`;

    const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    const resolveHtml = (html: string) => html.replace(
      /\{\{([^}]+)\}\}/g,
      (match: string, fieldName: string) => {
        const trimmedName = fieldName.trim();
        if (!fieldValueLookup.has(trimmedName)) return match;
        usedFields.add(trimmedName);
        return escapeHtml(fieldValueLookup.get(trimmedName)!);
      }
    );
    const resolvedHtml = resolveHtml(htmlContent);

    const contentMappingEntry = tagMappings.find(
      (m) => m.tagName === tagName && m.tagType === "content"
    );
    const sectionHeaderText = contentMappingEntry?.sectionHeader;
    const sectionHeaderLevel = contentMappingEntry?.sectionHeaderLevel || "H2";

    let processedHtml = resolvedHtml;
    if (sectionHeaderText) {
      const headingNum = sectionHeaderLevel.replace("H", "");
      processedHtml = `<h${headingNum}>${resolveHtml(escapeHtml(sectionHeaderText))}</h${headingNum}>${resolvedHtml || ""}`;
    }
    resolvedContent[tagName] = processedHtml;

    if (hasRichFormatting(processedHtml)) {
      const docResponse = await docs.documents.get({ documentId: newDocId });
      const docContent = docResponse.data.body?.content || [];
      const tagLocations: { startIndex: number; endIndex: number }[] = [];

      for (const element of docContent) {
        if (element.paragraph?.elements) {
          for (const el of element.paragraph.elements) {
            if (el.textRun?.content) {
              const text = el.textRun.content;
              const startOffset = el.startIndex || 0;
              let searchStart = 0;
              while (true) {
                const idx = text.indexOf(tagSyntax, searchStart);
                if (idx === -1) break;
                tagLocations.push({
                  startIndex: startOffset + idx,
                  endIndex: startOffset + idx + tagSyntax.length,
                });
                searchStart = idx + 1;
              }
            }
          }
        }
      }

      tagLocations.sort((a, b) => b.startIndex - a.startIndex);

      for (const location of tagLocations) {
        const { requests: formatRequests } = htmlToGoogleDocsRequests(
          processedHtml,
          location.startIndex
        );
        const batchRequests: Record<string, unknown>[] = [
          {
            deleteContentRange: {
              range: { startIndex: location.startIndex, endIndex: location.endIndex },
            },
          },
          ...formatRequests,
        ];
        await docs.documents.batchUpdate({
          documentId: newDocId,
          requestBody: { requests: batchRequests },
        });
      }
    } else {
      // A wrapper also decodes escaped source text when the passage itself has
      // no HTML tags (htmlToPlainText otherwise returns early).
      const plainText = resolveNestedFieldsPlainText(htmlToPlainText(`<span>${processedHtml}</span>`));
      await docs.documents.batchUpdate({
        documentId: newDocId,
        requestBody: {
          requests: [
            {
              replaceAllText: {
                containsText: { text: tagSyntax, matchCase: true },
                replaceText: plainText,
              },
            },
          ],
        },
      });
    }
  }

  const documentUrl = `https://docs.google.com/document/d/${newDocId}/edit`;
  return {
    documentId: newDocId, documentUrl,
    inputs: {
      fields: Object.fromEntries(Array.from(fieldValueLookup).filter(([name]) => usedFields.has(name))), content: Object.fromEntries(contentValueLookup),
      resolvedContent,
      phases: phasesData, additionalServices: additionalServicesData,
      tagMappings: request.tagMappings, sectionOrder: request.sectionOrder,
    },
  };
}

// ---------------------------------------------------------------------------
// resolveConsultantContractFields
// ---------------------------------------------------------------------------

export function resolveConsultantContractFields(
  proposal: StorageProposal,
  consultant: string,
  profile: StorageProfile
): Map<string, string> {
  const consultantRows: PhaseRow[] = proposal.phases.flatMap((phase) =>
    phase.feeLines
      .filter((fl) => fl.consultant === consultant && (fl.amount || fl.feeType === "Hourly"))
      .map((fl) => ({
        phase: phase.name,
        consultant: fl.consultant,
        feeType: fl.feeType,
        amount: fl.amount ?? null,
      }))
  );

  const consultantTotal = consultantRows.reduce((sum, row) => {
    if (row.feeType === "Fixed" && row.amount) {
      const n = parseFloat(row.amount);
      return isNaN(n) ? sum : sum + n;
    }
    return sum;
  }, 0);

  const fieldValueLookup = new Map<string, string>();
  fieldValueLookup.set("consultant_name", consultant);
  fieldValueLookup.set(
    "consultant_total",
    consultantTotal > 0
      ? `$${consultantTotal.toLocaleString("en-US", {
          minimumFractionDigits: 0,
          maximumFractionDigits: 0,
        })}`
      : ""
  );
  fieldValueLookup.set("proposal_name", proposal.name);
  fieldValueLookup.set(
    "proposal_date",
    proposal.dateSigned
      ? new Date(proposal.dateSigned as Date).toLocaleDateString()
      : ""
  );

  if (profile) {
    fieldValueLookup.set("firm_name", profile.name || "");
    fieldValueLookup.set("firm_phone", profile.phone || "");
    fieldValueLookup.set("firm_email", profile.email || "");
    fieldValueLookup.set(
      "firm_address",
      [profile.addressLine1, profile.addressLine2].filter(Boolean).join(", ")
    );
    fieldValueLookup.set("firm_city", profile.city || "");
    fieldValueLookup.set("firm_state", profile.state || "");
    fieldValueLookup.set("firm_zip", profile.zip || "");
    fieldValueLookup.set("firm_contact_name", profile.contactName || "");
    fieldValueLookup.set("firm_contact_title", profile.contactTitle || "");
  }

  return new Map(Object.entries(withBuiltinAliases(Object.fromEntries(fieldValueLookup))));
}

// ---------------------------------------------------------------------------
// generateConsultantDocument
// Combines field resolution + doc copy + field replace + table insertion.
// ---------------------------------------------------------------------------

export async function generateConsultantDocument(
  proposal: StorageProposal,
  consultant: string,
  templateId: string,
  outputName: string,
  profile: StorageProfile,
  docs: docs_v1.Docs,
  drive: drive_v3.Drive
): Promise<GenerateDocumentResult> {
  const fieldValueLookup = resolveConsultantContractFields(proposal, consultant, profile);

  const consultantRows: PhaseRow[] = proposal.phases.flatMap((phase) =>
    phase.feeLines
      .filter((fl) => fl.consultant === consultant && (fl.amount || fl.feeType === "Hourly"))
      .map((fl) => ({
        phase: phase.name,
        consultant: fl.consultant,
        feeType: fl.feeType,
        amount: fl.amount ?? null,
      }))
  );

  const timestamp = Date.now();
  const copiedFile = await drive.files.copy({
    fileId: templateId,
    requestBody: { name: `${outputName}_${timestamp}` },
  });
  const newDocId = copiedFile.data.id;
  if (!newDocId) {
    throw new Error("Failed to copy template document");
  }

  const preDoc = await docs.documents.get({ documentId: newDocId });
  let preDocText = "";
  for (const element of preDoc.data.body?.content || []) {
    if (element.paragraph?.elements) {
      for (const el of element.paragraph.elements) {
        preDocText += el.textRun?.content || "";
      }
    }
  }
  const consultantTableTags = ["consultant_phases_table", "cons_table"].filter(tag => preDocText.includes(`{{${tag}}}`));
  const hasConsultantTableTag = consultantTableTags.length > 0;

  const fieldRequests: Array<{
    replaceAllText: {
      containsText: { text: string; matchCase: boolean };
      replaceText: string;
    };
  }> = [];
  for (const [tagName, value] of Array.from(fieldValueLookup.entries())) {
    fieldRequests.push({
      replaceAllText: {
        containsText: { text: `{{${tagName}}}`, matchCase: true },
        replaceText: value,
      },
    });
  }
  if (fieldRequests.length > 0) {
    await docs.documents.batchUpdate({
      documentId: newDocId,
      requestBody: { requests: fieldRequests },
    });
  }

  if (hasConsultantTableTag && consultantRows.length > 0) {
    for (const tag of consultantTableTags) await insertPhaseTable(docs, newDocId, `{{${tag}}}`, consultantRows);
  }

  const documentUrl = `https://docs.google.com/document/d/${newDocId}/edit`;
  return { documentId: newDocId, documentUrl };
}
