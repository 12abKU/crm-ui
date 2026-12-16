export async function downloadForecastExcel(report) {
    if (!report) return
    const ExcelJSModule = await import('exceljs')
    const ExcelJS = ExcelJSModule.default || ExcelJSModule

    const wb = new ExcelJS.Workbook()
    wb.creator = 'IInventive CRM'
    wb.created = new Date()

    const meta = report.metadata || {}
    const kpis = report.kpis || {}

    const styleHeaderRow = (row) => {
        row.eachCell((cell) => {
            cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } }
            cell.alignment = { vertical: 'middle', horizontal: 'left' }
        })
        row.height = 24
    }

    const inrFmt = '₹#,##0'

    // Sheet 1: Period Forecast
    const wsPeriods = wb.addWorksheet('Period Forecast')
    wsPeriods.addRow([
        `${meta.fiscalYearLabel || ''} Revenue Forecast (${meta.viewMode || ''})`,
        `Actual Source: ${meta.revenueSource === 'ERP_INVOICED' ? 'ERP Invoiced' : 'CRM Closed Won'}`,
    ]).font = { bold: true, size: 13 }
    wsPeriods.addRow([
        'Target Quota', kpis.targetAmount || 0,
        'Actual Revenue', kpis.actualRevenue || 0,
        'Weighted Forecast', kpis.weightedForecast || 0,
        'Best Case', kpis.bestCaseForecast || 0,
        'Win Rate %', `${kpis.winRatePct || 0}%`,
    ])
    wsPeriods.addRow([])
    const pHeader = wsPeriods.addRow([
        'Period', 'Status', 'Target (INR)', 'Actual Won/Invoiced (INR)',
        'Commit >=70% (INR)', 'Best Case 30-69% (INR)', 'Early Pipeline (INR)',
        'Weighted Pipeline (INR)', 'Weighted Forecast (INR)', 'Run-Rate Pace (INR)',
        'Closed Lost (INR)', 'Attainment %', 'Projected %', 'Gap to Target (INR)',
    ])
    styleHeaderRow(pHeader)
    ;(report.periods || []).forEach((p) => {
        const r = wsPeriods.addRow([
            p.label, p.status, p.targetAmount, p.actualRevenue,
            p.commitAmount, p.bestCaseBucketAmount, p.earlyPipelineAmount,
            p.weightedPipelineAmount, p.weightedForecast, p.runRateProjection,
            p.closedLostAmount, `${p.attainmentPct}%`, `${p.projectedAttainmentPct}%`, p.gapToTarget,
        ])
        ;[3, 4, 5, 6, 7, 8, 9, 10, 11, 14].forEach((col) => { r.getCell(col).numFmt = inrFmt })
    })
    wsPeriods.columns.forEach((c) => { c.width = 18 })
    wsPeriods.getColumn(1).width = 22

    // Sheet 2: Rep Leaderboard
    const wsReps = wb.addWorksheet('Sales Rep Leaderboard')
    const rHeader = wsReps.addRow([
        'Rep Name', 'Email', 'Role', 'Target (INR)', 'Actual Revenue (INR)',
        'Weighted Forecast (INR)', 'Commit (INR)', 'Best Case (INR)',
        'Open Deals', 'Won Deals', 'Lost Deals', 'Win Rate %', 'Avg Cycle (Days)', 'Attainment %', 'At-Risk Amount (INR)',
    ])
    styleHeaderRow(rHeader)
    ;(report.repLeaderboard || []).forEach((rep) => {
        const r = wsReps.addRow([
            rep.name, rep.email, rep.roleLabel, rep.targetAmount, rep.actualRevenue,
            rep.weightedForecast, rep.commitAmount, rep.bestCaseBucketAmount,
            rep.openDealsCount, rep.wonDealsCount, rep.lostDealsCount,
            `${rep.winRatePct}%`, rep.avgCycleDays, `${rep.attainmentPct}%`, rep.atRiskAmount,
        ])
        ;[4, 5, 6, 7, 8, 15].forEach((col) => { r.getCell(col).numFmt = inrFmt })
    })
    wsReps.columns.forEach((c) => { c.width = 18 })
    wsReps.getColumn(1).width = 24
    wsReps.getColumn(2).width = 26

    // Sheet 3: Pipeline & Loss Analysis
    const wsAnalytics = wb.addWorksheet('Pipeline & Loss Reasons')
    const sHeader = wsAnalytics.addRow(['Stage', 'Deals', 'Probability %', 'Total Amount (INR)', 'Weighted Value (INR)', 'Avg Days in Stage'])
    styleHeaderRow(sHeader)
    ;(report.stageBreakdown || []).forEach((s) => {
        const r = wsAnalytics.addRow([s.label, s.dealCount, `${Math.round((s.probability || 0) * 100)}%`, s.totalAmount, s.weightedAmount, s.avgDaysInStage])
        ;[4, 5].forEach((col) => { r.getCell(col).numFmt = inrFmt })
    })
    wsAnalytics.addRow([])
    const lHeader = wsAnalytics.addRow(['Loss Reason', 'Lost Deals', 'Lost Amount (INR)', 'Share %'])
    styleHeaderRow(lHeader)
    ;(report.lossReasons || []).forEach((l) => {
        const r = wsAnalytics.addRow([l.label, l.count, l.amount, `${l.sharePct}%`])
        r.getCell(3).numFmt = inrFmt
    })
    wsAnalytics.columns.forEach((c) => { c.width = 22 })

    // Sheet 4: Deals Drilldown
    const wsDeals = wb.addWorksheet('Deals & Risk Drilldown')
    const dHeader = wsDeals.addRow([
        'Deal Title', 'Account', 'Owner', 'Pipeline', 'Stage', 'Category',
        'Probability %', 'Amount (INR)', 'Weighted (INR)', 'Expected Close',
        'Won Date', 'ERP Invoice No', 'Days in Stage', 'At Risk', 'Risk Reasons',
    ])
    styleHeaderRow(dHeader)
    ;(report.deals || []).forEach((d) => {
        const r = wsDeals.addRow([
            d.title, d.accountName, d.ownerName, d.pipelineName, d.stageLabel, d.category,
            `${Math.round((d.probability || 0) * 100)}%`, d.amount, d.weightedAmount,
            d.expectedCloseDate || '', d.wonDate || '', d.erpInvoiceNo || '',
            d.daysInCurrentStage, d.atRisk ? 'YES' : 'NO', (d.riskReasons || []).join('; '),
        ])
        ;[8, 9].forEach((col) => { r.getCell(col).numFmt = inrFmt })
    })
    wsDeals.columns.forEach((c) => { c.width = 18 })
    wsDeals.getColumn(1).width = 28
    wsDeals.getColumn(15).width = 30

    const buffer = await wb.xlsx.writeBuffer()
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `forecast-report-${meta.fiscalYear || 'current'}-${(meta.viewMode || 'quarterly').toLowerCase()}.xlsx`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.URL.revokeObjectURL(url)
}
