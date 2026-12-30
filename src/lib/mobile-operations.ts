import type { AppSettings } from '../types'
import { accountRequest } from './profile-api'

export type Operation = { kind: 'Chat' | 'Deploy' | 'Event'; title: string; detail: string; time: string; chat?: string; service?: string }

function rows(value: unknown) {
    if (!Array.isArray(value)) throw new Error('Activity unavailable.')
    return value.filter((row): row is Record<string,unknown>=>!!row && typeof row==='object')
}

export async function workspaceOperations(settings: AppSettings, signal: AbortSignal) {
    if (settings.impersonationToken || settings.impersonatingUserId) throw new Error('Return to your own workspace.')
    const data = await accountRequest<Record<string,unknown>>(settings,'ai/workspace',{signal})
    const items: Operation[] = []
    for (const row of rows(data.conversations)) {
        if (row.archivedAt || typeof row.id!=='string' || typeof row.updatedAt!=='string') continue
        items.push({kind:'Chat',title:String(row.title || 'Chat'),detail:'Hanasand AI',time:row.updatedAt,chat:row.id})
    }
    for (const row of rows(data.deployments ?? [])) {
        if (typeof row.serviceName!=='string' || typeof row.updatedAt!=='string') continue
        items.push({kind:'Deploy',title:row.serviceName,service:row.serviceName,
            detail:[row.vmName,row.status].filter(Boolean).join(' · '),time:row.updatedAt})
    }
    return {items,hasDeployments:Array.isArray(data.deployments)}
}

export async function accountEvents(settings: AppSettings, signal: AbortSignal) {
    if (settings.impersonationToken || settings.impersonatingUserId) throw new Error('Return to your own workspace.')
    const data = await accountRequest<Record<string,unknown>>(settings,'workspace/activity',{signal})
    return rows(data.events).map((event): Operation=>({
        kind:'Event',title:String(event.title || 'Event').replace(/[_.]/g,' '),
        detail:[event.service,event.outcome].filter(Boolean).join(' · '),time:String(event.time),
    }))
}
