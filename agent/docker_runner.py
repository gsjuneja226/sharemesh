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
