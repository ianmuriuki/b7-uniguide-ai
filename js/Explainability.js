/**
 * Explainability.js — WHY / HOW explanations, rule-chain narration, policy citation handling
 * and uncertainty messages. Pure functions of (knowledge base, regulations, inference result).
 */

const OP_PHRASES = { '==': 'is', '!=': 'is not', '<': 'is below', '<=': 'is at most', '>': 'is above', '>=': 'is at least', in: 'is one of', notin: 'is not one of' };
const DEFAULT_DISCLAIMER = 'All rules and thresholds are illustrative sample data, not official Karatina University regulations. Confirm with the Academic Registry or the official handbook.';

export class Explainability {
  constructor({ kb = {}, regulations = {} } = {}) {
    this.factDefinitions = kb.factDefinitions || {};
    this.goals = kb.goals || {};
    this.valueLabels = kb.valueLabels || {};
    this.parameters = regulations.parameters || {};
    this.clauses = new Map((regulations.clauses || []).map((c) => [c.id, c]));
    this.disclaimer = kb.meta?.notice || regulations.meta?.notice || DEFAULT_DISCLAIMER;
  }

  getDisclaimer() { return this.disclaimer; }

  factLabel(name) { return this.factDefinitions[name]?.label || name.replace(/_/g, ' '); }

  formatValue(fact, value) {
    if (value === undefined || value === null) return 'unknown';
    if (typeof value === 'boolean') return value ? 'yes' : 'no';
    const label = this.valueLabels[fact]?.[value];
    if (label) return label;
    return String(value);
  }

  describeCertainty(cf) {
    const x = Math.abs(cf ?? 0);
    if (x >= 0.85) return 'very high';
    if (x >= 0.7) return 'high';
    if (x >= 0.5) return 'moderate';
    if (x >= 0.35) return 'low';
    return 'very low';
  }

  describeCondition(c) {
    const unit = c.expectedRef ? this.parameters[c.expectedRef]?.unit : null;
    const expected = c.expectedRef ? `${this.formatValue(c.fact, c.expected)}${unit ? ` ${unit}` : ''} (policy parameter "${c.expectedRef}")` : this.formatValue(c.fact, c.expected);
    const actual = c.actual !== undefined ? ` — your value: ${this.formatValue(c.fact, c.actual)}` : '';
    return `${this.factLabel(c.fact)} ${OP_PHRASES[c.op] || c.op} ${expected}${actual}`;
  }

  describeConclusion(rule) {
    const c = rule.conclusion || rule.then;
    return `${this.factLabel(c.fact)} = ${this.formatValue(c.fact, c.value)}`;
  }

  // ------------------------------------------------------- policy references

  /** Resolve clause IDs (strings) or rule summaries to full policy reference objects. Unknown clauses are flagged, never invented. */
  getPolicyReferences(items = [], extraIds = []) {
    const usage = new Map();
    const note = (id, ruleId) => {
      if (!id) return;
      if (!usage.has(id)) usage.set(id, []);
      if (ruleId) usage.get(id).push(ruleId);
    };
    items.forEach((item) => (typeof item === 'string' ? note(item) : note(item.policyRef, item.id)));
    extraIds.forEach((id) => note(id));
    return [...usage.entries()].map(([id, ruleIds]) => {
      const clause = this.clauses.get(id);
      if (!clause) return { id, title: 'Clause not found in regulations.json', category: null, text: '', handbookReference: 'UNKNOWN', status: 'unknown', verified: false, missing: true, usedByRules: [...new Set(ruleIds)], note: 'This clause ID is not defined; add it to regulations.json.' };
      return { id, title: clause.title, category: clause.category, text: clause.text, handbookReference: clause.handbookReference, status: clause.status, verified: Boolean(clause.verified), missing: false, usedByRules: [...new Set(ruleIds)], note: clause.verified ? 'Verified handbook clause.' : 'Illustrative sample clause — not official university policy.' };
    });
  }

