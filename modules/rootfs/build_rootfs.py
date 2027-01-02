#!/usr/bin/env python3
"""
build_rootfs.py - Builds the self-contained Ubuntu 24.04 ARM64 rootfs + PRoot
(Phase 1) + optional tawcroot (Phase 2) native launchers for t3code-android.

Pure Python 3 stdlib (zero external pip deps, zero root/dpkg/patchelf required):
works on both x86_64/arm64 Linux hosts and on-device AGY build environments.

Outputs:
  <out_dir>/assets/rootfs/rootfs-arm64-v8a.tar.gz
  <out_dir>/assets/rootfs/manifest.json
  <out_dir>/lib/arm64-v8a/lib{proot,proot-loader,talloc,android-shmem}.so
  <out_dir>/lib/arm64-v8a/libtawcroot.so  (when Phase 2 compiler is available)
"""
import hashlib
import io
import json
import lzma
import os
import shutil
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROJECT_ROOT = HERE.parent.parent
CACHE_DIR = HERE / ".cache"

T3_VERSION = os.environ.get("T3_VERSION", "0.1.17")
T3_TARBALL_URL = os.environ.get(
    "T3_TARBALL_URL",
    f"https://github.com/pingdotgg/t3code/releases/download/v{T3_VERSION}/t3-{T3_VERSION}-linux-arm64.tar.gz",
)
# Optional custom mobile-first web client tarball (replaces ONLY opt/t3/client/).
T3_CLIENT_URL = os.environ.get("T3_CLIENT_URL", "").strip()
T3_CLIENT_PATH = os.environ.get("T3_CLIENT_PATH", "").strip()
T3_CLIENT_SHA256 = os.environ.get("T3_CLIENT_SHA256", "").strip()

UBUNTU_VERSION = "24.04.5"
UBUNTU_NAME = f"ubuntu-base-{UBUNTU_VERSION}-base-arm64.tar.gz"
UBUNTU_URLS = [
    f"https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/{UBUNTU_NAME}",
    f"https://mirrors.tuna.tsinghua.edu.cn/ubuntu-cdimage/ubuntu-base/releases/24.04/release/{UBUNTU_NAME}",
]
UBUNTU_SHA256 = "a91d5a93010193712d346d761372b7c9db6dfcf093893161c64ca107f05914f2"

MANIFEST_SCHEMA = 4

NODE_VERSION = os.environ.get("NODE_VERSION", "22.24.0")
NODE_NAME = f"node-v{NODE_VERSION}-linux-arm64.tar.xz"
NODE_URLS = [
    f"https://nodejs.org/dist/v{NODE_VERSION}/{NODE_NAME}",
    f"https://mirrors.tuna.tsinghua.edu.cn/nodejs-release/v{NODE_VERSION}/{NODE_NAME}",
]
NODE_SHA256 = "2c80687029b236cb3db838be270e061391b6cee0bf32ac9aa303a3f15c405152"

TERMUX_REPO = "https://packages.termux.dev/apt/termux-main"
TERMUX_INDEX_URL = f"{TERMUX_REPO}/dists/stable/main/binary-aarch64/Packages"
TERMUX_DEBS = {
    "proot": (
        "5.1.107.106",
        f"{TERMUX_REPO}/pool/main/p/proot/proot_5.1.107.106_aarch64.deb",
        "0ac16044ed235e085e9f18ad834ae96220ef46d60a81449b60a65aa18de7c5fa",
    ),
    "libtalloc": (
        "2.6.0",
        f"{TERMUX_REPO}/pool/main/libt/libtalloc/libtalloc_2.6.0_aarch64.deb",
        "9e1a28ccd53d96cf3f45ee51275f006f642cada4ee551dc38a1a96d4978d753d",
    ),
    "libandroid-shmem": (
        "0.7",
        f"{TERMUX_REPO}/pool/main/liba/libandroid-shmem/libandroid-shmem_0.7_aarch64.deb",
        "0da3a24d558b93c92bcf8d611e0826a99ff96e396b148e6cdf33b47c47c57ff6",
    ),
}

