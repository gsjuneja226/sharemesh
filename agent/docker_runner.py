"""
Docker Runner Module
====================
Handles the lifecycle of a sandboxed computing job. 
Responsible for pulling images, creating volumes, running containers 
with resource limits, and streaming logs back to the scheduler.
"""

import os
import docker
import requests
from config import SCHEDULER_URL, DOCKER_REGISTRY
from heartbeat import HeartbeatThread

# Docker client helper (safe against offline Docker Desktop at import time)
_docker_client = None

def get_docker_client():
    global _docker_client
    if _docker_client is None:
        try:
            _docker_client = docker.from_env()
        except Exception as e:
            raise RuntimeError(f"Cannot connect to Docker Desktop: {e}. Please ensure Docker Desktop is running.")
    return _docker_client


def run_job(job: dict, node_id: str, node_token: str):
    """
    Executes a computing job within a Docker container.
    
    This function manages the entire execution process:
    1. Pulls the required Docker image.
    2. Creates a dedicated data volume for results.
    3. Configures resource limits (CPU, RAM, GPU).
    4. Streams container logs to the scheduler in real-time.
    5. Monitors job health via a dedicated heartbeat thread.
    
    Args:
        job (dict): Detailed job specification from the scheduler.
        node_id (str): ID of the current compute node.
        node_token (str): Authentication token for this node.
        
    Returns:
        tuple: (exit_code, container_object, volume_name)
    """
    client = get_docker_client()
    image = job["image"]
    job_id = job["id"]
    volume_name = f"job_{job_id}_output"
    container_name = f"campushare_{job_id}"

    print(f"[runner] Checking image {image}...")
    run_kwargs = {}
    
    # Check if image exists locally first (e.g., local builds or demo images)
    try:
        client.images.get(image)
        print(f"[runner] Found local image: {image}")
    except docker.errors.ImageNotFound:
        print(f"[runner] Image not found locally, pulling {image} from registry...")
        pulled = False
        try:
            # Attempt 1: pull from Docker Hub as-is
            client.images.pull(image)
            pulled = True
        except Exception as e:
            err = str(e).lower()
            if "manifest" in err or "platform" in err:
                # Attempt 2: retry with explicit linux/amd64 platform
                print(f"[runner] Native platform pull failed, retrying with platform='linux/amd64'...")
                client.images.pull(image, platform="linux/amd64")
                run_kwargs["platform"] = "linux/amd64"
                pulled = True
            elif "404" in err or "access denied" in err or "does not exist" in err or "not found" in err:
                # Attempt 3: try private registry (e.g. 192.168.1.21:5000/<image>)
                registry_image = f"{DOCKER_REGISTRY}/{image}"
                print(f"[runner] Docker Hub pull failed, trying private registry: {registry_image}")
                try:
                    client.images.pull(registry_image)
                    # Tag locally under the original name so container.run() resolves it
                    img_obj = client.images.get(registry_image)
                    img_obj.tag(image)
                    pulled = True
                    print(f"[runner] Pulled from private registry and tagged as {image}")
                except Exception as e2:
                    raise RuntimeError(
                        f"Could not pull image '{image}' from Docker Hub or "
                        f"private registry '{DOCKER_REGISTRY}': {e2}"
                    ) from e2
            else:
                print(f"[runner] Pull failed: {e}")
                raise

    client.volumes.create(name=volume_name)

    env = dict(job.get("env_vars") or {})
    env["CHUNK_INDEX"] = str(job.get("chunk_index") or 0)
    env["CHUNK_TOTAL"] = str(job.get("total_chunks") or 1)
    env["PYTHONUNBUFFERED"] = "1"

    device_requests = []
    if job.get("gpu"):
        device_requests = [
            docker.types.DeviceRequest(count=-1, capabilities=[["gpu"]])
        ]

    container_volumes = {volume_name: {"bind": "/job/output", "mode": "rw"}}
    container_command = None

    if env.get("SCRIPT_CONTENT"):
        import tempfile, re
        script_name = env.get("SCRIPT_NAME", "script.py")
        script_content = env["SCRIPT_CONTENT"]
        tmp_dir = tempfile.mkdtemp()
        tmp_script_file = os.path.join(tmp_dir, script_name)
        with open(tmp_script_file, "w", encoding="utf-8") as f:
            f.write(script_content)
        container_volumes[tmp_script_file] = {"bind": f"/job/{script_name}", "mode": "ro"}

        # --- Auto-detect packages to install ---
        # Priority 1: explicit REQUIREMENTS env var (comma-separated) passed by scheduler
        requirements = env.get("REQUIREMENTS", "").strip()

        if not requirements:
            # Priority 2: scan script imports and map to pip package names
            _IMPORT_TO_PKG = {
                "pandas": "pandas", "numpy": "numpy", "scipy": "scipy",
                "sklearn": "scikit-learn", "matplotlib": "matplotlib",
                "seaborn": "seaborn", "PIL": "Pillow", "cv2": "opencv-python-headless",
                "tensorflow": "tensorflow", "torch": "torch", "torchvision": "torchvision",
                "xgboost": "xgboost", "lightgbm": "lightgbm", "catboost": "catboost",
                "requests": "requests", "bs4": "beautifulsoup4", "lxml": "lxml",
                "sqlalchemy": "sqlalchemy", "psycopg2": "psycopg2-binary",
                "openpyxl": "openpyxl", "xlrd": "xlrd", "pyarrow": "pyarrow",
                "fastapi": "fastapi", "flask": "flask", "aiohttp": "aiohttp",
                "tqdm": "tqdm", "rich": "rich", "click": "click",
                "dotenv": "python-dotenv", "yaml": "pyyaml", "toml": "toml",
            }
            detected = []
            for line in script_content.splitlines():
                m = re.match(r"^\s*(?:import|from)\s+([a-zA-Z0-9_]+)", line)
                if m:
                    mod = m.group(1)
                    if mod in _IMPORT_TO_PKG:
                        pkg = _IMPORT_TO_PKG[mod]
                        if pkg not in detected:
                            detected.append(pkg)
            requirements = " ".join(detected)

        if requirements:
            pip_cmd = f"pip install --quiet {requirements} && "
            print(f"[runner] Will install packages in container: {requirements}")
        else:
            pip_cmd = ""

        container_command = [
            "sh", "-c",
            f"mkdir -p /job/output && {pip_cmd}"
            f"python -u /job/{script_name} 2>&1 | tee /job/output/stdout.log"
        ]
        print(f"[runner] Injected uploaded script: {script_name}")

    try:
        # Check if the internal network 'campus-net' exists; create if missing.
        # This provides basic isolation for the running containers.
        try:
            client.networks.get("campus-net")
        except docker.errors.NotFound:
            client.networks.create("campus-net", driver="bridge")

        # Cleanup existing container with same name if present
        try:
            client.containers.get(container_name).remove(force=True)
        except Exception:
            pass

        # Start the container with specified resource constraints
        container_args = {
            "image": image,
            "name": container_name,
            "detach": True,
            "cpu_quota": int(job.get("cpu", 1.0) * 100000),
            "cpu_period": 100000,
            "mem_limit": job.get("memory", "2g"),
            "environment": env,
            "volumes": container_volumes,
            "device_requests": device_requests,
            "network": "campus-net",
            "remove": False,
            **run_kwargs
        }
        if container_command:
            container_args["command"] = container_command

        container = client.containers.run(**container_args)
    except Exception as e:
        try:
            client.volumes.get(volume_name).remove()
        except Exception:
            pass
        raise

    hb = HeartbeatThread(job_id, node_id, node_token)
    hb.start()

    # Mark job as running
    try:
        requests.post(
            f"{SCHEDULER_URL}/jobs/{job_id}/running",
            headers={"Authorization": f"Bearer {node_token}"},
            timeout=5
        )
    except Exception:
        pass

    # Stream logs immediately line-by-line
    try:
        for log_bytes in container.logs(stream=True, follow=True):
            line_str = log_bytes.decode("utf-8", errors="replace")
            lines = [l.strip() for l in line_str.splitlines() if l.strip()]
            if lines:
                _send_logs(job_id, node_token, lines)
    except Exception as e:
        print(f"[runner] Log stream error: {e}")

    result = container.wait()
    exit_code = result.get("StatusCode", 1)

    hb.stop()
    hb.join(timeout=10)

    return exit_code, container, volume_name


