import {execFile} from 'node:child_process'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import type {MaterialPart} from '../shared/types.ts'

// Use only fixed commands. Paths are passed as environment values, document bytes via stdin.
const init=String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$methods = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1
}
$operation = $methods | Where-Object { $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1' } | Select-Object -First 1
function Wait-Result($op,[type]$resultType) {
  $task = $operation.MakeGenericMethod($resultType).Invoke($null,@($op))
  $task.GetAwaiter().GetResult()
}
`
const transcode=String.raw`
$file = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$source = Wait-Result ($file::GetFileFromPathAsync($env:MC_SOURCE)) $file
$target = Wait-Result ($file::GetFileFromPathAsync($env:MC_TARGET)) $file
$profile = [Windows.Media.MediaProperties.MediaEncodingProfile,Windows.Media,ContentType=WindowsRuntime]::CreateWav([Windows.Media.MediaProperties.AudioEncodingQuality,Windows.Media,ContentType=WindowsRuntime]::Auto)
$profile.Audio = [Windows.Media.MediaProperties.AudioEncodingProperties,Windows.Media,ContentType=WindowsRuntime]::CreatePcm(16000,1,16)
$codec = [Windows.Media.Transcoding.MediaTranscoder,Windows.Media,ContentType=WindowsRuntime]::new()
$codec.AlwaysReencode = $true
$prep = Wait-Result ($codec.PrepareFileTranscodeAsync($source,$target,$profile)) ([Windows.Media.Transcoding.PrepareTranscodeResult,Windows.Media,ContentType=WindowsRuntime])
if (!$prep.CanTranscode) { throw 'Unsupported audio codec' }
$progress = $methods | Where-Object { $_.GetParameters()[0].ParameterType.Name -like 'IAsyncActionWithProgress?1' } | Select-Object -First 1
$task = $progress.MakeGenericMethod([double]).Invoke($null,@($prep.TranscodeAsync()))
[void]$task.GetAwaiter().GetResult()
`
const recognize=String.raw`
$streamType = [Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$decoderType = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$bitmapType = [Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$engine = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]::TryCreateFromUserProfileLanguages()
if (!$engine) { throw 'Missing OCR language' }
function Read-Image($stream) {
  $stream.Seek(0)
  $decoder = Wait-Result ($decoderType::CreateAsync($stream)) $decoderType
  if ($decoder.PixelWidth -gt 8192 -or $decoder.PixelHeight -gt 8192 -or $decoder.PixelWidth * $decoder.PixelHeight -gt 25000000) { throw 'Image too large' }
  $bitmap = Wait-Result ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat,Windows.Graphics.Imaging,ContentType=WindowsRuntime]::Gray8,[Windows.Graphics.Imaging.BitmapAlphaMode,Windows.Graphics.Imaging,ContentType=WindowsRuntime]::Ignore)) $bitmapType
  try {
    $result = Wait-Result ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime])
    ($result.Lines | ForEach-Object { $_.Text }) -join [Environment]::NewLine
  } finally { $bitmap.Dispose() }
}
$inputStream = $streamType::new()
$writer = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForWrite($inputStream)
[Console]::OpenStandardInput().CopyTo($writer)
$writer.Flush()
$inputStream.Seek(0)
$parts = @()
if ($env:MC_TYPE -eq 'pdf') {
  $pdfType = [Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]
  $pdf = Wait-Result ($pdfType::LoadFromStreamAsync($inputStream)) $pdfType
  if ($pdf.PageCount -gt 30) { throw 'Too many pages' }
  for ($i=0; $i -lt $pdf.PageCount; $i++) {
    $page = $pdf.GetPage($i)
    $buffer = $streamType::new()
    try {
      $opts = [Windows.Data.Pdf.PdfPageRenderOptions,Windows.Data.Pdf,ContentType=WindowsRuntime]::new()
      $scale = 1800 / [Math]::Max([double]$page.Size.Width,[double]$page.Size.Height)
      $opts.DestinationWidth = [Math]::Max(1,[int]($page.Size.Width * $scale))
      $opts.DestinationHeight = [Math]::Max(1,[int]($page.Size.Height * $scale))
      [void][System.WindowsRuntimeSystemExtensions]::AsTask($page.RenderToStreamAsync($buffer,$opts)).GetAwaiter().GetResult()
      $parts += [pscustomobject]@{location=('第 '+($i+1)+' 页');text=[string](Read-Image $buffer)}
    } finally { $page.Dispose(); $buffer.Dispose() }
  }
} else {
  $parts += [pscustomobject]@{location='图片文字';text=[string](Read-Image $inputStream)}
}
ConvertTo-Json -InputObject $parts -Compress
`

function run(script:string,env:Record<string,string>,timeout:number,data?:Uint8Array):Promise<string>{
  const shell=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
  return new Promise((resolve,reject)=>{
    const child=execFile(shell,['-NoLogo','-NoProfile','-NonInteractive','-Command',init+script],{
      windowsHide:true,timeout,maxBuffer:12*1024*1024,env:{...process.env,...env},encoding:'utf8',
    },(err,stdout,stderr)=>err?reject(Object.assign(err,{stderr})):resolve(stdout))
    child.stdin?.on('error',()=>{})
    child.stdin?.end(data)
  })
}

export async function windowsTranscode(source:string,target:string){
  await writeFile(target,'',{flag:'wx'})
  try{await run(transcode,{MC_SOURCE:source,MC_TARGET:target},300000)}
  catch{throw Error('Windows 无法转换录音。请检查媒体组件和 Windows PowerShell，或导入 16 kHz 单声道 16 位 PCM WAV。')}
}

// This module runs inside the bounded document worker. Never send a PDF to a service.
export async function windowsPdf(data:Uint8Array,ocr=recognizeText):Promise<MaterialPart[]>{
  const {PDFiumLibrary}=await import('@hyzyla/pdfium/inline')
  const library=await PDFiumLibrary.init({disableBase64Warning:true})
  try{
    const doc=await library.loadDocument(data).catch((error:Error)=>{
      if(/password|security/i.test(error.message))throw Error('PDF 已加密，请先在本机导出无密码副本。')
      throw Error('PDF 无法打开，请检查文件是否完整，或重新导出 PDF。')
    })
    try{
      const count=doc.getPageCount()
      if(count>500)throw Error('PDF 超过 500 页，请拆分后导入。')
      const parts:MaterialPart[]=[]
      let length=0
      for(let i=0;i<count;i++){
        const page=doc.getPage(i)
        try{
          const text=page.getText().replaceAll('\0','').trim()
          length+=text.length
          if(length>500000)throw Error('文件文字超过索引上限，请拆分后导入。')
          if(text)parts.push({location:'第 '+(i+1)+' 页',text})
        }finally{page.close()}
      }
      if(parts.length)return parts
      if(count>30)throw Error('PDF 未检测到文字层。扫描件请拆成每份不超过 30 页再导入。')
    }finally{doc.destroy()}
  }finally{library.destroy()}
  return ocr('pdf',data)
}

export function windowsText(type:string,data:Uint8Array){
  return type==='pdf'?windowsPdf(data):recognizeText(type,data)
}

async function recognizeText(type:string,data:Uint8Array):Promise<MaterialPart[]>{
  try{
    const result=JSON.parse(await run(recognize,{MC_TYPE:type},type==='pdf'?75000:20000,data))
    if(!Array.isArray(result)||result.some(part=>typeof part?.text!=='string'||typeof part.location!=='string'))throw Error()
    return result
  }catch(error){
    const e=error as NodeJS.ErrnoException & {killed?:boolean;stderr?:string}
    if(e.code==='ENOENT'||e.code==='EACCES'||e.code==='EPERM')throw Error('无法启动 Windows PowerShell，请检查系统组件或联系管理员。')
    if(e.killed)throw Error('文字识别超时，请拆分文件或降低图片分辨率。')
    if(e.stderr?.includes('Missing OCR language'))throw Error('未找到 Windows OCR 语言包，请在系统语言设置中安装对应的文字识别组件。')
    if(e.stderr?.includes('Image too large'))throw Error('图片尺寸过大，请降低分辨率后再试。')
    throw Error((type==='pdf'?'PDF 没有可读文字层，扫描页':'图片')+'识别失败。请检查 Windows OCR 和 PowerShell，或改用带文字层的 PDF。')
  }
}
