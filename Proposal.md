# Project Proposal
## Era Phase ERP — Desktop Once Edition

**Prepared for:** Your School  
**Prepared by:** Era Phase  
**Proposal date:** 20 November 2026  
**Edition:** Windows desktop, locally installed

## 1. Executive Summary

Era Phase ERP is a school-management system that brings student administration, academic
operations, attendance, finance, staff management, and school resources into one application.
The Desktop Once edition is packaged as a Windows installer and runs its application services and
PostgreSQL database on the school's computer. Core records are stored locally, and routine ERP
work does not depend on a cloud subscription or a continuously available internet connection.

The proposed solution is intended to give the school a consistent place to maintain its records,
complete daily administrative work, and review operational summaries. External services—such as
online fee collection, email, or third-party media—are optional integrations and require internet
access and the relevant provider setup.

## 2. Objectives

- Consolidate student, staff, academic, attendance, fee, payroll, and resource records.
- Reduce repeated paper registers and disconnected spreadsheets.
- Make student and staff information searchable and easier to update.
- Support class-wise academic administration, attendance, examinations, and reporting.
- Provide traceable fee, payroll, inventory, library, and hostel records.
- Keep core ERP data on the school's locally managed Windows computer.
- Provide a desktop installer and local database setup suitable for school operations.

## 3. Product Configuration and Scope Note

This proposal describes the wider Era Phase ERP feature set and gives a page-by-page account of
its functions. The current Desktop Once build opens a local administrator workspace and its
navigation does not expose every page available in the wider multi-role ERP. Section 6 therefore
identifies pages that are hidden, limited, or dependent on an additional configuration in the
current Desktop Once edition. Their inclusion in the delivered desktop build should be confirmed
as part of final scope approval.

## 4. Detailed Functional Scope — Administrator Workspace

### 4.1 Dashboard

The dashboard gives school management a high-level view of day-to-day operations. Depending on
the records maintained, it can present:

- Student population and class-wise strength.
- Fee demand, collections, outstanding balances, and recovery trends.
- Attendance summaries and staff attendance status.
- Monthly or date-range finance analytics.
- Quick access to commonly used management pages.

### 4.2 Student Desk

#### Student Management and Admission

- Create and maintain a student record, including name, admission number, date of admission,
  date of birth, gender, contact details, addresses, category, religion, and prior-school details.
- Record parent or guardian information, emergency contact details, and whether the student lives
  with parents or a guardian.
- Store relevant student, parent, and guardian identity references where required by school policy.
- Assign students to classes, sections, and roll numbers.
- Configure and upload required student documents, such as PDF and image files.
- Search and review student records; open an individual student profile for further details.
- Import student records in bulk from supported spreadsheet formats and export roster data.
- Update selected fields from a re-imported sheet without replacing unrelated information.
- Arrange or re-sequence roll numbers by class where required.

#### Student Assigning and Sibling Assigning

- Allocate students to the appropriate class and maintain their class placement.
- Link siblings into a family group so related student records can be handled together.
- Use the family relationship for relevant account and fee workflows where enabled.

#### Student Profile, Class Detail, and Student Ledger

- Review an individual student's profile, academic placement, contact details, and stored
  documents.
- Open a class roster and review class strength, assigned class teacher, student details, and
  class-level records.
- Review a student's class-wise fee ledger, including assigned, paid, pending, and cleared
  balances, along with payment entries and receipt references.
- Review historical or alumni fee records where those records have been retained.

### 4.3 Class Desk and Academic Setup

#### Class Management

- Create and maintain the school's class structure.
- Review class cards showing class strength and assigned class teacher.
- Open a class detail view to access its roster and class-specific academic information.

#### Section Management and Stream Management

- Maintain sections within the school's class structure.
- Configure academic streams and associate them with applicable classes.
- Keep class, section, and stream information consistent across student assignment and reporting.

#### Class Preferences

- Define the order in which classes appear in the ERP.
- Keep class ordering consistent in relevant lists and academic workflows.

#### Subject Management

- Maintain the school's subject catalogue.
- Map subjects to the relevant classes and academic structure.
- Support subject information used by class, timetable, and examination workflows.

#### Timetable

- Create and maintain named timetables for the school.
- Define periods and their time ranges.
- Populate a class-by-period grid with subject, teacher, and room information.
- Review the applicable timetable in the relevant portal where that portal is enabled.

### 4.4 Faculty Desk and Employee Desk

