"""
Distributed LLM Cluster Orchestrator
====================================
Pools RAM (and optional GPU VRAM) across connected CampuShare nodes using
llama.cpp's RPC backend (llama-rpc-server + llama-server) to serve an
OpenAI-compatible /v1 API without paid cloud tokens.
"""

import json
import uuid
import time
from typing import Optional, List, Dict, Any

MODEL_PRESETS: Dict[str, Dict[str, Any]] = {
    "qwen2.5-coder-0.5b": {
        "hf_repo": "Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF",
        "hf_file": "qwen2.5-coder-0.5b-instruct-q4_k_m.gguf",
        "min_ram_mb": 700,
        "description": "Ultra-light coder model (~0.7 GB RAM, works on almost any laptop).",
    },
    "qwen2.5-coder-1.5b": {
        "hf_repo": "Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF",
        "hf_file": "qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
        "min_ram_mb": 1400,
        "description": "Lightweight coder model (~1.4 GB RAM, fits on a single 2 GB+ free laptop).",
    },
    "qwen2.5-coder-3b": {
        "hf_repo": "Qwen/Qwen2.5-Coder-3B-Instruct-GGUF",
        "hf_file": "qwen2.5-coder-3b-instruct-q4_k_m.gguf",
        "min_ram_mb": 3200,
        "description": "Fast lightweight coder model (4-bit Q4_K_M, ~3.2 GB RAM).",
    },
    "qwen2.5-coder-7b": {
        "hf_repo": "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
        "hf_file": "qwen2.5-coder-7b-instruct-q4_k_m.gguf",
        "min_ram_mb": 6500,
        "description": "Balanced coding & tool-calling model (4-bit Q4_K_M, ~6.5 GB RAM).",
    },
    "qwen2.5-coder-14b": {
        "hf_repo": "Qwen/Qwen2.5-Coder-14B-Instruct-GGUF",
        "hf_file": "qwen2.5-coder-14b-instruct-q4_k_m.gguf",
        "min_ram_mb": 11500,
        "description": "Strong multi-file reasoning & tool calling (~11.5 GB pooled RAM).",
    },
    "qwen2.5-coder-32b": {
        "hf_repo": "Qwen/Qwen2.5-Coder-32B-Instruct-GGUF",
        "hf_file": "qwen2.5-coder-32b-instruct-q4_k_m.gguf",
        "min_ram_mb": 23000,
        "description": "Frontier-class local coder model (~23 GB pooled RAM across nodes).",
    },
}

CLUSTER_REDIS_KEY = "llm:cluster:state"
_in_memory_state: Optional[dict] = None
_rr_index: int = 0


def _save_state(state: dict) -> None:
    global _in_memory_state
    _in_memory_state = state
    try:
        from services.queue import get_redis
        r = get_redis()
        r.set(CLUSTER_REDIS_KEY, json.dumps(state))
    except Exception:
        pass


def _load_state() -> Optional[dict]:
    global _in_memory_state
    try:
        from services.queue import get_redis
        r = get_redis()
        raw = r.get(CLUSTER_REDIS_KEY)
        if raw:
            return json.loads(raw)
    except Exception:
        pass
    return _in_memory_state


def resolve_model_spec(model: str, hf_file: Optional[str] = None) -> dict:
    """Resolves a preset alias or custom HuggingFace repo into repo/file/RAM metadata."""
    key = model.strip()
    if key in MODEL_PRESETS:
        preset = MODEL_PRESETS[key]
        return {
            "model": key,
            "hf_repo": preset["hf_repo"],
            "hf_file": hf_file or preset["hf_file"],
            "min_ram_mb": preset["min_ram_mb"],
        }
    return {
        "model": key,
        "hf_repo": key,
        "hf_file": hf_file,
        "min_ram_mb": 4096,
    }


def select_nodes_for_cluster(
    nodes: List[dict],
    min_nodes: int = 1,
    max_nodes: Optional[int] = None,
    min_ram_per_node_mb: int = 768,
) -> List[dict]:
    """
    Filters idle nodes with sufficient free RAM and sorts them so the strongest
    node (GPU first, then highest free RAM) is chosen as the head node.
    """
    candidates = [
        n for n in nodes
        if not n.get("current_job_id") and n.get("free_ram_mb", 0) >= min_ram_per_node_mb
    ]
    candidates.sort(
        key=lambda n: (bool(n.get("has_gpu")), int(n.get("free_ram_mb", 0))),
        reverse=True,
    )
    if max_nodes is not None:
        candidates = candidates[:max_nodes]
    if len(candidates) < min_nodes:
        raise ValueError(
            f"Need at least {min_nodes} idle node(s) with >= {min_ram_per_node_mb} MB free RAM, "
            f"but only {len(candidates)} available."
        )
    return candidates


