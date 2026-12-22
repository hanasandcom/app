export type RouteShortcut = {
    title: string
    path: string
    summary: string
    category: string
}

export type OrganizationSection = 'Overview' | 'Team' | 'Settings'

export type RootTabParamList = {
    Home: { quickPrompt?: string } | undefined
    Profile: { section?: 'Profile' | 'Security' | 'Sessions' | 'SSH keys' | 'Support' } | undefined
    Mail: { quickSearch?: string; mailboxUser?: string; mailboxId?: string; messageId?: string } | undefined
    Intelligence: undefined
    Scan: undefined
    Notes: undefined
    Images: undefined
    VirtualMachines: undefined
    Automations: { section?: 'health' | 'cron'; automationId?: string; handoffId?: number } | undefined
    Explore: undefined
    Organizations: { section?: OrganizationSection } | undefined
    Watchlists: undefined
    WorkspacePage: { path: string; title: string }
    Tools: { query?: string; caseId?: string; handoffId?: number; tool: 'virtual-machines' | 'monitoring-cases' | 'system-overview' | 'system-containers' | 'articles' | 'thoughts' | 'organization-privacy' | 'thesis' | 'load-tests' | 'user-management' | 'findings' | 'actors' | 'latest-activity' | 'ti-runs' | 'ti-sources' | 'rule-tuning' | 'api-reference' | 'openapi-json' | 'support-desk' | 'organization-directory' | 'delivery-history' | 'integrations' | 'ai-metrics' | 'traffic-map' | 'traffic-blocklist' | 'traffic-overview' | 'traffic-recent' | 'rate-limits' | 'database' | 'backups' | 'threat-search' | 'password-check' | 'subscription' | 'host-updates' | 'hosts' | 'intel-profiles' | 'delivery-health' | 'api-keys' | 'service-accounts' | 'rules-match' | 'rules-analysis' | 'rules-detection' | 'sandbox' | 'security-scanner' }
}

export type AppSettings = {
    themeMode: 'obsidian' | 'graphite' | 'light'
    workspaceMode: 'coding' | 'daily'
    language: 'en' | 'nb' | 'es'
    siteBaseUrl: string
    apiBaseUrl: string
    selectedOrganizationId?: string
    cdnBaseUrl: string
    authToken: string
    authTokenExpiresAt?: string
    userId: string
    impersonationToken: string
    impersonatingUserId: string
    impersonatingUserName: string
    codexUrl: string
    codexApiPath: string
    desktopAgentBaseUrl: string
    vpnUrlScheme: string
    remoteDesktopHost: string
    remoteDesktopUser: string
    vncHost: string
    serverBaseUrl: string
    serverStartPath: string
    serverStopPath: string
    serverLogsPath: string
}

export type HanasandAuthSession = {
    id: string
    name?: string
    avatar?: string | null
    roles?: string[]
    token: string
    expiresAt?: string
}

export type MailAddress = {
    email: string
    name?: string
}

export type MailMessageSummary = {
    id: string
    subject: string
    preview: string
    receivedAt: string
    from: MailAddress[]
    to: MailAddress[]
    hasAttachment: boolean
    isRead: boolean
    isFlagged: boolean
}

export type MailMessage = MailMessageSummary & {
    textBody: string
    htmlBody: string
}

export type MailboxItem = {
    id: string
    name: string
    role?: string
    unreadEmails?: number
}

export type MailOverview = {
    mailboxUser: string
    mailboxAddress: string
    accessibleAccounts: Array<{ id: string; name: string; address: string }>
    mailboxes: MailboxItem[]
    selectedMailboxId: string | null
    messages: MailMessageSummary[]
    selectedMessage: MailMessage | null
}

export type MailSendResult = {
    ok: boolean
    mailboxUser: string
    sentMailboxId: string | null
    sentMessageId: string | null
}

export type ScannerPage = {
    id: string
    uri: string
    createdAt: number
}

export type SwipeDecision = 'keep' | 'discard'

export type ImageReviewAsset = {
    id: string
    uri: string
    filename?: string
    width: number
    height: number
    creationTime?: number
}

export type SavedMailboxConnection = {
    id: string
    label: string
    email: string
    imapHost: string
    smtpHost: string
}

export type AiChatMessage = {
    id: string
    role: 'user' | 'assistant'
    content: string
    createdAt: number
    error?: boolean
    pending?: boolean
    durationMs?: number
    thoughtSummary?: string
    toolProgressLabel?: string
    toolActivities?: AiToolActivity[]
    fileSummaries?: AiFileSummary[]
    imageNames?: string[]
    artifacts?: AiStructuredArtifact[]
}

export type AiMailAddress = { name?: string; email?: string }
export type AiMailSearchResult = {
    messageId: string
    mailboxUser: string
    mailboxId?: string
    mailboxName?: string
    subject: string
    from: AiMailAddress[]
    receivedAt?: string
    preview?: string
    hasAttachment?: boolean
}
export type AiStructuredArtifact =
    | import('./lib/visualization').Visualization
    | { type: 'app_navigation'; data: { destination: string; label: string } }
    | { type: 'host_power_preview'; data: { host: { id: string; displayName: string }; action: 'poweroff' | 'reboot'; runningVmCount: number; unverifiedVmCount: number; checkedAt: string } }
    | { type: 'desktop_required'; data: { capability: 'native_app' | 'local_file' | 'screen_control' } }
    | { type: 'mail_search_results'; data: { query: string; searchTruncated?: boolean; results: AiMailSearchResult[] } }
    | { type: 'mail_message'; data: { messageId: string; mailboxUser: string; mailboxId?: string; subject: string; from: AiMailAddress[]; to: AiMailAddress[]; receivedAt?: string; text: string; attachments: Array<{ blobId?: string; name: string; type: string; size: number }> } }

