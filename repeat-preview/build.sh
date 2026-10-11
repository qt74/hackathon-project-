#!/usr/bin/env bash
# Bundles the preview to a single self-contained file named repeat.html.
# The skill's bundler always emits bundle.html, so rename it here rather than by hand —
# publishing a differently-named file without passing the existing artifact URL would
# create a second artifact instead of updating the current one.
set -euo pipefail
SKILL="/root/.claude/skills/synced/43b9dc60-18e1-439d-9400-e2f88016778d_7a129fb1-a0be-4e2d-9609-420fbf8b4743/web-artifacts-builder/scripts/bundle-artifact.sh"
bash "$SKILL"
mv -f bundle.html repeat.html
echo "✅ repeat.html ($(du -h repeat.html | cut -f1))"
