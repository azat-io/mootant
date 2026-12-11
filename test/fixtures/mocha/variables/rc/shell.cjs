module.exports = {
  slow: process.env.SHELL?.endsWith('zsh') ? 100 : 75,
}
