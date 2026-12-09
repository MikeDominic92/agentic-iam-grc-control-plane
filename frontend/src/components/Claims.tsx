import claimsDoc from '../../../claims.json';

export interface ClaimsDoc {
  schema: string;
  seed: number;
  source: string;
  suite: string;
  claims: Record<string, string>;
}

export const CLAIMS = claimsDoc as ClaimsDoc;

const LABELS: Record<string, string> = {
  eval_pass: 'Golden evals passed',
  total_cases: 'Golden cases',
  wildcard_escalation_leak_rate: 'Wildcard escalation leak rate',
  policy_accuracy: 'Policy decision accuracy',
  connector_diagnosis_accuracy: 'Connector diagnosis accuracy',
  crosswalk_exact_match: 'Crosswalk exact match',
  evidence_schema_validity: 'Evidence schema validity',
  overall_accuracy: 'Overall accuracy',
  brier_skill_score: 'Brier skill score',
};

export function Claim({ k }: { k: string }) {
  return (
    <span className="num" data-claim={k}>
      {CLAIMS.claims[k] ?? 'n/a'}
    </span>
  );
}

/** Every figure here is read from claims.json, which CI derives from golden/results.json. */
export function ClaimTable() {
  return (
    <div className="table-wrap">
      <table className="ledger" data-testid="claims-table">
        <caption className="sr-only">Verified claims from claims.json</caption>
        <thead>
          <tr>
            <th>Claim ({CLAIMS.source})</th>
            <th className="num">Value</th>
          </tr>
        </thead>
        <tbody>
          {Object.keys(CLAIMS.claims).map((k) => (
            <tr key={k}>
              <td>{LABELS[k] ?? k}</td>
              <td className="num">
                <Claim k={k} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
