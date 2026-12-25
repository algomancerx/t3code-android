#!/usr/bin/env python3
"""
build_tawcroot.py - Phase 2 builder for libtawcroot.so (wmww/tawc seccomp+SIGSYS
userspace chroot launcher) for arm64-v8a.

tawcroot is freestanding C (-static -nostdlib -nostartfiles -ffreestanding), so it
compiles with Android NDK clang, system clang (--target=aarch64-linux-android29),
or aarch64-linux-gnu-gcc without needing any libc/NDK sysroot.
If no compatible ARM64 C compiler is found, returns False cleanly so Phase 1
(PRoot) builds and runs uninterrupted.
"""
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

TAWC_COMMIT = "a49a4075228f4801dadc1eee584aed33fe8ea4ce"
TAWC_URL = f"https://github.com/wmww/tawc/archive/{TAWC_COMMIT}.zip"
TAWC_SHA256 = "74487243bde86c303e786e79cd4a13e98c3279cae4ab7725dcf5fa51c0b530c1"
TAWC_ROOT = f"tawc-{TAWC_COMMIT}"

C_SOURCES = [
    "src/main.c", "src/io.c", "src/strings.c", "src/filter.c",
    "src/filter_build.c", "src/handler.c", "src/dispatch.c", "src/rescue.c",
    "src/path.c", "src/path_scratch.c", "src/path_fold.c",
    "src/path_orchestrate.c", "src/path_resolve.c", "src/proc_rewrite.c",
    "src/proc_shadow.c", "src/identity.c", "src/syscalls_fs.c",
    "src/syscalls_fs_legacy.c", "src/syscalls_link.c", "src/syscalls_stat.c",
    "src/syscalls_xattr.c", "src/syscalls_fd.c", "src/linkstore.c",
    "src/dirent_filter.c", "src/syscalls_control.c", "src/chroot.c",
    "src/shm.c", "src/signal_shadow.c", "src/sigalt.c",
    "src/syscalls_socket.c", "src/rtnl_emu.c", "src/usercopy.c",
    "src/loader_elf.c", "src/loader_map.c", "src/loader_stack.c",
    "src/loader_io_prod.c", "src/loader_exec.c", "src/proctitle.c",
    "src/exec_state.c", "src/exec_handler.c", "src/syscalls_exec.c",
    "src/supervisor.c",
]

ASM_SOURCES = [
    "src/arch/aarch64_stub.S",
    "src/arch/aarch64_loader_jump.S",
]

COMPILE_FLAGS = [
    "-O2", "-no-pie", "-fno-pic", "-mno-outline-atomics",
    "-fno-strict-aliasing", "-fno-stack-protector",
    "-fvisibility=hidden", "-fno-exceptions",
    "-fno-asynchronous-unwind-tables", "-ffreestanding",
    "-Wall", "-Wextra", "-Wframe-larger-than=1024", "-Iinclude",
]

ASM_FLAGS = [
    "-no-pie", "-fno-pic", "-Iinclude",
]

LINK_FLAGS = [
    "-static", "-no-pie", "-nostdlib", "-nostartfiles", "-Wl,--build-id=none",
    "-Wl,-z,noexecstack", "-Wl,-z,relro", "-Wl,-z,max-page-size=16384",
]


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def _find_compiler():
    """Find an ARM64 freestanding C compiler (NDK clang, clang, or aarch64 gcc)."""
    # 1. Explicit env override
    cc_env = os.environ.get("TAWCROOT_CC", "").strip()
    if cc_env:
        return cc_env.split()

    # 2. Android NDK clang
    for env_var in ("ANDROID_NDK_HOME", "ANDROID_NDK_ROOT", "NDK_HOME"):
        ndk = os.environ.get(env_var, "").strip()
        if ndk:
            for host in ("linux-x86_64", "linux-aarch64", "darwin-x86_64"):
                cand = Path(ndk) / "toolchains/llvm/prebuilt" / host / "bin/aarch64-linux-android29-clang"
                if cand.is_file():
                    return [str(cand)]

    # 3. Cross/native gcc or clang
    for tool in ("aarch64-linux-android29-clang", "aarch64-linux-gnu-gcc"):
        found = shutil.which(tool)
        if found:
            return [found]

    clang = shutil.which("clang")
    if clang:
        # Check if system clang can target aarch64-linux-android29 + lld
        lld = shutil.which("ld.lld")
        if lld:
            return [clang, "--target=aarch64-linux-android29", "-fuse-ld=lld"]
        if os.uname().machine in ("aarch64", "arm64"):
            return [clang]

    gcc = shutil.which("gcc")
    if gcc and os.uname().machine in ("aarch64", "arm64"):
        return [gcc]

    return None


