import { SelectableChatText } from '../components/SelectableChatText'
import { MessageTextControls } from '../components/MessageTextControls'
import { ThinkingIndicator } from '../components/ThinkingIndicator'
import { VisualizationCard } from '../components/VisualizationCard'
import type { Visualization } from '../lib/visualization'
import { publicAnswer } from '../lib/ai-transcript'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Image, Keyboard, Platform, Pressable, ScrollView, Share, View } from 'react-native'
import { ArrowUp, ImagePlus, Sparkles, Square, X } from 'lucide-react-native'
import { randomUUID } from 'expo-crypto'
import * as Picker from 'expo-image-picker'
import * as Manipulator from 'expo-image-manipulator'
import { useChatViewport } from '../components/useChatViewport'
import { ChatDraftInput } from '../components/ChatDraftInput'
import { Text } from '../components/LocalizedText'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { MarkdownView } from '../components/MarkdownView'
import { useAppTheme } from '../theme/context'
import type { AppSettings } from '../types'
import { recoverReply, runHanasandPrompt, type AiPromptImage, type PromptContextMessage } from '../lib/ai-workspace'
import { galleryImageUrl } from '../lib/workspace-data'

type Props = { settings: AppSettings; profile: ReactNode }
async function pick(limit: number) {
    const result = await Picker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: limit > 1, selectionLimit: limit, exif: false })
    return result.assets?.slice(0, limit) || []
}

export function GuestImages({ settings, profile }: Props) {
    const theme = useAppTheme()
    const [photos, setPhotos] = useState<Picker.ImagePickerAsset[]>([])
    const [links, setLinks] = useState<Record<string, string>>({})
    const [busy, setBusy] = useState('')
    const [error, setError] = useState('')
    async function share(photo: Picker.ImagePickerAsset) {
        if (busy) return
        setBusy(photo.uri)
        setError('')
        try {
            let link = links[photo.uri]
            if (!link) {
                const url = new URL(settings.cdnBaseUrl.replace(/\/+$/, '') + '/files')
                if (url.protocol !== 'https:') throw new Error()
                const image = await Manipulator.manipulateAsync(photo.uri, [], { format: Manipulator.SaveFormat.JPEG, compress: 0.9 })
                const form = new FormData()
                form.append('name', 'image.jpg')
                form.append('type', 'image/jpeg')
                form.append('file', { uri: image.uri, type: 'image/jpeg', name: 'image.jpg' } as unknown as Blob)
                const response = await fetch(url.href, { method: 'POST', body: form, credentials: 'omit', headers: { Origin: url.origin } })
                if (!response.ok) throw new Error()
                const body = await response.json()
                if (!body.id || typeof body.id !== 'string' || body.owner !== null) throw new Error()
                link = galleryImageUrl(settings, body.id)
                setLinks(current => ({ ...current, [photo.uri]: link }))
            }
            await Share.share(Platform.OS === 'ios' ? { url: link } : { message: link })
        } catch { setError('Unable to share this image. Try again.') }
        finally { setBusy('') }
    }
    return <Screen title='Images' right={profile}>
        <GlassCard style={{ gap: 14 }}>
            <Text style={{ color: theme.textMuted, lineHeight: 21 }}>Preview photos here. Anyone with a public link can view the image. Log in for your private library.</Text>
            <PillButton tone='accent' label='Choose photos' disabled={!!busy} onPress={() => {
                void pick(10).then(items => { if (items.length) { setPhotos(items); setError('') } }).catch(() => setError('Unable to open photos.'))
            }} />
        </GlassCard>
        {!!error && <InlineNotice message={error} />}
        {photos.map(photo => <GlassCard key={photo.uri} style={{ gap: 10 }}>
            <Image source={{ uri: photo.uri }} resizeMode='contain' style={{ width: '100%', aspectRatio: Math.max(0.75, photo.width / photo.height), borderRadius: 14 }} />
            <PillButton disabled={!!busy} label={busy === photo.uri ? 'Sharing…' : links[photo.uri] ? 'Share link' : 'Create public link'} onPress={() => void share(photo)} />
        </GlassCard>)}
    </Screen>
}

