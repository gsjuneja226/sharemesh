"""
CampuShare Worker Desktop App
==============================
A modern, user-friendly desktop GUI for student compute nodes.
Allows non-technical users to connect to the CampuShare grid,
throttle resource usage, and monitor live status with zero command-line interaction.
"""

import os
import sys
import time
import json
import socket
import psutil
import requests
import threading
import queue
import redis as redis_lib
import customtkinter as ctk

# Ensure current folder is in path for imports
current_dir = os.path.dirname(os.path.abspath(__file__))
if current_dir not in sys.path:
    sys.path.insert(0, current_dir)

from config import save_to_env, ENV_FILE
from gpu_detect import detect_gpu
from docker_runner import run_job, run_llm_service
from result_collector import ship_result

# Theme setup: sleek dark theme with indigo accent matching CampuShare brand
ctk.set_appearance_mode("Dark")
ctk.set_default_color_theme("blue")

BEACON_PORT = 35353


def discover_master_on_lan(timeout=2.0) -> dict | None:
    """Listens on UDP port 35353 for CampuShare Master broadcast beacons on Wi-Fi."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("", BEACON_PORT))
        sock.settimeout(timeout)
        start = time.time()
        while time.time() - start < timeout:
            try:
                data, _ = sock.recvfrom(2048)
                payload = json.loads(data.decode("utf-8"))
                if payload.get("service") == "campushare-master":
                    return payload
            except socket.timeout:
                break
            except Exception:
                pass
    except Exception:
        pass
    finally:
        sock.close()
    return None


class WorkerApp(ctk.CTk):
    def __init__(self):
        super().__init__()

        self.title("CampuShare — Worker Node Daemon")
        self.geometry("780x760")
        self.minsize(720, 700)

        # Worker state
        self.is_running = False
        self.stop_event = threading.Event()
        self.worker_thread = None
        self.heartbeat_thread = None
        self.node_id = ""
        self.node_token = ""
        self.jobs_completed = 0
        self.credits_earned = 0
        self.start_time = None
        self.log_queue = queue.Queue()

        # Load initial values from .env
        self.load_env_values()

        # Detect GPU
        self.gpu_info = detect_gpu()

        # Build UI layout
        self.setup_ui()

        # Start periodic GUI updates (hardware telemetry, log draining)
        self.after(500, self.update_telemetry_loop)
        self.after(100, self.drain_log_queue)
        self.after(300, self.auto_detect_background)

    def load_env_values(self):
        """Reads configuration from agent/.env."""
        from dotenv import dotenv_values
        env_dict = dotenv_values(ENV_FILE) if os.path.exists(ENV_FILE) else {}
        self.scheduler_url = env_dict.get("SCHEDULER_URL", "http://campushare.local:8000")
        self.redis_url = env_dict.get("REDIS_URL", "redis://campushare.local:6379/0")
        self.user_token = env_dict.get("USER_TOKEN", "")

        saved_host = env_dict.get("REGISTERED_HOSTNAME", "")
        current_host = socket.gethostname()

        # If copied from another computer, clear old NODE_ID so this computer gets its own unique ID!
        if saved_host and saved_host != current_host:
            self.node_id = ""
            self.node_token = ""
        else:
            self.node_id = env_dict.get("NODE_ID", "")
            self.node_token = env_dict.get("NODE_TOKEN", "")

    def setup_ui(self):
        # Configure grid
        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(4, weight=1)

        # ── 1. Header Bar ──
        self.header_frame = ctk.CTkFrame(self, corner_radius=12, fg_color=("#1E293B", "#0F172A"))
        self.header_frame.grid(row=0, column=0, padx=20, pady=(16, 10), sticky="ew")
        self.header_frame.grid_columnconfigure(1, weight=1)

        title_box = ctk.CTkFrame(self.header_frame, fg_color="transparent")
        title_box.grid(row=0, column=0, padx=16, pady=12, sticky="w")

        self.title_label = ctk.CTkLabel(
            title_box, 
            text="⚡ CampuShare", 
            font=ctk.CTkFont(size=20, weight="bold")
        )
        self.title_label.pack(side="left")

        self.subtitle_label = ctk.CTkLabel(
            title_box, 
            text="  |  Compute Node Daemon", 
            font=ctk.CTkFont(size=14), 
            text_color="#94A3B8"
        )
        self.subtitle_label.pack(side="left")

        # Status Badge
        self.status_badge = ctk.CTkLabel(
            self.header_frame,
            text="● OFFLINE",
            font=ctk.CTkFont(size=12, weight="bold"),
            fg_color="#334155",
            text_color="#CBD5E1",
            corner_radius=8,
            padx=14,
            pady=6
        )
        self.status_badge.grid(row=0, column=1, padx=16, pady=12, sticky="e")

        # ── 2. Connection Settings Card ──
        self.conn_card = ctk.CTkFrame(self, corner_radius=12)
        self.conn_card.grid(row=1, column=0, padx=20, pady=8, sticky="ew")
        self.conn_card.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(
            self.conn_card, 
            text="Grid Master URL:", 
            font=ctk.CTkFont(size=12, weight="bold")
        ).grid(row=0, column=0, padx=(16, 8), pady=(12, 6), sticky="w")

        self.url_entry = ctk.CTkEntry(self.conn_card, placeholder_text="http://campushare.local:8000")
        self.url_entry.insert(0, self.scheduler_url)
        self.url_entry.grid(row=0, column=1, padx=(0, 8), pady=(12, 6), sticky="ew")

        btn_box = ctk.CTkFrame(self.conn_card, fg_color="transparent")
        btn_box.grid(row=0, column=2, padx=(0, 16), pady=(12, 6))

        self.auto_btn = ctk.CTkButton(
            btn_box, 
            text="⚡ Auto-Find", 
            width=90, 
            fg_color="#6366F1", 
            hover_color="#4F46E5",
            command=self.auto_detect_master
        )
        self.auto_btn.pack(side="left", padx=(0, 6))

        self.test_btn = ctk.CTkButton(
            btn_box, 
            text="Test Ping", 
            width=75, 
            command=self.test_connection
        )
        self.test_btn.pack(side="left")

        ctk.CTkLabel(
            self.conn_card, 
            text="Campus User Token:", 
            font=ctk.CTkFont(size=12, weight="bold")
        ).grid(row=1, column=0, padx=(16, 8), pady=(6, 12), sticky="w")

        self.token_entry = ctk.CTkEntry(
            self.conn_card, 
            placeholder_text="Paste your token from the dashboard (one-time setup)", 
            show="•"
        )
        self.token_entry.insert(0, self.user_token)
        self.token_entry.grid(row=1, column=1, padx=(0, 8), pady=(6, 12), sticky="ew")

        self.show_token_btn = ctk.CTkButton(
            self.conn_card, 
            text="Show", 
            width=90, 
            fg_color="#475569", 
            command=self.toggle_token_visibility
        )
        self.show_token_btn.grid(row=1, column=2, padx=(0, 16), pady=(6, 12))

        # ── 3. Primary Action Button ──
        self.action_btn = ctk.CTkButton(
            self,
            text="▶  START SHARING COMPUTE",
            font=ctk.CTkFont(size=16, weight="bold"),
            height=48,
            fg_color="#10B981",
            hover_color="#059669",
            command=self.toggle_worker
        )
        self.action_btn.grid(row=2, column=0, padx=20, pady=10, sticky="ew")

        # ── 4. Hardware Telemetry & Throttling Sliders ──
        self.telemetry_card = ctk.CTkFrame(self, corner_radius=12)
        self.telemetry_card.grid(row=3, column=0, padx=20, pady=8, sticky="ew")
        self.telemetry_card.grid_columnconfigure((0, 1), weight=1)

        # CPU Meter & Slider
        cpu_box = ctk.CTkFrame(self.telemetry_card, fg_color="transparent")
        cpu_box.grid(row=0, column=0, padx=16, pady=12, sticky="nsew")

        self.cpu_label = ctk.CTkLabel(
            cpu_box, 
            text="CPU Utilization: -- %", 
            font=ctk.CTkFont(size=12, weight="bold")
        )
        self.cpu_label.pack(anchor="w")

        self.cpu_bar = ctk.CTkProgressBar(cpu_box, progress_color="#6366F1")
        self.cpu_bar.set(0)
        self.cpu_bar.pack(fill="x", pady=(4, 8))

        self.cpu_limit_label = ctk.CTkLabel(
            cpu_box, 
            text="Max CPU Throttle Cap: 50%", 
            font=ctk.CTkFont(size=11), 
            text_color="#94A3B8"
        )
        self.cpu_limit_label.pack(anchor="w")

        self.cpu_slider = ctk.CTkSlider(
            cpu_box, 
            from_=10, 
            to=90, 
            number_of_steps=16, 
            command=self.on_cpu_slider_change
        )
        self.cpu_slider.set(50)
        self.cpu_slider.pack(fill="x", pady=2)

        # RAM Meter & Slider
        ram_box = ctk.CTkFrame(self.telemetry_card, fg_color="transparent")
        ram_box.grid(row=0, column=1, padx=16, pady=12, sticky="nsew")

        self.ram_label = ctk.CTkLabel(
            ram_box, 
            text="RAM Utilization: -- MB", 
            font=ctk.CTkFont(size=12, weight="bold")
        )
        self.ram_label.pack(anchor="w")

        self.ram_bar = ctk.CTkProgressBar(ram_box, progress_color="#3B82F6")
        self.ram_bar.set(0)
        self.ram_bar.pack(fill="x", pady=(4, 8))

        self.ram_limit_label = ctk.CTkLabel(
            ram_box, 
            text="Sandbox Memory Cap: 4 GB", 
            font=ctk.CTkFont(size=11), 
            text_color="#94A3B8"
        )
        self.ram_limit_label.pack(anchor="w")

        self.ram_slider = ctk.CTkSlider(
            ram_box, 
            from_=2, 
            to=16, 
            number_of_steps=14, 
            command=self.on_ram_slider_change
        )
        self.ram_slider.set(4)
        self.ram_slider.pack(fill="x", pady=2)

        # Bottom row: Hardware acceleration info
        meta_box = ctk.CTkFrame(self.telemetry_card, fg_color="transparent")
        meta_box.grid(row=1, column=0, columnspan=2, padx=16, pady=(0, 12), sticky="ew")

        ctk.CTkLabel(
            meta_box,
            text="⚡ Continuous Compute Mode (Runs on AC or Battery)",
            font=ctk.CTkFont(size=11),
            text_color="#94A3B8"
        ).pack(side="left")

        gpu_text = f"GPU: {self.gpu_info['model']}" if self.gpu_info["available"] else "GPU: None (CPU Only)"
        self.gpu_label = ctk.CTkLabel(
            meta_box, 
            text=gpu_text, 
            font=ctk.CTkFont(size=11), 
            text_color="#10B981" if self.gpu_info["available"] else "#94A3B8"
        )
        self.gpu_label.pack(side="right")

        # ── 5. Activity Log & Stats ──
        self.log_frame = ctk.CTkFrame(self, corner_radius=12)
        self.log_frame.grid(row=4, column=0, padx=20, pady=(6, 16), sticky="nsew")
        self.log_frame.grid_columnconfigure(0, weight=1)
        self.log_frame.grid_rowconfigure(1, weight=1)

        # Stats ribbon
        self.stats_ribbon = ctk.CTkFrame(self.log_frame, fg_color="transparent")
        self.stats_ribbon.grid(row=0, column=0, padx=12, pady=6, sticky="ew")

        self.stat_jobs = ctk.CTkLabel(
            self.stats_ribbon, 
            text="Jobs Finished: 0", 
            font=ctk.CTkFont(size=12, weight="bold"), 
            text_color="#6366F1"
        )
        self.stat_jobs.pack(side="left", padx=10)

        self.stat_credits = ctk.CTkLabel(
            self.stats_ribbon, 
            text="Power Credits: 0 pts", 
            font=ctk.CTkFont(size=12, weight="bold"), 
            text_color="#10B981"
        )
        self.stat_credits.pack(side="left", padx=10)

        self.stat_uptime = ctk.CTkLabel(
            self.stats_ribbon, 
            text="Uptime: 00:00:00", 
            font=ctk.CTkFont(size=11), 
            text_color="#94A3B8"
        )
        self.stat_uptime.pack(side="right", padx=10)

        # Log TextBox
        self.log_text = ctk.CTkTextbox(
            self.log_frame, 
            font=ctk.CTkFont(family="Consolas", size=11), 
            fg_color="#090D16"
        )
        self.log_text.grid(row=1, column=0, padx=12, pady=(0, 12), sticky="nsew")
        self.log("CampuShare Node Agent initialized. Ready to share compute.")

    # ── Helpers & Event Handlers ──

    def log(self, message: str):
        t = time.strftime("%H:%M:%S")
        self.log_queue.put(f"[{t}] {message}\n")

    def drain_log_queue(self):
        while not self.log_queue.empty():
            msg = self.log_queue.get_nowait()
            self.log_text.insert("end", msg)
            self.log_text.see("end")
        self.after(100, self.drain_log_queue)

    def on_cpu_slider_change(self, value):
        self.cpu_limit_label.configure(text=f"Max CPU Throttle Cap: {int(value)}%")

    def on_ram_slider_change(self, value):
        self.ram_limit_label.configure(text=f"Sandbox Memory Cap: {int(value)} GB")

    def toggle_token_visibility(self):
        if self.token_entry.cget("show") == "•":
            self.token_entry.configure(show="")
            self.show_token_btn.configure(text="Hide")
        else:
            self.token_entry.configure(show="•")
            self.show_token_btn.configure(text="Show")

    def auto_detect_background(self):
        """Silently searches for Master on Wi-Fi if current URL is unreachable."""
        def _check():
            try:
                r = requests.get(f"{self.scheduler_url}/health", timeout=1.5)
                if r.status_code == 200:
                    return
            except Exception:
                pass
            
            beacon = discover_master_on_lan(timeout=2.0)
            if beacon and beacon.get("scheduler_url"):
                new_url = beacon["scheduler_url"]
                new_redis = beacon.get("redis_url", "")
                self.scheduler_url = new_url
                self.url_entry.delete(0, "end")
                self.url_entry.insert(0, new_url)
                save_to_env("SCHEDULER_URL", new_url)
                if new_redis:
                    self.redis_url = new_redis
                    save_to_env("REDIS_URL", new_redis)
                self.log(f"Auto-discovered Master on Wi-Fi: {new_url}")

        threading.Thread(target=_check, daemon=True).start()

    def auto_detect_master(self):
        self.auto_btn.configure(state="disabled", text="Scanning...")
        self.log("Scanning Wi-Fi for CampuShare Master node...")

        def _detect():
            try:
                beacon = discover_master_on_lan(timeout=3.0)
                if beacon and beacon.get("scheduler_url"):
                    new_url = beacon["scheduler_url"]
                    new_redis = beacon.get("redis_url", "")
                    self.url_entry.delete(0, "end")
                    self.url_entry.insert(0, new_url)
                    self.scheduler_url = new_url
                    save_to_env("SCHEDULER_URL", new_url)
                    if new_redis:
                        self.redis_url = new_redis
                        save_to_env("REDIS_URL", new_redis)
                    self.log(f"Found Master at: {new_url}!")
                    self.test_connection()
                else:
                    self.log("No Master beacon detected. Ensure Master is running on the same Wi-Fi.")
            finally:
                self.auto_btn.configure(state="normal", text="⚡ Auto-Find")

        threading.Thread(target=_detect, daemon=True).start()

    def test_connection(self):
        url = self.url_entry.get().strip().rstrip("/")
        self.log(f"Testing connectivity to {url}...")
        self.test_btn.configure(state="disabled", text="Pinging...")

        def _ping():
            try:
                start = time.time()
                resp = requests.get(f"{url}/health", timeout=3)
                latency = int((time.time() - start) * 1000)
                if resp.status_code == 200:
                    self.log(f"Connected to Master successfully! Ping: {latency}ms")
                    self.status_badge.configure(text=f"● MASTER ONLINE ({latency}ms)", fg_color="#065F46", text_color="#A7F3D0")
                    return
                else:
                    self.log(f"Master responded with error status: {resp.status_code}")
            except Exception as e:
                self.log(f"Connection failed: {e}")
                self.log("Searching Wi-Fi for Master node...")
                beacon = discover_master_on_lan(timeout=2.0)
                if beacon and beacon.get("scheduler_url") != url:
                    new_url = beacon["scheduler_url"]
                    self.log(f"Found Master at new Wi-Fi address: {new_url}!")
                    self.url_entry.delete(0, "end")
                    self.url_entry.insert(0, new_url)
                    self.scheduler_url = new_url
                    save_to_env("SCHEDULER_URL", new_url)
                    if beacon.get("redis_url"):
                        self.redis_url = beacon["redis_url"]
                        save_to_env("REDIS_URL", self.redis_url)
                    try:
                        start = time.time()
                        r2 = requests.get(f"{new_url}/health", timeout=3)
                        latency = int((time.time() - start) * 1000)
                        if r2.status_code == 200:
                            self.log(f"Auto-reconnected to Master ({latency}ms)!")
                            self.status_badge.configure(text=f"● MASTER ONLINE ({latency}ms)", fg_color="#065F46", text_color="#A7F3D0")
                            return
                    except Exception:
                        pass

                self.status_badge.configure(text="● UNREACHABLE", fg_color="#7F1D1D", text_color="#FECACA")
            finally:
                self.test_btn.configure(state="normal", text="Test Ping")

        threading.Thread(target=_ping, daemon=True).start()

    def update_telemetry_loop(self):
        try:
            # CPU
            cpu_pct = psutil.cpu_percent(interval=None)
            self.cpu_label.configure(text=f"CPU Utilization: {cpu_pct:.1f}% ({psutil.cpu_count(logical=True)} Threads)")
            self.cpu_bar.set(cpu_pct / 100.0)

            # RAM
            mem = psutil.virtual_memory()
            used_mb = mem.used // 1024 // 1024
            total_mb = mem.total // 1024 // 1024
            self.ram_label.configure(text=f"RAM Utilization: {used_mb} MB / {total_mb} MB ({mem.percent:.0f}%)")
            self.ram_bar.set(mem.percent / 100.0)

            # Uptime
            if self.is_running and self.start_time:
                secs = int(time.time() - self.start_time)
                hrs = secs // 3600
                mins = (secs % 3600) // 60
                s = secs % 60
                self.stat_uptime.configure(text=f"Uptime: {hrs:02d}:{mins:02d}:{s:02d}")
        except Exception:
            pass

        self.after(1000, self.update_telemetry_loop)

    # ── Worker Management ──

    def toggle_worker(self):
        if not self.is_running:
            self.start_worker()
        else:
            self.stop_worker()

    def start_worker(self):
        url = self.url_entry.get().strip().rstrip("/")
        token = self.token_entry.get().strip()

        # Save to .env
        save_to_env("SCHEDULER_URL", url)
        self.scheduler_url = url
        if token:
            save_to_env("USER_TOKEN", token)
            self.user_token = token

        self.is_running = True
        self.stop_event.clear()
        self.start_time = time.time()
        self.gpu_info = detect_gpu()
        if self.gpu_info.get("available"):
            self.log(f"Detected GPU: {self.gpu_info.get('model')} ({self.gpu_info.get('vram_mb')} MB VRAM)")
        else:
            self.log("No dedicated GPU detected on this system.")

        self.action_btn.configure(
            text="⏹  STOP SHARING COMPUTE", 
            fg_color="#EF4444", 
            hover_color="#DC2626"
        )
        self.status_badge.configure(
            text="● CONNECTING...", 
            fg_color="#854D0E", 
            text_color="#FEF08A"
        )

        self.worker_thread = threading.Thread(target=self._run_agent_loop, daemon=True)
        self.worker_thread.start()

    def stop_worker(self):
        self.log("Stopping worker daemon...")
        self.is_running = False
        self.stop_event.set()

        self.action_btn.configure(
            text="▶  START SHARING COMPUTE", 
            fg_color="#10B981", 
            hover_color="#059669"
        )
        self.status_badge.configure(
            text="● OFFLINE", 
            fg_color="#334155", 
            text_color="#CBD5E1"
        )
        self.log("Worker stopped.")

    def _run_agent_loop(self):
        url = self.scheduler_url
        user_tok = self.user_token

        # Check reachability, auto-discover if master IP changed
        try:
            requests.get(f"{url}/health", timeout=2)
        except Exception:
            self.log(f"Master at {url} unreachable. Searching Wi-Fi for Master...")
            beacon = discover_master_on_lan(timeout=2.5)
            if beacon and beacon.get("scheduler_url"):
                url = beacon["scheduler_url"]
                self.scheduler_url = url
                self.url_entry.delete(0, "end")
                self.url_entry.insert(0, url)
                save_to_env("SCHEDULER_URL", url)
                if beacon.get("redis_url"):
                    self.redis_url = beacon["redis_url"]
                    save_to_env("REDIS_URL", self.redis_url)
                self.log(f"Auto-connected to Master on Wi-Fi: {url}")

        # Check / Register
        node_id = self.node_id
        node_token = self.node_token

        if not node_id or not node_token:
            registered = False
            # If user already has a token, try direct registration
            if user_tok:
                try:
                    self.log(f"Registering node with token at {url}...")
                    resp = requests.post(
                        f"{url}/nodes/register",
                        json={
                            "hostname": socket.gethostname(),
                            "total_cpu": psutil.cpu_count(logical=False) or 1,
                            "total_ram_mb": psutil.virtual_memory().total // 1024 // 1024,
                            "has_gpu": self.gpu_info["available"],
                            "gpu_model": self.gpu_info.get("model"),
                            "gpu_vram_mb": self.gpu_info.get("vram_mb")
                        },
                        headers={"Authorization": f"Bearer {user_tok}"},
                        timeout=15
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        node_id = data["node_id"]
                        node_token = data["node_token"]
                        self.node_id = node_id
                        self.node_token = node_token
                        save_to_env("NODE_ID", node_id)
                        save_to_env("NODE_TOKEN", node_token)
                        save_to_env("REGISTERED_HOSTNAME", socket.gethostname())
                        self.log(f"Registered node ID: {node_id}")
                        registered = True
                except Exception:
                    pass

            # Otherwise, use the 1-Click Dashboard Approval Flow!
            if not registered:
                self.log("Asking Master for connection approval...")
                self.status_badge.configure(
                    text="● WAITING FOR APPROVAL...", 
                    fg_color="#D97706", 
                    text_color="#FEF3C7"
                )
                self.action_btn.configure(
                    text="⏳ Waiting for Master to Click 'Approve' on Dashboard...",
                    fg_color="#B45309"
                )

                try:
                    resp = requests.post(
                        f"{url}/nodes/join-request",
                        json={
                            "hostname": socket.gethostname(),
                            "total_cpu": psutil.cpu_count(logical=False) or 1,
                            "total_ram_mb": psutil.virtual_memory().total // 1024 // 1024,
                            "has_gpu": self.gpu_info["available"],
                            "gpu_model": self.gpu_info.get("model"),
                            "gpu_vram_mb": self.gpu_info.get("vram_mb")
                        },
                        timeout=15
                    )
                    if resp.status_code != 200:
                        self.log(f"Join request rejected: {resp.status_code} {resp.text}")
                        self.stop_worker()
                        return

                    req_id = resp.json()["request_id"]
                    self.log(f"Join request sent! Check Master's dashboard at {url}.")
                    self.log("--> Master can click 'Approve Node' to let this laptop join.")

                    # Poll until approved
                    while not self.stop_event.is_set():
                        time.sleep(2)
                        try:
                            st_resp = requests.get(f"{url}/nodes/join-request/{req_id}/status", timeout=5)
                            if st_resp.status_code == 200:
                                st_data = st_resp.json()
                                if st_data.get("status") == "approved":
                                    node_id = st_data["node_id"]
                                    node_token = st_data["node_token"]
                                    user_tok = st_data.get("user_token", "")
                                    self.node_id = node_id
                                    self.node_token = node_token
                                    self.user_token = user_tok
                                    save_to_env("NODE_ID", node_id)
                                    save_to_env("NODE_TOKEN", node_token)
                                    save_to_env("REGISTERED_HOSTNAME", socket.gethostname())
                                    if user_tok:
                                        save_to_env("USER_TOKEN", user_tok)
                                    self.log(f"🎉 Approved by Master! Node ID: {node_id}")
                                    registered = True
                                    break
                                elif st_data.get("status") == "rejected":
                                    self.log("Connection was declined by Master.")
                                    self.stop_worker()
                                    return
                        except Exception:
                            pass

                except Exception as e:
                    self.log(f"Failed to reach Master: {e}")
                    self.stop_worker()
                    return

            if not registered or self.stop_event.is_set():
                return

        self.action_btn.configure(
            text="⏹  STOP SHARING COMPUTE", 
            fg_color="#EF4444", 
            hover_color="#DC2626"
        )
        self.status_badge.configure(text="● ONLINE (IDLE)", fg_color="#065F46", text_color="#A7F3D0")
        self.log(f"Listening for jobs from Master...")

        # Resolve Redis URL
        redis_host = url.replace("http://", "").replace("https://", "").split(":")[0]
        redis_url = f"redis://{redis_host}:6379/0"

        try:
            r = redis_lib.from_url(redis_url, decode_responses=True)
            r.ping()
        except Exception as e:
            self.log(f"Connecting to Redis broker at {redis_url} failed: {e}")
            self.log("Retrying in 5 seconds...")

        def _get_local_ip(target_url: str) -> str:
            try:
                from urllib.parse import urlparse
                host = urlparse(target_url).hostname or "8.8.8.8"
                port = urlparse(target_url).port or 80
                with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                    s.connect((host, port))
                    return s.getsockname()[0]
            except Exception:
                return "127.0.0.1"

        local_ip = _get_local_ip(url)

        # Start Heartbeat loop
        def _heartbeat():
            nonlocal url
            fails = 0
            while not self.stop_event.is_set():
                try:
                    resp = requests.post(
                        f"{url}/nodes/heartbeat",
                        json={
                            "node_id": node_id,
                            "job_id": None,
                            "cpu_used_pct": psutil.cpu_percent(interval=1),
                            "ram_used_mb": psutil.virtual_memory().used // 1024 // 1024,
                            "status": "idle",
                            "has_gpu": self.gpu_info.get("available", False),
                            "gpu_model": self.gpu_info.get("model"),
                            "gpu_vram_mb": self.gpu_info.get("vram_mb"),
                            "ip_address": local_ip
                        },
                        headers={"Authorization": f"Bearer {node_token}"},
                        timeout=5
                    )
                    if resp.status_code == 200:
                        fails = 0
                    elif resp.status_code in (401, 404):
                        self.log(f"⚠️ Master rejected heartbeat ({resp.status_code}). Clearing stale NODE_ID/NODE_TOKEN — please reconnect!")
                        save_to_env("NODE_ID", "")
                        save_to_env("NODE_TOKEN", "")
                        self.node_id = ""
                        self.node_token = ""
                        self.after(0, self.stop_worker)
                        return
                    else:
                        self.log(f"Heartbeat warning: HTTP {resp.status_code}")
                except Exception:
                    fails += 1
                    if fails >= 2:
                        self.log("Heartbeat lost. Checking if Master changed Wi-Fi IP...")
                        b = discover_master_on_lan(timeout=2.5)
                        if b and b.get("scheduler_url") and b["scheduler_url"] != url:
                            new_url = b["scheduler_url"]
                            self.log(f"Master relocated to {new_url}! Reconnecting...")
                            url = new_url
                            self.scheduler_url = new_url
                            save_to_env("SCHEDULER_URL", new_url)
                            if b.get("redis_url"):
                                self.redis_url = b["redis_url"]
                                save_to_env("REDIS_URL", self.redis_url)
                            fails = 0
                time.sleep(5)

        hb_t = threading.Thread(target=_heartbeat, daemon=True)
        hb_t.start()

        # Job polling loop
        while not self.stop_event.is_set():
            try:
                pop_res = r.blpop(f"node:{node_id}:queue", timeout=5)
                if not pop_res:
                    continue

                _, raw = pop_res
                job = json.loads(raw)
                job_id = job["id"]
                chunk = job.get("chunk_index", 0)

                if job.get("job_type") in ("llm_rpc_worker", "llm_head"):
                    self.status_badge.configure(text="● SERVING AI MODEL", fg_color="#4338CA", text_color="#E0E7FF")
                    self.log(f"Starting AI cluster role: {job.get('job_type')}")
                    run_llm_service(job, node_id, node_token, local_ip)
                    self.log("AI cluster service stopped.")
                else:
                    self.status_badge.configure(text="● RUNNING JOB", fg_color="#4338CA", text_color="#E0E7FF")
                    self.log(f"Job assigned: {job_id} (Chunk #{chunk})")

                    # Execute sandbox
                    exit_code, container, volume = run_job(job, node_id, node_token)
                    self.log(f"Container finished with exit code {exit_code}")

                    # Ship outputs
                    ship_result(job, exit_code, container, volume, node_token)
                    self.log(f"Results delivered to Master for job {job_id}")

                    self.jobs_completed += 1
                    self.credits_earned += 100
                    self.stat_jobs.configure(text=f"Jobs Finished: {self.jobs_completed}")
                    self.stat_credits.configure(text=f"Power Credits: {self.credits_earned} pts")

                self.status_badge.configure(text="● ONLINE (IDLE)", fg_color="#065F46", text_color="#A7F3D0")

            except Exception as e:
                if not self.stop_event.is_set():
                    time.sleep(3)


def main():
    app = WorkerApp()
    app.mainloop()


if __name__ == "__main__":
    main()
