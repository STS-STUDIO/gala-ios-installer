# Contributing to Gala iOS Installer

Thank you for helping improve **Gala iOS Installer** by STS Studio!

## Scope

- **Desktop UI & Orchestration** (`src/`, `src-tauri/`): 1-click setup for **Gala Helper** and **Gala Client**, automatic device pairing injection, and post-install guidance.
- **Core Apple Sideloading & iOS Device Communication**: Powered by upstream open-source Rust crates (`isideload` and `idevice`, MIT License). Low-level protocol improvements should generally be submitted upstream so the broader open-source ecosystem benefits.

## Pull Request Guidelines

1. Open an issue or check existing issues before starting large changes.
2. Keep pull requests focused, well-tested (`cargo test --lib` and `npm run build`), and free of credentials, Apple IDs, signing certificates, or device identifiers.
3. Preserve all open-source licenses and copyright notices (`LICENSE`, `ATTRIBUTION.md`, `NOTICE.md`, `THIRD-PARTY-LICENSES.md`).
4. Mark modified source files with `// Modified by STS Studio - 2026` where appropriate.
5. No piracy, stolen enterprise certificates, or unauthorized redistribution of third-party assets.

## Support

Visit [galaclient.com/ios](https://galaclient.com/ios) or join the STS Studio community Discord for setup help.
