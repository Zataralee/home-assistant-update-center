[CmdletBinding()]
param([Parameter(Mandatory)][string]$AppsShare)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$shareRoot = (Resolve-Path -LiteralPath $AppsShare).ProviderPath
$destination = [IO.Path]::GetFullPath((Join-Path $shareRoot 'update_center'))
$destinationPrefix = $destination.TrimEnd('\') + '\'
$sharePrefix = $shareRoot.TrimEnd('\') + '\'
if (-not $destinationPrefix.StartsWith($sharePrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'The app destination must be inside the specified local apps share.'
}

$localCommit = git -C $repoRoot rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw 'Could not read the local Git revision.' }
$remoteRef = git -C $repoRoot ls-remote --exit-code origin refs/heads/main
if ($LASTEXITCODE -ne 0) { throw 'Could not verify the GitHub main branch.' }
$remoteCommit = ($remoteRef -split '\s+')[0]
if ($localCommit -ne $remoteCommit) {
    throw 'Deploy from the same commit as GitHub main. Push and verify the changes first.'
}

$archive = Join-Path ([IO.Path]::GetTempPath()) ('update-center-' + [Guid]::NewGuid().ToString('N') + '.zip')
try {
    git -C $repoRoot archive --format=zip "--output=$archive" "${remoteCommit}:update_center"
    if ($LASTEXITCODE -ne 0) { throw 'Could not archive the published app.' }
    $zip = [IO.Compression.ZipFile]::OpenRead($archive)
    $copied = 0
    try {
        foreach ($entry in $zip.Entries) {
            if (-not $entry.Name) { continue }
            $file = [IO.Path]::GetFullPath((Join-Path $destination $entry.FullName))
            if (-not $file.StartsWith($destinationPrefix, [StringComparison]::OrdinalIgnoreCase)) {
                throw 'The app archive contains a path outside the destination.'
            }
            [IO.Directory]::CreateDirectory((Split-Path -Parent $file)) | Out-Null
            $temporary = $file + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
            try {
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $temporary)
                $sourceStream = $entry.Open()
                try { $expected = (Get-FileHash -InputStream $sourceStream -Algorithm SHA256).Hash }
                finally { $sourceStream.Dispose() }
                if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash -ne $expected) {
                    throw "Checksum mismatch for $($entry.FullName)."
                }
                [IO.File]::Move($temporary, $file, $true)
                $copied++
            } finally {
                if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
            }
        }
    } finally { $zip.Dispose() }
    [pscustomobject]@{Commit = $remoteCommit; FilesVerified = $copied; AppDirectory = $destination}
} finally {
    if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive }
}