#### Teacher Management and Teacher Profile

- Create, search, edit, and review teacher records.
- Maintain contact and profile information, identity details, qualifications, and work experience
  where applicable.
- Import or export teacher records using supported spreadsheet workflows.
- Review a teacher profile and its class or subject assignments.

#### Teacher Assignment

- Assign teachers to applicable classes, subjects, or class-teacher responsibilities.
- Keep assignment information available to classroom, attendance, and academic workflows.

#### Employee Management and Employee Assignment Management

- Create and maintain non-teaching employee records and designation information.
- Search employee records and review individual employee profiles.
- Assign employees to relevant responsibilities or departments.
- Use employee records as the basis for attendance and payroll administration.

#### Clerk Management and Clerk Profile

- Maintain clerk profiles and administrative office records in the wider ERP.
- Review individual clerk information and assigned responsibilities.
- **Desktop Once status:** Clerk Desk and Clerk Management pages are not currently exposed in the
  Desktop Once administrator navigation; confirm whether these are to be enabled for delivery.

### 4.5 Attendance

- View student and staff attendance records by date and relevant class or staff group.
- Search attendance rosters and review present, absent, late, or other configured attendance
  statuses.
- Mark attendance for individual students or use bulk present/absent actions for a roster.
- Review attendance summaries and staff attendance reports.
- Configure attendance windows and, where used, school location/geofence and related attendance
  controls, including supported Wi-Fi or QR rules.
- Support staff clock-in/clock-out validation using configured location or device checks where
  enabled and supported by the device.
- Review and correct records through authorized administrative workflows.

### 4.6 Examination Desk

#### Exam Creation and Paper Creation

- Create examinations and examination papers.
- Maintain exam names, academic context, paper content, schedules, and related records.
- Prepare paper content for the relevant class or subject.

#### Paper Analysis and Paper Approval

- Review submitted examination papers.
- Support a paper workflow that can move through draft, submission, review, and approval or
  rejection, including reviewer comments where configured.

#### Marks Management and Report Card Management

- Enter and maintain student marks against the relevant examination and subject.
- Review class-level marks and examination results.
- Generate or manage report-card information from recorded examination data.
- Publish and manage board-result documents, including related PDF files, where applicable.

### 4.7 Finance and Payroll

#### Finance Dashboard

- Summarize online payment activity, including verified, pending, and failed transactions where
  the online payment gateway is configured.
- Provide access to manual fee collection, payroll, online fee settings, and transaction history.

#### Manual Finance, Fees Receipt, Class Finance List, and Student Ledger

- View finance summaries including total demand, collected fees, pending dues, and recovery
  status.
- Filter student fee records by class and search using relevant student or guardian details.
- Assign fees to students and maintain a class-wise fee ledger.
- Record full or partial counter payments and allocate collected amounts against outstanding
  balances using the configured class-order waterfall, starting with the earliest unpaid class.
- Review family or sibling fee information where linked records are available.
- Generate and print fee receipts with receipt number, date, payer, payment mode, and allocation
  details.
- Send fee reminders to students with pending balances through the in-app notification workflow;
  email or WhatsApp sharing requires internet access and the relevant service.
- Share receipts by email or WhatsApp where the corresponding service is available.
- Retain payment history and review student or class fee summaries.

#### Manual Payroll and My Salary

- Maintain salary rates for teachers, clerks, and employees.
- Set a salary change to take effect from a selected month.
- Review month-wise salary, paid amounts, pending amounts, and staff payroll summaries.
- Record salary payments against selected months or settle outstanding salary balances.
- Capture payment mode and accounts notes.
- Generate salary slips and, where configured, send them by email.
- Provide staff with their own salary information in the applicable portal.

#### Online Fee Payments and Payment Transactions

- Connect student fee checkout to the configured payment gateway.
- Allow eligible students to select an amount up to the relevant outstanding balance.
- Verify payment results before updating fee records and issuing a receipt reference.
- Review transactions by status, student, admission number, class, amount, and payment date.
- Store gateway credentials through the supported protected configuration workflow.
- **Connectivity requirement:** Online checkout, gateway verification, and transaction updates
  require internet access and an active payment-provider account. Manual fee collection remains
  the local alternative.

### 4.8 Stock Management

#### Stock Dashboard

- Review stock summary information, available quantities, and inventory activity.
- Identify items requiring replenishment using configured reorder levels.

#### Stock Item Register and Stock Categories

