#!/usr/local/bin/node
// Lightweight Node 22 fetch()-based curl shim for Ubuntu Base ARM64 rootfs.
// Enables T3 Code's built-in VendorCliInstallation scripts (Claude, Codex) and
// third-party installers (OpenCode, Muse, fx, Kiro) to run natively with the
// rootfs's CA bundle and DNS preload — without needing apt curl or wget.
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { dirname, basename } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

if (existsSync('/opt/t3/proot-dns.mjs') && !(process.env.NODE_OPTIONS || '').includes('proot-dns.mjs')) {
  try {
    await import('/opt/t3/proot-dns.mjs');
  } catch {
    // Non-fatal: continue with default DNS resolution.
  }
}

function parseArgs(argv) {
  const opts = {
    fail: false,
    silent: false,
    showError: false,
    location: false,
    head: false,
    output: null,
    remoteName: false,
    dumpHeader: null,
    writeOut: null,
    method: null,
    headers: {},
    data: null,
    connectTimeout: null,
    maxTime: null,
    retry: 0,
    urls: [],
  };

  let endOfFlags = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (endOfFlags) {
      opts.urls.push(arg);
      continue;
    }
    if (arg === '--') {
      endOfFlags = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = eq === -1 ? arg : arg.slice(0, eq);
      const val = eq === -1 ? null : arg.slice(eq + 1);
      const next = () => (val !== null ? val : argv[++i]);

      switch (name) {
        case '--fail':
        case '--fail-with-body':
          opts.fail = true;
          break;
        case '--silent':
          opts.silent = true;
          break;
        case '--show-error':
          opts.showError = true;
          break;
        case '--location':
          opts.location = true;
          break;
        case '--head':
          opts.head = true;
          break;
        case '--output':
          opts.output = next();
          break;
        case '--remote-name':
          opts.remoteName = true;
          break;
        case '--dump-header':
          opts.dumpHeader = next();
          break;
        case '--write-out':
          opts.writeOut = next();
          break;
        case '--request':
          opts.method = next();
          break;
        case '--header': {
          const h = next() || '';
          const colon = h.indexOf(':');
          if (colon > 0) {
            opts.headers[h.slice(0, colon).trim()] = h.slice(colon + 1).trim();
          }
          break;
        }
        case '--user-agent':
          opts.headers['User-Agent'] = next() || '';
          break;
        case '--data':
        case '--data-raw':
        case '--data-binary':
        case '--data-ascii':
          opts.data = next();
          break;
        case '--connect-timeout':
          opts.connectTimeout = Number(next()) || null;
          break;
        case '--max-time':
          opts.maxTime = Number(next()) || null;
          break;
        case '--retry':
          opts.retry = Math.max(0, Number(next()) || 0);
          break;
        case '--url':
          opts.urls.push(next());
          break;
        case '--retry-delay':
        case '--retry-max-time':
        case '--proto':
        case '--proto-redir':
        case '--tlsv1.2':
        case '--tlsv1.3':
        case '--referer':
          if (val === null && name !== '--tlsv1.2' && name !== '--tlsv1.3') i++;
          break;
        case '--compressed':
        case '--progress-bar':
        case '--no-progress-meter':
        case '--insecure':
        case '--http1.1':
        case '--http2':
        case '--ipv4':
        case '--ipv6':
        case '--globoff':
        case '--create-dirs':
        case '--verbose':
          // Handled automatically or safe no-op in Node fetch().
          break;
        case '--version':
          process.stdout.write('curl 8.5.0 (t3-android-node-fetch-shim)\n');
          process.exit(0);
          break;
        case '--help':
          process.stdout.write('Usage: curl [options] <url>\n');
          process.exit(0);
          break;
        default:
          break;
      }
      continue;
    }

    if (arg.startsWith('-') && arg.length > 1) {
      const flags = arg.slice(1);
      for (let j = 0; j < flags.length; j++) {
        const ch = flags[j];
        const rest = flags.slice(j + 1);
        const takeVal = () => {
          j = flags.length;
          return rest.length > 0 ? rest : argv[++i];
        };
        switch (ch) {
          case 'f':
            opts.fail = true;
            break;
          case 's':
            opts.silent = true;
            break;
          case 'S':
            opts.showError = true;
            break;
          case 'L':
            opts.location = true;
            break;
          case 'I':
            opts.head = true;
            break;
          case 'O':
            opts.remoteName = true;
            break;
          case '#':
          case 'g':
          case 'k':
          case '4':
          case '6':
          case 'v':
            break;
          case 'o':
            opts.output = takeVal();
            break;
          case 'D':
            opts.dumpHeader = takeVal();
            break;
          case 'w':
            opts.writeOut = takeVal();
            break;
          case 'X':
            opts.method = takeVal();
            break;
          case 'H': {
            const h = takeVal() || '';
            const colon = h.indexOf(':');
            if (colon > 0) {
              opts.headers[h.slice(0, colon).trim()] = h.slice(colon + 1).trim();
            }
            break;
          }
          case 'A':
            opts.headers['User-Agent'] = takeVal() || '';
            break;
          case 'd':
            opts.data = takeVal();
            break;
          case 'm':
            opts.maxTime = Number(takeVal()) || null;
            break;
          case 'e':
            opts.headers['Referer'] = takeVal() || '';
            break;
          default:
            break;
        }
      }
      continue;
    }

    opts.urls.push(arg);
  }

  return opts;
}