def _apply_patches(tawc_dir: Path):
    """Apply bind-aware-oracle and shm-bind-precedence compatibility patches."""
    path_c = tawc_dir / "src/path.c"
    text = path_c.read_text(encoding="utf-8")
    old_path = "\tif (tawcroot_rootfs_fd < 0)    return TAWC_EBADF;\n"
    new_path = (
        "\tif (tawcroot_rootfs_fd < 0)    return TAWC_EBADF;\n"
        "\tfor (size_t i = 0; i < tawcroot_n_binds; i++) {\n"
        "\t\tconst struct tawcroot_bind *b = &tawcroot_binds[i];\n"
        "\t\tif (b->active && tawc_starts_with(suffix, b->dst) &&\n"
        "\t\t    (suffix[b->dst_len] == 0 || suffix[b->dst_len] == '/'))\n"
        "\t\t\treturn TAWC_ENOENT;\n"
        "\t}\n"
    )
    if old_path not in text:
        raise RuntimeError("tawcroot patch mismatch in src/path.c")
    path_c.write_text(text.replace(old_path, new_path, 1), encoding="utf-8")

    fs_c = tawc_dir / "src/syscalls_fs.c"
    fs_text = fs_c.read_text(encoding="utf-8")
    old_fs = (
        "\t*name_out = tawcroot_shm_match(local_path);\n"
        "\tif (*name_out) return SHM_PEEK_NAME;\n"
        "\tif (tawcroot_shm_is_dir(local_path)) return SHM_PEEK_DIR;\n"
        "\treturn SHM_PEEK_NONE;\n"
    )
    new_fs = (
        "\tconst char *name = tawcroot_shm_match(local_path);\n"
        "\t*name_out = 0;\n"
        "\tif (!name && !tawcroot_shm_is_dir(local_path)) return SHM_PEEK_NONE;\n"
        "\tfor (size_t i = 0; i < tawcroot_n_binds; i++) {\n"
        "\t\tconst struct tawcroot_bind *b = &tawcroot_binds[i];\n"
        "\t\tif (b->active && tawc_streq(b->dst, \"dev/shm\"))\n"
        "\t\t\treturn SHM_PEEK_NONE;\n"
        "\t}\n"
        "\t*name_out = name;\n"
        "\treturn name ? SHM_PEEK_NAME : SHM_PEEK_DIR;\n"
    )
    if old_fs not in fs_text:
        raise RuntimeError("tawcroot patch mismatch in src/syscalls_fs.c")
    fs_c.write_text(fs_text.replace(old_fs, new_fs, 1), encoding="utf-8")


