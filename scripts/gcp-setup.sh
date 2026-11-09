#!/usr/bin/env bash
set -euo pipefail

#
# Automates the two parts of Google Cloud setup that Google actually
# exposes an API for: creating the project and enabling the Sheets/Drive
# APIs on it. The rest — the OAuth consent screen and the client ID
# itself — has no supported API or Terraform resource as of this
# writing. The one that used to exist (the IAP OAuth Admin API, behind
# `gcloud iap oauth-brands`/`oauth-clients`) was shut down for good on
# March 19, 2026, and even before that it only produced internal-only,
# IAP-locked clients with no way to set JavaScript origins — never
# actually usable for a public single-page app like this one. So this
# script gets you to the point where the remaining console steps in
# README.md ("Google Cloud setup", steps 3 onward) are the only thing
# left, rather than pretending to remove them.
#
# Usage: ./scripts/gcp-setup.sh [project-id]
# If no project-id is given, one is generated as bizlog-<random>.
#

if ! command -v gcloud >/dev/null 2>&1; then
  echo "gcloud CLI not found — install it first: https://cloud.google.com/sdk/docs/install" >&2
  exit 1
fi

PROJECT_ID="${1:-bizlog-$(date +%s | tail -c 6)}"

echo "==> Creating project: $PROJECT_ID"
gcloud projects create "$PROJECT_ID" --name="Bizlog" --set-as-default

echo "==> Enabling Google Sheets API, Google Drive API and Google Picker API"
gcloud services enable \
  sheets.googleapis.com \
  drive.googleapis.com \
  picker.googleapis.com \
  --project="$PROJECT_ID"

cat <<EOF

Done what's automatable. Project "$PROJECT_ID" exists with the Sheets, Drive and Picker APIs enabled.

Everything from here is console-only — Google doesn't expose an API for
OAuth consent screen configuration or client creation. Continue at:

  https://console.cloud.google.com/auth/branding?project=$PROJECT_ID

...and follow steps 3 onward in README.md's "Google Cloud setup" section. (The
Picker API is only used by the optional Drive attachment button; the README
says how to set up its API key.)
EOF
