Set-Location $PSScriptRoot
$port = 8787
$busy = $false
try {
  $client = New-Object System.Net.Sockets.TcpClient
  $client.Connect("127.0.0.1", $port)
  $busy = $true
  $client.Close()
} catch {
  $busy = $false
}

if ($busy) {
  Start-Process "http://127.0.0.1:$port/"
  Write-Host "Al Medio ya esta en marcha: http://127.0.0.1:$port/"
  exit 0
}

Start-Process powershell -ArgumentList "-NoProfile","-WindowStyle","Hidden","-Command","Start-Sleep -Milliseconds 800; Start-Process 'http://127.0.0.1:$port/'"
Write-Host "Al Medio: http://127.0.0.1:$port/"
Write-Host "En el celular, con el mismo Wi-Fi, usa la direccion que aparece abajo."
python servidor.py
