// Preloaded via NODE_OPTIONS=--import=/opt/t3/proot-dns.mjs inside PRoot/tawcroot.
// Never stops a Node process if resolv.conf is not yet populated.
import { installLookup } from './dns.mjs';

try {
  installLookup({ resolvConf: '/etc/resolv.conf', hostsFile: '/etc/hosts' });
} catch {
  console.error('[t3code-rootfs] proot DNS initialization failed; native lookup retained');
}
