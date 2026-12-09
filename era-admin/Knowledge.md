# ERA Admin — Knowledge Guide

Yeh guide ERA Admin ke current pages aur unke intended use ko explain karti hai.
Isme sirf implemented workflows ko working bataya gaya hai; jo pages abhi
placeholder hain ya jinki underlying workflow complete nahi hai, unhe alag se
mark kiya gaya hai.

## Shuru karne se pehle

- ERA Admin me sirf authorized email se sign in hota hai. Email enter karke
  one-time code (OTP) mangao, email me mila 6-digit code verify karo, phir
  dashboard khulega.
- Sidebar me wahi pages dikhte hain jinki permissions tumhare account ko mili
  hain. Kisi action ka button na dikhe to us action ki permission nahi ho sakti;
  Platform Owner se access confirm karo.
- School-scoped kaam me apne assigned school access aur uska data-access level
  follow karo. Permission hone se school access automatically nahi milta.
- Backend configuration aur database migrations complete honi chahiye. Setup
  instructions ke liye [README.md](./README.md) dekho.

## Sign in

1. Registered admin email enter karke **Send sign-in code** select karo.
2. Email me aaya 6-digit code enter karke **Verify and continue** dabao.
3. Galat email enter hui ho to **Use a different email** se wapas jao.

Login page sirf sign-in ke liye hai; public registration nahi hai. Email
authorized list me honi chahiye.

## Dashboard

### Main Dashboard

Main **Dashboard** abhi placeholder hai. Is par abhi business metrics ya
dashboard widgets implement nahi kiye gaye.

### School / Tenant Management dashboard

School module ka dashboard live school, tenant, branch aur onboarding counts
dikhata hai. **View schools** se school list kholo. Yeh counts existing School
ERP control data se aate hain.

### Team & Access Management dashboard

Yeh employees, active/inactive accounts, invitations, roles, active sessions,
pending access requests aur recent activity ka overview hai. Yeh overview
read-only hai; records ko manage karne ke liye neeche diye gaye individual
pages kholo.

## School / Tenant Management

School list se school kholo; uske baad school-specific pages us school ke
profile ke andar milte hain.

| Page | Kya karta hai aur kaise use karein |
|---|---|
| **School dashboard** | Total schools, active/onboarding/suspended tenants, branches aur open onboarding tasks ka live summary. **View schools** se list par jao. |
| **All schools** | School records search, lifecycle status filter aur paginated list me dekho. Kisi school ko select karke uska profile kholo. |
| **Add school** | School, administrator, location, academic session, primary branch aur modules ki details bharo. Save karne par tenant aur related setup records bante hain. Naya one-time administrator setup link copy karke school admin ko bhejo; link 24 ghante me expire hota hai. |
| **Onboarding** | Pending-onboarding schools aur unke onboarding tasks dekho. School profile ke Onboarding section me task status update karo. |
| **Tenant controls** | School ki lifecycle state aur tenant controls dekho/manage karo. Lifecycle changes tenant resolver ke through lagu hote hain. |
| **School profile** | School identity, primary admin, customer account, academic sessions aur subscription records ka profile dekho. Edit permission ho to supported profile fields update karo; changes ke liye reason do. |
| **Branches** | School ke branch metadata dekho aur permission ho to branch add karo. Branches ERP records ko alag tenant boundary nahi deti. |
| **Contacts** | School/customer ke contacts dekho aur authorized hone par contact add karo. |
| **Configurations** | Assigned ERP modules manage karo. Timezone aur locale yahan metadata hain; current ERP runtime in settings ko enforce nahi karta. |
| **Domains & branding** | Domain record add karo aur DNS ownership verification chalao. Verification hosting setup ya ERP domain routing configure nahi karti. |
| **Documents** | School ke documents upload, list aur download karo. Files school tenant context me ERP asset store me rakhi jaati hain. |
| **School users** | Selected school ke user accounts ki paginated, read-only list dekho. Detailed CSV workflow ke liye Data Management → Fetch & Export Users use karo. |
| **Usage** | Selected school ke tenant context me live user/usage counts dekho. |
| **Activity & audit** | Selected school ke administrative actions ka audit trail dekho. |
| **Offboarding** | Offboarding request submit karo, status filter karo, ya authorized independent approver ke roop me request approve/reject karo. Approval school ko archive karke tenant access rokta hai; ERP data delete nahi hota. Requester apni request approve nahi kar sakta. |

### Naya school onboard karne ka aam flow

1. **Add school** page par required school, administrator, location aur
   academic-session details bharo.
2. Zarurat ke mutabik modules aur primary branch select karo, phir create karo.
3. Response me dikhaya gaya one-time setup link turant copy karke school
   administrator ko bhejo.
4. **Onboarding** aur school profile ke task list se setup progress follow karo.
5. School active hone ke baad profile ke contacts, domains, configurations,
   documents aur usage sections use karo.

