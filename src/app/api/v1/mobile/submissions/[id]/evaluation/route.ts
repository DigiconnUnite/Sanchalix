import { evaluateSubmission } from '@/server/modules/homework/actions';
import { toResponse } from '@/server/route';

/** The same action the web calls, so permission, validation, audit and the student's notice stay in one place. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return toResponse(await evaluateSubmission({ ...body, submissionId: (await params).id }));
}
