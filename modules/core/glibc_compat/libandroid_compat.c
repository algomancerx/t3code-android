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

static const char *rewrite_shell_path(const char *path, char *buf, unsigned long cap) {
    if (!path) {
        return path;
    }
    if (compat_streq(path, "/bin/sh")) {
        return "/system/bin/sh";
    }
    if (compat_streq(path, "/bin/bash")) {
        const char *home = compat_getenv_home();
        const char *suffix = "/runtime/bin/bash";
        if (home && home[0] != '\0') {
            unsigned long hlen = compat_strlen(home);
            unsigned long slen = compat_strlen(suffix);
            while (hlen > 1 && home[hlen - 1] == '/') {
                hlen--;
            }
            if (hlen + slen + 1 <= cap) {
                for (unsigned long i = 0; i < hlen; i++) {
                    buf[i] = home[i];
                }
                for (unsigned long i = 0; i < slen; i++) {
                    buf[hlen + i] = suffix[i];
                }
                buf[hlen + slen] = '\0';
                if (sc4(SYS_faccessat, (long)AT_FDCWD, (long)buf, X_OK, 0) == 0) {
                    return buf;
                }
            }
        }
        return "/system/bin/sh";
    }
    return path;
}

int execve(const char *pathname, char *const argv[], char *const envp[]) {
    char shbuf[512];
    const char *target = rewrite_shell_path(pathname, shbuf, sizeof(shbuf));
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
    const char *target = rewrite_shell_path(path, shbuf, sizeof(shbuf));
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
    char shbuf[512];
    const char *target = rewrite_shell_path(file, shbuf, sizeof(shbuf));
    return real_spawnp(pid, target, file_actions, attrp, argv, envp);
}