def _send_logs(job_id: str, node_token: str, lines: list):
    """
    Helper function to send a batch of log lines to the scheduler.
    
    Args:
        job_id (str): ID of the job generating logs.
        node_token (str): Authentication token for this node.
        lines (list): List of log strings to transmit.
    """
    try:
        requests.post(
            f"{SCHEDULER_URL}/jobs/{job_id}/logs",
            json={"lines": lines},
            headers={"Authorization": f"Bearer {node_token}"},
            timeout=5
        )
    except Exception:
        # Logging failures are non-critical to job execution
        pass


def _wait_for_port(host: str, port: int, timeout: float = 30.0) -> bool:
    """Waits until a TCP port is accepting connections."""
    import socket
    import time
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=1.5):
                return True
        except Exception:
            time.sleep(1.0)
    return False


def run_llm_service(job: dict, node_id: str, node_token: str, local_ip: str):
    """
    Runs a persistent llama.cpp RPC worker or llama-server head container
    for distributed RAM-pooled LLM inference until the cluster is stopped.
    """
    import time
    client = get_docker_client()
    job_type = job["job_type"]
    cluster_id = job["cluster_id"]
    image = job.get("image", "ghcr.io/ggml-org/llama.cpp:full")
    container_name = f"campushare_{job['id']}"

    def _report_progress(msg: str):
        try:
            requests.post(
                f"{SCHEDULER_URL}/llm/worker/progress",
                json={"cluster_id": cluster_id, "node_id": node_id, "message": msg},
                headers={"Authorization": f"Bearer {node_token}"},
                timeout=3,
            )
        except Exception:
            pass

    try:
        client.images.get(image)
    except docker.errors.ImageNotFound:
        print(f"[llm-runner] Pulling image {image}...")
        _report_progress(f"Pulling Docker image ({image})...")
        client.images.pull(image)

    # Remove any leftover campushare_llm* containers so ports 8080/50052 are never blocked
    try:
        for old_c in client.containers.list(all=True, filters={"name": "campushare_llm"}):
            print(f"[llm-runner] Removing stale container {old_c.name}...")
            old_c.remove(force=True)
    except Exception:
        pass

    client.volumes.create(name="campushare_llm_models")
    volumes = {"campushare_llm_models": {"bind": "/models_cache", "mode": "rw"}}
    llm_env = {"LLAMA_CACHE": "/models_cache"}

    device_requests = []
    if job.get("gpu"):
        device_requests = [docker.types.DeviceRequest(count=-1, capabilities=[["gpu"]])]

    if job_type == "llm_rpc_worker":
        port = int(job.get("rpc_port", 50052))
        role = "rpc_worker"
        bin_lookup = (
            "BIN=$(command -v rpc-server || command -v llama-rpc-server || ls /app/rpc-server /app/llama-rpc-server 2>/dev/null | head -n1); "
            f"exec \"$BIN\" --host 0.0.0.0 --port {port}"
        )
        cmd = ["sh", "-c", bin_lookup]
        ports = {f"{port}/tcp": port}
    else:
        port = int(job.get("server_port", 8080))
        role = "head"
        rpc_endpoints = job.get("rpc_endpoints") or []
        for ep in rpc_endpoints:
            ep_host, ep_port = ep.rsplit(":", 1)
            print(f"[llm-runner] Waiting for RPC worker {ep}...")
            _wait_for_port(ep_host, int(ep_port), timeout=25.0)

        server_args = [
            "--host", "0.0.0.0",
            "--port", str(port),
            "--ctx-size", str(job.get("ctx_size", 8192)),
            "--hf-repo", job["hf_repo"],
            "--embedding",
        ]
        if job.get("hf_file"):
            server_args.extend(["--hf-file", job["hf_file"]])
        if rpc_endpoints:
            server_args.extend(["--rpc", ",".join(rpc_endpoints)])
        if job.get("gpu"):
            server_args.extend(["--n-gpu-layers", "99"])

        import shlex
        quoted_args = " ".join(shlex.quote(str(a)) for a in server_args)
        bin_lookup = (
            "BIN=$(command -v llama-server || ls /app/llama-server 2>/dev/null | head -n1); "
            f"exec \"$BIN\" {quoted_args}"
        )
        cmd = ["sh", "-c", bin_lookup]
        ports = {f"{port}/tcp": port}

    print(f"[llm-runner] Starting {role} container '{container_name}' on port {port}...")
    container = client.containers.run(
        image=image,
        name=container_name,
        entrypoint=[],
        command=cmd,
        detach=True,
        ports=ports,
        mem_limit=job.get("memory", "4g"),
        volumes=volumes,
        environment=llm_env,
        device_requests=device_requests,
        remove=False,
    )

    try:
        ready = False
        if role == "rpc_worker":
            ready = _wait_for_port("127.0.0.1", port, timeout=30.0)
        else:
            _report_progress(f"Downloading / loading {job.get('model', 'model')} into RAM...")
            # Wait until llama-server finishes downloading/loading the model (/health -> 200)
            deadline = time.time() + 600.0
            while time.time() < deadline:
                container.reload()
                if container.status in ("exited", "dead"):
                    print(f"[llm-runner] Head container {container_name} exited early (check RAM or logs).")
                    break
                try:
                    hr = requests.get(f"http://127.0.0.1:{port}/health", timeout=2)
                    if hr.status_code == 200:
                        ready = True
                        break
                except Exception:
                    pass
                time.sleep(2)

        if not ready:
            try:
                tail = container.logs(tail=15).decode("utf-8", errors="replace").strip()
            except Exception:
                tail = "Container failed to become ready (possible OOM or model download error)."
            try:
                requests.post(
                    f"{SCHEDULER_URL}/llm/worker/failed",
                    json={"cluster_id": cluster_id, "node_id": node_id, "role": role, "error": tail[-400:]},
                    headers={"Authorization": f"Bearer {node_token}"},
                    timeout=5,
                )
            except Exception:
                pass
            return

        requests.post(
            f"{SCHEDULER_URL}/llm/worker/ready",
            json={
                "cluster_id": cluster_id,
                "node_id": node_id,
                "role": role,
                "ip_address": local_ip,
                "port": port,
            },
            headers={"Authorization": f"Bearer {node_token}"},
            timeout=5,
        )
        print(f"[llm-runner] {role} is READY at {local_ip}:{port}")

        redis_client = None
        if role == "head":
            try:
                import json as _json
                import ssl as _ssl
                import redis as _redis_lib
                from config import REDIS_URL
                rk = {"decode_responses": True}
                if REDIS_URL.startswith("rediss://"):
                    rk["ssl_cert_reqs"] = _ssl.CERT_NONE
                redis_client = _redis_lib.from_url(REDIS_URL, **rk)
            except Exception as e:
                print(f"[llm-runner] Redis bridge init skipped: {e}")

        while True:
            container.reload()
            if container.status in ("exited", "dead"):
                print(f"[llm-runner] Container {container_name} exited.")
                try:
                    tail = container.logs(tail=15).decode("utf-8", errors="replace").strip()
                    requests.post(
                        f"{SCHEDULER_URL}/llm/worker/failed",
                        json={
                            "cluster_id": cluster_id,
                            "node_id": node_id,
                            "role": role,
                            "error": f"Container exited ({container.attrs.get('State', {}).get('ExitCode', '?')}): {tail[-300:]}",
                        },
                        headers={"Authorization": f"Bearer {node_token}"},
                        timeout=5,
                    )
                except Exception:
                    pass
                break

            # Handle any firewall-fallback chat requests relayed via Redis
            if redis_client is not None:
                try:
                    item = redis_client.blpop(f"llm:cluster:{cluster_id}:chat_requests", timeout=2)
                    if item:
                        _, raw_req = item
                        req_obj = _json.loads(raw_req)
                        req_id = req_obj["req_id"]
                        chat_payload = dict(req_obj["payload"])
                        chat_payload["stream"] = False
                        try:
                            lr = requests.post(
                                f"http://127.0.0.1:{port}/v1/chat/completions",
                                json=chat_payload,
                                timeout=240,
                            )
                            try:
                                body_out = lr.json()
                            except Exception:
                                body_out = {"detail": lr.text}
                            res_data = {"status_code": lr.status_code, "body": body_out}
                        except Exception as ce:
                            res_data = {"status_code": 502, "body": {"detail": str(ce)}}
                        redis_client.rpush(
                            f"llm:cluster:{cluster_id}:chat_response:{req_id}",
                            _json.dumps(res_data),
                        )
                        redis_client.expire(f"llm:cluster:{cluster_id}:chat_response:{req_id}", 60)
                        continue
                except Exception:
                    pass

            try:
                resp = requests.get(f"{SCHEDULER_URL}/llm/status", timeout=5)
                if resp.status_code == 200:
                    st = resp.json()
                    if st.get("status") == "stopped" or st.get("cluster_id") != cluster_id:
                        print("[llm-runner] Cluster stop signal received.")
                        break
            except Exception:
                pass
            if redis_client is None:
                time.sleep(3)
    finally:
        try:
            container.stop(timeout=5)
        except Exception:
            pass
        try:
            container.remove(force=True)
        except Exception:
            pass
        print(f"[llm-runner] Cleaned up {container_name}.")
