#!/usr/bin/env python3
"""Confidentiality scanner for the AegisJIT repo (stdlib only).

Flags, per text file:
  * email addresses outside RFC 2606 / RFC 6761 reserved domains
  * secret key material (cloud keys, private keys, API tokens, quoted secrets)
  * banned employer / vendor strings and hidden personal URL tokens
  * AI attribution footers

Sensitive tokens are stored base64-encoded so this file contains no raw
literals and passes its own scan. Exit code 1 on any hit, 0 when clean.
"""

from __future__ import annotations

import argparse
import base64
import os
import re
import sys
from pathlib import Path

DEFAULT_ROOT = Path(__file__).resolve().parent.parent

SKIP_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    ".pytest_cache",
    "dist",
    "build",
    ".mypy_cache",
    ".ruff_cache",
}
SKIP_REL_DIRS = {"frontend/dist"}

BINARY_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".tiff",
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    ".db", ".sqlite", ".sqlite3", ".pyc", ".pyo", ".so", ".dll", ".dylib", ".exe",
    ".zip", ".gz", ".tgz", ".bz2", ".xz", ".7z", ".tar", ".jar", ".whl",
    ".pdf", ".mp3", ".mp4", ".mov", ".webm", ".wav",
}
MAX_BYTES = 5 * 1024 * 1024


def _decode(items: list[str]) -> list[str]:
    return [base64.b64decode(s).decode("utf-8") for s in items]


# Banned employer / vendor strings and hidden personal URL tokens (base64).
BANNED_TOKENS = _decode([
    "bGFzaGJ5a2FyYXYy",
    "Y29hY2hjYXJlZXIyNg==",
    "c3RhaW5sZXNzLWNsYXVkZQ==",
    "d2ViZWRp",
    "ZGF0YXRyYW5z",
])

# AI attribution footers (base64).
AI_ATTRIBUTION = _decode([
    "Q28tQXV0aG9yZWQtQnk=",
    "R2VuZXJhdGVkIGJ5IENsYXVkZQ==",
    "R2VuZXJhdGVkIHdpdGggQ2xhdWRl",
    "R2VuZXJhdGVkIHdpdGggW0NsYXVkZSBDb2RlXQ==",
    "bm9yZXBseUBhbnRocm9waWMuY29t",
])

BANNED_RE = [(t, re.compile(re.escape(t), re.IGNORECASE)) for t in BANNED_TOKENS]
AI_RE = [(t, re.compile(re.escape(t), re.IGNORECASE)) for t in AI_ATTRIBUTION]

EMAIL_RE = re.compile(
    r"(?<![A-Za-z0-9._%+\-/:])"
    r"([A-Za-z0-9][A-Za-z0-9._%+\-]*)@"
    r"((?:[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?\.)+([A-Za-z]{2,}))\b"
)
SAFE_TLDS = {"example", "invalid", "test", "localhost"}
SAFE_DOMAINS = {"example.com", "example.org", "example.net"}
# TLD-like suffixes that are really file extensions (e.g. icon@2x.png).
FILE_EXT_TLDS = {
    "png", "jpg", "jpeg", "gif", "svg", "webp", "ico", "js", "mjs", "cjs", "ts", "tsx", "jsx",
    "css", "scss", "py", "json", "md", "html", "txt", "yml", "yaml", "toml", "lock",
}

SECRET_PATTERNS = [
    ("aws_access_key_id", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("private_key", re.compile(r"-{5}BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-{5}")),
    ("openai_style_key", re.compile(r"\bsk-[A-Za-z0-9]{20,}")),
    ("github_token", re.compile(r"\bghp_[A-Za-z0-9]{36}\b")),
    ("slack_token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}")),
]
GENERIC_SECRET_RE = re.compile(
    r"(api[_-]?key|secret|password|passwd)\s*[:=]\s*['\"]([^'\"\s]{12,})['\"]",
    re.IGNORECASE,
)
PLACEHOLDER_HINTS = (
    "example", "placeholder", "changeme", "change-me", "change_me", "dummy", "redacted",
    "your", "xxxx", "****", "<", "${", "{{", "mock", "fake", "synthetic", "test",
)


def is_safe_email_domain(domain: str) -> bool:
    d = domain.lower().rstrip(".")
    tld = d.rsplit(".", 1)[-1]
    if tld in SAFE_TLDS:
        return True
    return any(d == s or d.endswith("." + s) for s in SAFE_DOMAINS)


def is_skipped_dir(rel_dir: str, name: str) -> bool:
    if name in SKIP_DIRS:
        return True
    rel = f"{rel_dir}/{name}" if rel_dir else name
    return rel in SKIP_REL_DIRS


def read_text(path: Path) -> str | None:
    if path.suffix.lower() in BINARY_EXTS:
        return None
    try:
        if path.stat().st_size > MAX_BYTES:
            return None
        data = path.read_bytes()
    except OSError:
        return None
    if b"\x00" in data:
        return None
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return None


def snippet(line: str, limit: int = 120) -> str:
    s = line.strip()
    return s if len(s) <= limit else s[: limit - 3] + "..."


def scan_line(line: str) -> list[str]:
    cats: list[str] = []
    ai_hit = False
    for _tok, rx in AI_RE:
        if rx.search(line):
            ai_hit = True
            break
    if ai_hit:
        cats.append("ai_attribution")

    for _tok, rx in BANNED_RE:
        if rx.search(line):
            cats.append("banned_token")
            break

    for m in EMAIL_RE.finditer(line):
        email = m.group(0)
        domain, tld = m.group(2), m.group(3).lower()
        if tld in FILE_EXT_TLDS:
            continue
        # git@host:org/repo style SSH remotes
        end = m.end()
        if end < len(line) and line[end] == ":" and m.group(1).lower() == "git":
            continue
        if is_safe_email_domain(domain):
            continue
        if ai_hit and any(email.lower() == t.lower() for t in AI_ATTRIBUTION):
            continue
        cats.append("email")
        break

    for name, rx in SECRET_PATTERNS:
        if rx.search(line):
            cats.append(f"secret:{name}")
    for m in GENERIC_SECRET_RE.finditer(line):
        value = m.group(2).lower()
        if any(h in value for h in PLACEHOLDER_HINTS):
            continue
        cats.append("secret:generic_assignment")
        break
    return cats


def iter_files(root: Path):
    for dirpath, dirnames, filenames in os.walk(root):
        rel_dir = os.path.relpath(dirpath, root)
        rel_dir = "" if rel_dir == "." else rel_dir.replace(os.sep, "/")
        dirnames[:] = sorted(d for d in dirnames if not is_skipped_dir(rel_dir, d))
        for fn in sorted(filenames):
            yield Path(dirpath) / fn


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Scan the repo for confidentiality leaks.")
    ap.add_argument("--root", default=str(DEFAULT_ROOT), help="directory to scan (default: repo root)")
    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"error: root {root} is not a directory", file=sys.stderr)
        return 2

    hits = 0
    scanned = 0
    for path in iter_files(root):
        if path.is_symlink():
            continue
        text = read_text(path)
        if text is None:
            continue
        scanned += 1
        rel = path.relative_to(root).as_posix()
        for lineno, line in enumerate(text.splitlines(), start=1):
            for cat in scan_line(line):
                hits += 1
                print(f"{rel}:{lineno}: {cat}: {snippet(line)}")

    status = "FAIL" if hits else "PASS"
    print(f"confidentiality scan {status}: {hits} hit(s) across {scanned} text file(s) under {root}")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
