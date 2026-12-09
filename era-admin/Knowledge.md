# ERA Admin — Current Scope

ERA Admin ka frontend ab in areas ko support karta hai:

1. **Dashboard** — workspace home.
2. **Team & Access Management** — employees, invitations, roles, school/data access, approvals, security sessions aur activity audit.
3. **Subscription Desk** — role-based subscription templates, school renewals aur billing defaults.
4. **School Desk** — school creation, template assignment aur administrator onboarding.

Purane standalone Plans & Products, Subscription & Billing aur Data Management
pages ab bhi module ke roop me available nahi hain; subscription aur onboarding
actions naye desks me permission-gated hain.

## Sign in

1. Registered administrator email enter karke **Send sign-in code** select karo.
2. Email me mila 6-digit code enter karke **Verify and continue** dabao.
3. Sirf authorized email addresses sign in kar sakti hain.

## Dashboard

Dashboard se Team & Access Management, Subscription Desk aur School Desk khole ja sakte hain.

## Subscription Desk

- **Subscription creation** me wizard se naam aur roles select karo, phir har role ke sidebar pages load karke jinhe lock karna hai unhe mark karo. Locked page kholne par school ERP me **This page is locked** dikhega. Admin role hamesha included hota hai; baaki roles optional hain.
- **School handle** me schools search/filter/sort karo. Expired subscription ke **Action / renew** form me deposit, without-deposit reason ya grace period record karo. Deposit amount, method, reference aur authenticated staff audit history me save hote hain.
- **Management** me nayi school subscription ki default duration aur grace-period days set karo. Grace access ko enable/disable bhi yahin se control karo.

## School Desk

**School assigning** form me school aur administrator details bharo, subscription template aur academic session select karo, phir **Add school and send setup link** dabao. School aur subscription pehle create/assign hote hain; uske baad administrator ko email link bheja jata hai. Setup link 24 ghante me expire hota hai. Administrator email par OTP verify karke password set karta hai. Assignment ya email me failure aaye to screen par retry action diya jata hai.

## Team & Access Management

Sidebar me is module ko select karke permission ke mutabik available pages
kholo:

- **Team dashboard** — employees, invitations, access aur recent activity ka summary.
- **Employees** — employees list, add/invite, active/inactive filters aur employee details.
- **Roles & permissions** — roles banana/manage karna, permission matrix aur assignments.
- **School & data access** — school mappings, data policies, temporary access aur requests.
- **Approvals** — pending approvals, history aur approval workflow configuration.
- **Security & audit** — login history, active sessions, failed logins aur activity history.

Kuch pages/actions na dikhne par account permissions verify karo. School access
aur data-level permissions alag se apply hote hain. Access grant karte waqt
least privilege follow karo.

## Deployment

Deployment aur environment setup ke liye [README.md](./README.md) dekho.
