import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useDispatch, useSelector } from 'react-redux'
import { batchSetDealSyncStatuses, fetchActiveErp } from '../store/dealsSlice'
import { setDealPipelines } from '../store/pipelineSlice'
import { LOST_DEAL_REASONS, T } from '../constants/theme'
import { usePipelineStages } from '../hooks/usePipelineStages'
import TopBar from '../components/TopBar'
import SlideForm from '../components/SlideForm'
import SearchableSelect from '../components/SearchableSelect'
import { Input, Select, Textarea } from '../components/FormField'
import PageHeroBanner from '../components/ui/PageHeroBanner'
import SearchInput from '../components/ui/SearchInput'
import CustomSelect from '../components/ui/CustomSelect'
import DealPanel from '../components/dealPanel/DealPanel'
import DealCard from '../components/deals/DealCard'
import LostDealReasonModal from '../components/deals/LostDealReasonModal'
import EditDealSlideForm from '../components/deals/EditDealSlideForm'
import { usePermissions } from '../hooks/usePermission'
import api, { extractApiErrorMessage } from '../api'
import { profileCache, getCachePrefix } from '../utils/cacheUtils'
import { useDialog } from '../contexts/DialogContext'
import DynamicFields from '../components/DynamicFields'
import SavedViewsBar from '../components/ui/SavedViewsBar'
import Pagination from '../components/Pagination'
import TableShell from '../components/ui/TableShell'
import EmptyTableRow from '../components/ui/EmptyTableRow'
import { SUPPORTED_CURRENCIES, formatDealAmount } from '../utils/currency'
import { isFeatureUnlockedStrict } from '../utils/licensing'
import AppIcon from '../components/ui/AppIcon'

// ── Constants ──────────────────────────────────────────────────
const EMPTY_FORM = { title: '', amount: '', currency: 'INR', exchangeRate: '1', stage: '', expectedCloseDate: '', accountId: '', contactId: '', pipelineId: '', lostReason: LOST_DEAL_REASONS[0], lostReasonNote: '' }
const EMPTY_FILTERS = {
    stage: '',
    ownerId: '',
    accountId: '',
    minAmount: '',
    maxAmount: '',
    createdFrom: '',
    createdTo: '',
    closeFrom: '',
    closeTo: '',
    overdueOnly: false,
    unassignedOnly: false,
}
const DEAL_SORT_OPTIONS = [
    { value: 'createdAt,desc', label: 'Newest Created' },
    { value: 'createdAt,asc', label: 'Oldest Created' },
    { value: 'amount,desc', label: 'Highest Value' },
    { value: 'amount,asc', label: 'Lowest Value' },
    { value: 'expectedCloseDate,asc', label: 'Close Date Soonest' },
    { value: 'stageChangedAt,desc', label: 'Recently Moved' },
    { value: 'title,asc', label: 'Title (A-Z)' },
]
const MAX_KANBAN_CARDS_PER_STAGE = 120
const DEALS_PER_PAGE = 30

const STAGE_COLUMN_BG = {
    NEW:      'rgba(120,113,108,0.05)',
    QUALIFIED:T.primaryFaint,
    PROPOSAL: 'rgba(83,141,141,0.05)',
    WON:      'rgba(22,163,74,0.05)',
    LOST:     'rgba(220,38,38,0.04)',
}

const STAGE_HEADER_BG = {
    NEW:      'rgba(120,113,108,0.10)',
    QUALIFIED:T.primaryFaint,
    PROPOSAL: 'rgba(83,141,141,0.08)',
    WON:      'rgba(22,163,74,0.08)',
    LOST:     'rgba(220,38,38,0.07)',
}

const STAGE_COLUMN_BORDER = {
    NEW:      'rgba(120,113,108,0.22)',
    QUALIFIED:T.primaryDim,
    PROPOSAL: 'rgba(83,141,141,0.22)',
    WON:      'rgba(22,163,74,0.22)',
    LOST:     'rgba(220,38,38,0.18)',
}

