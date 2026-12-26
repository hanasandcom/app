import { Camera, CameraOff, Files, Share, Trash2, ArrowUp, ArrowDown } from 'lucide-react-native'
import { useMemo, useRef, useState } from 'react'
import { Alert, Image, Pressable, ScrollView, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as FileSystem from 'expo-file-system/legacy'
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import type { ScannerPage } from '../types'
import { GlassCard, PillButton, Screen, SectionTitle } from '../components/ui'
import { spacing } from '../theme/tokens'
import { useAppTheme } from '../theme/context'

export function ScannerScreen() {
    const theme = useAppTheme()
    const [permission, requestPermission] = useCameraPermissions()
    const cameraRef = useRef<CameraView | null>(null)
    const [pages, setPages] = useState<ScannerPage[]>([])
    const [busy, setBusy] = useState(false)
    const [showCamera, setShowCamera] = useState(false)
    const [lastPdfUri, setLastPdfUri] = useState('')

    const orderedPages = useMemo(() => pages, [pages])

    async function capture() {
        if (!cameraRef.current) {
            Alert.alert('Camera unavailable', 'Open the camera before capturing a page.')
            return
        }
        setBusy(true)
        try {
            const shot = await cameraRef.current.takePictureAsync({ quality: 0.85 })
            if (!shot?.uri) {
                Alert.alert('Capture failed', 'The camera did not return an image.')
                return
            }
            setPages(current => [...current, { id: `${Date.now()}-${current.length}`, uri: shot.uri, createdAt: Date.now() }])
        } catch (cause) {
            Alert.alert('Capture failed', cause instanceof Error ? cause.message : 'The camera could not save this page.')
        } finally {
            setBusy(false)
        }
    }

    function move(index: number, direction: -1 | 1) {
        setPages(current => {
            const next = [...current]
            const target = index + direction
            if (target < 0 || target >= next.length) return current
            const [page] = next.splice(index, 1)
            next.splice(target, 0, page)
            return next
        })
    }

    function remove(index: number) {
        const page = pages[index]
        if (!page) return
        Alert.alert('Delete page?', `Page ${index + 1} will be removed from this scan.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => setPages(current => current.filter((_, itemIndex) => itemIndex !== index)) },
        ])
    }

    function clearPages() {
        if (!pages.length) return
        Alert.alert('Clear scanned pages?', `${pages.length} pages will be removed from this scan.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Clear', style: 'destructive', onPress: () => setPages([]) },
        ])
    }

    async function sharePdf(uri = lastPdfUri) {
        if (!uri) return
        try {
            if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Export scanned PDF' })
            } else {
                Alert.alert('PDF ready', uri)
            }
        } catch (cause) {
            Alert.alert('Share failed', cause instanceof Error ? cause.message : 'Unable to share the PDF.')
        }
    }

    async function exportPdf() {
        if (!pages.length) {
            Alert.alert('No pages', 'Capture at least one page before exporting.')
            return
        }
        setBusy(true)
        try {
            const encoded = await Promise.all(
                pages.map(async page => {
                    const base64 = await FileSystem.readAsStringAsync(page.uri, { encoding: FileSystem.EncodingType.Base64 })
                    return `data:image/jpeg;base64,${base64}`
                }),
            )
            const html = `
        <html>
          <body style="margin:0;padding:24px;background:#101820;">
            ${encoded.map(src => `<div style="page-break-after:always;margin-bottom:24px;"><img src="${src}" style="width:100%;border-radius:16px;object-fit:contain;" /></div>`).join('')}
          </body>
        </html>
      `
            const file = await Print.printToFileAsync({ html })
            setLastPdfUri(file.uri)
            await sharePdf(file.uri)
        } catch (cause) {
            Alert.alert('PDF export failed', cause instanceof Error ? cause.message : 'Unable to export the scan bundle.')
        } finally {
            setBusy(false)
        }
    }

    if (!permission) {
        return <Screen title='Scan Documents' subtitle=''><GlassCard><Text style={{ color: theme.text }}>Checking camera access...</Text></GlassCard></Screen>
    }

    if (!permission.granted) {
        return (
            <Screen title='Scan Documents' subtitle=''>
                <GlassCard>
                    <SectionTitle title='Camera access needed' />
                    <View style={{ marginTop: spacing.md }}>
                        <PillButton label='Allow camera access' onPress={() => void requestPermission()} tone='accent' />
                    </View>
                </GlassCard>
            </Screen>
        )
    }

    function action(label: string, Icon: typeof Camera, onPress: () => void, disabled = busy) {
        return <Pressable accessibilityRole='button' accessibilityLabel={label} disabled={disabled} onPress={onPress}
            style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: theme.surfaceBorder,
                alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
            <Icon size={19} color={Icon === Trash2 ? theme.danger : theme.text} />
        </Pressable>
    }
    return (
        <Screen title='Scan Documents' scroll={false} right={<View style={{ flexDirection: 'row', gap: 8 }}>
            {action(showCamera ? 'Hide camera' : 'Open camera', showCamera ? CameraOff : Camera, () => setShowCamera(current => !current))}
            {action('Export PDF', Share, () => void exportPdf(), busy || !pages.length)}
        </View>}>
            <View style={{ flex: 1, gap: spacing.md }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View accessible accessibilityLabel={pages.length + (pages.length === 1 ? ' page' : ' pages')} style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                        <Text style={{ color: theme.text, fontSize: 17, fontVariant: ['tabular-nums'] }}>{pages.length}</Text>
                        <Files color={theme.textMuted} size={18} />
                    </View>
                    {!!pages.length && action('Clear pages', Trash2, clearPages)}
                </View>
                {showCamera && (
                    <GlassCard style={{ padding: 10 }}>
                        <CameraView ref={cameraRef} facing='back' autofocus='on' style={{ height: 280, borderRadius: 22, overflow: 'hidden' }} />
                        <View style={{ marginTop: spacing.sm }}>
                            <PillButton label={busy ? 'Capturing...' : 'Capture page'} onPress={() => void capture()} tone='accent' disabled={busy} />
                        </View>
                    </GlassCard>
                )}

                <ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: 180 }}>
                    {!!lastPdfUri && (
                        <GlassCard>
                            <SectionTitle eyebrow='Last export' title='PDF ready' body={lastPdfUri.split('/').pop() || lastPdfUri} />
                            <View style={{ marginTop: spacing.md }}>
                                <PillButton label='Share again' onPress={() => void sharePdf()} tone='accent' disabled={busy} />
                            </View>
                        </GlassCard>
                    )}
                    {orderedPages.map((page, index) => (
                        <GlassCard key={page.id}>
                            <Image source={{ uri: page.uri }} style={{ width: '100%', height: 240, borderRadius: 22, backgroundColor: theme.ambientNeutral }} resizeMode='cover' />
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.md }}>
                                <Text style={{ color: theme.text, fontWeight: '700' }}>Page {index + 1}</Text>
                                <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                                    {index > 0 && action('Move up', ArrowUp, () => move(index, -1))}
                                    {index < orderedPages.length - 1 && action('Move down', ArrowDown, () => move(index, 1))}
                                    {action('Delete page', Trash2, () => remove(index))}
                                </View>
                            </View>
                        </GlassCard>
                    ))}
                </ScrollView>
            </View>
        </Screen>
    )
}
