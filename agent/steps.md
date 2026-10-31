Listed directory agent
Viewed agent.py:1-170
Viewed .env:1-11
Viewed requirements.txt:1-8

Here are the steps to run the **CampuShare Node Agent**:

---

## Prerequisites

- **Python 3.8+** installed
- **Docker Desktop** running (the agent runs jobs inside containers)
- **Network access** to the scheduler at `192.168.1.21:8000` and Redis at `192.168.1.21:6379`

---

## Steps

### 1. Configure `.env`

Open [`.env`](file:///d:/agent/.env) and verify/fill in the values:

```env
SCHEDULER_URL=http://192.168.1.21:8000
REDIS_URL=redis://192.168.1.21:6379/0
USER_TOKEN=<your JWT token from the scheduler dashboard>

# Leave blank on first run — agent will auto-populate after registration
NODE_ID=
NODE_TOKEN=
```

> Your `.env` already has `NODE_ID` and `NODE_TOKEN` filled in (from a previous registration), so you can skip re-registration.

---

### 2. Install Dependencies

```powershell
# From d:\agent
cd d:\agent

# Activate existing venv (if using it)
.\venv\Scripts\Activate.ps1

# Install packages
pip install -r requirements.txt
```

---

### 3. Run the Agent

```powershell
python agent.py
```

You should see output like:
```
[agent] Running. Node: 74ac8e31-...
[agent] Scheduler: http://192.168.1.21:8000
[agent] Waiting for jobs on node:74ac8e31-...:queue ...
```

---

### Alternative: Run via Docker

If you prefer containerized execution:

```powershell
# Build the image
docker build -t campushare-agent .

# Run it
docker run --env-file .env -v /var/run/docker.sock:/var/run/docker.sock campushare-agent
```

---

### Notes

- The agent **auto-registers** on first run if `NODE_ID`/`NODE_TOKEN` are blank, using your `USER_TOKEN`.
- It sends **heartbeats every 30s** to the scheduler while idle.
- Stop with `Ctrl+C`.

Viewed .env:1-11
.\venv\Scripts\python.exe agent.py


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

# Initialize Docker client from host environment
client = docker.from_env()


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
        # 1st attempt: pull as-is (works for public Docker Hub images)
        try:
            client.images.pull(image)
            pulled = True
        except Exception as e:
            err = str(e).lower()
            if "manifest" in err or "platform" in err:
                print(f"[runner] Native platform pull failed, retrying with platform='linux/amd64'...")
                client.images.pull(image, platform="linux/amd64")
                run_kwargs["platform"] = "linux/amd64"
                pulled = True
            elif "404" in err or "access denied" in err or "does not exist" in err:
                # 2nd attempt: try private registry prefix (e.g. 192.168.1.21:5000/campushare/...)
                registry_image = f"{DOCKER_REGISTRY}/{image}"
                print(f"[runner] Public pull failed, trying private registry: {registry_image}")
                try:
                    client.images.pull(registry_image)
                    # Tag it locally under the original name so run() finds it
                    img_obj = client.images.get(registry_image)
                    img_obj.tag(image)
                    pulled = True
                    print(f"[runner] Pulled from private registry and tagged as {image}")
                except Exception as e2:
                    print(f"[runner] Private registry pull also failed: {e2}")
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
        # Priority 1: explicit REQUIREMENTS env var (comma-separated) from master
        requirements = env.get("REQUIREMENTS", "").strip()

        if not requirements:
            # Priority 2: parse script imports and map to pip package names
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
