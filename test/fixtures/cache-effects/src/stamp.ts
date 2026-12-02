export function stamp(commit: string): string {
  return commit === '' ? 'dev' : commit.slice(0, 7)
}
