import 'server-only';
import path from 'node:path';
import { Types } from 'mongoose';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { RequestContext } from '@/server/auth/context';
import { AcademicYear } from '@/server/models/academicYear';
import { Enrollment } from '@/server/models/enrollment';
import { Guardian } from '@/server/models/guardian';
import { School } from '@/server/models/school';
import { Section } from '@/server/models/section';
import { Student } from '@/server/models/student';
import { getFile } from '@/server/storage/store';
import { scopeFilter } from './queries';

const FONT = (weight: 'Regular' | 'Bold') => path.join(process.cwd(), 'assets', 'fonts', `Mukta-${weight}.ttf`);
const MAX_CARDS = 400;
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });

type Card = {
  name: string;
  classSection: string;
  rollNo: number | null;
  admissionNo: string;
  dob: string;
  bloodGroup: string | null;
  guardian: string;
  phone: string;
  photo: Buffer | null;
};

// pdfkit draws only JPEG and PNG, so a photo in another format falls back to the initials box.
const isDrawable = (bytes: Buffer) =>
  (bytes[0] === 0xff && bytes[1] === 0xd8) || (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47);

/** The cards to print: one student, or every current student of a section, in roll order. Null if none is visible. */
export async function getIdCards(ctx: RequestContext, target: { studentId?: string; sectionId?: string }) {
  const { schoolId } = ctx;
  const id = target.studentId ?? target.sectionId ?? '';
  if (!Types.ObjectId.isValid(id)) return null;
  const enrollments = await Enrollment.find({
    schoolId,
    status: 'active',
    ...(target.studentId ? { studentId: id } : { sectionId: id }),
  })
    .select('studentId sectionId academicYearId rollNo')
    .limit(MAX_CARDS)
    .lean();
  const students = await Student.find(await scopeFilter(ctx))
    .and([{ _id: { $in: enrollments.map((e) => e.studentId) }, status: 'active' }])
    .select('firstName lastName admissionNo dob bloodGroup primaryGuardianId photoKey documents')
    .lean();
  if (students.length === 0) return null;

  const [school, sections, years, guardians] = await Promise.all([
    School.findById(schoolId).select('name logoUrl').lean(),
    Section.find({ schoolId, _id: { $in: enrollments.map((e) => e.sectionId) } }).select('displayName').lean(),
    AcademicYear.find({ schoolId, _id: { $in: enrollments.map((e) => e.academicYearId) } }).select('label').lean(),
    Guardian.find({ schoolId, _id: { $in: students.map((s) => s.primaryGuardianId) } }).select('name phone').lean(),
  ]);
  const sectionOf = new Map(sections.map((s) => [String(s._id), s.displayName]));
  const guardianOf = new Map(guardians.map((g) => [String(g._id), g]));
  const enrollmentOf = new Map(enrollments.map((e) => [String(e.studentId), e]));
  const read = async (key: string | null | undefined) => {
    if (!key) return null;
    const bytes = await getFile(key).catch(() => null);
    return bytes && isDrawable(bytes) ? bytes : null;
  };

  const cards: Card[] = await Promise.all(
    students.map(async (student) => {
      const enrollment = enrollmentOf.get(String(student._id));
      const guardian = guardianOf.get(String(student.primaryGuardianId));
      const photoKey = student.photoKey ?? student.documents?.find((d) => d.type === 'photo')?.key;
      return {
        name: `${student.firstName} ${student.lastName ?? ''}`.trim(),
        classSection: enrollment ? (sectionOf.get(String(enrollment.sectionId)) ?? '') : '',
        rollNo: enrollment?.rollNo ?? null,
        admissionNo: student.admissionNo,
        dob: student.dob,
        bloodGroup: student.bloodGroup ?? null,
        guardian: guardian?.name ?? '',
        phone: guardian?.phone?.replace(/^\+91/, '') ?? '',
        photo: await read(photoKey),
      };
    }),
  );
  cards.sort((a, b) => (a.rollNo ?? 9999) - (b.rollNo ?? 9999) || a.name.localeCompare(b.name));
  return {
    schoolName: school?.name ?? '',
    logo: await read(school?.logoUrl),
    academicYear: years[0]?.label ?? '',
    cards,
  };
}
export type IdCards = NonNullable<Awaited<ReturnType<typeof getIdCards>>>;

