#!/usr/local/bin/node
// On-demand provider CLI installer inside the Ubuntu ARM64 PRoot rootfs.
// Modeled on dsh-Go's agent-install.js + package-install.js: installs heavy
// agent CLIs (Codex ~416 MB, Claude ~334 MB, Gemini, OpenCode, Pi, etc.) into
// /usr/local on demand via npm with automatic npmjs -> npmmirror fallback.
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const NPM_CLI = '/usr/local/lib/node_modules/npm/bin/npm-cli.js';
const PREFIX = '/usr/local';
const BIN_DIR = '/usr/local/bin';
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

function runNpm(args, registry) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      NPM_CONFIG_PREFIX: PREFIX,
      NPM_CONFIG_CACHE: '/root/.npm',
      NPM_CONFIG_REGISTRY: registry,
      NPM_CONFIG_AUDIT: 'false',
      NPM_CONFIG_FUND: 'false',
      NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    };
    const child = spawn(process.execPath, [NPM_CLI, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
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

async function main() {
  const raw = (process.argv[2] || '').trim();
  if (!raw || !/^[a-zA-Z0-9@/_.-]{1,80}$/.test(raw)) {
    console.error('Usage: t3-install-provider <codex|claude|gemini|opencode|pi|npm-pkg>');
    process.exit(2);
  }
  const key = raw.toLowerCase();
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
