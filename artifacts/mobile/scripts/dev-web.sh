#!/bin/bash
# Serve from existing static build if available, rebuild only when needed.

set -e

CLERK_PROXY_URL_VALUE=""
if [ -n "${CLERK_PROXY_URL}" ]; then
  CLERK_PROXY_URL_VALUE="https://${REPLIT_DEV_DOMAIN}${CLERK_PROXY_URL}"
fi

if [ -f "static-build/index.html" ]; then
  echo "Using existing static build..."
else
  echo "Building Expo web bundle (first time)..."
  EXPO_PUBLIC_DOMAIN="${REPLIT_DEV_DOMAIN}" \
  EXPO_PUBLIC_REPL_ID="${REPL_ID}" \
  EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY="${CLERK_PUBLISHABLE_KEY}" \
  EXPO_PUBLIC_CLERK_PROXY_URL="${CLERK_PROXY_URL_VALUE}" \
    pnpm exec expo export --platform web --output-dir static-build --no-bytecode
fi

echo "Starting static server on port ${PORT:-18115}..."
exec node server/serve.js
