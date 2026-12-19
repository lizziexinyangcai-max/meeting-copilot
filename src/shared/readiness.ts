import { doubao } from './provider-presets.ts'
import type { Settings } from './types.ts'

export type Scenario='mic'|'both'|'import'
export type Access='not-determined'|'denied'|'restricted'|'granted'|'unknown'
export interface DeviceCheck {
  platform?:string;version:string;system:string;runtime:string;arch:string;mic:Access;screen:Access
  audioHelper:boolean;voiceModel:boolean;writable:boolean;available:number|null
}
export const accessLabels:Record<Access,string>={
  granted:'已允许',denied:'未允许',restricted:'受系统限制','not-determined':'首次使用时询问',unknown:'需在系统设置确认',
}
export const storageStatus=(data:DeviceCheck)=>{
  if(!data.writable)return '无法写入'
  if(data.available===null)return '空间未知'
  return data.available<64*1024*1024?'空间不足':data.available<1024**3?'空间偏少':'可用'
}
export function serviceState(settings:Settings|null,kind:'asr'|'llm',scenario:Scenario){
  if(!settings)return '读取中'
  if(settings.credentialAccess)return '无法读取配置'
  if(kind==='asr'&&scenario==='import'&&settings.hasAsrFileKey&&settings.asr.baseUrl===doubao.baseUrl)return '已存文件密钥'
  const endpoint=settings[kind]
  if(endpoint.hasKey)return '已存密钥'
  if(/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(endpoint.baseUrl))return '本机地址'
  return '未配置'
}

// Only normalized, explicitly allowed fields can enter a shared bug report.
export function supportReport(data:DeviceCheck){
  const version=(s:string)=>/^\d{1,4}(?:\.\d{1,5}){0,3}$/.test(s)?s:'unknown'
  const permission=(key:Access)=>Object.hasOwn(accessLabels,key)?key:'unknown'
  return [
    'Meeting Copilot '+version(data.version),
    (data.platform==='win32'?'Windows ':'macOS ')+version(data.system)+' · '+(['arm64','x64'].includes(data.arch)?data.arch:'unknown'),
    'Electron '+version(data.runtime),
    '麦克风权限 '+permission(data.mic),
    data.platform==='win32'?'系统声音 默认输出回环':'屏幕录制权限 '+permission(data.screen),
    '系统音频组件 '+(data.audioHelper?'可执行':'不可用'),
    '本机音色模型 '+(data.voiceModel?'已安装':'未安装'),
    '录音目录 '+storageStatus(data),
  ].join('\n')
}
