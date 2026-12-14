import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSelector } from 'react-redux'
import { toast } from 'react-hot-toast'
import api, { extractApiErrorMessage } from '../../api'
import {
    downloadMigrationErrors,
    dryRunMigration,
    getMigrationJob,
    getMigrationPresets,
    listMigrationJobs,
    pullFromConnector,
    rollbackMigrationJob,
    startMigration,
    uploadMigrationFiles,
} from '../../api/migration'
import { T } from '../../constants/theme'
import { useDialog } from '../../contexts/DialogContext'
import { isFeatureUnlockedStrict, resolveFeatureMeta, triggerUpgradePrompt } from '../../utils/licensing'
import AppIcon from '../ui/AppIcon'

const STEPS = [
    { id: 1, label: 'Source CRM', icon: 'hub' },
    { id: 2, label: 'Upload / Connect', icon: 'cloud_upload' },
    { id: 3, label: 'Field Mapping', icon: 'tune' },
    { id: 4, label: 'Owners & Stages', icon: 'account_tree' },
    { id: 5, label: 'Dry-Run & Quotas', icon: 'fact_check' },
    { id: 6, label: 'Run & History', icon: 'rocket_launch' },
]

const MODULE_LABELS = {
    ACCOUNTS: 'Accounts / Companies',
    LEADS: 'Leads',
    CONTACTS: 'Contacts',
    DEALS: 'Deals / Opportunities',
    DEAL_LINE_ITEMS: 'Deal Line Items',
    DEAL_STAGE_HISTORY: 'Deal Stage History',
    ACTIVITIES: 'Activities / Tasks',
    NOTES: 'Internal Notes',
    EMAIL_MESSAGES: 'Email History',
    WHATSAPP_MESSAGES: 'WhatsApp History',
    CALL_LOGS: 'Call Logs',
    DOCUMENTS: 'Documents & Attachments',
}

const TARGET_FIELDS_BY_MODULE = {
    ACCOUNTS: ['externalId', 'name', 'website', 'phone', 'industry', 'employeeRange', 'tag', 'gstin', 'stateName', 'stateCode', 'owner', 'customValuesJson'],
    LEADS: ['externalId', 'title', 'status', 'source', 'senderName', 'senderEmail', 'senderPhone', 'city', 'message', 'accountExternalId', 'accountName', 'owner', 'customValuesJson'],
    CONTACTS: ['externalId', 'firstName', 'lastName', 'fullName', 'email', 'phone', 'designation', 'accountExternalId', 'accountName', 'source', 'owner', 'customValuesJson'],
    DEALS: ['externalId', 'title', 'amount', 'pipeline', 'stage', 'expectedCloseDate', 'currency', 'exchangeRate', 'lostReason', 'lostReasonNote', 'accountExternalId', 'accountName', 'contactExternalId', 'contactEmailOrName', 'owner', 'customValuesJson'],
    DEAL_LINE_ITEMS: ['externalId', 'dealExternalId', 'itemName', 'description', 'quantity', 'unit', 'rate', 'discountPercent', 'gstRate', 'totalAmount', 'hsnCode'],
    DEAL_STAGE_HISTORY: ['externalId', 'dealExternalId', 'stage', 'enteredAt', 'leftAt'],
    ACTIVITIES: ['externalId', 'type', 'subject', 'description', 'scheduledAt', 'completed', 'outcome', 'accountExternalId', 'contactExternalId', 'dealExternalId', 'owner'],
    NOTES: ['externalId', 'content', 'dealExternalId', 'contactExternalId', 'leadExternalId', 'parentExternalId', 'parentType', 'owner'],
    EMAIL_MESSAGES: ['externalId', 'contactExternalId', 'contactEmail', 'fromEmail', 'toEmail', 'subject', 'body', 'direction', 'status', 'messageId', 'threadId', 'owner', 'createdAt'],
    WHATSAPP_MESSAGES: ['externalId', 'contactExternalId', 'contactPhone', 'direction', 'body', 'senderNumber', 'receiverNumber', 'messageSid', 'status'],
    CALL_LOGS: ['externalId', 'contactExternalId', 'contactName', 'direction', 'status', 'outcome', 'durationSeconds', 'fromNumber', 'toNumber', 'recordingUrl', 'notes', 'startedAt', 'endedAt', 'owner'],
    DOCUMENTS: ['externalId', 'name', 'description', 'relativeFilePath', 'fileType', 'dealExternalId', 'accountExternalId', 'contactExternalId', 'owner'],
}

const formatBytes = (bytes) => {
    const b = Number(bytes || 0)
    if (b < 1024) return `${b} B`
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
    return `${(b / (1024 * 1024)).toFixed(2)} MB`
}

