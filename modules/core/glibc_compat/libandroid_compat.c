/*
 * libandroid_compat.c - Minimal glibc LD_PRELOAD shim for Android SELinux.
 *
 * 1. link() / linkat(): Android's untrusted_app SELinux policy blocks link(2)
 *    with EACCES. Falls back to copying with O_CREAT | O_EXCL.
 * 2. getifaddrs() / freeifaddrs(): Android's SELinux blocks netlink RTM_GETADDR
 *    (EACCES=13), causing Node's os.networkInterfaces() / uv_interface_addresses()
 *    to throw. Returns a minimal loopback-only `lo` (127.0.0.1) interface list.
 * 3. /etc/resolv.conf & /etc/hosts redirection: Android has no /etc/resolv.conf.
 *    Intercepts open/open64/openat/openat64/fopen/fopen64/access/faccessat/
 *    stat/stat64/fstatat/fstatat64 to rewrite those paths to $HOME/etc/resolv.conf
 *    and $HOME/etc/hosts.
 */

#define AT_FDCWD (-100)
#define O_RDONLY 0
#define O_WRONLY 1
#define O_RDWR 2
#define O_CREAT 0100
#define O_EXCL 0200
#define O_TRUNC 01000
#define O_APPEND 02000
#define O_DIRECTORY 040000
#define O_TMPFILE (020000000 | O_DIRECTORY)
#define O_CLOEXEC 02000000

#define SYS_linkat 37
#define SYS_faccessat 48
#define SYS_openat 56
#define SYS_close 57
#define SYS_read 63
#define SYS_write 64
#define SYS_newfstatat 79
#define SYS_execve 221

#define X_OK 1
#define ENOSYS 38
#define RTLD_NEXT ((void *)-1L)

#define EPERM 1
#define EACCES 13

#define AF_INET 2
#define IFF_UP 0x1
#define IFF_LOOPBACK 0x8
#define IFF_RUNNING 0x40

extern int *__errno_location(void) __attribute__((weak));
extern char **environ __attribute__((weak));
extern void *fdopen(int fd, const char *mode) __attribute__((weak));
extern void *dlsym(void *handle, const char *symbol) __attribute__((weak));

static void set_errno(int err) {
    if (__errno_location) {
        *__errno_location() = err;
    }
}

static long sc5(long num, long a0, long a1, long a2, long a3, long a4) {
    register long x8 __asm__("x8") = num;
    register long x0 __asm__("x0") = a0;
    register long x1 __asm__("x1") = a1;
    register long x2 __asm__("x2") = a2;
    register long x3 __asm__("x3") = a3;
    register long x4 __asm__("x4") = a4;
    __asm__ volatile("svc #0"
                     : "+r"(x0)
                     : "r"(x8), "r"(x1), "r"(x2), "r"(x3), "r"(x4)
                     : "memory", "cc");
    return x0;
}

static long sc4(long num, long a0, long a1, long a2, long a3) {
    return sc5(num, a0, a1, a2, a3, 0);
}

static long sc3(long num, long a0, long a1, long a2) {
    return sc5(num, a0, a1, a2, 0, 0);
}

static long sc1(long num, long a0) {
    return sc5(num, a0, 0, 0, 0, 0);
}

int linkat(int olddirfd, const char *oldpath, int newdirfd, const char *newpath, int flags) {
    long ret = sc5(SYS_linkat, (long)olddirfd, (long)oldpath, (long)newdirfd, (long)newpath, (long)flags);
    if (ret == 0) {
        return 0;
    }
    if (ret != -EACCES && ret != -EPERM) {
        set_errno((int)(-ret));
        return -1;
    }

    long src = sc4(SYS_openat, (long)olddirfd, (long)oldpath, O_RDONLY, 0);
    if (src < 0) {
        set_errno((int)(-src));
        return -1;
    }

    long dst = sc4(SYS_openat, (long)newdirfd, (long)newpath, O_WRONLY | O_CREAT | O_EXCL, 0600);
    if (dst < 0) {
        sc1(SYS_close, src);
        set_errno((int)(-dst));
        return -1;
    }

    char buf[8192];
    for (;;) {
        long n = sc3(SYS_read, src, (long)buf, sizeof(buf));
        if (n < 0) {
            sc1(SYS_close, dst);
            sc1(SYS_close, src);
            set_errno((int)(-n));
            return -1;
        }
        if (n == 0) {
            break;
        }
        long off = 0;
        while (off < n) {
            long w = sc3(SYS_write, dst, (long)(buf + off), n - off);
            if (w < 0) {
                sc1(SYS_close, dst);
                sc1(SYS_close, src);
                set_errno((int)(-w));
                return -1;
            }
            off += w;
        }
    }

    sc1(SYS_close, dst);
    sc1(SYS_close, src);
    return 0;
}

