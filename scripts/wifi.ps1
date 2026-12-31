# For an explicitly approved Wi-Fi test on a private IPv4 /24 only.
$ErrorActionPreference = 'Stop'
$addresses = @(Get-NetIPAddress -InterfaceAlias 'Wi-Fi' -AddressFamily IPv4 |
    Where-Object { $_.AddressState -eq 'Preferred' -and $_.PrefixLength -eq 24 -and
        $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)' })
if ($addresses.Count -ne 1) { throw 'Expected one Wi-Fi IPv4 /24 address.' }
$ip = $addresses[0].IPAddress
if (!(Test-Path .local/dev.env)) { throw 'Missing local profile.' }
$base = ".local/wifi-$ip"
if (!(Test-Path "$base.crt") -and !(Test-Path "$base.key")) {
    $gitDir = Split-Path -Parent (Split-Path -Parent (Get-Command git.exe).Source)
    $openssl = Join-Path $gitDir 'mingw64\bin\openssl.exe'
    $config = Join-Path $gitDir 'mingw64\etc\ssl\openssl.cnf'
    & $openssl req -x509 -newkey rsa:2048 -nodes -keyout "$base.key" -out "$base.crt" -days 7 -subj "/CN=$ip" -addext "subjectAltName=IP:$ip" -addext "basicConstraints=critical,CA:FALSE" -addext "extendedKeyUsage=serverAuth" -config $config
    if ($LASTEXITCODE) { throw 'Self-signed preview certificate generation failed.' }
}
if (!(Test-Path "$base.crt") -or !(Test-Path "$base.key")) { throw 'Certificate and key required.' }
Set-Content -Path .local/iphone.env -Encoding ASCII -Value @(
    "APP_ORIGIN=https://$($ip):3443"
    "TLS_CERT=../../$base.crt"
    "TLS_KEY=../../$base.key"
)
Write-Output "Wi-Fi preview for 30 minutes on https://$($ip):3443"
