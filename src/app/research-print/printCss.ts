/** Page setup shared by the printable Research Studio pages. */
export const PRINT_CSS = `
@page{size:A4;margin:22mm 20mm}
body{background:#f1f5f9}
.print-sheet{background:#fff;max-width:820px;margin:24px auto;padding:56px 64px;box-shadow:0 1px 4px rgba(15,23,42,.12)}
@media print{.no-print,[data-development-notice]{display:none!important}body{background:#fff}.print-sheet{margin:0;padding:0;box-shadow:none;max-width:none}.paper-titlepage{page-break-after:always;padding-top:30%}}
`;