int link(const char *oldpath, const char *newpath) {
    return linkat(AT_FDCWD, oldpath, AT_FDCWD, newpath, 0);
}

/* Minimal AArch64 glibc ABI-compatible sockaddr_in & ifaddrs */
struct compat_sockaddr_in {
    unsigned short sin_family;
    unsigned short sin_port;
    unsigned int sin_addr;
    unsigned char sin_zero[8];
};

struct compat_ifaddrs {
    struct compat_ifaddrs *ifa_next;
    char *ifa_name;
    unsigned int ifa_flags;
    struct compat_sockaddr_in *ifa_addr;
    struct compat_sockaddr_in *ifa_netmask;
    union {
        struct compat_sockaddr_in *ifu_broadaddr;
        struct compat_sockaddr_in *ifu_dstaddr;
    } ifa_ifu;
    void *ifa_data;
};

static char lo_name[] = "lo";
static struct compat_sockaddr_in lo_addr = {
    AF_INET, 0, 0x0100007fU, {0} /* 127.0.0.1 in little-endian network byte order */
};
static struct compat_sockaddr_in lo_mask = {
    AF_INET, 0, 0x000000ffU, {0} /* 255.0.0.0 */
};
static struct compat_ifaddrs lo_ifa = {
    (struct compat_ifaddrs *)0,
    lo_name,
    IFF_UP | IFF_LOOPBACK | IFF_RUNNING,
    &lo_addr,
    &lo_mask,
    { (struct compat_sockaddr_in *)0 },
    (void *)0
};

int getifaddrs(struct compat_ifaddrs **ifap) {
    if (ifap) {
        *ifap = &lo_ifa;
    }
    return 0;
}

void freeifaddrs(struct compat_ifaddrs *ifa) {
    (void)ifa;
}

static unsigned long compat_strlen(const char *s) {
    unsigned long n = 0;
    while (s && s[n] != '\0') {
        n++;
    }
    return n;
}

static int compat_streq(const char *a, const char *b) {
    if (!a || !b) {
        return 0;
    }
    while (*a && *b) {
        if (*a != *b) {
            return 0;
        }
        a++;
        b++;
    }
    return *a == *b;
}

static const char *compat_getenv_home(void) {
    if (!environ) {
        return (const char *)0;
    }
    for (int i = 0; environ[i] != (char *)0; i++) {
        const char *e = environ[i];
        if (e[0] == 'H' && e[1] == 'O' && e[2] == 'M' && e[3] == 'E' && e[4] == '=') {
            return e + 5;
        }
    }
    return (const char *)0;
}

static const char *match_etc_suffix(const char *path) {
    if (!path) {
        return (const char *)0;
    }
    if (compat_streq(path, "/etc/resolv.conf") || compat_streq(path, "etc/resolv.conf")
            || compat_streq(path, "/data/data/com.termux/files/usr/glibc/etc/resolv.conf")) {
        return "/etc/resolv.conf";
    }
    if (compat_streq(path, "/etc/hosts") || compat_streq(path, "etc/hosts")
            || compat_streq(path, "/data/data/com.termux/files/usr/glibc/etc/hosts")) {
        return "/etc/hosts";
    }
    if (compat_streq(path, "/etc/nsswitch.conf") || compat_streq(path, "etc/nsswitch.conf")
            || compat_streq(path, "/data/data/com.termux/files/usr/glibc/etc/nsswitch.conf")) {
        return "/etc/nsswitch.conf";
    }
    return (const char *)0;
}

static const char *rewrite_etc_path(const char *path, char *buf, unsigned long cap) {
    const char *suffix = match_etc_suffix(path);
    if (!suffix) {
        return path;
    }
    const char *home = compat_getenv_home();
    if (!home || home[0] == '\0') {
        return path;
    }
    unsigned long hlen = compat_strlen(home);
    unsigned long plen = compat_strlen(suffix);
    while (hlen > 1 && home[hlen - 1] == '/') {
        hlen--;
    }
    if (hlen + plen + 1 > cap) {
        return path;
    }
    for (unsigned long i = 0; i < hlen; i++) {
        buf[i] = home[i];
    }
    for (unsigned long i = 0; i < plen; i++) {
        buf[hlen + i] = suffix[i];
    }
    buf[hlen + plen] = '\0';
    return buf;
}

