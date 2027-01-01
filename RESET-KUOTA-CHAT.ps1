#requires -Version 5.1
$ErrorActionPreference = "Stop"
$base = "http://127.0.0.1:3921"
try { $status = Invoke-RestMethod -Method Get -Uri "$base/chat/accounts" } catch { Write-Host "Bridge belum aktif." -ForegroundColor Red; exit 1 }
Write-Host "Akun aktif/terpilih per provider:" -ForegroundColor Cyan
foreach ($target in @('gemini','chatgpt','claude','grok')) {
    $items = $status.accounts.$target
    if ($items -and $items.Count -gt 0) { $items | Select-Object -First 1 | ForEach-Object { [PSCustomObject]@{ Provider=$target; Account=$_.id; Selected=$_.selected; Available=$_.available; Status=$_.kind; Reason=$_.why } } }
}
$target = (Read-Host "Provider yang kuotanya SUDAH pulih (gemini/chatgpt/claude/grok)").Trim().ToLower()
if ($target -notin @('gemini','chatgpt','claude','grok')) { Write-Host "Provider tidak valid."; exit 1 }
$account = $status.accounts.$target | Select-Object -First 1
if (-not $account) { Write-Host "Akun terpilih tidak ditemukan."; exit 1 }
$confirm = Read-Host "Pastikan kuota resmi $target sudah pulih. Ketik RESET untuk melanjutkan"
if ($confirm -cne "RESET") { Write-Host "Dibatalkan."; exit 0 }
$body = @{ target=$target; accountId=$account.id; confirmQuotaReset=$true } | ConvertTo-Json
try { Invoke-RestMethod -Method Post -Uri "$base/chat/accounts/reset" -ContentType "application/json" -Body $body | Format-List; Write-Host "Status lokal direset." -ForegroundColor Green }
catch { Write-Host "Gagal: $($_.Exception.Message)" -ForegroundColor Red; exit 1 }
