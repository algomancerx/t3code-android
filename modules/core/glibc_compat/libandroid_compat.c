/*
 * libandroid_compat.c - Minimal glibc LD_PRELOAD shim for Android SELinux.
 *
 * Android's untrusted_app SELinux policy blocks link(2) / linkat(2) with EACCES.
 * Node/Effect (used by T3 Code) uses FileSystem.link(tmp, target) for atomic
 * file writes. When linkat() fails with EACCES/EPERM, this shim falls back to
 * copying the source file to the destination with O_CREAT | O_EXCL, preserving
 * link(2)'s EEXIST semantics and zero-dependency AArch64 syscalls.
 */

#define AT_FDCWD (-100)
#define O_RDONLY 0
#define O_WRONLY 1
#define O_CREAT 0100
#define O_EXCL 0200

#define SYS_linkat 37
#define SYS_openat 56
#define SYS_close 57
#define SYS_read 63
#define SYS_write 64

#define EPERM 1
#define EACCES 13

extern int *__errno_location(void) __attribute__((weak));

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
