## Summary

<!-- Briefly describe what this PR introduces or fixes and why. -->

## Scope

- **Branch / PR Goal:**
- **Modified Packages / Areas:**

## Privacy & Security Check

- [ ] No secrets, API keys, cookies, `.env` files, or local SQLite databases are committed.
- [ ] Any secret handling uses OS Keychain storage (never plaintext config or `localStorage`).
- [ ] Zero-AI deterministic fallback remains intact (if touching classification, search, or themes).

## Verification

<!-- Paste exact commands run and their results. -->

- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` *(if Rust code changed)*
