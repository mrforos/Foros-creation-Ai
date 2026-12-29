#!/usr/bin/env bash
set -euo pipefail

# Direct Signed Release Builder for Foros Creation AI
# Usage:
#   ./build-signed-release.sh aab    -> Generates signed app-release.aab (Play Store)
#   ./build-signed-release.sh apk    -> Generates signed app-release.apk (Direct install)
#   ./build-signed-release.sh both   -> Generates both signed APK and signed AAB
#
# Signing credentials can be provided via:
#   1) android-app/keystore.properties (copy from keystore.properties.example), OR
#   2) Environment variables: FOROS_KEYSTORE_PATH, FOROS_KEYSTORE_PASSWORD, FOROS_KEY_ALIAS, FOROS_KEY_PASSWORD

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

TARGET="${1:-}"
if [ -z "$TARGET" ]; then
  echo "Select signed release format to generate:"
  echo "  1) Signed AAB (.aab - Google Play Store)"
  echo "  2) Signed APK (.apk - Direct Android install)"
  echo "  3) Both (Signed APK + Signed AAB)"
  printf "Choice [1/2/3]: "
  read -r choice
  case "$choice" in
    1) TARGET="aab" ;;
    2) TARGET="apk" ;;
    3) TARGET="both" ;;
    *)
      echo "ERROR: Invalid choice '$choice'. Use: ./build-signed-release.sh [aab|apk|both]" >&2
      exit 1
      ;;
  esac
fi

if ! command -v java >/dev/null 2>&1; then
  echo "ERROR: JDK 17 is not installed in this environment. Install JDK 17 + Android SDK 35 or use GitHub Actions (.github/workflows/android-release.yml)." >&2
  exit 1
fi

chmod +x ./gradlew
OUT_DIR="$SCRIPT_DIR/../Foros-Creation-AI-Release"
mkdir -p "$OUT_DIR"

case "$TARGET" in
  aab|signed_aab)
    echo "Building signed Release AAB..."
    ./gradlew clean generateSignedAab -PrequireReleaseSigning=true --no-daemon
    cp "$SCRIPT_DIR/app/build/outputs/bundle/release/app-release.aab" "$OUT_DIR/Foros-Creation-AI-1.0.0-release.aab"
    if command -v jarsigner >/dev/null 2>&1; then
      jarsigner -verify -verbose -certs "$OUT_DIR/Foros-Creation-AI-1.0.0-release.aab" | tail -n 10
    fi
    echo "Generated signed AAB: $OUT_DIR/Foros-Creation-AI-1.0.0-release.aab"
    ;;
  apk|signed_apk)
    echo "Building signed Release APK..."
    ./gradlew clean generateSignedApk -PrequireReleaseSigning=true --no-daemon
    cp "$SCRIPT_DIR/app/build/outputs/apk/release/app-release.apk" "$OUT_DIR/Foros-Creation-AI-1.0.0-release.apk"
    if [ -n "${ANDROID_HOME:-}" ] && [ -x "$ANDROID_HOME/build-tools/35.0.0/apksigner" ]; then
      "$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --verbose --print-certs "$OUT_DIR/Foros-Creation-AI-1.0.0-release.apk"
    fi
    echo "Generated signed APK: $OUT_DIR/Foros-Creation-AI-1.0.0-release.apk"
    ;;
  both)
    echo "Building both signed Release APK and AAB..."
    ./gradlew clean generateSignedRelease -PrequireReleaseSigning=true --no-daemon
    cp "$SCRIPT_DIR/app/build/outputs/apk/release/app-release.apk" "$OUT_DIR/Foros-Creation-AI-1.0.0-release.apk"
    cp "$SCRIPT_DIR/app/build/outputs/bundle/release/app-release.aab" "$OUT_DIR/Foros-Creation-AI-1.0.0-release.aab"
    echo "Generated:"
    echo "  - $OUT_DIR/Foros-Creation-AI-1.0.0-release.apk"
    echo "  - $OUT_DIR/Foros-Creation-AI-1.0.0-release.aab"
    ;;
  *)
    echo "ERROR: Unknown target '$TARGET'. Expected 'aab', 'apk', or 'both'." >&2
    exit 1
    ;;
esac
