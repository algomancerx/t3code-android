#!/usr/local/bin/node
// On-demand provider CLI installer inside the Ubuntu ARM64 PRoot/tawcroot rootfs.
// Modeled on dsh-Go's agent-install.js + package-install.js:
//  - npm CLIs (Codex, Claude, OpenCode, Pi, Gemini) installed into /usr/local with
//    --include=optional, copy import mode, npmjs -> npmmirror fallback, postinstall
//    recovery for placeholder stubs, and post-install `--version` verification.
//  - Standalone native ARM64 CLIs (agy, muse, fx, kiro-cli) downloaded directly
//    via Node fetch() (no curl/unzip required in Ubuntu Base), with free-space
//    checks, checksum verification where published, atomic install, and `--version` check.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readSync,
  closeSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  statfsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createInflateRaw } from 'node:zlib';

const NPM_CLI = '/usr/local/lib/node_modules/npm/bin/npm-cli.js';
const PREFIX = '/usr/local';
const BIN_DIR = '/usr/local/bin';
const MB = 1024 * 1024;
const MIN_FREE_HEADROOM = 128 * MB;

const AGY_MANIFEST_URL =
  'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_arm64.json';
const MUSE_CHANNEL_BASE = 'https://api.meta.ai/muse-code/channels';
const MUSE_USER_AGENT = 'muse-code/launcher-4';
const FX_CDN_BASE = 'https://releases.fx.sh';
const KIRO_ZIP_URL =
  'https://desktop-release.q.us-east-1.amazonaws.com/latest/kirocli-aarch64-linux.zip';
const OPENCODE_RELEASE_API =
  'https://api.github.com/repos/anomalyco/opencode/releases/latest';
const OPENCODE_RELEASE_FALLBACK =
  'https://github.com/anomalyco/opencode/releases/latest/download/opencode-linux-arm64.tar.gz';

const REGISTRIES = [
  'https://registry.npmjs.org/',
  'https://registry.npmmirror.com/',
];

const PROVIDERS = {
  codex: {
    packages: ['@openai/codex'],
    binary: 'codex',
    verifyArgs: ['--version'],
    estimatedBytes: 520 * MB,
  },
  claude: {
    packages: ['@anthropic-ai/claude-code'],
    binary: 'claude',
    verifyArgs: ['--version'],
    verifyEnv: { DISABLE_AUTOUPDATER: '1', IS_SANDBOX: '1' },
    postinstallScript: '/usr/local/lib/node_modules/@anthropic-ai/claude-code/install.cjs',
    estimatedBytes: 450 * MB,
  },
  gemini: {
    packages: ['@google/gemini-cli'],
    binary: 'gemini',
    verifyArgs: ['--version'],
    estimatedBytes: 250 * MB,
  },
  opencode: {
    packages: ['opencode-ai'],
    binary: 'opencode',
    verifyArgs: ['--version'],
    postinstallScript: '/usr/local/lib/node_modules/opencode-ai/postinstall.mjs',
    estimatedBytes: 300 * MB,
  },
  opencode2: {
    packages: ['@opencode/cli'],
    binary: 'opencode',
    verifyArgs: ['--version'],
    postinstallScript: '/usr/local/lib/node_modules/@opencode/cli/postinstall.mjs',
    estimatedBytes: 350 * MB,
  },
  pi: {
    packages: ['@earendil-works/pi-coding-agent', 'pi-acp'],
    binary: 'pi',
    extraBins: ['pi-acp'],
    verifyArgs: ['--version'],
    estimatedBytes: 200 * MB,
  },
};

function runCmd(file, args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(file, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      ...opts,
    });
    let output = '';
    const onData = (chunk) => {
      const s = chunk.toString('utf8');
      output += s;
      process.stdout.write(s);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => resolve({ code: 1, output: String(err) }));
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

function buildNpmEnv(registry) {
  return {
    ...process.env,
    NPM_CONFIG_PREFIX: PREFIX,
    NPM_CONFIG_CACHE: '/root/.npm',
    NPM_CONFIG_REGISTRY: registry,
    NPM_CONFIG_PACKAGE_IMPORT_METHOD: 'copy',
    npm_config_package_import_method: 'copy',
    NPM_CONFIG_AUDIT: 'false',
    NPM_CONFIG_FUND: 'false',
    NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    NPM_CONFIG_INCLUDE: 'optional',
    UV_USE_IO_URING: '0',
    PATH: `/usr/local/sbin:/usr/local/bin:/root/.local/bin:/root/.opencode/bin:/opt/t3:/usr/sbin:/usr/bin:/sbin:/bin`,
  };
}

