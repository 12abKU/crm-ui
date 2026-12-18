import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSelector } from 'react-redux'
import TopBar from '../components/TopBar'
import PageHeroBanner from '../components/ui/PageHeroBanner'
import DataExportCenter from '../components/export/DataExportCenter'

export default function DataExportPage() {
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
                    icon="cloud_download"
                    title="Data Export Center"
                    subtitle="Export full company datasets (Accounts, Contacts, Leads, Deals, Activities, Logs & Documents) in CSV or multi-sheet Excel."
                    badge="Admin Backup & Export"
                />
                <DataExportCenter />
            </main>
        </div>
    )
}
