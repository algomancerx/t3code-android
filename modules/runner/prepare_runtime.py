#!/usr/bin/env python3
"""
prepare_runtime.py - Assembles the T3 Code ARM64 runtime, glibc 2.39+ loader,
Android compatibility shims, and cryptographic manifest into destination path.
"""
import sys
import os
import shutil
import tarfile
import urllib.request

RUNNER_DIR = os.path.dirname(os.path.abspath(__file__))
MODULES_DIR = os.path.dirname(RUNNER_DIR)
sys.path.insert(0, os.path.join(MODULES_DIR, "core", "bundle"))
sys.path.insert(0, os.path.join(MODULES_DIR, "core", "manifest"))

import layout
import pack_binaries
import pack_libraries
import pack_certs
import pack_seed
import manifest_builder
import manifest_verifier

T3_VERSION = os.environ.get("T3_VERSION", "0.1.17")
T3_TARBALL_URL = os.environ.get(
    "T3_TARBALL_URL",
    f"https://github.com/pingdotgg/t3code/releases/download/v{T3_VERSION}/t3-{T3_VERSION}-linux-arm64.tar.gz",
)
DEFAULT_DEST = "/data/user/0/com.t3code.local/files/runtime"

# Optional binaries safe to trim (~48.7 MB) when using CPU backends on Android
TRIM_SUFFIXES = (
    "/libggml-vulkan.so",
    "/musl_arm64/koffi.node",
    "/@cursor/sdk-linux-arm64/bin/cursorsandbox",
)


def _should_trim(member_name: str) -> bool:
    norm = "/" + member_name.lstrip("./")
    return any(norm.endswith(s) for s in TRIM_SUFFIXES)


def _extract_t3_tarball(tar_path: str, dest_t3_dir: str, loader_path: str):
    os.makedirs(dest_t3_dir, exist_ok=True)
    count = 0
    with tarfile.open(tar_path, "r:gz") as tf:
        for member in tf.getmembers():
            parts = member.name.lstrip("./").split("/", 1)
            rel = parts[1] if len(parts) == 2 else parts[0]
            if not rel or rel == ".":
                continue
            if _should_trim(rel):
                continue
            target = os.path.join(dest_t3_dir, rel)
            if member.isdir():
                os.makedirs(target, exist_ok=True)
                continue
            if member.issym() or member.islnk():
                os.makedirs(os.path.dirname(target), exist_ok=True)
                if os.path.lexists(target):
                    os.unlink(target)
                try:
                    os.symlink(member.linkname, target)
                except OSError:
                    pass
                count += 1
                continue
            if member.isfile():
                os.makedirs(os.path.dirname(target), exist_ok=True)
                with tf.extractfile(member) as src, open(target, "wb") as dst:
                    shutil.copyfileobj(src, dst)
                if member.mode & 0o111:
                    os.chmod(target, 0o755)
                count += 1

    # Place ld-linux-aarch64.so.1 inside t3/ so Node SEA's dirname(process.execPath)
    # resolves t3/node_modules and t3/client natively.
    t3_loader = os.path.join(dest_t3_dir, "ld-linux-aarch64.so.1")
    shutil.copyfile(loader_path, t3_loader)
    os.chmod(t3_loader, 0o755)
    print(f"  + Extracted {count} T3 runtime files -> {dest_t3_dir}")


def prepare(dest_runtime_dir: str = DEFAULT_DEST, no_bypass: bool = False) -> bool:
    print("=" * 60)
    print(f"  PREPARING T3 CODE ANDROID RUNTIME (v{T3_VERSION})")
    print("=" * 60)

    dest_runtime_dir = os.path.abspath(dest_runtime_dir)
    core_dir = os.path.join(MODULES_DIR, "core")
    glibc_dir = os.path.join(core_dir, "glibc")
    loader_path = os.path.join(glibc_dir, "ld-linux-aarch64.so.1")
    shims_dir = os.path.join(core_dir, "shims")
    certs_dir = os.path.join(core_dir, "certs")
    seed_dir = os.path.join(core_dir, "seed")

    tar_path = os.environ.get("T3_TARBALL_PATH", "").strip()
    if not tar_path:
        pristine_trimmed = os.path.join(core_dir, "pristine", "t3-linux-arm64.tar.gz")
        pristine_raw = os.path.join(core_dir, "pristine", f"t3-{T3_VERSION}-linux-arm64.tar.gz")
        if os.path.isfile(pristine_trimmed):
            tar_path = pristine_trimmed
        elif os.path.isfile(pristine_raw):
            tar_path = pristine_raw
        else:
            os.makedirs(os.path.join(core_dir, "pristine"), exist_ok=True)
            print(f"[*] Downloading {T3_TARBALL_URL} -> {pristine_raw}...")
            urllib.request.urlretrieve(T3_TARBALL_URL, pristine_raw)
            tar_path = pristine_raw

    if os.path.exists(dest_runtime_dir):
        shutil.rmtree(dest_runtime_dir)

    dirs = layout.create_layout(dest_runtime_dir)
    pack_binaries.pack_binaries("", loader_path, shims_dir, dirs["bin"])
    pack_libraries.pack_libraries(glibc_dir, dirs["lib"])
    pack_certs.pack_certs(certs_dir, dirs["certs"])
    pack_seed.pack_seed(seed_dir, dirs["seed"])

    t3_dest = os.path.join(dest_runtime_dir, "t3")
    _extract_t3_tarball(tar_path, t3_dest, loader_path)

    manifest_path = os.path.join(dest_runtime_dir, "manifest.json")
    manifest = manifest_builder.build_manifest(dest_runtime_dir, manifest_path)
    print(f"  + Built manifest with {len(manifest['files'])} files")

    ok_verify = manifest_verifier.verify_manifest(manifest_path, dest_runtime_dir)
    assert ok_verify, "Manifest verification failed on assembled runtime!"
    print("[OK] T3 Code runtime prepared and verified.")
    return True


def main():
    dest = DEFAULT_DEST
    for arg in sys.argv[1:]:
        if not arg.startswith("-"):
            dest = arg
    ok = prepare(dest)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
