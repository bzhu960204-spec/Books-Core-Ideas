# Builds the Android APK from the command line (doc/mobile-app/plan.md §7).
# Android Studio sets up Java and the SDK by itself; this script does the same for a plain
# shell, where JAVA_HOME may point at a JDK too old for the Android Gradle Plugin.
#   .\build-apk.ps1                    # debug APK: web build + cap sync + assembleDebug
#   .\build-apk.ps1 -Install           # also install it on the connected device (adb)
#   .\build-apk.ps1 -Release           # signed release APK; creates the signing key on first use
#   .\build-apk.ps1 -Release -Install
# A release APK and a debug APK are signed with different keys: Android only installs one over
# the other after uninstalling, which deletes the books and reading progress on the phone.
param([switch]$Install, [switch]$Release)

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

# Release signing: android\keystore.properties (git-ignored) points at a keystore outside the
# repository. Created once, with a password typed here; back up both files, since an app signed
# with a lost key can only be replaced by uninstalling it.
$keystoreProps = Join-Path $PSScriptRoot 'android\keystore.properties'
if ($Release -and -not (Test-Path $keystoreProps)) {
    $keystore = Join-Path $env:USERPROFILE '.android\bci-reader-release.jks'
    Write-Host "No release signing key yet. Creating $keystore"
    $secure = Read-Host 'Choose a keystore password (at least 6 characters)' -AsSecureString
    $password = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
        [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
    if ($password.Length -lt 6) { throw 'The password must have at least 6 characters.' }
    New-Item -ItemType Directory (Split-Path $keystore) -Force | Out-Null
    & "$jbr\bin\keytool.exe" -genkeypair -keystore $keystore -alias bci-reader -keyalg RSA -keysize 3072 `
        -validity 36500 -storepass $password -keypass $password -dname 'CN=Books Core Ideas Reader'
    if ($LASTEXITCODE -ne 0) { throw 'keytool failed.' }
    @(
        "storeFile=$($keystore -replace '\\', '/')",
        "storePassword=$password",
        'keyAlias=bci-reader',
        "keyPassword=$password"
    ) | Set-Content -Encoding ascii $keystoreProps
    Write-Host "Saved the signing settings to $keystoreProps. Back up it and the keystore."
}

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$env:BCI_BUILD_TIME = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Web build failed.' }
& npx.cmd cap sync android
if ($LASTEXITCODE -ne 0) { throw 'cap sync failed.' }

$task = if ($Release) { 'assembleRelease' } else { 'assembleDebug' }
Push-Location android
try {
    & .\gradlew.bat $task --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'Gradle build failed.' }
} finally { Pop-Location }

$apk = if ($Release) {
    Join-Path $PSScriptRoot 'android\app\build\outputs\apk\release\app-release.apk'
} else {
    Join-Path $PSScriptRoot 'android\app\build\outputs\apk\debug\app-debug.apk'
}
Write-Host "APK: $apk"
Write-Host ("Version {0}, built {1} (shown in the app's settings, under About)" -f $version,
    ([DateTime]::Parse($env:BCI_BUILD_TIME).ToLocalTime().ToString('yyyy-MM-dd HH:mm')))

if ($Install) {
    $output = & "$sdk\platform-tools\adb.exe" install -r $apk 2>&1
    $output | Write-Host
    if ($LASTEXITCODE -ne 0) {
        if ("$output" -match 'INSTALL_FAILED_UPDATE_INCOMPATIBLE') {
            throw ('The phone has this app signed with another key (debug vs release). Installing it ' +
                'requires uninstalling the old one first, which deletes its books and reading progress.')
        }
        throw 'adb install failed (is a device connected with USB debugging on, and allowed on the phone?).'
    }
}
