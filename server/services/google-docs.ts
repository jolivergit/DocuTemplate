import { Readable } from "stream";
import type { docs_v1, drive_v3 } from "googleapis";
import { computeLogoDocSize, parseLogoDataUrl } from "@shared/logo";
import { buildScheduleTable } from "./proposal-schedule-table";
import { scheduleStructureRequests, scheduleTextRequests, type ScheduleCellText } from "./proposal-schedule-format";

export type PhaseRow = { phaseId?: string; phase: string; timeline?: string | null; consultant: string; feeType: string; amount: string | null };

export interface AdditionalServiceRow {
  description: string;
  amount: string | null;
}

export function stringToStream(str: string): Readable {
  const stream = new Readable();
  stream.push(str);
  stream.push(null);
  return stream;
}

export function extractEmbeddedFields(content: string): string[] {
  const fieldTagPattern = /\{\{([^}]+)\}\}/g;
  const fields: string[] = [];
  let match;
  while ((match = fieldTagPattern.exec(content)) !== null) {
    const fieldName = match[1].trim();
    if (fieldName && !fields.includes(fieldName)) {
      fields.push(fieldName);
    }
  }
  return fields;
}

export async function importHtmlContent(
  drive: drive_v3.Drive,
  docs: docs_v1.Docs,
  htmlContent: string,
  targetDocId: string,
  insertIndex: number
): Promise<{ insertedLength: number }> {
  const fullHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body { font-family: Arial, sans-serif; }
    ul, ol { margin-left: 0; padding-left: 1.5em; }
    li { margin: 0.25em 0; }
  </style>
</head>
<body>
${htmlContent}
</body>
</html>`;

  const tempFile = await drive.files.create({
    requestBody: {
      name: `_temp_import_${Date.now()}`,
      mimeType: 'application/vnd.google-apps.document',
    },
    media: {
      mimeType: 'text/html',
      body: stringToStream(fullHtml),
    },
    fields: 'id',
  });

  const tempDocId = tempFile.data.id;
  if (!tempDocId) {
    throw new Error('Failed to create temporary document for HTML import');
  }

  try {
    const tempDocResponse = await docs.documents.get({ documentId: tempDocId });
    const tempBody = tempDocResponse.data.body?.content || [];

    const contentElements: any[] = [];
    for (const element of tempBody) {
      if (element.sectionBreak) continue;
      if (element.paragraph) {
        contentElements.push(element);
      } else if (element.table) {
        contentElements.push(element);
      }
    }

    if (contentElements.length === 0) {
      return { insertedLength: 0 };
    }

    interface ParagraphInfo {
      tabPrefix: string;
      originalText: string;
      bullet?: {
        nestingLevel: number;
        listId: string;
      };
      elements: any[];
    }

    let textToInsert = '';
    let totalTabsInserted = 0;
    const paragraphInfos: ParagraphInfo[] = [];

    for (const element of contentElements) {
      if (element.paragraph?.elements) {
        const paragraphElements = element.paragraph.elements || [];
        let originalText = '';
        for (const el of paragraphElements) {
          if (el.textRun?.content) {
            originalText += el.textRun.content;
          }
        }

        let tabPrefix = '';
        if (element.paragraph.bullet) {
          const nestingLevel = element.paragraph.bullet.nestingLevel || 0;
          tabPrefix = '\t'.repeat(nestingLevel);
          totalTabsInserted += nestingLevel;
        }

        textToInsert += tabPrefix + originalText;
        paragraphInfos.push({
          tabPrefix,
          originalText,
          bullet: element.paragraph.bullet ? {
            nestingLevel: element.paragraph.bullet.nestingLevel || 0,
            listId: element.paragraph.bullet.listId,
          } : undefined,
          elements: paragraphElements,
        });
      }
    }

    if (textToInsert.length === 0) {
      return { insertedLength: 0 };
    }

    if (textToInsert.endsWith('\n')) {
      textToInsert = textToInsert.slice(0, -1);
    }

    await docs.documents.batchUpdate({
      documentId: targetDocId,
      requestBody: {
        requests: [{
          insertText: {
            location: { index: insertIndex },
            text: textToInsert,
          },
        }],
      },
    });

    interface BulletRun {
      startIndex: number;
      endIndex: number;
      bulletPreset: string;
    }

    const formattingRequests: any[] = [];
    let currentOffset = insertIndex;
    const bulletRuns: BulletRun[] = [];
    let currentBulletRun: BulletRun | null = null;

    for (const info of paragraphInfos) {
      const fullParagraphLength = info.tabPrefix.length + info.originalText.length;
      const paragraphStart = currentOffset;
      const paragraphEnd = currentOffset + fullParagraphLength;

      if (info.bullet) {
        const tempLists = tempDocResponse.data.lists || {};
        const listProps = tempLists[info.bullet.listId];

        let bulletPreset = 'BULLET_DISC_CIRCLE_SQUARE';
        if (listProps?.listProperties?.nestingLevels) {
          const levelProps = listProps.listProperties.nestingLevels[0];
          if (levelProps?.glyphType?.includes('DECIMAL') ||
              levelProps?.glyphType?.includes('ALPHA') ||
              levelProps?.glyphType?.includes('ROMAN')) {
            bulletPreset = 'NUMBERED_DECIMAL_ALPHA_ROMAN';
          }
        }

        if (currentBulletRun && currentBulletRun.bulletPreset === bulletPreset) {
          currentBulletRun.endIndex = paragraphEnd;
        } else {
          if (currentBulletRun) bulletRuns.push(currentBulletRun);
          currentBulletRun = { startIndex: paragraphStart, endIndex: paragraphEnd, bulletPreset };
        }
      } else {
        if (currentBulletRun) {
          bulletRuns.push(currentBulletRun);
          currentBulletRun = null;
        }
      }

      let textOffset = info.tabPrefix.length;
      for (const el of info.elements) {
        if (!el.textRun?.content) continue;
        const textStart = paragraphStart + textOffset;
        const textEnd = textStart + el.textRun.content.length;
        const textStyle = el.textRun.textStyle || {};
        const styleFields: string[] = [];
        const newStyle: any = {};
        if (textStyle.bold) { newStyle.bold = true; styleFields.push('bold'); }
        if (textStyle.italic) { newStyle.italic = true; styleFields.push('italic'); }
        if (textStyle.underline) { newStyle.underline = true; styleFields.push('underline'); }
        if (textStyle.strikethrough) { newStyle.strikethrough = true; styleFields.push('strikethrough'); }
        if (textStyle.link?.url) { newStyle.link = { url: textStyle.link.url }; styleFields.push('link'); }
        if (styleFields.length > 0) {
          formattingRequests.push({
            updateTextStyle: {
              range: { startIndex: textStart, endIndex: textEnd },
              textStyle: newStyle,
              fields: styleFields.join(','),
            },
          });
        }
        textOffset += el.textRun.content.length;
      }

      currentOffset += fullParagraphLength;
    }

    if (currentBulletRun) bulletRuns.push(currentBulletRun);

    for (const run of bulletRuns) {
      formattingRequests.push({
        createParagraphBullets: {
          range: { startIndex: run.startIndex, endIndex: run.endIndex },
          bulletPreset: run.bulletPreset,
        },
      });
    }

    if (formattingRequests.length > 0) {
      await docs.documents.batchUpdate({
        documentId: targetDocId,
        requestBody: { requests: formattingRequests },
      });
    }

    const finalInsertedLength = textToInsert.length - totalTabsInserted;
    return { insertedLength: finalInsertedLength };
  } finally {
    try {
      await drive.files.delete({ fileId: tempDocId });
    } catch (cleanupError) {
      console.error('Failed to delete temporary document:', cleanupError);
    }
  }
}

function findParagraphTagLocation(
  content: docs_v1.Schema$StructuralElement[],
  tagToFind: string,
): { startIndex: number; endIndex: number } | null {
  for (const element of content) {
    if (!element.paragraph?.elements) continue;
    let paragraphText = "";
    const runs: Array<{ textStart: number; docStart: number; length: number }> = [];
    for (const el of element.paragraph.elements) {
      const text = el.textRun?.content;
      if (text && el.startIndex != null) {
        runs.push({ textStart: paragraphText.length, docStart: el.startIndex, length: text.length });
        paragraphText += text;
      }
    }
    const idx = paragraphText.indexOf(tagToFind);
    if (idx === -1) continue;
    const toDocIndex = (offset: number): number | null => {
      for (const run of runs) {
        if (offset >= run.textStart && offset < run.textStart + run.length) {
          return run.docStart + (offset - run.textStart);
        }
      }
      const last = runs[runs.length - 1];
      if (last && offset === last.textStart + last.length) return last.docStart + last.length;
      return null;
    };
    const startIndex = toDocIndex(idx);
    const endIndex = toDocIndex(idx + tagToFind.length);
    if (startIndex != null && endIndex != null && endIndex > startIndex) {
      return { startIndex, endIndex };
    }
  }
  return null;
}

export async function insertPhaseTable(
  docs: docs_v1.Docs,
  docId: string,
  tagToFind: string,
  phasesData: PhaseRow[],
  layout: "fees" | "schedule" = "fees",
  overallTimeline?: string
): Promise<void> {
  const docSnap = await docs.documents.get({ documentId: docId });
  const docSnapContent = docSnap.data.body?.content || [];

  const tagLocation = findParagraphTagLocation(docSnapContent, tagToFind);

  if (!tagLocation) {
    if (layout === "schedule") throw new Error("Place the schedule tag in its own paragraph outside an existing table.");
    return;
  }

  const tableCellTexts: string[][] = layout === "schedule" ? buildScheduleTable(phasesData, overallTimeline) : [
    ['Phase', 'Consultant', 'Fee Type', 'Amount'],
    ...phasesData.map(d => [
      [d.phase, d.timeline ? `(${d.timeline})` : ''].filter(Boolean).join(' '),
      d.consultant || '',
      d.feeType || '',
      d.feeType === 'Fixed' && d.amount
        ? `$${parseFloat(d.amount).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
        : d.feeType === 'Hourly' ? 'Hourly' : '',
    ]),
  ];
  const numTableRows = tableCellTexts.length;
  const numTableCols = tableCellTexts[0].length;

  await docs.documents.batchUpdate({
    documentId: docId,
    requestBody: {
      requests: [
        {
          deleteContentRange: {
            range: { startIndex: tagLocation.startIndex, endIndex: tagLocation.endIndex },
          },
        },
        {
          insertTable: {
            rows: numTableRows,
            columns: numTableCols,
            location: { index: tagLocation.startIndex },
          },
        },
      ],
    },
  });

  const findInsertedTable = (content: docs_v1.Schema$StructuralElement[]) => {
    const candidates = content.filter(
      (element) =>
        element.table &&
        element.startIndex != null &&
        (element.table.tableRows?.length || 0) === numTableRows,
    );
    return (
      candidates.find((element) => element.startIndex === tagLocation.startIndex + 1) ||
      candidates.find((element) => (element.startIndex ?? 0) >= tagLocation.startIndex) ||
      candidates[0]
    );
  };

  let insertedTableStartIndex: number | null = null;
  if (layout === "schedule") {
    const afterInsertDoc = await docs.documents.get({ documentId: docId });
    const insertedTable = findInsertedTable(afterInsertDoc.data.body?.content || []);
    if (!insertedTable || insertedTable.startIndex == null) {
      throw new Error("Could not locate the inserted schedule table.");
    }
    insertedTableStartIndex = insertedTable.startIndex;
    const style = docSnap.data.documentStyle;
    const width = (style?.pageSize?.width?.magnitude || 612)
      - (style?.marginLeft?.magnitude ?? 72) - (style?.marginRight?.magnitude ?? 72);
    await docs.documents.batchUpdate({ documentId: docId, requestBody: {
      requests: scheduleStructureRequests(insertedTableStartIndex, numTableRows, numTableCols, width),
    } });
  }

  const tableDoc = await docs.documents.get({ documentId: docId });
  const tableDocContent = tableDoc.data.body?.content || [];

  const cellInsertions: ScheduleCellText[] = [];
  let foundTable = false;
  for (const element of tableDocContent) {
    if (element.table) {
      const rows = element.table.tableRows || [];
      if (layout === "schedule"
        ? (insertedTableStartIndex != null ? element.startIndex === insertedTableStartIndex : element.startIndex === tagLocation.startIndex + 1)
        : rows.length === numTableRows && (rows[0]?.tableCells?.length || 0) === numTableCols) {
        foundTable = true;
        const occupied = new Set<string>();
        for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
          const cells = rows[rowIdx].tableCells || [];
          const hasAllGridCells = cells.length === numTableCols;
          let colIdx = 0;
          for (let cellPos = 0; cellPos < cells.length; cellPos++) {
            const cell = cells[cellPos];
            if (hasAllGridCells) {
              colIdx = cellPos;
              if (occupied.has(`${rowIdx}:${colIdx}`)) continue;
            } else {
              while (occupied.has(`${rowIdx}:${colIdx}`)) colIdx++;
            }
            const colSpan = cell.tableCellStyle?.columnSpan || 1, rowSpan = cell.tableCellStyle?.rowSpan || 1;
            for (let r = 0; r < rowSpan; r++) for (let c = 0; c < colSpan; c++) occupied.add(`${rowIdx + r}:${colIdx + c}`);
            const cellContent = cell.content || [];
            if (cellContent.length > 0 && cellContent[0].startIndex != null) {
              const text = (tableCellTexts[rowIdx] || [])[colIdx] || '';
              if (text) {
                const paragraphStart = cellContent[0].paragraph?.elements?.[0]?.startIndex;
                const index = paragraphStart != null ? paragraphStart : cellContent[0].startIndex + 1;
                cellInsertions.push({ index, text, row: rowIdx, column: colIdx });
              }
            }
            if (!hasAllGridCells) colIdx += colSpan;
          }
        }
        break;
      }
    }
  }
  if (layout === "schedule" && !foundTable) throw new Error("Could not locate the inserted schedule table.");

  cellInsertions.sort((a, b) => b.index - a.index);
  if (cellInsertions.length > 0) {
    await docs.documents.batchUpdate({
      documentId: docId,
      requestBody: {
        requests: cellInsertions.map(({ index, text }) => ({
          insertText: { location: { index }, text },
        })),
      },
    });
    if (layout === "schedule") await docs.documents.batchUpdate({ documentId: docId, requestBody: {
      requests: scheduleTextRequests(cellInsertions, numTableRows),
    } });
  }
}

