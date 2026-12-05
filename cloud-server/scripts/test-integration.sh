#!/usr/bin/env bash
set -euo pipefail

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required for the isolated server integration test database." >&2
  exit 1
fi

container="mailbit-test-${RANDOM}-${RANDOM}"
redis_container="$container-redis"
cleanup() {
  docker rm --force "$container" "$redis_container" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

docker run --detach --rm \
  --name "$container" \
  --env POSTGRES_DB=mailbit_test \
  --env POSTGRES_USER=postgres \
  --env POSTGRES_PASSWORD=postgres \
  --publish 127.0.0.1::5432 \
  postgres:16-alpine >/dev/null

docker run --detach --rm --name "$redis_container" \
  --tmpfs /data --publish 127.0.0.1::6379 redis:7-alpine \
  redis-server --save "" --appendonly no >/dev/null
redis_port="$(docker port "$redis_container" 6379/tcp | sed 's/.*://')"
export CATEGORIZATION_REDIS_URL="redis://127.0.0.1:${redis_port}"

port="$(docker port "$container" 5432/tcp | sed 's/.*://')"
export DATABASE_URL="postgres://postgres:postgres@127.0.0.1:${port}/mailbit_test"
export BETTER_AUTH_SECRET="mailbit-disposable-integration-test-secret-32chars"
export BETTER_AUTH_URL="http://localhost:3000"
export MAILBIT_TEST_RUNNER=1
export AI_CLASSIFICATION_MAX_MICROS=10000
export AI_PROPOSAL_MAX_MICROS=25000
unset STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET STRIPE_PLUS_PRICE_ID STRIPE_PRO_PRICE_ID BILLING_RETURN_URL
export GOOGLE_CLIENT_ID="mailbit-fixture-google"
export GOOGLE_CLIENT_SECRET="mailbit-fixture-google-secret"
export MICROSOFT_CLIENT_ID="mailbit-fixture-microsoft"
export MICROSOFT_CLIENT_SECRET="mailbit-fixture-microsoft-secret"
export CORS_ORIGIN="http://localhost:1420"
unset AI_GATEWAY_API_KEY VERCEL_OIDC_TOKEN

ready=0
for _ in $(seq 1 60); do
  if docker exec "$container" pg_isready -U postgres -d mailbit_test >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
if [[ "$ready" != 1 ]]; then
  echo "Disposable PostgreSQL did not become ready." >&2
  exit 1
fi

bun --no-env-file run db:push
bun --no-env-file test "$@"