static int parse_fopen_flags(const char *mode) {
    if (!mode || mode[0] == '\0') {
        return -1;
    }
    int flags = 0;
    int base = -1;
    for (int i = 0; mode[i] != '\0'; i++) {
        char c = mode[i];
        if (i == 0) {
            if (c == 'r') {
                base = O_RDONLY;
            } else if (c == 'w') {
                base = O_WRONLY | O_CREAT | O_TRUNC;
            } else if (c == 'a') {
                base = O_WRONLY | O_CREAT | O_APPEND;
            } else {
                return -1;
            }
            flags = base;
        } else if (c == '+') {
            flags = (flags & ~(O_RDONLY | O_WRONLY | O_RDWR)) | O_RDWR;
        } else if (c == 'e') {
            flags |= O_CLOEXEC;
        } else if (c == 'x') {
            flags |= O_EXCL;
        }
        /* 'b' is a no-op on Linux; other flags are passed through to fdopen */
    }
    return flags;
}

int openat(int dirfd, const char *pathname, int flags, ...) {
    int mode = 0;
    if ((flags & O_CREAT) != 0 || (flags & O_TMPFILE) == O_TMPFILE) {
        __builtin_va_list ap;
        __builtin_va_start(ap, flags);
        mode = __builtin_va_arg(ap, int);
        __builtin_va_end(ap);
    }
    char rewritten[512];
    const char *target = rewrite_etc_path(pathname, rewritten, sizeof(rewritten));
    long ret = sc4(SYS_openat, (long)dirfd, (long)target, (long)flags, (long)mode);
    if (ret < 0) {
        set_errno((int)(-ret));
        return -1;
    }
    return (int)ret;
}

int openat64(int dirfd, const char *pathname, int flags, ...) {
    int mode = 0;
    if ((flags & O_CREAT) != 0 || (flags & O_TMPFILE) == O_TMPFILE) {
        __builtin_va_list ap;
        __builtin_va_start(ap, flags);
        mode = __builtin_va_arg(ap, int);
        __builtin_va_end(ap);
    }
    char rewritten[512];
    const char *target = rewrite_etc_path(pathname, rewritten, sizeof(rewritten));
    long ret = sc4(SYS_openat, (long)dirfd, (long)target, (long)flags, (long)mode);
    if (ret < 0) {
        set_errno((int)(-ret));
        return -1;
    }
    return (int)ret;
}

int open(const char *pathname, int flags, ...) {
    int mode = 0;
    if ((flags & O_CREAT) != 0 || (flags & O_TMPFILE) == O_TMPFILE) {
        __builtin_va_list ap;
        __builtin_va_start(ap, flags);
        mode = __builtin_va_arg(ap, int);
        __builtin_va_end(ap);
    }
    char rewritten[512];
    const char *target = rewrite_etc_path(pathname, rewritten, sizeof(rewritten));
    long ret = sc4(SYS_openat, (long)AT_FDCWD, (long)target, (long)flags, (long)mode);
    if (ret < 0) {
        set_errno((int)(-ret));
        return -1;
    }
    return (int)ret;
}

int open64(const char *pathname, int flags, ...) {
    int mode = 0;
    if ((flags & O_CREAT) != 0 || (flags & O_TMPFILE) == O_TMPFILE) {
        __builtin_va_list ap;
        __builtin_va_start(ap, flags);
        mode = __builtin_va_arg(ap, int);
        __builtin_va_end(ap);
    }
    char rewritten[512];
    const char *target = rewrite_etc_path(pathname, rewritten, sizeof(rewritten));
    long ret = sc4(SYS_openat, (long)AT_FDCWD, (long)target, (long)flags, (long)mode);
    if (ret < 0) {
        set_errno((int)(-ret));
        return -1;
    }
    return (int)ret;
}

void *fopen(const char *pathname, const char *mode) {
    int flags = parse_fopen_flags(mode);
    if (flags < 0 || !fdopen) {
        set_errno(22 /* EINVAL */);
        return (void *)0;
    }
    char rewritten[512];
    const char *target = rewrite_etc_path(pathname, rewritten, sizeof(rewritten));
    long fd = sc4(SYS_openat, (long)AT_FDCWD, (long)target, (long)flags, 0666);
    if (fd < 0) {
        set_errno((int)(-fd));
        return (void *)0;
    }
    void *fp = fdopen((int)fd, mode);
    if (!fp) {
        sc1(SYS_close, fd);
    }
    return fp;
}

