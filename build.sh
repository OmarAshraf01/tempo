#!/bin/bash
set -e
cd /tmp/tempo
SDK=$HOME/sdk; BT=$SDK/android-16; AJ=$SDK/android-36/android.jar; JDK=$HOME/jdk
VERSION_CODE=${1:-1}; VERSION_NAME=${2:-1.0}; OUT=${3:-/downloads/Tempo.apk}
rm -rf build; mkdir -p build/classes build/dex build/gen
$BT/aapt2 compile --dir res -o build/res.zip
$BT/aapt2 link -o build/base.apk -I $AJ --manifest AndroidManifest.xml build/res.zip -A assets \
  --java build/gen --min-sdk-version 24 --target-sdk-version 36 \
  --version-code $VERSION_CODE --version-name $VERSION_NAME
find src build/gen -name '*.java' > build/sources.txt
$JDK/bin/javac -encoding UTF-8 -nowarn -source 8 -target 8 -bootclasspath $AJ -d build/classes @build/sources.txt
find build/classes -name '*.class' > build/classes.txt
$BT/d8 --lib $AJ --min-api 24 --output build/dex $(cat build/classes.txt)
cp build/base.apk build/unsigned.apk
(cd build/dex && zip -q ../unsigned.apk classes.dex)
$BT/zipalign -f -p 4 build/unsigned.apk build/aligned.apk
$BT/apksigner sign --ks tempo-release.jks --ks-key-alias tempo \
  --ks-pass "pass:$(cat .pass)" --key-pass "pass:$(cat .pass)" --out "$OUT" build/aligned.apk
$BT/apksigner verify --print-certs "$OUT" | head -2
ls -l "$OUT"
