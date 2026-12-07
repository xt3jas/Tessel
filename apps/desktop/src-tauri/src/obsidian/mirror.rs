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

/// Extracts everything after `<!-- tessel:user-notes -->` verbatim (stripping only the
/// single immediate newline right after the marker), matching `@tessel/core`.
pub fn extract_preserved_user_notes(existing_content: &str) -> Option<String> {
    let marker_idx = existing_content.find(USER_NOTES_MARKER)?;
    let after_marker = &existing_content[marker_idx + USER_NOTES_MARKER.len()..];

    let remainder = if let Some(stripped) = after_marker.strip_prefix("\r\n") {
        stripped
    } else if let Some(stripped) = after_marker.strip_prefix('\n') {
        stripped
    } else {
        after_marker
    };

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

    if let Some(marker_idx) = rendered.find(USER_NOTES_MARKER) {
        let prefix = &rendered[..marker_idx];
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
