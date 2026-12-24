# Oomph Android wrapper

This directory contains a minimal Android WebView shell for the shop. It packages
Hugo's generated site as local assets and serves them through a local WebView
asset origin, so JavaScript modules, fonts, and the 3D canvas work offline.

The APK is a **debug build** signed by Android's debug key, suitable for personal
installation. It is not a Play Store release build.

## Build

With JDK 17 and Android SDK 34 installed:

```sh
# Generate the web assets first (the destination is git-ignored).
hugo --gc --minify --destination /tmp/oomph-web
python3 android/package_web.py /tmp/oomph-web android/app/src/main/assets/www
cd android
./gradlew --no-daemon assembleDebug
```

The resulting file is `app/build/outputs/apk/debug/app-debug.apk`.

The GitHub Actions workflow `.github/workflows/android-apk.yml` performs the same
build on this session's branch and uploads the APK as an artifact.
