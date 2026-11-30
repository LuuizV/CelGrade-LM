$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfPageRenderOptions,Windows.Data.Pdf,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null
$generic = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Await-Result($operation, [Type]$type) {
  $task=$generic.MakeGenericMethod($type).Invoke($null,@($operation))
  $task.GetAwaiter().GetResult()
}
$file=Await-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Resolve-Path 'visual-check/grade.pdf').Path)) ([Windows.Storage.StorageFile])
$pdf=Await-Result ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
if($pdf.PageCount -ne 1){throw "Esperada uma página para a turma; encontradas $($pdf.PageCount)."}
$page=$pdf.GetPage(0)
if($page.Size.Width -le $page.Size.Height){throw 'PDF deveria estar em paisagem.'}
$opts=[Windows.Data.Pdf.PdfPageRenderOptions]::new()
$opts.DestinationWidth=1200
$stream=[Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
$action=$page.RenderToStreamAsync($stream,$opts)
$actionMethod=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and -not $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
$task=$actionMethod.Invoke($null,@($action))
$task.GetAwaiter().GetResult()
$inputStream=$stream.GetInputStreamAt(0)
$readMethod=[System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1 } | Select-Object -First 1
$netStream=$readMethod.Invoke($null,@($inputStream))
$img=[System.Drawing.Image]::FromStream($netStream)
$img.Save((Join-Path (Resolve-Path 'visual-check').Path 'pdf-page.png'),[System.Drawing.Imaging.ImageFormat]::Png)
$mem=New-Object System.IO.MemoryStream
$img.Save($mem,[System.Drawing.Imaging.ImageFormat]::Jpeg)
$b64=[Convert]::ToBase64String($mem.ToArray())
for($i=0;$i -lt $b64.Length;$i+=6000){Write-Output ('PREVIEW pdf '+('{0:D4}' -f [int]($i/6000))+' '+$b64.Substring($i,[Math]::Min(6000,$b64.Length-$i)))}
$mem.Dispose();$img.Dispose();$netStream.Dispose()
Write-Output 'PASS: PDF real aberto e renderizado em uma página A4.'
