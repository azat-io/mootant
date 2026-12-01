console.log('[preload] hello')
process.stdout.write('[preload] no newline')
process.on('exit', () => {
  console.log('[preload] bye')
})
