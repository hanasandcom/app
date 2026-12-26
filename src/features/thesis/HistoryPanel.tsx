import { ReadRetry } from '../../components/ReadRetry'
import { ScrollMore } from '../../components/ScrollMore'
import { useEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react-native'
import { useAppTheme } from '../../theme/context'
import { Text } from '../../components/LocalizedText'
import { ActivityIndicator, Alert, Pressable, View } from 'react-native'
import { GlassCard, InlineNotice, PillButton } from '../../components/ui'
import type { HistoryEntry, ThesisApi } from './api'
import type { ThesisDocument } from './document'
import { Actions, ThesisText } from './ui'
import { MarkdownView } from './MarkdownView'
import { identifiedSheets } from './workspace'
import { SheetMetadata } from './SheetMetadata'

export function HistoryPanel({ api, enabled, guard, reviewVersion, onRestore }: { api: ThesisApi; enabled: boolean; guard: () => boolean; reviewVersion: () => number; onRestore: (value: ThesisDocument) => Promise<boolean> }) {
    const theme = useAppTheme()
    const [items, setItems] = useState<HistoryEntry[] | null>(null)
    const [preview, setPreview] = useState<ThesisDocument | null>(null)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [pageFailed, setPageFailed] = useState(false)
    const [more, setMore] = useState(false)
    const mounted = useRef(true), operation = useRef(0), controller = useRef<AbortController | null>(null)
    const current = useRef({ enabled, guard, busy, preview }); current.current = { enabled, guard, busy, preview }
    useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false; operation.current++; controller.current?.abort(); controller.current = null }
    }, [])
    useEffect(() => {
        if (enabled && !busy && !items && !error) void load()
    }, [enabled, busy, items, error])
    async function load(older = false) {
        if (controller.current || current.current.busy || !current.current.enabled || !current.current.guard()) return
        const id = ++operation.current, request = new AbortController(); controller.current = request
        setBusy(true); setPageFailed(false); setError('')
        try {
            const result = await api.history(request.signal, older ? items?.at(-1)?.revision : undefined)
            if (!mounted.current || id !== operation.current) return
            setItems(older ? [...items || [], ...result] : result)
            setMore(result.length === 50 && result.at(-1)!.revision > 0)
        } catch (cause) {
            if (!request.signal.aborted && mounted.current && id === operation.current) {
                setPageFailed(older)
                setError((cause as Error).message)
            }
        } finally {
            if (mounted.current && id === operation.current) { controller.current = null; setBusy(false) }
        }
    }
    async function show(revision: number) {
        if (controller.current || current.current.busy || !current.current.enabled || !current.current.guard()) return
        const id = ++operation.current, request = new AbortController(); controller.current = request
        setBusy(true); setError(''); setPageFailed(false); setPreview(null)
        try { const value = await api.version(revision, request.signal); if (mounted.current && id === operation.current) setPreview(value) }
        catch (cause) { if (!request.signal.aborted && mounted.current) setError((cause as Error).message) }
        finally { if (mounted.current && id === operation.current) { controller.current = null; setBusy(false) } }
    }
    function restore() {
        const value = preview, reviewed = operation.current
        const content = reviewVersion()
        if (!value || current.current.busy || !current.current.enabled || !current.current.guard()) return
        Alert.alert('Restore this version?', `Replace the current shared document with revision ${value.revision}. Your current draft must save first.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Restore', style: 'destructive', onPress: () => {
                if (!mounted.current || reviewed !== operation.current || reviewVersion() !== content || current.current.busy || current.current.preview !== value || !current.current.enabled || !current.current.guard()) return
                setBusy(true)
                void onRestore(value).then(saved => { if (mounted.current) { if (saved) { setPreview(null); setItems(null); setMore(false); setError('') } else setError('Restore did not complete. Review your draft and refresh before trying again.') } }).finally(() => { if (mounted.current) setBusy(false) })
            } },
        ])
    }
    return <View style={{ gap: 12 }}>

        <ThesisText heading>Version history</ThesisText>

        {!pageFailed && <InlineNotice message={error} />}
        {busy && !items && <ActivityIndicator accessibilityLabel='Loading history' />}
        {!items && !!error && <ReadRetry disabled={busy || !enabled} read={() => void load()} />}
        {!preview && items && <View>
            {!items.length && <ThesisText muted>No earlier versions</ThesisText>}
            {items.map(item => <Pressable key={item.revision} accessibilityRole='button' accessibilityLabel={`Preview revision ${item.revision} · ${item.title}`}
                onPress={() => void show(item.revision)} disabled={busy || !enabled}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderColor: theme.surfaceBorderSoft }}>
                <View style={{ flex: 1, gap: 4 }}>
                    <Text numberOfLines={1} style={{ fontWeight: '600', color: theme.text }}>{item.title}</Text>
                    <Text style={{ fontSize: 13, color: theme.textMuted }}>#{item.revision} · {new Date(item.saved_at).toLocaleString()}{item.immediate ? ' · Previous' : ''}</Text>
                </View>
                <ChevronRight size={16} color={theme.textMuted} />
            </Pressable>)}
            {busy && <ActivityIndicator accessibilityLabel='Loading history' />}
            {more && (pageFailed
                ? <ReadRetry disabled={busy || !enabled} read={() => void load(true)} />
                : <ScrollMore remote disabled={busy || !enabled} load={() => void load(true)} />)}
        </View>}

        {preview && <GlassCard>
            <View style={{ gap: 12 }}>

                <ThesisText heading>Revision {preview.revision}</ThesisText>

                {identifiedSheets(preview.title, preview.body).map(sheet => <View key={sheet.id} style={{ gap: 8 }}>
                    <ThesisText heading>{sheet.name}</ThesisText>
                    <MarkdownView source={sheet.title + '\n\n' + sheet.body} />
                    <SheetMetadata sheet={sheet} />
                </View>)}

                <Actions>
                    <PillButton label='Restore this version' tone='danger' onPress={restore} disabled={!enabled || busy} />
                    <PillButton label='Close preview' onPress={() => { operation.current++; setPreview(null) }} />
                </Actions>
            </View>
        </GlassCard>}
    </View>
}
