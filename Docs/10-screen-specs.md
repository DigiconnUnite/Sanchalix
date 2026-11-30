# 10 · Screen Specifications

Specifications for every key Sanchalix screen: purpose, roles, URL, Cloudscape components, icons (keys from [09-iconography.md](09-iconography.md#5-complete-icon-map)), the four states, validation and microcopy. URLs follow [07-information-architecture.md](07-information-architecture.md#url-structure). Principles: [06-ux-principles.md](06-ux-principles.md). Words: [12-content-and-microcopy.md](12-content-and-microcopy.md). Data: [14-data-model.md](14-data-model.md). Endpoints: [15-api-spec.md](15-api-spec.md).

## Collection tables

Every list uses `DataTable`, so every list has the same parts, in this order: a `Header` (title, counter, one primary action, an export when the data can be exported), a search box and any one status filter beside it, the table with a resizable, sortable header, `Pagination`, and the preferences cog (page size, visible columns, wrap lines). On a phone the table becomes cards. The heading is an `h2`, because the page's own `h1` sits above it. Search, filter, page and page size live in the URL for lists read from the server, so a link or a refresh returns to the same view.

Entry grids and registers (attendance, marks, promotion) use the same parts with 100 rows to a page, so a class fits on one page and the typed values survive searching and paging. Small read-only tables inside a detail page or a printout (receipt lines, report totals, the dashboard, the profile history) do not need search or paging and stay as plain tables.

## State patterns

Shared by every screen unless the spec overrides them.

| State | Default implementation |
|---|---|
| Loading (first load) | Server-rendered shell (nav, header, breadcrumbs) + region skeletons: `Table loading loadingText="Loading students"`, `Container` with a `Spinner` for cards |
| Loading (refetch) | Keep the current data visible; `Table loading` overlay only if it takes > 300 ms |
| Empty (none yet) | `Box textAlign="center"` + `Icon size="large"` (module icon) + `Box variant="h3"` heading + one line + primary `Button` |
| Empty (filtered) | "No matches" + "No students match these filters." + `Button` "Clear filters" |
| Error (region) | `Alert type="error" header="Couldn't load students"` + reason + `Button iconSvg={svg('refresh')}` "Retry"; the request ID in small text for support |
| Error (action) | `Flashbar` error with the object name + what to do; form input kept |
| Error (field) | `FormField errorText` shown on blur and on submit; the first invalid field receives focus |
| Success | `Flashbar` success naming the object + a follow-up action; auto-dismiss after 10 s unless it has an action |
| 403 | `ContentLayout` with an `Alert type="info"`: "You don't have access to this page." + "Go to dashboard" |
| 404 | "We couldn't find that student. It may have been removed or you may have followed an old link." + "Back to students" |
| Read-only | `Alert type="info"` at the top explaining why ("2025–26 is closed. Records are read-only.") and edit actions hidden |
| Offline (PWA) | `Alert type="warning"` with the `offline` icon; queued actions show "Saved on this device" |

---

## Shell

### S01 · App shell
- **Purpose:** consistent navigation and context on every authenticated page.
- **Components:** `TopNavigation` (identity, utilities), `AppLayout` (`navigation` = `SideNavigation`, `breadcrumbs` = `BreadcrumbGroup`, `notifications` = `Flashbar`, `drawers` = Help + Notifications), `ContentLayout`.
- **Icons:** `notifications`, `switchRole`, `profile`, `school`, `academicYear`, `help`, `themeToggle` (the mode toggle); side nav items per role ([07-information-architecture.md](07-information-architecture.md#navigation-per-role)), the active one Filled.
- **Behaviour:** the nav state (collapsed or open) persists per user. The notifications badge updates via SSE every 30 s. `/` focuses search.
- **Microcopy:** profile menu: "My profile", "Appearance", "Density", "Language", "Keyboard shortcuts", "Contact support", "Sign out".

### Global search
- **Purpose:** jump to any student, staff member, invoice, receipt or page.
- **Components:** the `TopNavigation` search slot → `Autosuggest` with grouped options (`Students`, `Staff`, `Invoices and receipts`, `Pages`); each student option shows the photo, "7-B · VWN-2026-00412".
- **States:** loading "Searching…"; empty "No results for "aarav". Try an admission number or phone number."; error "Search isn't available right now. Try again."
- **Validation:** minimum 2 characters; debounced 250 ms.

### S02 · Sign in
- **URL:** `/signin`, `/signin/otp`. **Roles:** all.
- **Components:** centred `Container` (max 440), `Tabs` ("Phone" | "Email"), `FormField` + `Input`, `Button variant="primary"` "Send code" / "Sign in", `Button` "Continue with Google" (staff only), a `Select` for language at the top right.
- **Icons:** `signIn`, `language`.
- **States:** sending "Sending code…"; wrong code "That code isn't right. 3 attempts left."; locked "Too many attempts. Try again in 15 minutes."; success redirects to the role dashboard or the deep link.
- **Validation:** phone is 10 digits for +91 (the country code is selectable); OTP is 6 digits and auto-submits when complete; the OTP field has `autocomplete="one-time-code"`.
- **Microcopy:** "Sign in to {schoolName}". Resend: "Didn't get it? Resend in 0:28".

### S03 · 2FA setup and challenge
- **Components:** `Wizard` (Scan QR → Enter code → Save recovery codes); `CopyToClipboard` for the manual key and recovery codes; `Button iconSvg={svg('download')}` "Download codes".
- **Icons:** `security`, `password`.
- **Validation:** a 6-digit TOTP within ±1 step.
- **Microcopy:** "Save these codes somewhere safe. Each one works once if you lose your phone."

---

## Dashboards

Built with `Board` (staff, rearrangeable in v1) or `Grid` (student, parent). Every KPI links to a filtered list (P5). The first widget is always the role's primary action or its attention list.

### Staff dashboard as built (school admin, principal, accountant; teachers see the parts their role may read)
- **Row 1, KPI tiles** (`ColumnLayout columns={4}`): Attendance today, Active students, Collected today, Overdue dues. Each value links to its list.
- **Row 2 onwards** (`ColumnLayout columns={2}`, in this order):
  1. **Needs your attention**: sections that haven't submitted attendance, invoices past the due date, fee structures waiting for approval. Each row is a `StatusIndicator type="warning"` link to its queue. Empty: "All clear" + "Nothing needs your attention right now." with the `success` icon.
  2. **Attendance trend**: `LineChart`, attendance % for each of the last 30 days it was taken → the register.
  3. **Fee collection**: `BarChart`, amount collected on each of the last 14 days → the collection report.
  4. **Collection by method**: donut `PieChart` for the same 14 days, the total in the centre → the collection report.
  5. **Overdue dues by age**: `BarChart` over the dues bands (1–15, 16–30, 31–60, over 60 days) → the dues list; each band in the table view opens the list filtered to it.
  6. **Latest announcements**.
- **Charts:** every chart card has "View as table" (the same numbers in a `Table variant="embedded"`), an `ariaLabel` and an empty state. The collection charts need `fees.payment.read`; the dues chart and fee tiles need `fees.invoice.read`.

### S04 · Principal dashboard
- **Widgets:**
  1. **Needs your attention** (`Container` + list): pending approvals by type with counts ("4 leave requests", "2 refunds"); "3 sections haven't submitted attendance"; "7 marks schedules overdue"; each row links to its filtered queue. Icons: `leave`, `refund`, `attendance`, `marksEntry`.
  2. **Today's attendance** KPI: "94.1%", a trend icon (`trendUp`/`trendDown`) + "Up 1.2% from last week"; → the register filtered to today.
  3. **Fee collection this month**: "₹18.4L of ₹22.0L (84%)" `ProgressBar`; → the finance report.
  4. **Attendance trend** (30 days) `CartesianChart` line, with "View as table".
  5. **At-risk students (v2)**: count by level + top 5, icon `atRisk`.
  6. **Upcoming**: the next 5 events from the calendar.
- **Empty:** "All clear. Nothing needs your attention right now." with `success` icon 32px.

### S05 · Teacher "Today"
- **Widgets:** **Now/Next** card (current period: "Period 3 · 7-B · Mathematics · Room 204" + primary `Button iconSvg={svg('attendance')}` "Take attendance"); today's timetable (a list with the current item highlighted); "Homework to check: 12 submissions"; "Marks due: Half-Yearly 7-B Maths by 10 Oct"; unread messages.
- **Empty (no periods today):** "No classes today" + the next working day's first period.
- **Mobile:** single column; the Now/Next card is sticky.

### S06 · Parent home
- **Header:** child switcher (`SegmentedControl` for ≤ 3 children, `Select` above that) with each child's photo and class.
- **Cards:** **Today** ("Kabir is at school · marked present at 8:04" / "Absent today" / "Attendance not yet taken"); **Fees** ("₹12,500 due by 10 Oct" + primary "Pay now"; or "No dues" with `success`); **Homework due** (3); **Latest announcement**; **Next event**.
- **Icons:** `students`, `attendance`, `fees`, `homework`, `announcements`, `calendar`.
- **Empty:** a new parent sees "Welcome to Sanchalix" + "Your child's attendance, fees and homework will appear here."

### S07 · Accountant dashboard
- **Widgets:** "Collected today ₹3,42,000 · 57 receipts" (split by method in a `PieChart`); "Pending reconciliation: 2 payments" (→ reconciliation); dues ageing (0–15, 16–30, 31–60, 60+) as a bar chart with click-through; primary action `collectPayment` "Open fee counter".

### S08 · Student "Today"
- Timetable for today, homework due (with "Submit"), announcements, and the attendance % this month. Bottom tab bar on mobile.

### S09a · School admin first-login setup
A `Modal` with a `Wizard` opens on the school admin's dashboard until `onboardingCompletedAt` is set. Steps: school profile (name, affiliation, address, working days, logo), academic year dates and terms, classes with sections and seats, subjects, review. Each step saves on "Save and continue" and is prefilled from saved data, so closing and coming back resumes. "Finish later" or the close button hides the modal and leaves an info `Alert` on the dashboard with "Continue setup"; the modal opens again on the next visit. Classes, sections and subjects are optional steps. Fees are not part of the wizard: fee heads and structures need `fees.structure.update`, which the school admin does not hold, so the review step links to fee structures for the accountant. Later changes use Settings and Academics.

### S09 · School admin, librarian, transport manager and super admin dashboards
- **School admin**, top to bottom: the setup banner while first-run setup is open (S09a); four tiles (attendance today, active students, collected today, overdue), each linking to its page; "Needs your attention" (two thirds) beside "Upcoming events" (one third); attendance trend beside fee collection; admissions funnel for the current academic year (enquiry → applied → documents pending → assessment → offered → admitted, each count linking to the list filtered by that status) beside dues ageing; latest announcements beside collection by method. The one primary action is "Open fee counter". Each widget has its own loading, empty and error state, and the grid is one column below 688px. Not built: pending documents, TC requests and import jobs.
- **Librarian:** loans today, overdue count (→ list), primary action "Open circulation".
- **Transport manager:** routes at capacity, document expiries within 30 days, today's delay notices.
- **Super admin:** schools by status, onboarding checklist progress per school, platform error rate, SMS credit balance per school.

---

## Students

### S10 · Student list
- **URL:** `/students`. **Roles:** school_admin, principal, teacher (assigned sections only).
- **Components:** `Header` (counter "(1,176)", actions: `ButtonDropdown` "Actions" [Promote, Transfer section, Print ID cards, Export], `Button variant="primary"` "Add student"); `Table` with `PropertyFilter` (Class, Section, Status, Gender, Transport, Has dues), `Pagination`, `CollectionPreferences`. `Cards` on mobile.
- **Columns:** photo + name (link), admission no., class-section, roll no., primary guardian + phone, attendance % (this month), dues (₹), status (`StatusIndicator`).
- **Icons:** `students` (empty state), `add`, `export`, `promote`, `idCard`.
- **Empty:** "No students yet" + "Add students one by one or import them from a spreadsheet." + primary "Import students" + secondary "Add student".
- **Microcopy:** bulk bar "3 students selected".
- **Built so far:** name (a link to the profile), admission no., class-section, roll no., parent + phone and status; a status `Select` filter; "Add student" for roles with `sis.student.create`. Not yet: photo, attendance %, dues, `PropertyFilter`, bulk actions, import.

### S11 · Student profile
- **URL:** `/students/{id}?tab=`. **Roles:** per matrix; parents see a reduced version (no history or internal notes).
- **Components:** `Header` (photo, name, "7-B · Roll 12 · VWN-2026-00412" + `CopyToClipboard`, actions: "Edit", `ButtonDropdown` [Issue certificate, Transfer section, Transfer out, Print ID card, Download transcript]); `Container` with `KeyValuePairs` (DOB, gender, blood group, guardians, transport stop, house); `Tabs`: Overview · Attendance (calendar heatmap + list) · Academics (exam results, trend chart) · Fees (invoices + payments tables) · Documents (`FileUpload` + table with verify actions) · Guardians · Medical (restricted) · History (audit).
- **Icons:** `certificate`, `transfer`, `idCard`, `transcript`, `documents`, `guardians`, `auditLog`, `atRisk` badge (v2).
- **Security UX:** the Medical and Aadhaar fields are masked ("•••• 4821") with a "Show" button that logs a sensitive read and shows "Viewing is recorded in the audit log."
- **Error:** 404 as in the state patterns.
- **Built so far:** the header (name, "7-B · Roll no. 12"), and the tabs Overview (`KeyValuePairs`), Parents and History (roles with `audit.log.read`), synced to `?tab=`. `/students/new` is a single `Form` with Student, Parent or guardian and Address containers. Not yet: photo, edit, the action menu, and the Attendance, Academics, Fees, Documents and Medical tabs.

### S12 · Admission pipeline
- **URL:** `/admissions`. **Components:** `SegmentedControl` (Board | Table). The board view is a `Board` with one column per status, cards showing the applicant, the class sought and the documents progress ("3/5"). The table view has `PropertyFilter` (status, class, source, date).
- **Primary action:** `admissions` "New enquiry".
- **Detail (`/admissions/{id}`):** a `Steps` status timeline; `KeyValuePairs`; a Documents checklist (`Table` with Verify / Request actions); `Header` actions by status ("Schedule assessment", "Make offer", "Accept and enroll" (primary), "Reject").
- **Validation:** DOB gives an age that suits the class sought (a warning, not an error): "Age 5y 2m is below the usual 6+ for Class 1."

### S13 · Accept and enroll wizard
- **Steps:** 1 Section (`Tiles` with each section's strength "36 / 40" and class teacher) · 2 Fees (fee structure `Select` pre-filled, discounts auto-detected: "Sibling discount 10% applies (Kabir Mehta, 9-A)") · 3 Review (`KeyValuePairs`) → "Accept and enroll".
- **Success:** a `Flashbar` + redirect to the new profile.

### S14 · Promotion wizard
- **Steps:** 1 Choose class and target year · 2 Review students (a `Table` with inline `Select` per row: Promote to 8-B / Detain / Graduate / Leave; bulk "Set all") · 3 Confirm (a summary: 38 promote, 2 detain).
- **Validation:** the target year must exist with sections; a detained student must have a reason.

---

## Attendance

### S15 · Take attendance
- **URL:** `/attendance/take?section=&date=&period=`. **Roles:** teacher (assigned), school_admin.
- **Components:** `Header` with a section `Select`, `DatePicker` (future dates disabled, holidays marked) and the period (period mode); a sticky summary `Box` ("38 present · 2 absent · 0 late"); a `SegmentedControl` "Grid | List"; **List view (default on mobile):** a `Cards`-style list, each row with the photo, roll number and name, and a `SegmentedControl` (P / A / L) plus a "More" `ButtonDropdown` (Half day, Leave, Add note); **Grid view (desktop):** a compact tile grid, where clicking cycles the status; "Mark all present" and "Mark all absent" in the header dropdown; primary `Button` "Submit attendance".
- **Icons:** `attendance`, `qrAttendance` (v2 "Scan QR"), `offline`, `holiday`.
- **States:** loading shows the roster skeleton; empty "No students in 7-B yet. Ask the office to add students."; holiday: an `Alert` "Today is a holiday (Gandhi Jayanti). Attendance isn't needed." with no form; already submitted: read-only view + "Edit attendance" (within the edit window of the same day, then principal only, with a reason); offline: "Saved on this device. We'll sync it when you're back online."; success: "Attendance for 7-B submitted. 38 present, 2 absent. Guardians of absent students will be notified at 9:30 AM."
- **Keyboard:** ↑/↓ moves between students; P, A, L and H set the status; Ctrl+Enter submits.
- **Validation:** every student has a status (they default to present, so this is always true); a note is ≤ 200 characters.
- **Built so far:** one `Table` (roll no., name, a five-option `SegmentedControl` per student that Cloudscape turns into a `Select` on narrow screens), a section `Select` and `DatePicker` in the header, the live summary, "Mark all present", and "Submit attendance" / "Update attendance". Holiday, non-working day, future date, already submitted and read-only (principal) states show an `Alert`. Not yet: the grid view, notes, period mode, keyboard shortcuts, offline, and the absence-alert sentence in the success message.

### S16 · Attendance register
- **URL:** `/attendance/register?section=&month=`. A `Table` with students × days (sticky first column), cell values P/A/L/H/½ with `StatusIndicator`-coloured text + a letter (never colour alone); a totals column; the export action. On mobile: a per-student `Cards` list with the month %.
- **Built so far:** the students × days `Table` with the first two columns sticky, coloured letters (P, A, L, ½, Lv) explained by a legend line, H for holidays and — for non-working days, Present / Absent / Attendance % totals, a section `Select` and a month `DatePicker`, and the mobile `Cards`. Not yet: export.

### S16b · Holidays
- **URL:** `/calendar/holidays`, `/calendar/holidays/new`. **Roles:** school_admin and principal.
- **Components:** a `Table` (date, holiday name, an icon-only delete button with the holiday's name in its `ariaLabel`), "Add holiday" as the primary action, and a short `Form` (date, name).
- **States:** empty "No holidays yet"; success "Gandhi Jayanti added. Attendance is blocked on that day."; a warning instead when attendance was already taken that day; delete is confirmed in a `Modal` ("Delete holiday Gandhi Jayanti?").
- **Icons:** `holiday`, `delete`.

---

## Exams

### S17 · Exams and schedules
- `/exams`: a `Table` of exams (name, term, classes, status). `/exams/{id}`: `Tabs` Schedule (a `Table` of class × subject × date × max marks, inline edit) · Marks progress (`ProgressBar` per section-subject, "32 of 40 entered") · Report cards.
- **Icons:** `exams`, `grading`, `reportCard`, `marksEntry`.

### S17b · Grading schemes
- **URL:** `/exams/grading`. **Roles:** school_admin edits; principal and teacher read.
- **Components:** a `Table` (name, grade bands "A1 91–100% · A2 81–90% …", pass mark, "In use" `StatusIndicator`, and for the school admin the inline links "Edit" and "Use for grading"). "Add grading scheme" is the primary action and opens a `Modal` with Name, Pass mark (%) and an `AttributeEditor` of bands (Grade, From %, To %, Grade point, Description), pre-filled with the CBSE 9-point scale.
- **States:** empty "No grading schemes yet" with an info `Alert` "Grades use the CBSE 9-point scale (A1 to E, pass at 33%) until you add a scheme."; a validation error under the bands when they leave a gap or overlap; success "CBSE 9-point is now used for grading. 12 open marks were re-graded."
- **Icons:** `grading`, `add`, `edit`.

### S18 · Marks entry grid
- **URL:** `/exams/{id}/marks?class=&subject=&section=`. **Roles:** teacher (assigned), principal (moderation).
- **Components:** `Header` ("Half-Yearly 2026 · 7-B · Mathematics", status `StatusIndicator` "Marks open · closes 10 Oct"); a `Table` with inline editing (`editConfig`): Roll · Name · Theory (/80) · Internal (/20) · Total · Grade · Absent (`Checkbox`); a per-row save status (`StatusIndicator type="success"` "Saved" / `loading` "Saving" / `error` "Not saved – retry"); a footer summary "Class average 64.2 · Highest 96 · 3 absent"; primary "Submit for review".
- **Keyboard:** Enter saves and moves down, Tab moves right, Esc cancels a cell edit; typing a number starts editing.
- **Validation:** 0 ≤ marks ≤ max, up to 0.5 steps (a school setting), with the inline error "Must be between 0 and 80"; Absent clears the marks.
- **Submit for review (built):** "Submit for review" is the primary action once the marks are saved (disabled with an info `Alert` while changes are unsaved), confirmed in a `Modal`. Afterwards the teacher sees the section read-only with "You sent these marks for review." The papers table on `/exams/{id}` shows "Open for marks", "1 of 3 sections submitted", "Submitted for review" or "Locked". The principal's exam page has "Publish timetable" (later "Tell families about changes"), and the student and parent home shows an "Upcoming exams" table.
- **States:** locked: read-only, with an `Alert` "Marks are locked by the principal on 12 Oct. Ask the principal to unlock them for changes."; an autosave failure keeps the value in the cell with the error status and a "Retry" action; success: "Marks for 7-B Mathematics submitted for review."
- **Principal extras:** a `CartesianChart` distribution histogram, "Lock marks" (confirmation `Modal`: "Lock marks for 7-B Mathematics? Teachers won't be able to change them.").

### S19 · Report card generation and publishing
- A `Wizard`: Select exam(s) + sections → Check readiness (a `Table` of blockers: missing marks, missing remarks, with links) → Preview (a PDF preview of one student via an iframe) → Generate (a `ProgressBar` "Generating 312 of 1,176") → Publish (a `Modal`: "Publish results to 1,176 students and their parents? They'll be notified right away.").

---

## Homework

### S20 · Homework list and create
- **Teacher list:** a `Table` (title, sections, due, submissions "28/40", status). The primary action `homework` is "Set homework".
- **Create form:** Title (≤120), Sections (`Multiselect` of assigned sections), Subject (pre-filled), Instructions (`Textarea` with Markdown), Attachments (`FileUpload`, ≤ 5 × 10 MB), Due date (`DatePicker`, ≥ today), Graded (`Toggle` → Max marks), Allow late submissions (`Checkbox`).
- **Student list:** `Cards` grouped "Due today", "Upcoming", "Overdue", "Submitted"; the empty state uses `homework` 48px: "No homework due. Enjoy your evening!"

### S21 · Homework detail and submissions
- **Teacher:** `Tabs` Details · Submissions (a `Table`: student, status Submitted/Late/Missing, submitted at, marks; row click → the `splitPanel` with the attachments preview, marks `Input` and feedback `Textarea`, then "Save and next").
- **Student:** instructions + attachments + a submission area (`Textarea`, `FileUpload` with "Take photo" using `accept="image/*" capture="environment"`) + "Submit". Success: "Submitted to Ms. Nair at 5:42 PM."
- **As built (2026-11-27):** one page, `/homework/{id}`, with a "Homework" `Container` (set on, due, marking, late work, instructions, files) and below it either the teacher's "Submissions" table (counts in the description: "12 on time · 2 late · 5 checked · 3 missing") or the family's "{name}'s work" container. Evaluation opens in a `Modal` (not a split panel) with the work, Marks and Feedback, and "Save" / "Save and next". Students hand in with "Take photo" (a hidden native camera input, since Cloudscape's `FileUpload` can't request the camera) or "Choose files"; files already handed in show as a `TokenGroup` they can remove. A parent sees the work, status, marks and feedback, read-only. Wording: "Handed in" rather than "Submitted".

---

## Fees

### S22 · Fee counter
- **URL:** `/fees/counter?student=`. **Role:** accountant.
- **Components:** a large `Autosuggest` student search, autofocused (options show the photo, name, class, admission number and guardian); after selection: a `Container` student summary (`KeyValuePairs`: class, guardian, phone, concessions), and a `Table` of open invoices with selection (the oldest overdue preselected; columns: invoice no., installment, due date, amount, paid, balance, status); the payment panel: Amount (`Input`, pre-filled with the selected balance, editable for partial), Method (`Tiles`: Cash `cash`, UPI, Card `onlinePayment`, Cheque, Bank transfer), with the conditional fields (cheque number and bank, UPI reference), a Note; primary `Button iconSvg={svg('collectPayment')}` "Collect ₹12,500".
- **Recent:** the last 5 students served, shown as `TokenGroup` chips for quick re-selection.
- **States:** no dues: the `success` icon (32px) + "No dues for Aarav Sharma."; success: a `Flashbar` "Receipt RCPT/2026-27/000871 created for ₹12,500." with "Print again" and "Email to guardian", and the print dialog opens automatically (school setting).
- **Validation:** the amount must be > 0 and ≤ the total selected balance ("Amount can't be more than the ₹12,500 due. For advance payments, use Settings → Fees → Allow advance."); a cheque number is 6 digits.
- **Keyboard:** `/` focuses the search; Alt+C collects.

### S23 · Invoices, payments and receipts
- Standard collection pages (`Table` + `PropertyFilter`: status, class, installment, due date range, method). The invoice detail shows the line items, concessions, late fee, payments allocated and history. The payment detail has the receipt preview, the refunds (`Steps`), and actions: Print (`print`), Email (`email`), Request refund (`refund`). **No edit or delete action exists on receipts.**

### S24 · Dues and reminders
- A `Table` with ageing filters (a `SegmentedControl`: All, 1–15, 16–30, 31–60, 60+ days), the total outstanding in the header; select → "Send reminder" (`send`) → a `Modal` preview: channels, the rendered template per channel, the recipient count, the SMS credit estimate, and "Skipped: 12 guardians reminded in the last 72 hours."

### S25 · Parent checkout
- **URL:** `/fees/pay?invoices=`. A per-child `Container` of dues with checkboxes (all selected), the total, the concessions shown, and a primary "Pay ₹24,300" → Razorpay Checkout (modal) → a return page.
- **States:** pending "Confirming your payment…" (polls for up to 60 s, then "This is taking longer than usual. We'll notify you when it's confirmed; you won't be charged twice."); success: a receipt summary + "Download receipt"; failure: "Payment didn't go through. You haven't been charged." + "Try again".

### S26 · Fee structure editor
- A `Wizard`: Basics (name, year, classes) → Fee lines (an inline-editable `Table` of fee head × amount, with a GST column shown for taxable heads) → Installments (a `Table` label/due date/percent with the running total "must equal 100%") → Review → "Submit for approval".

---

## Communication

### S27 · Announcement composer
- **Form:** Title, Body (`Tabs` Write | Preview), Audience (`Tiles`: Whole school / Classes / Sections / Roles → a conditional `Multiselect`), Channels (`Checkbox` In-app (always on, disabled with `disabledReason` "Every announcement appears in the app"), Email `email`, SMS `sms`, Push `push`), Requires acknowledgement (`Checkbox`), Schedule (`DatePicker` + `TimeInput`, or "Publish now"), Attachments.
- **Reach preview** (live, in the side `Container`): "Reaches 164 parents and 172 students. SMS: 164 messages × 1 credit." plus a rendered SMS preview with a character count.
- **Primary:** "Publish" / "Schedule". Success: "Announcement 'PTM on 12 Oct' published to 336 people."

### S28 · Messages
- **Desktop:** a two-pane layout (thread list `Table` / `Cards` on the left in `AppLayout` content, the thread in the `splitPanel`). **Mobile:** list → thread.
- **Thread:** messages with the sender, time and read state; the composer is a `Textarea` + `attach` + `send`; a quiet-hours notice under the composer: "Ms. Nair will be notified at 7:00 AM."
- **Empty:** `messages` 48px, "No messages yet" + "Message your child's teacher" (parent).

- **As built (2026-11-27):** `/messages` is a `DataTable` of conversations (subject with the last message, with, about, last message time, "2 new") with "New message" and, for teachers, "Office hours" (a `Modal` with days and `TimeInput`s). "New message" is a `Modal`: about which child (a searchable `Select`), to (filled in when there is only one), subject, message. `/messages/{id}` shows the messages oldest first, "Automatic reply" on auto-replies, and a reply form; it refreshes every 20 s. The app has a Messages tab, a conversation screen with a composer, and a new-message screen with radio lists.

### S29 · Notifications drawer and page
- The drawer lists the latest 20 grouped by Today/Earlier, with unread styling (`Box fontWeight="bold"`) and "Mark all as read". Each item: the category icon, the title, a relative time and a link. `/notifications` has the full `Table` with a category filter.

### S30 · PTM booking (parent)
- Pick a child → the list of that child's teachers → for each, a `Cards` grid of free slots (time as the button label); booking → "Booked: Ms. Nair, 12 Oct 10:20–10:30, Room 204." Taken slots update live (a 409 conflict shows "That slot was just taken. Pick another.").
- **As built (2026-11-27):** `/ptm` lists meetings; the office sets one up in a `Modal` (title, sections, date, minutes per meeting, from, until, at school or online, room or link). `/ptm/{id}`: a family sees a `Container` per teacher with a button per free time, or "Booked: 10:20–10:30" with "Cancel booking"; staff see a slot table per teacher with who booked; the office can "Close bookings". Slots don't update live: a taken slot shows the 409 message and the page refreshes. In the app, open meetings appear as a card on the family home and open the same booking screen.

---

## Operations

### S31 · Library circulation
- **Components:** a scan `Input` (autofocus, `scanBarcode` icon button; barcode scanners type and press Enter); the member panel (`KeyValuePairs` + a current loans `Table`); the action result `Flashbar`.
- **Flow:** scan the member → scan books (each creates a loan) → "Done" clears the panel. A return is a single scan of the book when no member is selected.
- **States:** unknown barcode "No book or member with barcode 00923. Check the label or search manually."; limit reached (see US-10.1).

### S32 · Route detail (transport)
- `KeyValuePairs` (vehicle, driver, capacity bar "38 / 40"), a stops `Table` (order, stop, pickup, drop, students count), a students `Table`; actions: "Notify route" (`route`), "Edit stops"; v2: a live map tab.

---

## Settings and admin

### S33 · Settings
- A settings `SideNavigation` (School profile · Branches · Academic years · Users and roles · Notifications · Integrations · Data import and export · Audit log · Modules). Each section is a `Form` with `Container`s; save per section; unsaved-changes guard.
- **Branding:** a hex colour `Input` (Cloudscape has no colour picker, and a hex field is keyboard- and screen-reader-friendly) + a live preview `Container` showing a primary button and a link + the contrast check result ("Contrast 3.1:1: too low for buttons. Try #1F5FAD (4.8:1).").

### S34 · Users and roles
- A `Table` of users (name, roles as `Badge`s, scope, status, last sign-in); "Invite user" `Modal` (name, email/phone, role `Select`, scope `Select`); a detail view shows the permissions in effect (read-only list grouped by module, icon `roles`).

### S35 · Data import
- A `Wizard`: choose the type → download the template → upload (`FileUpload`, XLSX/CSV ≤ 10 MB) → validate (`ProgressBar`) → review (valid/invalid counts, an errors `Table`, "Download error file") → import → the done summary. The job continues if the user leaves.

### S36 · Audit log
- A `Table` (time, actor, role, action, entity (link), IP); `PropertyFilter` (actor, action, entity type, date range); a row expands via `ExpandableSection` to the before/after diff (`KeyValuePairs`, redacted fields shown as "Hidden (sensitive)"). Export CSV.

### S37 · Insights (v2)
- A `Table` of at-risk students (name, section, level `StatusIndicator` warning/error with text "Medium"/"High", top factor text, trend); row → the `splitPanel` "Why?" with the factor breakdown `KeyValuePairs` + mini-charts; actions: "Acknowledge", "Assign follow-up". A header `Alert type="info"`: "Scores are guidance to help you notice students early. They are never shown to students or parents."

---

## Android app (ADR-031, added on 2026-11-27)
React Native Paper (Material 3) with the orange accent, light and dark following the phone. Every screen has loading (a spinner), error (message and "Try again") and empty states, and pull to refresh. Status is always an icon and words (`StatusChip`).
- **M1 · Sign in:** password or phone code (`SegmentedButtons`). Phone code: mobile number with a fixed "+91", "Send code", then the 6-digit code (SMS autofill). Office roles are told to use the website.
- **M2 · Home** (tab "Home" for parents, "Today" for students and teachers): a family sees a chip per child, a "Report card ready" banner that opens the PDF, attendance %, homework (missing first, each with its status, tapping opens M3), today's classes, upcoming exams, fees due and coming-up events. A teacher sees "N pieces of work to check", today's periods and the homework they set with "28 of 40 handed in".
- **M3 · Homework:** title, subject and teacher, due date and marking, instructions, teacher's files (download and open). A student's card has "Your answer", "Take photo" (camera, shrunk on the phone), "Choose from gallery", chips for files with remove, "Hand in" / "Hand in again", and after checking, marks and feedback. A parent sees the same card read-only. A teacher sees the roster with statuses; tapping handed-in work opens M4.
- **M4 · Check work:** the student's answer and files, Marks (when graded), Feedback, "Save" and "Save and next" (the next unchecked piece).
- **M5 · Notifications:** newest 50, unread in bold with a filled bell, "Mark all as read"; a homework notice opens M3.
- **M6 · Profile:** name, school, role, children, "Sign out" (confirmed in a dialog; it warns when attendance sheets are still waiting to be sent, because signing out clears them from the phone).
- **M7 · Attendance (teachers):** an "Attendance" tab lists the teacher's sections; a section opens today's sheet, with "Whole day" and their periods as buttons. Everyone starts present: a tap on a student marks absent (and back), and the status button opens Present, Absent, Late, Half day, On leave. A count line ("38 present · 2 absent · 0 other") and "Mark all present" sit above the list, "Submit attendance" / "Update attendance" below it. Offline, the last copy of the sheet seen today opens with "Shown from this phone's last copy", and submitting saves it on the phone: "You're offline. Attendance you take is saved on this phone and sent when you're back online." A banner shows "2 sheets waiting to be sent" with "Send now"; a sheet the school refused (for example a day now locked) shows its reason with "Discard". Sheets are sent when the app opens, every 30 seconds while any wait, and straight after saving.

## School website (ADR-030, added on 2026-11-18)

- **Website (staff, `/website`, `website.manage`).** A header with the title, a status (Live or Offline), Preview (Open website once live) and Publish website or Take offline. One form, in containers: What visitors read (address, headline, one line, about), Contact details, Our teachers (a multiselect of teaching staff), Programmes, Facilities, What parents say and Extra pages (each an add-and-remove list), Online admission (a checkbox, and the classes taking applications), Look and sections (design, colour, and each section with a checkbox and Move up and Move down buttons), then Save changes as the one primary action. Below the form: Gallery (upload, caption, Move up and down, Remove), Teacher photos, Downloads (PDFs), Your own web address (domain, the two DNS records to add and Verify domain) and Visits in the last 30 days (page views, applications and a 7-day table). Gallery sits below it with its own upload, caption, a table with thumbnails and Remove. States: success alert after saving or publishing, field errors under each field, a form error at the top, an empty gallery message.
- **Public school website (`/site/{slug}`).** A multi-page site built from Cloudscape with the platform's theme and dark mode toggle. Every page has the platform's `TopNavigation` (school name and logo, the first three pages, a More menu for the rest, the theme toggle, Sign in and an Apply for admission button; on a phone it collapses into its menu) and a footer with the address, quick links and contact details. The home page has a `ContentLayout` hero (the first gallery photo beside the headline when there is one), a facts `Container`, an `Alert` with the newest notice, a short sample of each section with a button to its own page, and an admissions invitation. Each section has its own page (About, Programmes, Facilities, Notices, Events, Teachers, Parents say, Gallery, Downloads, Contact) with a `BreadcrumbGroup` and title. A section with nothing to show has no page and no link. A signed-in manager sees an `Alert` on a draft.
- **Notices (`/news`, `/news/{id}`).** Every public notice, newest first, with each title linking to the notice in full. The home page's notices section links to both.
- **Text page (`/p/{page}`).** One of the school's own plain-text pages.
- **Apply (`/site/{slug}/apply`).** Child (name, birth date, gender, class, previous school), parent or guardian (name, relation, mobile, email), a consent checkbox and Send application. Each error sits under its field; success shows the application number in a status region; a failed send shows an alert and keeps what was typed.
- **Setup wizard, School profile step:** a Website address field beside the affiliation number.
- **Setup wizard layout ([ADR-029](23-decision-log.md#adr-029-first-login-setup-wizard-for-the-school-admin)):** a rail on the left in the Sanchalix accent gradient (darkest brown to deep orange, with an orange glow at its foot) holding the logo, title, numbered steps (reached steps are clickable, the current one is marked) and the step's illustration standing on its bottom edge; on the right the step count and heading, a scrolling body with the step, and a footer with Finish later on the left and Back and Save and continue (Finish setup on the last step) on the right. A failed save shows an error alert above the step. Below 688px wide the step list and illustration are hidden.
- **Contact section** always shows the school's address with an Open in Maps link (a new tab), then phone and email when set.
- **Announcement and event forms:** a Show on the school website checkbox (announcements only for the whole school).

## Built on 2026-10-05

- **Navigation** is grouped: People (Students, Admissions, Staff), Academics (Classes, Subjects, Timetable, Attendance, Homework, Holidays), Fees and Communication. The user menu has Profile and Sign out.
- **Student profile:** Edit and Withdraw student in the header (school admin); tabs Overview, Parents, Attendance, Fees, History. `/students/[id]/edit` reuses the Add student form without the section and guardian parts.
- **Import students** (`/students/import`): download the template, choose a CSV, Check file, then Import. Row errors are listed with row, column and problem.
- **Admissions** (`/admissions`, `/admissions/new`, `/admissions/[id]`): a list filtered by stage in the URL, a detail page whose primary button is the next stage, and a dialog that asks for the section and address when admitting.
- **Attendance report** (`/attendance/report`, in the Academics navigation): From and To date pickers in the URL, three totals (average, sections with attendance, students below the line), a table of students below 75% (lowest first, each linking to the student's Attendance tab) and a By section table whose rows link to the register.
- **Reports** (`/reports`, in the Administration navigation): links to the other reports, then Admissions and Staff, each as three totals and small count tables. Stage rows link to the admissions list filtered to that stage.
- **Export:** every Export button is a dropdown with CSV file and Excel workbook.
- **Receipt:** Open PDF beside Print receipt opens the PDF in a new tab. `/verify/receipt/...` is the public page the QR code leads to.
- **Portal home:** a Receipts table (receipt no., date, amount) under the fees table, each number opening its PDF in a new tab. Shown only when there is at least one receipt.
- **Discounts:** an approved student discount has Withdraw, which asks for confirmation because it changes invoices; a withdrawn one shows a stopped "Withdrawn" status.
- **Exams:** the New exam dialog has a Term select when the year has terms, and the list has a Term column.
- **Import staff** (`/staff/import`) and **Import opening balances** (`/fees/invoices/import`): the same screen as Import students (template download, check, then import, with a table of rows to fix), reached from Import staff on the Staff list and Import opening balances on Fee structures.
- **Settings, Terms tab** (`/settings?tab=terms`): an `AttributeEditor` of the current year's terms (name, starts on, ends on) with its own Save.
- **Settings, Notifications tab** (`/settings?tab=notifications`): Quiet hours start and end with its own Save.
- **Settings, Attendance tab** (`/settings?tab=attendance`): Send absence alerts at (a time), with its own Save. **Leave tab** (`?tab=leave`): days a year for casual, sick and earned leave.
- **Staff form, Qualifications:** an `AttributeEditor` of degree, institution and year (up to 8); the profile lists them in a table.
- **Timetable:** Tell everyone beside the section picker notifies the section's teachers, students and parents, and the alert says how many were told.
- **Staff profile and fee reports:** the staff profile has a History table (when, who, what) for roles that can read the audit log. Fee reports adds a Billing this year block: billed, concessions and late fees as totals, then billed by fee head, concessions by discount and still owed by class.
- **Staff check-in:** Check-in code on Staff attendance opens `/staff/attendance/qr`, a large QR code for today with Print. A staff member who scans it lands on `/checkin` with one Check in button and, afterwards, the time recorded.
- **Dashboard, every role:** Coming up (the next events and holidays) and, for staff, My leave (balances with a link to apply) sit beside the latest announcements, so a librarian or transport manager, who have no module screens yet, still have a home page worth opening.
- **User menu:** a person with roles in more than one school sees Switch to {school} beside Switch to {role}.
- **Profile, for a parent:** a Text messages block with a toggle for fee reminders; absence alerts and sign-in codes are shown switched on and can't be changed.
- **Subjects by class:** a second table on the Subjects page, one row per class with its subjects ("All subjects" when none are set) and Edit, which opens a `Multiselect` in a modal.
- **Optional subjects:** Add subject has an Optional subject checkbox and the table a Taken by column (Whole class or Chosen students). A student's profile Overview has an Optional subjects block, a `Multiselect` with Save, shown when the class offers any.
- **Announcement scheduling:** the New announcement form has two optional dates, Publish on and Show until. The list shows "Scheduled for {date}" with a pending `StatusIndicator` for one that is waiting, and "Shown until" or "Ended" under the published time for one with a last day.
- **Users and Profile:** Users has Remove role beside Add role for anyone with more than one role. The Profile sessions table has Sign out on every device but the current one.
- **Discounts and late fees** (`/fees/discounts`): three parts. Automatic discounts (sibling %, staff ward %) and Late fee (amount, grace days) are each a `Container` with its own Save, read-only for anyone but the accountant. Student discounts is a table (student, discount, value, reason, status) with Add student discount (the primary action, a modal that takes the admission number) and, for the principal, Approve and Reject on pending rows. Fee heads has a Discounts apply toggle per head.
- **Blog** (`/blog`, `/blog/[slug]`, public): a grid of post cards (a picture on top, a thin header row with the topic on the left and the reading time on the right, then title and summary, and a footer with the date, each part divided by a line; the whole card is one link and changes background on hover or focus; the picture is the post's cover image, or a stand-in borrowed from the page banners when it has none) and a post page with a header (topic, reading time, title, summary, date), the cover (the same picture as the card), the article, tags as badges, three more posts as cards and the sign-in call to action. The page title, description and keywords come from the post's SEO fields (the title and summary when those are empty), and its JSON-LD, if any, is added to the page. Posts are written and published in the platform panel (Blog, `/console/blog`: a table of posts with status and date, and one full-width editor page in three columns: the left holds title, summary (the excerpt), web address, topic, tags, cover image and Delete post; the middle is the rich text editor; the right holds status, reading time, author, created and updated dates, publish date, the SEO title (60 characters) and description (160), focus keywords, a search preview and the JSON-LD schema with a Format button. The page fills the console's content area edge to edge under the shell's header, with the toolbar in a row across the top. Publish or Unpublish (on an existing post) and Save sit at the top of the right column, and Save keeps you on the page; leaving with unsaved changes asks the browser to confirm. The editor's toolbar has text style (paragraph, headings 2 to 4), bold, italic, underline, strikethrough, lists, quote, link, remove link, image, table (insert, add or delete rows and columns), alignment, undo, redo and clear formatting. Pictures are uploaded from the toolbar, pasted or dropped, and show a loading state while they upload), and only published posts dated today or earlier appear here. Every marketing page shares one header and footer (`PublicPage`), with Guide and Blog in both.
- **Guide** (`/guide`, public): one page that explains the platform, with a left side navigation (`SideNavigation`, grouped Platform, By role, By module and Good to know) and the sections in a single column beside it. The page is static, so it has no loading, empty or error state. The nav stays in view while the page scrolls and highlights the section being read; a link such as `/guide#fees` opens that section below the sticky header. Under 900px the nav moves above the content inside an expandable "On this page" section. Each section is a `Container` with a title, a one-line summary and a short list, and eight of them (overview, signing in, finding your way around, getting started, privacy, attendance, fees, exams) open with a flat diagram from `public/guide/` (shapes only, no words, with the explanation as its alt text); module sections end with who uses them. Only features that are built today are described. All copy is in `marketing.guide` in the `en` catalogue.
- **Page banner:** every page in the side navigation opens with a dark gradient band, edge to edge and flush under the breadcrumb row with rounded bottom corners, holding the page title and a one-line description ([ADR-022](23-decision-log.md#adr-022-a-banner-on-the-main-pages)); the page's own heading below it is an `h2`.
- **Staff profile** (`/staff/[id]`): opened from the name in the staff list. Details, a Teaching this year table (subject, sections, periods a week) and leave balances; Edit in the header for roles with `hr.staff.update`.
- **Admission documents:** the detail page has the same Documents table and upload form as the student profile. While a required document is unverified an info alert lists what is missing and the admit button is disabled with the reason "Verify all required documents first (2 remaining)".
- **Subjects** (`/academics/subjects`) and **Timetable** (`/academics/timetable?section=`): a periods-by-days grid per section; the office sets or clears a period in a dialog.
- **Homework** (`/homework`, `/homework/new`).
- **Leave** (`/leave`, `/leave/new`): staff see their own requests; the principal and school admin see all and decide in a dialog with an optional comment.
- **Certificates** (`/students/certificates`): a table of issued certificates (number, kind, student, admission no., class, date) with a kind filter and search, newest first. Issuing starts from the student: **Issue certificate** on the profile opens a dialog with the kind (bonafide is offered only for a current student), then the purpose or the conduct; Issue opens the certificate. **A certificate** (`/students/certificates/{id}`) shows what it says and its details, with Download PDF (the PDF has the school, title, number, date, statement, signature lines and a QR code). Parents and students see their certificates under Certificates on their home page.
- **ID cards:** **Print ID card** on a current student's profile, and **Print ID cards** on the student list (a dialog to choose the section). Both open a PDF of bank-card-sized cards, eight to an A4 page.
- **View as** (console, school page): a dialog with the role, a reason and an "Emergency access to personal data" checkbox that adds a warning. While viewing, every school page opens with a warning banner (an error banner for emergency access) naming the school, the role and the end time, with Exit View as. Anything that would change data answers "You are viewing this school read-only".
- **Payroll** (`/staff/payroll`): a table of runs by month (status, staff paid, net pay, people needing attention) with "Run payroll" (accountant) opening a dialog with a month picker; below, a Salaries table of everyone payroll would pay (monthly pay or "No salary set", bank account added or missing, "Edit salary"). Empty states for both.
- **Payroll run** (`/staff/payroll/{month}`): the status, an info alert saying the next step, a warning alert listing people with no salary or no bank account (each with Fix), totals in key-value pairs, and a payslip table (paid and unpaid days, gross, deductions, net, View payslip). Actions by status and role: Compute again (accountant, while waiting for approval), Approve (principal), Mark as paid (accountant, after approval, with a confirmation because it releases payslips and locks the run), Download bank file (approved or paid).
- **Salary** (`/staff/{id}/salary`, accountant; also "Salary and bank" on the staff profile): the lines of monthly pay (name, earning or deduction, amount, remove, add a line; Basic, HRA and PF to start), the date it applies from, and the bank account (name, number, IFSC). Field errors sit under each field.
- **My payslips** (`/payslips`, every member of staff): released payslips by month with paid and unpaid days, gross, deductions, net and Download. Empty until the first paid month; a user with no staff record is told to ask the office.
- **Student profile actions:** an Actions menu with Change section, Transfer out and Withdraw student, next to Edit. Transfer out asks for the reason, warns with the unpaid amount and a link to the fee counter when fees are due, and opens the certificate. A transferred student's profile has a Transfer certificate button.
- **Transfer certificate** (`/students/[id]/transfer-certificate`): certificate no., date of issue, student and parent names, admission no., date of birth, class last studied, academic year, date of and reason for leaving, whether dues are paid, and three signature lines. Print is the primary action; the shell is hidden on paper.
- **Report cards** (`/report-cards?section=`, `/report-cards/[id]`): a section's students with card status and remarks; Generate cards (school admin), Remarks per row, Publish (principal); the card page prints without the app shell.
- **Exams** (`/exams`, `/exams/[id]`, `/exams/[id]/marks?paper=&section=`): the exam list, an exam's papers with Lock, Unlock and Publish results, and a marks sheet with a number field and an Absent checkbox per student and one Save marks button.
- **Staff attendance** (`/staff/attendance?date=`): one row per staff member with a segmented control; approved leave is pre-filled and badged.
- **Settings** (`/settings?tab=school|periods`): School (profile and working days) and Bell schedule (an `AttributeEditor` of periods with `TimeInput`), each with its own Save changes.
- **Export CSV** button on the Students, Dues and Payments tables.
- **Users** (`/users`, `/users/new`): the temporary password is shown once in a success alert with a copy button. The Role column lists every role a user holds; Add role opens a modal with the roles they don't have yet.
- **Profile** (`/profile`): a "Where you're signed in" table of signed-in devices with Sign out other devices.
- **Attendance register:** Export CSV downloads the section, month and period on screen.
- **Dashboard, Needs your attention:** also lists pending staff leave, offered admission seats, exam papers past their date with marks not locked, and draft report cards, each only for a role that can act on it.
- **Student profile, Portal access tab:** the student and each guardian with their account email or "No account", and Create account.
- **Home for students and parents:** a summary (attendance, fees due, homework due), today's classes, homework, fees to pay, coming up. Parents with several children get a child selector in the header.
- **Calendar** (`/calendar/events?month=&view=`): a Month grid (the default, Monday first, seven square days a week, each listing its events and holidays; an editor opens an event by its title) or a List, chosen with a `SegmentedControl` that is kept in the URL, with Previous and Next; Add event in a dialog.
- **Promotion** (`/promotion`): first a form to plan the next year; then a section picker and a table with a decision per student; Close year in the header, enabled when nobody is left in the current year.
- **Profile** (`/profile`): account details, density, change password.

## Added on 2026-10-21

- **Platform console (super admin).** Its own navigation: Platform overview, Schools, Platform audit log. *Overview* shows tiles for active, being set up and paused schools, active students, staff and people with a sign-in. *Schools* is a table (school, code, board, city, status, students, added) with cursor pagination and one primary action, Add school. *Add a school* is a form in two containers (the school, then its first admin) and ends on the one-time temporary password with a link to the school. *A school* shows its overview, its admins (with New temporary password) and one status action: Switch on while being set up, Pause school (with a required reason) while active, Switch back on while paused. *Platform audit log* lists what platform staff did, newest first, with Older entries.
- **Settings, Your data tab:** Download everything (ZIP) with a note of what is left out.
- **Settings, School tab:** Move due dates off holidays beside the working days.
- **Staff profile:** a Documents table with upload (ID proof, qualification certificates, letters), verify and delete, like a student's. The Staff attendance page has a Monthly register button; the register is a month grid with letters, counts and an export.
- **Announcement form:** an Attachments upload (up to 3 files) and, beside In the app, Email and Text message checkboxes. The announcement page shows the files as links.
- **Profile:** an Announcements by email and text container with two toggles.
- **Marks sheet:** Fill from a file (a modal with a downloadable class list, a file upload and a line-by-line check) and a History table.
- **Reports:** an Exam results table with an exam selector.
- **Transfer certificate:** Download PDF beside Print.
- **Calendar:** exams appear beside events and holidays.

## Form validation rules (shared)

| Field type | Rule | Error text |
|---|---|---|
| Required | Not empty after trimming | "Enter the student's first name" (a specific noun) |
| Phone (IN) | 10 digits starting 6–9 | "Enter a 10-digit mobile number" |
| Email | RFC 5322 basic | "Enter an email address like name@example.com" |
| Date of birth | Past date; age 2–25 for students | "Date of birth must be in the past" |
| Money | ≥ 0, up to 2 decimals in rupees; stored as paise | "Enter an amount in rupees, like 12500 or 12500.50" |
| Marks | 0 ≤ x ≤ max | "Must be between 0 and 80" |
| Files | Type and size | "This file is 14 MB. Upload a file up to 10 MB." |
| Pincode | 6 digits | "Enter a 6-digit pincode" |
| Dates in a range | End ≥ start | "End date must be on or after the start date" |

Errors show on blur for format and on submit for required fields; on submit, the first invalid field is focused, and a `Form errorText` summarises "Fix 2 fields to continue."