# Optional binaries safe to trim (~48.7 MB) from t3 tarball on Android
TRIM_SUFFIXES = (
    "/libggml-vulkan.so",
    "/musl_arm64/koffi.node",
    "/@cursor/sdk-linux-arm64/bin/cursorsandbox",
)

BROWSER_SHIM_NAMES = (
    "xdg-open",
    "open",
    "sensible-browser",
    "x-www-browser",
    "google-chrome",
    "chromium",
    "chrome",
    "gnome-open",
)


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def _download(urls, dest: Path, expected_sha256: str = "") -> Path:
    if isinstance(urls, str):
        urls = [urls]
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file():
        if not expected_sha256 or _sha256(dest) == expected_sha256:
            return dest
        dest.unlink()

    last_err = None
    for url in urls:
        tmp = dest.with_suffix(dest.suffix + ".part")
        try:
            print(f"[*] Downloading {url} -> {dest.name}...")
            req = urllib.request.Request(url, headers={"User-Agent": "t3code-android-builder/1.0"})
            with urllib.request.urlopen(req, timeout=180) as resp, tmp.open("wb") as out:
                shutil.copyfileobj(resp, out)
            if expected_sha256:
                actual = _sha256(tmp)
                if actual != expected_sha256:
                    raise RuntimeError(f"SHA-256 mismatch for {dest.name}: got {actual}, want {expected_sha256}")
            os.replace(tmp, dest)
            return dest
        except Exception as e:
            last_err = e
            tmp.unlink(missing_ok=True)
            print(f"[!] Download failed from {url}: {e}", file=sys.stderr)
    raise RuntimeError(f"Failed to download {dest.name}: {last_err}")


_TERMUX_INDEX_CACHE = None


