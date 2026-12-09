"""Idempotent KRA navigation repair for RaceOn. No prediction or data changes."""
import re
from pathlib import Path

def repair_html(text):
    pattern = r'<button\b(?=[^>]*\bid="kraPopup")[^>]*>(.*?)</button>'
    matches = list(re.finditer(pattern, text, flags=re.S))
    if not matches:
        if re.search(r'<a\b(?=[^>]*\bid="kraPopup")(?=[^>]*\bhref="/kra")[^>]*>', text):
            return text
        raise ValueError("KRA control not found")
    if len(matches) != 1:
        raise ValueError("Ambiguous KRA control")
    m = matches[0]
    link = '<a id="kraPopup" class="btn ghost kra-btn" href="/kra" title="KRA 경주성적 뷰어 — 같은 탭에서 이동">' + m.group(1) + '</a>'
    return text[:m.start()] + link + text[m.end():]

def apply(root):
    p = Path(root) / "static" / "index.html"
    original = p.read_text(encoding="utf-8")
    fixed = repair_html(original)
    if fixed != original:
        backup = p.with_name(p.name + ".kra-v32.bak")
        if backup.exists():
            raise FileExistsError("Existing backup: " + str(backup))
        backup.write_text(original, encoding="utf-8")
        tmp = p.with_name(p.name + ".kra-v32.tmp")
        tmp.write_text(fixed, encoding="utf-8")
        tmp.replace(p)
    return fixed != original

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("app_root", help="Existing infoapp directory")
    print("changed:", apply(parser.parse_args().app_root))
