import 'server-only';
import { Schema } from 'mongoose';
import { defineModel } from './shared';

// A phone that can receive push notifications (FCM). Not a tenant document: the token belongs to the phone and its
// person, who may work in several schools.
const schema = new Schema(
  {
    token: { type: String, required: true, maxlength: 4096 },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // The school the person was signed in to when the phone registered, for the scheduled sweep of that school.
    activeSchoolId: { type: Schema.Types.ObjectId, ref: 'School', required: true },
    platform: { type: String, enum: ['android'], default: 'android' },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

schema.index({ token: 1 }, { unique: true });
schema.index({ userId: 1 });
schema.index({ activeSchoolId: 1 });

export const DeviceToken = defineModel('DeviceToken', schema, 'deviceTokens');
