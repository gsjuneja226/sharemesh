Running uploaded scripts is **just as secure as running Dockerfiles**, because the script **never runs on the worker's actual operating system**. It still executes strictly inside a sandboxed Docker container.

Here is how the sandboxing protects the student's laptop:

---

### 1. Zero Host Filesystem Access
* **No Access to Personal Files:** The container has its own isolated Linux filesystem. It cannot see `C:\Users\`, Documents, photos, browser cookies, or desktop files on the student's laptop.
* **Read-Only Code Mount:** The uploaded script is mounted with `mode: "ro"` (Read-Only) into `/job/script.py`. The script cannot modify itself or any host files.
* **Isolated Scratch Output:** Only an isolated Docker volume is attached at `/job/output/`. The worker collects files solely from this sandbox directory.

> **What if someone uploads `import os; os.system("rm -rf /")`?**  
> It will only wipe the container's temporary internal Linux directories. The moment the container exits, it is discarded. The student's laptop, Windows OS, and files remain completely untouched.

---

### 2. Hardware Resource Throttling (Anti-Freezing & Anti-Mining)
In `agent/docker_runner.py`, every container runs under strict OS cgroups:
* **CPU Capping (`cpu_quota`):** Prevents the script from taking over the CPU or lagging the student's computer (e.g. limited to 1 or 2 cores).
* **RAM Capping (`mem_limit`):** Prevents memory leaks or fork bombs from crashing the host. If a script tries to use more than the allocated RAM, the container's process is isolated and killed by Docker's Out-Of-Memory killer without affecting the host.
* **Execution Timeout:** Every job has a timeout (e.g. 1 hour). If a script enters an infinite loop (`while True:`), the scheduler automatically kills it.

---

### 3. Network Sandboxing
* By default, the container runs in an isolated Docker bridge network (`campus-net`).
* It cannot sniff or intercept traffic from other apps on the worker laptop.

---

### 4. Extra Security Hardening We Can Add

To make the sandbox virtually impenetrable for university students running other students' code, we can add three standard Docker security flags to `agent/docker_runner.py`:

```python
container_args = {
    # 1. Prevent privilege escalation
    "security_opt": ["no-new-privileges:true"],
    
    # 2. Drop all Linux kernel capabilities (cannot sniff raw sockets, mount devices, etc.)
    "cap_drop": ["ALL"],
    
    # 3. Optional: Block internet access if the script shouldn't contact outside servers
    "network_mode": "none"  # or isolated bridge
}
```

With this architecture, the student's laptop is fully isolated: researchers get to run their computations, and contributors are 100% protected.