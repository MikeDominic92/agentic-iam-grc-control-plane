import {
  App, applyDocumentTheme, applyHostStyleVariables,
  type McpUiHostCapabilities, type McpUiHostContext, type McpUiToolResultNotification,
} from '@modelcontextprotocol/ext-apps';
import { DEFAULT_PROFILE, openWorkspace, views, type Workspace } from './workspace';

export type Session = {
  surface: 'inline' | 'aux_pane' | 'global';
  capabilities: McpUiHostCapabilities;
  maxHeight?: number;
  maxWidth?: number;
  standalone: boolean;
};

export const app = new App({ name: 'AegisJIT', version: '1.0.0' });
type Result = McpUiToolResultNotification['params'];

function readResult<T>(result: Result): T {
  if (result.isError || !result.structuredContent) {
    const block = result.content?.find(b => b.type === 'text');
    throw new Error(block?.text ?? 'The server returned no workspace data.');
  }
  return result.structuredContent as T;
}

export async function call<T>(name: string, args: Record<string, unknown> = {}) {
  return readResult<T>(await app.callServerTool({ name, arguments: args }));
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'The operation could not be completed.';
}

type Handlers = {
  session: (s: Session) => void;
  launch: (state: Workspace) => void;
  status: (text: string) => void;
  teardown: () => void;
};

export async function startHost(handlers: Handlers) {
  const query = new URLSearchParams(location.search);
  let generation = 0;
  let connected = false;
  let previewing = false;
  let variables: string[] = [];

  function updateContext(ctx: McpUiHostContext = {}) {
    const capabilities = app.getHostCapabilities() ?? {};
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) {
      for (const key of variables) document.documentElement.style.removeProperty(key);
      applyHostStyleVariables(ctx.styles.variables);
      variables = Object.keys(ctx.styles.variables);
    }
    const dims = ctx.containerDimensions;
    const maxHeight = dims && 'maxHeight' in dims ? dims.maxHeight : undefined;
    const maxWidth = dims && ('width' in dims ? dims.width : dims.maxWidth);
    const surface = maxHeight !== undefined && maxHeight <= 800 ? 'inline'
      : capabilities.updateModelContext || capabilities.message ? 'aux_pane' : 'global';
    handlers.session({
      surface, capabilities, maxWidth, standalone: false,
      maxHeight: surface === 'inline' ? Math.min(maxHeight!, 760) : maxHeight,
    });
  }

  function preview() {
    if (connected || previewing) return;
    previewing = true;
    const surface = query.get('surface');
    applyDocumentTheme(query.get('theme') === 'dark' ? 'dark' : 'light');
    handlers.session({
      surface: surface === 'global' || surface === 'aux_pane' ? surface : 'inline',
      standalone: true, capabilities: {},
    });
    handlers.launch(openWorkspace({ view: views.find(v => v === query.get('view')) }));
  }

  app.ontoolinput = ({ arguments: args }) => {
    generation++;
    handlers.status(typeof args?.view === 'string' ? `Opening ${args.view}…` : 'Evaluating request…');
  };
  app.ontoolresult = async result => {
    const current = ++generation;
    try {
      const data = readResult<Workspace | Workspace['blast_radius'] | Workspace['evaluation']>(result);
      if ('chain' in data) {
        handlers.launch(data);
        return;
      }
      // A model call can launch just the policy or graph. Get the live session
      // ledger too, so opening another tab never erases a prior decision.
      const profile = 'simulation' in data ? data.profile : DEFAULT_PROFILE;
      const base = app.getHostCapabilities()?.serverTools
        ? await call<Workspace>('app_switch_profile', { profile }) : openWorkspace({ profile });
      if (current !== generation) return;
      if ('simulation' in data) {
        handlers.launch({ ...base, view: 'blast', blast_radius: data });
      } else if ('verdict' in data) {
        handlers.launch({ ...base, view: 'policy', evaluation: data });
      } else throw new Error('Unexpected tool result.');
    } catch (error) {
      if (current === generation) handlers.status(message(error));
    }
  };
  app.ontoolcancelled = ({ reason }) => {
    generation++;
    handlers.status(reason || 'Tool call cancelled.');
  };
  app.onhostcontextchanged = ctx => updateContext({ ...app.getHostContext(), ...ctx });
  app.onteardown = async () => {
    generation++;
    handlers.teardown();
    return {};
  };

  // A top-level preview has no parent transport. Sandboxed previews may have
  // a silent parent, so keep listening for a delayed real handshake.
  if (window.parent === window) return preview();
  const fallback = window.setTimeout(preview, 250);
  try {
    await app.connect();
    connected = true;
    updateContext(app.getHostContext());
  } catch {
    preview();
  } finally {
    clearTimeout(fallback);
  }
}
