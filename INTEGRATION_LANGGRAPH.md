# Connecting an External MERN + LangGraph IDE to CampuShare RAM

If you have a separate **MERN + LangGraph + Socket.IO** AI IDE project, you can replace its paid cloud AI APIs (OpenAI / Gemini / Anthropic) with **CampuShare's RAM-pooled laptops** in 5 lines of code.

## 1. Start the CampuShare AI Cluster
1. Run `start-master.bat` on the Master laptop.
2. Connect worker laptops via `agent/start-worker.bat`.
3. In CampuShare UI → **AI Cluster**, start **`qwen2.5-coder-7b`** or **`14b`** (recommended for LangGraph structured tool calling).

## 2. Point LangGraph to CampuShare (`/llm/v1`)

### Node.js / Express Project Service (`@langchain/openai`)
```js
import { ChatOpenAI } from "@langchain/openai";

export const llm = new ChatOpenAI({
  model: "local-model",
  temperature: 0.2,
  apiKey: "campushare-local",
  configuration: {
    baseURL: process.env.CAMPUSHARE_LLM_URL || "http://localhost:8000/llm/v1",
  },
});
```

### Python LangGraph (`langchain_openai`)
```python
import os
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(
    model="local-model",
    temperature=0.2,
    api_key="campushare-local",
    base_url=os.getenv("CAMPUSHARE_LLM_URL", "http://localhost:8000/llm/v1"),
)
```

### Environment Variable (`.env` in your MERN Project Service)
```env
CAMPUSHARE_LLM_URL=http://<CAMPUSHARE_MASTER_LAN_IP>:8000/llm/v1
```

Everything else in your MERN IDE (MongoDB, Redis, Firebase Auth, Socket.IO file streaming, Monaco/code editor, and `iframe` preview) stays unchanged — only the LLM brain runs on your connected laptops' RAM.
