"""
Scheduler module for Antigravity v2 daemon.
Handles cron parsing, delay/interval duration calculations, DNS resolv.conf
guarding, background conversation turn-completion notifications, and the primary
daemon ticking loop.
"""

import os
import glob
import json
import time
import threading
import urllib.request
from datetime import datetime

from .executor import (
    log,
    notify,
    load_tasks,
    save_tasks,
    execute_action_async,
    HOME,
    PID_FILE,
    TASKS_FILE,
    STOP_EVENT,
)
from .triggers import (
    check_github_repo,
    check_file_watcher,
    check_battery_condition,
    start_webhook_listener,
)

RESOLV_CONF_PATH = os.path.join(HOME, "etc", "resolv.conf")
GATEWAY_PORT_PATH = os.path.join(HOME, "logs", "gateway.port")
BRAIN_DIR = os.path.join(HOME, ".gemini", "antigravity-app", "brain")
BRAIN_GLOB = os.path.join(BRAIN_DIR, "*", ".system_generated", "logs", "transcript.jsonl")

IDLE_MAX_WAIT_SEC = 60.0
MIN_WAIT_SEC = 1.0
ACTIVE_CONVO_WAIT_SEC = 5.0
BRAIN_RESCAN_INTERVAL_SEC = 60.0
GITHUB_MAX_BACKOFF_SEC = 3600


def _post_gateway_notification(title, message, tag="agy_turn_done"):
    """Post a clickable native Android notification via agy-notify (AgyClickableNotify DEX helper)."""
    notify(title, message, tag=tag)


def _guard_resolv_conf(state):
    """Ensure NetworkConfigWriter never leaves resolv.conf without 1.1.1.1 / 8.8.8.8."""
    try:
        st = os.stat(RESOLV_CONF_PATH)
        if st.st_mtime == state.get("resolv_mtime"):
            return
        with open(RESOLV_CONF_PATH, "r", encoding="utf-8", errors="ignore") as f:
            content = f.read()
        if "1.1.1.1" not in content or "timeout:1 attempts:1" in content:
            lines = [
                l.strip() for l in content.splitlines()
                if l.strip().startswith("nameserver ") and "1.1.1.1" not in l and "8.8.8.8" not in l
            ]
            new_lines = [
                "options timeout:2 attempts:3 rotate",
                "nameserver 1.1.1.1",
                "nameserver 8.8.8.8",
            ] + lines
            tmp_path = RESOLV_CONF_PATH + ".agy_tmp"
            with open(tmp_path, "w", encoding="utf-8") as f:
                f.write("\n".join(new_lines) + "\n")
            os.replace(tmp_path, RESOLV_CONF_PATH)
            log("Restored resilient DNS fallback (1.1.1.1, 8.8.8.8) in etc/resolv.conf")
        state["resolv_mtime"] = os.stat(RESOLV_CONF_PATH).st_mtime
    except Exception:
        pass


def _read_last_jsonl_record(path):
    """Read the last JSON line of a transcript.jsonl file in O(1) seek time."""
    try:
        with open(path, "rb") as f:
            f.seek(0, os.SEEK_END)
            size = f.tell()
            if size == 0:
                return None
            read_len = min(size, 65536)
            f.seek(size - read_len)
            chunk = f.read(read_len).decode("utf-8", errors="replace")
            lines = [l.strip() for l in chunk.splitlines() if l.strip()]
            for line in reversed(lines):
                if line.startswith("{") and line.endswith("}"):
                    try:
                        return json.loads(line)
                    except Exception:
                        continue
    except Exception:
        pass
    return None


