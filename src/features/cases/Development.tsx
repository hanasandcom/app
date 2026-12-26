import { ScrollMore } from '../../components/ScrollMore'
import { ExternalLink, Link2, Unlink, Search } from 'lucide-react-native'
import { IconAction } from '../../components/CompactControls'
import { Linking, View } from 'react-native'
import { DropdownMenu, GlassCard, InlineNotice, PillButton } from '../../components/ui'
import { CaseInput, CaseText, Options } from './ui'
import { own, text, type Repository, type Row } from './model'
import type { CaseController } from './controller'
import type { AppSettings } from '../../types'
export type DevelopmentPage = { items: Row[]; hasMore: boolean; offset: number }
export type CommitPage = { items: Row[]; nextCursor?: string }
export function Development({ settings, ops, host, repositories, repositoryError, developmentError, page, canConnect, draft, setDraft, commits, selected, select, loadCommits, developmentPage, connect, disconnect, link, secret, hideSecret }: {
    settings: AppSettings; ops: CaseController; host: number; repositories: Repository[] | null; repositoryError: string; developmentError: string; page: DevelopmentPage | null; canConnect: boolean
    draft: { provider: string; url: string; search: string }; setDraft: (v: Partial<{ provider: string; url: string; search: string }>) => void
    commits: CommitPage | null; selected: string; select: (v: string) => void
    loadCommits: (next?: string) => void; developmentPage: (offset: number) => void
    connect: () => void; disconnect: (v: Repository) => void; link: (commit: string) => void
    secret: { secret: string; webhookUrl: string } | null; hideSecret: () => void
}) {
    const writable = own(settings) && ops.idle(host) && !ops.locked
    return <View style={{ gap: 12 }}>

        <GlassCard>
            <View style={{ gap: 10 }}>
                <CaseText heading>Development history</CaseText>
                {!!developmentError && <InlineNotice message={developmentError} />}

                {page?.items.map((entry, i) => <View key={`${text(entry.repository_id)}:${text(entry.kind)}:${text(entry.external_id)}:${i}`} style={{ gap: 4 }}>
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                        <View style={{ flex: 1 }}>
                            <CaseText heading>{text(entry.title) || text(entry.external_id)}</CaseText>
                            <CaseText>{[entry.kind, entry.state, entry.author, entry.branch].map(v => text(v)).filter(Boolean).join(' · ')}</CaseText>
                            {!!entry.updated_at && <CaseText>{new Date(text(entry.updated_at)).toLocaleString()}</CaseText>}
                        </View>
                        <IconAction icon={ExternalLink}
                            label='Open change on repository website'
                            onPress={() => { if (!ops.idle(host)) return; try { const u = new URL(text(entry.url)); if (u.protocol === 'https:' && !u.username && !u.password) void Linking.openURL(u.href).catch(() => {}) } catch { /* Invalid external links are not opened. */ } }}
                        />
                    </View>
                </View>)}

                {page && !page.items.length && <CaseText>No linked changes.</CaseText>}

                {page?.hasMore && <ScrollMore remote disabled={!ops.idle(host)} load={() => developmentPage(page.offset + 50)} />}

            </View>
        </GlassCard>

        <GlassCard>
            <View style={{ gap: 10 }}>
                <CaseText heading>Link a commit</CaseText>

                <DropdownMenu title='Repository' label={repositories?.find(r => r.id === selected)?.url || 'Repository'}
                    disabled={!ops.idle(host) || !repositories?.length}
                    items={(repositories || []).map(r => ({ label: r.url, selected: selected === r.id, onPress: () => select(r.id) }))} />
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                        <CaseInput
                            label='Search commits'
                            value={draft.search}
                            onChange={search => setDraft({ search })}
                            ops={ops}
                            host={host}
                            limit={200}
                        /></View>

                    <IconAction icon={Search} label='Search commits' disabled={!ops.idle(host) || !selected || !repositories} onPress={() => loadCommits()} /></View>

                {commits?.items.map(v => <View key={text(v.external_id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ flex: 1 }}>
                    <CaseText heading>{text(v.title)}</CaseText>
                    <CaseText>{text(v.author)} · {text(v.updated_at)}{ '\n' }{text(v.external_id)}</CaseText>
                </View><IconAction icon={Link2} label='Link this commit'
                    disabled={!writable || !repositories?.find(r => r.id === selected)?.canManage}
                    onPress={() => link(text(v.external_id))}
                />
                </View>)}

                {commits && !commits.items.length && <CaseText>No commits match this search.</CaseText>}

                {!!commits?.nextCursor && <ScrollMore remote disabled={!ops.idle(host)} load={() => loadCommits(commits.nextCursor)} />}

            </View>
        </GlassCard>

        <GlassCard>
            <View style={{ gap: 10 }}>
                <CaseText heading>Repository connections</CaseText>
                {!!repositoryError && <InlineNotice message={repositoryError} />}


                {(repositories || []).map(r => <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ flex: 1 }}>
                    <CaseText heading>{r.provider} · {r.url}</CaseText>
                    <CaseText>{r.organizationId ? 'Organization connection' : 'Personal connection'}{ '\n' }{r.lastReceivedAt ? `Last event: ${r.lastReceivedAt}` : 'Waiting for the first webhook event.'}{r.warning ? `\n${r.warning}` : ''}</CaseText>
                </View><IconAction danger icon={Unlink} label='Disconnect repository' disabled={!writable || !r.canManage} onPress={() => disconnect(r)} />
                </View>)}

                {repositories?.length === 0 && <CaseText>No accessible repository connections.</CaseText>}

                <Options
                    label='Provider'
                    values={['forgejo', 'github', 'gitlab']}
                    value={draft.provider}
                    disabled={!writable || !canConnect}
                    choose={provider => setDraft({ provider })}
                />

                <CaseInput
                    label='HTTPS repository page URL'
                    disabled={!writable || !canConnect}
                    value={draft.url}
                    onChange={url => setDraft({ url })}
                    ops={ops}
                    host={host}
                    limit={2000}
                />

                <PillButton label='Connect repository' disabled={!writable || !canConnect || !draft.url.trim()} onPress={connect} />

                {!canConnect && <CaseText>Connecting organization repositories requires current owner or administrator access.</CaseText>}

                {secret && <View style={{ gap: 8 }}>
                    <CaseText heading>Webhook setup — secret shown once</CaseText>
                    <CaseText>Add this webhook in your repository settings. Select JSON, push and pull request events (merge request events for GitLab). Keep TLS verification enabled.</CaseText>
                    <CaseText>Webhook URL: {secret.webhookUrl}{ '\n' }Secret: {secret.secret}</CaseText>
                    <CaseText>For GitLab use Secret token. For GitHub and Forgejo use Secret. Save it securely before leaving this view.</CaseText>
                    <PillButton label='Hide webhook secret' onPress={hideSecret} />
                </View>}

            </View>
        </GlassCard>

    </View>
}
