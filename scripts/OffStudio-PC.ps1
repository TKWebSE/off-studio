# PC only. The default application mode never creates a fresh data profile.
[CmdletBinding()]
param([ValidateSet('App','OldTransfer','NewTransfer')][string]$Mode='App', [switch]$Check)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).Path
$origin='http://127.0.0.1:5183/'
$port=5183
$profile=Join-Path $env:LOCALAPPDATA 'OffStudio\pc-browser'
$chrome=Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
$edge=Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
if(-not (Test-Path -LiteralPath $edge -PathType Leaf)){$edge=Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'}
if(-not (Test-Path -LiteralPath (Join-Path $repo 'index.html') -PathType Leaf) -or -not (Test-Path -LiteralPath (Join-Path $repo 'pc-transfer.html') -PathType Leaf)){throw 'Off Studio source or transfer page is missing.'}
if($Mode -eq 'OldTransfer'){
  $browser=$chrome; $url=$origin+'pc-transfer.html'; $browserArgs=@('--app='+$url)
}else{
  $browser=$edge; $url=$origin
  if($Mode -eq 'NewTransfer'){$url+='pc-transfer.html'}
  # The explicit transfer mode is the only path allowed to initialize a profile.
  if($Mode -eq 'App' -and -not (Test-Path -LiteralPath $profile -PathType Container)){throw 'Create and verify the new profile with -Mode NewTransfer first.'}
  $browserArgs=@(('--app='+$url),('--user-data-dir="'+$profile+'"'),'--no-first-run','--disable-sync','--disable-background-mode')
}
if(-not (Test-Path -LiteralPath $browser -PathType Leaf)){throw 'Required browser executable not found.'}
if($Check){[pscustomobject]@{Mode=$Mode;Origin=$origin;Browser=$browser;Arguments=$browserArgs;Repository=$repo};return}
$py=Get-Command python.exe -ErrorAction SilentlyContinue
if(-not $py){throw 'Python 3 is required.'}
$existing=@(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
if($existing.Count){
  foreach($listener in $existing){
    $proc=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    if($listener.LocalAddress -ne '127.0.0.1' -or $proc.CommandLine -notlike '*http.server*' -or ([string]$proc.CommandLine).IndexOf($repo,[StringComparison]::OrdinalIgnoreCase) -lt 0){throw 'Port 5183 is already occupied by an unrelated process.'}
  }
}else{
  Start-Process -FilePath $py.Source -ArgumentList @('-m','http.server',"$port",'--bind','127.0.0.1','--directory',('"'+$repo+'"')) -WorkingDirectory $repo -WindowStyle Hidden
}
# Verify the server assets against the selected checkout; never silently use an old build or fallback URL.
foreach($asset in @('index.html','styles.css','sw.js','src/app.js','src/core.js','src/audio.js','pc-transfer.html','src/pc-transfer.js','src/pc-transfer-ui.js')){
  $ok=$false
  for($i=0;$i -lt 20;$i++){
    try{
      $req=[Net.HttpWebRequest]::Create($origin+$asset); $req.Proxy=$null; $req.AllowAutoRedirect=$false; $req.Timeout=3000; $req.ReadWriteTimeout=3000
      $res=$req.GetResponse(); $sha=[Security.Cryptography.SHA256]::Create()
      try{$stream=$res.GetResponseStream(); $actual=[BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-',''); $expected=(Get-FileHash -LiteralPath (Join-Path $repo $asset) -Algorithm SHA256).Hash; $ok=[int]$res.StatusCode -eq 200 -and $actual -eq $expected}finally{$sha.Dispose();$res.Dispose()}
      if($ok){break}
    }catch{}
    Start-Sleep -Milliseconds 300
  }
  if(-not $ok){throw "Off Studio asset could not be verified: $asset"}
}
Start-Process -FilePath $browser -ArgumentList $browserArgs
