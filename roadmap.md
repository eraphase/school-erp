# Era Phase ERP: Cloud + Local Product Roadmap

## Product direction

Era Phase ERP ko do deployment editions ke roop mein offer karna hai:

1. **Cloud edition** — school data hosted centrally; users web portal se access karte hain.
2. **Local edition** — school data school ke computer/server par; users school ke local network par access karte hain, aur Windows desktop app isko install/run karne ka simple tareeqa deti hai.

Dono editions mein school-facing ERP portal, features, roles, permissions, aur data model jitna mumkin ho common rahe. Alag-alag ERP products ya duplicate admin portals maintain na karein. `era-admin` company ka control panel hai; usmein school ke edition, subscription, aur app access ka operational control rahega.

## Abhi repository mein kya hai

- React/Vite school portal, Express API, PostgreSQL, aur Expo mobile app already maujood hain.
- Purana Electron Clerk desktop app hata diya gaya hai; naya local ERP desktop app abhi implement nahi hua hai.
- Local mode PostgreSQL ko isi computer par require karta hai. Existing app mein PostgreSQL `BYTEA` data bhi hai, lekin poore ERP database ko ek “bytes” file mein rakhna current design nahi hai.
- `era-admin` mein school registry, modules, aur billing ke kaafi parts hain; module page selection abhi khud se per-school API/route access enforce nahi karta.
- Existing setup mein full local ERP ke liye ERA-admin ka centrally managed license activation/revocation flow abhi defined/implemented nahi hai.

## Architecture principles

- **Ek ERP codebase, do deployment profiles:** Cloud aur local ke liye alag customer-facing portals na banayein. Backend configuration aur deployment mode se database location, file storage, updates, aur licensing behavior tay ho.
- **Local data local hi rahe:** Local edition ka school data computer/school server ke PostgreSQL database aur designated file storage mein rahe. Cloud licensing ke liye student, fee, ya doosra ERP business data upload na ho.
- **Shared schema, versioned migrations:** Cloud aur local deployments ek hi schema/versioning strategy use karein. Har database migration dono modes mein test ho.
- **Desktop app installer/orchestrator ho:** Electron app local API, local database/service health, first-run setup, updates, aur activation UI manage kare. Sensitive database credentials renderer/browser code mein expose na hon.
- **Server-side authorization:** Subscription status, module entitlement, aur license checks API par enforce hon; sirf frontend menu chhupana access control nahi hai.
- **Data ko lock na karein:** Subscription disable hone par app access roka ja sakta hai, lekin school ka database delete, encrypt, ya inaccessible permanent format mein convert na ho. Re-activation ke baad wahi data dobara usable rahe.

## Phased roadmap

### Phase 0 — Product decisions and architecture contract

- [ ] Cloud vs local edition ki feature parity list aur initial supported operating systems define karein. MVP desktop target: Windows.
- [ ] Local deployment topology decide karein: database/API same PC par, aur kya school ke LAN par doosre devices ko browser se access milega.
- [ ] Local edition ki supported users/concurrent sessions, minimum hardware, disk sizing, backups, updates, aur support responsibilities define karein.
- [ ] Cloud aur local dono ke liye tenant identity / school ID mapping define karein; migration ke baad duplicate school ya cross-school data mix-up nahi hona chahiye.
- [ ] License offline grace duration aur renewal policy approve karein. Planning default: limited grace period (jaise 7 din), configurable after product decision.
- [ ] Subscription disable hone par user experience confirm karein: app lock screen + “Contact Era Phase Team”; data local par preserved rahe.

**Exit condition:** Product, deployment, license, backup, aur migration decisions documented hon; schema, deployment modes, aur interface boundaries agreed hon.

### Phase 1 — Shared ERP modes and local server foundation

- [ ] Backend mein explicit `cloud` aur `local` deployment configuration add karein; unsafe implicit fallback na ho.
- [ ] Database connection, file storage, session, and startup/health checks ko deployment profile ke mutabiq wire karein.
- [ ] Windows installer ko full local school ERP ke liye assess/extend karein: required backend assets, local PostgreSQL install/upgrade strategy, first-run setup, service lifecycle, logs, uninstall/repair behavior.
- [ ] Local data directory ko OS-appropriate protected location par rakhein; database aur uploaded files ke liye disk-space/error handling add karein.
- [ ] Local LAN exposure intentionally configure karein: default bind local-only ho; network access opt-in, authenticated, firewall guidance ke saath.
- [ ] Desktop app se school-facing ERP portal open ho aur local mode mein API ke health/startup errors clear dikhaye.
- [ ] Root README ke local/cloud instructions aur installer limitations ko implementation ke baad update karein.

**Exit condition:** Clean Windows machine par local edition install, initialize, restart, sign-in, core CRUD, update, and uninstall/repair smoke tests pass hon.

### Phase 2 — ERA-admin subscription and activation control

