import { getTranslations } from 'next-intl/server';
import { AppError } from '@/lib/appError';
import { audit } from '@/server/audit';
import { requirePermission } from '@/server/auth/context';
import { MAX_SUBMISSION_FILES, submitHomework } from '@/server/modules/homework/submissions';
import { MAX_FILE_BYTES } from '@/server/storage/store';

const STATUS: Partial<Record<string, number>> = { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, VALIDATION: 422, BUSINESS_RULE: 409 };

// A route, not a Server Action: an action's body is capped at 1 MB and a student's photos are larger.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations();
  try {
    const ctx = await requirePermission('homework.submission.create');
    if (Number(request.headers.get('content-length') ?? 0) > MAX_SUBMISSION_FILES * MAX_FILE_BYTES + 200_000) {
      throw new AppError('VALIDATION', 'homework.errors.submissionFile');
    }
    const form = await request.formData();
    const files = form.getAll('files').filter((value): value is File => value instanceof File && value.size > 0);
    if (files.length > MAX_SUBMISSION_FILES) {
      throw new AppError('BUSINESS_RULE', 'homework.errors.tooManyFiles', { max: MAX_SUBMISSION_FILES });
    }
    const saved = await submitHomework(ctx, (await params).id, {
      text: String(form.get('text') ?? ''),
      keep: form.getAll('keep').map(String),
      files: await Promise.all(files.map(async (file) => ({ fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }))),
    });
    await audit(ctx, 'homework.submission.create', { type: 'submission', id: saved.id }, {
      after: { homeworkId: String(saved.homeworkId), files: saved.files, isLate: saved.isLate },
    });
    return Response.json({ ok: true, data: { isLate: saved.isLate, teacher: saved.teacher } });
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json(
        { ok: false, error: { code: error.code, message: t(error.messageKey, error.details) } },
        { status: STATUS[error.code] ?? 400 },
      );
    }
    throw error;
  }
}