type Turn = PromptContextMessage & { thumbnails?: string[]; charts?: Visualization[] }
export function GuestChat({ settings, profile }: Props) {
    const { viewport, keyboardHeight, maxDraftHeight } = useChatViewport()
    const theme = useAppTheme()
    const [id] = useState(() => randomUUID())
    const [messages, setMessages] = useState<Turn[]>([])
    const [text, setText] = useState('')
    const [images, setImages] = useState<AiPromptImage[]>([])
    const [pending, setPending] = useState<string | null>(null)
    const [error, setError] = useState('')
    const [picking, setPicking] = useState(false)
    const request = useRef<AbortController | null>(null)
    const scroll = useRef<ScrollView>(null)
    useEffect(() => () => request.current?.abort(), [])
    async function attach() {
        if (images.length >= 10 || picking) return
        setPicking(true)
        setError('')
        try {
            const prepared = [...images]
            for (const asset of await pick(10 - images.length)) {
                const resize = asset.width >= asset.height ? { width: Math.min(1024, asset.width) } : { height: Math.min(1024, asset.height) }
                const image = await Manipulator.manipulateAsync(asset.uri, [{ resize }], { format: Manipulator.SaveFormat.JPEG, compress: 0.75, base64: true })
                if (!image.base64) throw new Error()
                prepared.push({ name: 'image.jpg', uri: image.uri, mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,' + image.base64 })
            }
            setImages(prepared)
        } catch { setError('Unable to open photos.') }
        finally { setPicking(false) }
    }
    async function submit() {
        const prompt = text.trim()
        if ((!prompt && !images.length) || request.current || picking) return
        const controller = new AbortController()
        request.current = controller
        const turn: Turn = { role: 'user', content: prompt, thumbnails: images.map(image => image.uri!) }
        setMessages([...messages, turn])
        setText('')
        setImages([])
        setError('')
        setPending('')
        try {
            const context = messages.slice(-12).map(({ role, content }) => ({ role, content }))
            let retry = false
            const answer = await recoverReply(controller.signal, () => {
                setPending('')
                const recoverResponse = retry
                retry = true
                return runHanasandPrompt(settings, id, prompt, context, value => setPending(publicAnswer(value).content),
                    controller.signal, undefined, undefined, images, undefined, undefined, [], { guest: true, recoverResponse })
            })
            setMessages([...messages, turn, { role: 'assistant', content: publicAnswer(answer.message).content, charts: answer.artifacts?.filter(item => item.type === 'visualization') }])
        } catch (cause) {
            setMessages(messages)
            setText(prompt)
            setImages(images)
            if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to send.')
        } finally { request.current = null; setPending(null) }
    }
    return <Screen onTouchEnd={Keyboard.dismiss} title='Hanasand AI' right={profile} scroll={false} contentStyle={{ paddingBottom: 104 }}>
        <View {...viewport} style={{ flex: 1, gap: 10, paddingBottom: keyboardHeight }}>
            <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd()} contentContainerStyle={{ flexGrow: 1, gap: 16 }}>
                {!messages.length && <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
                    <Sparkles color={theme.accent} size={32} />
                    <Text style={{ color: theme.text, fontSize: 22, fontWeight: '700' }}>What would you like to do?</Text>
                    <Text style={{ color: theme.textMuted }}>Log in to save your chats.</Text>
                </View>}
                {messages.map((message, i) => message.role === 'assistant' ? <View key={i} style={{ gap: 10 }}>
                    {!!message.content && <MarkdownView chat source={message.content} />}
                    {message.charts?.map((artifact, index) => <VisualizationCard key={index} artifact={artifact} theme={theme} />)}
                    <MessageTextControls content={message.content} />
                </View> :
                    <View key={i}>
                        <View style={{ alignSelf: 'flex-end', maxWidth: '90%', padding: 14, gap: 8, borderRadius: 20, backgroundColor: theme.surface }}>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>{message.thumbnails?.map(uri => <Image key={uri} source={{ uri }} style={{ width: 60, height: 60, borderRadius: 10 }} />)}</View>
                            {!!message.content && <SelectableChatText style={{ color: theme.text }}>{message.content}</SelectableChatText>}
                        </View>
                        <MessageTextControls content={message.content} right />
                    </View>)}
                {pending === '' ? <ThinkingIndicator /> : pending !== null && <Text style={{ color: theme.textMuted }}>{pending}</Text>}
            </ScrollView>
            {!!error && <InlineNotice message={error} />}
            {!!images.length && <ScrollView horizontal style={{ flexGrow: 0 }}>{images.map(image => <Pressable key={image.uri} accessibilityLabel='Remove image' onPress={() => setImages(images.filter(item => item !== image))}>
                <Image source={{ uri: image.uri }} style={{ width: 66, height: 66, borderRadius: 12, marginRight: 6 }} />
                <X size={18} color='white' style={{ position: 'absolute', right: 8, top: 2, backgroundColor: '#0009', borderRadius: 9 }} />
            </Pressable>)}</ScrollView>}
            <View onTouchEnd={event => event.stopPropagation()} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surface }}>
                <Pressable hitSlop={8} accessibilityLabel='Choose photos' disabled={picking || images.length >= 10 || pending !== null} onPress={() => void attach()}><ImagePlus size={21} color={theme.textMuted} /></Pressable>
                <ChatDraftInput attachmentCount={images.length} voiceInput={false} color={theme.text} maxHeight={maxDraftHeight} editable={pending === null}
                    value={text} onChangeText={setText} placeholder='Ask Hanasand GPT…' placeholderTextColor={theme.textSoft}
                    onSubmitEditing={() => void submit()} />
                <Pressable hitSlop={8} accessibilityLabel={pending === null ? 'Send' : 'Stop'} onPress={() => pending === null ? void submit() : request.current?.abort()}>
                    {pending === null ? <ArrowUp color={theme.text} size={22} /> : <Square color={theme.text} size={18} />}
                </Pressable>
            </View>
        </View>
    </Screen>
}