function runNpm(args, registry) {
  return runCmd(process.execPath, [NPM_CLI, ...args], { env: buildNpmEnv(registry) });
}

function checkFreeSpace(targetDir, requiredBytes, label) {
  try {
    mkdirSync(targetDir, { recursive: true });
    const fsStats = statfsSync(targetDir);
    const freeBytes = Number(fsStats.bavail) * Number(fsStats.bsize);
    if (Number.isFinite(freeBytes) && freeBytes > 0 && freeBytes < requiredBytes) {
      const needMb = Math.ceil(requiredBytes / MB);
      const freeMb = Math.floor(freeBytes / MB);
      console.error(
        `[t3-install] Not enough disk space for ${label}: need ~${needMb} MB free, have ${freeMb} MB.`
      );
      process.exit(1);
    }
  } catch {
    // Ignore statfs failures inside constrained PRoot/tawcroot views.
  }
}

function fixBinPerms() {
  try {
    for (const name of readdirSync(BIN_DIR)) {
      const p = join(BIN_DIR, name);
      try {
        const st = statSync(p);
        if (st.isFile()) chmodSync(p, 0o755);
      } catch {}
    }
  } catch {}
}

function installBinaryAtomic(srcPath, destName) {
  mkdirSync(BIN_DIR, { recursive: true });
  const target = join(BIN_DIR, destName);
  const staged = join(BIN_DIR, `.${destName}-${process.pid}-${Date.now()}`);
  try {
    try {
      renameSync(srcPath, staged);
    } catch (err) {
      if (err && (err.code === 'EXDEV' || err.code === 'EPERM' || err.code === 'EBUSY')) {
        copyFileSync(srcPath, staged);
      } else {
        throw err;
      }
    }
    chmodSync(staged, 0o755);
    renameSync(staged, target);
  } finally {
    rmSync(staged, { force: true });
  }
  return target;
}

function verifyBinary(binaryPath, args = ['--version'], extraEnv = {}) {
  if (!existsSync(binaryPath)) {
    return { ok: false, detail: `${binaryPath} was not found` };
  }
  const res = spawnSync(binaryPath, args, {
    encoding: 'utf8',
    timeout: 20_000,
    env: {
      ...process.env,
      UV_USE_IO_URING: '0',
      PATH: `/usr/local/sbin:/usr/local/bin:/root/.local/bin:/root/.opencode/bin:/opt/t3:/usr/sbin:/usr/bin:/sbin:/bin`,
      ...extraEnv,
    },
  });
  if (res.error) {
    return { ok: false, detail: `failed to execute ${binaryPath}: ${res.error.message}` };
  }
  if (res.status !== 0) {
    const out = `${res.stderr || ''}\n${res.stdout || ''}`.trim().replace(/\s+/g, ' ');
    return {
      ok: false,
      detail: `${binaryPath} ${args.join(' ')} exited ${res.status}${out ? `: ${out.slice(0, 160)}` : ''}`,
    };
  }
  const versionLine = `${res.stdout || ''}\n${res.stderr || ''}`.trim().split(/\r?\n/)[0] || 'ok';
  return { ok: true, detail: versionLine.slice(0, 120) };
}

async function downloadToFile(url, destPath, { headers, expectedAlg, expectedHex, label } = {}) {
  const res = await fetch(url, { headers });
  if (!res.ok || !res.body) {
    throw new Error(`Download failed for ${label || url}: HTTP ${res.status}`);
  }
  const total = Number(res.headers.get('content-length')) || 0;
  const hash = expectedAlg ? createHash(expectedAlg) : null;
  let received = 0;
  let lastReported = 0;
  const formatSize = (bytes) =>
    `${Math.round(bytes / MB)}${total ? `/${Math.round(total / MB)}` : ''} MB`;
  if (label) {
    console.log(`[t3-install] Downloading ${label} (${formatSize(0)})...`);
  }
  await pipeline(
    Readable.fromWeb(res.body),
    async function* (chunks) {
      for await (const chunk of chunks) {
        if (hash) hash.update(chunk);
        received += chunk.length;
        if (label && received - lastReported >= 16 * MB) {
          lastReported = received;
          console.log(`[t3-install] Downloaded ${label}: ${formatSize(received)}`);
        }
        yield chunk;
      }
    },
    createWriteStream(destPath)
  );
  if (hash && expectedHex) {
    const actual = hash.digest('hex').toLowerCase();
    if (actual !== expectedHex.toLowerCase()) {
      throw new Error(
        `${expectedAlg.toUpperCase()} checksum mismatch for ${label || 'download'}.`
      );
    }
  }
  return received;
}

