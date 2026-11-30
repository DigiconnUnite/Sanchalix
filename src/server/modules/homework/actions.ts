'use server';

import 'server-only';
import { withAction } from '@/server/action';
import { audit } from '@/server/audit';
import { getTranslations } from 'next-intl/server';
import { requirePermission } from '@/server/auth/context';
import { User } from '@/server/models/user';
import { tell } from '@/server/notify';
import { HomeworkId, HomeworkInput } from './schemas';
import { createHomework as create, deleteHomework as remove } from './service';
import { EvaluateInput, evaluateSubmission as evaluate } from './submissions';

export async function createHomework(input: unknown) {
  return withAction('homework.assignment.create', async () => {
    const ctx = await requirePermission('homework.assignment.create');
    const data = HomeworkInput.parse(input);
    const homework = await create(ctx, data);
    await audit(ctx, 'homework.assignment.create', { type: 'homework', id: homework.id }, {
      after: { title: data.title, sections: data.sectionIds.length, dueOn: data.dueOn, graded: data.graded, allowLate: data.allowLate },
    });
    return { id: String(homework.id), title: homework.title };
  });
}

export async function deleteHomework(input: unknown) {
  return withAction('homework.assignment.delete', async () => {
    const ctx = await requirePermission('homework.assignment.create');
    const homework = await remove(ctx, HomeworkId.parse(input));
    await audit(ctx, 'homework.assignment.delete', { type: 'homework', id: homework.id }, {
      before: { title: homework.title },
    });
    return { title: homework.title };
  });
}

export async function evaluateSubmission(input: unknown) {
  return withAction('homework.submission.update', async () => {
    const ctx = await requirePermission('homework.submission.update');
    const data = EvaluateInput.parse(input);
    const result = await evaluate(ctx, data);
    // Marks and feedback are a child's record, so the audit log keeps only that an evaluation happened.
    await audit(ctx, 'homework.submission.evaluate', { type: 'submission', id: result.id });
    const t = await getTranslations('homework');
    const student = await User.find({ status: 'active', roles: { $elemMatch: { schoolId: ctx.schoolId } }, studentId: result.studentId })
      .select('_id')
      .lean();
    await tell(ctx, student.map((user) => user._id), {
      title: t('evaluatedNotice', { title: result.title }),
      link: `/homework/${String(result.homeworkId)}`,
      dedupeKey: `homework-evaluated:${String(result.id)}:${Date.now()}`,
      category: 'homework',
    });
    return { evaluated: true };
  });
}
