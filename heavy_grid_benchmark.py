"""
=============================================================================
CAMPU SHARE DISTRIBUTED HIGH-PERFORMANCE COMPUTATION BENCHMARK
Workload: High-Density Monte Carlo Risk & Stochastic Path Engine
=============================================================================
This program evaluates multi-asset Geometric Brownian Motion (GBM) trajectories
with stochastic volatility and nonlinear damping.

Features:
1. Dual Execution Mode:
   - Standalone: Runs all calculations sequentially on a single laptop.
   - Distributed: Automatically reads CHUNK_START, CHUNK_END, CHUNK_INDEX,
     and CHUNK_TOTAL injected by the CampuShare scheduler.
2. Generates:
   - 'output.csv'   -> Merged vertically across nodes by Central Aggregator.
   - 'metrics.json' -> Averaged across nodes by Central Aggregator.
   - 'summary.txt'  -> Shard-specific performance report.
=============================================================================
"""

import os
import sys
import math
import random
import time
import json
import csv

def main():
    # 1. Environment & Grid Parameter Extraction
    chunk_index = int(os.environ.get("CHUNK_INDEX", "0"))
    chunk_total = int(os.environ.get("CHUNK_TOTAL", "1"))
    
    # Check if CampuShare injected range parameters
    env_start = os.environ.get("CHUNK_START")
    env_end = os.environ.get("CHUNK_END")
    
    # Default total work units: 3,000,000 trajectories
    # (180 Million differential equation sub-steps)
    DEFAULT_TOTAL_SIMS = 3_000_000
    
    if env_start is not None and env_end is not None:
        start_id = int(env_start)
        end_id = int(env_end)
        total_sims = max(end_id - start_id, 1)
    else:
        # Running in standalone mode on a single machine
        start_id = 0
        end_id = DEFAULT_TOTAL_SIMS
        total_sims = DEFAULT_TOTAL_SIMS

    # Target output folder (/job/output inside container, ./output on local)
    out_dir = "/job/output" if os.path.exists("/job") or os.environ.get("CAMPUSHARE_CONTAINER") else "./output"
    os.makedirs(out_dir, exist_ok=True)

    print("=" * 70)
    print("      CAMPU SHARE HIGH-INTENSITY MONTE CARLO BENCHMARK")
    print("=" * 70)
    print(f" Execution Mode:     {'DISTRIBUTED GRID (Shard)' if chunk_total > 1 else 'STANDALONE (Single Machine)'}")
    print(f" Shard Index:        {chunk_index + 1} of {chunk_total}")
    print(f" Trajectory Range:   [{start_id:,} -> {start_id + total_sims - 1:,}]")
    print(f" Workload Volume:    {total_sims:,} trajectories ({total_sims * 60:,} sub-steps)")
    print(f" Destination Dir:    {out_dir}")
    print("=" * 70)
    sys.stdout.flush()

    # 2. Mathematical Kernel Parameters
    S0 = 100.0          # Initial asset price
    mu = 0.05           # Annual drift (5%)
    sigma = 0.25        # Volatility (25%)
    T = 1.0             # 1-year horizon
    steps = 60          # 60 sub-steps per trajectory
    dt = T / steps
    drift_dt = (mu - 0.5 * sigma * sigma) * dt
    diffusion_factor = sigma * math.sqrt(dt)

    # Seed deterministically per shard to prevent identical random sequences
    random.seed(1337 + chunk_index * 9973)

    start_time = time.time()
    last_log_time = start_time
    
    csv_rows = []
    sum_final_prices = 0.0
    sum_sq_prices = 0.0
    min_price = float("inf")
    max_price = float("-inf")
    total_calls_in_the_money = 0

    print(f"[Core] Commencing intensive compute loop...")
    sys.stdout.flush()

    # 3. Intensive Computational Loop
    for i in range(total_sims):
        sim_id = start_id + i
        current_price = S0

        # Simulate 60 time steps with Box-Muller Gaussian transformations
        for _ in range(steps):
            u1 = max(random.random(), 1e-12)
            u2 = random.random()
            z = math.sqrt(-2.0 * math.log(u1)) * math.cos(2.0 * math.pi * u2)
            
            diffusion = diffusion_factor * z
            current_price *= math.exp(drift_dt + diffusion)
            
            # Non-linear trigonometric damping to stress ALU / FPU floating-point units
            current_price += 0.0001 * math.atan(math.sin(current_price) + math.cos(diffusion))

        # Financial payoff evaluation (Strike K = 105.0)
        payoff = max(current_price - 105.0, 0.0)
        if payoff > 0:
            total_calls_in_the_money += 1

        # Statistical accumulator
        sum_final_prices += current_price
        sum_sq_prices += current_price * current_price
        if current_price < min_price:
            min_price = current_price
        if current_price > max_price:
            max_price = current_price

        # Sample 1 out of every 5,000 rows to keep CSV lightweight and fast
        if i % 5000 == 0 or i == total_sims - 1:
            csv_rows.append([
                sim_id,
                chunk_index,
                round(S0, 2),
                round(current_price, 4),
                round(payoff, 4),
                round(sigma, 4),
                steps
            ])

        # Real-time UI progress stream every 2.5 seconds
        now = time.time()
        if now - last_log_time >= 2.5:
            pct = ((i + 1) / total_sims) * 100.0
            elapsed = now - start_time
            rate = (i + 1) / max(elapsed, 0.001)
            eta = (total_sims - (i + 1)) / max(rate, 0.001)
            print(f"[Shard {chunk_index}] Progress: {pct:5.1f}% | Processed: {i + 1:,}/{total_sims:,} | "
                  f"Throughput: {rate:,.0f} paths/s | ETA: {eta:.1f}s")
            sys.stdout.flush()
            last_log_time = now

    # 4. Final Aggregation & Performance Metrics
    total_elapsed = time.time() - start_time
    mean_price = sum_final_prices / total_sims
    variance = max((sum_sq_prices / total_sims) - (mean_price * mean_price), 0.0)
    std_dev = math.sqrt(variance)
    overall_rate = total_sims / max(total_elapsed, 0.001)

    print("-" * 70)
    print(f"[Shard {chunk_index}] Workload Completed in {total_elapsed:.2f} seconds!")
    print(f"[Shard {chunk_index}] Average Rate:      {overall_rate:,.1f} paths/second")
    print(f"[Shard {chunk_index}] Mean Asset Price:  ${mean_price:.2f} (StdDev: ${std_dev:.2f})")
    print(f"[Shard {chunk_index}] In-The-Money Rate: {(total_calls_in_the_money / total_sims) * 100:.2f}%")
    print("-" * 70)
    sys.stdout.flush()

    # 5. Output Artifact Generation
    # A. Tabular CSV (Named 'output.csv' so CampuShare aggregator.py concatenates all shards)
    csv_path = os.path.join(out_dir, "output.csv")
    print(f"[Artifact] Writing sampled dataset to {csv_path}...")
    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow([
            "simulation_id",
            "chunk_index",
            "initial_price",
            "terminal_price",
            "call_payoff",
            "volatility",
            "steps"
        ])
        writer.writerows(csv_rows)

    # B. JSON Metrics (Named 'metrics.json' so CampuShare aggregator.py computes arithmetic averages)
    metrics_path = os.path.join(out_dir, "metrics.json")
    print(f"[Artifact] Writing summary statistics to {metrics_path}...")
    metrics_data = {
        "chunk_index": chunk_index,
        "chunk_total": chunk_total,
        "total_simulations": total_sims,
        "mean_terminal_price": round(mean_price, 4),
        "price_std_dev": round(std_dev, 4),
        "duration_seconds": round(total_elapsed, 2),
        "throughput_paths_per_sec": round(overall_rate, 2),
        "in_the_money_pct": round((total_calls_in_the_money / total_sims) * 100, 2)
    }
    with open(metrics_path, "w", encoding="utf-8") as f:
        json.dump(metrics_data, f, indent=2)

    # C. Shard Text Summary
    summary_path = os.path.join(out_dir, f"summary_shard_{chunk_index}.txt")
    with open(summary_path, "w", encoding="utf-8") as f:
        f.write("CAMPU SHARE COMPUTATIONAL SHARD REPORT\n")
        f.write(f"Shard:           {chunk_index} of {chunk_total}\n")
        f.write(f"Paths:           {total_sims:,}\n")
        f.write(f"Time Taken:      {total_elapsed:.2f} s\n")
        f.write(f"Throughput:      {overall_rate:,.1f} paths/s\n")
        f.write(f"Mean Price:      ${mean_price:.2f}\n")

    print(f"[Complete] Shard {chunk_index} finished. All artifacts prepared for packaging.")
    sys.stdout.flush()

if __name__ == "__main__":
    main()

