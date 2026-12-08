#!/usr/bin/env bash
# Ishlayotgan API'ni tekshiradi: bash scripts/smoke.sh [http://localhost:3000]
# METRICS_TOKEN muhit o'zgaruvchisi /metrics uchun ishlatiladi.
set -euo pipefail
API="${1:-${API_URL:-http://localhost:3000}}"
fail() { echo "✗ $*" >&2; exit 1; }

curl -fsS "$API/health/live" >/dev/null || fail "/health/live"
echo "✓ /health/live"
code=$(curl -s -o /dev/null -w '%{http_code}' "$API/health")
[ "$code" = 200 ] || fail "/health -> $code (drain yoki DB/Redis yo'q)"
echo "✓ /health"

if [ -n "${METRICS_TOKEN:-}" ]; then
  noauth=$(curl -s -o /dev/null -w '%{http_code}' "$API/metrics")
  [ "$noauth" = 401 ] || [ "$noauth" = 403 ] || fail "/metrics tokensiz $noauth qaytardi (401/403 kutilgan)"
  echo "✓ /metrics tokensiz yopiq ($noauth)"
  m=$(curl -fsS -H "authorization: Bearer $METRICS_TOKEN" "$API/metrics") || fail "/metrics token bilan"
  for k in teztype_ws_connections teztype_battles_active teztype_mm_wait_seconds; do
    grep -q "$k" <<<"$m" || fail "metrika yo'q: $k"
  done
  echo "✓ /metrics (asosiy metrikalar bor)"
fi

API_URL="$API" timeout 90 npx tsx apps/api/scripts/demo-client.ts || fail "demo bot jangi"
echo "✓ demo bot jangi tugadi"
