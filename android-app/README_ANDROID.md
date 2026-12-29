# Foros Creation AI — Native Android Studio Project

Complete, offline-first native Android application built with **Kotlin**, **Jetpack Compose**, **Material 3**, **Room (v2)**, **DataStore**, **WorkManager**, **Android Keystore (AES-256-GCM)**, **MediaPipe Tasks GenAI**, **ONNX Runtime Mobile**, **LiteRT**, and **OpenCV**.

---

## 1. Project Overview & Architecture

```
android-app/
├── settings.gradle.kts
├── build.gradle.kts
├── gradle.properties
├── keystore.properties.example
├── gradlew / gradlew.bat
├── gradle/wrapper/gradle-wrapper.properties
└── app/
    ├── build.gradle.kts              # AGP 8.7.3, Kotlin 2.0.21, Compose BOM 2024.10.01, SDK 26..35
    ├── proguard-rules.pro
    └── src/
        ├── main/
        │   ├── AndroidManifest.xml
        │   ├── res/                  # Adaptive icons, vector Foros logo, FileProvider XML, strings
        │   └── java/com/foroscreation/ai/
        │       ├── ForosApp.kt                         # Manual DI container, WorkManager config, OpenCV startup self-test
        │       ├── MainActivity.kt                     # Edge-to-edge Compose host + theme
        │       ├── ai/
        │       │   ├── llm/{OnDeviceLlmEngine,MediaPipeLlmEngine,SpeechInputHelper}.kt
        │       │   └── image/
        │       │       ├── ImageEditRouter.kt          # 12-operation classifier + hardware/thermal-aware local-first router
        │       │       ├── ImageProcessingEngine.kt    # Routed OpenCV + ONNX + LiteRT + opt-in remote worker execution
        │       │       ├── LiteRtHelper.kt             # Hardware-aware LiteRT (.tflite) GPU/CPU session
        │       │       └── OnnxImageModelRunner.kt     # Background removal, Swin2SR tiled upscale/restore, LaMa inpaint
        │       ├── integrations/
        │       │   ├── KeystoreCipherHelper.kt         # Android Keystore AES-256-GCM encryption for optional tokens
        │       │   └── ApiIntegrationManager.kt        # Local-first service registry, HF token & self-hosted HTTPS worker
        │       ├── data/
        │       │   ├── db/{Entities,Daos,ForosDatabase}.kt   # Room v2 (conversations, messages, edits, models, downloads, verifications)
        │       │   ├── prefs/SettingsRepository.kt
        │       │   └── repository/ForosRepository.kt
        │       ├── hardware/
        │       │   └── DeviceCapabilityManager.kt      # RAM, storage, ABI, GPU/Vulkan/NNAPI, battery, thermal inspection
        │       ├── models/
        │       │   ├── ModelCatalog.kt                 # Verified open-weight registry + dynamic discovered map
        │       │   ├── ModelDiscoveryEngine.kt         # Live Hugging Face Hub API + LFS tree metadata inspector
        │       │   ├── ModelCompatibilityEvaluator.kt  # RAM/ABI/storage/license compatibility & ranking
        │       │   ├── ModelStorageManager.kt          # Private storage, SHA-256 verification, SAF side-loading
        │       │   ├── ModelDownloadWorker.kt          # WorkManager HTTPS download + SHA-256 + automatic validation
        │       │   └── IntegrationValidator.kt         # Real 128×128 test bitmap inference & network health verification
        │       ├── ui/{theme,components,navigation,screens}/
        │       └── util/{ChecksumUtils,MarkdownParser}.kt
        ├── test/java/com/foroscreation/ai/             # Unit & Robolectric tests (Router, API SSRF, DB, Compatibility)
        └── androidTest/java/com/foroscreation/ai/      # Compose navigation instrumentation smoke test
```

---

## 2. Automatic Model Discovery, Routing & Integration Status

### Verified Local Vision & LLM Registry (Zero Paid Keys Required)

