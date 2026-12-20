# CampuShare Distributed AI (Token-Free Local LLM Cluster)

Run open-weight coding models (Qwen2.5-Coder, Llama, etc.) across the pooled RAM of connected CampuShare laptops — **with zero cloud API tokens** — and connect an Antigravity-like coding assistant on your laptop.

## How It Works
1. **Worker Nodes** (`llm_rpc_worker`): Secondary connected laptops run `llama.cpp` `rpc-server` in Docker, exposing their free RAM/VRAM over the campus LAN.
2. **Head Node** (`llm_head`): The highest-RAM/GPU laptop runs `llama-server` with `--rpc <worker1>,<worker2>,...`, pooling all nodes' memory into one model.
3. **OpenAI-Compatible Proxy**: The CampuShare backend exposes `/llm/v1/chat/completions` and `/llm/v1/models`, forwarding requests to the active head node.

## 1. Start the Grid & Connect Laptops
Start the CampuShare Master (`start-master.bat`) and connect 1 or more worker laptops (`start-worker.bat`).

## 2. Start the RAM-Pooled LLM Cluster
Call `POST /llm/start` (requires a logged-in user JWT token):

```bash
curl -X POST http://localhost:8000/llm/start \
  -H "Authorization: Bearer <YOUR_JWT_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"model": "qwen2.5-coder-14b", "ctx_size": 8192}'
```

Check status & pooled RAM:
```bash
curl http://localhost:8000/llm/status
```

When `"status": "ready"`, your OpenAI-compatible endpoint is live at:
`http://<MASTER_IP>:8000/llm/v1`

## 3. Use an Antigravity-Like Coding Agent on Your Laptop

### Option A: Built-in `campushare_coder.py`
```bash
python campushare_coder.py --base-url http://localhost:8000/llm/v1
```

### Option B: VS Code Extensions (Cline / Roo Code / Continue)
- **API Provider:** OpenAI Compatible
- **Base URL:** `http://localhost:8000/llm/v1` (or `http://<MASTER_IP>:8000/llm/v1`)
- **API Key:** `campushare-local` (any non-empty string)
- **Model:** `qwen2.5-coder-14b`

## 4. Stop Cluster & Free RAM
```bash
curl -X POST http://localhost:8000/llm/stop \
  -H "Authorization: Bearer <YOUR_JWT_TOKEN>"
```
