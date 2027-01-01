param([switch]$Iphone, [switch]$M6)
if ($Iphone -and $M6) { throw 'M6 preview is loopback only.' }
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $env:PATH = "$PWD\.tools\node_modules\node-win-x64\bin;$PWD\.tools\node_modules\@pnpm\exe.win32-x64;$env:PATH"
    $env:NEXT_TELEMETRY_DISABLED = '1'
    $env:CHECKPOINT_DISABLE = '1'
    if (!(Test-Path .local/dev.env) -or !(Test-Path apps/api/dist/main.js) -or !(Test-Path apps/web/out/index.html)) {
        throw 'Set up the local profile and build first. See README.md.'
    }
    if ((Test-Path .local/pgdata/PG_VERSION) -and (Test-Path .tools/pgsql/bin/pg_ctl.exe)) {
        & .tools/pgsql/bin/pg_ctl.exe status -D .local/pgdata | Out-Null
        if ($LASTEXITCODE -eq 3) {
            & .tools/pgsql/bin/pg_ctl.exe start -D .local/pgdata -l .local/postgres.log -w
        }
        if ($LASTEXITCODE) { throw 'Local PostgreSQL unavailable.' }
    }
    node scripts/local.mjs dev owner status
    if ($LASTEXITCODE -eq 3) { & .\scripts\init-owner.ps1 }
    if ($LASTEXITCODE) { throw 'Owner setup failed.' }
    if ($Iphone) {
        & .\scripts\wifi.ps1
        node scripts/local.mjs dev iphone
    } elseif ($M6) {
        node scripts/local.mjs dev preview
    } else {
        node scripts/local.mjs dev start
    }
} finally {
    Pop-Location
}
