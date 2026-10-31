# Software Requirements Specification (SRS) & Hackathon Proposal
## Project: CampuShare (ShareMesh) — Decentralized Campus Supercomputing Grid
**Problem Code**: `CTBF-SU-08` · Student Innovation – Open Problem Statement  
**Track**: Sustainability, Environment & Student Innovation (Student Innovation)  
**Category**: Software / Hardware  
**Theme**: Open Innovation (Campus Resource Sustainability & Distributed Infrastructure)  

---

## 1. Hackathon Formal Submission Format

### 1.1 Title
**CampuShare (ShareMesh): Transforming Idle Student Laptops into a High-Performance Distributed Campus Supercomputer**

### 1.2 Theme
**Open Innovation / Digital Infrastructure & Computational Sustainability**

### 1.3 Category
**Software & Hardware Systems / Distributed Computing**

### 1.4 Background
Across modern university campuses, engineering, computer science, and data science students carry laptops equipped with multi-core CPUs (8 to 16 threads), 16–32 GB RAM, and discrete hardware accelerators (NVIDIA RTX / CUDA GPUs). However, statistical telemetry reveals that during lecture hours, library study, and dorm idle time, over **80% to 90% of this aggregate computational capacity remains dormant**, simply burning idle baseline battery or consuming campus power without contributing value.

Concurrently, student researchers, capstone teams, and engineering faculty face prohibitive computational bottlenecks:
- Commercial cloud compute (AWS EC2, Google Cloud, Azure GPU clusters) is prohibitively expensive for university budgets and student allowances.
- Institutional high-performance computing (HPC) clusters suffer from long scheduling queues, rigid batch schedulers (Slurm), and steep operational barriers for fast experimentation.

### 1.5 Description
**CampuShare** is a zero-configuration, peer-to-peer distributed grid compute engine that pools the idle compute capacity (CPU cores, RAM, and dedicated GPUs) of networked student devices over the campus Wi-Fi/LAN. 

By wrapping workloads into isolated, resource-constrained **Docker sandboxes**, CampuShare allows researchers to submit demanding computational jobs (Monte Carlo simulations, batch parameter exploration, computer vision inference, deep learning model training) and automatically distributes the workload as parallel chunks across contributor laptops.

The problem is:
- **Real & Specific**: Student researchers routinely wait hours to run ML and data workloads locally, while dozens of idle machines sit within meters on the same Wi-Fi subnet.
- **Verifiable**: Empirically proven on campus networks by pooling **38+ CPU Cores** and **92.7+ GB RAM** with live dedicated GPU allocation (NVIDIA RTX 3050/3060).
- **Target Users**:
  1. **Job Submitters / Researchers**: Students and professors needing fast, free batch compute without provisioning cloud infrastructure.
  2. **Hardware Contributors**: Students who connect their laptops with a 1-click launcher, earning compute credits or social tokens while protecting their local hardware health.

### 1.6 Expected Solution
A fully functional, multi-machine working prototype comprising:
1. **Central Master Orchestrator (FastAPI + PostgreSQL + Redis Broker)**: Intelligent task queueing, parallel sharding engine, telemetry aggregator, and round-robin scheduling with penalty algorithms.
2. **Web Control Dashboard (React + Vite + Tailwind CSS)**: Real-time telemetry, visual cluster hardware topography, 1-click contributor node approval, and interactive live terminal log streams.
3. **Cross-Platform Worker Agent (Python + Docker Engine + Zeroconf)**: Zero-configuration LAN UDP beacon discovery (`campushare.local`), hardware auto-profiling (WMI / `nvidia-smi`), container sandboxing, and automated artifact extraction.

---

## 2. System Architecture & Topology

