import { ReadRetry } from '../components/ReadRetry'
import { refreshPages } from '../lib/refresh-pages'
import { MailAttachmentIcon } from '../components/MailAttachmentIcon'
import { attachmentKind } from '../lib/mail-attachment-kind'
import { openBrowserAsync } from 'expo-web-browser'
import { DrivePreview } from '../components/DrivePreview'
import { linkedDriveImages, pruneDriveContainers, removeDriveImageAnchors } from '../lib/mail-drive'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigation, useRoute, type NavigationProp, type RouteProp } from '@react-navigation/native'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { type NativeScrollEvent, type NativeSyntheticEvent, ActivityIndicator, ActionSheetIOS, Alert, BackHandler, Image, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { IconAction } from '../components/CompactControls'
import { Archive, ArrowDownToLine, ArrowLeft, ArrowRight, Bell, Check, ChevronDown, CircleHelp, Ellipsis, Flag, Forward, FolderInput, Languages, LockKeyhole, Mail, MailOpen, MoreHorizontal, Paperclip, Printer, Search, SquarePen, ShieldAlert, Smile, Star, Sun, Tag, Trash2, VolumeX, X } from 'lucide-react-native'
import * as Sharing from 'expo-sharing'
import * as MediaLibrary from 'expo-media-library'
import * as Print from 'expo-print'
import { File, Paths } from 'expo-file-system'
import { WebView } from 'react-native-webview'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { AppSettings, RootTabParamList } from '../types'
import { addMailFolder, addMailReminder, canSendMail, completeMailReminder, createMailComposer, editMailComposer, hasMailDraftContent, loadMailReminders, loadMailReactions, pickMailAttachments, loadMail, loadMailPage, saveMailAttachment, searchMail, sendMail, sendMailReaction, translateMailMessage, updateMail, type MailAction, type MailAttachment, type MailDraft, type MailMessage, type MailOverview, type MailReactionSummary, type MailReminder, type MailScope } from '../lib/mail-api'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { spacing, type ThemePalette } from '../theme/tokens'
import { useAppTheme } from '../theme/context'
import { useVisibleSignal } from '../hooks/useVisibleRequests'
import { loadPersistedMailList, savePersistedMailList } from '../lib/storage'

const recipients = (items: MailMessage['from']) => items.map(item => item.name ? `${item.name} <${item.email}>` : item.email).join(', ')
const errorMessage = (cause: unknown) => {
    if (!(cause instanceof Error)) return 'Unable to complete this request.'
    if (/socket connection was closed unexpectedly|backend service is unavailable|network request failed|fetch failed/i.test(cause.message)) {
        return 'Mail service is temporarily unavailable. Please try again shortly.'
    }
    return cause.message
}
const senderName = (message: MailMessage) => message.from[0]?.name || message.from[0]?.email || 'Unknown sender'
const senderInitial = (message: MailMessage) => senderName(message).trim().charAt(0).toUpperCase() || '?'
const MAIL_CACHE_SIZE = 50
type MailListSnapshot = { overview: MailOverview | null; messages: MailMessage[]; cursor: string | null }
const mailListCache = new Map<string, MailListSnapshot>()
function mailListCacheKey(settings: AppSettings, scope: MailScope, search: string) {
    return JSON.stringify([settings.apiBaseUrl, settings.selectedOrganizationId || '', settings.userId, settings.impersonatingUserId || '', scope.mailboxUser || '', scope.mailboxId || '', search])
}
function saveMailListCache(key: string, snapshot: MailListSnapshot) {
    mailListCache.delete(key)
    mailListCache.set(key, snapshot)
    while (mailListCache.size > 20) mailListCache.delete(mailListCache.keys().next().value as string)
}
const mailExcerpt = (value: string) => value
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/(?:^|\s)(?:body|html|[.#][A-Za-z_-][\w-]*)\s*\{[^}]*(?:\}|$)/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, String.fromCharCode(39))
    .replace(/\s+/g, ' ')
    .trim()

function safeMailHtml(value: string, textColor: string, autoFit: boolean) {
    const body = removeDriveImageAnchors(value)
        .replace(/<(script|iframe|object|embed|form|input|button|video|audio)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/<(script|iframe|object|embed|form|input|button|video|audio)\b[^>]*\/?\s*>/gi, '')
        .replace(/<img\b[^>]*>/gi, '')
        .replace(/<link\b[^>]*>/gi, '')
        .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/(href|src|action)\s*=\s*(["'])\s*(?:javascript|data|file):[\s\S]*?\2/gi, '')
        .replace(/url\s*\([^)]*\)|@import[^;]+;?/gi, 'none')
    return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=2"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:;"><style>html,body{margin:0;padding:0;background:transparent;color:${textColor};font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:${autoFit ? '15px' : '16px'};line-height:1.5;overflow-wrap:anywhere}img{display:none}a{color:inherit;text-decoration:underline}</style></head><body>${body}<script>${pruneDriveContainers}const report=()=>window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(String(Math.ceil(document.body.getBoundingClientRect().height)));report();new ResizeObserver(report).observe(document.body);</script></body></html>`
}

type LinkedMailImage = { key: string; name: string; uri: string }
type MailPreviewImage = LinkedMailImage & { attachment?: MailAttachment }

function estimateMailHtmlHeight(value: string) {
    const visibleText = mailExcerpt(removeDriveImageAnchors(value))
    return Math.max(90, Math.min(1500, Math.ceil(visibleText.length / 43) * 23 + 24))
}

function formatMailDate(value: string) {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return ''
    const now = new Date()
    const sameDay = date.toDateString() === now.toDateString()
    const yesterday = new Date(now)
    yesterday.setDate(now.getDate() - 1)
    if (sameDay) return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
    return date.getFullYear() === now.getFullYear()
        ? date.toLocaleDateString([], { month: 'short', day: 'numeric' })
        : date.toLocaleDateString([], { month: 'short', day: 'numeric', year: '2-digit' })
}

export function MailScreen({ settings }: { settings: AppSettings }) {
    const navigation = useNavigation<NavigationProp<RootTabParamList>>()
    const route = useRoute<RouteProp<RootTabParamList, 'Mail'>>()
    const theme = useAppTheme()
    const styles = useMemo(() => createStyles(theme), [theme])
    const initialSnapshot = mailListCache.get(mailListCacheKey(settings, {}, ''))
    const [overview, setOverview] = useState<MailOverview | null>(initialSnapshot?.overview || null)
    const [scope, setScope] = useState<MailScope>({})
    const [messages, setMessages] = useState<MailMessage[]>(initialSnapshot?.messages || [])
    const [cursor, setCursor] = useState<string | null>(initialSnapshot?.cursor || null)
    const [selectedMessage, setSelectedMessage] = useState<MailMessage | null>(null)
    const [view, setView] = useState<'list' | 'message' | 'compose' | 'reminders'>('list')
    const [loading, setLoading] = useState(!initialSnapshot)
    const [busy, setBusy] = useState(false)
    const [pullRefreshing, setPullRefreshing] = useState(false)
    const [error, setError] = useState('')
    const [query, setQuery] = useState('')
    const [searchOpen, setSearchOpen] = useState(false)
    const [activeQuery, setActiveQuery] = useState('')
    const [folderName, setFolderName] = useState('')
    const [showAccounts, setShowAccounts] = useState(false)
    const [showFolders, setShowFolders] = useState(false)
    const [moving, setMoving] = useState(false)
    const [moreOpen, setMoreOpen] = useState(false)
    const [senderDetailsOpen, setSenderDetailsOpen] = useState(false)
    const [encryptionHelpOpen, setEncryptionHelpOpen] = useState(false)
    const [translationInfoOpen, setTranslationInfoOpen] = useState(false)
    const [translationOpen, setTranslationOpen] = useState(true)
    const [attachmentsCollapsed, setAttachmentsCollapsed] = useState(false)
    const [attachmentPreviews, setAttachmentPreviews] = useState<Record<string, string>>({})
    const [previewAttachment, setPreviewAttachment] = useState<MailPreviewImage | null>(null)
    const [messageBodyHeight, setMessageBodyHeight] = useState(280)
    const [attachmentSelection, setAttachmentSelection] = useState<string[]>([])
    const [selectingAttachments, setSelectingAttachments] = useState(false)
    const [quickReactionsOpen, setQuickReactionsOpen] = useState(false)
    const [lightMessage, setLightMessage] = useState(false)
    const [autoFit, setAutoFit] = useState(true)
    const [translatedBody, setTranslatedBody] = useState('')
    const [translationLoading, setTranslationLoading] = useState(false)
    const [labelPanelOpen, setLabelPanelOpen] = useState(false)
    const [labelName, setLabelName] = useState('')
    const [senderMoreOpen, setSenderMoreOpen] = useState(false)
    const [reminders, setReminders] = useState<MailReminder[]>([])
    const [reactions, setReactions] = useState<MailReactionSummary>()
    const [composer, setComposer] = useState(() => createMailComposer(''))
    const { draft, idempotencyKey: draftKey } = composer
    const [preparingAttachments, setPreparingAttachments] = useState(false)
    const sequence = useRef(0)
    const pagedList = useRef<string | null>(null)
    const pendingList = useRef<number | null>(null)
    const [paging, setPaging] = useState(false)
    const [pageError, setPageError] = useState(false)
    const autoOpenedSearch = useRef('')
    const busyRef = useRef(false)
    const authenticated = Boolean(settings.authToken && settings.userId)
    const imageAttachments = useMemo(() => selectedMessage?.attachments.filter(item => item.type.toLowerCase().startsWith('image/') || /\.(png|jpe?g|gif|webp|heic|avif)$/i.test(item.name)) || [], [selectedMessage])
    const [driveStatus, setDriveStatus] = useState<Record<string, string>>({})
    const linkedImages = useMemo(() => selectedMessage ? linkedDriveImages(selectedMessage) : [], [selectedMessage])
    const previewImages = useMemo<MailPreviewImage[]>(() => [
        ...imageAttachments.map(item => ({ key: `attachment:${item.blobId}`, name: item.name, uri: '', attachment: item })),
        ...linkedImages,
    ], [imageAttachments, linkedImages])
    const trayKind = attachmentKind(selectedMessage?.attachments ?? [], linkedImages.length > 0)
    useEffect(() => { setAttachmentsCollapsed(false) }, [selectedMessage?.id])
    const activeDriveImage = linkedImages.find(item => item.key === previewAttachment?.key)
    const previewIndex = previewAttachment ? previewImages.findIndex(item => item.key === previewAttachment.key) : -1
    const previewPanResponder = useMemo(() => PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 35 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderRelease: (_, gesture) => {
            if (previewImages.length < 2) return
            const currentIndex = previewImages.findIndex(item => item.key === previewAttachment?.key)
            const nextIndex = gesture.dx < 0 ? Math.min(currentIndex + 1, previewImages.length - 1) : Math.max(currentIndex - 1, 0)
            if (nextIndex !== currentIndex) setPreviewAttachment(previewImages[nextIndex])
        },
    }), [previewImages, previewAttachment?.key])

    const autoOpenedMessage = useRef('')
    useEffect(() => {
        autoOpenedMessage.current = ''
        sequence.current += 1
        const cached = mailListCache.get(mailListCacheKey(settings, {}, ''))
        setScope({})
        setOverview(cached?.overview || null)
        setMessages(cached?.messages || [])
        setCursor(cached?.cursor || null)
        setLoading(!cached)
        setError('')
        setSelectedMessage(null)
        setPreviewAttachment(null)
        setMessageBodyHeight(280)
        setTranslatedBody('')
        setMoreOpen(false)
        setAttachmentSelection([])
        setSelectingAttachments(false)
        setView('list')
        setComposer(createMailComposer(''))
        setQuery('')
        setActiveQuery('')
        setShowAccounts(false)
    }, [settings.userId, settings.impersonationToken])

    useEffect(() => {
        const requestedQuery = route.params?.quickSearch?.trim()
        if (!requestedQuery || !overview) return
        const nextScope = { mailboxUser: overview.mailboxUser, mailboxId: overview.selectedMailboxId || undefined }
        setView('list')
        setSelectedMessage(null)
        setScope(nextScope)
        setQuery(requestedQuery)
        setSearchOpen(true)
        setActiveQuery(requestedQuery)
        navigation.setParams({ quickSearch: undefined })
    }, [navigation, overview, route.params?.quickSearch])

    useEffect(() => {
        const messageId = route.params?.messageId?.trim()
        const mailboxUser = route.params?.mailboxUser?.trim()
        if (!messageId || !mailboxUser) { autoOpenedMessage.current = ''; return }
        if (!overview) return
        const requestKey = `${mailboxUser}\u0000${route.params?.mailboxId || ''}\u0000${messageId}`
        if (autoOpenedMessage.current === requestKey) return
        autoOpenedMessage.current = requestKey
        const allowedAccount = overview.accessibleAccounts.some(account => account.id === mailboxUser || account.address.toLocaleLowerCase() === mailboxUser.toLocaleLowerCase())
        if (!allowedAccount) {
            setError('That mailbox is not available in this account.')
            navigation.setParams({ mailboxUser: undefined, mailboxId: undefined, messageId: undefined })
            return
        }
        const requestId = ++sequence.current
        const targetScope = { mailboxUser, ...(route.params?.mailboxId ? { mailboxId: route.params.mailboxId } : {}) }
        setView('message')
        setSenderDetailsOpen(false)
        setQuickReactionsOpen(false)
        setReactions(undefined)
        setTranslatedBody('')
        setTranslationOpen(true)
        setSelectedMessage(null)
        setLoading(true)
        setError('')
        void loadMail(settings, targetScope, messageId).then(result => {
            if (requestId !== sequence.current) return
            if (result.selectedMessage?.id !== messageId) throw new Error('This email is no longer available.')
            setOverview(result)
            setScope(targetScope)
            setQuery('')
            setActiveQuery('')
            setMessages(result.messages)
            setCursor(result.nextCursor)
            setSelectedMessage(result.selectedMessage)
            setView('message')
        }).catch(cause => {
            if (requestId === sequence.current) {
                setError(errorMessage(cause))
                setView('list')
            }
        }).finally(() => {
            if (autoOpenedMessage.current !== requestKey) return
            if (requestId === sequence.current) setLoading(false)
            navigation.setParams({ mailboxUser: undefined, mailboxId: undefined, messageId: undefined })
        })
    }, [navigation, overview, route.params?.mailboxId, route.params?.mailboxUser, route.params?.messageId, settings])

    useEffect(() => { void refresh() }, [scope.mailboxUser, scope.mailboxId, activeQuery, settings.authToken, settings.userId, settings.impersonationToken])

    useEffect(() => {
        if (view !== 'message' || !selectedMessage || !overview) {
            setAttachmentPreviews({})
            return
        }
        let active = true
        setAttachmentPreviews({})
        setMessageBodyHeight(selectedMessage.htmlBody ? estimateMailHtmlHeight(selectedMessage.htmlBody) : 280)
        const images = selectedMessage.attachments.filter(item => item.type.toLowerCase().startsWith('image/') || /\.(png|jpe?g|gif|webp|heic|avif)$/i.test(item.name))
        void Promise.all(images.map(async item => {
            try { return [item.blobId, await saveMailAttachment(settings, overview.mailboxUser, item)] as const }
            catch { return null }
        })).then(rows => {
            if (!active) return
            setAttachmentPreviews(Object.fromEntries(rows.filter((row): row is readonly [string, string] => row !== null)))
        })
        return () => { active = false }
    }, [overview?.mailboxUser, selectedMessage?.id, settings.apiBaseUrl, settings.authToken, settings.userId, view])

    const listSignal = useVisibleSignal(view === 'list')
    useEffect(() => {
        if (!listSignal || !error || view !== 'list' || !authenticated || busy) return
        const timer = setTimeout(() => { if (!listSignal.aborted && !busyRef.current) void refresh(undefined, false, true, listSignal) }, 5000)
        return () => clearTimeout(timer)
    }, [listSignal, error, view, authenticated, busy, scope.mailboxUser, scope.mailboxId, activeQuery])

    useEffect(() => {
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            if (view === 'list') return false
            closeView()
            return true
        })
        return () => subscription.remove()
    }, [view, draft, busy])

    function closeView() {
        if (busy) return
        if (view === 'compose' && hasMailDraftContent(draft)) {
            Alert.alert('Discard draft?', 'Your unsent message will be discarded.', [
                { text: 'Keep editing', style: 'cancel' },
                { text: 'Discard', style: 'destructive', onPress: () => { setComposer(createMailComposer('')); setView(selectedMessage ? 'message' : 'list') } },
            ])
            return
        }
        ++sequence.current
        setLoading(false)
        setView('list')
        setSelectedMessage(null)
    }

    async function openReminders() {
        if (!overview || busyRef.current) return
        setView('reminders')
        setLoading(true)
        try { setReminders(await loadMailReminders(settings, overview.mailboxUser)) }
        catch (cause) { Alert.alert('Unable to load reminders', errorMessage(cause)) }
        finally { setLoading(false) }
    }

    function loadOlderOnScroll({ nativeEvent: { contentOffset, layoutMeasurement, contentSize } }: NativeSyntheticEvent<NativeScrollEvent>) {
        if (!cursor || pageError || error || busy || paging || contentOffset.y <= 0) return
        if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 320) void refresh(cursor)
    }
    async function refresh(after?: string, pull = false, automatic = false, signal?: AbortSignal) {
        // A focus refresh must not supersede an in-flight exact-message request.
        if (autoOpenedMessage.current && route.params?.messageId) return
        if ((after || automatic) && (pendingList.current === sequence.current || busyRef.current || loading || pullRefreshing)) return
        const requestId = ++sequence.current
        setPageError(false)
        if (!authenticated) { setLoading(false); setPaging(false); return }
        pendingList.current = requestId
        setPaging(!!after)
        const cacheKey = mailListCacheKey(settings, scope, activeQuery)
        const environmentScope = `${settings.apiBaseUrl}/${settings.selectedOrganizationId || ''}`
        const persistDefaultInbox = !activeQuery && !scope.mailboxUser && !scope.mailboxId
        let cached = mailListCache.get(cacheKey)
        if (!after && !cached && persistDefaultInbox) {
            try {
                cached = await loadPersistedMailList<MailListSnapshot>(settings.userId, settings.impersonatingUserId || '', environmentScope) || undefined
                if (!signal?.aborted && cached && requestId === sequence.current) {
                    saveMailListCache(cacheKey, cached)
                    setOverview(cached.overview)
                    setMessages(cached.messages)
                    setCursor(cached.cursor)
                }
            } catch { /* The live request can still load if local cache storage is unavailable. */ }
        }
        if (signal?.aborted || requestId !== sequence.current) {
            if (pendingList.current === requestId) pendingList.current = null
            return
        }
        setLoading(!after && !cached)
        setPullRefreshing(pull)
        setError('')
        try {
            const page = activeQuery && scope.mailboxUser && scope.mailboxId
                ? await searchMail(settings, scope, activeQuery, after, signal)
                : after ? await loadMailPage(settings, currentScope(), after) : await loadMail(settings, scope, undefined, signal)
            if (signal?.aborted || requestId !== sequence.current) return
            const nextOverview = 'accessibleAccounts' in page ? page as MailOverview : overview
            const preserve = automatic && pagedList.current === cacheKey && !!page.nextCursor &&
                nextOverview?.mailboxUser === overview?.mailboxUser && nextOverview?.selectedMailboxId === overview?.selectedMailboxId
            const nextMessages = after
                ? [...messages, ...page.messages.filter(item => !messages.some(existing => existing.id === item.id))]
                : preserve ? refreshPages(messages, page.messages, true) : page.messages
            pagedList.current = after || preserve ? cacheKey : null
            if ('accessibleAccounts' in page) setOverview(nextOverview)
            setMessages(nextMessages)
            const nextCursor = preserve ? cursor : after && (after === page.nextCursor || page.messages.length === 0) ? null : page.nextCursor
            setCursor(nextCursor)
            // Keep a complete page boundary so cached lists resume at the right message.
            if (after && nextMessages.length > MAIL_CACHE_SIZE) return
            const nextSnapshot = {
                overview: nextOverview || cached?.overview || null,
                messages: preserve ? page.messages : nextMessages,
                cursor: preserve ? page.nextCursor : nextCursor,
            }
            saveMailListCache(cacheKey, nextSnapshot)
            if (persistDefaultInbox && nextSnapshot.overview) {
                // Keep the durable list cache to message summaries. Full message bodies
                // and attachments are fetched only when a message is opened.
                const summaries = nextSnapshot.messages.map(item => ({
                    id: item.id, subject: item.subject, preview: item.preview, receivedAt: item.receivedAt,
                    from: item.from, to: item.to, cc: item.cc, replyTo: item.replyTo,
                    hasAttachment: item.hasAttachment, isRead: item.isRead, isFlagged: item.isFlagged,
                    textBody: '', attachments: [],
                }))
                const persistentSnapshot = { ...nextSnapshot, messages: summaries, overview: { ...nextSnapshot.overview, messages: summaries, selectedMessage: null } }
                void savePersistedMailList(settings.userId, settings.impersonatingUserId || '', environmentScope, persistentSnapshot).catch(() => {})
            }
        } catch (cause) {
            if (!signal?.aborted && requestId === sequence.current) {
                if (after) setPageError(true)
                else setError(errorMessage(cause))
            }
        } finally {
            if (pendingList.current === requestId) { pendingList.current = null; setPaging(false) }
            if (requestId === sequence.current) { setLoading(false); setPullRefreshing(false) }
        }
    }

    const refreshInbox = useRef(refresh)
    refreshInbox.current = refresh
    const firstVisit = useRef(true)
    useEffect(() => {
        if (!listSignal || view !== 'list') return
        const poll = () => {
            if (!listSignal.aborted && !busyRef.current) void refreshInbox.current(undefined, false, true, listSignal)
        }
        // The initial scope effect already loads the inbox.
        if (!firstVisit.current) poll()
        firstVisit.current = false
        const timer = setInterval(poll, 30_000)
        return () => clearInterval(timer)
    }, [listSignal, view])

    function currentScope(): MailScope {
        return { mailboxUser: overview?.mailboxUser, mailboxId: overview?.selectedMailboxId }
    }
    function restoreCachedList(nextScope: MailScope, search: string) {
        const cached = mailListCache.get(mailListCacheKey(settings, nextScope, search))
        setOverview(cached?.overview || null)
        setMessages(cached?.messages || [])
        setCursor(cached?.cursor || null)
    }
    function applySearch(search: string) {
        const nextScope = currentScope()
        setScope(nextScope)
        setActiveQuery(search)
        restoreCachedList(nextScope, search)
    }

    async function openMessage(message: MailMessage) {
        if (loading || busy || !overview) return
        const requestId = ++sequence.current
        const mailboxUser = overview.mailboxUser
        setLoading(true)
        setError('')
        setSelectedMessage(null)
        setView('message')
        setSenderDetailsOpen(false)
        setQuickReactionsOpen(false)
        setTranslationOpen(true)
        setTranslatedBody('')
        setMoreOpen(false)
        try {
            const result = await loadMail(settings, currentScope(), message.id)
            if (requestId !== sequence.current) return
            if (!result.selectedMessage) throw new Error('This message is no longer available.')
            setSelectedMessage(result.selectedMessage)
            setReactions(undefined)
            void loadMailReactions(settings, overview?.mailboxUser || mailboxUser, message.id)
                .then(value => { if (requestId === sequence.current) setReactions(value) })
                .catch(() => { if (requestId === sequence.current) setError('Unable to load reactions. Reopen the message to retry.') })
            const sender = result.selectedMessage.from[0]?.email.toLowerCase()
            let neverTranslate: string[] = []
            try {
                const stored = JSON.parse(await AsyncStorage.getItem(`hanasand-mail-never-translate:${settings.userId}`) || '[]')
                if (Array.isArray(stored)) neverTranslate = stored.filter((item): item is string => typeof item === 'string')
            } catch { /* The translation prompt can still be used if its preferences are unavailable. */ }
            setTranslationOpen(!sender || !neverTranslate.includes(sender))
            if (!result.selectedMessage.isRead) {
                await updateMail(settings, mailboxUser, message.id, 'read')
                if (requestId !== sequence.current) return
                setSelectedMessage({ ...result.selectedMessage, isRead: true })
                setMessages(previous => previous.map(item => item.id === message.id ? { ...item, isRead: true } : item))
            }
        } catch (cause) {
            if (requestId === sequence.current) setError(errorMessage(cause))
        } finally {
            if (requestId === sequence.current) setLoading(false)
        }
    }

    useEffect(() => {
        if (!activeQuery) { autoOpenedSearch.current = ''; return }
        if (view !== 'list' || loading || busy || messages.length !== 1 || !overview) return
        const key = `${activeQuery}:${messages[0].id}`
        if (autoOpenedSearch.current === key) return
        autoOpenedSearch.current = key
        void openMessage(messages[0])
    }, [activeQuery, busy, loading, messages, overview, view])

    async function action(type: MailAction, targetMailboxId?: string, options: { labelName?: string; snoozedUntil?: string } = {}) {
        if (busyRef.current || !selectedMessage || !overview) return
        busyRef.current = true
        setBusy(true)
        try {
            await updateMail(settings, overview.mailboxUser, selectedMessage.id, type, targetMailboxId, options)
            if (['read', 'unread', 'flag', 'unflag', 'unimportant', 'label', 'report-illegal'].includes(type)) {
                const next = { ...selectedMessage, isRead: type === 'read' ? true : type === 'unread' ? false : selectedMessage.isRead, isFlagged: type === 'flag' ? true : type === 'unflag' ? false : selectedMessage.isFlagged }
                setSelectedMessage(next)
                setMessages(previous => previous.map(item => item.id === next.id ? next : item))
                if (type === 'report-illegal') Alert.alert('Report submitted')
                if (type === 'label') { setLabelName(''); setLabelPanelOpen(false) }
            } else {
                setSelectedMessage(null)
                setView('list')
            }
            setMoving(false)
            await refresh()
        } catch (cause) { Alert.alert('Mail action failed', errorMessage(cause)) } finally { busyRef.current = false; setBusy(false) }
    }

    async function toggleFlag(message: MailMessage) {
        if (busyRef.current || !overview) return
        busyRef.current = true
        setBusy(true)
        const nextFlagged = !message.isFlagged
        try {
            await updateMail(settings, overview.mailboxUser, message.id, nextFlagged ? 'flag' : 'unflag')
            setMessages(previous => previous.map(item => item.id === message.id ? { ...item, isFlagged: nextFlagged } : item))
        } catch (cause) {
            Alert.alert('Unable to update message', errorMessage(cause))
        } finally {
            busyRef.current = false
            setBusy(false)
        }
    }

    function showMessageActions(message: MailMessage) {
        const options = ['Open message', message.isFlagged ? 'Remove star' : 'Star message', 'Cancel']
        const cancelButtonIndex = options.length - 1
        if (Platform.OS === 'ios') {
            ActionSheetIOS.showActionSheetWithOptions({
                title: message.subject || '(No subject)',
                options,
                cancelButtonIndex,
            }, index => {
                if (index === 0) void openMessage(message)
                else if (index === 1) void toggleFlag(message)
            })
            return
        }
        Alert.alert('Message actions', message.subject || '(No subject)', [
            { text: options[0], onPress: () => void openMessage(message) },
            { text: options[1], onPress: () => void toggleFlag(message) },
            { text: 'Cancel', style: 'cancel' },
        ])
    }

    function compose(mode: 'new' | 'reply' | 'replyAll' | 'forward') {
        if (!overview || busy) return
        const nextComposer = createMailComposer(overview.mailboxUser)
        const next = nextComposer.draft
        if (mode !== 'new' && selectedMessage) {
            const message = selectedMessage
            next.subject = `${mode === 'forward' ? 'Fwd' : 'Re'}: ${message.subject.replace(/^(re|fwd):\s*/i, '')}`
            next.textBody = `\n\nOn ${message.receivedAt}, ${recipients(message.from)} wrote:\n${message.textBody || message.preview}`
            if (mode !== 'forward') {
                const reply = message.replyTo.length ? message.replyTo : message.from
                next.to = recipients(reply)
                if (mode === 'replyAll') {
                    const excluded = new Set([...reply.map(item => item.email.toLowerCase()), overview.mailboxAddress.toLowerCase()])
                    next.cc = recipients([...message.to, ...message.cc].filter(item => {
                        const email = item.email.toLowerCase()
                        if (excluded.has(email)) return false
                        excluded.add(email)
                        return true
                    }))
                }
            }
        }
        setComposer(nextComposer)
        setView('compose')
    }

    async function submit() {
        if (busyRef.current || !canSendMail(draft)) return
        busyRef.current = true
        setBusy(true)
        try {
            await sendMail(settings, draft, draftKey)
            setComposer(createMailComposer(''))
            setSelectedMessage(null)
            setView('list')
            Alert.alert('Message sent')
            await refresh()
        } catch (cause) { Alert.alert('Unable to send mail', errorMessage(cause)) } finally { busyRef.current = false; setBusy(false) }
    }

    async function attachFiles() {
        if (busyRef.current) return
        const startedComposer = composer
        busyRef.current = true
        setBusy(true)
        setPreparingAttachments(true)
        try {
            const attachments = await pickMailAttachments(startedComposer.draft)
            if (attachments) setComposer(current => current === startedComposer ? editMailComposer(current, { attachments }) : current)
        } catch (cause) {
            Alert.alert('Unable to attach files', errorMessage(cause))
        } finally {
            busyRef.current = false
            setPreparingAttachments(false)
            setBusy(false)
        }
    }

    async function attachment(item: MailAttachment) {
        if (busyRef.current || !overview) return
        busyRef.current = true
        setBusy(true)
        try {
            if (!await Sharing.isAvailableAsync()) throw new Error('Attachment sharing is unavailable on this device.')
            const uri = await saveMailAttachment(settings, overview.mailboxUser, item)
            await Sharing.shareAsync(uri, { mimeType: item.type || 'application/octet-stream', dialogTitle: item.name })
        } catch (cause) { Alert.alert('Unable to open attachment', errorMessage(cause)) } finally { busyRef.current = false; setBusy(false) }
    }

    async function downloadPreviewAttachment() {
        if (!previewAttachment) return
        try {
            if (previewAttachment.attachment) {
                await saveAttachments([previewAttachment.attachment])
                return
            }
            await saveAttachments([], [previewAttachment])
        } catch (cause) { Alert.alert('Unable to download attachment', errorMessage(cause)) }
    }

    function reportPreviewAttachment() {
        Alert.alert('Report attachment?', 'This reports the email and its attachment for review.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Report', style: 'destructive', onPress: () => { setPreviewAttachment(null); void action('report-illegal') } },
        ])
    }

    async function saveAttachments(items: MailAttachment[], remoteImages: LinkedMailImage[] = []) {
        if (busyRef.current || !overview || (!items.length && !remoteImages.length)) return
        const photos = items.filter(item => item.type.startsWith('image/'))
        if (!photos.length && !remoteImages.length) {
            Alert.alert('No images to save', 'Only image attachments can be saved to Photos.')
            return
        }
        busyRef.current = true
        setBusy(true)
        try {
            const permission = await MediaLibrary.requestPermissionsAsync(true)
            if (!permission.granted) throw new Error('Allow photo access to save attachments to Photos.')
            for (const item of photos) {
                const uri = await saveMailAttachment(settings, overview.mailboxUser, item)
                await MediaLibrary.saveToLibraryAsync(uri)
            }
            for (const item of remoteImages) {
                const file = await File.downloadFileAsync(item.uri, new File(Paths.cache, `mail-linked-${Date.now()}-${item.name.replace(/[^\w.-]/g, '_')}`))
                await MediaLibrary.saveToLibraryAsync(file.uri)
            }
            const count = photos.length + remoteImages.length
            Alert.alert('Saved to Photos', `${count} ${count === 1 ? 'image' : 'images'} saved.`)
        } catch (cause) { Alert.alert('Unable to save attachments', errorMessage(cause)) } finally { busyRef.current = false; setBusy(false) }
    }

    async function printMessage() {
        if (!selectedMessage) return
        const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => {
            if (character === '&') return '&amp;'
            if (character === '<') return '&lt;'
            if (character === '>') return '&gt;'
            if (character === '"') return '&quot;'
            return '&#39;'
        })
        const body = selectedMessage.textBody || selectedMessage.preview || ''
        await Print.printAsync({ html: `<html><body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:24px"><h1>${escapeHtml(selectedMessage.subject || '(No subject)')}</h1><p>${escapeHtml(recipients(selectedMessage.from))}<br>${escapeHtml(selectedMessage.receivedAt)}</p><hr><pre style="white-space:pre-wrap;font:inherit">${escapeHtml(body)}</pre></body></html>` })
    }

    async function translateMessage() {
        if (!selectedMessage || !overview || translationLoading) return
        setTranslationLoading(true)
        try { setTranslatedBody(await translateMailMessage(settings, overview.mailboxUser, selectedMessage.id, settings.language)) }
        catch (cause) { Alert.alert('Unable to translate message', errorMessage(cause)) }
        finally { setTranslationLoading(false) }
    }

    const reactionRecipient = selectedMessage?.replyTo[0]?.email || selectedMessage?.from[0]?.email
    const reactionLabel = settings.language === 'nb' ? 'Send som e-postsvar til' : settings.language === 'es' ? 'Enviar respuesta por correo a' : 'Send as an email reply to'
    async function sendReaction(emoji: string) {
        if (!selectedMessage || !overview?.canSend || !reactionRecipient || busyRef.current || !reactions || reactions.mine.includes(emoji)) return
        const requestId = sequence.current
        busyRef.current = true
        setBusy(true)
        try {
            await sendMailReaction(settings, overview.mailboxUser, selectedMessage.id, emoji)
            if (requestId !== sequence.current) return
            setQuickReactionsOpen(false)
            setReactions(previous => !previous || previous.mine.includes(emoji) ? previous : {
                mine: [...previous.mine, emoji],
                counts: { ...previous.counts, [emoji]: (previous.counts[emoji] || 0) + 1 },
            })
        } catch (cause) {
            if (requestId === sequence.current) Alert.alert('Could not confirm reaction delivery', errorMessage(cause))
        } finally { busyRef.current = false; setBusy(false) }
    }

    function snoozeMessage() {
        if (!selectedFolder?.id) return
        const laterToday = new Date(Date.now() + 3 * 60 * 60 * 1000)
        const tomorrow = new Date()
        tomorrow.setDate(tomorrow.getDate() + 1)
        tomorrow.setHours(9, 0, 0, 0)
        const nextWeek = new Date(tomorrow.getTime() + 6 * 24 * 60 * 60 * 1000)
        Alert.alert('Snooze until', undefined, [
            { text: 'Later today', onPress: () => void action('snooze', selectedFolder.id, { snoozedUntil: laterToday.toISOString() }) },
            { text: 'Tomorrow', onPress: () => void action('snooze', selectedFolder.id, { snoozedUntil: tomorrow.toISOString() }) },
            { text: 'Next week', onPress: () => void action('snooze', selectedFolder.id, { snoozedUntil: nextWeek.toISOString() }) },
            { text: 'Cancel', style: 'cancel' },
        ])
    }

    function moreAction(label: string) {
        setMoreOpen(false)
        if (label === 'Move to') { setMoving(true); return }
        if (label === 'Label') { setLabelPanelOpen(true); return }
        if (label === 'Snooze') { snoozeMessage(); return }
        if (label === 'Mark as unimportant') { void action('unimportant'); return }
        if (label === 'Ignore') { void action('ignore'); return }
        if (label === 'Report illegal content') {
            Alert.alert('Report illegal content?', 'The message will be sent for review.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Report', style: 'destructive', onPress: () => void action('report-illegal') }])
            return
        }
        if (label === 'Report spam') { void action('junk'); return }
        if (label === 'Print') { void printMessage().catch(cause => Alert.alert('Unable to print message', errorMessage(cause))); return }
        if (label === 'View in light theme' || label === 'View in dark theme') { setLightMessage(value => !value); return }
        if (label === 'Undo auto-fit' || label === 'Auto-fit') { setAutoFit(value => !value); return }
        if (label === 'Add to reminders') {
            if (!selectedMessage || !overview || busyRef.current) return
            busyRef.current = true; setBusy(true)
            void addMailReminder(settings, overview.mailboxUser, selectedMessage.id)
                .then(() => { Alert.alert('Added to reminders'); setMoreOpen(false) })
                .catch(cause => Alert.alert('Unable to add reminder', errorMessage(cause)))
                .finally(() => { busyRef.current = false; setBusy(false) })
        }
    }

    async function neverTranslateSender() {
        const sender = selectedMessage?.from[0]?.email.toLowerCase()
        setTranslationOpen(false)
        if (!sender) return
        try {
            const key = `hanasand-mail-never-translate:${settings.userId}`
            const existing = JSON.parse(await AsyncStorage.getItem(key) || '[]') as string[]
            if (!existing.includes(sender)) await AsyncStorage.setItem(key, JSON.stringify([...existing, sender]))
        } catch { /* Keep the current message dismissed if local storage is unavailable. */ }
    }

    function selectAccount(mailboxUser: string) {
        ++sequence.current
        const nextScope = { mailboxUser }
        setScope(nextScope)
        restoreCachedList(nextScope, '')
        setQuery('')
        setActiveQuery('')
        setSearchOpen(false)
        setShowAccounts(false)
    }
    function selectFolder(mailboxId: string) {
        ++sequence.current
        const nextScope = { mailboxUser: overview?.mailboxUser, mailboxId }
        setScope(nextScope)
        restoreCachedList(nextScope, '')
        setQuery('')
        setActiveQuery('')
        setShowFolders(false)
    }
    const selectedFolder = overview?.mailboxes.find(item => item.id === overview.selectedMailboxId)
    const field = (name: keyof Omit<MailDraft, 'mailboxUser' | 'attachments'>, placeholder: string, multiline = false) => <VoiceTextInput accessibilityLabel={placeholder} value={draft[name]} onChangeText={value => { setComposer(current => editMailComposer(current, { [name]: value })) }} editable={!busy} placeholder={placeholder} placeholderTextColor={theme.textSoft} autoCapitalize={['to', 'cc', 'bcc'].includes(name) ? 'none' : 'sentences'} autoCorrect={!['to', 'cc', 'bcc'].includes(name)} multiline={multiline} style={[styles.input, multiline && { minHeight: 240, paddingTop: 14, textAlignVertical: 'top' }]} />

    return (
        <>
            <Screen key={view} onScroll={view === 'list' ? loadOlderOnScroll : undefined} appearance='quiet' compactHeader={view === 'list' || view === 'reminders'} contentStyle={view === 'list' || view === 'reminders' ? { gap: spacing.sm } : view === 'message' ? { gap: spacing.sm, paddingBottom: selectedMessage && (selectedMessage.attachments.length > 0 || linkedImages.length > 0) ? 205 : 145 } : undefined} title={view === 'compose' ? 'New message' : view === 'message' ? '' : view === 'reminders' ? 'Reminders' : 'Mail'} left={view === 'message' || view === 'reminders' ? <Pressable accessibilityRole='button' accessibilityLabel='Back' onPress={closeView} disabled={busy} style={styles.readerBack}><ArrowLeft color={theme.text} size={22} /></Pressable> : view === 'compose' ? <PillButton label='Back' small onPress={closeView} disabled={busy} /> : undefined} right={view === 'message' && selectedMessage ? <View style={styles.readerToolbar}>
                <Pressable accessibilityRole='button' accessibilityLabel='Archive' onPress={() => void action('archive')} disabled={busy} style={styles.readerToolbarButton}><Archive color={theme.text} size={19} /></Pressable>
                <Pressable accessibilityRole='button' accessibilityLabel='Delete' onPress={() => void action('trash')} disabled={busy} style={styles.readerToolbarButton}><Trash2 color={theme.text} size={19} /></Pressable>
                <Pressable accessibilityRole='button' accessibilityLabel={selectedMessage.isRead ? 'Mark unread' : 'Mark read'} onPress={() => void action(selectedMessage.isRead ? 'unread' : 'read')} disabled={busy} style={styles.readerToolbarButton}>{selectedMessage.isRead ? <MailOpen color={theme.text} size={19} /> : <Mail color={theme.text} size={19} />}</Pressable>
                <Pressable accessibilityRole='button' accessibilityLabel='More message actions' accessibilityState={{ expanded: moreOpen }} onPress={() => setMoreOpen(value => !value)} disabled={busy} style={styles.readerToolbarButton}><MoreHorizontal color={theme.text} size={21} /></Pressable>
            </View> : view === 'list' ? <View style={styles.headerActions}>
                <IconAction icon={Bell} label='Open reminders' onPress={() => void openReminders()} disabled={!overview || busy} />
                <IconAction icon={searchOpen ? X : Search} label={searchOpen ? 'Close mail search' : 'Search mail'} onPress={() => {
                    if (searchOpen) { setQuery(''); applySearch('') }
                    setSearchOpen(value => !value)
                }} />
                <IconAction icon={SquarePen} label='Create message' onPress={() => compose('new')} disabled={!overview || loading || busy || !overview.canSend} />
            </View> : undefined} showWorkspaceControls={view !== 'message'} overlay={view === 'message' && selectedMessage ? <View pointerEvents='box-none' style={styles.readerDockOverlay}>
                {trayKind && !attachmentsCollapsed && <View style={styles.readerAttachmentDock}>
                    <View style={styles.attachmentControls}>
                        <Pressable accessibilityRole='button' onPress={() => void saveAttachments(selectingAttachments ? selectedMessage.attachments.filter(item => attachmentSelection.includes(`attachment:${item.blobId}`)) : selectedMessage.attachments, selectingAttachments ? linkedImages.filter(item => attachmentSelection.includes(item.key)) : linkedImages)} disabled={busy || selectingAttachments && !attachmentSelection.length} style={styles.attachmentControl}><ArrowDownToLine color={theme.textMuted} size={16} /><Text style={styles.attachmentControlLabel}>Save</Text></Pressable>
                        <Pressable accessibilityRole='button' onPress={() => { setSelectingAttachments(value => !value); setAttachmentSelection([]) }} style={styles.attachmentControl}><Text style={styles.attachmentControlLabel}>{selectingAttachments ? 'Done' : 'Select'}</Text></Pressable>
                        <Pressable accessibilityRole='button' accessibilityLabel='Hide attachments' onPress={() => setAttachmentsCollapsed(true)} style={styles.collapseAttachments}><ChevronDown color={theme.textMuted} size={18} /></Pressable>
                    </View>
                    <ScrollView horizontal removeClippedSubviews={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.attachmentStrip}>{selectedMessage.attachments.map(item => {
                        const key = `attachment:${item.blobId}`
                        const selected = attachmentSelection.includes(key)
                        const isImage = item.type.toLowerCase().startsWith('image/') || /\.(png|jpe?g|gif|webp|heic|avif)$/i.test(item.name)
                        const preview = attachmentPreviews[item.blobId]
                        const previewItem = { key, name: item.name, uri: preview || '', attachment: item }
                        return <Pressable key={item.blobId} accessibilityRole='button' accessibilityLabel={`${isImage ? 'Preview' : 'Open'} attachment ${item.name}`} accessibilityHint={isImage ? 'Tap to preview.' : undefined} accessibilityState={{ selected }} onPress={() => selectingAttachments ? setAttachmentSelection(value => selected ? value.filter(id => id !== key) : [...value, key]) : isImage ? setPreviewAttachment(previewItem) : void attachment(item)} style={[styles.attachmentTile, selected && styles.attachmentTileSelected]}>
                            {isImage && preview ? <Image source={{ uri: preview }} resizeMode='cover' style={styles.attachmentThumbnail} /> : <Paperclip color={theme.textMuted} size={19} />}
                            <Text numberOfLines={1} style={styles.attachmentTileName}>{item.name}</Text><Text style={styles.caption}>{Math.ceil(item.size / 1024)} KB</Text>
                        </Pressable>
                    })}{linkedImages.map(item => {
                        const selected = attachmentSelection.includes(item.key)
                        return <Pressable key={item.key} accessibilityRole='button' accessibilityLabel={`Preview image ${item.name}`} accessibilityValue={{ text: driveStatus[item.key] || 'Loading' }} accessibilityState={{ selected }} onPress={() => selectingAttachments ? setAttachmentSelection(value => selected ? value.filter(id => id !== item.key) : [...value, item.key]) : driveStatus[item.key] === 'Open in Drive' || driveStatus[item.key] === 'Unavailable' ? void openBrowserAsync(item.viewUrl) : setPreviewAttachment(item)} style={[styles.attachmentTile, selected && styles.attachmentTileSelected]}>
                            <DrivePreview key={item.key} item={item} style={styles.attachmentThumbnail} onStatus={status => setDriveStatus(previous => previous[item.key] === status ? previous : { ...previous, [item.key]: status })} />
                            <Text numberOfLines={1} style={styles.attachmentTileName}>{item.name}</Text><Text style={styles.caption}>Google Drive</Text>
                        </Pressable>
                    })}</ScrollView>
                </View>}
                {quickReactionsOpen && <View style={styles.readerAttachmentDock}>
                    <Text style={styles.caption}>{reactionLabel} {reactionRecipient}</Text>
                    <View style={styles.reactionRow}>{['👍', '❤️', '😂', '😮', '🙏'].map(emoji => {
                        const sent = reactions?.mine.includes(emoji) === true
                        return <Pressable key={emoji} accessibilityRole='button' accessibilityLabel={`${emoji} ${reactionLabel} ${reactionRecipient}`}
                            accessibilityState={{ selected: sent }} disabled={!reactions || sent || busy} onPress={() => void sendReaction(emoji)}
                            style={[styles.reactionButton, sent && styles.reactionSelected]}><Text style={styles.reactionEmoji}>{emoji}</Text></Pressable>
                    })}</View>
                </View>}
                <View style={styles.bottomReplyActions}>
                    <Pressable accessibilityRole='button' accessibilityLabel='Reply' disabled={busy || !overview?.canSend} onPress={() => compose('reply')} style={[styles.bottomMailButton, (busy || !overview?.canSend) && { opacity: 0.5 }]}>
                        <ArrowLeft color={theme.text} size={17} /><Text numberOfLines={1} adjustsFontSizeToFit style={styles.bottomMailLabel}>Reply</Text>
                    </Pressable>
                    <Pressable accessibilityRole='button' accessibilityLabel='Forward' disabled={busy || !overview?.canSend} onPress={() => compose('forward')} style={[styles.bottomMailButton, (busy || !overview?.canSend) && { opacity: 0.5 }]}>
                        <ArrowRight color={theme.text} size={17} /><Text numberOfLines={1} adjustsFontSizeToFit style={styles.bottomMailLabel}>Forward</Text>
                    </Pressable>
                    <Pressable accessibilityRole='button' accessibilityLabel='Add reaction' accessibilityState={{ expanded: quickReactionsOpen }} disabled={busy || !overview?.canSend || !reactionRecipient} onPress={() => setQuickReactionsOpen(value => !value)} style={styles.bottomEmojiButton}><Smile color={theme.text} size={20} /></Pressable>
                    {attachmentsCollapsed && trayKind && <Pressable accessibilityRole='button' accessibilityLabel='Show attachments' onPress={() => setAttachmentsCollapsed(false)} style={styles.bottomEmojiButton}>
                        <MailAttachmentIcon kind={trayKind} color={theme.text} />
                    </Pressable>}
                </View>
            </View> : undefined} refreshing={pullRefreshing} onRefresh={view === 'list' ? () => { if (!busy && !busyRef.current) void refresh(undefined, true) } : undefined}>
                {!!error && (view !== 'list' || messages.length > 0) && <InlineNotice message={error} />}
                {!!overview?.notice && <InlineNotice message={overview.notice} />}
                {!authenticated && <InlineNotice message='Sign in to load your mail.' />}
                {view === 'compose' && <GlassCard>
                    <Text style={styles.muted}>From: {overview?.mailboxAddress}</Text>
                    <View style={styles.stack}>{field('to', 'To')}{field('cc', 'Cc')}{field('bcc', 'Bcc')}{field('subject', 'Subject')}{field('textBody', 'Message', true)}
                        <PillButton label={preparingAttachments ? 'Reading files…' : 'Attach files'} disabled={busy} onPress={() => void attachFiles()} />
                        {draft.attachments.map((item, index) => <View key={`${index}:${item.name}`} style={styles.message}>
                            <Text style={{ color: theme.text }}>{item.name}</Text>
                            <Text style={styles.caption}>{Math.ceil(item.size / 1024).toLocaleString()} KB</Text>
                            <PillButton label={`Remove ${item.name}`} small disabled={busy} onPress={() => setComposer(current => editMailComposer(current, { attachments: current.draft.attachments.filter((_, position) => position !== index) }))} />
                        </View>)}
                        <PillButton label={preparingAttachments ? 'Reading files…' : busy ? 'Sending…' : 'Send'} tone='accent' disabled={busy || !canSendMail(draft)} onPress={() => void submit()} />
                    </View>
                </GlassCard>}
                {view === 'reminders' && <View style={styles.reminderList}>
                    {!reminders.length && <GlassCard><Text style={styles.muted}>{loading ? 'Loading reminders…' : 'No reminders yet.'}</Text></GlassCard>}
                    {reminders.map(reminder => <GlassCard key={reminder.id} style={styles.reminderCard}>
                        <View style={{ flex: 1, gap: 4 }}><Text style={styles.subject}>{reminder.subject || '(No subject)'}</Text><Text style={styles.muted}>{reminder.sender}</Text><Text style={styles.caption}>{formatMailDate(reminder.createdAt)}</Text></View>
                        <Pressable accessibilityRole='button' accessibilityLabel='Complete reminder' onPress={() => {
                            void completeMailReminder(settings, reminder.id).then(() => setReminders(rows => rows.filter(row => row.id !== reminder.id))).catch(cause => Alert.alert('Unable to complete reminder', errorMessage(cause)))
                        }} style={styles.completeReminder}><Check color={theme.textMuted} size={18} /></Pressable>
                    </GlassCard>)}
                </View>}
                {view === 'list' && <>
                    <View style={styles.mailControls}>
                        {searchOpen && <View style={styles.searchField}>
                            <Search color={theme.textMuted} size={19} />
                            <VoiceTextInput accessibilityLabel='Search this folder' value={query} onChangeText={setQuery} onSubmitEditing={() => applySearch(query.trim())} placeholder='Search mail' placeholderTextColor={theme.textSoft} style={styles.searchInput} returnKeyType='search' editable={!busy} />
                            {!!query.trim() && <Pressable accessibilityRole='button' accessibilityLabel='Search mail' onPress={() => applySearch(query.trim())} disabled={loading || !overview}><Text style={styles.searchAction}>Search</Text></Pressable>}
                            {!!query && <Pressable accessibilityRole='button' accessibilityLabel='Clear search' onPress={() => { setQuery(''); applySearch('') }} hitSlop={10}><Text style={styles.clearSearch}>×</Text></Pressable>}
                        </View>}
                        <View style={styles.mailToolbar}>
                            <Pressable accessibilityRole='button' accessibilityLabel={`Choose mailbox, currently ${overview?.accessibleAccounts.find(account => account.id === overview.mailboxUser)?.name || overview?.mailboxAddress || 'mailbox'}`} accessibilityState={{ expanded: showAccounts }} style={[styles.selectorButton, { flex: 1 }]} onPress={() => { setShowAccounts(value => !value); setShowFolders(false) }} disabled={!overview || busy}>
                                <Text numberOfLines={1} ellipsizeMode='middle' style={styles.accountLabel}>{overview?.mailboxAddress || overview?.accessibleAccounts.find(account => account.id === overview.mailboxUser)?.name || 'Mailbox'}</Text><ChevronDown color={theme.textMuted} size={16} />
                            </Pressable>
                            <Pressable accessibilityRole='button' accessibilityLabel={`Choose mailbox folder, currently ${selectedFolder?.name || 'Inbox'}`} accessibilityState={{ expanded: showFolders }} style={[styles.selectorButton, { maxWidth: '45%' }]} onPress={() => { setShowFolders(value => !value); setShowAccounts(false) }} disabled={!overview || busy}>
                                <Text numberOfLines={1} style={styles.folderLabel}>{selectedFolder?.name || 'Inbox'}</Text><ChevronDown color={theme.textMuted} size={16} />
                            </Pressable>
                        </View>
                        {showAccounts && <View style={styles.folderPanel}>
                            {overview?.accessibleAccounts.map(account => <Pressable key={account.id} accessibilityRole='button' accessibilityLabel={`Mailbox ${account.name || account.address}${account.unreadCount ? `, ${account.unreadCount} unread` : ''}`} accessibilityState={{ selected: overview.mailboxUser === account.id }} style={[styles.folderOption, overview.mailboxUser === account.id && styles.folderOptionSelected]} onPress={() => selectAccount(account.id)} disabled={loading || busy}>
                                <Text numberOfLines={1} style={[styles.folderOptionLabel, overview.mailboxUser === account.id && styles.folderOptionLabelSelected]}>{account.name || account.address}</Text>
                                {!!account.unreadCount && <Text style={styles.folderUnread}>{account.unreadCount}</Text>}
                            </Pressable>)}
                        </View>}
                        {showFolders && <View style={styles.folderPanel}>
                            {overview?.mailboxes.map(box => <Pressable key={box.id} accessibilityRole='button' accessibilityState={{ selected: overview.selectedMailboxId === box.id }} style={[styles.folderOption, overview.selectedMailboxId === box.id && styles.folderOptionSelected]} onPress={() => selectFolder(box.id)} disabled={busy || loading}>
                                <Text style={[styles.folderOptionLabel, overview.selectedMailboxId === box.id && styles.folderOptionLabelSelected]}>{box.name}</Text>
                                {!!box.unreadEmails && <Text style={styles.folderUnread}>{box.unreadEmails}</Text>}
                            </Pressable>)}
                            <View style={styles.newFolderRow}>
                                <VoiceTextInput accessibilityLabel='New folder name' value={folderName} onChangeText={setFolderName} placeholder='New folder name' placeholderTextColor={theme.textSoft} style={[styles.input, { flex: 1 }]} editable={!busy} />
                                <PillButton label='Add' small disabled={busy || !folderName.trim()} onPress={() => {
                                    if (!overview || busyRef.current) return
                                    busyRef.current = true; setBusy(true)
                                    void addMailFolder(settings, overview.mailboxUser, folderName.trim()).then(async () => { setFolderName(''); await refresh() }).catch(cause => Alert.alert('Unable to create folder', errorMessage(cause))).finally(() => { busyRef.current = false; setBusy(false) })
                                }} />
                            </View>
                        </View>}
                    </View>
                    <View style={styles.messageList}>
                        {!messages.length && <View style={styles.emptyState}>
                            <Mail color={theme.textSoft} size={30} strokeWidth={1.6} />
                            <Text style={styles.emptyTitle}>{loading ? 'Loading mail…' : error ? 'Mail is temporarily unavailable' : activeQuery ? 'No matching messages' : 'You’re all caught up'}</Text>
                            <Text style={styles.muted}>{loading ? 'Your messages will appear here.' : error ? 'Trying again automatically…' : activeQuery ? 'Try another search or clear the search field.' : 'New messages in this mailbox will appear here.'}</Text>
                        </View>}
                        {messages.map(message => <Pressable key={message.id} accessibilityRole='button' accessibilityLabel={`${message.isRead ? '' : 'Unread. '}${senderName(message)}. ${message.subject || 'No subject'}. ${mailExcerpt(message.preview)}`} accessibilityHint='Tap to open. Touch and hold for message actions.' disabled={loading || busy} delayLongPress={450} onPress={() => void openMessage(message)} onLongPress={() => showMessageActions(message)} style={({ pressed }) => [styles.messageRow, !message.isRead && styles.unreadMessageRow, pressed && styles.messageRowPressed]}>
                            <View style={[styles.avatar, !message.isRead && styles.unreadAvatar]}><Text style={styles.avatarText}>{senderInitial(message)}</Text></View>
                            <View style={styles.messageContent}>
                                <View style={styles.messageTopline}>
                                    <Text numberOfLines={1} style={[styles.sender, !message.isRead && styles.unreadText]}>{senderName(message)}</Text>
                                    <Text style={[styles.messageTime, !message.isRead && styles.unreadText]}>{formatMailDate(message.receivedAt)}</Text>
                                </View>
                                <Text numberOfLines={1} style={[styles.subject, !message.isRead && styles.unreadText]}>{message.subject || '(No subject)'}</Text>
                                <Text numberOfLines={2} style={styles.preview}>{mailExcerpt(message.preview) || 'No preview available.'}</Text>
                                {message.hasAttachment && <View style={styles.attachmentHint}><Paperclip color={theme.textSoft} size={12} /><Text style={styles.attachmentText}>Attachment</Text></View>}
                            </View>
                        </Pressable>)}
                        {paging && <ActivityIndicator accessibilityLabel='Loading older messages' style={styles.loadMore} />}
                        {pageError && !!cursor && <ReadRetry read={() => void refresh(cursor)} disabled={busy || loading || paging} />}
                    </View>
                </>}
                {view === 'message' && !selectedMessage && <GlassCard><Text style={styles.muted}>{loading ? 'Loading message…' : 'Message unavailable.'}</Text></GlassCard>}
                {view === 'message' && selectedMessage && <>
                    <View style={styles.subjectBlock}>
                        <View style={styles.subjectHeader}><Text selectable style={styles.readerSubject}>{selectedMessage.subject || '(No subject)'}</Text><Pressable accessibilityRole='button' accessibilityLabel={selectedMessage.isFlagged ? 'Remove favorite' : 'Add favorite'} onPress={() => void toggleFlag(selectedMessage)} style={styles.favoriteButton}><Star color={selectedMessage.isFlagged ? theme.accent : theme.textMuted} fill={selectedMessage.isFlagged ? theme.accent : 'transparent'} size={23} /></Pressable></View>
                        {!!selectedFolder?.name && <Text style={styles.folderChip}>{selectedFolder.name}</Text>}
                    </View>
                    <GlassCard style={styles.messageOuterCard}>
                        <View style={styles.senderHeader}>
                            <View style={styles.avatar}><Text style={styles.avatarText}>{senderInitial(selectedMessage)}</Text></View>
                            <View style={styles.senderMeta}><Text numberOfLines={1} style={styles.senderHeadline}>{senderName(selectedMessage)}</Text><Text style={styles.senderDate}>{formatMailDate(selectedMessage.receivedAt)}</Text></View>
                            <Pressable accessibilityRole='button' accessibilityLabel='Add reaction' accessibilityState={{ expanded: quickReactionsOpen }} disabled={busy || !overview?.canSend || !reactionRecipient} onPress={() => setQuickReactionsOpen(value => !value)} style={styles.smallIconButton}><Smile color={theme.textMuted} size={19} /></Pressable>
                            <Pressable accessibilityRole='button' accessibilityLabel='Forward' onPress={() => compose('forward')} disabled={busy || !overview?.canSend} style={styles.smallIconButton}><Forward color={theme.textMuted} size={19} /></Pressable>
                            <Pressable accessibilityRole='button' accessibilityLabel='More sender actions' onPress={() => setSenderMoreOpen(value => !value)} style={styles.smallIconButton}><Ellipsis color={theme.textMuted} size={19} /></Pressable>
                        </View>
                        <Pressable accessibilityRole='button' accessibilityState={{ expanded: senderDetailsOpen }} onPress={() => setSenderDetailsOpen(value => !value)} style={styles.recipientsToggle}>
                            <Text numberOfLines={1} style={[styles.caption, styles.recipientSummary]}>To {recipients(selectedMessage.to)}{selectedMessage.cc.length ? `, Cc ${recipients(selectedMessage.cc)}` : ''}</Text><ChevronDown color={theme.textSoft} size={16} style={senderDetailsOpen ? { transform: [{ rotate: '180deg' }] } : undefined} />
                        </Pressable>
                        {senderDetailsOpen && <View style={styles.senderDetails}>
                            {[['From', recipients(selectedMessage.from)], ['Reply to', selectedMessage.replyTo.length ? recipients(selectedMessage.replyTo) : recipients(selectedMessage.from)], ['To', recipients(selectedMessage.to)], ...(selectedMessage.cc.length ? [['Cc', recipients(selectedMessage.cc)]] : []), ['Date', new Date(selectedMessage.receivedAt).toLocaleString()]].map(([label, value]) => <View key={label} style={styles.detailRow}><Text style={styles.detailLabel}>{label}</Text><Text selectable style={styles.detailValue}>{value}</Text></View>)}
                            <View style={styles.encryptionRow}><LockKeyhole color={selectedMessage.transportSecurity.status === 'encrypted' ? theme.success : theme.textMuted} size={17} /><View style={{ flex: 1 }}><Text style={styles.detailValue}>{selectedMessage.transportSecurity.status === 'encrypted' ? [selectedMessage.transportSecurity.protocol || 'TLS', selectedMessage.transportSecurity.cipher].filter(Boolean).join(' · ') : 'Transport encryption details not reported'}</Text><Pressable accessibilityRole='button' onPress={() => setEncryptionHelpOpen(true)}><Text style={styles.helpLink}>Find out more</Text></Pressable></View></View>
                        </View>}
                        {reactions && !!Object.keys(reactions.counts).length && <View style={styles.reactionRow}>{Object.entries(reactions.counts).map(([emoji, count]) => <Text key={emoji} style={styles.caption}>{emoji} {count}</Text>)}</View>}
                        {translationOpen && <View style={styles.translationCard}><Languages color={theme.textMuted} size={18} /><Pressable accessibilityRole='button' disabled={translationLoading} onPress={() => void translateMessage()} style={styles.translationAction}><Text style={styles.translationLabel}>{translationLoading ? 'Translating…' : translatedBody ? 'Translated' : `Translate to ${settings.language === 'nb' ? 'Norwegian' : settings.language === 'es' ? 'Spanish' : 'English'}`}</Text></Pressable><Pressable accessibilityRole='button' accessibilityLabel='Translation information' onPress={() => setTranslationInfoOpen(true)} style={styles.translationInfo}><CircleHelp color={theme.textMuted} size={16} /></Pressable><Pressable accessibilityRole='button' accessibilityLabel='Never translate this message' onPress={() => void neverTranslateSender()}><Text style={styles.translationNever}>Never</Text></Pressable><Pressable accessibilityRole='button' accessibilityLabel='Close translation prompt' onPress={() => setTranslationOpen(false)} style={styles.closeTranslation}><X color={theme.textMuted} size={19} /></Pressable></View>}
                        <View style={[styles.bodyCard, lightMessage && styles.lightBodyCard]}>
                            {selectedMessage.htmlBody ? <WebView
                                source={{ html: safeMailHtml(selectedMessage.htmlBody, lightMessage ? '#171719' : theme.text, autoFit) }}
                                originWhitelist={['about:blank']}
                                javaScriptEnabled
                                domStorageEnabled={false}
                                allowFileAccess={false}
                                allowUniversalAccessFromFileURLs={false}
                                mixedContentMode='never'
                                setSupportMultipleWindows={false}
                                onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
                                onMessage={event => {
                                    const height = Number(event.nativeEvent.data)
                                    if (Number.isFinite(height) && height > 0) setMessageBodyHeight(Math.max(90, Math.min(1500, height + 4)))
                                }}
                                scrollEnabled={false}
                                style={{ height: messageBodyHeight, backgroundColor: 'transparent' }}
                            /> : <Text selectable style={[styles.bodyText, lightMessage && styles.lightBodyText, autoFit && selectedMessage.textBody.length > 3000 && { fontSize: 14, lineHeight: 21 }]}>{selectedMessage.textBody || selectedMessage.preview || 'No plain text content.'}</Text>}
                        </View>
                        {!!translatedBody && <View style={styles.bodyCard}><Text selectable style={styles.bodyText}>{translatedBody}</Text></View>}
                    </GlassCard>
                    {labelPanelOpen && <GlassCard><View style={styles.moveHeader}><Text style={styles.moveTitle}>Label</Text><Pressable accessibilityRole='button' onPress={() => setLabelPanelOpen(false)}><X color={theme.textMuted} size={19} /></Pressable></View><View style={styles.labelForm}><VoiceTextInput accessibilityLabel='Label name' value={labelName} onChangeText={setLabelName} placeholder='Label name' placeholderTextColor={theme.textSoft} style={[styles.input, { flex: 1 }]} /><PillButton label='Add' small disabled={!labelName.trim() || busy} onPress={() => void action('label', undefined, { labelName: labelName.trim() })} /></View></GlassCard>}
                    {moving && <GlassCard><View style={styles.moveHeader}><Text style={styles.moveTitle}>Move to</Text><Pressable accessibilityRole='button' onPress={() => setMoving(false)}><X color={theme.textMuted} size={19} /></Pressable></View><View style={styles.stack}>{overview?.mailboxes.filter(box => box.id !== overview.selectedMailboxId).map(box => <PillButton label={box.name} small key={box.id} disabled={busy} onPress={() => void action('move', box.id)} />)}</View></GlassCard>}
                </>}
            </Screen>
            <Modal visible={!!previewAttachment} animationType='fade' presentationStyle='fullScreen' onRequestClose={() => setPreviewAttachment(null)}>
                <View style={styles.previewScreen}>
                    <View style={styles.previewToolbar}>
                        <Pressable accessibilityRole='button' accessibilityLabel='Download attachment' onPress={() => void downloadPreviewAttachment()} style={styles.previewControl}><ArrowDownToLine color={theme.text} size={21} /></Pressable>
                        <Text numberOfLines={1} style={styles.previewFilename}>{previewAttachment?.name}</Text>
                        <Pressable accessibilityRole='button' accessibilityLabel='Report attachment' onPress={reportPreviewAttachment} style={styles.previewControl}><ShieldAlert color={theme.danger} size={21} /></Pressable>
                        <Pressable accessibilityRole='button' accessibilityLabel='Close preview' onPress={() => setPreviewAttachment(null)} style={styles.previewControl}><X color={theme.text} size={22} /></Pressable>
                    </View>
                    <View style={styles.previewImageArea} {...previewPanResponder.panHandlers}>
                        {activeDriveImage ? <DrivePreview key={activeDriveImage.key} item={activeDriveImage} expanded style={styles.previewImage} /> : previewAttachment && (previewAttachment.attachment ? attachmentPreviews[previewAttachment.attachment.blobId] : previewAttachment.uri) ? <Image source={{ uri: previewAttachment.attachment ? attachmentPreviews[previewAttachment.attachment.blobId] : previewAttachment.uri }} resizeMode='contain' style={styles.previewImage} /> : <View style={styles.previewFileFallback}><Paperclip color={theme.textMuted} size={44} /><Text style={styles.previewFilename}>{previewAttachment?.name}</Text></View>}
                    </View>
                    <View style={styles.previewNavigation}>
                        <Pressable accessibilityRole='button' accessibilityLabel='Previous image' disabled={previewIndex <= 0} onPress={() => setPreviewAttachment(previewImages[previewIndex - 1])} style={[styles.previewControl, previewIndex <= 0 && styles.previewControlDisabled]}><ArrowLeft color={theme.text} size={22} /></Pressable>
                        <Text style={styles.previewCount}>{previewIndex >= 0 ? `${previewIndex + 1} of ${previewImages.length}` : 'Image'}</Text>
                        <Pressable accessibilityRole='button' accessibilityLabel='Next image' disabled={previewIndex < 0 || previewIndex >= previewImages.length - 1} onPress={() => setPreviewAttachment(previewImages[previewIndex + 1])} style={[styles.previewControl, (previewIndex < 0 || previewIndex >= previewImages.length - 1) && styles.previewControlDisabled]}><ArrowRight color={theme.text} size={22} /></Pressable>
                    </View>
                </View>
            </Modal>
            <Modal visible={moreOpen || senderMoreOpen} transparent animationType='fade' onRequestClose={() => { setMoreOpen(false); setSenderMoreOpen(false) }}>
                <View style={styles.menuOverlayRoot}>
                    <Pressable accessibilityRole='button' accessibilityLabel='Dismiss actions menu' onPress={() => { setMoreOpen(false); setSenderMoreOpen(false) }} style={StyleSheet.absoluteFillObject} />
                    {moreOpen && <View style={[styles.floatingMenu, styles.floatingTopMenu]}>
                        <ScrollView showsVerticalScrollIndicator={false}>
                            {([
                                ['Move to', FolderInput], ['Label', Tag], ['Mark as unimportant', Flag], ['Snooze', Bell], ['Add to reminders', CircleHelp],
                                ['Ignore', VolumeX], [lightMessage ? 'View in dark theme' : 'View in light theme', Sun], ['Print', Printer], [autoFit ? 'Undo auto-fit' : 'Auto-fit', Languages],
                                ['Report spam', ShieldAlert], ['Report illegal content', ShieldAlert],
                            ] as const).map(([label, Icon], index) => <Pressable key={label} accessibilityRole='button' onPress={() => moreAction(label)} style={[styles.readerMenuRow, index === 5 || index === 9 ? styles.readerMenuDivider : undefined]}>
                                <Icon color={label.startsWith('Report') ? theme.danger : theme.textMuted} size={19} /><Text style={[styles.readerMenuLabel, label.startsWith('Report') && { color: theme.danger }]}>{label}</Text>
                            </Pressable>)}
                        </ScrollView>
                    </View>}
                    {senderMoreOpen && <View style={[styles.floatingMenu, styles.floatingSenderMenu]}>{([
                        ['Reply', ArrowLeft, () => { setSenderMoreOpen(false); compose('reply') }],
                        ['Forward', Forward, () => { setSenderMoreOpen(false); compose('forward') }],
                        ['Print', Printer, () => { setSenderMoreOpen(false); void printMessage().catch(cause => Alert.alert('Unable to print message', errorMessage(cause))) }],
                        ['Block sender', VolumeX, () => { setSenderMoreOpen(false); void action('ignore') }],
                        ['Report spam', ShieldAlert, () => { setSenderMoreOpen(false); void action('junk') }],
                    ] as Array<[string, typeof ArrowLeft, () => void]>).map(([label, Icon, onPress]) => <Pressable key={label} accessibilityRole='button' onPress={onPress} style={styles.senderMenuOption}><Icon color={theme.textMuted} size={17} /><Text style={styles.readerMenuLabel}>{label}</Text></Pressable>)}</View>}
                </View>
            </Modal>
            <Modal visible={encryptionHelpOpen} animationType='fade' transparent presentationStyle='overFullScreen' onRequestClose={() => setEncryptionHelpOpen(false)}>
                <View style={styles.helpModalBackdrop}>
                    <View style={styles.helpModalCard}>
                        <View style={styles.helpModalHeader}><View style={styles.helpModalIcon}><LockKeyhole color={theme.success} size={20} /></View><Pressable accessibilityRole='button' accessibilityLabel='Close encryption information' onPress={() => setEncryptionHelpOpen(false)} style={styles.previewControl}><X color={theme.text} size={20} /></Pressable></View>
                        <Text style={styles.helpModalTitle}>Email transport encryption</Text>
                        <Text style={styles.helpModalBody}>Transport Layer Security (TLS) protects an email while it travels between mail servers that support encryption. It does not encrypt message contents end to end; the sender’s and recipient’s mail providers may still access the message.</Text>
                        <Text style={styles.helpModalBody}>{selectedMessage?.transportSecurity.status === 'encrypted' ? `This message reports ${selectedMessage.transportSecurity.protocol || 'TLS'} transport encryption${selectedMessage.transportSecurity.cipher ? ` with ${selectedMessage.transportSecurity.cipher}` : ''}.` : 'The mail service did not report encryption details for this message.'}</Text>
                        <PillButton label='Done' onPress={() => setEncryptionHelpOpen(false)} />
                    </View>
                </View>
            </Modal>
            <Modal visible={translationInfoOpen} animationType='fade' transparent presentationStyle='overFullScreen' onRequestClose={() => setTranslationInfoOpen(false)}>
                <View style={styles.helpModalBackdrop}>
                    <View style={styles.helpModalCard}>
                        <View style={styles.helpModalHeader}><View style={styles.helpModalIcon}><Languages color={theme.accent} size={20} /></View><Pressable accessibilityRole='button' accessibilityLabel='Close translation information' onPress={() => setTranslationInfoOpen(false)} style={styles.previewControl}><X color={theme.text} size={20} /></Pressable></View>
                        <Text style={styles.helpModalTitle}>About translation</Text>
                        <Text style={styles.helpModalBody}>The email is sent encrypted to an anonymous Hanasand AI chat for translation. The contents are not readable by anyone else than you, and never stored in history.</Text>
                        <PillButton label='Done' onPress={() => setTranslationInfoOpen(false)} />
                    </View>
                </View>
            </Modal>
        </>
    )
}

function createStyles(theme: ThemePalette) {
    return StyleSheet.create({
        input: { minHeight: 46, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised, paddingHorizontal: 14, color: theme.text, fontSize: 15 } as const,
        stack: { gap: spacing.sm, marginTop: spacing.md },
        row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md } as const,
        message: { gap: 5, paddingVertical: spacing.md, borderBottomWidth: 1, borderColor: theme.surfaceBorderSoft },
        mailControls: { gap: 7, marginBottom: 2 },
        headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
        readerBack: { width: 42, height: 42, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.surfaceBorderSoft },
        readerToolbar: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 7, height: 42, borderRadius: 23, backgroundColor: theme.surfaceStrong, borderWidth: 1, borderColor: theme.surfaceBorderSoft },
        readerToolbarButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
        moreActionsCard: { paddingVertical: 6 },
        readerMenuRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 15, paddingHorizontal: 8 },
        readerMenuDivider: { borderTopWidth: 1, borderTopColor: theme.surfaceBorderSoft, marginTop: 5, paddingTop: 5 },
        readerMenuLabel: { color: theme.text, fontSize: 15, flex: 1 },
        subjectBlock: { gap: 8, paddingHorizontal: 3, paddingTop: 2, paddingBottom: spacing.xs },
        subjectHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
        readerSubject: { color: theme.text, fontSize: 22, lineHeight: 29, fontWeight: '600', flex: 1 },
        favoriteButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
        folderChip: { color: theme.textMuted, fontSize: 12, alignSelf: 'flex-start', borderRadius: 10, overflow: 'hidden', backgroundColor: theme.surfaceStrong, paddingHorizontal: 9, paddingVertical: 4 },
        messageOuterCard: { padding: 12, gap: 2 },
        senderHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
        senderMeta: { flex: 1, minWidth: 0, gap: 0 },
        senderHeadline: { color: theme.text, fontWeight: '600', fontSize: 14 },
        senderDate: { color: theme.textSoft, fontSize: 11, lineHeight: 14, marginTop: 0 },
        senderMenu: { alignSelf: 'flex-end', minWidth: 190, borderRadius: 14, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.surface, paddingHorizontal: 9, paddingVertical: 5 },
        senderMenuOption: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8 },
        smallIconButton: { width: 32, height: 34, alignItems: 'center', justifyContent: 'center' },
        recipientsToggle: { minHeight: 20, flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 48, paddingRight: 4 },
        recipientSummary: { flex: 1, minWidth: 0, marginTop: 0 },
        senderDetails: { gap: 13, padding: 12, borderRadius: 15, backgroundColor: theme.surfaceStrong },
        detailRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
        detailLabel: { width: 68, color: theme.textSoft, fontSize: 12 },
        detailValue: { color: theme.textMuted, fontSize: 12, lineHeight: 17, flex: 1 },
        encryptionRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderTopWidth: 1, borderTopColor: theme.surfaceBorderSoft, paddingTop: 12 },
        helpLink: { color: theme.accent, fontSize: 12, marginTop: 4, textDecorationLine: 'underline' },
        reactionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
        reactionButton: { width: 37, height: 37, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceStrong, borderRadius: 19 },
        reactionSelected: { borderWidth: 1, borderColor: theme.accent },
        reactionEmoji: { fontSize: 20 },
        reactionCount: { position: 'absolute', right: -3, bottom: -3, minWidth: 15, textAlign: 'center', borderRadius: 8, overflow: 'hidden', backgroundColor: theme.surface, color: theme.textMuted, fontSize: 9, paddingHorizontal: 2 },
        reminderList: { gap: spacing.sm },
        reminderCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        completeReminder: { width: 36, height: 36, borderRadius: 18, backgroundColor: theme.surfaceStrong, alignItems: 'center', justifyContent: 'center' },
        translationCard: { minHeight: 49, flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 12, backgroundColor: theme.surfaceStrong, paddingHorizontal: 10 },
        translationAction: { flex: 1, minHeight: 48, justifyContent: 'center' },
        translationLabel: { color: theme.text, fontSize: 12 },
        translationInfo: { width: 26, height: 38, alignItems: 'center', justifyContent: 'center' },
        translationNever: { color: theme.accent, fontSize: 12, fontWeight: '600', paddingHorizontal: 4 },
        closeTranslation: { width: 28, height: 36, alignItems: 'center', justifyContent: 'center' },
        bodyCard: { backgroundColor: theme.backgroundRaised, borderRadius: 12, padding: 12, minHeight: 90 },
        lightBodyCard: { backgroundColor: '#f3f3f4' },
        bodyText: { color: theme.text, fontSize: 16, lineHeight: 24 },
        lightBodyText: { color: '#171719' },
        readerDockOverlay: { position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: 96, gap: 8, zIndex: 5 },
        readerAttachmentDock: { borderRadius: 18, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised, paddingHorizontal: 9, paddingTop: 5, paddingBottom: 8, gap: 3 },
        attachmentControls: { flexDirection: 'row', alignItems: 'center', minHeight: 38, gap: 18, paddingHorizontal: 5 },
        attachmentControl: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
        attachmentControlLabel: { color: theme.textMuted, fontSize: 12, fontWeight: '600' },
        collapseAttachments: { marginLeft: 'auto', width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
        attachmentStrip: { gap: 9, paddingBottom: 3 },
        attachmentTile: { width: 142, minHeight: 110, borderRadius: 13, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.surface, padding: 7, gap: 3, overflow: 'hidden' },
        attachmentThumbnail: { width: '100%', height: 72, borderRadius: 8, backgroundColor: theme.surfaceStrong },
        attachmentTileSelected: { borderColor: theme.accent, backgroundColor: theme.surfaceStrong },
        attachmentTileName: { color: theme.text, fontSize: 12, fontWeight: '500' },
        bottomReplyActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
        bottomMailButton: { flex: 1, minWidth: 0, height: 46, paddingHorizontal: 6, flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: theme.surfaceStrong, borderWidth: 1, borderColor: theme.surfaceBorder },
        bottomMailLabel: { color: theme.text, fontSize: 14, fontWeight: '600', flexShrink: 1 },
        bottomEmojiButton: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: theme.surfaceStrong, borderWidth: 1, borderColor: theme.surfaceBorderSoft },
        previewScreen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: spacing.lg, paddingTop: 48, paddingBottom: 28, justifyContent: 'space-between' },
        previewToolbar: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
        previewControl: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceStrong, borderWidth: 1, borderColor: theme.surfaceBorderSoft },
        previewControlDisabled: { opacity: 0.35 },
        previewFilename: { color: theme.text, fontSize: 13, flex: 1, textAlign: 'center' },
        previewImageArea: { flex: 1, alignItems: 'center', justifyContent: 'center', marginVertical: spacing.md },
        previewImage: { width: '100%', height: '100%' },
        previewFileFallback: { alignItems: 'center', justifyContent: 'center', gap: spacing.md },
        previewNavigation: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24 },
        previewCount: { color: theme.textMuted, fontSize: 13, minWidth: 74, textAlign: 'center' },
        menuOverlayRoot: { flex: 1 },
        floatingMenu: { position: 'absolute', right: spacing.lg, width: 264, maxHeight: '70%', borderRadius: 18, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised, paddingHorizontal: 10, paddingVertical: 6, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 14 },
        floatingTopMenu: { top: 96 },
        floatingSenderMenu: { top: 300 },
        helpModalBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, backgroundColor: 'rgba(0,0,0,0.62)' },
        helpModalCard: { width: '100%', maxWidth: 480, gap: spacing.md, borderRadius: 24, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised, padding: spacing.lg },
        helpModalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
        helpModalIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceStrong },
        helpModalTitle: { color: theme.text, fontSize: 19, fontWeight: '700' },
        helpModalBody: { color: theme.textMuted, fontSize: 14, lineHeight: 21 },
        moveHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
        moveTitle: { color: theme.text, fontWeight: '700', fontSize: 15 },
        labelForm: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: spacing.md },
        searchField: { minHeight: 50, borderRadius: 25, backgroundColor: theme.surfaceStrong, borderWidth: 1, borderColor: theme.surfaceBorderSoft, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 11 },
        searchInput: { flex: 1, minHeight: 48, color: theme.text, fontSize: 15, paddingVertical: 0 },
        searchAction: { color: theme.accent, fontSize: 13, fontWeight: '700', paddingVertical: 8 },
        clearSearch: { color: theme.textMuted, fontSize: 26, lineHeight: 28, paddingHorizontal: 3 },
        mailToolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 },
        selectorButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4 },
        accountLabel: { color: theme.textMuted, fontSize: 14, flexShrink: 1 },
        folderLabel: { color: theme.text, fontSize: 14, fontWeight: '600', flexShrink: 1 },
        folderPanel: { padding: 8, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.surface },
        folderOption: { minHeight: 42, borderRadius: 11, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
        folderOptionSelected: { backgroundColor: theme.surfaceStrong },
        folderOptionLabel: { color: theme.textMuted, fontSize: 14 },
        folderOptionLabelSelected: { color: theme.text, fontWeight: '700' },
        folderUnread: { color: theme.accentAlt, fontSize: 12, fontWeight: '700' },
        newFolderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, marginTop: 4, borderTopWidth: 1, borderColor: theme.surfaceBorderSoft },
        messageList: { marginHorizontal: -spacing.lg, gap: 0 },
        emptyState: { minHeight: 250, justifyContent: 'center', alignItems: 'center', gap: 10, paddingHorizontal: spacing.xl },
        emptyTitle: { color: theme.text, fontSize: 17, fontWeight: '700' },
        messageRow: { minHeight: 78, borderBottomWidth: 1, borderBottomColor: theme.surfaceBorderSoft, backgroundColor: 'transparent', flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: spacing.md, paddingVertical: 11, gap: 11 },
        messageRowPressed: { backgroundColor: theme.surfaceStrong },
        unreadMessageRow: { backgroundColor: 'transparent' },
        avatar: { width: 40, height: 40, borderRadius: 20, marginTop: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceStrong },
        unreadAvatar: { backgroundColor: theme.surfaceStrong },
        avatarText: { color: theme.accentAlt, fontSize: 18, fontWeight: '700' },
        messageContent: { flex: 1, minWidth: 0, gap: 2 },
        messageTopline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
        sender: { flex: 1, color: theme.textMuted, fontSize: 13, fontWeight: '500' },
        messageTime: { color: theme.textSoft, fontSize: 11, fontWeight: '500' },
        subject: { color: theme.textMuted, fontSize: 13, fontWeight: '500' },
        unreadText: { color: theme.text, fontWeight: '700' },
        preview: { color: theme.textSoft, fontSize: 12, lineHeight: 17 },
        attachmentHint: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
        attachmentText: { color: theme.textSoft, fontSize: 10 },
        loadMore: { paddingVertical: spacing.md, alignItems: 'center' },
        muted: { color: theme.textMuted, lineHeight: 21 },
        caption: { color: theme.textSoft, fontSize: 12, marginTop: spacing.sm },
    })
}
