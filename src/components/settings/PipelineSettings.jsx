import { useEffect, useState } from 'react'
import { T } from '../../constants/theme'
import api, { extractApiErrorMessage } from '../../api'
import { useDispatch } from 'react-redux'
import { setDealPipelines, setLeadPipelines } from '../../store/pipelineSlice'
import { useDialog } from '../../contexts/DialogContext'
import AppIcon from '../ui/AppIcon'

const DEFAULT_STAGES_FOR_NEW = {
    DEAL: [
        { id: null, stageKey: 'NEW', label: 'New Opportunity', displayOrder: 0, probability: 15 },
        { id: null, stageKey: 'QUALIFIED', label: 'Qualified', displayOrder: 1, probability: 40 },
        { id: null, stageKey: 'PROPOSAL', label: 'Proposal Sent', displayOrder: 2, probability: 70 },
        { id: null, stageKey: 'WON', label: 'Closed Won', displayOrder: 3, probability: 100 },
        { id: null, stageKey: 'LOST', label: 'Closed Lost', displayOrder: 4, probability: 0 },
    ],
    LEAD: [
        { id: null, stageKey: 'NEW', label: 'New Lead', displayOrder: 0, probability: 10 },
        { id: null, stageKey: 'CONTACTED', label: 'Contacted', displayOrder: 1, probability: 30 },
        { id: null, stageKey: 'QUALIFIED', label: 'Qualified', displayOrder: 2, probability: 65 },
        { id: null, stageKey: 'CONVERTED', label: 'Converted', displayOrder: 3, probability: 100 },
        { id: null, stageKey: 'LOST', label: 'Lost', displayOrder: 4, probability: 0 },
    ],
}

