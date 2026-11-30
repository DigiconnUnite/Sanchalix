import 'server-only';
import { Schema } from 'mongoose';
import { DATE_STR, defineTenantModel } from './shared';

const ObjectId = Schema.Types.ObjectId;

export const CERTIFICATE_TYPES = ['bonafide', 'character'] as const;

const schema = new Schema(
  {
    studentId: { type: ObjectId, ref: 'Student', required: true },
    type: { type: String, required: true, enum: CERTIFICATE_TYPES },
    certificateNo: { type: String, required: true },
    issuedOn: { type: String, required: true, match: DATE_STR },
    // Bonafide: what it is for (passport, bank account, scholarship). Character: the conduct written on it.
    purpose: { type: String, maxlength: 120 },
    conduct: { type: String, maxlength: 60 },
    // What was true on the day it was issued, so a later change to the record doesn't change a certificate on paper.
    snapshot: {
      _id: false,
      name: { type: String, required: true },
      admissionNo: { type: String, required: true },
      dob: String,
      gender: String,
      guardians: String,
      classSection: String,
      academicYear: String,
    },
    issuedBy: { type: ObjectId, ref: 'User', required: true },
    issuerName: String,
  },
  { timestamps: true },
);

schema.index({ schoolId: 1, certificateNo: 1 }, { unique: true });
schema.index({ schoolId: 1, studentId: 1, createdAt: -1 });
schema.index({ schoolId: 1, createdAt: -1 });

export const Certificate = defineTenantModel('Certificate', schema, 'certificates');