- [ ] ERA-admin school record mein edition/deployment type, license state, subscription period, allowed modules, aur activation history ka auditable model define karein.
- [ ] ERA-admin UI mein school ko manually **activate / suspend / reactivate** karne ka control, reason, operator, aur timestamp capture karein.
- [ ] Local app ko school/device activation flow dein; activation server school/license ko verify karke digitally signed, expiring entitlement/lease issue kare.
- [ ] Local API har protected request par local license state enforce kare; client-side toggle ko trust na kare.
- [ ] App network milne par lease renew/check-in kare. Revoke/suspend status next successful check-in par apply ho.
- [ ] App ko offline lease expire hone par lock screen dikhani chahiye: “Contact Era Phase Team”; approved renewal ke baad bina reinstall ke resume ho.
- [ ] License endpoints ko rate-limit, authenticate, audit, and replay/tampering resistant banayein; signing secret client/installer mein embed na karein.
- [ ] ERA-admin access control ko existing school subscription/billing model se consistent karein; billing paid hona aur manual operational activation alag states hon to unka rule clear ho.

**Important offline limitation:** Agar local computer internet se disconnected hai, ERA-admin ka manual off switch us tak turant nahi pahunch sakta. App sirf cached signed lease ki expiry tak decision le sakti hai. Chhota grace period revocation ko jaldi apply karta hai, lekin internet/ERA-admin outage mein legitimate school ko lock kar sakta hai; is trade-off ko product policy mein approve karein.

**Exit condition:** Activation, renew, suspend, offline grace expiry, reactivation, clock tampering, and ERA-admin audit flows automated tests mein verified hon.

### Phase 3 — Reliable local operations and data safety

- [ ] Installer/setup flow local PostgreSQL provisioning, schema migrations, first admin setup, and health checks automate kare.
- [ ] Encrypted backup/restore flow dein: backup destination choose karna, success/failure status, retention, aur restore verification.
- [ ] Local database credentials, backups, and sensitive files ko Windows access controls ke saath protect karein; encryption-key recovery ko document karein.
- [ ] Updates ko staged/verified banayein: backup or rollback checkpoint, schema migration status, aur failed upgrade recovery.
- [ ] Disk full, database stopped, backup stale, license unavailable/expired, and startup failure ke liye actionable diagnostics dikhayein.
- [ ] Restore drills aur supported backup retention/frequency par operational guidance publish karein.

**Exit condition:** Backup se alag test machine par full restore ho; interrupted upgrade ya app restart se data loss/corruption na ho.

### Phase 4 — Cloud ↔ local migration

- [ ] Versioned portable migration bundle format define karein: school identity, schema version, export timestamp, table/record counts, attachments, and integrity checksums.
- [ ] Export/import dono directions support karein: cloud → local, local → cloud. User consent aur destination school mapping mandatory ho.
- [ ] Import se pehle dry-run report dikhayein: incompatible schema, duplicate identities, record counts, missing attachments, storage estimate, and conflicts.
- [ ] Import ko transactional/batched aur resumable banayein; failure par partial/duplicate migration na ho.
- [ ] Role, user, student sibling/family links, fees/ledgers, attendance, documents, and uploaded files ki referential integrity verify karein.
- [ ] Migration ke baad reconciliation report dein: source vs destination counts/checksums; school admin sign-off se pehle source ko read-only/unchanged rakhein.
- [ ] Cutover plan dein: final backup/export, writes freeze ya delta strategy, import, validation, DNS/login change for cloud, rollback window.
- [ ] Existing ModuleState JSON blobs aur relational tables dono ko cover karein. Legacy desktop archive/import tooling ko full ERP migration ka substitute na samjhein.
- [ ] Migration tooling data content ko ERA-admin license service par bheje bina, authorized cloud/local endpoints ke beech secure transport kare.

**Exit condition:** Representative anonymized school dataset ko dono directions mein migrate karke counts, relationships, attachments, sign-in, and core workflows parity test pass hon.

### Phase 5 — Pilot, packaging, and launch

- [ ] Internal test school aur limited pilot schools par local installs chalayein; hardware, LAN, backup restore, updates, activation, and support tickets observe karein.
- [ ] Cloud and local edition ke acceptance tests, install/upgrade matrix, recovery instructions, and support runbooks complete karein.
- [ ] Pricing, subscription renewal, grace period, support SLA, data ownership/export, and end-of-subscription policy customer terms mein clear karein.
- [ ] Release artifacts sign karein; installer/update provenance verify karein; pilot ke baad staged rollout karein.

**Exit condition:** Pilot schools bina engineering intervention ke install/activate/use/backup/restore aur subscription renewal kar saken; known limitations documented hon.

## Recommended immediate next step

**Phase 0 ka architecture decision record aur local-edition MVP scope finalize karein**, phir Phase 1 ko implement karein. Sabse pehle yeh confirm karein ki local database/API sirf ek computer par chalega ya school LAN ke multiple devices ko serve karega—installer, network security, backups, aur performance isi decision par depend karte hain.

## MVP acceptance checklist

- [ ] Same school portal cloud aur local deployments mein chalta hai; role permissions/API behavior consistent hain.
- [ ] Local edition school ka ERP business data local PostgreSQL/file storage mein rakhta hai; internet disconnect hone par data local hi rehta hai.
- [ ] ERA-admin se activation off karne par next online check-in par app lock hota hai aur contact message dikhata hai; local data preserved rehta hai.
- [ ] Offline behavior approved signed-lease/grace policy ke mutabiq hai; reactivation ke baad same data ke saath resume hota hai.
- [ ] School admin verifiable backup bana aur restore kar sakta hai.
- [ ] Cloud → local aur local → cloud migration dry-run, integrity validation, and sign-off ke saath complete hoti hai.
- [ ] License service ko ERP business data ki zaroorat nahi; har administrative license action audit hota hai.
