"""
Distributed LLM Cluster Router
==============================
Exposes endpoints to start/stop/inspect the RAM-pooled LLM cluster and
provides an OpenAI-compatible /v1 proxy so local coding agents (Cline,
Continue, OpenCode, Aider, or campushare_coder.py) can run without tokens.
"""

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile, File
from fastapi.responses import StreamingResponse, JSONResponse
from urllib.parse import urlparse
from schemas.llm import (
    LLMClusterStartRequest,
    LLMClusterStatus,
    LLMWorkerReadyRequest,
    LLMWorkerFailedRequest,
    LLMWorkerProgressRequest,
)
from middleware.auth_guard import get_current_user, get_node_from_token
from services.llm_cluster import (
    MODEL_PRESETS,
    get_cluster_status,
    start_cluster,
    stop_cluster,
    mark_worker_ready,
    mark_worker_failed,
    update_cluster_progress,
    pick_target_url,
)

router = APIRouter()


@router.get("/presets")
def list_presets():
    """Returns recommended open-weight GGUF coding models and their RAM requirements."""
    return {"presets": MODEL_PRESETS}


@router.get("/status", response_model=LLMClusterStatus)
def cluster_status():
    """Returns current distributed LLM cluster status and OpenAI-compatible base URL."""
    return get_cluster_status()


@router.post("/start", response_model=LLMClusterStatus)
def start_llm_cluster(
    body: LLMClusterStartRequest,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """Starts a persistent RAM-pooled LLM cluster across idle connected nodes."""
    master_base = str(request.base_url).rstrip("/")
    try:
        return start_cluster(
            model=body.model,
            hf_file=body.hf_file,
            ctx_size=body.ctx_size,
            rpc_port=body.rpc_port,
            server_port=body.server_port,
            min_nodes=body.min_nodes,
            max_nodes=body.max_nodes,
            image=body.image,
            use_gpu=body.use_gpu,
            master_base_url=master_base,
            cluster_mode=body.cluster_mode,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=409, detail=str(e))


@router.post("/stop", response_model=LLMClusterStatus)
def stop_llm_cluster(user: dict = Depends(get_current_user)):
    """Stops the active distributed LLM cluster and frees RAM on all nodes."""
    return stop_cluster()


@router.post("/worker/ready", response_model=LLMClusterStatus)
def worker_ready(
    body: LLMWorkerReadyRequest,
    node: dict = Depends(get_node_from_token),
):
    """Called by node agents once their rpc-server or llama-server container is listening."""
    return mark_worker_ready(
        cluster_id=body.cluster_id,
        node_id=body.node_id,
        role=body.role,
        ip_address=body.ip_address,
        port=body.port,
    )


@router.post("/worker/failed", response_model=LLMClusterStatus)
def worker_failed(
    body: LLMWorkerFailedRequest,
    node: dict = Depends(get_node_from_token),
):
    """Called by node agents if their llama.cpp container crashes or exits unexpectedly."""
    return mark_worker_failed(
        cluster_id=body.cluster_id,
        node_id=body.node_id,
        role=body.role,
        error=body.error,
    )


@router.post("/worker/progress", response_model=LLMClusterStatus)
def worker_progress(
    body: LLMWorkerProgressRequest,
    node: dict = Depends(get_node_from_token),
):
    """Updates live boot progress message shown in the UI while starting."""
    return update_cluster_progress(cluster_id=body.cluster_id, message=body.message)


def _candidate_head_urls(head_url: str) -> list:
    """Returns [head_url] plus a host.docker.internal fallback for Docker-on-Windows."""
    urls = [head_url.rstrip("/")]
    parsed = urlparse(head_url)
    if parsed.hostname and parsed.hostname not in ("host.docker.internal", "127.0.0.1", "localhost"):
        port = parsed.port or 8080
        fallback = f"{parsed.scheme or 'http'}://host.docker.internal:{port}"
        if fallback not in urls:
            urls.append(fallback)
    return urls


@router.get("/v1/models")
async def proxy_models():
    """OpenAI-compatible /v1/models endpoint proxied to the active head node."""
    state = get_cluster_status()
    target_base = pick_target_url(state)
    if state.get("status") != "ready" or not target_base:
        raise HTTPException(
            status_code=503,
            detail=f"LLM cluster is {state.get('status', 'stopped')}. Start it via POST /llm/start.",
        )
    last_err = None
    for base in _candidate_head_urls(target_base):
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                resp = await client.get(f"{base}/v1/models")
                return JSONResponse(status_code=resp.status_code, content=resp.json())
        except httpx.RequestError as e:
            last_err = e
    raise HTTPException(
        status_code=502,
        detail=f"Head node ({target_base}) unreachable: {last_err}. Check if port 8080 is open and llama-server is running.",
    )


@router.post("/v1/embeddings")
async def proxy_embeddings(request: Request):
    """OpenAI-compatible /v1/embeddings endpoint for Semantic Vector RAG."""
    state = get_cluster_status()
    target_base = pick_target_url(state)
    if state.get("status") != "ready" or not target_base:
        raise HTTPException(
            status_code=503,
            detail=f"LLM cluster is {state.get('status', 'stopped')}. Start it via POST /llm/start.",
        )
    payload = await request.json()
    last_err = None
    for base in _candidate_head_urls(target_base):
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=5.0)) as client:
                resp = await client.post(f"{base}/v1/embeddings", json=payload)
                try:
                    content = resp.json()
                except Exception:
                    content = {"detail": resp.text}
                return JSONResponse(status_code=resp.status_code, content=content)
        except httpx.RequestError as e:
            last_err = e
    raise HTTPException(
        status_code=502,
        detail=f"Head node ({target_base}) unreachable for embeddings: {last_err}",
    )