export default function PipelineSettings() {
    const dispatch = useDispatch()
    const { confirm } = useDialog()
    const [activeTab, setActiveTab] = useState('DEAL') // 'DEAL' or 'LEAD'
    const [pipelines, setPipelines] = useState([])
    const [selectedPipelineId, setSelectedPipelineId] = useState(null)
    const [pipelineName, setPipelineName] = useState('')
    const [stages, setStages] = useState([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState(null)
    const [successMsg, setSuccessMsg] = useState(null)

    // New custom pipeline inline creator
    const [creatingNew, setCreatingNew] = useState(false)
    const [newPipelineName, setNewPipelineName] = useState('')

    // Industry templates state
    const [templatesData, setTemplatesData] = useState(null)
    const [selectedIndustry, setSelectedIndustry] = useState('')
    const [showIndustryPicker, setShowIndustryPicker] = useState(false)
    const [applyingTemplate, setApplyingTemplate] = useState(false)

    const normalizeStageProbability = (list) =>
        [...(list || [])]
            .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
            .map((s, idx) => ({
                ...s,
                displayOrder: idx,
                probability: s.probability <= 1 ? Math.round((s.probability || 0) * 100) : Math.round(s.probability || 0),
            }))

    const syncReduxForType = (type, list) => {
        if (!Array.isArray(list) || list.length === 0) return
        if (type === 'DEAL') dispatch(setDealPipelines(list))
        else dispatch(setLeadPipelines(list))
        window.dispatchEvent(new Event('crm-pipelines-updated'))
    }

    const selectPipeline = (pipe) => {
        if (!pipe) {
            setSelectedPipelineId(null)
            setPipelineName('')
            setStages([])
            return
        }
        setSelectedPipelineId(pipe.id)
        setPipelineName(pipe.name || '')
        setStages(normalizeStageProbability(pipe.stages))
    }

    const loadPipelines = async (type, preferredId = null) => {
        setLoading(true)
        setError(null)
        try {
            const r = await api.get(`/api/pipelines?entityType=${type}`)
            const list = (r.data || []).filter((p) => p.name !== 'Partnership Pipeline')
            setPipelines(list)
            if (list.length > 0) {
                const chosen = (preferredId && list.find((p) => p.id === preferredId)) || list[0]
                selectPipeline(chosen)
                syncReduxForType(type, list)
            } else {
                selectPipeline(null)
                setError('No active pipeline found.')
            }
        } catch (err) {
            setError(extractApiErrorMessage(err, 'Failed to load pipeline configuration'))
        } finally {
            setLoading(false)
        }
    }

    const loadTemplates = async () => {
        try {
            const r = await api.get('/api/pipelines/templates', { suppressErrorToast: true })
            setTemplatesData(r.data)
            setSelectedIndustry(r.data?.recommendedIndustry || r.data?.currentIndustry || 'Technology & SaaS')
        } catch {
            // Optional metadata
        }
    }

    useEffect(() => {
        loadPipelines(activeTab)
        setCreatingNew(false)
        setNewPipelineName('')
    }, [activeTab])

    useEffect(() => {
        loadTemplates()
    }, [])

    const handleFieldChange = (index, field, val) => {
        setStages((prev) =>
            prev.map((s, idx) => {
                if (idx !== index) return s
                let updatedVal = val
                if (field === 'stageKey') {
                    updatedVal = val.toUpperCase().replace(/[^A-Z0-9_]/g, '')
                } else if (field === 'probability') {
                    updatedVal = val === '' ? '' : Math.min(100, Math.max(0, parseFloat(val) || 0))
                }
                return { ...s, [field]: updatedVal }
            })
        )
    }

    const handleAddStage = () => {
        const nextOrder = stages.length > 0 ? Math.max(...stages.map((s) => s.displayOrder ?? 0)) + 1 : 0
        setStages((prev) => [
            ...prev,
            {
                id: null,
                stageKey: '',
                label: '',
                displayOrder: nextOrder,
                probability: 50,
            },
        ])
    }

    const handleDeleteStage = async (index) => {
        const stage = stages[index]
        const labelName = stage?.label || stage?.stageKey || 'Unknown'
        const isConfirmed = await confirm({
            title: 'Delete Pipeline Stage',
            message: `Delete "${labelName}"? Any records currently in this stage will move automatically to your first stage.`,
            confirmText: 'Delete Stage',
            confirmColor: T.error,
        })

        if (isConfirmed) {
            setStages((prev) => prev.filter((_, idx) => idx !== index))
        }
    }

    const moveStage = (index, direction) => {
        if (direction === 'up' && index === 0) return
        if (direction === 'down' && index === stages.length - 1) return

        const targetIndex = direction === 'up' ? index - 1 : index + 1
        const newStages = [...stages]
        const temp = newStages[index]
        newStages[index] = newStages[targetIndex]
        newStages[targetIndex] = temp

        setStages(newStages.map((s, idx) => ({ ...s, displayOrder: idx })))
    }

    const handleCreatePipeline = async (e) => {
        e.preventDefault()
        if (!newPipelineName.trim()) return
        setSaving(true)
        setError(null)
        setSuccessMsg(null)
        try {
            const templateStages = DEFAULT_STAGES_FOR_NEW[activeTab] || DEFAULT_STAGES_FOR_NEW.DEAL
            const payload = {
                name: newPipelineName.trim(),
                entityType: activeTab,
                stages: templateStages.map((s, idx) => ({
                    stageKey: s.stageKey,
                    label: s.label,
                    displayOrder: idx,
                    probability: (s.probability || 0) / 100.0,
                })),
            }
            const res = await api.post('/api/pipelines', payload)
            setCreatingNew(false)
            setNewPipelineName('')
            await loadPipelines(activeTab, res.data?.id)
            setSuccessMsg(`Created new ${activeTab.toLowerCase()} pipeline "${res.data?.name}".`)
            setTimeout(() => setSuccessMsg(null), 5000)
        } catch (err) {
            setError(extractApiErrorMessage(err, 'Failed to create pipeline'))
        } finally {
            setSaving(false)
        }
    }

    const handleDeletePipeline = async () => {
        if (!selectedPipelineId || pipelines.length <= 1) return
        const isConfirmed = await confirm({
            title: 'Delete Pipeline?',
            message: `Delete "${pipelineName}"? Any existing ${activeTab.toLowerCase()}s will automatically move to your remaining pipeline.`,
            confirmText: 'Delete Pipeline',
            confirmColor: T.error,
        })
        if (!isConfirmed) return
        setSaving(true)
        setError(null)
        try {
            await api.delete(`/api/pipelines/${selectedPipelineId}`)
            await loadPipelines(activeTab)
            setSuccessMsg('Pipeline removed cleanly.')
            setTimeout(() => setSuccessMsg(null), 4000)
        } catch (err) {
            setError(extractApiErrorMessage(err, 'Failed to delete pipeline'))
        } finally {
            setSaving(false)
        }
    }

    const handleApplyIndustryTemplate = async () => {
        if (!selectedIndustry) return
        setApplyingTemplate(true)
        setError(null)
        setSuccessMsg(null)
        try {
            await api.post('/api/pipelines/apply-template', {
                industry: selectedIndustry,
                updateCompanyIndustry: true,
            })
            await loadTemplates()
            await loadPipelines(activeTab)
            setShowIndustryPicker(false)
            setSuccessMsg(`Added tailored "${selectedIndustry}" Deal & Lead pipelines to your workspace!`)
            setTimeout(() => setSuccessMsg(null), 6000)
        } catch (err) {
            setError(extractApiErrorMessage(err, 'Failed to apply industry blueprint'))
        } finally {
            setApplyingTemplate(false)
        }
    }

    const handleSubmit = async (e) => {
        e.preventDefault()
        if (!selectedPipelineId) return
        if (stages.length === 0) {
            setError('You must have at least one pipeline stage.')
            return
        }

        for (const s of stages) {
            if (!s.stageKey || s.stageKey.trim() === '') {
                setError('All stages must have a Stage Key.')
                return
            }
            if (!s.label || s.label.trim() === '') {
                setError('All stages must have a Label.')
                return
            }
        }

        setSaving(true)
        setError(null)
        setSuccessMsg(null)

        try {
            const payload = {
                name: pipelineName.trim() || 'Pipeline',
                entityType: activeTab,
                stages: stages.map((s, idx) => ({
                    id: s.id,
                    stageKey: s.stageKey,
                    label: s.label,
                    displayOrder: idx,
                    probability: (Number(s.probability) || 0) / 100.0,
                })),
            }

            const res = await api.put(`/api/pipelines/${selectedPipelineId}`, payload)
            await loadPipelines(activeTab, res.data?.id)
            setSuccessMsg('Pipeline stages saved successfully! Existing records & board columns updated.')
            setTimeout(() => setSuccessMsg(null), 5000)
        } catch (err) {
            setError(extractApiErrorMessage(err, 'Failed to save pipeline configurations'))
        } finally {
            setSaving(false)
        }
    }

    const activePreviewTemplate = (templatesData?.templates || []).find((t) => t.industry === selectedIndustry)

    if (loading && pipelines.length === 0) {
        return (
            <div className="flex flex-col gap-4 py-8 items-center justify-center">
                <div className="w-8 h-8 rounded-full border-4 animate-spin" style={{ borderColor: T.primary, borderTopColor: 'transparent' }} />
                <span className="text-xs font-extrabold" style={{ color: T.textMuted }}>Loading pipeline settings...</span>
            </div>
        )
    }

    return (
        <div className="flex flex-col gap-6 max-w-4xl mx-auto py-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-lg font-black" style={{ color: T.textPrimary }}>Pipelines & Industry Customization</h2>
                    <p className="text-xs leading-relaxed mt-1" style={{ color: T.textMuted }}>
                        Manage multiple Deal and Lead pipelines or apply pre-built workflows matched to your company&apos;s industry.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => setShowIndustryPicker((prev) => !prev)}
                    className="crm-btn-secondary text-xs py-2 px-3.5 flex items-center gap-1.5 shrink-0"
                >
                    <AppIcon name="domain" className="text-[16px]" style={{ color: T.primary }} />
                    {showIndustryPicker ? 'Hide Industry Templates' : 'Industry Templates'}
                </button>
            </div>

            {/* Industry Blueprint Card / Switcher */}
            {(templatesData?.currentIndustry || showIndustryPicker) && (
                <div className="rounded-2xl border p-4 space-y-4" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: T.primaryDim, color: T.primary }}>
                                <AppIcon name="auto_awesome" className="text-[18px]" />
                            </div>
                            <div>
                                <p className="text-xs font-black" style={{ color: T.textPrimary }}>
                                    Workspace Industry: {templatesData?.currentIndustry || 'General / Other'}
                                </p>
                                <p className="text-[11px]" style={{ color: T.textMuted }}>
                                    Apply another industry blueprint to add specialized Lead & Deal pipelines without disturbing existing records.
                                </p>
                            </div>
                        </div>
                    </div>

                    {showIndustryPicker && (
                        <div className="space-y-3 pt-2 border-t" style={{ borderColor: T.borderSubtle }}>
                            <div className="flex flex-wrap gap-2">
                                {(templatesData?.templates || []).map((tpl) => {
                                    const active = tpl.industry === selectedIndustry
                                    return (
                                        <button
                                            key={tpl.industry}
                                            type="button"
                                            onClick={() => setSelectedIndustry(tpl.industry)}
                                            className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer"
                                            style={{
                                                background: active ? T.primary : T.surface,
                                                color: active ? '#fff' : T.textSecondary,
                                                borderColor: active ? T.primary : T.border,
                                            }}
                                        >
                                            {tpl.industry}
                                        </button>
                                    )
                                })}
                            </div>

                            {activePreviewTemplate && (
                                <div className="p-3.5 rounded-xl border space-y-3" style={{ background: T.surface, borderColor: T.border }}>
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                        <div>
                                            <p className="text-xs font-black" style={{ color: T.textPrimary }}>{activePreviewTemplate.industry}</p>
                                            <p className="text-[11px]" style={{ color: T.textMuted }}>{activePreviewTemplate.tagline}</p>
                                        </div>
                                        <button
                                            type="button"
                                            disabled={applyingTemplate}
                                            onClick={handleApplyIndustryTemplate}
                                            className="crm-btn-primary text-xs py-2 px-4 shrink-0"
                                        >
                                            {applyingTemplate ? 'Applying...' : 'Add Industry Pipelines'}
                                        </button>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
                                        <div className="p-2.5 rounded-lg border" style={{ borderColor: T.borderSubtle, background: T.surfaceRaised }}>
                                            <p className="font-black uppercase tracking-wider mb-1.5" style={{ color: T.primary }}>Deal Pipelines ({activePreviewTemplate.dealPipelines?.length || 0})</p>
                                            {(activePreviewTemplate.dealPipelines || []).map((dp) => (
                                                <div key={dp.name} className="mb-1.5 last:mb-0">
                                                    <p className="font-bold" style={{ color: T.textPrimary }}>{dp.name}</p>
                                                    <p style={{ color: T.textMuted }}>{(dp.stages || []).map((s) => s.label).join(' → ')}</p>
                                                </div>
                                            ))}
                                        </div>
                                        <div className="p-2.5 rounded-lg border" style={{ borderColor: T.borderSubtle, background: T.surfaceRaised }}>
                                            <p className="font-black uppercase tracking-wider mb-1.5" style={{ color: T.primary }}>Lead Pipelines ({activePreviewTemplate.leadPipelines?.length || 0})</p>
                                            {(activePreviewTemplate.leadPipelines || []).map((lp) => (
                                                <div key={lp.name} className="mb-1.5 last:mb-0">
                                                    <p className="font-bold" style={{ color: T.textPrimary }}>{lp.name}</p>
                                                    <p style={{ color: T.textMuted }}>{(lp.stages || []).map((s) => s.label).join(' → ')}</p>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Tabs */}
            <div className="flex items-center justify-between gap-4 border-b" style={{ borderColor: T.border }}>
                <div className="flex gap-4">
                    <button
                        type="button"
                        onClick={() => setActiveTab('DEAL')}
                        className={`pb-2 text-sm font-bold transition-all cursor-pointer ${activeTab === 'DEAL' ? 'border-b-2' : 'opacity-60 hover:opacity-100'}`}
                        style={{ color: activeTab === 'DEAL' ? T.primary : T.textPrimary, borderBottomColor: activeTab === 'DEAL' ? T.primary : 'transparent' }}
                    >
                        Deals Pipelines
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('LEAD')}
                        className={`pb-2 text-sm font-bold transition-all cursor-pointer ${activeTab === 'LEAD' ? 'border-b-2' : 'opacity-60 hover:opacity-100'}`}
                        style={{ color: activeTab === 'LEAD' ? T.primary : T.textPrimary, borderBottomColor: activeTab === 'LEAD' ? T.primary : 'transparent' }}
                    >
                        Leads Pipelines
                    </button>
                </div>
                <button
                    type="button"
                    onClick={() => setCreatingNew((p) => !p)}
                    className="mb-1.5 px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer border"
                    style={{ background: T.primaryFaint, borderColor: `${T.primary}40`, color: T.primary }}
                >
                    <AppIcon name="add" className="text-[15px]" />
                    New {activeTab === 'DEAL' ? 'Deal' : 'Lead'} Pipeline
                </button>
            </div>

            {creatingNew && (
                <form onSubmit={handleCreatePipeline} className="p-4 rounded-2xl border flex flex-col sm:flex-row items-stretch sm:items-center gap-3" style={{ background: T.surfaceRaised, borderColor: T.border }}>
                    <input
                        type="text"
                        required
                        value={newPipelineName}
                        onChange={(e) => setNewPipelineName(e.target.value)}
                        placeholder={`e.g. ${activeTab === 'DEAL' ? 'Enterprise Key Accounts' : 'Inbound Partner Leads'}`}
                        className="crm-input flex-1 text-xs"
                        autoFocus
                    />
                    <div className="flex gap-2">
                        <button type="submit" disabled={saving} className="crm-btn-primary text-xs py-2 px-4">
                            Create Pipeline
                        </button>
                        <button type="button" onClick={() => setCreatingNew(false)} className="crm-btn-ghost text-xs py-2 px-3">
                            Cancel
                        </button>
                    </div>
                </form>
            )}

            {/* Multi-Pipeline Switcher Bar */}
            {pipelines.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider mr-1" style={{ color: T.textMuted }}>
                        Select Pipeline:
                    </span>
                    {pipelines.map((p) => {
                        const active = p.id === selectedPipelineId
                        return (
                            <button
                                key={p.id}
                                type="button"
                                onClick={() => selectPipeline(p)}
                                className="px-3.5 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer"
                                style={{
                                    background: active ? T.primaryDim : T.surface,
                                    color: active ? T.primary : T.textSecondary,
                                    borderColor: active ? T.primary : T.border,
                                }}
                            >
                                {p.name} ({p.stages?.length || 0})
                            </button>
                        )
                    })}
                </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                {error && (
                    <div className="px-4 py-3 rounded-xl text-xs font-semibold" style={{ background: T.errorDim, color: T.error }}>
                        {error}
                    </div>
                )}
                {successMsg && (
                    <div className="px-4 py-3 rounded-xl text-xs font-semibold" style={{ background: T.successDim, color: T.success }}>
                        {successMsg}
                    </div>
                )}

                {/* Pipeline Title Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border" style={{ background: T.primaryFaint, borderColor: T.border }}>
                    <div className="flex items-center gap-3 flex-1">
                        <AppIcon name="linear_scale" className="text-[20px]" style={{ color: T.primary }} />
                        <div className="flex flex-col flex-1">
                            <span className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textSecondary }}>Pipeline Name</span>
                            <input
                                type="text"
                                required
                                value={pipelineName}
                                onChange={(e) => setPipelineName(e.target.value)}
                                className="bg-transparent text-sm font-bold border-none outline-none focus:ring-0 p-0"
                                style={{ color: T.textPrimary }}
                                placeholder="Pipeline name..."
                            />
                        </div>
                    </div>
                    {pipelines.length > 1 && (
                        <button
                            type="button"
                            onClick={handleDeletePipeline}
                            disabled={saving}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1 self-start sm:self-center cursor-pointer"
                            style={{ borderColor: `${T.error}40`, color: T.error, background: T.errorDim }}
                        >
                            <AppIcon name="delete" className="text-[14px]" />
                            Delete Pipeline
                        </button>
                    )}
                </div>

                {/* Stages List */}
                <div className="overflow-x-auto scrollbar-none">
                    <div className="flex flex-col gap-2 min-w-[520px]">
                        <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] font-black uppercase tracking-wider" style={{ color: T.textSecondary }}>
                            <div className="col-span-2 sm:col-span-1 text-center">Order</div>
                            <div className="col-span-3">Stage Key</div>
                            <div className="col-span-4">Label</div>
                            <div className="col-span-2 text-center">Win %</div>
                            <div className="col-span-1 text-right">Del</div>
                        </div>

                        <div className="flex flex-col gap-2.5">
                            {stages.map((stage, idx) => {
                                let isTerminal = stage.stageKey === 'WON' || stage.stageKey === 'LOST'
                                if (activeTab === 'LEAD' && (stage.stageKey === 'CONVERTED' || stage.stageKey === 'LOST')) {
                                    isTerminal = true
                                }
                                return (
                                    <div key={idx} className="grid grid-cols-12 gap-3 items-center p-3 rounded-2xl border shadow-sm transition-all hover:shadow-md"
                                        style={{ background: T.surface, borderColor: T.border }}>

                                        <div className="col-span-2 sm:col-span-1 flex flex-col items-center justify-center gap-0.5">
                                            <button
                                                type="button"
                                                onClick={() => moveStage(idx, 'up')}
                                                disabled={idx === 0}
                                                className="text-[16px] hover:opacity-100 disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
                                                style={{ color: T.primary }}
                                            >
                                                <AppIcon name="keyboard_arrow_up" />
                                            </button>
                                            <span className="text-xs font-extrabold" style={{ color: T.textPrimary }}>{idx + 1}</span>
                                            <button
                                                type="button"
                                                onClick={() => moveStage(idx, 'down')}
                                                disabled={idx === stages.length - 1}
                                                className="text-[16px] hover:opacity-100 disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
                                                style={{ color: T.primary }}
                                            >
                                                <AppIcon name="keyboard_arrow_down" />
                                            </button>
                                        </div>

                                        <div className="col-span-3">
                                            <input
                                                type="text"
                                                required
                                                value={stage.stageKey}
                                                onChange={(e) => handleFieldChange(idx, 'stageKey', e.target.value)}
                                                className="crm-input w-full text-xs font-mono font-bold uppercase"
                                                placeholder="STAGE_KEY"
                                                disabled={isTerminal}
                                                title={isTerminal ? 'Standard terminal stages cannot be renamed.' : ''}
                                            />
                                        </div>

                                        <div className="col-span-4 flex flex-col gap-1">
                                            <input
                                                type="text"
                                                required
                                                value={stage.label}
                                                onChange={(e) => handleFieldChange(idx, 'label', e.target.value)}
                                                className="crm-input w-full text-xs font-bold"
                                                placeholder="Stage Label"
                                            />
                                            {activeTab === 'DEAL' && (
                                                Number(stage.probability) >= 100 || stage.stageKey === 'WON' || stage.stageKey === 'CLOSED_WON' ? (
                                                    <span className="text-[9.5px] font-extrabold text-emerald-500 uppercase tracking-wider">
                                                        Won Stage · Triggers ERP / Tally Sync
                                                    </span>
                                                ) : (Number(stage.probability) === 0 || stage.stageKey === 'LOST' || stage.stageKey === 'CLOSED_LOST') ? (
                                                    <span className="text-[9.5px] font-extrabold text-red-400 uppercase tracking-wider">
                                                        Lost Stage
                                                    </span>
                                                ) : null
                                            )}
                                        </div>

                                        <div className="col-span-2">
                                            <input
                                                type="number"
                                                min="0"
                                                max="100"
                                                value={stage.probability ?? 0}
                                                onChange={(e) => handleFieldChange(idx, 'probability', e.target.value)}
                                                className="crm-input w-full text-xs font-bold text-center"
                                            />
                                        </div>

                                        <div className="col-span-1 flex items-center justify-end">
                                            <button
                                                type="button"
                                                disabled={isTerminal}
                                                onClick={() => handleDeleteStage(idx)}
                                                className="w-7 h-7 rounded-lg flex items-center justify-center transition-all hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                                                style={{ color: T.error }}
                                                title={isTerminal ? 'Standard terminal stages cannot be deleted.' : 'Delete Stage'}
                                            >
                                                <AppIcon name="delete" className="text-[16px]" />
                                            </button>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    </div>
                </div>

                {/* Footer Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 mt-2" style={{ borderColor: T.borderSubtle }}>
                    <button
                        type="button"
                        onClick={handleAddStage}
                        className="crm-btn-secondary text-xs py-2 flex items-center gap-1.5"
                    >
                        <AppIcon name="add" className="text-[15px]" />
                        Add Custom Stage
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        className="crm-btn-primary text-xs py-2 flex items-center gap-1.5"
                    >
                        {saving ? (
                            <div className="w-3.5 h-3.5 rounded-full border-2 animate-spin" style={{ borderColor: 'white', borderTopColor: 'transparent' }} />
                        ) : <AppIcon name="save" className="text-[15px]" />}
                        Save Pipeline Config
                    </button>
                </div>
            </form>
        </div>
    )
}
