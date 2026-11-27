export type Role = 'parent' | 'student' | 'teacher';
export type Status = 'pending' | 'missing' | 'submitted' | 'late' | 'evaluated';
export type FileRef = { id: string; fileName: string };

export type Me = {
  name: string;
  role: Role;
  school: { name: string; logoUrl: string | null };
  children: { id: string; name: string }[];
};

export type FamilyHome = {
  kind: 'family';
  children: { id: string; name: string; classSection: string | null }[];
  selected: { id: string; name: string; classSection: string | null; admissionNo: string };
  periods: { number: number; time: string; subject: string; teacher: string }[];
  homework: { id: string; title: string; subject: string; instructions: string; dueOn: string; status: Status; attachments: FileRef[] }[];
  attendance: { percent: number | null };
  fees: { invoices: { id: string; installment: string; dueDate: string; balanceMinor: number; status: string }[] };
  upcoming: { id: string; title: string; start: string; end: string; type: string }[];
  exams: { exam: string; subject: string; date: string; maxMarks: number }[];
  reportCardId: string | null;
};

export type TeacherHome = {
  kind: 'teacher';
  periods: { number: number; start: string; end: string; section: string; subject: string }[];
  toCheck: number;
  homework: { id: string; title: string; subject: string; sections: string; dueOn: string; isPastDue: boolean; submitted: number; students: number }[];
};

export type Submission = {
  id: string;
  text: string;
  attachments: FileRef[];
  submittedAt: string;
  isLate: boolean;
  status: 'submitted' | 'returned' | 'evaluated';
  marks: number | null;
  feedback: string;
};

export type HomeworkDetail = {
  id: string;
  title: string;
  instructions: string;
  subject: string;
  sections: string;
  teacher: string;
  assignedOn: string;
  dueOn: string;
  graded: boolean;
  maxMarks: number | null;
  allowLate: boolean;
  attachments: FileRef[];
  closed: boolean;
  isPastDue: boolean;
  view:
    | { kind: 'staff'; canEvaluate: boolean; roster: { studentId: string; name: string; rollNo: number; section: string; status: Status; submission: Submission | null }[] }
    | { kind: 'family'; children: { id: string; name: string }[]; student: { id: string; name: string }; canSubmit: boolean; submission: Submission | null };
};

export type Notice = { id: string; title: string; body: string | null; link: string | null; createdAt: string; read: boolean };

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'half_day' | 'leave';

export type AttendanceSheet = {
  section: { id: string; name: string };
  date: string;
  today: string;
  state: 'open' | 'future' | 'nonWorking' | 'holiday' | 'locked' | 'noPeriod';
  period: number | null;
  periods: { number: number; time: string; subject: string }[];
  canDaily: boolean;
  correcting: boolean;
  holidayName: string | null;
  submitted: boolean;
  edited: boolean;
  students: { id: string; name: string; rollNo: number; status: AttendanceStatus }[];
};

export type Contact = { userId: string; name: string; detail: string };
export type ThreadRow = { id: string; subject: string; with: string; student: string; lastMessage: string; lastMessageAt: string; unread: number };
export type ThreadDetail = {
  id: string;
  subject: string;
  with: { name: string; detail: string };
  student: string;
  messages: { id: string; mine: boolean; sender: string; body: string; sentAt: string; auto: boolean }[];
};

export type PtmRow = { id: string; title: string; date: string; time: string; sections: string; booked: number; slots: number; open: boolean };
export type PtmDetail = {
  id: string;
  title: string;
  date: string;
  time: string;
  sections: string;
  mode: 'in_person' | 'online';
  venue: string;
  open: boolean;
  teachers: { id: string; name: string; slots: { id: string; start: string; end: string; booked: boolean; student: string | null; mine: boolean }[] }[];
  children: { id: string; name: string }[];
  student: { id: string; name: string } | null;
};
