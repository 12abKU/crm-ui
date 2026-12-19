import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSelector } from 'react-redux'
import TopBar from '../components/TopBar'
import PageHeroBanner from '../components/ui/PageHeroBanner'
import CompanyIntegrationsSettings from '../components/settings/CompanyIntegrationsSettings'

export default function IntegrationsPage() {
    const navigate = useNavigate()
    const role = useSelector((state) => state.auth?.role)

    useEffect(() => {
        if (role === 'AGENT') {
            navigate('/', { replace: true })
        }
    }, [role, navigate])

    if (role === 'AGENT') return null

    return (
        <div className="min-h-screen" style={{ background: 'var(--crm-bg)' }}>
            <TopBar />
            <main className="p-4 sm:p-8 min-w-0 animate-fade-in">
                <PageHeroBanner
                    icon="hub"
                    title="Integrations & Webhooks"
                    subtitle="Connect website forms, lead portals (IndiaMART, Sulekha, Meta), email/WhatsApp channels, lead alerts, and webhooks."
                    badge="Admin Channel Hub"
                />
                <CompanyIntegrationsSettings />
            </main>
        </div>
    )
}