function logErr(opts, msg) {
  if (!opts.silent || opts.showError) {
    process.stderr.write(`curl: ${msg}\n`);
  }
}

function formatWriteOut(template, info) {
  return template
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/%\{http_code\}/g, String(info.status))
    .replace(/%\{response_code\}/g, String(info.status))
    .replace(/%\{url_effective\}/g, info.url)
    .replace(/%\{size_download\}/g, String(info.bytes))
    .replace(/%\{content_type\}/g, info.contentType || '');
}

function deriveFilename(url) {
  try {
    const p = new URL(url).pathname;
    const base = basename(p);
    return base || 'index.html';
  } catch {
    return 'index.html';
  }
}

async function dumpHeadersTo(dest, res) {
  if (!dest) return;
  const lines = [`HTTP/1.1 ${res.status} ${res.statusText || ''}`.trim()];
  res.headers.forEach((v, k) => lines.push(`${k}: ${v}`));
  const payload = lines.join('\r\n') + '\r\n\r\n';
  if (dest === '-' || dest === '/dev/stdout') {
    process.stdout.write(payload);
  } else if (dest === '/dev/stderr') {
    process.stderr.write(payload);
  } else if (dest !== '/dev/null') {
    mkdirSync(dirname(dest), { recursive: true });
    await pipeline(Readable.from([payload]), createWriteStream(dest));
  }
}

async function fetchOne(url, opts) {
  if (!opts.headers['User-Agent']) {
    opts.headers['User-Agent'] = 'curl/8.5.0';
  }
  const method = opts.method || (opts.head ? 'HEAD' : opts.data !== null ? 'POST' : 'GET');
  const maxAttempts = opts.retry + 1;
  let lastErr = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutSec = opts.maxTime || (opts.connectTimeout ? Math.max(opts.connectTimeout, 30) : null);
    const timer = timeoutSec ? setTimeout(() => controller.abort(new Error('timeout')), timeoutSec * 1000) : null;

    try {
      const init = {
        method,
        headers: opts.headers,
        redirect: opts.location ? 'follow' : 'manual',
        signal: controller.signal,
      };
      if (opts.data !== null && method !== 'GET' && method !== 'HEAD') {
        init.body = opts.data;
        if (!opts.headers['Content-Type'] && !opts.headers['content-type']) {
          opts.headers['Content-Type'] = 'application/x-www-form-urlencoded';
        }
      }

      const res = await fetch(url, init);
      if (timer) clearTimeout(timer);

      await dumpHeadersTo(opts.dumpHeader, res);

      if (opts.fail && res.status >= 400) {
        logErr(opts, `(22) The requested URL returned error: ${res.status}`);
        if (opts.writeOut) {
          process.stdout.write(
            formatWriteOut(opts.writeOut, {
              status: res.status,
              url: res.url || url,
              bytes: 0,
              contentType: res.headers.get('content-type') || '',
            })
          );
        }
        return 22;
      }

      let bytesWritten = 0;
      const outTarget = opts.output || (opts.remoteName ? deriveFilename(res.url || url) : null);

      if (opts.head && !outTarget) {
        const lines = [`HTTP/1.1 ${res.status} ${res.statusText || ''}`.trim()];
        res.headers.forEach((v, k) => lines.push(`${k}: ${v}`));
        process.stdout.write(lines.join('\r\n') + '\r\n\r\n');
      } else if (res.body && outTarget !== '/dev/null') {
        const nodeStream = Readable.fromWeb(res.body);
        nodeStream.on('data', (chunk) => {
          bytesWritten += chunk.length;
        });

        if (!outTarget || outTarget === '-') {
          await new Promise((resolve, reject) => {
            nodeStream.on('error', reject);
            process.stdout.on('error', (err) => {
              if (err && err.code === 'EPIPE') resolve();
              else reject(err);
            });
            nodeStream.on('end', resolve);
            nodeStream.pipe(process.stdout, { end: false });
          });
        } else {
          const parent = dirname(outTarget);
          if (parent && parent !== '.') {
            mkdirSync(parent, { recursive: true });
          }
          try {
            await pipeline(nodeStream, createWriteStream(outTarget));
          } catch (err) {
            logErr(opts, `(23) Failed writing body to ${outTarget}: ${err.message}`);
            return 23;
          }
        }
      } else if (res.body && outTarget === '/dev/null') {
        // Drain quietly
        await res.arrayBuffer().catch(() => {});
      }

      if (opts.writeOut) {
        process.stdout.write(
          formatWriteOut(opts.writeOut, {
            status: res.status,
            url: res.url || url,
            bytes: bytesWritten,
            contentType: res.headers.get('content-type') || '',
          })
        );
      }

      return 0;
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastErr = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 500 * attempt));
        continue;
      }
      const isTimeout = err?.name === 'AbortError' || String(err?.message || '').includes('timeout');
      logErr(opts, isTimeout ? `(28) Operation timed out` : `(7) ${err?.message || err}`);
      return isTimeout ? 28 : 7;
    }
  }

  logErr(opts, `(7) ${lastErr?.message || lastErr}`);
  return 7;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.urls.length === 0) {
  logErr(opts, 'no URL specified');
  process.exit(2);
}

let exitCode = 0;
for (const url of opts.urls) {
  const code = await fetchOne(url, opts);
  if (code !== 0) {
    exitCode = code;
    if (opts.fail) break;
  }
}
process.exit(exitCode);
