# ⚡ CampuShare: Zero-Configuration LAN Setup

With this system:
- **No IP addresses** to look up when Wi-Fi changes (uses `campushare.local`).
- **No tokens to copy** across computers.
- **Worker types NOTHING**: Master approves new worker laptops directly from the web dashboard with 1 click!

---

## 🖥️ 1. Master Setup (Your Laptop)

### Starting the Master:
Simply double-click:
```text
start-master.bat
```
*(Starts Docker, broadcasts `campushare.local`, and opens your dashboard at `http://localhost:3000`)*.

---

## 💻 2. Worker Setup (Contributor Laptops)

### Starting the Worker:
1. Make sure the worker laptop is connected to the **same Wi-Fi**.
2. Double-click:
   ```text
   start-worker.bat
   ```
3. The **CampuShare Worker Desktop App** opens and automatically sends a join request to Master.
4. **On Master's Dashboard (`http://localhost:3000`)**:
   A shiny banner pops up:
   > 🔔 **New Worker Device Requesting Access**  
   > *DESKTOP-ABC • 8 CPU Cores • 16 GB RAM • RTX 3060*  
   > `[ Approve Node ]`  `[ Decline ]`
5. Click **[ Approve Node ]** on the Master Dashboard!
6. **Done!** The Worker PC activates automatically and immediately starts sharing idle compute power.

---

## ⚡ What if the Wi-Fi changes?
**You do not need to configure anything manually!** The Master side is now 100% automated:

1. **Real-Time Network Daemon**: When you run `start-master.bat`, a background network monitor watches for network changes.
2. **Auto-Configuration of IP**: The moment you switch Wi-Fi (or router assigns a new IP), Master automatically:
   - Detects the new active Wi-Fi IP.
   - Re-writes [agent/.env](file:///d:/gsjun/Desktop/campus-grid2/agent/.env) with the new scheduler and redis URLs.
   - Updates root [.env](file:///d:/gsjun/Desktop/campus-grid2/.env) CORS permissions.
3. **LAN Auto-Discovery Beacon**: Master broadcasts a lightweight UDP beacon on port `35353` every 2 seconds.
4. **Worker Auto-Reconnection**: 
   - When workers launch, they automatically detect the Master's new IP on the Wi-Fi.
   - If Wi-Fi changes mid-session, worker heartbeats automatically detect the move, discover the new IP, and reconnect!
   - Workers also have a **⚡ Auto-Find** button on their GUI for instant 1-click detection anytime.








Here are the exact, step-by-step instructions to turn your idle PC into a CampuShare worker node:

---

### Step 1: Prerequisites on the Idle PC (One-Time)
Make sure the idle PC has these 3 things:
1. **Connected to the same Wi-Fi** as your Master laptop.
2. **[Python 3.10+](https://www.python.org/downloads/)** installed *(make sure the checkbox **"Add Python to PATH"** was checked during installation)*.
3. **[Docker Desktop](https://www.docker.com/products/docker-desktop/)** installed and running *(the whale icon should be green/active in the system tray)*.

---

### Step 2: Copy the `agent` Folder to the Idle PC
You only need the `agent` folder on the idle PC.

- **Option A (USB Drive or Shared Drive)**:  
  Copy the `agent` folder from your Master PC onto a USB drive, and paste it onto the Desktop of the idle PC.
- **Option B (Git Clone)**:  
  If the repository is on GitHub:
  ```powershell
  git clone <YOUR_REPO_URL>
  cd campus-grid2/agent
  ```

---

### Step 3: Run the Worker Launcher
On the idle PC:
1. Open the `agent` folder.
2. Double-click:
   ```text
   start-worker.bat
   ```
*(On the very first launch, it will automatically install the lightweight GUI and networking libraries in the background, then launch the app).*

---

### Step 4: Click "Start Sharing"
When the **CampuShare Worker** window opens on the idle PC:
1. Click the big green button:
   ```text
   ▶ START SHARING COMPUTE
   ```
2. The badge at the top will turn amber:
   ```text
   ● WAITING FOR MASTER APPROVAL...
   ```
   *(The idle PC has now announced itself to your Master laptop over the Wi-Fi).*

---

### Step 5: Approve from Your Master Laptop
1. Look at your Master laptop's dashboard at:
   ```text
   http://localhost:3000
   ```
2. A banner will immediately slide into view at the top of the screen:
   > 🔔 **New Worker Device Requesting Access**  
   > *[Your-Idle-PC-Name] • 8 Cores • 16 GB RAM • RTX 3060*  
   > `[ Approve Node ]` `[ Decline ]`
3. Click **[ Approve Node ]**!

---

### 🎉 That's It!
- Within 1–2 seconds, the idle PC's desktop window turns green:
  ```text
  ● ONLINE (IDLE)
  ```
- Your idle PC is now officially part of your campus supercomputer grid.
- Whenever you submit a job (like `ubeer:latest`), it will execute inside Docker on this idle PC and stream live progress back to your dashboard!