export type AiToolUseSummary = {
    id?: string
    name: string
    summary?: string
    durationMs?: number
    state?: 'running' | 'completed' | 'error'
    targets?: AiToolTargetSummary[]
}

export type AiToolActivity = {
    id?: string
    label: string
    state?: 'running' | 'completed' | 'error'
    updatedAt?: number
    targets?: AiToolTargetSummary[]
}

export type AiToolTargetSummary = {
    id: string
    name: string
    type: 'vm' | 'host'
    state?: string
    detail?: string
    canManage?: boolean
}

export type AiFileSummary = {
    path: string
    summary?: string
    additions?: number
    deletions?: number
}

export type AiRunDetails = {
    message: string
    durationMs?: number
    thoughtSummary?: string
    toolUses?: AiToolUseSummary[]
    fileSummaries?: AiFileSummary[]
    artifacts?: AiStructuredArtifact[]
}

export type AuthenticatorEntry = {
    id: string
    label: string
    issuer?: string
    account?: string
    secret: string
    digits: number
    period: number
}

export type GptClient = {
    name: string
    model?: {
        tps?: number
        status?: string
    }
}

export type ShareSummary = {
    id: string
    alias?: string | null
    path?: string | null
    name?: string | null
    timestamp?: string
    content?: string
    locked?: boolean
    parent?: string | null
    type?: string | null
}

export type ShareTreeItem = {
    id: string
    name: string
    alias?: string | null
    parent?: string | null
    type: 'file' | 'folder'
    children?: ShareTreeItem[]
}

export type Note = {
    id: string
    title: string
    content: string
    source: string
    owner_id: string
    created_at: string
    updated_at: string
}

export type DashboardRole = {
    id: string
    name?: string
    description?: string
    priority?: number
}

export type DashboardUserRoleAssignment = {
    id: string
    roleId: string
    name?: string
    priority?: number
}

export type DashboardUser = {
    id: string
    name?: string
    active?: boolean
    role?: string
    roles?: DashboardRole[]
    highestRolePriority?: number
}

export type DesktopAgentStatus = {
    ok: boolean
    agent?: string
    hostname?: string
    platform?: string
    user?: string
    cwd?: string
    uptimeSeconds?: number
    timestamp?: string
    message?: string
    screenCaptureAllowed?: boolean
    accessibilityAllowed?: boolean
}

export type DesktopAgentPresence = {
    deviceId: string
    deviceName?: string
    endpoints: string[]
    tlsCertificateSha256: string | null
    updatedAt?: string
    expiresAt?: string
}

export type DesktopScreenshot = {
    ok: boolean
    message?: string
    mimeType?: string
    imageBase64?: string
}

export type AutomationMonitoringType = 'fetch' | 'post' | 'tcp' | 'ssh' | 'json' | 'push'
export type AutomationActionType = 'agent_prompt' | 'echo' | 'mail_health_check' | 'system_alert' | 'organization_report'
export type AutomationJsonRule = { path: string; operator: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'ne'; value: number | boolean | string; aggregate: 'max' | 'min' | 'avg' | 'first' }

export type AgentAutomation = {
    id: string
    name: string
    prompt: string
    targetUrl: string | null
    monitoringType: AutomationMonitoringType
    jsonRule: AutomationJsonRule | null
    followRedirects: boolean
    userAgent: string | null
    expectedDown: boolean
    upsideDown: boolean
    timeoutSeconds: number
    retryCount: number
    organizationId: string | null
    notificationDestinations: string[]
    notifyWarnings: boolean
    scheduleKind: 'once' | 'interval'
    intervalMinutes: number | null
    runAt: string | null
    status: 'active' | 'paused' | 'archived'
    actionType: AutomationActionType
    timezone: string
    modelName: string | null
    notifyOn: 'never' | 'failure' | 'always'
    nextRunAt: string | null
    lastRunAt: string | null
    lastCompletedAt: string | null
    lastStatus: string | null
    lastResult: string | null
    lastError: string | null
    consecutiveFailures: number
    pausedReason: string | null
    runCount: number
    createdAt: string
    updatedAt: string
}

export type AgentAutomationRun = {
    id: string
    automationId: string
    status: 'running' | 'completed' | 'failed'
    result: string | null
    error: string | null
    provider: string | null
    model: string | null
    startedAt: string
    completedAt: string | null
    durationMs: number | null
}

export type AgentAutomationPayload = {
    name: string
    prompt: string
    targetUrl?: string | null
    monitoringType?: AutomationMonitoringType
    jsonRule?: AutomationJsonRule | null
    followRedirects?: boolean
    userAgent?: string | null
    expectedDown?: boolean
    upsideDown?: boolean
    timeoutSeconds?: number | null
    retryCount?: number | null
    organizationId?: string | null
    notificationDestinations?: string[]
    notifyWarnings?: boolean
    scheduleKind: 'once' | 'interval'
    intervalMinutes?: number | null
    runAt?: string | null
    status: 'active' | 'paused'
    actionType: AutomationActionType
    timezone?: string
    modelName?: string | null
    notifyOn?: 'never' | 'failure' | 'always'
}

export type ManagedCronJob = {
    id: string
    name: string
    description: string
    defaultSchedule: string
    command: string
    host: string
    logPath?: string
    schedule: string
    enabled: boolean
    installed: boolean
    lastLogLine: string | null
    lastLogAt: string | null
}
