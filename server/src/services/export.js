import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { brDate, brDateTime, now } from '../utils/time.js';
import { brl } from '../utils/money.js';

const COMPANY = process.env.COMPANY_NAME || 'Gestor ERP';

function fmt(v, type) {
  if (v === null || v === undefined || v === '') return '';
  switch (type) {
    case 'money': return brl(v);
    case 'int': return Number(v).toLocaleString('pt-BR');
    case 'date': return brDate(v);
    case 'datetime': return brDateTime(v);
    default: return String(v);
  }
}

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();

export async function sendReport(res, report, format) {
  const base = `${slug(report.title)}-${now().slice(0, 10)}`;
  if (format === 'xlsx') {
    const buf = await toXlsx(report);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
    return res.send(Buffer.from(buf));
  }
  if (format === 'pdf') {
    const buf = await toPdf(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.pdf"`);
    return res.send(buf);
  }
  res.json(report);
}

export async function toXlsx(report) {
  const wb = new ExcelJS.Workbook();
  wb.creator = COMPANY;
  const ws = wb.addWorksheet(report.title.slice(0, 31));
  ws.addRow([report.title]).font = { bold: true, size: 14 };
  ws.addRow([`${report.subtitle || ''} — Gerado em ${brDateTime(now())}`]);
  ws.addRow([]);
  const header = ws.addRow(report.columns.map((c) => c.label));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } }; });
  for (const r of report.rows) {
    ws.addRow(report.columns.map((c) => {
      const v = r[c.key];
      if (v === null || v === undefined) return null;
      if (c.type === 'money') return Number(v) / 100;
      if (c.type === 'int') return Number(v);
      if (c.type === 'date') return brDate(v);
      if (c.type === 'datetime') return brDateTime(v);
      return v;
    }));
  }
  report.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    if (c.type === 'money') col.numFmt = '"R$" #,##0.00;[Red]-"R$" #,##0.00';
    col.width = Math.min(45, Math.max(10, c.label.length + 2, ...report.rows.slice(0, 200).map((r) => String(fmt(r[c.key], c.type)).length + 2)));
  });
  if (report.summary?.length) {
    ws.addRow([]);
    ws.addRow(['Resumo']).font = { bold: true };
    for (const s of report.summary) ws.addRow([s.label, s.value]);
  }
  return wb.xlsx.writeBuffer();
}

export function toPdf(report) {
  return new Promise((resolve, reject) => {
    const landscape = report.columns.length > 6;
    const doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 30, bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    doc.fontSize(9).fillColor('#64748b').text(COMPANY, left, 30);
    doc.fontSize(16).fillColor('#0f172a').text(report.title);
    doc.fontSize(9).fillColor('#475569').text(`${report.subtitle || ''} — Gerado em ${brDateTime(now())}`);
    doc.moveDown(0.6);

    if (report.summary?.length) {
      doc.fontSize(9).fillColor('#0f172a');
      for (const s of report.summary) doc.font('Helvetica-Bold').text(`${s.label}: `, { continued: true }).font('Helvetica').text(String(s.value));
      doc.moveDown(0.6);
    }

    // Larguras proporcionais ao conteúdo
    const weights = report.columns.map((c) => {
      const lens = report.rows.slice(0, 100).map((r) => String(fmt(r[c.key], c.type)).length);
      return Math.min(40, Math.max(c.label.length, ...lens, 4));
    });
    const totalW = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / totalW) * width);
    const fontSize = report.columns.length > 9 ? 6.5 : 7.5;

    const drawRow = (cells, opts = {}) => {
      doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
      const h = Math.max(...cells.map((t, i) => doc.heightOfString(t, { width: widths[i] - 4 }))) + 4;
      if (doc.y + h > doc.page.height - doc.page.margins.bottom - 15) {
        doc.addPage();
        if (!opts.header) drawRow(report.columns.map((c) => c.label), { bold: true, header: true, fill: '#1e3a8a', color: '#ffffff' });
      }
      const y = doc.y;
      if (opts.fill) doc.rect(left, y, width, h).fill(opts.fill);
      let x = left;
      cells.forEach((t, i) => {
        const align = ['money', 'int'].includes(report.columns[i].type) ? 'right' : 'left';
        doc.fillColor(opts.color || '#0f172a').text(t, x + 2, y + 2, { width: widths[i] - 4, align });
        x += widths[i];
      });
      doc.moveTo(left, y + h).lineTo(left + width, y + h).lineWidth(0.3).strokeColor('#cbd5e1').stroke();
      doc.x = left;
      doc.y = y + h;
    };

    drawRow(report.columns.map((c) => c.label), { bold: true, header: true, fill: '#1e3a8a', color: '#ffffff' });
    if (!report.rows.length) doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('Nenhum registro encontrado.', left, doc.y + 6);
    report.rows.forEach((r, idx) => drawRow(report.columns.map((c) => fmt(r[c.key], c.type)), { fill: idx % 2 ? '#f1f5f9' : null }));

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      const bottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(7).fillColor('#94a3b8')
        .text(`Página ${i + 1} de ${range.count}`, left, doc.page.height - 20, { width, align: 'right' });
      doc.page.margins.bottom = bottom;
    }
    doc.end();
  });
}