## Plans & Products

| Page | Status aur use |
|---|---|
| **Plans** | Implemented. Existing catalogue dekho; permission ke saath plan banao, current plan ka naya immutable version banao, ya plan archive karo. Plan me INR billing prices, billing cycle, included modules aur entitlement JSON define hote hain. Naye price/entitlement changes ke liye **New version** use karo; purane subscriptions apna saved plan version retain karte hain. |
| **Features** | Placeholder. Feature definitions ka catalogue-management UI abhi available nahi hai. |
| **Add-ons** | Placeholder. Add-on catalogue-management UI abhi available nahi hai. |

Entitlement JSON edit karte waqt valid JSON object do aur change reason likho.
Plan create/version karne ke liye sambandhit create/version permission chahiye.

## Subscription & Billing

| Page | Kya karta hai aur kaise use karein |
|---|---|
| **Overview** | Active subscriptions, open invoices aur verification ke liye pending manual payments ka summary. |
| **Subscriptions** | Subscription list dekho; permission ho to school, plan version, billing cycle, subscription type, start date aur reason dekar subscription create karo. Subscription select karke details aur service-action history dekho. Authorized hone par scheduled service access action, jaise restrict/restore, reason aur effective time ke saath record karo. |
| **Invoices** | Invoice list aur due/paid/status details dekho. Permission ke mutabik renewal invoice issue karo, online payment start karo, ya invoice void karo. |
| **Payments** | Razorpay online payments aur offline payment records dekho. Authorized employee bank transfer, UPI, cash, cheque ya other offline payment ko transaction reference aur reason ke saath record kar sakta hai; record ko invoice par apply karne se pehle authorized verifier usse verify kare. |
| **Billing settings** | Billing timezone, reminders, grace period, grace-period service mode, auto-invoice timing, automatic service block, invoice prefix, tax configuration aur notification channels dekho. Configure permission ho tabhi changes save karo. |

Payment, invoice, subscription aur service-access actions financial ya school
service par asar daal sakte hain. School/account details aur approval process
verify karke hi action lo; access ke liye specific billing permissions zaroori
hain.

## Team & Access Management

| Page | Kya karta hai aur kaise use karein |
|---|---|
| **Team dashboard** | Team, access aur recent activity ka overview. |
| **All employees** | Employee search, filter, sort aur pagination. Permission ho to employee invite/add ya list export karo; employee row kholkar details dekho. |
| **Add employee** | Employee name/email aur optional profile details bharo; roles aur school access sirf tab assign karo jab tumhare paas unki alag permissions hon. Invite email accept hone par employee maujooda OTP flow se sign in karta hai. |
| **Active employees / Inactive employees** | Employee list ko active ya inactive accounts tak filter karte hain. Status change employee-management action hai; deactivation approval maang sakti hai. |
| **Invitations** | Pending invitations ka delivery status dekho aur permission ke saath invitation resend karo. SMTP acceptance inbox delivery ki guarantee nahi hai. |
| **Employee details** | Employee profile, role assignments, school access aur account settings dekho/manage karo. |
| **All roles / Create role** | Roles dekho ya custom role banao. |
| **Permission matrix** | Permission keys ko module/group ke hisaab se review karo; authorized role-configurator selected role ke permissions update karke save kar sakta hai. |
| **Role assignment** | Employee select karke uske assigned roles manage karo. Role changes se employee ke available pages/actions badal sakte hain. |
| **School access** | Employee ko school ke saath access type aur data-access level me map karo; zarurat ho to expiry aur reason do. Mapping revoke karne ke liye reason zaroori hai. |
| **Data policies** | Employee, school aur resource ke liye visibility/access level configure karo. Policy save karne se pehle employee ke paas active school mapping honi chahiye. |
| **Temporary access** | Apne liye school-specific, time-limited access request bhejo; purpose, scope aur reason do. Requested duration adhiktam 30 din hai. |
| **Access requests** | Temporary access requests dekho aur authorized approver ke roop me decision lo. Requester ya target employee khud request approve nahi kar sakta. |
| **Pending approvals / Approval history** | Approval requests ko status ke hisaab se dekho. Eligible independent approver reason ke saath approve/reject kar sakta hai; multiple approvals configured hon to baaki approvals pending rehte hain. |
| **Approval workflows** | Workflow ke liye required independent approvals (1–5) aur workflow enabled/disabled state configure karo. |
| **Login history** | Employee login/authentication events dekho. |
| **Active sessions / Session revocation** | Active sessions aur unki device/activity/expiry details dekho; revoke permission ho to selected session revoke karo. Employee details/list se us employee ke all sessions revoke karne ka action bhi mil sakta hai. |
| **Failed login attempts** | Failed authentication events, reason, IP aur time review karo. |
| **Activity history** | Administrative activity audit dekho; export permission ho to audit CSV download karo. OTP values aur credentials audit me include nahi hote. |

