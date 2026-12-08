const TWO = new Set(['git', 'npm', 'npx', 'pnpm', 'yarn', 'cargo', 'go', 'docker', 'pip', 'pip3', 'python', 'python3', 'make', 'dotnet', 'deno', 'bun'])
export function commandKeyOf(command: string): string {
  const t = command.trim().split(/\s+/)
  return t.length > 1 && TWO.has(t[0]) && !t[1].startsWith('-') ? `${t[0]} ${t[1]}` : t[0] || ''
}