  citation(ref) {
    const clause = this.clauses.get(ref);
    return clause ? `[${ref}: ${clause.title}${clause.verified ? '' : ' — illustrative'}]` : ref ? `[${ref}: not defined]` : '';
  }

  // --------------------------------------------------------------- conflicts

  describeConflict(conflict) {
    const options = conflict.candidates.map((c) => `${this.formatValue(conflict.fact, c.value)} (rules ${c.ruleIds.join(', ')}; priority ${c.maxPriority}; certainty ${c.cf})`).join(' vs ');
    if (conflict.decidedBy === 'tie') return `Conflict for "${this.factLabel(conflict.fact)}": ${options}. The strategy ${conflict.strategy.join(' → ')} could not separate them (certainty difference below ${conflict.tieMargin}), so the outcome is left undecided. ${this.citation(conflict.policyRef)}`.trim();
    return `Conflict for "${this.factLabel(conflict.fact)}": ${options}. Resolved by ${conflict.decidedBy} in favour of "${this.formatValue(conflict.fact, conflict.winner)}". ${this.citation(conflict.policyRef)}`.trim();
  }

  // ------------------------------------------------------------ decisions

  summarizeDecision(goal, inference, decisionStatus) {
    const title = goal?.title || inference.goalFact;
    if (decisionStatus === 'uncertain') return this.uncertaintyMessage(inference, goal);
    const cf = Math.abs(inference.certainty);
    const certainty = `Certainty ${this.describeCertainty(cf)} (${cf.toFixed(2)}).`;
    if (typeof inference.value === 'boolean') return `${title}: ${inference.value ? 'Yes' : 'No'}. ${certainty}`;
    return `${title}: ${this.formatValue(inference.goalFact, inference.value)}. ${certainty}`;
  }

  uncertaintyMessage(inference, goal, { weak = false } = {}) {
    const title = goal?.title || inference.goalFact;
    const missing = (inference.missingFacts || []).slice(0, 4).map((m) => m.label).join('; ');
    if (inference.unknownPolicies?.length) return `I cannot decide "${title}": the knowledge base has no defined value for the policy parameter(s) ${inference.unknownPolicies.join(', ')}. Check the official handbook.`;
    if (inference.status === 'provisional') return `Provisional outcome for "${title}": ${this.formatValue(inference.goalFact, inference.value)} — but higher-priority rule(s) ${inference.provisionalRuleIds.join(', ')} could change this once I know: ${missing || 'more details'}.`;
    if (inference.status === 'unknown') return `I do not have enough information to decide "${title}". Missing: ${missing || 'required facts'}.`;
    if (inference.status === 'uncertain') return `The rules for "${title}" conflict and cannot be separated with the evidence available, so I will not guess. Please refer this case to the Registrar.`;
    if (inference.status === 'unestablished') return `No rule in the knowledge base establishes an outcome for "${title}" from the facts supplied, so I cannot give a reliable answer.`;
    if (weak) return `The evidence for "${title}" is too weak to give a confident answer (certainty ${Math.abs(inference.certainty).toFixed(2)}). Treat the outcome ${this.formatValue(inference.goalFact, inference.value)} as unconfirmed.`;
    return `I cannot give a reliable answer for "${title}".`;
  }

  shortReason(inference) {
    const rule = inference.winningRules?.[0];
    if (!rule) return '';
    return `Main reason: rule ${rule.id} (${rule.name}) ${this.citation(rule.policyRef)}`.trim();
  }

  // -------------------------------------------------------------- WHY / HOW

