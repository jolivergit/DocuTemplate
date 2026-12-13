import type { docs_v1 } from "googleapis";

/** Build the reference layout before inserting text, avoiding blank merged paragraphs. */
export function scheduleStructureRequests(index: number, rows: number, columns: number, width: number): docs_v1.Schema$Request[] {
  const location = { index };
  const merge = (row: number, column: number, rowSpan: number, columnSpan: number): docs_v1.Schema$Request => ({
    mergeTableCells: { tableRange: {
      tableCellLocation: { tableStartLocation: location, rowIndex: row, columnIndex: column },
      rowSpan, columnSpan,
    } },
  });
  const border = { color: { color: { rgbColor: { red: 0.7, green: 0.7, blue: 0.7 } } }, width: { magnitude: 0.5, unit: "PT" }, dashStyle: "SOLID" };
  return [
    // Disjoint ranges, ordered bottom-to-top. Logical grid coordinates survive merges.
    merge(rows - 2, columns - 1, 2, 1),
    ...(columns > 3 ? [merge(rows - 1, 1, 1, columns - 2)] : []),
    merge(0, columns - 1, 2, 1),
    ...(columns > 3 ? [merge(0, 1, 1, columns - 2)] : []),
    merge(0, 0, 2, 1),
    { updateTableCellStyle: {
      tableStartLocation: location,
      tableCellStyle: {
        backgroundColor: { color: { rgbColor: { red: 1, green: 1, blue: 1 } } },
        contentAlignment: "MIDDLE", paddingTop: { magnitude: 5, unit: "PT" },
        paddingBottom: { magnitude: 5, unit: "PT" }, paddingLeft: { magnitude: 6, unit: "PT" }, paddingRight: { magnitude: 6, unit: "PT" },
        borderTop: border, borderBottom: border, borderLeft: border, borderRight: border,
      },
      fields: "backgroundColor,contentAlignment,paddingTop,paddingBottom,paddingLeft,paddingRight,borderTop,borderBottom,borderLeft,borderRight",
    } },
    { updateTableRowStyle: {
      tableStartLocation: location,
      tableRowStyle: { preventOverflow: true },
      fields: "preventOverflow",
    } },
    { updateTableRowStyle: {
      tableStartLocation: location,
      rowIndices: [0, 1],
      tableRowStyle: { tableHeader: true },
      fields: "tableHeader",
    } },
    ...Array.from({ length: columns }, (_, column): docs_v1.Schema$Request => ({
      updateTableColumnProperties: {
        tableStartLocation: location, columnIndices: [column],
        tableColumnProperties: { widthType: "FIXED_WIDTH", width: {
          magnitude: width * (column === 0 ? 0.38 : column === columns - 1 ? 0.22 : 0.4 / (columns - 2)), unit: "PT",
        } },
        fields: "widthType,width",
      },
    })),
  ];
}

export interface ScheduleCellText { index: number; text: string; row: number; column: number }

export function scheduleTextRequests(cells: ScheduleCellText[], rows: number): docs_v1.Schema$Request[] {
  let added = 0;
  return [...cells].sort((a, b) => a.index - b.index).flatMap(cell => {
    const range = { startIndex: cell.index + added, endIndex: cell.index + added + cell.text.length };
    added += cell.text.length;
    return [
      { updateTextStyle: { range, textStyle: {
        bold: cell.row < 2 || cell.row >= rows - 2, fontSize: { magnitude: 11, unit: "PT" },
        foregroundColor: { color: { rgbColor: { red: 0.35, green: 0.35, blue: 0.35 } } },
      }, fields: "bold,fontSize,foregroundColor,backgroundColor" } },
      { updateParagraphStyle: { range, paragraphStyle: {
        alignment: cell.column === 0 ? "START" : "CENTER",
        spaceAbove: { magnitude: 0, unit: "PT" }, spaceBelow: { magnitude: 0, unit: "PT" },
        keepLinesTogether: true,
        keepWithNext: cell.row < rows - 1,
      }, fields: "alignment,spaceAbove,spaceBelow,keepLinesTogether,keepWithNext" } },
    ];
  });
}
