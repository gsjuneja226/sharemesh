"""
Helper script called by start-worker.bat to create or update agent/.env cleanly.
"""

import argparse
import os


def update_env(env_path: str, master_ip: str = "", scheduler_port: str = "8000",
               redis_port: str = "6379", registry_port: str = "5000",
               reset_credentials: bool = False) -> None:
    kv = {}
    order = []

    if os.path.exists(env_path):
        with open(env_path, "r", encoding="utf-8") as f:
            for raw in f:
                line = raw.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                kv[k] = v.strip()
                if k not in order:
                    order.append(k)

    defaults = {
        "SCHEDULER_URL": "http://localhost:8000",
        "REDIS_URL": "redis://127.0.0.1:6379/0",
        "DOCKER_REGISTRY": "localhost:5000",
        "USER_TOKEN": "",
        "NODE_ID": "",
        "NODE_TOKEN": "",
    }
    for k, v in defaults.items():
        if k not in kv:
            kv[k] = v
            order.append(k)

    ip = master_ip.strip()
    if ip:
        kv["SCHEDULER_URL"] = f"http://{ip}:{scheduler_port}"
        kv["REDIS_URL"] = f"redis://{ip}:{redis_port}/0"
        kv["DOCKER_REGISTRY"] = f"{ip}:{registry_port}"

    if reset_credentials:
        kv["NODE_ID"] = ""
        kv["NODE_TOKEN"] = ""

    with open(env_path, "w", encoding="utf-8") as f:
        for k in order:
            f.write(f"{k}={kv[k]}\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", default=".env")
    parser.add_argument("--master-ip", default="")
    parser.add_argument("--scheduler-port", default="8000")
    parser.add_argument("--redis-port", default="6379")
    parser.add_argument("--registry-port", default="5000")
    parser.add_argument("--reset", action="store_true")
    args = parser.parse_args()

    update_env(
        env_path=args.env,
        master_ip=args.master_ip,
        scheduler_port=args.scheduler_port,
        redis_port=args.redis_port,
        registry_port=args.registry_port,
        reset_credentials=args.reset,
    )


if __name__ == "__main__":
    main()
