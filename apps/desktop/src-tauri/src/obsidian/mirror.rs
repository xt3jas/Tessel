use std::fs::{self, File};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde::{Deserialize, Serialize};

pub const USER_NOTES_MARKER: &str = "<!-- tessel:user-notes -->";

static ATOMIC_TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ObsidianMirrorItem {
    pub relative_path: String,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ObsidianMirrorReport {
    pub vault_path: String,
    pub written_count: usize,
    pub skipped_unchanged_count: usize,
    pub failed_count: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ObsidianVaultStatus {
    pub vault_path: String,
    pub exists: bool,
    pub is_directory: bool,
    pub writable: bool,
    pub has_obsidian_config: bool,
    pub markdown_file_count: usize,
}

/// Validates and normalizes a vault-relative Markdown path.
/// Blocks empty paths, NUL bytes, absolute/home/drive-prefixed paths, `..` traversal,
/// unsafe filename characters, and non-`.md` targets.
pub fn sanitize_relative_vault_path(raw: &str) -> Result<PathBuf, String> {
    if raw.is_empty() {
        return Err("Relative vault path must not be empty".to_string());
    }
    if raw.contains('\0') {
        return Err("Relative vault path contains NUL byte".to_string());
    }

    let normalized = raw.replace('\\', "/");
    if normalized.starts_with('/') || normalized.starts_with('~') {
        return Err(format!("Vault path must be relative: {raw}"));
    }
    if Path::new(&normalized).is_absolute() {
        return Err(format!("Vault path must not be absolute: {raw}"));
    }

    let mut clean = PathBuf::new();
    let mut segment_count = 0usize;

    for segment in normalized.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." {
            return Err(format!("Invalid path segment in vault path: {raw}"));
        }
        if segment
            .chars()
            .any(|ch| ch.is_control() || matches!(ch, ':' | '<' | '>' | '"' | '|' | '?' | '*'))
        {
            return Err(format!("Disallowed character in vault path segment: {raw}"));
        }
        clean.push(segment);
        segment_count += 1;
    }

    if segment_count == 0 {
        return Err("Relative vault path must contain a filename".to_string());
    }

    // Confirm Rust's path parser sees strictly normal components.
    if clean
        .components()
        .any(|component| !matches!(component, Component::Normal(_)))
    {
        return Err(format!("Unsafe vault path components: {raw}"));
    }

    let is_markdown = clean
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("md"))
        .unwrap_or(false);

    if !is_markdown {
        return Err(format!("Vault mirror files must end with .md: {raw}"));
    }

    Ok(clean)
}

fn find_user_notes_marker_span(content: &str) -> Option<(usize, usize)> {
    let mut offset = 0usize;
    let mut last_span = None;
    for line in content.split_inclusive('\n') {
        let line_len = line.len();
        let stripped = line.trim_end_matches(&['\r', '\n'][..]).trim();
        if stripped == USER_NOTES_MARKER {
            last_span = Some((offset, offset + line_len));
        }
        offset += line_len;
    }
    last_span
}

/// Extracts everything after the standalone trailing `<!-- tessel:user-notes -->` marker
/// line verbatim, ignoring any mid-line mentions inside tweet or highlight prose.
pub fn extract_preserved_user_notes(existing_content: &str) -> Option<String> {
    let (_line_start, content_start) = find_user_notes_marker_span(existing_content)?;
    let remainder = &existing_content[content_start..];
    if remainder.is_empty() {
        None
    } else {
        Some(remainder.to_string())
    }
}

