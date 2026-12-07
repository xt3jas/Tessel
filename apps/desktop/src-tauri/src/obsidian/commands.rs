use super::mirror::{
    inspect_obsidian_vault, mirror_markdown_files_to_vault, read_text_import_file,
    write_text_export_file, ObsidianMirrorItem, ObsidianMirrorReport, ObsidianVaultStatus,
};

#[tauri::command]
pub fn obsidian_inspect_vault(vault_path: String) -> ObsidianVaultStatus {
    inspect_obsidian_vault(&vault_path)
}

#[tauri::command]
pub fn obsidian_mirror_files(
    vault_path: String,
    items: Vec<ObsidianMirrorItem>,
) -> Result<ObsidianMirrorReport, String> {
    mirror_markdown_files_to_vault(&vault_path, &items)
}

#[tauri::command]
pub fn export_write_text_file(target_path: String, content: String) -> Result<String, String> {
    write_text_export_file(&target_path, &content)
}

#[tauri::command]
pub fn export_read_text_file(target_path: String) -> Result<String, String> {
    read_text_import_file(&target_path)
}
