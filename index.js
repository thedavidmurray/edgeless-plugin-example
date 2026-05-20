/**
 * edgeless-plugin-example — index.js
 *
 * Entry point for every Edgeless OTel Command plug-in.
 *
 * The host loads this file as an ES module and calls `activate(edgeless)` once
 * when the plug-in is enabled.  Your job in `activate` is to register panels,
 * wire up any listeners, and return nothing (or a cleanup function — reserved
 * for a future API version).
 *
 * HOST API REFERENCE
 * ──────────────────
 * edgeless.panels.register(id, def)
 *   Register a sidebar panel.
 *   • id      {string}  Must match a panel id declared in manifest.json
 *                       under contributes.panels.
 *   • def     {object}
 *       label           {string}   Display name shown in the sidebar.
 *       render(container, ctx)     Called by the host whenever the panel is
 *                                  visible and the data changes.  Mutate
 *                                  `container` (a live HTMLElement) directly.
 *                                  The host diffs nothing — full re-render is
 *                                  fine for small panels; use incremental DOM
 *                                  updates for large ones.
 *       destroy()        Optional. Called when the plug-in is disabled or the
 *                        app is closing.  Clean up timers, listeners, etc.
 *
 * edgeless.router.navigate(hash)
 *   Push a hash-route into the host's router, e.g. '#/trace/abc123'.
 *
 * edgeless.lib
 *   Shared formatting / colour utilities (same object as ctx.lib):
 *   • fmtDur(us)        Format a duration in microseconds → human string.
 *   • fmtAge(us)        Format an age in microseconds → "3m ago" style string.
 *   • hashColor(s)      Deterministic hex colour from a string (e.g. service name).
 *   • tagsToObj(tags)   Convert a flat OTel tag array [{key,value}] → plain object.
 *
 * edgeless.app.log(msg, level)
 *   Write to the host's internal log.  level is 'debug'|'info'|'warn'|'error'.
 *
 * CTX SHAPE (passed to render on every update)
 * ─────────────────────────────────────────────
 * ctx.traces        {Trace[]}               All traces in the current window.
 * ctx.byService     {{ [name: string]: Trace[] }}  Traces grouped by service name.
 * ctx.services      {string[]}              Unique service names, sorted.
 * ctx.serviceFilter {string | null}         Active service filter, or null.
 * ctx.timeWindowMin {number}                Current time-window in minutes.
 * ctx.settings      {object}                Read-only host settings snapshot.
 * ctx.lib           {object}                Same as edgeless.lib.
 *
 * TRACE SHAPE (abridged — host may add more fields)
 * ──────────────────────────────────────────────────
 * trace.traceId     {string}  Hex trace ID.
 * trace.rootSpan    {Span}    The root span of the trace.
 * trace.spans       {Span[]}  All spans.
 * trace.service     {string}  Derived root service name.
 * trace.duration    {number}  End-to-end duration in microseconds.
 * trace.startTime   {number}  Unix epoch microseconds.
 *
 * SPAN SHAPE (abridged)
 * ──────────────────────
 * span.spanId       {string}
 * span.parentSpanId {string | null}
 * span.operationName{string}
 * span.tags         {Array<{key: string, value: string}>}
 * span.startTime    {number}  Microseconds.
 * span.duration     {number}  Microseconds.
 */

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
// We inject a single <style> block the first time activate() runs.
// Using CSS custom properties defined by the host ensures the panel matches
// whatever theme the user has chosen.  Never hard-code colours.

