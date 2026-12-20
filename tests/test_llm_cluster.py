import os
import sys
from unittest.mock import patch

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend"))
ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from services import llm_cluster
import campushare_coder


def test_resolve_model_preset():
    spec = llm_cluster.resolve_model_spec("qwen2.5-coder-14b")
    assert spec["hf_repo"] == "Qwen/Qwen2.5-Coder-14B-Instruct-GGUF"
    assert spec["hf_file"] == "qwen2.5-coder-14b-instruct-q4_k_m.gguf"
    assert spec["min_ram_mb"] == 11500


def test_select_nodes_prefers_gpu_and_high_ram():
    nodes = [
        {"node_id": "n1", "hostname": "cpu-small", "free_ram_mb": 4096, "has_gpu": False, "current_job_id": None},
        {"node_id": "n2", "hostname": "cpu-big", "free_ram_mb": 16384, "has_gpu": False, "current_job_id": None},
        {"node_id": "n3", "hostname": "gpu-node", "free_ram_mb": 8192, "has_gpu": True, "current_job_id": None},
        {"node_id": "n4", "hostname": "busy-node", "free_ram_mb": 32768, "has_gpu": True, "current_job_id": "job-1"},
    ]
    selected = llm_cluster.select_nodes_for_cluster(nodes, min_nodes=2)
    assert [n["node_id"] for n in selected] == ["n3", "n2", "n1"]


def test_start_mark_ready_and_stop_cluster():
    llm_cluster._in_memory_state = None
    fake_nodes = [
        {"node_id": "head-1", "hostname": "laptop-a", "free_ram_mb": 8192, "total_cpu": 8, "has_gpu": False, "current_job_id": None},
        {"node_id": "work-2", "hostname": "laptop-b", "free_ram_mb": 6144, "total_cpu": 4, "has_gpu": False, "current_job_id": None},
    ]
    dispatched = []

    with patch("services.scheduler.get_live_nodes", return_value=fake_nodes), \
         patch("services.queue.get_node_stats", side_effect=lambda nid: {"ip_address": "192.168.1.10" if nid == "head-1" else "192.168.1.11"}), \
         patch("services.queue.push_job_to_node", side_effect=lambda nid, job: dispatched.append((nid, job))), \
         patch("services.llm_cluster._save_state", side_effect=lambda s: setattr(llm_cluster, "_in_memory_state", s)), \
         patch("services.llm_cluster._load_state", side_effect=lambda: llm_cluster._in_memory_state):

        state = llm_cluster.start_cluster(model="qwen2.5-coder-14b", master_base_url="http://192.168.1.5:8000")
        assert state["status"] == "starting"
        assert state["total_pooled_ram_mb"] == 14336
        assert state["openai_base_url"] == "http://192.168.1.5:8000/llm/v1"
        assert len(dispatched) == 2

        rpc_nid, rpc_job = dispatched[0]
        head_nid, head_job = dispatched[1]
        assert rpc_nid == "work-2"
        assert rpc_job["job_type"] == "llm_rpc_worker"
        assert head_nid == "head-1"
        assert head_job["job_type"] == "llm_head"
        assert head_job["rpc_endpoints"] == ["192.168.1.11:50052"]

        cid = state["cluster_id"]
        st1 = llm_cluster.mark_worker_ready(cid, "work-2", "rpc_worker", "192.168.1.11", 50052)
        assert st1["status"] == "starting"

        st2 = llm_cluster.mark_worker_ready(cid, "head-1", "head", "192.168.1.10", 8080)
        assert st2["status"] == "ready"

        stopped = llm_cluster.stop_cluster()
        assert stopped["status"] == "stopped"


def test_coder_safe_path_blocks_escape(tmp_path):
    assert campushare_coder._safe_path(str(tmp_path), "foo.py").endswith("foo.py")
    try:
        campushare_coder._safe_path(str(tmp_path), "../../etc/passwd")
        assert False, "Expected ValueError for path escape"
    except ValueError:
        pass