void *fopen64(const char *pathname, const char *mode) {
    return fopen(pathname, mode);
}

int faccessat(int dirfd, const char *pathname, int mode, int flags) {
    char rewritten[512];
    const char *target = rewrite_etc_path(pathname, rewritten, sizeof(rewritten));
    long ret = sc4(SYS_faccessat, (long)dirfd, (long)target, (long)mode, (long)flags);
    if (ret < 0) {
        set_errno((int)(-ret));
        return -1;
    }
    return 0;
}

int access(const char *pathname, int mode) {
    return faccessat(AT_FDCWD, pathname, mode, 0);
}

int fstatat(int dirfd, const char *pathname, void *statbuf, int flags) {
    char rewritten[512];
    const char *target = rewrite_etc_path(pathname, rewritten, sizeof(rewritten));
    long ret = sc4(SYS_newfstatat, (long)dirfd, (long)target, (long)statbuf, (long)flags);
    if (ret < 0) {
        set_errno((int)(-ret));
        return -1;
    }
    return 0;
}

int fstatat64(int dirfd, const char *pathname, void *statbuf, int flags) {
    return fstatat(dirfd, pathname, statbuf, flags);
}

int stat(const char *pathname, void *statbuf) {
    return fstatat(AT_FDCWD, pathname, statbuf, 0);
}

int stat64(const char *pathname, void *statbuf) {
    return fstatat(AT_FDCWD, pathname, statbuf, 0);
}

static const char *compat_getenv_from(char *const envp[], const char *key) {
    if (!envp || !key) {
        return (const char *)0;
    }
    unsigned long klen = compat_strlen(key);
    for (int i = 0; envp[i] != (char *)0; i++) {
        const char *e = envp[i];
        unsigned long j = 0;
        while (j < klen && e[j] == key[j]) {
            j++;
        }
        if (j == klen && e[j] == '=') {
            return e + klen + 1;
        }
    }
    return (const char *)0;
}

static int compat_contains(const char *hay, const char *needle) {
    if (!hay || !needle) {
        return 0;
    }
    unsigned long nlen = compat_strlen(needle);
    if (nlen == 0) {
        return 1;
    }
    for (unsigned long i = 0; hay[i] != '\0'; i++) {
        unsigned long j = 0;
        while (j < nlen && hay[i + j] == needle[j]) {
            j++;
        }
        if (j == nlen) {
            return 1;
        }
    }
    return 0;
}

static int compat_starts_with(const char *s, const char *prefix) {
    if (!s || !prefix) {
        return 0;
    }
    while (*prefix) {
        if (*s != *prefix) {
            return 0;
        }
        s++;
        prefix++;
    }
    return 1;
}

static const char *compat_basename(const char *path) {
    if (!path) {
        return "";
    }
    const char *base = path;
    for (const char *p = path; *p != '\0'; p++) {
        if (*p == '/') {
            base = p + 1;
        }
    }
    return base;
}

static int compat_join_path(char *buf, unsigned long cap, const char *base, const char *suffix) {
    if (!base || base[0] == '\0' || !suffix) {
        return 0;
    }
    unsigned long blen = compat_strlen(base);
    unsigned long slen = compat_strlen(suffix);
    while (blen > 1 && base[blen - 1] == '/') {
        blen--;
    }
    if (blen + slen + 1 > cap) {
        return 0;
    }
    for (unsigned long i = 0; i < blen; i++) {
        buf[i] = base[i];
    }
    for (unsigned long i = 0; i < slen; i++) {
        buf[blen + i] = suffix[i];
    }
    buf[blen + slen] = '\0';
    return 1;
}

static unsigned short read_u16_le(const unsigned char *p) {
    return (unsigned short)p[0] | ((unsigned short)p[1] << 8);
}

static unsigned int read_u32_le(const unsigned char *p) {
    return (unsigned int)p[0]
            | ((unsigned int)p[1] << 8)
            | ((unsigned int)p[2] << 16)
            | ((unsigned int)p[3] << 24);
}

static unsigned long read_u64_le(const unsigned char *p) {
    unsigned long v = 0;
    for (int i = 0; i < 8; i++) {
        v |= ((unsigned long)p[i] << (i * 8));
    }
    return v;
}

