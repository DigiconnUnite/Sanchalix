import 'server-only';
import { Schema } from 'mongoose';
import { audit, defineTenantModel } from './shared';

const ObjectId = Schema.Types.ObjectId;

const file = new Schema({
  key: { type: String, required: true },
  fileName: { type: String, required: true },
  mime: { type: String, required: true, enum: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] },
  size: { type: Number, required: true, max: 5 * 1024 * 1024 },
});

const schema = new Schema(
  {
    homeworkId: { type: ObjectId, ref: 'Homework', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    sectionId: { type: ObjectId, ref: 'Section', required: true },
    text: { type: String, default: '', maxlength: 4000 },
    attachments: { type: [file], default: [] },
    submittedAt: { type: Date, required: true },
    isLate: { type: Boolean, default: false },
    status: { type: String, enum: ['submitted', 'returned', 'evaluated'], default: 'submitted' },
    evaluation: {
      marks: Number,
      feedback: { type: String, maxlength: 1000 },
      evaluatedBy: { type: ObjectId, ref: 'User' },
      evaluatedAt: Date,
    },
    ...audit,
  },
  { timestamps: true },
);

schema.index({ schoolId: 1, homeworkId: 1, studentId: 1 }, { unique: true });

export const Submission = defineTenantModel('Submission', schema, 'submissions');
