class PcmRecorder extends AudioWorkletProcessor {
  constructor({processorOptions}) {
    super()
    this.sources = processorOptions.sources
    this.chunkSize = sampleRate * 2
    this.buffers = Object.fromEntries(this.sources.map(source => [source, new Int16Array(this.chunkSize)]))
    this.offset = 0
    this.streaming = processorOptions.streaming
    this.streamOffset = 0
    this.packetSize = Math.round(sampleRate / 5)
    this.cursor = 0
    this.active = false
    this.port.onmessage = ({data}) => {
      this.active = data.command === 'resume'
      if (!this.active) this.flush()
      this.port.postMessage({ack: data.command, frames: this.cursor})
    }
  }
  flush() {
    if (!this.offset) return
    this.flushStream()
    const tracks = Object.fromEntries(this.sources.map(source => [source, this.buffers[source].slice(0, this.offset)]))
    this.port.postMessage({startFrame: this.cursor - this.offset, tracks}, Object.values(tracks).map(pcm => pcm.buffer))
    this.offset = 0
    this.streamOffset = 0
  }
  flushStream() {
    if (!this.streaming || this.offset === this.streamOffset) return
    const frames = this.offset - this.streamOffset
    for (const source of this.sources) {
      const packet = this.buffers[source].slice(this.streamOffset,this.offset)
      this.port.postMessage({streamFrame:this.cursor - frames, packet, streamSource:source}, [packet.buffer])
    }
    this.streamOffset = this.offset
  }
  process(inputs, outputs) {
    if (!this.active) return true
    const frames = outputs[0][0].length
    const channels = this.sources.map(source => inputs[source === 'mic' ? 0 : 1] ?? [])
    const peaks = this.sources.map(() => 0)
    for (let frame = 0; frame < frames; frame++) {
      for (let i = 0; i < this.sources.length; i++) {
        const channel = channels[i]
        const value = channel.reduce((sum, samples) => sum + (samples[frame] || 0), 0) / (channel.length || 1)
        this.buffers[this.sources[i]][this.offset] = Math.round(Math.max(-1, Math.min(1, value)) * 32767)
        peaks[i] = Math.max(peaks[i], Math.abs(value))
      }
      this.cursor++
      this.offset++
      if (this.offset - this.streamOffset === this.packetSize) this.flushStream()
      if (this.offset === this.chunkSize) this.flush()
    }
    if (this.cursor % 2048 < frames) {
      this.port.postMessage({frames: this.cursor, levels: Object.fromEntries(this.sources.map((source, i) => [source, peaks[i]]))})
    }
    return true
  }
}
registerProcessor('pcm-recorder', PcmRecorder)