- Maintain item names, SKU, descriptions, units, category, unit cost, storage location, and
  reorder level.
- Add and edit stock categories and activate or deactivate categories.
- Search the stock register and archive items while retaining their transaction history.

#### Stock Suppliers

- Maintain supplier names, contact persons, phone numbers, email addresses, addresses, and notes.
- Select suppliers for stock receipts where applicable.

#### Stock Inward and Stock Issue

- Record goods received into inventory, including supplier, quantity, unit cost, reference, and
  notes.
- Record stock issued, including destination or department, purpose, counterparty, quantity, and
  reference details.
- Maintain stock quantities through recorded movements rather than untracked changes.

#### Stock Ledger

- Review item movement history.
- Filter transactions by item, movement type, and date range.
- Keep a traceable record of inward and issued quantities.

### 4.9 Library Management

#### Library Dashboard

- Review library summary information, catalogue activity, current loans, and fine status.

#### Book Catalogue and Library Members

- Add, edit, search, and maintain book records, including ISBN, title, author, publisher,
  category, shelf location, description, and copies.
- Maintain a catalogue of students and other eligible library members.
- Activate or deactivate catalogue records where required.

#### Issue & Return and Circulation Ledger

- Issue available books to eligible members and record due dates and notes.
- Review open loans, record returns, and track overdue circulation.
- Search loan records and filter circulation history by status.
- Export circulation records where supported.

#### Fine Management and Library Settings

- Review fines associated with overdue or applicable loans and record fine payments.
- Configure the standard loan period, maximum active loans, and fine calculation settings.

### 4.10 Hostel Management

#### Hostel Dashboard and Hostel Register

- Review hostel occupancy and operational summaries.
- Register hostel facilities, hostel type, address, warden name, and contact details.

#### Room Management and Room Allocation

- Maintain rooms by hostel, room number, floor, room type, and bed capacity.
- Review room and bed availability and update relevant room or bed status.
- Allocate a student to an available bed and record expected checkout information and notes.
- Review current resident information and search resident records.

#### Hostel Residents, Hostel Attendance, and Hostel Ledger

- Review residents and their current hostel placement.
- Record and review hostel attendance for a selected date.
- Review active and historical allocations, including checkout and allocation status.

### 4.11 Documents, Identity, and Certificates

#### Documents Management

- Configure required document checklists separately for applicable school roles.
- Add or remove document requirements used during profile or admission workflows.
- Review which document fields are required for each role.

#### ID Card

- Search students and staff by name, ID, class, or role.
- Generate printable identity cards from stored profile information.

#### Transfer Certificate, Study Certificate, and Certification

- Prepare student transfer and study certificates using student and school records.
- Create or print supported certificates and maintain the information used for certificate
  generation.
- Verify the selected student and relevant academic details before producing a certificate.

### 4.12 Settings, Roles, and Administration

#### Settings

- Configure school branding, including the displayed school name and logo.
- Manage academic-session selection and session details where available.
- Review and maintain applicable system configuration for the local school installation.

#### Roles Management

- Review available staff designations.
- Grant or restrict module/page access by designation using no-access, read-only, or
  administrative access levels where supported.
- Review permission assignments before saving changes.

#### Profile and About Us

- Review the current local administrator profile and school/product information.

#### Modules Store

- Review the module catalogue and any published module information.
- **Current status:** The marketplace page indicates that purchases are not enabled in the school
  portal. Module purchasing should not be assumed to be part of the Desktop Once purchase.

## 5. Wider ERP Role Portals

The wider Era Phase ERP codebase includes role-specific pages in addition to the local
administrator workspace. These are listed here so the school can identify the intended user
experience. Their availability in the standalone Desktop Once installer must be confirmed before
they are treated as included deliverables.

### 5.1 Clerk Portal

- **Dashboard:** office-facing operational summary and navigation.
- **Student Management, Student Profile, Student Assigning, and Sibling Assigning:** support
  admission-office student record maintenance, class allocation, profiles, and family linking.
- **Class Management, Class Preferences, Section Management, Stream Management, and Subject
  Management:** maintain academic organization within the permissions granted.
- **Attendance:** access attendance controls and mark or review authorized records.
- **Documents Management:** configure or manage document checklists and student documents.
- **Examinations:** access permitted exam, paper, marks, and results workflows.
- **Timetable and Academic Calendar:** view or maintain schedules and published academic
  calendar information as authorized.