@router.post("/v1/chat/completions")
async def proxy_chat_completions(request: Request):
    """OpenAI-compatible /v1/chat/completions endpoint proxied to the active head node."""
    state = get_cluster_status()
    target_base = pick_target_url(state)
    if state.get("status") != "ready" or not target_base:
        raise HTTPException(
            status_code=503,
            detail=f"LLM cluster is {state.get('status', 'stopped')}. Start it via POST /llm/start.",
        )

    payload = await request.json()

    if payload.get("stream"):
        # Try direct SSE stream from target node (or host.docker.internal) first
        for base in _candidate_head_urls(target_base):
            try:
                client = httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=5.0))
                req = client.build_request("POST", f"{base}/v1/chat/completions", json=payload)
                resp = await client.send(req, stream=True)
                if resp.status_code == 200:
                    async def event_stream():
                        try:
                            async for chunk in resp.aiter_bytes():
                                yield chunk
                        finally:
                            await resp.aclose()
                            await client.aclose()

                    return StreamingResponse(event_stream(), media_type="text/event-stream")
                await resp.aclose()
                await client.aclose()
            except httpx.RequestError:
                pass

        # Fallback: relay via Redis and emit as SSE so browser streaming still works
        cluster_id = state.get("cluster_id")
        if cluster_id:
            import asyncio
            import json
            import uuid
            from services.queue import get_redis

            req_id = str(uuid.uuid4())
            req_key = f"llm:cluster:{cluster_id}:chat_requests"
            res_key = f"llm:cluster:{cluster_id}:chat_response:{req_id}"

            def _relay_via_redis():
                r = get_redis()
                r.rpush(req_key, json.dumps({"req_id": req_id, "payload": payload}))
                r.expire(req_key, 120)
                return r.blpop(res_key, timeout=180)

            relayed = await asyncio.to_thread(_relay_via_redis)
            if relayed:
                _, raw_res = relayed
                res_obj = json.loads(raw_res)
                body_out = res_obj.get("body", {})
                content_text = (
                    body_out.get("choices", [{}])[0]
                    .get("message", {})
                    .get("content", "")
                )

                async def fallback_sse():
                    chunk_obj = {"choices": [{"delta": {"content": content_text}}]}
                    yield f"data: {json.dumps(chunk_obj)}\n\n".encode("utf-8")
                    yield b"data: [DONE]\n\n"

                return StreamingResponse(fallback_sse(), media_type="text/event-stream")

        raise HTTPException(
            status_code=502,
            detail=f"Head node ({state['head_url']}) unreachable for streaming.",
        )

    last_err = None
    for base in _candidate_head_urls(target_base):
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=5.0)) as client:
                resp = await client.post(f"{base}/v1/chat/completions", json=payload)
                try:
                    content = resp.json()
                except Exception:
                    content = {"detail": resp.text}
                return JSONResponse(status_code=resp.status_code, content=content)
        except httpx.RequestError as e:
            last_err = e

    # Fallback: relay chat request through Redis if direct HTTP to head node is firewalled
    cluster_id = state.get("cluster_id")
    if cluster_id:
        import asyncio
        import json
        import uuid
        from services.queue import get_redis

        req_id = str(uuid.uuid4())
        req_key = f"llm:cluster:{cluster_id}:chat_requests"
        res_key = f"llm:cluster:{cluster_id}:chat_response:{req_id}"

        def _relay_via_redis():
            r = get_redis()
            r.rpush(req_key, json.dumps({"req_id": req_id, "payload": payload}))
            r.expire(req_key, 120)
            return r.blpop(res_key, timeout=180)

        relayed = await asyncio.to_thread(_relay_via_redis)
        if relayed:
            _, raw_res = relayed
            res_obj = json.loads(raw_res)
            return JSONResponse(status_code=res_obj["status_code"], content=res_obj["body"])

    raise HTTPException(
        status_code=502,
        detail=f"Head node ({state['head_url']}) unreachable: {last_err}. Check if port 8080 is allowed in Windows Firewall and llama-server did not run out of RAM.",
    )


def _extract_pdf_text(data: bytes) -> str:
    """Extracts text from PDF bytes using pypdf if available, else a lightweight fallback."""
    try:
        import io
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(data))
        return "\n\n".join(page.extract_text() or "" for page in reader.pages).strip()
    except Exception:
        pass

    import re
    import zlib
    chunks = []
    for match in re.finditer(rb"stream[\r\n]+(.*?)[\r\n]+endstream", data, re.DOTALL):
        raw_stream = match.group(1)
        try:
            raw_stream = zlib.decompress(raw_stream)
        except Exception:
            pass
        for txt in re.findall(rb"\(([^()]{2,})\)\s*Tj", raw_stream):
            chunks.append(txt.decode("latin-1", errors="ignore"))
    return " ".join(chunks).strip()


@router.post("/rag/extract")
async def extract_rag_document(
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    """Extracts plain text from uploaded notes, code, or PDF files for local RAG."""
    raw = await file.read()
    filename = file.filename or "document"
    if filename.lower().endswith(".pdf"):
        text = _extract_pdf_text(raw)
        if not text:
            raise HTTPException(
                status_code=400,
                detail="Could not extract text from this PDF (it may be scanned/image-only). Try .txt, .md, or code files.",
            )
    else:
        text = raw.decode("utf-8", errors="replace")

    return {"filename": filename, "text": text, "chars": len(text)}
