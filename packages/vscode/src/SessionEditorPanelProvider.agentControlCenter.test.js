import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runInNewContext } from 'node:vm';

let panel;
const panels = [];
const executeCommand = mock(async () => undefined);

const createWebviewPanel = mock((viewType, title, viewColumn) => {
  const disposeListeners = [];
  let disposed = false;
  const messages = [];
  const webview = {
    html: '',
    postMessage: (message) => {
      messages.push(message);
      return Promise.resolve(true);
    },
    onDidReceiveMessage: () => ({ dispose() {} }),
    asWebviewUri: (uri) => uri,
    cspSource: 'vscode-webview://mock',
  };
  panel = {
    viewType,
    title,
    viewColumn,
    active: true,
    visible: true,
    messages,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const listener of disposeListeners) listener();
    },
    reveal: mock(() => undefined),
    get webview() {
      if (disposed) throw new Error('Webview is disposed');
      return webview;
    },
    onDidDispose: (listener) => {
      disposeListeners.push(listener);
      return { dispose() {} };
    },
    onDidChangeViewState: mock(() => ({ dispose() {} })),
  };
  panels.push(panel);
  return panel;
});

mock.module('vscode', () => ({
  workspace: {
    workspaceFolders: [{ name: 'alpha', uri: { fsPath: '/work/alpha' } }],
    onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
    fs: {},
    getConfiguration: () => ({ get: () => undefined }),
  },
  window: {
    activeTextEditor: undefined,
    activeColorTheme: { kind: 2 },
    showInformationMessage: mock(() => undefined),
    createWebviewPanel,
    tabGroups: {
      all: [],
      activeTabGroup: undefined,
      onDidChangeTabs: () => ({ dispose() {} }),
    },
    registerCustomEditorProvider: () => ({ dispose() {} }),
    onDidChangeActiveTextEditor: () => ({ dispose() {} }),
    onDidChangeTextEditorSelection: () => ({ dispose() {} }),
    state: { focused: true },
  },
  env: { language: 'en', uriScheme: 'vscode' },
  Uri: {
    joinPath: (base, ...segments) => ({ fsPath: [base.fsPath, ...segments].join('/') }),
    file: (fsPath) => ({ fsPath }),
  },
  commands: { executeCommand },
  ColorThemeKind: { Dark: 2, Light: 1, HighContrast: 3, HighContrastLight: 4 },
  ExtensionMode: { Development: 1, Production: 2 },
  l10n: { t: (value) => value },
  ViewColumn: { One: 1, Beside: 2, Active: -1 },
  TabInputCustom: class {},
}));

const { SessionEditorPanelProvider } = await import('./SessionEditorPanelProvider.ts');
const { allowedVSCodeCommandSchema } = await import('./bridge-vscode-policy.ts');

const extensionDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-vscode-acc-'));
fs.mkdirSync(path.join(extensionDir, 'dist', 'webview'), { recursive: true });
fs.writeFileSync(path.join(extensionDir, 'dist', 'webview', 'manifest.json'), JSON.stringify({
  'index.html': { file: 'assets/index-test.js', isEntry: true },
}));
afterAll(() => fs.rmSync(extensionDir, { recursive: true, force: true }));

const createProvider = () => {
  const storage = new Map();
  return new SessionEditorPanelProvider(
    {
      extensionMode: 2,
      subscriptions: [],
      extension: { id: 'fedaykindev.openchamber', packageJSON: { version: '1.0.0-test' } },
      workspaceState: {
        get: (key) => storage.get(key),
        keys: () => [...storage.keys()],
        update: async (key, value) => {
          if (value === undefined) storage.delete(key);
          else storage.set(key, value);
        },
      },
    },
    { fsPath: extensionDir },
    undefined,
    false,
  );
};

const readBootstrap = (entry) => {
  const window = {};
  const script = entry.webview.html.match(/window\.__VSCODE_CONFIG__ = \{[\s\S]*?\n    \};/)?.[0];
  assert.ok(script);
  runInNewContext(script, { window });
  return window.__VSCODE_CONFIG__;
};

describe('VS Code Agent Control Center panel and command policy', () => {
  beforeEach(() => {
    panels.length = 0;
    panel = undefined;
    createWebviewPanel.mockClear();
  });

  it('opens a singleton Agent Control Center editor panel with live bootstrap and reveals/updates existing panel', () => {
    const provider = createProvider();
    provider.showAgentControlCenter();

    expect(createWebviewPanel).toHaveBeenCalledTimes(1);
    const first = panel;
    expect(first.viewType).toBe('openchamber.agentControlCenter');
    expect(first.title).toBe('Agent Control Center');
    expect(readBootstrap(first).panelType).toBe('agentControlCenter');
    expect(provider.hasVisiblePanel()).toBe(false);

    provider.showAgentControlCenter({ sessionId: 'ses_sub_1', directory: '/work/alpha' });
    expect(createWebviewPanel).toHaveBeenCalledTimes(1);
    expect(first.reveal).toHaveBeenCalledTimes(1);
    expect(first.messages.some((message) => (
      message.type === 'command'
      && message.command === 'openAgentControlCenterSession'
      && message.payload?.sessionId === 'ses_sub_1'
      && message.payload?.directory === '/work/alpha'
    ))).toBe(true);

    provider.setAgentControlCenterSession('ses_next_chat');
    expect(first.messages.at(-1)?.payload).toEqual({ sessionId: 'ses_next_chat', directory: null });
    provider.setAgentControlCenterSession(null, '/work/beta');
    expect(first.messages.at(-1)?.payload).toEqual({ sessionId: null, directory: '/work/beta' });
    expect(first.reveal).toHaveBeenCalledTimes(1);

    first.dispose();
    provider.showAgentControlCenter({ sessionId: 'ses_sub_2' });
    expect(createWebviewPanel).toHaveBeenCalledTimes(2);
    expect(readBootstrap(panel).initialSessionId).toBe('ses_sub_2');
  });

  it('validates openchamber.openAgentControlCenter arguments through bridge command policy', () => {
    expect(allowedVSCodeCommandSchema.safeParse({ command: 'openchamber.openAgentControlCenter' }).success).toBe(true);
    expect(allowedVSCodeCommandSchema.safeParse({
      command: 'openchamber.setActiveSession',
      args: [null, null, { directory: '/work/beta' }],
    }).success).toBe(true);
    expect(allowedVSCodeCommandSchema.safeParse({
      command: 'openchamber.openAgentControlCenter',
      args: [{ sessionId: 'ses_1', directory: '/repo' }],
    }).success).toBe(true);
    expect(allowedVSCodeCommandSchema.safeParse({
      command: 'openchamber.openAgentControlCenter',
      args: [{ sessionId: '   ' }],
    }).success).toBe(false);
    expect(allowedVSCodeCommandSchema.safeParse({
      command: 'openchamber.openAgentControlCenter',
      args: [{ extra: true }],
    }).success).toBe(false);
  });
});