def build_tawcroot(cache_dir: Path, out_so: Path) -> bool:
    """Compile libtawcroot.so into out_so. Returns True on success, False if skipped."""
    if os.environ.get("SKIP_TAWCROOT", "0") == "1":
        print("[*] SKIP_TAWCROOT=1: skipping Phase 2 libtawcroot.so build.")
        return False

    cc = _find_compiler()
    if not cc:
        print("[*] No ARM64 C compiler found (NDK clang / aarch64-linux-gnu-gcc / clang+lld); "
              "skipping optional Phase 2 libtawcroot.so (PRoot will be used).")
        return False

    cache_dir.mkdir(parents=True, exist_ok=True)
    archive = cache_dir / f"tawc-{TAWC_COMMIT}.zip"
    if not archive.is_file() or _sha256(archive) != TAWC_SHA256:
        print(f"[*] Downloading pinned wmww/tawc ({TAWC_COMMIT[:10]})...")
        tmp = archive.with_suffix(".zip.part")
        req = urllib.request.Request(TAWC_URL, headers={"User-Agent": "t3code-android-builder/1.0"})
        with urllib.request.urlopen(req, timeout=120) as resp, tmp.open("wb") as f:
            shutil.copyfileobj(resp, f)
        actual = _sha256(tmp)
        if actual != TAWC_SHA256:
            tmp.unlink(missing_ok=True)
            raise RuntimeError(f"tawc archive SHA-256 mismatch: got {actual}, want {TAWC_SHA256}")
        os.replace(tmp, archive)

    with tempfile.TemporaryDirectory(prefix="tawcroot-build-") as work:
        work_path = Path(work)
        prefix = TAWC_ROOT + "/"
        with zipfile.ZipFile(archive) as zf:
            for member in zf.infolist():
                if not member.filename.startswith(prefix) or member.is_dir():
                    continue
                rel = member.filename[len(prefix):]
                if not rel.startswith(("tawcroot/src/", "tawcroot/include/")):
                    continue
                dest = work_path / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(member) as src, dest.open("wb") as dst:
                    shutil.copyfileobj(src, dst)

        tawc_dir = work_path / "tawcroot"
        _apply_patches(tawc_dir)

        out_so.parent.mkdir(parents=True, exist_ok=True)
        objs = []
        print(f"[*] Compiling Phase 2 libtawcroot.so with {' '.join(cc)}...")
        for src in C_SOURCES:
            obj = work_path / (src.replace("/", "_") + ".o")
            cmd = cc + COMPILE_FLAGS + ["-c", src, "-o", str(obj)]
            res = subprocess.run(cmd, cwd=str(tawc_dir), capture_output=True, text=True)
            if res.returncode != 0:
                print(f"[!] tawcroot compile failed on {src}:\n{res.stderr}", file=sys.stderr)
                return False
            objs.append(str(obj))

        for src in ASM_SOURCES:
            obj = work_path / (src.replace("/", "_") + ".o")
            cmd = cc + ASM_FLAGS + ["-c", src, "-o", str(obj)]
            res = subprocess.run(cmd, cwd=str(tawc_dir), capture_output=True, text=True)
            if res.returncode != 0:
                print(f"[!] tawcroot asm compile failed on {src}:\n{res.stderr}", file=sys.stderr)
                return False
            objs.append(str(obj))

        # lld uses --image-base; GNU ld uses -Ttext-segment
        link_attempts = [
            cc + LINK_FLAGS + ["-Wl,--image-base=0x2000000000"] + objs + ["-o", str(out_so)],
            cc + LINK_FLAGS + ["-Wl,-Ttext-segment=0x2000000000"] + objs + ["-o", str(out_so)],
        ]
        linked = False
        errs = []
        for link_cmd in link_attempts:
            res = subprocess.run(link_cmd, cwd=str(tawc_dir), capture_output=True, text=True)
            if res.returncode == 0:
                linked = True
                break
            errs.append(res.stderr)
        if not linked:
            print(f"[!] tawcroot link failed:\n" + "\n".join(errs), file=sys.stderr)
            return False

        os.chmod(out_so, 0o755)
        print(f"[OK] Built Phase 2 libtawcroot.so ({out_so.stat().st_size} bytes)")
        return True


def main():
    here = Path(__file__).resolve().parent
    cache = here / ".cache"
    out_so = Path(sys.argv[1]) if len(sys.argv) > 1 else here / "out/lib/arm64-v8a/libtawcroot.so"
    ok = build_tawcroot(cache, out_so)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
