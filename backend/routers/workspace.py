"""
Full-Stack Project Workspace Router
===================================
Provides isolated project directories for the Full-Stack AI Builder mode:
- Multi-file CRUD & path-traversal protection
- Stack scaffolding (FastAPI+SQLite+Tailwind, Next.js, MERN)
- Sandboxed command execution
- Live background app runner + HTTP reverse proxy (/preview) so full-stack
  apps run and render directly inside the dashboard iframe
- Zip export
"""

import io
import os
import re
import socket
import subprocess
import sys
import time
import zipfile
from typing import Dict, Optional
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel
from middleware.auth_guard import get_current_user

router = APIRouter()

WORKSPACES_ROOT = os.path.abspath(os.getenv("WORKSPACES_DIR", "./workspaces"))
IGNORE_DIRS = {"node_modules", ".git", "__pycache__", ".venv", "venv", "dist"}

# Active background dev servers: project_id -> {"proc": Popen, "port": int, "command": str}
_running_apps: Dict[str, dict] = {}


class CreateProjectRequest(BaseModel):
    name: str = "my-fullstack-app"


class WriteFileRequest(BaseModel):
    path: str
    content: str


class EditFileRequest(BaseModel):
    path: str
    target: str
    replacement: str


class RunCommandRequest(BaseModel):
    command: str
    timeout_seconds: int = 60


class ScaffoldRequest(BaseModel):
    stack: str = "fastapi-web"  # 'fastapi-web', 'nextjs', 'mern'


def _ensure_root():
    os.makedirs(WORKSPACES_ROOT, exist_ok=True)


def _safe_project_dir(project_id: str) -> str:
    if not re.match(r"^[a-zA-Z0-9_-]{1,64}$", project_id):
        raise HTTPException(status_code=400, detail="Invalid project ID")
    _ensure_root()
    pdir = os.path.abspath(os.path.join(WORKSPACES_ROOT, project_id))
    if not pdir.startswith(WORKSPACES_ROOT):
        raise HTTPException(status_code=400, detail="Invalid project path")
    if not os.path.isdir(pdir):
        raise HTTPException(status_code=404, detail="Project not found")
    return pdir


def _safe_file_path(project_dir: str, rel_path: str) -> str:
    clean = (rel_path or "").lstrip("/\\")
    if not clean:
        raise HTTPException(status_code=400, detail="File path is required")
    target = os.path.abspath(os.path.join(project_dir, clean))
    if not target.startswith(project_dir + os.sep) and target != project_dir:
        raise HTTPException(status_code=400, detail=f"Path escapes workspace: {rel_path}")
    return target


def _list_project_files(project_dir: str) -> list:
    files = []
    for root, dirs, filenames in os.walk(project_dir):
        dirs[:] = sorted(d for d in dirs if d not in IGNORE_DIRS)
        for fn in sorted(filenames):
            full = os.path.join(root, fn)
            rel = os.path.relpath(full, project_dir).replace("\\", "/")
            files.append(rel)
            if len(files) >= 300:
                return files
    return files


def _find_free_port(start: int = 9100, end: int = 9199) -> int:
    for port in range(start, end + 1):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", port)) != 0:
                return port
    raise RuntimeError("No free preview ports available")


