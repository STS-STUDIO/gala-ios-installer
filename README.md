# Gala iOS Installer

Official desktop companion app by **STS Studio** for installing **Gala Client for iOS** (along with SideStore, StikDebug, and device pairing files) onto your iPhone or iPad in one click.

## Features

- **1-Click Full Setup**: Downloads and installs **SideStore**, **StikDebug**, and **Gala Client** onto your iPhone/iPad and automatically places the device pairing file into both SideStore and StikDebug.
- **2-App Quick Setup**: Install **Gala Client + StikDebug** (with automatic pairing file placement) if you only want 2 active sideload slots.
- **1-Click Gala Client Only**: Quickly install or update **Gala Client** (`Gala-Client-iOS.ipa`) or install any local `.ipa`.
- **Automatic Device Pairing & Guided Post-Install Checklist**: Clear step-by-step on-phone instructions (Trust App, Developer Mode, StosVPN/LocalDevVPN, StikDebug JIT).
- **Advanced Tools Built In**: Manage pairing files, Apple development certificates, App IDs, Anisette servers, and diagnostic logs.

## Privacy & Security Guarantee

- **Apple ID Credentials Stay Strictly Private**: Your Apple ID email, password, two-factor authentication codes, signing certificates, and pairing files are sent **only** to Apple's authentication services (and the Anisette server you select). STS Studio **never** logs, collects, or transmits your Apple ID credentials.
- **Optional Email Updates**: If you choose to opt into Gala Client iOS update alerts, you may separately check the opt-in consent box and enter a contact email.
- **Anonymous Install Analytics**: The installer optionally reports anonymous OS and setup success/failure counts (using a random local ID with no personal data) to help STS Studio fix install issues. You can toggle this off anytime in Settings.

## Development & Building

### Prerequisites
- Node.js 20+ (`npm`)
- Rust toolchain (`cargo`, Rust 1.85+)
- Platform Tauri v2 prerequisites (Xcode Command Line Tools on macOS; Visual Studio C++ Build Tools + WebView2 on Windows)

### Commands
```bash
npm install
npm run dev          # Vite frontend dev server
npm run tauri dev    # Run desktop app in development mode
npm run tauri build  # Build release desktop installer (.dmg / .exe / .msi / .AppImage)
```

## Open Source & Attribution

Gala iOS Installer is licensed under the [MIT License](./LICENSE) and is built upon the open-source [iloader](https://github.com/nab138/iloader) project by nab138. See [ATTRIBUTION.md](./ATTRIBUTION.md), [NOTICE.md](./NOTICE.md), and [THIRD-PARTY-LICENSES.md](./THIRD-PARTY-LICENSES.md) for complete credits.
