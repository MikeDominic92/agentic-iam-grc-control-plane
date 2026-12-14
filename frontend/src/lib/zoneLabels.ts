import type { BlastEdge, BlastNode } from './blastRadius';

const zones: Record<string, { primary: string; rawTag: string }> = {
  'AWS All Accounts (*)': { primary: 'All AWS accounts', rawTag: 'AWS All Accounts (*)' },
  'AWS Prod 210000000001': { primary: 'Production', rawTag: 'AWS ...0001' },
  'AWS Account 210000000002': { primary: 'Platform & Data', rawTag: 'AWS ...0002' },
  'AWS Account 210000000003': { primary: 'Development', rawTag: 'AWS ...0003' },
  'AWS Account 210000000004': { primary: 'Sandbox', rawTag: 'AWS ...0004' },
  'Okta Corp': { primary: 'Employee sign-in', rawTag: 'Okta Corp' },
  'Entra Tenant': { primary: 'Microsoft directory', rawTag: 'Entra Tenant' },
};

export function nodeLabels(node: BlastNode, more: boolean) {
  if (!more && node.kind === 'grant') {
    const primary = node.wildcard ? 'Full admin' : node.simulated ? '1h read only' : `${node.grant.privilege} access`;
    return { primary, rawTag: node.grant.system };
  }
  if (node.kind === 'target') {
    if (!more) return {
      primary: zones[node.label]?.primary ?? node.label,
      rawTag: node.pair ? (node.pair.conflict === 'violation' ? 'Conflict' : 'One permission held') : node.subtitle,
    };
    if (node.pair) return {
      primary: node.label,
      rawTag: `${node.pair.ruleId} · ${node.pair.conflict === 'violation' ? '2' : '1'} of 2 held`,
    };
    if (zones[node.label]) return zones[node.label];
  }
  return { primary: node.label, rawTag: node.subtitle };
}

export function shorten(text: string, limit: number) {
  if (text.length <= limit) return text;
  if (/\d{12}$/.test(text)) return text.replace(/\d{6}(\d{6})$/, '…$1');
  return `${text.slice(0, limit - 1).trimEnd()}…`;
}

export function nodeTone(node: BlastNode) {
  if (node.kind === 'principal') return 'accent';
  if (node.kind === 'grant') {
    if (node.wildcard) return 'crimson';
    if (node.simulated) return 'emerald';
  }
  if (node.kind === 'target') {
    if (node.pair) return node.pair.conflict === 'violation' ? 'crimson' : 'amber';
    if (node.label === 'AWS All Accounts (*)') return 'crimson';
  }
}

export function edgeClass(edge: BlastEdge, from: BlastNode, to: BlastNode) {
  const kind = edge.kind === 'sod_pair' ? 'sod' : edge.kind;
  const grant = from.kind === 'grant' ? from : to.kind === 'grant' ? to : null;
  const flow = grant?.wildcard ? ' blast-edge-wild' : grant?.simulated ? ' blast-edge-sim' : '';
  return `blast-edge blast-edge-${kind}${flow}`;
}

export function connectedPaths(edges: BlastEdge[], selected: string) {
  const nodes = new Set([selected]);
  const links = new Set<string>();
  // Never turn around at a shared principal or target and enter a sibling path.
  for (const direction of ['from', 'to'] as const) {
    const next = direction === 'from' ? 'to' : 'from';
    const pending = [selected];
    while (pending.length) {
      const id = pending.pop();
      for (const edge of edges) {
        if (edge[direction] !== id) continue;
        links.add(edge.id);
        if (!nodes.has(edge[next])) {
          nodes.add(edge[next]);
          pending.push(edge[next]);
        }
      }
    }
  }
  return { nodes, links };
}
