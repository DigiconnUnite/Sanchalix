'use server';

import 'server-only';
import { Types } from 'mongoose';
import { getTranslations } from 'next-intl/server';
import { withAction } from '@/server/action';
import { audit } from '@/server/audit';
import { requirePermission } from '@/server/auth/context';
import { sectionRecipientIds } from '@/server/modules/comms/service';
import { staffWith, tell } from '@/server/notify';
import { GradingInput, GradingSchemeId, RankInput, saveGradingScheme, setDefaultGradingScheme, setRankShown } from './grading';
import {
  generateReportCards as generate,
  publishReportCards as publish,
  RemarksInput,
  saveRemarks,
  SectionId,
} from './reportCards';
import {
  addSchedule,
  createExam,
  ExamId,
  ExamInput,
  LockInput,
  publishResults,
  publishTimetable,
  SaveMarks,
  saveMarks as save,
  ScheduleInput,
  setLock,
  SubmitInput,
  submitMarks as submit,
} from './service';

export async function generateReportCards(input: unknown) {
  return withAction('exams.reportCard.create', async () => {
    const ctx = await requirePermission('exams.reportCard.create');
    const { sectionId, ...result } = await generate(ctx, SectionId.parse(input));
    await audit(ctx, 'exams.reportCard.generate', { type: 'section', id: sectionId }, { after: result });
    return result;
  });
}

export async function saveReportCardRemarks(input: unknown) {
  return withAction('exams.reportCard.update', async () => {
    const ctx = await requirePermission('exams.reportCard.update');
    const card = await saveRemarks(ctx, RemarksInput.parse(input));
    await audit(ctx, 'exams.reportCard.update', { type: 'reportCard', id: card.id });
    return { saved: true };
  });
}

export async function publishReportCards(input: unknown) {
  return withAction('exams.reportCard.publish', async () => {
    const ctx = await requirePermission('exams.reportCard.publish');
    const { sectionId, ...result } = await publish(ctx, SectionId.parse(input));
    const t = await getTranslations('exams.reportCards');
    const notified = await tell(ctx, await sectionRecipientIds(ctx, [String(sectionId)]), {
      title: t('notice', { section: result.section }),
      link: '/',
      dedupeKey: `report-cards:${String(sectionId)}:${new Date().toISOString().slice(0, 16)}`,
    });
    await audit(ctx, 'exams.reportCard.publish', { type: 'section', id: sectionId }, { after: { ...result, notified } });
    return { ...result, notified };
  });
}

export async function upsertExam(input: unknown) {
  return withAction('exams.exam.update', async () => {
    const ctx = await requirePermission('exams.exam.update');
    const data = ExamInput.parse(input);
    const exam = await createExam(ctx, data);
    await audit(ctx, 'exams.exam.create', { type: 'exam', id: exam.id }, {
      after: { name: data.name, type: data.type, classes: data.classIds.length },
    });
    return { id: String(exam.id), name: exam.name };
  });
}

export async function upsertExamSchedule(input: unknown) {
  return withAction('exams.schedule.create', async () => {
    const ctx = await requirePermission('exams.exam.update');
    const data = ScheduleInput.parse(input);
    const schedule = await addSchedule(ctx, data);
    await audit(ctx, 'exams.schedule.create', { type: 'examSchedule', id: schedule.id }, { after: data });
    return { added: true };
  });
}

export async function saveMarks(input: unknown) {
  return withAction('exams.mark.update', async () => {
    const ctx = await requirePermission('exams.mark.update');
    const data = SaveMarks.parse(input);
    const result = await save(ctx, data);
    // The counts are audited, not the marks: a child's marks are not copied into the audit log.
    await audit(ctx, 'exams.mark.update', { type: 'examSchedule', id: result.id }, {
      after: { sectionId: data.sectionId, saved: result.saved, cleared: result.cleared },
    });
    return { section: result.section, saved: result.saved };
  });
}

export async function lockMarks(input: unknown) {
  return withAction('exams.mark.approve', async () => {
    const ctx = await requirePermission('exams.mark.approve');
    const data = LockInput.parse(input);
    const schedule = await setLock(ctx, data);
    await audit(ctx, data.locked ? 'exams.mark.lock' : 'exams.mark.unlock', { type: 'examSchedule', id: schedule.id }, {
      after: { locked: data.locked },
      ...(data.reason && { reason: data.reason }),
    });
    return { locked: data.locked };
  });
}