async function installAgy() {
  console.log('[t3-install] Fetching Antigravity CLI (agy) linux_arm64 manifest...');
  const mRes = await fetch(AGY_MANIFEST_URL);
  if (!mRes.ok) {
    console.error(`[t3-install] Manifest download failed: HTTP ${mRes.status}`);
    process.exit(1);
  }
  const { version = 'latest', url, sha512 } = await mRes.json();
  if (typeof url !== 'string' || !/^[0-9a-f]{128}$/i.test(String(sha512 || ''))) {
    console.error('[t3-install] Invalid agy release manifest.');
    process.exit(1);
  }
  checkFreeSpace(PREFIX, 300 * MB, 'agy');
  const dir = mkdtempSync(join(tmpdir(), 't3-agy-install-'));
  try {
    const payload = join(dir, 'payload');
    await downloadToFile(url, payload, {
      expectedAlg: 'sha512',
      expectedHex: sha512,
      label: `agy ${version}`,
    });
    let binSrc = payload;
    if (url.includes('.tar.gz')) {
      const ext = await runCmd('/usr/bin/tar', ['-xzf', 'payload', 'antigravity'], { cwd: dir });
      if (ext.code !== 0) {
        console.error(`[t3-install] tar extraction failed (exit ${ext.code})`);
        process.exit(ext.code || 1);
      }
      binSrc = join(dir, 'antigravity');
    }
    const target = installBinaryAtomic(binSrc, 'agy');
    const check = verifyBinary(target, ['--version'], {
      AGY_CLI_DISABLE_AUTO_UPDATE: '1',
      AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1',
    });
    if (!check.ok) {
      console.error(`[t3-install] Installed agy but verification failed: ${check.detail}`);
      process.exit(1);
    }
    console.log(`[t3-install] Ready: ${target} (${check.detail})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function installMuse() {
  const rawChannel = (process.env.MUSE_CHANNEL || 'muse-stable').trim();
  const channel = rawChannel === 'muse-canary' ? 'muse-canary' : 'muse-stable';
  console.log(`[t3-install] Fetching Muse Code (${channel}) release metadata...`);
  const headers = { 'User-Agent': MUSE_USER_AGENT };
  const cRes = await fetch(`${MUSE_CHANNEL_BASE}/${channel}`, { headers });
  if (!cRes.ok) {
    console.error(`[t3-install] Muse channel fetch failed: HTTP ${cRes.status}`);
    process.exit(1);
  }
  const channelMeta = await cRes.json();
  const version = String(channelMeta?.version || '').trim();
  const manifestUrl = String(channelMeta?.manifest_url || '').trim();
  if (!version || !manifestUrl.startsWith('https://')) {
    console.error('[t3-install] Invalid Muse Code channel metadata.');
    process.exit(1);
  }
  const mRes = await fetch(manifestUrl, { headers });
  if (!mRes.ok) {
    console.error(`[t3-install] Muse manifest fetch failed: HTTP ${mRes.status}`);
    process.exit(1);
  }
  const manifest = await mRes.json();
  if (manifest?.checksum_algorithm !== 'sha256') {
    console.error('[t3-install] Unsupported Muse checksum algorithm.');
    process.exit(1);
  }
  const artifact = manifest?.artifacts?.aarch64_linux;
  const url = String(artifact?.url || '').trim();
  const checksum = String(artifact?.checksum || '').trim();
  const size = Number(artifact?.size) || 0;
  if (!url.startsWith('https://') || !/^[0-9a-f]{64}$/i.test(checksum)) {
    console.error('[t3-install] Muse release manifest missing valid aarch64_linux artifact.');
    process.exit(1);
  }
  checkFreeSpace(PREFIX, (size > 0 ? size : 520 * MB) + MIN_FREE_HEADROOM, 'Muse Code');
  const dir = mkdtempSync(join(tmpdir(), 't3-muse-install-'));
  try {
    const payload = join(dir, 'muse');
    await downloadToFile(url, payload, {
      headers,
      expectedAlg: 'sha256',
      expectedHex: checksum,
      label: `Muse Code ${version}`,
    });
    const target = installBinaryAtomic(payload, 'muse');
    const check = verifyBinary(target, ['--version'], { MUSE_NO_AUTO_UPDATE: '1' });
    if (!check.ok) {
      console.error(`[t3-install] Installed muse but verification failed: ${check.detail}`);
      process.exit(1);
    }
    console.log(`[t3-install] Ready: ${target} (${check.detail})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function installFx() {
  console.log('[t3-install] Fetching fx latest version...');
  const vRes = await fetch(`${FX_CDN_BASE}/latest.txt`);
  if (!vRes.ok) {
    console.error(`[t3-install] fx version fetch failed: HTTP ${vRes.status}`);
    process.exit(1);
  }
  const version = (await vRes.text()).trim();
  if (!/^v?\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$/.test(version)) {
    console.error(`[t3-install] Invalid fx version: ${version}`);
    process.exit(1);
  }
  checkFreeSpace(PREFIX, 200 * MB, 'fx');
  const dir = mkdtempSync(join(tmpdir(), 't3-fx-install-'));
  try {
    const archive = join(dir, 'fx.tar.gz');
    await downloadToFile(`${FX_CDN_BASE}/${version}/fx-linux-aarch64.tar.gz`, archive, {
      label: `fx ${version}`,
    });
    const ext = await runCmd('/usr/bin/tar', ['-xzf', 'fx.tar.gz', 'fx'], { cwd: dir });
    if (ext.code !== 0) {
      console.error(`[t3-install] tar extraction failed for fx (exit ${ext.code})`);
      process.exit(ext.code || 1);
    }
    const target = installBinaryAtomic(join(dir, 'fx'), 'fx');
    const check = verifyBinary(target, ['--version']);
    if (!check.ok) {
      console.error(`[t3-install] Installed fx but verification failed: ${check.detail}`);
      process.exit(1);
    }
    console.log(`[t3-install] Ready: ${target} (${check.detail})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Minimal pure-Node ZIP single-entry extractor (stored or deflate) so kiro-cli
 * installs without requiring `unzip` or `python3` in Ubuntu Base.
 */
async function extractZipEntry(zipPath, entryName, outPath) {
  const fileSize = statSync(zipPath).size;
  const fd = openSync(zipPath, 'r');
  try {
    const tailLen = Math.min(fileSize, 65558);
    const tail = Buffer.allocUnsafe(tailLen);
    readSync(fd, tail, 0, tailLen, fileSize - tailLen);
    const eocdRel = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (eocdRel < 0 || eocdRel + 22 > tailLen) {
      throw new Error('Invalid ZIP archive: EOCD not found');
    }
    const entryCount = tail.readUInt16LE(eocdRel + 10);
    const cdSize = tail.readUInt32LE(eocdRel + 12);
    const cdOffset = tail.readUInt32LE(eocdRel + 16);
    if (cdOffset === 0xffffffff || cdSize === 0xffffffff) {
      throw new Error('ZIP64 archives are not supported');
    }
    const cd = Buffer.allocUnsafe(cdSize);
    readSync(fd, cd, 0, cdSize, cdOffset);
    let pos = 0;
    for (let i = 0; i < entryCount && pos + 46 <= cd.length; i++) {
      if (cd.readUInt32LE(pos) !== 0x02014b50) break;
      const method = cd.readUInt16LE(pos + 10);
      const compSize = cd.readUInt32LE(pos + 20);
      const nameLen = cd.readUInt16LE(pos + 28);
      const extraLen = cd.readUInt16LE(pos + 30);
      const commentLen = cd.readUInt16LE(pos + 32);
      const localOffset = cd.readUInt32LE(pos + 42);
      const name = cd.toString('utf8', pos + 46, pos + 46 + nameLen);
      pos += 46 + nameLen + extraLen + commentLen;
      if (name !== entryName) continue;

      const lfh = Buffer.allocUnsafe(30);
      readSync(fd, lfh, 0, 30, localOffset);
      if (lfh.readUInt32LE(0) !== 0x04034b50) {
        throw new Error(`Invalid local file header for ${entryName}`);
      }
      const lfhNameLen = lfh.readUInt16LE(26);
      const lfhExtraLen = lfh.readUInt16LE(28);
      const dataStart = localOffset + 30 + lfhNameLen + lfhExtraLen;
      const dataEnd = dataStart + compSize - 1;
      if (compSize === 0) {
        throw new Error(`Empty ZIP entry: ${entryName}`);
      }
      const src = createReadStream(zipPath, { start: dataStart, end: dataEnd });
      const dst = createWriteStream(outPath);
      if (method === 0) {
        await pipeline(src, dst);
      } else if (method === 8) {
        await pipeline(src, createInflateRaw(), dst);
      } else {
        throw new Error(`Unsupported ZIP compression method ${method} for ${entryName}`);
      }
      return;
    }
    throw new Error(`ZIP entry not found: ${entryName}`);
  } finally {
    closeSync(fd);
  }
}

async function installKiro() {
  checkFreeSpace(PREFIX, 550 * MB, 'Kiro CLI');
  const dir = mkdtempSync(join(tmpdir(), 't3-kiro-install-'));
  try {
    const zipPath = join(dir, 'kirocli.zip');
    await downloadToFile(KIRO_ZIP_URL, zipPath, { label: 'Kiro CLI (aarch64)' });
    console.log('[t3-install] Extracting kiro-cli...');
    const extracted = join(dir, 'kiro-cli');
    await extractZipEntry(zipPath, 'kirocli/bin/kiro-cli', extracted);
    const target = installBinaryAtomic(extracted, 'kiro-cli');
    const check = verifyBinary(target, ['--version']);
    if (!check.ok) {
      console.error(`[t3-install] Installed kiro-cli but verification failed: ${check.detail}`);
      process.exit(1);
    }
    console.log(`[t3-install] Ready: ${target} (${check.detail})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function installOpenCode() {
  checkFreeSpace(PREFIX, 550 * MB, 'OpenCode CLI');
  let tarballUrl = OPENCODE_RELEASE_FALLBACK;
  let versionLabel = 'latest';
  try {
    console.log('[t3-install] Fetching latest OpenCode linux-arm64 release...');
    const metaRes = await fetch(OPENCODE_RELEASE_API, {
      headers: { 'User-Agent': 't3-android-installer/1.0', Accept: 'application/vnd.github+json' },
    });
    if (metaRes.ok) {
      const meta = await metaRes.json();
      if (meta && typeof meta.tag_name === 'string') {
        versionLabel = meta.tag_name;
      }
      const asset = Array.isArray(meta?.assets)
        ? meta.assets.find(
            (a) =>
              a &&
              a.name === 'opencode-linux-arm64.tar.gz' &&
              typeof a.browser_download_url === 'string'
          )
        : null;
      if (asset) {
        tarballUrl = asset.browser_download_url;
      }
    }
  } catch (err) {
    console.log(
      `[t3-install] GitHub API lookup failed (${err?.message || err}); using direct latest download URL.`
    );
  }

  const dir = mkdtempSync(join(tmpdir(), 't3-opencode-install-'));
  try {
    const tgzPath = join(dir, 'opencode.tar.gz');
    await downloadToFile(tarballUrl, tgzPath, {
      headers: { 'User-Agent': 't3-android-installer/1.0' },
      label: `OpenCode ${versionLabel} (linux-arm64)`,
    });
    console.log('[t3-install] Extracting opencode...');
    const ext = await runCmd('/usr/bin/tar', ['-xzf', 'opencode.tar.gz'], { cwd: dir });
    if (ext.code !== 0) {
      console.error(`[t3-install] tar extraction failed (exit ${ext.code})`);
      process.exit(ext.code || 1);
    }
    const extracted = join(dir, 'opencode');
    if (!existsSync(extracted)) {
      console.error('[t3-install] Extracted archive did not contain opencode binary.');
      process.exit(1);
    }
    const target = installBinaryAtomic(extracted, 'opencode');
    const check = verifyBinary(target, ['--version']);
    if (!check.ok) {
      console.error(`[t3-install] Installed opencode failed verification: ${check.detail}`);
      process.exit(1);
    }
    console.log(`[t3-install] Ready: ${target} (${check.detail})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const raw = (process.argv[2] || '').trim();
  if (!raw || !/^[a-zA-Z0-9@/_.-]{1,80}$/.test(raw)) {
    console.error(
      'Usage: t3-install-provider <codex|claude|opencode|opencode2|opencode-npm|muse|pi|kiro|fx|gemini|agy|npm-pkg>'
    );
    process.exit(2);
  }
  const key = raw.toLowerCase();
  if (key === 'agy' || key === 'antigravity') {
    await installAgy();
    return;
  }
  if (key === 'opencode' || key === 'opencode2') {
    await installOpenCode();
    return;
  }
  if (key === 'muse' || key === 'muse-code') {
    await installMuse();
    return;
  }
  if (key === 'fx') {
    await installFx();
    return;
  }
  if (key === 'kiro' || key === 'kiro-cli') {
    await installKiro();
    return;
  }

  const normalizedKey =
    key === 'claudeagent' ? 'claude' : key === 'opencode-npm' ? 'opencode' : key;
  const spec = PROVIDERS[normalizedKey] || { packages: [raw], binary: null };
  if (!existsSync(NPM_CLI)) {
    console.error(`[t3-install] npm CLI missing at ${NPM_CLI}`);
    process.exit(1);
  }

  checkFreeSpace(PREFIX, (spec.estimatedBytes || 200 * MB) + MIN_FREE_HEADROOM, normalizedKey);
  mkdirSync('/root/.npm', { recursive: true });
  mkdirSync(BIN_DIR, { recursive: true });

  const installArgs = [
    'install',
    '--global',
    '--prefix', PREFIX,
    '--include=optional',
    '--no-audit',
    '--no-fund',
    '--prefer-online',
    '--loglevel', 'info',
    ...spec.packages,
  ];

  console.log(`[t3-install] Installing ${spec.packages.join(', ')} into ${PREFIX}...`);
  let result = { code: 1, output: '' };
  let usedRegistry = REGISTRIES[0];
  for (let i = 0; i < REGISTRIES.length; i++) {
    const reg = REGISTRIES[i];
    usedRegistry = reg;
    if (i > 0) console.log(`[t3-install] Retrying via mirror ${reg}...`);
    result = await runNpm(installArgs, reg);
    if (result.code === 0) break;
  }

  if (result.code !== 0) {
    console.error(`[t3-install] Failed (exit ${result.code})`);
    process.exit(result.code || 1);
  }

  fixBinPerms();

  if (spec.binary) {
    const target = join(BIN_DIR, spec.binary);
    if (!existsSync(target)) {
      console.error(`[t3-install] Installed package but ${target} was not found.`);
      process.exit(1);
    }
    let check = verifyBinary(target, spec.verifyArgs || ['--version'], spec.verifyEnv);
    if (!check.ok && spec.postinstallScript && existsSync(spec.postinstallScript)) {
      console.log(`[t3-install] Re-running postinstall script for ${normalizedKey}...`);
      const post = await runCmd(process.execPath, [spec.postinstallScript], {
        cwd: dirname(spec.postinstallScript),
        env: buildNpmEnv(usedRegistry),
      });
      if (post.code === 0) {
        fixBinPerms();
        check = verifyBinary(target, spec.verifyArgs || ['--version'], spec.verifyEnv);
      }
    }
    if (!check.ok) {
      console.error(`[t3-install] Installed ${spec.binary} failed verification: ${check.detail}`);
      process.exit(1);
    }
    if (Array.isArray(spec.extraBins)) {
      for (const extra of spec.extraBins) {
        const extraPath = join(BIN_DIR, extra);
        if (!existsSync(extraPath)) {
          console.error(`[t3-install] Warning: expected companion binary missing at ${extraPath}`);
        }
      }
    }
    console.log(`[t3-install] Ready: ${target} (${check.detail})`);
  } else {
    console.log(`[t3-install] Installed ${spec.packages.join(', ')} successfully.`);
  }
}

main().catch((err) => {
  console.error(`[t3-install] Fatal: ${err && err.message ? err.message : err}`);
  process.exit(1);
});
