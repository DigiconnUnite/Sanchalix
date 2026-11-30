# 15 · API Specification

Every Server Action and Route Handler in Sanchalix: its permission, input, output and errors. Permission strings come from [02-personas-and-roles.md](02-personas-and-roles.md#permission-model). Shapes use the entities in [14-data-model.md](14-data-model.md). Enforcement is described in [16-auth-and-security.md](16-auth-and-security.md#authorization-rbac).

## Conventions

### When to use which
| Use | Mechanism | Location |
|---|---|---|
| Mutations from the Sanchalix UI | **Server Action** | `src/server/modules/{module}/actions.ts` |
| Reads for pages | **Server-side query functions** called by RSC (not HTTP) | `src/server/modules/{module}/queries.ts` |
| Client-side reads (autosuggest, polling, infinite lists) | **Route Handler** `GET /api/v1/...` | `src/app/api/v1/...` |
| Webhooks, file exports, PWA sync, device ingestion, public verification | **Route Handler** | `src/app/api/...` |

### Server Action contract
```ts
type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string; fieldErrors?: Record<string, string>; requestId: string } };
```
Every action: `getContext()` → `requirePermission(perm, resource?)` → `schema.parse(input)` → service → audit → `updateTag`/`revalidatePath` → `ActionResult`. Actions never throw to the client; unexpected errors become `INTERNAL`.

### REST contract (`/api/v1`)
- JSON only; `Content-Type: application/json; charset=utf-8`.
- Auth: session cookie (browser), `Authorization: Bearer <session token>` (the Android app, [ADR-031](23-decision-log.md#adr-031-a-react-native-android-app-instead-of-the-pwa)), or `Authorization: Bearer <device key>` (attendance devices only, v2). A bearer session token is the same `sessions` record a cookie holds, so every route accepts either.
- Success: `200 { data, nextCursor? }`, `201 { data }` for creates.
- Error: `{ error: { code, message, fieldErrors?, requestId } }` with the HTTP status below.
- Lists that feed a `DataTable` read three query parameters from the page URL: `cursor`, `pageSize` (10, 25, 50 or 100; 25 when missing or invalid) and `q` (up to 80 characters; every word must appear in at least one searched field, case-insensitive, matched on the server across all pages). Searched fields: students by name and admission number; invoices and payments by student name, admission number and document number; dues likewise; staff by name, employee number, designation and phone; admissions by application number and applicant name; homework by title and instructions; leave by staff name, reason and type; users by name and email; blog posts by title and slug; schools by name, code and city; the platform audit log by action and reason. Collections that are small and fully loaded (sections, subjects, holidays, fee heads, exams, registers and entry grids) are searched and paged in the browser instead.
- Pagination: cursor-based: `?cursor=<opaque>&limit=25` (max 100). The response has `nextCursor: string | null` ([19-performance-and-scalability.md](19-performance-and-scalability.md#pagination)).
- Idempotency: `Idempotency-Key` header required on POSTs that create money or messages. The key is stored for 24 h.
- Versioning: the `/api/v1` path; breaking changes go in `/v2`.

### Error codes
| Code | HTTP | Meaning | UI treatment |
|---|---|---|---|
| `VALIDATION` | 400 | Zod failure; `fieldErrors` set | Field errors + form summary |
| `UNAUTHENTICATED` | 401 | No or expired session | Redirect to sign in, draft kept |
| `FORBIDDEN` | 403 | Missing permission or out of scope | 403 state |
| `NOT_FOUND` | 404 | Not found in this tenant (a cross-tenant ID also returns 404, never 403) | 404 state |
| `CONFLICT` | 409 | Unique violation, stale version, slot taken, clash | Specific message |
| `BUSINESS_RULE` | 422 | A domain rule broke (leave balance, marks locked, receipt immutable) | Specific message from `message` |
| `RATE_LIMITED` | 429 | Too many requests; `Retry-After` header | "Try again in N minutes" |
| `PAYMENT_FAILED` | 402 | Gateway declined | Payment error copy |
| `INTERNAL` | 500 | Unexpected; logged with `requestId` | Generic error + reference |
| `UNAVAILABLE` | 503 | A dependency is down (gateway, SMS) | Retry message |

Messages are i18n keys resolved on the server into the user's locale ([12-content-and-microcopy.md](12-content-and-microcopy.md#error-messages)).

### Common types
```ts
type Id = string;                // ObjectId hex
type DateStr = `${number}-${number}-${number}`;   // YYYY-MM-DD
type Money = { amountMinor: number; currency: 'INR' | string };
type Page<T> = { data: T[]; nextCursor: string | null };
```

---

## 1. Auth and session

**Messaging and account recovery, built on 2026-10-06.** No SMS or email provider is connected yet. `sendMessages` (`src/server/messaging/send.ts`) has one provider, `dev`, which records each message in `outboundMessages` instead of delivering it; `/outbox` (`messaging.outbox.read`, school admin) lists them so a code or link can be read while testing. In production the `dev` provider keeps no message body and marks the message `skipped`. Real providers plug in at that one function.
- `requestPasswordReset({ email })` always answers the same way. For an active account it stores the SHA-256 of a random token for 30 minutes and emails `/reset-password?token=…`. `resetPassword({ token, next, confirm })` consumes the token atomically, sets the password, clears any lockout and deletes the user's sessions. Pages: `/forgot-password`, `/reset-password`.
- `requestOtpCode({ phone })` and `signInWithOtp({ phone, code })` (`/signin/otp`) are for the `parent` and `student` roles only. The 6-digit code is stored as an HMAC keyed with `AUTH_SECRET`, lasts 5 minutes, allows 5 attempts (counted atomically) and one new code per minute; a number without an account gets the same answer and no message. A parent's account gets the guardian's phone when it is created.
- **Google sign-in for staff** (`GET /api/auth/google`, `GET /api/auth/google/callback`) is on only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set; the button appears with it. It is the authorization-code flow with `state`, `nonce` and PKCE held in a 10-minute httpOnly cookie. The ID token's `iss`, `aud`, `nonce`, `exp` and `email_verified` are checked. The address must belong to an active staff account (never `parent` or `student`), and to one of the school's `allowedGoogleDomains` when that list is set. Two-step verification still applies. **Not yet run against Google**: there are no keys.
- **Role switcher:** `switchRole(role)` works for a role the user holds in the current school. The session is replaced; moving to a role that needs two-step verification asks for the code again. The user menu lists the other roles. A second role is given from `/users` with `addUserRole`. A person who holds roles in more than one school sees "Switch to {school}" for each other school that is not suspended; `switchSchool(schoolId)` replaces the session with one for that school and the first role they hold there (two-step verification is asked again where that role needs it) and is audited in the new school as `auth.school.switch`. Nothing is shared between the schools.
- **Sessions:** `/profile` lists the devices signed in to the account (browser and system, IP address, sign-in time) and marks the current one. `signOutOtherSessions()` deletes every session of the user except the current one, returns `{ count }` and is audited as `auth.session.signOutOthers`. `signOutSession(id)` ends one other session of your own; the current one is left to Sign out.
- **Invitations:** `createUser` also emails the new user a link to choose their password (the reset link with a 72-hour life, template `invite`). The temporary password is still shown once to the admin.
- The breached-password check is built: `changePassword` and `resetPassword` refuse a password found in the Have I Been Pwned range list (`VALIDATION`, `auth.password.breached`). Only the first five characters of the password's SHA-1 leave the server, and a network failure lets the password through.

**Built on 2026-10-05:** `changePassword({ current, next, confirm })` checks the current password, requires at least 10 characters, stores an argon2id hash, deletes every other session of the user and is audited as `auth.password.change`. `setDensity('comfortable' | 'compact')` saves `User.density` and the `vw.density` cookie. Both need only a signed-in user. The screen is `/profile`.

| Name | Type | Permission | Input | Output | Errors |
|---|---|---|---|---|---|
| `signInWithPassword` | Action | public | `FormData { email, password }` | The session cookie. The sign-in page then re-renders and redirects to its `?next=` (same-site paths only) or the dashboard | `VALIDATION`, `UNAUTHENTICATED` (the same message for a wrong password, an unknown email and a disabled user), `RATE_LIMITED` (locked) |
| `signOut` | Action | self | — | `{}` (deletes the session and the cookie) | — |
| `setVisualMode` | Action | self | `'light' \| 'dark' \| 'system'` | `{}` (saves `User.visualMode` and the `vw.mode` cookie mirror) | `VALIDATION`, `UNAUTHENTICATED` |
| `POST /api/auth/*` | Route (Auth.js) | public | Google OAuth | Session cookie | `UNAUTHENTICATED`, `RATE_LIMITED` |
| `requestOtp` | Action | public | `{ phone: string }` | `{ resendInSeconds: 30 }` (always the same, no enumeration) | `RATE_LIMITED` |
| `verifyOtp` | Action | public | `{ phone, code: string(6) }` | `{ redirectTo }` | `VALIDATION`, `RATE_LIMITED` |
| `confirmTotp` | Action | a session waiting for 2FA | `code` (6 digits) | `{ recoveryCodes: string[10] }`; turns 2FA on. The QR code and key are rendered by `/signin/2fa`, which reuses an unconfirmed secret | `VALIDATION`, `RATE_LIMITED` |
| `completeTotpSetup` | Action | a session waiting for 2FA, with 2FA on | — | A new full session cookie (called once the user has saved the recovery codes) | `FORBIDDEN` |
| `verifyTotp` | Action | a session waiting for 2FA | `FormData { code }` (a 6-digit code or a recovery code) | A new full session cookie; `/signin/2fa` then redirects to `?next=` | `UNAUTHENTICATED`, `RATE_LIMITED` |
| `switchRole` | Action | self | `{ role: RoleKey, schoolId: Id }` | `{ redirectTo }` | `FORBIDDEN` |
| `revokeSession` | Action | self | `{ sessionId }` | `{}` | `NOT_FOUND` |
| `inviteUser` | Action | `users.user.create` | `{ name, email?, phone?, role, scope, branchId? }` | `{ userId }` | `CONFLICT` (exists) |
| `updateRoles` | Action | `users.user.update` | `{ userId, roles: RoleAssignment[] }` | `{}` | `BUSINESS_RULE` (can't remove the last school_admin) |

## 2. Students and admissions

**Built on 2026-10-05:**
- `updateStudent({ id, version, firstName, lastName, dob, gender, bloodGroup?, address })` needs `sis.student.update`. `version` is the record's `updatedAt` when the form opened; a newer save gives `CONFLICT`. Section, roll number and guardians are not editable yet.
- `withdrawStudent({ id, reason })` needs `sis.student.update`, works only on an `active` student, sets `status: 'withdrawn'`, `leftOn` and `leavingReason`, and closes the enrollment as `transferred`, in one transaction.
- `transferOutStudent({ id, reason })` needs `sis.certificate.create` (school admin, principal). It does the same with `status: 'transferred'` and gives the student a `tcNo` from `counters` inside the transaction, returning `{ name, tcNo }`; audited as `sis.student.transferOut`. With any unpaid invoice it is `BUSINESS_RULE` unless the role has `sis.certificate.approve` (principal), which stands in for the approval step of US-2.4: there is no request-and-approve flow. The certificate is the page `/students/{id}/transfer-certificate`, printed with the browser. The certificate is also a PDF with a QR code: `GET /api/v1/students/{id}/transfer-certificate` (`sis.certificate.create`, audited as `sis.certificate.download`). The QR opens the public check page `/verify/tc/{schoolId}/{studentId}?s={signature}`, signed with `AUTH_SECRET` and rate limited, which shows the school, certificate number, student name and date of leaving, and nothing else about the child. Not built: bonafide certificates, and parents requesting a certificate.
- The student profile has **Attendance** (last 60 days; needs `attendance.record.read`) and **Fees** (invoices, receipts and balance due; needs `fees.invoice.read`) tabs.
- `updateGuardian({ studentId, guardianId, name, relation, phone, email? })` needs `sis.student.update`. The guardian must belong to that student; a phone already used by another guardian of the school gives `CONFLICT`; a linked parent account's phone follows the change.
- `transferStudent({ id, sectionId })` needs `sis.student.update`: moves an active student to another section of the same academic year and gives the section's next roll number, in one transaction. Attendance already taken stays with the old section.
- Admissions (`sis.admission.read` to view, `sis.admission.update` to change): `createAdmission(...)` issues `APP-{YYYY}-{00000}` from `counters` (unique, not gap-free) at stage `enquiry`; `moveAdmission({ id, to, note? })` follows the state machine in the data model and gives `BUSINESS_RULE` for a skipped or repeated move; `acceptAdmission({ id, sectionId, address })` works only from `offered`, needs a section of the class sought, and creates the student, guardian and enrollment and closes the application in one transaction. Documents, the assessment score and the online form are not built.
- Admission documents: a new application copies the required list (birth certificate and photo, one fixed list for now) into `requiredDocuments`. `POST /api/v1/admissions/{id}/documents` and `GET /api/v1/admissions/{id}/documents/{documentId}` work like the student routes (`sis.admission.update` to upload, `sis.document.read` to download, same file checks and audit). `verifyAdmissionDocument` and `deleteAdmissionDocument` take `{ admissionId, documentId }`. `acceptAdmission` is `BUSINESS_RULE` while a required type has no verified file, and on success moves the documents to the new student. Applications created before this have no required list and are not held back.
- `importStudents({ csv, dryRun })` needs `sis.student.import`. The header row must match the template. Every row is validated with the Add student rules; any error means nothing is written and the errors come back as `{ row, field, message }` (the first 100). A clean file is written in one transaction. It runs in the request and is capped at 500 rows; `importJobs`, the worker and the error file are not built.

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `GET /api/v1/students/search?q=` | Route | `sis.student.read` | `q` (≥ 2 chars), `limit≤10` | `{ data: { id, name, admissionNo, classSection, photoUrl, guardianName }[] }` |
| `GET /api/v1/students?filter=&sort=&cursor=` | Route | `sis.student.read` (scope-filtered) | PropertyFilter query | `Page<StudentRow>` |
| `createStudent` | Action | `sis.student.create` | `StudentInput` (below) | `{ id, admissionNo, name }`. One transaction: the admission number from `counters`, guardians linked by phone or created, the enrollment with the next roll number. Audited. `NOT_FOUND` for a section outside the tenant, `CONFLICT` on a concurrent roll-number clash |
| `updateStudent` | Action | `sis.student.update` | `{ id, version, patch: Partial<StudentInput> }` | `{ version }` · `CONFLICT` if stale |
| `uploadDocument` | Action | `sis.document.create` | `{ studentId, type, fileKey }` (after a presigned PUT) | `{ documentId }` |
| `verifyDocument` | Action | `sis.document.update` | `{ studentId, documentId }` | `{}` |
| `revealSensitive` | Action | `sis.student.read` + role ∈ {school_admin, principal, class teacher} | `{ studentId, field: 'aadhaarNo' \| 'medical' }` | `{ value }` (audited as a sensitive read) |
| `createAdmission` | Action | `sis.admission.create` | `AdmissionInput` | `{ id, applicationNo }` |
| `POST /api/v1/public/apply/{schoolCode}` | Route | public, rate-limited, CAPTCHA-free (honeypot + rate limit) | `AdmissionInput` | `201 { applicationNo, resumeToken }` |
| `transitionAdmission` | Action | `sis.admission.update` (`approve` for `offered` if the setting requires it) | `{ id, to: AdmissionStatus, note? }` | `{ status }` · `BUSINESS_RULE` for an invalid transition |
| `acceptAdmission` | Action | `sis.admission.approve` | `{ id, sectionId, feeStructureId }` | `{ studentId, admissionNo, enrollmentId, invoiceIds }` (one transaction) |
| `transferSection` | Action | `sis.enrollment.update` | `{ studentId, toSectionId, effectiveDate }` | `{}` |
| `promoteStudents` | Action | `sis.enrollment.update` | `{ fromAcademicYearId, toAcademicYearId, decisions: { studentId, action: 'promote' \| 'detain' \| 'graduate' \| 'leave', toSectionId?, reason? }[] }` | `{ promoted, detained, graduated }` |
| `transferOut` | Action | `sis.student.update` + `sis.certificate.approve` (principal) | `{ studentId, leavingDate, reason, duesOverrideReason? }` | `{ tcDocumentId }` · `BUSINESS_RULE` for dues without an override |
| `issueCertificate` | Action | `sis.certificate.create` | `{ studentId, type: 'bonafide' \| 'character', purpose (bonafide, 3–120), conduct (character, 2–60) }` | `{ id, certificateNo }`; `BUSINESS_RULE` for a bonafide certificate of a student who has left; audited as `sis.certificate.create` |
| `GET /api/v1/certificates/{id}/pdf` | Route | office staff who can see the student, or the student and their parents | — | A4 PDF with a QR code; anything else `404` |
| `GET /api/v1/students/id-cards?sectionId=` or `?studentId=` | Route | `sis.student.read` (within scope) | — | PDF of CR80 cards, 8 per A4, in roll order, current students only (up to 400); each card has the photo (JPEG or PNG) or initials, and a QR code of the admission number |
| `startViewAs` / `endViewAs` | Action | `platform.school.viewAs` (super_admin) | `{ schoolId, role: 'school_admin' \| 'principal' \| 'accountant', breakGlass, reason (10–300) }` / — | `{ name }` / `{ ended }`; see ADR-032 |

```ts
const StudentInput = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60).default(''),
  dob: DateStr,
  gender: z.enum(['female', 'male', 'other', 'undisclosed']),
  branchId: Id,
  sectionId: Id,
  guardians: z.array(z.object({
    id: Id.optional(),
    name: z.string().min(1).max(120),
    relation: z.enum(['mother', 'father', 'guardian', 'other']),
    phone: PhoneIN,
    email: z.string().email().optional(),
  })).min(1).max(4),
  primaryGuardianIndex: z.number().int().min(0),
  address: Address,
  bloodGroup: BloodGroup.optional(),
  aadhaarNo: z.string().regex(/^\d{12}$/).optional(),
  category: StudentCategory.optional(),
});
```
**Built so far:** `branchId` is taken from the section rather than the input; `phone` is entered as 10 digits and stored as E.164; `aadhaarNo` and `category` are not accepted yet (Aadhaar waits for field-level encryption); the form sends one guardian.

## 3. Staff and HR

**Staff attendance, built on 2026-10-05:** `submitStaffAttendance({ date, entries: { staffId, status }[] })` needs `hr.attendance.update` (school admin); reading needs `hr.attendance.read` (school admin, principal). One record per staff member per day, upserted, so saving again changes the marks. Refused on a future date, a holiday or a non-working day, and for anyone outside the school's active staff. On an unsaved day, staff with approved leave covering it start as `leave` (or `half_day`). `/staff/attendance?date=`. The monthly register is `/staff/attendance/register?month=YYYY-MM` (`hr.attendance.read`): a row per staff member and a column per day, a half day counting as half present, with `GET /api/v1/staff-attendance/register?month=&format=csv|xlsx` as an audited export. Self check-in by QR is described below. Not built: check-out times.

**Leave, built on 2026-10-05:** `applyLeave({ leaveTypeCode, from, to, halfDay?, reason })` needs `hr.leave.create` and a staff record; overlapping pending or approved requests give `BUSINESS_RULE`. Leave types are the fixed codes `CL` (12 days a year), `SL` (10), `EL` (15) and `LOP` (no limit); the allowances are the school's `settings.leaveQuotas` (defaults 12, 10 and 15), set by `updateLeaveQuotas({ CL, SL, EL })` (`settings.school.update`, Settings → Leave, whole days 0 to 366, audited as `settings.leaveQuotas.update`). A new allowance applies from now; leave already taken is kept, so a balance can go negative. A balance is computed, not stored: allowance minus the approved and pending days of the current academic year. A request for more than is left gives `BUSINESS_RULE`. `/leave` shows the balances to staff. `decideLeave({ id, decision, comment? })` needs `hr.leave.approve` (principal and school admin), works once on a pending request and never on the approver's own. `cancelLeave(id)` withdraws the requester's own pending request. `/leave` lists own requests for staff and all staff requests for approvers (`hr.leave.read`), filtered by status in the URL. Not built: attachments, substitutions, a notification to the requester, student leave.

**Built on 2026-10-05:** `updateStaff({ id, name, designation, department?, type, phone, email?, joinedOn, status })` needs `hr.staff.update` and is audited. It is last-write-wins (no version check). The screen is `/staff/[id]/edit`, opened from the name in the staff table.

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `createStaff` / `updateStaff` | Action | `hr.staff.create/update` | `StaffInput` | `{ id, employeeNo }` |
| | | | **Built so far:** `createStaff({ name, designation, department?, type, phone, email?, joinedOn })` returns `{ name, employeeNo }`; the employee number (`EMP-0001`) comes from `counters` and is unique per school but not gap-free. `/staff` lists staff by name with cursor pagination. `assignClassTeacher({ sectionId, staffId \| null })` needs `academics.class.create`, accepts only active teaching staff of the same school and is audited; it decides who may take that section's daily attendance. `/staff/{id}` is the staff profile, read through `getStaffProfile` with `hr.staff.read`: the record, whether they have a sign-in, the sections they are class teacher of, the subjects and sections they teach this year with periods a week, and their leave balances. `bank`, `pan` and `salary` are never read. `createStaff` and `updateStaff` take `qualifications: { degree, institution?, year? }[]` (up to 8), shown on the profile. Not built: staff documents, user accounts for staff, staff attendance, leave, payroll | |
| `checkIn` | Action | `hr.attendance.create` (self) | `{ method: 'manual' \| 'qr', qrToken? }` | `{ checkIn }` · `BUSINESS_RULE` if already checked in |
| `applyLeave` | Action | `hr.leave.create` (self) | `{ leaveTypeCode, from, to, halfDay?, reason, attachmentKey? }` | `{ id, status: 'pending' }` · `BUSINESS_RULE` for insufficient balance |
| `decideLeave` | Action | `hr.leave.approve` | `{ id, decision: 'approved' \| 'rejected', comment?, substitutions?: { timetableSlotId, date, substituteTeacherId }[] }` | `{}` |
| `GET /api/v1/timetable/free-teachers?date=&period=` | Route | `academics.timetable.read` | — | `{ data: { teacherId, name, sameSubject: boolean }[] }` |
| `saveSalary` | Action | `hr.payroll.create` | `{ id, effectiveFrom, components: { name, type: 'earning' | 'deduction', amount (rupees) }[] (1 earning or more, up to 20, names unique), bank: { name, accountNo (9–18 digits or ''), ifsc (or '') } }` | `{ saved }`; the audit log records counts, not amounts or account numbers |
| `computePayroll` | Action | `hr.payroll.create` | `'YYYY-MM'` (this month or earlier; the branch is the user's, else the school's default) | `{ id, month, staff, exceptions }`; runs in the request. `BUSINESS_RULE` for a future month or a run already approved |
| `approvePayroll` / `markPayrollPaid` | Action | `hr.payroll.approve` / `hr.payroll.publish` | `payrollRunId` | `{ month }`; `BUSINESS_RULE` unless the run is `computed` / `approved`. Paid releases the payslips to staff |
| `GET /api/v1/payroll/{id}/bank` | Route | `hr.payroll.read` | — | CSV for the bank (employee no., account name, account number, IFSC, amount) of an approved or paid run, only people with pay and an account; each download is audited |
| `GET /api/v1/payslips/{id}/pdf` | Route | `hr.payroll.read`, or the member of staff once released | — | A4 PDF, drawn on request; anything else answers `404` |

## 4. Academics

**Built on 2026-10-05:**
- `upsertSubject({ name, code, type })` needs `academics.class.create`; creates only; `CONFLICT` when the code is taken in the school.
- `upsertTimetableSlot({ sectionId, day, period, subjectId, teacherId })` and `clearTimetableSlot({ sectionId, day, period })` need `academics.timetable.update`; reading needs `academics.timetable.read`. A slot is saved as `published` at once (no draft and publish step). The unique index on teacher, day and period turns a double booking into `CONFLICT`. Clearing is a hard delete, because a soft-deleted slot would keep its place in the unique index.
- Periods come from the bell schedule in Settings (see section 13).
- A teacher with a staff record sees "Your classes today" on the home page. Substitutions are not built, and a teacher's `assigned` scope for the student list is still the class-teacher section only.

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `createAcademicYear` / `closeAcademicYear` | Action | `settings.academicYear.create` / `.approve` | `{ label, startDate, endDate, terms[] }` / `{ id }` | `{ id }` / `{ blockers: Blocker[] }` or `{}` |
| `upsertClass`, `upsertSection`, `upsertSubject` | Action | `academics.class.*` etc. | per schema | `{ id }` |
| | | | **Built so far:** `upsertClass({ name, order })` and `upsertSection({ classId, name, capacity, room? })` create only (no edit yet), need `academics.class.create`, return `{ id, name }`, are audited, and give `CONFLICT` for a class order or section name already used and `NOT_FOUND` for a class outside the tenant | |
| `setTimetableSlot` | Action | `academics.timetable.update` | `{ sectionId, day, period, subjectId, teacherId, room? }` | `{ id }` · `CONFLICT { clash: { type: 'teacher' \| 'section', with: string } }` |
| `generateTimetable` | Action | `academics.timetable.create` | `{ academicYearId, branchId, constraints }` | `{ jobId }` |
| `GET /api/v1/jobs/{jobId}` | Route | owner of the job | — | `{ status, progress, result?, error? }` |
| `publishTimetable` | Action | `academics.timetable.publish` | `{ academicYearId, branchId }` | `{ notified: number }` |
| `saveLessonPlan` / `reviewLessonPlan` | Action | `academics.lessonPlan.update` / `.approve` | per schema | `{ id }` |

## 5. Attendance

**Corrections, built on 2026-10-06:** `correctAttendance(SubmitAttendance + { reason })` needs `attendance.record.update` (principal). It changes a day that was already submitted and would otherwise be locked, never creates one (`BUSINESS_RULE` when the day wasn't taken), marks the record edited, and is audited as `attendance.record.correct` with the reason. It sends no absence alerts. The take screen shows a reason field and Save correction for such a day.

**Period mode, built on 2026-10-05:** `submitAttendance` accepts `mode: 'period'` with `period`. The period must be on the section's published timetable for that weekday (`BUSINESS_RULE` otherwise) and the record stores the slot's `subjectId`. In `assigned` scope only the teacher of that slot may submit it; daily mode stays with the class teacher. `/attendance/take?section=&date=&period=` shows a Period selector when the section has periods that day; a teacher sees the sections they teach as well as their own class. The register takes `?period=` to show one period's marks for the month, and the student profile lists period attendance per subject for the last 60 days. The dashboard tile and the attendance percentage still count daily records only.

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `submitAttendance` | Action | `attendance.record.create` (scope `assigned`: the class teacher for daily mode, the slot teacher for period mode) | `SubmitAttendance` | `{ recordId, summary: { present, absent, late, halfDay, leave } }` |
| `correctAttendance` | Action | `attendance.record.update` (a same-day teacher edit, or the principal with a reason after that) | `{ recordId, changes: { studentId, status }[], reason? }` | `{}` |
| `POST /api/v1/sync/attendance` | Route | as `submitAttendance` | `{ items: (SubmitAttendance & { idempotencyKey: string })[] }` | `{ results: { idempotencyKey, ok, error? }[] }` |
| `GET /api/v1/attendance/register?section=&month=` | Route | `attendance.record.read` | — | `{ students, days, cells }` |
| `POST /api/v1/devices/attendance` (v2) | Route | device key | `{ events: { personType, personRef, at, deviceEventId }[] }` | `{ accepted, duplicates }` |

```ts
const SubmitAttendance = z.object({
  sectionId: Id,
  date: DateStr,                  // server rejects future dates and holidays
  mode: z.enum(['daily', 'period']),
  period: z.number().int().min(1).max(12).optional(),
  entries: z.array(z.object({
    studentId: Id,
    status: z.enum(['present', 'absent', 'late', 'half_day', 'leave']),
    note: z.string().max(200).optional(),
  })).min(1),
  idempotencyKey: z.string().uuid(),
});
```
Server rules: `entries` must cover exactly the active enrollments of the section on `date` (`VALIDATION` lists any missing or extra students); a resubmission with the same idempotency key returns the original result.

**Built so far:** `submitAttendance` in `daily` mode only (`mode: 'period'` is rejected). It returns `{ sectionName, summary, edited }`. A teacher may submit only for the section they are class teacher of; any other section, or one from another school, is `NOT_FOUND`. `BUSINESS_RULE` for a future date, a holiday, a day outside `School.settings.workingDays`, and for changing a day that was submitted earlier than today. A second submission on the same day sets `editedAfterSubmit` and is audited as `attendance.record.update` with the earlier counts. The register is read by the `/attendance/register` page through `getRegister` (no REST route yet); its attendance % is (present + late + ½ × half day) ÷ the days attendance was taken that month. Not built: `correctAttendance`, the sync route, the register REST route and export, absence alerts and the monthly rollup.

## 6. Examinations

**Built on 2026-10-05 (first slice):**
- `upsertExam({ name, type, classIds })` and `upsertExamSchedule({ examId, classId, subjectId, date, maxMarks, passMarks })` need `exams.exam.update` (school admin, principal) and create only. A paper is unique per exam, class and subject (`CONFLICT`). A paper has one total; `components` (theory, practical, internal), start and end times and terms are not built.
- `saveMarks({ examScheduleId, sectionId, entries: { studentId, marks | null, isAbsent }[] })` replaces the spec's per-cell `saveMark` and `submitMarks`: the whole section is saved at once. It needs `exams.mark.update` (teacher, principal). A teacher may save only for a section where the timetable has them teaching that subject. Marks are whole or half numbers from 0 to the paper's maximum; an absent student has none; a blank entry removes the mark. Grades come from the school's grading scheme in use (below), or CBSE's 9-point scale (A1 from 91%, pass at 33%) when the school has none. The audit entry records counts, not marks.
- `lockMarks({ examScheduleId, locked, reason? })` needs `exams.mark.approve` (principal); unlocking needs a reason. A locked paper refuses `saveMarks`.
- `publishExamResults(examId)` needs `exams.exam.publish` (principal) and every paper locked. After it, papers cannot be unlocked or added. Students and parents see only published results, on their home page; staff see marks as entered on the student profile's Results tab.
- **Report cards:** one card per student per academic year (`termId` is always null until terms exist), covering every exam of that year whose results are published.
  - `generateReportCards(sectionId)` needs `exams.reportCard.create` (school admin). It runs in the request, builds or refreshes the draft of every student in the section, copies marks, grades, totals and the last 60 days' attendance % into `snapshot`, and never touches a published card. Returns `{ section, generated, withoutResults, alreadyPublished }`; `BUSINESS_RULE` when nobody has published results.
  - `saveReportCardRemarks({ id, classTeacherRemark?, principalRemark? })` needs `exams.reportCard.update`. A teacher may set only the class teacher's remark and only for the section they are class teacher of; the principal may set both. Refused once published.
  - `publishReportCards(sectionId)` needs `exams.reportCard.publish` (principal) and publishes the section's drafts.
  - `/report-cards/[id]` is the card itself, printable. Staff with `exams.reportCard.read` open cards of sections they work with (a teacher: their class-teacher section), drafts included; a student or parent opens only their own, once published.
  - `reportCards` has an extra `sectionId` field and a `{ schoolId, sectionId }` index.
- **Grading schemes, built on 2026-11-27:** `upsertGradingScheme({ id?, name, passPercent, bands })` needs `exams.gradingScheme.update` (school admin). Bands are whole percentages that must run from 100 down to 0 with no gap or overlap, 2 to 12 of them, each with a different grade (`VALIDATION`); a name is unique per school (`CONFLICT`). A school's first scheme becomes the one in use. `makeDefaultGradingScheme(id)` switches the scheme in use. Either way, when the scheme in use changes, marks on papers that are not locked, in exams not yet published, are re-graded at once; locked and published marks keep their grades. `passPercent` is a suggestion only; each paper keeps its own pass marks. `/exams/grading` lists schemes for anyone with `exams.exam.read`. The principal's approval of a scheme and per-class schemes are not built.
- **Submit for review, built on 2026-11-27:** `submitMarks({ examScheduleId, sectionId })` needs `exams.mark.update` and the same section access as `saveMarks`. `BUSINESS_RULE` while any student who sits the paper has neither marks nor an absent flag (the message lists up to 15 roll numbers), when the paper is locked or published, and when the section was already submitted. The section joins `examSchedules.submittedSectionIds`; once every section with active students is in, the paper becomes `submitted` and everyone with `exams.mark.approve` gets an in-app notice (once a day per paper). After submitting, a teacher's `saveMarks` for that section is `BUSINESS_RULE`; the principal can still change marks (moderation) until the paper is locked. Unlocking a paper reopens every section.
- **Exam timetable, built on 2026-11-27:** `publishExamTimetable(examId)` needs `exams.exam.publish` (principal), at least one paper, and results not yet published. It sets `timetablePublishedAt`, moves a `draft` exam to `scheduled`, and sends an in-app notice to the students, parents and class teachers of every section of the exam's classes. Pressing it again after a change sends a new notice. The student and parent home lists the papers of their class from today on, from exams whose timetable is published and results are not.
- **Rank, built on 2026-11-27:** off unless the school admin turns on "Show rank on report cards" (`showRankOnReportCards(boolean)`, `exams.gradingScheme.update`, on the grading schemes page). `generateReportCards` then adds `snapshot.rank: { position, of, percentile }` to each draft: competition ranking by overall percentage within the section (equal percentages share a position), counting students whose card is already published; percentile is the share of the section who scored lower. Turning it off or on changes only cards generated afterwards.
- **PDFs, built on 2026-11-27:** `GET /api/v1/report-cards/{id}/pdf` returns one card (the same access as the card page: staff of the section, drafts included and marked "Draft"; the student and parents once published). `GET /api/v1/report-cards/sections/{sectionId}/pdf` needs `exams.reportCard.read` and the section access of the report-card list, and returns every draft and published card of the section, one A4 page each in roll-number order. Both are drawn from the frozen snapshot on each request, so `pdfKey` is not used.
- **Notices on publishing, built on 2026-11-27:** `publishExamResults` tells the students, parents and class teachers of the exam's classes "{exam} results are out"; `publishReportCards` tells the section's "Report cards for {section} are out". In-app only.
- Not built: withdrawing a card, the per-paper marks histogram for moderation, email/SMS/push copies of these notices.

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `upsertGradingScheme` | Action | `exams.gradingScheme.update` | `{ name, bands[], passPercent }` | `{ id }` · `VALIDATION` if bands overlap or have gaps |
| `upsertExam` / `upsertExamSchedule` | Action | `exams.exam.update` | per schema | `{ id }` |
| `publishExamTimetable` | Action | `exams.exam.publish` | `{ examId }` | `{ notified }` |
| `saveMark` | Action | `exams.mark.update` (assigned, not locked) | `{ examScheduleId, studentId, components: { name, marks }[], isAbsent }` | `{ total, grade, updatedAt }` · `BUSINESS_RULE` if locked |
| `submitMarks` | Action | `exams.mark.update` | `{ examScheduleId, sectionId }` | `{}` · `BUSINESS_RULE` if incomplete (lists the missing roll numbers) |
| `lockMarks` / `unlockMarks` | Action | `exams.mark.approve` | `{ examScheduleId, reason? }` (the reason is required to unlock) | `{}` |
| `saveRemarks` | Action | `exams.reportCard.update` (class teacher) | `{ studentId, examIds, remark: string(≤ 300) }` | `{}` |
| `generateReportCards` | Action | `exams.reportCard.create` | `{ examIds, sectionIds }` | `{ jobId, blockers: [] }` |
| `publishReportCards` | Action | `exams.reportCard.publish` | `{ examIds, sectionIds }` | `{ published, notified }` |
| `GET /api/v1/report-cards/{id}/pdf` | Route | self, ward, assigned teacher, school_admin, principal | — | `302` presigned URL |

## 7. Homework

**Submissions and evaluation, built on 2026-11-27:**
- `createHomework` also takes `graded`, `maxMarks` (1–100, required when graded) and `allowLate` (default true). Every homework accepts submissions.
- `POST /api/v1/homework/{id}/submission` (multipart: `text`, `files` up to 5, `keep` = ids of files already handed in to keep; needs `homework.submission.create`, the student role only) hands work in or replaces it until it is evaluated. A route, not an action, because photos exceed the 1 MB action limit. Files are PDF, JPEG, PNG or WebP of up to 5 MB each, checked by content; the web client redraws photos as JPEGs of at most 1.5 MB first. Text or at least one file is required (`VALIDATION`). After the due date the work is saved with `isLate`, or refused with `BUSINESS_RULE` "Submissions closed on {date}" when `allowLate` is off; evaluated work is `BUSINESS_RULE`. Returns `{ isLate, teacher }`. Files not kept are deleted from storage.
- `evaluateSubmission({ submissionId, marks?, feedback })` needs `homework.submission.update` and only the teacher who set the homework (`NOT_FOUND` otherwise). A graded homework needs marks in half steps from 0 to `maxMarks`; an ungraded one refuses marks. The student gets an in-app notice "Your teacher checked {title}". The audit entry carries no marks or feedback.
- `GET /api/v1/homework/submissions/{submissionId}/files/{fileId}` serves a submitted file to the student, their parents, the teacher who set it, and the office and principal.
- `/homework/{id}` shows the homework to anyone who may open it: staff see the roster with each student's status (Not handed in yet before the due date, Missing after it, Handed in, Late, Checked); a student or parent sees their child's work, and a student can hand it in. The teacher's list shows "Handed in 28 of 40". The student and parent home lists homework due in the last 7 days and later, missing work first, with its status.
- **Reminder:** the scheduled job (`/api/cron/tick`), once it runs after 17:00 school time, sends each student who hasn't handed in homework due the next day one in-app notice "Due tomorrow: {title}".
- Not built: returning work for a redo (`status: 'returned'`), email/SMS/push copies of the notices, a teacher notice when work is handed in, homework drafts.

**Attachments, built on 2026-10-06:** `POST /api/v1/homework/{id}/attachments` (multipart `file`; needs `homework.assignment.create`) adds a PDF or image of up to 5 MB to the teacher's own homework, at most 3 per homework, with the same content check and server-made key as student documents. `GET /api/v1/homework/{id}/attachments/{attachmentId}` downloads it for the teacher who set it, the office and principal, and a student or parent whose section the homework was set for. `homework.attachments` holds `{ key, fileName, mime, size }`. Removing a single attachment is not built.

**Built on 2026-10-05:** `createHomework({ title, instructions?, subjectId, sectionIds, dueOn })` needs `homework.assignment.create` and a staff record; the sections must be ones the teacher is class teacher of or teaches on the timetable (`FORBIDDEN` otherwise); it is published at once. `deleteHomework(id)` soft-deletes the teacher's own homework only. `/homework` lists newest due date first with cursor pagination: a teacher sees their own, the office and principal see all (`homework.assignment.read`). Attachments, grading, submissions and the student and parent views are not built.

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `upsertHomework` | Action | `homework.homework.create/update` (assigned sections) | `{ id?, sectionIds, subjectId, title, instructions, attachmentKeys, dueOn, graded, maxMarks?, allowLate, publish: boolean }` | `{ id }` |
| `GET /api/v1/homework?student=&status=` | Route | `homework.homework.read` | — | `Page<HomeworkItem>` |
| `submitHomework` | Action | `homework.submission.create` (self) | `{ homeworkId, text?, attachmentKeys }` | `{ submissionId, isLate }` · `BUSINESS_RULE` when closed |
| `evaluateSubmission` | Action | `homework.submission.update` (assigned) | `{ submissionId, marks?, feedback }` | `{}` |
| `POST /api/v1/files/presign` | Route | any authenticated user, with a per-module check | `{ module, fileName, mime, size }` | `{ key, url, fields }` (a presigned POST, 5 min, size and type locked) |

## 8. Fees and finance

**Built on 2026-10-05:** `deleteFeeStructure(id)` needs `fees.structure.update` and soft-deletes a structure that is still `draft` (`BUSINESS_RULE` otherwise). Editing a draft is not built: delete it and add it again. The receipt page prints without the header, navigation, breadcrumb row and buttons, always in light mode.

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `upsertFeeHead` / `upsertFeeStructure` | Action | `fees.structure.update` | per schema | `{ id }` · `VALIDATION` if installment percents ≠ 100 |
| `approveFeeStructure` | Action | `fees.structure.approve` | `{ id }` | `{ invoicesScheduled }` |
| `upsertDiscount` | Action | `fees.discount.update` | per schema | `{ id }` |
| `nominateScholarship` / `decideScholarship` | Action | `fees.scholarship.create` / `.approve` | per schema | `{ id }` |
| `GET /api/v1/fees/students/{id}/open-invoices` | Route | `fees.invoice.read` | — | `{ data: InvoiceSummary[], totalDueMinor }` |
| `collectPayment` | Action | `fees.payment.create` | `CollectPayment` | `{ paymentId, receiptNo, receiptPdfUrl }` |
| `voidInvoice` | Action | `fees.invoice.delete` | `{ id, reason }` | `{}` · `BUSINESS_RULE` if any payment is allocated |
| `createCheckout` | Action | `fees.payment.create` (parent, ward invoices only) | `{ invoiceIds: Id[] }` | `{ provider: 'razorpay', orderId, amountMinor, keyId, prefill }` (an existing pending order for the same invoice set is reused) |
| `confirmCheckout` | Action | parent | `{ orderId, paymentId, signature }` | `{ status: 'captured' \| 'pending', receiptNo? }` (the signature is verified; the webhook is the source of truth) |
| `POST /api/webhooks/razorpay` | Route | HMAC signature (`X-Razorpay-Signature`) | Razorpay event | `200` always after the signature is verified and the event is stored (processing is async, idempotent on `event.id`) |
| `POST /api/webhooks/stripe` | Route | `Stripe-Signature` | Stripe event | `200` |
| `requestRefund` / `decideRefund` | Action | `fees.refund.create` / `.approve` | `{ paymentId, amountMinor, reason }` / `{ refundId, decision }` | `{ refundId }` |
| `sendDuesReminders` | Action | `fees.invoice.update` | `{ invoiceIds: Id[], channels: Channel[] }` | `{ queued, skippedRecentlyReminded }` |
| `GET /api/v1/fees/reconciliation?date=` | Route | `fees.payment.read` | — | `{ matched, mismatches: { paymentId?, gatewayId, issue }[] }` |
| `GET /api/v1/exports/{reportKey}?format=csv\|xlsx&...filters` | Route | per-report permission + `.export` | — | a streamed file; audited |
| `GET /verify/receipt/{receiptNo}` | Page | public | — | Valid / not valid + school + amount + date (no student name) |

```ts
const CollectPayment = z.object({
  studentId: Id,
  allocations: z.array(z.object({ invoiceId: Id, amountMinor: z.number().int().positive() })).min(1),
  method: z.enum(['cash', 'cheque', 'upi', 'card', 'bank_transfer']),
  reference: z.string().max(40).optional(),     // cheque no / UPI ref / bank ref
  bankName: z.string().max(80).optional(),
  note: z.string().max(200).optional(),
  idempotencyKey: z.string().uuid(),
}).refine(p => p.method !== 'cheque' || /^\d{6}$/.test(p.reference ?? ''), { path: ['reference'], message: 'fees.errors.chequeNo' });
```
**Built so far (fee setup and billing):** `upsertFeeHead({ name, code, gstRate })` and `upsertFeeStructure({ name, classIds, lines: { feeHeadId, amountMinor (rupees as typed) }[], installments: { label, dueDate, percent }[] })` create only and need `fees.structure.update` (accountant); a structure is saved as `draft`. `approveFeeStructure(id)` needs `fees.structure.approve` (principal) and returns `{ name, invoicesIssued }`: there is no worker yet, so approval itself issues **every** installment's invoice to every active student of the structure's classes, in one transaction with the invoice numbers (`INV/2026-27/000001`) taken from `counters`. Each line is split across installments by percent with the last installment absorbing the rounding, and GST is added per line. `/fees/invoices` lists invoices by invoice number with a status filter and cursor pagination. A draft is edited at `/fees/structures/{id}/edit`: `upsertFeeStructure` with an `id` replaces the draft's name, classes, lines and installments (audited as `fees.structure.update`) and is `BUSINESS_RULE` once the structure is approved. Not built: scholarships, overdue marking, the counter, online payment, refunds and reports.

**Built so far (discounts and late fees):** `/fees/discounts` needs `fees.discount.read` (school admin, principal, accountant). `saveAutomaticDiscounts({ siblingPercent, staffWardPercent })`, `saveLateFeeRule({ amountMinor (rupees as typed), graceDays })` and `requestStudentDiscount({ admissionNo, name, type, value, reason })` need `fees.discount.update` (accountant); `decideStudentDiscount({ id, decision })` needs `fees.discount.approve` (principal). `setFeeHeadDiscountable({ id, discountable })` needs `fees.structure.update`. All are audited.
- Discounts come off the fee heads marked `discountable` only, when invoices are issued by `approveFeeStructure`: the larger of the sibling discount (second and later children of the same guardian, by date of birth; the eldest pays in full) and the staff-ward discount (a guardian whose mobile number is an active staff member's), then any approved student discounts. Together they never exceed what the discountable heads charge. A fixed discount is for the year, so each installment takes its percentage share. GST is charged on each line after its part of the discount. Each discount is one entry in the invoice's `concessions`.
- Changing the automatic percentages does not touch invoices already issued. Approving a student discount does: it comes off that student's invoices of the year that are unpaid with nothing received (`paidMinor = 0`), in one transaction, and returns how many changed. An invoice with a receipt against it is never changed. An approved discount can't be withdrawn yet.
- Late fee: flat, once per invoice. `GET /api/cron/tick` (see below) marks unpaid invoices past their due date `overdue`, and adds `settings.lateFeeRule.amountMinor` to `lateFeeMinor`, `totalMinor` and `balanceMinor` of each unpaid invoice whose due date is more than `graceDays` behind today and that has no late fee yet. `perDay` is always false.
- `GET /api/cron/tick` runs the scheduled jobs for every school that is not suspended. It needs `Authorization: Bearer $CRON_SECRET` (`503` when the variable is not set, `401` on a wrong secret), every job is safe to repeat, and it answers `{ schools, overdue, lateFees, announcements, texts, payments, failed }`. Something outside the app must call it on a timer ([ADR-023](23-decision-log.md#adr-023-scheduled-jobs-through-one-route-not-a-worker)).
- Each run, per school: marks overdue invoices and adds late fees, publishes scheduled announcements, sends held texts whose quiet hours are over (`texts`), and with Razorpay keys set asks Razorpay about orders still open after 3 minutes (up to 24 hours old) and applies any captured payment whose webhook never arrived (`payments`). The reconciliation uses the same handler as the webhook, with the event id `recon_{paymentId}`, so a payment is never recorded twice.
- Quiet hours: `updateQuietHours({ start, end })` (`settings.school.update`, Settings → Notifications) sets `School.settings.quietHours` (default 21:00 to 07:00, may run past midnight, start and end must differ). `sendMessages` holds an SMS that isn't `urgent` while it is inside the window; sign-in codes and absence alerts are urgent. Emails are not held. A parent can switch off fee reminder texts in Profile (`setFeeTexts({ enabled })`, stored in `guardians.notificationPrefs`); `sendDuesReminders` skips them. Absence alerts and sign-in codes can't be switched off.
- Absence alert time: `updateAlertTime({ absenceAlertTime })` (`settings.school.update`, Settings → Attendance, audited as `settings.alertTime.update`) sets `School.settings.absenceAlertTime` (default `09:30`). `sendAbsenceAlerts` passes `notBefore` (that time on the register's day, in the school's time zone) and `recheck`; a register saved before it waits, one saved after it sends at once. `releaseHeldMessages` reads the register again and skips the text if the child is no longer marked absent; a held message is claimed by its status, so two runs can't both send it.
- `publishTimetable({ sectionId })` (`academics.timetable.update`, the Tell everyone button on the timetable) notifies the section's students, their parents, its class teacher and every teacher with a period in it that the timetable is ready or changed, in-app, once a person a day per section (`dedupeKey` `timetable:{sectionId}:{date}:{userId}`). It returns `{ sectionName, recipients, told }`.
- `getBillingReport` (shown on `/fees/reports` for `fees.payment.read`) adds up the current year's non-void invoices: billed per fee head with GST, concessions by discount name with the students they reached, late fees added, what is still owed by class, and the unpaid balance carried forward from earlier years. A year's unpaid invoices stay payable at the counter and in the dues list after the year is closed; nothing is copied.
- Record history: `listHistory(ctx, entityType, entityId)` returns the latest 50 audit entries for a record. The student profile (`entity.type` `student`) and the staff profile (`staff`) show it as a History table for roles with `audit.log.read`. Invoices and marks have no history view yet.
- Announcement scheduling: `publishAnnouncement` also takes `publishOn` and `expiresOn` (`YYYY-MM-DD`, both optional). A `publishOn` after today saves it as `scheduled` with `publishAt` at the start of that day in the school's timezone, sends nothing and returns `scheduled: true`; `GET /api/cron/tick` publishes it when the day comes and notifies the audience as it stands then. `expiresOn` is the last day it is shown (`expiresAt` is the start of the next day) and must not be before the publish day. Scheduled and expired announcements are listed only for roles that can publish.
- `GET /attendance/report?from=&to=` (page, `attendance.record.read`) is read through `getAttendanceReport`: daily attendance for the sections the person may see, the last 30 days by default, at most 366 days, never past today. It gives the average, each section (days taken, students, %, how many are under 75%) and the students under 75%, lowest first, capped at 100. The percentage is (present + late + ½ × half day) ÷ days marked, the same as the register.
- Exports take `?format=csv|xlsx` (CSV when left out): `GET /api/v1/export/{students|dues|payments}` and `GET /api/v1/attendance/register`. The workbook has one sheet with a bold header row; text cells are stored as text, so nothing typed by a user can run as a formula. The format is recorded in the `data.export` audit entry. Still capped at 10,000 rows and built in the request.
- `GET /api/v1/payments/{id}/receipt` (`fees.payment.read`, or a parent or student for a payment of their own child or themselves; anyone else's is `404`) returns the receipt as a one-page A5 PDF, shown inline. It carries a QR code of `/verify/receipt/{schoolId}/{paymentId}?s={signature}`, where the signature is an HMAC of both ids under `AUTH_SECRET`. That page is public: with a valid signature it shows the school, receipt number, date and amount, and nothing about the student; otherwise it says the receipt can't be confirmed. The PDF is set in Mukta (`assets/fonts`, SIL Open Font License), which has the rupee sign and Devanagari. The portal home lists the family's receipts with a link to each PDF.
- `withdrawStudentDiscount(id)` needs `fees.discount.approve`. It switches an approved student discount off (`active: false`, shown as Withdrawn), removes it from that student's invoices with nothing received and prices them again, in one transaction, and returns how many changed. An invoice with a receipt keeps the discount.
- Exams and terms: `upsertExam` takes an optional `termId`, which must be a term of the current academic year. The exam list, the exam page and a student's results show the term. `updateTerms` keeps each term's id (rows carry `id`), so renaming or re-dating a term leaves its exams tied to it, and refuses (`BUSINESS_RULE`) to remove a term an exam belongs to. Report cards are still one per student per year, with each exam labelled by its term; a separate card per term is not built.
- `importStaff({ csv, dryRun })` needs `hr.staff.create`. Columns: `name, designation, department, type, phone, email, joinedOn`. Every row is checked with the Add staff rules; a mobile number already on the staff record, or repeated in the file, is a row error, so a file can't be imported twice. Staff are then added one by one, each taking the next employee number. Page: `/staff/import`.
- `importOpeningBalances({ csv, dryRun })` needs `fees.structure.update`. Columns: `admissionNo, amount, dueDate`. Each row becomes one `issued` invoice with no fee structure, one line under the fee head `OPENBAL` (created on first use, not discountable) and the next invoice number, all in one transaction. Row errors: no active student with that admission number, a student who already has an opening balance, a repeated admission number, an amount that is not above zero, a bad date. Page: `/fees/invoices/import`, linked from Fee structures.
- All three imports share `readImportFile`: the header row must match the template exactly, and a file holds at most 500 rows.
- `/reports` (page, `sis.admission.read`) shows this year's admissions (total, admitted, still open, by stage, by source, by class sought) and, for roles with `hr.staff.read`, staff (working staff, teaching staff, how many have a sign-in, by status, by department), with links to the attendance, fee collection and overdue reports the role may open. Read through `getAdmissionsReport` and `getStaffReport`.
- `/api/v1/settings/logo` is a route, not an action, because an upload is larger than an action's body limit. `POST` (multipart `file`) needs `settings.school.update`, takes a JPEG, PNG or WebP up to 5 MB (`VALIDATION` otherwise, judged by the file's own bytes), stores it and replaces the previous one. `DELETE` removes it. `GET` serves the signed-in school's logo to any of its users; the header asks for it as `?v=<file name>` so a new logo is a new address. `updateSchoolSettings` no longer takes a logo.
- `updateAcademicYear({ startDate, endDate })` needs `settings.school.update`, moves the current academic year and sets its label from the two years (`2026–27`). The end must be after the start (`VALIDATION`); terms already set must stay inside the new dates (`BUSINESS_RULE`). Audited as `settings.year.update`.
- `completeOnboarding()` needs `settings.school.update`, sets `School.settings.onboardingCompletedAt` and is audited as `settings.onboarding.complete`. The first-login wizard on the school admin dashboard saves each step through existing actions (`updateSchoolSettings`, `updateAcademicYear`, `updateTerms`, `upsertClass`, `upsertSection`, `upsertSubject`) and calls this one on Finish.
- `updateTerms([{ name, startDate, endDate }])` needs `settings.school.update` and replaces the terms of the current academic year: up to 6, each ending after it starts, starting after the one before ends, and inside the year (`BUSINESS_RULE` otherwise). Nothing reads the terms yet; exams and report cards are not tied to one.
- `setClassSubjects({ classId, subjectIds })` needs `academics.class.create` and sets `classes.subjectIds`. The timetable editor then offers only those subjects for the class's sections; a class with none set is offered every subject. This narrows the choices on screen only: `upsertTimetableSlot` still accepts any subject of the school.
- Optional subjects: a subject can be marked `isOptional` when it is added. `setStudentOptionalSubjects({ studentId, subjectIds })` (`sis.student.update`) gives a student the optional subjects they take this year, stored on their current enrollment (`enrollments.optionalSubjectIds`); only subjects the student's class offers are accepted (`VALIDATION` otherwise). The marks sheet for an optional subject's paper lists only the students who take it, and `saveMarks` refuses anyone else. The student profile's Overview shows an Optional subjects block when the class offers any. Not built: limiting period attendance to the takers.
- Staff check-in by QR: `/staff/attendance/qr` (`hr.attendance.update`) shows today's code to print or show at the entrance. It encodes `{APP_URL}/checkin?s={signature}`, an HMAC of the school and the date under `AUTH_SECRET`, so it works only that day and only for that school. A staff member who scans it (signed in, with `hr.checkin.create`, held by every staff role) sees `/checkin` and presses Check in; `checkIn({ token })` then records today's arrival in `staffAttendance` (`status: present`, `source: qr`, `checkIn` time). The first arrival of the day is kept; someone the office had marked absent becomes present. It is refused on a holiday or non-working day (`BUSINESS_RULE`), with a wrong or old code (`VALIDATION`), and for an account with no staff record (`FORBIDDEN`). Not built: a check-out, late-arrival marking, and checking position.

Server rules: each allocation ≤ the invoice balance; everything runs in one transaction (payment + invoice updates + counter increment + audit); the receipt number comes from `counters`.

**Built so far (the counter):** `collectPayment` returns `{ paymentId, receiptNo }` (no PDF yet; the receipt is the page `/fees/payments/{id}`, printed with the browser). The balance check is part of each invoice update, so two cashiers can't both collect the same dues (`BUSINESS_RULE`); an invoice of another student or school is `NOT_FOUND`. A request repeating an `idempotencyKey` returns the first receipt, including when the two arrive at the same moment. The audit entry is written just after the transaction commits, not inside it. `GET /api/v1/students/search?q=` needs `fees.payment.create` and returns up to 10 active students: an exact admission number, otherwise first or last names starting with the text (`guardianName` instead of `photoUrl`, since photos aren't built). `/fees/payments` lists receipts newest first (by receipt number, which is issued in order) with cursor pagination. `/fees/dues` lists unpaid invoices past their due date, oldest first, with ageing bands (1–15, 16–30, 31–60, over 60 days), the total overdue and a link to the counter for each student; overdue is computed from the due date because the nightly job that sets `status: overdue` is not built. Not built: `sendDuesReminders`, receipt PDF and email, advance payments, refunds, online payment and reconciliation.

## 9. Communication

**Section audiences and notices, built on 2026-10-06:** `publishAnnouncement` accepts `audience: { type: 'section', sectionIds }`, which reaches the accounts of those sections' students, their guardians and the class teachers, and `requiresAck: true`, which stores the announcement as a `notice`. `acknowledgeAnnouncement(id)` (needs `comms.announcement.read`) records the reader once; the author cannot acknowledge their own. A recipient sees whether they have confirmed; the author sees the count. People who can publish see every announcement of the school; everyone else sees those addressed to the school, their role, their sections, or written by them. Scheduling, expiry, acknowledgement, email and text copies and attachments are built (below). Not built: branch and class audiences, a list of who has not confirmed.

**Documents, built on 2026-10-06:** `POST /api/v1/students/{id}/documents` (multipart `type`, `file`; needs `sis.student.update`) stores a PDF, JPEG, PNG or WebP of up to 5 MB. The real type is read from the file's first bytes, the storage key is made by the server (`school/student/uuid.ext`), and the file name is sanitised. `GET /api/v1/students/{id}/documents/{documentId}` (needs `sis.document.read`: school admin, principal) downloads it as an attachment under a sandboxing CSP and writes `sis.document.read` to the audit log. `verifyStudentDocument` and `deleteStudentDocument` need `sis.student.update`. Files are kept on the server's disk in `.data/uploads` until S3 is connected (`src/server/storage/store.ts`). Not built: the admission checklist, virus scanning, a student photo on the profile.

**Collection report, built on 2026-10-06:** `/fees/reports?from=&to=` (needs `fees.payment.read`) shows captured payments between two dates (this month so far by default, at most 366 days) by method and by day in the school's time zone, with the total outstanding now. Not built: by fee head, concessions, export.

**Online payment, built on 2026-10-06:** `createCheckout({ studentId, invoiceIds })` is for a parent's own child and pays the chosen open invoices in full; a pending order for the same invoices and amount is reused. `handleGatewayEvent` is the single place an online payment becomes a receipt: the event is stored in `webhookEvents` first (unique per provider and event id), the order is claimed atomically, the amount and the current dues must both equal the order, and the receipt is written by the fee counter's own transaction with `method: 'online'`. If the money can't be applied the order is `failed` with the reason, for the office to refund. The only gateway is `dev`, a stand-in on `/pay/{orderId}` with Pay and Fail buttons. `POST /api/webhooks/razorpay` verifies `X-Razorpay-Signature` with `RAZORPAY_WEBHOOK_SECRET` and is off (503) without it; creating real Razorpay orders, `confirmCheckout`, refunds and reconciliation are not built.

**Razorpay, built on 2026-10-21:** when `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are both set, `createCheckout` opens the order at Razorpay (`POST /v1/orders` with the exact amount, `notes.schoolId` and `notes.studentId`) and stores `provider: 'razorpay'` with Razorpay's order id; if Razorpay refuses or doesn't answer within 15 seconds the result is `PAYMENT_FAILED` and no order is stored. Without the keys the stand-in gateway is used as before. `/pay/{orderId}` then shows Pay with Razorpay, which loads Razorpay's own checkout script (cards and UPI are entered there, never here) and, after it reports success, refreshes until the webhook has written the receipt. The browser's word is never enough: only the signed webhook, or the reconciliation in `/api/cron/tick`, turns a payment into a receipt. Not built: refunds, a settlement report match, per-school Razorpay accounts, and Razorpay's signature check of the browser callback.

**Alerts, built on 2026-10-06:** submitting daily attendance sends each absent student's primary guardian one SMS, and an in-app notification when that guardian has a portal account; a guardian hears once per child per day (`dedupeKey`), and a failed alert never fails the attendance save. `sendDuesReminders()` (needs `fees.payment.create`) sends one SMS per family with an overdue balance, at most once a day, and returns `{ sent, families }`. Both go through the `dev` provider for now. The alert goes out at the school's absence alert time (see below). Not built: email and push channels.

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `previewAudience` | Action | `comms.announcement.create` | `{ audience, channels }` | `{ recipients: { parents, students, staff }, smsParts, smsCredits }` |
| `upsertAnnouncement` | Action | `comms.announcement.create/update` (teachers limited to assigned sections) | `{ id?, kind, title, body, audience, channels, requiresAck, publishAt?, expiresAt?, attachmentKeys }` | `{ id }` |
| `publishAnnouncement` | Action | `comms.announcement.publish` | `{ id }` | `{ scheduledFor \| publishedAt, recipients }` |
| | | | **Built so far:** `previewAudience(audience)` returns `{ recipients }` and `publishAnnouncement({ title, body, audience })` publishes at once and returns `{ id, title, recipients }`; both need `comms.announcement.create` (school_admin, principal). `audience` is `{ type: 'school' }` or `{ type: 'role', roles }`; class and section audiences wait for parent and student accounts. In-app only. With no worker yet, the notifications are written in the request, one per recipient except the author, de-duplicated by `dedupeKey`. `markNotificationsRead('all' \| ids)` is for the signed-in user's own notifications. The unread count is rendered with the page (no SSE yet), so it refreshes on a full page load. Scheduling, expiry, acknowledgement, attachments and email/SMS copies are built (below). Not built: drafts, Markdown rendering, push | |
| `acknowledgeNotice` | Action | recipient | `{ announcementId }` | `{}` |
**Messages, PTM and emergency broadcast, built on 2026-11-27:**
- `startThread({ studentId, recipientId, subject, body, idempotencyKey })` and `sendMessage({ threadId, body, idempotencyKey })` need `comms.message.create` (school admin, principal, teacher, parent, accountant). Allowed pairs: a parent with their child's class teacher and the teachers on the child's timetable; a teacher with the guardians (with accounts) of children in their sections; the office with any child's guardians. Anything else is `FORBIDDEN`. Two people have one thread per child; writing again adds to it. A repeated `idempotencyKey` returns the first message. The other person gets an in-app notification (category `messages`, pushed after quiet hours), and the result carries `notifyAt` when that push waits ("Ms. Nair will be notified at 7:00 AM"). A family writing to a teacher outside the teacher's office hours gets one automatic reply a day in the thread. `GET /api/v1/messages/contacts?q=` lists children the person may write about (all of a parent's own, a teacher's sections, or a search of two letters or more for the office); `?student=` lists who they may write to. Opening a thread marks it and its notifications read. `saveOfficeHours({ days, start, end } | null)` is for staff themselves. Not built: attachments, students messaging teachers (`messagingStudentsEnabled`), transport and library staff, more than two people in a thread, live updates (the page refreshes every 20 s).
- `createPtmEvent({ title, date, sectionIds, slotMinutes, start, end, mode, venue })` needs `comms.ptm.manage` (school admin, principal). Every class teacher and timetable teacher of the sections gets a slot every `slotMinutes` in the window (at most 3,000 slots); the sections' families and class teachers are told. `bookPtmSlot({ slotId, studentId })` needs `comms.ptm.book` (parent): the child must be the parent's, in the event's sections, taught by the slot's teacher, and the slot still to come; a taken slot or a second slot with the same teacher is `CONFLICT`. The teacher is told. `cancelPtmBooking(slotId)` frees a slot the parent booked, before it starts. `closePtmEvent(id)` stops bookings. Families see only free slots and their own child's; teachers see their own slots and who booked them; the office sees all. The scheduled run reminds the parent and teacher once, in the hour before a booked slot.
- `publishAnnouncement` takes `emergency: true` with `comms.emergency.send` (school admin, principal): it is published at once (a publish date is ignored), always also sent by text, its texts skip quiet hours and channel switches (template `emergency`), and its notifications are `urgent`, so they push at once with high priority.
- Android app routes: `GET` / `POST /api/v1/mobile/messages`, `GET` / `POST /api/v1/mobile/messages/{id}`, `GET /api/v1/mobile/ptm`, `GET /api/v1/mobile/ptm/{id}?student=`, `POST /api/v1/mobile/ptm/book` and `/ptm/cancel`, all calling the same actions and services.

| `startThread` | Action | `comms.message.create` (allowed pairs only, per the matrix) | `{ participantIds, studentId?, subject, body }` | `{ threadId }` · `FORBIDDEN` if the pair isn't allowed |
| `sendMessage` | Action | participant | `{ threadId, body, attachmentKeys?, idempotencyKey }` | `{ messageId, notifyAt }` |
| `GET /api/v1/threads?cursor=` / `GET /api/v1/threads/{id}/messages?cursor=` | Route | participant | — | `Page<Thread>` / `Page<Message>` |
| `markNotificationsRead` | Action | self | `{ ids?: Id[], all?: true }` | `{}` |
| `GET /api/v1/events` | Route (SSE) | self | — | `event: unread\ndata: {"count":3}` |
| `savePushSubscription` | Action | self | `{ endpoint, keys: { p256dh, auth } }` | `{}` |
| `updateNotificationPrefs` | Action | self | `{ prefs: { category, channel, enabled }[] }` | `{}` |
| `createPtmEvent` | Action | `comms.ptm.create` | `{ title, date, sectionIds, slotMinutes, mode, windows: { teacherId, start, end }[] }` | `{ id, slots }` |
| `bookPtmSlot` | Action | `comms.ptm.create` (parent, ward) | `{ slotId, studentId }` | `{}` · `CONFLICT` if taken |
| `POST /api/webhooks/msg91` | Route | a shared secret in a header + IP allow-list | a delivery report | `200` |
| `POST /api/webhooks/ses` | Route | SNS message signature | a bounce or complaint notification | `200` |

## 10. Library, transport, hostel and inventory

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `GET /api/v1/library/barcode/{code}` | Route | `library.loan.read` | — | `{ type: 'member' \| 'copy', ... }` · `NOT_FOUND` |
| `issueBook` | Action | `library.loan.create` | `{ copyId, memberType, memberId }` | `{ loanId, dueOn }` · `BUSINESS_RULE` for the limit or copy status |
| `returnBook` | Action | `library.loan.update` | `{ copyId }` | `{ loanId, fineMinor }` |
| `upsertBook` / `addCopies` | Action | `library.catalogue.update` | per schema / `{ bookId, count }` | `{ id }` / `{ accessionNos }` |
| `GET /api/v1/library/isbn/{isbn}` | Route | `library.catalogue.update` | — | Prefill from Open Library (cached 30 days) |
| `upsertVehicle` / `upsertRoute` / `upsertStop` | Action | `transport.*.update` | per schema | `{ id }` |
| `assignTransport` | Action | `transport.assignment.create` | `{ studentId, routeId, stopId, startDate }` | `{ id, feeLineAddedFrom }` · `BUSINESS_RULE` at capacity (override with a reason) |
| `notifyRoute` | Action | `transport.route.update` | `{ routeId, templateKey, params }` | `{ notified }` |
| `POST /api/v1/devices/gps` (v2) | Route | device key | `{ pings: { at, lat, lng, speed }[] }` | `{ accepted }` |
| `GET /api/v1/transport/routes/{id}/live` (v2) | Route | `transport.live.read` (ward route only for parents) | — | `{ location, updatedAt, etaToStop? }` |
| `allocateBed` / `recordStockMovement` | Action | `hostel.allocation.create` / `inventory.stock.create` | per schema | `{ id }` |

## 11. Calendar

**Events, built on 2026-10-05:** `upsertEvent({ id?, title, type, start, end })` changes the event when `id` is given and otherwise creates an all-day, whole-school event (dates are `YYYY-MM-DD`; type cannot be `holiday`) and `deleteEvent(id)` soft-deletes it; both need `calendar.event.update` (school admin, principal). Everyone can read (`calendar.event.read`). `/calendar/events?month=YYYY-MM` lists the month's events and holidays together. Not built: timed events, audiences, editing, the `GET /api/v1/calendar` route.

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `upsertEvent` / `deleteEvent` | Action | `calendar.event.*` | `{ title, type, start, end, allDay, audience }` | `{ id }` |
| `upsertHoliday` | Action | `calendar.holiday.update` | `{ date, name, branchIds? }` | `{ id, affectedAttendanceRecords: number }` (a warning if attendance already exists) |
| `deleteHoliday` | Action | `calendar.holiday.update` | holiday id | `{ name }` (a soft delete; the day becomes a working day again). `NOT_FOUND` outside the tenant |
| | | | **Built so far:** `upsertHoliday({ date, name })` creates only, school-wide (no `branchIds`), returns `{ name, affectedAttendanceRecords }`, and gives `CONFLICT` when the day is already a holiday. Both are audited | |
| `GET /api/v1/calendar?from=&to=` | Route | `calendar.event.read` | — | `{ data: CalendarItem[] }` |
| `GET /api/v1/calendar/ical/{token}.ics` | Route | the tokenised per-user link | — | `text/calendar` |

## 12. Reports and dashboards

**Student and parent home, built on 2026-10-05:** for roles `student` and `parent` (`portal.self.read`) the home page shows the student's attendance for the last 60 days, fees due with open installments, homework due today or later, today's classes, and upcoming events. A parent with several children picks one with `?student=`; an id that is not theirs falls back to their first child. The ids always come from the signed-in account, never from the request alone. Not built: online payment, homework submission, messaging, the student's full timetable and attendance history pages.

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `GET /api/v1/dashboard/{widgetKey}` | Route | per widget | filters | Widget data (used for client refresh; the first render is RSC) |
| `GET /api/v1/reports/{reportKey}?...` | Route | per report | filters, cursor | `Page<Row>` + `totals` |
| `GET /api/v1/exports/{reportKey}` | Route | per report `.export` | filters, `format` | a streamed CSV/XLSX; PDF via a job for print reports |

Report keys: `attendance.daily`, `attendance.monthly`, `attendance.lowAttendance`, `fees.collection`, `fees.dues`, `fees.concessions`, `fees.headwise`, `admissions.funnel`, `exams.results`, `exams.subjectAnalysis`, `staff.attendance`, `staff.leave`, `library.overdue`, `transport.routeStrength`.

## 13. Settings, audit and import/export

**Settings and export, built on 2026-10-05:**
- `updateSchoolSettings({ name, affiliationNo?, logoUrl?, address, workingDays })` (`logoUrl` is an `https` address of an image, shown as a circle in the header; uploading a file is not built) and `updatePeriods([{ start, end }])` need `settings.school.update` (school admin). The school is always the one in the session. Periods are 1 to 12, in order, each ending after it starts and not overlapping the one before; removing a period the timetable still uses gives `BUSINESS_RULE`. They are stored in `periodDefinitions` (one document per school, breaks are simply gaps); until a school saves its own, 8 periods of 40 minutes from 08:00 apply.
- `GET /api/v1/export/{students|dues|payments}` returns a UTF-8 CSV (with BOM) of active students, overdue dues or payments. It needs the list's read permission, is refused for `assigned` scope, is capped at 10,000 rows, neutralises cells that a spreadsheet would run as formulas, and is audited as `data.export`. XLSX, filters and background export jobs are not built.
- `GET /api/v1/attendance/register?section=&month=&period=` returns the register shown on `/attendance/register` as a CSV: one row per student, one column per day (P, A, L, H for half day, LV for leave), then present, absent and attendance %. It needs `attendance.record.read`, follows the same section access as the page and is audited as `data.export`.

**Users, built on 2026-10-05** (`users.user.read` for school admin and principal; `users.user.create` and `users.user.update` for school admin):
- `createUser({ name, email, role, staffId? })` replaces `inviteUser` until email is connected: it creates an active account for a staff role (never `super_admin`, `student` or `parent`) with a random 14-character temporary password, returned once and stored only as an argon2id hash. `CONFLICT` when the email exists or the staff record already has an account. A teacher gets scope `assigned`; other roles get `school`.
- `resetUserPassword(id)` issues a new temporary password and deletes the user's sessions. `setUserStatus({ id, status: 'active' | 'disabled' })` disables or re-enables sign-in; disabling deletes sessions. `addUserRole({ id, role })` gives an existing user another staff role in this school (`CONFLICT` if they hold it already); they pick the active one from the user menu. None of these works on your own account or on a user of another school. `removeUserRole({ id, role })` takes one away, never the last one a person holds in the school, and signs out any session using that role.
- `createPortalAccount({ studentId, guardianId?, email })` (needs `users.user.create`) creates the student's own account (role `student`, scope `self`) or a guardian's (role `parent`, scope `ward`), linked by `User.studentId` / `User.guardianId`. One account per person.
- Invitations by email, several roles per user and the role switcher are built. Not built: invitation by SMS, and forcing a password change at first sign-in.

**Academic year and promotion, built on 2026-10-05** (all need `sis.enrollment.update`, school admin):
- `createAcademicYear({ label, startDate, endDate })` plans the next year (one at a time, starting after the current year ends) and copies the current year's classes and sections into it, without students or class teachers. Terms are not built.
- `promoteStudents({ sectionId, decisions: { studentId, action, toSectionId? }[] })` works one section at a time in one transaction. `promote` needs a next-year section of the class above, `detain` one of the same class; both create the new enrollment with the section's next roll number and mark the old one `promoted` or `detained`. `graduate` marks the enrollment `completed` and the student `alumni`; `leave` marks them `transferred` and `withdrawn`. Only students still actively enrolled in that section are touched, so a repeat changes nothing. Returns `{ section, promoted, detained, graduated, left }`.
- `closeAcademicYear()` makes the planned year current and the current one closed. `BUSINESS_RULE` while any student is still enrolled in the current year. No other blockers are checked yet (open invoices, unsubmitted attendance).

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `updateSchoolSettings` | Action | `settings.school.update` | `Partial<SchoolSettings>` per section | `{}` |
| `updateBranding` | Action | `settings.school.update` | `{ primaryColor, logoKey? }` | `{}` · `VALIDATION` "contrast" with a suggested colour |
| `GET /api/v1/audit?filter=&cursor=` | Route | `audit.log.read` | — | `Page<AuditEntry>` |
| `startImport` | Action | `data.import.create` | `{ kind, fileKey }` | `{ importJobId }` (runs validation) |
| `commitImport` | Action | `data.import.create` | `{ importJobId }` | `{ jobId }` |
| `GET /api/v1/imports/{id}` | Route | owner | — | `ImportJob` summary + the first 100 errors |
| `requestFullExport` | Action | `data.export.create` (school_admin) | — | `{ jobId }` → notified with a download link (24 h) |
| `createDataRequest` | Action | a parent (their ward) or school_admin | `{ studentId, type: 'access' \| 'correction' \| 'erasure', details }` | `{ id }` |

## 14. Insights and AI (v2)

| Name | Type | Permission | Input | Output |
|---|---|---|---|---|
| `GET /api/v1/insights/at-risk?level=&cursor=` | Route | `insights.risk.read` (teacher: assigned) | — | `Page<{ studentId, name, section, score, level, topFactors }>` |
| `GET /api/v1/insights/students/{id}` | Route | same | — | `{ score, level, factors[], history[] }` |
| `acknowledgeRisk` | Action | `insights.risk.read` | `{ riskScoreId, followUp?: { assigneeId, note, dueOn } }` | `{}` |
| `draftRemarks` | Action | `exams.reportCard.update` + the school's `llmSummariesEnabled` | `{ studentId, examIds }` | `{ draft: string }` (the teacher edits it before saving; no PII leaves: only pseudonymised performance data is sent) |

## Android app (ADR-031, built 2026-11-27)
The app signs in once and then sends `Authorization: Bearer <token>` on every request. `readSession` reads the cookie first and the bearer header second, so all `/api/v1` routes and the role checks behind them work unchanged. Mobile routes answer in the Server Action shape, `{ ok: true, data }` or `{ ok: false, error: { code, message, fieldErrors?, requestId } }`, with the HTTP status of the error code (`VALIDATION` 422, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` and `BUSINESS_RULE` 409, `RATE_LIMITED` 429). Where a Server Action already exists, the route calls it, so permission, validation, audit and notices are shared.

| Route | Who | Input | Output |
|---|---|---|---|
| `POST /api/v1/mobile/otp` | anyone (limit 8 per 15 min per IP) | `{ phone }` (E.164) | `{ sent: true }`, the same whether the number is known or not |
| `POST /api/v1/mobile/session` | anyone (limit 30 per 10 min per IP) | `{ email, password }` or `{ phone, code }` | `{ token, role }`. The session uses the first `parent`, `student` or `teacher` role the account holds (`FORBIDDEN` "The app is for parents, students and teachers…" otherwise; `FORBIDDEN` when two-step verification is required, until the app supports it). Failed passwords count towards the account lock as on the web. Audited as `auth.signIn.mobile` or `auth.signIn.mobileOtp`. The token is returned once; only its hash is stored, and it lives as long as a web session of that role (families 30 days idle, 90 days at most; teachers 8 hours idle) |
| `DELETE /api/v1/mobile/session` | signed in | — | `{ signedOut: true }`; the token stops working |
| `GET /api/v1/mobile/me` | parent, student, teacher | — | `{ name, role, school: { name, logoUrl }, children: { id, name }[] }` |
| `GET /api/v1/mobile/home?student=` | parent, student, teacher | — | family: `{ kind: 'family', ...PortalHome }` (the web home's data); teacher: `{ kind: 'teacher', periods, toCheck, homework }` |
| `GET /api/v1/mobile/homework/{id}?student=` | as `/homework/{id}` | — | `HomeworkDetail` |
| `POST /api/v1/homework/{id}/submission` | student | multipart, as on the web | `{ isLate, teacher }` |
| `POST /api/v1/mobile/submissions/{id}/evaluation` | the teacher who set it | `{ marks?, feedback }` | `{ evaluated: true }` (calls `evaluateSubmission`) |
| `GET /api/v1/mobile/notifications` | signed in | — | `{ items, unread }` (newest 50) |
| `POST /api/v1/mobile/notifications/read` | signed in | `"all"` or `string[]` | as `markNotificationsRead` |

| `POST` / `DELETE /api/v1/mobile/devices` | signed in | `{ token }` | `{ registered }` / `{ removed }`. A token re-registered by another person moves to them |
| `GET /api/v1/mobile/attendance` | `attendance.record.create` | — | the sections the person takes attendance for (`listAttendanceSections(ctx, 'any')`) |
| `GET /api/v1/mobile/attendance/{sectionId}?date=&period=` | `attendance.record.create` | — | `AttendanceSheet`, as on `/attendance/take` |
| `POST /api/v1/mobile/attendance` | `attendance.record.create` | `SubmitAttendance` with its `idempotencyKey` | as `submitAttendance`; a sheet saved offline and sent again with the same key counts once |

Files (homework attachments, submitted work, report-card PDFs, receipts) are fetched from their existing routes with the bearer header.

## School website (ADR-030, built 2026-11-18)

- **Actions** (`website.manage`: school admin, principal; audited): `updateWebsite({ slug, admissionsOpen, applyClassIds, programmes, facilities, testimonials, pages, sectionOrder, headline, subline, about, phone, email, staffIds, sections })` saves the website and sets the school's `slug`, `phone` and `email`; `staffIds` keeps only this school's active teaching staff. `publishWebsite({ published })` takes it live or offline; publishing needs a slug. `slug` is 3–30 lower-case letters, digits or hyphens and not a name the platform keeps; another school's slug is `CONFLICT`.
- **`POST /api/v1/website/gallery`** (`website.manage`, multipart `file` JPEG, PNG or WebP up to 5 MB checked by content, optional `caption` up to 120): adds a photo, at most 24 per school. **`DELETE /api/v1/website/gallery/{id}`** removes one.
- **Public, no session.** `GET /api/site/{slug}/logo` and `GET /api/site/{slug}/{galleryId}` serve pictures of a published website (a school's managers can also see their draft; those responses are not cached). `POST /api/site/{slug}/apply` takes `{ firstName, lastName, dob, gender, classId, previousSchool, guardian: { name, relation, phone, email }, consent: true, website: '' }`, files an admission with `source: 'website'` and returns `{ applicationNo }`. It is limited to 10 a hour for each address and school, counted after the form validates, needs `consent`, rejects a filled `website` field (a trap for bots) as invalid and saves nothing, answers `VALIDATION` for a class the school hasn't opened (`applyClassIds`), sends the family an SMS (and an email if one was given) with the number, and answers `NOT_FOUND` unless the school is active, published and has `admissionsOpen`. `GET /api/site/{slug}/seo/robots` and `/seo/sitemap` answer `/robots.txt` and `/sitemap.xml` on a school's own address.
- **Setup wizard and slug.** `updateSchoolSettings` takes an optional `slug` (same rules); only the setup wizard sends it, defaulting to the lower-cased school code.
- **New application alert.** Each application from the website notifies every active person whose role can read admissions (school admin, principal) in the app (category `approvals`, link `/admissions/{id}`, dedupe key `application:{id}:{userId}`). A failed alert is logged and never fails the application.
- **Pages.** `/site/{slug}` (or `{slug}.sanchalix.app/`), `/about`, `/programmes`, `/facilities`, `/events`, `/teachers`, `/testimonials`, `/gallery`, `/downloads`, `/contact` (each only while the section is on and has content, otherwise 404), `/apply` and `/p/{page}` (a school's own text page); all are in its sitemap, read through `getPublicSite` and `getApplyClasses` only. A draft is shown, marked noindex, to that school's managers alone.
- **More actions** (`website.manage`, audited): `moveGalleryPhoto({ id, by: -1 | 1 })` moves a photo a step and renumbers them all; `saveDomain({ domain })` sets or clears the school's own domain (a name that isn't the platform's, `CONFLICT` if another school has it, `BUSINESS_RULE` when `SITE_CUSTOM_DOMAINS` isn't on); `verifyDomain()` looks up the `_sanchalix.{domain}` TXT record and marks the domain verified, or answers `BUSINESS_RULE`.
- **More upload routes** (`website.manage`, multipart, checked by content, audited): `POST /api/v1/website/downloads` (`file` a PDF up to 5 MB, `title` up to 80; at most 10) and `DELETE /api/v1/website/downloads/{id}`; `POST /api/v1/website/staff-photo` (`staffId`, `file` JPEG, PNG or WebP; one per active teaching staff member, replacing the old) and `DELETE /api/v1/website/staff-photo/{staffId}`.
- **More public reads.** `GET /api/site/{slug}/dl-{id}` serves a PDF as an attachment; `GET /api/site/{slug}/staff-{staffId}` serves a teacher's picture only while the school shows that teacher. The pages `/news` (every public notice) and `/news/{id}` (one in full) read only notices marked public and still running. An address the school used before answers with a permanent redirect to its current one. A name with a dot (the school's own domain) is looked up by `customDomain` and only when verified.
- **Visits.** Each public page view adds 1 to `siteVisits` for that day and page kind (not for a manager's own draft preview), after the response is sent. Nothing about the visitor is stored. The Website screen shows the last 30 days and the applications that came from the website.
- **Public flags.** `isPublic` on `publishAnnouncement` (whole-school audience only) and on `upsertEvent`.

## Built on 2026-10-21

- **File storage on S3.** With `S3_BUCKET_DOCUMENTS` set (and `AWS_REGION`, with credentials from the environment or the host's IAM role), `putFile`, `getFile` and `removeFile` (`src/server/storage/store.ts`) keep every file in that bucket under the same `{schoolId}/{ownerId}/{uuid}.{ext}` key, with server-side encryption (AES-256) and the content type from the key. Without it files go to `.data/uploads` on the server's disk, which is for development only: in production the store refuses to work without the bucket. Nothing else stores or reads a file. See [ADR-025](23-decision-log.md).
- **Announcements by email and text.** `publishAnnouncement` takes `channels: ('email' | 'sms')[]` (default none) besides the app, which always gets it. Each recipient with an address gets one copy per channel (dedupe key `announcement:{id}:{userId}:{channel}`) unless they switched it off. `setAnnouncementCopy({ channel, enabled })` (any signed-in user, Profile, audited) stores that in `User.notificationPrefs`; it is on unless an entry says otherwise. Texts are held through the school's quiet hours; emails are not. Both go through the `dev` provider until the SES and MSG91 keys exist.
- **Announcement attachments.** The author attaches up to three files (PDF, JPEG, PNG or WebP, 5 MB each) with `POST /api/v1/announcements/{id}/attachments` (`comms.announcement.create`, author only, audited as `comms.announcement.attach`), after publishing. `GET /api/v1/announcements/{id}/attachments/{attachmentId}` (`comms.announcement.read`) serves a file only to someone who can see the announcement. The composer uploads the files after the announcement is saved, and the list page warns if any failed.
- **Staff documents.** A staff member's documents (`qualification`, `id_proof`, `appointment_letter`, `experience_letter`, `other`) use the student document machinery with owner `staff`: `POST /api/v1/staff/{id}/documents` (`hr.staff.update`), `GET .../documents/{documentId}` (`hr.staff.update`, every open audited), `verifyStaffDocument` and `deleteStaffDocument` (`hr.staff.update`). They are listed on the staff profile.
- **Whole-school export.** `GET /api/v1/export/school` (`settings.export`, school admin) returns one ZIP with a CSV for each of academic years, classes, sections, subjects, students, guardians, enrolments, staff, staff attendance, leave requests, attendance, invoices, payments, exams, exam papers, marks and announcements. Medical details, Aadhaar numbers, bank details, PAN and salaries are left out. A cell that starts with = + - or @ is made plain text. It is built in memory, and audited as `data.export` with the row counts. The button is Settings → Your data.
- **Exams on the calendar.** The month view and the upcoming list include each scheduled, in-progress or published exam (not a draft) from its first paper to its last, as a read-only item.
- **Exam results report.** `/reports` shows, for an exam chosen in the URL (`?exam=`), each paper's pass percentage, average mark, number who sat it and number absent (`exams.exam.read`).
- **Marks from a file.** On the marks sheet, Fill from a file reads a CSV with `rollNo,marks` (a mark, or AB for absent) in the browser, shows what is wrong by line, and fills the grid for the teacher to check. Nothing is saved until Save marks, which validates as before. The marks sheet also shows its history (`audit.log.read`).
- **Optional subjects at promotion.** A student's optional-subject choice moves to the new enrolment where the next class still offers the subject.
- **Due dates and holidays.** `School.settings.shiftDueDates` (Settings → School, off by default): when a fee structure is approved, an installment due on a holiday or a day the school is closed gets the next working day as its invoice due date.
- **Absence alerts** go at the school's `absenceAlertTime`; leave allowances and staff qualifications are settings (see the entries above).
- **Platform console.** Platform staff (`super_admin`) sign in without a school and see `/console` (overview), `/console/schools`, `/console/schools/new`, `/console/schools/{id}` `/console/blog` and `/console/audit`. Actions (all `requirePlatform`, audited in `platformAuditLogs`): `createSchool({ name, code, board, plan, address, admin })` (`platform.school.create`) creates the organization, the school (status `onboarding`), a main campus, the current academic year and the first school admin with a one-time temporary password plus an invitation email; `setSchoolStatus({ id, status: 'active' | 'suspended', reason })` (`platform.school.update`; a reason is required to suspend) switches a school on, suspends it (everyone is signed out and `createSession` refuses new sign-ins for it) or brings it back; `resetSchoolAdminPassword({ schoolId, userId })` gives a locked-out admin a new temporary password. Blog (`platform.blog.read` to list, `platform.blog.manage` to change): `/console/blog`, `/console/blog/new` and `/console/blog/{id}`, with `createPost({ title, slug, summary, topic, cover?, coverImage?, publishedOn, status, tags?, seoTitle?, seoDescription?, keywords?, jsonLd?, content })`, `updatePost(id, same)` and `deletePost(id)`. `content` is the editor's HTML: it is sanitised on the server (headings, paragraphs, basic formatting, lists, quotes, links, tables, text alignment and this blog's own pictures only) and must contain some text. `tags` take up to 10 items of 30 characters, `keywords` 10 of 40, `seoTitle` 60 characters, `seoDescription` 160, and `jsonLd` must be a JSON object (`VALIDATION` otherwise). `POST /api/v1/blog/images` (`platform.blog.manage`, multipart `file`: JPEG, PNG or WebP up to 5 MB, checked by content) stores a picture and returns `{ url }`; `GET /api/v1/blog/images/{uuid.ext}` serves it to anyone, with a year-long immutable cache. Pictures are never deleted when a post stops using them. The public `/blog` pages read the published posts; `npm run blog:import` adds the six original posts once and leaves existing ones alone. The first platform admin is made with `npm run superadmin -- email "Name"`. See [ADR-026](23-decision-log.md).

## Rate limits (per IP + per user; Redis sliding window)

| Endpoint group | Limit |
|---|---|
| `requestOtp` | 3 / 15 min per phone; 20 / hour per IP |
| Password sign-in | 10 failures → a 15 min lock per account; 50 / hour per IP |
| Public apply | 10 / hour per IP |
| Search and autosuggest | 60 / min per user |
| Exports | 10 / hour per user |
| Everything else | 300 / min per user |
