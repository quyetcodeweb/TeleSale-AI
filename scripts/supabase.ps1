param(
    [Parameter(Mandatory=$true)][ValidateSet('init','migrate','password','owner','revoke')][string]$Stage,
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-z0-9]{20}$')][string]$ProjectRef,
    [Parameter(Mandatory=$true)][ValidatePattern('^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$')][string]$Pooler
)
# For a new, dedicated pilot project only. Run from the repository root.
$ErrorActionPreference = 'Stop'
if (!(Test-Path apps/api/dist/cloud.js)) { throw 'Run pnpm build first.' }
if ((Read-Host "Confirm the dedicated pilot project by re-entering its project ref") -cne $ProjectRef) { throw 'Cancelled.' }
$previous = @{}
foreach ($key in 'PGPASSWORD','PGUSER','PGDATABASE','PGHOST','PGPORT','PGSSLMODE','PGSSLROOTCERT','MIGRATION_URL','PILOT_PROJECT_REF','PILOT_ADMIN_URL','OWNER_LOGIN','OWNER_PASSPHRASE','PATH') {
    $previous[$key] = [Environment]::GetEnvironmentVariable($key)
}
$secret = Read-Host 'Pilot Postgres admin password' -AsSecureString
try {
    $env:PATH = "$PWD\.tools\node_modules\node-win-x64\bin;$PWD\.tools\node_modules\@pnpm\exe.win32-x64;$PWD\.tools\pgsql\bin;$env:PATH"
    $env:PGUSER = "postgres.$ProjectRef"
    $env:PGDATABASE = 'postgres'
    $env:PGHOST = $Pooler
    $env:PGPORT = '5432'
    $env:PGSSLMODE = 'verify-full'
    $env:PGSSLROOTCERT = 'system'
    $env:PGPASSWORD = [Net.NetworkCredential]::new('', $secret).Password
    $encoded = [Uri]::EscapeDataString($env:PGPASSWORD)
    $url = "postgresql://postgres.$($ProjectRef):$($encoded)@$($Pooler):5432/postgres"
    switch ($Stage) {
        'init' {
            psql.exe -X -v ON_ERROR_STOP=1 -f apps/api/prisma/pilot-init.sql
        }
        'migrate' {
            $env:MIGRATION_URL = "$($url)?schema=telesales&sslmode=require&sslaccept=strict"
            pnpm --filter @tsai/api migrate
            if ($LASTEXITCODE) { throw 'Migration failed, check the pilot project before retrying.' }
            psql.exe -X -v ON_ERROR_STOP=1 -f apps/api/prisma/pilot-grants.sql
        }
        'password' {
            psql.exe -X -v ON_ERROR_STOP=1 -c '\password ts_app'
        }
        default {
            $env:PILOT_ADMIN_URL = $url
            $env:PILOT_PROJECT_REF = $ProjectRef
            $action = 'revoke'
            if ($Stage -eq 'owner') {
                $action = 'create'
                $env:OWNER_LOGIN = Read-Host 'Pilot owner login (3-32 chars, a-z 0-9 _ -)'
                $ownerSecret = Read-Host 'Pilot passphrase (16-128 chars)' -AsSecureString
                $env:OWNER_PASSPHRASE = [Net.NetworkCredential]::new('', $ownerSecret).Password
            }
            node apps/api/scripts/pilot-owner.mjs $action
        }
    }
    if ($LASTEXITCODE) { throw 'Pilot step failed. Check TLS and project settings.' }
} finally {
    $secret.Dispose()
    if ($ownerSecret) { $ownerSecret.Dispose() }
    foreach ($key in $previous.Keys) { [Environment]::SetEnvironmentVariable($key,$previous[$key]) }
    $encoded = $null
    $url = $null
}
