use std::env;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=src/bg_remove.m");

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
        let obj_path = out_dir.join("bg_remove.o");
        let lib_path = out_dir.join("libbg_remove.a");
        let arch = match env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
            Ok("aarch64") => "arm64",
            Ok("x86_64") => "x86_64",
            other => panic!("Unsupported macOS target arch: {:?}", other),
        };

        let status = Command::new("clang")
            .args([
                "-c",
                "-fobjc-arc",
                "-O2",
                "-arch",
                arch,
                "-mmacosx-version-min=11.0",
                "src/bg_remove.m",
                "-o",
            ])
            .arg(&obj_path)
            .status()
            .expect("failed to run clang for bg_remove.m");
        assert!(status.success(), "clang failed compiling src/bg_remove.m");

        let status = Command::new("ar")
            .args(["rcs"])
            .arg(&lib_path)
            .arg(&obj_path)
            .status()
            .expect("failed to run ar for libbg_remove.a");
        assert!(status.success(), "ar failed creating libbg_remove.a");

        println!("cargo:rustc-link-search=native={}", out_dir.display());
        println!("cargo:rustc-link-lib=static=bg_remove");
        for fw in [
            "Foundation",
            "Vision",
            "CoreImage",
            "CoreGraphics",
            "CoreVideo",
            "ImageIO",
            "UniformTypeIdentifiers",
        ] {
            println!("cargo:rustc-link-lib=framework={fw}");
        }
    }

    tauri_build::build()
}
