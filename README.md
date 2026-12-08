# TezType monorepo

| Papka | Nima |
|---|---|
| `packages/teztype-core` | jang yadrosi (v1.0-rc o‘zgarishlari — `docs/release` ga qarang) |
| `packages/teztype-dictionary` | lug‘at, filtr, to‘plam (v1.0-rc o‘zgarishlari — `docs/release` ga qarang) |
| `packages/teztype-matchmaking` | Glicko-2, MB, navbat (v1.0-rc o‘zgarishlari — `docs/release` ga qarang) |
| `packages/teztype-bot-ai` | 6 darajali bot + **v1.1**: `sessionlog.ts`, `calibration.ts` (soya bot), `digraph.ts` |
| `packages/teztype-protocol` | **yangi**: WS protokoli + mijoz |
| `apps/api` | **yangi**: server-authoritative backend → [apps/api/README.md](apps/api/README.md) |
| `tools/sim` | **v1.0**: audit simulyatsiyalari (sintetik): `npm run all -w @teztype/sim` |
| `docs/release` | **v1.0**: reliz chek-listi va tayyorlik hisoboti |
| `apps/web` | **v1.1 yangi**: React + Vite + Zustand veb-ilova → [apps/web/README.md](apps/web/README.md) |

```bash
docker compose up --build                 # PostgreSQL + Redis + API → http://localhost:3000
npm install && npm run build && npm test  # barcha paketlar + API testlari (TEST_DATABASE_URL / TEST_REDIS_URL)
cd apps/web && npm test && npm run build  # faqat veb-ilova (paketlar dist i shart emas)
npm run dev:web                           # http://localhost:5173
```

```bash
bash scripts/verify.sh                    # CI bilan bir xil to'liq tekshiruv (PG16 + Redis7 kerak)
METRICS_TOKEN=... bash scripts/smoke.sh http://localhost:3000   # ishlayotgan API ni tekshirish
```

CI: `.github/workflows/ci.yml`. Production namuna: `docker-compose.prod.yml`.
