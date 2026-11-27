# Era Phase ERP for Windows

The desktop app and its Windows installer use the supplied EP logo. It also shows an EP-branded splash screen for at least five seconds while the ERP starts, then opens the school portal. School data stays in a PostgreSQL database on the same computer; the app binds the API to `127.0.0.1` and rejects remote database URLs. On first launch, choose **PostgreSQL not available? Click here to create a database**, enter the school database name, and the app checks for PostgreSQL, installs it if needed, creates a dedicated database user, initializes the ERP schema, and saves the connection using Windows secure storage. Installing PostgreSQL needs internet access and Windows Administrator approval (UAC); no terminal is opened. If PostgreSQL is already installed, its administrator password is requested once and is not saved. Alternatively, connect with an existing local PostgreSQL URL.

After the database is ready, the desktop login page checks whether a local administrator exists. If not, it asks for the administrator's name, mobile number, email, and password before showing login. The username is generated as `ADM-<FIRST NAME>` and the local school code is `LOCAL`. Email OTP verification and OTP-based password recovery are not enabled in this registration flow.

Administrators can manage academic sessions in **Settings**. Existing data is assigned to the initial `2026-27` session. Moving to a new session keeps the previous session editable, starts session-based academic records empty, and carries forward student/staff rosters, class setup, permissions, and school branding. Students advance one class according to **Class Preferences**, keeping their sections. Students marked **Repeat Class** stay in their class and have the flag cleared in the new session. Students in the highest class remain saved in the previous session and are not copied to the new roster. Session data is stored in the local PostgreSQL database and can be used offline.

Automatic installation currently uses the official EDB PostgreSQL 18.6 Windows x64 installer and verifies its Authenticode signature before running it. The installer URL/version must be updated when adopting a newer PostgreSQL release.

The app initializes the ERP schema only when the selected database is empty; it refuses to change a partially initialized database or overwrite an existing database.

## Development

From this directory:

```sh
npm install
npm run dev
```

On first launch, create a database automatically or enter a local PostgreSQL connection string. The application connection and session secret are encrypted using Windows user-level secure storage. The existing school administrator sign-in/setup flow is used after the local API starts.

## Windows installer

```sh
npm run build
```

The NSIS installer is written to `release/`. The build creates the frontend bundle and stages the existing backend under the app runtime. No cloud database configuration or school business data is packaged with the installer.

## Data exports

The Student Management and Teacher Management pages each provide a separate complete export. Each action downloads a JSON archive with the full roster records and related attendance/examination data, and an Excel workbook for review. Exports are restricted to authenticated school administrators.
