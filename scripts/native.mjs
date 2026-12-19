import { mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

mkdirSync('work/swift-cache',{recursive:true})
execFileSync('/usr/bin/xcrun',['swiftc','-parse-as-library','-O','-target',
  (process.arch === 'arm64' ? 'arm64' : 'x86_64') + '-apple-macos15.0',
  '-module-cache-path',resolve('work/swift-cache'),'native/Capture.swift','-o',resolve('work/meeting-audio')],{stdio:'inherit'})
