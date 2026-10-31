"""
CampuShare — Chaos Monkey & Speculative Execution Live Test
===========================================================
Run this on the MASTER laptop AFTER starting the Docker stack.

What it does:
  1. Logs in and gets an auth token
  2. Submits 38sec.py as a 4-shard job
  3. Polls job status every 2 seconds and prints a live table
  4. Prints a ★ CHAOS EVENT line whenever a shard is re-queued by chaos monkey
  5. Prints a ⚡ SPECULATIVE line whenever a clone shard is spawned
  6. Exits when the job is 100% done (or failed)

Usage:
  python test_chaos.py

Requirements:
  pip install requests
  Docker stack must be running: docker compose up -d
"""

import os
import sys
import time
import json
import requests

# ── Config ──────────────────────────────────────────────────────────────────
BASE_URL  = os.environ.get("SCHEDULER_URL", "http://localhost:8000")
EMAIL     = os.environ.get("TEST_EMAIL",    "node@campus.edu")
PASSWORD  = os.environ.get("TEST_PASSWORD", "secret")
JOB_FILE  = os.path.join(os.path.dirname(__file__), "38sec.py")
NUM_SHARDS = 4
# ────────────────────────────────────────────────────────────────────────────


def login() -> str:
    """Returns a Bearer token."""
    resp = requests.post(f"{BASE_URL}/auth/login",
                         json={"email": EMAIL, "password": PASSWORD}, timeout=10)
    if resp.status_code != 200:
        print(f"[test] ✗ Login failed ({resp.status_code}): {resp.text}")
        sys.exit(1)
    token = resp.json()["access_token"]
    print(f"[test] ✓ Logged in as {EMAIL}")
    return token


def submit_job(token: str) -> str:
    """Uploads 38sec.py and submits a 4-shard job. Returns job_id."""
    headers = {"Authorization": f"Bearer {token}"}

    with open(JOB_FILE, "rb") as f:
        files = {"file": ("38sec.py", f, "text/x-python")}
        data  = {
            "job_name":   "chaos-monkey-test",
            "num_shards": str(NUM_SHARDS),
            "total_work": "3000000",    # 3 M trajectories split across shards
            "ram_mb":     "512",
            "timeout_s":  "300",
        }
        resp = requests.post(f"{BASE_URL}/jobs/submit",
                             headers=headers, files=files, data=data, timeout=30)

    if resp.status_code not in (200, 201):
        print(f"[test] ✗ Submit failed ({resp.status_code}): {resp.text}")
        sys.exit(1)

    job_id = resp.json()["job_id"]
    print(f"[test] ✓ Job submitted  → job_id: {job_id}")
    print(f"[test]   Dashboard: {BASE_URL.replace(':8000',':3000')}/jobs/{job_id}")
    return job_id


def poll(token: str, job_id: str):
    """Polls until job is done; prints live status table."""
    headers = {"Authorization": f"Bearer {token}"}
    seen_chaos   = set()
    seen_spec    = set()
    start        = time.time()

    SHARD_STATUS_ICONS = {
        "queued":     "⏳",
        "dispatched": "🚀",
        "running":    "⚙️ ",
        "done":       "✅",
        "failed":     "❌",
    }

    print()
    print("  Monitoring shards (Ctrl+C to stop). Disconnect a worker NOW to see Chaos Monkey!")
    print("  " + "─" * 68)

    while True:
        try:
            resp = requests.get(f"{BASE_URL}/jobs/{job_id}", headers=headers, timeout=5)
        except requests.RequestException as e:
            print(f"[test] connection error: {e} — retrying...")
            time.sleep(2)
            continue

        if resp.status_code != 200:
            print(f"[test] poll error {resp.status_code}")
            time.sleep(2)
            continue

        data   = resp.json()
        shards = data.get("shards", [])
        status = data.get("status", "?")
        elapsed = time.time() - start

        # ── Print shard table ──────────────────────────────────────────
        lines = []
        for s in sorted(shards, key=lambda x: x.get("chunk_index", 0)):
            idx      = s.get("chunk_index", "?")
            st       = s.get("status", "?")
            node     = (s.get("node_id") or "—")[:12]
            reason   = s.get("queue_reason") or ""
            icon     = SHARD_STATUS_ICONS.get(st, "❓")
            tag      = " ⚡SPEC" if reason == "speculative_clone" else ""
            lines.append(f"  Shard {idx}: {icon} {st:<12} node={node}{tag}")

            # Detect chaos recovery (re-queued from running)
            shard_id = s.get("id", "")
            if st == "queued" and reason in ("chaos_monkey", "") and shard_id not in seen_chaos:
                if s.get("retry_count", 0) > 0:
                    seen_chaos.add(shard_id)
                    print(f"\n  ★ CHAOS EVENT  — Shard {idx} was re-queued! Node {node} declared DEAD.\n")

            # Detect speculative clone
            if reason == "speculative_clone" and shard_id not in seen_spec:
                seen_spec.add(shard_id)
                print(f"\n  ⚡ SPECULATIVE — Shard {idx} cloned to faster node (straggler detected)\n")

        # Clear + reprint table
        print(f"\r  Job: {job_id[:16]}…  Status: {status:<10}  Elapsed: {elapsed:6.1f}s")
        for l in lines:
            print(l)
        print("  " + "─" * 68)

        if status in ("done", "failed"):
            break

        time.sleep(2)
        # Move cursor back up (shard count + 2 header + 1 footer lines)
        up = len(lines) + 3
        sys.stdout.write(f"\033[{up}A")

    print()
    if status == "done":
        print("  🏆 JOB COMPLETE — 100% success despite any node failures!")
    else:
        print("  ✗  Job ended with status:", status)
    print(f"  Total time: {time.time() - start:.1f}s")


def main():
    print("=" * 72)
    print("  CampuShare — Chaos Monkey Live Test")
    print("=" * 72)
    print(f"  Master URL : {BASE_URL}")
    print(f"  Job file   : {JOB_FILE}")
    print(f"  Shards     : {NUM_SHARDS}")
    print()

    token  = login()
    job_id = submit_job(token)
    poll(token, job_id)


if __name__ == "__main__":
    main()