const STYLE_ID = 'edgeless-plugin-example-styles';

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = /* css */`
    .ep-example {
      font-family: var(--font-mono, 'JetBrains Mono', monospace);
      font-size: 12px;
      color: var(--text-primary, #e0e0e0);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    /* Header row */
    .ep-example__header {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      font-weight: 600;
      letter-spacing: 0.04em;
      color: var(--cyan, #00e5ff);
      border-bottom: 1px solid var(--border-subtle, #2a2a2a);
      padding-bottom: 8px;
    }

    /* Stat cards row */
    .ep-example__stats {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }

    .ep-example__stat {
      background: var(--surface-2, #1a1a1a);
      border: 1px solid var(--border-subtle, #2a2a2a);
      border-radius: 4px;
      padding: 6px 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 80px;
    }

    .ep-example__stat-label {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--text-dim, #666);
    }

    .ep-example__stat-value {
      font-size: 16px;
      font-weight: 700;
      color: var(--text-primary, #e0e0e0);
    }

    /* Section headings */
    .ep-example__section-title {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--text-dim, #666);
      margin-bottom: 4px;
    }

    /* Service pill list */
    .ep-example__services {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .ep-example__service-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 100px;
      font-size: 11px;
      background: var(--surface-2, #1a1a1a);
      border: 1px solid var(--border-subtle, #2a2a2a);
    }

    .ep-example__service-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      flex-shrink: 0;
    }

    /* Trace ID list */
    .ep-example__trace-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .ep-example__trace-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 6px;
      border-radius: 3px;
      border: 1px solid transparent;
      cursor: pointer;
      transition: background 80ms ease, border-color 80ms ease;
    }

    .ep-example__trace-row:hover {
      background: var(--surface-2, #1a1a1a);
      border-color: var(--cyan, #00e5ff);
    }

    .ep-example__trace-id {
      font-family: var(--font-mono, monospace);
      font-size: 11px;
      color: var(--cyan, #00e5ff);
      letter-spacing: 0.02em;
    }

    .ep-example__trace-meta {
      font-size: 10px;
      color: var(--text-dim, #666);
    }

    /* Empty state */
    .ep-example__empty {
      color: var(--text-dim, #666);
      font-size: 11px;
      padding: 8px 0;
    }
  `;
  document.head.appendChild(style);
}

// ---------------------------------------------------------------------------
// Panel render
// ---------------------------------------------------------------------------

/**
 * Build the inner HTML for the panel and wire up click handlers.
 *
 * This function is called by the host every time the data changes while the
 * panel is visible.  We do a full DOM replacement — fine for the small number
 * of elements we produce.  For panels rendering thousands of rows, consider
 * virtual-scrolling or incremental updates.
 *
 * @param {HTMLElement} container  The host-managed DOM node to populate.
 * @param {object}      ctx        Current data snapshot (see CTX SHAPE above).
 * @param {object}      edgeless   Host API reference (captured at activate time).
 */
function renderPanel(container, ctx, edgeless) {
  const { traces = [], services = [], byService = {}, timeWindowMin } = ctx;
  const lib = ctx.lib ?? edgeless.lib;

  // --- header ---------------------------------------------------------------
  const headerEl = el('div', 'ep-example__header');
  headerEl.textContent = 'Hello, swarm 👋';

  // --- stats ----------------------------------------------------------------
  const statsEl = el('div', 'ep-example__stats');
  statsEl.append(
    statCard('Traces', traces.length),
    statCard('Services', services.length),
    statCard('Window', `${timeWindowMin ?? '?'}m`),
  );

  // --- services -------------------------------------------------------------
  const serviceSection = el('div');
  serviceSection.append(
    sectionTitle('Services'),
    buildServiceList(services, lib),
  );

  // --- recent trace IDs -----------------------------------------------------
  const traceSection = el('div');
  traceSection.append(
    sectionTitle('Last 5 Traces'),
    buildTraceList(traces, edgeless, lib),
  );

  // --- assemble -------------------------------------------------------------
  const root = el('div', 'ep-example');
  root.append(headerEl, statsEl, serviceSection, traceSection);

  // Replace all children in a single operation to minimise layout thrashing.
  container.replaceChildren(root);
}

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

/** Create an element with an optional CSS class. */
function el(tag, cls) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  return node;
}

function sectionTitle(text) {
  const node = el('div', 'ep-example__section-title');
  node.textContent = text;
  return node;
}

function statCard(label, value) {
  const card = el('div', 'ep-example__stat');
  const labelEl = el('div', 'ep-example__stat-label');
  labelEl.textContent = label;
  const valueEl = el('div', 'ep-example__stat-value');
  valueEl.textContent = String(value);
  card.append(labelEl, valueEl);
  return card;
}

/**
 * Render a row of coloured service pills.
 *
 * @param {string[]} services
 * @param {object}   lib        edgeless.lib — provides hashColor().
 */
