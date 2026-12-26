import { expect, test } from 'bun:test'
import { ruleCopy } from './rule-copy'
import { cronIssue, cronState } from './cron-display'

test('default descriptions explain commands and preserve custom text', () => {
    const rule = { id: 'process.recon.id.v1', name: 'id reconnaissance', explanation: 'The id command was executed. Review the user.', enabled: true, definition: {}, severity: 'low' }
    expect(ruleCopy(rule).explanation).toContain('group IDs')
    expect(ruleCopy({ ...rule, explanation: 'Custom context' }).explanation).toBe('Custom context')
})
test('compact job states keep real failure counts and omit internal control modes', () => {
    expect(cronState({ status: 'observable', running: false })).toBe('')
    expect(cronIssue('0 loop errors; 975 evaluation tasks in dead letter.')).toBe('975 tasks failed • retries stopped')
})
