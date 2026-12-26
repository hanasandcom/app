import type { OrganizationSettings } from './profile-api'

type Edits = Pick<OrganizationSettings, 'name' | 'slug' | 'retentionDays'>

// Keep only local changes so refreshed values still reach untouched inputs.
export function pendingOrganizationEdits(current: Edits, baseline: Edits | null): Edits {
    const pending: Edits = {}
    if (current.name !== undefined && current.name !== baseline?.name) pending.name = current.name
    if (current.slug !== undefined && current.slug !== (baseline?.slug ?? '')) pending.slug = current.slug
    if (current.retentionDays !== undefined && current.retentionDays !== (baseline?.retentionDays ?? 365)) pending.retentionDays = current.retentionDays
    return pending
}
