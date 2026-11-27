# Era Phase ERP — Current Work Status aur Next Steps

Last reviewed: **13 November 2026 (Asia/Calcutta)**

Yeh document is conversation mein kiye gaye work aur current source-code inspection par based hai. Repo mein pehle se bahut saare changes the; un sabko is work ka result nahi maana gaya hai.

**Current status: Era-admin Desktop Desk, local backend DB startup, desktop runtime licence configuration handoff, first-install registration form, existing-install enrolment, app-wide lock/retry gate, periodic activation refresh aur next-session online verification UI implement hue. Desktop/web frontend builds, four licence-manager unit tests, runtime key/HTTPS validation, local DB health and unauthenticated route checks pass. Signing-key provisioning, authenticated Era-admin list/update flow, hosted HTTPS activation, offline expiry/renewal end-to-end, and Windows release testing remain pending. Is state ko ready-to-distribute desktop release mat samajhna.**

## 1. Tumhari final requirement

Era-admin se downloaded Windows desktop ERP ki subscription control karni hai.

1. Era-admin mein alag **Desktop Desk** ho.
2. School desktop app mein register kare; registration ke waqt internet required ho.
3. Registered school ki details company database mein save hon aur Desktop Desk ki list mein dikhein.
4. Har naye registration ka access switch default **OFF** ho.
5. OFF/expired hone par desktop par message aaye: **“Session time out. Contact the administration of Era Phase.”**
6. Company admin manually expiry date set karke switch ON kare.
7. Desktop fresh activation receive karne ke baad expiry tak offline chale.
8. Settings ka **Move to next session** action internet aur fresh licence-server verification ke bina complete na ho.
9. Expiry par offline bhi lock ho; renewal admin manually kare.

**Confirmed decision:** har school ki expiry date manually set hogi. Automatic one-year validity ya payment-based auto-renewal select nahi hua hai.

Web/mobile subscription enforcement ka naya feature is phase mein implement nahi hua; immediate scope desktop subscriptions hai.

## 2. Offline licensing ka agreed approach

Server school/installation ke liye digitally signed licence issue karega. Desktop mein sirf trusted public key hogi. Signing private key company backend par rahegi.

Licence mein installation ID, access state, expiry, issue time aur revision rahega. Valid licence milne ke baad daily ERP work local backend aur PostgreSQL par offline chalega.

| Situation | Intended behavior |
| --- | --- |
| First registration, internet unavailable | Registration complete nahi hogi |
| New registration | Default OFF; admin activation required |
| Admin ON + future expiry, desktop connects | Fresh signed licence save; app unlock |
| Valid saved licence, internet unavailable | Existing local ERP work allowed |
| Saved licence expires offline | App/API lock |
| Admin switches OFF while desktop offline | Desktop ko change connection par milega; tab tak saved licence apni expiry tak valid rahegi |
| Admin renews while desktop offline | Desktop ko fresh licence lene ke liye internet chahiye |
| Move to next session | Fresh server verification required before session changes |

**Physical limitation:** completely offline computer ko remote server turant OFF ya ON nahi kar sakta. Internet ke bina automatic cutoff stored expiry se hoga. Agar future mein bilkul internet-free renewal chahiye, signed licence-file import ek separate feature ho sakta hai; abhi implement nahi hai.

Clock rollback detection ka initial logic hai, lekin local machine owner ke against offline licensing ko tamper-proof guarantee nahi maana ja sakta. Old backup restore, copied installation aur modified application binaries ki handling abhi validate/harden karni hai.

## 3. Existing project ka jo review kiya

| Folder | Role / observation |
| --- | --- |
| `backend/` | Express + PostgreSQL API; existing company admin, school registry, tenant isolation aur academic sessions |
| `frontend/` | React/Vite school portal; isi ka desktop-mode build Electron mein use hota hai |
| `desktop/` | Electron shell, local PostgreSQL setup, local backend startup, Windows secure storage |
| `era-admin/` | Separate company portal; existing school management, modules, offers aur billing UI |
| `frontend-mobile/` | Expo/React Native app with separate API client and role-based screens |

Desktop first-admin registration pehle local thi aur school code `LOCAL` use karti thi. Web Settings mein academic session selection aur next-session creation hai. Mobile ka structure/auth/API flow initially inspect kiya; web jaisa academic-session selector us inspection mein nahi mila. Har mobile feature ka full audit ya device test nahi hua.

Era-admin pehle se backend ke through database use karta hai. Desktop Desk ke liye browser ko direct database connection nahi dena; existing company-authenticated API ke through naya registry data dikhana hai.

