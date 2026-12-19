import { useSelector } from 'react-redux'
import { useCallback, useMemo } from 'react'
import { STAGE_LABELS, STAGE_STYLES, T } from '../constants/theme'

export const DEFAULT_LEAD_STAGES = [
    { stageKey: 'NEW', label: 'New Lead' },
    { stageKey: 'CONTACTED', label: 'Contacted' },
    { stageKey: 'QUALIFIED', label: 'Qualified' },
    { stageKey: 'CONVERTED', label: 'Converted' },
    { stageKey: 'LOST', label: 'Lost' },
]

export const normalizeStageKey = (key) =>
    key ? String(key).trim().toUpperCase().replace(/[\s_-]+/g, '') : ''

export const isWonStageKey = (key) => {
    const norm = normalizeStageKey(key)
    return norm === 'WON' || norm === 'CLOSEDWON' || norm === 'DEALWON'
}

export const isLostStageKey = (key) => {
    const norm = normalizeStageKey(key)
    return norm === 'LOST' || norm === 'CLOSEDLOST' || norm === 'DEALLOST' || norm === 'DROPPED' || norm === 'CANCELLED'
}

const normalizeProb = (raw) => {
    if (raw === null || raw === undefined || raw === '') return null
    const num = Number(raw)
    if (Number.isNaN(num)) return null
    return num > 1 ? num / 100 : num
}

const sortStages = (list) =>
    [...(list || [])].sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))

const EMPTY_LIST = []

export function usePipelineStages(entityType = 'DEAL', pipelineId = null) {
    const rawPipelines = useSelector(state =>
        entityType === 'LEAD' ? state.pipeline.leadPipelines : state.pipeline.dealPipelines
    )
    const rawFallbackStages = useSelector(state =>
        entityType === 'LEAD' ? state.pipeline.leadStages : state.pipeline.dealStages
    )
    const pipelines = rawPipelines || EMPTY_LIST
    const fallbackStages = rawFallbackStages || EMPTY_LIST

    const stages = useMemo(() => {
        if (pipelineId != null && pipelines.length > 0) {
            const match = pipelines.find(p => String(p.id) === String(pipelineId))
            if (match && Array.isArray(match.stages)) {
                return sortStages(match.stages)
            }
        }
        if (fallbackStages && fallbackStages.length > 0) {
            return sortStages(fallbackStages)
        }
        if (pipelines.length > 0 && Array.isArray(pipelines[0].stages)) {
            return sortStages(pipelines[0].stages)
        }
        return entityType === 'LEAD' ? DEFAULT_LEAD_STAGES : []
    }, [pipelines, fallbackStages, pipelineId, entityType])

    const findStageObj = useCallback((stageKey, overridePipelineId = pipelineId) => {
        if (!stageKey) return null
        const keyUpper = String(stageKey).trim().toUpperCase()
        const normTarget = normalizeStageKey(stageKey)

        if (overridePipelineId != null && pipelines.length > 0) {
            const pipe = pipelines.find(p => String(p.id) === String(overridePipelineId))
            if (pipe && Array.isArray(pipe.stages)) {
                const hit = pipe.stages.find(s =>
                    s.stageKey?.toUpperCase() === keyUpper || normalizeStageKey(s.stageKey) === normTarget
                )
                if (hit) return { stage: hit, list: sortStages(pipe.stages) }
            }
        }

        const inActive = stages.find(s =>
            s.stageKey?.toUpperCase() === keyUpper || normalizeStageKey(s.stageKey) === normTarget
        )
        if (inActive) return { stage: inActive, list: stages }

        for (const p of pipelines) {
            const hit = (p.stages || []).find(s =>
                s.stageKey?.toUpperCase() === keyUpper || normalizeStageKey(s.stageKey) === normTarget
            )
            if (hit) return { stage: hit, list: sortStages(p.stages) }
        }
        return null
    }, [pipelines, stages, pipelineId])

    const isWonStage = useCallback((stageKey, overridePipelineId = pipelineId) => {
        if (!stageKey) return false
        if (isWonStageKey(stageKey)) return true
        if (isLostStageKey(stageKey)) return false
        const found = findStageObj(stageKey, overridePipelineId)
        const p = normalizeProb(found?.stage?.probability)
        return p !== null && p >= 0.999
    }, [findStageObj, pipelineId])

    const isLostStage = useCallback((stageKey, overridePipelineId = pipelineId) => {
        if (!stageKey) return false
        if (isLostStageKey(stageKey)) return true
        if (isWonStageKey(stageKey)) return false
        const found = findStageObj(stageKey, overridePipelineId)
        const p = normalizeProb(found?.stage?.probability)
        return p !== null && p <= 0.0001
    }, [findStageObj, pipelineId])

    const getStageLabel = useCallback((stageKey, overridePipelineId = pipelineId) => {
        if (!stageKey) return 'No value'
        const found = findStageObj(stageKey, overridePipelineId)
        if (found?.stage?.label) return found.stage.label
        const keyUpper = String(stageKey).toUpperCase()
        return STAGE_LABELS[keyUpper] || stageKey
    }, [findStageObj, pipelineId])

    const getStageStyle = useCallback((stageKey, overridePipelineId = pipelineId) => {
        if (!stageKey) return { accent: T.primary, badgeBg: T.primaryDim, badgeColor: T.primary }
        const keyUpper = String(stageKey).toUpperCase()
        if (STAGE_STYLES[keyUpper]) return STAGE_STYLES[keyUpper]
        if (isWonStage(stageKey, overridePipelineId)) return STAGE_STYLES.WON
        if (isLostStage(stageKey, overridePipelineId)) return STAGE_STYLES.LOST

        const found = findStageObj(stageKey, overridePipelineId)
        const list = found?.list || stages
        const index = list.findIndex(s => s.stageKey?.toUpperCase() === keyUpper)
        const colors = [
            { accent: '#EA580C', badgeBg: 'rgba(234,88,12,0.12)', badgeColor: '#EA580C' },
            { accent: '#2563EB', badgeBg: 'rgba(37,99,235,0.12)', badgeColor: '#2563EB' },
            { accent: '#538D8D', badgeBg: 'rgba(83,141,141,0.12)', badgeColor: '#538D8D' },
            { accent: '#16A34A', badgeBg: 'rgba(22,163,74,0.12)', badgeColor: '#16A34A' },
            { accent: '#DC2626', badgeBg: 'rgba(220,38,38,0.12)', badgeColor: '#DC2626' },
            { accent: '#DB2777', badgeBg: 'rgba(219,39,119,0.12)', badgeColor: '#DB2777' },
            { accent: '#8B5CF6', badgeBg: 'rgba(139,92,246,0.12)', badgeColor: '#8B5CF6' },
            { accent: '#D97706', badgeBg: 'rgba(217,119,6,0.12)', badgeColor: '#D97706' },
        ]
        if (index >= 0) {
            return colors[index % colors.length]
        }
        return { accent: '#EA580C', badgeBg: 'rgba(234,88,12,0.12)', badgeColor: '#EA580C' }
    }, [findStageObj, isWonStage, isLostStage, stages, pipelineId])

    return { pipelines, stages, getStageLabel, getStageStyle, isWonStage, isLostStage }
}
