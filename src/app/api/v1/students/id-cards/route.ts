import { getTranslations } from 'next-intl/server';
import { allowed, getContext } from '@/server/auth/context';
import { getIdCards, renderIdCardsPdf } from '@/server/modules/sis/idCards';

/** ID cards to print: `?studentId=` for one, or `?sectionId=` for a whole section. */
export async function GET(request: Request) {
  const ctx = await getContext();
  if (!ctx) return Response.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 });
  if (!allowed(ctx, 'sis.student.read')) return Response.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const studentId = params.get('studentId') ?? undefined;
  const sectionId = params.get('sectionId') ?? undefined;
  const data = await getIdCards(ctx, { ...(studentId && { studentId }), ...(sectionId && { sectionId }) });
  if (!data) return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  const t = await getTranslations('sis.idCards.card');
  const pdf = await renderIdCardsPdf(data, {
    title: t('title'),
    class: t('class'),
    admissionNo: t('admissionNo'),
    dob: t('dob'),
    bloodGroup: t('bloodGroup'),
    parent: t('parent'),
    phone: t('phone'),
    session: t('session'),
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="id-cards.pdf"',
      'Cache-Control': 'private, no-store',
    },
  });
}