## 4. Completed aur previously verified fixes

### 4.1 Local backend database connection

- Backend `postgres` superuser se connect ho raha tha, jise tenant-security startup check reject kar raha tha.
- Local `erp_phase_school` database ke liye `era_phase_local_app` role create kiya: `NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`.
- Us database ke public tables/sequences etc. ka ownership app role ko diya aur required schema/database privileges configure kiye, taaki existing startup migrations chal saken.
- Generated password ke saath connection ignored `backend/.env.local` mein save kiya. Credentials is document mein nahi hain.
- `backend/server/utils/loadEnv.js` mein project `backend/.env.local` ko machine-wide defaults ke baad load kiya. Explicit `ERP_PHASE_ENV_FILE` override abhi bhi sabse baad hai.
- Backend startup par existing migration ne local records `LOCAL-LEGACY` school se associate kiye aur 40 tables par tenant isolation enforce hone ka log diya.

Yeh local development setup fix hai; production database provisioning complete hone ka claim nahi hai.

### 4.2 Frontend / Era-admin config

- `frontend/tsconfig.json` aur `era-admin/tsconfig.json` add kiye.
- Root `tsconfig.json` se unresolved `expo/tsconfig.base` inheritance remove ki; root ab empty config hai.
- Mobile ki apni Expo tsconfig ko change nahi kiya.
- Isse web tools ka unrelated root Expo config resolve karne wala startup issue address hua.

### 4.3 Tenant-context query bug

- `backend/server/utils/tenantContext.js` mein lazy model query ko tenant context ke andar await karaya.
- Pehle tenant isolation verification mein raw SQL row milti thi, lekin model query expected row return nahi karti thi.
- Fix ke baad `npm run db:verify-tenant-isolation` pass hua.

### 4.4 Us phase mein ki gayi verification

- Backend start hua aur `/api/health` ne HTTP 200, `database: connected` return kiya.
- Frontend aur Era-admin pages / `src/App.jsx` requests HTTP 200 thin.
- Dono Vite proxies se `/api/health` successful tha.
- Frontend production build pass hua; large vendor-bundle warning remaining thi.
- Era-admin production build pass hua; root-config fix ke baad build mein Expo warning nahi thi.
- Tenant-isolation verification pass hui.
- Local demo Era-admin login API success verify hui.

**Important:** yeh checks desktop licensing additions se pehle ke hain. New licensing code ke baad fresh build, restart, schema verification aur end-to-end tests abhi pending hain. Yeh document aaj ke live server uptime ka claim nahi karta.

### 4.5 Desktop Desk verification (13 November 2026)

- Era-admin production build pass hua after adding the Desktop Desk.
- Backend was started locally; `/api/health` returned `ok: true` and `database: connected`. Startup schema initialization completed without error.
- An unauthenticated request to `/api/era-admin/desktop-installations` returned HTTP 401.
- This verifies local API/database startup and route protection only. Authenticated list/update, real registration, signing keys, desktop clients and offline expiry behavior still need end-to-end tests.

### 4.6 Desktop licence integration work

- Electron passes a per-local-database encrypted licence-state path, the existing Windows-secured session secret, the pinned Ed25519 public key and licensing API URL into the local backend. The database identity for that state path excludes DB credentials.
- `desktop/scripts/prepare-runtime.cjs` requires the public key and service URL, validates Ed25519 and HTTPS for release builds, and packages only public verification configuration. Development may use HTTP localhost.
- First-admin desktop registration collects school name, city and state and explains that online central registration is required before local account creation.
- Existing local-admin installations can enrol without deleting ERP data by verifying a local administrator password; only school/admin contact details go to the central service.
- The desktop frontend gates portal UI on local signed-licence state, retries central activation every 30 seconds, preserves a valid cached licence during transient network failure, and locks protected UI when disabled/expired.
- Realtime socket setup is disabled while a desktop installation is unlicensed or locked; an active socket is disconnected when access becomes unavailable.
- A desktop-only settings message explains the online requirement for next-session changes; the backend performs fresh central verification before the operation.
- Six Node unit tests pass for signed registration, encrypted-state restart, remote OFF, offline expiry, nonce rejection, untrusted signing keys, token tampering and installation-ID mismatch. These tests do not replace the real registration/offline/expiry/renewal cycle.
- Backend tenant-isolation verification passes against the configured PostgreSQL database (25 ERP tables verified).

## 5. Desktop subscription ke liye ab tak likha hua backend code

