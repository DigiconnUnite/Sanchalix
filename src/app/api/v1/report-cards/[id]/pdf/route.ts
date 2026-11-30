import { getContext } from '@/server/auth/context';
import { getReportCard } from '@/server/modules/exams/reportCards';
import { renderReportCardsPdf, reportCardLabels } from '@/server/modules/exams/reportCardPdf';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getContext();
  if (!ctx) return Response.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 });
  // getReportCard applies who may see a card: staff of the section, or the student and parents once published.
  const card = await getReportCard(ctx, (await params).id);
  if (!card) return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  const pdf = await renderReportCardsPdf([card], await reportCardLabels());
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="report-card-${card.admissionNo.replace(/[^\w-]/g, '-')}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
