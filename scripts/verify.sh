#!/usr/bin/env bash
# Lokal to'liq tekshiruv (CI bilan bir xil): bash scripts/verify.sh
# PG16 + Redis7 kerak: docker compose -f docker-compose.test.yml up -d
# yoki TEST_DATABASE_URL / TEST_REDIS_URL ni o'zingiz bering.
set -euo pipefail
cd "$(dirname "$0")/.."
export TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgres://postgres:postgres@localhost:55432/postgres}"
export TEST_REDIS_URL="${TEST_REDIS_URL:-redis://localhost:56379}"

step() { echo; echo "── $*"; }
step "npm ci";            npm ci --no-audit --no-fund
step "build";             npm run build
step "typecheck (strict)"; npm run typecheck
step "tests";             npm test
step "npm audit (runtime)"; npm audit --omit=dev --audit-level=high || echo "⚠ audit ogohlantirishi (yuqoridagi natijani ko'ring)"
if [ -f apps/web/package.json ]; then step "apps/web vite build"; npm run build -w apps/web; fi
if [ "${RUN_SIMS:-0}" = 1 ]; then step "simulyatsiyalar (sintetik)"; npm run all -w @teztype/sim; fi
echo; echo "✓ verify: hammasi o'tdi"
