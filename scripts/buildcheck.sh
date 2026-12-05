#!/usr/bin/env bash
# Build a copy of the working tree in .buildcheck/ (uses this folder's node_modules) without touching the live .next.
# Run before deploying: a failed build in the deploy step can take the site down. Usage: bash scripts/buildcheck.sh
set -e
cd "$(dirname "$0")/.."
rm -rf .buildcheck && mkdir .buildcheck
git ls-files -co --exclude-standard | grep -v '^data/\|^\.buildcheck/\|^package-lock.json$' | tar -cf - -T - | tar -xf - -C .buildcheck
status=0
(cd .buildcheck && npx next build) || status=$?
rm -rf .buildcheck
exit $status
