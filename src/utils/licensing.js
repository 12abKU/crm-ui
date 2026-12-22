export const ROUTE_FEATURE_MAP = {
  '/leads': { key: 'leads', label: 'Leads Management' },
  '/deals': { key: 'deals', label: 'Deals & Pipelines' },
  '/forecasting': { key: 'forecasting', label: 'Forecasting & Reports' },
  '/accounts': { key: 'accounts', label: 'Accounts & Companies' },
  '/contacts': { key: 'contacts', label: 'Contacts Directory' },
  '/activities': { key: 'activities', label: 'Activities & Tasks' },
  '/calendar': { key: 'calendar', label: 'Calendar & Google Sync' },
  '/calls': { key: 'voiceCalling', label: 'Voice Calling (Twilio)' },
  '/conversations': { key: 'whatsapp', anyOf: ['whatsapp', 'gmail', 'outlook'], label: 'Conversations (WhatsApp / Email)' },
  '/org': { key: 'orgHierarchy', label: 'Org Chart & Hierarchy' },
  '/documents': { key: 'documents', label: 'Document Vault' },
  '/de-duplication': { key: 'deduplication', label: 'De-Duplication Engine' },
  '/migration': { key: 'dataMigration', label: 'CRM Data Migration' },
  '/export': { key: 'pdfReports', label: 'Full Data Export & Reports' },
  '/integrations': { key: 'webhooks', label: 'Webhooks & Integrations' },
  '/erp': { key: 'erpSync', label: 'Accounting & ERP Bridge' },
  '/manufacturing': { key: 'manufacturingReorder', label: 'Manufacturing Reorder & QC' },
  '/audit-log': { key: 'auditLogs', label: 'Audit Log Trail' },
  '/privacy': { key: 'privacyCompliance', label: 'DPDP Privacy & Compliance' },
}

export const SETTINGS_TAB_FEATURE_MAP = {
  templates: { key: 'emailTemplates', label: 'Email Templates' },
  sequences: { key: 'workflows', label: 'Automated Sequences' },
  custom_fields: { key: 'customFields', label: 'Custom CRM Fields' },
  integrations: { key: 'webhooks', label: 'Webhooks & Integrations' },
  data_export: { key: 'pdfReports', label: 'Full Data Export & Reports' },
  data_migration: { key: 'dataMigration', label: 'CRM Data Migration' },
  erp: { key: 'erpSync', label: 'Accounting & ERP Bridge' },
  tally: { key: 'erpSync', label: 'Accounting & ERP Bridge' },
}

export function isAnyFeatureEnabled(entitlements, featureKeys = []) {
  if (!Array.isArray(featureKeys) || featureKeys.length === 0) return true
  return featureKeys.some((k) => isFeatureEnabled(entitlements, k))
}

export function resolveFeatureMeta(entitlements, featureKey, fallbackLabel) {
  const catalog = entitlements?.featureCatalog || []
  const match = catalog.find((f) => f.key === featureKey)
  return {
    key: featureKey,
    label: match?.label || fallbackLabel || featureKey || 'Premium Feature',
    description: match?.description || '',
  }
}

export function isFeatureEnabled(entitlements, featureKey) {
  if (!featureKey || !entitlements?.featureFlags) return true
  if (!Object.prototype.hasOwnProperty.call(entitlements.featureFlags, featureKey)) {
    return true
  }
  return Boolean(entitlements.featureFlags[featureKey])
}

export function isFeatureUnlockedStrict(entitlements, featureKey, role) {
  if (role === 'SUPER_ADMIN') return true
  if (!featureKey || !entitlements?.featureFlags) return false
  return isFeatureEnabled(entitlements, featureKey)
}

export function triggerUpgradePrompt({
  featureKey = null,
  featureLabel = null,
  message = null,
  reason = 'feature',
} = {}) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent('crm-upgrade-required', {
      detail: { featureKey, featureLabel, message, reason },
    }),
  )
}