STACK_TEMPLATES = {
    "fastapi-web": {
        "backend/main.py": '''import os
import sqlite3
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

app = FastAPI(title="Full-Stack App")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

DB_PATH = os.path.join(os.path.dirname(__file__), "app.db")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, details TEXT DEFAULT '')")
    conn.commit()
    return conn


class ItemCreate(BaseModel):
    title: str
    details: str = ""


@app.get("/api/health")
def health():
    return {"status": "ok", "stack": "fastapi-sqlite"}


@app.get("/api/items")
def list_items():
    with get_db() as conn:
        rows = conn.execute("SELECT id, title, details FROM items ORDER BY id DESC").fetchall()
        return {"items": [dict(r) for r in rows]}


@app.post("/api/items")
def create_item(body: ItemCreate):
    with get_db() as conn:
        cur = conn.execute("INSERT INTO items (title, details) VALUES (?, ?)", (body.title, body.details))
        conn.commit()
        return {"id": cur.lastrowid, "title": body.title, "details": body.details}


@app.delete("/api/items/{item_id}")
def delete_item(item_id: int):
    with get_db() as conn:
        conn.execute("DELETE FROM items WHERE id = ?", (item_id,))
        conn.commit()
        return {"deleted": item_id}


@app.get("/")
def serve_index():
    return FileResponse(os.path.join(os.path.dirname(__file__), "..", "frontend", "index.html"))
''',
        "frontend/index.html": '''<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Full-Stack App</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 min-h-screen antialiased">
  <div class="max-w-3xl mx-auto px-6 py-12">
    <header class="mb-8 flex items-center justify-between">
      <div>
        <h1 class="text-3xl font-bold tracking-tight text-white">Full-Stack Workspace App</h1>
        <p class="text-slate-400 text-sm mt-1">FastAPI + SQLite + Tailwind CSS</p>
      </div>
      <span id="status" class="px-3 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Connecting...</span>
    </header>
    <form id="item-form" class="bg-slate-900 border border-slate-800 rounded-xl p-4 mb-6 flex gap-3">
      <input id="title" required placeholder="Add a new item..." class="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3.5 py-2 text-sm text-white focus:outline-none focus:border-indigo-500" />
      <button type="submit" class="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-sm font-semibold text-white">Add</button>
    </form>
    <div id="items" class="space-y-3"></div>
  </div>
  <script>
    const apiBase = new URL('.', window.location.href).pathname.replace(/\\/$/, '');
    async function load() {
      const h = await fetch(apiBase + '/api/health').then(r => r.json());
      document.getElementById('status').textContent = 'API: ' + h.status;
      const data = await fetch(apiBase + '/api/items').then(r => r.json());
      const list = document.getElementById('items');
      list.innerHTML = data.items.map(i => `
        <div class="bg-slate-900 border border-slate-800 rounded-xl p-4 flex items-center justify-between">
          <div><div class="font-medium text-white">${i.title}</div><div class="text-xs text-slate-400">${i.details || ''}</div></div>
          <button onclick="del(${i.id})" class="text-xs text-rose-400 hover:text-rose-300">Delete</button>
        </div>
      `).join('') || '<p class="text-slate-500 text-sm text-center py-8">No items yet.</p>';
    }
    async function del(id) {
      await fetch(apiBase + '/api/items/' + id, { method: 'DELETE' });
      load();
    }
    document.getElementById('item-form').onsubmit = async (e) => {
      e.preventDefault();
      const title = document.getElementById('title').value.trim();
      if (!title) return;
      await fetch(apiBase + '/api/items', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ title }) });
      document.getElementById('title').value = '';
      load();
    };
    load();
  </script>
</body>
</html>
''',
        "requirements.txt": "fastapi\nuvicorn\npydantic\n",
    },
    "react-vite": {
        "package.json": '{\n  "name": "vite-react-app",\n  "private": true,\n  "type": "module",\n  "scripts": {\n    "dev": "vite",\n    "build": "vite build"\n  },\n  "dependencies": {\n    "react": "^18.2.0",\n    "react-dom": "^18.2.0"\n  },\n  "devDependencies": {\n    "@vitejs/plugin-react": "^4.2.1",\n    "vite": "^5.2.0"\n  }\n}\n',
        "vite.config.js": 'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\n\nexport default defineConfig({ plugins: [react()] });\n',
        "index.html": '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>React App</title>\n  <script src="https://cdn.tailwindcss.com"></script>\n</head>\n<body class="bg-slate-950 text-white">\n  <div id="root"></div>\n  <script type="module" src="/src/main.jsx"></script>\n</body>\n</html>\n',
        "src/main.jsx": "import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\nimport './index.css';\n\nReactDOM.createRoot(document.getElementById('root')).render(\n  <React.StrictMode>\n    <App />\n  </React.StrictMode>\n);\n",
        "src/index.css": "body {\n  margin: 0;\n  font-family: system-ui, -apple-system, sans-serif;\n}\n",
        "src/App.jsx": "import React, { useState } from 'react';\n\nexport default function App() {\n  const [count, setCount] = useState(0);\n  return (\n    <div className=\"min-h-screen flex flex-col items-center justify-center p-8\">\n      <h1 className=\"text-3xl font-bold mb-4\">React + Vite App</h1>\n      <button onClick={() => setCount(c => c + 1)} className=\"px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-medium\">\n        Count: {count}\n      </button>\n    </div>\n  );\n}\n",
    },
    "nextjs": {
        "package.json": '{\n  "name": "campushare-nextjs-app",\n  "private": true,\n  "scripts": {\n    "dev": "next dev",\n    "build": "next build",\n    "start": "next start"\n  },\n  "dependencies": {\n    "next": "^14.2.0",\n    "react": "^18.2.0",\n    "react-dom": "^18.2.0"\n  }\n}\n',
        "app/layout.tsx": 'export default function RootLayout({ children }: { children: React.ReactNode }) {\n  return (\n    <html lang="en">\n      <body className="bg-slate-950 text-white antialiased">{children}</body>\n    </html>\n  );\n}\n',
        "app/page.tsx": 'export default function Home() {\n  return (\n    <main className="min-h-screen flex items-center justify-center p-8">\n      <h1 className="text-4xl font-bold">Next.js App Ready</h1>\n    </main>\n  );\n}\n',
        "app/api/health/route.ts": 'import { NextResponse } from "next/server";\n\nexport async function GET() {\n  return NextResponse.json({ status: "ok" });\n}\n',
    },
    "mern": {
        "backend/package.json": '{\n  "name": "mern-backend",\n  "type": "module",\n  "scripts": { "start": "node server.js" },\n  "dependencies": {\n    "cors": "^2.8.5",\n    "express": "^4.19.2",\n    "mongoose": "^8.3.0"\n  }\n}\n',
        "backend/server.js": 'import express from "express";\nimport cors from "cors";\n\nconst app = express();\napp.use(cors());\napp.use(express.json());\n\napp.get("/api/health", (req, res) => res.json({ status: "ok", stack: "MERN" }));\n\napp.listen(5000, () => console.log("MERN API running on http://localhost:5000"));\n',
        "frontend/package.json": '{\n  "name": "mern-frontend",\n  "type": "module",\n  "scripts": { "dev": "vite", "build": "vite build" },\n  "dependencies": { "react": "^18.2.0", "react-dom": "^18.2.0" },\n  "devDependencies": { "@vitejs/plugin-react": "^4.2.1", "vite": "^5.2.0" }\n}\n',
        "frontend/index.html": '<!DOCTYPE html>\n<html><head><meta charset="UTF-8"><title>MERN App</title></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>\n',
        "frontend/src/App.jsx": 'import React from "react";\nexport default function App() {\n  return <div style={{ padding: 32, fontFamily: "sans-serif" }}><h1>MERN App Ready</h1></div>;\n}\n',
    },
}