Neeche ka code source mein present hai. Is section mein “added” ka matlab code likha gaya hai, feature fully tested/deployed nahi.

### 5.1 Central registration aur admin APIs

File: `backend/server/routes/desktopRegistry.js`

- `era_desktop_installations` table create karne ka startup schema code.
- Fields: installation ID, hashed installation secret, school/admin/contact/location details, enabled, expiry, revision, created/updated timestamps, last-seen time.
- `enabled` ka database default `FALSE` hai.
- `era_desktop_license_audit` table ka schema: kis company admin ne kya enabled/expiry change kiya.
- Public registration/check routes par rate limits aur installation-credential validation.
- Repeat registration same installation ID par duplicate create nahi karti aur manually saved enabled/expiry state reset nahi karti.
- Company list response se installation secret/hash expose nahi hota.
- Enable karte waqt future expiry validate hoti hai.
- Updates mein revision check hai, taaki stale admin screen silently latest change overwrite na kare.
- Update aur audit insert ek DB transaction mein hain.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/desktop-license/register` | Central desktop registration; signed state return |
| POST | `/api/desktop-license/check` | Installation credentials verify karke fresh signed state |
| GET | `/api/era-admin/desktop-installations` | Company-admin-authenticated desktop list |
| PATCH | `/api/era-admin/desktop-installations/:id` | Manual enabled/expiry update with revision |

`eraAdmin.js` mein desktop admin router existing company-authentication middleware ke baad mount kiya hai. Central registry endpoints desktop-mode backend mein unavailable hain.

Table-creation code startup mein wire kiya hai aur local backend startup/schema initialization pass hua. Actual central registration row creation, duplicate retry and signed response are still untested end-to-end.

### 5.2 Signed licence helpers

File: `backend/server/utils/desktopLicenseToken.js`

- Signed payload create aur verify karne ke helpers; intended key setup Ed25519 hai.
- Installation ID, version, enabled state, expiry/issued time aur revision validate hote hain.
- Local evaluation states: active, disabled, expired, clock_changed.
- Clock 5 minutes se zyada saved/issued time ke peeche ho to clock-change lock logic.
- Lock-screen message ka constant add kiya.

Signing key pair abhi generate/configure nahi kiya gaya hai.

### 5.3 Local licence manager

File: `backend/server/utils/desktopLicense.js`

- Installation UUID aur random secret generate/save karne ka code.
- Licence state AES-256-GCM encrypted file mein save karne ka code; key desktop session secret se derive hoti hai.
- Temporary file + rename se persistence.
- Cached signed licence verification aur local expiry check.
- Registration/refresh ke liye remote requests with 10-second timeout.
- Request nonce aur licence revision checks to reject stale/replayed responses.
- HTTPS required; localhost HTTP development ke liye allowed.
- Corrupt state / invalid licence par access allow nahi hota.
- `requireOnlineDesktopLicense()` fresh check ke bina next-session operation allow nahi karta.

Required configuration:

| Location | Variable | Meaning |
| --- | --- | --- |
| Company backend only | `ERA_DESKTOP_SIGNING_PRIVATE_KEY` | Base64-encoded private PEM; desktop installer mein kabhi include nahi karna |
| Desktop local backend | `ERA_DESKTOP_LICENSE_PUBLIC_KEY` | Matching trusted public PEM, base64-encoded |
| Desktop local backend | `ERA_DESKTOP_LICENSE_SERVER` | Company licensing backend base URL |
| Desktop local backend | `ERA_DESKTOP_LICENSE_FILE` | Persistent local encrypted-state file path |
| Desktop local backend | `SESSION_SECRET` | Existing Windows-secured desktop secret; encryption derivation mein use |

### 5.4 Local routes aur access guard

Files: `backend/server/routes/desktopLocal.js`, `backend/server/index.js`

- `GET /api/desktop/status`: cached local licence status.
- `POST /api/desktop/refresh`: central verification attempt.
- Desktop-mode API guard: invalid/locked licence par HTTP 423; registration/status/refresh/health paths accessible rakhe.
- Socket handshake par licence check add kiya.
- 10-second interval par locked desktop ke existing sockets disconnect karne ka code.
- Company registry schema initialization startup mein add kiya.

Yeh interval **central-server polling nahi** hai. Remote ON/OFF update automatically receive karne ka polling/retry workflow abhi banana hai.

### 5.5 Desktop admin registration integration

File: `backend/server/routes/auth.js`

- Desktop registration backend ab `schoolName`, `city`, `state` bhi validate karta hai.
- Local account commit se pehle company registration request mandatory ki hai.
- Central registration ko school/contact details jaati hain; school login password aur ERP records nahi bheje jaate.
- Local school metadata update aur initial academic-session insert add kiya.
- Response message mein activation ke liye Era Phase administration se contact karne ko kaha hai.

**Status:** frontend desktop registration form sends these fields. The runtime still needs the real public key and hosted licensing service configured before activation can be tested end-to-end.

### 5.6 Next academic session integration

File: `backend/server/routes/academicSessions.js`

- `POST /api/academic-sessions/next` mein session mutation se pehle online desktop licence check add kiya.
- Web mode mein helper no-op hai.
- Known HTTP-status errors ka message return karne ka handling add kiya.
- Existing session history select karna aur next session create karna alag actions hain; new network requirement abhi next-session creation par hai.

## 6. Abhi incomplete / integration risks

1. **Key provisioning absent:** central private key and matching public key must be securely generated, stored, and deployed; no live signing key has been generated or configured here.
2. **Authenticated Era-admin verification pending:** signed-in list/update, audit record, date expiry and OFF -> ON flow have not been tested end-to-end.
3. **Hosted service absent:** the company licensing API must be reachable over HTTPS for customer desktop installations.
4. **Desktop build verification pending:** runtime preparation/build has not yet been run with valid deployment keys; no Windows installer has been produced.
5. **Partial registration recovery:** central registration can succeed before a local DB failure; repeat registration uses the same installation ID and does not reset company-admin activation state. The interrupted-registration recovery path still needs an integration test.
6. **Clock / restore / reinstall:** rollback recovery, licence deletion, old encrypted-state backup, database switch, machine copy and session-secret rotation need real desktop tests.
7. **End-to-end tests pending:** UI lock at expiry, API/socket enforcement, renewal, no-network next-session rejection, first registration and existing-install enrolment need validation with a licensing service and test school.
8. **No release:** Windows installer build/distribution or hosted licensing deployment has not occurred.
10. **Registration DB context:** existing tenant query fix `withSchool` wrapper mein tha. Registration direct `runWithPostgresPool(client, ...)` use karti hai; lazy query context aur first-admin academic-session defaults ko integration test karna hai.
11. **Clock / restore / reinstall:** rollback recovery, licence deletion, old encrypted-state backup, database switch, machine copy aur session-secret rotation ke effects test/harden karne hain.
12. **No fresh tests yet:** new routes, crypto helpers, expired-state guard, registry schema aur desktop UI ka end-to-end verification pending hai.
13. **No release:** new Windows installer build/distribution ya hosted licensing deployment nahi hua.

## 7. Aage Era-admin mein step-by-step kya karna hai

### Step 1 — Desktop Desk navigation aur list

- **Implemented:** company sidebar mein **Desktop Desk** tab.
- **Implemented:** authenticated `GET /api/era-admin/desktop-installations` list request.
- **Implemented:** school/contact/location, registration date, expiry, access switch aur last server check columns.
- **Implemented:** copyable installation ID, loading/empty/error/refresh states, school/contact/ID search aur access-state filters.
- `lastSeenAt` live-online status nahi hai: desktop mostly offline chalegi.

### Step 2 — Manual expiry + ON/OFF

- **Implemented:** new registrations show OFF; future expiry required before enabling.
- **Implemented:** date picker uses end-of-day India Standard Time and sends `{ enabled, expiresAt, revision }`.
- **Implemented:** confirmed server response updates the row; failures retain the draft and HTTP 409 reloads current settings with a conflict message.
- **Implemented:** OFF can omit expiry; enabled-but-past-expiry rows show Expired/locked.
- **Implemented:** offline limitations and expiry behavior are shown in the Desk.
- **Still required:** authenticated UI/API end-to-end tests. Central registration now records its successful server check in `lastSeenAt`.

### Step 3 — Desktop experience complete karo

- **Implemented:** first registration form includes school name/city/state and online registration messaging.
- **Implemented:** existing installations can enrol with local admin password without deleting school records.
- **Implemented:** global gate hides ERP UI until a valid cached/fresh licence; disabled/expired state displays the requested message.
- **Implemented:** manual activation retry and 30-second central refresh; valid offline licence remains usable through temporary network outage.
- **Implemented:** successful refresh automatically unlocks the open application.
- **Implemented:** desktop next-session settings explain internet verification requirement.
- **Still required:** full UI/API/socket and interrupted-registration integration tests.

### Step 4 — Runtime aur central server configuration

- **Implemented:** Electron passes a persistent licence file path scoped to local DB identity and the existing Windows-secured local secret.
- **Implemented:** runtime packaging pins the Ed25519 public key and licensing API URL; production packaging rejects HTTP and does not package a signing private key.
- **Still required:** provision the matching Ed25519 private key only on the central backend as base64-encoded PEM in `ERA_DESKTOP_SIGNING_PRIVATE_KEY`; safely back it up and document rotation before deployment.
- **Still required:** provide matching base64-encoded public PEM as `ERA_DESKTOP_LICENSE_PUBLIC_KEY` and public HTTPS API base as `ERA_DESKTOP_LICENSE_SERVER` in the desktop build environment. The build intentionally fails if either value is missing/invalid.
- **Development:** HTTP localhost is permitted only for non-release runtime builds. Production release builds require HTTPS.
- Installer mein private key, company database credentials ya school business data package na ho.
- Local development URL aur real customer-facing HTTPS URL ko separate rakho.
- Real school computers ke liye company service publicly reachable deploy karni hogi; developer machine ka `127.0.0.1` customer machine ko connect nahi karega.

### Step 5 — Verification aur release

Automated checks / integration scenarios:

- [x] Registration offline fails without completing local account setup (implementation; automated integration check pending).
- [ ] Online registration produces one OFF registry row; retry does not duplicate or re-enable.
- [x] Unauthenticated callers cannot list/update installations (HTTP 401 verified).
- [ ] Wrong installation secret rejected (public check endpoint integration test pending).
- [x] Modified signature, untrusted signing key and installation-ID mismatch rejected (unit-tested).
- [x] ON without future expiry rejected by Desktop Desk API validation (authenticated test pending).
- [ ] ON + valid date unlocks after desktop refresh.
- [x] Valid licence works across backend restart using encrypted saved state (unit-tested).
- [x] Disabled/expired licence gates the desktop UI; offline expiry and socket/API enforcement still need an end-to-end test.
- [ ] Admin OFF reaches connected desktop; offline limitation behaves as documented.
- [ ] Renewal unlocks without reinstalling or losing school data.
- [ ] No-network next-session attempt creates no new session and changes no student data.
- [ ] Valid online next-session operation preserves existing promotion/carry-forward behavior.
- [ ] Clock rollback, corrupt state, interrupted registration and restore cases covered.
- [x] Existing desktop installations can enrol without deleting their records (implementation; integration test pending).
- [ ] Web/mobile normal API flows unaffected outside desktop mode.
- [ ] Frontend, Era-admin and desktop-mode frontend builds pass.
- [x] Tenant-isolation check still passes after changes (configured PostgreSQL verification passed).
- [ ] Fresh Windows installer tested with a separate test school/database.

## 8. Useful run commands

Project root se alag terminals mein:

```powershell
npm --prefix backend run dev
```

```powershell
npm --prefix frontend run dev
```

```powershell
npm --prefix era-admin run dev
```

Previously used local addresses:

- School frontend: `http://localhost:5173/`
- Era-admin: `http://127.0.0.1:5174/`
- Backend health: `http://127.0.0.1:5001/api/health`
- Electron local API uses `http://127.0.0.1:5189/`.