export default function Deals() {
    const navigate = useNavigate()
    const [pipelines, setPipelines] = useState([])
    const [selectedPipelineId, setSelectedPipelineId] = useState(null)
    const { getStageLabel, getStageStyle: getPipelineStageStyle, isLostStage } = usePipelineStages('DEAL', selectedPipelineId || null)

    // ── Pagination and Column Cache State Maps ─────────────────
    const [dealsByStage, setDealsByStage] = useState({})
    const [pagesByStage, setPagesByStage] = useState({})
    const [totalPagesByStage, setTotalPagesByStage] = useState({})
    const [loadingByStage, setLoadingByStage] = useState({})
    const [stageTotalsByStage, setStageTotalsByStage] = useState({})

    const [accounts, setAccounts] = useState([])
    const [open, setOpen] = useState(false)
    const [selectedDeal, setSelectedDeal] = useState(null)
    const [search, setSearch] = useState('')
    const [form, setForm] = useState(EMPTY_FORM)
    const [errors, setErrors] = useState({})
    const [contacts, setContacts] = useState([])
    const [loadingContacts, setLoadingContacts] = useState(false)
    const [draggingId, setDraggingId] = useState(null)
    const [overStage, setOverStage] = useState(null)
    const [lostMove, setLostMove] = useState(null)
    const [savingLostMove, setSavingLostMove] = useState(false)
    const [editModalDeal, setEditModalDeal] = useState(null)
    const dragDeal = useRef(null)
    const highlightRef = useRef(null)

    // Pipeline & Filters states
    const [viewMode, setViewMode] = useState('kanban') // 'kanban' | 'list'
    const [showFilters, setShowFilters] = useState(false)
    const [filters, setFilters] = useState(EMPTY_FILTERS)
    const [sortOption, setSortOption] = useState('createdAt,desc')
    const [teamUsers, setTeamUsers] = useState([])

    // List / Paginated & Scroll-Fetch state
    const [listDeals, setListDeals] = useState([])
    const [listPage, setListPage] = useState(0)
    const [listSize, setListSize] = useState(20)
    const [listTotalPages, setListTotalPages] = useState(0)
    const [listTotalElements, setListTotalElements] = useState(0)
    const [listLoading, setListLoading] = useState(false)
    const [listLoadingMore, setListLoadingMore] = useState(false)
    const listAbortRef = useRef(null)
    const listSentinelRef = useRef(null)

    const dispatch = useDispatch()
    const userId = useSelector(state => state.auth.userId)
    const role = useSelector(state => state.auth.role)
    const entitlements = useSelector(state => state.auth.entitlements)
    const erpUnlocked = isFeatureUnlockedStrict(entitlements, 'erpSync', role)
    const can = usePermissions(['DEALS_CREATE', 'DEALS_EDIT', 'DEALS_DELETE', 'DEALS_ASSIGN'])
    const { confirm } = useDialog()
    const isAgent = role === 'AGENT'
    const isAdminOrAbove = role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'COMPANY_SUPER_ADMIN'

    const activeFilterCount = Object.entries(filters).filter(([, v]) => Boolean(v)).length + (sortOption !== 'createdAt,desc' ? 1 : 0)

    const appendFilterParams = useCallback((params, activeFilters = filters, activeSort = sortOption) => {
        if (activeFilters.ownerId) params.set('ownerId', String(activeFilters.ownerId))
        if (activeFilters.accountId) params.set('accountId', String(activeFilters.accountId))
        if (activeFilters.minAmount !== '' && activeFilters.minAmount !== null) params.set('minAmount', String(activeFilters.minAmount))
        if (activeFilters.maxAmount !== '' && activeFilters.maxAmount !== null) params.set('maxAmount', String(activeFilters.maxAmount))
        if (activeFilters.createdFrom) params.set('createdFrom', activeFilters.createdFrom)
        if (activeFilters.createdTo) params.set('createdTo', activeFilters.createdTo)
        if (activeFilters.closeFrom) params.set('closeFrom', activeFilters.closeFrom)
        if (activeFilters.closeTo) params.set('closeTo', activeFilters.closeTo)
        if (activeFilters.overdueOnly) params.set('overdueOnly', 'true')
        if (activeFilters.unassignedOnly) params.set('unassignedOnly', 'true')
        if (activeSort && activeSort !== 'createdAt,desc') params.set('sort', activeSort)
    }, [filters, sortOption])

    const location = useLocation()
    const highlightId = new URLSearchParams(location.search).get('highlight')

    // Ref for holding abort controllers per stage key & board to prevent race conditions
    const abortControllersRef = useRef({})
    const boardAbortRef = useRef(null)
    const prevSearchRef = useRef(search)

    const clearBoardState = useCallback(() => {
        if (boardAbortRef.current) {
            boardAbortRef.current.abort()
            boardAbortRef.current = null
        }
        Object.values(abortControllersRef.current).forEach(c => c?.abort())
        abortControllersRef.current = {}
        if (listAbortRef.current) {
            listAbortRef.current.abort()
            listAbortRef.current = null
        }
        setDealsByStage({})
        setPagesByStage({})
        setTotalPagesByStage({})
        setStageTotalsByStage({})
        setListDeals([])
    }, [])

    // ── Load Stage Deals ───────────────────────────────────────
    const loadStageDeals = async (stageKey, page, isAppend = false, currentSearch = '') => {
        // Abort previous in-flight request for this stage
        if (abortControllersRef.current[stageKey]) {
            abortControllersRef.current[stageKey].abort()
        }
        const controller = new AbortController()
        abortControllersRef.current[stageKey] = controller

        setLoadingByStage(prev => ({ ...prev, [stageKey]: true }))
        try {
            const params = new URLSearchParams({
                stage: stageKey,
                page: String(page),
                size: String(DEALS_PER_PAGE)
            })
            if (selectedPipelineId) params.set('pipelineId', String(selectedPipelineId))
            if (currentSearch.trim()) params.set('search', currentSearch.trim())
            appendFilterParams(params)

            const res = await api.get(`/api/deals/all?${params}`, {
                signal: controller.signal
            })
            
            const data = res.data ?? { content: [], totalPages: 0, stageTotalAmount: 0, stageTotalCount: 0 }
            const content = data.content ?? []
            const totalPages = data.totalPages ?? 0
            const stageTotalAmount = data.stageTotalAmount ?? 0
            const stageTotalCount = data.stageTotalCount ?? 0

            const processed = content.map(d => ({
                ...d,
                _assignedToMe: (d.assignees ?? []).some(u => String(u.id) === String(userId)),
                _isOwner: String(d.owner?.id) === String(userId),
            }))

            if (content.length > 0) {
                dispatch(batchSetDealSyncStatuses(content))
            }

            setDealsByStage(prev => {
                const merged = isAppend ? [...(prev[stageKey] || []), ...processed] : processed
                return {
                    ...prev,
                    [stageKey]: merged.slice(0, MAX_KANBAN_CARDS_PER_STAGE),
                }
            })
            setPagesByStage(prev => ({
                ...prev,
                [stageKey]: page
            }))
            setTotalPagesByStage(prev => ({
                ...prev,
                [stageKey]: totalPages
            }))
            setStageTotalsByStage(prev => ({
                ...prev,
                [stageKey]: { count: stageTotalCount, amount: stageTotalAmount }
            }))
        } catch (err) {
            if (err.name === 'CanceledError' || err.message === 'canceled') return
        } finally {
            if (abortControllersRef.current[stageKey] === controller) {
                setLoadingByStage(prev => ({ ...prev, [stageKey]: false }))
            }
        }
    }

    // Clean up AbortControllers on unmount
    useEffect(() => {
        return () => {
            Object.values(abortControllersRef.current).forEach(c => c.abort())
        }
    }, [])

    // Load initial pipelines, filter options, and active ERP (when licensed)
    useEffect(() => {
        if (erpUnlocked) {
            dispatch(fetchActiveErp())
        }
        const loadPipes = () => {
            api.get('/api/pipelines?entityType=DEAL').then(r => {
                let data = Array.isArray(r.data) ? r.data : []
                data = data.filter(p => p.name !== 'Partnership Pipeline')
                setPipelines(data)
                dispatch(setDealPipelines(data))
                if (data.length > 0) {
                    setSelectedPipelineId(prev => (prev && data.some(p => p.id === prev) ? prev : data[0].id))
                }
            }).catch(() => {})
        }
        loadPipes()
        api.get('/api/user/team', { suppressErrorToast: true }).then(r => setTeamUsers(Array.isArray(r.data) ? r.data : [])).catch(() => {})
        api.get('/api/accounts?page=0&size=100', { suppressErrorToast: true }).then(r => setAccounts(Array.isArray(r.data?.content) ? r.data.content : [])).catch(() => {})
        window.addEventListener('crm-pipelines-updated', loadPipes)
        return () => window.removeEventListener('crm-pipelines-updated', loadPipes)
    }, [dispatch, erpUnlocked])

    const loadAccountOptions = useCallback(async (query = '') => {
        const params = new URLSearchParams({ page: '0', size: '10' })
        if (query.trim()) params.set('search', query.trim())
        const r = await api.get(`/api/accounts?${params}`)
        const nextAccounts = r.data.content ?? []
        setAccounts(nextAccounts)
        return nextAccounts.map(a => ({ id: a.id, label: a.name }))
    }, [])

    const loadContactOptions = useCallback(async (query = '') => {
        const params = new URLSearchParams({ page: '0', size: '10' })
        if (query.trim()) params.set('search', query.trim())
        const r = await api.get(`/api/contacts?${params}`)
        const nextContacts = r.data.content ?? []
        setContacts(nextContacts)
        return nextContacts.map(c => ({ id: c.id, label: `${c.firstName} ${c.lastName}` }))
    }, [])

    const activePipeline = pipelines.find(p => p.id === selectedPipelineId)
    const activeStages = activePipeline ? activePipeline.stages : []

    const loadAllStages = async (currentSearch = '', page = 0) => {
        if (activeStages.length === 0) return
        const stageKeys = activeStages.map(s => s.stageKey)
        if (boardAbortRef.current) {
            boardAbortRef.current.abort()
        }
        const boardController = new AbortController()
        boardAbortRef.current = boardController
        Object.keys(abortControllersRef.current).forEach(key => {
            abortControllersRef.current[key]?.abort()
        })
        setLoadingByStage(() => {
            const next = {}
            stageKeys.forEach(k => { next[k] = true })
            return next
        })
        try {
            const params = new URLSearchParams({ page: String(page), size: String(DEALS_PER_PAGE) })
            const stagesToQuery = filters.stage ? [filters.stage] : stageKeys
            stagesToQuery.forEach(k => params.append('stages', k))
            if (selectedPipelineId) params.set('pipelineId', String(selectedPipelineId))
            if (currentSearch.trim()) params.set('search', currentSearch.trim())
            appendFilterParams(params)

            const res = await api.get(`/api/deals/board?${params}`, { signal: boardController.signal })
            if (boardAbortRef.current !== boardController) return
            const stagesData = res.data?.stages ?? {}
            const nextDeals = {}
            const nextPages = {}
            const nextTotalPages = {}
            const nextTotals = {}

            const allContent = []
            stageKeys.forEach(stageKey => {
                const data = stagesData[stageKey.toUpperCase()] ?? stagesData[stageKey] ?? {}
                const rawList = data.content ?? []
                allContent.push(...rawList)
                const content = rawList.map(d => ({
                    ...d,
                    _assignedToMe: (d.assignees ?? []).some(u => String(u.id) === String(userId)),
                    _isOwner: String(d.owner?.id) === String(userId),
                }))
                nextDeals[stageKey] = content
                nextPages[stageKey] = page
                nextTotalPages[stageKey] = data.totalPages ?? 0
                nextTotals[stageKey] = { count: data.stageTotalCount ?? 0, amount: data.stageTotalAmount ?? 0 }
            })

            if (allContent.length > 0) {
                dispatch(batchSetDealSyncStatuses(allContent))
            }

            setDealsByStage(nextDeals)
            setPagesByStage(nextPages)
            setTotalPagesByStage(nextTotalPages)
            setStageTotalsByStage(nextTotals)
        } catch (err) {
            if (err.name === 'CanceledError' || err.message === 'canceled' || boardController.signal.aborted) return
            stageKeys.forEach(stageKey => loadStageDeals(stageKey, page, false, currentSearch))
        } finally {
            if (boardAbortRef.current === boardController) {
                setLoadingByStage(prev => {
                    const next = { ...prev }
                    stageKeys.forEach(k => { next[k] = false })
                    return next
                })
            }
        }
    }

    const loadListDeals = useCallback(async (page = 0, append = false) => {
        if (!append && listAbortRef.current) {
            listAbortRef.current.abort()
        }
        const controller = new AbortController()
        if (!append) listAbortRef.current = controller

        if (append) setListLoadingMore(true)
        else setListLoading(true)

        try {
            const params = new URLSearchParams({
                page: String(page),
                size: String(listSize),
            })
            if (selectedPipelineId) params.set('pipelineId', String(selectedPipelineId))
            if (filters.stage) params.set('stage', filters.stage)
            if (search.trim()) params.set('search', search.trim())
            appendFilterParams(params)

            const res = await api.get(`/api/deals/all?${params}`, { signal: controller.signal })
            const data = res.data ?? {}
            const processed = (data.content ?? []).map(d => ({
                ...d,
                _assignedToMe: (d.assignees ?? []).some(u => String(u.id) === String(userId)),
                _isOwner: String(d.owner?.id) === String(userId),
            }))
            if (processed.length > 0) {
                dispatch(batchSetDealSyncStatuses(processed))
            }
            setListDeals(prev => (append ? [...prev, ...processed] : processed))
            setListPage(page)
            setListTotalPages(data.totalPages ?? 0)
            setListTotalElements(data.totalElements ?? processed.length)
        } catch (err) {
            if (err.name === 'CanceledError' || err.message === 'canceled') return
        } finally {
            setListLoading(false)
            setListLoadingMore(false)
        }
    }, [listSize, selectedPipelineId, filters, search, sortOption, appendFilterParams, userId, dispatch])

    // Immediately clear stale cards/totals when switching pipelines so old deals never flash under new columns
    useEffect(() => {
        clearBoardState()
    }, [selectedPipelineId, clearBoardState])

    // Trigger loading of stage columns & list view on filter/search/pipeline/view change
    useEffect(() => {
        if (activeStages.length === 0) return
        const searchChanged = prevSearchRef.current !== search
        prevSearchRef.current = search
        const delay = searchChanged ? 300 : 0
        const timer = setTimeout(() => {
            loadAllStages(search, 0)
            if (viewMode === 'list') {
                loadListDeals(0, false)
            }
        }, delay)
        return () => clearTimeout(timer)
    }, [selectedPipelineId, search, activeStages.length, filters, sortOption, viewMode, listSize])

    // Scroll-fetch-more observer in List view
    useEffect(() => {
        if (viewMode !== 'list' || !listSentinelRef.current) return
        const el = listSentinelRef.current
        const observer = new IntersectionObserver((entries) => {
            if (entries[0]?.isIntersecting && !listLoading && !listLoadingMore && listPage < listTotalPages - 1) {
                loadListDeals(listPage + 1, true)
            }
        }, { threshold: 0.1 })
        observer.observe(el)
        return () => observer.disconnect()
    }, [viewMode, listLoading, listLoadingMore, listPage, listTotalPages, loadListDeals])

    // Highlight deal scrolling
    useEffect(() => {
        if (!highlightId || !highlightRef.current) return
        const timer = setTimeout(() => highlightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200)
        return () => clearTimeout(timer)
    }, [highlightId, dealsByStage])

    // Keep a ref to selectedDeal to avoid stale closure in URL sync effect
    const selectedDealRef = useRef(selectedDeal)
    useEffect(() => {
        selectedDealRef.current = selectedDeal
    }, [selectedDeal])

    // Monitor URL parameters for selected deal profiles
    useEffect(() => {
        const queryParams = new URLSearchParams(location.search)
        const dealIdParam = queryParams.get('dealId')
        if (!dealIdParam) {
            setSelectedDeal(null)
            return
        }

        // Keep selectedDeal if it matches the current dealId to prevent unwanted re-renders/closes
        if (selectedDealRef.current && String(selectedDealRef.current.id) === String(dealIdParam)) {
            return
        }

        let found = null
        Object.values(dealsByStage).forEach(list => {
            const f = list.find(d => String(d.id) === String(dealIdParam))
            if (f) found = f
        })

        if (found) {
            setSelectedDeal(found)
        } else {
            // If the deal is not on page 0 in memory, pull directly from backend profile api
            api.get(`/api/deals/${dealIdParam}/profile`)
                .then(r => {
                    if (r.data?.deal) {
                        const loaded = {
                            ...r.data.deal,
                            _assignedToMe: (r.data.deal.assignees ?? []).some(u => String(u.id) === String(userId)),
                            _isOwner: String(r.data.deal.owner?.id) === String(userId)
                        }
                        if (loaded.pipelineId) {
                            setSelectedPipelineId(prev => (String(prev) === String(loaded.pipelineId) ? prev : loaded.pipelineId))
                        }
                        setSelectedDeal(loaded)
                    }
                })
                .catch(() => {
                    setSelectedDeal({
                        id: parseInt(dealIdParam),
                        stage: 'NEW',
                        title: 'Loading Deal...'
                    })
                })
        }
    }, [location.search])

    const getStageStyle = (stageKey) => {
        return getPipelineStageStyle(stageKey)
    }
    const getStageColBg = (stageKey) => {
        const keyUpper = stageKey.toUpperCase()
        if (STAGE_COLUMN_BG[keyUpper]) return STAGE_COLUMN_BG[keyUpper]
        const style = getStageStyle(stageKey)
        return style.accent && style.accent.startsWith('#') ? `${style.accent}05` : 'rgba(234,88,12,0.02)'
    }
    const getStageHeaderBg = (stageKey) => {
        const keyUpper = stageKey.toUpperCase()
        if (STAGE_HEADER_BG[keyUpper]) return STAGE_HEADER_BG[keyUpper]
        const style = getStageStyle(stageKey)
        return style.accent && style.accent.startsWith('#') ? `${style.accent}0f` : 'rgba(234,88,12,0.05)'
    }
    const getStageColBorder = (stageKey) => {
        const keyUpper = stageKey.toUpperCase()
        if (STAGE_COLUMN_BORDER[keyUpper]) return STAGE_COLUMN_BORDER[keyUpper]
        const style = getStageStyle(stageKey)
        return style.accent && style.accent.startsWith('#') ? `${style.accent}33` : 'rgba(234,88,12,0.15)'
    }

    const setField = (key, value) => setForm(f => ({ ...f, [key]: value }))
    const setEvent = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }))
    
    const resetForm = () => { 
        setForm({
            title: '',
            amount: '',
            currency: 'INR',
            exchangeRate: '1',
            stage: activeStages[0]?.stageKey || 'NEW',
            expectedCloseDate: '',
            accountId: '',
            contactId: '',
            pipelineId: selectedPipelineId,
            lostReason: LOST_DEAL_REASONS[0],
            lostReasonNote: ''
        })
        setContacts([]) 
        setErrors({})
    }

    const openCreateForm = () => {
        setForm({
            title: '',
            amount: '',
            currency: 'INR',
            exchangeRate: '1',
            stage: activeStages[0]?.stageKey || 'NEW',
            expectedCloseDate: '',
            accountId: '',
            contactId: '',
            pipelineId: selectedPipelineId,
            lostReason: LOST_DEAL_REASONS[0],
            lostReasonNote: ''
        })
        setErrors({})
        setOpen(true)
    }

    const onAccountChange = async (accountId) => {
        setField('accountId', accountId)
    }

    const submit = async (e) => {
        e.preventDefault()

        const newErrors = {}
        if (!form.title) newErrors.title = 'Required'
        if (!form.amount) newErrors.amount = 'Required'
        if (!form.stage) newErrors.stage = 'Required'
        if (!form.expectedCloseDate) newErrors.expectedCloseDate = 'Required'
        
        const formPipelineId = form.pipelineId || selectedPipelineId
        const isLostCreate = isLostStage(form.stage, formPipelineId)
        if (isLostCreate && !form.lostReason) {
            newErrors.lostReason = 'Required'
        }

        if (Object.keys(newErrors).length > 0) {
            setErrors(newErrors)
            return
        }

        try {
            await api.post('/api/deals', {
                title: form.title,
                amount: form.amount ? parseFloat(form.amount) : null,
                currency: form.currency || 'INR',
                exchangeRate: form.exchangeRate ? parseFloat(form.exchangeRate) : null,
                stage: form.stage,
                expectedCloseDate: form.expectedCloseDate || null,
                accountId: form.accountId || null,
                contactId: form.contactId || null,
                pipelineId: formPipelineId,
                lostReason: isLostCreate ? form.lostReason : null,
                lostReasonNote: isLostCreate ? form.lostReasonNote || null : null,
                customValues: form.customValues || {},
            })
            setOpen(false)
            resetForm()
            setErrors({})
            // Reload stage page 0
            loadStageDeals(form.stage, 0, false, search)
        } catch (err) {
            if (err?.response?.data?.fields) {
                setErrors(err.response.data.fields)
            } else {
                setErrors({ general: extractApiErrorMessage(err) })
            }
        }
    }

    // ── Helper to open deal and sync URL query ────────────────
    const handleOpenDeal = (deal) => {
        setSelectedDeal(deal)
        const params = new URLSearchParams(location.search)
        params.set('dealId', deal.id)
        navigate(`${location.pathname}?${params.toString()}`, { replace: false })
    }

    // ── Helper to scan and update cards in place ────────────────
    const updateDealInStage = (dealId, updatedDeal) => {
        const processed = {
            ...updatedDeal,
            _assignedToMe: (updatedDeal.assignees ?? []).some(u => String(u.id) === String(userId)),
            _isOwner: String(updatedDeal.owner?.id) === String(userId),
        }
        setDealsByStage(prev => {
            const next = { ...prev }
            Object.keys(next).forEach(stg => {
                if (next[stg] && next[stg].some(d => d.id === dealId)) {
                    next[stg] = next[stg].map(d => d.id === dealId ? processed : d)
                }
            })
            return next
        })
    }

    // ── Unified persistStageChange with snapshotted optimistic recovery ──
    const persistStageChange = async (deal, targetStage, lostData = {}) => {
        const sourceStage = deal.stage
        if (sourceStage === targetStage) return

        // 1. Take snapshots
        const prevDealsByStage = { ...dealsByStage }
        const prevStageTotals = { ...stageTotalsByStage }

        const sourceList = dealsByStage[sourceStage] || []
        const dealToMove = sourceList.find(d => d.id === deal.id)
        if (!dealToMove) return

        const updatedDeal = { ...dealToMove, stage: targetStage, ...lostData }

        // Remove from source and prepend to target
        const newSourceList = sourceList.filter(d => d.id !== deal.id)
        const targetList = dealsByStage[targetStage] || []
        const newTargetList = [updatedDeal, ...targetList]

        // Update stage totals (count and amount sum)
        const amountDiff = deal.amount ?? 0
        const newStageTotals = { ...prevStageTotals }

        if (newStageTotals[sourceStage]) {
            newStageTotals[sourceStage] = {
                count: Math.max(0, newStageTotals[sourceStage].count - 1),
                amount: Math.max(0, newStageTotals[sourceStage].amount - amountDiff)
            }
        }
        if (newStageTotals[targetStage]) {
            newStageTotals[targetStage] = {
                count: newStageTotals[targetStage].count + 1,
                amount: newStageTotals[targetStage].amount + amountDiff
            }
        } else {
            newStageTotals[targetStage] = {
                count: 1,
                amount: amountDiff
            }
        }

        // Apply Optimistic Update
        setDealsByStage(prev => ({
            ...prev,
            [sourceStage]: newSourceList,
            [targetStage]: newTargetList
        }))
        setStageTotalsByStage(newStageTotals)

        try {
            profileCache.delete(`${getCachePrefix()}:${deal.id}`)
            const r = await api.put(`/api/deals/${deal.id}`, {
                title: deal.title,
                amount: deal.amount ?? null,
                stage: targetStage,
                expectedCloseDate: deal.expectedCloseDate ?? null,
                accountId: deal.account?.id ?? null,
                contactId: deal.contact?.id ?? null,
                pipelineId: selectedPipelineId,
                lostReason: lostData.lostReason ?? deal.lostReason ?? null,
                lostReasonNote: lostData.lostReasonNote ?? deal.lostReasonNote ?? null,
            })

            const savedDeal = {
                ...r.data,
                _assignedToMe: (r.data.assignees ?? []).some(u => String(u.id) === String(userId)),
                _isOwner: String(r.data.owner?.id) === String(userId),
            }

            // Sync targets
            setDealsByStage(prev => ({
                ...prev,
                [targetStage]: (prev[targetStage] || []).map(d => d.id === deal.id ? savedDeal : d)
            }))
        } catch {
            // Restore snapshot state on API error/reject
            setDealsByStage(prevDealsByStage)
            setStageTotalsByStage(prevStageTotals)
        }
    }

    const handleDrop = async (stage) => {
        if (!dragDeal.current || dragDeal.current.stage === stage) {
            setDraggingId(null); setOverStage(null); dragDeal.current = null; return
        }
        const deal = dragDeal.current

        if (!isAdminOrAbove && !can.DEALS_EDIT) {
            setDraggingId(null); setOverStage(null); dragDeal.current = null; return
        }
        if (isAgent) {
            const isOwner = String(deal.owner?.id) === String(userId)
            const isAssignee = (deal.assignees ?? []).some(u => String(u.id) === String(userId))
            if (!isOwner && !isAssignee) {
                setDraggingId(null); setOverStage(null); dragDeal.current = null; return
            }
        }

        setDraggingId(null); setOverStage(null); dragDeal.current = null

        if (isLostStage(stage, selectedPipelineId) && !deal.lostReason) {
            setLostMove({ deal, stage })
            return
        }

        await persistStageChange(deal, stage)
    }

    // Sum total deals across the entire pipeline
    const totalPipelineDealsCount = Object.values(stageTotalsByStage).reduce((sum, stats) => sum + (stats?.count || 0), 0)

    const subtitleText = isAgent
        ? `Total Deals - ${totalPipelineDealsCount} (Assigned to you)`
        : `Total Deals - ${totalPipelineDealsCount} · ${activePipeline ? activePipeline.name : 'Kanban board'}`

    // ── Pipeline totals for summary strip (uses server aggregates)
    const pipelineTotals = activeStages.map(stageObj => {
        const key = stageObj.stageKey
        const style = getStageStyle(key)
        const stats = stageTotalsByStage[key] || { count: 0, amount: 0 }
        return {
            stage: key,
            label: stageObj.label,
            count: stats.count,
            value: stats.amount,
            style: style,
        }
    })

    return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
            <TopBar />
            <main className="p-4 sm:p-8 flex-1 overflow-hidden flex flex-col">

                {/* ── Ultra-Premium Hero Banner ──────────────────── */}
                <PageHeroBanner
                    icon="handshake"
                    title="Deals"
                    subtitle={subtitleText}
                    actions={
                        <>
                            {pipelines.length > 1 && (
                                <div className="w-full sm:w-48 text-center shrink-0">
                                    <CustomSelect
                                        value={selectedPipelineId || ''}
                                        onChange={e => {
                                            const pid = Number(e.target.value)
                                            setSelectedPipelineId(pid)
                                            setFilters(prev => ({ ...prev, stage: '' }))
                                        }}
                                        className="px-4 py-2 rounded-xl text-sm font-semibold transition-all duration-150 outline-none cursor-pointer text-center"
                                        style={{
                                            background: 'rgba(255,255,255,0.08)',
                                            border: '1px solid rgba(255,255,255,0.18)',
                                            color: '#fff',
                                        }}>
                                        {pipelines.map(p => (
                                            <option key={p.id} value={p.id}>
                                                {p.name}
                                            </option>
                                        ))}
                                    </CustomSelect>
                                </div>
                            )}
                            <SearchInput value={search} onChange={setSearch} placeholder="Search deals..." />
                            <button
                                type="button"
                                onClick={() => setShowFilters(prev => !prev)}
                                className="crm-btn-ghost whitespace-nowrap shrink-0 flex items-center gap-1.5"
                                style={{
                                    borderColor: (showFilters || activeFilterCount > 0) ? '#fff' : undefined,
                                    background: (showFilters || activeFilterCount > 0) ? 'rgba(255,255,255,0.16)' : undefined,
                                }}
                            >
                                <AppIcon name="tune" className="text-[17px]" />
                                Filters
                                {activeFilterCount > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black" style={{ background: T.primary, color: '#fff' }}>
                                        {activeFilterCount}
                                    </span>
                                )}
                            </button>
                            <div className="inline-flex rounded-xl p-1 border shrink-0" style={{ background: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.18)' }}>
                                <button
                                    type="button"
                                    onClick={() => setViewMode('kanban')}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-all"
                                    style={{
                                        background: viewMode === 'kanban' ? '#FFFFFF' : 'transparent',
                                        color: viewMode === 'kanban' ? '#0F172A' : '#E2E8F0',
                                    }}
                                >
                                    <AppIcon name="view_kanban" className="text-[15px]" />
                                    Kanban
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setViewMode('list')}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-all"
                                    style={{
                                        background: viewMode === 'list' ? '#FFFFFF' : 'transparent',
                                        color: viewMode === 'list' ? '#0F172A' : '#E2E8F0',
                                    }}
                                >
                                    <AppIcon name="table_rows" className="text-[15px]" />
                                    List
                                </button>
                            </div>
                            {can.DEALS_CREATE && (
                                <button onClick={openCreateForm}
                                    className="crm-btn-primary whitespace-nowrap shrink-0 w-full sm:w-auto">
                                    <AppIcon name="add" className="text-[18px]" />
                                    New Deal
                                </button>
                            )}
                        </>
                    }
                />

                <SavedViewsBar
                    entityType="DEAL"
                    currentFilters={{ search, pipelineId: selectedPipelineId, filters, sortOption, viewMode }}
                    currentSort={[sortOption]}
                    onApplyView={(view) => {
                        setSearch(view.filtersJson?.search || '')
                        if (view.filtersJson?.pipelineId) {
                            setSelectedPipelineId(Number(view.filtersJson.pipelineId))
                        }
                        if (view.filtersJson?.filters) {
                            setFilters({ ...EMPTY_FILTERS, ...view.filtersJson.filters })
                        }
                        if (view.filtersJson?.sortOption) setSortOption(view.filtersJson.sortOption)
                        if (view.filtersJson?.viewMode) setViewMode(view.filtersJson.viewMode)
                    }}
                    onResetView={() => {
                        setSearch('')
                        setFilters(EMPTY_FILTERS)
                        setSortOption('createdAt,desc')
                    }}
                />

                {/* ── Expandable Rich Deals Filter Panel ───── */}
                {showFilters && (
                    <div className="mb-4 p-4 rounded-2xl border space-y-3" style={{ background: T.surface, borderColor: T.border }}>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                            <div className="flex flex-col gap-1">
                                <label className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Stage</label>
                                <select
                                    value={filters.stage}
                                    onChange={e => setFilters(f => ({ ...f, stage: e.target.value }))}
                                    className="crm-input text-xs py-1.5"
                                >
                                    <option value="">All Stages</option>
                                    {activeStages.map(s => <option key={s.stageKey} value={s.stageKey}>{s.label}</option>)}
                                </select>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Owner / Assignee</label>
                                <select
                                    value={filters.ownerId}
                                    onChange={e => setFilters(f => ({ ...f, ownerId: e.target.value }))}
                                    className="crm-input text-xs py-1.5"
                                >
                                    <option value="">All Team Members</option>
                                    {teamUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                                </select>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Account</label>
                                <select
                                    value={filters.accountId}
                                    onChange={e => setFilters(f => ({ ...f, accountId: e.target.value }))}
                                    className="crm-input text-xs py-1.5"
                                >
                                    <option value="">All Accounts</option>
                                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                                </select>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Sort Order</label>
                                <select
                                    value={sortOption}
                                    onChange={e => setSortOption(e.target.value)}
                                    className="crm-input text-xs py-1.5"
                                >
                                    {DEAL_SORT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                                </select>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div className="flex flex-col gap-1">
                                    <label className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Min Value</label>
                                    <input
                                        type="number"
                                        placeholder="0"
                                        value={filters.minAmount}
                                        onChange={e => setFilters(f => ({ ...f, minAmount: e.target.value }))}
                                        className="crm-input text-xs py-1.5"
                                    />
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Max Value</label>
                                    <input
                                        type="number"
                                        placeholder="Any"
                                        value={filters.maxAmount}
                                        onChange={e => setFilters(f => ({ ...f, maxAmount: e.target.value }))}
                                        className="crm-input text-xs py-1.5"
                                    />
                                </div>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Created From</label>
                                <input
                                    type="date"
                                    value={filters.createdFrom}
                                    onChange={e => setFilters(f => ({ ...f, createdFrom: e.target.value }))}
                                    className="crm-input text-xs py-1.5"
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Created To</label>
                                <input
                                    type="date"
                                    value={filters.createdTo}
                                    onChange={e => setFilters(f => ({ ...f, createdTo: e.target.value }))}
                                    className="crm-input text-xs py-1.5"
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Close Date From</label>
                                <input
                                    type="date"
                                    value={filters.closeFrom}
                                    onChange={e => setFilters(f => ({ ...f, closeFrom: e.target.value }))}
                                    className="crm-input text-xs py-1.5"
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-[10px] font-black uppercase tracking-wider" style={{ color: T.textMuted }}>Close Date To</label>
                                <input
                                    type="date"
                                    value={filters.closeTo}
                                    onChange={e => setFilters(f => ({ ...f, closeTo: e.target.value }))}
                                    className="crm-input text-xs py-1.5"
                                />
                            </div>
                            <div className="flex items-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => { setFilters(EMPTY_FILTERS); setSortOption('createdAt,desc') }}
                                    className="crm-btn-secondary w-full text-xs py-2 justify-center"
                                >
                                    Reset All
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t" style={{ borderColor: T.borderSubtle }}>
                            <span className="text-[10px] font-black uppercase tracking-wider mr-1" style={{ color: T.textMuted }}>Quick Filters:</span>
                            <button
                                type="button"
                                onClick={() => setFilters(f => ({ ...f, overdueOnly: !f.overdueOnly }))}
                                className="px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer"
                                style={{
                                    background: filters.overdueOnly ? T.errorDim : T.surfaceRaised,
                                    color: filters.overdueOnly ? T.error : T.textSecondary,
                                    borderColor: filters.overdueOnly ? T.error : T.border,
                                }}
                            >
                                Overdue Only
                            </button>
                            <button
                                type="button"
                                onClick={() => setFilters(f => ({ ...f, unassignedOnly: !f.unassignedOnly }))}
                                className="px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer"
                                style={{
                                    background: filters.unassignedOnly ? T.warningDim : T.surfaceRaised,
                                    color: filters.unassignedOnly ? T.warning : T.textSecondary,
                                    borderColor: filters.unassignedOnly ? T.warning : T.border,
                                }}
                            >
                                Unassigned Only
                            </button>
                            <button
                                type="button"
                                onClick={() => setFilters(f => ({ ...f, ownerId: f.ownerId === String(userId) ? '' : String(userId || '') }))}
                                className="px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer"
                                style={{
                                    background: filters.ownerId === String(userId) ? T.primaryDim : T.surfaceRaised,
                                    color: filters.ownerId === String(userId) ? T.primary : T.textSecondary,
                                    borderColor: filters.ownerId === String(userId) ? T.primary : T.border,
                                }}
                            >
                                My Deals
                            </button>
                            <button
                                type="button"
                                onClick={() => setFilters(f => ({ ...f, minAmount: f.minAmount === '100000' ? '' : '100000' }))}
                                className="px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer"
                                style={{
                                    background: filters.minAmount === '100000' ? T.successDim : T.surfaceRaised,
                                    color: filters.minAmount === '100000' ? T.success : T.textSecondary,
                                    borderColor: filters.minAmount === '100000' ? T.success : T.border,
                                }}
                            >
                                High Value (₹1L+)
                            </button>
                        </div>
                    </div>
                )}

                {viewMode === 'list' ? (
                    <>
                        {/* ── Pipeline summary strip (single row in List view) ───── */}
                        <div className="flex gap-3 mb-5 overflow-x-auto pb-1 shrink-0 kanban-scroll">
                            {pipelineTotals.map(({ stage, label, count, value, style }) => (
                                <div key={stage}
                                    onClick={() => setFilters(f => ({ ...f, stage: f.stage === stage ? '' : stage }))}
                                    className="rounded-2xl p-4 min-w-[200px] flex-1 shrink-0 flex flex-col justify-between gap-2 transition-all duration-200 border relative overflow-hidden group hover:scale-[1.01] cursor-pointer"
                                    style={{
                                        background: T.surface,
                                        borderColor: filters.stage === stage ? style.accent : T.border,
                                        boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                                    }}>
                                    <div className="absolute inset-x-0 top-0 h-[2.5px]" style={{ background: style.accent }} />
                                    <div className="flex items-center justify-between gap-1">
                                        <span className="text-[10px] font-black uppercase tracking-wider truncate"
                                            style={{ color: style.accent }}>{label}</span>
                                        <span className="text-[10.5px] font-black px-2 py-0.5 rounded-full shrink-0"
                                            style={{ background: style.badgeBg, color: style.badgeColor, border: `1px solid ${style.accent}25` }}>
                                            {count}
                                        </span>
                                    </div>
                                    <p className="text-base sm:text-lg font-black tracking-tight" style={{ color: T.textPrimary }}>
                                        {value > 0 ? `₹${Number(value).toLocaleString('en-IN')}` : '₹0'}
                                    </p>
                                </div>
                            ))}
                        </div>
                    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto rounded-2xl border" style={{ background: T.surface, borderColor: T.border }}>
                        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b shrink-0" style={{ borderColor: T.borderSubtle }}>
                            <span className="text-xs font-bold" style={{ color: T.textSecondary }}>
                                Showing {listDeals.length} of {listTotalElements} deals
                            </span>
                            <div className="flex items-center gap-2">
                                <label className="text-[11px] font-bold" style={{ color: T.textMuted }}>Rows/page:</label>
                                <select
                                    value={listSize}
                                    onChange={e => setListSize(Number(e.target.value))}
                                    className="crm-input text-xs py-1 px-2 w-20"
                                >
                                    <option value={20}>20</option>
                                    <option value={50}>50</option>
                                    <option value={100}>100</option>
                                </select>
                            </div>
                        </div>

                        <TableShell
                            loading={listLoading}
                            headers={[
                                'Deal',
                                'Stage',
                                'Amount',
                                'Account',
                                'Expected Close',
                                'Owner',
                                { label: 'Actions', align: 'right' },
                            ]}
                        >
                            <tbody>
                                {listDeals.length === 0 && !listLoading ? (
                                    <EmptyTableRow colSpan={7} message="No deals match the current filters." />
                                ) : (
                                    listDeals.map(deal => {
                                        const st = getStageStyle(deal.stage, deal.pipelineId)
                                        return (
                                            <tr
                                                key={deal.id}
                                                onClick={() => handleOpenDeal(deal)}
                                                className="cursor-pointer transition-colors hover:bg-black/5"
                                                style={{ borderBottom: `1px solid ${T.borderSubtle}` }}
                                            >
                                                <td className="py-3 px-4 text-sm font-bold" style={{ color: T.textPrimary }}>{deal.title}</td>
                                                <td className="py-3 px-4">
                                                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold" style={{ background: st.badgeBg, color: st.badgeColor }}>
                                                        {getStageLabel(deal.stage, deal.pipelineId)}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-xs font-extrabold" style={{ color: T.primary }}>
                                                    {formatDealAmount(deal.amount, deal.currency)}
                                                </td>
                                                <td className="py-3 px-4 text-xs" style={{ color: T.textSecondary }}>{deal.account?.name || '—'}</td>
                                                <td className="py-3 px-4 text-xs" style={{ color: T.textSecondary }}>{deal.expectedCloseDate || '—'}</td>
                                                <td className="py-3 px-4 text-xs" style={{ color: T.textSecondary }}>{deal.owner?.name || '—'}</td>
                                                <td className="py-3 px-4 text-right" onClick={e => e.stopPropagation()}>
                                                    {(can.DEALS_EDIT && (isAdminOrAbove || deal._isOwner || deal._assignedToMe)) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setEditModalDeal(deal)}
                                                            className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                                                            style={{ color: T.textMuted }}
                                                            title="Edit Deal"
                                                        >
                                                            <AppIcon name="edit" className="text-[16px]" />
                                                        </button>
                                                    )}
                                                </td>
                                            </tr>
                                        )
                                    })
                                )}
                            </tbody>
                        </TableShell>

                        {/* Infinite Scroll Sentinel + Manual Load More + Page Numbers */}
                        <div ref={listSentinelRef} className="py-2 flex flex-col items-center gap-2">
                            {listLoadingMore && (
                                <span className="text-xs font-bold" style={{ color: T.textMuted }}>Loading more deals...</span>
                            )}
                            {!listLoadingMore && listPage < listTotalPages - 1 && (
                                <button
                                    type="button"
                                    onClick={() => loadListDeals(listPage + 1, true)}
                                    className="px-4 py-1.5 rounded-xl text-xs font-bold border cursor-pointer"
                                    style={{ borderColor: T.border, color: T.primary, background: T.surfaceRaised }}
                                >
                                    Load More Deals ({listDeals.length}/{listTotalElements})
                                </button>
                            )}
                        </div>
                        <Pagination
                            page={listPage}
                            totalPages={listTotalPages}
                            totalElements={listTotalElements}
                            pageSize={listSize}
                            onPage={(nextPage) => loadListDeals(nextPage, false)}
                        />
                    </div>
                    </>
                ) : (
                    /* ── Synced single-line Pipeline summary strip + Kanban columns ───── */
                    (() => {
                        const visibleTotals = pipelineTotals.filter(p => !filters.stage || p.stage === filters.stage)
                        const visibleStages = activeStages.filter(s => !filters.stage || s.stageKey === filters.stage)
                        const colTrack = `repeat(${Math.max(visibleStages.length, 1)}, minmax(310px, 1fr))`
                        return (
                    <div className="flex-1 min-h-0 overflow-x-auto pb-4 kanban-scroll">
                        <div className="grid h-full min-h-0 gap-y-4 gap-x-4"
                            style={{
                                gridTemplateColumns: colTrack,
                                gridTemplateRows: 'auto minmax(0, 1fr)',
                                minWidth: `${Math.max(visibleStages.length, 1) * 326}px`,
                            }}>
                        {visibleTotals.map(({ stage, label, count, value, style }) => (
                            <div key={`summary-${stage}`}
                                onClick={() => setFilters(f => ({ ...f, stage: f.stage === stage ? '' : stage }))}
                                className="rounded-2xl p-4 flex flex-col justify-between gap-2 transition-all duration-200 border relative overflow-hidden group hover:scale-[1.01] cursor-pointer"
                                style={{
                                    background: T.surface,
                                    borderColor: filters.stage === stage ? style.accent : T.border,
                                    boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                                }}>
                                <div className="absolute inset-x-0 top-0 h-[2.5px]" style={{ background: style.accent }} />
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-[10px] font-black uppercase tracking-wider truncate"
                                        style={{ color: style.accent }}>{label}</span>
                                    <span className="text-[10.5px] font-black px-2 py-0.5 rounded-full shrink-0"
                                        style={{ background: style.badgeBg, color: style.badgeColor, border: `1px solid ${style.accent}25` }}>
                                        {count}
                                    </span>
                                </div>
                                <p className="text-base sm:text-lg font-black tracking-tight" style={{ color: T.textPrimary }}>
                                    {value > 0 ? `₹${Number(value).toLocaleString('en-IN')}` : '₹0'}
                                </p>
                            </div>
                        ))}
                        {visibleStages.map(stageObj => {
                            const stage = stageObj.stageKey
                            const stageDeals = dealsByStage[stage] || []
                            const style = getStageStyle(stage)
                            const stats = stageTotalsByStage[stage] || { count: 0, amount: 0 }
                            const totalValue = stats.amount
                            const isOver = overStage === stage
                            const colBg = getStageColBg(stage)
                            const colBorder = isOver ? style.accent : getStageColBorder(stage)

                            return (
                                <div key={stage}
                                    className="flex flex-col min-h-0 transition-all duration-200"
                                    style={{
                                        borderRadius: 20, overflow: 'hidden', height: '100%',
                                        background: colBg,
                                        border: isOver ? `2px dashed ${style.accent}` : `1.5px solid ${colBorder}`,
                                        boxShadow: isOver
                                            ? `0 0 0 3px ${style.accent}25, 0 8px 24px rgba(0,0,0,0.12)`
                                            : '0 2px 10px rgba(0,0,0,0.04)',
                                    }}
                                    onDragOver={e => { e.preventDefault(); setOverStage(stage) }}
                                    onDragLeave={() => setOverStage(null)}
                                    onDrop={() => handleDrop(stage)}>

                                    {/* Column header */}
                                    <div className="px-4 py-3.5 flex items-center justify-between border-b"
                                        style={{
                                            background: getStageHeaderBg(stage),
                                            borderColor: `${style.accent}30`,
                                        }}>
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div className="w-2.5 h-2.5 rounded-full shrink-0"
                                                style={{ background: style.accent, boxShadow: `0 0 8px ${style.accent}` }} />
                                            <span className="text-[12px] font-black uppercase tracking-[0.10em] truncate"
                                                style={{ color: style.accent }}>
                                                {stageObj.label}
                                            </span>
                                            <span className="text-[10.5px] font-extrabold px-2 py-0.5 rounded-full shrink-0"
                                                style={{
                                                    background: style.badgeBg,
                                                    color: style.badgeColor,
                                                    border: `1px solid ${style.accent}30`,
                                                }}>
                                                {stats.count}
                                            </span>
                                        </div>
                                        {totalValue > 0 && (
                                            <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg shrink-0 ml-1 tracking-tight"
                                                style={{
                                                    background: style.badgeBg,
                                                    color: style.badgeColor,
                                                    border: `1px solid ${style.accent}25`,
                                                }}>
                                                ₹{Number(totalValue).toLocaleString('en-IN')}
                                            </span>
                                        )}
                                    </div>

                                    {/* Cards area — scrolls vertically & auto-fetches next page on scroll */}
                                    <div
                                        onScroll={(e) => {
                                            const el = e.currentTarget
                                            const hasMore = (pagesByStage[stage] ?? 0) < (totalPagesByStage[stage] ?? 0) - 1
                                            if (hasMore && !loadingByStage[stage] && stageDeals.length < MAX_KANBAN_CARDS_PER_STAGE) {
                                                if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
                                                    loadStageDeals(stage, (pagesByStage[stage] || 0) + 1, true, search)
                                                }
                                            }
                                        }}
                                        style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, padding: 12, minHeight: 0 }}
                                    >
                                        {stageDeals.map(deal => {
                                            const isHighlighted = String(deal.id) === String(highlightId)
                                            const canDrag = isAdminOrAbove || (can.DEALS_EDIT && (deal._isOwner || deal._assignedToMe))
                                            const canDelete = can.DEALS_DELETE && (isAdminOrAbove || deal._isOwner)

                                            return (
                                                <div key={deal.id} ref={isHighlighted ? highlightRef : null}>
                                                    <DealCard
                                                        deal={deal}
                                                        stage={stage}
                                                        isDragging={draggingId === deal.id}
                                                        draggable={canDrag}
                                                        onDragStart={() => { setDraggingId(deal.id); dragDeal.current = deal }}
                                                        onDragEnd={() => { setDraggingId(null); setOverStage(null) }}
                                                        highlighted={isHighlighted}
                                                        assignedToMe={deal._assignedToMe}
                                                        canAssign={can.DEALS_ASSIGN}
                                                        onClick={() => handleOpenDeal(deal)}
                                                        onAssigned={updated => updateDealInStage(deal.id, updated)}
                                                        onEdit={(can.DEALS_EDIT && (isAdminOrAbove || deal._isOwner || deal._assignedToMe)) ? () => setEditModalDeal(deal) : undefined}
                                                        onRemove={canDelete ? async () => {
                                                            const isConfirmed = await confirm({
                                                                title: 'Delete Deal?',
                                                                message: `Are you sure you want to delete the deal "${deal.title}"? This action cannot be undone.`
                                                            })
                                                            if (!isConfirmed) return

                                                            profileCache.delete(`${getCachePrefix()}:${deal.id}`)
                                                            await api.delete(`/api/deals/${deal.id}`)
                                                            loadStageDeals(stage, 0, false, search)
                                                        } : undefined}
                                                    />
                                                </div>
                                            )
                                        })}

                                        {/* Load More Button */}
                                        {pagesByStage[stage] < totalPagesByStage[stage] - 1
                                            && (stageDeals.length < MAX_KANBAN_CARDS_PER_STAGE) && (
                                            <button
                                                type="button"
                                                onClick={() => loadStageDeals(stage, (pagesByStage[stage] || 0) + 1, true, search)}
                                                disabled={loadingByStage[stage]}
                                                className="w-full py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 border border-dashed hover:border-solid mt-2 outline-none"
                                                style={{
                                                    background: T.surface,
                                                    borderColor: style.accent + '40',
                                                    color: style.accent
                                                }}
                                                onMouseEnter={e => e.currentTarget.style.background = style.badgeBg}
                                                onMouseLeave={e => e.currentTarget.style.background = T.surface}
                                            >
                                                {loadingByStage[stage] ? (
                                                    <>
                                                        <span className="animate-spin rounded-full h-3 w-3 border-2 border-current border-t-transparent" />
                                                        Loading...
                                                    </>
                                                ) : (
                                                    <>
                                                        <AppIcon name="expand_more" className="text-[15px]" />
                                                        Load More
                                                    </>
                                                )}
                                            </button>
                                        )}

                                        {stageDeals.length === 0 && !loadingByStage[stage] && (
                                            <div className="flex-1 flex flex-col items-center justify-center py-10 gap-2 rounded-xl mx-0.5"
                                                style={{
                                                    border: `2px dashed ${isOver ? style.accent : style.accent + '30'}`,
                                                    background: isOver ? style.badgeBg : 'transparent',
                                                    transition: 'all 0.15s',
                                                }}>
                                                <AppIcon name="inbox" className="text-[24px]"
                                                    style={{ color: isOver ? style.accent : style.accent + '50' }} />
                                                <p className="text-[11px] font-semibold"
                                                    style={{ color: isOver ? style.accent : style.accent + '60' }}>
                                                    {isOver ? 'Drop here' : 'No deals'}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                        </div>
                    </div>
                        )
                    })()
                )}
            </main>

            {/* Create Deal slide form */}
            <SlideForm open={open} onClose={() => { setOpen(false); resetForm() }} title="New Deal" onSubmit={submit}>
                {errors.general && (
                    <div className="mb-4 text-xs font-semibold" style={{ color: T.error }}>{errors.general}</div>
                )}
                <Input label="Deal Title *" value={form.title} onChange={setEvent('title')} required error={errors.title} />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input label={`Amount (${form.currency || 'INR'}) *`} type="number" value={form.amount} onChange={setEvent('amount')} required error={errors.amount} />
                    <Select label="Currency" value={form.currency || 'INR'} onChange={e => {
                        const code = e.target.value
                        const meta = SUPPORTED_CURRENCIES.find(c => c.code === code)
                        setForm(f => ({ ...f, currency: code, exchangeRate: String(meta?.rateToInr ?? 1) }))
                    }}>
                        {SUPPORTED_CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code} ({c.symbol.trim()})</option>)}
                    </Select>
                </div>
                {form.currency && form.currency !== 'INR' && (
                    <Input label="Exchange Rate to INR" type="number" step="0.0001" value={form.exchangeRate} onChange={setEvent('exchangeRate')} />
                )}
                
                {pipelines.length > 0 && (
                    <Select label="Pipeline *" value={form.pipelineId || ''} onChange={e => {
                        const pid = Number(e.target.value);
                        setField('pipelineId', pid);
                        // Reset stage to the first stage of the selected pipeline
                        const selectedPipe = pipelines.find(p => p.id === pid);
                        if (selectedPipe && selectedPipe.stages.length > 0) {
                            setField('stage', selectedPipe.stages[0].stageKey);
                        }
                    }} required error={errors.pipelineId || errors.pipeline}>
                        {pipelines.map(p => (<option key={p.id} value={p.id}>{p.name}</option>))}
                    </Select>
                )}

                <Select label="Stage *" value={form.stage} onChange={setEvent('stage')} required error={errors.stage}>
                    {(pipelines.find(p => p.id === Number(form.pipelineId || selectedPipelineId))?.stages || []).map(s => (
                        <option key={s.stageKey} value={s.stageKey}>{s.label}</option>
                    ))}
                </Select>

                {isLostStage(form.stage, form.pipelineId || selectedPipelineId) && (
                    <>
                        <Select label="Lost Reason *" value={form.lostReason} onChange={setEvent('lostReason')} required error={errors.lostReason}>
                            {LOST_DEAL_REASONS.map(reason => <option key={reason} value={reason}>{reason}</option>)}
                        </Select>
                        <Textarea label="Lost Reason Note" value={form.lostReasonNote}
                            onChange={setEvent('lostReasonNote')}
                            placeholder="Optional competitor, pricing issue, missing feature..."
                            error={errors.lostReasonNote} />
                    </>
                )}

                <Input label="Expected Close Date *" type="date" value={form.expectedCloseDate} onChange={setEvent('expectedCloseDate')} required error={errors.expectedCloseDate} />
                <SearchableSelect
                    label="Account"
                    value={form.accountId}
                    onChange={onAccountChange}
                    options={accounts.map(a => ({ id: a.id, label: a.name }))}
                    onSearch={loadAccountOptions}
                    placeholder="Search account..."
                    error={errors.accountId || errors.account}
                />
                <SearchableSelect
                    label="Contact"
                    value={form.contactId}
                    onChange={v => setField('contactId', v)}
                    options={contacts.map(c => ({ id: c.id, label: `${c.firstName} ${c.lastName}` }))}
                    onSearch={loadContactOptions}
                    placeholder={loadingContacts ? 'Loading...' : 'Select contact...'}
                    error={errors.contactId || errors.contact}
                />

                <div className="mt-6">
                    <DynamicFields 
                        entityType="DEAL" 
                        values={form.customValues || {}} 
                        onChange={(key, val) => setForm(f => ({ ...f, customValues: { ...(f.customValues || {}), [key]: val } }))} 
                    />
                </div>
            </SlideForm>

            {/* Deal panel */}
            {selectedDeal && (
                <DealPanel
                    deal={selectedDeal}
                    initialTab={new URLSearchParams(location.search).get('tab')}
                    onDealUpdated={(updated) => {
                        if (updated) {
                            if (selectedPipelineId && updated.pipelineId && String(updated.pipelineId) !== String(selectedPipelineId)) {
                                loadAllStages(search, 0)
                            } else {
                                updateDealInStage(updated.id, updated)
                            }
                            if (selectedDeal && selectedDeal.id === updated.id) {
                                setSelectedDeal(prev => ({ ...prev, ...updated }))
                            }
                        }
                    }}
                    onClose={() => {
                        const currentStg = selectedDeal?.stage
                        setSelectedDeal(null)
                        const params = new URLSearchParams(location.search)
                        params.delete('dealId')
                        params.delete('tab')
                        const searchStr = params.toString() ? `?${params.toString()}` : ''
                        navigate(`${location.pathname}${searchStr}`, { replace: true })
                        if (currentStg) loadStageDeals(currentStg, 0, false, search)
                    }}
                    canEdit={can.DEALS_EDIT || (isAgent && (selectedDeal._isOwner || selectedDeal._assignedToMe))}
                    onEdit={() => setEditModalDeal(selectedDeal)}
                    onDelete={can.DEALS_DELETE && (isAdminOrAbove || selectedDeal._isOwner) ? async (id) => {
                        const isConfirmed = await confirm({
                            title: 'Delete Deal?',
                            message: 'Are you sure you want to delete this deal? This action cannot be undone.'
                        })
                        if (!isConfirmed) return

                        profileCache.delete(`${getCachePrefix()}:${id}`)
                        await api.delete(`/api/deals/${id}`)
                        const deletedStage = selectedDeal?.stage
                        setSelectedDeal(null)
                        const params = new URLSearchParams(location.search)
                        params.delete('dealId')
                        params.delete('tab')
                        const searchStr = params.toString() ? `?${params.toString()}` : ''
                        navigate(`${location.pathname}${searchStr}`, { replace: true })
                        if (deletedStage) loadStageDeals(deletedStage, 0, false, search)
                    } : undefined}
                />
            )}

            <LostDealReasonModal
                open={Boolean(lostMove)}
                deal={lostMove?.deal}
                saving={savingLostMove}
                onClose={() => setLostMove(null)}
                onConfirm={async (payload) => {
                    if (!lostMove) return
                    setSavingLostMove(true)
                    await persistStageChange(lostMove.deal, lostMove.stage, payload)
                    setSavingLostMove(false)
                    setLostMove(null)
                }}
            />
            {editModalDeal && (
                <EditDealSlideForm
                    open={!!editModalDeal}
                    deal={editModalDeal}
                    onClose={() => setEditModalDeal(null)}
                    onSuccess={(updated) => {
                        profileCache.delete(`${getCachePrefix()}:${updated.id}`)
                        loadAllStages(search, 0)
                        if (selectedDeal && selectedDeal.id === updated.id) {
                            setSelectedDeal(updated)
                        }
                    }}
                />
            )}
        </div>
    )
}
