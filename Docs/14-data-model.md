# 14 · Data Model

Every MongoDB collection in Sanchalix, with its fields, validation, indexes and relationships. Mongoose schemas in `src/server/models/*.ts` must match this document exactly. Change this document in the same PR as any schema change. Terms are defined in [22-glossary.md](22-glossary.md). Access rules are in [02-personas-and-roles.md](02-personas-and-roles.md#rbac-matrix).

## Conventions

| Rule | Detail |
|---|---|
| Collection names | Plural camelCase (`students`, `feeStructures`). Model names are singular PascalCase (`Student`). |
| IDs | `_id: ObjectId`. Human-readable codes (admission number, receipt number) are separate unique fields. |
| Tenancy | Every tenant-owned document has `schoolId: ObjectId` (required, indexed first in every compound index). Branch-scoped documents also have `branchId`. |
| Timestamps | `createdAt` and `updatedAt` (Mongoose `timestamps: true`) plus `createdBy` and `updatedBy: ObjectId<User>`. |
| Soft delete | `deletedAt: Date \| null`. The default query filter excludes deleted documents. Financial documents (`invoices`, `payments`) and `auditLogs` are never deleted. |
| Money | Integers in **minor units** (paise), with `currency` on the school (`INR`). Never floats. |
| Dates | Stored as UTC `Date`. Calendar dates (attendance date, due date) are stored as `YYYY-MM-DD` strings in the school's timezone, so a date never shifts across a timezone boundary. |
| Enums | String literal unions, validated by Mongoose `enum` and mirrored in Zod. |
| Localised text | User-visible content is stored as entered. UI strings live in message catalogues, not the DB. |
| PII | Fields marked 🔒 are encrypted at the field level (see [16-auth-and-security.md](16-auth-and-security.md#encryption)). |
| Validation | Zod at the boundary ([15-api-spec.md](15-api-spec.md)), Mongoose validators as the last line, and unique indexes for invariants. |

### Tenant plugin

`src/server/db/tenantPlugin.ts` is applied to every tenant-owned schema. It:

1. Adds `schoolId` (required, immutable).
2. On `find*`, `count*`, `update*`, `delete*` and `aggregate`, throws `TenantScopeError` if the query or pipeline does not include `schoolId`. This makes a cross-tenant leak impossible to write by accident.
3. Adds `deletedAt: null` to filters unless `{ withDeleted: true }` is passed.

Platform-level collections (`organizations`, `schools`, `users`, `sessions`, `platformAuditLogs`, `blogPosts`) are exempt and accessed only through `src/server/platform/*`.

## Entity relationship overview

```mermaid
erDiagram
  Organization ||--o{ School : owns
  School ||--o{ Branch : has
  School ||--o{ AcademicYear : defines
  AcademicYear ||--o{ Term : splits
  Branch ||--o{ Class : offers
  Class ||--o{ Section : divides
  Class }o--o{ Subject : teaches
  Section ||--o{ TimetableSlot : scheduled
  Staff ||--o{ TimetableSlot : teaches
  User ||--o| Staff : "is"
  User ||--o| Student : "is"
  User ||--o| Guardian : "is"
  Guardian }o--o{ Student : "guardian of"
  Admission ||--o| Student : "becomes"
  Student ||--o{ Enrollment : "enrolled via"
  Enrollment }o--|| Section : in
  Enrollment }o--|| AcademicYear : for
  Student ||--o{ AttendanceRecord : marked
  Exam ||--o{ ExamSchedule : contains
  ExamSchedule ||--o{ Mark : records
  Student ||--o{ Mark : scores
  Student ||--o{ ReportCard : receives
  Homework ||--o{ Submission : receives
  FeeStructure ||--o{ Invoice : generates
  Student ||--o{ Invoice : billed
  Invoice }o--o{ Payment : "settled by"
  Route ||--o{ Stop : has
  Vehicle ||--o{ Route : runs
  Student ||--o{ TransportAssignment : rides
  Book ||--o{ BookCopy : has
  BookCopy ||--o{ Loan : lent
  Staff ||--o{ LeaveRequest : requests
  PayrollRun ||--o{ Payslip : produces
```

## Platform collections

### organizations
| Field | Type | Rules |
|---|---|---|
| name | string | required, 2–120 chars |
| legalName | string | optional |
| gstin | string | optional, GSTIN regex |
| billingEmail | string | required, email |
| plan | `'starter' \| 'growth' \| 'enterprise'` | required |
| status | `'active' \| 'suspended'` | default `active` |

Indexes: `{ name: 1 }`.

### schools
| Field | Type | Rules |
|---|---|---|
| organizationId | ObjectId<Organization> | required |
| name | string | required |
| code | string | required, unique, `^[A-Z0-9]{3,8}$` (used in admission numbers, e.g. `VWN`) |
| board | `'CBSE' \| 'ICSE' \| 'STATE' \| 'IB' \| 'IGCSE' \| 'OTHER'` | required |
| affiliationNo | string | optional |
| address | Address | required |
| timezone | IANA string | default `Asia/Kolkata` |
| currency | ISO 4217 | default `INR` |
| locales | string[] | default `['en', 'hi']` |
| logoUrl | string | Storage key of the uploaded logo (`school/school/uuid.ext`), served at `/api/v1/settings/logo` |
| slug | string | optional, unique, `^[a-z0-9-]{3,30}$`, not a platform name (`www`, `app`, `api`…). The school's website address, `{slug}.sanchalix.app`. Set to the lower-cased `code` at creation unless that is a platform name ([ADR-030](23-decision-log.md#adr-030-a-public-website-for-every-school-from-predesigned-templates)) |
| slugHistory | string[] | addresses the website used before, so an old link forwards (a permanent redirect) to the current one; another school can't take one |
| customDomain | string | optional, unique, lower-case; the school's own domain for its website. It is served only once `customDomainVerifiedAt` is set |
| customDomainVerifiedAt | Date | set when the school's DNS shows a `_sanchalix.{domain}` TXT record equal to `sanchalix-verify={token}` (a hash of the school, the domain and the app secret); cleared when the domain changes |
| phone, email | string | optional; public contact details shown on the school's website |
| settings | SchoolSettings | see below |
| integrations | `{ razorpay?: { keyId, keySecret🔒, webhookSecret🔒 }, stripe?: {...🔒}, emailDomain?, allowedGoogleDomains: string[] }` | optional; the platform defaults apply when unset |
| status | `'onboarding' \| 'active' \| 'suspended'` | |

`SchoolSettings`: `attendanceMode: 'daily' | 'period' | 'both'`, `absenceAlertTime: 'HH:mm'` (default `09:30`; the time parents are texted about an absence), `leaveQuotas: { CL, SL, EL }` (days a year, defaults 12, 10 and 15), `attendanceEditWindow: 'same_day'`, `leaveCountsAsAbsent: boolean`, `transportWindows: { start: 'HH:mm', end: 'HH:mm' }[]` (when route notices may bypass quiet hours), `lateFeeRule: { graceDays, amountMinor, perDay }`, `quietHours: { start: 'HH:mm', end: 'HH:mm' }`, `shiftDueDates: boolean` (default false; a due date on a holiday or closed day moves to the next working day when invoices are issued), `weekStart: 0-6`, `workingDays: number[]`, `receiptPrefix`, `messagingStudentsEnabled: boolean`, `aiInsightsEnabled: boolean` (default false), `showRank: boolean` (default false; report cards show rank in section and percentile), `llmSummariesEnabled: boolean` (default false), `defaultGradingSchemeId`, `onboardingCompletedAt: Date` (set when the school admin finishes first-run setup; unset means the setup wizard still shows on the dashboard).

Indexes: `{ code: 1 } unique`, `{ organizationId: 1 }`, `{ slugHistory: 1 }`, `{ slug: 1 } unique` and `{ customDomain: 1 } unique` (both partial: only where the field is set).

### users
One login identity, which can hold several roles.

| Field | Type | Rules |
|---|---|---|
| name | string | required |
| email | string | lowercase, unique sparse |
| phone | string | E.164, unique sparse. At least one of email or phone is required. |
| passwordHash | string | argon2id, optional (OTP-only parents have none) |
| roles | `{ role: RoleKey, schoolId?, branchId?, scope: Scope }[]` | min 1 |
| staffId / studentId / guardianId | ObjectId | optional links |
| locale | string | default the school's first locale |
| visualMode | `'light' \| 'dark' \| 'system'` | default `system` |
| density | `'comfortable' \| 'compact'` | default `comfortable` |
| totp | `{ secret🔒, enabledAt, recoveryCodeHashes: string[] }` (SHA-256 of each unused recovery code) | required for `super_admin`, `school_admin`, `principal`, `accountant` |
| status | `'invited' \| 'active' \| 'locked' \| 'disabled'` | |
| lastLoginAt | Date | |
| failedLoginCount | number | lockout at 10; reset on a successful sign-in |
| lockedUntil | Date | set to now + 15 min at the 10th failed attempt; sign-in is refused until it passes |

`RoleKey = 'super_admin' | 'school_admin' | 'principal' | 'teacher' | 'student' | 'parent' | 'accountant' | 'librarian' | 'transport_manager'`
`Scope = 'platform' | 'school' | 'branch' | 'assigned' | 'route' | 'self' | 'ward'`

Indexes: `{ email: 1 } unique sparse`, `{ phone: 1 } unique sparse`, `{ 'roles.schoolId': 1, 'roles.role': 1 }`.

### sessions
Database sessions ([ADR-017](23-decision-log.md#adr-017-password-sign-in-writes-sessions-directly-without-authjs)): `sessionToken` (SHA-256 of the cookie token, unique), `userId`, `activeRole`, `activeSchoolId`, `expires` (the sliding idle expiry), `totpPending` (true between the password and the 2FA code; such a session grants no access and expires in 10 minutes), `ip`, `userAgent`, `viewAs: { schoolId, role, until, breakGlass, reason } | null` (only on a `super_admin` session: platform support viewing a school, [ADR-032](23-decision-log.md#adr-032-view-as-and-emergency-access-for-platform-support)). `createdAt` bounds the absolute lifetime. A TTL index on `expires`.

### flags
Feature flags ([20-devops-and-deployment.md](20-devops-and-deployment.md#cicd-pipeline)). `{ key, schoolId? , enabled, updatedBy }`. A document without `schoolId` is the platform default. A school-level document overrides it.
Indexes: `{ key: 1, schoolId: 1 } unique`.

### outboundMessages
`schoolId`, `channel: 'sms' | 'email'`, `to`, `template`, `subject?`, `body?` (kept only by the development provider), `status: 'sent' | 'failed' | 'skipped' | 'held'`, `provider`, `error?`, `dedupeKey?`, `sendAfter?` (set while `held`).
A text that is not urgent (anything but a sign-in code or an absence alert) sent during the school's quiet hours is `held` with its `body` kept, even in production, and the scheduled run sends it once `sendAfter` has passed. An absence alert is held until the school's `absenceAlertTime` on the day it is about (`sendAfter`) and carries `recheck: { studentId, date }`; when it comes due the register is read again and the text is `skipped` ("No longer marked absent") if the child is no longer absent.
Indexes: `{ schoolId: 1, createdAt: -1 }`, `{ schoolId: 1, dedupeKey: 1 } unique` where `dedupeKey` is a string, and a 30-day TTL on `createdAt`.

### rateLimits
`_id` (`{bucket}:{caller}:{window}`), `count`, `expiresAt`. A platform collection (no `schoolId`): one counter per caller and time window, used by `withinLimit` to cap sign-in, password reset, sign-in code and receipt-check requests. Indexes: a TTL on `expiresAt`.

### otpChallenges
`phone`, `codeHash` (HMAC-SHA-256 of phone and code, keyed with `AUTH_SECRET`), `attempts` (max 5), `sentAt`, `expiresAt` (5 min, TTL index), `purpose: 'login' | 'verify_phone'`. `users` also has `passwordReset: { tokenHash, expiresAt }` for the reset link.

## School structure

### branches
`schoolId`, `name`, `code` (unique per school), `address`, `phone`, `isDefault: boolean`.
Indexes: `{ schoolId: 1, code: 1 } unique`.

### academicYears
| Field | Type | Rules |
|---|---|---|
| schoolId | ObjectId | |
| label | string | `^\d{4}–\d{2}$`, e.g. `2026–27` |
| startDate / endDate | `YYYY-MM-DD` | end after start |
| status | `'planned' \| 'current' \| 'closed'` | exactly one `current` per school |
| terms | `{ _id, name, startDate, endDate }[]` | non-overlapping, within the year |

Indexes: `{ schoolId: 1, label: 1 } unique`, partial unique `{ schoolId: 1 }` where `status = 'current'`.

### classes
`schoolId`, `branchId`, `academicYearId`, `name` ("Class 7"), `order` (number, for promotion), `subjectIds: ObjectId[]`, `gradingSchemeId`.
Indexes: `{ schoolId: 1, branchId: 1, academicYearId: 1, order: 1 } unique`.

### sections
`schoolId`, `branchId`, `academicYearId`, `classId`, `name` ("B"), `displayName` ("7-B", derived), `classTeacherId: ObjectId<Staff>`, `capacity` (default 40), `room`.
Indexes: `{ schoolId: 1, classId: 1, name: 1 } unique`, `{ schoolId: 1, classTeacherId: 1 }`.

### subjects
`schoolId`, `name`, `code` (unique per school), `type: 'scholastic' | 'co_scholastic'`, `isOptional: boolean` (default false; the subject is taken only by students given it in `enrollments.optionalSubjectIds`), `curriculum: { classId, units: { title, topics: { title, periodsPlanned }[] }[] }[]`.

### lessonPlans
`schoolId`, `sectionId`, `subjectId`, `teacherId`, `date`, `topic`, `objectives: string[]`, `activities`, `resources: FileRef[]`, `status: 'draft' | 'submitted' | 'approved' | 'delivered'`, `principalComment`.
Indexes: `{ schoolId: 1, teacherId: 1, date: -1 }`.

### periodDefinitions
`schoolId`, `branchId`, `dayPattern: 'mon_fri' | 'mon_sat'`, `periods: { number, label, start: 'HH:mm', end: 'HH:mm', isBreak }[]`.

### timetableSlots
| Field | Type | Rules |
|---|---|---|
| schoolId, branchId, academicYearId | ObjectId | |
| sectionId | ObjectId | |
| day | 1–7 | |
| period | number | exists in the period definitions |
| subjectId | ObjectId | |
| teacherId | ObjectId<Staff> | |
| room | string | optional |
| status | `'draft' \| 'published'` | |

Indexes: `{ schoolId: 1, academicYearId: 1, sectionId: 1, day: 1, period: 1 } unique` (a section can't have two subjects at once), and `{ schoolId: 1, academicYearId: 1, teacherId: 1, day: 1, period: 1 } unique, partialFilter status='published'` (a teacher can't be in two places at once).

### substitutions
`schoolId`, `date`, `timetableSlotId`, `originalTeacherId`, `substituteTeacherId`, `reason`.
Indexes: `{ schoolId: 1, date: 1, substituteTeacherId: 1 }`.

## People

### students
| Field | Type | Rules |
|---|---|---|
| schoolId, branchId | ObjectId | |
| admissionNo | string | unique per school, `{SCHOOLCODE}-{YYYY}-{00000}` |
| firstName, lastName | string | required, 1–60 chars |
| dob | `YYYY-MM-DD` | required, age 2–25 |
| gender | `'female' \| 'male' \| 'other' \| 'undisclosed'` | |
| photoKey | string | S3 key |
| bloodGroup | enum | optional |
| aadhaarNo🔒 | string | optional; only the last 4 digits are displayed |
| medical🔒 | `{ allergies, conditions, notes }` | visible to `school_admin`, `principal` and the class teacher only |
| address | Address | |
| guardianIds | ObjectId<Guardian>[] | min 1 |
| primaryGuardianId | ObjectId | in `guardianIds` |
| siblingGroupId | ObjectId | for sibling discounts |
| category | `'general' \| 'obc' \| 'sc' \| 'st' \| 'ews' \| 'other'` | optional, for reports |
| status | `'active' \| 'transferred' \| 'alumni' \| 'withdrawn'` | |
| userId | ObjectId<User> | optional (students under 10 usually have no login) |
| currentEnrollmentId | ObjectId | denormalised, for fast lookups |
| documents | DocumentRef[] | see below |
| consents | `{ purpose: 'core' \| 'photos_public' \| 'ai_insights', noticeVersion, givenByGuardianId, phone, at, ip, withdrawnAt? }[]` | `core` is required before activation ([16-auth-and-security.md](16-auth-and-security.md#data-privacy-dpdp-act-2023)) |
| leftOn, leavingReason | | set on transfer or withdrawal |
| tcNo | string | serial number of the transfer certificate (`TC/2026/0001`, from `counters` per school and calendar year); set on transfer out |

`DocumentRef = { _id, type: 'birth_certificate' | 'transfer_certificate_prev' | 'aadhaar' | 'photo' | 'report_card_prev' | 'medical' | 'tc' | 'bonafide' | 'other', key, fileName, mime, size, verifiedBy?, verifiedAt? }`. Allowed MIME types are PDF, JPEG, PNG and WEBP, up to 5 MB each.

Indexes: `{ schoolId: 1, admissionNo: 1 } unique`, `{ schoolId: 1, status: 1, lastName: 1, _id: 1 }` (the student list: filter by status, cursor over `lastName, _id`), and a text index on `{ firstName, lastName, admissionNo }` for search.

### guardians
`schoolId`, `name`, `relation: 'mother' | 'father' | 'guardian' | 'other'`, `phone` (E.164, required), `email`, `occupation`, `address`, `studentIds: ObjectId[]`, `userId`, `pendingContactReview: boolean`, `notificationPrefs: { channel: 'in_app' | 'email' | 'sms' | 'push', category: NotificationCategory, enabled }[]`.
Indexes: `{ schoolId: 1, phone: 1 }`, `{ schoolId: 1, studentIds: 1 }`.

### staff
| Field | Type | Rules |
|---|---|---|
| schoolId, branchId | ObjectId | |
| employeeNo | string | unique per school |
| name, dob, gender, phone, email, address | | |
| designation | string | e.g. "TGT Mathematics" |
| department | string | |
| type | `'teaching' \| 'non_teaching'` | |
| joinedOn | `YYYY-MM-DD` | |
| subjectIds | ObjectId[] | for teachers |
| qualifications | `{ degree, institution, year? }[]`, at most 8 | Edited on the staff form, shown on the profile |
| bank🔒 | `{ accountNo, ifsc, name }` | |
| pan🔒 | string | |
| salary | `{ components: { code, name, type: 'earning' \| 'deduction', amountMinor, formula? }[], effectiveFrom }` | readable by `accountant`, `principal` and `school_admin` only |
| leaveBalances | `{ leaveTypeCode, year, balance }[]` | |
| status | `'active' \| 'on_leave' \| 'resigned' \| 'terminated'` | |
| userId | ObjectId | |

Indexes: `{ schoolId: 1, employeeNo: 1 } unique`, `{ schoolId: 1, status: 1 }`.

### admissions
| Field | Type | Rules |
|---|---|---|
| schoolId, branchId, academicYearId | | |
| applicationNo | string | unique per school, `APP-{YYYY}-{00000}` |
| status | `'enquiry' \| 'applied' \| 'documents_pending' \| 'assessment' \| 'offered' \| 'accepted' \| 'rejected' \| 'withdrawn'` | follows the state machine below |
| applicant | `{ firstName, lastName, dob, gender, previousSchool, classSought }` | |
| guardians | `{ name, relation, phone, email }[]` | min 1 |
| documents | DocumentRef[] | |
| requiredDocuments | string[] | copied from school settings |
| assessment | `{ date, score, remarks }` | optional |
| source | `'walk_in' \| 'website' \| 'referral' \| 'campaign'` | |
| studentId | ObjectId | set on acceptance |
| history | `{ at, by, from, to, note }[]` | |

State machine: `enquiry → applied → documents_pending ↔ assessment → offered → accepted`. Any state can go to `rejected` or `withdrawn`. Acceptance creates the `Student`, the `Guardian`s and an `Enrollment` in one transaction.

Indexes: `{ schoolId: 1, applicationNo: 1 } unique`, `{ schoolId: 1, academicYearId: 1, status: 1 }`.

### enrollments
`schoolId`, `branchId`, `studentId`, `academicYearId`, `classId`, `sectionId`, `rollNo`, `status: 'active' | 'promoted' | 'detained' | 'transferred' | 'completed'`, `optionalSubjectIds`.
Indexes: `{ schoolId: 1, studentId: 1, academicYearId: 1 } unique`, `{ schoolId: 1, sectionId: 1, rollNo: 1 } unique`.

## Attendance

### attendanceRecords
One document per section per date (per period, in period mode). The marks are embedded, which makes a whole class one write and one read.

| Field | Type | Rules |
|---|---|---|
| schoolId, branchId, academicYearId | | |
| sectionId | ObjectId | |
| date | `YYYY-MM-DD` | not a holiday, not in the future |
| mode | `'daily' \| 'period'` | |
| period | number | required when `mode = 'period'` |
| subjectId | ObjectId | period mode only |
| takenBy | ObjectId<Staff> | |
| entries | `{ studentId, status: AttendanceStatus, source: 'manual' \| 'qr' \| 'biometric' \| 'import', note?, at }[]` | one per enrolled student |
| submittedAt | Date | |
| editedAfterSubmit | boolean | shows an "Edited" badge; the change is logged in the audit log |
| idempotencyKey | string | the key of the last accepted submission; a request repeating it returns the stored result without writing |

`AttendanceStatus = 'present' | 'absent' | 'late' | 'half_day' | 'leave' | 'holiday'`

Indexes: `{ schoolId: 1, sectionId: 1, date: 1, mode: 1, period: 1 } unique`, `{ schoolId: 1, 'entries.studentId': 1, date: -1 }`.

### attendanceMonthly
A rollup maintained by the worker (nightly, and on every correction), so attendance % never needs a scan of the daily records.
`schoolId`, `academicYearId`, `studentId`, `sectionId`, `month: 'YYYY-MM'`, `workingDays`, `counts: { present, absent, late, half_day, leave }`, `percent` (formula in [22-glossary.md](22-glossary.md#attendance)).
Indexes: `{ schoolId: 1, studentId: 1, month: 1 } unique`, `{ schoolId: 1, sectionId: 1, month: 1 }`, `{ schoolId: 1, academicYearId: 1, percent: 1 }` (the low-attendance report).

### staffAttendance
`schoolId`, `branchId`, `staffId`, `date`, `checkIn`, `checkOut`, `status: 'present' | 'absent' | 'half_day' | 'leave' | 'holiday'`, `source: 'manual' | 'qr' | 'biometric'`, `deviceId`.
Indexes: `{ schoolId: 1, staffId: 1, date: 1 } unique`.

### attendanceDevices (v2)
`schoolId`, `branchId`, `name`, `type: 'biometric' | 'qr_kiosk' | 'gps'`, `apiKeyHash`, `lastSeenAt`, `mappings: { deviceUserId, personType: 'staff' | 'student', personId }[]`. See [21-notifications-and-integrations.md](21-notifications-and-integrations.md#biometric-and-qr-attendance).

## Examinations

### gradingSchemes
`schoolId`, `name` ("CBSE 9-point"), `bands: { min, max, grade, gradePoint, descriptor }[]` (contiguous 0–100, non-overlapping), `passPercent`.
Indexes: `{ schoolId: 1, name: 1 } unique`. The scheme in use is `School.settings.defaultGradingSchemeId`; `classes.gradingSchemeId` (a per-class override) is not read yet.

### exams
`schoolId`, `academicYearId`, `termId`, `name`, `type: 'unit_test' | 'term' | 'annual' | 'practical' | 'other'`, `weightage` (in the term result), `classIds`, `status: 'draft' | 'scheduled' | 'in_progress' | 'results_published'`, `timetablePublishedAt` (when the papers were last shown to families; null until then).

### examSchedules
`schoolId`, `examId`, `classId`, `subjectId`, `date`, `start`, `end`, `maxMarks`, `passMarks`, `components: { name: 'theory' | 'practical' | 'internal', maxMarks }[]`, `status: 'scheduled' | 'marks_open' | 'submitted' | 'locked'`, `submittedSectionIds` (sections whose marks were sent for review; the paper is `submitted` once every section with students is in, and unlocking clears it), `lockedBy`, `lockedAt`.
Indexes: `{ schoolId: 1, examId: 1, classId: 1, subjectId: 1 } unique`.

### marks
`schoolId`, `examScheduleId`, `studentId`, `sectionId`, `components: { name, marks }[]`, `total`, `isAbsent`, `grade` (derived), `enteredBy`, `updatedAt`.
Validation: each component is between 0 and its max, and `isAbsent` implies no marks.
Indexes: `{ schoolId: 1, examScheduleId: 1, studentId: 1 } unique`, `{ schoolId: 1, studentId: 1 }`.

### reportCards
`schoolId`, `studentId`, `academicYearId`, `termId?`, `sectionId` (the section the card was generated for), `examIds`, `snapshot` (the frozen subjects, marks, grades, attendance %, remarks and, when the school shows rank, `rank: { position, of, percentile }`), `classTeacherRemark`, `principalRemark`, `pdfKey`, `status: 'draft' | 'published' | 'withdrawn'`, `publishedAt`.
Indexes: `{ schoolId: 1, studentId: 1, academicYearId: 1, termId: 1 } unique`, `{ schoolId: 1, sectionId: 1 }`.

## Homework

### homework
`schoolId`, `sectionIds`, `subjectId`, `teacherId`, `title` (≤120), `instructions`, `attachments: FileRef[]`, `assignedOn`, `dueOn`, `graded: boolean`, `maxMarks?`, `allowLate: boolean`, `status: 'draft' | 'published' | 'closed'`.
Indexes: `{ schoolId: 1, sectionIds: 1, dueOn: -1 }`, `{ schoolId: 1, teacherId: 1, dueOn: -1 }`.

### submissions
`schoolId`, `homeworkId`, `studentId`, `sectionId` (the student's section when they handed it in), `text` (≤4,000), `attachments: FileRef[]` (up to 5, each ≤5 MB, the storage limit), `submittedAt`, `isLate`, `status: 'submitted' | 'returned' | 'evaluated'`, `evaluation: { marks?, feedback, evaluatedBy, evaluatedAt }`.
Indexes: `{ schoolId: 1, homeworkId: 1, studentId: 1 } unique`.

## Fees and finance

### feeHeads
`schoolId`, `name`, `code` (unique per school), `taxable: boolean`, `gstRate` (0, 5, 12 or 18), `refundable: boolean`, `discountable: boolean` (default false; discounts reduce only the heads with this on, usually tuition).
Indexes: `{ schoolId: 1, code: 1 } unique`.

### feeStructures
`schoolId`, `academicYearId`, `classIds`, `name`, `lines: { feeHeadId, amountMinor }[]`, `installments: { _id, label, dueDate, percent }[]` (the percents sum to 100), `status: 'draft' | 'approved' | 'active'`, `approvedBy`.
Indexes: `{ schoolId: 1, academicYearId: 1 }` (the structures list).

### discounts
`schoolId`, `name`, `kind: 'sibling' | 'staff_ward' | 'early_payment' | 'custom'`, `type: 'percent' | 'fixed'`, `value` (a percentage, or for `fixed` the amount off for the year in minor units), `active`, `status: 'pending' | 'approved' | 'rejected'`, `approvedBy`, and for `custom` the `studentId`, `academicYearId` and `reason`.

A school has at most one `sibling` and one `staff_ward` document (both `percent`). A `custom` discount belongs to one student for one year and starts `pending`. Which fee heads a discount reduces is decided by `feeHeads.discountable`, not stored on the discount.
Indexes: `{ schoolId: 1, kind: 1, status: 1 }`, `{ schoolId: 1, studentId: 1, academicYearId: 1 }`.

### scholarships
`schoolId`, `studentId`, `academicYearId`, `name`, `type: 'percent' | 'fixed'`, `value`, `feeHeadIds`, `status: 'nominated' | 'applied' | 'approved' | 'rejected'`, `nominatedBy`, `approvedBy`, `documents`.

### invoices
| Field | Type | Rules |
|---|---|---|
| schoolId, branchId, academicYearId | | |
| invoiceNo | string | unique per school, `INV/{YYYY-YY}/{000000}` |
| studentId | ObjectId | |
| feeStructureId, installmentId | ObjectId | both absent on an opening balance (an amount owed from before the school used the system); the unique index on `studentId, installmentId` then allows one per student |
| installmentLabel | string | copied from the installment at issue time, so lists don't need the structure |
| lines | `{ feeHeadId, description, amountMinor, taxMinor }[]` | |
| concessions | `{ source: 'discount' \| 'scholarship', refId, description, amountMinor }[]` | |
| lateFeeMinor | number | |
| totalMinor | number | = Σ lines + tax − concessions + late fee |
| paidMinor | number | |
| balanceMinor | number | derived, = total − paid |
| dueDate | `YYYY-MM-DD` | |
| status | `'draft' \| 'issued' \| 'partially_paid' \| 'paid' \| 'overdue' \| 'void'` | |

Indexes: `{ schoolId: 1, invoiceNo: 1 } unique`, `{ schoolId: 1, studentId: 1, status: 1 }`, `{ schoolId: 1, status: 1, dueDate: 1 }` (the dues report), `{ schoolId: 1, studentId: 1, installmentId: 1 } unique` (no double billing).

### payments
| Field | Type | Rules |
|---|---|---|
| schoolId, branchId | | |
| receiptNo | string | unique per school, gap-free per academic year, generated through the `counters` collection |
| studentId, payerGuardianId | | |
| allocations | `{ invoiceId, amountMinor }[]` | Σ allocations + `advanceMinor` = `amountMinor` |
| advanceMinor | number | default 0 |
| amountMinor | number | > 0 |
| method | `'cash' \| 'cheque' \| 'upi' \| 'card' \| 'netbanking' \| 'bank_transfer' \| 'online'` | |
| gateway | `{ provider: 'razorpay' \| 'stripe', orderId, paymentId, signatureVerified }` | online payments only |
| chequeNo, bankName | | cheque only |
| reference | string | the UPI, card or bank reference typed at the counter (≤ 40) |
| note | string | optional, ≤ 200 |
| status | `'pending' \| 'captured' \| 'failed' \| 'refunded' \| 'partially_refunded'` | |
| refunds | `{ amountMinor, reason, approvedBy, gatewayRefundId, at }[]` | |
| collectedBy | ObjectId<User> | |
| idempotencyKey | string | unique per school |

Receipts are immutable once `captured`. Nothing may change `amountMinor`, `allocations` or `receiptNo` after capture.
Indexes: `{ schoolId: 1, receiptNo: 1 } unique`, `{ schoolId: 1, idempotencyKey: 1 } unique`, `{ 'gateway.paymentId': 1 } unique sparse`, `{ schoolId: 1, createdAt: -1 }`.

Unallocated money (an online capture for invoices that were meanwhile paid at the counter) is kept as `advanceMinor` on the payment, and is shown to the accountant for allocation to the next invoice or a refund.

### paymentOrders
Gateway orders created at checkout, reused while pending so a retry never creates a second charge. `schoolId`, `provider` (`dev` until a gateway is connected), `orderId` (unique), `studentId`, `paymentId?`, `error?`, `invoiceIds` (sorted), `invoiceSetHash`, `amountMinor`, `guardianId`, `status: 'created' | 'paid' | 'expired' | 'failed'`, `expiresAt` (30 min).
Indexes: `{ orderId: 1 } unique`, `{ schoolId: 1, invoiceSetHash: 1, status: 1 }`.

### webhookEvents
Every verified inbound webhook, stored before processing ([21-notifications-and-integrations.md](21-notifications-and-integrations.md#webhooks-inbound)). `provider: 'razorpay' | 'stripe' | 'msg91' | 'ses'`, `eventId` (unique per provider), `type`, `payload`, `receivedAt`, `processedAt?`, `error?`, `attempts`.
Indexes: `{ provider: 1, eventId: 1 } unique`, `{ processedAt: 1 }` (partial, where unprocessed). A TTL of 180 days.

### counters
`{ _id: '{schoolId}:{kind}:{year}', seq }`, used with `findOneAndUpdate` + `$inc` for gap-free receipt, invoice, admission and application numbers.

## Communication

### announcements
`schoolId`, `kind: 'announcement' | 'notice'`, `title` (≤120), `body` (sanitised Markdown, ≤5,000), `attachments`, `audience: { type: 'school' | 'branch' | 'class' | 'section' | 'role', ids: ObjectId[], roles?: RoleKey[] }`, `channels: ('in_app' | 'email' | 'sms' | 'push')[]`, `requiresAck: boolean`, `isPublic: boolean` (default false; only an announcement for the whole school can be public, and it then appears on the school's website), `acks: { userId, at }[]`, `publishAt`, `expiresAt`, `status: 'draft' | 'scheduled' | 'published' | 'archived'`, `authorId`.
Indexes: `{ schoolId: 1, status: 1, publishAt: -1 }`, `{ schoolId: 1, 'audience.ids': 1 }`.

### websites
One per school. The school's public website ([ADR-030](23-decision-log.md#adr-030-a-public-website-for-every-school-from-predesigned-templates)): `schoolId`, `hero: { headline ≤120, subline ≤240 }`, `about` (plain text, ≤3,000), `sections: { about, programmes, facilities, notices, events, staff, testimonials, gallery, downloads, contact: boolean }` (all default true), `sectionOrder: SectionKey[]` (the order they appear; a section not listed follows in the default order), `programmes` and `facilities: { title ≤80, text ≤400 }[]` (up to 8 and 12), `testimonials: { quote ≤300, by ≤80 }[]` (up to 6), `pages: { slug, title ≤80, body ≤5,000 }[]` (up to 5 plain-text pages at `/p/{slug}`), `staffPhotos: { staffId, storageKey }[]` (a picture for a chosen teacher, shown only while that teacher is in `staffIds`), `applyClassIds: ObjectId<Class>[]` (classes taking applications; empty means all of the current year), `staffIds: ObjectId<Staff>[]` (the teachers shown; only active teaching staff of the school are kept), `admissionsOpen: boolean` (default false), `status: 'draft' | 'published'`.
Indexes: `{ schoolId: 1 } unique`.

### galleryItems
The photos on a school's website: `schoolId`, `storageKey` (`{schoolId}/{itemId}/{uuid}.{ext}`, JPEG, PNG or WebP), `caption` (≤120), `order` (lowest first; a photo with none sorts first, newest first, until the school moves one). At most 24 a school. Indexes: `{ schoolId: 1, createdAt: -1 }`.

### websiteDownloads
PDF files on a school's website: `schoolId`, `title` (≤80), `storageKey` (`{schoolId}/{id}/{uuid}.pdf`), `fileName` (cleaned, ≤100), `size`. At most 10 a school. Indexes: `{ schoolId: 1, createdAt: -1 }`.

### siteVisits
Page-view counts for a school's website, with nothing that identifies a visitor: `schoolId`, `day` (`YYYY-MM-DD` in the school's time zone), `kind: 'home' | 'apply' | 'page' | 'news'`, `count`, `expiresAt` (400 days). Indexes: `{ schoolId: 1, day: 1, kind: 1 } unique`, a TTL on `expiresAt`.

### threads and messages
`threads`: `schoolId`, `participantIds: ObjectId<User>[]` (2–10; as built always 2), `studentId` (required as built: every conversation is about a child), `subject`, `lastMessageAt`, `lastMessage` (≤140, for the inbox), `unreadBy: { userId, count }[]`, `autoReplyOn` (the day an office-hours auto-reply was last sent).
`messages`: `schoolId`, `threadId`, `senderId`, `body` (≤2,000), `attachments`, `sentAt`, `heldUntil?` (quiet hours), `auto` (an office-hours auto-reply), `idempotencyKey` (unique per school when set). As built there are no attachments and no `heldUntil`: the message is stored at once and only the push waits for quiet hours.
`staff.officeHours`: `{ days: 0–6[], start: 'HH:mm', end: 'HH:mm' }` or null.
Indexes: `{ schoolId: 1, participantIds: 1, lastMessageAt: -1 }`, `{ threadId: 1, sentAt: 1 }`.

### notifications
`schoolId`, `userId`, `category: NotificationCategory`, `title`, `body`, `link` (an app URL), `readAt`, `deliveries: { channel, status: 'queued' | 'sent' | 'failed' | 'skipped', providerId?, error?, at }[]`, `dedupeKey`.
`NotificationCategory = 'attendance' | 'fees' | 'exams' | 'homework' | 'announcements' | 'messages' | 'transport' | 'library' | 'approvals' | 'system'`
Indexes: `{ schoolId: 1, userId: 1, readAt: 1, createdAt: -1 }`, `{ dedupeKey: 1 } unique sparse`, a TTL on `createdAt` of 180 days.

### deviceTokens (Android push, ADR-031)
`token` (the FCM registration token, unique), `userId`, `activeSchoolId` (the school signed in to when it registered; the sweep reads a school's phones by it), `platform: 'android'`, `lastSeenAt`. Platform-level like `sessions`: a person's phone across their schools. Deleted on sign-out and when FCM reports the token gone.
Indexes: `{ token: 1 } unique`, `{ userId: 1 }`, `{ activeSchoolId: 1 }`. `notifications.deliveries` gains a `push` entry (`queued`, then `sent` or `failed`) once a notification is claimed for push.

### pushSubscriptions (web push, superseded by deviceTokens)
`userId`, `endpoint` (unique), `keys: { p256dh, auth }`, `userAgent`, `createdAt`, `lastSuccessAt`, `failures`. Removed after 3 consecutive `410 Gone` responses.
Indexes: `{ endpoint: 1 } unique`, `{ userId: 1 }`.

### ptmEvents and ptmSlots
`ptmEvents`: `schoolId`, `title`, `date`, `sectionIds`, `slotMinutes` (5–30), `start`, `end` ('HH:mm', one window for every teacher), `mode: 'in_person' | 'online'`, `venue` (a room, or the meeting link when online; one for the event, not per slot), `status: 'open' | 'closed'`.
`ptmSlots`: `schoolId`, `ptmEventId`, `teacherId` (Staff), `start`, `end` (instants in the school's time zone), `studentId?`, `bookedBy?` (the parent's User, in place of `bookedByGuardianId`), `reminded`.
Indexes: `{ schoolId: 1, ptmEventId: 1, teacherId: 1, start: 1 } unique`, a partial unique `{ schoolId: 1, ptmEventId: 1, studentId: 1, teacherId: 1 }` where `studentId` is set (one booking per child per teacher), and `{ schoolId: 1, start: 1, reminded: 1 }` for the reminder.
`announcements.emergency: boolean` (sent at once by text and push, even in quiet hours) and `notifications.urgent: boolean` (pushed at once with high priority).

## Operations

### books, bookCopies, loans
`books`: `schoolId`, `isbn`, `title`, `authors`, `publisher`, `year`, `subjects`, `shelf`, `coverKey`.
`bookCopies`: `schoolId`, `bookId`, `accessionNo` (unique per school, barcoded), `status: 'available' | 'on_loan' | 'lost' | 'damaged' | 'withdrawn'`.
`loans`: `schoolId`, `copyId`, `memberType: 'student' | 'staff'`, `memberId`, `issuedOn`, `dueOn`, `returnedOn`, `fineMinor`, `finePaid`.
Indexes: `{ schoolId: 1, accessionNo: 1 } unique`, `{ schoolId: 1, memberId: 1, returnedOn: 1 }`, `{ schoolId: 1, dueOn: 1, returnedOn: 1 }`, and a text index on `books.title` and `authors`.

### vehicles, routes, stops, transportAssignments
`vehicles`: `schoolId`, `registrationNo` (unique), `capacity`, `driver: { name, phone, licenseNo, licenseExpiry }`, `attendant`, `documents: { type: 'insurance' | 'fitness' | 'permit' | 'puc', expiresOn, key }[]`, `gpsDeviceId?`.
`routes`: `schoolId`, `name`, `vehicleId`, `shift: 'morning' | 'afternoon'`, `stopIds` (ordered).
`stops`: `schoolId`, `name`, `location: GeoJSON Point`, `pickupTime`, `dropTime`, `feeZone`.
`transportAssignments`: `schoolId`, `academicYearId`, `studentId`, `routeId`, `stopId`, `feeHeadId`, `startDate`, `endDate`.
`vehiclePings` (v2): a time-series collection with `{ vehicleId, at, location, speed }` and a 7-day TTL.
Indexes: `stops.location 2dsphere`, `{ schoolId: 1, academicYearId: 1, studentId: 1 } unique` on assignments, `{ schoolId: 1, routeId: 1 }`.

### hostels, rooms, hostelAllocations
`hostels`: `schoolId`, `name`, `gender`, `wardenStaffIds`.
`rooms`: `schoolId`, `hostelId`, `number`, `beds`.
`hostelAllocations`: `schoolId`, `academicYearId`, `studentId`, `roomId`, `bed`, `from`, `to`.
Indexes: `{ schoolId: 1, roomId: 1, bed: 1, to: 1 }`.

### inventoryItems, stockMovements
`inventoryItems`: `schoolId`, `branchId`, `sku`, `name`, `category`, `unit`, `reorderLevel`, `quantity` (derived and cached).
`stockMovements`: `schoolId`, `itemId`, `type: 'in' | 'out' | 'adjust'`, `quantity`, `reason`, `requestedBy`, `approvedBy`, `at`.

## Calendar

### events
`schoolId`, `branchId?`, `title`, `type: 'academic' | 'exam' | 'ptm' | 'sports' | 'cultural' | 'holiday' | 'other'`, `start`, `end`, `allDay`, `audience` (same shape as announcements), `isPublic: boolean` (default false; shows the title and dates on the school's website), `linked: { kind, id }?`.

### holidays
`schoolId`, `date`, `name`, `branchIds?` (default all).
Indexes: `{ schoolId: 1, date: 1 }`.

## HR

### leaveTypes
`schoolId`, `code` (`CL`, `SL`, `EL`, `LOP`), `name`, `annualQuota`, `carryForward`, `appliesTo: 'staff' | 'student'`.

### leaveRequests
`schoolId`, `requesterType: 'staff' | 'student'`, `requesterId`, `leaveTypeCode`, `from`, `to`, `halfDay`, `reason`, `attachmentKey`, `status: 'pending' | 'approved' | 'rejected' | 'cancelled'`, `approvals: { level, approverId, decision, comment, at }[]`.
Approval chain: staff → principal. Students → class teacher (the parent submits).
Indexes: `{ schoolId: 1, status: 1, from: 1 }`, `{ schoolId: 1, requesterId: 1, from: -1 }`.

### certificates
Bonafide and character certificates (the TC stays on `students.tcNo`). `schoolId`, `studentId`, `type: 'bonafide' | 'character'`, `certificateNo` (`BON/2026/0001`, `CHR/2026/0001`, from `counters` per school, kind and calendar year), `issuedOn` (`YYYY-MM-DD`, school time), `purpose` (bonafide, ≤120), `conduct` (character, ≤60), `snapshot: { name, admissionNo, dob, gender, guardians, classSection, academicYear }` (what was true when issued, so the paper never changes), `issuedBy`, `issuerName`. A bonafide certificate is only for a student whose status is `active`. The PDF is drawn on request with a QR code to `/verify/certificate/{schoolId}/{id}?s=` (an HMAC, like receipts).
Indexes: `{ schoolId: 1, certificateNo: 1 } unique`, `{ schoolId: 1, studentId: 1, createdAt: -1 }`, `{ schoolId: 1, createdAt: -1 }`.

### payrollRuns and payslips
`payrollRuns`: `schoolId`, `branchId`, `month: 'YYYY-MM'`, `status: 'computed' | 'approved' | 'paid'`, `totals: { staff, grossMinor, deductionsMinor, netMinor }`, `exceptions: { staffId, name, issue: 'noSalary' | 'noBank' }[]`, `approvedBy`, `approvedAt`, `paidBy`, `paidAt`.
`payslips`: `schoolId`, `payrollRunId`, `staffId`, `month`, `name`, `employeeNo`, `designation`, `workingDays` (days in the month), `lopDays`, `paidDays`, `earnings: { code, name, amountMinor }[]`, `deductions: { code, name, amountMinor }[]`, `grossMinor`, `deductionsMinor`, `netMinor`, `released` (true once the run is paid; only then does the member of staff see it). Name, number and designation are copied in so a payslip keeps what was true that month. The PDF is drawn on request, not stored.
Indexes: `{ schoolId: 1, branchId: 1, month: 1 } unique`, `{ schoolId: 1, staffId: 1, payrollRunId: 1 } unique`, `{ schoolId: 1, payrollRunId: 1 }`.

**Pay rules.** Salary is for every calendar day, so Sundays and holidays are paid. A day is unpaid when the staff register marks it absent (a half day is half unpaid), when it falls in approved `LOP` leave, or when it is before `joinedOn`; a day with nothing marked counts as worked. Each earning is paid for `paidDays / workingDays` of its monthly amount, rounded to the paisa; deductions are fixed monthly amounts and never take pay below zero. A run can be computed again, replacing its payslips, until it is approved.

### appraisals
`schoolId`, `staffId`, `cycle` ("2026–27"), `goals: { title, weight, selfRating, reviewerRating, comment }[]`, `status: 'goal_setting' | 'self_review' | 'manager_review' | 'closed'`, `reviewerId`.

## Platform operations

### auditLogs
Append-only. There is no update or delete permission for any role, and the app DB user has only `insert` and `find` on this collection.
`schoolId`, `actorId`, `actorRole`, `action` (a permission string, e.g. `fees.refund.approve`), `entity: { type, id }`, `before`, `after` (a changed-fields diff, with 🔒 fields redacted), `ip`, `userAgent`, `requestId`, `reason?`, `at`.
Indexes: `{ schoolId: 1, at: -1 }`, `{ schoolId: 1, 'entity.type': 1, 'entity.id': 1, at: -1 }`, `{ schoolId: 1, actorId: 1, at: -1 }`. Retention is 7 years (tiered to cold storage after 1 year).

### platformAuditLogs
Append-only record of what platform staff do: sign-ins, creating a school, switching one on or pausing it, giving a school admin a new password. It belongs to no school, so it has no `schoolId` (the school it concerns is `targetSchoolId`). `actorId`, `action`, `entity: { type, id }`, `targetSchoolId?`, `before`, `after`, `reason?`, `ip`, `userAgent`, `at`. Indexes: `{ at: -1 }`, `{ targetSchoolId: 1, at: -1 }`.

### blogPosts
The platform's own blog, shown on the public site. It belongs to no school, so it has no `schoolId`. `slug` (unique, the address `/blog/{slug}`), `title`, `summary`, `topic: 'fees' | 'attendance' | 'admissions' | 'exams' | 'gettingStarted' | 'timetable'`, `cover` (a fallback picture from `public/banners`), `coverImage` (an uploaded picture's address, optional), `publishedOn` (`YYYY-MM-DD`), `status: 'draft' | 'published'`, `content` (the post as sanitised HTML), `tags[]`, `seoTitle`, `seoDescription`, `keywords[]`, `jsonLd` (a JSON text, optional), `sections: { heading, paragraphs[] }[]` (posts written before the editor; read as `content` until their next save, which removes them), `createdBy`, `updatedBy`, `createdAt`, `updatedAt`. The public site shows only `published` posts whose `publishedOn` is today (India) or earlier. Index: `{ status: 1, publishedOn: -1 }`.

### importJobs
`schoolId`, `kind: 'students' | 'guardians' | 'staff' | 'fees_opening_balance' | 'marks' | 'books'`, `fileKey`, `status: 'uploaded' | 'validating' | 'validated' | 'importing' | 'done' | 'failed'`, `totalRows`, `validRows`, `errors: { row, field, message }[]` (the first 1,000; the rest go to an error file), `errorFileKey`, `dryRun`, `startedBy`.

### dataRequests
DPDP data principal requests. `schoolId`, `studentId`, `requestedBy` (a guardian's userId or the school_admin), `type: 'access' | 'correction' | 'erasure'`, `details`, `status: 'open' | 'in_progress' | 'completed' | 'rejected'`, `dueBy` (+30 days), `resolution`, `exportKey?`.
Indexes: `{ schoolId: 1, status: 1, dueBy: 1 }`.

### riskScores (v2)
`schoolId`, `studentId`, `academicYearId`, `computedOn`, `score` (0–100), `level: 'low' | 'medium' | 'high'`, `factors: { key: 'attendance' | 'marks_trend' | 'homework' | 'fees', value, weight, contribution, explanation }[]`, `summary?` (LLM text, when enabled), `acknowledgedBy?`, `acknowledgedAt?`, `followUp?: { assigneeId, note, dueOn, status: 'open' \| 'done' }`.
Indexes: `{ schoolId: 1, academicYearId: 1, level: 1, score: -1 }`, `{ schoolId: 1, studentId: 1, computedOn: -1 }`.

## Shared sub-schemas

- `Address = { line1, line2?, city, state, pincode (^\d{6}$ for IN), country }`
- `FileRef = { key, fileName, mime, size }` (the S3 key is tenant-prefixed: `{schoolId}/{module}/{uuid}`)
- `Money` fields always end in `Minor`.

## Data lifecycle

| Data | Retention | On student exit |
|---|---|---|
| Student profile, enrollments, report cards | Permanent (academic record) | Status changes to `transferred` or `alumni`, and the record is kept |
| Medical, Aadhaar 🔒 | Until exit + 1 year | Purged by a scheduled job |
| Attendance, homework submissions | 3 years after exit | Archived to S3, then deleted |
| Invoices, payments | 8 years (tax law) | Kept |
| Notifications | 180 days | TTL |
| Audit logs | 7 years | Kept |

Also see [16-auth-and-security.md](16-auth-and-security.md#data-privacy-dpdp-act-2023) and [19-performance-and-scalability.md](19-performance-and-scalability.md#indexing-rules).
