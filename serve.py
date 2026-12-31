"""Starter en lokal HTTP-server for Smartly og åpner nettleseren."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from pathlib import Path
import argparse
import socket
import webbrowser

ROOT = Path(__file__).resolve().parent


def find_free_port(preferred: int = 8080) -> int:
    for port in range(preferred, preferred + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Kjør Smartly Backtest Lab lokalt.")
    parser.add_argument("--port", type=int, default=8080, help="Ønsket port (standard: 8080)")
    parser.add_argument("--no-browser", action="store_true", help="Ikke åpne nettleser automatisk")
    args = parser.parse_args()

    port = find_free_port(args.port)
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT))
    server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    actual_port = server.server_address[1]
    url = f"http://127.0.0.1:{actual_port}/index.html"
    print(f"Smartly Backtest Lab kjører på {url}  (Trykk Ctrl+C for å stoppe)")
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopper server...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