def _check_conversation_turns(state, now=None):
    """Watch active transcript.jsonl files and notify when an agent turn completes."""
    if now is None:
        now = time.time()
    mtimes = state.setdefault("transcript_mtimes", {})
    working = state.setdefault("working_convos", set())
    notified_steps = state.setdefault("notified_steps", {})
    initialized = state.get("transcript_initialized", False)

    need_glob = not initialized
    if not need_glob:
        try:
            brain_mtime = os.stat(BRAIN_DIR).st_mtime_ns
            if brain_mtime != state.get("brain_dir_mtime_ns"):
                state["brain_dir_mtime_ns"] = brain_mtime
                need_glob = True
        except OSError:
            pass
    if not need_glob and not working and (now - state.get("last_brain_glob_ts", 0)) >= BRAIN_RESCAN_INTERVAL_SEC:
        need_glob = True

    if need_glob:
        try:
            state["brain_dir_mtime_ns"] = os.stat(BRAIN_DIR).st_mtime_ns
        except OSError:
            state["brain_dir_mtime_ns"] = None
        state["last_brain_glob_ts"] = now
        paths = glob.glob(BRAIN_GLOB)
    elif working:
        paths = list(working)
    else:
        return

    for path in paths:
        try:
            mtime = os.stat(path).st_mtime
        except OSError:
            continue

        if mtimes.get(path) == mtime:
            continue
        mtimes[path] = mtime

        rec = _read_last_jsonl_record(path)
        if not rec:
            continue

        step_idx = rec.get("step_index", -1)
        step_type = rec.get("type", "")
        status = rec.get("status", "")
        tool_calls = rec.get("tool_calls") or []
        tool_names = [tc.get("name", "") for tc in tool_calls if isinstance(tc, dict)]

        if not initialized:
            notified_steps[path] = step_idx
            if step_type == "USER_INPUT" or (step_type == "PLANNER_RESPONSE" and tool_names and "ask_question" not in tool_names):
                working.add(path)
            continue

        if step_type == "USER_INPUT" or (step_type == "PLANNER_RESPONSE" and tool_names and "ask_question" not in tool_names) or step_type == "GENERIC":
            working.add(path)
        elif step_type == "PLANNER_RESPONSE" and status == "DONE":
            if "ask_question" in tool_names and notified_steps.get(path) != step_idx:
                notified_steps[path] = step_idx
                working.discard(path)
                _post_gateway_notification(
                    "Antigravity: Input Needed",
                    "The agent has a question and is waiting for your response.",
                    tag="agy_turn_done",
                )
            elif not tool_names and (path in working or notified_steps.get(path, -1) < step_idx):
                notified_steps[path] = step_idx
                working.discard(path)
                raw_text = (rec.get("content") or "").strip().replace("\n", " ")
                import re
                raw_text = re.sub(r"\[([^\]]+)\]\([^\)]+\)", r"\1", raw_text)
                raw_text = raw_text.replace("**", "").replace("__", "").replace("`", "")
                raw_text = re.sub(r"\s+", " ", raw_text).strip()
                preview = raw_text[:140] + ("..." if len(raw_text) > 140 else "")
                if not preview:
                    preview = "Agent finished working and replied in chat."
                _post_gateway_notification(
                    "Antigravity: Task Complete",
                    preview,
                    tag="agy_turn_done",
                )

    state["transcript_initialized"] = True


def read_daemon_pid():
    try:
        with open(PID_FILE, "r", encoding="utf-8") as f:
            raw = f.read().strip()
        try:
            value = json.loads(raw)
            return int(value.get("pid", 0)) if isinstance(value, dict) else int(value)
        except (ValueError, TypeError, Exception):
            return 0
    except (OSError, ValueError):
        return 0


def parse_duration(s):
    s = str(s).strip()
    if s.endswith("h"):
        return int(float(s[:-1]) * 3600)
    elif s.endswith("m"):
        return int(float(s[:-1]) * 60)
    elif s.endswith("s"):
        return int(float(s[:-1]))
    return int(s)


def _match_cron_field(val, pattern, min_val, max_val):
    pattern = pattern.strip()
    if pattern == "*":
        return True
    for part in pattern.split(","):
        part = part.strip()
        if not part:
            continue
        if "/" in part:
            subparts = part.split("/", 1)
            step = int(subparts[1])
            if subparts[0] == "*":
                if (val - min_val) % step == 0:
                    return True
            else:
                start = int(subparts[0])
                if val >= start and (val - start) % step == 0:
                    return True
        elif "-" in part:
            start, end = part.split("-", 1)
            if int(start) <= val <= int(end):
                return True
        else:
            if int(part) == val:
                return True
    return False


