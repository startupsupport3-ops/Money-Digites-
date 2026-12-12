import { jsPDF } from 'jspdf';

/**
 * Safe CSV & Excel (.xls SpreadsheetML) & PDF export utilities with formula-injection protection.
 */

const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_TRIGGER_RE.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildSafeCsvContent(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  const lines: string[] = [];
  lines.push(headers.map((h) => sanitizeCsvCell(h)).join(','));
  for (const row of rows) {
    lines.push(row.map((cell) => sanitizeCsvCell(cell)).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

function escapeXml(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface ExcelWorksheetSpec {
  name: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

/**
 * Generates an Excel 2003 SpreadsheetML (.xls) multi-worksheet XML workbook
 * compatible cleanly with Microsoft Excel, LibreOffice Calc, and Google Sheets.
 */
export function buildExcelWorkbookXml(sheets: ExcelWorksheetSpec[]): string {
  const worksheetsXml = sheets
    .map((sheet) => {
      const safeName = escapeXml(sheet.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1');
      const headerCells = sheet.headers
        .map(
          (h) =>
            `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`
        )
        .join('');
      const bodyRows = sheet.rows
        .map((row) => {
          const cells = row
            .map((cell) => {
              if (typeof cell === 'number' && Number.isFinite(cell)) {
                return `<Cell><Data ss:Type="Number">${cell}</Data></Cell>`;
              }
              const strVal = cell === null || cell === undefined ? '' : String(cell);
              const safeStr = FORMULA_TRIGGER_RE.test(strVal) ? `'${strVal}` : strVal;
              return `<Cell><Data ss:Type="String">${escapeXml(safeStr)}</Data></Cell>`;
            })
            .join('');
          return `<Row>${cells}</Row>`;
        })
        .join('');

      return `<Worksheet ss:Name="${safeName}"><Table><Row>${headerCells}</Row>${bodyRows}</Table></Worksheet>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Header">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E3A8A" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 ${worksheetsXml}
</Workbook>`;
}

export function triggerTextFileDownload(
  content: string,
  fileName: string,
  mimeType: string
): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface MasterAdminPdfExportPayload {
  title: string;
  generatedAtLabel: string;
  filterLabel: string;
  summaryLines: string[];
  customerRows: Array<{
    name: string;
    email: string;
    verified: string;
    method: string;
    status: string;
    usageSummary: string;
    devicesSummary: string;
    backupStatus: string;
  }>;
  deviceRows: Array<{
    deviceLabel: string;
    type: string;
    usersCount: number;
    sessionsCount: number;
    activeSessions: number;
    lastSeen: string;
  }>;
  fileName: string;
}

export function exportMasterAdminActivityPdf(payload: MasterAdminPdfExportPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;
  let y = 42;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 40) {
      doc.addPage();
      y = 42;
    }
  };

  // Header Banner
  doc.setFillColor(6, 78, 59);
  doc.rect(margin, y - 18, pageWidth - margin * 2, 46, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(payload.title, margin + 12, y);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Generated: ${payload.generatedAtLabel} | Filter: ${payload.filterLabel}`,
    margin + 12,
    y + 16
  );
  y += 46;

  // Summary Metrics
  doc.setTextColor(23, 59, 50);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Summary & Registration Metrics', margin, y);
  y += 14;
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  for (const line of payload.summaryLines) {
    ensureSpace(14);
    doc.text(`• ${line}`, margin + 6, y);
    y += 13;
  }
  y += 10;

  // Customers Table
  ensureSpace(40);
  doc.setTextColor(23, 59, 50);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(`Customer Activity & Capacity (${payload.customerRows.length})`, margin, y);
  y += 14;

  for (const row of payload.customerRows.slice(0, 150)) {
    ensureSpace(34);
    doc.setFillColor(248, 250, 248);
    doc.rect(margin, y - 9, pageWidth - margin * 2, 28, 'F');
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text(`${row.name} (${row.email || '—'})`, margin + 6, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(
      `${row.method} • ${row.verified} • ${row.status} • Backup: ${row.backupStatus}`,
      margin + 6,
      y + 11
    );
    doc.text(
      `Usage: ${row.usageSummary} • Devices: ${row.devicesSummary}`,
      pageWidth - margin - 6,
      y + 5,
      { align: 'right' }
    );
    y += 32;
  }

  // Device Monitoring Section
  if (payload.deviceRows.length > 0) {
    y += 8;
    ensureSpace(40);
    doc.setTextColor(23, 59, 50);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(`Device Monitoring Breakdown (${payload.deviceRows.length})`, margin, y);
    y += 14;

    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    for (const dev of payload.deviceRows.slice(0, 60)) {
      ensureSpace(18);
      doc.setTextColor(30, 41, 59);
      doc.text(
        `${dev.deviceLabel} [${dev.type}] — ${dev.usersCount} user(s), ${dev.sessionsCount} session(s) (${dev.activeSessions} active) • Last: ${dev.lastSeen}`,
        margin + 6,
        y
      );
      y += 14;
    }
  }

  doc.save(payload.fileName);
}

