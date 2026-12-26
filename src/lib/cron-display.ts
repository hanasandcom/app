import type { WorkspaceCronJob } from './workspace-data'

export function cronState(job: Pick<WorkspaceCronJob, 'running' | 'status'>) {
    if (job.running) return 'Running'
    if (['observable', 'enabled'].includes(job.status)) return ''
    return job.status.charAt(0).toUpperCase() + job.status.slice(1).replaceAll('_', ' ')
}
export function cronSchedule(schedule: string) {
    return schedule.replace(/^Every 1 minute$/, 'Every minute')
        .replace('On watchlist/source changes; manually runnable', 'On source or watchlist changes')
        .replace('Driven by collection loop and ad hoc TI runs', 'During scheduled and manual runs')
}
export function cronIssue(reason: string) {
    return reason.replace(/^The operation timed out\.?$/i, 'A task exceeded its time limit')
        .replace('source-pack worker has not run; no active or collection-ready source-pack rows', 'No sources ready to collect')
        .replace(/^0 loop errors; /, '')
        .replace(/(\d+) (?:automatic review|evaluation) tasks? in dead letter\.?/g, (_, count) => count + (count === '1' ? ' task' : ' tasks') + ' failed • retries stopped')
        .replace(/(\d+) dead letter/g, '$1 no longer retrying')
}
