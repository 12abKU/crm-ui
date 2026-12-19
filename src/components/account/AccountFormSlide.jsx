import { useState } from 'react'
import { TAGS, EMPLOYEE_RANGES, T } from '../../constants/theme'
import { INDIAN_STATES, INDIAN_STATE_OPTIONS } from '../../constants/indianStates'
import SlideForm from '../SlideForm'
import { Input, Select, Textarea } from '../FormField'
import SearchableSelect from '../SearchableSelect'
import DynamicFields from '../DynamicFields'
import DuplicateModal from '../ui/DuplicateModal'
import api, { extractApiErrorMessage } from '../../api'

const EMPTY_FORM = {
    name: '',
    website: '',
    phone: '',
    industry: '',
    employeeRange: '',
    tag: '',
    gstin: '',
    stateCode: '',
    stateName: '',
    billingAddress: '',
    customValues: {},
}

function resolveInitialState(account) {
    if (!account) return { ...EMPTY_FORM }
    const gstin = (account.gstin || '').trim().toUpperCase()
    let stateCode = (account.stateCode || '').trim()
    let stateName = (account.stateName || '').trim()

    if (!stateCode && stateName) {
        const byName = INDIAN_STATES.find(([, label]) => label.toLowerCase() === stateName.toLowerCase())
        if (byName) stateCode = byName[0]
    }
    if (!stateCode && gstin.length >= 2) {
        const byPrefix = INDIAN_STATES.find(([code]) => code === gstin.slice(0, 2))
        if (byPrefix) {
            stateCode = byPrefix[0]
            if (!stateName) stateName = byPrefix[1]
        }
    }
    if (stateCode && !stateName) {
        const byCode = INDIAN_STATES.find(([code]) => code === stateCode)
        if (byCode) stateName = byCode[1]
    }

    return {
        name: account.name || '',
        website: account.website || '',
        phone: account.phone || '',
        industry: account.industry || '',
        employeeRange: account.employeeRange || '',
        tag: account.tag || '',
        gstin,
        stateCode,
        stateName,
        billingAddress: account.billingAddress || '',
        customValues: account.customValues || {},
    }
}

const STATE_SELECT_OPTIONS = INDIAN_STATE_OPTIONS.map(({ id, label }) => ({
    id,
    label: `${label} (${id})`,
    stateName: label,
}))

export default function AccountFormSlide({ open, onClose, initialData = null, onSaved, onViewDuplicate }) {
    if (!open) return null
    return (
        <AccountFormSlideInner
            key={initialData?.id || 'new'}
            open={open}
            onClose={onClose}
            initialData={initialData}
            onSaved={onSaved}
            onViewDuplicate={onViewDuplicate}
        />
    )
}

