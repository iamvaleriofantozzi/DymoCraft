# 🏷️ DymoCraft

> **Free your DYMO printers!** 🔓🖨️

![DymoCraft running on a MacBook Pro next to a DYMO LabelWriter 450 Twin Turbo](assets/hero-dymocraft.png)

**DymoCraft** is a lightweight, **100% offline** desktop label editor built to liberate DYMO thermal printers from bloated, restrictive proprietary software. Design, import, calibrate, and print your labels on your own terms — directly over **USB (CUPS)** or across your **local network (IPP/IPPS)**, including via a Raspberry Pi print server.

🌐 **Website**: [iamvaleriofantozzi.github.io/DymoCraft](https://iamvaleriofantozzi.github.io/DymoCraft/) · 📦 **Releases**: [Latest Download](https://github.com/iamvaleriofantozzi/DymoCraft/releases/latest)

---

## ✨ Why DymoCraft?

DYMO printers are great hardware, often held back by slow proprietary apps, intrusive updates, or dropped OS support. **DymoCraft** gives you full control back:

- 🔓 **Free & Offline**: No accounts, no telemetry, no cloud lock-in.
- 🎨 **True-to-Scale Visual Editor**: Real-world die-cut canvas with rounded corners, 90° rotation, and 2-up label support.
- 🖨️ **Print Anywhere**: Direct USB printing via CUPS (macOS) or LAN printing over **IPP/IPPS** with automatic mDNS/Bonjour discovery.
- 🔄 **Twin Turbo Support**: Dedicated **Left** and **Right** roll selection with label feed control.
- 🎯 **Millimeter-Precision Calibration**: Hierarchical print offset configuration (`offsets.default.json` + per-printer/per-media overrides) to align every roll accurately.
- 📂 **Import & Variable Data**: Open legacy `.label` and `.dymo` files, import records from **CSV / Excel**, and generate barcodes & QR codes on the fly.
- 🪄 **Thermal-Ready Images**: Thermal dithering optimization and native macOS background removal.
- 📄 **1:1 PDF Export**: Export print-ready PDFs with exact physical label dimensions.
- 🌍 **Multilingual UI**: English and Italian interface built in.

---

## 📦 Download & Install

### 🍺 Homebrew (macOS — Recommended)

```sh
brew install --cask iamvaleriofantozzi/tap/dymocraft
```

### ⬇️ Direct Download

Grab the latest installer for **macOS (Universal — Apple Silicon & Intel)**, **Windows** (`.msi` / `.exe`), or **Linux** (`.AppImage` / `.deb` / `.rpm`) directly from the **[GitHub Releases](https://github.com/iamvaleriofantozzi/DymoCraft/releases/latest)** page.

> **macOS Gatekeeper note**: Community builds are ad-hoc signed. If macOS warns that the app is from an unidentified developer, right-click **DymoCraft.app → Open** (or allow it in **System Settings → Privacy & Security**).

---

## 🖼️ Editor Preview

![DymoCraft Label Editor](assets/screenshot-editor.png)

---

## 🛠️ Tech Stack

- **Desktop & Backend**: [Tauri v2](https://v2.tauri.app/) + **Rust** (CUPS, IPP/IPPS, mDNS, image processing)
- **Frontend**: **React 19** + **TypeScript** + **Vite**
- **Formats & Generation**: `pdf-lib`, `bwip-js`, `exceljs`, `papaparse`

---

## 🚀 Quick Start (Development)

Make sure you have **Node.js**, **pnpm**, and the **Rust** toolchain installed.

```sh
# Install dependencies
pnpm install --frozen-lockfile

# Run in development mode
pnpm tauri dev
```

### 🧪 Checks & Tests

```sh
# TypeScript type-checking
pnpm check

# Frontend unit tests
pnpm test

# Rust backend tests
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

---

## 🤝 Contributing

Have a DYMO printer and want to help test new models, media formats, or platforms? Issues, PRs, and physical print test reports are always welcome! 💪

---

## 📜 License

This project is licensed under the **[PolyForm Noncommercial 1.0.0](LICENSE)** license — free for personal, educational, and non-commercial use. Commercial use and resale are prohibited.

---

<p align="center">
  Made with ❤️ by <a href="https://github.com/iamvaleriofantozzi"><strong>iamvaleriofantozzi</strong></a>
</p>
