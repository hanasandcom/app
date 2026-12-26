import { Save, Undo2, Redo2 } from 'lucide-react-native'
import { useAppTheme } from '../theme/context'
import { CompactTabs } from '../components/CompactControls'
import { useRef, useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import type { AppSettings } from '../types'
import { useThesis, type ThesisServices } from '../features/thesis/useThesis'
import { WorkspaceEditor } from '../features/thesis/WorkspaceEditor'
import { HistoryPanel } from '../features/thesis/HistoryPanel'
import { CodeInventory } from '../features/thesis/CodeInventory'
import { ConflictPanel } from '../features/thesis/ConflictPanel'
import { Actions, ThesisText } from '../features/thesis/ui'
import type { ThesisDocument } from '../features/thesis/document'
import { canRestoreThesisAfterFlush } from '../features/thesis/policy'

export default function ThesisScreen({ settings, services, initialSheet }: { settings: AppSettings; services?: ThesisServices; initialSheet?: string }) {
    const scope = JSON.stringify([settings.userId, settings.authToken, settings.apiBaseUrl, settings.siteBaseUrl, settings.impersonationToken, settings.impersonatingUserId])
    return <ThesisWorkspace initialSheet={initialSheet} key={scope} settings={settings} services={services} />
}

function ThesisWorkspace({ settings, services, initialSheet }: { settings: AppSettings; services?: ThesisServices; initialSheet?: string }) {
    const thesis = useThesis(settings, services)
    const nextSource = useRef<null | (() => void)>(null)
    const refreshSource = useRef<null | (() => void)>(null)
    const [panel, setPanel] = useState<'workspace' | 'history' | 'code'>('workspace')
    const current = useRef({ thesis, panel }); current.current = { thesis, panel }
    const generation = thesis.generation.current
    function guard(expected = panel) {
        const live = current.current
        return live.thesis.visible && live.panel === expected && live.thesis.generation.current === generation
            && live.thesis.canEdit && !!live.thesis.state && !live.thesis.state.unknown && !live.thesis.state.conflict
    }
    function navigate(next: typeof panel) { thesis.renew(); setPanel(next) }
    async function restore(value: ThesisDocument) {
        if (!guard('history') || thesis.state?.pending) return false
        const epoch = thesis.epoch.current
        const model = thesis.state
        const contentVersion = model?.contentVersion ?? -1
        if (thesis.state?.dirty && !await thesis.save()) return false
        const latest = current.current.thesis
        if (!latest.state || current.current.panel !== 'history' || !canRestoreThesisAfterFlush({ epoch, contentVersion }, {
            epoch: latest.epoch.current, contentVersion: latest.state.contentVersion, visible: latest.visible, sameModel: latest.state === model, canEdit: latest.canEdit,
            dirty: latest.state.dirty, pending: latest.state.pending, unknown: latest.state.unknown, conflict: !!latest.state.conflict,
        })) return false
        latest.edit({ ...value, revision: latest.state.base.revision }, latest.generation.current, '', true)
        // save() reads the owned model; explicit restore remains one reviewed PUT.
        return latest.save()
    }
    const model = thesis.state
    const theme = useAppTheme()
    const panels = ['workspace', 'history', 'code'] as const
    const toolbar = (label: string, Icon: typeof Save, disabled: boolean, run: () => void) =>
        <Pressable accessibilityRole='button' accessibilityLabel={label} disabled={disabled} onPress={run}
            style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 19, borderColor: theme.surfaceBorder, opacity: disabled ? 0.4 : 1 }}>
            <Icon size={18} color={theme.text} />
        </Pressable>
    return (
        <Screen title='Thesis' onScroll={({ nativeEvent: { contentOffset, layoutMeasurement, contentSize } }) => {
            if (panel === 'code' && contentOffset.y > 0 && contentOffset.y + layoutMeasurement.height >= contentSize.height - 360) nextSource.current?.()
        }} refreshing={thesis.loading} onRefresh={() => { if (panel === 'code' && refreshSource.current) return refreshSource.current(); if (thesis.visible && !thesis.loading && !model?.pending) void thesis.refresh(generation) }}
        right={panel === 'workspace' && model && <View key={`toolbar:${thesis.host}`} style={{ flexDirection: 'row', gap: 8 }}>
            {toolbar('Undo', Undo2, !guard() || !model.canUndo || model.pending, () => { if (!guard()) return; model.undo(); thesis.renew(); thesis.notify(); void thesis.persist() })}
            {toolbar('Redo', Redo2, !guard() || !model.canRedo || model.pending, () => { if (!guard()) return; model.undo(true); thesis.renew(); thesis.notify(); void thesis.persist() })}
            {toolbar('Save now', Save, !guard() || !model.dirty || model.pending, () => { if (guard()) void thesis.save() })}
        </View>}>
            <View pointerEvents={thesis.visible ? 'auto' : 'none'} style={{ gap: 12 }}>
                <InlineNotice message={thesis.error} />
                {!model && !thesis.error && <ActivityIndicator accessibilityLabel='Opening Thesis' color={theme.textMuted} />}
                {model && thesis.liveState === 'Offline' && <ThesisText muted>Live updates paused</ThesisText>}
                {model && (model.unknown || model.conflict || model.pending || model.dirty || !thesis.canEdit) &&
                    <ThesisText muted>{model.unknown ? 'Pull down to verify save' : model.conflict ? 'Resolve changes' : model.pending ? 'Saving…' : model.dirty ? 'Draft' : 'Read only'}</ThesisText>}
                {thesis.recovered?.draft && <GlassCard>
                    <View style={{ gap: 10 }}>

                        <ThesisText heading>Encrypted local draft found</ThesisText>

                        <ThesisText>Saved on this device {new Date(thesis.recovered.savedAt).toLocaleString()}. Revision {thesis.recovered.draft.revision}. Recover it to compare with the shared version.</ThesisText>

                        <Actions key={thesis.host}>
                            <PillButton label='Recover draft' onPress={() => thesis.recover(true)} />
                            <PillButton label='Keep shared version' onPress={() => thesis.recover(false)} />
                        </Actions>
                    </View>
                </GlassCard>}

                {model?.conflict && <ConflictPanel
                    key={`conflict:${thesis.host}`}
                    draft={model.draft}
                    remote={model.conflict}
                    disabled={!thesis.canEdit || model.unknown}
                    onResolve={useLocal => {
                        if (current.current.thesis.generation.current === generation) thesis.resolve(useLocal)
                    }}
                />}
                {model && <>

                    <CompactTabs key={`panels:${thesis.host}`} labels={['Workspace', 'History', 'Source']} selected={panels.indexOf(panel)}
                        onSelect={i => { if (i !== 1 || thesis.canEdit) navigate(panels[i]) }} />

                    <View style={{ display: panel === 'workspace' ? 'flex' : 'none' }}>

                        <WorkspaceEditor initialSheet={initialSheet}
                            value={model.draft}
                            host={thesis.host}
                            enabled={thesis.canEdit && !model.unknown && !model.conflict && !thesis.recovered}
                            guard={() => guard('workspace')}
                            readGuard={() => current.current.thesis.visible && current.current.panel === 'workspace' && current.current.thesis.generation.current === generation}
                            onContext={thesis.renew}
                            onChange={(value, group, structural) => thesis.edit(value, generation, group, structural)}
                        />
                    </View>

                    {panel === 'history' && <HistoryPanel
                        api={thesis.api}
                        enabled={thesis.canEdit && !model.pending && !model.unknown && !model.conflict}
                        guard={() => guard('history')}
                        reviewVersion={() => current.current.thesis.state?.contentVersion ?? -1}
                        onRestore={restore}
                    />}

                    {panel === 'code' && <CodeInventory nextSource={nextSource} refreshSource={refreshSource}
                        api={thesis.api}
                        canReview={thesis.canEdit && !model.pending && !model.unknown && !model.conflict}
                        guard={() => guard('code')}
                        readGuard={() => current.current.thesis.visible && current.current.panel === 'code' && current.current.thesis.generation.current === generation}
                        host={thesis.host}
                    />}
                </>}
            </View>
        </Screen>
    )
}