| Category | Model ID | Runtime | License | Approx. Size | Operational Status |
|---|---|---|---|---|---|
| Background Removal | `u2netp-bg-remove-onnx` | ONNX Mobile | Apache-2.0 | 4.4 MB | Ready on download (SHA-256 verified) |
| Background Removal | `modnet-bg-quantized-onnx` | ONNX Mobile | Apache-2.0 | 6.3 MB | Ready on download (SHA-256 verified) |
| Background Removal | `ormbg-quantized-onnx` | ONNX Mobile | Apache-2.0 | 42.3 MB | Ready on download (SHA-256 verified) |
| Background Removal | `rmbg-1.4-quantized-onnx` | ONNX Mobile | BRIA Non-Commercial | 42.3 MB | Flagged non-commercial; ready on download |
| Segmentation | `mediapipe-selfie-segmenter-tflite` | LiteRT | Apache-2.0 | 244 KB | Ready on download (SHA-256 verified) |
| Segmentation | `deeplab-v3-tflite` | LiteRT | Apache-2.0 | 2.6 MB | Ready on download (SHA-256 verified) |
| Upscaling | `swin2sr-lightweight-x2-onnx` | ONNX Mobile | Apache-2.0 | 7.7 MB | Ready on download (SHA-256 verified) |
| Upscaling | `swin2sr-classical-x2-q8-onnx` | ONNX Mobile | Apache-2.0 | 20.5 MB | Ready on download (SHA-256 verified) |
| Restoration | `swin2sr-realworld-x4-restore-onnx` | ONNX Mobile | Apache-2.0 | 20.4 MB | Ready on download (SHA-256 verified) |
| Inpainting / Object Removal | `lama-inpaint-onnx` | ONNX Mobile | Apache-2.0 | 198.4 MB | Ready on download (SHA-256 verified) |
| Generative Image Edit | `instruct-edit-mobile-onnx` | ONNX Mobile | CreativeML OpenRAIL-M | ~1.9 GB | Side-load only (12 GB+ RAM devices) |
| On-Device Chat LLM | `smollm2-360m-q4`, `qwen25-1.5b-it-int4`, `gemma2-2b-it-gpu-int4` | MediaPipe GenAI | Apache-2.0 / Gemma | 248 MB – 1.58 GB | Ready on download or SAF import |

### Built-In Offline Engines (Always Available Inside APK)
- **OpenCV 4.10.0 (`local-opencv-vision`)**: CLAHE enhancement, Non-Local Means denoising (`Photo.fastNlMeansDenoisingColored`), auto white-balance / color correction, crop, rotate, resize, format conversion (PNG/JPEG/WebP), and classical Telea mask inpainting fallback.
- **Integrations & API Hub (`IntegrationsScreen`)**:
  - Live-discovers open-weight Hugging Face repositories, verifies SHA-256 checksums, runs real 128×128 test bitmap validation before marking a neural model as verified working, and records latency + memory delta in Room.
  - **Optional Opt-In Providers (Off by Default)**: User-supplied Hugging Face free-tier token (`hf-inference-optional`) or private HTTPS self-hosted worker (`self-hosted-worker-optional`). Credentials are encrypted via **Android Keystore AES-256-GCM** and can be tested or revoked at any time.

---

## 3. Local Android Terminal (100% Offline & Isolated)

- **Location**: Accessible directly from the **Chat top bar** (`>_` icon) and the **Navigation Drawer (`Local Terminal`)**.
- **Isolated Workspace (`TerminalWorkspaceManager`)**: Strictly confined inside `context.filesDir/terminal_workspace`. Blocks `../` traversal, symlink escapes, `/data`, `/system`, `/sdcard`, `/proc`, and other-app storage. Root (`su`/`sudo`) and automatic script execution (`sh`/`bash`/`./script`) are refused.
- **Supported Workspace Commands**: `pwd`, `cd`, `ls [-la]`, `mkdir [-p]`, `touch`, `cat`, `head [-n N]`, `tail [-n N]`, `echo [>|>> file]`, `cp`, `mv`, `rm [-r]`, `grep [-i|-n]`, `wc`, `find [-name glob]`, `env`, `export`, `history`, `clear`, `which`, `runtimes`, `help`.
- **Verified Local Runtimes (`LocalRuntimeManager`)**:
  - **Foros Restricted Shell**: Built-in Java NIO command engine — verified `Installed & Tested`.
  - **Sandboxed JavaScript (`js -e "..."` / `js <file.js>`)**: Powered by **Mozilla Rhino `1.7.15`** (`org.mozilla:rhino:1.7.15`) in Android-safe interpreted mode (`optimizationLevel = -1`) with `ClassShutter` blocking all Java/Android class reflection, configurable timeout (`5s–30s`), cancellation, memory floor check, and workspace-confined `fs` helpers. Only marked ready after passing a live execution & isolation probe.
  - **Python / GNU Bash / Node.js**: Reported honestly as `Not Installed` in the base APK unless an embedded CPython/Chaquopy runtime is explicitly packaged and passes a live `2 + 2 == 4` self-test.
