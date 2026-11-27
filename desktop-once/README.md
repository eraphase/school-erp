# Era Phase ERP Lifetime for Windows

This is the one-time, lifetime desktop edition. It has no subscription/licence-server check and opens the local administrator portal without a registration or login screen. The local API and PostgreSQL database stay on this computer; the app binds the API to `127.0.0.1` and rejects remote database URLs.

On first launch, create a local PostgreSQL database automatically or connect to an existing local PostgreSQL URL. Database creation, the dedicated database user, ERP schema initialization, and encrypted Windows storage follow the regular desktop setup flow. The signed PostgreSQL 18.6 installer is included in the built installer, so first-time setup on the target computer does not need internet. Windows Administrator approval (UAC) may be required.

The app build downloads the official PostgreSQL installer on the build computer and verifies its Authenticode signature from EnterpriseDB before packaging it. Keep the installer available under `installers/postgresql-18.6-windows-x64.exe` to build without downloading it again. The installed app and its PostgreSQL setup run offline; optional services that inherently need the internet (for example online payments or external media integrations) still need connectivity.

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

The NSIS installer is written to `release/`. The package contains the local backend, frontend, and signed PostgreSQL installer. It does not contain school business data or subscription credentials.
