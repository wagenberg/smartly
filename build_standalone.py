"""Pakker Smartly-prosjektet til én frittstående HTML-fil (dist/smartly-standalone.html)."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
INDEX = ROOT / "index.html"
OUT_DIR = ROOT / "dist"
OUT_FILE = OUT_DIR / "smartly-standalone.html"


def safe_inline_script(js: str) -> str:
    # Escape closing script tags inside JS strings/comments if present
    return re.sub(r"</(script)", r"<\/\1", js, flags=re.IGNORECASE)


def main() -> None:
    html = INDEX.read_text(encoding="utf-8")

    # Inline local stylesheet(s)
    def replace_css(match: re.Match) -> str:
        href = match.group(1)
        if href.startswith(("http://", "https://", "//")):
            return match.group(0)
        css_path = ROOT / href
        if not css_path.exists():
            raise FileNotFoundError(f"Mangler CSS-fil: {css_path}")
        css = css_path.read_text(encoding="utf-8")
        return f"<style>\n/* Inlined: {href} */\n{css}\n</style>"

    html = re.sub(r'<link\s+rel="stylesheet"\s+href="([^"]+)"\s*/?>', replace_css, html)

    # Inline local script(s) — drop defer so inline execution stays strictly ordered
    def replace_js(match: re.Match) -> str:
        src = match.group(1)
        if src.startswith(("http://", "https://", "//")):
            return match.group(0)
        js_path = ROOT / src
        if not js_path.exists():
            raise FileNotFoundError(f"Mangler JS-fil: {js_path}")
        js = safe_inline_script(js_path.read_text(encoding="utf-8"))
        return f"<script>\n/* Inlined: {src} */\n{js}\n</script>"

    html = re.sub(
        r'<script\s+(?:defer\s+)?src="([^"]+)"\s*>\s*</script>',
        replace_js,
        html,
    )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(html, encoding="utf-8")

    size_kb = OUT_FILE.stat().st_size / 1024
    # Sanity check: no leftover local src/href
    leftover_js = re.findall(r'<script[^>]+src="(?!https?://|//)([^"]+)"', html)
    leftover_css = re.findall(r'<link[^>]+rel="stylesheet"[^>]+href="(?!https?://|//)([^"]+)"', html)
    print(f"Bygget: {OUT_FILE} ({size_kb:.1f} KB)")
    if leftover_js or leftover_css:
        print(f"ADVARSEL: Uløste lokale referanser: JS={leftover_js}, CSS={leftover_css}")
        raise SystemExit(1)
    print("OK — ingen uløste lokale referanser.")


if __name__ == "__main__":
    main()
