#!/bin/bash
# Serve from existing static build if available, rebuild only when needed.

set -e

if [ -f "static-build/index.html" ]; then
  echo "Using existing static build..."
else
  echo "Building Expo web bundle (first time)..."
  EXPO_PUBLIC_DOMAIN="${REPLIT_DEV_DOMAIN}" pnpm exec expo export --platform web --output-dir static-build --no-bytecode
fi

echo "Starting static server on port ${PORT:-18115}..."
exec node server/serve.js
