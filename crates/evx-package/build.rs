//! Release builds (EVX_RELEASE=1) trust only Evactis's package keys: the test key is not
//! compiled in at all (ADR 0030), and a release without any Evactis key fails to build.
fn main() {
    println!("cargo::rustc-check-cfg=cfg(evx_release)");
    println!("cargo:rerun-if-env-changed=EVX_RELEASE");
    println!("cargo:rerun-if-changed=../../packages/package-format/keys/release.json");
    println!("cargo:rerun-if-changed=../../packages/package-format/keys/test.json");
    if std::env::var("EVX_RELEASE").as_deref() == Ok("1") {
        let release = std::fs::read_to_string("../../packages/package-format/keys/release.json")
            .expect("packages/package-format/keys/release.json");
        if !release.contains("\"publicKey\"") {
            panic!(
                "A release build needs Evactis's package key: add its public entry to \
                 packages/package-format/keys/release.json (tools/package-key.mjs new)"
            );
        }
        println!("cargo:rustc-cfg=evx_release");
    }
}
