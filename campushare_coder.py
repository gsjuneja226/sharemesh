"""
CampuShare Coder CLI
====================
A lightweight, token-free local coding agent (Antigravity-style) that runs on
your laptop and uses your CampuShare RAM-pooled LLM cluster via /llm/v1.

Usage:
    python campushare_coder.py --base-url http://localhost:8000/llm/v1
"""

import argparse
import json
import os
import subprocess
import sys
import requests


TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "list_files",
            "description": "List files and directories inside a relative path in the workspace.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Relative directory path (default '.')."}
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "Read the contents of a file in the workspace.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Relative file path to read."}
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "write_file",
            "description": "Write or overwrite a file in the workspace.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Relative file path to write."},
                    "content": {"type": "string", "description": "Full file content."},
                },
                "required": ["path", "content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_command",
            "description": "Execute a shell command in the workspace directory.",
            "parameters": {
                "type": "object",
                "properties": {
                    "command": {"type": "string", "description": "Command to execute."}
                },
                "required": ["command"],
            },
        },
    },
]


def _safe_path(workspace: str, rel_path: str) -> str:
    root = os.path.abspath(workspace)
    target = os.path.abspath(os.path.join(root, rel_path or "."))
    if not target.startswith(root):
        raise ValueError(f"Path escapes workspace: {rel_path}")
    return target


def execute_tool(name: str, args: dict, workspace: str, auto_approve: bool) -> str:
    try:
        if name == "list_files":
            target = _safe_path(workspace, args.get("path", "."))
            entries = sorted(os.listdir(target))[:200]
            return "\n".join(entries) if entries else "(empty directory)"

        if name == "read_file":
            target = _safe_path(workspace, args["path"])
            with open(target, "r", encoding="utf-8", errors="replace") as f:
                return f.read(32000)

        if name == "write_file":
            target = _safe_path(workspace, args["path"])
            if not auto_approve:
                ans = input(f"  [confirm] Write to {args['path']}? (y/N): ").strip().lower()
                if ans != "y":
                    return "Cancelled by user."
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, "w", encoding="utf-8") as f:
                f.write(args["content"])
            return f"Wrote {len(args['content'])} bytes to {args['path']}."

        if name == "run_command":
            cmd = args["command"]
            if not auto_approve:
                ans = input(f"  [confirm] Run command `{cmd}`? (y/N): ").strip().lower()
                if ans != "y":
                    return "Cancelled by user."
            proc = subprocess.run(
                cmd,
                shell=True,
                cwd=workspace,
                capture_output=True,
                text=True,
                timeout=60,
            )
            out = (proc.stdout or "") + (proc.stderr or "")
            return f"Exit code: {proc.returncode}\n{out[:12000]}"

        return f"Unknown tool: {name}"
    except Exception as e:
        return f"Tool error: {e}"


def chat_step(base_url: str, model: str, messages: list) -> dict:
    resp = requests.post(
        f"{base_url.rstrip('/')}/chat/completions",
        json={
            "model": model,
            "messages": messages,
            "tools": TOOLS,
            "temperature": 0.2,
        },
        timeout=300,
    )
    resp.raise_for_status()
    return resp.json()["choices"][0]["message"]


def main():
    parser = argparse.ArgumentParser(description="CampuShare Local AI Coding Agent")
    parser.add_argument("--base-url", default="http://localhost:8000/llm/v1", help="OpenAI-compatible endpoint URL")
    parser.add_argument("--model", default="local-model", help="Model name passed to endpoint")
    parser.add_argument("--workspace", default=".", help="Workspace directory")
    parser.add_argument("--auto", action="store_true", help="Auto-approve file writes and commands")
    args = parser.parse_args()

    workspace = os.path.abspath(args.workspace)
    print(f"CampuShare Coder | Endpoint: {args.base_url} | Workspace: {workspace}")
    print("Type your request (or 'exit' to quit).\n")

    messages = [
        {
            "role": "system",
            "content": (
                "You are a concise, accurate coding assistant running locally on the user's machine. "
                "Use the provided tools (list_files, read_file, write_file, run_command) to inspect "
                "and modify the workspace before answering."
            ),
        }
    ]

    while True:
        try:
            user_input = input("You> ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nBye.")
            break

        if not user_input:
            continue
        if user_input.lower() in ("exit", "quit"):
            break

        messages.append({"role": "user", "content": user_input})

        for _ in range(12):
            try:
                assistant_msg = chat_step(args.base_url, args.model, messages)
            except Exception as e:
                print(f"[error] Failed to reach LLM cluster: {e}")
                break

            messages.append(assistant_msg)
            tool_calls = assistant_msg.get("tool_calls") or []

            if not tool_calls:
                print(f"\nAI> {assistant_msg.get('content', '')}\n")
                break

            for tc in tool_calls:
                fn = tc["function"]["name"]
                raw_args = tc["function"].get("arguments") or "{}"
                parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                print(f"  [tool] {fn}({parsed_args})")
                result = execute_tool(fn, parsed_args, workspace, args.auto)
                messages.append({
                    "role": "tool",
                    "tool_call_id": tc["id"],
                    "content": result,
                })


if __name__ == "__main__":
    main()
