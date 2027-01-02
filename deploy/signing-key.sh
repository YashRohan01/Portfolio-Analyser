#!/usr/bin/env bash
# Makes the key that signs Kosh for Android. Run it once. With Docker on Windows, in PowerShell, in this folder's parent:
#
#   docker run --rm -v "${HOME}:/keys" -v "${PWD}/deploy:/deploy:ro" eclipse-temurin:21 bash /deploy/signing-key.sh /keys/kosh.jks
#
# That puts the key in your user folder, for example C:\Users\you. It never belongs into the repository.
#
# Phones only install a new version that is signed with the same key, so keep the file and its password for good.
set -euo pipefail

KEY=${1:-$HOME/kosh.jks}
[ ! -e "$KEY" ] || { echo "$KEY is there already. A second key could not update the first app." >&2; exit 1; }
command -v keytool >/dev/null || { echo "keytool is missing. It comes with Java." >&2; exit 1; }

PASSWORD=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
export PASSWORD # keytool reads it from here, so it never shows in the list of programs
keytool -genkeypair -keystore "$KEY" -alias kosh -keyalg RSA -keysize 4096 -validity 10950 \
  -dname "CN=Kosh" -storepass:env PASSWORD -keypass:env PASSWORD 2>/dev/null
chmod 600 "$KEY"

print() { keytool -list -v -keystore "$KEY" -alias kosh -storepass:env PASSWORD | sed -n "s/^[[:space:]]*$1: //p" | head -n 1; }
base64 -w0 "$KEY" >"$KEY.txt"
chmod 600 "$KEY.txt"

cat <<END

The key is in $(basename "$KEY"). Keep a copy of it, together with this password:

  $PASSWORD

Add two secrets at https://github.com/YashRohan01/Portfolio-Analyser/settings/secrets/actions and share them with nobody:
  ANDROID_KEY           everything in the file $(basename "$KEY").txt
  ANDROID_KEY_PASSWORD  the password above

Not secret:
  SHA-1    $(print SHA1)    for the Android client in the Google console
  SHA-256  $(print SHA256)    for the links in emails
END
