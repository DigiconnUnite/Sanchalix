import 'server-only';
import { Schema } from 'mongoose';
import { audit, defineTenantModel } from './shared';

const band = new Schema(
  {
    min: { type: Number, required: true, min: 0, max: 100 },
    max: { type: Number, required: true, min: 0, max: 100 },
    grade: { type: String, required: true, maxlength: 4 },
    gradePoint: { type: Number, min: 0, max: 10 },
    descriptor: { type: String, maxlength: 40 },
  },
  { _id: false },
);

const schema = new Schema(
  {
    name: { type: String, required: true, maxlength: 60 },
    bands: { type: [band], required: true },
    passPercent: { type: Number, required: true, min: 0, max: 100 },
    ...audit,
  },
  { timestamps: true },
);

schema.index({ schoolId: 1, name: 1 }, { unique: true });

export const GradingScheme = defineTenantModel('GradingScheme', schema, 'gradingSchemes');
