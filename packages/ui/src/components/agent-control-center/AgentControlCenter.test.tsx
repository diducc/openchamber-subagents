import { afterEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { Session } from '@/lib/opencode/model';

const DIR = '/repo/app';
const NOW = Date.now();

const makeSession = (
  id: string,
  title: string,
  overrides: Partial<Session> = {},
): Session => ({
  id,
  projectID: 'proj_1',
  directory: DIR,
  title,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: NOW - 30_000, updated: NOW - 5_000 },
  ...overrides,
});

const flushUi = async (ms = 40) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

describe('AgentControlCenter component integration', () => {
  test('renders counter, multi-level hierarchy, summary counts, chat read-only banner, activity feed, details, and preserves main session', async () => {
    const dom = new Window({ url: 'http://localhost', width: 1200, height: 800 });
    Object.defineProperty(dom.HTMLElement.prototype, 'clientWidth', { get: () => 1000, configurable: true });
    Object.defineProperty(dom.HTMLElement.prototype, 'clientHeight', { get: () => 700, configurable: true });
    const originals = new Map<string, PropertyDescriptor | undefined>();
    const globals: Record<string, unknown> = {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      location: dom.location,
      localStorage: dom.localStorage,
      Element: dom.Element,
      HTMLElement: dom.HTMLElement,
      HTMLInputElement: dom.HTMLInputElement,
      HTMLButtonElement: dom.HTMLButtonElement,
      Node: dom.Node,
      Event: dom.Event,
      CustomEvent: dom.CustomEvent,
      MouseEvent: dom.MouseEvent,
      KeyboardEvent: dom.KeyboardEvent,
      PointerEvent: dom.PointerEvent,
      customElements: dom.customElements,
      matchMedia: dom.matchMedia.bind(dom),
      CSS: { escape: (value: string) => value },
      MutationObserver: dom.MutationObserver,
      ResizeObserver: class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
      requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
      cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
      getComputedStyle: dom.getComputedStyle.bind(dom),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [name, value] of Object.entries(globals)) {
      originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }

    const routeMockFetch = async (request: RequestInfo | URL): Promise<Response> => {
      const url = new URL(request instanceof Request ? request.url : request.toString(), 'https://acc.test');
      if (url.pathname.endsWith('/event')) {
        return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
      }
      if (url.pathname.endsWith('/location')) {
        return Response.json({ directory: DIR, project: { id: 'proj_1', directory: DIR, canonical: DIR } });
      }
      if (url.pathname.endsWith('/session/active')) {
        return Response.json({});
      }
      if (url.pathname.includes('/mcp')) {
        return Response.json([]);
      }
      if (url.pathname.endsWith('/config')) {
        return Response.json([]);
      }
      if (url.pathname.endsWith('/project')) {
        return Response.json([{ id: 'proj_1', worktree: DIR, name: 'OpenChamber App', time: { created: NOW - 60_000, updated: NOW - 5_000 }, sandboxes: [] }]);
      }
      if (url.pathname.includes('/permission')) {
        return Response.json([{
          id: 'perm_1',
          sessionID: 'ses_sub_rev',
          permission: 'bash',
          patterns: ['npm test'],
          metadata: {},
          always: [],
        }]);
      }
      if (url.pathname.endsWith('/form') || url.pathname.endsWith('/agent')) {
        return Response.json([]);
      }
      if (url.pathname.endsWith('/provider')) {
        return Response.json({ all: [], default: {}, connected: [] });
      }
      if (url.pathname.includes('warming')) {
        return Response.json({ revision: 0, enabled: false, minutes: 0, sessions: [] });
      }
      if (url.pathname.endsWith('/session/ses_sub_fe/inbox')) {
        return Response.json({ data: [{
          id: 'msg_03_queued',
          sessionID: 'ses_sub_fe',
          type: 'user',
          delivery: 'queue',
          time: { created: NOW - 1_000 },
          payload: { text: 'Follow up with accessibility checks' },
        }] });
      }
      if (url.pathname.includes('/session/ses_sub_fe/message')) {
        return Response.json({
          data: [
            {
              id: 'msg_01_user',
              type: 'user',
              time: { created: NOW - 15_000 },
              text: 'Inspect App.tsx component',
            },
            {
              id: 'msg_02_assistant',
              type: 'assistant',
              time: { created: NOW - 12_000 },
              agent: 'frontend',
              model: { providerID: 'anthropic', id: 'claude-sonnet-4' },
              content: [
                {
                  type: 'tool',
                  id: 'call_read_app',
                  name: 'read',
                  time: { created: NOW - 11_000, ran: NOW - 11_000, completed: NOW - 10_000 },
                  state: {
                    status: 'completed',
                    input: { filePath: 'src/App.tsx' },
                    content: [{ type: 'text', text: 'export function App() {}' }],
                  },
                },
                {
                  type: 'tool',
                  id: 'call_write_summary',
                  name: 'write',
                  time: { created: NOW - 8_000, ran: NOW - 8_000, completed: NOW - 7_000 },
                  state: {
                    status: 'completed',
                    input: { filePath: 'src/summary.ts', content: 'export const summary = true;' },
                    content: [{ type: 'text', text: 'Created file successfully: src/summary.ts' }],
                  },
                },
                {
                  type: 'tool',
                  id: 'call_edit_dash',
                  name: 'edit',
                  time: { created: NOW - 4_000, ran: NOW - 4_000 },
                  state: {
                    status: 'running',
                    input: { filePath: 'src/Dashboard.tsx' },
                  },
                },
              ],
            },
          ].reverse(),
          cursor: {},
        });
      }
      if (url.pathname.endsWith('/session/ses_sub_fe')) {
        return Response.json({
          data: {
            id: 'ses_sub_fe',
            parentID: 'ses_root',
            projectID: 'proj_1',
            location: { directory: DIR },
            title: 'Frontend Implementation',
            agent: 'frontend',
            model: { providerID: 'anthropic', id: 'claude-sonnet-4' },
            cost: 0.04,
            tokens: { input: 1200, output: 300, reasoning: 0, cache: { read: 500, write: 0 } },
            time: { created: NOW - 20_000, updated: NOW - 2_000, busy: NOW - 15_000 },
          },
        });
      }
      if (url.pathname.endsWith('/session/ses_root')) {
        return Response.json({
          data: {
            id: 'ses_root',
            projectID: 'proj_1',
            location: { directory: DIR },
            title: 'Main Orchestrator',
            agent: 'build',
            model: { providerID: 'anthropic', id: 'claude-opus-4' },
            cost: 0,
            tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
            outcome: 'succeeded',
            time: { created: NOW - 60_000, updated: NOW - 10_000, idle: NOW - 10_000 },
          },
        });
      }
      return Response.json({ data: [] });
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = Object.assign(routeMockFetch, originalFetch);

    const sdk = OpenCode.make({
      baseUrl: 'https://acc.test',
      fetch: routeMockFetch,
    });

    const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
    const { createWebAPIs } = await import('../../../../web/src/api/index');
    const { I18nProvider } = await import('@/lib/i18n');
    const { TooltipProvider } = await import('@/components/ui/tooltip');
    const { SyncProvider } = await import('@/sync/sync-context');
    const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
    const { applySessionLiveWorkEvents } = await import('@/sync/session-live-work');
    const { replaceGlobalSessionStatusById } = await import('@/sync/global-session-status');
    const { applyGlobalBlockingRequestEvents, resetGlobalBlockingRequests } = await import('@/sync/global-blocking-requests');
    const { useSessionUIStore } = await import('@/sync/session-ui-store');
    const { useAgentControlCenterStore } = await import('@/stores/useAgentControlCenterStore');
    const { useProjectsStore } = await import('@/stores/useProjectsStore');
    const { AgentControlCenter, AgentControlCenterCounter } = await import('./index');

    useProjectsStore.setState({
      projects: [{ id: 'proj_1', path: DIR, label: 'OpenChamber App' }],
      activeProjectId: 'proj_1',
    });

    const rootSession = makeSession('ses_root', 'Main Orchestrator', {
      agent: 'build',
      model: { providerID: 'anthropic', id: 'claude-opus-4' },
      time: { created: NOW - 60_000, updated: NOW - 10_000, idle: NOW - 10_000 },
      outcome: 'succeeded',
    });
    const feSession = makeSession('ses_sub_fe', 'Frontend Implementation', {
      parentID: 'ses_root',
      agent: 'frontend',
      model: { providerID: 'anthropic', id: 'claude-sonnet-4' },
      tokens: { input: 1200, output: 300, reasoning: 0, cache: { read: 500, write: 0 } },
      cost: 0.04,
      time: { created: NOW - 20_000, updated: NOW - 2_000, busy: NOW - 15_000 },
    });
    const uiExplorer = makeSession('ses_sub_ui', 'UI Explorer', {
      parentID: 'ses_sub_fe',
      agent: 'explore',
      outcome: 'failed',
      time: { created: NOW - 18_000, updated: NOW - 14_000, idle: NOW - 14_000 },
    });
    const reviewerSession = makeSession('ses_sub_rev', 'Code Reviewer', {
      parentID: 'ses_root',
      agent: 'reviewer',
      time: { created: NOW - 10_000, updated: NOW - 1_000, busy: NOW - 8_000 },
    });
    const newChat = makeSession('ses_new', 'New chat');
    const historical = Array.from({ length: 51 }, (_, index) => makeSession(`ses_old_${index}`, 'Old chat', {
      outcome: 'succeeded',
      time: { created: NOW - 120_000, updated: NOW - 60_000, idle: NOW - 60_000 },
    }));
    const foreign = makeSession('ses_foreign', 'Different workspace', {
      parentID: rootSession.id,
      directory: '/repo/other',
    });
    const sessions = [rootSession, feSession, uiExplorer, reviewerSession, newChat, foreign, ...historical];

    useSessionUIStore.setState({
      currentSessionId: rootSession.id,
      currentSessionDirectory: DIR,
    });

    useGlobalSessionsStore.getState().applySnapshot(sessions, [], 'ready');
    replaceGlobalSessionStatusById(new Map([
      [feSession.id, { directory: DIR, status: { type: 'busy' } }],
      [reviewerSession.id, { directory: DIR, status: { type: 'busy' } }],
    ]));
    resetGlobalBlockingRequests();
    applyGlobalBlockingRequestEvents(DIR, [{
      type: 'permission.asked',
      properties: {
        id: 'perm_1',
        sessionID: reviewerSession.id,
        action: 'bash',
        resources: ['npm test'],
      },
    }]);

    useAgentControlCenterStore.setState({
      isOpen: false,
      selectedSessionId: null,
      selectedSessionDirectory: null,
      activeTab: 'chat',
      expandedIds: [],
      filters: {
        status: 'all',
        projectDirectory: 'all',
        rootSessionId: 'all',
        searchQuery: '',
        showArchived: false,
        subagentsOnly: false,
      },
    });

    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: 1000, configurable: true });
    document.body.appendChild(host);
    const root: Root = createRoot(host);

    const TestShell = () => {
      const isOpen = useAgentControlCenterStore((s) => s.isOpen);
      const close = useAgentControlCenterStore((s) => s.closeControlCenter);
      return (
        <RuntimeAPIContext.Provider value={createWebAPIs()}>
          <I18nProvider>
            <TooltipProvider>
              <SyncProvider sdk={sdk} directory={DIR}>
                <div>
                  <AgentControlCenterCounter />
                  {isOpen ? (
                    <div style={{ width: '1000px', height: '700px' }}>
                      <AgentControlCenter onClose={close} />
                    </div>
                  ) : null}
                </div>
              </SyncProvider>
            </TooltipProvider>
          </I18nProvider>
        </RuntimeAPIContext.Provider>
      );
    };

    cleanup = () => {
      act(() => root.unmount());
      host.remove();
      globalThis.fetch = originalFetch;
      for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete (globalThis as Record<string, unknown>)[name];
      }
    };

    await act(async () => {
      root.render(<TestShell />);
    });
    await flushUi(30);

    await act(async () => {
      useGlobalSessionsStore.getState().applySnapshot(sessions, [], 'ready');
      replaceGlobalSessionStatusById(new Map([
        [feSession.id, { directory: DIR, status: { type: 'busy' } }],
        [reviewerSession.id, { directory: DIR, status: { type: 'busy' } }],
      ]));
      applyGlobalBlockingRequestEvents(DIR, [{
        type: 'permission.asked',
        properties: {
          id: 'perm_1',
          sessionID: reviewerSession.id,
          action: 'bash',
          resources: ['npm test'],
        },
      }]);
    });
    await flushUi(30);

    // 1. Header counter displays 1 active agent + 1 waiting badge and opens control center on click.
    const counter = host.querySelector<HTMLButtonElement>('[data-agent-control-counter]');
    expect(counter).not.toBeNull();
    expect(counter?.textContent).toContain('1 active');
    expect(counter?.textContent).toContain('1 waiting');

    await act(async () => {
      counter?.click();
    });
    await flushUi(30);
    expect(useAgentControlCenterStore.getState().isOpen).toBe(true);

    // 2. Summary counters match real mutually exclusive state: 1 active (fe), 1 waiting (rev), 1 done (root), 1 error (ui).
    const statusSummary = () => host.querySelector('[role="group"][aria-label="All"]')?.textContent;
    expect(statusSummary()).toContain('1Active');
    expect(statusSummary()).toContain('1Waiting');
    expect(statusSummary()).toContain('1Done');
    expect(statusSummary()).toContain('1Errors');

    // 3. Expand multi-level hierarchy: Main Orchestrator -> Frontend Implementation -> UI Explorer.
    const expandAll = host.querySelector<HTMLButtonElement>('button[aria-label="Expand all"]');
    await act(async () => {
      expandAll?.click();
    });
    await flushUi(20);

    expect(host.querySelector('[data-agent-tree-row="ses_root"]')).not.toBeNull();
    expect(host.querySelector('[data-agent-tree-row="ses_sub_fe"]')).not.toBeNull();
    expect(host.querySelector('[data-agent-tree-row="ses_sub_ui"]')).not.toBeNull();
    expect(host.querySelector('[data-agent-tree-row="ses_sub_rev"]')).not.toBeNull();
    expect(host.querySelector('[data-agent-tree-row="ses_foreign"]')).toBeNull();

    // 4. Selecting subagent opens its Chat view in read-only mode WITHOUT changing main session.
    const feSelectBtn = host.querySelector<HTMLButtonElement>('[data-agent-tree-row="ses_sub_fe"] button[title*="Frontend Implementation"]');
    await act(async () => {
      feSelectBtn?.click();
    });
    for (let attempt = 0; attempt < 20 && !host.querySelector('[data-agent-chat-pane="ses_sub_fe"]')?.textContent?.includes('Inspect App.tsx component'); attempt += 1) {
      await flushUi(30);
    }

    expect(useAgentControlCenterStore.getState().selectedSessionId).toBe('ses_sub_fe');
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_root');
    const chatPane = host.querySelector('[data-agent-chat-pane="ses_sub_fe"]');
    expect(chatPane).not.toBeNull();
    expect(chatPane?.textContent).toContain('Read-only monitoring for subagent frontend');
    expect(chatPane?.textContent).toContain('Inspect App.tsx component');

    // 5. Switch to Activity tab and verify real operations distinguish completed vs in progress.
    const activityTab = host.querySelector<HTMLButtonElement>('[role="tab"][aria-label="Activity"]')
      ?? [...host.querySelectorAll('[role="tab"]')].find((button) => button.textContent?.includes('Activity')) as HTMLButtonElement | undefined;
    expect(activityTab).toBeDefined();
    await act(async () => {
      activityTab?.click();
    });
    await flushUi(60);

    const feed = host.querySelector('[data-agent-activity-feed="ses_sub_fe"]');
    expect(feed).not.toBeNull();
    expect(feed?.textContent).toContain('Agent started');
    expect(feed?.textContent).toContain('src/App.tsx');
    expect(feed?.textContent).toContain('src/Dashboard.tsx');
    expect(feed?.textContent).toContain('In progress');

    // 6. Switch to Details tab and verify exposed metadata + clickable hierarchy links.
    const detailsTab = host.querySelector<HTMLButtonElement>('[role="tab"][aria-label="Details"]')
      ?? [...host.querySelectorAll('[role="tab"]')].find((button) => button.textContent?.includes('Details')) as HTMLButtonElement | undefined;
    expect(detailsTab).toBeDefined();
    await act(async () => {
      detailsTab?.click();
    });
    await flushUi(30);

    expect(host.textContent).toContain('claude-sonnet-4');
    expect(host.textContent).toContain('anthropic');
    expect(host.textContent).toContain('1.5K');
    expect(host.textContent).toContain('In 1.2K · Out 300 · Reasoning 0');
    expect(host.textContent).toContain('Main Orchestrator');
    expect(host.textContent).toContain('UI Explorer');

    // Clicking parent in Details selects Main Orchestrator inside Control Center without changing main currentSessionId.
    const parentLink = [...host.querySelectorAll('button')].find((button) => button.textContent?.includes('Main Orchestrator') && !button.closest('[data-agent-tree-row]'));
    await act(async () => {
      parentLink?.click();
    });
    await flushUi(20);
    expect(useAgentControlCenterStore.getState().selectedSessionId).toBe('ses_root');
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_root');

    const taskBoard = host.querySelector<HTMLButtonElement>('button[aria-label="Task board"]');
    expect(taskBoard).not.toBeNull();
    await act(async () => taskBoard?.click());
    await flushUi();

    const column = (label: string) => {
      const heading = [...document.querySelectorAll('[role="dialog"] h3')].find((item) => item.textContent?.startsWith(label));
      expect(heading).toBeDefined();
      return heading?.closest('section');
    };
    expect(column('To do')?.textContent).toContain('Follow up with accessibility checks');
    expect(column('In progress')?.textContent).toContain('Inspect App.tsx component');
    await act(async () => {
      applySessionLiveWorkEvents([
        {
          type: 'message.part.updated',
          properties: {
            sessionID: feSession.id,
            part: {
              id: 'tool_live', sessionID: feSession.id, messageID: 'msg_02_assistant', callID: 'tool_live',
              type: 'tool', tool: 'edit', state: { status: 'pending', input: {}, raw: '' },
            },
          },
        },
        {
          type: 'message.part.delta',
          properties: {
            sessionID: feSession.id, messageID: 'msg_02_assistant', partID: 'tool_live',
            field: 'raw', delta: '{"filePath":"src/LiveDashboard.tsx"}',
          },
        },
      ]);
    });
    expect(column('In progress')?.textContent).toContain('src/LiveDashboard.tsx');
    expect(column('Awaiting review')?.textContent).toContain('npm test');
    expect(column('Completed')?.textContent).toContain('Main Orchestrator');
    expect(column('Errors')?.textContent).toContain('UI Explorer');

    await act(async () => {
      applyGlobalBlockingRequestEvents(DIR, [{
        type: 'permission.replied',
        properties: { sessionID: reviewerSession.id, requestID: 'perm_1' },
      }]);
    });
    expect(column('Awaiting review')?.textContent).not.toContain('Code Reviewer');
    expect(column('In progress')?.textContent).toContain('Code Reviewer');
    const activeReviewer = [...(column('In progress')?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent?.includes('Code Reviewer'));
    expect(activeReviewer).toBeDefined();
    await act(async () => activeReviewer?.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(useAgentControlCenterStore.getState().selectedSessionId).toBe(reviewerSession.id);
    expect(useAgentControlCenterStore.getState().activeTab).toBe('activity');
    expect(useSessionUIStore.getState().currentSessionId).toBe(rootSession.id);

    await act(async () => taskBoard?.click());
    await flushUi();
    await act(async () => {
      useGlobalSessionsStore.getState().applySnapshot(sessions.map((session) => session.id === feSession.id ? {
        ...session,
        outcome: 'succeeded',
        time: { ...session.time, updated: NOW, idle: NOW },
      } : session), [], 'ready');
      replaceGlobalSessionStatusById(new Map());
    });
    const review = [...(column('Awaiting review')?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === 'Review changes');
    await flushUi(100);
    expect(column('Awaiting review')?.textContent).toContain('Inspect App.tsx component');
    expect(review).toBeDefined();
    await act(async () => review?.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('src/summary.ts');
    const dialogButton = (text: string) => {
      const button = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
        .find((item) => item.textContent?.trim() === text || item.getAttribute('aria-label') === text);
      expect(button).toBeDefined();
      return button;
    };
    await act(async () => dialogButton('Approve')?.click());
    await act(async () => dialogButton('Back')?.click());
    expect(column('Completed')?.textContent).toContain('Inspect App.tsx component');
    await act(async () => dialogButton('Close')?.click());

    // A chat switch replaces the agent scope even while the old chat is running.
    await act(async () => {
      useSessionUIStore.setState({ currentSessionId: newChat.id, currentSessionDirectory: DIR });
    });
    await flushUi(20);
    expect(statusSummary()).toContain('0Done');
    expect(statusSummary()).toContain('0Active');
    expect(statusSummary()).toContain('0Errors');
    expect(host.querySelector('[data-agent-tree-row="ses_root"]')).toBeNull();
    expect(host.querySelector('[data-agent-tree-row="ses_new"]')).not.toBeNull();
    expect(host.querySelector('[data-agent-chat-pane="ses_sub_fe"]')).toBeNull();

    await act(async () => {
      useGlobalSessionsStore.getState().applySnapshot(sessions, [], 'ready');
      useAgentControlCenterStore.getState().setScopeMode('workspace');
    });
    expect(host.querySelector('[data-agent-tree-row="ses_old_0"]')).not.toBeNull();
    expect(host.querySelector('[data-agent-tree-row="ses_foreign"]')).toBeNull();
    expect(statusSummary()).toContain('52Done');
  }, 20_000);
});
