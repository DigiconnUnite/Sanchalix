import { AppError } from '@/lib/appError';
import { getContext } from '@/server/auth/context';
import { readSubmissionFile } from '@/server/modules/homework/submissions';

const STATUS: Partial<Record<string, number>> = { UNAUTHENTICATED: 401, NOT_FOUND: 404 };

export async function GET(_request: Request, { params }: { params: Promise<{ submissionId: string; fileId: string }> }) {
  try {
    // Staff see work by role, a family only their own child's. The service decides.
    const ctx = await getContext();
    if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    const { submissionId, fileId } = await params;
    const file = await readSubmissionFile(ctx, submissionId, fileId);
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        'Content-Type': file.mime,
        'Content-Disposition': `inline; filename="${file.fileName.replaceAll('"', '')}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json({ error: { code: error.code } }, { status: STATUS[error.code] ?? 400 });
    }
    throw error;
  }
}
