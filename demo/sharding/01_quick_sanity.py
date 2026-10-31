"""
Test 1: Quick Sharding Sanity Check
===================================
Purpose:
- Verifies that multiple worker nodes receive their respective CHUNK_INDEX.
- Tests real-time WebSocket log streaming.
- Generates a simple text output file for artifact collection.
Requires: Standard Python (No external pip packages required).
"""

import os
import time

chunk_idx = os.environ.get("CHUNK_INDEX", "0")
chunk_total = os.environ.get("CHUNK_TOTAL", "1")

print(f"==================================================")
print(f"[Sanity Check] Worker node started!")
print(f"[Sanity Check] Running Shard {chunk_idx} of {chunk_total}")
print(f"==================================================")

# Simulate 5 seconds of work so you can see live progress in the dashboard
for step in range(1, 6):
    time.sleep(1)
    print(f"[Shard {chunk_idx}] Progress: step {step}/5 ({step * 20}% completed)...")

# Write output file
os.makedirs("/job/output", exist_ok=True)
output_path = "/job/output/status.txt"
with open(output_path, "w", encoding="utf-8") as f:
    f.write(f"Shard {chunk_idx}/{chunk_total} completed successfully at {time.ctime()}\n")

print(f"[Shard {chunk_idx}] Completed! Saved artifact to {output_path}")