static int read_file_head(const char *path, unsigned char *buf, unsigned long cap, long *out_len) {
    long fd = sc4(SYS_openat, (long)AT_FDCWD, (long)path, O_RDONLY | O_CLOEXEC, 0);
    if (fd < 0) {
        return 0;
    }
    long n = sc3(SYS_read, fd, (long)buf, (long)cap);
    sc1(SYS_close, fd);
    if (n <= 0) {
        return 0;
    }
    *out_len = n;
    return 1;
}

static int is_glibc_aarch64_elf(const char *path) {
    if (!path || compat_streq(compat_basename(path), "ld-linux-aarch64.so.1")) {
        return 0;
    }
    unsigned char hdr[64];
    long n = 0;
    if (!read_file_head(path, hdr, sizeof(hdr), &n) || n < 64) {
        return 0;
    }
    /* ELF64 little-endian AArch64 (EM_AARCH64 = 183) */
    if (hdr[0] != 0x7f || hdr[1] != 'E' || hdr[2] != 'L' || hdr[3] != 'F'
            || hdr[4] != 2 || hdr[5] != 1) {
        return 0;
    }
    if (read_u16_le(hdr + 18) != 183) {
        return 0;
    }
    unsigned long phoff = read_u64_le(hdr + 32);
    unsigned short phentsize = read_u16_le(hdr + 54);
    unsigned short phnum = read_u16_le(hdr + 56);
    if (phentsize < 56 || phnum == 0 || phnum > 64) {
        return 0;
    }
    long fd = sc4(SYS_openat, (long)AT_FDCWD, (long)path, O_RDONLY | O_CLOEXEC, 0);
    if (fd < 0) {
        return 0;
    }
    int matched = 0;
    unsigned char pht[64 * 64];
    unsigned long total_ph = (unsigned long)phnum * (unsigned long)phentsize;
    if (phoff < 4096 && total_ph <= sizeof(pht)) {
        /* Read up to phoff + total_ph by skipping phoff bytes into a small stack buffer */
        unsigned char skip[256];
        unsigned long rem = phoff;
        int ok = 1;
        while (rem > 0) {
            unsigned long chunk = rem > sizeof(skip) ? sizeof(skip) : rem;
            long r = sc3(SYS_read, fd, (long)skip, (long)chunk);
            if (r <= 0) {
                ok = 0;
                break;
            }
            rem -= (unsigned long)r;
        }
        unsigned long got = 0;
        while (ok && got < total_ph) {
            long r = sc3(SYS_read, fd, (long)(pht + got), (long)(total_ph - got));
            if (r <= 0) {
                ok = 0;
                break;
            }
            got += (unsigned long)r;
        }
        if (ok) {
            for (unsigned short i = 0; i < phnum; i++) {
                const unsigned char *ph = pht + (unsigned long)i * phentsize;
                if (read_u32_le(ph) == 3 /* PT_INTERP */) {
                    unsigned long ioff = read_u64_le(ph + 8);
                    unsigned long isz = read_u64_le(ph + 32);
                    if (isz > 0 && isz < 256 && ioff < 16384) {
                        sc1(SYS_close, fd);
                        fd = sc4(SYS_openat, (long)AT_FDCWD, (long)path, O_RDONLY | O_CLOEXEC, 0);
                        if (fd < 0) {
                            return 0;
                        }
                        unsigned long skip_rem = ioff;
                        int iok = 1;
                        while (skip_rem > 0) {
                            unsigned long ch = skip_rem > sizeof(skip) ? sizeof(skip) : skip_rem;
                            long r = sc3(SYS_read, fd, (long)skip, (long)ch);
                            if (r <= 0) {
                                iok = 0;
                                break;
                            }
                            skip_rem -= (unsigned long)r;
                        }
                        char interp[256];
                        unsigned long igot = 0;
                        while (iok && igot < isz) {
                            long r = sc3(SYS_read, fd, (long)(interp + igot), (long)(isz - igot));
                            if (r <= 0) {
                                iok = 0;
                                break;
                            }
                            igot += (unsigned long)r;
                        }
                        if (iok) {
                            interp[isz] = '\0';
                            if (compat_contains(interp, "ld-linux-aarch64")
                                    && !compat_starts_with(interp, "/system/")) {
                                matched = 1;
                            }
                        }
                    }
                    break;
                }
            }
        }
    }
    sc1(SYS_close, fd);
    return matched;
}

