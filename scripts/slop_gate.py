#!/usr/bin/env python3
"""Copy and asset gate for AegisJIT (stdlib only).

Scans public copy and frontend sources for phrases this project does not ship: internal ranking
language, template UI labels, fake telemetry classes, marketing verbs, a banned font family name,
and punctuation dashes (U+2013, U+2014). Also fails if any sourcemap exists in frontend/dist.

Every denylisted literal in this file is assembled from fragments, so the gate passes its own scan.
Prints one line per hit plus a per-rule summary. Exit 1 on any hit, 0 when clean.
"""

from __future__ import annotations

import argparse
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

SCAN_DIRS = ("frontend/src", "frontend/dist", "docs", "scripts")
SCAN_FILES = (
    "frontend/index.html",
    "README.md",
    "DESIGN.md",
    "PRODUCT.md",
    "SECURITY.md",
    "DATA_PROVENANCE.md",
    "tokens.json",
)
SKIP_DIR_NAMES = {"node_modules", "__pycache__", ".git"}
BINARY_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".mp4", ".webm", ".ico", ".bmp",
    ".woff", ".woff2", ".ttf", ".otf", ".eot", ".wasm", ".zip", ".gz", ".pdf", ".pyc",
}
CODE_EXTS = {".css", ".js", ".ts", ".tsx", ".mjs", ".html"}
DIST = "frontend/dist"

EM = chr(0x2014)
EN = chr(0x2013)


def j(*parts: str) -> str:
    return "".join(parts)


# (rule name, pattern, flags). Literals are split so this file never matches itself.
RULES: list[tuple[str, re.Pattern[str]]] = [
    ("glance-box", re.compile(j("At a ", "glance"), re.IGNORECASE)),
    ("static-preview", re.compile(j("Static ", "preview"), re.IGNORECASE)),
    ("pulse-class", re.compile(j("animate", "-pulse"), re.IGNORECASE)),
    ("rank", re.compile(j("Ra", "nk #"), re.IGNORECASE)),
    ("tier", re.compile(j(r"\bTi", r"er ?[0-9]"), re.IGNORECASE)),
    ("cluster", re.compile(j(r"\bClus", r"ter E\b"), re.IGNORECASE)),
    ("aspiration", re.compile(j(r"\bdr", "eam"), re.IGNORECASE)),
    ("fallback-target", re.compile(j("back", "up"), re.IGNORECASE)),
    ("ranked-ref", re.compile(j(r"\(#(?:4|5|9|1", r"3|17)\)"))),
    ("banned-font", re.compile(j(r"\bIn", r"ter\b"))),
    ("cliche", re.compile(
        r"\b(?:" + "|".join([
            j("seam", "less"), j("rob", "ust"), j("cutting", "-edge"), j("lever", "ag"),
            j("em", "power"), j("un", "leash"), j("super", "charg"), j("command ", "center"),
        ]) + r")\w*",
        re.IGNORECASE,
    )),
]
# No leading word boundary: camelCase style keys (textTrans... ) must reach the exception check.
MORPH_RE = re.compile(j("trans", r"form\w*"), re.IGNORECASE)
MORPH_ORIGIN_KEY = j("trans", "formOrigin")
DASH_RULE = "punctuation-dash"
MORPH_RULE = "cliche-" + j("trans", "form")
MAP_RULE = "sourcemap"


def is_css_or_js_token(line: str, start: int, end: int, word: str) -> bool:
    """True when the word is a CSS property, CSS function, or style API token rather than prose."""
    if word == MORPH_ORIGIN_KEY:
        return True
    after = line[end:]
    if re.match(r"\s*(?::|-|\()", after) or re.match(r"[\"']\s*:", after):
        return True
    before = line[:start]
    if before.endswith(("text-", "-", ".", "text", "Text")):
        return True
    # Three.js r187 embeds GLSL in JS strings. Match its variable names only
    # next to a declaration, operator or argument delimiter.
    stem = j("trans", "form")
    suffix = stem.capitalize()
    if word in (stem + "ed", stem + "edNormal", stem + "edTangent"):
        if before.endswith("._"):  # BufferGeometry's private JS field
            return True
        if re.match(r"\s*[+*/-]?=", after):
            return bool(re.search(r"(?:^|\b(?:vec3|const|let|var)|[;{})`])\s*$", before))
        return bool(re.search(r"(?:\bvec3|[(=*+-])\s*$", before) and re.match(r"\s*[,;).]", after))
    if word == suffix and re.search(r"\b(?:uv|map|[a-z]\w*Map)$", before[-48:]):
        return bool(re.match(r"\s*[;*.,)=]", after))
    if word in (suffix + "Direction", stem + "DirectionByInverseViewMatrix"):
        return line.split() == ["#define", "inverse" + suffix + "Direction", stem + "DirectionByInverseViewMatrix"]
    return False


