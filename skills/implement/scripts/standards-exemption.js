'use strict';

// Eligibility comes from code-review §2. Each author supplies their own evidence
// for the same assertion about the reviewed diff.
const RISKS = new Set(['permissions', 'data-exposure', 'persistent-state', 'external-contract']);

function standardsExemption(reason) {
  if (typeof reason !== 'string') return null;
  const [basis, evidence, observation, ...extra] = reason.split('|').map(field => field.trim());
  if (!evidence || !observation || extra.length) return null;
  if (basis === 'code-review: no-risk') return 'no-risk';
  const covered = /^code-review: covered\(([^()]+)\)$/.exec(basis)?.[1];
  if (!covered) return null;
  const risks = covered.split(',').map(risk => risk.trim());
  if (risks.some(risk => !RISKS.has(risk)) || new Set(risks).size !== risks.length) return null;
  return risks.sort().join(',');
}

module.exports = { standardsExemption };