export async function insertAdditionalServicesTable(
  docs: docs_v1.Docs,
  docId: string,
  tagToFind: string,
  rows: AdditionalServiceRow[]
): Promise<void> {
  const docSnap = await docs.documents.get({ documentId: docId });
  const docSnapContent = docSnap.data.body?.content || [];

  const tagLocation = findParagraphTagLocation(docSnapContent, tagToFind);

  if (!tagLocation) return;

  const numTableRows = rows.length + 1;
  const numTableCols = 3;

  await docs.documents.batchUpdate({
    documentId: docId,
    requestBody: {
      requests: [
        {
          deleteContentRange: {
            range: { startIndex: tagLocation.startIndex, endIndex: tagLocation.endIndex },
          },
        },
        {
          insertTable: {
            rows: numTableRows,
            columns: numTableCols,
            location: { index: tagLocation.startIndex },
          },
        },
      ],
    },
  });

  const docAfter = await docs.documents.get({ documentId: docId });
  const docAfterContent = docAfter.data.body?.content || [];

  const tableCandidates = docAfterContent.filter(
    (element) =>
      element.table &&
      (element.table.tableRows?.length || 0) === numTableRows &&
      (element.table.tableRows?.[0]?.tableCells?.length || 0) === numTableCols,
  );
  const targetTable =
    tableCandidates.find((element) => element.startIndex === tagLocation.startIndex + 1) ||
    tableCandidates.find((element) => (element.startIndex ?? 0) >= tagLocation.startIndex) ||
    tableCandidates[0];

  const cells: { startIndex: number }[] = [];
  if (targetTable?.table) {
    for (const row of targetTable.table.tableRows || []) {
      for (const cell of row.tableCells || []) {
        const paragraphStart = cell.content?.[0]?.paragraph?.elements?.[0]?.startIndex;
        const contentStart = paragraphStart ?? cell.content?.[0]?.startIndex;
        if (contentStart != null) cells.push({ startIndex: contentStart });
      }
    }
  }

  const headers = ["Scope of Services", "Fee", ""];
  const cellInsertions: { index: number; text: string }[] = [];
  for (let i = 0; i < headers.length; i++) {
    if (cells[i]) cellInsertions.push({ index: cells[i].startIndex, text: headers[i] });
  }

  let total = 0;
  for (let r = 0; r < rows.length; r++) {
    const rowData = rows[r];
    const colStart = headers.length + r * numTableCols;
    const amtNum = rowData.amount ? parseFloat(rowData.amount) : null;
    if (amtNum && !isNaN(amtNum)) total += amtNum;
    const amtStr = amtNum && !isNaN(amtNum)
      ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0 }).format(amtNum)
      : "";
    const rowTexts = [rowData.description, amtStr, ""];
    for (let c = 0; c < numTableCols; c++) {
      const cellIdx = colStart + c;
      if (cells[cellIdx]) cellInsertions.push({ index: cells[cellIdx].startIndex, text: rowTexts[c] });
    }
  }

  cellInsertions.sort((a, b) => b.index - a.index);
  if (cellInsertions.length > 0) {
    await docs.documents.batchUpdate({
      documentId: docId,
      requestBody: {
        requests: cellInsertions.map(({ index, text }) => ({
          insertText: { location: { index }, text },
        })),
      },
    });
  }
}