JS_EXTS = {".js", ".mjs", ".ts", ".tsx"}
CODE_TOKEN_OPEN = set("`'\"|/(")
CODE_TOKEN_CLOSE = set("`'\"|/)")
IGNORED_CODE_TOKENS: list[str] = []


def is_delimited_code_token(line: str, start: int, end: int) -> bool:
    """True when the word is a whole single-token literal or regex alternative, such as an HTML
    attribute name in a framework lookup table or a CSS property name inside a regex alternation.
    Copy is prose, so it never sits alone between code delimiters."""
    before = line[start - 1] if start > 0 else ""
    after = line[end] if end < len(line) else ""
    return before in CODE_TOKEN_OPEN and after in CODE_TOKEN_CLOSE


def iter_targets(root: Path):
    for rel in SCAN_DIRS:
        base = root / rel
        if not base.is_dir():
            continue
        for path in sorted(base.rglob("*")):
            if path.is_file() and not any(part in SKIP_DIR_NAMES for part in path.relative_to(root).parts):
                yield path
    for rel in SCAN_FILES:
        path = root / rel
        if path.is_file():
            yield path


def read_text(path: Path) -> str | None:
    if path.suffix.lower() in BINARY_EXTS:
        return None
    try:
        data = path.read_bytes()
    except OSError:
        return None
    if b"\x00" in data:
        return None
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return None


def snippet(line: str, col: int, width: int = 100) -> str:
    lo = max(0, col - width // 2)
    s = line[lo:lo + width].strip()
    return s.replace("\t", " ")


def scan_file(root: Path, path: Path, text: str) -> list[tuple[str, str, int, str]]:
    rel = path.relative_to(root).as_posix()
    in_dist = rel.startswith(DIST + "/")
    check_dashes = not in_dist or rel == f"{DIST}/index.html"
    is_code = path.suffix.lower() in CODE_EXTS
    is_js = path.suffix.lower() in JS_EXTS
    hits: list[tuple[str, str, int, str]] = []
    for lineno, line in enumerate(text.splitlines(), start=1):
        for name, rx in RULES:
            for m in rx.finditer(line):
                if name == "cliche" and is_js and is_delimited_code_token(line, m.start(), m.end()):
                    IGNORED_CODE_TOKENS.append(f"{rel}:{lineno}: {m.group(0)}")
                    continue
                hits.append((name, rel, lineno, snippet(line, m.start())))
        for m in MORPH_RE.finditer(line):
            if is_code and is_css_or_js_token(line, m.start(), m.end(), m.group(0)):
                continue
            if is_js and is_delimited_code_token(line, m.start(), m.end()):
                IGNORED_CODE_TOKENS.append(f"{rel}:{lineno}: {m.group(0)}")
                continue
            hits.append((MORPH_RULE, rel, lineno, snippet(line, m.start())))
        if check_dashes:
            for ch in (EM, EN):
                col = line.find(ch)
                if col != -1:
                    hits.append((DASH_RULE, rel, lineno, snippet(line, col)))
    return hits


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fail on banned copy, punctuation dashes, and published sourcemaps.")
    parser.add_argument("--root", default=str(ROOT), help="repository root (default: this repo)")
    parser.add_argument("--quiet", action="store_true", help="print only the summary")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()

    hits: list[tuple[str, str, int, str]] = []
    scanned = 0
    for path in iter_targets(root):
        text = read_text(path)
        if text is None:
            continue
        scanned += 1
        hits.extend(scan_file(root, path, text))

    dist = root / DIST
    if dist.is_dir():
        for path in sorted(dist.rglob("*.map")):
            hits.append((MAP_RULE, path.relative_to(root).as_posix(), 0, "sourcemap published in build output"))

    if not args.quiet:
        for name, rel, lineno, text in hits:
            print(f"{rel}:{lineno}: {name}: {text}")

    counts = Counter(name for name, *_ in hits)
    all_rules = [name for name, _ in RULES] + [MORPH_RULE, DASH_RULE, MAP_RULE]
    if IGNORED_CODE_TOKENS:
        print(f"ignored {len(IGNORED_CODE_TOKENS)} delimited code token(s) in JS (not copy):")
        for t in IGNORED_CODE_TOKENS:
            print(f"  {t}")
    print("slop gate summary:")
    for name in all_rules:
        print(f"  {name:20s} {counts.get(name, 0)}")
    files_hit = len({rel for _, rel, _, _ in hits})
    status = "FAIL" if hits else "PASS"
    print(f"slop gate {status}: {len(hits)} hit(s) in {files_hit} file(s), {scanned} text file(s) scanned")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
