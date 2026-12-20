"""
Node Management & Telemetry Router
==================================
Handles the lifecycle and monitoring of distributed compute nodes.

Responsibilities:
- Registration: Onboarding new hardware into the grid and issuing long-lived tokens.
- Inventory: Reporting active, healthy hardware to the dashboard.
- Heartbeats: Receiving real-time performance telemetry and broadcasting it to users.
"""

import uuid
import time
import json
from fastapi import APIRouter, Depends, HTTPException, Request
from schemas.node import (
    NodeRegister, NodeResponse, HeartbeatPayload,
    JoinRequestCreate, JoinRequestStatus
)
from middleware.auth_guard import get_current_user, get_node_from_token
from middleware.role_check import require_role
from services.auth_service import create_node_token, create_user_token
from services.queue import (
    set_node_alive, set_node_stats, register_node_heartbeat,
    get_alive_node_ids, get_node_stats, get_redis
)
from services.scheduler import on_new_node
from services.ws_manager import ws_manager
from database import execute, fetchone, fetchone_returning
from config import settings

router = APIRouter()

# In-memory fallback registry for pending worker join requests
_pending_join_requests = {}


@router.post("/register", response_model=NodeResponse)
def register_node(
    body: NodeRegister,
    user: dict = Depends(require_role("contributor", "submitter"))
):
    """
    Registers a new physical machine in the grid.
    
    Logic:
    - Stores hardware specs (CPU/RAM/GPU) in Postgres.
    - Generates a high-persistence Node Token for the agent.
    - Triggers an immediate scheduler tick to utilize the new capacity.
    """
    node = fetchone_returning("""
        INSERT INTO nodes (user_id, hostname, total_cpu, total_ram_mb,
                           has_gpu, gpu_model, gpu_vram_mb)
        VALUES (%s,%s,%s,%s,%s,%s,%s)
        RETURNING *
    """, (
        user["id"], body.hostname, body.total_cpu, body.total_ram_mb,
        body.has_gpu, body.gpu_model, body.gpu_vram_mb
    ))
    if not node:
        raise HTTPException(status_code=500, detail="Failed to register node in database")

    node_id = str(node["id"])
    
    # Node tokens are designed for long-term headless use (1 year expiry)
    node_token = create_node_token(node_id)

    try:
        # Initialize telemetry state in Redis
        register_node_heartbeat(node_id, settings.HEARTBEAT_TTL_SECONDS, 0.0, 0)
        # Alert the scheduler to process waiting queue with new resources
        on_new_node(node_id)
    except Exception as e:
        # Redis may be misconfigured — log it but don't fail the registration
        print(f"[register_node] Redis warning (non-fatal): {e}")

    return NodeResponse(node_id=node_id, node_token=node_token)


@router.get("/available")
def get_available_nodes(user: dict = Depends(get_current_user)):
    """
    Returns a unified snapshot of active hardware.
    Merges static DB profiles with real-time Redis telemetry.
    """
    node_ids = get_alive_node_ids()
    result = []
    for nid in node_ids:
        stats = get_node_stats(nid)
        row = fetchone("SELECT * FROM nodes WHERE id=%s", (nid,))
        if row:
            cpu_used = float(stats.get("cpu_used_pct", 0))
            ram_used = int(stats.get("ram_used_mb", 0))
            
            # Construct a rich node profile for the UI
            result.append({
                "node_id": nid,
                "hostname": row["hostname"],
                "total_cpu": row["total_cpu"],
                "total_ram_mb": row["total_ram_mb"],
                "has_gpu": row["has_gpu"],
                "gpu_model": row["gpu_model"],
                # Calculate absolute free capacity (MB and %)
                "free_cpu_pct": round(max(0, 100 - cpu_used), 1),
                "free_ram_mb": max(0, row["total_ram_mb"] - ram_used),
                "current_job_id": stats.get("job_id") or None,
            })
    return result


