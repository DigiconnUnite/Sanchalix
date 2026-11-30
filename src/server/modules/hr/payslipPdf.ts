import 'server-only';
import path from 'node:path';
import PDFDocument from 'pdfkit';

// Mukta has the rupee sign and Devanagari, which the PDF built-in fonts lack (see fees/receiptPdf.ts).
const FONT = (weight: 'Regular' | 'Bold') => path.join(process.cwd(), 'assets', 'fonts', `Mukta-${weight}.ttf`);
const money = (minor: number) =>
  `₹${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100)}`;

type Line = { name?: string | null; amountMinor?: number | null };
export type PayslipForPdf = {
  schoolName: string;
  monthLabel: string;
  name: string;
  employeeNo: string;
  designation?: string | null;
  workingDays: number;
  lopDays: number;
  paidDays: number;
  earnings: Line[];
  deductions: Line[];
  grossMinor: number;
  deductionsMinor: number;
  netMinor: number;
};
export type PayslipLabels = Record<
  | 'title' | 'employee' | 'employeeNo' | 'designation' | 'workingDays' | 'lopDays' | 'paidDays'
  | 'earnings' | 'deductions' | 'gross' | 'totalDeductions' | 'net' | 'computer',
  string
>;

/** One A4 page: who, which month, the days paid, earnings beside deductions, and the net pay. */
export async function renderPayslipPdf(slip: PayslipForPdf, labels: PayslipLabels) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `${labels.title} ${slip.monthLabel}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.registerFont('body', FONT('Regular'));
  doc.registerFont('bold', FONT('Bold'));
  const { left, right } = doc.page.margins;
  const width = doc.page.width - left - right;
  const half = (width - 24) / 2;

  doc.font('bold').fontSize(16).text(slip.schoolName, { align: 'center' });
  doc.moveDown(0.2).font('body').fontSize(12).text(`${labels.title} · ${slip.monthLabel}`, { align: 'center' });
  doc.moveDown(1);

  const pairs: [string, string][] = [
    [labels.employee, slip.name],
    [labels.employeeNo, slip.employeeNo],
    ...(slip.designation ? [[labels.designation, slip.designation] as [string, string]] : []),
    [labels.workingDays, String(slip.workingDays)],
    [labels.lopDays, String(slip.lopDays)],
    [labels.paidDays, String(slip.paidDays)],
  ];
  for (const [label, value] of pairs) {
    const y = doc.y;
    doc.font('body').fontSize(10).fillColor('#555555').text(label, left, y, { width: 140 });
    doc.font('body').fontSize(11).fillColor('#000000').text(value, left + 145, y, { width: width - 145 });
    doc.moveDown(0.3);
  }

  doc.moveDown(0.8);
  const top = doc.y;
  const column = (x: number, heading: string, lines: Line[], totalLabel: string, totalMinor: number) => {
    doc.font('bold').fontSize(11).fillColor('#000000').text(heading, x, top, { width: half });
    let y = top + 20;
    doc.moveTo(x, y).lineTo(x + half, y).strokeColor('#bbbbbb').stroke();
    y += 6;
    for (const line of lines) {
      doc.font('body').fontSize(10).text(line.name ?? '', x, y, { width: half - 100 });
      doc.text(money(line.amountMinor ?? 0), x + half - 100, y, { width: 100, align: 'right' });
      y += 18;
    }
    return { x, y, totalLabel, totalMinor };
  };
  const ends = [
    column(left, labels.earnings, slip.earnings, labels.gross, slip.grossMinor),
    column(left + half + 24, labels.deductions, slip.deductions, labels.totalDeductions, slip.deductionsMinor),
  ];
  const bottom = Math.max(...ends.map((end) => end.y)) + 4;
  for (const end of ends) {
    doc.moveTo(end.x, bottom).lineTo(end.x + half, bottom).strokeColor('#bbbbbb').stroke();
    doc.font('bold').fontSize(10).text(end.totalLabel, end.x, bottom + 6, { width: half - 100 });
    doc.text(money(end.totalMinor), end.x + half - 100, bottom + 6, { width: 100, align: 'right' });
  }

  doc.font('bold').fontSize(13).text(`${labels.net}: ${money(slip.netMinor)}`, left, bottom + 40, { width, align: 'right' });
  doc.font('body').fontSize(8).fillColor('#555555').text(labels.computer, left, doc.page.height - doc.page.margins.bottom - 20, {
    width,
    align: 'center',
  });

  doc.end();
  return done;
}
