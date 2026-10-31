"""
Test 3: Distributed CSV Sharding & Aggregation
==============================================
Purpose:
- Each shard produces a slice of synthetic tabular data with its CHUNK_INDEX.
- Tests CampuShare's Aggregator (_merge_csv) combining all chunk CSVs into one.
Requires: Standard Python (No external pip packages required, uses standard csv module).
"""

import os
import csv
import json
import random
import time

chunk_idx = int(os.environ.get("CHUNK_INDEX", "0"))
chunk_total = int(os.environ.get("CHUNK_TOTAL", "1"))
start = int(os.environ.get("CHUNK_START", "0"))
end = int(os.environ.get("CHUNK_END", "1000"))

n_rows = max(end - start, 500)

print(f"==================================================")
print(f"[CSV Shard] Node processing Shard {chunk_idx}/{chunk_total}")
print(f"[CSV Shard] Generating {n_rows} rows (IDs {start} to {start + n_rows - 1})")
print(f"==================================================")

os.makedirs("/job/output", exist_ok=True)
csv_path = "/job/output/dataset.csv"

# Write CSV with headers
with open(csv_path, "w", newline="", encoding="utf-8") as f:
    writer = csv.writer(f)
    writer.writerow(["record_id", "shard_id", "timestamp", "sensor_reading", "status"])
    
    for i in range(n_rows):
        record_id = start + i
        reading = round(random.uniform(20.0, 95.0), 2)
        status = "normal" if reading < 80.0 else "high_alert"
        writer.writerow([record_id, chunk_idx, time.time(), reading, status])
        
        if (i + 1) % (n_rows // 5 or 1) == 0:
            print(f"[Shard {chunk_idx}] Generated {i + 1}/{n_rows} rows...")
            time.sleep(0.5)

# Write summary metrics for aggregator
metrics = {
    "chunk_index": chunk_idx,
    "rows_generated": n_rows,
    "start_id": start,
    "end_id": start + n_rows - 1
}

with open("/job/output/metrics.json", "w", encoding="utf-8") as f:
    json.dump(metrics, f, indent=2)

print(f"[Shard {chunk_idx}] Done! Wrote {n_rows} rows to /job/output/dataset.csv")
print(f"[Shard {chunk_idx}] Ready for Aggregator merge.")
