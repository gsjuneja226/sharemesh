"""
High-Intensity Distributed Monte Carlo & Statistical Workload
============================================================
CampuShare Sharded Computation Demo

Features:
- Partitioning: Uses CHUNK_START, CHUNK_END, CHUNK_INDEX, CHUNK_TOTAL.
- Heavy Computation: Simulates stochastic differential equations (Geometric Brownian Motion /
  Monte Carlo risk simulation) with statistical moments and matrix normalization.
- Aggregation Friendly:
  * Generates 'results.csv' with row-level data (merged across shards by Aggregator).
  * Generates 'metrics.json' with numerical summaries (averaged/merged by Aggregator).
  * Generates 'summary.txt' with text reports.
- Safe execution: Runs with standard Python (zero external dependencies required).
"""

import os
import sys
import math
import random
import time
import json
import csv

# ---------------------------------------------------------
# 1. Environment & Partition Setup
# ---------------------------------------------------------
chunk_idx = int(os.environ.get("CHUNK_INDEX", "0"))
chunk_total = int(os.environ.get("CHUNK_TOTAL", "1"))
start_id = int(os.environ.get("CHUNK_START", "0"))
end_id = int(os.environ.get("CHUNK_END", "50000"))

# Number of simulation paths to calculate
total_sims = max(end_id - start_id, 25000)

# Determine output directory (/job/output in Docker, ./output when testing locally)
out_dir = "/job/output" if os.path.exists("/job") or os.environ.get("CAMPUSHARE_CONTAINER") else "./output"
try:
    os.makedirs(out_dir, exist_ok=True)
except Exception:
    out_dir = "./output"
    os.makedirs(out_dir, exist_ok=True)

print("=" * 65)
print(f" CAMPUSHARE DISTRIBUTED HEAVY WORKLOAD")
print(f" Node Shard:       {chunk_idx} of {chunk_total}")
print(f" Record Range:     [{start_id:,} -> {start_id + total_sims - 1:,}]")
print(f" Total Work Units: {total_sims:,} Monte Carlo stochastic trajectories")
print(f" Output Target:    {out_dir}")
print("=" * 65)
sys.stdout.flush()

# ---------------------------------------------------------
# 2. Heavy Computational Kernel
# ---------------------------------------------------------
# Simulates Geometric Brownian Motion (GBM) trajectories:
# S(t) = S0 * exp((mu - 0.5 * sigma^2)*t + sigma * sqrt(t) * Z)
S0 = 100.0        # Initial asset price
mu = 0.05         # Drift
sigma = 0.25      # Volatility
T = 1.0           # Time horizon (1 year)
steps = 60        # Number of time steps per trajectory
dt = T / steps

start_time = time.time()
last_log_time = start_time

results_rows = []
sum_final_prices = 0.0
sum_sq_prices = 0.0
min_price = float("inf")
max_price = float("-inf")

print(f"[Shard {chunk_idx}] Commencing high-intensity calculations ({steps} sub-steps per simulation)...")
sys.stdout.flush()

# Deterministic seed per shard for reproducibility while avoiding duplicate data
random.seed(42 + chunk_idx * 10007)

for i in range(total_sims):
    sim_id = start_id + i
    current_price = S0
    
    # Simulate multi-step Brownian path with Box-Muller normal transform
    for _ in range(steps):
        # Box-Muller transform for high quality standard normal variable
        u1 = max(random.random(), 1e-12)
        u2 = random.random()
        z = math.sqrt(-2.0 * math.log(u1)) * math.cos(2.0 * math.pi * u2)
        
        drift = (mu - 0.5 * sigma * sigma) * dt
        diffusion = sigma * math.sqrt(dt) * z
        current_price *= math.exp(drift + diffusion)
        
        # Heavy mathematical transformation: polynomial expansion & sigmoid dampening
        dummy_calc = math.atan(math.sin(current_price) + math.cos(diffusion))
        current_price += 0.0001 * dummy_calc

    # Compute payoff (European call option: max(S_T - K, 0))
    strike = 105.0
    payoff = max(current_price - strike, 0.0)
    
    # Running statistics
    sum_final_prices += current_price
    sum_sq_prices += current_price * current_price
    if current_price < min_price:
        min_price = current_price
    if current_price > max_price:
        max_price = current_price
        
    # Sample every 10th row for the tabular dataset to keep CSV size balanced
    if i % 10 == 0 or i == total_sims - 1:
        results_rows.append([
            sim_id,
            chunk_idx,
            round(S0, 2),
            round(current_price, 4),
            round(payoff, 4),
            round(sigma, 4),
            steps
        ])

    # Periodic heartbeat log every 3 seconds for UI console streaming
    now = time.time()
    if now - last_log_time >= 3.0:
        pct = ((i + 1) / total_sims) * 100.0
        elapsed = now - start_time
        ops_per_sec = (i + 1) / max(elapsed, 0.001)
        eta_sec = (total_sims - (i + 1)) / max(ops_per_sec, 0.001)
        print(f"[Shard {chunk_idx}] Progress: {pct:5.1f}% ({i + 1:,}/{total_sims:,}) | "
              f"Rate: {ops_per_sec:,.0f} sims/s | ETA: {eta_sec:.1f}s | "
              f"Avg S_T: ${sum_final_prices / (i + 1):.2f}")
        sys.stdout.flush()
        last_log_time = now

