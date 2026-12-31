$ErrorActionPreference = "Stop"
$env:OWNER_LOGIN = Read-Host "Login (3-32 chars, a-z 0-9 _ -)"
$secret = Read-Host "Passphrase (16-128 chars)" -AsSecureString
try {
    $env:OWNER_PASSPHRASE = [Net.NetworkCredential]::new("", $secret).Password
    node scripts/local.mjs dev owner create
    if ($LASTEXITCODE) { throw "Owner creation failed" }
} finally {
    $secret.Dispose()
    Remove-Item Env:OWNER_LOGIN, Env:OWNER_PASSPHRASE -ErrorAction SilentlyContinue
}