```
                     ┌────────────────────────────────────────────────────────┐
                     │          CAMPUSHARE MASTER NODE (Laptop / Server)       │
                     │                                                        │
                     │   ┌────────────────────────────────────────────────┐   │
                     │   │         Web Dashboard (Port 3000)              │   │
                     │   │   - Cluster Topography & Telemetry             │   │
                     │   │   - 1-Click Node Approval & Job Submissions    │   │
                     │   └───────────────────────┬────────────────────────┘   │
                     │                           │ WebSocket / REST           │
                     │   ┌───────────────────────▼────────────────────────┐   │
                     │   │       FastAPI Orchestration Core (Port 8000)   │   │
                     │   │   - Sharding Engine & Result Aggregator        │   │
                     │   │   - Round-Robin with Penalty Scheduler         │   │
                     │   └───────────────┬─────────────────┬──────────────┘   │
                     │                   │                 │                  │
                     │   ┌───────────────▼────────┐  ┌─────▼──────────────┐   │
                     │   │  PostgreSQL (Port 5432)│  │ Redis (Port 6379)  │   │
                     │   │  Persistence & History │  │ Telemetry & Queues │   │
                     │   └────────────────────────┘  └────────────────────┘   │
                     └───────────────────────────▲────────────────────────────┘
                                                 │
                             Campus Wi-Fi / Local Subnet (UDP 35353)
                                                 │
            ┌────────────────────────────────────┼────────────────────────────────────┐
            │                                    │                                    │
┌───────────▼────────────┐          ┌────────────▼───────────┐          ┌─────────────▼──────────┐
│   WORKER NODE A        │          │   WORKER NODE B        │          │   WORKER NODE C        │
│   (Student Laptop 1)   │          │   (Student Laptop 2)   │          │   (GPU Rig / Laptop 3) │
├────────────────────────┤          ├────────────────────────┤          ├────────────────────────┤
│ • 8 CPU Cores          │          │ • 16 CPU Cores         │          │ • 14 Cores · 32 GB RAM │
│ • 16 GB RAM            │          │ • 32 GB RAM            │          │ • NVIDIA RTX GPU       │
│ • Sandboxed Docker     │          │ • Sandboxed Docker     │          │ • NVIDIA Docker / CUDA │
│ • Auto-Beacon Discovery│          │ • Auto-Beacon Discovery│          │ • Auto-Beacon Discovery│
└────────────────────────┘          └────────────────────────┘          └────────────────────────┘
```

---

## 3. Functional Requirements (FR)

### FR-1: Zero-Configuration LAN Discovery & Auto-Configuration
- **FR-1.1**: The Master node must broadcast dynamic UDP discovery beacons on port `35353` every 2 seconds containing its current Wi-Fi IP and service endpoints.
- **FR-1.2**: Contributor worker agents must automatically discover Master coordinates upon launching without requiring manual IP address or port entry.
- **FR-1.3**: When the Master changes Wi-Fi networks (IP reallocation), the worker heartbeats must automatically detect disconnection, scan for the new broadcast beacon, and reconnect seamlessly.

### FR-2: Node Onboarding & 1-Click Approval Security
- **FR-2.1**: Unauthenticated or newly connected laptops on campus Wi-Fi must enter a pending quarantine state upon launching the worker app.
- **FR-2.2**: The Master dashboard must display real-time push notifications (`PendingJoinRequestsBanner`) containing host specs (hostname, CPU cores, RAM, and GPU model).
- **FR-2.3**: Nodes must only receive access tokens and job dispatch queues after explicit approval by the grid administrator.

### FR-3: Hardware Profiling & GPU Acceleration
- **FR-3.1**: The worker agent must accurately profile host hardware capabilities, including logical CPU core count, total usable RAM, and dedicated GPUs.
- **FR-3.2**: GPU detection must employ multi-tier fallbacks:
  1. Standard and localized `nvidia-smi` binaries (`System32`, `NVSMI`, `DriverStore`).
  2. Windows CIM/WMI kernel inspection (`Win32_VideoController`) for NVIDIA GeForce/RTX, AMD Radeon, and Intel Arc.
  3. PyTorch CUDA inspection (`torch.cuda.is_available()`).
- **FR-3.3**: Jobs flagged with `gpu: true` must only be dispatched to verified GPU-enabled nodes, injecting physical GPU nodes into the container via Docker `DeviceRequest(capabilities=[["gpu"]])`.

### FR-4: Distributed Parallel Sharding & Aggregation
- **FR-4.1**: Large computational workloads must support sharding into $N$ parallel sub-jobs via environment variables (`CHUNK_INDEX`, `CHUNK_TOTAL`, `CHUNK_START`, `CHUNK_END`).
- **FR-4.2**: The scheduler must distribute child chunks across distinct physical worker laptops concurrently.
- **FR-4.3**: Upon completion of all chunks, the Master Aggregation Service must automatically merge results (`results.csv`, `metrics.json`, and summary artifacts) into a unified parent output archive.

### FR-5: Container Sandboxing & Auto-Provisioning
- **FR-5.1**: All workloads must execute in rootless, network-isolated Docker containers with enforced memory quotas (`mem_limit`) and CPU caps (`cpu_quota`).
- **FR-5.2**: Host file systems must remain completely immutable and invisible to executing scripts; outputs must only be written to `/job/output`.
- **FR-5.3**: If a requested container image does not exist in local or remote registries, the worker must autonomously synthesize an isolated container environment on the fly matching the workload's dependencies (e.g., PyTorch, Scikit-Learn, Pandas).

