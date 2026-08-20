#!/usr/bin/env bash
# Wraps src/app.html (the artifact-ready page body) into a standalone
# index.html that can be served by any static host.
set -euo pipefail
{
  cat <<'HEAD'
<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="description" content="Career Compass — a free, private career guidance app in Arabic and English. Take the interest assessment, explore 20 career paths, follow a learning plan, and build a CV.">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#EDF1F4" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0B141B" media="(prefers-color-scheme: dark)">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta property="og:title" content="Career Compass">
<meta property="og:description" content="Free, private career guidance in Arabic and English.">
<meta property="og:type" content="website">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='none' stroke='%23B07C1D' stroke-width='2'/%3E%3Cpath d='M22.4 9.6 18 18 9.6 22.4 14 14z' fill='%23B07C1D'/%3E%3C/svg%3E">
<style>*{margin:0}</style>
HEAD
  cat src/app.html
  printf '\n</body>\n</html>\n'
} > index.html
# The <title>/<link>/<style> from src/app.html live in <head>; the rest is body.
python3 - <<'PY'
import re
p = "index.html"
s = open(p, encoding="utf-8").read()
i = s.index('<a class="skip-link"')
open(p, "w", encoding="utf-8").write(s[:i] + '</head>\n<body>\n' + s[i:])
PY
echo "built index.html ($(wc -c < index.html) bytes)"