function buildServiceList(services, lib) {
  const wrapper = el('div', 'ep-example__services');

  if (!services.length) {
    const empty = el('div', 'ep-example__empty');
    empty.textContent = 'No services in window.';
    wrapper.append(empty);
    return wrapper;
  }

  for (const svc of services) {
    const pill = el('span', 'ep-example__service-pill');
    const dot = el('span', 'ep-example__service-dot');
    // hashColor returns a hex string like "#a3c5f7" derived from the service
    // name — deterministic, so the same service always gets the same colour.
    dot.style.background = lib?.hashColor?.(svc) ?? '#888';
    const label = el('span');
    label.textContent = svc;
    pill.append(dot, label);
    wrapper.append(pill);
  }

  return wrapper;
}

/**
 * Render a clickable list of the last 5 trace IDs.
 *
 * Clicking a row calls edgeless.router.navigate so the host opens the trace
 * detail view.  This is the primary navigation primitive plug-ins should use
 * — never manipulate window.location directly.
 *
 * @param {object[]} traces     Full trace array from ctx.
 * @param {object}   edgeless   Host API.
 * @param {object}   lib        edgeless.lib.
 */
function buildTraceList(traces, edgeless, lib) {
  const wrapper = el('div', 'ep-example__trace-list');

  if (!traces.length) {
    const empty = el('div', 'ep-example__empty');
    empty.textContent = 'No traces in window.';
    wrapper.append(empty);
    return wrapper;
  }

  // Show the 5 most recent traces (latest startTime first).
  const recent = [...traces]
    .sort((a, b) => (b.startTime ?? 0) - (a.startTime ?? 0))
    .slice(0, 5);

  for (const trace of recent) {
    const row = el('div', 'ep-example__trace-row');
    row.setAttribute('role', 'button');
    row.setAttribute('tabindex', '0');
    row.title = `Open trace ${trace.traceId}`;

    const idEl = el('span', 'ep-example__trace-id');
    // Display a shortened ID to fit the panel width.
    idEl.textContent = trace.traceId?.slice(0, 16) ?? '—';

    const metaEl = el('span', 'ep-example__trace-meta');
    const parts = [];
    if (trace.service) parts.push(trace.service);
    if (trace.duration != null && lib?.fmtDur) parts.push(lib.fmtDur(trace.duration));
    metaEl.textContent = parts.join(' · ');

    row.append(idEl, metaEl);

    // Navigate to the trace detail view when the row is clicked or activated
    // via keyboard (Enter / Space) for accessibility.
    const navigate = () => {
      edgeless.router.navigate(`#/trace/${trace.traceId}`);
    };
    row.addEventListener('click', navigate);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        navigate();
      }
    });

    wrapper.append(row);
  }

  return wrapper;
}

// ---------------------------------------------------------------------------
// activate — plug-in entry point
// ---------------------------------------------------------------------------

/**
 * Called once by the host when the plug-in is enabled.
 *
 * @param {object} edgeless  The host API object.  Treat it as read-only;
 *                           never monkey-patch it.
 */
export default function activate(edgeless) {
  edgeless.app.log('[example] activate()', 'debug');

  // Inject our scoped styles into the host document once.
  injectStyles();

  // Register the panel declared in manifest.json under contributes.panels.
  // The id here must exactly match the id in the manifest.
  edgeless.panels.register('example', {
    label: 'Example: Hello swarm',

    /**
     * render is called by the host whenever:
     *   • the panel becomes visible for the first time
     *   • the underlying data changes (new traces, service filter change, etc.)
     *   • the user resizes the window (host may call render again)
     *
     * Always treat render as idempotent — it may be called many times.
     * Do not store state in module-level variables that render modifies;
     * use closure variables scoped to activate() if you need persistence
     * across render calls.
     *
     * @param {HTMLElement} container  Writable DOM node managed by the host.
     * @param {object}      ctx        Current data snapshot.
     */
    render(container, ctx) {
      renderPanel(container, ctx, edgeless);
    },

    /**
     * destroy is called when the plug-in is disabled or the app is closing.
     * Clean up any timers, event listeners, or resources created in activate.
     * The injected <style> will be garbage-collected with the document; you
     * do not need to remove it here unless your plug-in hot-reloads in place.
     */
    destroy() {
      edgeless.app.log('[example] destroy()', 'debug');
      const styleEl = document.getElementById(STYLE_ID);
      if (styleEl) styleEl.remove();
    },
  });
}
