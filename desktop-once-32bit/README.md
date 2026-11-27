# Era Phase ERP Lifetime 32-bit for Windows

This is the 32-bit Windows build of the one-time desktop edition. It has no subscription/licence-server check and opens the local administrator portal without a registration or login screen. The local API and PostgreSQL database stay on this computer; the app binds the API to `127.0.0.1` and rejects remote database URLs.

The installer targets 32-bit (x86) Windows 10. The x64 desktop build remains in `desktop-once/`; this project keeps its x86 dependencies, app identifier, installer, database files, and user data separate.

On first launch, the app initializes a local PostgreSQL database automatically or connects to an existing local PostgreSQL URL. Its bundled database uses port `5433`, keeping it separate from the 64-bit desktop edition's PostgreSQL instance. The database, backend, and frontend run locally, and school data stays on this computer. No internet connection is needed for first-time local database setup; installing the legacy Visual C++ runtime may require Windows Administrator approval (UAC).

## Important compatibility and security note

Current PostgreSQL releases no longer provide a 32-bit Windows server. To keep local/offline database setup on 32-bit Windows, this build bundles PostgreSQL 10.23 x86 from EnterpriseDB's archived binaries. PostgreSQL 10 is end-of-life and no longer receives security fixes. Electron 22 is also end-of-life; it is used because newer Electron releases no longer publish 32-bit Windows builds. This legacy build is provided for compatibility and should not be used for sensitive or regulated school records. Prefer the supported web app or the 64-bit desktop edition whenever possible.

## Development

From this directory:

```sh
npm install
npm run dev
```

## Windows installer

```sh
npm run build
```

The NSIS x86 installer is written to `release/`. Build preparation downloads the official Node.js 22 x86 archive, EnterpriseDB PostgreSQL 10.23 x86 binaries, and Microsoft's Visual C++ 2013 x86 redistributable. Each download is checked against a pinned SHA-256 checksum; the Microsoft package's Authenticode signature is also verified. The Node and PostgreSQL runtime license notices are included in the package. It does not package school business data.

The 32-bit Windows installer and database run offline after download; optional services that inherently need the internet (for example online payments or external media integrations) still need connectivity.