def get_cluster_status() -> dict:
    """Returns the current distributed LLM cluster status."""
    state = _load_state()
    if not state:
        return {
            "cluster_id": None,
            "status": "stopped",
            "cluster_mode": "pool",
            "model": None,
            "hf_repo": None,
            "hf_file": None,
            "ctx_size": 8192,
            "total_pooled_ram_mb": 0,
            "head_url": None,
            "openai_base_url": None,
            "workers": [],
            "status_message": None,
            "error": None,
        }
    return state


def start_cluster(
    model: str = "qwen2.5-coder-7b",
    hf_file: Optional[str] = None,
    ctx_size: int = 8192,
    rpc_port: int = 50052,
    server_port: int = 8080,
    min_nodes: int = 1,
    max_nodes: Optional[int] = None,
    image: str = "ghcr.io/ggml-org/llama.cpp:full",
    use_gpu: bool = True,
    master_base_url: Optional[str] = None,
    cluster_mode: str = "pool",
) -> dict:
    """
    Selects idle nodes and dispatches either:
    - 'pool': RPC workers + 1 head llama-server pooling RAM across laptops.
    - 'replicas': Independent llama-server instances per laptop for multi-user load balancing.
    """
    current = get_cluster_status()
    if current.get("status") in ("starting", "ready"):
        raise RuntimeError(
            f"LLM cluster '{current.get('cluster_id')}' is already {current.get('status')}. Stop it first."
        )

    from services.scheduler import get_live_nodes
    from services.queue import get_node_stats, push_job_to_node

    live_nodes = get_live_nodes()
    for n in live_nodes:
        stats = get_node_stats(n["node_id"])
        n["ip_address"] = stats.get("ip_address") or "127.0.0.1"

    spec = resolve_model_spec(model, hf_file)
    mode = "replicas" if cluster_mode == "replicas" else "pool"

    if mode == "replicas":
        per_node_min = max(768, int(spec["min_ram_mb"] * 0.85))
        selected = select_nodes_for_cluster(
            live_nodes,
            min_nodes=min_nodes,
            max_nodes=max_nodes,
            min_ram_per_node_mb=per_node_min,
        )
    else:
        selected = select_nodes_for_cluster(
            live_nodes,
            min_nodes=min_nodes,
            max_nodes=max_nodes,
        )

    total_pooled_ram_mb = sum(int(n.get("free_ram_mb", 0)) for n in selected)
    if mode == "pool" and total_pooled_ram_mb < int(spec["min_ram_mb"] * 0.85):
        raise ValueError(
            f"Not enough pooled RAM for '{spec['model']}': need ~{spec['min_ram_mb'] / 1024:.1f} GB, "
            f"but only {total_pooled_ram_mb / 1024:.1f} GB free across {len(selected)} laptop(s). "
            f"Connect more laptops or choose a smaller model (e.g. qwen2.5-coder-1.5b or 0.5b)."
        )
    cluster_id = str(uuid.uuid4())[:8]

    workers_state = []
    rpc_endpoints = []
    head_node = selected[0]
    head_ip = head_node.get("ip_address") or "127.0.0.1"

    if mode == "replicas":
        for idx, n in enumerate(selected):
            ip = n.get("ip_address") or "127.0.0.1"
            workers_state.append({
                "node_id": n["node_id"],
                "hostname": n.get("hostname", n["node_id"][:8]),
                "role": "head" if idx == 0 else "replica",
                "ip_address": ip,
                "port": server_port,
                "free_ram_mb": int(n.get("free_ram_mb", 0)),
                "has_gpu": bool(n.get("has_gpu", False)),
                "ready": False,
            })
        rpc_nodes = []
    else:
        rpc_nodes = selected[1:]
        for w in rpc_nodes:
            ip = w.get("ip_address") or "127.0.0.1"
            rpc_endpoints.append(f"{ip}:{rpc_port}")
            workers_state.append({
                "node_id": w["node_id"],
                "hostname": w.get("hostname", w["node_id"][:8]),
                "role": "rpc_worker",
                "ip_address": ip,
                "port": rpc_port,
                "free_ram_mb": int(w.get("free_ram_mb", 0)),
                "has_gpu": bool(w.get("has_gpu", False)),
                "ready": False,
            })

        workers_state.insert(0, {
            "node_id": head_node["node_id"],
            "hostname": head_node.get("hostname", head_node["node_id"][:8]),
            "role": "head",
            "ip_address": head_ip,
            "port": server_port,
            "free_ram_mb": int(head_node.get("free_ram_mb", 0)),
            "has_gpu": bool(head_node.get("has_gpu", False)),
            "ready": False,
        })

    openai_base_url = f"{master_base_url.rstrip('/')}/llm/v1" if master_base_url else f"http://{head_ip}:{server_port}/v1"

    state = {
        "cluster_id": cluster_id,
        "status": "starting",
        "cluster_mode": mode,
        "model": spec["model"],
        "hf_repo": spec["hf_repo"],
        "hf_file": spec["hf_file"],
        "ctx_size": ctx_size,
        "total_pooled_ram_mb": total_pooled_ram_mb,
        "head_url": f"http://{head_ip}:{server_port}",
        "openai_base_url": openai_base_url,
        "workers": workers_state,
        "status_message": "Dispatching to connected laptop(s)...",
        "error": None,
        "started_at": time.time(),
    }
    _save_state(state)

    # Use smaller :server image when running standalone llama-server (replicas or single-node)
    server_image = (
        "ghcr.io/ggml-org/llama.cpp:server"
        if ((mode == "replicas" or not rpc_nodes) and image == "ghcr.io/ggml-org/llama.cpp:full")
        else image
    )

    if mode == "replicas":
        for n in selected:
            push_job_to_node(n["node_id"], {
                "id": f"llm-{cluster_id}-rep-{n['node_id'][:6]}",
                "job_type": "llm_head",
                "cluster_id": cluster_id,
                "image": server_image,
                "model": spec["model"],
                "hf_repo": spec["hf_repo"],
                "hf_file": spec["hf_file"],
                "ctx_size": ctx_size,
                "server_port": server_port,
                "rpc_endpoints": [],
                "gpu": bool(use_gpu and n.get("has_gpu")),
                "memory": f"{max(1024, int(n.get('free_ram_mb', 2048) * 0.85))}m",
                "cpu": max(1, int(n.get("total_cpu", 2))),
            })
    else:
        # Dispatch RPC workers first
        for w in rpc_nodes:
            push_job_to_node(w["node_id"], {
                "id": f"llm-{cluster_id}-rpc-{w['node_id'][:6]}",
                "job_type": "llm_rpc_worker",
                "cluster_id": cluster_id,
                "image": image,
                "rpc_port": rpc_port,
                "gpu": bool(use_gpu and w.get("has_gpu")),
                "memory": f"{max(1024, int(w.get('free_ram_mb', 2048) * 0.85))}m",
                "cpu": max(1, int(w.get("total_cpu", 2))),
            })

        # Dispatch head llama-server
        push_job_to_node(head_node["node_id"], {
            "id": f"llm-{cluster_id}-head",
            "job_type": "llm_head",
            "cluster_id": cluster_id,
            "image": server_image,
            "model": spec["model"],
            "hf_repo": spec["hf_repo"],
            "hf_file": spec["hf_file"],
            "ctx_size": ctx_size,
            "server_port": server_port,
            "rpc_endpoints": rpc_endpoints,
            "gpu": bool(use_gpu and head_node.get("has_gpu")),
            "memory": f"{max(2048, int(head_node.get('free_ram_mb', 4096) * 0.85))}m",
            "cpu": max(1, int(head_node.get("total_cpu", 2))),
        })

    return state