/// Merges preserved user notes from an existing Obsidian file into freshly rendered Markdown.
pub fn merge_preserved_user_notes(rendered: &str, existing_content: Option<&str>) -> String {
    let preserved = existing_content.and_then(extract_preserved_user_notes);
    let Some(notes) = preserved else {
        return rendered.to_string();
    };

    let normalized_notes = if notes.ends_with('\n') {
        notes
    } else {
        format!("{notes}\n")
    };

    if let Some((marker_start, _content_start)) = find_user_notes_marker_span(rendered) {
        let prefix = &rendered[..marker_start];
        format!("{prefix}{USER_NOTES_MARKER}\n{normalized_notes}")
    } else {
        let trimmed = rendered.trim_end_matches(&['\r', '\n'][..]);
        format!("{trimmed}\n\n{USER_NOTES_MARKER}\n{normalized_notes}")
    }
}

/// Writes UTF-8 content to `target` atomically via a sibling temporary file + `fs::rename`.
pub fn write_file_atomic(target: &Path, content: &str) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| format!("Target path has no parent directory: {}", target.display()))?;
    fs::create_dir_all(parent)
        .map_err(|err| format!("Failed to create directory {}: {err}", parent.display()))?;

    let seq = ATOMIC_TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let tmp_path = parent.join(format!(".tessel-tmp-{pid}-{seq}.tmp"));

    let write_result = (|| -> Result<(), String> {
        let mut file = File::create(&tmp_path)
            .map_err(|err| format!("Failed to create temp file {}: {err}", tmp_path.display()))?;
        file.write_all(content.as_bytes())
            .map_err(|err| format!("Failed to write temp file {}: {err}", tmp_path.display()))?;
        file.sync_all()
            .map_err(|err| format!("Failed to flush temp file {}: {err}", tmp_path.display()))?;
        Ok(())
    })();

    if let Err(err) = write_result {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    if let Err(err) = fs::rename(&tmp_path, target) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!(
            "Failed to atomically move temp file to {}: {err}",
            target.display()
        ));
    }

    Ok(())
}

/// Validates the vault directory and mirrors Markdown notes atomically while preserving user notes.
pub fn mirror_markdown_files_to_vault(
    vault_path: &str,
    items: &[ObsidianMirrorItem],
) -> Result<ObsidianMirrorReport, String> {
    let trimmed_vault = vault_path.trim();
    if trimmed_vault.is_empty() {
        return Err("Obsidian vault path must not be empty".to_string());
    }

    let vault_root = Path::new(trimmed_vault);
    if !vault_root.exists() {
        return Err(format!(
            "Obsidian vault folder does not exist: {trimmed_vault}"
        ));
    }
    if !vault_root.is_dir() {
        return Err(format!(
            "Obsidian vault path is not a directory: {trimmed_vault}"
        ));
    }

    let canonical_root = fs::canonicalize(vault_root)
        .map_err(|err| format!("Failed to resolve Obsidian vault path: {err}"))?;

    let mut report = ObsidianMirrorReport {
        vault_path: canonical_root.display().to_string(),
        written_count: 0,
        skipped_unchanged_count: 0,
        failed_count: 0,
        errors: Vec::new(),
    };

    for item in items {
        let rel_path = match sanitize_relative_vault_path(&item.relative_path) {
            Ok(path) => path,
            Err(err) => {
                report.failed_count += 1;
                report.errors.push(err);
                continue;
            }
        };

        let target = canonical_root.join(&rel_path);
        if let Some(parent) = target.parent() {
            if let Err(err) = fs::create_dir_all(parent) {
                report.failed_count += 1;
                report.errors.push(format!(
                    "Failed to prepare directory for {}: {err}",
                    item.relative_path
                ));
                continue;
            }
            match fs::canonicalize(parent) {
                Ok(canonical_parent) if canonical_parent.starts_with(&canonical_root) => {}
                Ok(_) => {
                    report.failed_count += 1;
                    report.errors.push(format!(
                        "Refused to write outside vault boundary via symlink: {}",
                        item.relative_path
                    ));
                    continue;
                }
                Err(err) => {
                    report.failed_count += 1;
                    report.errors.push(format!(
                        "Failed to verify directory boundary for {}: {err}",
                        item.relative_path
                    ));
                    continue;
                }
            }
        }

        if let Ok(meta) = fs::symlink_metadata(&target) {
            if meta.file_type().is_symlink() {
                report.failed_count += 1;
                report.errors.push(format!(
                    "Refused to overwrite symlink inside vault: {}",
                    item.relative_path
                ));
                continue;
            }
        }

        let existing = match fs::read_to_string(&target) {
            Ok(content) => Some(content),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => None,
            Err(err) => {
                report.failed_count += 1;
                report.errors.push(format!(
                    "Failed to read existing note {}: {err}",
                    item.relative_path
                ));
                continue;
            }
        };

        let final_content = merge_preserved_user_notes(&item.content, existing.as_deref());
        if existing.as_deref() == Some(final_content.as_str()) {
            report.skipped_unchanged_count += 1;
            continue;
        }

        match write_file_atomic(&target, &final_content) {
            Ok(()) => report.written_count += 1,
            Err(err) => {
                report.failed_count += 1;
                report.errors.push(err);
            }
        }
    }

    Ok(report)
}

