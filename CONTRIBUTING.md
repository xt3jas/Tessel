# Contributing to Tessel

Thank you for helping build Tessel! Please follow these lightweight repository conventions so code review stays fast, clean, and trustworthy.

## Branch & Pull Request Workflow

- Never commit directly to `main`.
- Create a dedicated, single-responsibility branch for each feature or fix (e.g. `feat/core-identity-engine`, `fix/sqlite-fts-escaping`, `chore/ci-cache`).
- Open a focused Pull Request targeting `main` using the repository PR template.

## Commit Style

Use [Conventional Commits](https://www.conventionalcommits.org/) with small, atomic, always-green commits:

- `feat(scope): ...` — new capability
- `fix(scope): ...` — bug fix
- `test(scope): ...` — tests without production code changes
- `docs: ...` — documentation updates
- `chore(scope): ...` — tooling, scaffolding, CI

## Verification Before Opening a PR

Run all relevant checks locally before pushing:

```bash
npm run typecheck
npm test
npm run build
```

When `apps/desktop/src-tauri` is present, also verify the Rust backend:

```bash
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

## Privacy & Security Rules

- **Never** commit `.env` files, API keys, session cookies, local SQLite databases (`*.db`, `*.sqlite*`), or personal bookmark exports.
- Secrets must always be stored via the OS Keychain abstraction—never in SQLite, `localStorage`, or logs.
- Every organization, search, and UI feature must preserve a clean deterministic fallback when no AI key is configured.
