"""
Distributed LLM Cluster Schemas
===============================
Pydantic models for starting, monitoring, and stopping a persistent
RAM-pooled LLM inference cluster across connected CampuShare nodes.
"""

from pydantic import BaseModel, Field
from typing import Optional, List


class LLMClusterStartRequest(BaseModel):
    """Request payload to start a distributed LLM cluster."""
    model: str = Field(
        default="qwen2.5-coder-7b",
        description="Preset name (e.g. 'qwen2.5-coder-7b', 'qwen2.5-coder-14b', 'qwen2.5-coder-32b') or HuggingFace repo ID."
    )
    hf_file: Optional[str] = Field(
        default=None,
        description="GGUF filename inside HuggingFace repo (auto-filled for presets)."
    )
    ctx_size: int = Field(default=8192, ge=1024, le=131072)
    rpc_port: int = Field(default=50052, ge=1024, le=65535)
    server_port: int = Field(default=8080, ge=1024, le=65535)
    min_nodes: int = Field(default=1, ge=1)
    max_nodes: Optional[int] = Field(default=None, ge=1)
    image: str = Field(default="ghcr.io/ggml-org/llama.cpp:full")
    use_gpu: bool = Field(default=True, description="Offload layers to GPU if available on participating nodes.")
    cluster_mode: str = Field(
        default="pool",
        description="'pool' combines RAM across laptops via RPC; 'replicas' runs independent servers per laptop for multi-user load balancing.",
    )


class LLMWorkerReadyRequest(BaseModel):
    """Notification from a node agent that its LLM/RPC container is listening."""
    cluster_id: str
    node_id: str
    role: str  # 'rpc_worker' or 'head'
    ip_address: str
    port: int


class LLMWorkerFailedRequest(BaseModel):
    """Notification from a node agent that its LLM/RPC container exited or failed."""
    cluster_id: str
    node_id: str
    role: str
    error: str


class LLMWorkerProgressRequest(BaseModel):
    """Live boot progress update from a node agent."""
    cluster_id: str
    node_id: str
    message: str


class LLMWorkerInfo(BaseModel):
    node_id: str
    hostname: str
    role: str  # 'rpc_worker' or 'head'
    ip_address: str
    port: int
    free_ram_mb: int
    has_gpu: bool = False
    ready: bool = False


class LLMClusterStatus(BaseModel):
    cluster_id: Optional[str] = None
    status: str  # 'stopped', 'starting', 'ready', 'error'
    cluster_mode: str = "pool"
    model: Optional[str] = None
    hf_repo: Optional[str] = None
    hf_file: Optional[str] = None
    ctx_size: int = 8192
    total_pooled_ram_mb: int = 0
    head_url: Optional[str] = None
    openai_base_url: Optional[str] = None
    workers: List[LLMWorkerInfo] = []
    status_message: Optional[str] = None
    error: Optional[str] = None
