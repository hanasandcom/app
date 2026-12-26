import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { GlassCard, InlineNotice, PillButton } from '../../components/ui'
import { useAppTheme } from '../../theme/context'
import { bytes, systemTime, usage, type Storage } from './model'
import { Fact, Meter, SystemText } from './ui'

export function StoragePanel({ limit, showImages, setShowImages, value, canWrite, host, onCleanup }: { limit: number; showImages: boolean; setShowImages: (open: boolean) => void; value: Storage; canWrite: boolean; host: number; onCleanup: () => void }) {
    const [expanded, setExpanded] = useState('')
    const theme = useAppTheme()
    const busy = value.running || value.queued
    const percent = usage(value.cache, value.budget)
    return <>
        <GlassCard style={{ gap: 12 }}>
            <SystemText heading>Docker storage · Inspur</SystemText>
            {value.stale && <InlineNotice message='Storage figures are out of date.' />}
            {!!value.error && <InlineNotice message={value.error} />}
            <Fact label='Build cache' value={bytes(value.cache) + (percent === null ? '' : ` · ${percent}%`)} />
            <Meter percent={percent} />
            <Fact label='Budget' value={bytes(value.budget)} />
            <Fact label='Reclaimable' value={bytes(value.reclaimable)} />
            <Fact label='Checked' value={systemTime(value.checkedAt)} />
        </GlassCard>
        <GlassCard style={{ gap: 12 }}>
            <SystemText heading>Cleanup</SystemText>
            {busy && <Fact label='Status' value={value.running ? value.phase || 'Running' : 'Queued'} />}
            {value.running && <Fact label='Estimated recovery' value={bytes(value.freed)} />}
            {value.running && value.progressAt && <Fact label='Updated' value={systemTime(value.progressAt)} />}
            {value.schedule && <Fact label='Nightly' value={[value.schedule, value.timezone].filter(Boolean).join(' · ')} />}
            <Fact label='Last cleanup' value={systemTime(value.lastSuccessAt)} />
            <Fact label='Recovered' value={bytes(value.lastFreed)} />
            {canWrite && !busy && <PillButton key={host} label='Review cleanup' disabled={value.stale || !!value.error} onPress={onCleanup} />}
        </GlassCard>
        <GlassCard style={{ gap: 10 }}>
            <Pressable accessibilityRole='button' accessibilityState={{ expanded: showImages }} onPress={() => setShowImages(!showImages)}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
                <SystemText heading>Unused images ({value.images.length})</SystemText>
                {showImages ? <ChevronDown color={theme.textMuted} size={18} /> : <ChevronRight color={theme.textMuted} size={18} />}
            </Pressable>
            {showImages && <>
                <SystemText>Recent images and two releases per image are kept for rollback. Sizes may include shared layers.</SystemText>
                {value.images.slice(0, limit).map(image => <View key={image.id} style={{ borderTopWidth: 1, borderColor: theme.surfaceBorderSoft, paddingTop: 10 }}>
                    <Pressable accessibilityRole='button' accessibilityState={{ expanded: expanded === image.id }} onPress={() => setExpanded(expanded === image.id ? '' : image.id)}>
                        <SystemText>{image.names[0] || image.id.replace(/^sha256:/, '').slice(0, 12)}</SystemText>
                        <Fact label={bytes(image.bytes)} value={image.reason || (image.eligible ? 'Eligible' : 'Retained')} />
                    </Pressable>
                    {expanded === image.id && <SystemText>{[...image.names.slice(1), image.id].join('\n')}</SystemText>}
                </View>)}
            </>}
        </GlassCard>
    </>
}