- **Multi-Session, Room v3 Persistence & File Browser**: Create/close multiple sessions, persist command history in Room (`terminal_sessions`, `terminal_command_history`), browse/edit/import text files strictly within the workspace, and manually run `.js` files with timeout & RAM limits.

---

## 4. Building, Signing & Release CI (APK + AAB)

### Prerequisites
- Android Studio Ladybug (2024.2+) or **JDK 17** + **Android SDK Platform 35** & **Build-Tools 35.0.0**.
- Release configuration: `applicationId = "com.foroscreation.ai"`, `versionName = "1.0.0"`, `versionCode = 1`, `minSdk = 26`, `targetSdk = 35`, R8 minification + resource shrinking enabled.

### Local Debug & Release Commands
Run inside `android-app/`:

```bash
# Run unit tests
./gradlew testDebugUnitTest

# Debug APK -> app/build/outputs/apk/debug/app-debug.apk
./gradlew assembleDebug
```

To build signed release binaries locally:
1. Generate a private release keystore (never commit `.jks` or `keystore.properties` to Git):
   ```bash
   keytool -genkeypair -v \
     -keystore foros-release.jks \
     -alias foros-release \
     -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Copy `keystore.properties.example` to `keystore.properties` and fill in your keystore path, alias, and passwords.
3. Generate **signed AAB**, **signed APK**, or **both** directly via script or Gradle:
   ```bash
   # Interactive or direct format selection:
   ./build-signed-release.sh aab    # Signed AAB -> Foros-Creation-AI-1.0.0-release.aab
   ./build-signed-release.sh apk    # Signed APK -> Foros-Creation-AI-1.0.0-release.apk
   ./build-signed-release.sh both   # Both signed APK and AAB

   # Or call Gradle tasks directly (also visible under Android Studio Gradle -> app -> foros release):
   ./gradlew clean generateSignedAab -PrequireReleaseSigning=true
   ./gradlew clean generateSignedApk -PrequireReleaseSigning=true
   ```

### Automated GitHub Actions Signed Release Build (`/.github/workflows/android-release.yml`)
When building via GitHub Actions:
1. Encode your `.jks` keystore as base64:
   ```bash
   base64 -w 0 foros-release.jks   # macOS: base64 -i foros-release.jks | tr -d '\n'
   ```
2. Add these 4 repository secrets under **GitHub Repository -> Settings -> Secrets and variables -> Actions**:
   - `FOROS_KEYSTORE_BASE64`: Base64-encoded `.jks` keystore file
   - `FOROS_KEYSTORE_PASSWORD`: Keystore password
   - `FOROS_KEY_ALIAS`: Signing key alias (e.g. `foros-release`)
   - `FOROS_KEY_PASSWORD`: Signing key password
3. Trigger the build either:
   - **Manually**: Open **Actions -> Android Release APK & AAB -> Run workflow**, choose **`build_target`** (`both`, `signed_aab`, or `signed_apk`), and run, or
   - **Via Git tag**: `git tag v1.0.0 && git push origin v1.0.0` (builds both APK + AAB and creates a GitHub Release with attached binaries).
4. **Download Release Deliverables**: After the workflow succeeds, open the completed workflow run under **Actions -> Android Release APK & AAB** and download the **`Foros-Creation-AI-Release`** artifact zip containing your selected signed package (`Foros-Creation-AI-1.0.0-release.aab` / `Foros-Creation-AI-1.0.0-release.apk`), `build-report.txt`, and `release-information.txt`.

---

## 5. Known Limitations & Environment Note

- **Natural-language generative editing**: Pure prompt-based scene rewriting requires either a side-loaded verified mobile diffusion ONNX bundle (12 GB+ RAM recommended) or explicit opt-in authorization in **Integrations & APIs** for Hugging Face Inference / your own self-hosted HTTPS GPU worker. The app never fakes generative edits or silently sends images to external APIs.
- **Environment note**: Authored and statically verified inside a Node/web workspace without JDK 17 or Android SDK installed; real `.apk` and `.aab` binaries must be compiled with Android Studio or the included GitHub Actions release workflow.