fn count_markdown_files_bounded(dir: &Path, depth: usize) -> usize {
    if depth > 4 {
        return 0;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };

    let mut count = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.starts_with('.') {
            continue;
        }
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let path = entry.path();
        if file_type.is_dir() {
            count += count_markdown_files_bounded(&path, depth + 1);
        } else if file_type.is_file()
            && path
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| ext.eq_ignore_ascii_case("md"))
                .unwrap_or(false)
        {
            count += 1;
        }
    }
    count
}

fn probe_directory_writable(dir: &Path) -> bool {
    let seq = ATOMIC_TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let probe_path = dir.join(format!(".tessel-write-probe-{pid}-{seq}"));
    match File::create(&probe_path) {
        Ok(file) => {
            drop(file);
            let _ = fs::remove_file(&probe_path);
            true
        }
        Err(_) => false,
    }
}

/// Inspects a candidate Obsidian vault folder without mutating user content.
pub fn inspect_obsidian_vault(vault_path: &str) -> ObsidianVaultStatus {
    let trimmed = vault_path.trim();
    let path = Path::new(trimmed);
    let exists = !trimmed.is_empty() && path.exists();
    let is_directory = exists && path.is_dir();
    let has_obsidian_config = is_directory && path.join(".obsidian").is_dir();
    let writable = is_directory && probe_directory_writable(path);
    let markdown_file_count = if is_directory {
        count_markdown_files_bounded(path, 0)
    } else {
        0
    };

    ObsidianVaultStatus {
        vault_path: trimmed.to_string(),
        exists,
        is_directory,
        writable,
        has_obsidian_config,
        markdown_file_count,
    }
}

/// Writes an arbitrary text export (JSON, CSV, Markdown) atomically to `target_path`.
pub fn write_text_export_file(target_path: &str, content: &str) -> Result<String, String> {
    let trimmed = target_path.trim();
    if trimmed.is_empty() {
        return Err("Export target path must not be empty".to_string());
    }
    if trimmed.contains('\0') {
        return Err("Export target path contains NUL byte".to_string());
    }

    let path = Path::new(trimmed);
    write_file_atomic(path, content)?;
    Ok(trimmed.to_string())
}

pub const MAX_TEXT_IMPORT_BYTES: u64 = 512 * 1024;

