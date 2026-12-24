// The recorder needs a clock, not an output session on the user's speakers.
export function recordingContextOptions(windows:boolean){
  return windows?{sampleRate:16000,sinkId:{type:'none' as const}}:{sampleRate:16000}
}

export function displayOptions(windows:boolean){
  return {
    video:windows?{width:{ideal:16},height:{ideal:16},frameRate:{ideal:1}}:true,
    audio:windows?{echoCancellation:false,noiseSuppression:false,autoGainControl:false,
      suppressLocalAudioPlayback:false}:true,
    systemAudio:'include' as const,selfBrowserSurface:'exclude' as const,
  }
}
