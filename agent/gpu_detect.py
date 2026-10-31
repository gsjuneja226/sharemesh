"""
GPU Detection Utility
====================
Detects the presence and specifications of GPUs (NVIDIA, AMD, Intel Arc) on the host system.
Uses a multi-tier detection strategy:
1. Standard & full path search for nvidia-smi
2. Windows Management Instrumentation (WMI / CIM Win32_VideoController)
3. PyTorch CUDA inspection (if installed)
4. Linux /proc/driver/nvidia & lspci fallback
"""

import os
import sys
import glob
import json
import platform
import subprocess


def _detect_via_nvsmi() -> dict | None:
    """Checks for nvidia-smi in PATH and all common Windows installation locations."""
    candidates = ["nvidia-smi"]
    if platform.system() == "Windows":
        win_dir = os.environ.get("WINDIR", r"C:\Windows")
        candidates.extend([
            os.path.join(win_dir, "System32", "nvidia-smi.exe"),
            r"C:\Program Files\NVIDIA Corporation\NVSMI\nvidia-smi.exe",
        ])
        # Also scan driver store repository
        candidates.extend(glob.glob(r"C:\Windows\System32\DriverStore\FileRepository\nv*\nvidia-smi.exe"))

    for cmd in candidates:
        if cmd != "nvidia-smi" and not os.path.exists(cmd):
            continue
        try:
            out = subprocess.check_output(
                [cmd, "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
                stderr=subprocess.DEVNULL,
                timeout=5
            ).decode().strip()
            
            parts = out.split(", ")
            if len(parts) >= 2:
                name = parts[0].strip()
                vram = int(float(parts[1].strip()))
                return {"available": True, "model": name, "vram_mb": vram}
        except Exception:
            continue
    return None


def _detect_via_windows_wmi() -> dict | None:
    """Queries Windows WMI / CIM for video adapters (works for NVIDIA, AMD, Intel even without nvidia-smi)."""
    if platform.system() != "Windows":
        return None
    try:
        ps_cmd = "Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM | ConvertTo-Json"
        res = subprocess.check_output(
            ["powershell", "-NoProfile", "-Command", ps_cmd],
            stderr=subprocess.DEVNULL,
            timeout=5
        ).decode()
        if not res.strip():
            return None
        cards = json.loads(res)
        if isinstance(cards, dict):
            cards = [cards]

        # Prioritize dedicated NVIDIA GPUs first, then AMD/Intel dedicated
        keywords = ["nvidia", "geforce", "rtx", "gtx", "quadro", "tesla", "radeon", "rx ", "arc "]
        for c in cards:
            name = str(c.get("Name", "")).strip()
            ram = c.get("AdapterRAM") or 0
            name_l = name.lower()
            if any(k in name_l for k in keywords):
                vram_mb = int(ram // (1024 * 1024))
                # Many laptop OEMs report 0 or uint32 max in AdapterRAM; default to sensible minimum if 0
                if vram_mb <= 0:
                    vram_mb = 4096
                return {"available": True, "model": name, "vram_mb": vram_mb}
    except Exception:
        pass
    return None


def _detect_via_torch() -> dict | None:
    """Checks if PyTorch has CUDA available in current Python environment."""
    try:
        import torch
        if torch.cuda.is_available():
            name = torch.cuda.get_device_name(0)
            mem = torch.cuda.get_device_properties(0).total_memory // (1024 * 1024)
            return {"available": True, "model": name, "vram_mb": mem}
    except Exception:
        pass
    return None


def _detect_via_linux_proc() -> dict | None:
    """Linux fallback checking /proc/driver/nvidia or lspci."""
    if platform.system() != "Linux":
        return None
    if os.path.exists("/proc/driver/nvidia/version"):
        try:
            out = subprocess.check_output(["lspci"], stderr=subprocess.DEVNULL, timeout=5).decode()
            for line in out.splitlines():
                if "VGA" in line or "3D" in line:
                    if "NVIDIA" in line or "AMD" in line:
                        model = line.split(":")[-1].strip()
                        return {"available": True, "model": model, "vram_mb": 4096}
        except Exception:
            return {"available": True, "model": "NVIDIA GPU", "vram_mb": 4096}
    return None


def detect_gpu() -> dict:
    """
    Attempts to detect a local GPU using all available strategies in order.
    Returns:
        dict: {
            "available": bool,
            "model": str or None,
            "vram_mb": int or None
        }
    """
    # 1. nvidia-smi (most accurate for VRAM & driver status)
    gpu = _detect_via_nvsmi()
    if gpu:
        return gpu

    # 2. Windows CIM / WMI (always works on Windows even without nvidia-smi in PATH)
    gpu = _detect_via_windows_wmi()
    if gpu:
        return gpu

    # 3. PyTorch CUDA inspection
    gpu = _detect_via_torch()
    if gpu:
        return gpu

    # 4. Linux proc inspection
    gpu = _detect_via_linux_proc()
    if gpu:
        return gpu

    return {"available": False, "model": None, "vram_mb": None}
