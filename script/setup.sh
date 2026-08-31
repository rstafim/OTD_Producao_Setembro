#!/usr/bin/env bash
# One-time environment setup for OTD Logistics on Replit.
# Run this after cloning/importing the project before starting the server.
#
# Prerequisites:
#   - DATABASE_URL must be set (Replit provides this automatically)
#   - Node.js 20 and postgresql-16 modules must be active in .replit

set -e

echo "==> Installing Node dependencies..."
npm install

echo "==> Enabling PostGIS extension..."
psql "$DATABASE_URL" -c "CREATE EXTENSION IF NOT EXISTS postgis;"

echo "==> Running database migrations..."
for f in \
  migrations/0000_baseline_db.sql \
  migrations/0001_schema_sync.sql \
  migrations/0002_productive_bulldozer.sql \
  migrations/0003_schema_sync.sql \
  migrations/0004_add_damage_reports.sql \
  migrations/0005_schema_sync.sql \
  migrations/0006_schema_sync.sql \
  migrations/0007_moaning_harpoon.sql
do
  echo "  -> $f"
  sed 's/--> statement-breakpoint/;/g' "$f" | psql "$DATABASE_URL"
done

echo "==> Setup complete. Run 'npm run dev' to start the application."