interface PlaceholderOccurrence {
  tagName: string;
  segmentId?: string;
  startIndex: number;
  endIndex: number;
}

function collectPlaceholderOccurrences(
  elements: docs_v1.Schema$StructuralElement[] | undefined,
  tagTokens: Map<string, string>,
  segmentId: string | undefined,
  out: PlaceholderOccurrence[],
) {
  if (!elements) return;
  for (const element of elements) {
    if (element.paragraph?.elements) {
      let paragraphText = "";
      const runs: Array<{ textStart: number; docStart: number; length: number }> = [];
      for (const el of element.paragraph.elements) {
        const content = el.textRun?.content;
        if (content && el.startIndex != null) {
          runs.push({ textStart: paragraphText.length, docStart: el.startIndex, length: content.length });
          paragraphText += content;
        }
      }
      const toDocIndex = (textOffset: number): number | null => {
        for (const run of runs) {
          if (textOffset >= run.textStart && textOffset < run.textStart + run.length) {
            return run.docStart + (textOffset - run.textStart);
          }
        }
        const last = runs[runs.length - 1];
        if (last && textOffset === last.textStart + last.length) return last.docStart + last.length;
        return null;
      };
      for (const [tagName, token] of Array.from(tagTokens.entries())) {
        let searchFrom = 0;
        while (searchFrom < paragraphText.length) {
          const idx = paragraphText.indexOf(token, searchFrom);
          if (idx === -1) break;
          const startIndex = toDocIndex(idx);
          const endIndex = toDocIndex(idx + token.length);
          if (startIndex != null && endIndex != null && endIndex > startIndex) {
            out.push({ tagName, segmentId, startIndex, endIndex });
          }
          searchFrom = idx + token.length;
        }
      }
    }
    if (element.table?.tableRows) {
      for (const row of element.table.tableRows) {
        for (const cell of row.tableCells || []) {
          collectPlaceholderOccurrences(cell.content, tagTokens, segmentId, out);
        }
      }
    }
  }
}

