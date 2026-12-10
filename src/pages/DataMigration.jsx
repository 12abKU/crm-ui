import TopBar from '../components/TopBar'
import PageHeroBanner from '../components/ui/PageHeroBanner'
import DataMigrationWizard from '../components/migration/DataMigrationWizard'

export default function DataMigration() {
    return (
        <div>
            <TopBar />
            <main className="p-4 md:p-8 animate-fade-in">
                <PageHeroBanner
                    icon="move_up"
                    title="CRM Data Migration"
                    subtitle="Migrate Accounts, Leads, Contacts, Deals, Line Items, Notes, Activities, Comms & Documents with dry-run validation and 30-day undo."
                    badge="Enterprise Importer"
                />
                <DataMigrationWizard />
            </main>
        </div>
    )
}
