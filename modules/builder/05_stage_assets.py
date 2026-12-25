#!/usr/bin/env python3
"""
05_stage_assets.py - Stages Ubuntu rootfs + PRoot/tawcroot jniLibs (default, USE_ROOTFS=1)
or legacy glibc runtime/env (USE_ROOTFS=0), plus web assets into build/staging.
"""
import sys
import os
import json
import shutil
import subprocess

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
MODULES_DIR = os.path.join(PROJECT_ROOT, "modules")
if MODULES_DIR not in sys.path:
    sys.path.insert(0, MODULES_DIR)

from runner import prepare_runtime
from rootfs import build_rootfs


def stage_assets(staging_dir, no_bypass=False):
    no_bypass = no_bypass or (os.environ.get("NO_BYPASS") == "1") or (os.environ.get("SKIP_GATES") == "1")
    use_rootfs = os.environ.get("USE_ROOTFS", "1") != "0"
    assets_dir = os.path.join(staging_dir, "assets")
    web_dst = os.path.join(assets_dir, "web")
    os.makedirs(assets_dir, exist_ok=True)

    if use_rootfs:
        print(f"[*] Staging Ubuntu 24.04 ARM64 rootfs + PRoot/tawcroot jniLibs -> {staging_dir}...")
        rootfs_out = os.path.join(MODULES_DIR, "rootfs", "out")
        manifest_file = os.path.join(rootfs_out, "assets", "rootfs", "manifest.json")
        needs_rebuild = os.environ.get("REBUILD_ROOTFS") == "1" or not os.path.isfile(manifest_file)
        if not needs_rebuild:
            try:
                with open(manifest_file, "r", encoding="utf-8") as mf:
                    m = json.load(mf)
                if (
                    m.get("schema") != build_rootfs.MANIFEST_SCHEMA
                    or m.get("nodeVersion") != build_rootfs.NODE_VERSION
                    or m.get("t3Version") != build_rootfs.T3_VERSION
                    or m.get("ubuntuVersion") != build_rootfs.UBUNTU_VERSION
                ):
                    print("[*] Cached rootfs manifest is outdated; rebuilding rootfs...")
                    needs_rebuild = True
            except Exception:
                needs_rebuild = True
        if needs_rebuild:
            build_rootfs.build_rootfs(rootfs_out)
        else:
            print(f"[*] Reusing cached rootfs build in {rootfs_out} (set REBUILD_ROOTFS=1 to rebuild)")

        rootfs_dst = os.path.join(assets_dir, "rootfs")
        if os.path.exists(rootfs_dst):
            shutil.rmtree(rootfs_dst)
        shutil.copytree(os.path.join(rootfs_out, "assets", "rootfs"), rootfs_dst)

        lib_dst = os.path.join(staging_dir, "lib")
        if os.path.exists(lib_dst):
            shutil.rmtree(lib_dst)
        shutil.copytree(os.path.join(rootfs_out, "lib"), lib_dst)
        print(f"[OK] Staged rootfs assets and native launchers into {staging_dir}.")
    else:
        runtime_dst = os.path.join(assets_dir, "runtime")
        print(f"[*] Staging legacy patched runtime assets (no_bypass={no_bypass}) -> {runtime_dst}...")
        ok = prepare_runtime.prepare(dest_runtime_dir=runtime_dst, no_bypass=no_bypass)
        if not ok:
            raise RuntimeError("Failed to prepare and stage runtime assets!")

        env_src = os.path.join(PROJECT_ROOT, "env", "dist", "env")
        env_dst = os.path.join(assets_dir, "env")
        print(f"[*] Staging env assets from {env_src} -> {env_dst}...")
        manifest_file = os.path.join(env_src, "manifest.json")
        if not os.path.isfile(manifest_file):
            print(f"[*] env manifest missing, building env assets...")
            subprocess.check_call(["bash", os.path.join(PROJECT_ROOT, "env", "build.sh"), "assets"])
        if os.path.exists(env_dst):
            shutil.rmtree(env_dst)
        shutil.copytree(env_src, env_dst)
        print(f"[OK] Staged env assets.")

    web_src = os.path.join(PROJECT_ROOT, "web")
    if os.path.isdir(web_src):
        print(f"[*] Staging web bridge assets from {web_src} -> {web_dst}...")
        if os.path.exists(web_dst):
            shutil.rmtree(web_dst)
        shutil.copytree(web_src, web_dst)
        print(f"[OK] Staged web bridge assets.")

    print(f"[OK] Staged all assets into {assets_dir}")
    return assets_dir


def main():
    staging_dir = os.path.join(PROJECT_ROOT, "build", "staging")
    no_bypass = (os.environ.get("NO_BYPASS") == "1") or (os.environ.get("SKIP_GATES") == "1")
    for arg in sys.argv[1:]:
        if arg in ("--no-bypass", "--nobypass", "--skip-gates", "--no-gates", "--standard"):
            no_bypass = True
        elif arg in ("--bypass", "--region-bypass", "--with-bypass"):
            no_bypass = False
        elif not arg.startswith("-"):
            staging_dir = arg
    stage_assets(staging_dir, no_bypass=no_bypass)


if __name__ == "__main__":
    main()
