import { ApplicationsScreen } from './ApplicationsScreen'
import { OperationsScreen } from './OperationsScreen'
import { accountToolKey } from '../lib/account-system-tools'
import { StudioScreen } from './StudioScreen'
import { FindingsScreen } from './FindingsScreen'
import { UserManagementScreen } from './UserManagementScreen'
import { LoadTestsScreen } from './LoadTestsScreen'
import ThesisScreen from './ThesisScreen'
import { OrganizationPrivacyScreen } from './OrganizationPrivacyScreen'
import ArticlesScreen from './ArticlesScreen'
import ThoughtsScreen from './ThoughtsScreen'
import { SystemScreen } from './SystemScreen'
import { CasesScreen } from './CasesScreen'
import { RuleTuningScreen } from './RuleTuningScreen'
import { ApiReferenceScreen } from './ApiReferenceScreen'
import { SupportDeskScreen } from './SupportDeskScreen'
import { OrganizationDirectoryScreen } from './OrganizationDirectoryScreen'
import { DeliveryHistoryScreen } from './DeliveryHistoryScreen'
import { IntegrationsScreen } from './IntegrationsScreen'
import { AiMetricsScreen } from './AiMetricsScreen'
import type { WebsiteCaseRef } from '../lib/workspace-links'
import { TrafficMapScreen } from './TrafficMapScreen'
import { TrafficScreen } from './TrafficScreen'
import { RateLimitsScreen } from './RateLimitsScreen'
import { DatabaseScreen } from './DatabaseScreen'
import { BackupsScreen } from './BackupsScreen'
import type { AppSettings, RootTabParamList } from '../types'
import { ThreatSearchScreen } from './ThreatSearchScreen'
import { PasswordCheckScreen } from './PasswordCheckScreen'
import { SubscriptionScreen } from './SubscriptionScreen'
import { HostUpdatesScreen } from './HostUpdatesScreen'
import { IntelligenceScreen } from './IntelligenceScreen'
import { RulesScreen } from './RulesScreen'
import { OrganizationApiKeysScreen } from './OrganizationApiKeysScreen'
import { ServiceAccountsScreen } from './ServiceAccountsScreen'
import { TrafficBlocklistScreen } from './TrafficBlocklistScreen'
import { TiCollectionRunsScreen } from './TiCollectionRunsScreen'
import { TiSourcesScreen } from './TiSourcesScreen'
import { SandboxScreen } from './SandboxScreen'
import { SecurityScannerScreen } from './SecurityScannerScreen'