def _lookup_termux_deb(pkg: str):
    """Resolve current version, URL, and SHA-256 for pkg from Termux Packages index."""
    global _TERMUX_INDEX_CACHE
    if _TERMUX_INDEX_CACHE is None:
        print(f"[*] Fetching Termux package index: {TERMUX_INDEX_URL}")
        req = urllib.request.Request(TERMUX_INDEX_URL, headers={"User-Agent": "t3code-android-builder/1.0"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            _TERMUX_INDEX_CACHE = resp.read().decode("utf-8", errors="replace")
    cur = {}
    for line in _TERMUX_INDEX_CACHE.splitlines() + [""]:
        if not line.strip():
            if cur.get("Package") == pkg and cur.get("Filename") and cur.get("SHA256"):
                ver = cur.get("Version", "latest")
                url = f"{TERMUX_REPO}/{cur['Filename'].lstrip('/')}"
                sha = cur["SHA256"].strip()
                return ver, url, sha
            cur = {}
        elif ":" in line and not line.startswith((" ", "\t")):
            k, v = line.split(":", 1)
            cur[k.strip()] = v.strip()
    raise RuntimeError(f"Package {pkg!r} not found in Termux Packages index")


def _download_termux_deb(pkg: str, ver: str, url: str, sha: str):
    try:
        return ver, _download(url, CACHE_DIR / "termux" / f"{pkg}_{ver}_aarch64.deb", sha)
    except RuntimeError as e:
        print(f"[!] Pinned Termux deb for {pkg} ({ver}) unavailable ({e}); resolving latest from index...")
        new_ver, new_url, new_sha = _lookup_termux_deb(pkg)
        print(f"[*] Resolved {pkg} -> v{new_ver} ({new_url})")
        return new_ver, _download(new_url, CACHE_DIR / "termux" / f"{pkg}_{new_ver}_aarch64.deb", new_sha)


def _extract_deb_data(deb_path: Path, dest_dir: Path):
    """Pure-Python Unix `ar` parser that extracts data.tar.{xz,gz,bz2} from a .deb."""
    with deb_path.open("rb") as f:
        magic = f.read(8)
        if magic != b"!<arch>\n":
            raise RuntimeError(f"Not a valid ar/.deb archive: {deb_path}")
        while True:
            hdr = f.read(60)
            if not hdr or len(hdr) < 60:
                break
            name = hdr[:16].decode("ascii", errors="replace").strip().rstrip("/")
            size = int(hdr[48:58].decode("ascii").strip())
            data = f.read(size)
            if size % 2 == 1:
                f.read(1)  # 2-byte alignment pad
            if name.startswith("data.tar"):
                mode = "r:*"
                if name.endswith(".xz"):
                    raw = lzma.decompress(data)
                    tf = tarfile.open(fileobj=io.BytesIO(raw), mode="r:")
                else:
                    tf = tarfile.open(fileobj=io.BytesIO(data), mode=mode)
                with tf:
                    for member in tf.getmembers():
                        rel = member.name.lstrip("./")
                        if not rel or ".." in Path(rel).parts:
                            continue
                        target = dest_dir / rel
                        if member.isdir():
                            target.mkdir(parents=True, exist_ok=True)
                        elif member.isfile():
                            target.parent.mkdir(parents=True, exist_ok=True)
                            with tf.extractfile(member) as src, target.open("wb") as dst:
                                shutil.copyfileobj(src, dst)
                            os.chmod(target, member.mode & 0o777)
                        elif member.issym():
                            target.parent.mkdir(parents=True, exist_ok=True)
                            if target.exists() or target.is_symlink():
                                target.unlink()
                            os.symlink(member.linkname, target)
                return
    raise RuntimeError(f"No data.tar.* found in {deb_path}")


def _patch_elf_string(elf_path: Path, old: bytes, new: bytes):
    """In-place NUL-padded ELF dynstr replacement (e.g. libtalloc.so.2 -> libtalloc.so)."""
    if len(new) > len(old):
        raise ValueError("Replacement string cannot exceed original length")
    old_nul = old + b"\x00"
    new_nul = new + b"\x00" * (len(old_nul) - len(new))
    blob = bytearray(elf_path.read_bytes())
    count = 0
    start = 0
    while True:
        idx = blob.find(old_nul, start)
        if idx < 0:
            break
        blob[idx : idx + len(old_nul)] = new_nul
        count += 1
        start = idx + len(old_nul)
    if count == 0:
        raise RuntimeError(f"Did not find {old!r} in {elf_path.name}")
    elf_path.write_bytes(bytes(blob))
    print(f"  + Patched {count} occurrence(s) of {old.decode()} -> {new.decode()} in {elf_path.name}")


def _resolve_t3_tarball() -> Path:
    env_path = os.environ.get("T3_TARBALL_PATH", "").strip()
    if env_path and Path(env_path).is_file():
        return Path(env_path)
    pristine = PROJECT_ROOT / "modules/core/pristine"
    for cand in (pristine / "t3-linux-arm64.tar.gz", pristine / f"t3-{T3_VERSION}-linux-arm64.tar.gz"):
        if cand.is_file():
            return cand
    return _download(T3_TARBALL_URL, CACHE_DIR / f"t3-{T3_VERSION}-linux-arm64.tar.gz")


def _resolve_t3_client_tarball():
    if T3_CLIENT_PATH and Path(T3_CLIENT_PATH).is_file():
        return Path(T3_CLIENT_PATH)
    if T3_CLIENT_URL:
        return _download(T3_CLIENT_URL, CACHE_DIR / f"t3-client-android-{T3_VERSION}.tar.gz", T3_CLIENT_SHA256)
    return None


def _should_trim(member_name: str) -> bool:
    norm = "/" + member_name.lstrip("./")
    return any(norm.endswith(s) for s in TRIM_SUFFIXES)


def _add_file_bytes(out_tar: tarfile.TarFile, arcname: str, data: bytes, mode: int = 0o644):
    ti = tarfile.TarInfo(name=arcname)
    ti.size = len(data)
    ti.mode = mode
    ti.uid = 0
    ti.gid = 0
    ti.uname = "root"
    ti.gname = "root"
    ti.mtime = 1767225600
    out_tar.addfile(ti, io.BytesIO(data))


def _add_dir(out_tar: tarfile.TarFile, arcname: str, mode: int = 0o755):
    ti = tarfile.TarInfo(name=arcname.rstrip("/"))
    ti.type = tarfile.DIRTYPE
    ti.mode = mode
    ti.uid = 0
    ti.gid = 0
    ti.uname = "root"
    ti.gname = "root"
    ti.mtime = 1767225600
    out_tar.addfile(ti)


def build_rootfs(out_dir: Path) -> dict:
    out_dir = Path(out_dir).resolve()
    assets_rootfs = out_dir / "assets/rootfs"
    jni_arm64 = out_dir / "lib/arm64-v8a"
    assets_rootfs.mkdir(parents=True, exist_ok=True)
    jni_arm64.mkdir(parents=True, exist_ok=True)

    print("=" * 60)
    print(f"  BUILDING UBUNTU {UBUNTU_VERSION} ARM64 ROOTFS + PROOT/TAWCROOT (T3 v{T3_VERSION})")
    print("=" * 60)

    # 1. Fetch pinned inputs
    ubuntu_tgz = _download(UBUNTU_URLS, CACHE_DIR / UBUNTU_NAME, UBUNTU_SHA256)
    node_sha = NODE_SHA256 if NODE_VERSION == "22.24.0" else ""
    node_txz = _download(NODE_URLS, CACHE_DIR / NODE_NAME, node_sha)
    t3_tgz = _resolve_t3_tarball()
    custom_client_tgz = _resolve_t3_client_tarball()
    deb_paths = {}
    resolved_proot_version = TERMUX_DEBS["proot"][0]
    for pkg, (ver, url, sha) in TERMUX_DEBS.items():
        actual_ver, dp = _download_termux_deb(pkg, ver, url, sha)
        deb_paths[pkg] = dp
        if pkg == "proot":
            resolved_proot_version = actual_ver

    # 2. Extract Termux PRoot stack into jniLibs/arm64-v8a/
    with tempfile.TemporaryDirectory(prefix="proot-debs-") as debx:
        debx_path = Path(debx)
        for pkg, dp in deb_paths.items():
            _extract_deb_data(dp, debx_path)
        tprefix = debx_path / "data/data/com.termux/files/usr"
        shutil.copyfile(tprefix / "bin/proot", jni_arm64 / "libproot.so")
        shutil.copyfile(tprefix / "libexec/proot/loader", jni_arm64 / "libproot-loader.so")
        talloc_candidates = sorted(
            p for p in (tprefix / "lib").glob("libtalloc.so.2*") if p.is_file() and not p.is_symlink()
        )
        if not talloc_candidates:
            talloc_candidates = sorted((tprefix / "lib").glob("libtalloc.so*"))
        if not talloc_candidates:
            raise RuntimeError("Could not find libtalloc.so* inside extracted libtalloc deb")
        shutil.copyfile(talloc_candidates[-1].resolve(), jni_arm64 / "libtalloc.so")
        shutil.copyfile(tprefix / "lib/libandroid-shmem.so", jni_arm64 / "libandroid-shmem.so")

    _patch_elf_string(jni_arm64 / "libproot.so", b"libtalloc.so.2", b"libtalloc.so")
    _patch_elf_string(jni_arm64 / "libtalloc.so", b"libtalloc.so.2", b"libtalloc.so")
    for so in jni_arm64.glob("lib*.so"):
        os.chmod(so, 0o755)
    print(f"[OK] Prepared Phase 1 PRoot jniLibs (proot={resolved_proot_version})")

    # 3. Phase 2: Attempt to build libtawcroot.so if an ARM64 C compiler is available
    sys.path.insert(0, str(HERE))
    import build_tawcroot
    tawcroot_built = build_tawcroot.build_tawcroot(CACHE_DIR, jni_arm64 / "libtawcroot.so")

    # 4. Assemble rootfs-arm64-v8a.tar.gz (streaming, zero root needed, materializing hard links)
    archive_path = assets_rootfs / "rootfs-arm64-v8a.tar.gz"
    tmp_archive = assets_rootfs / "rootfs-arm64-v8a.tar.gz.part"
    print(f"[*] Assembling Ubuntu rootfs + T3 v{T3_VERSION} -> {archive_path.name}...")

    file_bytes_cache = {}
    hardlink_count = 0
    file_count = 0

    with tarfile.open(tmp_archive, "w:gz", compresslevel=6) as out_tar:
        # 4a. Copy Ubuntu Base entries (skip device nodes; materialize hard links as regular files)
        with tarfile.open(ubuntu_tgz, "r:gz") as ub_tar:
            for member in ub_tar.getmembers():
                rel = member.name.lstrip("./")
                if not rel or rel == ".":
                    continue
                if member.isdev() or member.ischr() or member.isblk() or member.isfifo():
                    continue
                if member.islnk():
                    target_rel = member.linkname.lstrip("./")
                    payload = file_bytes_cache.get(target_rel)
                    if payload is not None:
                        _add_file_bytes(out_tar, rel, payload, member.mode & 0o777)
                        hardlink_count += 1
                    continue
                if member.isfile():
                    raw = ub_tar.extractfile(member).read()
                    if len(raw) <= 8 * 1024 * 1024:
                        file_bytes_cache[rel] = raw
                    ti = tarfile.TarInfo(name=rel)
                    ti.size = len(raw)
                    ti.mode = member.mode & 0o777
                    ti.uid = 0
                    ti.gid = 0
                    ti.uname = "root"
                    ti.gname = "root"
                    ti.mtime = member.mtime
                    out_tar.addfile(ti, io.BytesIO(raw))
                    file_count += 1
                elif member.isdir():
                    _add_dir(out_tar, rel, member.mode & 0o777 or 0o755)
                elif member.issym():
                    ti = tarfile.TarInfo(name=rel)
                    ti.type = tarfile.SYMTYPE
                    ti.linkname = member.linkname
                    ti.mode = 0o777
                    ti.uid = 0
                    ti.gid = 0
                    ti.uname = "root"
                    ti.gname = "root"
                    ti.mtime = member.mtime
                    out_tar.addfile(ti)
        file_bytes_cache.clear()

        # 4b. Required runtime directories inside rootfs
        for d in (
            "opt/t3",
            "usr/local/bin",
            "etc/ssl/certs",
            "root",
            "root/.t3",
            "root/workspaces",
            "root/projects",
            "tmp",
            "var/lib/t3code/empty",
            "var/lib/t3code/shm",
        ):
            _add_dir(out_tar, d, 0o1777 if d == "tmp" else 0o755)

        # 4c. Bundled CA certificates
        cert_src = PROJECT_ROOT / "modules/core/certs/ca-certificates.crt"
        if cert_src.is_file():
            _add_file_bytes(out_tar, "etc/ssl/certs/ca-certificates.crt", cert_src.read_bytes(), 0o644)

        # 4d. Per-family DNS preload for PRoot/tawcroot
        _add_file_bytes(out_tar, "opt/t3/dns.mjs", (HERE / "dns.mjs").read_bytes(), 0o644)
        _add_file_bytes(out_tar, "opt/t3/proot-dns.mjs", (HERE / "proot-dns.mjs").read_bytes(), 0o644)

        # 4e. POSIX /bin/sh browser shims (xdg-open, open, ...) + on-demand provider installer
        xdg_bytes = (HERE / "xdg-open.sh").read_bytes()
        for shim_name in BROWSER_SHIM_NAMES:
            _add_file_bytes(out_tar, f"usr/local/bin/{shim_name}", xdg_bytes, 0o755)
        _add_file_bytes(
            out_tar,
            "usr/local/bin/t3-install-provider",
            (HERE / "t3-install-provider.mjs").read_bytes(),
            0o755,
        )

        # 4f. T3 Code SEA binary + node_modules + client into /opt/t3/
        # When custom_client_tgz is provided, ONLY opt/t3/client/ is swapped.
        t3_count = 0
        custom_client_count = 0
        with tarfile.open(t3_tgz, "r:gz") as t3_tar:
            for member in t3_tar.getmembers():
                parts = member.name.lstrip("./").split("/", 1)
                rel = parts[1] if len(parts) == 2 else parts[0]
                if not rel or rel == "." or _should_trim(rel):
                    continue
                if custom_client_tgz is not None and (rel == "client" or rel.startswith("client/")):
                    continue
                arcname = f"opt/t3/{rel}"
                if member.isdir():
                    _add_dir(out_tar, arcname, member.mode & 0o777 or 0o755)
                elif member.isfile():
                    raw = t3_tar.extractfile(member).read()
                    mode = 0o755 if (member.mode & 0o111 or rel == "t3") else 0o644
                    _add_file_bytes(out_tar, arcname, raw, mode)
                    t3_count += 1
                elif member.issym():
                    ti = tarfile.TarInfo(name=arcname)
                    ti.type = tarfile.SYMTYPE
                    ti.linkname = member.linkname
                    ti.mode = 0o777
                    out_tar.addfile(ti)

        if custom_client_tgz is not None:
            print(f"[*] Swapping opt/t3/client/ with custom mobile-first client: {custom_client_tgz.name}")
            _add_dir(out_tar, "opt/t3/client", 0o755)
            with tarfile.open(custom_client_tgz, "r:gz") as c_tar:
                for member in c_tar.getmembers():
                    rel = member.name.lstrip("./")
                    if not rel or rel == "." or ".." in Path(rel).parts:
                        continue
                    arcname = f"opt/t3/client/{rel}"
                    if member.isdir():
                        _add_dir(out_tar, arcname, member.mode & 0o777 or 0o755)
                    elif member.isfile():
                        raw = c_tar.extractfile(member).read()
                        _add_file_bytes(out_tar, arcname, raw, member.mode & 0o777 or 0o644)
                        custom_client_count += 1
                    elif member.issym():
                        ti = tarfile.TarInfo(name=arcname)
                        ti.type = tarfile.SYMTYPE
                        ti.linkname = member.linkname
                        ti.mode = 0o777
                        out_tar.addfile(ti)
            print(f"[OK] Custom mobile-first client staged ({custom_client_count} files).")

        # 4g. Standalone Node.js LTS ARM64 (bin/node, npm, npx) into /usr/local/
        # Required on PATH by T3 Code's Antigravity ACP runtime installer & MCP stdio servers.
        node_count = 0
        with tarfile.open(node_txz, "r:xz") as node_tar:
            for member in node_tar.getmembers():
                parts = member.name.lstrip("./").split("/", 1)
                if len(parts) != 2 or not parts[1]:
                    continue
                rel = parts[1]
                if not (rel == "bin" or rel.startswith("bin/") or rel == "lib" or rel.startswith("lib/node_modules")):
                    continue
                arcname = f"usr/local/{rel}"
                if member.isdir():
                    _add_dir(out_tar, arcname, member.mode & 0o777 or 0o755)
                elif member.isfile():
                    raw = node_tar.extractfile(member).read()
                    mode = 0o755 if (member.mode & 0o111 or rel.startswith("bin/")) else 0o644
                    _add_file_bytes(out_tar, arcname, raw, mode)
                    node_count += 1
                elif member.issym():
                    ti = tarfile.TarInfo(name=arcname)
                    ti.type = tarfile.SYMTYPE
                    ti.linkname = member.linkname
                    ti.mode = 0o777
                    ti.uid = 0
                    ti.gid = 0
                    ti.uname = "root"
                    ti.gname = "root"
                    out_tar.addfile(ti)

    os.replace(tmp_archive, archive_path)
    archive_sha = _sha256(archive_path)
    archive_bytes = archive_path.stat().st_size

    manifest = {
        "schema": MANIFEST_SCHEMA,
        "abi": "arm64-v8a",
        "ubuntuVersion": UBUNTU_VERSION,
        "nodeVersion": NODE_VERSION,
        "t3Version": T3_VERSION,
        "archive": archive_path.name,
        "archiveSha256": archive_sha,
        "archiveBytes": archive_bytes,
        "prootVersion": resolved_proot_version,
        "tawcrootBundled": tawcroot_built,
        "customClient": custom_client_tgz is not None,
    }
    (assets_rootfs / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(f"[OK] Built {archive_path.name}: {archive_bytes / (1024 * 1024):.1f} MB "
          f"(ubuntu files={file_count}, hardlinks materialized={hardlink_count}, t3 files={t3_count}, "
          f"custom client files={custom_client_count}, node files={node_count}, node=v{NODE_VERSION}, tawcroot={tawcroot_built})")
    return manifest


def main():
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "out"
    build_rootfs(out_dir)


if __name__ == "__main__":
    main()
