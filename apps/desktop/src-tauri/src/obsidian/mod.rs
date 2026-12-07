pub mod commands;
pub mod mirror;

pub use mirror::{
    extract_preserved_user_notes, inspect_obsidian_vault, merge_preserved_user_notes,
    mirror_markdown_files_to_vault, read_text_import_file, sanitize_relative_vault_path,
    write_file_atomic, write_text_export_file, ObsidianMirrorItem, ObsidianMirrorReport,
    ObsidianVaultStatus, USER_NOTES_MARKER,
};