### FR-6: Real-Time Telemetry & Log Streaming
- **FR-6.1**: Every worker must stream container `stdout` and `stderr` line-by-line over WebSocket to the Master in real time.
- **FR-6.2**: The web frontend must render a live terminal log viewer with microsecond precision, displaying resource metrics (CPU load %, memory usage, elapsed duration).

---

## 4. Non-Functional Requirements (NFR)

### NFR-1: Zero-Trust Security & Host Isolation
- **Container Sandboxing**: Guest jobs have no access to host user directories, environment variables, or private files.
- **Volatile Outputs**: Container volumes are purged upon artifact collection.
- **Cryptographic Authentication**: All API interactions between nodes and the orchestrator are gated via 256-bit HMAC JWT tokens.

### NFR-2: Fault Tolerance & Self-Healing
- **Worker Drop-Out Resiliency**: If a student abruptly closes their laptop lid or leaves campus Wi-Fi, the Master Heartbeat monitor detects the failure within 15 seconds.
- **Automatic Re-Dispatch**: Incomplete or dropped chunks are automatically re-queued and dispatched to another available node without failing the entire parent job.

### NFR-3: Performance & Scalability
- **Sub-Second Dispatch Latency**: Workload dispatch from Redis queue to Docker execution must occur in $< 500\text{ ms}$.
- **Minimal Contributor Footprint**: The background worker daemon must consume $< 50\text{ MB}$ of contributor host RAM when idle.
- **Scalability**: Capable of pooling 50+ laptops per local cluster subnet without degrading Wi-Fi bandwidth.

### NFR-4: Usability & Accessibility
- **Zero Command-Line Requirement for Contributors**: Double-clicking `start-worker.bat` opens a self-contained desktop UI with a single "Start Sharing" action.
- **Zero Configuration for Submitters**: Submitting a job requires only pasting Python code or selecting a Docker image with pre-configured resource presets (Light, Standard, Heavy).

---

## 5. Technology Stack Specifications

| Subsystem | Component | Technology Used | Rationale |
|---|---|---|---|
| **Frontend** | Single Page App | React 18, Vite, Tailwind CSS, Lucide Icons | High-responsiveness, modern aesthetics, real-time reactive UI |
| **Backend API** | Orchestrator Server | FastAPI (Python 3.11), Uvicorn, Pydantic | High throughput asynchronous I/O, native Python ML ecosystem |
| **Message Broker** | Telemetry & Dispatch | Redis 7 (Alpine), In-Memory Queue Lists | Sub-millisecond queue popping (`BLPOP`), pub/sub log streams |
| **Persistence** | Relational Database | PostgreSQL 15, Connection Pooling | ACID transaction safety, relational sharding & chunk integrity |
| **Compute Sandbox** | Isolation Engine | Docker Engine, Docker Python SDK | Zero-trust container sandboxing, multi-platform image execution |
| **Networking** | LAN Discovery | UDP Multicast / Zeroconf (Port 35353) | Dynamic LAN discovery without static IP dependencies |
| **Worker Client** | Contributor Daemon | CustomTkinter, Psutil, WMI / NV-SMI | Portable, lightweight GUI with zero technical burden on contributors |

---

## 6. Verification & Test Metrics (Proof of Concept)

| Metric | Measured Value | Verification Method |
|---|---|---|
| **Aggregated Compute Capacity** | **38 CPU Cores** | Pooled simultaneously across active contributor laptops |
| **Aggregated RAM Pool** | **92.7 GB RAM** | Dynamically validated and allocated on dashboard |
| **GPU Acceleration Verification** | **NVIDIA RTX 3050/3060** | Dedicated `/dev/nvidia*` nodes injected; deep learning model trained |
| **Parallel Distributed Sharding** | **4x – 8x Acceleration** | Sharded Monte Carlo simulation executed concurrently across grid |
| **Auto-Discovery Time** | **< 2.0 Seconds** | UDP beacon automatically discovered upon worker launch |
| **Worker Drop-out Recovery** | **100% Chunk Re-queued** | Unplugged worker re-dispatched to backup node seamlessly |

---

## 7. Sustainability & Innovation Impact

1. **Environmental Sustainability (E-Waste & Energy Efficiency)**:
   - Eliminates unnecessary cloud carbon footprints by recycling already-powered student devices.
   - Converts dormant campus electrical consumption into productive research output.
2. **Democratizing University Research**:
   - Gives resource-constrained students, underfunded labs, and developing institutions access to supercomputing power for AI/ML and big-data exploration without capital expenditure.
3. **Fostering a Collaborative Campus Commons**:
   - Instills a culture of collective compute contribution, where student cohorts collaboratively power peers' thesis and capstone projects.