@router.get("/projects")
def list_projects(user: dict = Depends(get_current_user)):
    _ensure_root()
    items = []
    for entry in sorted(os.listdir(WORKSPACES_ROOT)):
        full = os.path.join(WORKSPACES_ROOT, entry)
        if os.path.isdir(full):
            items.append({
                "project_id": entry,
                "file_count": len(_list_project_files(full)),
            })
    return {"projects": items}


@router.post("/projects")
def create_project(
    body: CreateProjectRequest,
    user: dict = Depends(get_current_user),
):
    _ensure_root()
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", body.name.strip().lower()).strip("-") or "app"
    project_id = slug[:48]
    pdir = os.path.join(WORKSPACES_ROOT, project_id)
    os.makedirs(pdir, exist_ok=True)
    return {
        "project_id": project_id,
        "files": _list_project_files(pdir),
    }


@router.get("/{project_id}/files")
def get_files(project_id: str, user: dict = Depends(get_current_user)):
    pdir = _safe_project_dir(project_id)
    return {"project_id": project_id, "files": _list_project_files(pdir)}


@router.get("/{project_id}/file")
def read_file(
    project_id: str,
    path: str = Query(...),
    user: dict = Depends(get_current_user),
):
    pdir = _safe_project_dir(project_id)
    target = _safe_file_path(pdir, path)
    if not os.path.isfile(target):
        raise HTTPException(status_code=404, detail=f"File not found: {path}")
    with open(target, "r", encoding="utf-8", errors="replace") as f:
        return {"path": path, "content": f.read(64000)}


