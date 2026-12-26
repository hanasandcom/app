import type { OrganizationRule } from './organization-rules'

const commands: Record<string, string> = {
    id: 'Shows user and group IDs used to check file permissions.',
    whoami: 'Shows which account the current process runs as.',
    hostname: 'Shows the computer’s name on the network.',
    uname: 'Reports system details such as the kernel release and CPU architecture.',
    arp: 'Lists the hardware addresses cached for nearby IP addresses.',
    dig: 'Queries DNS records for a domain.',
    dsquery: 'Finds users, computers and other objects in Active Directory.',
    env: 'Shows environment variables or starts a program with different settings.',
    getent: 'Looks up accounts, groups or hosts in system directories.',
    groups: 'Lists the groups a user belongs to.',
    host: 'Looks up DNS names and addresses.',
    ifconfig: 'Shows or changes network interface settings.',
    ip: 'Shows or changes network addresses, interfaces and routes.',
    last: 'Lists past logins, logouts and restarts.',
    lastlog: 'Shows when each account last signed in.',
    lsof: 'Lists files and network connections opened by processes.',
    net: 'Manages Windows accounts, shares and services.',
    netstat: 'Lists connections, listening ports and network statistics.',
    nltest: 'Checks Windows domain controllers and trust relationships.',
    nslookup: 'Queries DNS to resolve a name or IP address.',
    printenv: 'Prints environment variables available to a process.',
    ps: 'Lists running processes and their owners.',
    pstree: 'Shows which processes launched other processes.',
    quser: 'Lists signed-in Windows users and their session states.',
    qwinsta: 'Lists Windows remote desktop sessions and listeners.',
    route: 'Shows or changes the routes used to reach other networks.',
    ss: 'Shows open sockets, listening ports and active connections.',
    systeminfo: 'Lists Windows version, hardware and installed updates.',
    tasklist: 'Lists running Windows processes and their memory use.',
    top: 'Shows live CPU and memory use by process.',
    tracepath: 'Shows network hops and the largest packet size along the route.',
    traceroute: 'Shows network hops and response times to a destination.',
    uptime: 'Shows how long the host has run and its recent load.',
    w: 'Lists signed-in users and their current commands.',
    who: 'Lists active login sessions and when they started.',
}
const summaries: Record<string, string> = {
    'network.signature_alert': 'An intrusion sensor matched traffic to a network signature.',
    'vulnerability.cve_asset_context': 'Matches scanner findings that identify a CVE, host and software version.',
    'database.mongodb_enumeration': 'Lists MongoDB databases, collections, users or roles.',
    'application.headers_already_sent': 'The API tried to send a second response to one request.',
    'cdn.successful_cache_refresh': 'Counts completed CDN cache refreshes.',
    'cdn.telemetry_deliveries': 'Counts successful traffic reports and drops the routine delivery logs.',
    'model.verified_discovery_probes': 'Archives signed model inventory checks separately.',
    'model.local_health_checks': 'Counts successful local GET /v1/models checks and drops their logs.',
    'postgresql.readiness_audit': 'Groups four audit events from one PostgreSQL health check.',
    'postgresql.readiness_sessions': 'Groups the connection and disconnect logs for each local pg_isready check.',
    'ssh.completed_session_windows': 'Groups SSH window updates and keeps login and disconnect records.',
    'ssh.transport_debug': 'Groups repeated SSH flow-control messages from the same process.',
    'http.duplicate_ingestion_records': 'Keeps one copy of each identical log upload request.',
    'http.log_ingest_access': 'Counts successful internal log uploads.',
    'http.routine_access': 'Counts routine GET requests by IP and flags more than 50 per minute.',
    'http.self_ingestion_success': 'Drops successful reports about the log collector’s own uploads.',
    'mongodb.cashflow_connections': 'Counts successful MongoDB pings by client and database.',
    'system.completed_telemetry_cycles': 'Groups readings from one completed host monitoring cycle.',
    'collector.routine_executions': 'Counts successful journalctl and ausearch runs by the log collector.',
    'proxy.redundant_connections': 'Drops duplicate connection notices after saving the matching request.',
    'security.event_evidence': 'Prevents drop rules from discarding security alerts and failure evidence.',
}
export function ruleCopy(rule: OrganizationRule) {
    if (rule.source && rule.source !== 'hanasand') return rule
    const id = rule.id.replace(/\.v1$/, '')
    const command = /^process\.recon\.(\w+)$/.exec(id)?.[1]
    if (command && commands[command] && rule.explanation.startsWith('The ' + command + ' command was executed.')) {
        return { ...rule, name: command, explanation: commands[command] }
    }
    const explanation = summaries[id]
    if (!explanation || (rule.recordId && rule.version !== '1')) return rule
    return { ...rule, explanation, name: id === 'vulnerability.cve_asset_context' ? 'Asset vulnerability' : rule.name }
}