- **ID Card and Certificates:** access student identity-card and certificate workflows.
- **Leave Requests, Notices, Events, and Meetings:** review or process school operational items
  when enabled.
- **Profile, Settings, My Salary, and Vault:** provide applicable staff self-service pages.

### 5.2 Teacher Portal

- **Dashboard:** teacher-focused overview with class and schedule information.
- **My Class:** review assigned class roster and class information.
- **Attendance:** mark attendance for assigned students and record the teacher's own attendance
  where configured. Location validation may apply to clock-in.
- **Timetable and Academic Calendar:** review assigned periods and school calendar information.
- **Examinations, Paper Analysis, and Marks Management:** access permitted examination
  information and marks workflows for assigned classes.
- **Assignments:** teacher assignment management is represented in the wider platform; the
  current portal route may display a “coming soon” page.
- **Applications:** teacher application workflow is represented in the wider platform; the
  current portal route may display a “coming soon” page.
- **Leave Requests, Events, Meetings, and Notices:** access relevant school communication and
  participation pages where enabled.
- **ID Card, Profile, Settings, My Salary, Certification, and Vault:** staff self-service and
  personal record access.

### 5.3 Student Portal

- **Dashboard:** student-specific summary and shortcuts to academic information.
- **My Class:** view class and subject information.
- **Timetable and Academic Calendar:** review class schedule and published school calendar.
- **Attendance:** view personal attendance information.
- **Examinations:** view available examination schedules and published results.
- **Fees:** review the student's own class-wise assigned, paid, and pending balances; online
  checkout is available only when the payment gateway is configured and internet is available.
- **Assignments:** view assignment information and submit work where enabled.
- **Application and Leave Requests:** submit school applications or leave requests and review
  their status where enabled.
- **Events, Meetings, and Notices:** review school communications, participate in applicable
  events, and access meeting information.
- **ID Card, Profile, Settings, Certification, and Vault:** view personal school identity and
  profile information, manage applicable settings, access certificates, and use the personal
  document vault.
- **Family accounts:** linked sibling records can be switched where family-account access is
  configured.

### 5.4 Employee Portal

- **Attendance:** record or review the employee's own attendance where the device and school
  attendance policy allow it.
- **Notices and Academic Calendar:** access applicable school announcements and calendar
  information.
- **Payroll:** review the employee's own salary information and salary slips.
- **ID Card:** access the employee's identity card.
- Additional administrative pages may be available only when explicitly granted by an
  administrator through designation permissions.

## 6. Modules Hidden, Limited, or Requiring Confirmation for Desktop Once

The current Desktop Once navigation hides or limits some pages that are present in the wider ERP.
The pages below are described for completeness but should be treated as **not included in the
currently exposed Desktop Once administrator menu unless specifically confirmed and enabled**.

### 6.1 AI Assistant

- Provide a conversational interface for supported school ERP questions and actions.
- Support voice interaction where the required device and service are available.
- Offer defined actions such as fee-related operations or notice workflows when enabled and
  authorized.
- Record applicable AI-desk actions in the system's audit trail.
- **Connectivity and scope:** AI capabilities may depend on external services and are not part of
  the offline core workflow.

### 6.2 Academic Calendar

- Upload, replace, and remove the school's published academic calendar document.
- Preview the calendar PDF and make the published version available in supported portals.

### 6.3 Applications

- Allow students to submit applications and review their status.
- Route eligible applications through class-level consensus voting and an administrator response.
- Support replies or follow-up messages on an application where enabled.
- **Current status:** Some portal routes currently display a “coming soon” page; confirm
  implementation and desktop availability before including this workflow in the delivered scope.

### 6.4 Assignments

- Allow teachers or administrators to create assignments with descriptions, due dates, and
  attachments where available.
- Allow students to view assignments and submit work where the portal supports submission.
- Provide role-appropriate assignment lists and status information.
- **Current status:** Some administrator, clerk, and teacher routes currently display a “coming
  soon” page; confirm implementation and desktop availability before including this workflow.

### 6.5 Admin Management, Clerk Desk, and User Management

- Create and maintain authorized administrator accounts.
- Review user accounts and relevant role or account status information.
- Support permitted account maintenance and credential recovery workflows.
- Maintain clerk profiles and related office records.
- **Desktop Once status:** These pages are hidden from the current Desktop Once administrator
  navigation. Confirm which account-management functions are needed for the local edition.

### 6.6 Events, Notices, and Notifications