@router.post("/{project_id}/file")
def write_file(
    project_id: str,
    body: WriteFileRequest,
    user: dict = Depends(get_current_user),
):
    pdir = _safe_project_dir(project_id)
    target = _safe_file_path(pdir, body.path)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, "w", encoding="utf-8") as f:
        f.write(body.content)
    return {
        "path": body.path,
        "bytes": len(body.content),
        "files": _list_project_files(pdir),
    }


@router.post("/{project_id}/edit")
def edit_file(
    project_id: str,
    body: EditFileRequest,
    user: dict = Depends(get_current_user),
):
    """Performs a surgical target -> replacement edit on an existing file."""
    pdir = _safe_project_dir(project_id)
    target = _safe_file_path(pdir, body.path)
    if not os.path.isfile(target):
        raise HTTPException(status_code=404, detail=f"File not found: {body.path}")
    with open(target, "r", encoding="utf-8", errors="replace") as f:
        content = f.read()
    if body.target not in content:
        raise HTTPException(status_code=400, detail=f"Target snippet not found in {body.path}")
    updated = content.replace(body.target, body.replacement, 1)
    with open(target, "w", encoding="utf-8") as f:
        f.write(updated)
    return {
        "path": body.path,
        "content": updated,
        "files": _list_project_files(pdir),
    }


@router.delete("/{project_id}/file")
def delete_file(
    project_id: str,
    path: str = Query(...),
    user: dict = Depends(get_current_user),
):
    pdir = _safe_project_dir(project_id)
    target = _safe_file_path(pdir, path)
    if os.path.isfile(target):
        os.remove(target)
    return {"deleted": path, "files": _list_project_files(pdir)}


@router.get("/{project_id}/search")
def search_files(
    project_id: str,
    q: str = Query(..., min_length=1),
    user: dict = Depends(get_current_user),
):
    """Searches for text across all files in the workspace."""
    pdir = _safe_project_dir(project_id)
    needle = q.lower()
    matches = []
    for rel in _list_project_files(pdir):
        full = os.path.join(pdir, rel)
        try:
            with open(full, "r", encoding="utf-8", errors="ignore") as f:
                for idx, line in enumerate(f, start=1):
                    if needle in line.lower():
                        matches.append({"path": rel, "line": idx, "text": line.strip()[:160]})
                        if len(matches) >= 80:
                            return {"matches": matches}
        except Exception:
            pass
    return {"matches": matches}


@router.post("/{project_id}/run")
def run_command(
    project_id: str,
    body: RunCommandRequest,
    user: dict = Depends(get_current_user),
):
    pdir = _safe_project_dir(project_id)
    timeout = max(5, min(int(body.timeout_seconds), 120))
    try:
        proc = subprocess.run(
            body.command,
            shell=True,
            cwd=pdir,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        return {
            "command": body.command,
            "exit_code": proc.returncode,
            "stdout": (proc.stdout or "")[-12000:],
            "stderr": (proc.stderr or "")[-12000:],
            "files": _list_project_files(pdir),
        }
    except subprocess.TimeoutExpired:
        return {
            "command": body.command,
            "exit_code": -1,
            "stdout": "",
            "stderr": f"Command timed out after {timeout}s",
            "files": _list_project_files(pdir),
        }


@router.post("/{project_id}/scaffold")
def scaffold_stack(
    project_id: str,
    body: ScaffoldRequest,
    user: dict = Depends(get_current_user),
):
    """Initializes a runnable FastAPI+SQLite, Next.js, or MERN starter structure."""
    stack = body.stack.lower().strip()
    if stack not in STACK_TEMPLATES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown stack '{stack}'. Use 'fastapi-web', 'react-vite', 'nextjs', or 'mern'.",
        )
    pdir = _safe_project_dir(project_id)
    for rel_path, content in STACK_TEMPLATES[stack].items():
        target = _safe_file_path(pdir, rel_path)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        if not os.path.exists(target):
            with open(target, "w", encoding="utf-8") as f:
                f.write(content)
    return {"project_id": project_id, "stack": stack, "files": _list_project_files(pdir)}