static const char *rewrite_shell_path(const char *path, char *buf, unsigned long cap, char *const envp[]) {
    if (!path) {
        return path;
    }
    if (compat_streq(path, "/bin/sh")) {
        return "/system/bin/sh";
    }
    if (compat_streq(path, "/bin/bash")) {
        const char *home = compat_getenv_from(envp, "HOME");
        if (!home || home[0] == '\0') {
            home = compat_getenv_home();
        }
        if (compat_join_path(buf, cap, home, "/runtime/bin/bash")
                && sc4(SYS_faccessat, (long)AT_FDCWD, (long)buf, X_OK, 0) == 0) {
            return buf;
        }
        return "/system/bin/sh";
    }
    if (compat_streq(path, "/usr/bin/env")) {
        const char *prefix = compat_getenv_from(envp, "PREFIX");
        if (!prefix || prefix[0] == '\0') {
            prefix = compat_getenv_from(environ, "PREFIX");
        }
        if (compat_join_path(buf, cap, prefix, "/bin/env")
                && sc4(SYS_faccessat, (long)AT_FDCWD, (long)buf, X_OK, 0) == 0) {
            return buf;
        }
        return "/system/bin/env";
    }
    if (compat_streq(path, "/usr/bin/tar") || compat_streq(path, "/bin/tar")) {
        const char *home = compat_getenv_from(envp, "HOME");
        if (!home || home[0] == '\0') {
            home = compat_getenv_home();
        }
        if (compat_join_path(buf, cap, home, "/runtime/bin/tar")
                && sc4(SYS_faccessat, (long)AT_FDCWD, (long)buf, X_OK, 0) == 0) {
            return buf;
        }
        const char *prefix = compat_getenv_from(envp, "PREFIX");
        if (!prefix || prefix[0] == '\0') {
            prefix = compat_getenv_from(environ, "PREFIX");
        }
        if (compat_join_path(buf, cap, prefix, "/bin/tar")
                && sc4(SYS_faccessat, (long)AT_FDCWD, (long)buf, X_OK, 0) == 0) {
            return buf;
        }
        return "/system/bin/tar";
    }
    return path;
}

static const char *resolve_in_path(const char *file, char *const envp[], char *buf, unsigned long cap) {
    if (!file || file[0] == '\0' || compat_contains(file, "/")) {
        return file;
    }
    const char *path_env = compat_getenv_from(envp, "PATH");
    if (!path_env || path_env[0] == '\0') {
        path_env = compat_getenv_from(environ, "PATH");
    }
    if (!path_env || path_env[0] == '\0') {
        return file;
    }
    unsigned long flen = compat_strlen(file);
    const char *p = path_env;
    while (*p != '\0') {
        const char *start = p;
        while (*p != '\0' && *p != ':') {
            p++;
        }
        unsigned long dlen = (unsigned long)(p - start);
        if (dlen > 0 && dlen + 1 + flen + 1 <= cap) {
            for (unsigned long i = 0; i < dlen; i++) {
                buf[i] = start[i];
            }
            unsigned long off = dlen;
            if (buf[off - 1] != '/') {
                buf[off++] = '/';
            }
            for (unsigned long i = 0; i < flen; i++) {
                buf[off + i] = file[i];
            }
            buf[off + flen] = '\0';
            if (sc4(SYS_faccessat, (long)AT_FDCWD, (long)buf, X_OK, 0) == 0) {
                return buf;
            }
        }
        if (*p == ':') {
            p++;
        }
    }
    return file;
}

