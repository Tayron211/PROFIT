$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $Root
$BuildTools = "C:\Android\build-tools\35.0.0"
$AndroidJar = "C:\Android\platforms\android-36\android.jar"
$BuildDir = Join-Path $Root "build"
$AssetsDir = Join-Path $BuildDir "assets"
$WwwOut = Join-Path $AssetsDir "www"
$StaticDir = Join-Path $ProjectRoot "static"
$OutDir = Join-Path $StaticDir "downloads"

if (Test-Path $BuildDir) { Remove-Item -Recurse -Force $BuildDir }
New-Item -ItemType Directory -Force -Path $BuildDir, "$BuildDir\gen", "$BuildDir\classes", "$BuildDir\dex", $WwwOut, $OutDir | Out-Null

# 1. Generate icons
python (Join-Path $Root "gen_icons.py")

# 2. Bundle offline-first web app assets (HTML/CSS/JS/data/images/audio, excluding heavy 3D .glb & downloads/)
Copy-Item (Join-Path $StaticDir "index.html") $WwwOut -Force
Copy-Item (Join-Path $StaticDir "manifest.json") $WwwOut -Force
Copy-Item (Join-Path $StaticDir "privacidad.html") $WwwOut -Force
foreach ($sub in @("css", "js", "data")) {
  Copy-Item (Join-Path $StaticDir $sub) (Join-Path $WwwOut $sub) -Recurse -Force
}
$AssetsOut = Join-Path $WwwOut "assets"
New-Item -ItemType Directory -Force -Path $AssetsOut | Out-Null
Get-ChildItem (Join-Path $StaticDir "assets") -File | Copy-Item -Destination $AssetsOut -Force
foreach ($sub in @("audio", "badges", "food", "gymmane", "recovery")) {
  $srcSub = Join-Path $StaticDir "assets\$sub"
  if (Test-Path $srcSub) {
    Copy-Item $srcSub (Join-Path $AssetsOut $sub) -Recurse -Force
  }
}

# 3. Compile resources
$ResZip = Join-Path $BuildDir "res.zip"
& "$BuildTools\aapt2.exe" compile --dir (Join-Path $Root "res") -o $ResZip
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

# 4. Link resources + manifest + generate R.java (assets added below with forward slashes '/' for Android compatibility)
$UnsignedApk = Join-Path $BuildDir "unsigned.apk"
& "$BuildTools\aapt2.exe" link -o $UnsignedApk `
  -I $AndroidJar `
  --manifest (Join-Path $Root "AndroidManifest.xml") `
  --java (Join-Path $BuildDir "gen") `
  --auto-add-overlay `
  $ResZip
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

# 5. Compile Java sources
$JavaFiles = Get-ChildItem -Path (Join-Path $Root "src"), (Join-Path $BuildDir "gen") -Recurse -Filter "*.java" | ForEach-Object { $_.FullName }
& javac -encoding UTF-8 --release 8 -cp $AndroidJar -d (Join-Path $BuildDir "classes") $JavaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

# 6. Convert .class to classes.dex
$ClassFiles = Get-ChildItem -Path (Join-Path $BuildDir "classes") -Recurse -Filter "*.class" | ForEach-Object { $_.FullName }
& "$BuildTools\d8.bat" --lib $AndroidJar --min-api 24 --output (Join-Path $BuildDir "dex") $ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

# 7. Add classes.dex + assets/www/* with POSIX forward slashes '/' into APK zip
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($UnsignedApk, [System.IO.Compression.ZipArchiveMode]::Update)
$existing = $zip.GetEntry("classes.dex")
if ($existing) { $existing.Delete() }
[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $BuildDir "dex\classes.dex"), "classes.dex", [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null

$wwwRootFull = (Resolve-Path $WwwOut).Path
Get-ChildItem -Path $WwwOut -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Substring($wwwRootFull.Length).TrimStart('\', '/').Replace('\', '/')
  $entryName = "assets/www/$rel"
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entryName, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
}
$zip.Dispose()

# 8. Zipalign
$AlignedApk = Join-Path $BuildDir "aligned.apk"
& "$BuildTools\zipalign.exe" -f -p 4 $UnsignedApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

# 9. Generate signing key if missing
$Keytool = Get-ChildItem "C:\Program Files\Java" -Recurse -Filter "keytool.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
$Keystore = Join-Path $Root "profit-release.keystore"
if (-not (Test-Path $Keystore)) {
  & $Keytool -genkeypair -v -keystore $Keystore -storepass "profit2026" -keypass "profit2026" `
    -alias "profit" -keyalg RSA -keysize 2048 -validity 10000 `
    -dname "CN=PROFIT, O=PROFIT Fitness, L=Lima, C=PE"
  if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

# 10. Sign APK (v1 + v2 + v3)
$FinalApk = Join-Path $OutDir "PROFIT.apk"
& "$BuildTools\apksigner.bat" sign `
  --ks $Keystore --ks-pass "pass:profit2026" --key-pass "pass:profit2026" --ks-key-alias "profit" `
  --out $FinalApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

$sizeMB = [Math]::Round((Get-Item $FinalApk).Length / 1MB, 2)
Write-Host "APK v3.0 built & signed successfully: $FinalApk ($sizeMB MB)"