def _stop_running_app(project_id: str):
    info = _running_apps.pop(project_id, None)
    if info and info.get("proc"):
        proc = info["proc"]
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=3)
            except Exception:
                proc.kill()


@router.post("/{project_id}/serve")
def serve_project(project_id: str, user: dict = Depends(get_current_user)):
    """Starts the generated full-stack app in the background for live preview."""
    pdir = _safe_project_dir(project_id)
    _stop_running_app(project_id)
    port = _find_free_port()

    if os.path.isfile(os.path.join(pdir, "backend", "main.py")):
        cmd = [sys.executable, "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", str(port)]
    elif os.path.isfile(os.path.join(pdir, "main.py")):
        cmd = [sys.executable, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", str(port)]
    elif os.path.isfile(os.path.join(pdir, "package.json")):
        cmd = ["npm", "run", "dev", "--", "--port", str(port)]
    else:
        cmd = [sys.executable, "-m", "http.server", str(port)]

    proc = subprocess.Popen(
        cmd,
        cwd=pdir,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )

    ready = False
    deadline = time.time() + 12.0
    while time.time() < deadline:
        if proc.poll() is not None:
            err = (proc.stderr.read() if proc.stderr else "") or "App exited early"
            raise HTTPException(status_code=500, detail=f"Failed to start app: {err[-600:]}")
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", port)) == 0:
                ready = True
                break
        time.sleep(0.25)

    if not ready:
        proc.terminate()
        raise HTTPException(status_code=504, detail="App server timed out starting.")

    _running_apps[project_id] = {"proc": proc, "port": port, "command": " ".join(cmd)}
    return {
        "project_id": project_id,
        "status": "running",
        "port": port,
        "preview_path": f"/workspace/{project_id}/preview/",
    }


@router.post("/{project_id}/stop")
def stop_served_project(project_id: str, user: dict = Depends(get_current_user)):
    _stop_running_app(project_id)
    return {"project_id": project_id, "status": "stopped"}


@router.api_route("/{project_id}/preview/{subpath:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
async def preview_proxy(project_id: str, subpath: str, request: Request):
    """Proxies HTTP requests to the live running full-stack app in the workspace."""
    info = _running_apps.get(project_id)
    if not info or info["proc"].poll() is not None:
        raise HTTPException(status_code=404, detail="App is not running. Click Run App first.")

    port = info["port"]
    target_url = f"http://127.0.0.1:{port}/{subpath}"
    if request.url.query:
        target_url += f"?{request.url.query}"

    body = await request.body()
    headers = {k: v for k, v in request.headers.items() if k.lower() not in ("host", "content-length")}
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.request(request.method, target_url, content=body, headers=headers)
        excluded = {"content-encoding", "transfer-encoding", "content-length", "connection"}
        resp_headers = {k: v for k, v in resp.headers.items() if k.lower() not in excluded}
        return Response(content=resp.content, status_code=resp.status_code, headers=resp_headers)


@router.get("/{project_id}/download")
def download_project(project_id: str, user: dict = Depends(get_current_user)):
    pdir = _safe_project_dir(project_id)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel in _list_project_files(pdir):
            zf.write(os.path.join(pdir, rel), arcname=rel)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{project_id}.zip"'},
    )