Verification commands (new feature complete hone ke baad rerun):

```powershell
npm --prefix frontend run build
npm --prefix era-admin run build
npm --prefix backend run db:verify-tenant-isolation
```

Desktop licence unit tests:

```powershell
node --test backend/tests/desktopLicense.test.js
```

Desktop production packaging requires `ERA_DESKTOP_LICENSE_PUBLIC_KEY` (base64-encoded matching Ed25519 public PEM) and `ERA_DESKTOP_LICENSE_SERVER` (public HTTPS API base) in the build environment. The central backend separately requires `ERA_DESKTOP_SIGNING_PRIVATE_KEY`; never provide that private key to the desktop build. Do not run a release build until the key pair is securely provisioned and backed up.

## 9. Next work ka starting point

**Era-admin Desktop Desk UI aur local DB/API startup verified hain. Registration, runtime handoff, existing-install enrolment, lock/retry gate aur session check integration implemented hain. Agla kaam: signing key securely provision karke local HTTPS/dev licensing backend par authenticated OFF -> ON -> offline -> expiry -> renewal cycle test karo; authenticated Era-admin updates, actual offline expiry, socket/API lock, and fresh Windows installer remain release blockers.**

Is document update mein sirf status aur next steps record kiye gaye hain; remaining feature implementation complete nahi ki gayi.
