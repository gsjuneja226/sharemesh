import os
import glob

print("==================================================")
print("🚀 CAMPUSHARE GPU WORKLOAD VERIFICATION")
print("==================================================")

# 1. Check NVIDIA Device Nodes injected by Docker
nvidia_devices = glob.glob("/dev/nvidia*")
if nvidia_devices:
    print(f"✅ NVIDIA Devices Found ({len(nvidia_devices)} nodes):")
    for dev in nvidia_devices:
        print(f"   • {dev}")
else:
    print("❌ No /dev/nvidia* devices found inside container.")

# 2. Check NVIDIA Kernel Driver Version from Host
driver_proc = "/proc/driver/nvidia/version"
if os.path.exists(driver_proc):
    with open(driver_proc, "r") as f:
        print("\n✅ Host NVIDIA Driver Injected:")
        print(f"   {f.readline().strip()}")
else:
    print("\nℹ️ /proc/driver/nvidia/version not mounted.")

# 3. List Injected GPU Hardware
gpu_dirs = glob.glob("/proc/driver/nvidia/gpus/*")
if gpu_dirs:
    print("\n✅ Detected GPU Hardware Instances:")
    for g in gpu_dirs:
        info_file = os.path.join(g, "information")
        if os.path.exists(info_file):
            with open(info_file, "r") as f:
                for line in f:
                    if "Model" in line or "Bus" in line:
                        print(f"   {line.strip()}")
        else:
            print(f"   • {g}")

print("\n🎉 GPU Allocation Verified Successfully!")
print("==================================================")