  explainWhy(inference, { goal, extractedFacts = {} } = {}) {
    const lines = ['WHY this result:'];
    const title = goal?.title || inference.goalFact;
    if (!['decided', 'provisional'].includes(inference.status)) {
      lines.push(`- ${this.uncertaintyMessage(inference, goal)}`);
      (inference.conflicts || []).forEach((c) => lines.push(`- ${this.describeConflict(c)}`));
      if (inference.rejectedRules?.length) lines.push(`- ${inference.rejectedRules.length} rule(s) were checked and did not apply.`);
      return lines.join('\n');
    }
    lines.push(`- "${title}" was concluded as ${this.formatValue(inference.goalFact, inference.value)} because:`);
    inference.winningRules.forEach((rule) => {
      lines.push(`  • Rule ${rule.id} — ${rule.name} ${this.citation(rule.policyRef)}`);
      rule.conditions.forEach((c) => lines.push(`      - ${this.describeCondition(c)}`));
      lines.push(`      ⇒ ${this.describeConclusion(rule)} (rule certainty ${rule.ruleCf}, effective ${Math.abs(rule.effectiveCf)})`);
    });
    (inference.conflicts || []).forEach((c) => lines.push(`- ${this.describeConflict(c)}`));
    if (inference.status === 'provisional') lines.push(`- ${this.uncertaintyMessage(inference, goal)}`);
    const used = Object.entries(extractedFacts).filter(([, f]) => f.usedInReasoning);
    if (used.length) lines.push(`- Facts used: ${used.map(([n, f]) => `${f.label || this.factLabel(n)} = ${this.formatValue(n, f.value)} (${f.source})`).join('; ')}.`);
    return lines.join('\n');
  }

  explainHow(inference, { goal } = {}) {
    const lines = ['HOW the system reached it (backward chaining):'];
    lines.push(`Step 0 — Goal: establish "${goal?.title || inference.goalFact}" (${inference.goalFact}).`);
    if (!inference.ruleChain.length) {
      lines.push('No rule fired for this goal.');
      (inference.pendingRules || []).slice(0, 6).forEach((r) => lines.push(`  • Rule ${r.id} could not be evaluated${r.missing.length ? ` — needs: ${r.missing.map((m) => this.factLabel(m)).join(', ')}` : ''}${r.policyGaps.length ? ` — undefined policy: ${r.policyGaps.join(', ')}` : ''}.`));
    }
    inference.ruleChain.forEach((rule) => {
      const conds = rule.conditions.map((c) => this.describeCondition(c)).join(' AND ');
      lines.push(`Step ${rule.order} — Rule ${rule.id} fired: IF ${conds} THEN ${this.describeConclusion(rule)}. Certainty = rule CF ${rule.ruleCf} × weakest condition CF → ${Math.abs(rule.effectiveCf)}. ${this.citation(rule.policyRef)}`);
    });
    (inference.conflicts || []).forEach((c, i) => lines.push(`Conflict ${i + 1} — ${this.describeConflict(c)}`));
    if (inference.rejectedRules?.length) {
      lines.push('Rules considered but not applicable:');
      inference.rejectedRules.slice(0, 6).forEach((r) => lines.push(`  • ${r.id} (${r.name}): ${this.factLabel(r.failedCondition.fact)} ${OP_PHRASES[r.failedCondition.op] || r.failedCondition.op} ${this.formatValue(r.failedCondition.fact, r.failedCondition.expected)} was not satisfied${r.failedCondition.actual !== undefined ? ` (value: ${this.formatValue(r.failedCondition.fact, r.failedCondition.actual)})` : ''}.`));
    }
    lines.push(`Final: ${this.formatValue(inference.goalFact, inference.value)} with certainty ${Math.abs(inference.certainty).toFixed(2)} (${this.describeCertainty(inference.certainty)}); status: ${inference.status}.`);
    return lines.join('\n');
  }

  /** Short natural-language explanation for the main `explanation` field. */
  composeExplanation({ headline, inference, goal, certaintyNote = '' }) {
    const parts = [headline];
    const reason = this.shortReason(inference);
    if (reason) parts.push(reason + '.');
    (inference.conflicts || []).forEach((c) => parts.push(this.describeConflict(c)));
    if (certaintyNote) parts.push(certaintyNote);
    parts.push(this.disclaimer);
    return parts.filter(Boolean).join(' ');
  }
}