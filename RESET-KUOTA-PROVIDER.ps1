#requires -Version 5.1
$ErrorActionPreference = "Stop"
$base = "http://127.0.0.1:3921"
Write-Host "Membaca status provider EFAST..."
try {
    $status = Invoke-RestMethod -Method Get -Uri "$base/video/providers"
} catch {
    Write-Host "Bridge belum aktif. Jalankan EFAST Studio terlebih dahulu." -ForegroundColor Red
    exit 1
}
$status.providers | Format-Table name, label, available, until, why -AutoSize
Write-Host ""
$provider = Read-Host "Masukkan ID provider yang kuotanya SUDAH pulih (contoh: vids)"
if ([string]::IsNullOrWhiteSpace($provider)) { Write-Host "Dibatalkan."; exit 0 }
$confirm = Read-Host "Pastikan dashboard resmi provider menyatakan kuota sudah pulih. Ketik RESET untuk melanjutkan"
if ($confirm -cne "RESET") { Write-Host "Dibatalkan."; exit 0 }
$body = @{ provider = $provider.Trim(); confirmQuotaReset = $true } | ConvertTo-Json
try {
    $result = Invoke-RestMethod -Method Post -Uri "$base/video/providers/reset" -ContentType "application/json" -Body $body
    $result | Format-List
    Write-Host "Status lokal direset. Job terkait akan dilanjutkan oleh Bridge." -ForegroundColor Green
} catch {
    Write-Host "Gagal mereset: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
