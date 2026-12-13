/** Editor and preview styles for the Research Studio (static; no user content). */
export const STUDIO_CSS = `
.research-prose p{margin:0 0 .75em}
.research-prose h3{font-size:16px;font-weight:600;margin:1em 0 .4em}
.research-prose h4{font-size:14.5px;font-weight:600;margin:.9em 0 .3em}
.research-prose ul{list-style:disc;padding-left:1.4em;margin:0 0 .75em}
.research-prose ol{list-style:decimal;padding-left:1.4em;margin:0 0 .75em}
.research-prose blockquote{border-left:3px solid var(--line-color,#d0d7de);padding-left:.9em;color:inherit;opacity:.85;margin:0 0 .75em}
.research-prose a{color:var(--primary-color,#2563eb);text-decoration:underline}
.research-prose table{border-collapse:collapse;margin:.5em 0 1em;width:100%;font-size:13.5px}
.research-prose th,.research-prose td{border:1px solid #cfd6de;padding:4px 8px;vertical-align:top;min-width:40px}
.research-prose th{background:rgba(0,0,0,.03);font-weight:600}
.research-prose .selectedCell{background:rgba(37,99,235,.08)}
.research-prose p.is-editor-empty:first-child::before{content:attr(data-placeholder);float:left;height:0;pointer-events:none;color:#94a3b8}
.paper-preview{background:#fff;border-radius:12px;padding:48px 56px;max-width:860px;margin:0 auto;box-shadow:0 1px 3px rgba(15,23,42,.08)}
@media (max-width:640px){.paper-preview{padding:24px 18px}}
`;
