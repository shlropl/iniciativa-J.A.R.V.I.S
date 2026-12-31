# Mudanças em relação ao Open Ultron

Esta é uma versão modificada do [Open Ultron](https://github.com/codeWithNitish01/OpenUltron), a partir do commit `881ddba9c5fd29bb017a0e80c9a455c2aa47b849`. Mudanças feitas em dezembro de 2026.

Ficaram de fora deste repositório: a pasta `.github` (automações do projeto original) e `desktop/src-tauri/binaries` (um programa de 75 MB para Mac).

## Arquivos modificados

- `NOTICE`
- `README.md`
- `android/src-tauri/build.rs`
- `android/src-tauri/gen/android/app/build.gradle.kts`
- `android/src-tauri/gen/android/app/src/main/AndroidManifest.xml`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/BrainPlugin.kt`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/CommandPlugin.kt`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/MainActivity.kt`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/NoticePlugin.kt`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/UpdatePlugin.kt`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/VoicePlugin.kt`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-hdpi/ic_launcher.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-hdpi/ic_launcher_foreground.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-mdpi/ic_launcher.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-mdpi/ic_launcher_foreground.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-xhdpi/ic_launcher.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-xhdpi/ic_launcher_foreground.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-xxhdpi/ic_launcher_foreground.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png`
- `android/src-tauri/gen/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png`
- `android/src-tauri/gen/android/app/src/main/res/values/colors.xml`
- `android/src-tauri/gen/android/app/src/main/res/values/strings.xml`
- `android/src-tauri/gen/android/app/src/test/java/com/ultron/phone/UpdateRulesTest.kt`
- `android/src-tauri/gen/android/gradlew`
- `android/src-tauri/tauri.conf.json`
- `frontend/src/components/PhoneHud.tsx`
- `frontend/src/components/PhoneSettings.test.tsx`
- `frontend/src/components/PhoneSettings.tsx`
- `frontend/src/components/PhoneSetup.tsx`
- `frontend/src/components/PhoneUpdate.tsx`
- `frontend/src/lib/brain.ts`
- `frontend/src/lib/commands.test.ts`
- `frontend/src/lib/commands.ts`
- `frontend/src/lib/echo.ts`
- `frontend/src/lib/handsFree.test.ts`
- `frontend/src/lib/handsFree.ts`
- `frontend/src/lib/notices.test.ts`
- `frontend/src/lib/notices.ts`
- `frontend/src/lib/phone.ts`
- `frontend/src/lib/releaseNotes.ts`
- `frontend/src/lib/routines.ts`
- `frontend/src/lib/skills.test.ts`
- `frontend/src/lib/skills.ts`
- `frontend/src/lib/teach.ts`
- `frontend/src/lib/update.ts`
- `frontend/src/lib/voiceCheck.test.ts`
- `frontend/src/lib/voiceCheck.ts`
- `frontend/src/pages/UltronPage.tsx`

## Arquivos novos

- `frontend/src/components/TvRemote.tsx`
- `MUDANCAS.md`
- `README-OpenUltron.md`
- `android/src-tauri/gen/android/app/src/main/assets/jarvis.wgt`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/Atelie.kt`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/BackgroundService.kt`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/Sdb.kt`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/Tv.kt`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/TvScreen.kt`
- `android/src-tauri/gen/android/app/src/test/java/com/ultron/phone/PublicAddressTest.kt`
- `android/src-tauri/gen/android/app/src/test/java/com/ultron/phone/SdbTest.kt`
- `android/src-tauri/gen/android/app/src/test/java/com/ultron/phone/TvScreenTest.kt`
- `android/src-tauri/gen/android/app/src/test/java/com/ultron/phone/TvTest.kt`
- `frontend/src/components/Atelie.tsx`
- `frontend/src/components/PhonePages.tsx`
- `frontend/src/lib/agent.test.ts`
- `frontend/src/lib/agent.ts`
- `frontend/src/lib/commands.pt.test.ts`
- `frontend/src/lib/holo.ts`
- `frontend/src/lib/studio.test.ts`
- `frontend/src/lib/studio.ts`
- `frontend/src/lib/tvScreen.ts`
- `tv-app/README.md`
- `tv-app/app/config.xml`
- `tv-app/app/icon.png`
- `tv-app/app/index.html`
- `tv-app/assinar.py`
- `tv-app/cert/author_test.p12`
- `tv-app/cert/tizen-distributor-signer.p12`
- `android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/Air.kt`
- `android/src-tauri/gen/android/app/src/test/java/com/ultron/phone/AirTest.kt`
- `IDEIAS.md`
- `frontend/public/olho/objetos.tflite`
- `frontend/src/components/Lousa.tsx`
- `frontend/src/lib/board.ts`
- `frontend/src/lib/board.test.ts`
- `frontend/src/lib/eyes.ts`
- `frontend/src/lib/eyes.test.ts`
- `frontend/src/lib/room.ts`
