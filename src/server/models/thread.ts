import 'server-only';
import { Schema } from 'mongoose';
import { defineTenantModel } from './shared';

const ObjectId = Schema.Types.ObjectId;

const thread = new Schema(
  {
    participantIds: { type: [{ type: ObjectId, ref: 'User' }], required: true },
    // The child the conversation is about, so a teacher sees whose parent wrote and a parent's threads sort by child.
    studentId: { type: ObjectId, ref: 'Student', required: true },
    subject: { type: String, required: true, maxlength: 120 },
    lastMessageAt: { type: Date, required: true },
    lastMessage: { type: String, maxlength: 140 },
    unreadBy: [{ _id: false, userId: { type: ObjectId, ref: 'User' }, count: { type: Number, default: 0 } }],
    // The day an office-hours auto-reply was last sent, so the teacher's absence is explained once a day, not per message.
    autoReplyOn: String,
  },
  { timestamps: true },
);
thread.index({ schoolId: 1, participantIds: 1, lastMessageAt: -1 });

export const Thread = defineTenantModel('Thread', thread, 'threads');

const message = new Schema(
  {
    threadId: { type: ObjectId, ref: 'Thread', required: true },
    senderId: { type: ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, maxlength: 2000 },
    sentAt: { type: Date, required: true },
    // Written by the system on the teacher's behalf outside their office hours.
    auto: { type: Boolean, default: false },
    idempotencyKey: String,
  },
  { timestamps: true },
);
message.index({ threadId: 1, sentAt: 1 });
message.index({ schoolId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });

export const Message = defineTenantModel('Message', message, 'messages');
