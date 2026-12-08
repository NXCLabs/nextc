import type { AgentRole } from '@shared/types'
export const ROLE_LABEL: Record<AgentRole, string> = { default: 'NextC', architect: 'Architect', developer: 'Developer', debugger: 'Debugger', reviewer: 'Reviewer', tester: 'Tester' }
export const ROLE_SUMMARY: Record<AgentRole, string> = {
  default: 'General-purpose coding agent',
  architect: 'Plans application structure and approach. Read-only; ends with a plan you can approve.',
  developer: 'Implements features and refactors, then verifies them with builds and tests.',
  debugger: 'Reproduces failures, finds the root cause and fixes it with the smallest change.',
  reviewer: 'Reviews code and recent changes for bugs, security and regressions. Read-only.',
  tester: 'Writes and runs tests. Can only modify test files; reports source bugs to the team board.'
}
export const ROLE_TOOLS: Record<AgentRole, string> = {
  default: 'All tools', architect: 'Read, search, read-only commands, memory, plan', developer: 'All tools', debugger: 'All tools', reviewer: 'Read, search, read-only commands (git diff/log)', tester: 'All tools · writes limited to test files'
}
