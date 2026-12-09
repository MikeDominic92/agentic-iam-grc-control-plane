"""Boot AegisJIT (API + built UI) on http://127.0.0.1:${PORT:-8000} in zero-key mock mode."""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def main() -> None:
    os.environ.setdefault("APP_LLM_MODE", "mock")
    os.environ.setdefault("APP_DEFAULT_PROFILE", "conductorone-agentic-iga")
    os.environ.setdefault("DATABASE_URL", "sqlite:///./aegisjit_demo.db")
    import uvicorn

    port = int(os.getenv("PORT", "8000"))
    print(f"AegisJIT listening on http://127.0.0.1:{port}  (llm_mode={os.environ['APP_LLM_MODE']})")
    uvicorn.run("backend.app.main:app", host="127.0.0.1", port=port, log_level=os.getenv("LOG_LEVEL", "info"))


if __name__ == "__main__":
    main()
