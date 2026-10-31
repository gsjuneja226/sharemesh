"""
Test 2: Numeric Range Partitioning (Prime Search)
=================================================
Purpose:
- Tests the 'row_range' / numeric splitting strategy (CHUNK_START to CHUNK_END).
- Demonstrates distributed computation without data overlap.
- Emits 'metrics.json' which tests the Aggregator's JSON averaging.
Requires: Standard Python (No external pip packages required).
"""

import os
import json
import time

start = int(os.environ.get("CHUNK_START", "0"))
end = int(os.environ.get("CHUNK_END", "100000"))
chunk_idx = int(os.environ.get("CHUNK_INDEX", "0"))
chunk_total = int(os.environ.get("CHUNK_TOTAL", "1"))

print(f"==================================================")
print(f"[Prime Search] Shard {chunk_idx}/{chunk_total}")
print(f"[Prime Search] Searching primes between {start:,} and {end:,}")
print(f"==================================================")

def is_prime(n):
    if n < 2:
        return False
    if n in (2, 3):
        return True
    if n % 2 == 0 or n % 3 == 0:
        return False
    d = 5
    while d * d <= n:
        if n % d == 0 or n % (d + 2) == 0:
            return False
        d += 6
    return True

t0 = time.time()
primes_found = 0
last_report = t0

for i in range(start, end):
    if is_prime(i):
        primes_found += 1
    
    # Report progress every 2 seconds
    now = time.time()
    if now - last_report > 2.0:
        pct = ((i - start) / max(end - start, 1)) * 100
        print(f"[Shard {chunk_idx}] Checked up to {i:,} ({pct:.1f}% done) | Primes found: {primes_found}")
        last_report = now

duration = time.time() - t0
print(f"[Shard {chunk_idx}] Finished in {duration:.2f}s! Total primes in range [{start:,}, {end:,}]: {primes_found}")

# Write metrics for aggregator
metrics = {
    "chunk_index": chunk_idx,
    "start_range": start,
    "end_range": end,
    "primes_found": primes_found,
    "duration_seconds": round(duration, 3)
}

os.makedirs("/job/output", exist_ok=True)
with open("/job/output/metrics.json", "w", encoding="utf-8") as f:
    json.dump(metrics, f, indent=2)

with open(f"/job/output/primes_summary_{chunk_idx}.txt", "w", encoding="utf-8") as f:
    f.write(f"Range: [{start}, {end}]\nPrimes: {primes_found}\nTime: {duration:.2f}s\n")

print(f"[Shard {chunk_idx}] Persisted results to /job/output")
