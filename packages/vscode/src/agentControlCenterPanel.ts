import * as vscode from 'vscode';

export type AgentControlCenterPanelState = {
  kind: 'agentControlCenter';
  panel: vscode.WebviewPanel;
  sseStreams: Map<string, AbortController>;
};

export type AgentControlCenterPanelTarget = {
  sessionId?: string;
  directory?: string;
};

export const openOrRevealAgentControlCenterPanel = (options: {
  existing: AgentControlCenterPanelState | null;
  target?: AgentControlCenterPanelTarget;
  createPanel: (viewType: string, title: string, viewColumn: vscode.ViewColumn) => vscode.WebviewPanel;
  bindPanel: (state: AgentControlCenterPanelState) => void;
  buildHtml: (webview: vscode.Webview) => string;
  title: string;
}): AgentControlCenterPanelState => {
  if (options.existing) {
    options.existing.panel.reveal(options.existing.panel.viewColumn ?? vscode.ViewColumn.One);
    if (options.target?.sessionId) {
      void options.existing.panel.webview.postMessage({
        type: 'command',
        command: 'openAgentControlCenterSession',
        payload: { sessionId: options.target.sessionId, directory: options.target.directory ?? null },
      });
    }
    return options.existing;
  }

  const state: AgentControlCenterPanelState = {
    kind: 'agentControlCenter',
    panel: options.createPanel('openchamber.agentControlCenter', options.title, vscode.ViewColumn.One),
    sseStreams: new Map(),
  };
  options.bindPanel(state);
  state.panel.webview.html = options.buildHtml(state.panel.webview);
  return state;
};