function AccountFormSlideInner({ open, onClose, initialData, onSaved, onViewDuplicate }) {
    const isEdit = Boolean(initialData?.id)
    const initialForm = resolveInitialState(initialData)
    const [form, setForm] = useState(initialForm)
    const [customTag, setCustomTag] = useState(Boolean(initialForm.tag && !TAGS.includes(initialForm.tag)))
    const [errors, setErrors] = useState({})
    const [duplicates, setDuplicates] = useState([])
    const [showDuplicateModal, setShowDuplicateModal] = useState(false)

    const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

    const handleGstinChange = (raw) => {
        const val = raw.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15)
        setForm(f => {
            const next = { ...f, gstin: val }
            if (val.length >= 2) {
                const match = INDIAN_STATES.find(([code]) => code === val.slice(0, 2))
                if (match) {
                    next.stateCode = match[0]
                    next.stateName = match[1]
                }
            }
            return next
        })
    }

    const executeSave = async () => {
        const payload = {
            ...form,
            gstin: form.gstin.trim().toUpperCase(),
            stateCode: form.stateCode.trim(),
            stateName: form.stateName.trim(),
            billingAddress: form.billingAddress.trim(),
        }
        try {
            let res
            if (isEdit) {
                res = await api.put(`/api/accounts/${initialData.id}`, payload)
            } else {
                res = await api.post('/api/accounts', payload)
            }
            setShowDuplicateModal(false)
            setDuplicates([])
            setErrors({})
            if (onSaved) onSaved(res?.data || payload, isEdit)
            onClose()
        } catch (err) {
            if (err?.response?.data?.fields) {
                setErrors(err.response.data.fields)
            } else {
                setErrors({ general: extractApiErrorMessage(err) })
            }
        }
    }

    const submit = async (e) => {
        e.preventDefault()

        const newErrors = {}
        if (!form.name) newErrors.name = 'Required'
        if (!form.website) newErrors.website = 'Required'
        const phoneDigits = form.phone ? form.phone.replace(/\D/g, '') : ''
        if (!form.phone) newErrors.phone = 'Required'
        else if (phoneDigits.length < 10 || phoneDigits.length > 12) {
            newErrors.phone = 'Phone number must be digits only, between 10 and 12 digits'
        }
        if (!form.industry) newErrors.industry = 'Required'
        if (!form.employeeRange) newErrors.employeeRange = 'Required'
        if (!form.tag) newErrors.tag = 'Required'
        if (form.gstin && form.gstin.trim().length !== 15) {
            newErrors.gstin = 'GSTIN must be exactly 15 characters'
        }

        if (Object.keys(newErrors).length > 0) {
            setErrors(newErrors)
            return
        }

        try {
            const r = await api.post('/api/accounts/duplicates', form, { suppressErrorToast: true })
            let matches = r.data ?? []
            if (isEdit) {
                matches = matches.filter(m => String(m.id) !== String(initialData.id))
            }
            if (matches.length > 0) {
                setDuplicates(matches)
                setShowDuplicateModal(true)
                return
            }
        } catch {
            // proceed if duplicate check fails
        }
        await executeSave()
    }

    return (
        <>
            <SlideForm title={isEdit ? 'Edit Account' : 'Add Account'} open={open} onClose={onClose} onSubmit={submit}>
                {errors.general && (
                    <div className="mb-2 text-xs font-semibold" style={{ color: T.error }}>{errors.general}</div>
                )}
                <Input label="Company Name *" value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Tata Motors" required error={errors.name} />
                <Input label="Website *" value={form.website} onChange={e => set('website', e.target.value)} placeholder="tatamotors.com" required error={errors.website} />
                <Input label="Phone *" value={form.phone} onChange={e => {
                    const val = e.target.value.replace(/\D/g, '').slice(0, 12)
                    set('phone', val)
                }} placeholder="999999999999" required error={errors.phone} />
                <Input label="Industry *" value={form.industry} onChange={e => set('industry', e.target.value)} placeholder="Technology" required error={errors.industry} />
                <Select label="Employee Range *" value={form.employeeRange} onChange={e => set('employeeRange', e.target.value)} required error={errors.employeeRange}>
                    <option value="">Select range</option>
                    {EMPLOYEE_RANGES.map(r => <option key={r} value={r}>{r}</option>)}
                </Select>

                {customTag ? (
                    <div className="flex gap-2 items-end">
                        <div className="flex-1">
                            <Input label="Custom Tag *" value={form.tag} onChange={e => set('tag', e.target.value)} placeholder="e.g. Partner" required error={errors.tag} />
                        </div>
                        <button type="button" onClick={() => { setCustomTag(false); set('tag', '') }} className="text-xs mb-3 font-semibold underline" style={{ color: T.primary }}>
                            Choose from list
                        </button>
                    </div>
                ) : (
                    <Select label="Tag *" value={form.tag} onChange={e => {
                        if (e.target.value === '__custom__') {
                            setCustomTag(true)
                            set('tag', '')
                        } else {
                            set('tag', e.target.value)
                        }
                    }} error={errors.tag}>
                        <option value="">Select tag</option>
                        {TAGS.map(t => <option key={t} value={t}>{t}</option>)}
                        <option value="__custom__">+ Add Custom Tag...</option>
                    </Select>
                )}

                <div className="pt-3 border-t flex flex-col gap-4" style={{ borderColor: T.borderSubtle }}>
                    <p className="text-[11px] font-black uppercase tracking-widest" style={{ color: T.textMuted }}>
                        GST &amp; Billing Details
                    </p>
                    <Input
                        label="GSTIN (Optional)"
                        value={form.gstin}
                        onChange={e => handleGstinChange(e.target.value)}
                        placeholder="Enter 15-digit GSTIN"
                        maxLength={15}
                        error={errors.gstin}
                    />
                    <SearchableSelect
                        label="State (Place of Supply)"
                        value={form.stateCode}
                        onChange={(code, opt) => setForm(f => ({
                            ...f,
                            stateCode: code || '',
                            stateName: opt?.stateName || '',
                        }))}
                        options={STATE_SELECT_OPTIONS}
                        placeholder="Select State (Place of Supply)"
                        searchPlaceholder="Search state or code..."
                        maxItems={40}
                        fullWidth
                        error={errors.stateCode}
                    />
                    <Textarea
                        label="Billing Address (Optional)"
                        value={form.billingAddress}
                        onChange={e => set('billingAddress', e.target.value)}
                        placeholder="Plot/Building, Street, City, PIN Code"
                        rows={2}
                        error={errors.billingAddress}
                    />
                </div>

                <div className="mt-2">
                    <DynamicFields
                        entityType="ACCOUNT"
                        values={form.customValues || {}}
                        onChange={(key, val) => set('customValues', { ...(form.customValues || {}), [key]: val })}
                    />
                </div>
            </SlideForm>

            <DuplicateModal
                isOpen={showDuplicateModal}
                duplicates={duplicates}
                entityType="account"
                onCancel={() => setShowDuplicateModal(false)}
                onSaveAnyway={executeSave}
                onViewExisting={(match) => {
                    setShowDuplicateModal(false)
                    onClose()
                    if (onViewDuplicate) onViewDuplicate(match)
                }}
            />
        </>
    )
}