export async function insertLogoImages(
  drive: drive_v3.Drive,
  docs: docs_v1.Docs,
  docId: string,
  logoTags: ReadonlyMap<string, string>,
): Promise<void> {
  if (logoTags.size === 0) return;

  const docSnap = await docs.documents.get({ documentId: docId });
  const tagTokens = new Map<string, string>();
  for (const tagName of Array.from(logoTags.keys())) {
    tagTokens.set(tagName, `{{${tagName}}}`);
  }

  const occurrences: PlaceholderOccurrence[] = [];
  collectPlaceholderOccurrences(docSnap.data.body?.content, tagTokens, undefined, occurrences);
  for (const [headerId, header] of Object.entries(docSnap.data.headers || {})) {
    collectPlaceholderOccurrences(header.content, tagTokens, headerId, occurrences);
  }
  for (const [footerId, footer] of Object.entries(docSnap.data.footers || {})) {
    collectPlaceholderOccurrences(footer.content, tagTokens, footerId, occurrences);
  }

  if (occurrences.length === 0) return;

  // Upload each distinct logo data URL once, grant temporary public read access
  // so Google Docs can fetch and embed the image, then delete the temp file.
  const uploadedByDataUrl = new Map<string, { fileId: string; uri: string; objectSize: ReturnType<typeof computeLogoDocSize> }>();
  const tempFileIds: string[] = [];

  try {
    let counter = 0;
    for (const occ of occurrences) {
      const dataUrl = logoTags.get(occ.tagName);
      if (!dataUrl || uploadedByDataUrl.has(dataUrl)) continue;
      const parsed = parseLogoDataUrl(dataUrl);
      if (!parsed) continue;

      const tempFile = await drive.files.create({
        requestBody: {
          name: `_temp_logo_${Date.now()}_${counter++}.${parsed.extension}`,
          mimeType: parsed.mimeType,
        },
        media: {
          mimeType: parsed.mimeType,
          body: Readable.from(Buffer.from(parsed.bytes)),
        },
        fields: "id, webContentLink",
      });
      const fileId = tempFile.data.id;
      if (!fileId) throw new Error("Failed to upload temporary logo image to Google Drive.");
      tempFileIds.push(fileId);

      await drive.permissions.create({
        fileId,
        requestBody: { role: "reader", type: "anyone" },
      });

      const uri = tempFile.data.webContentLink || `https://drive.google.com/uc?export=download&id=${fileId}`;
      uploadedByDataUrl.set(dataUrl, {
        fileId,
        uri,
        objectSize: computeLogoDocSize(parsed.width, parsed.height),
      });
    }

    // Sort in reverse index order per segment so earlier indices remain valid.
    occurrences.sort((a, b) => {
      const segCompare = (a.segmentId || "").localeCompare(b.segmentId || "");
      return segCompare !== 0 ? segCompare : b.startIndex - a.startIndex;
    });

    const requests: docs_v1.Schema$Request[] = [];
    for (const occ of occurrences) {
      const dataUrl = logoTags.get(occ.tagName);
      const uploaded = dataUrl ? uploadedByDataUrl.get(dataUrl) : undefined;
      if (!uploaded) continue;
      const range = occ.segmentId
        ? { segmentId: occ.segmentId, startIndex: occ.startIndex, endIndex: occ.endIndex }
        : { startIndex: occ.startIndex, endIndex: occ.endIndex };
      const location = occ.segmentId
        ? { segmentId: occ.segmentId, index: occ.startIndex }
        : { index: occ.startIndex };
      requests.push(
        { deleteContentRange: { range } },
        {
          insertInlineImage: {
            uri: uploaded.uri,
            location,
            objectSize: uploaded.objectSize,
          },
        },
      );
    }

    if (requests.length > 0) {
      await docs.documents.batchUpdate({
        documentId: docId,
        requestBody: { requests },
      });
    }
  } finally {
    for (const fileId of tempFileIds) {
      try {
        await drive.files.delete({ fileId });
      } catch (cleanupError) {
        console.error("Failed to delete temporary logo file:", cleanupError);
      }
    }
  }
}
