#!/usr/bin/env bash
# Samples EC2 host CPU/RAM/swap, Docker container resource usage, PostgreSQL
# connection states (HikariCP pool usage), and Redis activity during k6 tests.
#
# Usage on Ubuntu EC2 (from TaskBridge repo root):
#   chmod +x performance-tests/monitor-ec2.sh
#   ./performance-tests/monitor-ec2.sh 5 ec2-10vu-metrics.log

set -euo pipefail

INTERVAL="${1:-5}"
OUT_FILE="${2:-ec2-perf-$(date -u +%Y%m%dT%H%M%SZ).log}"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

PG_USER="${POSTGRES_DB_USER:-postgres}"
PG_CONTAINER="$(docker compose ps -q postgres 2>/dev/null || true)"
REDIS_CONTAINER="$(docker compose ps -q redis 2>/dev/null || true)"

echo "Recording metrics every ${INTERVAL}s to ${OUT_FILE} (Ctrl+C to stop)..."

while true; do
  {
    echo "============================================================"
    echo "TIMESTAMP_UTC: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "--- HOST MEMORY & SWAP (MB) ---"
    free -m
    echo "--- HOST CPU & SWAP IO (vmstat) ---"
    vmstat 1 2 | tail -n 1
    echo "--- DOCKER CONTAINER RESOURCES ---"
    docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.NetIO}}"

    if [ -n "${PG_CONTAINER}" ]; then
      echo "--- POSTGRESQL CONNECTIONS BY DB & STATE ---"
      docker exec "${PG_CONTAINER}" psql -U "${PG_USER}" -d postgres -t -A -F $'\t' -c \
        "SELECT datname, COALESCE(state, 'background'), count(*), max(EXTRACT(EPOCH FROM (clock_timestamp() - query_start)))::numeric(10,3) AS max_age_s FROM pg_stat_activity WHERE datname IS NOT NULL GROUP BY datname, state ORDER BY datname, state;" || true
    fi

    if [ -n "${REDIS_CONTAINER}" ]; then
      echo "--- REDIS CLIENTS / OPS / MEMORY ---"
      docker exec "${REDIS_CONTAINER}" redis-cli INFO | grep -E "^(connected_clients:|instantaneous_ops_per_sec:|used_memory_human:|total_commands_processed:)" || true
    fi
    echo ""
  } | tee -a "${OUT_FILE}"

  sleep "${INTERVAL}"
done