export type IdCardLabels = Record<'title' | 'class' | 'admissionNo' | 'dob' | 'bloodGroup' | 'parent' | 'phone' | 'session', string>;

// CR80, the size of a bank card: 85.6 × 54 mm. Eight fit on A4 in two columns, with a gap to cut along.
const CARD_W = 242.6;
const CARD_H = 153;
const COLS = 2;
const ROWS = 4;
const GAP = 18;

/** Cards eight to an A4 page, each with the school, photo, details and a QR code of the admission number for scanning. */
export async function renderIdCardsPdf(data: IdCards, labels: IdCardLabels) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `${labels.title} · ${data.schoolName}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.registerFont('body', FONT('Regular'));
  doc.registerFont('bold', FONT('Bold'));
  const offsetX = (doc.page.width - (COLS * CARD_W + (COLS - 1) * GAP)) / 2;
  const offsetY = (doc.page.height - (ROWS * CARD_H + (ROWS - 1) * GAP)) / 2;
  const qrs = await Promise.all(data.cards.map((card) => QRCode.toBuffer(card.admissionNo, { margin: 0, width: 160 })));

  data.cards.forEach((card, index) => {
    const slot = index % (COLS * ROWS);
    if (index > 0 && slot === 0) doc.addPage();
    const x = offsetX + (slot % COLS) * (CARD_W + GAP);
    const y = offsetY + Math.floor(slot / COLS) * (CARD_H + GAP);

    doc.save().roundedRect(x, y, CARD_W, CARD_H, 8).lineWidth(0.75).strokeColor('#9aa0a6').stroke().restore();
    doc.save().roundedRect(x, y, CARD_W, 30, 8).clip().rect(x, y, CARD_W, 30).fill('#1f2a44').restore();
    const nameX = data.logo ? x + 30 : x + 8;
    if (data.logo) doc.image(data.logo, x + 6, y + 5, { fit: [20, 20] });
    doc.font('bold').fontSize(9).fillColor('#ffffff').text(data.schoolName, nameX, y + 5, { width: x + CARD_W - 8 - nameX, height: 12, ellipsis: true });
    doc.font('body').fontSize(6.5).text(`${labels.title} · ${labels.session} ${data.academicYear}`, nameX, y + 17, {
      width: x + CARD_W - 8 - nameX,
    });

    const photoX = x + 8;
    const photoY = y + 38;
    if (card.photo) {
      doc.image(card.photo, photoX, photoY, { fit: [58, 72], align: 'center', valign: 'center' });
    } else {
      const initials = card.name.split(/\s+/).slice(0, 2).map((word) => word[0] ?? '').join('').toUpperCase();
      doc.rect(photoX, photoY, 58, 72).fill('#e8eaed');
      doc.font('bold').fontSize(20).fillColor('#5f6368').text(initials, photoX, photoY + 24, { width: 58, align: 'center' });
    }
    doc.rect(photoX, photoY, 58, 72).lineWidth(0.5).strokeColor('#9aa0a6').stroke();

    const textX = x + 74;
    const textW = CARD_W - 74 - 52;
    doc.font('bold').fontSize(9.5).fillColor('#000000').text(card.name, textX, y + 37, { width: textW, height: 13, ellipsis: true });
    const lines: [string, string][] = [
      [labels.class, `${card.classSection}${card.rollNo ? ` · ${card.rollNo}` : ''}`],
      [labels.admissionNo, card.admissionNo],
      [labels.dob, date.format(new Date(`${card.dob}T00:00:00Z`))],
      ...(card.bloodGroup ? [[labels.bloodGroup, card.bloodGroup] as [string, string]] : []),
      [labels.parent, card.guardian],
      [labels.phone, card.phone],
    ];
    lines.forEach(([label, value], line) => {
      const lineY = y + 53 + line * 13.5;
      doc.font('body').fontSize(6.5).fillColor('#5f6368').text(label, textX, lineY, { width: 44 });
      doc.font('body').fontSize(7.5).fillColor('#000000').text(value, textX + 44, lineY - 1, { width: textW - 44, height: 11, ellipsis: true });
    });

    doc.image(qrs[index] as Buffer, x + CARD_W - 50, y + CARD_H - 50, { width: 42 });
  });

  doc.end();
  return done;
}