static int build_glibc_loader_argv(const char *target, char *const argv[], char *const envp[],
                                   char *loader_buf, unsigned long loader_cap,
                                   char *libpath_buf, unsigned long libpath_cap,
                                   char *preload_buf, unsigned long preload_cap,
                                   char *out_argv[], int max_argv) {
    const char *home = compat_getenv_from(envp, "HOME");
    if (!home || home[0] == '\0') {
        home = compat_getenv_home();
    }
    if (!home || home[0] == '\0') {
        return 0;
    }
    if (!compat_join_path(loader_buf, loader_cap, home, "/runtime/t3/ld-linux-aarch64.so.1")
            || sc4(SYS_faccessat, (long)AT_FDCWD, (long)loader_buf, X_OK, 0) != 0) {
        if (!compat_join_path(loader_buf, loader_cap, home, "/runtime/lib/ld-linux-aarch64.so.1")
                || sc4(SYS_faccessat, (long)AT_FDCWD, (long)loader_buf, X_OK, 0) != 0) {
            return 0;
        }
    }
    char rlib[512], tlib[512];
    if (!compat_join_path(rlib, sizeof(rlib), home, "/runtime/lib")
            || !compat_join_path(tlib, sizeof(tlib), home, "/runtime/t3/lib")) {
        return 0;
    }
    unsigned long rlen = compat_strlen(rlib);
    unsigned long tlen = compat_strlen(tlib);
    if (rlen + 1 + tlen + 1 > libpath_cap) {
        return 0;
    }
    for (unsigned long i = 0; i < rlen; i++) libpath_buf[i] = rlib[i];
    libpath_buf[rlen] = ':';
    for (unsigned long i = 0; i < tlen; i++) libpath_buf[rlen + 1 + i] = tlib[i];
    libpath_buf[rlen + 1 + tlen] = '\0';

    char compat_so[512], lse_so[512];
    if (!compat_join_path(compat_so, sizeof(compat_so), home, "/runtime/lib/libandroid_compat.so")) {
        return 0;
    }
    unsigned long clen = compat_strlen(compat_so);
    if (clen + 1 > preload_cap) {
        return 0;
    }
    for (unsigned long i = 0; i < clen; i++) preload_buf[i] = compat_so[i];
    preload_buf[clen] = '\0';
    if (compat_join_path(lse_so, sizeof(lse_so), home, "/runtime/lib/liblse_compat.so")
            && sc4(SYS_faccessat, (long)AT_FDCWD, (long)lse_so, 0, 0) == 0) {
        unsigned long llen = compat_strlen(lse_so);
        if (clen + 1 + llen + 1 <= preload_cap) {
            preload_buf[clen] = ':';
            for (unsigned long i = 0; i < llen; i++) preload_buf[clen + 1 + i] = lse_so[i];
            preload_buf[clen + 1 + llen] = '\0';
        }
    }

    int idx = 0;
    out_argv[idx++] = loader_buf;
    out_argv[idx++] = (char *)"--library-path";
    out_argv[idx++] = libpath_buf;
    out_argv[idx++] = (char *)"--preload";
    out_argv[idx++] = preload_buf;
    out_argv[idx++] = (char *)target;
    if (argv) {
        for (int i = 1; argv[i] != (char *)0 && idx < max_argv - 1; i++) {
            out_argv[idx++] = argv[i];
        }
    }
    out_argv[idx] = (char *)0;
    return 1;
}

static int build_shebang_argv(const char *target, char *const argv[], char *const envp[],
                              char *line_buf, unsigned long line_cap,
                              char *interp_buf, unsigned long interp_cap,
                              char *out_argv[], int max_argv) {
    unsigned char raw[256];
    long n = 0;
    if (!read_file_head(target, raw, sizeof(raw) - 1, &n) || n < 3) {
        return 0;
    }
    if (raw[0] != '#' || raw[1] != '!') {
        return 0;
    }
    raw[n] = '\0';
    unsigned long i = 2;
    while (i < (unsigned long)n && (raw[i] == ' ' || raw[i] == '\t')) {
        i++;
    }
    unsigned long j = 0;
    while (i < (unsigned long)n && raw[i] != '\n' && raw[i] != '\r' && j + 1 < line_cap) {
        line_buf[j++] = (char)raw[i++];
    }
    while (j > 0 && (line_buf[j - 1] == ' ' || line_buf[j - 1] == '\t')) {
        j--;
    }
    line_buf[j] = '\0';
    if (j == 0) {
        return 0;
    }
    char *sp = line_buf;
    while (*sp != '\0' && *sp != ' ' && *sp != '\t') {
        sp++;
    }
    char *opt_arg = (char *)0;
    if (*sp != '\0') {
        *sp++ = '\0';
        while (*sp == ' ' || *sp == '\t') {
            sp++;
        }
        if (*sp != '\0') {
            opt_arg = sp;
        }
    }
    const char *orig_interp = line_buf;
    const char *mapped = rewrite_shell_path(orig_interp, interp_buf, interp_cap, envp);
    if (mapped == orig_interp) {
        return 0;
    }
    int idx = 0;
    out_argv[idx++] = (char *)mapped;
    if (opt_arg && idx < max_argv - 2) {
        out_argv[idx++] = opt_arg;
    }
    out_argv[idx++] = (char *)target;
    if (argv) {
        for (int k = 1; argv[k] != (char *)0 && idx < max_argv - 1; k++) {
            out_argv[idx++] = argv[k];
        }
    }
    out_argv[idx] = (char *)0;
    return 1;
}

