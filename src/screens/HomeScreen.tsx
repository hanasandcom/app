import {keepDraftFile,useMobileDraft} from '../lib/mobileDraft'
import * as Documents from 'expo-document-picker'
import { pending, record, copyFiles, restoreFiles, acknowledge, type Send } from '../lib/chat-journal'
import { MessageTextControls } from '../components/MessageTextControls'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { safeAreaTopInset } from '../lib/safe-area'
import { ChatHistoryStatus } from '../components/ChatHistoryStatus'
import { chatHistoryState } from '../lib/composer-layout'
import { VisualizationCard } from '../components/VisualizationCard'
import { callVocabulary, widgetDesign } from '../lib/widget-store'
import { ChatOnboardingTip } from '../components/ChatOnboardingTip'
import { captureRef } from 'react-native-view-shot'
import { ChatMessageActions } from '../components/ChatMessageActions'
import { visibleVmIds } from '../lib/chat-vm'
import { AiInfrastructureCard } from '../components/AiInfrastructureCard'
import { desktopFallback, needsDesktop } from '../lib/desktop-intent'
import { LiveBrowser, updateBrowsers, type BrowserView } from '../components/LiveBrowser'
import { chatChoices, shortcutExpired, shortcutRoutes } from '../lib/shortcut-routes'
import type { SiteNavigationItem } from '../data/site-navigation'
import { HostPowerControls } from '../features/virtual-machines/HostPowerControls'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { spokenReply } from '../lib/call-reply'
import { useAgentCall } from '../components/useAgentCall'
import { ChatDraftInput } from '../components/ChatDraftInput'
import { useChatViewport } from '../components/useChatViewport'
import { useDictating } from '../components/VoiceTextInput'
import { ActivityIndicator, Alert, Animated, AppState, FlatList, Image, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Text, TextInput } from '../components/LocalizedText'
import { randomUUID } from 'expo-crypto'
import * as ImagePicker from 'expo-image-picker'
import * as ImageManipulator from 'expo-image-manipulator'
import * as FileSystem from 'expo-file-system/legacy'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { runOnJS } from 'react-native-worklets'
import { ThinkingIndicator } from '../components/ThinkingIndicator'
import { Archive, ArchiveRestore, ArrowUp, Check, ChevronDown, Clock3, Ellipsis, Eye, EyeOff, ImagePlus, Mail, Paperclip, Pencil, Phone, PhoneOff, Pin, Sparkles, Trash2, X } from 'lucide-react-native'
import type { AiChatMessage, AiRunDetails, AiStructuredArtifact, AppSettings } from '../types'
import { fetchDesktopAgentStatus, isHanasandOrganizationMember, runDesktopAgentCommand } from '../lib/api'
import { loadGalleryAlbumImage } from '../lib/gallery-albums'
import { uploadPrivateChatAttachment } from '../lib/workspace-data'
import { InlineNotice, Screen, useBottomBarScrollReporter } from '../components/ui'
import { AgentMessage } from '../components/AgentMessage'
import { MarkdownView } from '../components/MarkdownView'
import { completedReply, fetchAiWorkspace, interruptedReply, recoverReply, createAiConversation, deleteAiConversation, fetchAiWorkspaceWithRetry, fetchChatGptActivityWithRetry, patchAiConversation, submitChatGptPrompt, aiAccountScope, aiPortalHistoryScope, aiConversationContextReady, aiAgentCanSubmit, aiMessageLabel, type AiMembershipState, type AiPortalHistoryState, workspaceMessages, expiredTurn, lastTurnActivity, turnExpiryMs, conversationContext, newConversation, nextAiMessageTimestamp, persistAiMessage, runHanasandPrompt, type AiConversation, type WorkspaceMessage, type PromptPortalItem, type AiPromptImage } from '../lib/ai-workspace'
import { spacing, type ThemePalette } from '../theme/tokens'
import { roundIconStyle } from '../components/CompactControls'
import { useAppTheme } from '../theme/context'
import { appText } from '../lib/localization'

const historyTranslations = {
    nb: { 'Conversation history': 'Samtalehistorikk', 'What can I help you with?': 'Hva kan jeg hjelpe deg med?', 'Chat history': 'Samtalehistorikk', 'New chat': 'Ny chat', Archived: 'Arkivert', Pinned: 'Festet', 'More actions': 'Flere handlinger', 'Rename conversation': 'Gi samtalen nytt navn', 'Conversation name': 'Samtalenavn', 'No archived conversations.': 'Ingen arkiverte samtaler.', 'No conversations yet.': 'Ingen samtaler ennå.', Unpin: 'Løsne', Pin: 'Fest', 'Mark as read': 'Marker som lest', 'Mark as unread': 'Marker som ulest', Actions: 'Handlinger', Start: 'Start', Stop: 'Stopp', Restart: 'Start på nytt', 'Open Infra': 'Åpne Infra' },
    es: { 'Conversation history': 'Historial de conversaciones', 'What can I help you with?': '¿En qué puedo ayudarte?', 'Chat history': 'Historial de chats', 'New chat': 'Nuevo chat', Archived: 'Archivadas', Pinned: 'Fijada', 'More actions': 'Más acciones', 'Rename conversation': 'Cambiar nombre de la conversación', 'Conversation name': 'Nombre de la conversación', 'No archived conversations.': 'No hay conversaciones archivadas.', 'No conversations yet.': 'Aún no hay conversaciones.', Unpin: 'Desfijar', Pin: 'Fijar', 'Mark as read': 'Marcar como leída', 'Mark as unread': 'Marcar como no leída', Actions: 'Acciones', Start: 'Iniciar', Stop: 'Detener', Restart: 'Reiniciar', 'Open Infra': 'Abrir Infra' },
} as const

function historyText(value: string, language: AppSettings['language']) {
    return (language === 'nb' || language === 'es') && value in historyTranslations[language]
        ? historyTranslations[language][value as keyof typeof historyTranslations[typeof language]]
        : appText(value, language)
}

function formatDuration(durationMs?: number) {
    if (!durationMs) return ''
    if (durationMs < 1000) return `${Math.round(durationMs)} ms`
    return `${(durationMs / 1000).toFixed(1)} s`
}

