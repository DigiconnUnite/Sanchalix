import 'server-only';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { StudentCertificate } from './certificates';

const FONT = (weight: 'Regular' | 'Bold') => path.join(process.cwd(), 'assets', 'fonts', `Mukta-${weight}.ttf`);

export type StudentCertificateLabels = Record<
  'title' | 'certificateNo' | 'date' | 'issuedOn' | 'affiliationNo' | 'body' | 'classTeacher' | 'principal' | 'verify',
  string
>;

/** One A4 page: the school, the certificate's title and number, the statement, signature lines and a QR code to check it. */
export async function renderStudentCertificatePdf(certificate: StudentCertificate, labels: StudentCertificateLabels) {
  const qr = await QRCode.toBuffer(certificate.verifyUrl, { margin: 0, width: 240 });
  const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: `${labels.title} ${certificate.certificateNo}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.registerFont('body', FONT('Regular'));
  doc.registerFont('bold', FONT('Bold'));
  const { left, right } = doc.page.margins;
  const width = doc.page.width - left - right;

  doc.font('bold').fontSize(18).text(certificate.schoolName, { align: 'center' });
  if (certificate.schoolAddress) {
    doc.moveDown(0.2).font('body').fontSize(10).fillColor('#555555').text(certificate.schoolAddress, { align: 'center' });
  }
  if (certificate.affiliationNo) {
    doc.font('body').fontSize(10).text(`${labels.affiliationNo}: ${certificate.affiliationNo}`, { align: 'center' });
  }
  doc.fillColor('#000000').moveDown(1.5).font('bold').fontSize(16).text(labels.title, { align: 'center', underline: true });
  doc.moveDown(1.2);

  const y = doc.y;
  doc.font('body').fontSize(10).text(`${labels.certificateNo}: ${certificate.certificateNo}`, left, y, { width: width / 2 });
  doc.text(`${labels.date}: ${labels.issuedOn}`, left + width / 2, y, { width: width / 2, align: 'right' });
  doc.moveDown(2);

  doc.font('body').fontSize(12).text(labels.body, left, doc.y, { width, align: 'justify', lineGap: 6 });

  const signY = doc.page.height - doc.page.margins.bottom - 150;
  doc.moveTo(left, signY).lineTo(left + 150, signY).strokeColor('#555555').stroke();
  doc.moveTo(left + width - 150, signY).lineTo(left + width, signY).stroke();
  doc.font('body').fontSize(10).text(labels.classTeacher, left, signY + 6, { width: 150, align: 'center' });
  doc.text(labels.principal, left + width - 150, signY + 6, { width: 150, align: 'center' });

  const qrSize = 72;
  const bottom = doc.page.height - doc.page.margins.bottom - qrSize;
  doc.image(qr, left, bottom, { width: qrSize });
  doc.font('body').fontSize(8).fillColor('#555555').text(labels.verify, left + qrSize + 10, bottom + 24, {
    width: width - qrSize - 10,
  });

  doc.end();
  return done;
}
