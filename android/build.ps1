# Windows build for the plain Java Android client. No Gradle or Android Studio required.
[CmdletBinding()]
param(
  [string]$JavaHome = $env:JAVA_HOME,
  [string]$SdkRoot = $env:ANDROID_HOME,
  [switch]$Fetch,
  [switch]$CreateKey
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$base = Split-Path $PSScriptRoot -Parent
$cache = Join-Path $base '.check\android-build'
New-Item -ItemType Directory -Path $cache -Force | Out-Null
$work = Join-Path $cache ('run-' + [Guid]::NewGuid().ToString('N'))
$keys = Join-Path $cache 'signing'
$keyFile = Join-Path $keys 'android-release.p12'
$passFile = Join-Path $keys 'android-release.dpapi'
$output = Join-Path $cache 'Zheye-Writer-Android.apk'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-ZheyeFile([string]$Name, [string]$Url, [string]$Hash) {
  $target = Join-Path $cache $Name
  if (!(Test-Path -LiteralPath $target -PathType Leaf)) {
    if (!$Fetch) { throw "Missing $Name. Supply a verified copy in $cache or run with -Fetch." }
    $tmp = Join-Path $work ($Name + '.download')
    Write-Host "Downloading $Name"
    Invoke-WebRequest -Uri $Url -OutFile $tmp -UseBasicParsing -TimeoutSec 240
    if ((Get-FileHash -LiteralPath $tmp).Hash -ne $Hash) { throw "SHA-256 mismatch for $Name" }
    Move-Item -LiteralPath $tmp -Destination $target
  }
  if ((Get-FileHash -LiteralPath $target).Hash -ne $Hash) { throw "SHA-256 mismatch for $Name" }
  return $target
}

function Expand-ZheyeTool([string]$Archive, [string]$Prefix, [string[]]$Names, [string]$Dest) {
  $zip = [System.IO.Compression.ZipFile]::OpenRead($Archive)
  try {
    foreach ($name in $Names) {
      $entry = $zip.GetEntry("$Prefix/$name")
      if (!$entry) { throw "Missing $name in $Archive" }
      $to = Join-Path $Dest $name
      New-Item -ItemType Directory -Force -Path (Split-Path $to -Parent) | Out-Null
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $to, $true)
    }
  } finally { $zip.Dispose() }
}

function Invoke-ZheyeTool([string]$Program, [string[]]$Arguments) {
  & $Program @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Program failed (exit $LASTEXITCODE)." }
}

if (!$JavaHome) { throw 'Provide -JavaHome pointing to a JDK 21 or newer.' }
$java = Join-Path $JavaHome 'bin\java.exe'
$javac = Join-Path $JavaHome 'bin\javac.exe'
$keytool = Join-Path $JavaHome 'bin\keytool.exe'
$jar = Join-Path $JavaHome 'bin\jar.exe'
foreach ($tool in @($java,$javac,$keytool,$jar)) {
  if (!(Test-Path -LiteralPath $tool -PathType Leaf)) { throw "Missing JDK tool: $tool" }
}