def test_replicas_mode_round_robin():
    llm_cluster._in_memory_state = None
    llm_cluster._rr_index = 0
    fake_nodes = [
        {"node_id": "n1", "hostname": "lap-1", "free_ram_mb": 4096, "total_cpu": 4, "has_gpu": False, "current_job_id": None},
        {"node_id": "n2", "hostname": "lap-2", "free_ram_mb": 4096, "total_cpu": 4, "has_gpu": False, "current_job_id": None},
    ]
    dispatched = []

    with patch("services.scheduler.get_live_nodes", return_value=fake_nodes), \
         patch("services.queue.get_node_stats", side_effect=lambda nid: {"ip_address": "192.168.1.21" if nid == "n1" else "192.168.1.22"}), \
         patch("services.queue.push_job_to_node", side_effect=lambda nid, job: dispatched.append((nid, job))), \
         patch("services.llm_cluster._save_state", side_effect=lambda s: setattr(llm_cluster, "_in_memory_state", s)), \
         patch("services.llm_cluster._load_state", side_effect=lambda: llm_cluster._in_memory_state):

        state = llm_cluster.start_cluster(model="qwen2.5-coder-1.5b", cluster_mode="replicas")
        assert state["cluster_mode"] == "replicas"
        assert len(dispatched) == 2
        assert all(j["job_type"] == "llm_head" and j["rpc_endpoints"] == [] for _, j in dispatched)

        cid = state["cluster_id"]
        llm_cluster.mark_worker_ready(cid, "n1", "head", "192.168.1.21", 8080)
        st = llm_cluster.mark_worker_ready(cid, "n2", "replica", "192.168.1.22", 8080)
        assert st["status"] == "ready"

        u1 = llm_cluster.pick_target_url(st)
        u2 = llm_cluster.pick_target_url(st)
        u3 = llm_cluster.pick_target_url(st)
        assert u1 == "http://192.168.1.21:8080"
        assert u2 == "http://192.168.1.22:8080"
        assert u3 == "http://192.168.1.21:8080"


def test_workspace_safe_file_and_write(tmp_path):
    from routers import workspace as ws_router
    ws_router.WORKSPACES_ROOT = str(tmp_path)
    pdir = os.path.join(str(tmp_path), "demo-app")
    os.makedirs(pdir, exist_ok=True)
    target = ws_router._safe_file_path(pdir, "backend/main.py")
    assert target.endswith(os.path.join("backend", "main.py"))
    try:
        ws_router._safe_file_path(pdir, "../../evil.txt")
        assert False, "Expected HTTPException for path escape"
    except Exception:
        pass


def test_workspace_scaffold_run_serve_and_stop(tmp_path):
    from routers import workspace as ws_router
    ws_router.WORKSPACES_ROOT = str(tmp_path)
    fake_user = {"id": "u1", "role": "submitter"}

    created = ws_router.create_project(ws_router.CreateProjectRequest(name="gym-site"), user=fake_user)
    pid = created["project_id"]
    assert pid == "gym-site"

    sc = ws_router.scaffold_stack(pid, ws_router.ScaffoldRequest(stack="fastapi-web"), user=fake_user)
    assert "backend/main.py" in sc["files"]
    assert "frontend/index.html" in sc["files"]

    run_res = ws_router.run_command(
        pid,
        ws_router.RunCommandRequest(command="python -m py_compile backend/main.py"),
        user=fake_user,
    )
    assert run_res["exit_code"] == 0

    sc_next = ws_router.scaffold_stack(pid, ws_router.ScaffoldRequest(stack="nextjs"), user=fake_user)
    assert "app/page.tsx" in sc_next["files"]

    sc_mern = ws_router.scaffold_stack(pid, ws_router.ScaffoldRequest(stack="mern"), user=fake_user)
    assert "backend/server.js" in sc_mern["files"]

    # Test generated FastAPI+SQLite app handlers & DB directly (avoids WinSock socketpair in sandbox)
    import importlib.util
    spec = importlib.util.spec_from_file_location("generated_app", os.path.join(str(tmp_path), pid, "backend", "main.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    assert mod.health()["status"] == "ok"
    created_item = mod.create_item(mod.ItemCreate(title="Bench Press", details="3x10"))
    assert created_item["title"] == "Bench Press"
    items = mod.list_items()["items"]
    assert len(items) == 1 and items[0]["title"] == "Bench Press"
    mod.delete_item(created_item["id"])
    assert mod.list_items()["items"] == []
    assert os.path.isfile(mod.serve_index().path)

    # Test surgical edit_file, search_files, and delete_file
    edited = ws_router.edit_file(
        pid,
        ws_router.EditFileRequest(
            path="backend/main.py",
            target='title="Full-Stack App"',
            replacement='title="Antigravity Gym App"',
        ),
        user=fake_user,
    )
    assert "Antigravity Gym App" in edited["content"]

    matches = ws_router.search_files(pid, q="Antigravity Gym App", user=fake_user)
    assert any(m["path"] == "backend/main.py" for m in matches["matches"])

    deleted = ws_router.delete_file(pid, path="requirements.txt", user=fake_user)
    assert "requirements.txt" not in deleted["files"]
