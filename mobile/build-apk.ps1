# Builds the Android debug APK from the command line (doc/mobile-app/plan.md §7).
# Android Studio sets up Java and the SDK by itself; this script does the same for a plain
# shell, where JAVA_HOME may point at a JDK too old for the Android Gradle Plugin.
#   .\build-apk.ps1            # web build + cap sync + assembleDebug
#   .\build-apk.ps1 -Install   # also install on the connected device (adb)
param([switch]$Install)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function First-Existing([string[]]$paths) {
    foreach ($p in $paths) { if ($p -and (Test-Path $p)) { return $p } }
    return $null
}

$sdk = First-Existing @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT,
    "$env:USERPROFILE\Android\Sdk", "$env:LOCALAPPDATA\Android\Sdk")
if (-not $sdk) { throw 'Android SDK not found. Set ANDROID_HOME.' }

$jbr = First-Existing @("$env:USERPROFILE\Android\android-studio\jbr",
    "$env:ProgramFiles\Android\Android Studio\jbr")
if (-not $jbr) { throw 'Android Studio JBR not found. Set JAVA_HOME to a JDK 21+ and edit this script.' }

$env:ANDROID_HOME = $sdk
$env:JAVA_HOME = $jbr
# Gradle reads the SDK location from local.properties (git-ignored, machine-specific).
'sdk.dir=' + ($sdk -replace '\\', '\\' -replace ':', '\:') |
    Set-Content -Encoding ascii android\local.properties

& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Web build failed.' }
& npx.cmd cap sync android
if ($LASTEXITCODE -ne 0) { throw 'cap sync failed.' }

Push-Location android
try {
    & .\gradlew.bat assembleDebug --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'Gradle build failed.' }
} finally { Pop-Location }

$apk = Join-Path $PSScriptRoot 'android\app\build\outputs\apk\debug\app-debug.apk'
Write-Host "APK: $apk"

if ($Install) {
    & "$sdk\platform-tools\adb.exe" install -r $apk
    if ($LASTEXITCODE -ne 0) { throw 'adb install failed (is a device connected with USB debugging on?).' }
}
