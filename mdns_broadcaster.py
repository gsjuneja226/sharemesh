"""
CampuShare Master Network Daemon & Broadcaster
==============================================
1. Detects the active Wi-Fi / LAN IP address of this Master machine.
2. Automatically synchronizes configuration files (agent/.env, .env) when Wi-Fi changes.
3. Broadcasts a lightweight UDP auto-discovery beacon on LAN port 35353 every 2s.
4. Broadcasts 'campushare.local' on local Wi-Fi via mDNS (Zeroconf).
5. Monitors network changes continuously in real-time.
"""

import os
import sys
import time
import json
import socket
import threading
from zeroconf import IPVersion, ServiceInfo, Zeroconf

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
BEACON_PORT = 35353


def get_local_ip() -> str:
    """
    Robustly finds the active outbound IPv4 address on the Wi-Fi / LAN network.
    Uses socket route checks first, falling back to interface inspection.
    """
    # Attempt 1: Route test to common DNS addresses (no packets actually sent)
    for target in [("8.8.8.8", 80), ("1.1.1.1", 80), ("10.255.255.255", 80)]:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(target)
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127.") and not ip.startswith("169.254."):
                return ip
        except Exception:
            pass
        finally:
            s.close()

    # Attempt 2: Inspect system network adapters
    try:
        import psutil
        for iface, addrs in psutil.net_if_addrs().items():
            iface_lower = iface.lower()
            # Prioritize Wi-Fi and Ethernet adapters, ignore virtual ones
            if any(k in iface_lower for k in ["wi-fi", "wlan", "wireless", "ethernet"]) and not any(v in iface_lower for v in ["veth", "wsl", "docker", "loopback"]):
                for addr in addrs:
                    if addr.family == socket.AF_INET:
                        ip = addr.address
                        if not ip.startswith("127.") and not ip.startswith("169.254."):
                            return ip

        # Fallback to any non-loopback, non-APIPA adapter
        for iface, addrs in psutil.net_if_addrs().items():
            if not any(v in iface.lower() for v in ["loopback", "wsl", "docker"]):
                for addr in addrs:
                    if addr.family == socket.AF_INET:
                        ip = addr.address
                        if not ip.startswith("127.") and not ip.startswith("169.254."):
                            return ip
    except Exception:
        pass

    # Attempt 3: Hostname resolution fallback
    try:
        ip = socket.gethostbyname(socket.gethostname())
        if ip and not ip.startswith("127."):
            return ip
    except Exception:
        pass

    return "127.0.0.1"


def update_env_file(filepath: str, updates: dict):
    """
    Updates or appends key=value pairs in a .env file without wiping existing comments or keys.
    """
    lines = []
    if os.path.exists(filepath):
        with open(filepath, "r", encoding="utf-8") as f:
            lines = f.readlines()

    updated_keys = set()
    new_lines = []
    for line in lines:
        matched = False
        for k, v in updates.items():
            if line.startswith(f"{k}="):
                new_lines.append(f"{k}={v}\n")
                updated_keys.add(k)
                matched = True
                break
        if not matched:
            new_lines.append(line)

    for k, v in updates.items():
        if k not in updated_keys:
            new_lines.append(f"{k}={v}\n")

    with open(filepath, "w", encoding="utf-8") as f:
        f.writelines(new_lines)


def sync_configs(current_ip: str = None) -> str:
    """
    Automatically configures:
    1. agent/.env (SCHEDULER_URL, REDIS_URL, DOCKER_REGISTRY)
    2. root .env (CORS_ORIGINS)
    Returns the active IP.
    """
    if not current_ip:
        current_ip = get_local_ip()

    # 1. Update agent/.env
    agent_env = os.path.join(BASE_DIR, "agent", ".env")
    if os.path.exists(agent_env):
        update_env_file(agent_env, {
            "SCHEDULER_URL": f"http://{current_ip}:8000",
            "REDIS_URL": f"redis://{current_ip}:6379/0",
            "DOCKER_REGISTRY": f"{current_ip}:5000",
        })

    # 2. Update root .env CORS_ORIGINS
    root_env = os.path.join(BASE_DIR, ".env")
    if os.path.exists(root_env):
        with open(root_env, "r", encoding="utf-8") as f:
            lines = f.readlines()

        cors_line_idx = -1
        current_cors = ""
        for i, line in enumerate(lines):
            if line.startswith("CORS_ORIGINS="):
                cors_line_idx = i
                current_cors = line.strip().split("=", 1)[1]
                break

        if cors_line_idx != -1:
            origins = [o.strip() for o in current_cors.split(",") if o.strip()]
            new_origins = [f"http://{current_ip}:3000", f"http://{current_ip}:5173"]
            changed = False
            for o in new_origins:
                if o not in origins:
                    origins.append(o)
                    changed = True
            if changed:
                lines[cors_line_idx] = f"CORS_ORIGINS={','.join(origins)}\n"
                with open(root_env, "w", encoding="utf-8") as f:
                    f.writelines(lines)

    return current_ip


