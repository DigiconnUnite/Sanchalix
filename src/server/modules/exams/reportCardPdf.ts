import 'server-only';
import path from 'node:path';
import { getTranslations } from 'next-intl/server';
import PDFDocument from 'pdfkit';
import type { ReportCardDetail } from './reportCards';

const FONT = (weight: 'Regular' | 'Bold') => path.join(process.cwd(), 'assets', 'fonts', `Mukta-${weight}.ttf`);
const GREY = '#555555';

export type ReportCardLabels = Record<
  | 'title' | 'draft' | 'student' | 'admissionNo' | 'classSection' | 'overall' | 'attendance' | 'rank' | 'subject'
  | 'marks' | 'grade' | 'result' | 'pass' | 'fail' | 'absent' | 'total' | 'classTeacherRemark' | 'principalRemark'
  | 'classTeacher' | 'principal' | 'parent',
  string
> & {
  classRoll: (card: ReportCardDetail) => string;
  overallValue: (card: ReportCardDetail) => string;
  rankValue: (rank: NonNullable<ReportCardDetail['rank']>) => string;
};

/** One card per student, each starting on a new A4 page, in a single file so a section prints in one go. */
export function renderReportCardsPdf(cards: ReportCardDetail[], labels: ReportCardLabels) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, autoFirstPage: false, info: { Title: labels.title } });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.registerFont('body', FONT('Regular'));
  doc.registerFont('bold', FONT('Bold'));

  for (const card of cards) {
    doc.addPage();
    const { left, right, bottom } = doc.page.margins;
    const width = doc.page.width - left - right;
    const room = (needed: number) => {
      if (doc.y + needed > doc.page.height - bottom) doc.addPage();
    };

    doc.font('bold').fontSize(18).fillColor('#000000').text(card.schoolName, { align: 'center' });
    doc.moveDown(0.3).fontSize(13).text(card.status === 'published' ? labels.title : `${labels.title} · ${labels.draft}`, { align: 'center' });
    doc.moveDown(1);

    const pairs: [string, string][] = [
      [labels.student, card.studentName],
      [labels.admissionNo, card.admissionNo],
      [labels.classSection, labels.classRoll(card)],
      [labels.overall, card.percent === null ? '-' : labels.overallValue(card)],
      [labels.attendance, card.attendancePercent === null ? '-' : `${card.attendancePercent}%`],
      ...(card.rank ? [[labels.rank, labels.rankValue(card.rank)] as [string, string]] : []),
    ];
    for (const [label, value] of pairs) {
      const y = doc.y;
      doc.font('body').fontSize(10).fillColor(GREY).text(label, left, y, { width: 150 });
      doc.font('body').fontSize(11).fillColor('#000000').text(value, left + 160, y, { width: width - 160 });
      doc.moveDown(0.4);
    }

    const columns = [
      { label: labels.subject, x: left, w: width * 0.4 },
      { label: labels.marks, x: left + width * 0.4, w: width * 0.25 },
      { label: labels.grade, x: left + width * 0.65, w: width * 0.15 },
      { label: labels.result, x: left + width * 0.8, w: width * 0.2 },
    ];
    const row = (cells: string[], font: 'body' | 'bold') => {
      room(18);
      const y = doc.y;
      cells.forEach((cell, index) => {
        const column = columns[index];
        if (column) doc.font(font).fontSize(10).fillColor('#000000').text(cell, column.x, y, { width: column.w - 6 });
      });
      doc.y = y + 16;
    };

    for (const exam of card.exams) {
      room(60);
      doc.moveDown(0.8).font('bold').fontSize(12).fillColor('#000000').text(exam.term ? `${exam.exam} · ${exam.term}` : exam.exam, left);
      doc.moveDown(0.3);
      row(columns.map((column) => column.label), 'bold');
      doc.moveTo(left, doc.y - 2).lineTo(left + width, doc.y - 2).strokeColor('#cccccc').stroke();
      for (const paper of exam.papers) {
        row(
          [
            paper.subject,
            paper.isAbsent ? labels.absent : `${paper.marks ?? '-'} / ${paper.maxMarks}`,
            paper.grade ?? '-',
            paper.isAbsent || paper.marks === null ? '-' : paper.passed ? labels.pass : labels.fail,
          ],
          'body',
        );
      }
      row([labels.total, `${exam.total} / ${exam.maxTotal}`, exam.percent === null ? '' : `${exam.percent}%`, ''], 'bold');
    }

    for (const [label, remark] of [
      [labels.classTeacherRemark, card.classTeacherRemark],
      [labels.principalRemark, card.principalRemark],
    ] as const) {
      if (!remark) continue;
      room(50);
      doc.moveDown(0.8).font('body').fontSize(10).fillColor(GREY).text(label, left);
      doc.font('body').fontSize(11).fillColor('#000000').text(remark, left, doc.y, { width });
    }

    room(70);
    const lineY = Math.max(doc.y + 50, doc.page.height - bottom - 30);
    const slot = width / 3;
    [labels.classTeacher, labels.principal, labels.parent].forEach((label, index) => {
      const x = left + slot * index;
      doc.moveTo(x + 6, lineY).lineTo(x + slot - 18, lineY).strokeColor('#888888').stroke();
      doc.font('body').fontSize(10).fillColor(GREY).text(label, x + 6, lineY + 6, { width: slot - 24 });
    });
  }

  if (cards.length === 0) doc.addPage();
  doc.end();
  return done;
}

export async function reportCardLabels(): Promise<ReportCardLabels> {
  const [t, tResults] = await Promise.all([getTranslations('exams.reportCards'), getTranslations('exams.results')]);
  return {
    title: t('pdf.title'),
    draft: t('pdf.draft'),
    student: t('view.student'),
    admissionNo: t('view.admissionNo'),
    classSection: t('view.classSection'),
    overall: t('view.overall'),
    attendance: t('view.attendance'),
    rank: t('view.rank'),
    subject: tResults('subject'),
    marks: tResults('marks'),
    grade: tResults('grade'),
    result: tResults('result'),
    pass: tResults('pass'),
    fail: tResults('fail'),
    absent: tResults('absent'),
    total: t('pdf.total'),
    classTeacherRemark: t('classTeacherRemark'),
    principalRemark: t('principalRemark'),
    classTeacher: t('pdf.classTeacher'),
    principal: t('pdf.principal'),
    parent: t('pdf.parent'),
    classRoll: (card) => t('view.classRoll', { classSection: card.classSection, rollNo: card.rollNo }),
    overallValue: (card) => t('view.overallValue', { total: card.total, max: card.maxTotal, percent: card.percent ?? 0 }),
    rankValue: (rank) => t('view.rankValue', rank),
  };
}