export async function publishExamResults(input: unknown) {
  return withAction('exams.exam.publish', async () => {
    const ctx = await requirePermission('exams.exam.publish');
    const id = ExamId.parse(input);
    const exam = await publishResults(ctx, id);
    const t = await getTranslations('exams');
    const notified = await tell(ctx, await sectionRecipientIds(ctx, exam.sectionIds), {
      title: t('resultsNotice', { name: exam.name }),
      link: '/',
      dedupeKey: `exam-results:${id}`,
    });
    await audit(ctx, 'exams.exam.publish', { type: 'exam', id: new Types.ObjectId(id) }, {
      after: { status: 'results_published', papers: exam.papers, notified },
    });
    return { name: exam.name };
  });
}

export async function upsertGradingScheme(input: unknown) {
  return withAction('exams.gradingScheme.update', async () => {
    const ctx = await requirePermission('exams.gradingScheme.update');
    const data = GradingInput.parse(input);
    const scheme = await saveGradingScheme(ctx, data);
    await audit(ctx, data.id ? 'exams.gradingScheme.update' : 'exams.gradingScheme.create', { type: 'gradingScheme', id: scheme.id }, {
      after: { name: data.name, passPercent: data.passPercent, bands: data.bands.length, regraded: scheme.regraded },
    });
    return { name: scheme.name, isDefault: scheme.isDefault, regraded: scheme.regraded };
  });
}

export async function makeDefaultGradingScheme(input: unknown) {
  return withAction('exams.gradingScheme.update', async () => {
    const ctx = await requirePermission('exams.gradingScheme.update');
    const scheme = await setDefaultGradingScheme(ctx, GradingSchemeId.parse(input));
    await audit(ctx, 'exams.gradingScheme.default', { type: 'gradingScheme', id: scheme.id }, {
      after: { regraded: scheme.regraded },
    });
    return { name: scheme.name, regraded: scheme.regraded };
  });
}

export async function submitMarks(input: unknown) {
  return withAction('exams.mark.submit', async () => {
    const ctx = await requirePermission('exams.mark.update');
    const data = SubmitInput.parse(input);
    const paper = await submit(ctx, data);
    await audit(ctx, 'exams.mark.submit', { type: 'examSchedule', id: paper.id }, {
      after: { sectionId: data.sectionId, complete: paper.complete },
    });
    if (paper.complete) {
      const t = await getTranslations('exams.marks.submit');
      await tell(ctx, await staffWith(ctx, 'exams.mark.approve'), {
        title: t('readyTitle', { subject: paper.subject, className: paper.className }),
        link: `/exams/${paper.examId}`,
        // Per day, so a paper unlocked and sent again is announced again.
        dedupeKey: `marks-submitted:${String(paper.id)}:${new Date().toISOString().slice(0, 10)}`,
      });
    }
    return { section: paper.section, subject: paper.subject, complete: paper.complete };
  });
}

export async function publishExamTimetable(input: unknown) {
  return withAction('exams.exam.publishTimetable', async () => {
    const ctx = await requirePermission('exams.exam.publish');
    const exam = await publishTimetable(ctx, ExamId.parse(input));
    const t = await getTranslations('exams.timetable');
    const notified = await tell(ctx, await sectionRecipientIds(ctx, exam.sectionIds), {
      title: t('notice', { name: exam.name }),
      link: '/',
      dedupeKey: `exam-timetable:${String(exam.id)}:${exam.publishedAt.toISOString().slice(0, 16)}`,
    });
    await audit(ctx, 'exams.exam.publishTimetable', { type: 'exam', id: exam.id }, { after: { papers: exam.papers, notified } });
    return { name: exam.name, notified };
  });
}

export async function showRankOnReportCards(input: unknown) {
  return withAction('exams.gradingScheme.update', async () => {
    const ctx = await requirePermission('exams.gradingScheme.update');
    const { show } = await setRankShown(ctx, RankInput.parse(input));
    await audit(ctx, 'settings.school.update', { type: 'school', id: ctx.schoolId }, { after: { showRank: show } });
    return { show };
  });
}
