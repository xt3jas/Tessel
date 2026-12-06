fn main() {
    // Ensure ../dist exists so cargo check/test works on a clean checkout before Vite builds.
    let _ = std::fs::create_dir_all("../dist");
    tauri_build::build();
}
