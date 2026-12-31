# FreeLeech entry point (PyInstaller). Avvia il backend locale e apre il pannello.
# Se un'istanza è già attiva sulla porta, si limita ad aprire il browser.
import socket
import sys
import threading
import time
import webbrowser
from pathlib import Path

PORT = 8793
URL = f"http://127.0.0.1:{PORT}"


def _already_running() -> bool:
    try:
        with socket.create_connection(("127.0.0.1", PORT), timeout=1):
            return True
    except OSError:
        return False


def main() -> None:
    if _already_running():
        webbrowser.open(URL)
        return
    if getattr(sys, "frozen", False):
        # le finestre di errore non devono finire in un console nascosta
        import os
        os.environ.setdefault("FREELEECH_DIR", "")  # lascia decidere alle settings
    import uvicorn
    from main import app

    def _open() -> None:
        for _ in range(50):
            time.sleep(0.2)
            if _already_running():
                webbrowser.open(URL)
                return

    threading.Thread(target=_open, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
