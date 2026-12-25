#!/usr/local/bin/node
// On-demand provider CLI installer inside the Ubuntu ARM64 PRoot rootfs.
// Modeled on dsh-Go's agent-install.js + package-install.js: installs heavy
// agent CLIs (Codex ~416 MB, Claude ~334 MB, Gemini, OpenCode, Pi) via npm
// into /usr/local with npmjs -> npmmirror fallback, and standalone `agy` CLI
// from its official release manifest with SHA-512 verification.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const NPM_CLI = '/usr/local/lib/node_modules/npm/bin/npm-cli.js';
const PREFIX = '/usr/local';
const BIN_DIR = '/usr/local/bin';
const AGY_MANIFEST_URL =
  'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_arm64.json';
const REGISTRIES = [
  'https://registry.npmjs.org/',
  'https://registry.npmmirror.com/',
];

const PROVIDERS = {
  codex: { packages: ['@openai/codex'], binary: 'codex' },
  claude: { packages: ['@anthropic-ai/claude-code'], binary: 'claude' },
  gemini: { packages: ['@google/gemini-cli'], binary: 'gemini' },
  opencode: { packages: ['opencode-ai'], binary: 'opencode' },
  pi: { packages: ['@earendil-works/pi-coding-agent', 'pi-acp'], binary: 'pi' },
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

function runNpm(args, registry) {
  const env = {
    ...process.env,
    NPM_CONFIG_PREFIX: PREFIX,
    NPM_CONFIG_CACHE: '/root/.npm',
    NPM_CONFIG_REGISTRY: registry,
    NPM_CONFIG_AUDIT: 'false',
    NPM_CONFIG_FUND: 'false',
    NPM_CONFIG_UPDATE_NOTIFIER: 'false',
  };
  return runCmd(process.execPath, [NPM_CLI, ...args], { env });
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
  const dir = mkdtempSync(join(tmpdir(), 't3-agy-install-'));
  try {
    console.log(`[t3-install] Downloading agy ${version}...`);
    const pRes = await fetch(url);
    if (!pRes.ok || !pRes.body) {
      console.error(`[t3-install] Payload download failed: HTTP ${pRes.status}`);
      process.exit(1);
    }
    const payload = join(dir, 'payload');
    const hash = createHash('sha512');
    await pipeline(
      Readable.fromWeb(pRes.body),
      async function* (chunks) {
        for await (const chunk of chunks) {
          hash.update(chunk);
          yield chunk;
        }
      },
      createWriteStream(payload)
    );
    if (hash.digest('hex') !== sha512.toLowerCase()) {
      console.error('[t3-install] SHA-512 checksum mismatch for agy payload.');
      process.exit(1);
    }
    let binSrc = payload;
    if (url.includes('.tar.gz')) {
      const ext = await runCmd('/usr/bin/tar', ['-xzf', 'payload', 'antigravity'], { cwd: dir });
      if (ext.code !== 0) {
        console.error(`[t3-install] tar extraction failed (exit ${ext.code})`);
        process.exit(ext.code || 1);
      }
      binSrc = join(dir, 'antigravity');
    }
    mkdirSync(BIN_DIR, { recursive: true });
    const staged = join(BIN_DIR, `.agy-${process.pid}`);
    copyFileSync(binSrc, staged);
    chmodSync(staged, 0o755);
    renameSync(staged, join(BIN_DIR, 'agy'));
    console.log(`[t3-install] Ready: /usr/local/bin/agy (${version})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const raw = (process.argv[2] || '').trim();
  if (!raw || !/^[a-zA-Z0-9@/_.-]{1,80}$/.test(raw)) {
    console.error('Usage: t3-install-provider <codex|claude|gemini|opencode|pi|agy|npm-pkg>');
    process.exit(2);
  }
  const key = raw.toLowerCase();
  if (key === 'agy' || key === 'antigravity') {
    await installAgy();
    return;
  }

  const spec = PROVIDERS[key] || { packages: [raw], binary: null };
  if (!existsSync(NPM_CLI)) {
    console.error(`npm CLI missing at ${NPM_CLI}`);
    process.exit(1);
  }

  mkdirSync('/root/.npm', { recursive: true });
  mkdirSync(BIN_DIR, { recursive: true });

  const installArgs = [
    'install',
    '--global',
    '--prefix', PREFIX,
    '--no-audit',
    '--no-fund',
    '--prefer-online',
    '--loglevel', 'info',
    ...spec.packages,
  ];

  console.log(`[t3-install] Installing ${spec.packages.join(', ')} into ${PREFIX}...`);
  let result = { code: 1, output: '' };
  for (let i = 0; i < REGISTRIES.length; i++) {
    const reg = REGISTRIES[i];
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
    console.log(`[t3-install] Ready: ${target}`);
  } else {
    console.log(`[t3-install] Installed ${spec.packages.join(', ')} successfully.`);
  }
}

main().catch((err) => {
  console.error(`[t3-install] Fatal: ${err && err.message ? err.message : err}`);
  process.exit(1);
});