New-Item -ItemType Directory -Path $work | Out-Null
Push-Location -LiteralPath $work
try {
  if ($SdkRoot) {
    $tools = Join-Path $SdkRoot 'build-tools\35.0.0'
    $platform = Join-Path $SdkRoot 'platforms\android-35\android.jar'
  } else {
    $tools = Join-Path $cache 'tools'
    $platform = Join-Path $cache 'platform\android.jar'
    $bt = Get-ZheyeFile 'build-tools_r35_windows.zip' 'https://dl.google.com/android/repository/build-tools_r35_windows.zip' '5753c679a1b90bcf6fbc9945a2ce39dfb9e74f1df0831a1e1866ae5b594326f0'
    $p = Get-ZheyeFile 'platform-35_r02.zip' 'https://dl.google.com/android/repository/platform-35_r02.zip' '0988cacad01b38a18a47bac14a0695f246bc76c1b06c0eeb8eb0dc825ab0c8e0'
    Expand-ZheyeTool $bt 'android-15' @('aapt2.exe','zipalign.exe','libwinpthread-1.dll','lib/d8.jar','lib/apksigner.jar','source.properties') $tools
    Expand-ZheyeTool $p 'android-35' @('android.jar','source.properties') (Split-Path $platform -Parent)
  }
  $core = Get-ZheyeFile 'core-3.5.3.jar' 'https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar' '8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82'
  $license = Get-ZheyeFile 'ZXING-LICENSE.txt' 'https://raw.githubusercontent.com/zxing/zxing/zxing-3.5.3/LICENSE' '3f62881f0566227a24b12e5a754cc79f39aaa94883038e95c94812e1f50af42f'
  $notice = Get-ZheyeFile 'ZXING-NOTICE.txt' 'https://raw.githubusercontent.com/zxing/zxing/zxing-3.5.3/NOTICE' '4db4b60aace29ec6c5c4f13ca9cac1930d3c0c54bcc67dceead0c10771120e66'
  if (!(Test-Path -LiteralPath $platform -PathType Leaf)) { throw "Missing platform: $platform" }
  if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'assets\index.html') -PathType Leaf)) { throw 'Build android/assets/index.html before packaging.' }

  # Keep all resource paths relative. Windows aapt2 does not reliably parse non-ASCII CLI paths.
  Copy-Item -LiteralPath $platform -Destination 'android.jar'
  Copy-Item -LiteralPath $core -Destination 'zxing.jar'
  foreach ($part in @('AndroidManifest.xml','src','res','assets')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $part) -Destination $work -Recurse
  }
  New-Item -ItemType Directory -Path 'gen','classes','dex','assets\licenses' -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $base 'LICENSE') -Destination 'assets\licenses\COPYING.txt' -Force
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'THIRD_PARTY_NOTICES.txt') -Destination 'assets\licenses' -Force
  Copy-Item -LiteralPath $license,$notice -Destination 'assets\licenses' -Force
  $aapt = Join-Path $tools 'aapt2.exe'
  $align = Join-Path $tools 'zipalign.exe'
  $signer = Join-Path $tools 'lib\apksigner.jar'
  $d8 = Join-Path $tools 'lib\d8.jar'
  Invoke-ZheyeTool $aapt @('compile','--dir','res','-o','res.zip')
  Invoke-ZheyeTool $aapt @('link','-o','resources.apk','-I','android.jar','--manifest','AndroidManifest.xml','--java','gen','--min-sdk-version','26','--target-sdk-version','35','-A','assets','res.zip')
  $sources = @(Get-ChildItem -LiteralPath src,gen -Recurse -File -Filter '*.java' | ForEach-Object { $_.FullName.Substring($work.Length + 1) } | Sort-Object)
  Invoke-ZheyeTool $javac (@('-J-Dfile.encoding=UTF-8','-encoding','UTF-8','--release','8','-Xlint:-options','-proc:none','-classpath','android.jar;zxing.jar','-g:source,lines','-d','classes') + $sources)
  Invoke-ZheyeTool $jar @('--create','--file','classes.jar','--no-manifest','-C','classes','.')
  Invoke-ZheyeTool $java @('-Dfile.encoding=UTF-8','-cp',$d8,'com.android.tools.r8.D8','--release','--min-api','26','--lib','android.jar','--output','dex','classes.jar','zxing.jar')
  $apk = [System.IO.Compression.ZipFile]::Open((Join-Path $work 'resources.apk'), [System.IO.Compression.ZipArchiveMode]::Update)
  try {
    # Windows aapt2 35 can write nested assets as "assets/dir\file".
    # Android's AssetManager expects forward slashes in all entry names.
    foreach ($entry in @($apk.Entries)) {
      if (!$entry.FullName.StartsWith('assets/') -or !$entry.FullName.Contains('\')) { continue }
      $fixed = $entry.FullName.Replace('\','/')
      if ($apk.GetEntry($fixed)) { throw "Duplicate Android asset: $fixed" }
      $next = $apk.CreateEntry($fixed,[System.IO.Compression.CompressionLevel]::Optimal)
      $source = $entry.Open()
      try {
        $dest = $next.Open()
        try { $source.CopyTo($dest) } finally { $dest.Dispose() }
      } finally { $source.Dispose() }
      $entry.Delete()
    }
    foreach ($file in (Get-ChildItem -LiteralPath dex -Filter 'classes*.dex' -File)) {
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($apk,$file.FullName,$file.Name,[System.IO.Compression.CompressionLevel]::NoCompression) | Out-Null
    }
    # Do not inject the compilers' run time into the signed bytes.
    foreach ($entry in $apk.Entries) {
      $entry.LastWriteTime = [System.DateTimeOffset]::new(2000,1,1,0,0,0,[TimeSpan]::Zero)
    }
  } finally { $apk.Dispose() }
  Invoke-ZheyeTool $align @('-P','16','-f','4','resources.apk','aligned.apk')

  # The random password is passed only through the child environment. Keep the
  # encrypted at-rest copy outside Android resources and outside version control.
  $prev = $env:ZHEYE_BUILD_PASSWORD
  try {
    if (!(Test-Path -LiteralPath $keyFile) -and !(Test-Path -LiteralPath $passFile)) {
      if (!$CreateKey) { throw 'Missing signing key. Restore it, or pass -CreateKey once for a new signing identity.' }
      New-Item -ItemType Directory -Path $keys -Force | Out-Null
      $random = [byte[]]::new(32)
      $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
      try { $rng.GetBytes($random) } finally { $rng.Dispose() }
      $env:ZHEYE_BUILD_PASSWORD = [Convert]::ToBase64String($random)
      $protected = ConvertFrom-SecureString (ConvertTo-SecureString $env:ZHEYE_BUILD_PASSWORD -AsPlainText -Force)
      Invoke-ZheyeTool $keytool @('-genkeypair','-keystore','identity.p12','-alias','zheye','-storetype','PKCS12','-storepass:env','ZHEYE_BUILD_PASSWORD','-keyalg','RSA','-keysize','3072','-sigalg','SHA256withRSA','-validity','10950','-dname','CN=Zheye Writer, OU=Android','-noprompt')
      [IO.File]::WriteAllText($passFile,$protected,[Text.Encoding]::ASCII)
      Move-Item -LiteralPath 'identity.p12' -Destination $keyFile
    } else {
      if (!(Test-Path -LiteralPath $keyFile -PathType Leaf) -or !(Test-Path -LiteralPath $passFile -PathType Leaf)) { throw 'Incomplete signing identity. Restore both files in .check/android-build/signing.' }
      $secure = ConvertTo-SecureString ([IO.File]::ReadAllText($passFile))
      $env:ZHEYE_BUILD_PASSWORD = [System.Net.NetworkCredential]::new('zheye',$secure).Password
    }
    Invoke-ZheyeTool $java @('-jar',$signer,'sign','--ks',$keyFile,'--ks-type','PKCS12','--ks-key-alias','zheye','--ks-pass','env:ZHEYE_BUILD_PASSWORD','--v1-signing-enabled','false','--v2-signing-enabled','true','--v3-signing-enabled','true','--v4-signing-enabled','false','--out','signed.apk','aligned.apk')
  } finally { $env:ZHEYE_BUILD_PASSWORD = $prev }
  Invoke-ZheyeTool $align @('-c','-P','16','4','signed.apk')
  Invoke-ZheyeTool $java @('-jar',$signer,'verify','--min-sdk-version','26','--verbose','--print-certs','signed.apk')
  Invoke-ZheyeTool $aapt @('dump','badging','signed.apk')
  Copy-Item -LiteralPath 'signed.apk' -Destination $output -Force
  Write-Host "APK: $output"
  Write-Host "SHA256: $((Get-FileHash -LiteralPath $output).Hash)"
} finally {
  Pop-Location
  $resolved = (Resolve-Path -LiteralPath $work).Path
  if ((Split-Path $resolved -Parent) -eq $cache -and (Split-Path $resolved -Leaf) -match '^run-[0-9a-f]{32}$') {
    Remove-Item -LiteralPath $resolved -Recurse -Force
  }
}