/// Reads a UTF-8 text file (such as a `.tessel-theme.json` pack) with strict bounds.
pub fn read_text_import_file(target_path: &str) -> Result<String, String> {
    let trimmed = target_path.trim();
    if trimmed.is_empty() {
        return Err("Import file path must not be empty".to_string());
    }
    if trimmed.contains('\0') {
        return Err("Import file path contains NUL byte".to_string());
    }

    let path = Path::new(trimmed);
    let metadata = fs::metadata(path)
        .map_err(|err| format!("Unable to inspect file {}: {err}", path.display()))?;
    if !metadata.is_file() {
        return Err(format!("Import path is not a regular file: {trimmed}"));
    }
    if metadata.len() > MAX_TEXT_IMPORT_BYTES {
        return Err(format!(
            "Import file exceeds maximum size of {} bytes",
            MAX_TEXT_IMPORT_BYTES
        ));
    }

    fs::read_to_string(path).map_err(|err| format!("Failed to read UTF-8 file {trimmed}: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let seq = ATOMIC_TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!(
                "tessel-obsidian-test-{label}-{}-{seq}",
                std::process::id()
            ));
            fs::create_dir_all(&dir).expect("create temp test vault");
            Self(dir)
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn sanitize_relative_vault_path_blocks_traversal_absolute_and_non_markdown() {
        assert_eq!(
            sanitize_relative_vault_path("AI Agents/2026-12-karpathy.md").unwrap(),
            PathBuf::from("AI Agents").join("2026-12-karpathy.md")
        );
        assert_eq!(
            sanitize_relative_vault_path("2026-12\\note.md").unwrap(),
            PathBuf::from("2026-12").join("note.md")
        );

        for invalid in [
            "",
            "../secret.md",
            "AI/../../etc/passwd.md",
            "/etc/passwd.md",
            "~/notes.md",
            "C:\\vault\\note.md",
            "note.txt",
            "folder/no-extension",
            "folder//double.md",
            "bad\0name.md",
        ] {
            assert!(
                sanitize_relative_vault_path(invalid).is_err(),
                "expected error for invalid vault path: {invalid:?}"
            );
        }
    }

    #[test]
    fn mirror_markdown_files_writes_atomically_skips_unchanged_and_preserves_user_notes() {
        let vault = TempDirGuard::new("mirror");
        fs::create_dir_all(vault.0.join(".obsidian")).unwrap();
        let vault_str = vault.0.to_string_lossy().to_string();

        let rel = "AI Agents/2026-12-karpathy-001.md";
        let initial_content = format!(
            "---\nid: bm-1\nsummary: \"Initial summary\"\n---\n\n# Initial Heading\n\nBody copy.\n\n{USER_NOTES_MARKER}\n"
        );

        let first = mirror_markdown_files_to_vault(
            &vault_str,
            &[ObsidianMirrorItem {
                relative_path: rel.to_string(),
                content: initial_content.clone(),
            }],
        )
        .unwrap();

        assert_eq!(first.written_count, 1);
        assert_eq!(first.skipped_unchanged_count, 0);
        assert_eq!(first.failed_count, 0);

        let target_file = vault.0.join("AI Agents").join("2026-12-karpathy-001.md");
        assert_eq!(fs::read_to_string(&target_file).unwrap(), initial_content);

        // User edits below <!-- tessel:user-notes --> in Obsidian.
        let user_notes = "\nMy personal Obsidian notes\n\n- Connected to [[Memory Systems]] #deep-work\n";
        fs::write(&target_file, format!("{initial_content}{user_notes}")).unwrap();

        // Tessel updates bookmark metadata/summary above the marker and mirrors again.
        let updated_render = format!(
            "---\nid: bm-1\nsummary: \"Refreshed AI summary\"\n---\n\n# Refreshed Heading\n\nUpdated body copy.\n\n{USER_NOTES_MARKER}\n"
        );
        let second = mirror_markdown_files_to_vault(
            &vault_str,
            &[
                ObsidianMirrorItem {
                    relative_path: rel.to_string(),
                    content: updated_render.clone(),
                },
                ObsidianMirrorItem {
                    relative_path: "../escape.md".to_string(),
                    content: "# Should fail".to_string(),
                },
            ],
        )
        .unwrap();

        assert_eq!(second.written_count, 1);
        assert_eq!(second.skipped_unchanged_count, 0);
        assert_eq!(second.failed_count, 1);

        let after_second = fs::read_to_string(&target_file).unwrap();
        assert!(after_second.contains("# Refreshed Heading"));
        assert!(after_second.contains("- Connected to [[Memory Systems]] #deep-work"));

        // Ensure inline prose/highlight mentions of <!-- tessel:user-notes --> are ignored.
        let inline_mention_rel = "AI Agents/inline-mention.md";
        let inline_render = format!(
            "# Inline Mention\n\nPreserve {USER_NOTES_MARKER} blocks on mirror updates.\n\n{USER_NOTES_MARKER}\n"
        );
        let inline_first = mirror_markdown_files_to_vault(
            &vault_str,
            &[ObsidianMirrorItem {
                relative_path: inline_mention_rel.to_string(),
                content: inline_render.clone(),
            }],
        )
        .unwrap();
        assert_eq!(inline_first.written_count, 1);

        let inline_repeat = mirror_markdown_files_to_vault(
            &vault_str,
            &[ObsidianMirrorItem {
                relative_path: inline_mention_rel.to_string(),
                content: inline_render,
            }],
        )
        .unwrap();
        assert_eq!(inline_repeat.written_count, 0);
        assert_eq!(inline_repeat.skipped_unchanged_count, 1);

        // Re-mirroring identical content skips writing unchanged files.
        let third = mirror_markdown_files_to_vault(
            &vault_str,
            &[ObsidianMirrorItem {
                relative_path: rel.to_string(),
                content: updated_render,
            }],
        )
        .unwrap();

        assert_eq!(third.written_count, 0);
        assert_eq!(third.skipped_unchanged_count, 1);
        assert_eq!(third.failed_count, 0);

        // Confirm no leftover temporary files exist next to the note.
        let leftover_tmps: Vec<_> = fs::read_dir(vault.0.join("AI Agents"))
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".tessel-tmp-"))
            .collect();
        assert!(leftover_tmps.is_empty());
    }

    #[test]
    fn inspect_obsidian_vault_and_write_text_export_file() {
        let vault = TempDirGuard::new("inspect");
        fs::create_dir_all(vault.0.join(".obsidian")).unwrap();
        fs::write(vault.0.join("existing.md"), "# Existing\n").unwrap();

        let status = inspect_obsidian_vault(vault.0.to_string_lossy().as_ref());
        assert!(status.exists);
        assert!(status.is_directory);
        assert!(status.writable);
        assert!(status.has_obsidian_config);
        assert_eq!(status.markdown_file_count, 1);

        let missing = inspect_obsidian_vault("/nonexistent/tessel/vault/path/for/tests");
        assert!(!missing.exists);
        assert!(!missing.is_directory);
        assert!(!missing.writable);
        assert_eq!(missing.markdown_file_count, 0);

        let export_target = vault.0.join("exports").join("bookmarks.json");
        let saved = write_text_export_file(export_target.to_string_lossy().as_ref(), "{\"ok\":true}")
            .unwrap();
        assert_eq!(saved, export_target.to_string_lossy());
        assert_eq!(fs::read_to_string(&export_target).unwrap(), "{\"ok\":true}");
    }

    #[test]
    fn read_text_import_file_validates_existence_and_size_limit() {
        let vault = TempDirGuard::new("import-text");
        let valid_path = vault.0.join("custom.tessel-theme.json");
        fs::write(&valid_path, "{\"id\":\"custom\"}").unwrap();

        let content = read_text_import_file(valid_path.to_string_lossy().as_ref()).unwrap();
        assert_eq!(content, "{\"id\":\"custom\"}");

        let missing = read_text_import_file(vault.0.join("missing.json").to_string_lossy().as_ref());
        assert!(missing.is_err());

        let oversized_path = vault.0.join("oversized.json");
        let big = "a".repeat((MAX_TEXT_IMPORT_BYTES as usize) + 1);
        fs::write(&oversized_path, big).unwrap();
        let err = read_text_import_file(oversized_path.to_string_lossy().as_ref()).unwrap_err();
        assert!(err.contains("maximum size"));
    }
}