elapsed_total = time.time() - start_time
mean_price = sum_final_prices / total_sims
variance = max((sum_sq_prices / total_sims) - (mean_price * mean_price), 0.0)
std_dev = math.sqrt(variance)
ops_sec = total_sims / max(elapsed_total, 0.001)

print("-" * 65)
print(f"[Shard {chunk_idx}] Completed {total_sims:,} trajectories in {elapsed_total:.2f} seconds!")
print(f"[Shard {chunk_idx}] Average Performance: {ops_sec:,.1f} trajectories/sec")
print(f"[Shard {chunk_idx}] S_T Distribution: Mean=${mean_price:.2f}, StdDev=${std_dev:.2f}, "
      f"Min=${min_price:.2f}, Max=${max_price:.2f}")
print("-" * 65)
sys.stdout.flush()

# ---------------------------------------------------------
# 3. Output Generation & Artifact Export
# ---------------------------------------------------------
csv_file = os.path.join(out_dir, "results.csv")
print(f"[Shard {chunk_idx}] Writing tabular dataset to {csv_file}...")
with open(csv_file, "w", newline="", encoding="utf-8") as f:
    writer = csv.writer(f)
    # Aggregator merges CSVs by preserving the header from chunk 0
    writer.writerow([
        "simulation_id",
        "chunk_index",
        "initial_asset_price",
        "simulated_terminal_price",
        "call_payoff",
        "volatility_param",
        "time_steps"
    ])
    writer.writerows(results_rows)

# Structured JSON metrics for Aggregator
metrics_file = os.path.join(out_dir, "metrics.json")
print(f"[Shard {chunk_idx}] Exporting summary metrics to {metrics_file}...")
metrics_data = {
    "chunk_index": chunk_idx,
    "chunk_total": chunk_total,
    "start_id": start_id,
    "end_id": start_id + total_sims - 1,
    "total_simulations": total_sims,
    "time_steps_per_path": steps,
    "mean_terminal_price": round(mean_price, 4),
    "price_std_dev": round(std_dev, 4),
    "min_price": round(min_price, 4),
    "max_price": round(max_price, 4),
    "duration_seconds": round(elapsed_total, 3),
    "throughput_sims_per_sec": round(ops_sec, 2)
}
with open(metrics_file, "w", encoding="utf-8") as f:
    json.dump(metrics_data, f, indent=2)

# Text summary report
report_file = os.path.join(out_dir, f"shard_{chunk_idx}_report.txt")
print(f"[Shard {chunk_idx}] Writing execution report to {report_file}...")
with open(report_file, "w", encoding="utf-8") as f:
    f.write("=" * 50 + "\n")
    f.write(f"CAMPUSHARE DISTRIBUTED COMPUTATION REPORT - SHARD {chunk_idx}\n")
    f.write("=" * 50 + "\n")
    f.write(f"Shard Index:         {chunk_idx} of {chunk_total}\n")
    f.write(f"Total Trajectories:  {total_sims:,}\n")
    f.write(f"Sub-steps Evaluated: {total_sims * steps:,}\n")
    f.write(f"Execution Duration:  {elapsed_total:.3f} s\n")
    f.write(f"Throughput:          {ops_sec:,.1f} sims/sec\n")
    f.write(f"Mean Asset Value:    ${mean_price:.2f}\n")
    f.write(f"Standard Deviation:  ${std_dev:.2f}\n")
    f.write(f"Min / Max Range:     ${min_price:.2f} / ${max_price:.2f}\n")
    f.write("=" * 50 + "\n")

print(f"[Shard {chunk_idx}] All artifacts persisted successfully to {out_dir}.")
print(f"[Shard {chunk_idx}] Ready for Central Master Aggregation.")
sys.stdout.flush()