export default function DataMigrationWizard({ compact = false }) {
    const { confirm } = useDialog()
    const role = useSelector(s => s.auth.role)
    const entitlements = useSelector(s => s.auth.entitlements)
    const isAdminOrAbove = role === 'COMPANY_SUPER_ADMIN' || role === 'ADMIN' || role === 'SUPER_ADMIN'
    const unlocked = isFeatureUnlockedStrict(entitlements, 'dataMigration', role)

    const [step, setStep] = useState(1)
    const [presets, setPresets] = useState([])
    const [jobs, setJobs] = useState([])
    const [sourceCrm, setSourceCrm] = useState('HUBSPOT')
    const [ingestionTab, setIngestionTab] = useState('FILE') // FILE | CONNECTOR
    const [selectedFiles, setSelectedFiles] = useState([])
    const [connectorForm, setConnectorForm] = useState({
        accessToken: '',
        instanceUrl: '',
        modules: ['ACCOUNTS', 'LEADS', 'CONTACTS', 'DEALS'],
        maxRecordsPerModule: 500,
    })
    const [showAccessToken, setShowAccessToken] = useState(false)

    const [analysis, setAnalysis] = useState(null)
    const [moduleConfigs, setModuleConfigs] = useState([])
    const [ownerMap, setOwnerMap] = useState({})
    const [defaultOwnerId, setDefaultOwnerId] = useState('')
    const [pipelineMap, setPipelineMap] = useState({})
    const [stageMap, setStageMap] = useState({})
    const [duplicateStrategy, setDuplicateStrategy] = useState('SKIP')
    const [autoCreateCustomFields, setAutoCreateCustomFields] = useState(true)
    const [autoCreatePipelines, setAutoCreatePipelines] = useState(true)
    const [autoCreateAccounts, setAutoCreateAccounts] = useState(true)
    const [suppressWorkflows, setSuppressWorkflows] = useState(true)

    const [teamUsers, setTeamUsers] = useState([])
    const [crmPipelines, setCrmPipelines] = useState([])
    const [dryRunResult, setDryRunResult] = useState(null)
    const [activeJob, setActiveJob] = useState(null)
    const [liveProgress, setLiveProgress] = useState(null)
    const [busy, setBusy] = useState(false)

    const loadInitial = useCallback(async () => {
        if (!isAdminOrAbove || !unlocked) return
        try {
            const [presetData, jobData, usersRes, pipeRes] = await Promise.all([
                getMigrationPresets(),
                listMigrationJobs(),
                api.get('/api/management/users').then(r => r.data).catch(() => []),
                api.get('/api/pipelines').then(r => r.data).catch(() => []),
            ])
            setPresets(Array.isArray(presetData) ? presetData : [])
            setJobs(Array.isArray(jobData) ? jobData : [])
            setTeamUsers(Array.isArray(usersRes) ? usersRes : [])
            setCrmPipelines(Array.isArray(pipeRes) ? pipeRes : [])
        } catch (err) {
            toast.error(extractApiErrorMessage(err))
        }
    }, [isAdminOrAbove, unlocked])

    useEffect(() => {
        loadInitial()
    }, [loadInitial])

    // Subscribe to real-time WebSocket progress
    useEffect(() => {
        const handler = (e) => {
            const detail = e?.detail
            if (!detail) return
            if (activeJob?.id && Number(detail.jobId) !== Number(activeJob.id)) return
            setLiveProgress(detail)
            if (['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'].includes(detail.status)) {
                listMigrationJobs().then(data => setJobs(Array.isArray(data) ? data : [])).catch(() => {})
                if (detail.jobId) {
                    getMigrationJob(detail.jobId).then(setActiveJob).catch(() => {})
                }
            }
        }
        window.addEventListener('crm-migration-progress', handler)
        return () => window.removeEventListener('crm-migration-progress', handler)
    }, [activeJob?.id])

    // Fallback lightweight poll while active job is QUEUED or RUNNING
    useEffect(() => {
        if (!activeJob?.id || !['QUEUED', 'RUNNING'].includes(activeJob.status)) return
        const id = setInterval(async () => {
            try {
                const updated = await getMigrationJob(activeJob.id)
                setActiveJob(updated)
                if (!['QUEUED', 'RUNNING'].includes(updated.status)) {
                    const all = await listMigrationJobs()
                    setJobs(Array.isArray(all) ? all : [])
                    clearInterval(id)
                }
            } catch {
                // ignore transient poll error
            }
        }, 2500)
        return () => clearInterval(id)
    }, [activeJob?.id, activeJob?.status])

    const allDistinctOwners = useMemo(() => {
        const set = new Set()
        moduleConfigs.forEach(mc => (mc.distinctOwners || []).forEach(o => set.add(o)))
        return Array.from(set)
    }, [moduleConfigs])

    const allDistinctPipelines = useMemo(() => {
        const set = new Set()
        moduleConfigs.forEach(mc => (mc.distinctPipelines || []).forEach(p => set.add(p)))
        return Array.from(set)
    }, [moduleConfigs])

    const allDistinctStages = useMemo(() => {
        const set = new Set()
        moduleConfigs.forEach(mc => (mc.distinctStages || []).forEach(s => set.add(s)))
        return Array.from(set)
    }, [moduleConfigs])

    const allTargetStages = useMemo(() => {
        const stages = []
        crmPipelines.forEach(p => {
            ;(p.stages || []).forEach(st => {
                stages.push({ pipelineName: p.name, stageKey: st.stageKey, label: st.label })
            })
        })
        return stages
    }, [crmPipelines])

    const handleAnalyzeSuccess = (res) => {
        setAnalysis(res)
        setDryRunResult(null)
        const initialized = (res.modules || []).map(m => ({
            fileKey: m.fileKey,
            fileName: m.fileName,
            module: m.module || '',
            enabled: Boolean(m.module),
            rowCount: m.rowCount || 0,
            headers: m.headers || [],
            sampleRows: m.sampleRows || [],
            fieldMap: { ...(m.suggestedFieldMap || {}) },
            distinctOwners: m.distinctOwners || [],
            distinctPipelines: m.distinctPipelines || [],
            distinctStages: m.distinctStages || [],
        }))
        setModuleConfigs(initialized)
        toast.success(`Analyzed ${(res.modules || []).length} dataset(s)`)
        setStep(3)
    }

    const handleUploadAnalyze = async () => {
        if (!selectedFiles.length) {
            toast.error('Please select a ZIP, CSV, or XLSX export first.')
            return
        }
        setBusy(true)
        try {
            const res = await uploadMigrationFiles(sourceCrm, selectedFiles)
            handleAnalyzeSuccess(res)
        } catch (err) {
            toast.error(extractApiErrorMessage(err))
        } finally {
            setBusy(false)
        }
    }

    const handleConnectorPull = async () => {
        if (!connectorForm.accessToken.trim()) {
            toast.error('Please enter your API / Access Token.')
            return
        }
        setBusy(true)
        try {
            const res = await pullFromConnector({
                sourceCrm,
                accessToken: connectorForm.accessToken.trim(),
                instanceUrl: connectorForm.instanceUrl.trim() || null,
                modules: connectorForm.modules,
                maxRecordsPerModule: Number(connectorForm.maxRecordsPerModule) || 500,
            })
            handleAnalyzeSuccess(res)
        } catch (err) {
            toast.error(extractApiErrorMessage(err))
        } finally {
            setBusy(false)
        }
    }

    const buildMappingPayload = () => ({
        modules: moduleConfigs
            .filter(mc => mc.enabled && mc.module)
            .map(mc => ({
                fileKey: mc.fileKey,
                module: mc.module,
                enabled: mc.enabled,
                fieldMap: mc.fieldMap,
            })),
        duplicateStrategy,
        autoCreateCustomFields,
        autoCreatePipelines,
        autoCreateAccounts,
        suppressWorkflows,
        ownerMap,
        defaultOwnerId: defaultOwnerId || null,
        pipelineMap,
        stageMap,
    })

    const handleDryRun = async () => {
        if (!analysis?.jobId) return
        setBusy(true)
        try {
            const res = await dryRunMigration(analysis.jobId, buildMappingPayload())
            setDryRunResult(res)
            toast.success('Validation preflight complete')
        } catch (err) {
            toast.error(extractApiErrorMessage(err))
        } finally {
            setBusy(false)
        }
    }

    const handleStartMigration = async () => {
        if (!analysis?.jobId) return
        setBusy(true)
        try {
            const job = await startMigration(analysis.jobId, buildMappingPayload())
            setActiveJob(job)
            setLiveProgress(null)
            setStep(6)
            toast.success(`Migration #${job.id} queued in background`)
            const all = await listMigrationJobs()
            setJobs(Array.isArray(all) ? all : [])
        } catch (err) {
            toast.error(extractApiErrorMessage(err))
        } finally {
            setBusy(false)
        }
    }

    const handleRollback = async (jobId) => {
        const isConfirmed = await confirm({
            title: `Undo Migration #${jobId}`,
            message: 'This will delete ONLY records newly created by this migration in reverse dependency order and reclaim document storage.',
            confirmText: 'Undo Migration',
            confirmColor: T.error,
        })
        if (!isConfirmed) return
        setBusy(true)
        try {
            const updated = await rollbackMigrationJob(jobId)
            toast.success(`Migration #${jobId} rolled back cleanly`)
            if (activeJob?.id === jobId) setActiveJob(updated)
            const all = await listMigrationJobs()
            setJobs(Array.isArray(all) ? all : [])
        } catch (err) {
            toast.error(extractApiErrorMessage(err))
        } finally {
            setBusy(false)
        }
    }

    if (!isAdminOrAbove) {
        return (
            <div className="p-8 text-center rounded-2xl border" style={{ background: T.surface, borderColor: T.border }}>
                <p className="text-sm font-bold" style={{ color: T.error }}>
                    CRM Data Migration is restricted to Company Administrators.
                </p>
            </div>
        )
    }

    if (!unlocked) {
        const meta = resolveFeatureMeta(entitlements, 'dataMigration', 'CRM Data Migration')
        return (
            <div className="p-8 text-center rounded-2xl border space-y-3" style={{ background: T.surface, borderColor: T.border }}>
                <AppIcon name="lock" className="text-[40px]" style={{ color: T.primary }} />
                <h3 className="text-base font-black" style={{ color: T.textPrimary }}>Upgrade Required to Use {meta.label}</h3>
                <p className="text-xs max-w-md mx-auto" style={{ color: T.textSecondary }}>
                    Migrate Accounts, Leads, Contacts, Deals, Line Items, Stage History, Notes, Emails, and Documents with dry-run validation &amp; 30-day undo.
                </p>
                <button
                    type="button"
                    onClick={() => triggerUpgradePrompt({ featureKey: meta.key, featureLabel: meta.label })}
                    className="px-4 py-2 rounded-xl text-xs font-extrabold text-white cursor-pointer"
                    style={{ background: T.primary }}
                >
                    Upgrade Plan in Billing
                </button>
            </div>
        )
    }

    return (
        <div className="w-full space-y-6">
            {/* Stepper Header */}
            <div className="rounded-2xl border p-4" style={{ background: T.surface, borderColor: T.border }}>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div>
                        <h2 className="text-base font-black" style={{ color: T.textPrimary }}>Enterprise CRM Data Migration</h2>
                        <p className="text-xs" style={{ color: T.textMuted }}>
                            Preserves parent-child links across Accounts, Leads, Contacts, Deals, Notes, Activities, Comms &amp; Documents.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => { setStep(6); loadInitial() }}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer flex items-center gap-1.5"
                        style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                    >
                        <AppIcon name="history" className="text-[15px]" />
                        Migration History ({jobs.length})
                    </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {STEPS.map(s => {
                        const isActive = step === s.id
                        const isDone = step > s.id
                        return (
                            <button
                                key={s.id}
                                type="button"
                                onClick={() => {
                                    if (s.id === 1 || s.id === 2 || s.id === 6 || analysis) setStep(s.id)
                                }}
                                className="flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer"
                                style={{
                                    background: isActive ? T.primaryFaint : (isDone ? T.surfaceHigh : 'transparent'),
                                    borderColor: isActive ? T.primary : T.border,
                                    color: isActive ? T.primary : T.textSecondary,
                                }}
                            >
                                <AppIcon name={isDone ? 'check_circle' : s.icon} className="text-[16px]" />
                                <span className="text-xs font-extrabold truncate">{s.id}. {s.label}</span>
                            </button>
                        )
                    })}
                </div>
            </div>

            {/* Step 1: Choose Source CRM */}
            {step === 1 && (
                <div className="rounded-2xl border p-6 space-y-5" style={{ background: T.surface, borderColor: T.border }}>
                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>Step 1: Select Source CRM</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {(presets.length ? presets : [
                            { code: 'HUBSPOT', name: 'HubSpot CRM', description: 'CSV exports or Private App Token', expectedFormat: 'CSV / ZIP / API' },
                            { code: 'SALESFORCE', name: 'Salesforce CRM', description: 'Data Export ZIP or Access Token', expectedFormat: 'ZIP / CSV / API' },
                            { code: 'ZOHO', name: 'Zoho CRM', description: 'Migration ZIP or OAuth Token', expectedFormat: 'ZIP / CSV / API' },
                            { code: 'PIPEDRIVE', name: 'Pipedrive CRM', description: 'XLSX/CSV or Personal API Token', expectedFormat: 'XLSX / CSV / API' },
                            { code: 'NEXUS_BACKUP', name: 'Nexus CRM Export ZIP', description: 'Re-import Data Export bundles', expectedFormat: 'ZIP' },
                            { code: 'GENERIC', name: 'Custom CSV / Excel / ZIP', description: 'Map any relational spreadsheet', expectedFormat: 'ZIP / CSV / XLSX' },
                        ]).map(p => {
                            const selected = sourceCrm === p.code
                            return (
                                <button
                                    key={p.code}
                                    type="button"
                                    onClick={() => setSourceCrm(p.code)}
                                    className="p-4 rounded-2xl border text-left transition-all cursor-pointer space-y-1.5"
                                    style={{
                                        background: selected ? T.primaryFaint : T.surfaceHigh,
                                        borderColor: selected ? T.primary : T.border,
                                    }}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm font-black" style={{ color: T.textPrimary }}>{p.name}</span>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: T.surface, color: T.primary }}>
                                            {p.expectedFormat}
                                        </span>
                                    </div>
                                    <p className="text-xs leading-relaxed" style={{ color: T.textMuted }}>{p.description}</p>
                                </button>
                            )
                        })}
                    </div>
                    <div className="flex justify-end">
                        <button
                            type="button"
                            onClick={() => setStep(2)}
                            className="px-5 py-2.5 rounded-xl text-xs font-black text-white cursor-pointer"
                            style={{ background: T.primary }}
                        >
                            Continue to Upload / Connect
                        </button>
                    </div>
                </div>
            )}

            {/* Step 2: Upload Archive OR Connect via API */}
            {step === 2 && (
                <div className="rounded-2xl border p-6 space-y-5" style={{ background: T.surface, borderColor: T.border }}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>
                            Step 2: Provide Data ({sourceCrm})
                        </h3>
                        {['HUBSPOT', 'PIPEDRIVE', 'SALESFORCE', 'ZOHO'].includes(sourceCrm) && (
                            <div className="flex rounded-xl p-1 border gap-1" style={{ background: T.surfaceHigh, borderColor: T.border }}>
                                {['FILE', 'CONNECTOR'].map(mode => (
                                    <button
                                        key={mode}
                                        type="button"
                                        onClick={() => setIngestionTab(mode)}
                                        className="px-3 py-1 rounded-lg text-xs font-bold cursor-pointer"
                                        style={{
                                            background: ingestionTab === mode ? T.primary : 'transparent',
                                            color: ingestionTab === mode ? '#fff' : T.textSecondary,
                                        }}
                                    >
                                        {mode === 'FILE' ? 'Upload ZIP / CSV / XLSX' : 'Live API Token Pull'}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {ingestionTab === 'FILE' ? (
                        <div className="space-y-4">
                            <label
                                className="flex flex-col items-center justify-center p-8 rounded-2xl border-2 border-dashed cursor-pointer"
                                style={{ background: T.surfaceHigh, borderColor: T.border }}
                            >
                                <AppIcon name="folder_zip" className="text-[36px] mb-2" style={{ color: T.primary }} />
                                <span className="text-sm font-bold" style={{ color: T.textPrimary }}>
                                    Drop ZIP archive, multiple CSV files, or multi-sheet XLSX here
                                </span>
                                <span className="text-xs mt-1" style={{ color: T.textMuted }}>
                                    Supports nested Attachments/, UTF-8 BOM, and multiline quoted notes
                                </span>
                                <input
                                    type="file"
                                    multiple
                                    accept=".zip,.csv,.xlsx"
                                    className="hidden"
                                    onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))}
                                />
                            </label>
                            {selectedFiles.length > 0 && (
                                <div className="text-xs space-y-1 p-3 rounded-xl border" style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textSecondary }}>
                                    {selectedFiles.map((f, idx) => (
                                        <div key={idx} className="flex justify-between">
                                            <span className="font-bold">{f.name}</span>
                                            <span>{formatBytes(f.size)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <div className="flex justify-between">
                                <button type="button" onClick={() => setStep(1)} className="px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer" style={{ borderColor: T.border, color: T.textSecondary }}>Back</button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={handleUploadAnalyze}
                                    className="px-5 py-2.5 rounded-xl text-xs font-black text-white cursor-pointer disabled:opacity-50"
                                    style={{ background: T.primary }}
                                >
                                    {busy ? 'Uploading & Analyzing...' : 'Upload & Auto-Detect Schema'}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold mb-1" style={{ color: T.textSecondary }}>
                                        API / Access Token *
                                    </label>
                                    <div className="relative">
                                        <input
                                            type={showAccessToken ? 'text' : 'password'}
                                            value={connectorForm.accessToken}
                                            onChange={e => setConnectorForm(prev => ({ ...prev, accessToken: e.target.value }))}
                                            placeholder={
                                                sourceCrm === 'HUBSPOT'
                                                    ? 'pat-na1-...'
                                                    : sourceCrm === 'ZOHO'
                                                        ? 'Zoho OAuth Access Token (1000....)'
                                                        : 'Paste private app or OAuth access token'
                                            }
                                            className="w-full pl-3 pr-10 py-2 rounded-xl border text-xs"
                                            style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowAccessToken(prev => !prev)}
                                            aria-label={showAccessToken ? 'Hide API / Access Token' : 'Show API / Access Token'}
                                            title={showAccessToken ? 'Hide token' : 'Show token'}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center cursor-pointer bg-transparent border-0 p-1"
                                            style={{ color: showAccessToken ? T.primary : T.textMuted }}
                                        >
                                            <AppIcon name={showAccessToken ? 'visibility' : 'visibility_off'} className="text-[16px]" />
                                        </button>
                                    </div>
                                    {sourceCrm === 'ZOHO' && (
                                        <p className="mt-1 text-[11px]" style={{ color: T.textMuted }}>
                                            Paste the exchanged Zoho OAuth <span className="font-semibold">access_token</span> (valid 1 hr), not the 10-min Self-Client grant code.
                                        </p>
                                    )}
                                </div>
                                <div>
                                    <label className="block text-xs font-bold mb-1" style={{ color: T.textSecondary }}>
                                        Instance / Base URL {sourceCrm === 'SALESFORCE' ? '*' : '(Optional)'}
                                    </label>
                                    <input
                                        type="text"
                                        value={connectorForm.instanceUrl}
                                        onChange={e => setConnectorForm(prev => ({ ...prev, instanceUrl: e.target.value }))}
                                        placeholder={sourceCrm === 'SALESFORCE' ? 'https://yourorg.my.salesforce.com' : (sourceCrm === 'ZOHO' ? 'https://www.zohoapis.in (or .com / .eu)' : 'Default cloud endpoint')}
                                        className="w-full px-3 py-2 rounded-xl border text-xs"
                                        style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                    />
                                </div>
                            </div>
                            <div className="flex justify-between">
                                <button type="button" onClick={() => setStep(1)} className="px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer" style={{ borderColor: T.border, color: T.textSecondary }}>Back</button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={handleConnectorPull}
                                    className="px-5 py-2.5 rounded-xl text-xs font-black text-white cursor-pointer disabled:opacity-50"
                                    style={{ background: T.primary }}
                                >
                                    {busy ? 'Pulling Records...' : `Pull from ${sourceCrm} API`}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Step 3: Field Mapping */}
            {step === 3 && analysis && (
                <div className="rounded-2xl border p-6 space-y-5" style={{ background: T.surface, borderColor: T.border }}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>Step 3: Module &amp; Field Mapping</h3>
                            <p className="text-xs" style={{ color: T.textMuted }}>
                                Map columns or assign unknown columns to Custom Fields (auto-created in JSONB). Attachments detected: {analysis.attachmentFileCount}.
                            </p>
                        </div>
                        <label className="flex items-center gap-2 text-xs font-bold cursor-pointer" style={{ color: T.textPrimary }}>
                            <input type="checkbox" checked={autoCreateCustomFields} onChange={e => setAutoCreateCustomFields(e.target.checked)} />
                            Auto-create custom fields
                        </label>
                    </div>

                    <div className="space-y-4">
                        {moduleConfigs.map((mc, idx) => {
                            const fieldOptions = TARGET_FIELDS_BY_MODULE[mc.module] || []
                            return (
                                <div key={mc.fileKey} className="rounded-xl border p-4 space-y-3" style={{ background: T.surfaceHigh, borderColor: T.border }}>
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-3">
                                            <input
                                                type="checkbox"
                                                checked={mc.enabled}
                                                onChange={e => setModuleConfigs(prev => prev.map((x, i) => i === idx ? { ...x, enabled: e.target.checked } : x))}
                                            />
                                            <span className="text-xs font-black" style={{ color: T.textPrimary }}>{mc.fileName}</span>
                                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ background: T.surface, color: T.textMuted }}>
                                                {mc.rowCount} rows
                                            </span>
                                        </div>
                                        <select
                                            value={mc.module}
                                            onChange={e => setModuleConfigs(prev => prev.map((x, i) => i === idx ? { ...x, module: e.target.value, enabled: Boolean(e.target.value) } : x))}
                                            className="px-2.5 py-1.5 rounded-lg border text-xs font-bold"
                                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                        >
                                            <option value="">Ignore File</option>
                                            {Object.entries(MODULE_LABELS).map(([k, label]) => (
                                                <option key={k} value={k}>{label}</option>
                                            ))}
                                        </select>
                                    </div>

                                    {mc.enabled && mc.module && (
                                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                            {mc.headers.map(h => {
                                                const currentTarget = mc.fieldMap[h] || '__IGNORE__'
                                                const sampleVal = mc.sampleRows?.[0]?.[h] || ''
                                                const customKey = `custom:${h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`
                                                return (
                                                    <div key={h} className="p-2.5 rounded-lg border flex flex-col gap-1" style={{ background: T.surface, borderColor: T.border }}>
                                                        <div className="flex justify-between gap-2 text-[11px]">
                                                            <span className="font-bold truncate" style={{ color: T.textPrimary }}>{h}</span>
                                                            <span className="truncate max-w-[120px]" style={{ color: T.textMuted }}>{sampleVal}</span>
                                                        </div>
                                                        <select
                                                            value={currentTarget}
                                                            onChange={e => {
                                                                const val = e.target.value
                                                                setModuleConfigs(prev => prev.map((x, i) => i === idx ? { ...x, fieldMap: { ...x.fieldMap, [h]: val } } : x))
                                                            }}
                                                            className="px-2 py-1 rounded border text-[11px] font-semibold"
                                                            style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}
                                                        >
                                                            <option value="__IGNORE__">-- Skip Column --</option>
                                                            {fieldOptions.map(f => (
                                                                <option key={f} value={f}>{f}</option>
                                                            ))}
                                                            {['ACCOUNTS', 'LEADS', 'CONTACTS', 'DEALS'].includes(mc.module) && (
                                                                <option value={customKey}>Create Custom Field ({customKey})</option>
                                                            )}
                                                        </select>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </div>

                    <div className="flex justify-between">
                        <button type="button" onClick={() => setStep(2)} className="px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer" style={{ borderColor: T.border, color: T.textSecondary }}>Back</button>
                        <button type="button" onClick={() => setStep(4)} className="px-5 py-2.5 rounded-xl text-xs font-black text-white cursor-pointer" style={{ background: T.primary }}>
                            Continue to Owners &amp; Stages
                        </button>
                    </div>
                </div>
            )}

            {/* Step 4: Owners & Pipeline/Stage Mapping */}
            {step === 4 && analysis && (
                <div className="rounded-2xl border p-6 space-y-5" style={{ background: T.surface, borderColor: T.border }}>
                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>Step 4: Map Owners, Pipelines &amp; Stages</h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="p-4 rounded-xl border space-y-3" style={{ background: T.surfaceHigh, borderColor: T.border }}>
                            <div className="flex justify-between items-center">
                                <span className="text-xs font-black" style={{ color: T.textPrimary }}>Record Owners ({allDistinctOwners.length})</span>
                                <select
                                    value={defaultOwnerId}
                                    onChange={e => setDefaultOwnerId(e.target.value)}
                                    className="px-2.5 py-1 rounded-lg border text-xs"
                                    style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                >
                                    <option value="">Fallback Owner: Me</option>
                                    {teamUsers.map(u => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
                                </select>
                            </div>
                            {allDistinctOwners.length === 0 ? (
                                <p className="text-xs" style={{ color: T.textMuted }}>No explicit Owner column detected; fallback owner applies automatically.</p>
                            ) : (
                                <div className="space-y-2 max-h-56 overflow-y-auto">
                                    {allDistinctOwners.map(o => (
                                        <div key={o} className="flex items-center justify-between gap-2 text-xs">
                                            <span className="truncate font-bold" style={{ color: T.textSecondary }}>{o}</span>
                                            <select
                                                value={ownerMap[o.toLowerCase()] || ''}
                                                onChange={e => setOwnerMap(prev => ({ ...prev, [o.toLowerCase()]: e.target.value }))}
                                                className="px-2 py-1 rounded border text-xs w-48"
                                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                            >
                                                <option value="">Auto-match by Email/Name</option>
                                                {teamUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                                            </select>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="p-4 rounded-xl border space-y-3" style={{ background: T.surfaceHigh, borderColor: T.border }}>
                            <div className="flex justify-between items-center">
                                <span className="text-xs font-black" style={{ color: T.textPrimary }}>Pipelines &amp; Stages ({allDistinctStages.length})</span>
                                <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer" style={{ color: T.textPrimary }}>
                                    <input type="checkbox" checked={autoCreatePipelines} onChange={e => setAutoCreatePipelines(e.target.checked)} />
                                    Auto-create missing stages
                                </label>
                            </div>
                            {allDistinctPipelines.length > 0 && (
                                <div className="space-y-1.5 pb-2 border-b" style={{ borderColor: T.border }}>
                                    {allDistinctPipelines.map(p => (
                                        <div key={p} className="flex items-center justify-between gap-2 text-xs">
                                            <span className="truncate font-bold" style={{ color: T.textSecondary }}>Pipeline: {p}</span>
                                            <select
                                                value={pipelineMap[p.toLowerCase()] || ''}
                                                onChange={e => setPipelineMap(prev => ({ ...prev, [p.toLowerCase()]: e.target.value }))}
                                                className="px-2 py-1 rounded border text-xs w-48"
                                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                            >
                                                <option value="">Keep / Auto-resolve</option>
                                                {crmPipelines.map(cp => <option key={cp.id} value={cp.name}>{cp.name}</option>)}
                                            </select>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <div className="space-y-2 max-h-48 overflow-y-auto">
                                {allDistinctStages.length === 0 ? (
                                    <p className="text-xs" style={{ color: T.textMuted }}>No explicit stage values detected.</p>
                                ) : allDistinctStages.map(st => (
                                    <div key={st} className="flex items-center justify-between gap-2 text-xs">
                                        <span className="truncate font-bold" style={{ color: T.textSecondary }}>{st}</span>
                                        <select
                                            value={stageMap[st.toLowerCase()] || ''}
                                            onChange={e => setStageMap(prev => ({ ...prev, [st.toLowerCase()]: e.target.value }))}
                                            className="px-2 py-1 rounded border text-xs w-48"
                                            style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                                        >
                                            <option value="">Auto-match / Keep ({st})</option>
                                            {allTargetStages.map((ts, i) => (
                                                <option key={`${ts.stageKey}-${i}`} value={ts.stageKey}>
                                                    {ts.pipelineName}: {ts.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-between">
                        <button type="button" onClick={() => setStep(3)} className="px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer" style={{ borderColor: T.border, color: T.textSecondary }}>Back</button>
                        <button type="button" onClick={() => setStep(5)} className="px-5 py-2.5 rounded-xl text-xs font-black text-white cursor-pointer" style={{ background: T.primary }}>
                            Continue to Validation &amp; Quotas
                        </button>
                    </div>
                </div>
            )}

            {/* Step 5: Duplicate Policy, Quotas & Dry-Run */}
            {step === 5 && analysis && (
                <div className="rounded-2xl border p-6 space-y-5" style={{ background: T.surface, borderColor: T.border }}>
                    <h3 className="text-sm font-black" style={{ color: T.textPrimary }}>Step 5: Conflict Rules &amp; Dry-Run Preflight</h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="p-4 rounded-xl border space-y-2" style={{ background: T.surfaceHigh, borderColor: T.border }}>
                            <label className="block text-xs font-black" style={{ color: T.textPrimary }}>Duplicate / Upsert Policy</label>
                            <select
                                value={duplicateStrategy}
                                onChange={e => setDuplicateStrategy(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border text-xs font-bold"
                                style={{ background: T.surface, borderColor: T.border, color: T.textPrimary }}
                            >
                                <option value="SKIP">Skip matched duplicates (Safest)</option>
                                <option value="UPDATE_BLANKS">Update matched records (fill blanks only)</option>
                                <option value="OVERWRITE">Overwrite matched records with imported values</option>
                                <option value="CREATE_NEW">Always create new records</option>
                            </select>
                        </div>

                        <div className="p-4 rounded-xl border space-y-2 text-xs font-bold" style={{ background: T.surfaceHigh, borderColor: T.border, color: T.textPrimary }}>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={suppressWorkflows} onChange={e => setSuppressWorkflows(e.target.checked)} />
                                Suppress outbound workflow automations &amp; alert floods during migration
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={autoCreateAccounts} onChange={e => setAutoCreateAccounts(e.target.checked)} />
                                Auto-create missing Account records referenced by Contacts/Deals
                            </label>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-3">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={handleDryRun}
                            className="px-4 py-2 rounded-xl text-xs font-black border cursor-pointer"
                            style={{ background: T.primaryFaint, borderColor: T.primary, color: T.primary }}
                        >
                            {busy ? 'Validating...' : 'Run Validation Preview (Zero DB Writes)'}
                        </button>
                    </div>

                    {dryRunResult && (
                        <div className="space-y-4 pt-2 border-t" style={{ borderColor: T.border }}>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                                {Object.entries(dryRunResult.totalRowsByModule || {}).map(([mod, tot]) => (
                                    <div key={mod} className="p-3 rounded-xl border" style={{ background: T.surfaceHigh, borderColor: T.border }}>
                                        <div className="font-black" style={{ color: T.textPrimary }}>{MODULE_LABELS[mod] || mod}</div>
                                        <div className="mt-1 space-y-0.5" style={{ color: T.textSecondary }}>
                                            <div>Total: <b>{tot}</b></div>
                                            <div>New: <b>{dryRunResult.projectedCreatesByModule?.[mod] || 0}</b> · Update: <b>{dryRunResult.projectedUpdatesByModule?.[mod] || 0}</b></div>
                                            <div style={{ color: (dryRunResult.errorsByModule?.[mod] || 0) > 0 ? T.error : T.textMuted }}>
                                                Errors: <b>{dryRunResult.errorsByModule?.[mod] || 0}</b>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {dryRunResult.quotaPreflight && (
                                <div className="p-4 rounded-xl border text-xs space-y-1.5" style={{ background: dryRunResult.quotaPreflight.withinLimits ? T.successDim : T.errorDim, borderColor: T.border, color: T.textPrimary }}>
                                    <div className="font-black">
                                        Plan Quota Preflight: {dryRunResult.quotaPreflight.withinLimits ? 'Within Plan Limits' : 'Quota Warning Detected'}
                                    </div>
                                    <div>
                                        Accounts: {dryRunResult.quotaPreflight.projectedAccounts}/{dryRunResult.quotaPreflight.maxAccounts} ·
                                        Contacts: {dryRunResult.quotaPreflight.projectedContacts}/{dryRunResult.quotaPreflight.maxContacts} ·
                                        Deals: {dryRunResult.quotaPreflight.projectedDeals}/{dryRunResult.quotaPreflight.maxDeals} ·
                                        Storage +{formatBytes(dryRunResult.quotaPreflight.projectedAttachmentBytes)}
                                    </div>
                                    {(dryRunResult.quotaPreflight.warnings || []).map((w, i) => (
                                        <div key={i} className="font-bold" style={{ color: T.error }}>• {w}</div>
                                    ))}
                                </div>
                            )}

                            {(dryRunResult.sampleRelationshipTree || []).length > 0 && (
                                <div className="p-4 rounded-xl border space-y-2" style={{ background: T.surfaceHigh, borderColor: T.border }}>
                                    <div className="text-xs font-black" style={{ color: T.textPrimary }}>Sample Linked Record Tree Preview</div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                                        {dryRunResult.sampleRelationshipTree.map((node, i) => (
                                            <div key={i} className="p-2.5 rounded-lg border" style={{ background: T.surface, borderColor: T.border }}>
                                                <div className="font-black" style={{ color: T.primary }}>
                                                    {node.name || node.title} ({node.type || 'DEAL'})
                                                </div>
                                                {(node.contacts || []).map((c, ci) => (
                                                    <div key={ci} className="pl-3 mt-1" style={{ color: T.textSecondary }}>└ Contact: {c.name} {c.email ? `(${c.email})` : ''}</div>
                                                ))}
                                                {(node.deals || []).map((d, di) => (
                                                    <div key={di} className="pl-3 mt-1" style={{ color: T.textSecondary }}>└ Deal: {d.title} {d.amount ? `· ${d.amount}` : ''} [{d.stage || 'NEW'}]</div>
                                                ))}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {(dryRunResult.sampleIssues || []).length > 0 && (
                                <div className="p-3 rounded-xl border text-xs space-y-1 max-h-40 overflow-y-auto" style={{ background: T.errorDim, borderColor: T.border, color: T.error }}>
                                    {dryRunResult.sampleIssues.map((iss, i) => (
                                        <div key={i}>[{iss.module} row #{iss.rowNumber}] {iss.message}</div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    <div className="flex justify-between">
                        <button type="button" onClick={() => setStep(4)} className="px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer" style={{ borderColor: T.border, color: T.textSecondary }}>Back</button>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={handleStartMigration}
                            className="px-5 py-2.5 rounded-xl text-xs font-black text-white cursor-pointer disabled:opacity-50"
                            style={{ background: T.primary }}
                        >
                            {busy ? 'Starting...' : 'Start Relational Migration'}
                        </button>
                    </div>
                </div>
            )}

            {/* Step 6: Execution Progress & 30-Day Rollback History */}
            {step === 6 && (
                <div className="space-y-4">
                    {activeJob && (
                        <div className="rounded-2xl border p-5 space-y-3" style={{ background: T.surface, borderColor: T.border }}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <span className="text-sm font-black" style={{ color: T.textPrimary }}>
                                        Migration #{activeJob.id} ({activeJob.sourceCrm})
                                    </span>
                                    <span className="ml-2 text-xs font-bold px-2.5 py-0.5 rounded-full" style={{ background: T.primaryFaint, color: T.primary }}>
                                        {liveProgress?.status || activeJob.status}
                                    </span>
                                </div>
                                {activeJob.hasErrorReport && (
                                    <button
                                        type="button"
                                        onClick={() => downloadMigrationErrors(activeJob.id)}
                                        className="px-3 py-1.5 rounded-xl text-xs font-bold text-white cursor-pointer"
                                        style={{ background: T.error }}
                                    >
                                        Download Failed Rows (.csv)
                                    </button>
                                )}
                            </div>
                            {liveProgress && ['QUEUED', 'RUNNING'].includes(liveProgress.status) && (
                                <div className="text-xs font-semibold" style={{ color: T.textSecondary }}>
                                    Current Tier/Module: <b>{liveProgress.currentModule}</b> · Processed {liveProgress.moduleProcessed} rows
                                </div>
                            )}
                            {activeJob.summaryStats?.totalProcessed !== undefined && (
                                <div className="text-xs flex flex-wrap gap-4" style={{ color: T.textSecondary }}>
                                    <span>Processed: <b>{activeJob.summaryStats.totalProcessed}</b></span>
                                    <span style={{ color: T.success }}>Created: <b>{activeJob.summaryStats.created}</b></span>
                                    <span>Updated: <b>{activeJob.summaryStats.updated}</b></span>
                                    <span>Skipped: <b>{activeJob.summaryStats.skipped}</b></span>
                                    <span style={{ color: T.error }}>Failed: <b>{activeJob.summaryStats.failed}</b></span>
                                </div>
                            )}
                        </div>
                    )}

                    <div className="rounded-2xl border overflow-hidden" style={{ background: T.surface, borderColor: T.border }}>
                        <div className="px-5 py-3.5 border-b flex items-center justify-between" style={{ borderColor: T.border }}>
                            <span className="text-xs font-black uppercase tracking-wider" style={{ color: T.textMuted }}>
                                Migration Ledger &amp; 30-Day Undo
                            </span>
                        </div>
                        <div className="divide-y" style={{ borderColor: T.border }}>
                            {jobs.length === 0 ? (
                                <div className="p-6 text-center text-xs" style={{ color: T.textMuted }}>No migrations run yet.</div>
                            ) : jobs.map(j => (
                                <div key={j.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                                    <div>
                                        <div className="font-black" style={{ color: T.textPrimary }}>
                                            #{j.id} · {j.sourceCrm} ({j.originalFilename || j.ingestionMode})
                                        </div>
                                        <div style={{ color: T.textMuted }}>
                                            Status: <b>{j.status}</b> · Created {j.summaryStats?.created ?? 0}, Updated {j.summaryStats?.updated ?? 0}, Failed {j.summaryStats?.failed ?? 0}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {j.hasErrorReport && (
                                            <button
                                                type="button"
                                                onClick={() => downloadMigrationErrors(j.id)}
                                                className="px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer"
                                                style={{ borderColor: T.border, color: T.error }}
                                            >
                                                Errors CSV
                                            </button>
                                        )}
                                        {j.rollbackAvailable && (
                                            <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() => handleRollback(j.id)}
                                                className="px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer"
                                                style={{ borderColor: T.border, color: T.textPrimary, background: T.surfaceHigh }}
                                            >
                                                Undo Migration
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
