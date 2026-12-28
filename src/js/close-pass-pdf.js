/**
 * close-pass-pdf.js
 * The Close Planetary Passes report as a PDF (Issue #473): its summary lines and
 * the table the card shows, with each pass's position warning in a Note
 * column. Styled as the session report's PDF, whose palette and table
 * layout it uses (SessionReportPdf).
 */

const ClosePassPdf = {

    /** Save the report, ClosePassView.report, as a PDF */
    download(report) {
        const colors = SessionReportPdf._colors();
        const header = ['Night', 'Objects', 'Closest', 'Time', 'Nights', 'Altitude', 'Moon', 'Note']
            .map(text => ({ text, style: 'tableHeader' }));
        const body = [header, ...report.passes.map((pass, index) => {
            const c = ClosePassView.cells(pass, report.location);
            const fillColor = index % 2 ? colors.rowAlt : colors.rowWhite;
            return [c.night, c.objects, c.closest, c.time, c.nights, c.altitude, c.moon,
                { text: c.note, color: colors.warning }]
                .map(cell => typeof cell === 'string' ? { text: cell, fillColor } : { ...cell, fillColor });
        })];

        const content = [
            { text: 'Close Planetary Passes', style: 'title' },
            { text: `Astryx ${APP_CONFIG.APP_VERSION}`, style: 'subtitle' },
            ...ClosePassView.summary(report).map(text => ({ text, margin: [0, 0, 0, 4] }))
        ];
        if (report.passes.length) {
            content.push({
                table: { headerRows: 1, widths: [52, '*', 38, 30, 110, 38, 30, 130], body },
                layout: SessionReportPdf._tableLayout(),
                margin: [0, 6, 0, 0]
            });
        }

        const doc = {
            pageSize: 'LETTER',
            pageOrientation: 'landscape',
            pageMargins: [40, 40, 40, 40],
            defaultStyle: { font: 'Roboto', fontSize: 8 },
            styles: {
                title: { fontSize: 14, bold: true, color: colors.sectionText, margin: [0, 0, 0, 2] },
                subtitle: { fontSize: 8, color: colors.subtitleText, margin: [0, 0, 0, 8] },
                tableHeader: { fontSize: 8, bold: true, color: colors.headerText, fillColor: colors.headerBg }
            },
            footer: (currentPage, pageCount) => ({
                text: `Page ${currentPage} of ${pageCount}`,
                alignment: 'center',
                fontSize: 7,
                color: colors.subtitleText,
                margin: [0, 10, 0, 0]
            }),
            content
        };
        pdfMake.createPdf(doc).download(`close-passes_${report.date}_${report.sepArcmin}arcmin.pdf`);
    }
};