def matches_cron(cron_expr, dt=None):
    """
    Checks if datetime dt matches the 5-field cron:
    minute (0-59), hour (0-23), day of month (1-31), month (1-12), day of week (0-6, 0=Sun).
    """
    if dt is None:
        dt = datetime.now()
    fields = cron_expr.strip().split()
    if len(fields) != 5:
        return False
    m, h, dom, mon, dow = fields

    if not _match_cron_field(dt.minute, m, 0, 59):
        return False
    if not _match_cron_field(dt.hour, h, 0, 23):
        return False
    if not _match_cron_field(dt.day, dom, 1, 31):
        return False
    if not _match_cron_field(dt.month, mon, 1, 12):
        return False
    cron_dow = (dt.weekday() + 1) % 7
    if not _match_cron_field(cron_dow, dow, 0, 6):
        return False
    return True


def _load_tasks_cached(state):
    """Return cached tasks unless tasks.json (st_mtime_ns, st_size) changed."""
    try:
        st = os.stat(TASKS_FILE)
        sig = (st.st_mtime_ns, st.st_size)
    except OSError:
        state["tasks_sig"] = None
        state["tasks"] = []
        return state["tasks"]

    if state.get("tasks_sig") == sig:
        return state.get("tasks", [])

    tasks = load_tasks()
    state["tasks_sig"] = sig
    state["tasks"] = tasks
    return tasks


def _record_tasks_sig(state):
    try:
        st = os.stat(TASKS_FILE)
        state["tasks_sig"] = (st.st_mtime_ns, st.st_size)
    except OSError:
        state["tasks_sig"] = None


