import { AppError } from '@/lib/appError';
import { requirePermission } from '@/server/auth/context';
import { listSectionCards } from '@/server/modules/exams/reportCards';
import { renderReportCardsPdf, reportCardLabels } from '@/server/modules/exams/reportCardPdf';

const STATUS: Partial<Record<string, number>> = { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404 };

export async function GET(_request: Request, { params }: { params: Promise<{ sectionId: string }> }) {
  try {
    const ctx = await requirePermission('exams.reportCard.read');
    const { section, cards } = await listSectionCards(ctx, (await params).sectionId);
    if (cards.length === 0) return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
    const pdf = await renderReportCardsPdf(cards, await reportCardLabels());
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="report-cards-${section.replace(/[^\w-]/g, '-')}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    if (error instanceof AppError && STATUS[error.code]) {
      return Response.json({ error: { code: error.code } }, { status: STATUS[error.code] ?? 400 });
    }
    throw error;
  }
}
