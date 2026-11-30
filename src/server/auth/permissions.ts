import 'server-only';

export const ROLE_KEYS = [
  'super_admin',
  'school_admin',
  'principal',
  'teacher',
  'student',
  'parent',
  'accountant',
  'librarian',
  'transport_manager',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const TOTP_REQUIRED_ROLES: readonly RoleKey[] = ['super_admin', 'school_admin', 'principal', 'accountant'];

export const SCOPES = ['platform', 'school', 'branch', 'assigned', 'route', 'self', 'ward'] as const;
export type Scope = (typeof SCOPES)[number];

export type Permission =
  | 'sis.student.read'
  | 'sis.student.create'
  | 'sis.student.update'
  | 'sis.certificate.create'
  | 'sis.certificate.approve'
  | 'academics.class.read'
  | 'academics.class.create'
  | 'academics.timetable.read'
  | 'academics.timetable.update'
  | 'homework.assignment.read'
  | 'homework.assignment.create'
  | 'homework.submission.create'
  | 'homework.submission.update'
  | 'sis.admission.read'
  | 'sis.admission.update'
  | 'sis.student.import'
  | 'sis.document.read'
  | 'attendance.record.read'
  | 'attendance.record.create'
  | 'attendance.record.update'
  | 'calendar.holiday.read'
  | 'calendar.holiday.update'
  | 'fees.structure.read'
  | 'fees.structure.update'
  | 'fees.structure.approve'
  | 'fees.invoice.read'
  | 'fees.discount.read'
  | 'fees.discount.update'
  | 'fees.discount.approve'
  | 'fees.payment.read'
  | 'fees.payment.create'
  | 'comms.announcement.read'
  | 'comms.announcement.create'
  | 'comms.emergency.send'
  | 'comms.message.create'
  | 'comms.ptm.read'
  | 'comms.ptm.manage'
  | 'comms.ptm.book'
  | 'hr.staff.read'
  | 'hr.staff.create'
  | 'hr.staff.update'
  | 'exams.exam.read'
  | 'exams.exam.update'
  | 'exams.exam.publish'
  | 'exams.gradingScheme.update'
  | 'exams.mark.update'
  | 'exams.mark.approve'
  | 'exams.reportCard.read'
  | 'exams.reportCard.create'
  | 'exams.reportCard.update'
  | 'exams.reportCard.publish'
  | 'hr.attendance.read'
  | 'hr.attendance.update'
  | 'hr.checkin.create'
  | 'hr.leave.read'
  | 'hr.leave.create'
  | 'hr.leave.approve'
  | 'hr.payroll.read'
  | 'hr.payroll.create'
  | 'hr.payroll.approve'
  | 'hr.payroll.publish'
  | 'hr.payslip.read'
  | 'users.user.read'
  | 'users.user.create'
  | 'users.user.update'
  | 'calendar.event.read'
  | 'calendar.event.update'
  | 'sis.enrollment.update'
  | 'portal.self.read'
  | 'settings.school.update'
  | 'settings.export'
  | 'website.manage'
  | 'platform.school.read'
  | 'platform.school.create'
  | 'platform.school.update'
  | 'platform.school.viewAs'
  | 'platform.audit.read'
  | 'platform.blog.read'
  | 'platform.blog.manage'
  | 'messaging.outbox.read'
  | 'audit.log.read';

const EVERYONE: readonly Permission[] = ['comms.announcement.read', 'calendar.event.read'];
// Messages between families and the school (Docs/02). Students and librarians don't message yet.
const MESSAGES: readonly Permission[] = ['comms.message.create'];
const PTM_MANAGE: readonly Permission[] = ['comms.ptm.read', 'comms.ptm.manage'];
const OWN_LEAVE: readonly Permission[] = ['hr.leave.read', 'hr.leave.create'];
// Staff mark themselves present by scanning the code at the entrance.
const OWN_CHECKIN: readonly Permission[] = ['hr.checkin.create'];
// Every member of staff can open their own payslips once a run is paid.
const OWN_PAYSLIPS: readonly Permission[] = ['hr.payslip.read'];

const ROLE_PERMISSIONS: Record<RoleKey, readonly Permission[]> = {
  super_admin: ['platform.school.read', 'platform.school.create', 'platform.school.update', 'platform.school.viewAs', 'platform.audit.read', 'platform.blog.read', 'platform.blog.manage'],
  school_admin: [
    ...EVERYONE,
    ...MESSAGES,
    ...PTM_MANAGE,
    'exams.reportCard.read',
    'exams.reportCard.create',
    'exams.exam.read',
    'exams.exam.update',
    'exams.gradingScheme.update',
    'hr.staff.read',
    'hr.staff.create',
    'hr.staff.update',
    'hr.attendance.read',
    'hr.attendance.update',
    ...OWN_CHECKIN,
    'hr.leave.read',
    'hr.leave.approve',
    'hr.payroll.read',
    ...OWN_PAYSLIPS,
    'settings.school.update',
    'settings.export',
    'website.manage',
    'messaging.outbox.read',
    'users.user.read',
    'users.user.create',
    'users.user.update',
    'calendar.event.update',
    'sis.enrollment.update',
    'comms.announcement.create',
    'comms.emergency.send',
    'sis.student.read',
    'sis.student.create',
    'sis.student.update',
    'sis.certificate.create',
    'sis.student.import',
    'sis.document.read',
    'sis.admission.read',
    'sis.admission.update',
    'academics.class.read',
    'academics.class.create',
    'academics.timetable.read',
    'academics.timetable.update',
    'homework.assignment.read',
    'attendance.record.read',
    'attendance.record.create',
    'calendar.holiday.read',
    'calendar.holiday.update',
    'fees.structure.read',
    'fees.discount.read',
    'fees.invoice.read',
    'fees.payment.read',
    'audit.log.read',
  ],
  principal: [
    ...EVERYONE,
    ...MESSAGES,
    ...PTM_MANAGE,
    'website.manage',
    'exams.reportCard.read',
    'exams.reportCard.update',
    'exams.reportCard.publish',
    'exams.exam.read',
    'exams.exam.update',
    'exams.exam.publish',
    'exams.mark.update',
    'exams.mark.approve',
    'users.user.read',
    'calendar.event.update',
    'hr.staff.read',
    'hr.attendance.read',
    ...OWN_CHECKIN,
    'hr.leave.read',
    'hr.leave.approve',
    'hr.payroll.read',
    'hr.payroll.approve',
    ...OWN_PAYSLIPS,
    'comms.announcement.create',
    'comms.emergency.send',
    'sis.student.read',
    'sis.certificate.create',
    'sis.certificate.approve',
    'sis.document.read',
    'sis.admission.read',
    'academics.class.read',
    'academics.timetable.read',
    'homework.assignment.read',
    'attendance.record.read',
    'attendance.record.update',
    'calendar.holiday.read',
    'calendar.holiday.update',
    'fees.structure.read',
    'fees.structure.approve',
    'fees.discount.read',
    'fees.discount.approve',
    'fees.invoice.read',
    'fees.payment.read',
    'audit.log.read',
  ],
  teacher: [
    ...EVERYONE,
    ...MESSAGES,
    'comms.ptm.read',
    'exams.reportCard.read',
    'exams.reportCard.update',
    'exams.exam.read',
    'exams.mark.update',
    ...OWN_LEAVE,
    ...OWN_CHECKIN,
    ...OWN_PAYSLIPS,
    'sis.student.read',
    'attendance.record.read',
    'attendance.record.create',
    'academics.timetable.read',
    'homework.assignment.read',
    'homework.assignment.create',
    'homework.submission.update',
  ],
  student: [...EVERYONE, 'portal.self.read', 'homework.submission.create'],
  parent: [...EVERYONE, ...MESSAGES, 'portal.self.read', 'comms.ptm.read', 'comms.ptm.book'],
  accountant: [
    ...EVERYONE,
    ...MESSAGES,
    ...OWN_LEAVE,
    ...OWN_CHECKIN,
    ...OWN_PAYSLIPS,
    'hr.payroll.read',
    'hr.payroll.create',
    'hr.payroll.publish',
    'fees.structure.read',
    'fees.structure.update',
    'fees.discount.read',
    'fees.discount.update',
    'fees.invoice.read',
    'fees.payment.read',
    'fees.payment.create',
  ],
  librarian: [...EVERYONE, ...OWN_LEAVE, ...OWN_CHECKIN, ...OWN_PAYSLIPS],
  transport_manager: [...EVERYONE, ...OWN_LEAVE, ...OWN_CHECKIN, ...OWN_PAYSLIPS],
};

export const can = (role: RoleKey, permission: Permission) => ROLE_PERMISSIONS[role].includes(permission);