- Create and publish school events with event details and optional participation windows.
- Allow eligible users to register or indicate participation and review event information.
- Publish school notices and provide role- or audience-appropriate notice access.
- Deliver in-app notifications to relevant users for supported school events and workflows.
- Push notifications or remote delivery require a connected service and may not be available in
  an offline desktop installation.

### 6.7 Leave Requests

- Allow eligible users to submit leave requests and review their status.
- Route requests through teacher or administrator review, as configured for the school.
- Record approval, rejection, or other supported decisions.

### 6.8 Meetings

- Create and manage meetings with a class, staff group, or school-level audience where supported.
- Provide meeting joining information and allow participants to record attendance.
- End or close a meeting through an authorized workflow.
- Live meeting services require internet access and any applicable third-party service setup.

### 6.9 Vault

- Store personal notes and supported documents in a user's encrypted vault.
- Protect vault content using client-side encryption and a user-controlled passphrase.
- Allow the user to retrieve and decrypt their own items when the supported portal is available.
- The vault page is currently hidden in the Desktop Once administrator navigation.

### 6.10 Additional Role Portals

The clerk, teacher, student, and employee pages described in Section 5 are available in the wider
ERP codebase but are not exposed by the current Desktop Once administrator navigation. Enabling
them requires confirming authentication, local user provisioning, permissions, and the intended
offline behavior.

Any of these can be included only after confirming product behavior, desktop navigation,
connectivity requirements, and delivery responsibility. The proposal does not imply that
third-party services, module purchases, or cloud features are included automatically.

## 7. Desktop Installation, Data, and Connectivity

- The deliverable is a Windows desktop installer for the Desktop Once edition.
- The application API is configured to listen on the local computer; the desktop package rejects
  remote database URLs.
- PostgreSQL is installed or connected locally during initial setup. The packaged installer
  includes the signed PostgreSQL setup package, allowing the core installation flow to run
  without internet access after the application installer has been prepared.
- Core school records are stored in the local PostgreSQL database on the school's computer.
- The school should restrict physical and operating-system access to the device and maintain
  regular database backups. Backup storage and restoration procedures should be agreed during
  deployment.
- Online fee payments, email, push notifications, online media, and similar external integrations
  require connectivity and may require accounts, credentials, or separate provider charges.
- The base proposal is for a locally operated desktop installation, not cloud hosting,
  multi-branch synchronization, or remote access from multiple computers.

## 8. Delivery and Acceptance

The proposed delivery includes:

- Windows installer for the confirmed Desktop Once scope.
- Local application and PostgreSQL setup on the agreed school computer.
- Initial school configuration, subject to the information and records supplied by the school.
- A walkthrough of the agreed administrator workflows and a handover of local operation and
  backup guidance.
- A final review of the pages and functions listed in this proposal against the delivered build.

**Delivery schedule:** To be agreed after scope confirmation and receipt of required school
information.

## 9. School Responsibilities and Assumptions

- Provide a supported Windows computer and administrator approval for installation where
  required.
- Provide accurate school, class, student, staff, and fee information for setup or import.
- Review imported data and approve the final school configuration.
- Keep the installation computer secure and maintain backups of the local database.
- Supply and maintain accounts or credentials for any optional third-party services.
- Approve which wider ERP role portals and currently hidden pages, if any, are required in the
  Desktop Once build.

## 10. Commercial Proposal

- **License model:** One-time Desktop Once license; no recurring software subscription or
  license-server check for this edition.
- **Project Amount:** **Your Amount**
- **Optional third-party services or provider charges:** **Your Amount** (if applicable).
- **Payment schedule:** To be agreed.

## 11. Exclusions and Change Control

Unless explicitly added to the confirmed scope, this proposal excludes cloud hosting, remote
multi-device synchronization, third-party payment-provider charges, email or messaging-provider
charges, data entry beyond the agreed setup, custom integrations, and any pages marked as hidden,
limited, or requiring confirmation in Section 6.

Any change to the agreed modules, integrations, data migration, or deployment environment should
be documented and approved by both parties before implementation.

## 12. Approval

By approving this proposal, the parties confirm the selected Desktop Once scope, the pages to be
included in the delivered build, the project amount, and the delivery schedule.

| For the School | For Era Phase |
|---|---|
| Name: ______________________________ | Name: ______________________________ |
| Designation: _______________________ | Designation: _______________________ |
| Signature: _________________________ | Signature: _________________________ |
| Date: ______________________________ | Date: ______________________________ |
