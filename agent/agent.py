"""
CampuShare Node Agent
=====================
This script runs on the worker node (student laptop). It registers the node 
with the central scheduler, listens for incoming computing jobs via Redis, 
executes them in sandboxed Docker containers, and ships results back.

Main components:
- Registration: Connects to the scheduler to identify this node.
- Heartbeat: Periodic status updates (CPU/RAM) sent to the scheduler.
- Job Loop: Wait for jobs in a Redis queue and execute them.
"""

import os
import json
import time
import socket
import psutil
import requests
import redis as redis_lib
from config import (
    SCHEDULER_URL, NODE_ID, NODE_TOKEN, USER_TOKEN,
    REDIS_URL, save_to_env
)
from docker_runner import run_job, run_llm_service
from result_collector import ship_result
BEACON_PORT = 35353


def discover_master_on_lan(timeout=2.5) -> dict | None:
    """Listens on UDP port 35353 for Master broadcast beacons on the local Wi-Fi."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("", BEACON_PORT))
        sock.settimeout(timeout)
        start = time.time()
        while time.time() - start < timeout:
            try:
                data, _ = sock.recvfrom(2048)
                payload = json.loads(data.decode("utf-8"))
                if payload.get("service") == "campushare-master":
                    return payload
            except socket.timeout:
                break
            except Exception:
                pass
    except Exception:
        pass
    finally:
        sock.close()
    return None


def ensure_master_url(current_url: str) -> str:
    """Verifies reachability of the current scheduler URL, auto-discovering if needed."""
    try:
        r = requests.get(f"{current_url}/health", timeout=2)
        if r.status_code == 200:
            return current_url
    except Exception:
        pass

    print(f"[agent] Master at {current_url} unreachable. Scanning Wi-Fi for Master...")
    beacon = discover_master_on_lan(timeout=3.0)
    if beacon and beacon.get("scheduler_url"):
        new_url = beacon["scheduler_url"]
        new_redis = beacon.get("redis_url", "")
        print(f"[agent] Auto-detected Master on Wi-Fi: {new_url}")
        save_to_env("SCHEDULER_URL", new_url)
        if new_redis:
            save_to_env("REDIS_URL", new_redis)
        return new_url

    return current_url


def get_local_ip(target_url: str = "") -> str:
    """Best-effort detection of this machine's LAN IP address."""
    try:
        from urllib.parse import urlparse
        host = urlparse(target_url).hostname or "8.8.8.8"
        port = urlparse(target_url).port or 80
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect((host, port))
            return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"


def register() -> tuple:
    """
    Registers this compute node with the central scheduler.
    
    Detects hardware capabilities (CPU, RAM, GPU) and sends them to the
    scheduler's registration endpoint. Receives a unique NODE_ID and 
    NODE_TOKEN which are then persisted to the environment.
    
    Returns:
        tuple: (node_id, node_token)
    """
    gpu = detect_gpu()
    print(f"[agent] Registering node with scheduler at {SCHEDULER_URL}...")
    resp = requests.post(
        f"{SCHEDULER_URL}/nodes/register",
        json={
            "hostname": socket.gethostname(),
            "total_cpu": psutil.cpu_count(logical=False) or 1,
            "total_ram_mb": psutil.virtual_memory().total // 1024 // 1024,
            "has_gpu": gpu["available"],
            "gpu_model": gpu.get("model"),
            "gpu_vram_mb": gpu.get("vram_mb")
        },
        headers={"Authorization": f"Bearer {USER_TOKEN}"},
        timeout=60
    )
    if resp.status_code != 200:
        raise RuntimeError(f"Registration failed: {resp.status_code} {resp.text}")

    data = resp.json()
    node_id = data["node_id"]
    node_token = data["node_token"]
    
    # Persist registration info to .env for future restarts
    save_to_env("NODE_ID", node_id)
    save_to_env("NODE_TOKEN", node_token)
    
    print(f"[agent] Registered. Node ID: {node_id}")
    return node_id, node_token