function AiArtifactCard({ settings, artifact, theme, onOpenMessage, onDestination }: { settings: AppSettings; onDestination: (destination: string) => void; artifact: AiStructuredArtifact; theme: ThemePalette; onOpenMessage?: (mailboxUser: string, mailboxId: string | undefined, messageId: string) => void }) {
    const labelColor = theme.accentAlt
    if (artifact.type === 'visualization') return <VisualizationCard artifact={artifact} theme={theme} />
    if (artifact.type === 'desktop_required') return null
    if (artifact.type === 'app_navigation') return <Pressable accessibilityRole='button' onPress={() => onDestination(artifact.data.destination)} style={{ paddingVertical: 12 }}>
        <Text style={{ color: labelColor }}>Open {artifact.data.label}</Text>
    </Pressable>
    if (artifact.type === 'host_power_preview') {
        const { host, action, runningVmCount, unverifiedVmCount } = artifact.data
        return <View style={{ gap: 6, padding: 12, borderRadius: 12, backgroundColor: theme.surface }}>
            <Text style={{ color: theme.text }}>{action === 'reboot' ? 'Reboot' : 'Power off'} {host.displayName}</Text>
            <Text style={{ color: theme.textMuted }}>{runningVmCount} running VMs · {unverifiedVmCount} unverified</Text>
            {(host.id === 'inspur' || host.id === 'ovh') && <HostPowerControls settings={settings} identity={host.id} only={action} />}
        </View>
    }
    if (artifact.type === 'mail_search_results') return <View style={{ marginTop: 8, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.background }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 8 }}>
            <Mail size={15} color={labelColor} />
            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700', flex: 1 }}>Emails · {artifact.data.results.length}</Text>
        </View>
        {artifact.data.results.map((item, index) => <Pressable key={`${item.mailboxUser}-${item.messageId}`} accessibilityRole='button' accessibilityLabel={`Open email ${item.subject || `result ${index + 1}`}`} onPress={() => onOpenMessage?.(item.mailboxUser, item.mailboxId, item.messageId)} style={{ paddingVertical: 9, borderTopWidth: 1, borderTopColor: theme.surfaceBorder }}>
            <Text numberOfLines={1} style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>{item.subject || 'No subject'}</Text>
            <Text numberOfLines={1} style={{ marginTop: 2, color: theme.textMuted, fontSize: 11 }}>{item.from.map(sender => sender.name || sender.email).filter(Boolean).join(', ')}{item.receivedAt ? ` · ${item.receivedAt}` : ''}</Text>
            {!!item.preview && <Text numberOfLines={2} style={{ marginTop: 4, color: theme.textMuted, fontSize: 12 }}>{item.preview}</Text>}
            {!!item.hasAttachment && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}><Paperclip size={11} color={theme.textSoft} /><Text style={{ color: theme.textSoft, fontSize: 10 }}>Attachments</Text></View>}
        </Pressable>)}
        {!artifact.data.results.length && <Text style={{ color: theme.textMuted, fontSize: 12 }}>No matching emails.</Text>}
    </View>
    return <View style={{ marginTop: 8, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.background }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 7 }}><Mail size={15} color={labelColor} /><Text style={{ flex: 1, color: theme.text, fontSize: 13, fontWeight: '700' }}>{artifact.data.subject || 'Email'}</Text></View>
        <Text style={{ color: theme.textMuted, fontSize: 11 }}>From: {artifact.data.from.map(sender => sender.name || sender.email).filter(Boolean).join(', ')}</Text>
        {!!artifact.data.to.length && <Text style={{ marginTop: 2, color: theme.textMuted, fontSize: 11 }}>To: {artifact.data.to.map(recipient => recipient.name || recipient.email).filter(Boolean).join(', ')}</Text>}
        {!!artifact.data.receivedAt && <Text style={{ marginTop: 2, color: theme.textSoft, fontSize: 10 }}>{artifact.data.receivedAt}</Text>}
        {!!artifact.data.text && <Text selectable style={{ marginTop: 9, color: theme.text, fontSize: 12, lineHeight: 18 }}>{artifact.data.text}</Text>}
        {!!artifact.data.attachments.length && <View style={{ marginTop: 9, gap: 4 }}>{artifact.data.attachments.map((file, index) => <View key={`${file.blobId || file.name}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Paperclip size={12} color={theme.textSoft} /><Text numberOfLines={1} style={{ color: theme.textMuted, fontSize: 11 }}>{file.name}</Text></View>)}</View>}
        <Pressable accessibilityRole='button' onPress={() => onOpenMessage?.(artifact.data.mailboxUser, artifact.data.mailboxId, artifact.data.messageId)} style={{ alignSelf: 'flex-start', marginTop: 9, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: theme.surface }}><Text style={{ color: theme.text, fontSize: 11, fontWeight: '600' }}>Open in Mail</Text></Pressable>
    </View>
}

function newChatSuggestions(conversations: AiConversation[], activeId: string) {
    const candidates: Array<{ text: string; priority: number; date: number }> = []
    const unfinished = /uncommitted|not pushed|unpushed|not released|unreleased|unfinished|not complete|failed|error|not found|could not|unable to/i
    for (const conversation of conversations.filter(item => item.id !== activeId).slice().sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))) {
        const messages = conversation.messages.slice(-16)
        const lastUser = [...messages].reverse().find(message => message.role === 'user' && message.content.trim())
        if (!lastUser) continue
        const tail = messages.slice(Math.max(0, messages.indexOf(lastUser))).map(message => message.content).join(' ')
        const hasError = messages.some(message => message.error) || unfinished.test(tail)
        const source = lastUser.content.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '')
        if (source.length < 12) continue
        const candidate = hasError ? `Fix: ${source}` : source
        candidates.push({ text: candidate.length > 48 ? `${candidate.slice(0, 45).trimEnd()}…` : candidate, priority: hasError ? 1 : 0, date: Date.parse(conversation.updatedAt) || 0 })
    }
    const seen = new Set<string>()
    return candidates.sort((a, b) => b.priority - a.priority || b.date - a.date).filter(item => {
        const key = item.text.toLocaleLowerCase()
        if (seen.has(key)) return false
        seen.add(key)
        return true
    }).slice(0, 3).map(item => item.text)
}


function publicAiToolActivities(toolUses: AiRunDetails['toolUses']): AiChatMessage['toolActivities'] {
    return toolUses?.map(tool => ({
        id: tool.id,
        label: tool.name,
        reply: tool.reply,
        state: tool.state,
        targets: tool.targets?.map(({ id, name, type, state, canManage }) => ({ id, name, type, state, canManage })),
    }))
}

import { observeAiWorkspace } from '../lib/ai-workspace'
import { ConversationUpdates } from '../lib/conversation-updates'
import { mergeObserverTurn } from '../lib/ai-observer'
import { previewRows, uploadInOrder, updateImageBatches, type ImageBatch, type ImageNotice } from '../lib/ai-image-slots'

function PhotoSkeleton() {
    const theme = useAppTheme()
    return <View accessible accessibilityLabel='Loading photo' style={{ width: 92, height: 92, borderRadius: 12, backgroundColor: theme.surfaceBorderSoft }} />
}

function ChatPhoto({ settings, id, name, preview }: { preview?: string; settings: AppSettings; id: string; name: string }) {
    const [uri, setUri] = useState('')
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        const controller = new AbortController()
        setUri('')
        setFailed(false)
        void loadGalleryAlbumImage(settings, id, true, controller.signal).then(value => {
            if (!controller.signal.aborted) setUri(value)
        }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
        return () => controller.abort()
    }, [id, settings.userId, settings.authToken, settings.cdnBaseUrl])
    return uri || preview ? <Image accessibilityLabel={name} source={{ uri: uri || preview }} style={{ width: 92, height: 92, borderRadius: 12 }} />
        : failed ? <Text numberOfLines={1} style={{ maxWidth: 110 }}>{name}</Text> : <PhotoSkeleton />
}

function ChatPhotos({ settings, message }: { settings: AppSettings; message: WorkspaceMessage }) {
    const files = message.previewSlots ? message.previewSlots
        : Array.isArray(message.metadata?.files) && !message.metadata?.promptPortalId
            ? message.metadata.files.slice(0, 25).filter(file => typeof file?.id === 'string' && /^[a-f0-9-]{36}$/i.test(file.id) && typeof file.name === 'string' && /^image\//.test(file.type)) : []
    if (!files.length) return message.imageNames?.length ? <Text>{message.imageNames.join(' · ')}</Text> : null
    return <ScrollView horizontal contentContainerStyle={{ gap: 6, paddingVertical: 4 }}>
        {files.map((file, index) => file ? <ChatPhoto key={file.id + index} settings={settings} id={file.id} name={file.name} preview={message.previewImages?.[index]} />
            : message.previewImages?.[index] ? <Image key={index} source={{ uri: message.previewImages[index] }} style={{ width: 92, height: 92, borderRadius: 12 }} /> : <PhotoSkeleton key={index} />)}
    </ScrollView>
}

type TipState = { userId: string; historySeen: boolean; newChatSeen: boolean }
const seenTips = new Map<string, TipState>()

export function HomeScreen({
    resumeChat, onResumed, newChatRequest, widgetCall, consumeWidgetCall,
    settings,
    onSaveAiMessages,
    onRefreshSession,
    quickPrompt = '',
    onQuickPromptConsumed,
    onOpenVirtualMachines,
    visible: isFocused, shortcut, routeItems, onOpenRoute, onClose, onNavigate, onDestination,
    onOpenMailMessage,
}: {
    settings: AppSettings
    resumeChat?: string
    onResumed?: () => void
    newChatRequest?: number
    widgetCall?: number
    consumeWidgetCall?: () => void
    aiMessages: AiChatMessage[]
    onSaveAiMessages: (messages: AiChatMessage[]) => Promise<void>
    onRefreshSession: () => Promise<AppSettings>
    quickPrompt?: string
    onQuickPromptConsumed?: () => void
    onOpenVirtualMachines?: () => void
    visible: boolean
    shortcut: boolean
    routeItems: SiteNavigationItem[]
    onOpenRoute: (item: SiteNavigationItem) => void
    onClose: () => void
    onNavigate: (input: string) => boolean
    onDestination: (destination: string) => void
    onOpenMailMessage?: (mailboxUser: string, mailboxId: string | undefined, messageId: string) => void
}) {
    const visibleRef = useRef(isFocused)
    visibleRef.current = isFocused
    const theme = useAppTheme()
    const insets = useSafeAreaInsets()
    const reportBottomBarScroll = useBottomBarScrollReporter()
    const styles = useMemo(() => createStyles(theme), [theme])
    const [prompt, setPrompt] = useState('')
    const [promptImages, setPromptImages] = useState<AiPromptImage[]>([])
    const [handoffPending, setHandoffPending] = useState(false)
    const [restarting, setRestarting] = useState(false)
    const [outbox, setOutbox] = useState<Send[]>([])
    const [busy, setBusy] = useState(false)
    const [membership, setMembership] = useState<AiMembershipState>({ scope: '', status: 'loading' })
    const [membershipRevision, setMembershipRevision] = useState(0)
    const [selectedAgent, setSelectedAgent] = useState<'hanasand' | 'chatgpt'>('hanasand')
    const [modelMenuOpen, setModelMenuOpen] = useState(false)
    const [promptFocused, setPromptFocused] = useState(false)
    const { viewport, keyboardVisible, keyboardHeight, aiRootHeight, maxDraftHeight } = useChatViewport()
    const [conversations, setConversations] = useState<AiConversation[]>([])
    const [activeConversationId, setActiveConversationId] = useState('')
    const [workspaceLoading, setWorkspaceLoading] = useState(true)
    const [workspaceError, setWorkspaceError] = useState('')
    const [historyVisible, setHistoryVisible] = useState(false)
    const [historyShowArchived, setHistoryShowArchived] = useState(false)
    const [historyActionsFor, setHistoryActionsFor] = useState<string | null>(null)
    const [renameConversationId, setRenameConversationId] = useState<string | null>(null)
    const [renameDraft, setRenameDraft] = useState('')
    const [tip, setTip] = useState<TipState | null>(null)
    const [headerHeight, setHeaderHeight] = useState(0)
    const [promptHeight, setPromptHeight] = useState(48)
    const promptOffset = useRef(new Animated.Value(0)).current
    const [workspaceRevision, setWorkspaceRevision] = useState(0)
    useEffect(() => {
        if (!isFocused) { setHistoryVisible(false); setRenameConversationId(null); setModelMenuOpen(false) }
    }, [isFocused])
    const [portalItems, setPortalItems] = useState<PromptPortalItem[]>([])
    const [portalError, setPortalError] = useState('')
    const [portalUncertain, setPortalUncertain] = useState(false)
    const [portalHistory, setPortalHistory] = useState<AiPortalHistoryState>({ scope: '', status: 'loading' })
    const [portalRevision, setPortalRevision] = useState(0)
    const aiMessagesRef = useRef<WorkspaceMessage[]>([])
    const saveAiMessagesRef = useRef(onSaveAiMessages)
    const conversationsRef = useRef<AiConversation[]>([])
    const selectedConversationRef = useRef('')
    const persistedConversationIds = useRef(new Set<string>())
    const runControllerRef = useRef<AbortController | null>(null)
    const mountedRef = useRef(true)
    const portalItemsRef = useRef<PromptPortalItem[]>([])
    const portalConversationRef = useRef('')
    const submittingRef = useRef(false)
    const pendingMessageSync = useRef(new Map<string, { conversationId: string; message: WorkspaceMessage }>())
    const messageSyncQueue = useRef<Promise<void>>(Promise.resolve())
    const workspaceAccountRef = useRef('')
    const membershipRequestInFlight = useRef(false)
    const accountScope = aiAccountScope(settings)
    const currentAccountScope = useRef(accountScope)
    currentAccountScope.current = accountScope
    const workspaceScope = JSON.stringify([settings.siteBaseUrl, settings.apiBaseUrl, settings.userId, settings.impersonatingUserId, settings.selectedOrganizationId])
    useEffect(() => {
        try { setOutbox(pending(workspaceScope)) }
        catch { setWorkspaceError('Could not open the saved queue.') }
    }, [workspaceScope])
    const workspaceCurrent = workspaceAccountRef.current === workspaceScope
    const portalScope = aiPortalHistoryScope(accountScope, activeConversationId)
    const membershipStatus = membership.scope === accountScope ? membership.status : 'loading'
    const [historyLoadFailed, setHistoryLoadFailed] = useState(false)
    const canUseChatGpt = membershipStatus === 'member'
    const conversationPersisted = persistedConversationIds.current.has(activeConversationId)
    const contextReady = aiConversationContextReady(accountScope, activeConversationId, conversationPersisted, membership, portalHistory)
    const contextBlocked = !workspaceCurrent || !aiAgentCanSubmit(selectedAgent, contextReady, accountScope, membership, portalUncertain)
    const preferenceKey = `hanasand-mobile/ai-active/${settings.userId}/${settings.selectedOrganizationId || 'personal'}`
    const activity = useRef({ key: '', id: '', at: 0 })
    function recordActivity(id = selectedConversationRef.current) {
        if (!id) return
        const at = Date.now()
        activity.current = { key: preferenceKey, id, at }
        void AsyncStorage.setItem(preferenceKey + '/activity', JSON.stringify([id, at])).catch(() => {})
    }
    const draft=useMobileDraft(settings,workspaceScope,workspaceCurrent && !workspaceLoading && activeConversationId
        ? (conversationPersisted?activeConversationId:'new') : '', (text,files)=>{setPrompt(text);setPromptImages(files)})
    function editImages(files: AiPromptImage[]) {
        setPromptImages(files)
        draft.edit(prompt,files)
    }
    async function pickFiles(){
        const picked=await Documents.getDocumentAsync({multiple:true,copyToCacheDirectory:true})
        if(picked.canceled || selectedConversationRef.current!==activeConversationId)return
        editImages([...promptImages,...picked.assets.map(asset=>keepDraftFile({name:asset.name,uri:asset.uri,
            mimeType:asset.mimeType||'application/octet-stream',size:asset.size,dataUrl:''}))])
    }
    const activeConversation = conversations.find(item => item.id === activeConversationId)
    const historyConversations = conversations
        .filter(item => historyShowArchived ? Boolean(item.archivedAt) : !item.archivedAt)
        .slice()
        .sort((left, right) => Number(Boolean(right.workspaceMeta?.sidebarPinnedAt)) - Number(Boolean(left.workspaceMeta?.sidebarPinnedAt)) || Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    const [browsers, setBrowsers] = useState<BrowserView[]>([])
    const [imageBatches, setImageBatches] = useState<ImageBatch[]>([])
    const conversationUpdates = useMemo(() => new ConversationUpdates(), [accountScope])
    const observer = useRef<ReturnType<typeof observeAiWorkspace> | null>(null)
    const visibleLists = useRef(new Map<string, import('../types').AiToolTargetSummary[]>())
    const localTurn = useRef('')
    const chatRows = activeConversation?.messages || []
    const [, refreshExpiredTurn] = useState(0)
    const now = Date.now()
    const pendingRow = chatRows.find(row => row.role === 'assistant' && row.pending && !expiredTurn(row, now))
    const pendingUntil = pendingRow && lastTurnActivity(pendingRow, now)
    useEffect(() => {
        if (pendingUntil === undefined || !isFocused) return
        const timer = setTimeout(() => refreshExpiredTurn(value => value + 1), Math.max(0, pendingUntil + turnExpiryMs - Date.now()))
        return () => clearTimeout(timer)
    }, [pendingUntil, isFocused])
    const latestMessages = workspaceMessages([...chatRows, ...previewRows(imageBatches, activeConversationId, chatRows)], portalConversationRef.current === portalScope ? portalItems : [])
    const historyError = historyLoadFailed ? 'Chat history unavailable' : membershipStatus === 'error'
        ? 'Could not check history access.' : portalHistory.status === 'error' ? 'Could not load ChatGPT history.' : ''
    const historyState = chatHistoryState(workspaceLoading, !!historyError, contextReady)
    const isNewChat = historyState === 'ready' && !!activeConversation && latestMessages.length === 0
    const suggestions = newChatSuggestions(conversations, activeConversationId)
    const showNewChatWelcome = !keyboardVisible && !promptFocused && !prompt && !workspaceError && isNewChat
    const hasExistingChats = conversations.some(item => item.messages.some(message => message.role === 'user'))
    const tipEligible = !shortcut && isFocused && hasExistingChats && !!settings.userId
    const showTip = tipEligible && tip?.userId === settings.userId && (!tip.historySeen || !tip.newChatSeen)
    const readOnly = activeConversation?.collaboration?.role === 'reviewer'
    const dictating = useDictating()
    const call = useAgentCall(JSON.stringify([workspaceScope, activeConversationId]), settings.language, async (text, lang, vmName) => {
        const result = await submitPrompt(true, text, lang, vmName)
        return typeof result === 'string' ? result : undefined
    }, () => callVocabulary(settings), settings)
    const preparingCall = useRef<{ scope: string; id: string; task: Promise<AiConversation> } | null>(null)
    useEffect(() => {
        if (!call.active || !activeConversationId || conversationPersisted || selectedAgent !== 'hanasand') return
        const existing = preparingCall.current
        if (existing?.id === activeConversationId && existing.scope === accountScope) return
        const title = { en: 'Voice call', nb: 'Taleanrop', es: 'Llamada' }[settings.language]
        const task = ensureConversation(title)
        preparingCall.current = { scope: accountScope, id: activeConversationId, task }
        void task.catch(() => {}).finally(() => {
            if (preparingCall.current?.task === task) preparingCall.current = null
        })
    }, [call.active, activeConversationId, conversationPersisted, selectedAgent, accountScope, settings.language])
    const consumedCall = useRef(0)
    useEffect(() => {
        if (!widgetCall || widgetCall === consumedCall.current || !isFocused || shortcut || workspaceLoading) return
        if (selectedAgent !== 'hanasand') { setSelectedAgent('hanasand'); return }
        consumedCall.current = widgetCall
        consumeWidgetCall?.()
        if (Date.now() - widgetCall > 30000 || call.active) return
        if (!call.available || busy || readOnly || contextBlocked || dictating || promptImages.length || prompt) {
            Alert.alert('Call AI', 'Finish the current draft or open an available Hanasand chat to call.')
            return
        }
        void call.toggle()
    }, [widgetCall, consumeWidgetCall, isFocused, shortcut, workspaceLoading, selectedAgent, call, busy, readOnly, contextBlocked, dictating, promptImages.length, prompt])
    const historySwipe = useMemo(() => Gesture.Pan()
        .activeOffsetX(20)
        .failOffsetY([-14, 14])
        .enabled(!call.active && !busy && !workspaceLoading && conversations.some(item => !item.archivedAt))
        .onEnd(event => {
            if (event.translationX > 80) runOnJS(setHistoryVisible)(true)
        }), [busy, call.active, conversations, workspaceLoading])

    useEffect(() => {
        Animated.spring(promptOffset, {
            toValue: showNewChatWelcome ? -Math.max(0, (aiRootHeight - promptHeight - keyboardHeight) / 2) : 0,
            stiffness: 180,
            damping: 23,
            mass: 0.9,
            useNativeDriver: true,
        }).start()
    }, [aiRootHeight, keyboardHeight, promptHeight, promptOffset, showNewChatWelcome])

    useEffect(() => { saveAiMessagesRef.current = onSaveAiMessages }, [onSaveAiMessages])
    useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; runControllerRef.current?.abort() } }, [])
    useEffect(() => {
        if (call.active || !quickPrompt.trim()) return
        setSelectedAgent('hanasand')
        setPrompt(quickPrompt)
        setHandoffPending(true)
        onQuickPromptConsumed?.()
    }, [call.active, quickPrompt, onQuickPromptConsumed])
    useEffect(() => {
        const controller = new AbortController()
        membershipRequestInFlight.current = true
        setMembership(current => current.scope === accountScope && current.status === 'error' ? current : { scope: accountScope, status: 'loading' })
        void isHanasandOrganizationMember(settings, controller.signal).then(value => {
            if (!controller.signal.aborted) setMembership({ scope: accountScope, status: value ? 'member' : 'nonmember' })
        }).catch(cause => {
            if (!controller.signal.aborted) setMembership({ scope: accountScope, status: 'error', error: cause instanceof Error ? cause.message : 'Could not check AI history access.' })
        }).finally(() => { if (!controller.signal.aborted) membershipRequestInFlight.current = false })
        return () => { controller.abort(); membershipRequestInFlight.current = false }
    }, [accountScope, membershipRevision])

    useEffect(() => {
        if (!historyLoadFailed && membershipStatus !== 'error' && portalHistory.status !== 'error') return
        const timer = setInterval(() => {
            if (!isFocused || AppState.currentState !== 'active') return
            if (portalHistory.status === 'error') setPortalRevision(value => value + 1)
            if (historyLoadFailed && !workspaceLoading && !submittingRef.current) setWorkspaceRevision(value => value + 1)
            if (membershipStatus === 'error' && !membershipRequestInFlight.current) setMembershipRevision(value => value + 1)
        }, 5000)
        return () => clearInterval(timer)
    }, [historyLoadFailed, accountScope, workspaceScope, workspaceLoading, membershipStatus, portalHistory.status, isFocused])

    useEffect(() => { if (membershipStatus === 'nonmember') setSelectedAgent('hanasand') }, [membershipStatus])

    function updateConversations(next: AiConversation[]) {
        conversationsRef.current = next
        if (mountedRef.current) setConversations(next)
    }
    useEffect(() => {
        setBrowsers([])
        setImageBatches([])
        const buffers = new Map<string, string>()
        const controller = new AbortController()
        let syncing = false
        const reconcileCompanion = async () => {
            if (syncing || controller.signal.aborted) return
            syncing = true
            try {
                const remote = await fetchAiWorkspaceWithRetry(settings, controller.signal)
                if (controller.signal.aborted || currentAccountScope.current !== accountScope) return
                const byId = new Map(remote.map(chat => [chat.id, conversationUpdates.reconcile(chat)]))
                const local = conversationsRef.current.map(chat => {
                    const server = byId.get(chat.id)
                    if (!server) return chat
                    byId.delete(chat.id)
                    const rows = new Map(chat.messages.map(row => [row.id, row]))
                    let changed = false
                    for (const row of server.messages) {
                        if (row.id === localTurn.current || pendingMessageSync.current.has(`${chat.id}:${row.id}`)) continue
                        const previous = rows.get(row.id)
                        if (previous && (!previous.pending || row.pending)) continue
                        rows.set(row.id, row)
                        changed = true
                    }
                    const header = { ...chat, title: server.title, archivedAt: server.archivedAt, updatedAt: server.updatedAt,
                        workspaceMeta: { ...chat.workspaceMeta, sidebarPinnedAt: server.workspaceMeta?.sidebarPinnedAt ?? null } }
                    if (!changed) return header
                    const messages = [...rows.values()].sort((a, b) => a.createdAt - b.createdAt)
                    if (selectedConversationRef.current === chat.id) aiMessagesRef.current = messages
                    return { ...header, messages }
                })
                for (const id of byId.keys()) persistedConversationIds.current.add(id)
                updateConversations([...local, ...byId.values()])
            } catch { /* Retain local drafts and continue listening for live events. */ }
            finally { syncing = false }
        }
        const stream = observeAiWorkspace(settings, event => {
            if (currentAccountScope.current !== accountScope || typeof event.conversationId !== 'string') return
            if (event.type === 'conversation_updated') {
                const current = conversationsRef.current
                const next = conversationUpdates.receive(current, event)
                if (next !== current) updateConversations(next)
                return
            }
            if (event.type === 'prompt_browser' || event.type === 'prompt_complete' || event.type === 'prompt_error') {
                setBrowsers(rows => updateBrowsers(rows, event))
                if (event.type === 'prompt_browser') return
            }
            if (event.type === 'image_slots' || event.type === 'image_preview' || event.type === 'image_ready') {
                setImageBatches(previous => updateImageBatches(previous, event as ImageNotice))
                // A Gallery-only upload can complete without a model turn.
                if (event.type === 'image_slots' && event.count === 0 && !conversationsRef.current
                    .find(chat => chat.id === event.conversationId)?.messages.some(row => row.id === event.messageId)) void reconcileCompanion()
                return
            }
            const user = event.userMessage as { id?: string } | undefined
            if (event.type === 'prompt_started' && user?.id) {
                const notice: ImageNotice = { type: 'image_slots', count: 0, conversationId: event.conversationId, messageId: user.id }
                setImageBatches(previous => updateImageBatches(previous, notice))
                if (event.assistantMessageId === localTurn.current) stream.send(notice)
            }
            if (!event.assistantMessageId || event.assistantMessageId === localTurn.current) return
            const conversation = conversationsRef.current.find(row => row.id === event.conversationId)
            if (!conversation) {
                if (event.type === 'prompt_started' || event.type === 'prompt_complete') void reconcileCompanion()
                return
            }
            const messages = mergeObserverTurn(conversation.messages, event, buffers)
            if (messages === conversation.messages) return
            if (selectedConversationRef.current === conversation.id) aiMessagesRef.current = messages
            updateConversations(conversationsRef.current.map(row => row === conversation ? { ...row, messages, updatedAt: new Date().toISOString() } : row))
        }, reconcileCompanion)
        observer.current = stream
        const foreground = AppState.addEventListener('change', state => {
            if (state === 'active') void reconcileCompanion()
        })
        return () => { observer.current = null; foreground.remove(); controller.abort(); stream.close() }
    }, [accountScope])
    useEffect(() => {
        if (!imageBatches.length) return
        const timer = setTimeout(() => setImageBatches(previous => previous.filter(batch => batch.createdAt + 120000 > Date.now())),
            Math.max(0, imageBatches[0].createdAt + 120000 - Date.now()))
        return () => clearTimeout(timer)
    }, [imageBatches])

    function selectConversation(id: string, values = conversationsRef.current, preserveDraft = false) {
        const conversation = values.find(item => item.id === id)
        if (!conversation) return
        if (!preserveDraft && selectedConversationRef.current !== id) setPromptImages([])
        selectedConversationRef.current = id
        aiMessagesRef.current = conversation.messages
        hold('')
        setActiveConversationId(id)
        setHistoryVisible(false)
        if (!preserveDraft) setPrompt('')
        setPortalUncertain(false)
        void AsyncStorage.setItem(preferenceKey, id).catch(() => {})
        void saveAiMessagesRef.current(conversation.messages.filter((message): message is WorkspaceMessage & AiChatMessage => message.role !== 'tool')).catch(() => {})
    }
    useEffect(() => {
        const controller = new AbortController()
        setWorkspaceLoading(true)
        const account = workspaceScope
        if (workspaceAccountRef.current !== account) {
            runControllerRef.current?.abort()
            if (workspaceAccountRef.current) setPrompt('')
            setWorkspaceError('')
            setHistoryLoadFailed(false)
            setPromptImages([])
            workspaceAccountRef.current = account
            visibleLists.current.clear()
            hold('')
            pendingMessageSync.current.clear()
            selectedConversationRef.current = ''
            aiMessagesRef.current = []
            updateConversations([])
            setActiveConversationId('')
        }
        void fetchAiWorkspaceWithRetry(settings, controller.signal).then(async values => {
            const [savedId, savedActivity] = await Promise.all([
                AsyncStorage.getItem(preferenceKey).catch(() => ''),
                AsyncStorage.getItem(preferenceKey + '/activity').catch(() => null),
            ])
            if (controller.signal.aborted) return
            values = values.map(chat => conversationUpdates.reconcile(chat))
            persistedConversationIds.current = new Set(values.map(item => item.id))
            for (const pending of pendingMessageSync.current.values()) {
                const conversation = values.find(item => item.id === pending.conversationId)
                if (conversation) conversation.messages = [...conversation.messages.filter(item => item.id !== pending.message.id), pending.message].sort((a, b) => a.createdAt - b.createdAt)
            }
            for (const item of pending(workspaceScope)) {
                if (item.fresh && !values.some(chat => chat.id === item.chat))
                    values.push({...newConversation(), id:item.chat})
            }
            const available = values.filter(item => !item.archivedAt)
            const next = available.length ? values : [newConversation(), ...values]
            setWorkspaceError('')
            setHistoryLoadFailed(false)
            updateConversations(next)
            const preferred = [selectedConversationRef.current, savedId].find(id => next.some(item => item.id === id && !item.archivedAt))
            const id = preferred || next.find(item => !item.archivedAt)!.id
            if (savedActivity && activity.current.key !== preferenceKey) {
                try {
                    const saved = JSON.parse(savedActivity)
                    if (Array.isArray(saved) && saved[0] === id && typeof saved[1] === 'number')
                        activity.current = { key: preferenceKey, id, at: saved[1] }
                } catch { /* Fall back to user message timestamps. */ }
            }
            selectConversation(id, next, true)
        }).catch(() => {
            if (!controller.signal.aborted) setHistoryLoadFailed(true)
        }).finally(() => { if (!controller.signal.aborted) setWorkspaceLoading(false) })
        return () => controller.abort()
    }, [workspaceScope, workspaceRevision])

    useEffect(() => {
        setTip(null)
        const userId = settings.userId
        if (!tipEligible || !userId) return
        const cached = seenTips.get(userId)
        if (cached) { setTip(cached); return }
        let active = true
        void AsyncStorage.getItem(`hanasand-mobile/ai-tips/v1/${userId}`).then(value => {
            if (!active) return
            const saved = value ? JSON.parse(value) : {}
            setTip({ userId, historySeen: !!saved?.historySeen, newChatSeen: !!saved?.newChatSeen })
        }).catch(() => {})
        return () => { active = false }
    }, [tipEligible, settings.userId])

    // Store the first display immediately, but defer the next tip until another visit.
    useEffect(() => {
        if (!showTip || !tip) return
        const next = { ...tip, historySeen: true, newChatSeen: tip.historySeen || tip.newChatSeen }
        seenTips.set(tip.userId, next)
        void AsyncStorage.setItem(`hanasand-mobile/ai-tips/v1/${tip.userId}`,
            JSON.stringify({ ...next, mode: 'existing' })).catch(() => {})
    }, [showTip, tip])

    function updatePortal(items: PromptPortalItem[]) { portalItemsRef.current = items; setPortalItems(items) }
    useEffect(() => {
        const controller = new AbortController()
        let timer: ReturnType<typeof setTimeout> | undefined
        if (portalConversationRef.current !== portalScope) {
            portalConversationRef.current = portalScope
            updatePortal([])
        }
        setPortalError('')
        setPortalHistory({ scope: portalScope, status: 'loading' })
        if (!canUseChatGpt || !activeConversationId || !persistedConversationIds.current.has(activeConversationId)) return () => controller.abort()
        const refresh = async () => {
            try {
                const items = await fetchChatGptActivityWithRetry(settings, activeConversationId, controller.signal)
                if (controller.signal.aborted) return
                updatePortal(items)
                setPortalError('')
                setPortalUncertain(false)
                setPortalHistory({ scope: portalScope, status: 'ready' })
            } catch (cause) {
                if (!controller.signal.aborted) {
                    setPortalError(cause instanceof Error ? cause.message : 'Could not refresh ChatGPT activity.')
                    setPortalHistory({ scope: portalScope, status: 'error' })
                }
            } finally {
                if (!controller.signal.aborted) {
                    timer = setTimeout(() => void refresh(), portalItemsRef.current.some(item => item.status === 'queued' || item.status === 'running') ? 4000 : 15000)
                }
            }
        }
        void refresh()
        return () => { controller.abort(); if (timer) clearTimeout(timer) }
    }, [canUseChatGpt, activeConversationId, conversationPersisted, portalScope, portalRevision])

    async function ensureConversation(title: string) {
        const pending = preparingCall.current
        if (pending?.scope === accountScope && pending.id === selectedConversationRef.current) return pending.task
        let conversation = conversationsRef.current.find(item => item.id === selectedConversationRef.current)
        if (!conversation) {
            conversation = newConversation()
            updateConversations([conversation, ...conversationsRef.current])
            selectConversation(conversation.id)
        }
        if (!persistedConversationIds.current.has(conversation.id)) {
            conversation = await createAiConversation(settings, { ...conversation, title: title.slice(0, 72) || 'New chat' })
            if (currentAccountScope.current !== accountScope) throw new Error('Account changed')
            persistedConversationIds.current.add(conversation.id)
            updateConversations(conversationsRef.current.map(item => item.id === conversation!.id ? conversation! : item))
        }
        return conversation
    }
    async function saveMessages(next: WorkspaceMessage[], persist = true) {
        const id = selectedConversationRef.current
        const previous = aiMessagesRef.current
        aiMessagesRef.current = next
        updateConversations(conversationsRef.current.map(item => item.id === id ? { ...item, messages: next, updatedAt: new Date().toISOString() } : item))
        if (!persist) return
        void saveAiMessagesRef.current(next.filter((message): message is WorkspaceMessage & AiChatMessage => message.role !== 'tool')).catch(() => {})
        if (!persistedConversationIds.current.has(id)) return
        const changed = next.filter(message => JSON.stringify(previous.find(item => item.id === message.id)) !== JSON.stringify(message))
        for (const message of changed) pendingMessageSync.current.set(`${id}:${message.id}`, { conversationId: id, message })
        const warning = 'Chat history could not sync. Your answer can still arrive.'
        try {
            await syncPendingMessages()
        } catch {
            await new Promise(resolve => setTimeout(resolve, 1000))
            if (!mountedRef.current || currentAccountScope.current !== accountScope) return
            try { await syncPendingMessages() }
            catch {
                if (mountedRef.current && currentAccountScope.current === accountScope && pendingMessageSync.current.size) setWorkspaceError(warning)
                return
            }
        }
        if (mountedRef.current && !pendingMessageSync.current.size) setWorkspaceError(previous => previous === warning ? '' : previous)
    }
    function syncPendingMessages() {
        const next = messageSyncQueue.current.catch(() => {}).then(async () => {
            await Promise.all([...pendingMessageSync.current.entries()].map(async ([key, entry]) => {
                await persistAiMessage(settings, entry.conversationId, entry.message)
                if (pendingMessageSync.current.get(key) === entry) pendingMessageSync.current.delete(key)
            }))
        })
        messageSyncQueue.current = next
        return next
    }
    async function pickPromptImages() {
        if (busy || selectedAgent !== 'hanasand') return
        const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 25, quality: 0.85, base64: true, exif: false })
        if (picked.canceled) return
        const next = [...promptImages]
        let totalBytes = next.reduce((sum, image) => sum + Math.floor(image.dataUrl.length * 0.75), 0)
        for (const asset of picked.assets) {
            if (next.length >= 25) break
            const info = asset.fileSize === undefined ? await FileSystem.getInfoAsync(asset.uri) : null
            const inputSize = asset.fileSize ?? (info?.exists && 'size' in info ? info.size : 0)
            if (inputSize > 20 * 1024 * 1024) {
                Alert.alert('Image too large', 'Each selected photo must be under 20 MB.')
                continue
            }
            const resize = asset.width >= asset.height
                ? { width: Math.min(asset.width, 2048) }
                : { height: Math.min(asset.height, 2048) }
            const prepared = await ImageManipulator.manipulateAsync(asset.uri, [{ resize }], { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG, base64: true })
            const base64 = prepared.base64 || await FileSystem.readAsStringAsync(prepared.uri, { encoding: FileSystem.EncodingType.Base64 })
            const size = Math.floor(base64.length * 0.75)
            if (size > 4 * 1024 * 1024 || totalBytes + size > 20 * 1024 * 1024) {
                Alert.alert('Images too large', 'Choose up to 25 photos, each under 4 MB and combined under 20 MB after compression.')
                continue
            }
            const tiny = await ImageManipulator.manipulateAsync(prepared.uri, [{ resize: prepared.width >= prepared.height ? { width: 96 } : { height: 96 } }],
                { compress: 0.48, format: ImageManipulator.SaveFormat.JPEG, base64: true }).catch(() => null)
            const preview = tiny?.base64 && tiny.base64.length <= 12265 ? 'data:image/jpeg;base64,' + tiny.base64 : undefined
            next.push({ preview, name: asset.fileName || `image-${next.length + 1}.jpg`, mimeType: 'image/jpeg', dataUrl: `data:image/jpeg;base64,${base64}`, uri: prepared.uri, size })
            totalBytes += size
        }
        if(selectedConversationRef.current===activeConversationId)editImages(next.map((image,i)=>i<promptImages.length?image:keepDraftFile(image)))
    }
    function startNewConversation() {
        setTip(null)
        const existing = conversationsRef.current.find(item => !persistedConversationIds.current.has(item.id) && !item.messages.length)
        const conversation = existing || newConversation()
        if (!existing) updateConversations([conversation, ...conversationsRef.current])
        selectConversation(conversation.id)
    }

    function holdForNewChat() {
        if (busy || workspaceLoading || call.active || dictating || submittingRef.current) return
        if (prompt.trim() || promptImages.length) {
            Alert.alert('Start a new chat?', 'Your unsent draft will be discarded.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'New chat', style: 'destructive', onPress: startNewConversation },
            ])
            return
        }
        Keyboard.dismiss()
        startNewConversation()
    }
    const resuming = useRef('')
    useEffect(()=>{
        if (!resumeChat || !isFocused) return
        if (busy || call.active || promptImages.length || prompt || dictating) {
            resuming.current = ''
            onResumed?.()
            Alert.alert('Resume chat','Finish your current draft or call before switching chats.')
            return
        }
        if (resuming.current !== resumeChat) {
            resuming.current = resumeChat
            setWorkspaceLoading(true)
            setWorkspaceRevision(value=>value+1)
            return
        }
        if (workspaceLoading) return
        resuming.current = ''
        onResumed?.()
        if (historyLoadFailed || !conversations.some(c=>c.id===resumeChat && !c.archivedAt)) {
            Alert.alert('Resume chat','This conversation is unavailable.')
            return
        }
        setSelectedAgent('hanasand')
        selectConversation(resumeChat)
        recordActivity(resumeChat)
    }, [resumeChat,isFocused,workspaceLoading,busy,call.active,promptImages.length,prompt,dictating])
    const previousNewChat = useRef(newChatRequest)
    useEffect(() => {
        if (previousNewChat.current === newChatRequest) return
        previousNewChat.current = newChatRequest
        if (isFocused) holdForNewChat()
    }, [newChatRequest])

    const [background, setBackground] = useState(AppState.currentState === 'background')
    useEffect(() => {
        const listener = AppState.addEventListener('change', state => {
            if (state !== 'inactive') setBackground(state === 'background')
        })
        return () => listener.remove()
    }, [])
    const checkedShortcut = useRef('')
    useLayoutEffect(() => {
        if (!shortcut || !isFocused || background) {
            checkedShortcut.current = ''
            return
        }
        if (checkedShortcut.current === workspaceScope || workspaceLoading || !workspaceCurrent || !activeConversation) return
        checkedShortcut.current = workspaceScope
        const last = activity.current
        const at = last.key === preferenceKey && last.id === activeConversationId ? last.at : 0
        if (!busy && !pendingRow && !call.active && !dictating && !prompt && !promptImages.length &&
            !quickPrompt && !handoffPending && conversationPersisted && shortcutExpired(Date.now(), at, chatRows)) {
            startNewConversation()
        }
        recordActivity()
    })

    async function saveConversationPatch(id: string, patch: Partial<AiConversation>) {
        const current = conversationsRef.current.find(item => item.id === id)
        if (!current) return false
        const updated = { ...current, ...patch, updatedAt: new Date().toISOString() }
        updateConversations(conversationsRef.current.map(item => item.id === id ? updated : item))
        try {
            await patchAiConversation(settings, current, patch)
            return true
        } catch (cause) {
            updateConversations(conversationsRef.current.map(item => item === updated ? current : item))
            setWorkspaceError(cause instanceof Error ? cause.message : 'Could not update this conversation.')
            return false
        }
    }

    async function toggleConversationPin(conversation: AiConversation) {
        const pinned = Boolean(conversation.workspaceMeta?.sidebarPinnedAt)
        const workspaceMeta = { ...conversation.workspaceMeta, sidebarPinnedAt: pinned ? null : new Date().toISOString() }
        await saveConversationPatch(conversation.id, { workspaceMeta })
    }

    async function toggleConversationUnread(conversation: AiConversation) {
        const unread = Boolean(conversation.workspaceMeta?.sidebarUnreadAt)
        const workspaceMeta = { ...conversation.workspaceMeta, sidebarUnreadAt: unread ? null : new Date().toISOString() }
        await saveConversationPatch(conversation.id, { workspaceMeta })
    }

    async function toggleConversationArchive(conversation: AiConversation) {
        const archiving = !conversation.archivedAt
        const saved = await saveConversationPatch(conversation.id, { archivedAt: archiving ? new Date().toISOString() : null })
        setHistoryActionsFor(null)
        if (saved && archiving && selectedConversationRef.current === conversation.id) {
            const next = conversationsRef.current.find(item => item.id !== conversation.id && !item.archivedAt)
            if (next) selectConversation(next.id)
            else startNewConversation()
        }
    }

    function beginRenameConversation(conversation: AiConversation) {
        setHistoryActionsFor(null)
        setRenameConversationId(conversation.id)
        setRenameDraft(conversation.title)
    }

    async function confirmRenameConversation() {
        const id = renameConversationId
        const title = renameDraft.trim()
        if (!id || !title) return
        if (await saveConversationPatch(id, { title })) setRenameConversationId(null)
    }

    function confirmDeleteConversation(conversation: AiConversation) {
        setHistoryActionsFor(null)
        Alert.alert('Delete chat?', `Delete “${conversation.title}”?`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => {
                const previous = conversationsRef.current
                const next = previous.filter(item => item.id !== conversation.id)
                updateConversations(next)
                void deleteAiConversation(settings, conversation.id).then(() => {
                    persistedConversationIds.current.delete(conversation.id)
                    if (selectedConversationRef.current === conversation.id) {
                        const fallback = next.find(item => !item.archivedAt) || next[0]
                        if (fallback) selectConversation(fallback.id)
                        else startNewConversation()
                    }
                }).catch(cause => {
                    updateConversations(previous)
                    setWorkspaceError(cause instanceof Error ? cause.message : 'Could not delete this conversation.')
                })
            } },
        ])
    }

    const routes = shortcut && !promptImages.length ? shortcutRoutes(routeItems, prompt) : []
    function selectRoute(item: SiteNavigationItem) {
        setPrompt('')
        onOpenRoute(item)
    }
    const [heldId, hold] = useState('')
    const held = latestMessages.find(row => row.id === heldId)
    const transcript = useRef<View>(null)
    const captureSize = useRef({ width: 320, height: 460 })
    const listRef = useRef<FlatList<WorkspaceMessage>>(null)
    const attempted = useRef(new Set<string>())
    const retryPair = (message: WorkspaceMessage) => {
        const index = chatRows.findIndex(row => row.id === message.id)
        if (index < 0 || message.metadata?.promptPortalId || readOnly || busy || contextBlocked || pendingRow || workspaceLoading) return
        const turns = chatRows.filter(row => row.role !== 'tool')
        const turn = turns.findIndex(row => row.id === message.id)
        const userIndex = message.role === 'user' ? turn : turn - 1
        const user = turns[userIndex], answer = turns[userIndex + 1]
        if (user?.role !== 'user' || answer?.role !== 'assistant' || answer.metadata?.promptPortalId) return
        return { user, answer, userIndex: chatRows.indexOf(user) }
    }
    async function retryAnswer(message: WorkspaceMessage, automatic: boolean) {
        const pair = retryPair(message)
        if (!pair || submittingRef.current || !activeConversationId || selectedConversationRef.current !== activeConversationId) return
        const { user, answer, userIndex } = pair
        if (automatic) attempted.current.add(answer.id)
        const controller = new AbortController()
        runControllerRef.current = controller
        submittingRef.current = true
        localTurn.current = answer.id
        setBusy(true)
        const metadata = { ...answer.metadata, retryStartedAt: Date.now(), automaticRetryAt: Date.now() }
        const valid = () => !controller.signal.aborted && mountedRef.current && currentAccountScope.current === accountScope && selectedConversationRef.current === activeConversationId
        const replace = (next: WorkspaceMessage, persist = false) => {
            if (valid()) void saveMessages(aiMessagesRef.current.map(item => item.id === answer.id ? next : item), persist)
        }
        const draft: WorkspaceMessage = { id: answer.id, role: 'assistant', createdAt: answer.createdAt, modelName: answer.modelName, metadata, content: '', pending: true }
        replace(draft)
        try {
            const files = Array.isArray(user.metadata?.files) ? user.metadata.files : []
            if (files.length > 25 || (user.imageNames?.length && user.imageNames.length !== files.length)) throw new Error('Missing attachment')
            const images: AiPromptImage[] = []
            let bytes = 0
            for (const file of files) {
                if (!file || typeof file.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(file.id) || !/^image\//.test(file.type)) throw new Error('Invalid attachment')
                const dataUrl = await loadGalleryAlbumImage(settings, file.id, false, controller.signal)
                bytes += dataUrl.length * 0.75
                if (bytes > 21 * 1024 * 1024) throw new Error('Attachments too large')
                images.push({ name: file.name, mimeType: file.type, dataUrl })
            }
            if (!valid()) return
            const context = conversationContext(chatRows.slice(0, userIndex), [])
            await recoverReply(controller.signal, async () => {
                if (!valid()) return
                if (automatic) {
                    const remote = await fetchAiWorkspace(settings, controller.signal)
                    if (!valid()) return
                    const chat = remote.find(row => row.id === activeConversationId)
                    if (!chat || chat.archivedAt || chat.collaboration?.role === 'reviewer') throw new Error('Chat unavailable')
                    const saved = completedReply(chat.messages, answer.id)
                    if (saved) { replace(saved); return }
                    if (chat.messages.some(row => row.createdAt > answer.createdAt && row.role === 'user')) throw new Error('Conversation changed')
                }
                const reply = await runHanasandPrompt(settings, activeConversationId, user.content, context,
                    content => replace({ ...draft, content, metadata: { ...metadata, lastProgressAt: Date.now() } }), controller.signal,
                    tools => replace({ ...draft, metadata: { ...metadata, lastProgressAt: Date.now() }, toolProgressLabel: tools?.at(-1)?.name, toolActivities: publicAiToolActivities(tools) }, false),
                    onRefreshSession, images, answer.id, automatic?user.id:undefined, files, { recoverResponse: true, received:automatic?()=>{}:undefined })
                replace({ ...draft, content: reply.message, pending: false, durationMs: reply.durationMs, artifacts: reply.artifacts,
                    toolActivities: publicAiToolActivities(reply.toolUses), fileSummaries: reply.fileSummaries }, true)
            })
        } catch {
            replace({ ...answer, metadata, pending: false })
            if (!automatic && valid()) setWorkspaceError('Could not regenerate this answer. Try again.')
        } finally {
            if (runControllerRef.current === controller) {
                runControllerRef.current = null
                localTurn.current = ''
                submittingRef.current = false
                if (mountedRef.current) setBusy(false)
            }
        }
    }
    const lastReply = latestMessages.at(-1)
    const recovering = lastReply?.interrupted && !attempted.current.has(lastReply.id) && retryPair(lastReply) &&
        isFocused && !background && conversationPersisted && workspaceCurrent && !handoffPending && contextReady && activeConversationId
    useEffect(() => {
        if (!recovering || !lastReply) return
        void retryAnswer(lastReply, true)
    }, [recovering, lastReply?.id, accountScope])
    async function captureMessage(message: WorkspaceMessage) {
        const index = latestMessages.length - 1 - latestMessages.findIndex(row => row.id === message.id)
        if (!transcript.current || !listRef.current || index >= latestMessages.length) throw new Error()
        listRef.current.scrollToIndex({ index, animated: false, viewPosition: index === 0 ? 0 : 0.5 })
        await new Promise(resolve => setTimeout(resolve, 180))
        if (!transcript.current || selectedConversationRef.current !== activeConversationId) throw new Error()
        return captureRef(transcript, { format: 'jpg', quality: 0.78, ...captureSize.current, result: 'base64' })
    }
    const canQueue = busy && selectedAgent === 'hanasand' && !promptImages.length && !!activeConversationId && !call.active
    const waiting = outbox.filter(item => item.scope === workspaceScope && item.chat === activeConversationId)
    function journal(text: string,chat: string,images: AiPromptImage[]) {
        const send=record({scope:workspaceScope,chat,text,images:copyFiles(images),fresh:!persistedConversationIds.current.has(chat),
            id:randomUUID(),answer:randomUUID(),created:Date.now()})
        setOutbox(items=>[...items,send])
        draft.edit('',[])
        return send
    }
    const composerImages = promptImages
    async function submitPrompt(askAi = false, transcript?: string, voiceLanguage?: string, voiceVmName?: string, queued?: typeof outbox[number]) {
        let promptImages = queued?.images || composerImages
        const voiceCall = transcript !== undefined
        if (call.active && !voiceCall) return
        if (!queued && submittingRef.current && !busy) return
        const trimmed = (queued?.text ?? transcript ?? prompt).trim()
        if (!trimmed && !promptImages.length) {
            if (!voiceCall) Keyboard.dismiss()
            return
        }
        recordActivity()
        if (!voiceCall && !queued && canQueue && !readOnly && !contextBlocked) {
            try { journal(trimmed,activeConversationId,promptImages) }
            catch {setWorkspaceError('Could not save this message. Free space and try again.');return}
            setPrompt('')
            return
        }
        const choices = !askAi && !promptImages.length ? chatChoices(routeItems, trimmed, shortcut) : []
        if (choices.length === 1) return selectRoute(choices[0])
        if (choices.length > 1) {
            Alert.alert('Open Health', undefined, [
                ...choices.map(item => ({ text: item.label, onPress: () => selectRoute(item) })),
                { text: 'Cancel', style: 'cancel' },
            ])
            return
        }
        if (!askAi && !promptImages.length && onNavigate(trimmed)) { setPrompt(''); return }
        const id = selectedConversationRef.current
        const currentContextReady = aiConversationContextReady(accountScope, id, persistedConversationIds.current.has(id), membership, portalHistory)
        if (submittingRef.current || busy || workspaceLoading || !workspaceCurrent || readOnly || !aiAgentCanSubmit(selectedAgent, currentContextReady, accountScope, membership, portalUncertain)) return
        if (selectedAgent === 'hanasand' && activeConversation?.messages.some(message => message.role === 'assistant' && message.pending && message.id!==queued?.answer && !expiredTurn(message, Date.now()))) { setWorkspaceError('A response is pending in this conversation. Refresh before sending another prompt.'); return }
        if (promptImages.length && selectedAgent !== 'hanasand') { setWorkspaceError('Image attachments are currently supported with Hanasand GPT.'); return }
        const prior = latestMessages.at(-1)
        const visibleIds = selectedAgent === 'hanasand' && !promptImages.length ? visibleVmIds(prior, visibleLists.current) : undefined
        submittingRef.current = true
        setBusy(true)
        setWorkspaceError('')
        const controller = new AbortController()
        runControllerRef.current = controller
        let assistant: WorkspaceMessage | undefined
        let conversation: AiConversation | undefined
        let delivery=queued
        let confirmed=false
        function received() {
            if (!delivery || confirmed) return
            acknowledge(delivery)
            confirmed=true
            const id=delivery.id
            setOutbox(items=>items.filter(item=>item.id!==id))
        }
        if (!queued && !voiceCall && selectedAgent==='hanasand') {
            try {
                if(!id) throw new Error('Chat is still loading.')
                delivery=journal(trimmed,id,promptImages)
                setPrompt('')
                setPromptImages([])
            } catch {
                setWorkspaceError('Could not save this message. Free space and try again.')
                submittingRef.current=false
                setBusy(false)
                runControllerRef.current=null
                return
            }
        }
        const userMessageId = delivery?.id || randomUUID()
        const uploadStream = observer.current
        const envelope = { conversationId: id, messageId: userMessageId }
        const announce = (event: ImageNotice) => {
            if (currentAccountScope.current !== accountScope) return
            setImageBatches(previous => updateImageBatches(previous, event))
            uploadStream?.send(event)
        }
        let announced = false
        if (id && promptImages.length) {
            announce({ ...envelope, type: 'image_slots', count: promptImages.length })
            announced = true
        }
        try {
            if (delivery) {
                if (delivery.scope!==workspaceScope || delivery.chat!==selectedConversationRef.current) return
                const complete=aiMessagesRef.current.find(m=>m.id===delivery?.answer && m.role==='assistant' && !m.pending && !m.error && m.content)
                if(complete){received();return}
                promptImages=restoreFiles(delivery.images)
            }
            conversation = await ensureConversation(trimmed)
            if (delivery && conversation.id!==delivery.chat) throw new Error('Return to the original chat to send.')
            if (controller.signal.aborted || currentAccountScope.current !== accountScope) return
            const context = conversationContext(conversation.messages.filter(m=>m.id!==delivery?.id && m.id!==delivery?.answer), portalConversationRef.current === aiPortalHistoryScope(accountScope, conversation.id) ? portalItemsRef.current : [])
            if (selectedAgent === 'chatgpt' && canUseChatGpt) {
                try {
                    const items = await submitChatGptPrompt(settings, conversation.id, trimmed, context, controller.signal)
                    if (!controller.signal.aborted) { updatePortal(items); draft.edit('',[]); setPrompt(''); setPortalError(''); setPortalRevision(value => value + 1) }
                } catch (cause) {
                    if (!controller.signal.aborted) {
                        setPortalUncertain(true)
                        setPortalError(`${cause instanceof Error ? cause.message : 'Could not confirm submission.'} Refresh activity to check this request before sending again.`)
                    }
                }
                return
            }
            if (!announced && promptImages.length) {
                envelope.conversationId = conversation.id
                announce({ ...envelope, type: 'image_slots', count: promptImages.length })
                announced = true
            }
            promptImages.forEach(({ preview }, index) => {
                if (preview) announce({ ...envelope, type: 'image_preview', index, preview })
            })
            const attachments = delivery?.uploaded || await uploadInOrder(promptImages, async (image, index) => {
                if (controller.signal.aborted || currentAccountScope.current !== accountScope) throw new Error('Upload cancelled.')
                if (!image.uri) throw new Error(`Could not prepare ${image.name} for secure upload.`)
                return uploadPrivateChatAttachment(settings, {
                    uri: image.uri,
                    name: image.name || `image-${index + 1}.jpg`,
                    type: image.mimeType,
                    size: image.size || Math.floor(image.dataUrl.length * 0.75),
                }, controller.signal)
            }, ({ id, name, type }, index) => {
                if (!controller.signal.aborted) announce({ ...envelope, type: 'image_ready', index, file: { id, name, type } })
            })
            if (controller.signal.aborted || currentAccountScope.current !== accountScope) return
            if (delivery && !delivery.uploaded) {
                delivery=record({...delivery,uploaded:attachments})
                const saved=delivery
                setOutbox(items=>items.map(item=>item.id===saved.id?saved:item))
            }
            const imageNames = promptImages.map(image => image.name)
            const userMessage: WorkspaceMessage = {
                id: userMessageId, role: 'user', content: trimmed, imageNames,
                ...(attachments.length ? { metadata: { files: attachments } } : {}),
                createdAt: nextAiMessageTimestamp(aiMessagesRef.current),
            }
            assistant = { id: delivery?.answer || randomUUID(), role: 'assistant', content: '', createdAt: userMessage.createdAt + 1, pending: true, modelName: 'Hanasand GPT' }
            const saveToLibrary = attachments.length && /^(?:please )?(?:add|save|upload|legg til|lagre|last opp) (?:these |the |my |disse |de )?(?:images|photos|pictures|them|bildene|bilder|dem) (?:to|in|til|i) (?:my |the )?(?:library|gallery|images|biblioteket|galleriet|bildebiblioteket)(?: mitt)?[.!]?$/i.test(trimmed)
            if (saveToLibrary) {
                // Private CDN images already belong to the owner's library. Avoid a second public upload.
                assistant.content = settings.language === 'nb' ? 'Bildene er lagret i biblioteket ditt.' : settings.language === 'es' ? 'Fotos guardadas en tu biblioteca.' : 'Saved the photos to your library.'
                assistant.pending = false
            }
            if (delivery) {
                await persistAiMessage(settings,conversation.id,userMessage)
                if (controller.signal.aborted || currentAccountScope.current!==accountScope || selectedConversationRef.current!==conversation.id) return
            }
            const rest=aiMessagesRef.current.filter(m=>m.id!==userMessageId && m.id!==assistant!.id)
            void saveMessages([...rest,userMessage,assistant], !delivery || !!saveToLibrary)
            if (!delivery) {setPrompt('');setPromptImages([])}
            if (saveToLibrary) {received();return}
            const assistantId = assistant.id
            localTurn.current = assistantId
            const design = !promptImages.length ? widgetDesign(trimmed, routeItems) : undefined
            const reply = await runHanasandPrompt(settings, conversation.id, trimmed, design ? [] : context, content => {
                if (design) return
                if (!controller.signal.aborted) void saveMessages(aiMessagesRef.current.map(item => item.id === assistantId ? { ...item, metadata: { ...item.metadata, lastProgressAt: Date.now() }, content, pending: true } : item), false)
            }, controller.signal, toolUses => {
                if (controller.signal.aborted) return
                const latest = toolUses?.filter(tool => tool.state === 'running').at(-1)
                const progress = latest?.name
                if (voiceCall && progress && latest?.id === 'selection') call.progress(progress)
                const activities = publicAiToolActivities(toolUses)
                void saveMessages(aiMessagesRef.current.map(item => item.id === assistantId ? { ...item, metadata: { ...item.metadata, lastProgressAt: Date.now() }, toolProgressLabel: progress, toolActivities: activities, pending: true } : item))
            }, onRefreshSession, promptImages.filter(f=>f.dataUrl), assistantId, userMessageId, attachments, design ? { layoutPrompt: design.prompt, received:delivery?received:undefined } : { received:delivery?received:undefined, onRestart: voiceCall ? undefined : setRestarting, visibleVmIds: visibleIds, voiceLanguage, voiceVmName, stream: voiceCall ? uploadStream : undefined })
            if (design && !controller.signal.aborted && currentAccountScope.current === accountScope) reply.message = await design.apply(reply.message)
            if (needsDesktop(reply, promptImages.length)) {
                const stillActive = () => !controller.signal.aborted && currentAccountScope.current === accountScope
                    && selectedConversationRef.current === conversation?.id && !settings.impersonationToken
                reply.message = await desktopFallback(
                    () => fetchDesktopAgentStatus(settings), stillActive,
                    () => runDesktopAgentCommand(settings, `codex_prompt:${encodeURIComponent(trimmed)}`), settings.language === 'nb',
                )
                reply.artifacts = []
            }
            if (!controller.signal.aborted) void saveMessages(aiMessagesRef.current.map(item => item.id === assistantId ? { ...item, content: reply.message, pending: false, durationMs: reply.durationMs, thoughtSummary: reply.thoughtSummary, toolProgressLabel: undefined, toolActivities: publicAiToolActivities(reply.toolUses), fileSummaries: reply.fileSummaries, artifacts: reply.artifacts } : item))
            if (voiceCall && !controller.signal.aborted) return spokenReply(reply, voiceLanguage === 'nb' || voiceLanguage === 'es' ? voiceLanguage : 'en')
            if (controller.signal.aborted || !visibleRef.current || selectedConversationRef.current !== conversation.id) return
            const searches = reply.artifacts?.filter(item => item.type === 'mail_search_results')
            const search = !reply.artifacts?.some(item => item.type === 'mail_message') && searches?.length === 1 ? searches[0].data : undefined
            if (search && search.results.length === 1 && !search.searchTruncated && /^(?:show|open|find|pull up|vis|åpne|finn)\s/i.test(trimmed)) {
                const match = search.results[0]
                onOpenMailMessage?.(match.mailboxUser, match.mailboxId, match.messageId)
                return
            }
            const destination = reply.artifacts?.find(item => item.type === 'app_navigation')
            if (destination && visibleRef.current && !controller.signal.aborted && selectedConversationRef.current === conversation.id) onDestination(destination.data.destination)
        } catch (cause) {
            if ((cause as {duplicate?: boolean})?.duplicate) {setWorkspaceRevision(value=>value+1);return}
            if (delivery && !confirmed) {
                if(currentAccountScope.current===accountScope) {
                    setWorkspaceError('Message queued on this device.')
                    if (selectedConversationRef.current===delivery.chat)
                        void saveMessages(aiMessagesRef.current.filter(m=>m.id!==delivery?.answer),false)
                }
                return
            }
            const content = controller.signal.aborted ? 'The live response connection ended on this device. Refresh the conversation before sending again.' : cause instanceof Error ? cause.message : 'The AI request failed.'
            if (assistant && conversation) {
                const interrupted = !controller.signal.aborted && interruptedReply(cause)
                const failed = { ...assistant, toolProgressLabel: undefined, content: interrupted ? '' : content, pending: false, error: true }
                if (mountedRef.current && selectedConversationRef.current === conversation.id) void saveMessages(aiMessagesRef.current.map(item => item.id === assistant!.id ? failed : item), !interrupted)
                else await persistAiMessage(settings, conversation.id, failed).catch(() => {})
            } else if (!controller.signal.aborted) setWorkspaceError(content)
        } finally {
            if (announced) announce({ ...envelope, type: 'image_slots', count: 0 })
            localTurn.current = ''
            setRestarting(false)
            submittingRef.current = false
            if (mountedRef.current) setBusy(false)
            if (runControllerRef.current === controller) runControllerRef.current = null
        }
    }

    const nextQueued = waiting[0]
    useEffect(()=>{
        if(!nextQueued || busy || !isFocused || background || workspaceError!=='Message queued on this device.')return
        const retry=setTimeout(()=>setWorkspaceError(''),10000)
        return ()=>clearTimeout(retry)
    },[nextQueued,busy,isFocused,background,workspaceError])
    useEffect(() => {
        if (!nextQueued || busy || workspaceLoading || !workspaceCurrent || contextBlocked || readOnly ||
            selectedAgent !== 'hanasand' || call.active || workspaceError) return
        void submitPrompt(true, undefined, undefined, undefined, nextQueued)
    }, [nextQueued, busy, workspaceLoading, workspaceCurrent, contextBlocked, readOnly, promptImages.length, selectedAgent, call.active, workspaceError])

    useEffect(() => {
        if (!handoffPending || !prompt.trim() || busy || workspaceLoading || !workspaceCurrent || contextBlocked) return
        setHandoffPending(false)
        void submitPrompt()
    }, [handoffPending, prompt, busy, workspaceLoading, workspaceCurrent, contextBlocked])

    function handleChatTouch() {
        if (Date.now() - activity.current.at >= 1000 || activity.current.id !== activeConversationId) recordActivity()
        if (promptFocused) Keyboard.dismiss()
    }
    const historyStatus = historyState !== 'ready' && <ChatHistoryStatus compact={!!latestMessages.length || keyboardVisible}
        error={historyState === 'failed' ? historyError : ''} />
    function refreshHistory() {
        if (busy || call.active || submittingRef.current || workspaceLoading) return
        if (membershipStatus === 'error') setMembershipRevision(value => value + 1)
        if (portalHistory.status === 'error') setPortalRevision(value => value + 1)
        if (historyLoadFailed || !historyError) setWorkspaceRevision(value => value + 1)
    }
    const floatHeader = !shortcut && !!latestMessages.length && !workspaceLoading && !workspaceError &&
        !historyLoadFailed && contextReady && !readOnly && !portalError && membershipStatus !== 'error' && portalHistory.status !== 'error'

    return (
        <>
            {held && isFocused && workspaceCurrent && <ChatMessageActions key={held.id} settings={settings} conversation={activeConversationId} message={held}
                capture={() => captureMessage(held)} close={() => hold('')} retry={retryPair(held) ? () => void retryAnswer(held, false) : undefined} />}
            <Screen onTouchEnd={handleChatTouch}
                onFloatingHeaderLayout={floatHeader ? setHeaderHeight : undefined} transparent={shortcut} title={shortcut ? '' : 'Hanasand AI'} subtitle='' scroll={false}
                left={shortcut ? <Pressable accessibilityLabel='Close chat' accessibilityRole='button' onPress={onClose} style={{ padding: 9, backgroundColor: theme.surface, borderRadius: 18 }}><X color={theme.text} size={20} /></Pressable> : undefined}
                showWorkspaceControls={!shortcut} contentStyle={keyboardVisible ? styles.aiScreenKeyboard : styles.aiScreen} right={<View style={{ position: 'relative', flexDirection: 'row', gap: spacing.xs }}>
                    {showTip && tip && <ChatOnboardingTip history={!tip.historySeen} label={historyText(tip.historySeen ? 'New chat' : 'Chat history', settings.language)} onPress={() => setTip(null)} />}
                    <Pressable accessibilityRole='button' accessibilityLabel='Conversation history' onPress={() => { setTip(null); setHistoryVisible(value => !value) }} disabled={call.active || busy || workspaceLoading} style={{ zIndex: 2, ...roundIconStyle(theme.surfaceBorder) }}><Clock3 size={18} color={theme.text} /></Pressable>
                    <Pressable accessibilityRole='button' accessibilityLabel='New chat' onPress={startNewConversation} disabled={call.active || busy || workspaceLoading} style={{ zIndex: 2, ...roundIconStyle(theme.surfaceBorder) }}><Pencil size={18} color={theme.text} /></Pressable>
                </View>}>
                <View {...viewport} style={styles.aiRoot}>
                    {shortcut && <Pressable accessibilityRole='button' accessibilityLabel='Dismiss AI card' onPress={() => { Keyboard.dismiss(); onClose?.() }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />}
                    {showNewChatWelcome && !shortcut && <View pointerEvents='box-none' style={{ position: 'absolute', zIndex: 2, left: spacing.sm, right: spacing.sm, bottom: Math.max(0, (aiRootHeight + promptHeight) / 2) + 14, alignItems: 'center', gap: spacing.sm }}>
                        <Text style={{ color: theme.text, textAlign: 'center', fontSize: 21, fontWeight: '700' }}>{historyText('What can I help you with?', settings.language)}</Text>
                        {suggestions.length > 0 && <View style={{ width: '100%', gap: 6 }}>
                            {suggestions.map((suggestion, index) => <Pressable key={`${index}-${suggestion}`} accessibilityRole='button' onPress={() => {setPrompt(suggestion);draft.edit(suggestion,promptImages)}} style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surface }}>
                                <Text numberOfLines={1} ellipsizeMode='tail' style={{ color: theme.textMuted, textAlign: 'left', fontSize: 12 }}>{suggestion}</Text>
                            </Pressable>)}
                        </View>}
                    </View>}
                    <InlineNotice message={workspaceError} />
                    {!!workspaceError && !busy && <Pressable accessibilityRole='button' disabled={workspaceLoading} onPress={() => {
                        setWorkspaceError('')
                        if (pendingMessageSync.current.size) void syncPendingMessages().catch(() => setWorkspaceError('Could not sync changes.'))
                        else if (activeConversation?.messages.some(message => message.pending)) setWorkspaceRevision(value => value + 1)
                    }}>
                        <Text style={{ color: theme.accentAlt, paddingVertical: 6 }}>{pendingMessageSync.current.size ? 'Retry sync' : waiting.length ? 'Retry' : activeConversation?.messages.some(message => message.pending) ? 'Refresh chat' : 'Dismiss'}</Text>
                    </Pressable>}
                    {(!!latestMessages.length || keyboardVisible) && historyStatus}
                    {readOnly && <Text style={styles.emptyChat}>This shared conversation has reviewer access.</Text>}
                    {canUseChatGpt && (selectedAgent === 'chatgpt' || portalItems.length > 0 || !!portalError) && <>
                        <InlineNotice message={portalError} />
                    </>}

                    <View ref={transcript} collapsable={false} style={[styles.chatScroll, held ? { backgroundColor: theme.background } : null]} onLayout={({ nativeEvent: { layout } }) => {
                        const scale = Math.min(350 / layout.width, 720 / layout.height)
                        captureSize.current = { width: Math.round(layout.width * scale), height: Math.round(layout.height * scale) }
                    }}>
                        <GestureDetector gesture={historySwipe}>
                            <FlatList ref={listRef}
                                key={activeConversationId}
                                style={styles.chatScroll}
                                // The list is inverted, so bottom padding clears the header above the oldest turn.
                                contentContainerStyle={[styles.chatContent, floatHeader && { paddingBottom: headerHeight + 6 }]}
                                data={latestMessages.slice().reverse()}
                                inverted={latestMessages.length > 0}
                                refreshing={false}
                                onRefresh={!latestMessages.length ? refreshHistory : undefined}
                                onScrollEndDrag={event => {
                                    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent
                                    if (latestMessages.length && contentOffset.y > Math.max(0, contentSize.height - layoutMeasurement.height) + 70) refreshHistory()
                                }}
                                showsVerticalScrollIndicator={false}
                                onScroll={event => reportBottomBarScroll?.(event.nativeEvent.contentOffset.y, true)}
                                scrollEventThrottle={100}
                                initialNumToRender={18}
                                maxToRenderPerBatch={12}
                                windowSize={7}
                                keyboardShouldPersistTaps='handled'
                                keyExtractor={message => message.id}
                                renderItem={({ item: message }) => (
                                    <View>
                                        <View
                                            style={[
                                                styles.chatBubble,
                                                message.role === 'user' ? styles.userBubble : styles.assistantBubble,
                                                message.error && styles.errorBubble,
                                            ]}
                                        >
                                            <Pressable accessibilityRole='button' onLongPress={() => { Keyboard.dismiss(); hold(message.id) }}
                                                onPress={() => { Keyboard.dismiss(); hold(message.id) }} hitSlop={4}>
                                                <Text style={styles.chatRole}>{aiMessageLabel(message)}</Text>
                                            </Pressable>
                                            {message.interrupted ? recovering && lastReply?.id === message.id
                                                ? <ThinkingIndicator />
                                                : <Pressable accessibilityRole='button' disabled={!retryPair(message)} onPress={() => void retryAnswer(message, false)}>
                                                    <Text style={styles.detailText}>{settings.language === 'nb' ? 'Prøv igjen' : settings.language === 'es' ? 'Reintentar' : 'Retry'}</Text>
                                                </Pressable> : message.pending && (!message.content.trim() || !!message.toolProgressLabel)
                                                ? <ThinkingIndicator label={message.toolProgressLabel || undefined} />
                                                : message.role === 'assistant' ? <AgentMessage message={message} nb={settings.language === 'nb'} />
                                                    : message.content.trim() ? <MarkdownView chat source={message.content} fontSize={13} compact /> : null}
                                            {browsers.filter(row => row.assistantMessageId === message.id && row.conversationId === activeConversationId).map(row =>
                                                <LiveBrowser key={row.toolId + ':' + row.browser.id} row={row} theme={theme} norwegian={settings.language === 'nb'} send={event => observer.current?.input(event)} />)}
                                            {message.role === 'user' && <ChatPhotos settings={settings} message={message} />}
                                            {message.role === 'assistant' && !!message.artifacts?.length && message.artifacts.map((artifact, index) => <AiArtifactCard settings={settings} onDestination={onDestination} key={`${message.id}-artifact-${index}`} artifact={artifact} theme={theme} onOpenMessage={onOpenMailMessage} />)}
                                            {message.role === 'assistant' && !!message.durationMs && (
                                                <Text style={styles.detailText}>Worked for {formatDuration(message.durationMs)}</Text>
                                            )}
                                            {message.role === 'assistant' && !message.pending && !!message.toolActivities?.some(tool => tool.targets?.length) && (
                                                <View style={styles.detailBox}>
                                                    {message.toolActivities.map((tool, index) => (
                                                        tool.targets?.length ? <AiInfrastructureCard onRows={rows => visibleLists.current.set(message.id + ':' + (tool.id || ''), rows)} key={tool.id || `result-${index}`} targets={tool.targets} theme={theme} onOpen={onOpenVirtualMachines} settings={settings} readOnly={readOnly} /> : null
                                                    ))}
                                                </View>
                                            )}
                                            {message.role === 'assistant' && !!message.fileSummaries?.length && (
                                                <View style={styles.detailBox}>
                                                    <Text style={styles.detailLabel}>Files</Text>
                                                    {message.fileSummaries.map((file, index) => (
                                                        <Text key={`${file.path}-${index}`} style={styles.detailText}>
                                                            {file.path}{typeof file.additions === 'number' || typeof file.deletions === 'number'
                                                                ? ` +${file.additions || 0} -${file.deletions || 0}`
                                                                : ''}{file.summary ? `: ${file.summary}` : ''}
                                                        </Text>
                                                    ))}
                                                </View>
                                            )}
                                        </View>
                                        {!message.pending && <View style={{ flexDirection: message.role === 'user' ? 'row-reverse' : 'row' }}>
                                            <MessageTextControls content={message.content} actions={() => { Keyboard.dismiss(); hold(message.id) }} />
                                            <Pressable accessible={false} onLongPress={holdForNewChat} style={{ flex: 1 }} />
                                        </View>}
                                    </View>
                                )}
                                ListHeaderComponentStyle={{ flexGrow: 1 }}
                                ListHeaderComponent={<Pressable accessible={false} onLongPress={holdForNewChat} style={{ flex: 1 }} />}
                            />
                        </GestureDetector>
                        {!latestMessages.length && !keyboardVisible && historyStatus}
                    </View>

                    {(promptFocused || modelMenuOpen) && (canUseChatGpt || selectedAgent === 'chatgpt') && <View style={{ position: 'relative', alignSelf: 'flex-start' }}>
                        {modelMenuOpen && <View style={{ position: 'absolute', left: 0, bottom: 42, zIndex: 20, minWidth: 160, padding: 5, borderRadius: 14, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surface }}>
                            {([['hanasand', 'Hanasand GPT'], ['chatgpt', 'ChatGPT']] as const).map(([agent, label]) => <Pressable key={agent} accessibilityRole='button' accessibilityState={{ selected: selectedAgent === agent, disabled: agent === 'chatgpt' && !canUseChatGpt }} disabled={busy || agent === 'chatgpt' && !canUseChatGpt} onPress={() => { setSelectedAgent(agent); setModelMenuOpen(false) }} style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, opacity: agent === 'chatgpt' && !canUseChatGpt ? 0.45 : 1 }}><Text style={{ color: selectedAgent === agent ? theme.accent : theme.text, fontWeight: '600' }}>{label}</Text></Pressable>)}
                        </View>}
                        <Pressable accessibilityRole='button' accessibilityLabel='Choose AI model' accessibilityState={{ expanded: modelMenuOpen }} disabled={busy || call.active} onPress={() => setModelMenuOpen(value => !value)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 5 }}>
                            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>{selectedAgent === 'chatgpt' ? 'ChatGPT' : 'Hanasand GPT'}</Text><ChevronDown size={14} color={theme.textMuted} />
                        </Pressable>
                    </View>}
                    <Animated.View onTouchEnd={event => event.stopPropagation()} style={{ transform: [{ translateY: promptOffset }] }}>
                        {!!routes.length && <View style={{ backgroundColor: theme.surface, borderRadius: 16, padding: 6, marginBottom: 6 }}>
                            {routes.map(({ item }) => <Pressable key={item.path} accessibilityRole='button' onPress={() => selectRoute(item)} style={{ padding: 9, flexDirection: 'row', gap: 8 }}>
                                <Text numberOfLines={1} style={{ color: theme.text, flex: 1 }}>{item.label}</Text>
                                <Text numberOfLines={1} style={{ color: theme.textMuted, maxWidth: '50%' }}>{item.path}</Text>
                            </Pressable>)}
                            <Pressable accessibilityRole='button' onPress={() => void submitPrompt(true)} style={{ padding: 9 }}>
                                <Text style={{ color: theme.accentAlt }}>{settings.language === 'nb' ? 'Spør KI' : settings.language === 'es' ? 'Preguntar a la IA' : 'Ask AI'}</Text>
                            </Pressable>
                        </View>}
                        {!!promptImages.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 6 }}>
                            {promptImages.map((image, index) => <Pressable key={`${image.name}-${index}`} accessibilityRole='button' accessibilityLabel={`Remove ${image.name}`} onPress={() => editImages(promptImages.filter((_, itemIndex) => itemIndex !== index))} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 210, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surface }}>
                                <Text numberOfLines={1} style={{ color: theme.textMuted, fontSize: 11, flexShrink: 1 }}>{image.name}</Text><X size={13} color={theme.textMuted} />
                            </Pressable>)}
                        </ScrollView>}
                        {!!draft.warning && <Text style={{color:theme.textMuted,fontSize:12}}>{draft.warning}</Text>}
                        {(restarting || waiting.length > 0) && <Text accessibilityLiveRegion='polite' style={{color: theme.textMuted, fontSize: 13}}>
                            {[restarting && 'Restarting…', waiting.length > 0 && waiting.length + ' queued'].filter(Boolean).join(' · ')}
                        </Text>}
                        <View onLayout={event => setPromptHeight(event.nativeEvent.layout.height)} style={[styles.promptShell, keyboardVisible && { marginBottom: keyboardHeight }]}>
                            <Pressable accessibilityRole='button' accessibilityLabel='Attach images or files' accessibilityState={{ disabled: call.active || busy || selectedAgent !== 'hanasand' }} disabled={call.active || busy || selectedAgent !== 'hanasand'} onPress={()=>Alert.alert('Attach',undefined,[
                                {text:'Photos',onPress:()=>void pickPromptImages().catch(()=>setWorkspaceError('Could not save photos.'))},
                                {text:'Files',onPress:()=>void pickFiles().catch(()=>setWorkspaceError('Could not save files.'))},
                                {text:'Cancel',style:'cancel'}])} style={{ padding: 4, opacity: selectedAgent === 'hanasand' ? 1 : 0.45 }}>
                                <ImagePlus color={theme.textMuted} size={17} strokeWidth={2} />
                            </Pressable>
                            <Sparkles color={theme.textMuted} size={15} strokeWidth={2.1} />
                            <ChatDraftInput attachmentCount={promptImages.length} maxHeight={maxDraftHeight} color={theme.text}
                                editable={!call.active}
                                voiceInput={!call.active}
                                value={call.label || prompt}
                                onChangeText={text=>{setPrompt(text);draft.edit(text,promptImages)}}
                                placeholder={shortcut ? (settings.language === 'nb' ? 'Hva vil du gjøre?' : settings.language === 'es' ? '¿Qué te gustaría hacer?' : 'What would you like to do?') : selectedAgent === 'chatgpt' ? 'Ask ChatGPT…' : 'Ask Hanasand GPT…'}
                                placeholderTextColor={theme.textSoft}
                                onFocus={() => setPromptFocused(true)}
                                onBlur={() => { setPromptFocused(false); setModelMenuOpen(false) }}
                                onSubmitEditing={() => void submitPrompt()}
                            />
                            {call.available && (call.active || (selectedAgent === 'hanasand' && !prompt && !promptImages.length && !dictating)) && <Pressable
                                accessibilityRole='button' accessibilityLabel={call.active ? 'End call' : 'Call Hanasand AI'}
                                disabled={!call.active && (busy || workspaceLoading || readOnly || contextBlocked)}
                                hitSlop={5} onPress={() => { setModelMenuOpen(false); void call.toggle() }}
                                style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: call.active ? theme.danger : 'transparent' }}>
                                {call.active ? <PhoneOff size={16} color='#fff' /> : <Phone size={17} color={theme.textMuted} />}
                            </Pressable>}
                            {prompt.trim() || promptImages.length ? (
                                <Pressable
                                    disabled={(busy && !canQueue) || workspaceLoading || readOnly || contextBlocked}
                                    accessibilityRole='button'
                                    accessibilityLabel='Send prompt'
                                    accessibilityState={{ disabled: (busy && !canQueue) || workspaceLoading || readOnly || contextBlocked }}
                                    onPress={() => void submitPrompt()}
                                    style={({ pressed }) => [styles.promptArrowButton, busy && !canQueue && styles.disabled, pressed && !busy && styles.pressed]}
                                >
                                    {busy && !canQueue ? <ActivityIndicator color={theme.background} size='small' /> : <ArrowUp color={theme.background} size={14} strokeWidth={2.7} />}
                                </Pressable>
                            ) : null}
                        </View>
                    </Animated.View>
                </View>
            </Screen>
            <Modal visible={historyVisible} animationType='slide' presentationStyle='fullScreen' onRequestClose={() => setHistoryVisible(false)}>
                <View style={{ flex: 1, backgroundColor: theme.background, paddingLeft: insets.left + spacing.md,
                    paddingRight: insets.right + spacing.md, paddingTop: Math.max(safeAreaTopInset(insets.top, Platform.OS), insets.top + spacing.xs),
                    paddingBottom: Math.max(insets.bottom, spacing.md) }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md }}>
                        <Text style={{ color: theme.text, fontSize: 22, fontWeight: '700', flexShrink: 1, marginRight: spacing.sm }}>{historyText('Conversation history', settings.language)}</Text>
                        <Pressable accessibilityRole='button' accessibilityLabel={historyText('Close', settings.language)} onPress={() => { setHistoryVisible(false); setHistoryActionsFor(null) }} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface }}><X size={20} color={theme.text} /></Pressable>
                    </View>
                    <View style={{ flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md }}>
                        {([false, true] as const).map(archived => <Pressable key={String(archived)} accessibilityRole='button' accessibilityState={{ selected: historyShowArchived === archived }} onPress={() => { setHistoryShowArchived(archived); setHistoryActionsFor(null) }} style={{ minHeight: 38, paddingHorizontal: spacing.md, justifyContent: 'center', borderRadius: 20, backgroundColor: historyShowArchived === archived ? theme.surfaceStrong : theme.backgroundRaised, borderWidth: 1, borderColor: theme.surfaceBorder }}><Text style={{ color: historyShowArchived === archived ? theme.accent : theme.text, fontWeight: '600' }}>{historyText(archived ? 'Archived' : 'Open', settings.language)}</Text></Pressable>)}
                    </View>
                    <ScrollView contentContainerStyle={{ gap: spacing.xs, paddingBottom: 24 }}>
                        {historyConversations.map(conversation => {
                            const pinned = Boolean(conversation.workspaceMeta?.sidebarPinnedAt)
                            const unread = Boolean(conversation.workspaceMeta?.sidebarUnreadAt)
                            const active = conversation.id === activeConversationId
                            return <View key={conversation.id} style={{ borderRadius: 16, borderWidth: 1, borderColor: active ? theme.accent : theme.surfaceBorder, backgroundColor: active ? theme.surfaceStrong : theme.surface, padding: spacing.sm }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                                    <Pressable accessibilityRole='button' accessibilityState={{ selected: active }} disabled={busy || workspaceLoading} onPress={() => { selectConversation(conversation.id); recordActivity(conversation.id) }} style={{ flex: 1, minWidth: 0, paddingVertical: 7, paddingHorizontal: 5, alignItems: 'flex-start' }}>
                                        <Text numberOfLines={2} style={{ color: active ? theme.text : theme.text, textAlign: 'left', fontSize: 15, fontWeight: active || unread ? '700' : '500' }}>{conversation.title}</Text>
                                        <Text style={{ color: theme.textMuted, textAlign: 'left', fontSize: 11, marginTop: 3 }}>{pinned ? `${historyText('Pinned', settings.language)} · ` : ''}{new Date(conversation.updatedAt).toLocaleDateString()}</Text>
                                    </Pressable>
                                    <Pressable accessibilityRole='button' accessibilityLabel={historyText(pinned ? 'Unpin' : 'Pin', settings.language)} onPress={() => void toggleConversationPin(conversation)} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: theme.backgroundRaised }}><Pin size={17} color={pinned ? theme.accent : theme.textMuted} /></Pressable>
                                    <Pressable accessibilityRole='button' accessibilityLabel={historyText(historyShowArchived ? 'Restore' : 'Archive', settings.language)} onPress={() => void toggleConversationArchive(conversation)} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: theme.backgroundRaised }}>{historyShowArchived ? <ArchiveRestore size={17} color={theme.textMuted} /> : <Archive size={17} color={theme.textMuted} />}</Pressable>
                                    <Pressable accessibilityRole='button' accessibilityLabel={historyText('More actions', settings.language)} accessibilityState={{ expanded: historyActionsFor === conversation.id }} onPress={() => setHistoryActionsFor(current => current === conversation.id ? null : conversation.id)} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: theme.backgroundRaised }}><Ellipsis size={18} color={theme.textMuted} /></Pressable>
                                </View>
                                {historyActionsFor === conversation.id && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, borderTopWidth: 1, borderTopColor: theme.surfaceBorderSoft, marginTop: spacing.xs, paddingTop: spacing.xs }}>
                                    <HistoryAction label={historyText('Rename', settings.language)} icon={<Pencil size={15} color={theme.text} />} onPress={() => beginRenameConversation(conversation)} theme={theme} />
                                    <HistoryAction label={historyText(unread ? 'Mark as read' : 'Mark as unread', settings.language)} icon={unread ? <Eye size={15} color={theme.text} /> : <EyeOff size={15} color={theme.text} />} onPress={() => void toggleConversationUnread(conversation)} theme={theme} />
                                    <HistoryAction label={historyText('Delete', settings.language)} icon={<Trash2 size={15} color={theme.danger} />} onPress={() => confirmDeleteConversation(conversation)} theme={theme} danger />
                                </View>}
                            </View>
                        })}
                        {!historyConversations.length && <Text style={{ color: theme.textMuted, paddingVertical: spacing.md, textAlign: 'left' }}>{historyText(historyShowArchived ? 'No archived conversations.' : 'No conversations yet.', settings.language)}</Text>}
                    </ScrollView>
                </View>
            </Modal>
            <Modal visible={renameConversationId !== null} transparent animationType='fade' onRequestClose={() => setRenameConversationId(null)}>
                <View style={{ flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: 'rgba(0,0,0,0.62)' }}>
                    <View style={{ gap: spacing.md, padding: spacing.lg, borderRadius: 22, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surface }}>
                        <Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>{historyText('Rename conversation', settings.language)}</Text>
                        <TextInput value={renameDraft} onChangeText={setRenameDraft} autoFocus placeholder={historyText('Conversation name', settings.language)} placeholderTextColor={theme.textSoft} returnKeyType='done' onSubmitEditing={() => void confirmRenameConversation()} style={{ minHeight: 48, borderWidth: 1, borderColor: theme.surfaceBorderSoft, borderRadius: 14, paddingHorizontal: 14, color: theme.text, backgroundColor: theme.backgroundRaised }} />
                        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.xs }}>
                            <HistoryAction label={historyText('Cancel', settings.language)} icon={<X size={15} color={theme.text} />} onPress={() => setRenameConversationId(null)} theme={theme} />
                            <HistoryAction label={historyText('Save', settings.language)} icon={<Check size={15} color={theme.accent} />} onPress={() => void confirmRenameConversation()} theme={theme} />
                        </View>
                    </View>
                </View>
            </Modal>
        </>
    )
}

function HistoryAction({ label, icon, onPress, theme, danger = false }: { label: string; icon: React.ReactNode; onPress: () => void; theme: ThemePalette; danger?: boolean }) {
    return <Pressable accessibilityRole='button' onPress={onPress} style={{ minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 18, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised }}>
        {icon}<Text style={{ color: danger ? theme.danger : theme.text, fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </Pressable>
}

function createStyles(theme: ThemePalette) {
    return StyleSheet.create({
        aiScreen: { flex: 1, paddingBottom: 16, gap: 0 },
        aiScreenKeyboard: { flex: 1, paddingBottom: spacing.sm, gap: 0 },
        aiRoot: { flex: 1, gap: 8 },
        macWindow: {
            minHeight: 44,
            borderRadius: 22,
            borderWidth: 1,
            borderColor: theme.surfaceBorderSoft,
            backgroundColor: `${theme.backgroundRaised}cc`,
            overflow: 'hidden',
        },
        macPreview: { width: '100%', height: 118 },
        macPlaceholder: {
            minHeight: 44,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 14,
            paddingVertical: 10,
        },
        conversationTitle: { color: theme.textMuted, fontSize: 12, lineHeight: 16 },
        macStatusText: { flex: 1, flexShrink: 1, minWidth: 0, color: theme.textMuted, fontSize: 12, lineHeight: 16 },
        promptShell: {
            width: '100%',
            minHeight: 46,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: theme.surfaceBorderSoft,
            backgroundColor: `${theme.backgroundRaised}ee`,
            paddingHorizontal: 12,
        },
        promptArrowButton: {
            width: 30,
            height: 30,
            borderRadius: 15,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: theme.text,
            borderWidth: 1,
            borderColor: theme.text,
        },
        disabled: { opacity: 0.55 },
        infraDot: { width: 9, height: 9, borderRadius: 9 },
        infraDotLive: { backgroundColor: theme.success },
        infraDotIdle: { backgroundColor: theme.textMuted },
        permissionLine: {
            minHeight: 32,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: theme.surfaceBorderSoft,
            backgroundColor: theme.surfaceStrong,
            paddingHorizontal: 12,
        },
        permissionText: { flex: 1, color: theme.textMuted, fontSize: 11, fontWeight: '500' },
        remoteButtonRow: {
            flexDirection: 'row',
            gap: 8,
        },
        remoteButton: {
            minHeight: 32,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: theme.surfaceBorderSoft,
            backgroundColor: `${theme.backgroundRaised}a8`,
            paddingHorizontal: 14,
            alignItems: 'center',
            justifyContent: 'center',
        },
        remoteButtonText: { color: theme.text, fontSize: 12, fontWeight: '600' },
        remoteButtonActive: { borderColor: theme.surfaceBorderSoft, backgroundColor: theme.surfaceStrong },
        remoteKeyboardPanel: {
            borderRadius: 16,
            borderWidth: 1,
            borderColor: theme.surfaceBorderSoft,
            backgroundColor: `${theme.backgroundRaised}a8`,
            padding: 8,
        },
        remoteKeyboardPanelHeader: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
        },
        remoteKeyboardTitle: {
            color: theme.textMuted,
            fontSize: 10,
            fontWeight: '600',
            textTransform: 'uppercase',
            letterSpacing: 1,
        },
        remoteMiniButton: {
            minHeight: 28,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: theme.surfaceBorderSoft,
            paddingHorizontal: spacing.sm,
            alignItems: 'center',
            justifyContent: 'center',
        },
        remoteMiniButtonText: { color: theme.textMuted, fontSize: 11, fontWeight: '600' },
        remoteKeyboardBar: {
            flexDirection: 'row',
            gap: 8,
            alignItems: 'center',
            marginTop: 8,
        },
        remoteKeyboardInput: {
            flex: 1,
            minHeight: 34,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: theme.surfaceBorderSoft,
            backgroundColor: theme.backgroundRaised,
            color: theme.text,
            paddingHorizontal: 12,
            fontSize: 12,
            fontWeight: '400',
        },
        remoteKeyButton: {
            minHeight: 34,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: theme.surfaceBorderSoft,
            backgroundColor: theme.backgroundRaised,
            paddingHorizontal: 12,
            alignItems: 'center',
            justifyContent: 'center',
        },
        chatScroll: { flex: 1 },
        chatContent: { flexGrow: 1, justifyContent: 'flex-end', gap: 10, paddingVertical: 6 },
        chatBubble: {
            gap: 4,
            maxWidth: '94%',
        },
        userBubble: {
            alignSelf: 'flex-end',
            borderRadius: 15,
            borderWidth: 1,
            backgroundColor: theme.surfaceStrong,
            borderColor: theme.surfaceBorderSoft,
            paddingHorizontal: 12,
            paddingVertical: 9,
        },
        assistantBubble: {
            alignSelf: 'stretch', width: '100%', maxWidth: '100%',
            backgroundColor: 'transparent',
            borderColor: 'transparent',
        },
        errorBubble: {
            borderRadius: 15,
            borderWidth: 1,
            borderColor: theme.surfaceBorderSoft,
            backgroundColor: theme.surfaceStrong,
            paddingHorizontal: 12,
            paddingVertical: 9,
        },
        chatRole: {
            color: theme.textSoft,
            fontSize: 9,
            fontWeight: '500',
            textTransform: 'uppercase',
            letterSpacing: 1.2,
        },
        detailBox: {
            gap: 4,
            marginTop: 6,
            paddingTop: 2,
        },
        detailLabel: {
            color: theme.textSoft,
            fontSize: 9,
            fontWeight: '600',
            textTransform: 'uppercase',
            letterSpacing: 1.2,
        },
        detailText: { color: theme.textMuted, fontSize: 11, lineHeight: 16 },
        emptyChat: { color: theme.textMuted, fontSize: 13, lineHeight: 18, marginTop: 8 },
        pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
    })
}
