# Tessel

> *Working codename — MIT-licensed, local-first desktop app for fetching, organizing, reading, and curating your X (Twitter) bookmarks.*

Tessel turns an unstructured graveyard of X bookmarks into a calm, fast, deeply customizable personal library and knowledge base—built with **Tauri 2 (Rust)** and **React 19** for native desktop responsiveness (~10 MB shell footprint) without Electron bloat.

---

## Download & Install

Prebuilt native installers are published on **[GitHub Releases](https://github.com/xt3jas/Tessel/releases)** for every tagged release (`v*`):

- **macOS (`.dmg`):** Available for Apple Silicon (`aarch64`) and Intel (`x86_64`). Open the `.dmg` and drag **Tessel.app** into **Applications**.
  > *Unsigned open-source macOS build note:* If macOS Gatekeeper warns on first launch, right-click **Tessel.app** → **Open** (or run `xattr -cr /Applications/Tessel.app`).
- **Windows (`.exe` / `.msi`):** Run the NSIS setup installer or MSI package.
- **Linux (`.AppImage` / `.deb`):** Mark the `.AppImage` executable (`chmod +x Tessel_*.AppImage`) or install the `.deb` via `sudo apt install ./Tessel_*.deb`.

---

## Core Pillars

- **Zero-Friction Pluggable Ingestion**
  - **1-Click Setup Wizard Login:** Opens a native WebView directly to `x.com/login`, captures session cookies strictly in your OS Keychain, and runs automatic **30-minute background sync**.
  - **Instant On-Demand Paste:** Paste any X link (`Cmd+K` or Quick Add) to fetch and index it immediately.
  - **Pluggable Adapters:** Official X API v2 (OAuth 2.0 PKCE), JSON / X Archive import, and a built-in Demo Dataset for immediate evaluation.
- **4 Onboarding Organization Modes (Unified Data Model)**
  - **AI Auto-Topics + Collections**
  - **Zero-Folder Visual Brain**
  - **Reading Queue & Triage**
  - **Structured Folders & Smart Rules**
  - Every workflow has **100% deterministic, zero-AI fallbacks**—AI keys are completely optional.
- **Declarative 5-Dimensional UI/UX Identity Engine**
  - Choose from **4 built-in visual identities** during onboarding (*Craft & Native*, *Precision*, *Gallery*, *Spaces*) controlling surfaces, typography, geometry/density, layout/chrome, and motion physics.
  - **Vivaldi-style Theme Studio:** Visual sliders, raw JSON + scoped CSS editor, shareable `.tessel-theme.json` packs, and an optional **AI Theme Designer** that patches the validated theme schema from natural language.
- **Progressive-Disclosure Reader & Knowledge Base**
  - Clean tweet & stitched thread rendering, on-demand external article **Reader View**, text highlights & margin notes, **Live Obsidian Vault Mirroring** (YAML frontmatter + `[[wikilinks]]`), and an interactive **Knowledge Graph**.

---

## Privacy & Security Guarantees

- **OS Keychain Secret Storage:** X session credentials, OAuth tokens, and optional BYOK AI API keys live strictly in your OS Keychain (macOS Keychain / Windows Credential Manager / Linux Secret Service)—never in plaintext files or SQLite.
- **Direct Device-to-Provider AI:** When you supply an AI key (OpenAI, Gemini, Anthropic, OpenRouter) or connect local **Ollama**, requests go directly from your device to your chosen provider with zero intermediary servers.
- **Local-First Search:** Offline **SQLite FTS5** full-text search is always active, with optional hybrid vector cosine search when embeddings are enabled.
- **Phase 2 Opt-In Zero-Knowledge E2EE Sync (Planned):** Future cloud sync encrypts compressed text/metadata snapshots client-side before leaving your device, surviving deleted tweets while keeping heavy media out of cloud databases.

---

## Planned Monorepo Layout

```text
tessel/
├── packages/
│   └── core/          # @tessel/core: Zod schemas, 5D Identity Engine, deterministic rules,
│                      #   Markdown/Obsidian serializer, BYOK AI orchestrator, E2EE primitives
├── apps/
│   ├── desktop/       # Tauri 2 (Rust) + React 19 native desktop application
│   └── sync-server/   # (Phase 2) Self-hostable zero-knowledge E2EE sync relay
└── scripts/           # Workspace & tooling helpers
```

---

## Development & Building Installers Locally

- **Node.js** `>= 22.0.0` (with npm workspaces)
- **Rust & Cargo** (via [rustup](https://rustup.rs/)) + platform [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools on macOS)

```bash
npm install
npm run typecheck
npm test
npm run build

# Launch native desktop app in dev mode
npm run tauri:dev

# Build a native installable bundle (.dmg / .app / .exe / .AppImage) locally
npm run tauri:build
```

---

## License

[MIT](LICENSE) © 2026 Tejas Shandilya (`xt3jas`)