def main():
    """
    Main entry point for the agent daemon.
    
    Initializes the agent, handles registration if needed, starts the
    heartbeat thread, and enters the main job-polling loop.
    """
    scheduler_url = ensure_master_url(SCHEDULER_URL)
    node_id = NODE_ID
    node_token = NODE_TOKEN

    if not node_id or not node_token:
        if not USER_TOKEN:
            print("[agent] ERROR: USER_TOKEN not set. Cannot register.")
            print("[agent] Set USER_TOKEN in .env and restart.")
            return
        node_id, node_token = register()

    print(f"[agent] Running. Node: {node_id}")
    print(f"[agent] Scheduler: {scheduler_url}")
    print(f"[agent] Waiting for jobs on node:{node_id}:queue ...")

    import ssl as _ssl
    redis_kwargs = {"decode_responses": True}
    if REDIS_URL.startswith("rediss://"):
        redis_kwargs["ssl_cert_reqs"] = _ssl.CERT_NONE
    r = redis_lib.from_url(REDIS_URL, **redis_kwargs)

    # Start idle heartbeat loop in background
    import threading
    gpu = detect_gpu()
    local_ip = get_local_ip(scheduler_url)
    def idle_heartbeat():
        warned_auth = False
        while True:
            try:
                resp = requests.post(
                    f"{scheduler_url}/nodes/heartbeat",
                    json={
                        "node_id": node_id,
                        "job_id": None,
                        "cpu_used_pct": psutil.cpu_percent(interval=1),
                        "ram_used_mb": psutil.virtual_memory().used // 1024 // 1024,
                        "status": "idle",
                        "has_gpu": gpu.get("available", False),
                        "gpu_model": gpu.get("model"),
                        "gpu_vram_mb": gpu.get("vram_mb"),
                        "ip_address": local_ip
                    },
                    headers={"Authorization": f"Bearer {node_token}"},
                    timeout=5
                )
                if resp.status_code in (401, 404) and not warned_auth:
                    print(f"[agent] WARNING: Heartbeat rejected ({resp.status_code}). "
                          f"NODE_ID/NODE_TOKEN in agent/.env may be from an old DB — clear them and restart worker.")
                    warned_auth = True
            except Exception as e:
                if not warned_auth:
                    print(f"[agent] Heartbeat error to {scheduler_url}: {e}")
                    warned_auth = True
            time.sleep(3)   # every 3s — must be < HEARTBEAT_TTL_SECONDS

    hb_thread = threading.Thread(target=idle_heartbeat, daemon=True)
    hb_thread.start()

    while True:
        try:
            # Blocking pop from the Redis queue specific to this node
            result = r.blpop(f"node:{node_id}:queue", timeout=300)
            if not result:
                continue

            _, raw = result
            job = json.loads(raw)
            job_id = job["id"]
            chunk = job.get("chunk_index", 0)
            print(f"\n[agent] Job received: {job_id} (chunk {chunk})")

            try:
                if job.get("job_type") in ("llm_rpc_worker", "llm_head"):
                    run_llm_service(job, node_id, node_token, local_ip)
                else:
                    # Execute the job using the Docker runner
                    exit_code, container, volume_name = run_job(job, node_id, node_token)
                    print(f"[agent] Job {job_id} finished with exit code {exit_code}")
                    
                    # Upload logs and results to the scheduler
                    ship_result(job, exit_code, container, volume_name, node_token)
            except Exception as e:
                print(f"[agent] Job {job_id} error: {e}")
                # Notify scheduler of job failure
                try:
                    requests.post(
                        f"{SCHEDULER_URL}/jobs/{job_id}/failed",
                        json={"error_logs": str(e), "chunk_index": chunk},
                        headers={"Authorization": f"Bearer {node_token}"},
                        timeout=5
                    )
                except Exception:
                    pass

        except KeyboardInterrupt:
            print("\n[agent] Shutting down.")
            break
        except redis_lib.exceptions.ConnectionError as e:
            masked_url = REDIS_URL.split("@")[-1] if "@" in REDIS_URL else REDIS_URL
            print(f"[agent] Redis connection lost to {masked_url}: {e}")
            print("[agent] Retrying in 5s...")
            time.sleep(5)
        except Exception as e:
            print(f"[agent] Unexpected error: {e}")
            time.sleep(5)


if __name__ == "__main__":
    main()
