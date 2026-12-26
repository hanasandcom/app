import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import { Text } from './LocalizedText'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, SectionTitle } from './ui'
import { useAppTheme } from '../theme/context'
import { managedAvatarUrl, managedProfileUrl, mayOpenUserOrganization, type ManagedProfile, type ManagedUser, type UserAction, type UserOrganization, type UserSnapshot } from '../lib/user-management'

export function UserManagementDetail({ settings, user, snapshot, profile, profileError, busy, disabled, boundary, onAction, onOrganization, onBack }: {
    settings: AppSettings; user: ManagedUser; snapshot: UserSnapshot; profile: ManagedProfile | null; profileError: string
    busy: boolean; disabled: boolean; boundary: number; onAction: (action: UserAction) => void
    onOrganization: (organization: UserOrganization) => void; onBack: () => void
}) {
    const [failedAvatar, setFailedAvatar] = useState('')
    const avatar = user.active ? managedAvatarUrl(settings, profile?.avatar || user.avatar) : null
    const theme = useAppTheme(), meta = { color: theme.textMuted, lineHeight: 21 }
    let profileLink: string | null = null
    try { profileLink = managedProfileUrl(settings, user.username) } catch { /* Invalid custom sites cannot produce a safe profile link. */ }
    return <View key={`user-detail:${boundary}:${user.id}`} style={{ gap: 12 }}>
        <Pressable accessibilityRole='button' accessibilityLabel='Back to users' disabled={busy} onPress={onBack} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 36 }}><ChevronLeft size={20} color={theme.text} /><Text style={meta}>Users</Text></Pressable>
        <GlassCard style={{ gap: 10 }}>
            {avatar && failedAvatar !== avatar ? <Image source={{ uri: avatar }} accessibilityLabel={`${user.username} avatar`} style={{ width: 72, height: 72, borderRadius: 36 }} onError={() => setFailedAvatar(avatar)} /> : <Text style={{ color: theme.accentAlt, fontSize: 26 }}>{(user.name || user.username).trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</Text>}
            <SectionTitle eyebrow={user.active ? 'Active account' : 'Inactive account'} title={user.name || user.username} body={`@${user.username}`} />
            <Text selectable style={meta}>Account ID: {user.id}</Text>
            {!!user.email && <Text selectable style={meta}>{user.email}</Text>}
            {!!user.createdAt && <Text style={meta}>Created {when(user.createdAt)}</Text>}
            {!!user.lastLoginAt && <Text style={meta}>Last login {when(user.lastLoginAt)}</Text>}
            {!!user.deactivatedAt && <Text style={meta}>Deactivated {when(user.deactivatedAt)}</Text>}
            {!!profileLink && <Text selectable style={meta}>{profileLink}</Text>}
            <InlineNotice message={profileError} />
            {!!profile?.deletionScheduledAt && <Text style={meta}>Deletion scheduled {when(profile.deletionScheduledAt)}</Text>}
        </GlassCard>
        {!!user.organizations.length && <GlassCard style={{ gap: 10 }}>
            <SectionTitle title='Organizations' />
            {user.organizations.map(org => {
                const canOpen = mayOpenUserOrganization(settings, snapshot, org)
                return <Pressable key={org.id} accessibilityRole={canOpen ? 'button' : undefined} disabled={busy || !canOpen} onPress={() => onOrganization(org)}
                    style={{ flexDirection: 'row', alignItems: 'center', minHeight: 42, gap: 8 }}>
                    <Text style={[meta, { flex: 1 }]}>{org.name} · {org.status}</Text>
                    {canOpen && <ChevronRight color={theme.textMuted} size={17} />}
                </Pressable>
            })}
        </GlassCard>}
        {snapshot.access.canWrite && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <PillButton label={user.active ? 'Deactivate' : 'Activate'} disabled={disabled} onPress={() => onAction(user.active ? 'deactivate' : 'activate')} />
            <PillButton label='Delete' tone='danger' disabled={disabled} onPress={() => onAction('delete')} />
        </View>}
    </View>
}
function when(value: string | null) { return value ? new Date(value).toLocaleString() : 'Not recorded' }