export function NativeToolsScreen({ settings, tool, onApplications, onResume, onWebsite, canEditStudio, onSelectOrganization, onConfigureDelivery, onOpenCase, onViewAiLogs, onOpenVms, onOpenHealthCheck, onOpenIntelligenceCases, onOpenActor, onOpenApiJson, initialQuery, initialCaseId }: {
    onApplications?: () => void
    onResume?: (id: string) => void; onWebsite?: (path: string) => void
    settings: AppSettings; canEditStudio?: boolean; tool: RootTabParamList['Tools']['tool']
    onSelectOrganization: (id: string) => void; onConfigureDelivery: () => void
    onOpenCase: (ref: WebsiteCaseRef) => void; onViewAiLogs: (containerName?: string) => void; onOpenVms: () => void
    onOpenHealthCheck: (id: string) => void; onOpenIntelligenceCases: () => void
    onOpenActor: (name: string) => void
    onOpenApiJson: () => void; initialQuery?: string; initialCaseId?: string
}) {
    switch (tool) {
        case 'applications':
        case 'service-alerts': return <ApplicationsScreen settings={settings} alerts={tool === 'service-alerts'}
            deployment={initialQuery} openWebsite={onWebsite} onOpenVms={onOpenVms} />
        case 'timeline':
        case 'deployments':
        case 'infrastructure': return <OperationsScreen key={accountToolKey(settings)+tool} settings={settings} tool={tool} onResume={onResume}
            onApplications={onApplications} onWebsite={onWebsite} onOpenVms={onOpenVms} onViewAiLogs={onViewAiLogs}/>
        case 'monitoring-cases': return <CasesScreen settings={settings} initialCaseId={initialCaseId} onOpenHealth={onOpenHealthCheck} onOpenIntelligence={onOpenIntelligenceCases} />
        case 'system-overview': return <SystemScreen settings={settings} mode='overview' onOpenLogs={onViewAiLogs} onOpenVms={onOpenVms} />
        case 'system-containers': return <SystemScreen settings={settings} mode='containers' onOpenLogs={onViewAiLogs} onOpenVms={onOpenVms} />
        case 'articles': return <ArticlesScreen settings={settings} />
        case 'thoughts': return <ThoughtsScreen settings={settings} />
        case 'organization-privacy': return <OrganizationPrivacyScreen settings={settings} />
        case 'thesis': return <ThesisScreen settings={settings} initialSheet={initialQuery} />
        case 'load-tests': return <LoadTestsScreen settings={settings} />
        case 'user-management': return <UserManagementScreen settings={settings} onSelectOrganization={onSelectOrganization} />
        case 'findings': return <FindingsScreen settings={settings} onOpenCase={ref => onOpenCase({ ...ref, route: 'alert_queue' })} onOpenActor={onOpenActor} />
        case 'actors': return <IntelligenceScreen settings={settings} mode='profiles' title='Actors' />
        case 'latest-activity': return <IntelligenceScreen settings={settings} mode='activity' title='Latest Activity' />
        case 'rule-tuning': return <RuleTuningScreen settings={settings} />
        case 'api-reference': return <ApiReferenceScreen settings={settings} mode='reference' onOpenJson={onOpenApiJson} />
        case 'openapi-json': return <ApiReferenceScreen settings={settings} mode='json' onOpenJson={onOpenApiJson} />
        case 'support-desk': return <SupportDeskScreen settings={settings} />
        case 'organization-directory': return <OrganizationDirectoryScreen settings={settings} onSelectOrganization={onSelectOrganization} />
        case 'delivery-history': return <DeliveryHistoryScreen settings={settings} onConfigure={onConfigureDelivery} onOpenCase={onOpenCase} />
        case 'integrations': return <IntegrationsScreen settings={settings} />
        case 'ai-metrics': return <AiMetricsScreen settings={settings} onViewLogs={onViewAiLogs} />
        case 'traffic-map': return <TrafficMapScreen settings={settings} />
        case 'traffic-blocklist': return <TrafficBlocklistScreen settings={settings} />
        case 'ti-runs': return <TiCollectionRunsScreen settings={settings} />
        case 'ti-sources': return <TiSourcesScreen settings={settings} />
        case 'traffic-overview': return <TrafficScreen settings={settings} mode='overview' />
        case 'traffic-recent': return <TrafficScreen settings={settings} mode='recent' />
        case 'rate-limits': return <RateLimitsScreen settings={settings} />
        case 'database': return <DatabaseScreen settings={settings} />
        case 'backups': return <BackupsScreen settings={settings} />
        case 'threat-search': return <ThreatSearchScreen settings={settings} initialQuery={initialQuery} />
        case 'password-check': return <PasswordCheckScreen settings={settings} />
        case 'subscription': return <SubscriptionScreen settings={settings} />
        case 'host-updates': return <HostUpdatesScreen settings={settings} />
        case 'studio': return <StudioScreen settings={settings} canEdit={!!canEditStudio} />
        case 'delivery-health': return <IntelligenceScreen settings={settings} mode='timeliness' />
        case 'rules-match': return <RulesScreen settings={settings} category='match' />
        case 'rules-analysis': return <RulesScreen settings={settings} category='analysis' />
        case 'rules-detection': return <RulesScreen settings={settings} category='detection' />
        case 'api-keys': return <OrganizationApiKeysScreen settings={settings} />
        case 'service-accounts': return <ServiceAccountsScreen settings={settings} />
        case 'sandbox': return <SandboxScreen settings={settings} />
        case 'security-scanner': return <SecurityScannerScreen settings={settings} />
    }
}
