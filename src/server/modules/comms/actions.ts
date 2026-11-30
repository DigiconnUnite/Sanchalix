'use server';

import 'server-only';
import { AppError } from '@/lib/appError';
import { withAction } from '@/server/action';
import { audit } from '@/server/audit';
import { getContext, requirePermission } from '@/server/auth/context';
import { getTranslations } from 'next-intl/server';
import {
  type OfficeHours,
  OfficeHoursInput,
  SendMessage,
  sendMessage as send,
  setOfficeHours,
  StartThread,
  startThread as start,
} from './messages';
import { BookInput, bookSlot as book, cancelBooking, closePtm, createPtm, PtmId, PtmInput, SlotId } from './ptm';
import { AnnouncementInput, Audience, NotificationIds } from './schemas';
import { User } from '@/server/models/user';
import { tell } from '@/server/notify';
import { z } from 'zod';
import {
  acknowledgeAnnouncement as acknowledge,
  countRecipients,
  markRead,
  publishAnnouncement as publish,
  sectionRecipientIds,
} from './service';

const AnnouncementId = z.string().regex(/^[0-9a-f]{24}$/);

export async function previewAudience(input: unknown) {
  return withAction('comms.announcement.create', async () => {
    const ctx = await requirePermission('comms.announcement.create');
    return { recipients: await countRecipients(ctx, Audience.parse(input)) };
  });
}

export async function publishAnnouncement(input: unknown) {
  return withAction('comms.announcement.publish', async () => {
    const ctx = await requirePermission('comms.announcement.create');
    const data = AnnouncementInput.parse(input);
    const announcement = await publish(ctx, data);
    await audit(ctx, 'comms.announcement.publish', { type: 'announcement', id: announcement.id }, {
      after: {
        title: data.title,
        audience: data.audience.type,
        requiresAck: data.requiresAck,
        channels: data.channels,
        ...(data.emergency && { emergency: true }),
        recipients: announcement.recipients,
        ...(announcement.scheduled && { publishOn: data.publishOn }),
      },
    });
    return {
      id: String(announcement.id),
      title: announcement.title,
      recipients: announcement.recipients,
      scheduled: announcement.scheduled,
    };
  });
}

export async function acknowledgeAnnouncement(input: unknown) {
  return withAction('comms.announcement.acknowledge', async () => {
    const ctx = await requirePermission('comms.announcement.read');
    const announcement = await acknowledge(ctx, AnnouncementId.parse(input));
    await audit(ctx, 'comms.announcement.acknowledge', { type: 'announcement', id: announcement.id });
    return { acknowledged: true };
  });
}

export async function markNotificationsRead(input: unknown) {
  return withAction('comms.notification.update', async () => {
    const ctx = await getContext();
    if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    return markRead(ctx, NotificationIds.parse(input));
  });
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

async function autoReplyText() {
  const t = await getTranslations('comms.messages');
  return (teacher: string, hours: OfficeHours) =>
    t('autoReply', { teacher, days: hours.days.map((day) => DAY_NAMES[day]).join(', '), start: hours.start, end: hours.end });
}

export async function startThread(input: unknown) {
  return withAction('comms.message.create', async () => {
    const ctx = await requirePermission('comms.message.create');
    const data = StartThread.parse(input);
    const sent = await start(ctx, data, await autoReplyText());
    // Message text stays out of the audit log; it records that a conversation happened.
    await audit(ctx, 'comms.message.create', { type: 'thread', id: sent.threadId }, { after: { studentId: data.studentId } });
    return { threadId: String(sent.threadId), recipient: sent.recipient, notifyAt: sent.notifyAt?.toISOString() ?? null };
  });
}

export async function sendMessage(input: unknown) {
  return withAction('comms.message.create', async () => {
    const ctx = await requirePermission('comms.message.create');
    const sent = await send(ctx, SendMessage.parse(input), await autoReplyText());
    return { notifyAt: sent.notifyAt?.toISOString() ?? null, autoReplied: sent.autoReplied };
  });
}

export async function saveOfficeHours(input: unknown) {
  return withAction('comms.officeHours.update', async () => {
    const ctx = await requirePermission('comms.message.create');
    const hours = OfficeHoursInput.parse(input);
    const staff = await setOfficeHours(ctx, hours);
    await audit(ctx, 'hr.staff.officeHours', { type: 'staff', id: staff.id }, { after: { officeHours: hours } });
    return { saved: true };
  });
}

const meetingTime = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export async function createPtmEvent(input: unknown) {
  return withAction('comms.ptm.create', async () => {
    const ctx = await requirePermission('comms.ptm.manage');
    const data = PtmInput.parse(input);
    const event = await createPtm(ctx, data);
    const t = await getTranslations('comms.ptm');
    const notified = await tell(ctx, await sectionRecipientIds(ctx, event.sectionIds), {
      title: t('openNotice', { title: event.title }),
      link: `/ptm/${String(event.id)}`,
      dedupeKey: `ptm-open:${String(event.id)}`,
      category: 'announcements',
    });
    await audit(ctx, 'comms.ptm.create', { type: 'ptmEvent', id: event.id }, { after: { ...data, slots: event.slots, notified } });
    return { id: String(event.id), slots: event.slots, teachers: event.teachers };
  });
}

export async function bookPtmSlot(input: unknown) {
  return withAction('comms.ptm.book', async () => {
    const ctx = await requirePermission('comms.ptm.book');
    const booked = await book(ctx, BookInput.parse(input));
    await audit(ctx, 'comms.ptm.book', { type: 'ptmSlot', id: booked.id });
    const t = await getTranslations('comms.ptm');
    const teacher = await User.find({ status: 'active', staffId: booked.teacherId, roles: { $elemMatch: { schoolId: ctx.schoolId } } })
      .select('_id')
      .lean();
    await tell(ctx, teacher.map((user) => user._id), {
      title: t('bookedNotice', { name: ctx.name, time: meetingTime.format(booked.start) }),
      link: `/ptm/${String(booked.eventId)}`,
      dedupeKey: `ptm-booked:${String(booked.id)}:${String(ctx.userId)}`,
      category: 'announcements',
    });
    return { teacher: booked.teacher, start: booked.start.toISOString(), end: booked.end.toISOString(), venue: booked.venue };
  });
}

export async function cancelPtmBooking(input: unknown) {
  return withAction('comms.ptm.cancel', async () => {
    const ctx = await requirePermission('comms.ptm.book');
    const slot = await cancelBooking(ctx, SlotId.parse(input));
    await audit(ctx, 'comms.ptm.cancel', { type: 'ptmSlot', id: slot.id });
    return { cancelled: true };
  });
}

export async function closePtmEvent(input: unknown) {
  return withAction('comms.ptm.close', async () => {
    const ctx = await requirePermission('comms.ptm.manage');
    const event = await closePtm(ctx, PtmId.parse(input));
    await audit(ctx, 'comms.ptm.close', { type: 'ptmEvent', id: event.id });
    return { title: event.title };
  });
}
