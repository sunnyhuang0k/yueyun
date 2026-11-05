//! Ensure the future frontend has an embeddable placeholder.

fn main() {
    let dist = std::path::Path::new("frontend/dist");
    std::fs::create_dir_all(dist).expect("cannot create frontend/dist");
    let index = dist.join("index.html");
    if !index.exists() {
        std::fs::write(
            &index,
            "<!doctype html><html><body><p>Yueyun frontend not built.</p></body></html>\n",
        )
        .expect("cannot create frontend placeholder");
    }
    println!("cargo:rerun-if-changed=frontend/dist");
}