@router.post("/heartbeat")
async def heartbeat(
    body: HeartbeatPayload,
    request: Request,
    node: dict = Depends(get_node_from_token)
):
    """
    Telemetery ingestion point for compute agents.
    
    Logic:
    1. Updates the node's 'Alive' TTL and stats in Redis.
    2. Logs the metric point in Postgres (history table).
    3. Broadcasts the raw metrics to any dashboard users watching the active Job.
    """
    node_ip = body.ip_address or (request.client.host if request.client else None)
    # 1. High-speed lookup data (Redis)
    register_node_heartbeat(str(node["id"]), settings.HEARTBEAT_TTL_SECONDS, 
                            body.cpu_used_pct, body.ram_used_mb, body.job_id,
                            ip_address=node_ip)

    # 1b. Dynamically update node hardware capabilities if newly detected
    if body.has_gpu is not None and (body.has_gpu != node.get("has_gpu") or not node.get("gpu_model")):
        execute("""
            UPDATE nodes 
            SET has_gpu = %s,
                gpu_model = COALESCE(%s, gpu_model),
                gpu_vram_mb = COALESCE(%s, gpu_vram_mb)
            WHERE id = %s
        """, (body.has_gpu, body.gpu_model, body.gpu_vram_mb, str(node["id"])))
        if body.has_gpu:
            on_new_node(str(node["id"]))

    # 2. Historical telemetry (Postgres)
    execute("""
        INSERT INTO heartbeats (node_id, job_id, cpu_used_pct, ram_used_mb, status)
        VALUES (%s,%s,%s,%s,%s)
    """, (str(node["id"]), body.job_id, body.cpu_used_pct,
          body.ram_used_mb, body.status))

    # 3. Real-time UI synchronization
    if body.job_id:
        from database import fetchone as db_fetchone
        job_row = db_fetchone("SELECT parent_id, created_at FROM jobs WHERE id=%s", (body.job_id,))
        elapsed = 0
        
        # Calculate uptime for the active task
        if job_row:
            from datetime import datetime, timezone
            now = datetime.now(timezone.utc)
            created = job_row["created_at"]
            if created.tzinfo is None:
                from datetime import timezone as tz
                created = created.replace(tzinfo=tz.utc)
            elapsed = int((now - created).total_seconds())

        msg = {
            "type": "heartbeat",
            "cpu_used_pct": body.cpu_used_pct,
            "ram_used_mb": body.ram_used_mb,
            "elapsed_seconds": elapsed,
            "node_hostname": node["hostname"],
            "status": body.status
        }
        await ws_manager.broadcast(body.job_id, msg)
        if job_row and job_row.get("parent_id"):
            await ws_manager.broadcast(str(job_row["parent_id"]), msg)

    return {"ok": True}


# ─────────────────────────────────────────────────────────────
# One-Click Worker Node Approval Flow
# ─────────────────────────────────────────────────────────────

@router.post("/join-request")
def create_join_request(body: JoinRequestCreate):
    """
    Called by a new Worker PC when launching.
    Registers a pending connection waiting for Master approval.
    """
    req_id = str(uuid.uuid4())[:8]
    data = {
        "request_id": req_id,
        "hostname": body.hostname,
        "total_cpu": body.total_cpu,
        "total_ram_mb": body.total_ram_mb,
        "has_gpu": body.has_gpu,
        "gpu_model": body.gpu_model,
        "gpu_vram_mb": body.gpu_vram_mb,
        "status": "pending",
        "created_at": time.time()
    }
    _pending_join_requests[req_id] = data

    try:
        r = get_redis()
        r.setex(f"join_req:{req_id}", 600, json.dumps(data))
        r.sadd("join_req:pending_set", req_id)
    except Exception as e:
        print(f"[create_join_request] Redis note: {e}")

    return {"request_id": req_id, "status": "pending"}