int execve(const char *pathname, char *const argv[], char *const envp[]) {
    char shbuf[512];
    const char *target = rewrite_shell_path(pathname, shbuf, sizeof(shbuf), envp);

    char *new_argv[256];
    char loader_buf[512], libpath_buf[1024], preload_buf[1024];
    if (is_glibc_aarch64_elf(target)
            && build_glibc_loader_argv(target, argv, envp,
                                       loader_buf, sizeof(loader_buf),
                                       libpath_buf, sizeof(libpath_buf),
                                       preload_buf, sizeof(preload_buf),
                                       new_argv, 256)) {
        long ret = sc3(SYS_execve, (long)new_argv[0], (long)new_argv, (long)envp);
        set_errno((int)(-ret));
        return -1;
    }

    char line_buf[256], interp_buf[512];
    if (build_shebang_argv(target, argv, envp,
                           line_buf, sizeof(line_buf),
                           interp_buf, sizeof(interp_buf),
                           new_argv, 256)) {
        long ret = sc3(SYS_execve, (long)new_argv[0], (long)new_argv, (long)envp);
        set_errno((int)(-ret));
        return -1;
    }

    long ret = sc3(SYS_execve, (long)target, (long)argv, (long)envp);
    set_errno((int)(-ret));
    return -1;
}

typedef int (*posix_spawn_fn)(void *pid, const char *path, const void *file_actions,
                              const void *attrp, char *const argv[], char *const envp[]);

int posix_spawn(void *pid, const char *path, const void *file_actions,
                const void *attrp, char *const argv[], char *const envp[]) {
    static posix_spawn_fn real_spawn = (posix_spawn_fn)0;
    if (!real_spawn && dlsym) {
        real_spawn = (posix_spawn_fn)dlsym(RTLD_NEXT, "posix_spawn");
    }
    if (!real_spawn) {
        return ENOSYS;
    }
    char shbuf[512];
    const char *target = rewrite_shell_path(path, shbuf, sizeof(shbuf), envp);

    char *new_argv[256];
    char loader_buf[512], libpath_buf[1024], preload_buf[1024];
    if (is_glibc_aarch64_elf(target)
            && build_glibc_loader_argv(target, argv, envp,
                                       loader_buf, sizeof(loader_buf),
                                       libpath_buf, sizeof(libpath_buf),
                                       preload_buf, sizeof(preload_buf),
                                       new_argv, 256)) {
        return real_spawn(pid, new_argv[0], file_actions, attrp, new_argv, envp);
    }

    char line_buf[256], interp_buf[512];
    if (build_shebang_argv(target, argv, envp,
                           line_buf, sizeof(line_buf),
                           interp_buf, sizeof(interp_buf),
                           new_argv, 256)) {
        return real_spawn(pid, new_argv[0], file_actions, attrp, new_argv, envp);
    }

    return real_spawn(pid, target, file_actions, attrp, argv, envp);
}

int posix_spawnp(void *pid, const char *file, const void *file_actions,
                 const void *attrp, char *const argv[], char *const envp[]) {
    static posix_spawn_fn real_spawnp = (posix_spawn_fn)0;
    if (!real_spawnp && dlsym) {
        real_spawnp = (posix_spawn_fn)dlsym(RTLD_NEXT, "posix_spawnp");
    }
    if (!real_spawnp) {
        return ENOSYS;
    }
    char shbuf[512], pathbuf[512];
    const char *target = rewrite_shell_path(file, shbuf, sizeof(shbuf), envp);
    if (target == file) {
        target = resolve_in_path(file, envp, pathbuf, sizeof(pathbuf));
    }

    char *new_argv[256];
    char loader_buf[512], libpath_buf[1024], preload_buf[1024];
    if (is_glibc_aarch64_elf(target)
            && build_glibc_loader_argv(target, argv, envp,
                                       loader_buf, sizeof(loader_buf),
                                       libpath_buf, sizeof(libpath_buf),
                                       preload_buf, sizeof(preload_buf),
                                       new_argv, 256)) {
        return real_spawnp(pid, new_argv[0], file_actions, attrp, new_argv, envp);
    }

    char line_buf[256], interp_buf[512];
    if (build_shebang_argv(target, argv, envp,
                           line_buf, sizeof(line_buf),
                           interp_buf, sizeof(interp_buf),
                           new_argv, 256)) {
        return real_spawnp(pid, new_argv[0], file_actions, attrp, new_argv, envp);
    }

    return real_spawnp(pid, target, file_actions, attrp, argv, envp);
}
