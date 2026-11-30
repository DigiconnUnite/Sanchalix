import 'server-only';
import { Schema } from 'mongoose';
import { audit, DATE_STR, defineTenantModel } from './shared';

const ObjectId = Schema.Types.ObjectId;
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

const event = new Schema(
  {
    title: { type: String, required: true, maxlength: 120 },
    date: { type: String, required: true, match: DATE_STR },
    sectionIds: { type: [{ type: ObjectId, ref: 'Section' }], required: true },
    slotMinutes: { type: Number, required: true, min: 5, max: 30 },
    start: { type: String, required: true, match: HH_MM },
    end: { type: String, required: true, match: HH_MM },
    mode: { type: String, enum: ['in_person', 'online'], default: 'in_person' },
    // A room for an in-person meeting, or the meeting link for an online one.
    venue: { type: String, maxlength: 300, default: '' },
    status: { type: String, enum: ['open', 'closed'], default: 'open' },
    ...audit,
  },
  { timestamps: true },
);
event.index({ schoolId: 1, date: -1 });

export const PtmEvent = defineTenantModel('PtmEvent', event, 'ptmEvents');

const slot = new Schema(
  {
    ptmEventId: { type: ObjectId, ref: 'PtmEvent', required: true },
    teacherId: { type: ObjectId, ref: 'Staff', required: true },
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    studentId: { type: ObjectId, ref: 'Student', default: null },
    bookedBy: { type: ObjectId, ref: 'User', default: null },
    reminded: { type: Boolean, default: false },
  },
  { timestamps: true },
);
slot.index({ schoolId: 1, ptmEventId: 1, teacherId: 1, start: 1 }, { unique: true });
// One booking per child per teacher, so a family can't hold two of a teacher's slots.
slot.index(
  { schoolId: 1, ptmEventId: 1, studentId: 1, teacherId: 1 },
  { unique: true, partialFilterExpression: { studentId: { $type: 'objectId' } } },
);
slot.index({ schoolId: 1, start: 1, reminded: 1 });

export const PtmSlot = defineTenantModel('PtmSlot', slot, 'ptmSlots');