Role ya school access grant karte waqt **least privilege** use karo: sirf kaam ke
liye required permissions/data level do, aur temporary access ke liye expiry set
karo.

## Data Management & Migration

### Data Requests

Yeh internal, school-scoped request tracker hai. Yeh khud ERP records ko
import, edit, export, merge, backup ya restore nahi karta, aur school portal se
submitted requests accept nahi karta.

| Page | Kya karta hai aur kaise use karein |
|---|---|
| **All Requests** | Requests search/filter karo, record kholo, details aur activity dekho. Permission ho to yahin se naya internal request bhi bana sakte ho. |
| **New Request** | School, optional branch, category, ERP module, data type, description, business purpose, priority, required date, support-ticket reference aur internal notes bhar ke request create karo. |
| **Pending Requests** | New, verification, pending approval, approved aur on-hold requests ka filtered view. |
| **Assigned Requests** | Assigned requests ka filtered view. Request details me authorized employee data manager/operator assign kar sakta hai. |
| **In Progress** | Data collection, processing, validation, execution aur verification-complete statuses ka filtered view. |
| **Waiting for School** | School se information ka intezar kar rahi requests. |
| **Completed** | Completed ya closed requests. |
| **Rejected / Cancelled** | Rejected ya cancelled requests. |
| **Request Categories** | Authorized administrator category key/label, approval requirement, active state aur ordering add/update kar sakta hai. Category changes audit log me record hote hain. |

Request detail me workflow status ko available next status par reason ke saath
update karo. Approval-required category me approver alag se approve/reject
karta hai. Har action ke liye relevant create, assign, manage, approve, reject
ya configure permission chahiye; invalid workflow transition reject ho sakta
hai.

### Fetch & Export Users (School User Data)

School code enter karke School ERP se current user records live fetch karta hai.
Yeh Admin database me user records ki copy nahi banata.

1. Valid school code enter karo. Zarurat ho to **User type** me admin, clerk,
   student, teacher ya employee filter karo.
2. **Fetch from ERP** select karo. Results me basic name, username, user type,
   active status aur created date dikhegi; 25 records per page hain.
3. Detailed file ke liye **Export detailed CSV** select karo.

CSV me nested profile details `profile_json` column me hoti hain. Passwords,
authentication tokens, biometric values aur embedded photos exclude hote hain.
Viewing/export activity log hoti hai. View ke liye
`data_migration.school_users.view` aur suitable active school grant chahiye;
CSV ke liye `data_migration.school_users.export` aur export-level school grant
bhi chahiye.

**Verification limitation:** code, authorization aur route tests kiye gaye hain,
lekin real school code se actual ERP data fetch/export abhi verify nahi hua.
Live use se pehle authorized test school par permission aur output validate
karo.

### Data Audit

| Page | Kya dikhata hai |
|---|---|
| **All Data Operations** | Implemented Data Management actions ka read-only audit. Search, pagination aur row details available hain. |
| **Record Change History** | Abhi Data Request aur category configuration changes dikhata hai. ERP user/student/staff record edits ka history workflow abhi implement nahi hua. |
| **Import / Export Audit** | School User Data ke view/export actions audit kiye jaate hain. General-purpose import/export jobs aur unka audit workflow abhi implement nahi hua; isliye yeh section un workflows ke liye khaali ho sakta hai. |

Audit visibility employee ke Data Management school access se restricted hoti
hai. Yeh pages records ko edit nahi karte.

## Abhi placeholder / not implemented modules

In sidebar modules ke liye abhi functional page workflows nahi bane; inhe
working business features na samjhein:

- Sales & CRM
- Partner & Distribution
- Support & Helpdesk
- Customer Success
- Platform Operations
- Product & Feature Management
- Integrations & Communication
- Security, Audit & Compliance
- Reports & Analytics
- Knowledge Base
- System Settings

Plans & Products ke andar **Features** aur **Add-ons** bhi abhi placeholders
hain. In pages par catalogue edit/manage karne ki functionality available nahi
hai.

## Data aur tenant safety ke important points

- School user lookup live, tenant-scoped ERP service se hota hai; user records
  ERA Admin database me copy nahi hote.
- School access, employee permissions aur action-level authorization alag
  checks hain. Unauthorized page/action ko access karne ki koshish na karein.
- Branch records descriptive metadata hain, branch-level data isolation nahi.
- School offboarding tenant access rok kar school archive karta hai; ERP data
  retain hota hai, delete nahi.
- DNS verification sirf domain ownership check karti hai; website hosting ya
  ERP routing configure nahi karti.
- School locale/timezone configuration filhaal metadata hai, runtime setting
  nahi.
- Data Audit implemented Admin activity dikhata hai; ise abhi har ERP record
  change ka complete audit na samjhein.
