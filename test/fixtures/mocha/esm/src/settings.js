let defaults = await Promise.resolve({ retries: 3 })

export function getRetries(overrides) {
  return overrides.retries ?? defaults.retries
}