def run_udp_beacon(stop_event: threading.Event, get_ip_func):
    """
    Broadcasts UDP discovery packets on the local subnet every 2 seconds.
    Worker nodes and client apps on the same Wi-Fi can listen on BEACON_PORT
    to auto-detect the Master IP instantly with zero configuration.
    """
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)

    while not stop_event.is_set():
        try:
            ip = get_ip_func()
            if ip and ip != "127.0.0.1":
                payload = json.dumps({
                    "service": "campushare-master",
                    "ip": ip,
                    "hostname": socket.gethostname(),
                    "scheduler_url": f"http://{ip}:8000",
                    "redis_url": f"redis://{ip}:6379/0",
                    "web_url": f"http://{ip}:3000",
                    "timestamp": time.time()
                }).encode("utf-8")

                sock.sendto(payload, ("255.255.255.255", BEACON_PORT))
        except Exception:
            pass
        time.sleep(2)

    sock.close()


def main():
    ip = sync_configs()

    print("==========================================================")
    print("      CAMPUSHARE MASTER AUTO-CONFIGURATOR & BROADCASTER   ")
    print("==========================================================")
    print(f"[*] Detected Wi-Fi IP:  {ip}")
    print(f"[*] Native Hostname:    {socket.gethostname()}.local")
    print(f"[*] mDNS Hostname:       campushare.local")
    print(f"[*] Web Dashboard:       http://{ip}:3000")
    print(f"[*] Scheduler API:       http://{ip}:8000")
    print(f"[*] Auto-Discovery:      UDP Beacon broadcasting on port {BEACON_PORT}")
    print("==========================================================")
    print("[*] Synchronized agent/.env with current Wi-Fi IP.")
    print("[*] Monitoring Wi-Fi network changes in real-time...")
    print("==========================================================\n")

    # Start UDP Discovery Beacon in background thread
    stop_event = threading.Event()
    active_ip = [ip]
    beacon_thread = threading.Thread(
        target=run_udp_beacon, 
        args=(stop_event, lambda: active_ip[0]), 
        daemon=True
    )
    beacon_thread.start()

    # Setup Zeroconf mDNS Service
    def make_service_info(current_ip: str):
        return ServiceInfo(
            "_http._tcp.local.",
            "CampuShare Master._http._tcp.local.",
            addresses=[socket.inet_aton(current_ip)],
            port=8000,
            properties={"service": "campushare-master", "web_port": "3000"},
            server="campushare.local.",
        )

    info = make_service_info(ip)
    zeroconf = Zeroconf(ip_version=IPVersion.V4Only)
    zeroconf.register_service(info)

    try:
        while True:
            time.sleep(2.5)
            new_ip = get_local_ip()
            if new_ip != ip and new_ip != "127.0.0.1":
                print("\n" + "=" * 58)
                print(f"[!] WI-FI NETWORK CHANGE DETECTED: {ip} -> {new_ip}")
                print("=" * 58)
                
                # 1. Update config files automatically
                sync_configs(new_ip)
                print(f"[*] Auto-updated agent/.env -> http://{new_ip}:8000")
                print(f"[*] Auto-updated CORS origins for http://{new_ip}:3000")

                # 2. Update UDP beacon target IP
                active_ip[0] = new_ip
                ip = new_ip

                # 3. Re-register mDNS service
                try:
                    zeroconf.unregister_service(info)
                    info = make_service_info(ip)
                    zeroconf.register_service(info)
                    print(f"[*] Re-broadcasted mDNS service on {ip}")
                except Exception as e:
                    print(f"[!] mDNS re-register warning: {e}")

                print(f"[*] MASTER IS READY ON NEW WI-FI: http://{new_ip}:3000")
                print("=" * 58 + "\n")

    except KeyboardInterrupt:
        print("\nStopping Master Network Daemon...")
    finally:
        stop_event.set()
        try:
            zeroconf.unregister_service(info)
            zeroconf.close()
        except Exception:
            pass
        print("Master Network Daemon stopped.")


if __name__ == "__main__":
    main()