def _tick_scheduler(watcher_state, webhook_threads, now=None, now_dt=None):
    """Execute one scheduler tick and return the dynamic sleep timeout in seconds."""
    if now is None:
        now = time.time()
    if now_dt is None:
        now_dt = datetime.fromtimestamp(now)

    _guard_resolv_conf(watcher_state)
    _check_conversation_turns(watcher_state, now=now)

    tasks = _load_tasks_cached(watcher_state)
    ephemeral = watcher_state.setdefault("ephemeral", {})
    active_ids = set()
    changed = False
    min_wait = IDLE_MAX_WAIT_SEC

    for idx, task in enumerate(tasks):
        if not task.get("enabled", True):
            continue

        task_id = task.get("id") or f"idx:{idx}"
        active_ids.add(task_id)
        eph = ephemeral.setdefault(task_id, {})

        trigger = task.get("trigger", {})
        ttype = trigger.get("type", "delay")
        should_run = False

        if ttype in ("once", "delay"):
            run_at = trigger.get("run_at", 0)
            if now >= run_at and not task.get("executed", False):
                should_run = True
                task["executed"] = True
                task["enabled"] = False
                changed = True
            elif not task.get("executed", False):
                min_wait = min(min_wait, max(0.0, run_at - now))

        elif ttype == "interval":
            interval = trigger.get("interval_sec", 300)
            last_run = trigger.get("last_run", 0)
            elapsed = now - last_run
            if elapsed >= interval:
                should_run = True
                trigger["last_run"] = now
                changed = True
                min_wait = min(min_wait, interval)
            else:
                min_wait = min(min_wait, max(0.0, interval - elapsed))

        elif ttype == "cron":
            cron_expr = trigger.get("cron", "")
            last_min_ts = trigger.get("last_cron_min", 0)
            curr_min_ts = int(now // 60)
            if curr_min_ts > last_min_ts:
                if matches_cron(cron_expr, now_dt):
                    should_run = True
                    trigger["last_cron_min"] = curr_min_ts
                    changed = True
            min_wait = min(min_wait, max(MIN_WAIT_SEC, 60.0 - (now % 60.0)))

        elif ttype in ("github_pr", "github_issue"):
            endpoint = "pulls" if ttype == "github_pr" else "issues"
            last_count_key = f"last_{endpoint}_count"
            interval = trigger.get("interval_sec", 180)
            if "last_check_ts" not in eph:
                eph["last_check_ts"] = trigger.get("last_check_ts", 0)
            if last_count_key not in eph and trigger.get(last_count_key) is not None:
                eph[last_count_key] = trigger.get(last_count_key)
            failures = eph.get("failures", 0)
            effective_interval = min(GITHUB_MAX_BACKOFF_SEC, interval * (2 ** failures)) if failures > 0 else interval
            elapsed = now - eph["last_check_ts"]
            if elapsed >= effective_interval:
                sentinel = -1.0
                t_view = dict(trigger)
                t_view["last_check_ts"] = sentinel
                if eph.get(last_count_key) is not None:
                    t_view[last_count_key] = eph[last_count_key]
                fired = check_github_repo(t_view, endpoint)
                if t_view.get("last_check_ts", sentinel) != sentinel:
                    eph["failures"] = 0
                    eph["last_check_ts"] = t_view["last_check_ts"]
                    eph[last_count_key] = t_view.get(last_count_key)
                    if fired:
                        should_run = True
                        trigger[last_count_key] = eph[last_count_key]
                        trigger["last_check_ts"] = eph["last_check_ts"]
                        changed = True
                    min_wait = min(min_wait, interval)
                else:
                    failures += 1
                    eph["failures"] = failures
                    eph["last_check_ts"] = now
                    next_backoff = min(GITHUB_MAX_BACKOFF_SEC, interval * (2 ** failures))
                    min_wait = min(min_wait, next_backoff)
            else:
                min_wait = min(min_wait, max(0.0, effective_interval - elapsed))

        elif ttype == "watch_file":
            interval = trigger.get("interval_sec", 15)
            if "last_check_ts" not in eph:
                eph["last_check_ts"] = trigger.get("last_check_ts", 0)
            if "last_mtime" not in eph:
                eph["last_mtime"] = trigger.get("last_mtime", 0)
            elapsed = now - eph["last_check_ts"]
            if elapsed >= interval:
                eph["last_check_ts"] = now
                t_view = dict(trigger)
                t_view["last_mtime"] = eph["last_mtime"]
                fired = check_file_watcher(t_view)
                eph["last_mtime"] = t_view.get("last_mtime", eph["last_mtime"])
                if fired:
                    should_run = True
                    trigger["last_mtime"] = eph["last_mtime"]
                    trigger["last_check_ts"] = now
                    changed = True
                min_wait = min(min_wait, interval)
            else:
                min_wait = min(min_wait, max(0.0, interval - elapsed))

        elif ttype == "battery":
            interval = trigger.get("interval_sec", 300)
            if "last_check_ts" not in eph:
                eph["last_check_ts"] = trigger.get("last_check_ts", 0)
            elapsed = now - eph["last_check_ts"]
            if elapsed >= interval:
                eph["last_check_ts"] = now
                if check_battery_condition(trigger):
                    should_run = True
                    task["enabled"] = False
                    trigger["last_check_ts"] = now
                    changed = True
                min_wait = min(min_wait, interval)
            else:
                min_wait = min(min_wait, max(0.0, interval - elapsed))

        elif ttype == "webhook":
            port = trigger.get("port", 45199)
            if port not in webhook_threads:
                t = threading.Thread(target=start_webhook_listener, args=(port,), daemon=True)
                t.start()
                webhook_threads[port] = t

        if should_run:
            execute_action_async(dict(task))

    # Prune ephemeral state for removed/disabled tasks
    if len(ephemeral) > len(active_ids):
        for stale_id in list(ephemeral.keys()):
            if stale_id not in active_ids:
                ephemeral.pop(stale_id, None)

    if changed:
        save_tasks(tasks)
        _record_tasks_sig(watcher_state)

    if watcher_state.get("working_convos"):
        min_wait = min(min_wait, ACTIVE_CONVO_WAIT_SEC)

    return max(MIN_WAIT_SEC, min(IDLE_MAX_WAIT_SEC, min_wait))


def daemon_loop():
    """Main scheduler ticking loop."""
    log("Antigravity background micro-daemon loop started (with DNS guard & turn notifier).")
    webhook_threads = {}
    watcher_state = {}

    while not STOP_EVENT.is_set():
        sleep_sec = 5.0
        try:
            sleep_sec = _tick_scheduler(watcher_state, webhook_threads)
        except Exception as e:
            log(f"Daemon scheduler error: {e}")

        STOP_EVENT.wait(sleep_sec)
    try:
        if read_daemon_pid() == os.getpid():
            os.unlink(PID_FILE)
    except OSError:
        pass
    log("Antigravity background micro-daemon stopped.")