@router.get("/join-requests")
def list_join_requests():
    """
    Called periodically by Master Dashboard to show pending approval banners.
    """
    now = time.time()
    valid_requests = []

    try:
        r = get_redis()
        req_ids = r.smembers("join_req:pending_set")
        for rid in list(req_ids):
            raw = r.get(f"join_req:{rid}")
            if raw:
                item = json.loads(raw)
                if item.get("status") == "pending":
                    valid_requests.append(item)
            else:
                r.srem("join_req:pending_set", rid)
        if valid_requests:
            return valid_requests
    except Exception:
        pass

    for rid, item in list(_pending_join_requests.items()):
        if now - item.get("created_at", 0) > 600:
            _pending_join_requests.pop(rid, None)
        elif item.get("status") == "pending":
            valid_requests.append(item)

    return valid_requests


@router.get("/join-request/{request_id}/status", response_model=JoinRequestStatus)
def check_join_request_status(request_id: str):
    """
    Polled by the worker PC every 2s until Master approves or rejects.
    """
    try:
        r = get_redis()
        raw = r.get(f"join_req:{request_id}")
        if raw:
            item = json.loads(raw)
            return JoinRequestStatus(**item)
    except Exception:
        pass

    item = _pending_join_requests.get(request_id)
    if not item:
        raise HTTPException(status_code=404, detail="Join request not found or expired")
    return JoinRequestStatus(**item)


@router.post("/join-request/{request_id}/approve")
def approve_join_request(request_id: str):
    """
    Triggered when Master clicks 'Approve Node' on the dashboard.
    Automatically generates credentials and integrates the node.
    """
    item = None
    try:
        r = get_redis()
        raw = r.get(f"join_req:{request_id}")
        if raw:
            item = json.loads(raw)
    except Exception:
        pass

    if not item:
        item = _pending_join_requests.get(request_id)

    if not item:
        raise HTTPException(status_code=404, detail="Join request not found or expired")

    # 1. Create or ensure user in Postgres for this worker
    user_email = f"worker-{request_id}@campus.edu"
    user = fetchone_returning("""
        INSERT INTO users (email, role)
        VALUES (%s, 'contributor')
        ON CONFLICT (email) DO UPDATE SET role='contributor'
        RETURNING *
    """, (user_email,))
    if not user:
        user = fetchone("SELECT * FROM users WHERE role='contributor' LIMIT 1")

    user_id = str(user["id"])
    user_token = create_user_token(user_id, user["email"], "contributor")

    # 2. Register physical node in Postgres
    node = fetchone_returning("""
        INSERT INTO nodes (user_id, hostname, total_cpu, total_ram_mb,
                           has_gpu, gpu_model, gpu_vram_mb)
        VALUES (%s,%s,%s,%s,%s,%s,%s)
        RETURNING *
    """, (
        user_id, item["hostname"], item["total_cpu"], item["total_ram_mb"],
        item["has_gpu"], item.get("gpu_model"), item.get("gpu_vram_mb")
    ))
    if not node:
        raise HTTPException(status_code=500, detail="Failed to register node in database")

    node_id = str(node["id"])
    node_token = create_node_token(node_id)

    # 3. Update status to approved
    item["status"] = "approved"
    item["node_id"] = node_id
    item["node_token"] = node_token
    item["user_token"] = user_token
    _pending_join_requests[request_id] = item

    try:
        r = get_redis()
        r.setex(f"join_req:{request_id}", 600, json.dumps(item))
        r.srem("join_req:pending_set", request_id)
        register_node_heartbeat(node_id, settings.HEARTBEAT_TTL_SECONDS, 0.0, 0)
        on_new_node(node_id)
    except Exception as e:
        print(f"[approve_join_request] Redis note: {e}")

    return {"success": True, "node_id": node_id}


@router.post("/join-request/{request_id}/reject")
def reject_join_request(request_id: str):
    """
    Master declines the worker node.
    """
    item = None
    try:
        r = get_redis()
        raw = r.get(f"join_req:{request_id}")
        if raw:
            item = json.loads(raw)
    except Exception:
        pass

    if not item:
        item = _pending_join_requests.get(request_id, {})

    item["status"] = "rejected"
    _pending_join_requests[request_id] = item

    try:
        r = get_redis()
        r.setex(f"join_req:{request_id}", 600, json.dumps(item))
        r.srem("join_req:pending_set", request_id)
    except Exception:
        pass

    return {"success": True}



