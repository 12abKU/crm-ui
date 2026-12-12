import { useState, useRef, useEffect, useCallback } from 'react'
import { Field } from './FormField'
import { T } from '../constants/theme'
import { useFloating, autoUpdate, offset, flip, shift, size, FloatingPortal } from '@floating-ui/react'
import AppIcon from './ui/AppIcon'

export default function SearchableSelect({
    label,
    value,
    onChange,
    options = [],
    placeholder = 'Select...',
    disabled = false,
    loading = false,
    error,
    onSearch,
    searchDelay = 250,
    minSearchLength = 0,
    menuPlacement = 'bottom',
    creatable = false,
    maxItems = 7,
    clearable = true,
    fullWidth = false,
    compact = false,
    minMenuWidth,
    searchPlaceholder = 'Search...',
}) {
    const [open, setOpen] = useState(false)
    const [search, setSearch] = useState('')
    const [remoteOptions, setRemoteOptions] = useState([])
    const [remoteLoading, setRemoteLoading] = useState(false)
    const ref = useRef(null)
    const floatingElRef = useRef(null)
    const inputRef = useRef(null)
    const requestIdRef = useRef(0)
    const onSearchRef = useRef(onSearch)

    useEffect(() => {
        onSearchRef.current = onSearch
    }, [onSearch])

    const isToolbar = !label && !compact

    const { refs, floatingStyles } = useFloating({
        open,
        onOpenChange: setOpen,
        placement: menuPlacement,
        whileElementsMounted: autoUpdate,
        middleware: [
            offset(4),
            flip({ padding: 8 }),
            shift({ padding: 8 }),
            size({
                apply({ rects, elements }) {
                    const minW = minMenuWidth || ((isToolbar && !fullWidth) ? 240 : 0)
                    Object.assign(elements.floating.style, {
                        width: `${Math.max(rects.reference.width, minW)}px`,
                        maxWidth: 'calc(100vw - 24px)',
                    })
                }
            })
        ]
    })

    const setReferenceRef = useCallback((node) => {
        refs.setReference(node)
    }, [refs])

    const setFloatingRef = useCallback((node) => {
        floatingElRef.current = node
        refs.setFloating(node)
    }, [refs])

    useEffect(() => {
        const h = (e) => {
            const wrapper = ref.current;
            const floating = floatingElRef.current;
            if (wrapper && !wrapper.contains(e.target) && (!floating || !floating.contains(e.target))) setOpen(false)
        }
        document.addEventListener('mousedown', h)
        return () => document.removeEventListener('mousedown', h)
    }, [open])
    useEffect(() => { if (open && inputRef.current) inputRef.current.focus() }, [open])

    useEffect(() => {
        requestIdRef.current += 1
        if (!open || !onSearchRef.current) return

        const q = search.trim()
        const requestId = requestIdRef.current
        if (q.length < minSearchLength) {
            const timer = setTimeout(() => {
                if (requestId === requestIdRef.current) {
                    setRemoteOptions([])
                    setRemoteLoading(false)
                }
            }, 0)
            return () => clearTimeout(timer)
        }

        const timer = setTimeout(() => {
            if (requestId !== requestIdRef.current || !onSearchRef.current) return
            setRemoteLoading(true)
            Promise.resolve(onSearchRef.current(q))
                .then(result => {
                    if (requestId === requestIdRef.current) {
                        setRemoteOptions(Array.isArray(result) ? result : [])
                    }
                })
                .catch(() => {
                    if (requestId === requestIdRef.current) setRemoteOptions([])
                })
                .finally(() => {
                    if (requestId === requestIdRef.current) setRemoteLoading(false)
                })
        }, searchDelay)

        return () => clearTimeout(timer)
    }, [open, search, searchDelay, minSearchLength])

    const hasRemoteSource = Boolean(onSearch)
    const displayOptions = hasRemoteSource
        ? (remoteOptions.length > 0 || search.trim() !== '' ? remoteOptions : options)
        : options
    let filtered = onSearch
        ? displayOptions.slice(0, maxItems)
        : options.filter(o =>
            (o.label || '').toLowerCase().includes(search.toLowerCase()) ||
            (o.sublabel || '').toLowerCase().includes(search.toLowerCase())
          ).slice(0, maxItems)
    
    if (creatable && search.trim() !== '') {
        const qLower = search.trim().toLowerCase()
        const exactMatch = displayOptions.find(
            o => String(o.id).toLowerCase() === qLower || (o.label || '').toLowerCase() === qLower
        )
        if (!exactMatch) {
            filtered = [...filtered, { id: search.trim(), label: `Create "${search.trim()}"`, isNew: true }]
        }
    }

    const selectedOption = [...options, ...displayOptions].find(o => String(o.id) === String(value))
    const selectedLabel = selectedOption ? selectedOption.label : (value ? String(value) : undefined)
    const isLoading = loading || remoteLoading

    const content = (
        <div className="relative" ref={ref}>
            <button type="button" disabled={disabled} ref={setReferenceRef}
                onClick={() => !disabled && setOpen(o => !o)}
                className={compact
                    ? 'w-full px-2.5 py-1.5 rounded-lg border font-medium text-xs flex items-center justify-between gap-2 text-left outline-none transition-all duration-150'
                    : 'crm-select w-full flex items-center justify-between gap-2 text-left transition-all duration-150'}
                style={compact ? {
                    background: T.surfaceRaised,
                    borderColor: error ? T.error : T.border,
                    color: selectedLabel ? T.textPrimary : T.textMuted,
                    opacity: disabled ? 0.4 : 1,
                    cursor: disabled ? 'not-allowed' : 'pointer',
                } : { 
                    opacity: disabled ? 0.4 : 1, 
                    cursor: disabled ? 'not-allowed' : 'pointer', 
                    color: selectedLabel ? T.textPrimary : T.textMuted, 
                    paddingRight: 10, 
                    minWidth: (isToolbar && !fullWidth) ? 200 : undefined,
                    borderColor: error ? T.error : undefined,
                    boxShadow: error ? `0 0 0 3px ${T.error}15` : undefined
                }}>
                <span className={`truncate ${compact ? 'text-xs' : 'text-sm'}`}>{selectedLabel || placeholder}</span>
                <div className="flex items-center gap-1 shrink-0">
                    {clearable && selectedLabel && !disabled && (
                        <AppIcon name="close" onClick={e => { e.stopPropagation(); onChange(''); setSearch('') }}
                            className="text-[15px]" style={{ color: T.textMuted }} />
                    )}
                    <AppIcon name="expand_more" className="text-[18px]"
                        style={{ color: T.textMuted, transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none' }} />
                </div>
            </button>

            {open && (
                <FloatingPortal>
                    <div className="rounded-xl overflow-hidden z-[120]"
                        ref={setFloatingRef}
                        style={{
                            background: T.surface,
                            border: `1px solid ${T.border}`,
                            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                            ...floatingStyles
                        }}>
                        <div className="p-2" style={{ borderBottom: `1px solid ${T.borderSubtle}` }}>
                            <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ background: T.bg }}>
                                <AppIcon name="search" className="text-[16px]" style={{ color: T.textMuted }} />
                                <input ref={inputRef} type="text" value={search} onChange={e => setSearch(e.target.value)}
                                    placeholder={searchPlaceholder} className="flex-1 bg-transparent text-sm outline-none" style={{ color: T.textPrimary }} />
                            </div>
                        </div>
                        <div style={{ maxHeight: 240, overflowY: 'auto' }}>
                            {isLoading && (filtered.length === 0 || search.trim() !== '') ? (
                                <div className="flex items-center justify-center py-6 gap-2">
                                    <div className="w-4 h-4 rounded-full border-2 animate-spin" style={{ borderColor: T.primary, borderTopColor: 'transparent' }} />
                                    <span className="text-xs" style={{ color: T.textMuted }}>Loading...</span>
                                </div>
                            ) : filtered.length === 0 ? (
                                <div className="py-6 text-center text-xs" style={{ color: T.textMuted }}>
                                    {search ? 'No results' : 'No options'}
                                </div>
                            ) : (
                                <>
                                    {filtered.map(opt => {
                                        const active = String(opt.id) === String(value)
                                        const isNewItem = opt.isNew
                                        return (
                                            <button key={opt.id} type="button"
                                                onClick={() => { onChange(String(opt.id), opt); setSearch(''); setOpen(false) }}
                                                className="w-full text-left px-3.5 py-2.5 text-sm transition-colors flex items-start gap-2 cursor-pointer"
                                                style={{ background: active ? T.primary : 'transparent', color: active ? '#fff' : (isNewItem ? T.primary : T.textSecondary) }}
                                                onMouseEnter={e => { if (!active) e.currentTarget.style.background = T.surfaceRaised }}
                                                onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}>
                                                {isNewItem && <AppIcon name="add_circle" className="text-[16px] mt-0.5" />}
                                                <div className="min-w-0 flex-1">
                                                    <div className="truncate font-medium text-xs sm:text-sm">{opt.label}</div>
                                                    {opt.sublabel && (
                                                        <div className="truncate text-[11px] mt-0.5"
                                                            style={{ color: active ? 'rgba(255,255,255,0.85)' : T.textMuted }}>
                                                            {opt.sublabel}
                                                        </div>
                                                    )}
                                                </div>
                                            </button>
                                        )
                                    })}
                                    {displayOptions.length > maxItems && !creatable && (
                                        <p className="text-center text-[10px] py-2" style={{ color: T.textMuted, borderTop: `1px solid ${T.borderSubtle}` }}>
                                            {onSearch ? 'Type to search for more' : `${displayOptions.length - maxItems} more — type to search`}
                                        </p>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </FloatingPortal>
            )}
        </div>
    )

    return label ? <Field label={label} error={error}>{content}</Field> : content
}