def mark_worker_ready(cluster_id: str, node_id: str, role: str, ip_address: str, port: int) -> dict:
    """Marks a participating node as ready; transitions cluster to 'ready' once all nodes are up."""
    state = _load_state()
    if not state or state.get("cluster_id") != cluster_id:
        return get_cluster_status()

    for w in state.get("workers", []):
        if w["node_id"] == node_id:
            w["ready"] = True
            if ip_address:
                w["ip_address"] = ip_address
            w["port"] = port
            if role == "head":
                state["head_url"] = f"http://{ip_address}:{port}"

    if state.get("workers") and all(w.get("ready") for w in state["workers"]):
        state["status"] = "ready"
        state["status_message"] = "Cluster ready"

    _save_state(state)
    return state


def update_cluster_progress(cluster_id: str, message: str) -> dict:
    """Updates the live boot status message while the cluster is starting."""
    state = _load_state()
    if not state or state.get("cluster_id") != cluster_id:
        return get_cluster_status()
    if state.get("status") == "starting":
        state["status_message"] = message
        _save_state(state)
    return state


def mark_worker_failed(cluster_id: str, node_id: str, role: str, error: str) -> dict:
    """Marks the cluster as errored if a participating container exits unexpectedly."""
    state = _load_state()
    if not state or state.get("cluster_id") != cluster_id:
        return get_cluster_status()
    if state.get("status") == "stopped":
        return state

    state["status"] = "error"
    state["error"] = f"{role} ({node_id[:8]}) failed: {error}"
    for w in state.get("workers", []):
        if w["node_id"] == node_id:
            w["ready"] = False
    _save_state(state)
    return state


def pick_target_url(state: dict) -> Optional[str]:
    """
    Returns the target llama-server URL for inference.
    In 'replicas' mode, round-robins across all ready server nodes.
    """
    global _rr_index
    if state.get("cluster_mode") == "replicas":
        ready_urls = [
            f"http://{w['ip_address']}:{w['port']}"
            for w in state.get("workers", [])
            if w.get("ready") and w.get("ip_address")
        ]
        if ready_urls:
            url = ready_urls[_rr_index % len(ready_urls)]
            _rr_index += 1
            return url
    return state.get("head_url")


def stop_cluster() -> dict:
    """Signals all participating nodes to stop their persistent LLM containers."""
    state = _load_state()
    if not state:
        return get_cluster_status()

    state["status"] = "stopped"
    for w in state.get("workers", []):
        w["ready"] = False
    _save_state(state)
    return state
